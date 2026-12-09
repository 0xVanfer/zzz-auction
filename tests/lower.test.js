/* 估值下限回归：箱体单独估值、箱体与统计表合并、手工价值与界面刷新。 */
const { createEnv, vm } = require('./dom.mock');

const env = createEnv();
const results = [];

const probe = `
setTimeout(() => {
  const check = (name, ok, detail) => globalThis.__lower.push([name, !!ok, detail]);
  const summary = () => {
    runLowerSolve();
    const out = {};
    Array.from(document.querySelector('#statSummary').children).forEach(d => {
      out[d.children[0].textContent] = d.children[1].textContent;
      if (d.children[2]) out[d.children[0].textContent + '_note'] = d.children[2].textContent;
    });
    out.note = document.querySelector('#statNote').textContent;
    out.warn = document.querySelector('#statWarn').textContent;
    return out;
  };
  const num = text => Number(String(text).replace(/[^0-9.]/g, '')) || 0;
  const reg = (id, r1, r2, c1, c2, quality, category, shape, value) => ({
    id, rect: { r1, r2, c1, c2 },
    category: category || 'all', quality: quality || 'all',
    shape: shape || 'unknown', shapeMode: 'choice', value: value || 0
  });
  const reset = () => { regions = []; statRows = []; statSeq = 0; renderStatRows(); };

  const zMin = Math.min(...catalog.filter(x => x.quality === 'Z').map(x => x.value));
  check('catalog has Z floor', zMin === 200000, zMin);

  /* ---------- 只有箱体 ---------- */
  reset();
  regions = [reg(1, 0, 0, 0, 0, 'Z')];
  bumpRegionsVersion(); updateStatTotals();
  let s = summary();
  check('box only Z lower bound', num(s['已标记最低总价']) === zMin, s['已标记最低总价']);
  check('box only count floors by fill', s['总件数'] === String(Math.ceil(84 / maxItemCells())), s['总件数']);
  check('box only cells uses fill floor', s['总占格数'] === '84', s['总占格数']);
  check('box only note', s.note.indexOf('箱体单独估值') >= 0, s.note);
  check('box only pending warn', s.warn.indexOf('价值未确定') >= 0, s.warn);

  const cMin = Math.min(...catalog.filter(x => x.quality === 'C').map(x => x.value));
  regions = [reg(30, 0, 2, 0, 3, 'C', 'all', '4x3')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('shape absent in catalog reports conflict',
    s['已标记最低总价'] === '—' && /图鉴里没有/.test(s['已标记最低总价_note'] || ''),
    s['已标记最低总价'] + ' / ' + s['已标记最低总价_note']);

  regions = [reg(1, 0, 0, 0, 0, 'Z')];
  regions.push(reg(31, 2, 2, 2, 2, 'Z'));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('two red items add up', num(s['已标记最低总价']) === zMin * 2, s['已标记最低总价']);
  regions.pop();

  regions.push(reg(2, 1, 1, 1, 2, 'S', 'all', '1x2'));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  const s12 = Math.min(...catalog.filter(x => x.quality === 'S' &&
    (x.shape === '1x2' || x.shape === '2x1')).map(x => x.value));
  check('box adds S item', num(s['已标记最低总价']) === zMin + s12, s['已标记最低总价'] + ' vs ' + (zMin + s12));
  check('box count stays at fill floor', s['总件数'] === String(Math.ceil(84 / maxItemCells())), s['总件数']);
  check('box cells stay at fill floor', s['总占格数'] === '84', s['总占格数']);
  /* 标记件数超过铺满下限后，总件数跟着标记数走 */
  regions = Array.from({ length: 10 }, (_, i) => reg(100 + i, Math.floor(i / 12), Math.floor(i / 12), i % 12, i % 12, 'Z'));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('box count follows marks above floor', s['总件数'] === '10', s['总件数']);
  regions = [reg(1, 0, 0, 0, 0, 'Z')];
  regions.push(reg(2, 1, 1, 1, 2, 'S', 'all', '1x2'));
  bumpRegionsVersion(); updateStatTotals();

  /* ---------- 总占格数按「至少占这么多格」给 ---------- */
  reset();
  regions = [reg(1, 9, 9, 8, 8)];   /* 第 117 格 */
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('fill cells uses last marked cell', lowerFillCells() === 117, lowerFillCells());
  check('summary cells is 117', s['总占格数'] === '117', s['总占格数']);
  check('summary cells note names the cell', s['总占格数_note'].indexOf('第 117 格') >= 0, s['总占格数_note']);
  check('summary count floors by cells', s['总件数'] === String(Math.ceil(117 / maxItemCells())), s['总件数']);
  check('full note fills to 117', s['填满仓库最低总价_note'].indexOf('填满 117 格') >= 0, s['填满仓库最低总价_note']);
  regions = [reg(1, 0, 0, 0, 0)];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('fill cells falls back to 84', lowerFillCells() === 84, lowerFillCells());
  check('summary cells is 84', s['总占格数'] === '84', s['总占格数']);

  /* ---------- 没算到最优时给线性松弛下界 ---------- */
  reset();
  statRows = [{ id: 1, group: 'quality', value: 'S', count: 0, total: 0, avg: 67646.67, perCells: 0 }];
  regions = [reg(1, 0, 0, 0, 1, 'C'), reg(2, 0, 0, 2, 3, 'B'), reg(3, 0, 0, 4, 5, 'A')];
  renderStatRows(); bumpRegionsVersion(); updateStatTotals();
  const unproven = solveLowerBound(true);
  s = summary();
  check('S 均价场景没算到最优', unproven.proven === false, unproven.proven);
  check('未证明时显示下界', num(s['填满仓库最低总价']) === Math.round(unproven.lpBound),
    s['填满仓库最低总价'] + ' vs ' + Math.round(unproven.lpBound));
  check('未证明时说明区间', s['填满仓库最低总价_note'].indexOf('没算到最优') >= 0, s['填满仓库最低总价_note']);

  /* ---------- 统计表自动值直接显示在输入框里 ---------- */
  reset();
  statRows = [{ id: 1, group: 'quality', value: 'S', count: 0, total: 0, avg: 67646.67, perCells: 0 }];
  renderStatRows();
  const autoRow = Array.from(document.querySelectorAll('#statBody .stat-row'))
    .filter(x => x.className === 'stat-row')[0];
  check('件数框显示第一个候选', autoRow.children[1].children[0].value === '15', autoRow.children[1].children[0].value);
  check('件数框标记为自动', autoRow.children[1].children[0].classList.contains('auto'), '');
  check('总价值框显示推算值', autoRow.children[2].children[0].value === '1014700', autoRow.children[2].children[0].value);
  check('总价值框标记为自动', autoRow.children[2].children[0].classList.contains('auto'), '');
  check('平均单价框保留输入', autoRow.children[3].children[0].value === '67646.67', autoRow.children[3].children[0].value);
  check('自动值不作等式', statRows[0].count === 0 && statRows[0].total === 0, JSON.stringify([statRows[0].count, statRows[0].total]));
  /* 用户自己填件数后，件数框不标自动，总价值跟着走 */
  statRows[0].count = 3;
  refreshStatRow(statRows[0]);
  check('填了件数后不是自动', !autoRow.children[1].children[0].classList.contains('auto') &&
    autoRow.children[1].children[0].value === '3', autoRow.children[1].children[0].value);

  /* ---------- 手工价值 ---------- */
  reset();
  const vial = catalog.find(x => x.category === '工业物资' && x.shape === '1x2');
  regions = [reg(3, 0, 0, 0, 0, 'all', '工业物资', '1x2', vial.value)];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('manual value counts as known', num(s['已标记最低总价']) === vial.value, s['已标记最低总价'] + ' vs ' + vial.value);

  regions[0].value = 999999999;
  updateStatTotals();
  s = summary();
  check('out of range manual ignored', num(s['已标记最低总价']) < 999999999 && num(s['已标记最低总价']) > 0, s['已标记最低总价']);

  /* ---------- 表格与箱体合并 ---------- */
  reset();
  statRows = [{ id: 1, group: 'quality', value: 'Z', count: 2, total: 0, avg: 0, perCells: 0 }];
  renderStatRows();
  s = summary();
  check('rows alone give floor', num(s['已标记最低总价']) === zMin * 2, s['已标记最低总价']);
  regions = [reg(4, 0, 0, 0, 0, 'Z')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('row plus same box item not double counted', num(s['已标记最低总价']) === zMin * 2, s['已标记最低总价']);
  regions[0].value = 1000000;
  updateStatTotals();
  s = summary();
  check('box refines row floor', num(s['已标记最低总价']) === 1000000 + zMin, s['已标记最低总价']);

  reset();
  statRows = [{ id: 2, group: 'quality', value: 'Z', count: 1, total: 3000000, avg: 0, perCells: 0 }];
  renderStatRows();
  regions = [reg(5, 0, 0, 0, 0, 'Z')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('known total is a floor not an exact match',
    num(s['已标记最低总价']) >= 3000000, s['已标记最低总价']);
  regions.push(reg(6, 1, 1, 1, 1, 'Z', 'all', 'unknown', zMin));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('box beyond row count reports conflict',
    s['已标记最低总价'] === '—' && /无解：/.test(s['已标记最低总价_note'] || '') &&
    /统计表里/.test(s['已标记最低总价_note'] || ''),
    s['已标记最低总价'] + ' / ' + s['已标记最低总价_note']);

  regions = [reg(8, 0, 0, 0, 0, 'Z', 'all', 'unknown', 1000000),
    reg(9, 1, 1, 1, 1, 'Z', 'all', 'unknown', zMin)];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('extra item still conflicts with row count',
    s['已标记最低总价'] === '—', s['已标记最低总价']);
  regions.reverse();
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('conflict independent of order', s['已标记最低总价'] === '—', s['已标记最低总价']);

  /* ---------- 箱体高于已知总额 ---------- */
  reset();
  statRows = [{ id: 3, group: 'quality', value: 'Z', count: 1, total: 200000, avg: 0, perCells: 0 }];
  renderStatRows();
  regions = [reg(40, 0, 0, 0, 0, 'Z', 'all', 'unknown', 1000000)];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('box item raises known row total', num(s['已标记最低总价']) === 1000000, s['已标记最低总价']);
  regions.push(reg(41, 1, 1, 1, 2, 'S', 'all', '1x2'));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('row plus uncovered box has a value',
    num(s['已标记最低总价']) >= 1000000,
    s['已标记最低总价'] + ' / ' + s['已标记最低总价_note']);
  regions.push(reg(42, 3, 3, 3, 3, 'Z', 'all', 'unknown', zMin));
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('extra box item reports conflict',
    s['已标记最低总价'] === '—', s['已标记最低总价']);

  /* ---------- 分组与重复行 ---------- */
  reset();
  statRows = [
    { id: 60, group: 'quality', value: 'Z', count: 1, total: 1000000, avg: 0, perCells: 0 },
    { id: 61, group: 'category', value: '战术装备', count: 1, total: 1000000, avg: 0, perCells: 0 }
  ];
  renderStatRows();
  s = summary();
  check('cross-group totals not summed', num(s['已标记最低总价']) === 1000000, s['已标记最低总价']);
  regions = [reg(64, 0, 0, 0, 1, 'S', 'all', '1x2')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('uncovered box item raises money group',
    num(s['已标记最低总价']) >= 1000000, s['已标记最低总价']);

  reset();
  statRows = [
    { id: 62, group: 'quality', value: 'Z', count: 1, total: 200000, avg: 0, perCells: 0 },
    { id: 63, group: 'quality', value: 'Z', count: 1, total: 300000, avg: 0, perCells: 0 }
  ];
  renderStatRows();
  regions = [reg(70, 0, 0, 0, 0, 'Z'), reg(71, 1, 1, 1, 1, 'Z'), reg(72, 2, 2, 2, 2, 'Z')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('duplicate rows share quota',
    s['已标记最低总价'] === '—' || num(s['已标记最低总价']) >= 500000,
    s['已标记最低总价'] + ' / ' + s['已标记最低总价_note']);

  /* ---------- 界面操作直接刷新 ---------- */
  reset();
  regions = [reg(7, 0, 0, 0, 0)];
  bumpRegionsVersion();
  const pick = catalog.find(x => x.quality === 'Z');
  applyRegionCandidate(regions[0], pick);
  s = summary();
  check('apply candidate refreshes summary', num(s['已标记最低总价']) === pick.value, s['已标记最低总价'] + ' vs ' + pick.value);

  reset();
  dragging = true; dragAnchor = 1; dragHover = 1;
  finishDrag();
  s = summary();
  check('drag creation refreshes summary', Number(s['总件数']) >= 1 && num(s['已标记最低总价']) > 0,
    s['总件数'] + ' / ' + s['已标记最低总价']);
  closeRegionModal(true);

  /* ---------- 单调性 ---------- */
  reset();
  const seq = [
    reg(20, 0, 0, 0, 0, 'Z'),
    reg(21, 0, 0, 1, 2, 'S', 'all', '1x2'),
    reg(22, 2, 3, 0, 1, 'A', '工业物资', '2x2'),
    reg(23, 4, 4, 4, 4, null, '珠宝饰品'),
    reg(24, 5, 5, 5, 5, 'C')
  ];
  let prev = 0, mono = true;
  seq.forEach(rg => {
    regions.push(rg);
    bumpRegionsVersion(); updateStatTotals();
    const cur = num(summary()['已标记最低总价']);
    if (cur < prev) mono = false;
    prev = cur;
  });
  check('lower bound never decreases when box grows', mono && prev > 0, prev);

  /* ---------- 全仓库下限与自动填充 ---------- */
  reset();
  regions = [reg(1, 0, 0, 0, 0, 'Z', '战术装备')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('full warehouse bound present', s['填满仓库最低总价'] !== undefined && s['填满仓库最低总价'] !== '—', s['填满仓库最低总价']);
  check('full warehouse fills to floor 84', /填满 84 格/.test(s['填满仓库最低总价_note'] || ''), s['填满仓库最低总价_note']);
  const filled = num(s['填满仓库最低总价']);

  autoFill = false; updateStatTotals();
  s = summary();
  check('auto fill off uses non fill note', /没勾选自动填充/.test(s['填满仓库最低总价_note'] || ''), s['填满仓库最低总价_note']);
  check('auto fill off not above filled', num(s['填满仓库最低总价']) <= filled, s['填满仓库最低总价'] + ' vs ' + filled);
  autoFill = true; updateStatTotals();

  reset();
  regions = [reg(2, 0, 0, 0, 0, 'Z', '战术装备'), reg(3, 7, 7, 4, 4, 'Z', '战术装备')];
  bumpRegionsVersion(); updateStatTotals();
  s = summary();
  check('fill extends when last cell needs room', /填满 [0-9]+ 格/.test(s['填满仓库最低总价_note'] || ''), s['填满仓库最低总价_note']);

  reset();
  statRows = [
    { id: 1, group: 'quality', value: 'Z', count: 2, total: 0, avg: 0, perCells: 0 },
    { id: 2, group: 'quality', value: 'Z', count: 5, total: 0, avg: 0, perCells: 0 }
  ];
  renderStatRows(); updateStatTotals();
  s = summary();
  check('conflicting rows report no solution',
    s['填满仓库最低总价'] === '—' && /无解：/.test(s['填满仓库最低总价_note'] || '') &&
    /Z 品质/.test(s['填满仓库最低总价_note'] || ''),
    s['填满仓库最低总价'] + ' / ' + s['填满仓库最低总价_note']);

  reset();
  document.querySelector('#clearRegions').click();
  s = summary();
  check('clear regions resets floor', s['已标记最低总价'] === '—', s['已标记最低总价']);
  check('clear regions resets count', s['总件数'] === '0', s['总件数']);
  check('clear regions resets cells', s['总占格数'] === '—', s['总占格数']);

  /* 形状不在图鉴里：清空选中并提示，不创建区域也不弹浮动窗 */
  const drag = (a, b) => { dragging = true; dragAnchor = a; dragHover = b; finishDrag(); };
  reset();
  drag(1, 3);
  check('unknown shape rejected', regions.length === 0, regions.length);
  check('unknown shape toasts', $('#toast').hidden === false &&
    $('#toast').textContent.indexOf('3x1') >= 0, $('#toast').textContent);
  check('unknown shape leaves no modal', $('#regionModal').hidden === true, $('#regionModal').hidden);
  $('#toast').hidden = true;
  drag(1, 2);
  check('known shape accepted', regions.length === 1, regions.length);
  check('known shape keeps toast hidden', $('#toast').hidden === true, $('#toast').hidden);
  closeRegionModal(true);
  reset();

  /* 连续标记：品类、品质、轮廓三个维度各自可选；框选直接落定；盖住已有标记时更新它 */
  regionHistory = [];
  enterBatch();
  check('batch defaults', batchMode.category === 'all' && batchMode.quality === 'all' &&
    batchMode.shape === 'fixed', JSON.stringify(batchMode));
  $('#batchQualityValue').value = 'A';
  $('#batchQualityValue').emit('change', { target: $('#batchQualityValue') });
  drag(1, 14);                      // 格 1 到格 14 = 2x2
  drag(25, 25);                     // 1x1
  check('batch creates two regions', regions.length === 2, regions.length);
  check('batch fixes shapes', regions.every(r => r.shape !== 'unknown'),
    regions.map(r => r.shape).join(','));
  check('batch sets quality', regions.every(r => r.quality === 'A'),
    regions.map(r => r.quality).join(','));
  check('batch leaves category unknown', regions.every(r => r.category === 'all'),
    regions.map(r => r.category).join(','));
  check('batch opens no modal', $('#regionModal').hidden === true, $('#regionModal').hidden);
  check('batch bar visible', $('#batchBar').hidden === false, $('#batchBar').hidden);
  /* 固定数量与退出是两件事：固定后模式还在 */
  fixBatchCount();
  check('fix count writes row', statRows.length === 1 && statRows[0].group === 'quality' &&
    statRows[0].value === 'A' && statRows[0].count === 2,
    JSON.stringify(statRows.map(r => [r.group, r.value, r.count])));
  check('fix count keeps mode on', batchMode !== null && $('#batchBar').hidden === false, $('#batchBar').hidden);
  check('fix count toasts', $('#toast').textContent.indexOf('2 件') >= 0, $('#toast').textContent);
  exitBatch();
  check('batch bar hidden after exit', $('#batchBar').hidden === true, $('#batchBar').hidden);
  check('exit keeps synced row', statRows.length === 1, statRows.length);

  /* 只退出不固定数量：统计表不动，标记保留 */
  regionHistory = [];
  reset();
  enterBatch();
  $('#batchQualityValue').value = 'S';
  $('#batchQualityValue').emit('change', { target: $('#batchQualityValue') });
  drag(1, 14);
  drag(25, 25);
  exitBatch();
  check('exit alone keeps rows empty', statRows.length === 0, statRows.length);
  check('exit alone hides bar', $('#batchBar').hidden === true, $('#batchBar').hidden);
  check('exit alone keeps marks', regions.length === 2, regions.length);
  /* 没选品质也没选品类时，固定数量给出提示 */
  enterBatch();
  fixBatchCount();
  check('fix count without dimension toasts', $('#toast').textContent.indexOf('先选品质或品类') >= 0,
    $('#toast').textContent);
  exitBatch();

  /* 轮廓维度：单格标记成虚线；什么都不选又不要固定轮廓时拒绝 */
  reset();
  enterBatch();
  $('#batchShapeValue').value = 'unknown';
  $('#batchShapeValue').emit('change', { target: $('#batchShapeValue') });
  drag(49, 49);
  check('nothing specified is rejected', regions.length === 0, regions.length);
  check('rejection toasts', $('#toast').textContent.indexOf('至少选一个') >= 0, $('#toast').textContent);
  $('#batchQualityValue').value = 'B';
  $('#batchQualityValue').emit('change', { target: $('#batchQualityValue') });
  drag(49, 49);
  check('unfixed shape marks dashed', regions.length === 1 && regions[0].shape === 'unknown' &&
    regions[0].quality === 'B', JSON.stringify(regions.map(r => [r.quality, r.shape])));
  exitBatch();

  /* 盖住已有标记：更新它的属性而不是忽略 */
  reset();
  regionHistory = [];
  enterBatch();
  $('#batchQualityValue').value = 'A';
  $('#batchQualityValue').emit('change', { target: $('#batchQualityValue') });
  drag(1, 14);
  exitBatch();
  const target = regions[0];
  enterBatch();
  $('#batchCategoryValue').value = '日用服饰';
  $('#batchCategoryValue').emit('change', { target: $('#batchCategoryValue') });
  drag(1, 14);
  check('covered region updated', regions.length === 1 && target.category === '日用服饰' &&
    target.quality === 'A', JSON.stringify(regions.map(r => [r.category, r.quality])));
  check('update opens no modal', $('#regionModal').hidden === true, $('#regionModal').hidden);
  check('update toasts', $('#toast').textContent.indexOf('已更新') >= 0, $('#toast').textContent);
  drag(1, 14);
  check('same setting reports no change', $('#toast').textContent.indexOf('没有改动') >= 0, $('#toast').textContent);
  $('#batchCategoryValue').value = '工业物资';
  $('#batchCategoryValue').emit('change', { target: $('#batchCategoryValue') });
  drag(2, 15);
  check('partial overlap not updated', regions.length === 1 && target.category === '日用服饰',
    JSON.stringify(regions.map(r => r.category)));
  check('partial overlap toasts', $('#toast').textContent.indexOf('重叠') >= 0, $('#toast').textContent);
  exitBatch();
  undoRegion();
  check('update is undoable', regions[0].category === 'all', regions[0].category);
  /* 单击已有标记内部的一格同样更新它，不弹浮动窗 */
  enterBatch();
  $('#batchCategoryValue').value = '战术装备';
  $('#batchCategoryValue').emit('change', { target: $('#batchCategoryValue') });
  drag(1, 1);
  check('click inside region updates it', regions.length === 1 && regions[0].category === '战术装备',
    JSON.stringify(regions.map(r => r.category)));
  check('click inside region opens no modal', $('#regionModal').hidden === true, $('#regionModal').hidden);
  exitBatch();
  reset();

  /* 撤销：恢复上一步的标记状态 */
  regionHistory = [];
  reset();
  drag(1, 14); closeRegionModal(false);
  drag(25, 25); closeRegionModal(false);
  const beforeUndo = regions.length;
  drag(49, 49); closeRegionModal(false);
  check('undo precondition', regions.length === beforeUndo + 1, regions.length);
  undoRegion();
  check('undo restores regions', regions.length === beforeUndo, regions.length);
  undoRegion();
  check('undo again', regions.length === 1, regions.length);
  undoRegion();
  check('undo empties', regions.length === 0, regions.length);
  undoRegion();
  check('undo on empty toasts', $('#toast').textContent.indexOf('没有可以撤销') >= 0, $('#toast').textContent);
  reset();

  /* 候选排除：箱体已标记件数比候选多时自动排除；手动排除可恢复 */
  const mk = (id, r, c, cat) => ({ id, rect: { r1: r, r2: r, c1: c, c2: c },
    category: cat, quality: 'all', shape: '1x1', value: 0 });
  regions = [mk(1, 0, 0, '日用服饰'), mk(2, 0, 1, '日用服饰'), mk(3, 0, 2, '日用服饰')];
  statRows = [{ id: 1, group: 'category', value: '日用服饰', count: 0, total: 50000, avg: 0, perCells: 0 }];
  renderStatRows(); bumpRegionsVersion();
  const c1 = statCalc(statRows[0]);
  check('marked count read', statMarkedCount(statRows[0]) === 3, statMarkedCount(statRows[0]));
  check('auto excludes below marked', c1.all.filter(x => x.autoOut).every(x => x.n < 3) &&
    c1.all.some(x => x.autoOut), JSON.stringify(c1.all.map(x => [x.n, x.autoOut])));
  check('auto exclude keeps n at least marked', c1.n >= 3, c1.n);
  /* 下拉里每行一个候选：点数字采用，点右侧按钮排除或恢复 */
  const panel = statRows[0].els.cands;
  const lines = () => Array.from(panel.children).filter(x => x.className.indexOf('cnt-opt') >= 0);
  const lineOf = n => lines().find(l => Number(l.children[0].textContent) === n);
  check('candidate lines rendered', lines().length === c1.all.length,
    lines().length + '/' + c1.all.length);
  check('auto excluded line has no toggle', (() => {
    const auto = lines().find(l => l.className.indexOf('off') >= 0);
    return !!auto && auto.children[2].disabled === true;
  })(), '');
  lineOf(c1.n).children[2].click();
  check('manual exclude recorded', (statRows[0].excluded || []).includes(c1.n),
    JSON.stringify(statRows[0].excluded || []));
  check('manual exclude drops from usable', statCalc(statRows[0]).cands.every(x => x.n !== c1.n),
    JSON.stringify(statCalc(statRows[0]).cands.map(x => x.n)));
  check('excluded line offers restore', lineOf(c1.n).children[2].textContent === '恢复',
    lineOf(c1.n).children[2].textContent);
  lineOf(c1.n).children[2].click();
  check('restore brings candidate back', statCalc(statRows[0]).cands.some(x => x.n === c1.n),
    JSON.stringify(statCalc(statRows[0]).cands.map(x => x.n)));
  /* 点数字采用该候选；点「自动」回到自动候选 */
  const other = statCalc(statRows[0]).cands.find(x => x.n !== c1.n);
  if (other) {
    lineOf(other.n).children[0].click();
    check('picking a candidate fills count', statRows[0].count === other.n &&
      statRows[0].els.count.value === String(other.n), statRows[0].count);
  }
  panel.children[0].click();
  check('auto clears count but shows the candidate',
    statRows[0].count === 0 && statRows[0].els.count.value === String(statCalc(statRows[0]).n),
    statRows[0].count + '/' + statRows[0].els.count.value);
  /* 用户填的件数优先于自动排除 */
  statRows[0].count = 2;
  statRows[0].excluded = [];
  check('filled count wins over auto exclude', statCalc(statRows[0]).n === 2, statCalc(statRows[0]).n);
  reset();

  /* 轮廓自动固定：默认关；几何层与统计表层各自能确定轮廓 */
  regionHistory = [];
  const sq = (id, r, c, shape) => ({ id, rect: { r1: r, r2: r + 1, c1: c, c2: c + 1 },
    category: 'all', quality: 'all', shape, value: 0 });
  const one = (id, r, c) => ({ id, rect: { r1: r, r2: r, c1: c, c2: c },
    category: 'all', quality: 'all', shape: 'unknown', value: 0 });
  /* 几何层：标记在行尾且下方被占，只剩 1x1 */
  regions = [one(1, 0, 11), { id: 2, rect: { r1: 1, r2: 1, c1: 11, c2: 11 },
    category: 'all', quality: 'all', shape: '1x1', value: 0 }];
  statRows = []; renderStatRows(); bumpRegionsVersion();
  $('#autoFixShape').checked = false;
  updateStatTotals();
  check('auto fix off by default', regions[0].shape === 'unknown', regions[0].shape);
  $('#autoFixShape').checked = true;
  updateStatTotals();
  check('geometry fixes lone shape', regions[0].shape === '1x1', regions[0].shape);
  check('auto fix toasts', $('#toast').textContent.indexOf('自动确定') >= 0, $('#toast').textContent);
  /* 撤销回到自动确定前的状态 */
  undoRegion();
  check('auto fix undoable', regions[0].shape === 'unknown', regions[0].shape);

  /* 统计表层：占 4 格共 8 件，箱体里已有 7 个 2x2，剩 1 个未确定只能是 2x2 */
  reset();
  regions = [];
  for (let i = 0; i < 7; i++) regions.push(sq(i + 1, Math.floor(i / 4) * 2, (i % 4) * 2, '2x2'));
  regions.push(one(99, 4, 0));
  regions.push({ id: 100, rect: { r1: 7, r2: 7, c1: 11, c2: 11 },
    category: 'all', quality: 'all', shape: '1x1', value: 0 });
  statRows = [{ id: 1, group: 'shape', value: '4', count: 8, total: 0, avg: 0, perCells: 0 }];
  renderStatRows(); bumpRegionsVersion();
  updateStatTotals();
  check('stat layer fixes remaining shape', regions[7].shape === '2x2', regions[7].shape);

  /* 件数候选不一致时不确定：占 4 格件数有两个候选推出不同剩余量 */
  reset();
  regions = [];
  for (let i = 0; i < 7; i++) regions.push(sq(i + 1, Math.floor(i / 4) * 2, (i % 4) * 2, '2x2'));
  regions.push(one(99, 4, 0));
  regions.push({ id: 100, rect: { r1: 7, r2: 7, c1: 11, c2: 11 },
    category: 'all', quality: 'all', shape: '1x1', value: 0 });
  statRows = [{ id: 1, group: 'shape', value: '4', count: 0, total: 0, avg: 0, perCells: 0 }];
  statRows[0].total = 50000;   // 50 的倍数时 1..25 都是候选
  renderStatRows(); bumpRegionsVersion();
  updateStatTotals();
  check('ambiguous counts stay unknown', regions[7].shape === 'unknown', regions[7].shape);
  $('#autoFixShape').checked = false;
  reset();

  /* 饱和品质：统计表填了件数且箱体已标记这么多，剩余空格不能再放这一档 */
  const mkA = (id, r, c) => ({ id, rect: { r1: r, r2: r, c1: c, c2: c },
    category: 'all', quality: 'A', shape: '1x1', value: 0 });
  regions = [mkA(1, 0, 0), mkA(2, 0, 1)];
  statRows = [{ id: 1, group: 'quality', value: 'A', count: 2, total: 0, avg: 0, perCells: 0 }];
  renderStatRows(); bumpRegionsVersion();
  check('saturated detected', saturatedQualities().A === 2, JSON.stringify(saturatedQualities()));
  const probe = { id: 99, rect: { r1: 3, r2: 3, c1: 0, c2: 0 }, category: 'all', quality: 'all',
    shape: 'unknown', value: 0 };
  check('saturated excluded from open candidates',
    regionMatchesRaw(probe).every(x => x.quality !== 'A'),
    [...new Set(regionMatchesRaw(probe).map(x => x.quality))].join(','));
  /* 未饱和时这一档仍在候选里 */
  statRows[0].count = 5;
  renderStatRows(); bumpRegionsVersion();
  check('unsaturated stays candidate',
    regionMatchesRaw(probe).some(x => x.quality === 'A'),
    [...new Set(regionMatchesRaw(probe).map(x => x.quality))].join(','));
  /* 只由箱体识别出来的件数不算饱和 */
  statRows[0].count = 0; statRows[0].total = 50000;
  renderStatRows(); bumpRegionsVersion();
  check('box-derived count not saturated', saturatedQualities().A === undefined,
    JSON.stringify(saturatedQualities()));

  /* ---------- 装箱验证 ---------- */
  reset();
  if (!lowerKinds) buildLowerKinds();
  const kindIndex = shape => lowerKinds.findIndex(k => k.shape === shape);
  const solOf = pairs => {
    const sol = new Float64Array(lowerKinds.length);
    pairs.forEach(([shape, n]) => { sol[kindIndex(shape)] = n; });
    return sol;
  };
  const oneCell = verifyLowerPacking(solOf([['1x1', 1]]), 1);
  check('单件一格可以摆进箱体', oneCell.ok === true && oneCell.placed === true && oneCell.reason === '', oneCell);

  const twoCells = verifyLowerPacking(solOf([['2x1', 1]]), 2);
  check('两格物品按原朝向摆进箱体', twoCells.ok === true, twoCells);

  const short = verifyLowerPacking(solOf([['1x1', 2]]), 1);
  check('剩余物品铺不满空格时给出原因', short.ok === false && short.placed === true &&
    short.reason === '剩余物品无法铺满空格', short);

  regions = [reg(9, 0, 2, 0, 2, 'S', 'all', '3x3')];
  bumpRegionsVersion();
  const noFit = verifyLowerPacking(solOf([['1x1', 9]]), 9);
  check('区域拿不到对应形状时报摆不进去', noFit.ok === false && noFit.placed === false &&
    noFit.reason === '区域无法按约束摆入箱体', noFit);

  reset();
}, 120);
`;

env.ctx.__lower = results;
vm.runInContext(probe, env.ctx);
setTimeout(() => {
  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    console.error('FAIL ' + bad.length);
    process.exitCode = 1;
  } else {
    console.log('lower.test.js: ' + results.length + ' checks passed');
  }
}, 900);
