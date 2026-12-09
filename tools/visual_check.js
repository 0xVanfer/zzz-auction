#!/usr/bin/env node
/* 推送前的视觉检查。用无头 Chrome 打开页面，确认五个栏目都能正常渲染、
   覆盖层对齐、下拉面板定位、窄屏与多宽度比例都成立，控制台没有异常，
   并保存截图。任一项不通过则以非零码退出。

   用法：node tools/visual_check.js [输出目录]
   依赖：本地已启动静态服务，默认 http://127.0.0.1:8765/index.html
         可用 VISUAL_CHECK_URL 覆盖。
   本机 Chrome 沙箱初始化失败（渲染进程起不来）时，用 CHROME_ARGS 追加启动参数，
   例如 CHROME_ARGS=--no-sandbox node tools/visual_check.js。 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME_BIN ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_ARGS = (process.env.CHROME_ARGS || '').split(/\s+/).filter(Boolean);
const URL = process.env.VISUAL_CHECK_URL || 'http://127.0.0.1:8765/index.html';
const OUT = process.argv[2] || '/tmp/zzz-visual-check';
const PORT = 9350;

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 每个栏目要看什么。阈值按当前页面的实际结构给，低于阈值就是渲染中断。 */
const PROBE = `(() => {
  const q = sel => document.querySelector(sel);
  const count = sel => document.querySelectorAll(sel).length;
  const text = sel => { const el = q(sel); return el ? el.textContent.trim() : null; };
  return {
    visibleSections: Array.from(document.querySelectorAll('main section'))
      .filter(s => !s.hidden).map(s => s.id),
    activeTab: (q('.tab-btn.active') || {}).textContent || null,
    tabCount: count('.tab-btn'),
    catalogLen: typeof catalog !== 'undefined' ? catalog.length : -1,
    calcValue: (q('#calcValue') || {}).value || null,
    resultRows: count('#resultBody tr'),
    statRange: text('#statRange'),
    statPassed: text('#statPassed'),
    calcGridCells: count('#cellGrid .cell'),
    assistCells: count('#assistGrid .wcell'),
    statSummaryCards: count('#statSummary > div'),
    catalogItems: count('.item-card, .cat-card, #catalogGrid > *'),
    aboutTextLen: (text('#tab-about') || '').length,
    aboutUid: /10136996/.test(text('#tab-about') || ''),
    aboutNick: (text('#tab-about') || '').indexOf('烦安抚') >= 0,
    bodyTextLen: document.body.innerText.length
  };
})()`;

