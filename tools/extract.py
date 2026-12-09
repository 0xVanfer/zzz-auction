#!/usr/bin/env python3
"""从拍卖大亨图鉴截图中提取 6 个藏品的图标、占格形状，并登记截图。

用法：
    python3 tools/extract.py <截图路径> <截图编号> [image_id]

截图编号由本工具分配，连续递增（当前已用 001-005）。
image_id 是用户发图时的标识，用于跨批去重；可留空，可以事后补录。

输出：
    sources/sheet-<编号>.png            原始截图备份（用于比对）
    icons/sheet-<编号>-<01..06>.png     原始图标
    icons/sheet-<编号>-<01..06>@4x.png  放大版
    data/sheet-<编号>.json              识别结果，待人工补齐品类/品质/价值
    data/manifest.json                  截图登记表（image_id、备份图哈希、图标清单）

补齐字段后运行 tools/rename_icons.py，把图标改成按品类、品质、轮廓、价值与序号构成的稳定 ID。

品质颜色约定：Z 红 / S 黄 / A 紫 / B 蓝 / C 绿。
版面：右上角图鉴两列三行共 6 张完整卡片；第 7、8 张被截断，不处理。
横向位置固定；纵向每张截图整体上下偏移，故占格网格在条形区域内自适应搜索。
底板颜色有红黄紫蓝绿五种，用饱和度检测。
"""
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vision import detect_icon_boxes  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
DATA = ROOT / "data"
SOURCES = ROOT / "sources"
MANIFEST = DATA / "manifest.json"
QUALITY_COLORS = {"Z": "红", "S": "黄", "A": "紫", "B": "蓝", "C": "绿"}


def load_manifest():
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    return {"qualityColors": QUALITY_COLORS, "sheets": []}


def save_manifest(mf):
    MANIFEST.write_text(json.dumps(mf, ensure_ascii=False, indent=2), encoding="utf-8")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def grid_shape(grid):
    """返回占格形状字符串，如 3x2 表示 3 列 2 行；非矩形附加实际格数。

    同时接受布尔矩阵与字符串网格（'#' 表示占据）。
    """
    if not grid:
        return ""
    def filled(v):
        return v is True or v == "#"
    rows = [i for i, r in enumerate(grid) if any(filled(v) for v in r)]
    cols = {j for r in grid for j, v in enumerate(r) if filled(v)}
    if not rows or not cols:
        return "0x0"
    h, w = max(rows) - min(rows) + 1, max(cols) - min(cols) + 1
    count = sum(1 for r in grid for v in r if filled(v))
    shape = f"{w}x{h}"
    if count != w * h:
        shape += f"({count})"
    return shape


def detect_grid(gray, x0, y0):
    """在图标右上方的 4x4 占格网格里数白色方块。横向固定、纵向自适应。"""
    gx = x0 + 205
    gy_top, gy_bottom = max(0, y0 - 110), y0 - 3
    sub = gray[gy_top:gy_bottom, gx - 6:gx + 54]
    lab, _ = ndimage.label(sub > 170)
    cells = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        ys, xs = sl
        h, w = ys.stop - ys.start, xs.stop - xs.start
        if 5 <= h <= 11 and 5 <= w <= 11 and 40 <= (lab[sl] > 0).sum() <= 100:
            cells.append((xs.start + gx - 6, ys.start + gy_top))
    if not cells:
        return None

    def bucket(vals):
        groups = []
        for v in vals:
            if not groups or v - groups[-1][-1] > 4:
                groups.append([v])
            else:
                groups[-1].append(v)
        return [int(np.mean(g)) for g in groups]

    xc, yc = bucket(sorted(set(c[0] for c in cells))), bucket(sorted(set(c[1] for c in cells)))
    ox, oy = min(xc), min(yc)
    grid = [[False] * 4 for _ in range(4)]
    for cx, cy in cells:
        ci, ri = int(round((cx - ox) / 10)), int(round((cy - oy) / 10))
        if 0 <= ci < 4 and 0 <= ri < 4:
            grid[ri][ci] = True
    return grid


def main():
    if len(sys.argv) not in (3, 4):
        print(__doc__)
        sys.exit(1)
    src, sheet = Path(sys.argv[1]), sys.argv[2]
    image_id = sys.argv[3] if len(sys.argv) == 4 else ""
    if not src.exists():
        print(f"截图不存在: {src}")
        sys.exit(1)
    for d in (ICONS, DATA, SOURCES):
        d.mkdir(parents=True, exist_ok=True)

    mf = load_manifest()
    digest = sha256(src)
    for rec in mf["sheets"]:
        if rec.get("sha256") == digest:
            print(f"重复截图：{sheet} 与已登记的 sheet-{rec['sheet']} 内容相同，已跳过。")
            sys.exit(3)
        if image_id and rec.get("imageId") == image_id:
            print(f"重复 image_id：{image_id} 已登记为 sheet-{rec['sheet']}，已跳过。")
            sys.exit(3)
        if rec.get("sheet") == sheet:
            print(f"编号 {sheet} 已存在，请换一个编号。")
            sys.exit(4)

    im = Image.open(src).convert("RGB")
    arr = np.array(im)
    gray = np.array(im.convert("L"))
    boxes = detect_icon_boxes(arr)
    if len(boxes) != 6:
        print(f"预期 6 个图标，实际检测到 {len(boxes)} 个：{boxes}")
        print("请确认截图包含完整图鉴面板；若版面不同需调整 detect_icon_boxes。")
        sys.exit(2)

    rows = []
    for i, (x0, y0, x1, y1) in enumerate(boxes, 1):
        stem = f"sheet-{sheet}-{i:02d}"
        icon = im.crop((x0, y0, x1, y1))
        icon.save(ICONS / f"{stem}.png")
        icon.resize((icon.width * 4, icon.height * 4), Image.LANCZOS).save(
            ICONS / f"{stem}@4x.png"
        )
        grid = detect_grid(gray, x0, y0)
        rows.append({
            "id": f"{sheet}-{i:02d}",
            "sheet": sheet,
            "index": i,
            "category": "",
            "quality": "",
            "qualityColor": "",
            "cells": sum(sum(r) for r in grid) if grid else None,
            "grid": ["".join("#" if v else "." for v in r) for r in grid] if grid else None,
            "shape": grid_shape(grid),
            "value": None,
            "icon": f"icons/{stem}.png",
        })
        print(f"{stem}: cells={rows[-1]['cells']} grid={rows[-1]['grid']}")

    (DATA / f"sheet-{sheet}.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    backup = SOURCES / f"sheet-{sheet}.png"
    if src.resolve() != backup.resolve():
        shutil.copyfile(src, backup)
    now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    mf["sheets"].append({
        "sheet": sheet,
        "imageId": image_id,
        "source": str(backup.relative_to(ROOT)),
        "sha256": digest,
        "addedAt": now,
        "cards": [r["id"] for r in rows],
        "icons": [r["icon"] for r in rows],
        "complete": False,
    })
    mf["sheets"].sort(key=lambda r: r["sheet"])
    save_manifest(mf)
    print(f"\n识别结果已写入 data/sheet-{sheet}.json，登记已写入 data/manifest.json。")
    print("需补齐品类/品质/价值，并把 complete 置为 true 后合并进 catalog.json。")


if __name__ == "__main__":
    main()
