#!/usr/bin/env python3
"""只使用左侧箱体的物品模板匹配。

模板与查询图都必须是 128×128 正方形，右下角品质角标已经用 30% 遮罩去掉。
红色品质物品可能因动画角度不同而不稳定，自动匹配时强制标为人工复核。
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_DIR = ROOT / "data/item-templates"
META_PATH = TEMPLATE_DIR / "templates.json"
SIZE = 128
BADGE_RATIO = 0.30


def mask_badge(im: Image.Image) -> Image.Image:
    im = im.copy().convert("RGB")
    w, h = im.size
    px = im.load()
    for y in range(int(h * (1 - BADGE_RATIO)), h):
        for x in range(int(w * (1 - BADGE_RATIO)), w):
            px[x, y] = (30, 30, 30)
    return im


def square_crop(img: Image.Image, grid: dict, rect: dict) -> Image.Image:
    x1 = int(grid["x0"] + rect["c1"] * grid["cw"])
    y1 = int(grid["y0"] + rect["r1"] * grid["ch"])
    x2 = int(grid["x0"] + (rect["c2"] + 1) * grid["cw"])
    y2 = int(grid["y0"] + (rect["r2"] + 1) * grid["ch"])
    return mask_badge(img.crop((x1, y1, x2, y2)).resize((SIZE, SIZE), Image.LANCZOS))


def features(im: Image.Image):
    gray = np.array(im.convert("L")).astype(float)
    edge = np.hypot(ndimage.sobel(gray, 0), ndimage.sobel(gray, 1))
    edge /= edge.max() + 1e-6
    hsv = np.array(im.convert("HSV")).astype(float)
    hist, _ = np.histogramdd(
        hsv.reshape(-1, 3), bins=(12, 4, 4), range=((0, 256), (0, 256), (0, 256))
    )
    hist /= hist.sum() + 1e-6
    return edge, hist


def score(a: Image.Image, b: Image.Image) -> float:
    ea, ha = features(a)
    eb, hb = features(b)
    # 纯色图没有边缘，相关系数无定义，按 0 处理，避免分数变成 NaN
    if ea.std() < 1e-9 or eb.std() < 1e-9:
        corr = 0.0
    else:
        corr = float(np.corrcoef(ea.ravel(), eb.ravel())[0, 1])
    return float(0.65 * corr + 0.35 * np.minimum(ha, hb).sum())


def load_templates(path: Path = META_PATH):
    entries = json.loads(path.read_text(encoding="utf-8"))
    for entry in entries:
        entry["_image"] = Image.open(ROOT / entry["template"]).convert("RGB")
    return entries


def match(query: Image.Image, templates, shape=None):
    """把查询图与模板库比对。

    shape 给出查询区域的宽乘高。轮廓与模板不一致时一律不接受，
    模板匹配不能跨轮廓硬套。
    """
    ranked = sorted(
        ((score(query, t["_image"]), t) for t in templates),
        key=lambda item: item[0],
        reverse=True,
    )
    best_score, best = ranked[0]
    second = ranked[1][0] if len(ranked) > 1 else 0.0
    margin = best_score - second
    red = best["quality"] == "Z"
    same_shape = shape is None or shape == best["shape"]
    accepted = best_score >= 0.90 and margin >= 0.15 and not red and same_shape
    return {
        "template": best["id"],
        "label": best["label"],
        "category": best["category"],
        "quality": best["quality"],
        "value": best["value"],
        "shape": best["shape"],
        "score": round(best_score, 3),
        "margin": round(margin, 3),
        "same_shape": same_shape,
        "accepted": accepted,
        "needs_review": red or not accepted,
        "ranked": [
            {"template": t["id"], "label": t["label"], "score": round(s, 3)}
            for s, t in ranked
        ],
    }