const CHECKS = [
  ['只有一个栏目可见', r => r.visibleSections.length === 1, r => r.visibleSections.join(',')],
  ['默认停在计算器', r => r.activeTab === '计算器', r => r.activeTab],
  ['标签数为 5', r => r.tabCount === 5, r => r.tabCount],
  ['图鉴已加载', r => r.catalogLen > 0, r => r.catalogLen],
  ['计算器有候选行', r => r.resultRows > 0, r => r.resultRows],
  ['计算器搜索范围有值', r => !!r.statRange && r.statRange !== '—', r => r.statRange],
  ['计算器网格已渲染', r => r.calcGridCells > 0, r => r.calcGridCells],
  ['箱体网格 120 格', r => r.assistCells === 120, r => r.assistCells],
  ['汇总卡片已渲染', r => r.statSummaryCards > 0, r => r.statSummaryCards],
  ['关于页有作者信息', r => r.aboutTextLen > 60 && r.aboutUid && r.aboutNick,
    r => r.aboutTextLen + '/' + r.aboutUid + '/' + r.aboutNick],
  ['页面有实际文字', r => r.bodyTextLen > 300, r => r.bodyTextLen]
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync('/tmp/zzz-visual-profile-');
  const chrome = spawn(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', ...CHROME_ARGS,
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' });
  const done = code => { try { chrome.kill(); } catch (e) {} try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(code); };

  let targets;
  for (let i = 0; i < 40; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.length) break; } catch (e) {}
    await sleep(250);
  }
  if (!targets || !targets.length) { console.error('无法连接无头 Chrome'); return done(2); }

  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push('异常: ' + (d.exception?.description || d.text));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('控制台: ' + m.params.args.map(a => a.value || a.description).join(' '));
    }
  });
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params }));
  });
  /* 求值失败必须算作不通过，不能静默当成空结果 */
  const evalValue = async (expression) => {
    const r = await send('Runtime.evaluate', { returnByValue: true, expression });
    const detail = r.result && r.result.exceptionDetails;
    if (detail) {
      errors.push('异常: ' + ((detail.exception && detail.exception.description) || detail.text));
      return null;
    }
    return r.result.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL });
  await sleep(1800);

  /* 输入框默认是空的，先填一个值再核对候选渲染 */
  await send('Runtime.evaluate', { expression: `(() => {
    const input = document.querySelector('#calcValue');
    input.value = '77484.54';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()` });
  await sleep(800);

  const results = [];
  const snapshot = async (tab) => {
    if (tab) {
      await send('Runtime.evaluate', { expression: `document.querySelector('[data-tab="${tab}"]').click()` });
      await sleep(400);
    }
    const r = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
    const data = r.result.result.value || null;
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT, `${tab || 'default'}.png`);
    if (shot.result?.data) fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
    return { data, file };
  };

  const first = await snapshot(null);
  if (!first.data) { console.error('页面脚本没有返回数据，页面可能已崩溃'); return done(1); }
  results.push(['默认页', first.data, first.file]);
  for (const tab of ['catalog', 'assist', 'settings', 'about']) {
    const s = await snapshot(tab);
    if (s.data) results.push([tab, s.data, s.file]);
  }

  /* 计算器两个标签共用同一个输入值与同一张格子图 */
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-tab="calc"]').click()` });
  await sleep(300);
  const modeProbe = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const before = document.querySelector('#calcValue').value;
    document.querySelector('#calcModeSwitch [data-mode="units"]').click();
    const out = {
      keptValue: document.querySelector('#calcValue').value === before && before !== '',
      gridVisible: document.querySelectorAll('#cellGrid .cell').length > 0,
      range: document.querySelector('#statRange').textContent
    };
    document.querySelector('#calcModeSwitch [data-mode="cells"]').click();
    return out;
  })()` });
  const mode = modeProbe.result.result.value || { keptValue: false, gridVisible: false, range: '' };

  /* 覆盖层对齐：多格物品只画一张图，且覆盖层与它占的格子并集对齐 */
  const overlay = await evalValue(`(() => {
    document.querySelector('[data-tab="assist"]').click();
    regions = []; regionSeq = 0;
    batchMode = { category: 'all', quality: 'S', shape: 'fixed' };
    const out = { shapes: [] };
    const cases = [['2x2', { r1: 0, r2: 1, c1: 0, c2: 1 }], ['1x1', { r1: 3, r2: 3, c1: 5, c2: 5 }]];
    cases.forEach(([shape, rect]) => {
      applyBatchDrag(rect, null);
      const rg = regions[regions.length - 1];
      applyRegionCandidate(rg, catalog.find(x => x.shape === shape));
      renderRegions();
      const covered = [];
      for (let r = rg.rect.r1; r <= rg.rect.r2; r++) {
        for (let c = rg.rect.c1; c <= rg.rect.c2; c++) {
          const cell = document.querySelector('#assistGrid .wcell[data-n="' + (r * COLS + c + 1) + '"]');
          if (cell) covered.push({ box: cell.getBoundingClientRect(), bg: getComputedStyle(cell).backgroundImage });
        }
      }
      const union = covered.length ? {
        left: Math.min(...covered.map(b => b.box.left)), top: Math.min(...covered.map(b => b.box.top)),
        right: Math.max(...covered.map(b => b.box.right)), bottom: Math.max(...covered.map(b => b.box.bottom))
      } : null;
      /* 覆盖层按中心落在哪个占格并集里归属到区域，不依赖内部实现细节 */
      const icons = union ? Array.from(document.querySelectorAll('.region-icon')).filter(i => {
        const b = i.getBoundingClientRect();
        const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
        return cx >= union.left && cx <= union.right && cy >= union.top && cy <= union.bottom;
      }) : [];
      const icon = icons[0] || null;
      const box = icon ? icon.getBoundingClientRect() : null;
      const inset = box && union ? [union.left - box.left, union.top - box.top,
        box.right - union.right, box.bottom - union.bottom] : null;
      out.shapes.push({
        shape,
        iconCount: icons.length,
        cellBackgrounds: covered.filter(b => b.bg && b.bg !== 'none').length,
        centerDiff: box && union ? Math.max(
          Math.abs((box.left + box.right) / 2 - (union.left + union.right) / 2),
          Math.abs((box.top + box.bottom) / 2 - (union.top + union.bottom) / 2)) : null,
        insetSpread: inset ? Math.max(...inset) - Math.min(...inset) : null,
        insideUnion: box && union ? box.left >= union.left - 0.5 && box.top >= union.top - 0.5 &&
          box.right <= union.right + 0.5 && box.bottom <= union.bottom + 0.5 : false,
        position: icon ? getComputedStyle(icon).position : null
      });
    });
    return out;
  })()`) || { shapes: [] };

  /* 窄屏：加统计行后不能出现横向滚动，箱体网格不能被挤出视口 */
  const narrow = [];
  for (const width of [420, 375]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Runtime.evaluate', { expression: `document.querySelector('[data-tab="assist"]').click()` });
    await sleep(300);
    await send('Runtime.evaluate', { expression: `(() => {
      document.querySelector('#statAdd').click();
      document.querySelector('#statAdd').click();
    })()` });
    await sleep(400);
    const r = await evalValue(`(() => {
      const grid = document.querySelector('#assistGrid').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        gridRight: grid.right,
        gridLeft: grid.left,
        statRows: document.querySelectorAll('#statBody .stat-row, #statRows .stat-row').length
      };
    })()`);
    narrow.push({ width, ...(r || {}) });
  }

  /* 下拉面板：四边都在视口内，面板内部滚动不收起，页面滚动收起 */
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  /* 多屏幕比例：每个宽度都看计算器与估值辅助两屏 */
  const sweep = [];
  for (const width of [1920, 1440, 1280, 1024, 820, 420, 375]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const tab of ['calc', 'assist']) {
      await send('Runtime.evaluate', { expression: `document.querySelector('[data-tab="${tab}"]').click()` });
      await sleep(320);
      const data = await evalValue(`(() => {
        const vw = window.innerWidth;
        const box = sel => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) };
        };
        const tabs = Array.from(document.querySelectorAll('.tab-btn')).map(b => {
          const r = b.getBoundingClientRect();
          return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) };
        });
        /* 位于横向滚动容器里的控件可以超出视口，靠容器内滚动到达 */
        const inScroller = el => {
          for (let n = el.parentElement; n; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth) return true;
          }
          return false;
        };
        const clipped = [];
        document.querySelectorAll('main section:not([hidden]) button, main section:not([hidden]) input')
          .forEach(el => {
            const b = el.getBoundingClientRect();
            if (b.width > 0 && (b.right > vw + 1 || b.left < -1) && !inScroller(el)) {
              clipped.push((el.id || el.className || el.tagName) + '');
            }
          });
        return {
          vw,
          docScrollW: document.documentElement.scrollWidth,
          grid: box('#assistGrid'),
          summary: box('#statSummary'),
          statPanel: box('.stat-panel'),
          minTabHeight: Math.min(...tabs.map(x => x.h)),
          tabsInside: tabs.every(x => x.l >= 0 && x.r <= vw),
          clipped: clipped.slice(0, 6)
        };
      })()`);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(OUT, `w${width}-${tab}.png`);
      if (shot.result && shot.result.data) fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
      sweep.push({ width, tab, ...(data || {}), file });
    }
  }

  const panel = await evalValue(`(() => {
    const btn = document.querySelector('#statValueDD .dd-btn');
    btn.click();
    const list = document.querySelector('#statValueDD .dd-list');
    const box = list.getBoundingClientRect();
    const insideViewport = box.left >= 0 && box.top >= 0 &&
      box.right <= window.innerWidth && box.bottom <= window.innerHeight;
    const openedScroll = document.documentElement.scrollWidth;
    list.scrollTop = 40;
    const stillOpenAfterInnerScroll = list.hidden === false;
    window.scrollTo(0, 200);
    return { insideViewport, openedScroll, stillOpenAfterInnerScroll, innerWidth: window.innerWidth };
  })()`) || {};
  await sleep(300);
  const panelClosed = await evalValue(`document.querySelector('#statValueDD .dd-list').hidden`) === true;
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  let failed = 0;
  console.log('视觉检查 ' + URL);
  console.log('-'.repeat(64));
  const base = results[0][1];
  for (const [name, ok, detail] of CHECKS) {
    const pass = ok(base);
    if (!pass) failed++;
    console.log(`${pass ? '通过' : '失败'}  ${name}${pass ? '' : '  实际: ' + detail(base)}`);
  }
  const modeChecks = [
    ['切到件数后输入值不变', mode.keptValue, mode.range],
    ['件数模式保留格子图', mode.gridVisible, mode.range]
  ];
  for (const [name, ok, detail] of modeChecks) {
    if (!ok) failed++;
    console.log(`${ok ? '通过' : '失败'}  ${name}${ok ? '' : '  实际: ' + detail}`);
  }

  const overlayChecks = [];
  overlay.shapes.forEach(s => {
    overlayChecks.push([`${s.shape} 区域只画一张覆盖图`, s.iconCount === 1, s.iconCount]);
    overlayChecks.push([`${s.shape} 占格本身不贴背景图`, s.cellBackgrounds === 0, s.cellBackgrounds]);
    overlayChecks.push([`${s.shape} 覆盖层绝对定位`, s.position === 'absolute', s.position]);
    overlayChecks.push([`${s.shape} 覆盖层中心与占格并集对齐`, s.centerDiff !== null && s.centerDiff < 1.5, s.centerDiff]);
    overlayChecks.push([`${s.shape} 覆盖层不超出占格并集`, s.insideUnion === true, s.insideUnion]);
    overlayChecks.push([`${s.shape} 覆盖层四边内缩一致`, s.insetSpread !== null && s.insetSpread < 1.5, s.insetSpread]);
  });
  narrow.forEach(n => {
    overlayChecks.push([`${n.width} 宽无横向滚动`, n.scrollWidth <= n.innerWidth, `${n.scrollWidth} > ${n.innerWidth}`]);
    overlayChecks.push([`${n.width} 宽箱体网格在视口内`, n.gridLeft >= 0 && n.gridRight <= n.innerWidth,
      `${n.gridLeft}..${n.gridRight} / ${n.innerWidth}`]);
  });
  overlayChecks.push(['下拉面板四边在视口内', panel.insideViewport === true, JSON.stringify(panel)]);
  overlayChecks.push(['面板展开不撑宽文档', panel.openedScroll <= panel.innerWidth, `${panel.openedScroll} / ${panel.innerWidth}`]);
  overlayChecks.push(['面板内部滚动不收起', panel.stillOpenAfterInnerScroll === true, panel.stillOpenAfterInnerScroll]);
  overlayChecks.push(['页面滚动后面板收起', panelClosed === true, panelClosed]);
  sweep.forEach(s => {
    const label = `${s.width} 宽 ${s.tab === 'calc' ? '计算器' : '估值辅助'}`;
    overlayChecks.push([`${label} 无横向滚动`, s.docScrollW <= s.vw, `${s.docScrollW} / ${s.vw}`]);
    overlayChecks.push([`${label} 标签栏在视口内`, s.tabsInside === true, JSON.stringify(s.tabsInside)]);
    overlayChecks.push([`${label} 控件没有被裁出屏幕`, !s.clipped || s.clipped.length === 0, (s.clipped || []).join(',')]);
    overlayChecks.push([`${label} 标签按钮高度够点`, s.minTabHeight >= 28, s.minTabHeight]);
    if (s.tab === 'assist') {
      overlayChecks.push([`${label} 箱体网格在视口内`, !!s.grid && s.grid.l >= 0 && s.grid.r <= s.vw,
        JSON.stringify(s.grid)]);
      overlayChecks.push([`${label} 汇总卡片在视口内`, !!s.summary && s.summary.l >= 0 && s.summary.r <= s.vw,
        JSON.stringify(s.summary)]);
    }
  });
  for (const [name, ok, detail] of overlayChecks) {
    if (!ok) failed++;
    console.log(`${ok ? '通过' : '失败'}  ${name}${ok ? '' : '  实际: ' + detail}`);
  }
  const noErrors = errors.length === 0;
  if (!noErrors) failed++;
  console.log(`${noErrors ? '通过' : '失败'}  控制台无异常${noErrors ? '' : '  ' + errors.length + ' 条'}`);
  errors.forEach(e => console.log('      ' + e.slice(0, 160)));

  console.log('-'.repeat(64));
  console.log('截图:');
  results.forEach(([name, , file]) => console.log(`  ${name}: ${file}`));
  console.log(failed ? `\n${failed} 项不通过，不要推送` : '\n全部通过');
  ws.close();
  return done(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(2); });
