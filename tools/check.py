#!/usr/bin/env python3
"""核对图鉴数据：重复截图、重复藏品、编号遗漏、图标缺失、字段完整性。

用法：python3 tools/check.py
"""
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def load(name):
    p = DATA / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def main():
    mf = load("manifest.json") or {"sheets": []}
    catalog = load("catalog.json") or []
    sheets = mf["sheets"]
    issues = []

    # 1. 截图重复
    hashes, image_ids = defaultdict(list), defaultdict(list)
    for rec in sheets:
        hashes[rec.get("sha256")].append(rec["sheet"])
        if rec.get("imageId"):
            image_ids[rec["imageId"]].append(rec["sheet"])
    for h, ids in hashes.items():
        if len(ids) > 1:
            issues.append(f"截图内容重复：sheet {', '.join(ids)} 哈希相同")
    for iid, ids in image_ids.items():
        if len(ids) > 1:
            issues.append(f"image_id 重复：{iid} 对应 sheet {', '.join(ids)}")

    # 2. 编号连续性
    nums = sorted(int(r["sheet"]) for r in sheets)
    if nums:
        missing = [f"{n:03d}" for n in range(nums[0], nums[-1] + 1) if n not in nums]
        if missing:
            issues.append(f"编号断档：{', '.join(missing)}")
        print(f"截图编号：{nums[0]:03d}-{nums[-1]:03d}，共 {len(nums)} 张")

    # 3. 每张截图应有 6 张卡片；末张仅新唱片可少于 6，需标记 partial
    for rec in sheets:
        n = len(rec.get("cards", []))
        if n != 6 and not rec.get("partial"):
            issues.append(f"sheet-{rec['sheet']} 卡片数为 {n}，应为 6（若仅录入新卡片请标记 partial）")

    # 4. 图标文件存在
    icons = set()
    for rec in sheets:
        for icon in rec.get("icons", []):
            icons.add(icon)
            if not (ROOT / icon).exists():
                issues.append(f"图标缺失：{icon}")
    print(f"已登记图标：{len(icons)} 个")

    # 5. 图鉴条目与登记一致
    cat_ids = {r["id"] for r in catalog}
    reg_ids = {cid for rec in sheets for cid in rec.get("cards", [])}
    only_cat = sorted(cat_ids - reg_ids)
    only_reg = sorted(reg_ids - cat_ids)
    if only_cat:
        issues.append(f"图鉴中有但未登记：{', '.join(only_cat)}")
    if only_reg:
        issues.append(f"已登记但未进图鉴：{', '.join(only_reg)}")
    print(f"图鉴条目：{len(catalog)} 条")

    # 6. 疑似重复藏品（品类+品质+占格+价值 全部相同，提示人工确认）
    sig = defaultdict(list)
    for r in catalog:
        key = (r.get("category"), r.get("quality"), r.get("shape"), r.get("value"))
        sig[key].append(r["id"])
    for key, ids in sig.items():
        if len(ids) > 1:
            print(f"提示 同规格藏品：{key} -> {', '.join(ids)}（可能重复，也可能是同款多件）")

    # 7. 字段完整性
    for r in catalog:
        miss = [k for k in ("category", "quality", "shape", "value", "icon") if not r.get(k)]
        if miss:
            issues.append(f"{r['id']} 字段缺失：{', '.join(miss)}")
        if r.get("quality") and r.get("qualityColor"):
            expect = {"Z": "红", "S": "黄", "A": "紫", "B": "蓝", "C": "绿"}.get(r["quality"])
            if expect and r["qualityColor"] != expect:
                issues.append(f"{r['id']} 品质颜色不符：{r['quality']} 应为 {expect}")

    print()
    if issues:
        print("发现问题：")
        for x in issues:
            print(" -", x)
    else:
        print("未发现重复、遗漏或字段问题。")


if __name__ == "__main__":
    main()
