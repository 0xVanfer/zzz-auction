/* 图鉴全量交叉验证：估值模型说「图鉴里没有」必须真的没有。
   逐条枚举图鉴里存在的品质、轮廓、品类三元组与全部 355 件物品，
   正例不得误报，反例必须报清楚，另外模拟图鉴晚到与随机场景。 */
const { createEnv, vm } = require('./dom.mock');

const env = createEnv();
const results = [];

const probe = `
setTimeout(() => {
  const check = (name, ok, detail) => globalThis.__sweep.push([name, !!ok, detail]);
  clearTimeout(lowerTimer);
  const apply = (regs, rows) => {
    regions = regs.map(r => Object.assign({}, r, { rect: Object.assign({}, r.rect) }));
    statRows = rows.map(r => Object.assign({}, r));
    statSeq = 100;
    bumpRegionsVersion();
  };
  const reg = (shape, o = {}) => {
    const d = shapeDims(shape);
    return { id: 1, rect: { r1: 0, r2: d.h - 1, c1: 0, c2: d.w - 1 },
      category: o.category || 'all', quality: o.quality || 'all',
      shape, value: o.value || 0, appliedId: o.appliedId || null };
  };
  const row = (id, group, value, o = {}) => ({ id, group, value,
    count: o.count || 0, total: o.total || 0, avg: o.avg || 0, perCells: o.perCells || 0 });
  const note = r => lowerConflictNote(r.conflict);
  const kindsIn = r => (r.conflict || []).map(t => t && t.kind);
  const hasNoItem = r => kindsIn(r).indexOf('noItem') >= 0;
  if (!lowerKinds) buildLowerKinds();
  const kindsNow = () => { if (!lowerKinds) buildLowerKinds(); return lowerKinds; };
  const matchItem = (item, cat, q, shape) =>
    (cat === '*' || item.category === cat) && (q === '*' || item.quality === q) &&
    item.shape === shape;
  const exists = (cat, q, shape) => catalog.some(x => matchItem(x, cat, q, shape));

  check('图鉴条数', catalog.length === 355, catalog.length);
  const distinct = new Set(catalog.map(x => [x.category, x.quality, x.shape, x.value].join('|')));
  check('种类表与图鉴同步', kindsNow().length === distinct.size,
    kindsNow().length + '/' + distinct.size);

  const shapes = Array.from(new Set(catalog.map(x => x.shape))).sort();
  const quals = ['C', 'B', 'A', 'S', 'Z'];
  const cats = Array.from(new Set(catalog.map(x => x.category))).sort();
  const failures = [];
  let cases = 0;

  /* ---------- 品质 × 轮廓，固定轮廓区域 ----------
     不填满模式逐格穷举；填满只加一条「总共占 N 格」的等式，
     识别本身与模式无关，另取每种轮廓各一例覆盖两条卡片的求解路径。 */
  quals.forEach(q => shapes.forEach(s => {
    apply([reg(s, { quality: q })], []);
    const r = solveLowerBound(false);
    cases++;
    const ok = exists('*', q, s);
    if (ok && r.infeasible) failures.push('误报 ' + q + ' ' + s + '：' + note(r));
    else if (ok && hasNoItem(r)) failures.push('误报 noItem ' + q + ' ' + s);
    else if (!ok && !(r.infeasible && hasNoItem(r))) failures.push('漏报 ' + q + ' ' + s);
  }));
  shapes.forEach(s => {
    const q = quals.find(v => exists('*', v, s));
    if (!q) return;
    apply([reg(s, { quality: q })], []);
    const r = solveLowerBound(true);
    cases++;
    if (r.infeasible || hasNoItem(r)) failures.push('填满误报 ' + q + ' ' + s + '：' + note(r));
  });
  check('品质×轮廓 ' + cases + ' 例与图鉴一致', failures.length === 0, failures.slice(0, 6).join(' | '));

  /* ---------- 品类 × 品质 × 轮廓 ---------- */
  const catFail = [];
  let catCases = 0;
  const missFillSeen = {};
  cats.forEach(c => quals.forEach(q => shapes.forEach(s => {
    apply([reg(s, { category: c, quality: q })], []);
    const r = solveLowerBound(false);
    catCases++;
    const ok = exists(c, q, s);
    if (ok && r.infeasible) catFail.push('误报 ' + c + ' ' + q + ' ' + s + '：' + note(r));
    else if (ok && hasNoItem(r)) catFail.push('误报 noItem ' + c + ' ' + q + ' ' + s);
    else if (!ok && !(r.infeasible && hasNoItem(r))) catFail.push('漏报 ' + c + ' ' + q + ' ' + s);
    /* 每类抽两个缺失组合验证填满模式：填满等式不能盖过「图鉴里没有」 */
    if (!ok && (missFillSeen[c] = (missFillSeen[c] || 0) + 1) <= 2) {
      apply([reg(s, { category: c, quality: q })], []);
      const f = solveLowerBound(true);
      catCases++;
      if (!(f.infeasible && hasNoItem(f))) catFail.push('填满漏报 ' + c + ' ' + q + ' ' + s);
    }
  })));
  check('品类×品质×轮廓 ' + catCases + ' 例与图鉴一致', catFail.length === 0, catFail.slice(0, 6).join(' | '));

  /* ---------- 属性未指定：品质或品类留空时按整个图鉴取 ---------- */
  const wildFail = [];
  let wildCases = 0;
  shapes.forEach(s => {
    apply([reg(s)], []);
    const r = solveLowerBound(false);
    wildCases++;
    if (!exists('*', '*', s)) wildFail.push(s + ' 图鉴里本来就没有');
    else if (r.infeasible || hasNoItem(r)) wildFail.push('品质未指定误报 ' + s + '：' + note(r));
  });
  cats.forEach(c => shapes.forEach(s => {
    apply([reg(s, { category: c })], []);
    const r = solveLowerBound(false);
    wildCases++;
    const ok = exists(c, '*', s);
    if (ok && (r.infeasible || hasNoItem(r))) wildFail.push('品质未指定误报 ' + c + ' ' + s + '：' + note(r));
    else if (!ok && !(r.infeasible && hasNoItem(r))) wildFail.push('品质未指定漏报 ' + c + ' ' + s);
  }));
  check('属性未指定 ' + wildCases + ' 例与图鉴一致', wildFail.length === 0, wildFail.slice(0, 6).join(' | '));

  /* ---------- 单格未固定：可用形状必须等于图鉴里同属性真实存在的朝向 ---------- */
  const optFail = [];
  let optCases = 0;
  const truthShapes = (cat, q) => new Set(catalog
    .filter(x => (cat === '*' || x.category === cat) && (q === '*' || x.quality === q))
    .map(x => x.shape));
  const sameSet = (a, b) => a.size === b.size && Array.from(a).every(x => b.has(x));
  quals.forEach(q => {
    apply([{ id: 1, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: 'all', quality: q,
      shape: 'unknown', value: 0 }], []);
    const got = new Set(regionShapeOptions(regions[0], 120).map(o => o.w + 'x' + o.h));
    const want = truthShapes('*', q);
    optCases++;
    if (!sameSet(got, want)) optFail.push(q + '：' + Array.from(got).join(',') + ' ≠ ' + Array.from(want).join(','));
  });
  cats.forEach(c => quals.forEach(q => {
    apply([{ id: 1, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: c, quality: q,
      shape: 'unknown', value: 0 }], []);
    const got = new Set(regionShapeOptions(regions[0], 120).map(o => o.w + 'x' + o.h));
    const want = truthShapes(c, q);
    optCases++;
    if (!sameSet(got, want)) optFail.push(c + ' ' + q + '：' + Array.from(got).join(',') + ' ≠ ' + Array.from(want).join(','));
  }));
  check('单格未固定 ' + optCases + ' 组可用形状与图鉴一致', optFail.length === 0, optFail.slice(0, 6).join(' | '));

  /* ---------- 单格固定 1×1：模型只能按 1×1 取 ---------- */
  const oneFail = [];
  let oneCases = 0;
  cats.forEach(c => quals.forEach(q => {
    apply([{ id: 1, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: c, quality: q,
      shape: '1x1', value: 0 }], []);
    const opts = regionShapeOptions(regions[0], 120);
    const r = solveLowerBound(false);
    oneCases++;
    if (opts.length !== 1 || opts[0].w !== 1 || opts[0].h !== 1) oneFail.push(c + ' ' + q + ' 选项 ' + JSON.stringify(opts));
    else if (!exists(c, q, '1x1') && !(r.infeasible && hasNoItem(r))) oneFail.push(c + ' ' + q + ' 没有 1×1 却没报');
    else if (exists(c, q, '1x1') && r.infeasible) oneFail.push(c + ' ' + q + ' 有 1×1 却报无解');
  }));
  check('单格固定 1×1 ' + oneCases + ' 例按固定轮廓取', oneFail.length === 0, oneFail.slice(0, 6).join(' | '));

  /* ---------- 全部 355 件物品：套用与手填价值都要可行 ---------- */
  const itemFail = [];
  let itemCases = 0;
  catalog.forEach(it => {
    const d = shapeDims(it.shape);
    const base = { id: 1, rect: { r1: 0, r2: d.h - 1, c1: 0, c2: d.w - 1 },
      category: it.category, quality: it.quality, shape: it.shape, value: 0, appliedId: it.id };
    apply([base], []);
    let r = solveLowerBound(false);
    itemCases++;
    if (r.infeasible) itemFail.push(it.id + ' 套用：' + note(r));
    else if (hasNoItem(r)) itemFail.push(it.id + ' 套用误报 noItem');
    else if (r.x) {
      const idx = kindsNow().findIndex(k => k.cat === it.category && k.q === it.quality &&
        k.shape === it.shape && k.value === Number(it.value));
      if (idx < 0 || Math.round(r.x[idx]) < 1) itemFail.push(it.id + ' 套用后解里没有这一种');
    }
    apply([Object.assign({}, base, { appliedId: null, value: Number(it.value) })], []);
    r = solveLowerBound(false);
    itemCases++;
    if (r.infeasible) itemFail.push(it.id + ' 手工价值：' + note(r));
    else if (hasNoItem(r)) itemFail.push(it.id + ' 手工价值误报 noItem');
  });
  check('全部物品 ' + itemCases + ' 次套用与手填都可行', itemFail.length === 0, itemFail.slice(0, 6).join(' | '));

  /* ---------- 图鉴晚到：先求解不能把空种类表缓存住 ---------- */
  const savedCatalog = catalog;
  const d22 = shapeDims('2x2');
  const s22 = { id: 1, rect: { r1: 0, r2: d22.h - 1, c1: 0, c2: d22.w - 1 },
    category: 'all', quality: 'S', shape: '2x2', value: 0, appliedId: null };
  catalog = []; lowerKinds = null; lowerKindsKey = '';
  apply([s22], []);
  const before = solveLowerBound(true);
  check('图鉴为空时不缓存种类表', before.noCatalog === true && lowerKinds === null,
    JSON.stringify({ noCatalog: before.noCatalog, kinds: lowerKinds && lowerKinds.length }));
  dragging = true; dragAnchor = 3; dragHover = 16; finishDrag();
  check('图鉴未到时不谎称形状不存在', $('#toast').textContent.indexOf('图鉴里没有') < 0 &&
    $('#toast').textContent.indexOf('还没加载') >= 0, $('#toast').textContent);
  runLowerSolve();
  check('图鉴未到时卡片写没加载', $('#fullLowerNote').textContent.indexOf('图鉴没加载') >= 0,
    $('#fullLowerNote').textContent);
  catalog = savedCatalog;
  const after = solveLowerBound(true);
  check('S 品质 2×2 在图鉴到达后不误报', !after.infeasible && !hasNoItem(after),
    after.infeasible ? note(after) : 'v=' + after.v);
  runLowerSolve();
  check('图鉴到达后卡片恢复正常', $('#fullLowerNote').textContent.indexOf('图鉴里没有') < 0 &&
    $('#fullLowerValue').textContent !== '—',
    $('#fullLowerValue').textContent + ' / ' + $('#fullLowerNote').textContent);
  apply([s22], [row(1, 'quality', 'S', { count: 1 })]);
  const withRow = solveLowerBound(true);
  check('S 品质 2×2 配一件 S 也不误报', !withRow.infeasible && !hasNoItem(withRow),
    withRow.infeasible ? note(withRow) : 'v=' + withRow.v);

  /* ---------- 图鉴里没有的组合必须仍然报出来 ---------- */
  const missing = [
    ['珠宝饰品', 'Z', '2x2'],
    ['珠宝饰品', 'S', '3x3'],
    ['工业物资', 'S', '1x1'],
    ['音像文件', 'C', '1x1']
  ];
  const missFail = [];
  missing.forEach(([c, q, s]) => {
    if (exists(c, q, s)) { missFail.push(c + ' ' + q + ' ' + s + ' 实际存在'); return; }
    apply([reg(s, { category: c, quality: q })], []);
    const r = solveLowerBound(false);
    if (!(r.infeasible && hasNoItem(r))) missFail.push(c + ' ' + q + ' ' + s + ' 未报出');
  });
  check('真实缺失的组合仍然报图鉴里没有', missFail.length === 0, missFail.join(' | '));

  /* ---------- 随机场景：noItem 只在确实没有时出现 ---------- */
  let seed = 20261207;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const allShapes = shapes.concat(['unknown']);
  const regionHasAny = rg => {
    const attrs = statRegionAttrs(rg);
    const cat = attrs.category || '*', q = attrs.quality || '*';
    const opts = regionShapeOptions(rg, 120).map(o => o.w + 'x' + o.h);
    return opts.some(s => exists(cat, q, s));
  };
  const fuzzFail = [];
  let fuzzNoItem = 0;
  for (let round = 0; round < 30; round++) {
    const regs = [];
    const count = 1 + rnd(5);
    for (let i = 0; i < count; i++) {
      const s = allShapes[rnd(allShapes.length)];
      const d = s === 'unknown' ? { w: 1, h: 1 } : shapeDims(s);
      const r1 = rnd(ROWS - d.h + 1), c1 = rnd(COLS - d.w + 1);
      regs.push({ id: i + 1, rect: { r1, r2: r1 + d.h - 1, c1, c2: c1 + d.w - 1 },
        category: cats[rnd(cats.length + 1)] || 'all',
        quality: quals[rnd(quals.length + 1)] || 'all',
        shape: s, value: 0, appliedId: null });
    }
    const rows = [];
    for (let j = 0; j < rnd(3); j++) {
      const g = rnd(3);
      rows.push(row(j + 1, g === 0 ? 'quality' : (g === 1 ? 'category' : 'shape'),
        g === 0 ? quals[rnd(quals.length)] : (g === 1 ? cats[rnd(cats.length)] : String([1, 2, 4, 6, 9, 12][rnd(6)])),
        rnd(2) ? { count: 1 + rnd(4) } : { total: 50000 * (1 + rnd(9)) }));
    }
    /* 随机场景跑不填满模式：识别与诊断和填满模式共用同一批约束行 */
    [false].forEach(fill => {
      apply(regs, rows);
      const r = solveLowerBound(fill);
      if (r.infeasible && hasNoItem(r)) {
        fuzzNoItem++;
        if (regs.every(regionHasAny) && !regs.some(rg => Number(rg.value) > 0)) {
          fuzzFail.push('全部组合都存在却报 noItem：' + note(r));
        }
      }
      if (!r.infeasible && r.x) {
        let cellsUsed = 0;
        r.x.forEach((v, i) => { cellsUsed += Math.round(v) * kindsNow()[i].cells; });
        if (cellsUsed > ROWS * COLS) fuzzFail.push('占格 ' + cellsUsed + ' 超过箱体');
      }
    });
  }
  check('随机场景 noItem 只在真缺失时出现（' + fuzzNoItem + ' 次命中）', fuzzFail.length === 0,
    fuzzFail.slice(0, 5).join(' | '));
  globalThis.__sweepDone = true;
}, 80);
`;

env.ctx.__sweep = results;
env.ctx.__sweepDone = false;
vm.runInContext(probe, env.ctx);
setTimeout(() => {
  if (!env.ctx.__sweepDone) {
    console.error('catalog_sweep.test.js: 扫描未执行完，结果不可信');
    process.exitCode = 1;
    return;
  }
  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    console.error('FAIL ' + bad.length);
    process.exitCode = 1;
  } else {
    console.log('catalog_sweep.test.js: ' + results.length + ' checks passed');
  }
}, 1500);
