/* 边界与分支回归：直接调用页面脚本里的工具函数，覆盖空值、非法形状、越界与失败分支。 */
const { createEnv, vm } = require('./dom.mock');

const env = createEnv();
const results = [];
const probe = `
setTimeout(() => {
  const check = (name, ok, detail) => globalThis.__edge.push([name, !!ok, detail]);

  /* ---------- CRC 与 ZIP ---------- */
  check('crc32 of 123', crc32(new TextEncoder().encode('123')) === 0x884863D2, crc32(new TextEncoder().encode('123')));
  check('crc32 empty', crc32(new Uint8Array(0)) === 0, crc32(new Uint8Array(0)));
  const emptyZip = zipStore([]);
  check('empty zip is blob', emptyZip instanceof Blob && emptyZip.type === 'application/zip', String(emptyZip));
  check('empty zip only end record', emptyZip.size === 22, emptyZip.size);

  /* ---------- 坐标与形状 ---------- */
  check('pos roundtrip', (() => { const p = posOf(97); return p.r === 8 && p.c === 0 && indexOfPos(p.r, p.c) === 97; })(), '');
  check('rectOf single', JSON.stringify(rectOf(5, 5)) === JSON.stringify({ r1: 0, r2: 0, c1: 4, c2: 4 }), JSON.stringify(rectOf(5, 5)));
  check('inRect true', inRect({ r1: 0, r2: 1, c1: 0, c2: 1 }, 14) === true, '');
  check('inRect false', inRect({ r1: 0, r2: 1, c1: 0, c2: 1 }, 15) === false, '');
  check('shapeDims 2x3', JSON.stringify(shapeDims('2x3')) === '{"w":2,"h":3}', JSON.stringify(shapeDims('2x3')));
  check('shapeDims bad', shapeDims('bad') === null, String(shapeDims('bad')));
  check('shapeArea 3x4', shapeArea('3x4') === 12, shapeArea('3x4'));
  check('shapeArea unknown', shapeArea('') === 0, shapeArea(''));
  /* 朝向严格比对：图鉴里宽 1 高 2 与宽 2 高 1 都存在，但它们是两件不同的东西 */
  check('catalog has both orientations', shapeInCatalog(1, 2) === true && shapeInCatalog(2, 1) === true, '');
  check('catalog rejects unknown orientation', shapeInCatalog(5, 1) === false, '');

  /* ---------- 摆放边界 ---------- */
  check('placement 1x1 free', placementExists(1, 1, 1, new Set()) === true, '');
  check('placement too wide', placementExists(1, 13, 1, new Set()) === false, '');
  check('placement zero size', placementExists(1, 0, 1, new Set()) === false, '');
  check('placement blocked', placementExists(1, 1, 1, new Set([1])) === false, '');
  check('placement 2x2 at corner', placementExists(1, 2, 2, new Set()) === true, '');
  check('placement 2x2 blocked corner', placementExists(1, 2, 2, new Set([1, 2, 13, 14])) === false, '');

  const twoByTwo = { id: 900, rect: { r1: 0, r2: 1, c1: 0, c2: 1 }, shape: '2x2', shapeMode: 'auto' };
  check('feasible mismatch', shapeFeasible(twoByTwo, '1x1', new Set()) === false, '');
  check('feasible match', shapeFeasible(twoByTwo, '2x2', new Set()) === true, '');
  check('feasible unknown', shapeFeasible(twoByTwo, 'unknown', new Set()) === false, '');
  const oneByTwo = { id: 902, rect: { r1: 0, r2: 1, c1: 0, c2: 0 }, shape: '1x2', shapeMode: 'auto' };
  check('fixed outline takes exact orientation', shapeFeasible(oneByTwo, '1x2', new Set()) === true, '');
  check('fixed outline rejects rotated item', shapeFeasible(oneByTwo, '2x1', new Set()) === false, '');
  const oneCell = { id: 901, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, shape: 'unknown', shapeMode: 'choice' };
  check('feasible single no space', shapeFeasible(oneCell, '2x2', new Set([2, 13, 14])) === false, '');
  check('feasible single space', shapeFeasible(oneCell, '2x2', new Set()) === true, '');
  check('unknown outline allows both orientations', shapeFeasible(oneCell, '1x2', new Set()) === true &&
    shapeFeasible(oneCell, '2x1', new Set()) === true, '');

  /* ---------- 统计属性 ---------- */
  const item = catalog.find(x => x.quality === 'Z' && x.shape === '2x2');
  check('attr quality', statAttrOfItem(item, 'quality') === 'Z', statAttrOfItem(item, 'quality'));
  check('attr category', statAttrOfItem(item, 'category') === item.category, statAttrOfItem(item, 'category'));
  check('attr shape area', statAttrOfItem(item, 'shape') === '4', statAttrOfItem(item, 'shape'));
  check('attr unknown group', statAttrOfItem(item, 'other') === '4', statAttrOfItem(item, 'other'));
  check('region attr unresolved', statAttrOfRegion({ quality: 'all', category: 'all', shape: 'unknown', rect: { r1: 0, r2: 0, c1: 0, c2: 0 } }, 'quality') === null, '');
  check('region attr applied', statAttrOfRegion({ appliedId: item.id, rect: { r1: 0, r2: 0, c1: 0, c2: 0 } }, 'category') === item.category, '');

  /* ---------- 数值与格式 ---------- */
  check('fmt nan', fmt(NaN) === '—', fmt(NaN));
  check('fmt one digit', fmt(1, 1) === '1.0', fmt(1, 1));
  check('assistCandidates zero', assistCandidates(0).length === 0, assistCandidates(0).length);
  check('assistCandidates range', assistCandidates(77484.54).every(c => c.n >= 90 && c.n <= 120), '');

  /* ---------- 计算器空值与极端值 ---------- */
  $('#calcValue').value = '';
  calculate();
  check('empty avg hint', $('#resultBody').children[0].children[0].textContent.indexOf('请输入') >= 0, $('#resultBody').children[0].children[0].textContent);
  check('empty avg resets estimate', $('#statEstimate').textContent === '—', $('#statEstimate').textContent);
  $('#calcValue').value = '-5';
  calculate();
  check('negative avg hint', $('#resultBody').children[0].children[0].textContent.indexOf('请输入') >= 0, $('#resultBody').children[0].children[0].textContent);
  $('#calcValue').value = '99999999';
  calculate();
  check('huge avg still lists candidates', $('#resultBody').children.length >= 1, $('#resultBody').children.length);
  check('huge avg keeps estimate numeric', /^[0-9,]+$/.test($('#statEstimate').textContent), $('#statEstimate').textContent);
  calcMode = 'units'; applyCalcMode();
  $('#calcValue').value = '';
  calculate();
  check('unit empty hint', $('#resultBody').children[0].children[0].textContent.indexOf('请输入') >= 0, $('#resultBody').children[0].children[0].textContent);
  calcMode = 'cells'; applyCalcMode();
  $('#calcValue').value = '77484.54';
  calculate();

  /* ---------- 空结果 ---------- */
  const saved = catalog;
  catalog = [];
  renderCatalog();
  check('empty catalog renders hint', $('#catalogBody').children[0].children[0].textContent.indexOf('暂无数据') >= 0, $('#catalogBody').children[0].children[0].textContent);
  catalog = saved;
  renderCatalog();
}, 60);
`;
env.ctx.__edge = results;
vm.runInContext(probe, env.ctx);
setTimeout(() => {
  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    console.error('FAIL ' + bad.length);
    process.exitCode = 1;
  } else {
    console.log('edge.test.js: ' + results.length + ' checks passed');
  }
}, 400);
