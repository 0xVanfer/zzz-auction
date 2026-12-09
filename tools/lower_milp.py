#!/usr/bin/env python3
"""按统计表给出的件数与占格数，求仓库总价值的最低值。

这是与页面求解器无关的独立实现，用整数规划直接对图鉴条目求解，
用于交叉核对页面下限模型的结果。

用法：
    python3 tools/lower_milp.py
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
CELLS = {"1x1": 1, "1x2": 2, "2x1": 2, "2x2": 4, "2x3": 6, "3x2": 6, "3x3": 9, "3x4": 12, "4x2": 8, "4x3": 12}

_groups: dict[tuple[str, str, str], list[int]] = defaultdict(list)
for _item in CATALOG:
    _groups[(_item["category"], _item["quality"], _item["shape"])].append(int(_item["value"]))
KEYS = list(_groups)
COST = np.array([min(_groups[k]) for k in KEYS], dtype=float)
CELLS_OF_KEY = np.array([CELLS.get(k[2], 0) for k in KEYS], dtype=float)


def solve(categories=None, quality_cells=None, fixed_value=0, fixed_cells=0):
    """求满足约束的最低总价值。

    categories      {品类: (件数, 占格数 或 None)}，件数与占格数都按等式约束
    quality_cells   {品质: 占格数}，该品质一共占这么多格
    fixed_value     已确定物品的价值，不参与优化，直接计入结果
    fixed_cells     已确定物品占的格数，从品质占格约束里扣除

    返回 {"value": 最低总价值, "counts": {(品类, 品质, 形状): 件数}}。
    约束无解时抛 RuntimeError。
    """
    categories = categories or {}
    quality_cells = quality_cells or {}
    rows, lo, hi = [], [], []
    for category, (count, cells) in categories.items():
        row = np.array([1.0 if key[0] == category else 0.0 for key in KEYS])
        rows.append(row); lo.append(count); hi.append(count)
        if cells is not None:
            row = np.array([CELLS_OF_KEY[i] if key[0] == category else 0.0
                            for i, key in enumerate(KEYS)])
            rows.append(row); lo.append(cells); hi.append(cells)
    for quality, cells in quality_cells.items():
        row = np.array([CELLS_OF_KEY[i] if key[1] == quality else 0.0
                        for i, key in enumerate(KEYS)])
        need = max(0, cells - fixed_cells)
        rows.append(row); lo.append(need); hi.append(need)

    result = milp(
        COST,
        constraints=LinearConstraint(np.array(rows), lo, hi),
        integrality=np.ones(len(KEYS)),
        bounds=Bounds(0, np.inf),
    )
    if not result.success:
        raise RuntimeError(result.message)
    counts = {key: int(round(x)) for key, x in zip(KEYS, result.x) if round(x) > 0}
    value = int(round(result.fun)) + fixed_value
    return {"value": value, "counts": counts}


if __name__ == "__main__":
    demo = solve(categories={"工业物资": (11, 41), "日用服饰": (8, None)},
                 quality_cells={"S": 26})
    print(demo["value"], demo["counts"])
