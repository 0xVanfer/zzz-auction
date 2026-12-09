#!/usr/bin/env python3
"""动态检测 12×10 箱体网格，并按物品边框分割区域。

用法：
  python3 tools/recognize_box.py <截图> <输出目录>
输出：
  report.json  网格坐标与物品 bbox/格位/品质/裁剪图路径
  items/*.png  每件物品的原图裁剪，供逐像素与图鉴比对
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.signal import find_peaks

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vision import hue_to_color, rgb_to_quality  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
COLS, ROWS = 12, 10
# 12×10 网格至少要命中 6 条竖线与 8 条横线，命中不足说明检出的不是箱体
MIN_VERTICAL_HITS, MIN_HORIZONTAL_HITS = 6, 8


def detect_warehouse_grid(img: Image.Image):
    gray = np.array(img.convert("L")).astype(float)
    dx = np.abs(np.diff(gray, axis=1))
    dy = np.abs(np.diff(gray, axis=0))
    h, w = gray.shape
    # 搜索箱体所在的中左区域，不假设具体坐标
    sx0, sx1 = int(w * 0.12), int(w * 0.62)
    sy0, sy1 = int(h * 0.12), int(h * 0.92)
    vp = dx[sy0:sy1, sx0:sx1].sum(axis=0)
    hp = dy[sy0:sy1, sx0:sx1].sum(axis=1)
    vpeaks, _ = find_peaks(vp, distance=45, prominence=vp.max() * 0.12)
    hpeaks, _ = find_peaks(hp, distance=45, prominence=hp.max() * 0.12)
    xs = [sx0 + int(p) for p in vpeaks]
    ys = [sy0 + int(p) for p in hpeaks]

    def choose(lines, target_span, min_span, max_span, count):
        best = None
        for i, a in enumerate(lines):
            for b in lines[i + 1:]:
                span = b - a
                if not min_span <= span <= max_span:
                    continue
                step = span / (count - 1)
                hits = 0
                for k in range(count):
                    want = a + k * step
                    hits += min(abs(want - line) for line in lines) <= 4
                score = hits * 1000 - abs(span - target_span)
                if best is None or score > best[0]:
                    best = (score, a, b, hits)
        return best

    vx = choose(xs, 770, 700, 840, COLS + 1)
    hy = choose(ys, 650, 580, 720, ROWS + 1)
    if not vx or not hy:
        raise RuntimeError("未能检测到 12×10 网格")
    _, x0, x1, vhits = vx
    _, y0, y1, hhits = hy
    if vhits < MIN_VERTICAL_HITS or hhits < MIN_HORIZONTAL_HITS:
        raise RuntimeError(f"网格线命中不足：竖线 {vhits} 条，横线 {hhits} 条")
    return {
        "x0": x0, "y0": y0, "x1": x1, "y1": y1,
        "cols": COLS, "rows": ROWS,
        "cw": (x1 - x0) / COLS, "ch": (y1 - y0) / ROWS,
        "vertical_hits": vhits, "horizontal_hits": hhits,
    }


def border_mask(sub: np.ndarray):
    a = sub.astype(float)
    mx = a.max(axis=2)
    mn = a.min(axis=2)
    sat = (mx - mn) / (mx + 1e-6)
    val = mx / 255.0
    # 彩色品质边框或白色不确定品质边框
    return ((val > 0.70) & (sat > 0.32)) | ((val > 0.78) & (sat < 0.16))


def color_quality(rgb):
    """格子底板色映射到品质，暗色为空，低饱和亮色为品质不确定。"""
    return rgb_to_quality(rgb)


def border_quality(crop: Image.Image):
    """按物品外框四边的主色判断品质；白色外框为 unknown。"""
    from collections import Counter
    arr = np.array(crop.convert("RGB"))
    strips = [arr[:4, :], arr[-4:, :], arr[:, :4], arr[:, -4:]]
    votes = []
    for strip in strips:
        px = strip.reshape(-1, 3)
        px = px[px.max(axis=1) > 110]
        if not len(px):
            continue
        # 量化后取最常见的亮色
        q = (px // 12 * 12)
        vals, cnt = np.unique(q, axis=0, return_counts=True)
        rgb = vals[cnt.argmax()].astype(int)
        votes.append(rgb_to_quality(rgb))
    if not votes:
        return "unknown"
    return Counter(votes).most_common(1)[0][0]


def snap_rect(x, y, w, h, grid):
    x0, y0, cw, ch = grid["x0"], grid["y0"], grid["cw"], grid["ch"]
    c1 = max(0, round((x - x0) / cw))
    r1 = max(0, round((y - y0) / ch))
    c2 = min(COLS - 1, round((x + w - x0) / cw) - 1)
    r2 = min(ROWS - 1, round((y + h - y0) / ch) - 1)
    if c2 < c1:
        c2 = c1
    if r2 < r1:
        r2 = r1
    return {"r1": r1, "r2": r2, "c1": c1, "c2": c2}


def cells_of(rect):
    return [
        r * COLS + c + 1
        for r in range(rect["r1"], rect["r2"] + 1)
        for c in range(rect["c1"], rect["c2"] + 1)
    ]


def cell_items(img, grid):
    """稀疏箱体按格子占用色分割，不依赖边框粗细。"""
    import colorsys
    from collections import Counter, deque
    arr = np.array(img.convert("RGB"))
    x0, y0, cw, ch = grid["x0"], grid["y0"], grid["cw"], grid["ch"]
    cells = {}
    for r in range(ROWS):
        for c in range(COLS):
            pts = []
            for fx, fy in ((0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)):
                x = int(x0 + (c + fx) * cw)
                y = int(y0 + (r + fy) * ch)
                patch = arr[y - 2:y + 3, x - 2:x + 3].reshape(-1, 3)
                pts.append(np.median(patch, axis=0))
            med = np.median(np.array(pts), axis=0).astype(int)
            q = color_quality(med)
            if q != "empty":
                cells[(r, c)] = q
    items = []
    seen = set()
    for start in cells:
        if start in seen:
            continue
        color = cells[start]
        q = deque([start]); seen.add(start); comp = []
        while q:
            r, c = q.popleft(); comp.append((r, c))
            for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nb = (r + dr, c + dc)
                if nb in cells and nb not in seen and cells[nb] == color:
                    seen.add(nb); q.append(nb)
        rs = [p[0] for p in comp]; cs = [p[1] for p in comp]
        rect = {"r1": min(rs), "r2": max(rs), "c1": min(cs), "c2": max(cs)}
        qq = Counter(cells[p] for p in comp).most_common(1)[0][0]
        items.append({"rect": rect, "cells": cells_of(rect), "quality": qq})
    # 大物品内部异色格形成的小组件并回外层
    kept = []
    for item in sorted(items, key=lambda x: -len(x["cells"])):
        inside = None
        for big in kept:
            b = big["rect"]
            bbox = set(cells_of(b))
            if set(item["cells"]).issubset(bbox):
                inside = big
                break
        if inside is None:
            kept.append(item)
    kept.sort(key=lambda x: (x["rect"]["r1"], x["rect"]["c1"]))
    return kept


def recognize(image_path: Path, out_dir: Path):
    img = Image.open(image_path).convert("RGB")
    grid = detect_warehouse_grid(img)
    arr = np.array(img)
    x0, y0, x1, y1 = grid["x0"], grid["y0"], grid["x1"], grid["y1"]
    sub = arr[y0:y1, x0:x1]
    mask = border_mask(sub)
    mask[:2, :] = False
    mask[-2:, :] = False
    mask[:, :2] = False
    mask[:, -2:] = False
    lab, n = ndimage.label(mask, structure=np.ones((3, 3)))
    objects = ndimage.find_objects(lab)

    raw = []
    for idx, sl in enumerate(objects, 1):
        if sl is None:
            continue
        h = sl[0].stop - sl[0].start
        w = sl[1].stop - sl[1].start
        area = int((lab[sl] == idx).sum())
        if area < 500 or w < grid["cw"] * 0.7 or h < grid["ch"] * 0.7:
            continue
        if w > COLS * grid["cw"] + 10 or h > ROWS * grid["ch"] + 10:
            continue
        rect = snap_rect(sl[1].start + x0, sl[0].start + y0, w, h, grid)
        cells = cells_of(rect)
        if not cells:
            continue
        raw.append({
            "bbox": [sl[1].start + x0, sl[0].start + y0, sl[1].stop + x0, sl[0].stop + y0],
            "w": w, "h": h, "area": area, "rect": rect, "cells": cells,
        })

    # 同一物品会产生内外两层边框，按 bbox 重叠去重，保留更大者
    raw.sort(key=lambda x: x["area"], reverse=True)
    items = []
    for item in raw:
        ax1, ay1, ax2, ay2 = item["bbox"]
        duplicate = False
        for kept in items:
            if set(item["cells"]) & set(kept["cells"]):
                duplicate = True
                break
            bx1, by1, bx2, by2 = kept["bbox"]
            ix = max(0, min(ax2, bx2) - max(ax1, bx1))
            iy = max(0, min(ay2, by2) - max(ay1, by1))
            inter = ix * iy
            area = min((ax2 - ax1) * (ay2 - ay1), (bx2 - bx1) * (by2 - by1))
            if area and inter / area > 0.75:
                duplicate = True
                break
        if not duplicate:
            items.append(item)

    items.sort(key=lambda x: (x["rect"]["r1"], x["rect"]["c1"]))
    if len(items) < 5:
        # 稀疏箱体：格子占用色比边框更可靠
        items = []
        for ci in cell_items(img, grid):
            rect = ci["rect"]
            bx1 = int(x0 + rect["c1"] * grid["cw"]) + 2
            by1 = int(y0 + rect["r1"] * grid["ch"]) + 2
            bx2 = int(x0 + (rect["c2"] + 1) * grid["cw"]) - 2
            by2 = int(y0 + (rect["r2"] + 1) * grid["ch"]) - 2
            items.append({
                "bbox": [bx1, by1, bx2, by2],
                "rect": rect,
                "cells": cells_of(rect),
                "forced_quality": ci["quality"],
            })
    out_dir.mkdir(parents=True, exist_ok=True)
    icon_dir = out_dir / "items"
    icon_dir.mkdir(parents=True, exist_ok=True)
    for i, item in enumerate(items, 1):
        bx1, by1, bx2, by2 = item["bbox"]
        crop = img.crop((bx1, by1, bx2, by2))
        path = icon_dir / f"{i:03d}.png"
        crop.save(path)
        item["id"] = i
        item["icon_crop"] = str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)
        item["quality"] = item.get("forced_quality") or border_quality(crop)
        item["shape"] = f"{item['rect']['c2'] - item['rect']['c1'] + 1}x{item['rect']['r2'] - item['rect']['r1'] + 1}"
        item.pop("w", None); item.pop("h", None); item.pop("forced_quality", None)

    report = {
        "source": str(image_path),
        "grid": grid,
        "item_count": len(items),
        "items": items,
    }
    (out_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{out_dir}: {len(items)} items, grid x={x0}..{x1} y={y0}..{y1}")
    return report


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("用法: python3 tools/recognize_box.py <截图> <输出目录>")
    recognize(Path(sys.argv[1]), Path(sys.argv[2]))
