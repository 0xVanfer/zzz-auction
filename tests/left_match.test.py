#!/usr/bin/env python3
"""只使用左侧箱体的模板匹配校验。"""
import json
from pathlib import Path
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from match_left import load_templates, match  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


templates = load_templates()
expected = ["tpl-001-gold-vessel", "tpl-002-purple-wand", "tpl-003-green-leaf", "tpl-004-green-boot"]
expected_values = [1800000, 39000, 400, 300]
expected_shapes = ["3x3", "1x1", "2x1", "2x1"]

for i, (tid, value, shape) in enumerate(zip(expected, expected_values, expected_shapes), 1):
    query = Image.open(ROOT / "tests/fixtures/left-match" / f"query-{i}.png").convert("RGB")
    result = match(query, templates)
    check(f"query-{i} 命中 {tid}", result["template"] == tid, result["template"])
    check(f"query-{i} 单价 {value}", result["value"] == value, result["value"])
    check(f"query-{i} 分数不低于 0.95", result["score"] >= 0.95, result["score"])
    check(f"query-{i} 领先第二不低于 0.15", result["margin"] >= 0.15, result["margin"])
    check(f"query-{i} 自动接受", result["accepted"], result)
    same = match(query, templates, shape=shape)
    check(f"query-{i} 同轮廓 {shape} 仍自动接受", same["accepted"] and same["same_shape"], same)
    cross = match(query, templates, shape="4x2")
    check(f"query-{i} 跨轮廓不接受", cross["accepted"] is False and cross["same_shape"] is False, cross)

# 红色动画物品不自动接受，强制人工复核
red_template = dict(templates[0], quality="Z")
red = match(Image.open(ROOT / "tests/fixtures/left-match/query-1.png").convert("RGB"), [red_template, *templates[1:]])
check("红色品质强制人工复核", red["needs_review"] is True and red["accepted"] is False, red)

# 同图多模板时第一名不唯一，不接受
first = Image.open(ROOT / "tests/fixtures/left-match/query-1.png").convert("RGB")
twin = match(first, [templates[0], dict(templates[0], id="tpl-twin")])
check("同分不唯一不接受", twin["accepted"] is False and twin["margin"] < 0.15, twin)

# 分数低于接受线不接受
noise = Image.new("RGB", (128, 128), (12, 200, 90))
low = match(noise, templates)
check("低分不接受", low["accepted"] is False and low["score"] < 0.90, low)
check("分数可序列化为合法 JSON", json.dumps(low, allow_nan=False) is not None, low["score"])

bad = [r for r in results if not r[1]]
for name, ok, detail in results:
    print(" ", f"[{name}]" if ok else f"[{name} FAILED]", detail)
print(f"left_match.test.py: {len(results) - len(bad)}/{len(results)} checks passed")
raise SystemExit(1 if bad else 0)
