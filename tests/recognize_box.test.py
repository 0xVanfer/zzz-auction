#!/usr/bin/env python3
"""箱体识别回归：动态网格、物品分割与品质判定，全部用合成图像验证。

合成图像按已知几何与已知颜色绘制，识别结果必须与绘制参数一致，
因此不依赖任何真实截图，也不需要外部标注。
"""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from recognize_box import (  # noqa: E402
    COLS,
    ROWS,
    border_quality,
    cell_items,
    color_quality,
    detect_warehouse_grid,
    recognize,
)

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


SIZE = (1920, 1080)
BG = (24, 26, 30)
LINE = (150, 150, 150)
X0, Y0, CW, CH = 300, 260, 64, 65

RED = (220, 48, 48)
YELLOW = (236, 200, 40)
GREEN = (64, 196, 96)
BLUE = (56, 120, 220)
PURPLE = (160, 84, 220)
WHITE = (240, 240, 240)
GRAY = (128, 128, 128)
EXPECTED_BORDER_QUALITY = {RED: "Z", YELLOW: "S", GREEN: "C", BLUE: "B", PURPLE: "A", WHITE: "unknown"}


def cell_box(rect, x0=X0, y0=Y0, cw=CW, ch=CH, inset=0):
    r1, r2, c1, c2 = rect
    return [
        x0 + c1 * cw + inset,
        y0 + r1 * ch + inset,
        x0 + (c2 + 1) * cw - inset,
        y0 + (r2 + 1) * ch - inset,
    ]


