#!/usr/bin/env python3
"""从图标文件采样底板主色，推断品质，与 catalog.json 比对。

用法：python3 tools/check_quality.py [--apply]

品质与颜色的映射、色相区间统一由 tools/vision.py 提供。
底板取图标三个角各 5×5 像素块的中位色，选用饱和度最高的一角，避开图标本身的内容。
"""
import colorsys
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vision import COLOR_QUALITY, hue_to_color  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def sample_quality(icon_path):
    """采样图标底板色，返回（颜色名，RGB）。"""
    arr = np.array(Image.open(icon_path).convert("RGB")).astype(int)
    h, w = arr.shape[:2]
    best = None
    for dx, dy in [(7, 7), (w - 8, 7), (7, h - 8)]:
        patch = arr[dy - 2:dy + 3, dx - 2:dx + 3].reshape(-1, 3)
        med = np.median(patch, axis=0)
        hue, sat, _ = colorsys.rgb_to_hsv(*(med / 255))
        if best is None or sat > best[0]:
            best = (sat, hue * 360, med)
    _, hue, rgb = best
    return hue_to_color(hue), rgb


def main():
    write_back = "--apply" in sys.argv
    catalog = json.loads((DATA / "catalog.json").read_text(encoding="utf-8"))
    mismatches = []
    missing = []
    for record in catalog:
        icon = ROOT / record["icon"]
        if not icon.exists():
            missing.append((record["id"], record.get("quality")))
            continue
        color, rgb = sample_quality(icon)
        inferred = COLOR_QUALITY.get(color)
        if inferred and record.get("quality") != inferred:
            mismatches.append((record["id"], record.get("quality"), inferred, color,
                               tuple(int(v) for v in rgb)))

    print(f"总计 {len(catalog)} 条，已逐图标采样底板颜色")
    print(f"品质不一致 {len(mismatches)} 条，图标缺失 {len(missing)} 条\n")
    for m in mismatches:
        print(f"{m[0]}: 当前 {m[1]} -> 应为 {m[2]} ({m[3]} rgb={m[4]})")
    for m in missing:
        print(f"图标缺失 {m[0]}: 记录品质 {m[1]}")

    if write_back and mismatches:
        fix = {m[0]: (m[2], m[3]) for m in mismatches}
        for record in catalog:
            if record["id"] in fix:
                record["quality"], record["qualityColor"] = fix[record["id"]]
        (DATA / "catalog.json").write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        for sheet in sorted(DATA.glob("sheet-*.json")):
            rows = json.loads(sheet.read_text(encoding="utf-8"))
            changed = False
            for record in rows:
                if record["id"] in fix:
                    record["quality"], record["qualityColor"] = fix[record["id"]]
                    changed = True
            if changed:
                sheet.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\n已写回 {len(fix)} 条")
    return 1 if mismatches or missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
