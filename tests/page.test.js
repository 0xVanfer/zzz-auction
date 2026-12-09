/* 页面逻辑回归：在 Node 中执行 index.html 的脚本，覆盖图鉴、导出、计算器与估值辅助。 */
const { createEnv, vm } = require('./dom.mock');

const { ctx, document, html } = createEnv();
const results = [];
const check = (name, ok, detail) => results.push([name, !!ok, detail]);
check('no spin buttons css', /input\[type="number"\]::-webkit-inner-spin-button/.test(html), '');
check('number input has textfield appearance', /input\[type="number"\]\s*\{[^}]*appearance:\s*textfield/.test(html), '');
check('five tab buttons', (html.match(/class="tab-btn/g) || []).length === 5, (html.match(/class="tab-btn/g) || []).length);
check('about tab after settings', /data-tab="settings"[\s\S]*data-tab="about"[^>]*>关于<\/button>/.test(html), '');
check('about author uid', /10136996/.test(html), '');
check('about author nickname', /烦安抚/.test(html), '');
check('about priority order', /单个平均价值[\s\S]*S 级平均价值[\s\S]*两格平均价值[\s\S]*一格平均价值[\s\S]*Z 级平均价值[\s\S]*各类完整信息/.test(html), '');

const probe = `
setTimeout(() => {
  const check = (name, ok, detail) => { globalThis.__results.push([name, !!ok, detail]); };
  check('catalog loaded', catalog.length === 355, catalog.length);
  check('strict round default off', strictRound === false &&
    $$('.strict-round').every(t => t.checked === false),
    strictRound + '/' + $$('.strict-round').map(t => t.checked).join(','));
  /* 后面的候选数量仍按严格口径核对，先显式打开，再在设置段落核对切换 */
  strictRound = true;
  $$('.strict-round').forEach(t => { t.checked = true; });

  /* ---------- 页面结构 ---------- */
  check('five tabs', document.querySelectorAll('.tab-btn').length === 5, document.querySelectorAll('.tab-btn').length);
  check('assist tab renamed', document.querySelectorAll('.tab-btn').some(b => b.textContent === '估值辅助'), '');
  check('grid has 120 cells', document.querySelectorAll('#assistGrid .wcell').length === 120, document.querySelectorAll('#assistGrid .wcell').length);
  check('fmt thousands', fmt(4000000, 2) === '4,000,000.00', fmt(4000000, 2));
  check('fmt zero', fmt(0, 2) === '0.00', fmt(0, 2));
  check('fmt negative', fmt(-1234.5, 2) === '-1,234.50', fmt(-1234.5, 2));
  check('icon id format', catalog.every(r => /^icons\\/[a-z]+-[ZSABC]-\\d+x\\d+-\\d+-\\d{3}\\.png$/.test(r.icon)), catalog[0].icon);

  /* ---------- 图鉴 ---------- */
  check('catalog rows rendered', $('#catalogBody').children.length === 355, $('#catalogBody').children.length);
  filters.shape = 'all'; filters.quality = 'Z'; filters.category = 'all'; renderCatalog();
  const zCount = catalog.filter(x => x.quality === 'Z').length;
  check('quality filter rows', $('#catalogBody').children.length === zCount, $('#catalogBody').children.length);
  filters.quality = 'all'; filters.shape = '3x2'; renderCatalog();
  check('shape filter rows', $('#catalogBody').children.length === catalog.filter(x => x.shape === '3x2').length, $('#catalogBody').children.length);
  filters.quality = 'Z'; renderCatalog();
  check('filter intersection', $('#catalogBody').children.length === catalog.filter(x => x.shape === '3x2' && x.quality === 'Z').length, $('#catalogBody').children.length);
  filters.category = '__not_exist__'; renderCatalog();
  check('empty filter shows hint', $('#catalogBody').children.length === 1 && $('#catalogBody').children[0].children[0].textContent.indexOf('没有藏品') >= 0, $('#catalogBody').children[0].children[0].textContent);
  check('empty filter summary', $('#filterSummary').innerHTML.indexOf('<b>0</b>') >= 0, $('#filterSummary').innerHTML);
  filters.shape = 'all'; filters.quality = 'all'; filters.category = 'all'; renderCatalog();

  /* ---------- 导出 ---------- */
  check('plain export four fields', catalogRows(false).every(r => Object.keys(r).length === 4 && !('icon' in r)), Object.keys(catalogRows(false)[0]).join(','));
  check('plain export field order', Object.keys(catalogRows(false)[0]).join('|') === 'category|quality|warehouse|value', Object.keys(catalogRows(false)[0]).join('|'));
  check('package export has icon', catalogRows(true).every(r => !!r.icon), catalogRows(true)[0].icon);
  check('export ignores filters', filters.quality === 'all' && catalogRows(false).length === 355, catalogRows(false).length);

  /* ---------- 计算器 ---------- */
  check('calc starts empty', $('#calcValue').value === '' && $('#statRange').textContent === '—',
    $('#calcValue').value + '/' + $('#statRange').textContent);
  check('empty input shows hint', $('#resultBody').children[0].children[0].textContent.indexOf('请输入') >= 0,
    $('#resultBody').children[0].children[0].textContent);
  $('#calcValue').value = '77484.54';
  calculate();
  check('total calc rows', $('#resultBody').children.length === 1, $('#resultBody').children.length);
  check('calc mode defaults to cells', calcMode === 'cells' && $('#colCount').textContent === '格数',
    calcMode + '/' + $('#colCount').textContent);
  /* 两个标签共用同一个输入值：切过去数字不变，网格也都在 */
  calcMode = 'units'; applyCalcMode();
  check('switch keeps the number', $('#calcValue').value === '77484.54', $('#calcValue').value);
  check('unit mode keeps grid', document.querySelectorAll('#cellGrid .cell').length > 0 &&
    $('#cellLabel').hidden === false, document.querySelectorAll('#cellGrid .cell').length);
  check('unit mode labels', $('#colCount').textContent === '件数' && $('#statBestLabel').textContent === '最优件数',
    $('#colCount').textContent + '/' + $('#statBestLabel').textContent);
  check('unit range without cell', $('#statRange').textContent === '1 — 25 件', $('#statRange').textContent);
  const unitPass = [];
  for (let n = 1; n <= 25; n++) {
    const t = n * 77484.54, rr = Math.round(t / 50) * 50;
    if (Math.abs(Math.round(rr / n * 100) / 100 - 77484.54) < 1e-9) unitPass.push(n);
  }
  check('unit mode rows match', unitPass.length
    ? $('#resultBody').children.length === unitPass.length
    : /没有候选通过/.test($('#resultBody').children[0].children[0].textContent),
    unitPass.join(',') + '/' + $('#resultBody').children.length);
  /* 件数模式点了末尾被覆盖格：件数下限按「至少覆盖这么多格」推 */
  selectCell(97);
  calculate();
  check('unit range uses selected cell', calcRange().start === Math.ceil(97 / maxItemCells()) &&
    $('#statRange').textContent.indexOf('9 — 25') >= 0, $('#statRange').textContent);
  check('cell label explains unit range', $('#cellLabel').textContent.indexOf('件数从 9') >= 0, $('#cellLabel').textContent);
  $('#calcValue').value = '67646.67';
  calculate();
  check('unit unique count fifteen', $('#resultBody').children.length === 1 &&
    Number($('#resultBody').children[0].children[0].textContent) === 15,
    $('#resultBody').children.length + '/' + $('#resultBody').children[0].children[0].textContent);
  $('#calcValue').value = '77484.54';
  calcMode = 'cells'; applyCalcMode();
  check('cells mode shows grid', document.querySelectorAll('#cellGrid .cell').length > 0,
    document.querySelectorAll('#cellGrid .cell').length);
  check('cells range uses selected cell', $('#statRange').textContent.indexOf('97 — 120') >= 0, $('#statRange').textContent);
  lastCell = 0;
  const totalPass = [];
  for (let n = 90; n <= 120; n++) {
    const t = n * 77484.54, rr = Math.round(t / 50) * 50;
    if (Math.abs(Math.round(rr / n * 100) / 100 - 77484.54) < 1e-9) totalPass.push(n);
  }
  applyCalcMode();
  check('total calc candidates match', $('#resultBody').children.length === totalPass.length, totalPass.join(',') + '/' + $('#resultBody').children.length);
  check('strict round narrows candidates', totalPass.join(',') === '97', totalPass.join(','));
  check('candidate alignment', assistCandidates(67646.67).every(c => Math.abs(c.rounded / c.n - c.reverse) < 1e-9), assistCandidates(67646.67).length);
  check('candidate tolerance', assistCandidates(67646.67).every(c => c.err < 0.01), assistCandidates(67646.67).length);
  strictRound = false;
  const loosePass = [];
  for (let n = 90; n <= 120; n++) {
    const t = n * 77484.54, rr = Math.round(t / 50) * 50;
    if (Math.abs(rr / n - 77484.54) < 0.01) loosePass.push(n);
  }
  strictRound = true;
  check('loose mode widens candidates', loosePass.join(',') === '97,110', loosePass.join(','));
  /* 清空按钮：一下清掉，不用逐位删 */
  $('#calcClear').click();
  check('clear empties input', $('#calcValue').value === '' && $('#statRange').textContent === '—',
    $('#calcValue').value + '/' + $('#statRange').textContent);
  $('#calcValue').value = '77484.54';
  calculate();

  /* ---------- 四舍五入勾选联动 ---------- */
  const toggles = $$('.strict-round');
  check('strict round toggle in settings', toggles.length === 1, toggles.length);
  toggles[0].checked = false;
  toggles[0].emit('change');
  check('toggle switches mode', strictRound === false, strictRound);
  check('toggle syncs all', $$('.strict-round').every(t => t.checked === false),
    $$('.strict-round').map(t => t.checked).join(','));
  check('loose mode renders more rows', $('#resultBody').children.length === 2,
    $('#resultBody').children.length);
  toggles[0].checked = true;
  toggles[0].emit('change');
  check('toggle back to strict', strictRound === true && $$('.strict-round').every(t => t.checked),
    strictRound + '/' + $$('.strict-round').map(t => t.checked).join(','));
  check('strict mode renders one row', $('#resultBody').children.length === 1,
    $('#resultBody').children.length);
  $('#calcValue').value = '0'; scheduleCalc();
  check('invalid avg handled', typeof $('#catalogStatus').textContent === 'string', '');
  $('#calcValue').value = '77484.54';

  /* ---------- 箱体与匹配 ---------- */
  const rg = { id: 1, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: 'all', quality: 'all', shape: 'unknown', shapeMode: 'choice', value: 0 };
  regions.push(rg);
  openRegionModal(rg);
  const allItems = $('#modalItems').children;
  check('all matches listed', allItems.length === regionMatches(rg).length, allItems.length + '/' + regionMatches(rg).length);
  check('every match clickable', allItems.every(x => x.tagName === 'button' && x.listeners.click && x.listeners.click.length), allItems.length);
  const matched0 = regionMatches(rg);
  const chosen = matched0.find(x => x.shape === '1x1');
  const chosenIdx = matched0.indexOf(chosen);
  allItems[chosenIdx].click();
  const icons1 = document.querySelectorAll('#assistGrid .region-icon');
  check('candidate apply icon', icons1.length === 1 && icons1[0].src === chosen.icon &&
    icons1[0].style.gridArea === '1 / 1 / 2 / 2', JSON.stringify(icons1.map(x => [x.src, x.style.gridArea])));
  check('candidate apply fields', rg.category === chosen.category && rg.quality === chosen.quality && rg.shape === chosen.shape && rg.value === chosen.value, JSON.stringify([rg.category, rg.quality, rg.shape, rg.value]));
  check('candidate marked on', $('#modalItems').children.some(x => x.classList.contains('on')), $('#modalItems').children.length);

  const rg2 = { id: 2, rect: { r1: 1, r2: 1, c1: 0, c2: 0 }, category: '音像文件', quality: 'Z', shape: 'unknown', shapeMode: 'choice', value: 0 };
  regions.push(rg2);
  openRegionModal(rg2);
  const counts = {};
  regionMatches(rg2).forEach(x => { counts[x.value] = (counts[x.value] || 0) + 1; });
  const uniqueValue = Number(Object.keys(counts).find(k => counts[k] === 1));
  const target = regionMatches(rg2).find(x => x.value === uniqueValue);
  $('#modalValue').value = String(uniqueValue);
  $('#modalValue').emit('input');
  const icons2 = document.querySelectorAll('#assistGrid .region-icon');
  const targetIcon = icons2.find(x => x.src === target.icon);
  const area2 = (rg2.rect.r1 + 1) + ' / ' + (rg2.rect.c1 + 1) + ' / ' +
    (rg2.rect.r2 + 2) + ' / ' + (rg2.rect.c2 + 2);
  check('manual unique icon', !!targetIcon && targetIcon.style.gridArea === area2,
    JSON.stringify(icons2.map(x => [x.src, x.style.gridArea])));
  check('manual unique fits footprint',
    rg2.rect.r2 - rg2.rect.r1 + 1 === shapeDims(target.shape).h &&
    rg2.rect.c2 - rg2.rect.c1 + 1 === shapeDims(target.shape).w, JSON.stringify(rg2.rect));
  check('manual unique tag', $('#modalMatch').textContent.indexOf('已唯一确定') === 0, $('#modalMatch').textContent);
  $('#modalValue').value = '1'; $('#modalValue').emit('input');
  check('manual no match clears icon',
    !document.querySelectorAll('#assistGrid .region-icon').some(x => x.src === target.icon),
    document.querySelectorAll('#assistGrid .region-icon').length);
  $('#modalValue').value = '0'; $('#modalValue').emit('input');

  check('no old estimate table', !document.querySelector('#estimateBody').children.length, document.querySelector('#estimateBody').children.length);
  check('stat summary rendered', $('#statSummary').children.length === 5, $('#statSummary').children.length);

  /* ---------- 占格可行域 ---------- */
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const makeRegion = (id, n) => { const p = posOf(n); return { id, rect: { r1: p.r, r2: p.r, c1: p.c, c2: p.c }, category: 'all', quality: 'all', shape: 'unknown', shapeMode: 'choice', value: 0 }; };
  [3, 4, 15, 16, 27, 28].forEach((n, i) => regions.push(makeRegion(100 + i, n)));
  const clue = makeRegion(200, 14);
  regions.push(clue); bumpRegionsVersion();
  const raw = regionMatchesRaw(clue), feasible = regionMatches(clue);
  check('geometry excludes matches', feasible.length < raw.length, raw.length + '->' + feasible.length);
  check('geometry filters wide shapes', feasible.every(x => { const d = shapeDims(x.shape); return Math.min(d.w, d.h) <= 2; }), feasible.length);
  check('geometry keeps feasible shapes', feasible.some(x => { const d = shapeDims(x.shape); return Math.min(d.w, d.h) === 2; }), feasible.length);

  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  dragging = true; dragAnchor = 14; dragHover = 25; finishDrag();
  check('multi drag fixes shape', regions.length === 1 && regions[0].shape === '2x2', regions.length + ':' + (regions[0] && regions[0].shape));
  check('multi drag has no unknown shape', regions[0].shape !== 'unknown', regions[0].shape);
  const multi = regions[0];
  const multiPick = catalog.find(x => x.shape === '2x2');
  applyRegionCandidate(multi, multiPick);
  const multiIcons = document.querySelectorAll('#assistGrid .region-icon');
  const multiArea = (multi.rect.r1 + 1) + ' / ' + (multi.rect.c1 + 1) + ' / ' +
    (multi.rect.r2 + 2) + ' / ' + (multi.rect.c2 + 2);
  check('multi-cell icon single overlay', multiIcons.length === 1 && multiIcons[0].src === multiPick.icon &&
    multiIcons[0].style.gridArea === multiArea, JSON.stringify(multiIcons.map(x => [x.src, x.style.gridArea])));
  const coveredCells = document.querySelectorAll('#assistGrid .wcell')
    .filter(c => inRect(multi.rect, Number(c.dataset.n)));
  check('multi-cell icon not repeated', coveredCells.length === 4 && coveredCells.every(c => !c.style.backgroundImage),
    coveredCells.length);
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const grow = makeRegion(220, 66);
  regions.push(grow); bumpRegionsVersion();
  openRegionModal(grow, true);
  const growItem = catalog.find(x => x.shape === '2x2');
  applyRegionCandidate(grow, growItem);
  check('apply grows footprint to item shape',
    grow.rect.r1 === 5 && grow.rect.r2 === 6 && grow.rect.c1 === 5 && grow.rect.c2 === 6,
    JSON.stringify(grow.rect));
  const growIcon = document.querySelectorAll('#assistGrid .region-icon')[0];
  check('grown icon spans item shape', !!growIcon && growIcon.style.gridArea === '6 / 6 / 8 / 8',
    growIcon && growIcon.style.gridArea);
  check('modal header reflects footprint', /覆盖 4 格/.test($('#modalPos').textContent), $('#modalPos').textContent);
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const shrink = { id: 221, rect: { r1: 4, r2: 5, c1: 4, c2: 5 }, category: 'all', quality: 'all', shape: '2x2', shapeMode: 'auto', value: 0 };
  regions.push(shrink); bumpRegionsVersion();
  openRegionModal(shrink, true);
  applyRegionCandidate(shrink, catalog.find(x => x.shape === '1x1'));
  check('apply shrinks footprint to item shape',
    shrink.rect.r1 === 4 && shrink.rect.r2 === 4 && shrink.rect.c1 === 4 && shrink.rect.c2 === 4,
    JSON.stringify(shrink.rect));
  const shrinkIcon = document.querySelectorAll('#assistGrid .region-icon')[0];
  check('shrunk icon spans one cell', !!shrinkIcon && shrinkIcon.style.gridArea === '5 / 5 / 6 / 6',
    shrinkIcon && shrinkIcon.style.gridArea);
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const edge = makeRegion(222, 120);
  regions.push(edge); bumpRegionsVersion();
  openRegionModal(edge, true);
  applyRegionCandidate(edge, catalog.find(x => x.shape === '2x2'));
  check('edge footprint stays inside grid',
    edge.rect.r1 >= 0 && edge.rect.c1 >= 0 && edge.rect.r2 <= 9 && edge.rect.c2 <= 11 &&
    edge.rect.r2 - edge.rect.r1 === 1 && edge.rect.c2 - edge.rect.c1 === 1,
    JSON.stringify(edge.rect));
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const single = makeRegion(210, 40); regions.push(single); bumpRegionsVersion();
  openRegionModal(single);
  check('single cell has two choices', $('#modalFields').children[2].children[1].children.length === 2, $('#modalFields').children[2].children[1].children.length);

  /* ---------- 键盘语义 ---------- */
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const fresh = makeRegion(300, 50); regions.push(fresh); bumpRegionsVersion();
  openRegionModal(fresh, true); confirmRegionModal();
  check('enter keeps a bare mark', regions.some(x => x.id === 300) && $('#regionModal').hidden, regions.length);
  const cancelled = makeRegion(302, 51); regions.push(cancelled); bumpRegionsVersion();
  openRegionModal(cancelled, true); closeRegionModal(true);
  check('esc discards new', !regions.some(x => x.id === 302), regions.length);
  const empty = makeRegion(303, 52); regions.push(empty); bumpRegionsVersion();
  openRegionModal(empty); confirmRegionModal();
  check('enter keeps an empty mark', regions.some(x => x.id === 303), regions.length);
  check('bare mark hints in modal header', (() => {
    openRegionModal(empty);
    const text = $('#modalPos').textContent;
    closeRegionModal(false);
    return text.indexOf('只记这里有物品') >= 0;
  })(), '');
  const saved = makeRegion(301, 60); saved.category = '工业物资';
  regions.push(saved); bumpRegionsVersion();
  openRegionModal(saved);
  const select = $('#modalFields').children[0].querySelector('select');
  select.value = '珠宝饰品'; select.emit('change');
  check('change before esc', saved.category === '珠宝饰品', saved.category);
  closeRegionModal(true);
  check('esc reverts', saved.category === '工业物资' && regions.some(x => x.id === 301), saved.category);
  openRegionModal(saved);
  const select2 = $('#modalFields').children[0].querySelector('select');
  select2.value = '战术装备'; select2.emit('change'); confirmRegionModal();
  check('enter saves', saved.category === '战术装备' && $('#regionModal').hidden, saved.category);
  let prevented = false;
  document.emit('keydown', { key: 'ArrowUp', target: { tagName: 'INPUT', type: 'number' }, preventDefault() { prevented = true; } });
  check('arrow up prevented', prevented, prevented);
  prevented = false;
  document.emit('keydown', { key: 'ArrowDown', target: { tagName: 'INPUT', type: 'number' }, preventDefault() { prevented = true; } });
  check('arrow down prevented', prevented, prevented);
  prevented = false;
  document.emit('keydown', { key: 'ArrowUp', target: { tagName: 'DIV' }, preventDefault() { prevented = true; } });
  check('arrow on div untouched', !prevented, prevented);

  /* ---------- 重叠与去重 ---------- */
  regions = []; bumpRegionsVersion(); modalSnapshot = null;
  const occupied = makeRegion(400, 3); regions.push(occupied); bumpRegionsVersion();
  dragging = true; dragAnchor = 3; dragHover = 4; finishDrag();
  check('overlap drag blocked', regions.length === 1, regions.length);
  regions = []; bumpRegionsVersion();
  const dedupeRg = { id: 410, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: '收藏纪念', quality: 'S', shape: '2x2', shapeMode: 'fixed', value: 0 };
  const keys = regionMatches(dedupeRg).map(x => [x.category, x.quality, x.shape, x.value].join('|'));
  check('matches deduped by four fields', new Set(keys).size === keys.length, keys.length);

  const keyRegion = makeRegion(401, 70); regions.push(keyRegion); bumpRegionsVersion();
  openRegionModal(keyRegion, true);
  document.emit('keydown', { key: 'Escape', preventDefault() {} });
  check('esc key discards', !regions.some(x => x.id === 401) && $('#regionModal').hidden, regions.length);

  /* ---------- 局内统计表 ---------- */
  regions = []; bumpRegionsVersion(); statRows = []; renderStatRows();
  check('stat empty state', $('#statBody').children.length === 1 && $('#statBody').children[0].className === 'stat-empty', $('#statBody').children.length);
  $('#statGroup').value = 'quality'; $('#statValue').value = 'Z'; $('#statAdd').click();
  const dataRows = () => Array.from(document.querySelectorAll('#statBody .stat-row'))
    .filter(x => x.className.indexOf('stat-head') < 0);
  const qrow = dataRows()[0];
  qrow.children[2].children[0].value = '4000000';
  qrow.children[2].children[0].emit('input');
  check('stat total drives candidates', statRows[0].calc.total === 4000000 && statRows[0].calc.cands.length > 0, JSON.stringify(statRows[0].calc.cands.slice(0, 3)));
  check('stat avg auto 2 decimals', statRows[0].calc.avg === Math.round((4000000 / statRows[0].calc.n) * 100) / 100, statRows[0].calc.avg);
  $('#statGroup').value = 'category'; $('#statValue').value = '音像文件'; $('#statAdd').click();
  const crow = dataRows()[1];
  check('stat group titles', $('#statBody').children.filter(x => x.className === 'stat-group-title').length === 2, $('#statBody').children.length);
  crow.children[4].children[0].children[1].value = '2';
  crow.children[4].children[0].children[1].emit('input');
  crow.children[1].children[0].value = '3';
  crow.children[1].children[0].emit('input');
  check('manual count honored', statRows[1].calc.n === 3, statRows[1].calc.n);
  check('stat cells auto', statRows[1].calc.cells === 6, statRows[1].calc.cells);
  runLowerSolve();
  check('stat summary includes marked bound', $('#statSummary').children.length === 5 && $('#statSummary').children[3].children[1].textContent !== '—', $('#statSummary').children[3].children[1].textContent);
  check('full warehouse bound present', $('#statSummary').children[4].children[0].textContent === '填满仓库最低总价', $('#statSummary').children[4].children[0].textContent);
  const avgInput = crow.children[3].children[0];
  avgInput.value = '183940'; avgInput.emit('input');
  check('stat avg input feeds summary', $('#statSummary').children[1].children[1].textContent !== '—', $('#statSummary').children[1].children[1].textContent);
  check('stat avg clears total', statRows[1].total === 0, statRows[1].total);
  check('stat candidates capped', statRows.every(r => r.calc.cands.length <= 25), statRows.map(r => r.calc.cands.length).join(','));
  $('#statGroup').value = 'shape'; $('#statValue').value = '6'; $('#statAdd').click();
  const shapeRow = dataRows()[2];
  check('shape row has no percell input', shapeRow.children[4].children.length === 1, shapeRow.children[4].children.length);
  check('row has six columns', shapeRow.children.length === 6, shapeRow.children.length);
  check('three group titles', $('#statBody').children.filter(x => x.className === 'stat-group-title').length === 3, $('#statBody').children.length);
  shapeRow.children[1].children[0].value = '2'; shapeRow.children[1].children[0].emit('input');
  check('shape row cells auto', statRows[2].calc.cells === 12, statRows[2].calc.cells);
  shapeRow.children[5].click();
  check('stat row delete', statRows.length === 2 && dataRows().length === 2, statRows.length);
  $('#statClear').click();
  check('stat clear', statRows.length === 0 && $('#statBody').children[0].className === 'stat-empty', statRows.length);

  /* ---------- 表格约束箱体与汇总 ---------- */
  regions = []; bumpRegionsVersion();
  $('#statGroup').value = 'quality'; $('#statValue').value = 'Z'; $('#statAdd').click();
  statRows[0].total = 4000000; refreshStatRow(statRows[0]); updateStatTotals();
  const constrained = { id: 500, rect: { r1: 0, r2: 0, c1: 0, c2: 0 }, category: '音像文件', quality: 'Z', shape: 'unknown', shapeMode: 'choice', value: 0 };
  regions.push(constrained);
  const third = { id: 501, rect: { r1: 1, r2: 1, c1: 0, c2: 0 }, category: 'all', quality: 'all', shape: 'unknown', shapeMode: 'choice', value: 0 };
  regions.push(third); bumpRegionsVersion();
  check('stat constrains box', regionMatches(third).every(x => x.quality !== 'Z'), regionMatches(third).filter(x => x.quality === 'Z').length);
  check('stat usage tracks regions', statUsage('category', '音像文件', -1).count === 1 && statUsage('category', '音像文件', -1).cells === 1, JSON.stringify(statUsage('category', '音像文件', -1)));
  check('global includes table total', $('#statSummary').children[1].children[1].textContent === '4,000,000.00', $('#statSummary').children[1].children[1].textContent);
  regions = []; bumpRegionsVersion();
  const outsideValue = catalog.find(x => x.category === '工业物资').value;
  const outside = { id: 520, rect: { r1: 2, r2: 2, c1: 2, c2: 2 }, category: '工业物资', quality: 'all', shape: 'unknown', shapeMode: 'choice', value: outsideValue };
  regions.push(outside); bumpRegionsVersion(); updateStatTotals();
  check('global includes uncovered box', $('#statSummary').children[4].children[1].textContent !== '4,000,000.00', $('#statSummary').children[4].children[1].textContent);

  /* ---------- 结果卡片绑定 ---------- */
  $('#calcValue').value = '77484.54';
  calculate();
  check('estimate card updated', $('#statEstimate').textContent !== '—', $('#statEstimate').textContent);
  check('select not overwritten by calc', $('#statValue').value === 'Z', $('#statValue').value);

  /* ---------- 下载与建格 ---------- */
  let downloaded = null;
  URL.createObjectURL = b => { downloaded = b; return 'blob:x'; };
  downloadBlob(new Blob(['x']), 'a.json');
  check('downloadBlob creates object url', downloaded instanceof Blob, String(downloaded));

  selectCell(97);
  check('selectCell label', $('#cellLabel').textContent.indexOf('第 9 行 第 1 列') >= 0, $('#cellLabel').textContent);
  check('selectCell marks result', lastCell === 97, lastCell);
  check('selectCell schedules calc', calcTimer !== null, String(calcTimer));

  $('#hideTop').checked = false;
  buildGrid();
  check('grid rebuilds full rows', document.querySelectorAll('#cellGrid .cell').length === 120, document.querySelectorAll('#cellGrid .cell').length);
  $('#hideTop').checked = true;
  buildGrid();
  check('grid rebuilds last rows', document.querySelectorAll('#cellGrid .cell').length === 36, document.querySelectorAll('#cellGrid .cell').length);

  $('#calcValue').value = '83.33';
  scheduleCalc();
  check('calc scheduled', calcTimer !== null, String(calcTimer));
  $('#calcValue').value = '77484.54';

  /* ---------- 带图标的下拉 ---------- */
  const ddLabel = el => el.children.length ? el.children[el.children.length - 1].textContent : el.textContent;
  $('#statGroup').value = 'category';
  $('#statGroup').emit('change', { target: $('#statGroup') });
  const ddBtn = $('#statValueDD').children[0], ddList = $('#statValueDD').children[1];
  check('dropdown closed by default', ddList.hidden === true, ddList.hidden);
  check('dropdown button shows current option', ddLabel(ddBtn) === '工业物资', ddLabel(ddBtn));
  ddBtn.click();
  check('dropdown opens', ddList.hidden === false, ddList.hidden);
  check('dropdown lists every option', ddList.children.length === $('#statValue').children.length,
    ddList.children.length + '/' + $('#statValue').children.length);
  check('category options carry icons',
    Array.from(ddList.children).every(o => o.children.length === 2), ddList.children.length);
  const pick = Array.from(ddList.children).find(o => ddLabel(o) === '珠宝饰品');
  pick.click();
  check('picking an option sets value', $('#statValue').value === '珠宝饰品', $('#statValue').value);
  check('picking closes the list', ddList.hidden === true, ddList.hidden);
  check('picking repaints the button', ddLabel(ddBtn) === '珠宝饰品', ddLabel(ddBtn));
  ddBtn.click();
  document.emit('click', { target: { closest: () => null } });
  check('outside click closes the list', ddList.hidden === true, ddList.hidden);
  ddBtn.click();
  document.emit('scroll', { target: { closest: s => (s === '.dd-list' ? {} : null) } });
  check('scrolling inside the list keeps it open', ddList.hidden === false, ddList.hidden);
  document.emit('scroll', { target: { closest: () => null } });
  check('page scroll closes the list', ddList.hidden === true, ddList.hidden);

  const bad = globalThis.__results.filter(r => !r[1]);
  console.log(JSON.stringify(globalThis.__results, null, 2));
  console.log(bad.length ? 'FAIL ' + bad.length : 'ALL PASS ' + globalThis.__results.length);
}, 40);
`;

ctx.__results = results;
vm.runInContext(probe, ctx);

setTimeout(() => {
  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    console.error('FAILED CHECKS');
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    process.exitCode = 1;
  } else {
    console.log('page.test.js: ' + results.length + ' checks passed');
  }
}, 400);
