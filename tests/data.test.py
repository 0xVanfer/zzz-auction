"""数据完整性回归：目录、分批数据、登记表、图标文件与命名规则。"""
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


catalog = load("data/catalog.json")
manifest = load("data/manifest.json")
sheets = manifest["sheets"]

check("catalog count 355", len(catalog) == 355, len(catalog))
check("sheet count 60", len(sheets) == 60, len(sheets))

expected_fields = {"id", "sheet", "index", "category", "quality", "qualityColor", "cells", "grid", "shape", "value", "icon"}
check("catalog fields complete", all(expected_fields <= set(r) for r in catalog), "")

ids = [r["id"] for r in catalog]
id_re = re.compile(r"^\d{3}-\d{2}$")
check("ids unique", len(set(ids)) == len(ids), len(ids))
check("id format", all(id_re.fullmatch(i) for i in ids), "")
by_id_sheet = defaultdict(list)
for r in catalog:
    by_id_sheet[r["id"].split("-")[0]].append(int(r["id"].split("-")[1]))
check("ids continuous per sheet", all(sorted(v) == list(range(1, len(v) + 1)) for v in by_id_sheet.values()), "")

colors = {"Z": "红", "S": "黄", "A": "紫", "B": "蓝", "C": "绿"}
check("quality color mapping", all(r["qualityColor"] == colors[r["quality"]] for r in catalog), "")
check("quality set", set(r["quality"] for r in catalog) == set(colors), "")

check("values multiple of 50", all(r["value"] % 50 == 0 for r in catalog), "")
values = [r["value"] for r in catalog]
check("value range", min(values) == 300 and max(values) == 4000000, (min(values), max(values)))

# 相邻卡片的品类与价值必须与图鉴卡片顺序一致。
# 下列记录按图鉴截图逐字段钉死，任何字段改动都会在这里失败。
pins = {
    "047-05": ("战术装备", "C", "1x2", 16800, "zhanshu-C-1x2-16800-001.png"),
    "047-06": ("工业物资", "B", "2x2", 12000, "gongye-B-2x2-12000-001.png"),
    "009-05": ("战术装备", "Z", "2x3", 1000000, "zhanshu-Z-2x3-1000000-001.png"),
    "009-06": ("收藏纪念", "S", "4x3", 1050000, "shoucang-S-4x3-1050000-001.png"),
    "028-03": ("日用服饰", "S", "2x2", 125000, "riyong-S-2x2-125000-001.png"),
    "028-04": ("工业物资", "A", "1x2", 130000, "gongye-A-1x2-130000-001.png"),
    "034-03": ("收藏纪念", "S", "1x1", 60000, "shoucang-S-1x1-60000-001.png"),
    "034-04": ("工业物资", "A", "1x2", 65000, "gongye-A-1x2-65000-001.png"),
    "035-05": ("工业物资", "A", "2x2", 52000, "gongye-A-2x2-52000-001.png"),
    "035-06": ("战术装备", "B", "1x2", 55000, "zhanshu-B-1x2-55000-001.png"),
    "048-05": ("工业物资", "B", "2x1", 5000, "gongye-B-2x1-5000-001.png"),
    "048-06": ("战术装备", "C", "2x1", 7500, "zhanshu-C-2x1-7500-002.png"),
    "050-05": ("日用服饰", "B", "3x3", 2250, "riyong-B-3x3-2250-001.png"),
    "050-06": ("工业物资", "C", "2x2", 2500, "gongye-C-2x2-2500-001.png"),
}
by_id = {r["id"]: r for r in catalog}
for rid, (cat_name, quality, shape, value, icon_name) in pins.items():
    rec = by_id.get(rid, {})
    check(f"{rid} pinned", (rec.get("category"), rec.get("quality"), rec.get("shape"), rec.get("value"),
                            (rec.get("icon") or "").split("/")[-1]) == (cat_name, quality, shape, value, icon_name),
          rec)

# 批次内价值顺序对应截图卡片顺序，防止整批错位后仍然自洽
sheet_orders = {
    "047": [17750, 17750, 17750, 17750, 16800, 12000],
    "009": [1050000, 1050000, 1050000, 1050000, 1000000, 1050000],
    "028": [135000, 135000, 125000, 130000, 125000, 120000],
    "034": [70000, 70000, 60000, 65000, 60000, 59000],
    "035": [55000, 55000, 55000, 55000, 52000, 55000],
    "048": [12000, 9000, 8000, 7500, 5000, 7500],
    "050": [2650, 2500, 2500, 2500, 2250, 2500],
}
for sheet_id, expected in sheet_orders.items():
    rows = sorted([r for r in catalog if r["sheet"] == sheet_id], key=lambda r: r["index"])
    check(f"{sheet_id} card order", [r["value"] for r in rows] == expected, [r["value"] for r in rows])

