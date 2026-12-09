/* 估值下限的严格审计：朝向判定、无解解释与模型不变量。 */
const { createEnv, vm } = require('./dom.mock');

const env = createEnv();
const results = [];

const probe = `
setTimeout(() => {
  const check = (name, ok, detail) => globalThis.__conflict.push([name, !!ok, detail]);
  const reg = (id, r1, r2, c1, c2, o = {}) => ({
    id, rect: { r1, r2, c1, c2 },
    category: o.category || 'all', quality: o.quality || 'all',
    shape: o.shape || ((r2 - r1 + 1) * (c2 - c1 + 1) > 1 ? (c2 - c1 + 1) + 'x' + (r2 - r1 + 1) : 'unknown'),
    value: o.value || 0, appliedId: o.appliedId || null
  });
  const row = (id, group, value, o = {}) => ({ id, group, value, count: o.count || 0, total: o.total || 0, avg: o.avg || 0, perCells: o.perCells || 0 });
  const apply = (regs, rows) => {
    regions = regs.map(r => Object.assign({}, r, { rect: Object.assign({}, r.rect) }));
    statRows = rows.map(r => Object.assign({}, r));
    statSeq = 100;
    bumpRegionsVersion();
    renderStatRows();
  };
  const note = r => lowerConflictNote(r.conflict);
  const kinds = () => { if (!lowerKinds) buildLowerKinds(); return lowerKinds; };

  /* ---------- 朝向：固定轮廓只认同一个朝向 ---------- */
  ['1x2', '2x1', '2x3', '3x2', '3x4', '4x3', '2x2', '3x3'].forEach(s => {
    const d = shapeDims(s);
    apply([reg(1, 0, d.h - 1, 0, d.w - 1)], []);
    const shapes = Array.from(new Set(regionMatches(regions[0]).map(x => x.shape)));
    check('固定轮廓 ' + s + ' 只认同朝向', shapes.length === 1 && shapes[0] === s, shapes.join(','));
    check('固定轮廓 ' + s + ' 的可用形状唯一', JSON.stringify(regionShapeOptions(regions[0], 120)) ===
      JSON.stringify([{ w: d.w, h: d.h }]), JSON.stringify(regionShapeOptions(regions[0], 120)));
  });
  /* 轮廓不固定的单格标记：向右向下都能延伸，两个朝向都是候选 */
  apply([reg(1, 0, 0, 0, 0)], []);
  const open = new Set(regionMatches(regions[0]).map(x => x.shape));
  check('未固定单格保留两个朝向', open.has('1x2') && open.has('2x1'), Array.from(open).join(','));
  /* 单格固定成 1×1：只剩 1×1 */
  apply([reg(1, 0, 0, 0, 0, { shape: '1x1' })], []);
  const fixed = new Set(regionMatches(regions[0]).map(x => x.shape));
  check('单格固定成 1×1 只剩 1×1', fixed.size === 1 && fixed.has('1x1'), Array.from(fixed).join(','));
  /* 模型也不认旋转：2×1 的 A 品质标记配「A 共 1 件」，解里只能是 2×1 */
  apply([reg(1, 0, 0, 0, 1, { quality: 'A' })], [row(1, 'quality', 'A', { count: 1 })]);
  const sol = solveLowerBound(false);
  const picked = [];
  if (sol.x) sol.x.forEach((v, i) => { if (Math.round(v) > 0) picked.push([kinds()[i].shape, Math.round(v)]); });
  check('模型按朝向取物品', picked.length === 1 && picked[0][0] === '2x1', JSON.stringify(picked));

  /* ---------- 无解必须说清楚是哪几条打架 ---------- */
  const conflicts = [
    ['Z 超过上限', [], [row(1, 'quality', 'Z', { count: 5 })], ['Z 品质', '最多 4 件']],
    ['总件数超过上限', [], [row(1, 'quality', 'A', { count: 46 })], ['总件数最多 45 件']],
    ['箱体比统计表多', [reg(1, 0, 0, 0, 0, { quality: 'A' }), reg(2, 0, 0, 1, 1, { quality: 'A' })],
      [row(1, 'quality', 'A', { count: 1 })], ['箱体里', '填了 1 件']],
    ['占格超过箱体', [], [row(1, 'shape', '9', { count: 20 })], ['箱体一共只有 120 格']],
    ['单件格数超过箱体', [], [row(1, 'quality', 'A', { count: 5, perCells: 30 })], ['箱体一共只有 120 格']],
    ['箱体 Z 超过上限', [reg(1, 0, 0, 0, 0, { quality: 'Z' }), reg(2, 0, 0, 1, 1, { quality: 'Z' }),
      reg(3, 0, 0, 2, 2, { quality: 'Z' }), reg(4, 0, 0, 3, 3, { quality: 'Z' }),
      reg(5, 0, 0, 4, 4, { quality: 'Z' })], [], ['Z 品质最多 4 件']],
    ['占格行与品质行打架', [], [row(1, 'shape', '12', { count: 9 }), row(2, 'quality', 'C', { count: 40 })],
      ['占 12 格', 'C 品质']]
  ];
  conflicts.forEach(([name, regs, rows, words]) => {
    [true, false].forEach(fill => {
      apply(regs, rows);
      const r = solveLowerBound(fill);
      const text = note(r);
      check(name + (fill ? '（填满）' : '（不填满）'),
        r.infeasible && words.every(w => text.indexOf(w) >= 0), r.infeasible ? text : '可行 ' + r.v);
    });
  });

  /* ---------- 不变量 ---------- */
  const scenarios = [
    ['空', [], []],
    ['单格', [reg(1, 0, 0, 0, 0)], []],
    ['两件 A', [reg(1, 0, 0, 0, 0, { quality: 'A' }), reg(2, 0, 0, 1, 1, { quality: 'A' })], []],
    ['A 三件', [], [row(1, 'quality', 'A', { count: 3 })]],
    ['A 总价值', [], [row(1, 'quality', 'A', { total: 500000 })]],
    ['占格 4 两件', [], [row(1, 'shape', '4', { count: 2 })]],
    ['占格 12 八件', [], [row(1, 'shape', '12', { count: 8 })]],
    ['珠宝两件', [], [row(1, 'category', '珠宝饰品', { count: 2 })]],
    ['A 三件单件两格', [], [row(1, 'quality', 'A', { count: 3, perCells: 2 })]],
    ['A 两行', [], [row(1, 'quality', 'A', { count: 2 }), row(2, 'quality', 'A', { count: 2 })]],
    ['箱体 A 三件配两行', [reg(1, 0, 0, 0, 0, { quality: 'A' }), reg(2, 0, 0, 1, 1, { quality: 'A' }),
      reg(3, 0, 0, 2, 2, { quality: 'A' })], [row(1, 'quality', 'A', { count: 2 }), row(2, 'quality', 'A', { count: 2 })]],
    ['九件 3×3', Array.from({ length: 9 }, (_, i) =>
      reg(i + 1, Math.floor(i / 3) * 3, Math.floor(i / 3) * 3 + 2, (i % 3) * 3, (i % 3) * 3 + 2)), []]
  ];
  const boxOnly = ['boxShape', 'resolved', 'manual'];
  const noItemCase = () => {
    /* 图鉴里没有「珠宝饰品 3×2」：这条约束本身就不成立，必须说清楚是图鉴里没有这件东西 */
    apply([reg(1, 0, 1, 0, 2, { category: '珠宝饰品' })], []);
    const r = solveLowerBound(true);
    check('图鉴里没有的组合要说清楚', r.infeasible && note(r).indexOf('图鉴里没有') >= 0, note(r));
  };
  noItemCase();
  scenarios.forEach(([name, regs, rows]) => {
    [true, false].forEach(fill => {
      apply(regs, rows);
      const r = solveLowerBound(fill);
      if (r.infeasible) {
        const kindsIn = (r.conflict || []).map(t => t && t.kind);
        check(name + ' 无解时冲突里有据可查', kindsIn.some(k => boxOnly.indexOf(k) < 0), kindsIn.join(','));
        return;
      }
      check(name + ' 可行时占格不超过箱体', r.x === null || (() => {
        let cells = 0;
        r.x.forEach((v, i) => { cells += Math.round(v) * kinds()[i].cells; });
        return cells <= 120;
      })(), '');
    });
    apply(regs, rows);
    const full = solveLowerBound(true), part = solveLowerBound(false);
    if (!full.infeasible && !part.infeasible && full.v !== null && part.v !== null) {
      check(name + ' 填满不低于不填满', full.v >= part.v - 1e-6, part.v + ' -> ' + full.v);
    }
  });

  /* 统计表隐含的占格会把填满区间撑大，不凭空报无解 */
  apply([], [row(1, 'shape', '12', { count: 8 })]);
  check('占格 12 八件把区间撑到 96', lowerFillCells() === 96, lowerFillCells());
  apply([], [row(1, 'quality', 'A', { count: 3, perCells: 2 })]);
  check('单件格数不撑大区间', lowerFillCells() === 84, lowerFillCells());
  apply([], [row(1, 'shape', '9', { count: 20 })]);
  check('超过箱体时区间照实给出', lowerFillCells() === 180, lowerFillCells());

  /* 同一品质多行时按合并件数判饱和 */
  apply([reg(1, 0, 0, 0, 0, { quality: 'A' }), reg(2, 0, 0, 1, 1, { quality: 'A' }),
    reg(3, 0, 0, 2, 2, { quality: 'A' })], [row(1, 'quality', 'A', { count: 2 }), row(2, 'quality', 'A', { count: 2 })]);
  check('两行合计 4 件未饱和', saturatedQualities().A === undefined, JSON.stringify(saturatedQualities()));
  apply([reg(1, 0, 0, 0, 0, { quality: 'A' }), reg(2, 0, 0, 1, 1, { quality: 'A' }),
    reg(3, 0, 0, 2, 2, { quality: 'A' }), reg(4, 0, 0, 3, 3, { quality: 'A' })],
    [row(1, 'quality', 'A', { count: 2 }), row(2, 'quality', 'A', { count: 2 })]);
  check('两行合计 4 件已饱和', saturatedQualities().A === 4, JSON.stringify(saturatedQualities()));

  /* ---------- 随机场景：三条不变量 ---------- */
  let seed = 20261207;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const quals = ['all', 'C', 'B', 'A', 'S', 'Z'];
  const cats = ['all', '工业物资', '战术装备', '收藏纪念', '日用服饰', '珠宝饰品', '音像文件'];
  const shapeVals = ['1', '2', '4', '6', '9', '12'];
  let fuzzBad = 0, fuzzDone = 0;
  for (let round = 0; round < 24; round++) {
    const regs = [];
    const used = [];
    for (let i = 0; i < 8; i++) {
      if (rnd(3) === 0) continue;
      const slotRow = Math.floor(i / 4), slotCol = i % 4;
      const w = 1 + rnd(3), h = 1 + rnd(3);
      const r1 = slotRow * 3, c1 = slotCol * 3;
      if (r1 + h > ROWS || c1 + w > COLS) continue;
      used.push(i);
      regs.push(reg(i + 1, r1, r1 + h - 1, c1, c1 + w - 1, {
        quality: quals[rnd(quals.length)], category: cats[rnd(cats.length)]
      }));
    }
    const rows = [];
    const rowCount = rnd(4);
    for (let j = 0; j < rowCount; j++) {
      const g = rnd(3);
      const group = g === 0 ? 'quality' : (g === 1 ? 'category' : 'shape');
      const value = group === 'quality' ? ['C', 'B', 'A', 'S', 'Z'][rnd(5)]
        : (group === 'category' ? cats[1 + rnd(6)] : shapeVals[rnd(shapeVals.length)]);
      const o = {};
      if (rnd(2) === 0) o.count = 1 + rnd(5);
      else o.total = 50000 * (1 + rnd(8));
      if (group !== 'shape' && rnd(3) === 0) o.perCells = 1 + rnd(4);
      rows.push(row(j + 1, group, value, o));
    }
    [true, false].forEach(fill => {
      apply(regs, rows);
      const r = solveLowerBound(fill);
      fuzzDone++;
      if (r.infeasible) {
        const kindsIn = (r.conflict || []).map(t => t && t.kind);
        if (!kindsIn.some(k => boxOnly.indexOf(k) < 0)) { fuzzBad++; check('随机无解必须有据可查', false, kindsIn.join(',')); }
        if (!note(r) || note(r).indexOf('无解：') !== 0) { fuzzBad++; check('随机无解必须给解释', false, note(r)); }
        return;
      }
      if (r.x) {
        let cells = 0;
        r.x.forEach((v, i) => { cells += Math.round(v) * kinds()[i].cells; });
        if (cells > 120) { fuzzBad++; check('随机解占格不超过箱体', false, String(cells)); }
      }
    });
    apply(regs, rows);
    const full = solveLowerBound(true), part = solveLowerBound(false);
    if (!full.infeasible && !part.infeasible && full.v !== null && part.v !== null && full.v < part.v - 1e-6) {
      fuzzBad++; check('随机填满不低于不填满', false, part.v + ' -> ' + full.v);
    }
  }
  check('随机场景三条不变量都成立', fuzzBad === 0, fuzzBad + ' 项不成立 / ' + fuzzDone + ' 次求解');
}, 60);
`;

env.ctx.__conflict = results;
vm.runInContext(probe, env.ctx);
setTimeout(() => {
  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    console.error('FAIL ' + bad.length);
    process.exitCode = 1;
  } else {
    console.log('conflict.test.js: ' + results.length + ' checks passed');
  }
}, 20000);
