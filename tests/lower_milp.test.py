#!/usr/bin/env python3
"""独立下限求解回归：约束满足、信息增加单调不降、闭式解与无解分支。"""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from lower_milp import CATALOG, CELLS, KEYS, solve  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


MIN_VALUE = {}
for item in CATALOG:
    key = (item["category"], item["quality"], item["shape"])
    MIN_VALUE[key] = min(MIN_VALUE.get(key, item["value"]), item["value"])


def total_value(counts, fixed_value=0):
    return sum(n * MIN_VALUE[key] for key, n in counts.items()) + fixed_value


# ---------- 一、闭式解 ----------
single = solve(categories={"工业物资": (3, None)})
cheapest = min(item["value"] for item in CATALOG if item["category"] == "工业物资")
check("无占格约束时取品类最低价乘件数", single["value"] == 3 * cheapest, f"{single['value']} vs {3 * cheapest}")
check("解里的件数等于约束件数", sum(single["counts"].values()) == 3, single["counts"])


# ---------- 二、约束满足 ----------
categories = {"工业物资": (11, 41), "日用服饰": (8, None)}
quality_cells = {"S": 26}
solved = solve(categories=categories, quality_cells=quality_cells)
check("解为整数", isinstance(solved["value"], int), solved["value"])
check("价值等于解里各件最低价之和", solved["value"] == total_value(solved["counts"]), solved["value"])
check("解只取图鉴里存在的种类", all(key in MIN_VALUE for key in solved["counts"]), sorted(solved["counts"]))

for category, (count, cells) in categories.items():
    got_count = sum(n for key, n in solved["counts"].items() if key[0] == category)
    check(f"{category} 件数等于 {count}", got_count == count, got_count)
    if cells is not None:
        got_cells = sum(n * CELLS[key[2]] for key, n in solved["counts"].items() if key[0] == category)
        check(f"{category} 占格等于 {cells}", got_cells == cells, got_cells)

s_cells = sum(n * CELLS[key[2]] for key, n in solved["counts"].items() if key[1] == "S")
check("S 品质占格等于 26", s_cells == 26, s_cells)


# ---------- 三、信息增加单调不降 ----------
stages = [
    {"categories": {"工业物资": (11, 41)}},
    {"categories": {"工业物资": (11, 41), "日用服饰": (8, None)}},
    {"categories": {"工业物资": (11, 41), "日用服饰": (8, None)},
     "quality_cells": {"S": 26}},
    {"categories": {"工业物资": (11, 41), "日用服饰": (8, None)},
     "quality_cells": {"S": 26}, "fixed_value": 1050000, "fixed_cells": 8},
]
values = [solve(**stage)["value"] for stage in stages]
check("加件数约束后下限不降", values[0] <= values[1], values[:2])
check("加品质占格约束后下限不降", values[1] <= values[2], values[1:3])
check("加已确定物品后下限不降", values[2] <= values[3], values[2:4])
check("已确定物品价值计入结果", values[3] - values[2] >= 0, values[2:4])
fixed_only = solve(categories={"工业物资": (11, 41)}, fixed_value=1050000, fixed_cells=8)
check("已确定物品价值直接计入", fixed_only["value"] == solve(categories={"工业物资": (11, 41)})["value"] + 1050000,
      fixed_only["value"])


# ---------- 四、无解分支 ----------
try:
    solve(categories={"工业物资": (1, 50)})
    check("单件放不下五十格时报无解", False, "未抛出")
except RuntimeError:
    check("单件放不下五十格时报无解", True, "")


bad = [r for r in results if not r[1]]
for name, ok, detail in results:
    print(" ", f"[{name}]" if ok else f"[{name} FAILED]", detail)
print(f"lower_milp.test.py: {len(results) - len(bad)}/{len(results)} checks passed")
raise SystemExit(1 if bad else 0)