def draw_grid(draw, x0=X0, y0=Y0, cw=CW, ch=CH, thickness=2, vertical=None, horizontal=None):
    """画 12×10 网格线。vertical 与 horizontal 给出要画的线序号，None 表示全画。"""
    if vertical is None:
        vertical = range(COLS + 1)
    if horizontal is None:
        horizontal = range(ROWS + 1)
    for i in vertical:
        x = x0 + i * cw
        draw.rectangle([x - thickness // 2, y0, x + (thickness - 1) // 2, y0 + ROWS * ch], fill=LINE)
    for j in horizontal:
        y = y0 + j * ch
        draw.rectangle([x0, y - thickness // 2, x0 + COLS * cw, y + (thickness - 1) // 2], fill=LINE)


def new_canvas():
    img = Image.new("RGB", SIZE, BG)
    return img, ImageDraw.Draw(img)


def filled(img_draw, rect, color, border=None, border_width=3):
    """整块填充一个物品区域，可选在块内贴一圈边框。"""
    img_draw.rectangle(cell_box(rect, inset=2), fill=color)
    if border is not None:
        img_draw.rectangle(cell_box(rect, inset=4), outline=border, width=border_width)


def bordered(img_draw, rect, color, width=4, inset=6):
    """只画物品外框，不填充底板。"""
    img_draw.rectangle(cell_box(rect, inset=inset), outline=color, width=width)


# ---------- 一、动态网格 ----------

def grid_case(x0, y0, cw, ch, thickness=2, vertical=None, horizontal=None):
    img, draw = new_canvas()
    draw_grid(draw, x0, y0, cw, ch, thickness, vertical, horizontal)
    return img


def near(actual, expected, tol=3):
    return abs(actual - expected) <= tol


img = grid_case(X0, Y0, CW, CH)
grid = detect_warehouse_grid(img)
check("网格列数 12", grid["cols"] == COLS, grid["cols"])
check("网格行数 10", grid["rows"] == ROWS, grid["rows"])
check("外框左边界按图像推导", near(grid["x0"], X0), f"{grid['x0']} vs {X0}")
check("外框上边界按图像推导", near(grid["y0"], Y0), f"{grid['y0']} vs {Y0}")
check("外框右边界按图像推导", near(grid["x1"], X0 + COLS * CW), f"{grid['x1']} vs {X0 + COLS * CW}")
check("外框下边界按图像推导", near(grid["y1"], Y0 + ROWS * CH), f"{grid['y1']} vs {Y0 + ROWS * CH}")
check("格宽由外框跨度除以 12", near(grid["cw"], CW, 0.5), grid["cw"])
check("格高由外框跨度除以 10", near(grid["ch"], CH, 0.5), grid["ch"])
check("竖线全部命中", grid["vertical_hits"] == COLS + 1, grid["vertical_hits"])
check("横线全部命中", grid["horizontal_hits"] == ROWS + 1, grid["horizontal_hits"])

shifted = grid_case(X0 + 80, Y0 + 40, CW, CH)
shifted_grid = detect_warehouse_grid(shifted)
check("整体平移后左边界跟着移动", near(shifted_grid["x0"], X0 + 80), shifted_grid["x0"])
check("整体平移后上边界跟着移动", near(shifted_grid["y0"], Y0 + 40), shifted_grid["y0"])

for thickness in (1, 4):
    thick = detect_warehouse_grid(grid_case(X0, Y0, CW, CH, thickness=thickness))
    check(f"边框粗细 {thickness} 像素仍能检出", near(thick["x0"], X0) and near(thick["y0"], Y0),
          f"{thick['x0']},{thick['y0']}")

for label, cw, ch in (("窄格", 60, 60), ("宽格", 68, 70)):
    other = detect_warehouse_grid(grid_case(X0, Y0, cw, ch))
    check(f"{label}尺寸按自身跨度还原", near(other["cw"], cw, 0.5) and near(other["ch"], ch, 0.5),
          f"{other['cw']},{other['ch']}")

only_box = grid_case(X0, Y0, CW, CH, vertical=(0, COLS), horizontal=(0, ROWS))
try:
    detect_warehouse_grid(only_box)
    check("命中线不足时拒绝输出网格", False, "未抛出")
except RuntimeError:
    check("命中线不足时拒绝输出网格", True, "")

right_side = grid_case(1300, Y0, CW, CH)
try:
    detect_warehouse_grid(right_side)
    check("网格落在搜索区之外时不误检", False, "未抛出")
except RuntimeError:
    check("网格落在搜索区之外时不误检", True, "")


# ---------- 二、格子占用色分割 ----------

def sparse(items):
    img, draw = new_canvas()
    draw_grid(draw)
    for rect, color, border in items:
        filled(draw, rect, color, border)
    return img


white_pair = sparse([((0, 0, 0, 1), WHITE, None)])
found = cell_items(white_pair, detect_warehouse_grid(white_pair))
check("同色相邻格合并为一件", len(found) == 1, len(found))
check("合并后按外接矩形计格", found[0]["cells"] == [1, 2], found[0]["cells"])
check("白色底板判为品质不确定", found[0]["quality"] == "unknown", found[0]["quality"])

gray_red_border = sparse([((2, 2, 3, 3), GRAY, RED)])
found = cell_items(gray_red_border, detect_warehouse_grid(gray_red_border))
check("灰色底板加红边框仍判为不确定", len(found) == 1 and found[0]["quality"] == "unknown",
      found[0]["quality"] if found else "无物品")

big = sparse([((4, 6, 4, 6), GREEN, None)])
img, draw = new_canvas()
draw_grid(draw)
filled(draw, (4, 6, 4, 6), GREEN)
filled(draw, (5, 5, 5, 5), RED)
found = cell_items(img, detect_warehouse_grid(img))
check("大块物品内部异色格并回外层", len(found) == 1, len(found))
check("并回后仍按整块矩形计格", found[0]["cells"] == [53, 54, 55, 65, 66, 67, 77, 78, 79], found[0]["cells"])
check("并回后品质取外层底板色", found[0]["quality"] == "C", found[0]["quality"])

twins = sparse([((8, 8, 8, 8), BLUE, None), ((8, 8, 9, 9), BLUE, None)])
found = cell_items(twins, detect_warehouse_grid(twins))
check("同色相邻两件合并为一个候选区域", len(found) == 1 and len(found[0]["cells"]) == 2, found)
check("合并区域保留待人工拆分", found[0]["rect"] == {"r1": 8, "r2": 8, "c1": 8, "c2": 9}, found[0]["rect"])

for label, color, want in (("红", RED, "Z"), ("黄", YELLOW, "S"), ("绿", GREEN, "C"),
                           ("蓝", BLUE, "B"), ("紫", PURPLE, "A"), ("白", WHITE, "unknown")):
    one = sparse([((0, 0, 0, 0), color, None)])
    got = cell_items(one, detect_warehouse_grid(one))
    check(f"{label}色底板判为 {want}", got and got[0]["quality"] == want, got[0]["quality"] if got else "无")

check("暗色空格判为空", color_quality(BG) == "empty", color_quality(BG))


# ---------- 三、边框连通域分割 ----------

def dense(items, inner=None):
    img, draw = new_canvas()
    draw_grid(draw)
    for rect, color in items:
        bordered(draw, rect, color)
    if inner:
        for rect, color, inset in inner:
            bordered(draw, rect, color, width=4, inset=inset)
    return img


dense_items = [
    ((0, 0, 0, 0), RED),
    ((0, 0, 2, 3), YELLOW),
    ((2, 3, 5, 6), PURPLE),
    ((5, 5, 0, 1), BLUE),
    ((7, 7, 3, 4), GREEN),
    ((8, 9, 8, 11), WHITE),
]
img = dense(dense_items, inner=[((2, 3, 5, 6), WHITE, 24)])
def rect_key(item):
    r = item["rect"]
    return (r["r1"], r["r2"], r["c1"], r["c2"])


with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "dense.png"
    img.save(path)
    out = Path(tmp) / "out"
    report = recognize(path, out)
    check("密集箱体按边框分割出六件", report["item_count"] == 6, report["item_count"])
    by_rect = {rect_key(i): i for i in report["items"]}
    want = {r for r, _ in dense_items}
    check("边框分割的格位与绘制一致", set(by_rect) == want, sorted(set(by_rect) ^ want))
    check("内层图标边框不单独成件", len(report["items"]) == len(dense_items), len(report["items"]))
    for rect, color in dense_items:
        item = by_rect.get(rect)
        quality = item["quality"] if item else None
        check(f"格位 {rect} 的边框色判为 {color}", quality == EXPECTED_BORDER_QUALITY[color], quality)
        shape = item["shape"] if item else None
        want_shape = f"{rect[3] - rect[2] + 1}x{rect[1] - rect[0] + 1}"
        check(f"格位 {rect} 的形状记为 {want_shape}", shape == want_shape, shape)
    check("报告写出网格参数", report["grid"]["cols"] == COLS and report["grid"]["rows"] == ROWS, report["grid"])
    check("每件都写出裁剪图", all((out / "items" / f"{i['id']:03d}.png").exists() for i in report["items"]), "")
    check("裁剪图路径写进报告", all(i.get("icon_crop") for i in report["items"]), "")
    check("报告可序列化为 JSON", json.dumps(report, ensure_ascii=False) is not None, "")

sparse_img = sparse([((0, 0, 0, 0), GREEN, None), ((3, 3, 3, 4), RED, None)])
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "sparse.png"
    sparse_img.save(path)
    report = recognize(path, Path(tmp) / "out")
    check("边框不足五件时改走格子占用色", report["item_count"] == 2, report["item_count"])
    check("格子占用色给出品质", sorted(i["quality"] for i in report["items"]) == ["C", "Z"],
          [i["quality"] for i in report["items"]])

check("白边框采样判为不确定", border_quality(Image.new("RGB", (40, 40), BG)) == "unknown", "")
bordered_crop = Image.new("RGB", (40, 40), BG)
ImageDraw.Draw(bordered_crop).rectangle([2, 2, 37, 37], outline=RED, width=4)
check("红边框采样判为 Z", border_quality(bordered_crop) == "Z", border_quality(bordered_crop))


bad = [r for r in results if not r[1]]
for name, ok, detail in results:
    print(" ", f"[{name}]" if ok else f"[{name} FAILED]", detail)
print(f"recognize_box.test.py: {len(results) - len(bad)}/{len(results)} checks passed")
raise SystemExit(1 if bad else 0)