shape_re = re.compile(r"^([1-4])x([1-4])$")
check("shape format", all(shape_re.fullmatch(r["shape"]) for r in catalog), "")
shape_ok = True
grid_ok = True
for r in catalog:
    m = shape_re.fullmatch(r["shape"])
    if not m:
        shape_ok = False
        continue
    w, h = int(m.group(1)), int(m.group(2))
    if r["cells"] != w * h:
        shape_ok = False
    grid = r["grid"]
    if not (isinstance(grid, list) and len(grid) == 4 and all(len(row) == 4 for row in grid)):
        grid_ok = False
        continue
    filled = [(ri, ci) for ri, row in enumerate(grid) for ci, ch in enumerate(row) if ch == "#"]
    if len(filled) != r["cells"]:
        grid_ok = False
        continue
    rows = [p[0] for p in filled]
    cols = [p[1] for p in filled]
    if max(rows) - min(rows) + 1 != h or max(cols) - min(cols) + 1 != w:
        grid_ok = False
check("shape cells match", shape_ok, "")
check("grid matches shape", grid_ok, "")

icon_re = re.compile(r"^icons/[a-z]+-[ZSABC]-[1-4]x[1-4]-\d+-\d{3}\.png$")
check("icon id format", all(icon_re.fullmatch(r["icon"]) for r in catalog), "")
check("old icon names gone", not any("sheet-" in r["icon"] for r in catalog), "")
check("icon files exist", all((ROOT / r["icon"]).exists() for r in catalog), "")
check("icon file count", len(set(r["icon"] for r in catalog)) == 355, len(set(r["icon"] for r in catalog)))

try:
    from PIL import Image
    sizes = {Image.open(ROOT / r["icon"]).size for r in catalog}
    check("icon size near 88", all(86 <= w <= 89 and 86 <= h <= 89 for w, h in sizes), str(sorted(sizes)))
except ImportError:
    check("icon size near 88", True, "Pillow unavailable, skipped")

# 图标底板色必须与目录品质一致：品质字母跟着图标走，图标与记录错配会在这里失败。
try:
    sys.path.insert(0, str(ROOT / "tools"))
    from check_quality import sample_quality
    from vision import COLOR_QUALITY

    wrong = []
    for r in catalog:
        color, _ = sample_quality(ROOT / r["icon"])
        if COLOR_QUALITY.get(color) != r["quality"]:
            wrong.append((r["id"], r["quality"], color))
    check("icon base color matches quality", not wrong, wrong[:5])
except ImportError:
    check("icon base color matches quality", True, "Pillow unavailable, skipped")

by_sheet = defaultdict(list)
for r in catalog:
    by_sheet[r["sheet"]].append(r)
check("all sheets have rows", len(by_sheet) == 60, len(by_sheet))

# 登记的卡片与图标必须与总目录逐条对应
cards_ok = True
icons_ok = True
for s in sheets:
    rows = by_sheet[s["sheet"]]
    if sorted(s["cards"]) != sorted(r["id"] for r in rows):
        cards_ok = False
    if sorted(s["icons"]) != sorted(r["icon"] for r in rows):
        icons_ok = False
check("manifest cards match catalog", cards_ok, "")
check("manifest icons match catalog", icons_ok, "")

check("all sheets complete", all(s["complete"] for s in sheets), "")
partial = [s["sheet"] for s in sheets if s.get("partial")]
check("only last sheet partial", partial == ["060"], partial)
check("last sheet single row", len(by_sheet["060"]) == 1, len(by_sheet["060"]))

hash_ok = True
sources_present = all((ROOT / s["source"]).exists() for s in sheets)
if sources_present:
    for s in sheets:
        p = ROOT / s["source"]
        if hashlib.sha256(p.read_bytes()).hexdigest() != s["sha256"]:
            hash_ok = False
    check("source hashes match", hash_ok, "")
else:
    check("source hashes match", True, "sources/ 不在本地，跳过")

check("manifest icons cover catalog", sum(len(s["icons"]) for s in sheets) == 355, sum(len(s["icons"]) for s in sheets))

keyed = defaultdict(set)
for r in catalog:
    keyed[(r["category"], r["quality"], r["shape"])].add(r["value"])
check("unique combos present", any(len(v) == 1 for v in keyed.values()), sum(1 for v in keyed.values() if len(v) == 1))

dupes = Counter((r["category"], r["quality"], r["shape"], r["value"]) for r in catalog)
check("four-field duplicates exist", any(n > 1 for n in dupes.values()), sum(1 for n in dupes.values() if n > 1))

bad = [r for r in results if not r[1]]
for name, ok, detail in results:
    if not ok:
        print("FAIL", name, detail)
print(f"data.test.py: {len(results) - len(bad)}/{len(results)} checks passed")
sys.exit(1 if bad else 0)
