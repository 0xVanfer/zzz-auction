/* 静态审计：未使用的 CSS 类、孤立标识符、重复 id、调试残留与案例面板入口。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const styleBlock = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
const scriptBlock = HTML.match(/<script>([\s\S]*?)<\/script>/)[1];
const markup = HTML.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script>[\s\S]*?<\/script>/, '');

const results = [];
const check = (name, ok, detail) => results.push([name, !!ok, detail]);

const classNames = Array.from(new Set(Array.from(styleBlock.matchAll(/\.([a-zA-Z][\w-]*)/g)).map(m => m[1])));
const dynamicPrefixes = ['q-'];
const unusedClasses = classNames.filter(cls => {
  const re = new RegExp('(^|[^\\w-])' + cls.replace(/-/g, '\\-') + '($|[^\\w-])');
  if (re.test(markup) || re.test(scriptBlock)) return false;
  return !dynamicPrefixes.some(p => cls.startsWith(p) && scriptBlock.includes(p + "' +"));
});
check('no unused css classes', unusedClasses.length === 0, unusedClasses.join(','));
check('assist grid positioned', /\.assist-grid\s*\{[^}]*position:\s*relative/.test(styleBlock), '');
check('region icon absolute', /\.region-icon\s*\{[^}]*position:\s*absolute/.test(styleBlock), '');

const fnNames = Array.from(new Set(Array.from(scriptBlock.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)).map(m => m[1])));
const lonelyFns = fnNames.filter(n => (scriptBlock.match(new RegExp('\\b' + n + '\\b', 'g')) || []).length < 2);
check('no unreferenced functions', lonelyFns.length === 0, lonelyFns.join(','));

const topVars = Array.from(new Set(Array.from(scriptBlock.matchAll(/^(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/gm)).map(m => m[1])));
const lonelyVars = topVars.filter(n => (n.length < 2 || n.includes('$')) ? false :
  (scriptBlock.match(new RegExp('(^|[^\\w$])' + n.replace(/\$/g, '\\$') + '\\b', 'g')) || []).length < 2);
check('no unused top-level variables', lonelyVars.length === 0, lonelyVars.join(','));

const ids = Array.from(markup.matchAll(/id="([^"]+)"/g)).map(m => m[1]);
const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
check('no duplicate ids', dupIds.length === 0, dupIds.join(','));
const generatedIds = ['tab-catalog', 'tab-assist', 'tab-calc', 'tab-settings', 'tab-about'];
/* id 可以只被标记属性引用（aria-labelledby、aria-controls、for、aria-describedby） */
const ariaRefs = Array.from(markup.matchAll(/(?:aria-labelledby|aria-controls|aria-describedby|for)="([^"]+)"/g))
  .flatMap(m => m[1].split(/\s+/));
const orphanIds = ids.filter(id =>
  !new RegExp("[#'\"]" + id + "['\"]|#" + id + "\\b").test(scriptBlock) &&
  !generatedIds.includes(id) && !ariaRefs.includes(id));
check('no orphan ids', orphanIds.length === 0, orphanIds.join(','));

check('no debugger', !/\bdebugger\b/.test(scriptBlock), '');
check('no console.log in page', !/console\.(log|debug)\(/.test(scriptBlock), '');
check('no todo markers', !/TODO|FIXME|XXX/.test(HTML), '');
const assistAt = markup.indexOf('<section id="tab-assist"');
const assistHead = markup.slice(assistAt, assistAt + 320);
check('dev banner is first in assist', /<section id="tab-assist"[^>]*>\s*<div class="dev-banner"/.test(assistHead), assistHead.slice(0, 120));
check('dev banner text', /开发中/.test(assistHead) && /不能完全依赖/.test(assistHead), '');
check('dev banner style', /\.dev-banner\s*\{/.test(styleBlock) && /\.dev-banner \.tag/.test(styleBlock), '');
check('single script tag', (HTML.match(/<script>/g) || []).length === 1, '');
check('single style tag', (HTML.match(/<style>/g) || []).length === 1, '');
check('no external scripts', !/<script[^>]+src=/.test(HTML), '');
check('page has no canvas', !/<canvas/i.test(scriptBlock), '');
check('page has no pixel apis', !/getImageData|createImageBitmap|toDataURL|getContext\(|new Image\(/.test(scriptBlock), '');
check('page does not analyze screenshots', !/screenshot|截图识别|pixel/i.test(scriptBlock), '');
check('page fetches only catalog and icons', !/fetch\('(?!data\/catalog\.json)/.test(scriptBlock), '');
check('relative data path only', !/fetch\('(http|\/\/)/.test(scriptBlock), '');

/* 脚本里按 id 查询的元素必须在标记里存在，或者由脚本运行时创建。
   DOM 模拟对不存在的 id 会自动返回空元素，测试测不出这类缺失，
   真实浏览器里拿到 null 会让初始化中断，整个页面不可用。 */
const staticIds = new Set(Array.from(markup.matchAll(/\bid="([^"]+)"/g)).map(m => m[1]));
const runtimeIds = new Set([
  ...Array.from(scriptBlock.matchAll(/\.id\s*=\s*'([^']+)'/g)).map(m => m[1]),
  ...Array.from(scriptBlock.matchAll(/\.id\s*=\s*"([^"]+)"/g)).map(m => m[1])
]);
const queriedIds = new Set([
  ...Array.from(scriptBlock.matchAll(/\$\$?\('#([A-Za-z0-9_-]+)/g)).map(m => m[1]),
  ...Array.from(scriptBlock.matchAll(/querySelector(?:All)?\('#([A-Za-z0-9_-]+)/g)).map(m => m[1]),
  ...Array.from(scriptBlock.matchAll(/querySelector(?:All)?\("#([A-Za-z0-9_-]+)/g)).map(m => m[1])
]);
const missingIds = [...queriedIds].filter(id => !staticIds.has(id) && !runtimeIds.has(id));
check('every queried id exists', missingIds.length === 0, missingIds.join(','));

const bad = results.filter(r => !r[1]);
if (bad.length) {
  bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
  console.error('FAIL ' + bad.length);
  process.exitCode = 1;
} else {
  console.log('static.test.js: ' + results.length + ' checks passed');
}
