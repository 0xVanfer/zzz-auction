#!/usr/bin/env python3
"""共享图像检测逻辑，避免各工具重复实现同一功能。"""
from __future__ import annotations

import colorsys

from scipy import ndimage

QUALITY_COLORS = {"Z": "红", "S": "黄", "A": "紫", "B": "蓝", "C": "绿"}
COLOR_QUALITY = {name: quality for quality, name in QUALITY_COLORS.items()}


def hue_to_color(hue):
    """色相角（0 至 360 度）映射到底板颜色名。"""
    if hue < 15 or hue > 345:
        return "红"
    if hue < 70:
        return "黄"
    if hue < 170:
        return "绿"
    if hue < 260:
        return "蓝"
    return "紫"


def rgb_to_quality(rgb):
    """底板 RGB 映射到品质。暗色为空，低饱和亮色为品质不确定。"""
    r, g, b = [v / 255 for v in rgb]
    hue, sat, val = colorsys.rgb_to_hsv(r, g, b)
    if max(rgb) < 55:
        return "empty"
    if sat < 0.18 and val > 0.35:
        return "unknown"
    return COLOR_QUALITY[hue_to_color(hue * 360)]


def detect_icon_boxes(arr, limit=6):
    """检测彩色物品底板，返回按行列排序的 (x0, y0, x1, y1)。"""
    mx = arr.max(axis=2).astype(int)
    mn = arr.min(axis=2).astype(int)
    mask = ((mx - mn) > 25) & (mx > 70)
    # 只排除最外层界面条，不写死具体格子坐标
    h, w = mask.shape
    mask[: max(0, h // 10), :] = False
    mask[:, : max(0, w // 2)] = False
    lab, _ = ndimage.label(mask)
    boxes = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        ys, xs = sl
        hh, ww = ys.stop - ys.start, xs.stop - xs.start
        if 65 < hh < 115 and 65 < ww < 115 and (lab[sl] > 0).sum() > 2500:
            boxes.append((xs.start, ys.start, xs.stop, ys.stop))
    boxes.sort(key=lambda z: (z[1], z[0]))
    kept = []
    for box in boxes:
        cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        if any(abs(cx - ((k[0] + k[2]) / 2)) < 40 and abs(cy - ((k[1] + k[3]) / 2)) < 40
               for k in kept):
            continue
        kept.append(box)
    kept.sort(key=lambda z: (z[1], z[0]))
    return kept[:limit] if limit else kept
