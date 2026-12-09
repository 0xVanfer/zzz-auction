"""按品类、品质、轮廓、价值与序号重命名全部图标，并同步 catalog、分批数据与 manifest。

图标 ID 形如 gongye-Z-3x2-4000000-001.png，序号用于区分四字段相同的多件藏品。
重复运行安全：已是目标路径的条目不重复改名。改名分两步执行，先把待改文件移到临时名再落到目标名，
因此字段互换后目标名与另一条记录旧名重名时也不会冲突。截图识别后先人工补齐字段，再运行本脚本。
"""

import json
import os
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
ICONS = ROOT / 'icons'

SLUG = {
    '工业物资': 'gongye',
    '战术装备': 'zhanshu',
    '收藏纪念': 'shoucang',
    '日用服饰': 'riyong',
    '珠宝饰品': 'zhubao',
    '音像文件': 'yinxiang',
}

catalog = json.loads((DATA / 'catalog.json').read_text(encoding='utf-8'))
counts = Counter()
mapping = {}

for rec in catalog:
    cat = SLUG[rec['category']]
    key = (cat, rec['quality'], rec['shape'], int(rec['value']))
    counts[key] += 1
    name = f"{cat}-{rec['quality']}-{rec['shape']}-{rec['value']}-{counts[key]:03d}.png"
    new = f'icons/{name}'
    old = rec['icon']
    if old != new:
        mapping[old] = new
    rec['icon'] = new

# 两阶段改名：先把所有待改文件移到临时名，再落到目标名。
# 字段互换时目标名可能正是另一条记录当前的名字，单阶段改名会撞名或覆盖。
staged = []
for i, (old, new) in enumerate(mapping.items()):
    oldp = ROOT / old
    assert oldp.exists(), f'missing source icon: {old}'
    tmp = ICONS / f'__rename_{i:03d}.png'
    assert not tmp.exists(), f'temporary already exists: {tmp}'
    os.rename(oldp, tmp)
    old4x = oldp.with_name(oldp.stem + '@4x.png')
    tmp4x = tmp.with_name(tmp.stem + '@4x.png')
    if old4x.exists():
        os.rename(old4x, tmp4x)
    staged.append((tmp, tmp4x, new))

for tmp, tmp4x, new in staged:
    newp = ROOT / new
    assert not newp.exists(), f'target already exists: {new}'
    os.rename(tmp, newp)
    if tmp4x.exists():
        new4x = newp.with_name(newp.stem + '@4x.png')
        assert not new4x.exists(), f'target already exists: {new4x}'
        os.rename(tmp4x, new4x)

(DATA / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

by_id = {r['id']: r['icon'] for r in catalog}
for path in sorted(DATA.glob('sheet-*.json')):
    rows = json.loads(path.read_text(encoding='utf-8'))
    for row in rows:
        assert row['id'] in by_id, f'unknown sheet record: {row["id"]}'
        row['icon'] = by_id[row['id']]
    path.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

mpath = DATA / 'manifest.json'
manifest = json.loads(mpath.read_text(encoding='utf-8'))
for sheet in manifest['sheets']:
    sheet['icons'] = [by_id[card] for card in sheet['cards']]
mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

print(f'renamed {len(mapping)} icons; total {len(catalog)} records')
print('samples:', [r['icon'] for r in catalog[:3]])
print('duplicate samples:', [r['icon'] for r in catalog if r['icon'].endswith('-002.png')][:3])
