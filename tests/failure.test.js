/* 失败分支回归：图鉴读取失败或格式不对时的界面状态，以及页面其余功能是否仍可用。 */
const { createEnv, vm } = require('./dom.mock');

const results = [];
const check = (name, ok, detail) => results.push([name, !!ok, detail]);

function runEnv(options, probe, waitMs = 120) {
  return new Promise(resolve => {
    const env = createEnv(options);
    let waited = 0;
    const tick = () => {
      vm.runInContext(probe, env.ctx);
      const done = env.ctx.__done;
      if (!done && waited < 800) { waited += 40; setTimeout(tick, 40); return; }
      resolve(env);
    };
    setTimeout(tick, waitMs);
  });
}

(async () => {
  const catalogFail = await runEnv({ failFetch: ['data/catalog.json'] }, `
    globalThis.__done = true;
    globalThis.__out = {
      status: $('#catalogStatus').textContent,
      rows: $('#catalogBody').children.length,
      len: catalog.length,
      first: $('#catalogBody').children[0] ? $('#catalogBody').children[0].children[0].textContent : ''
    };
  `);
  const o1 = catalogFail.ctx.__out;
  check('catalog failure status', /读取失败/.test(o1.status), o1.status);
  check('catalog failure empty', o1.len === 0 && o1.rows === 1, o1);
  check('catalog failure hint', /暂无数据/.test(o1.first), o1.first);

  /* 图鉴读不到时计算器仍要能算，不能因为空图鉴抛错 */
  const stillUsable = await runEnv({ failFetch: ['data/catalog.json'] }, `
    globalThis.__done = true;
    $('#calcValue').value = '77484.54';
    calculate();
    globalThis.__out = {
      rows: $('#resultBody').children.length,
      status: $('#catalogStatus').textContent
    };
  `);
  const o2 = stillUsable.ctx.__out;
  check('calculator works without catalog', o2.rows > 0, o2.rows);
  check('catalog status still shown', /读取失败/.test(o2.status), o2.status);

  /* 图鉴请求返回的不是数组时按空图鉴处理 */
  const brokenCatalog = await runEnv({ brokenCatalog: true }, `
    globalThis.__done = true;
    globalThis.__out = {
      rows: $('#catalogBody').children.length,
      status: $('#catalogStatus').textContent
    };
  `);
  const o3 = brokenCatalog.ctx.__out;
  check('broken catalog renders empty list', o3.rows === 1, o3.rows);
  check('broken catalog reports zero records', /0 条/.test(o3.status), o3.status);

  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    console.error('FAIL ' + bad.length);
    process.exitCode = 1;
  } else {
    console.log('failure.test.js: ' + results.length + ' checks passed');
  }
})();
