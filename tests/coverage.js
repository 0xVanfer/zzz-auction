/* 页面脚本函数级覆盖率：插桩后依次运行全部页面测试，汇总未执行的具名函数。
   用法：node tests/coverage.js [--min=90] */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPT = HTML.match(/<script>([\s\S]*?)<\/script>/)[1];
const NAMES = Array.from(SCRIPT.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)).map(m => m[1]);
const UNIQUE = Array.from(new Set(NAMES));

const TESTS = ['page.test.js', 'export.test.js', 'edge.test.js', 'failure.test.js', 'static.test.js', 'lower.test.js', 'conflict.test.js', 'catalog_sweep.test.js'];
const tmp = path.join(require('os').tmpdir(), `zzz-cov-${process.pid}`);
fs.mkdirSync(tmp, { recursive: true });

const hits = new Map();
for (const t of TESTS) {
  const out = path.join(tmp, t + '.json');
  try {
    execFileSync(process.execPath, [path.join(__dirname, t)], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { PAGE_COVERAGE: '1', PAGE_COVERAGE_OUT: out }),
      stdio: 'pipe'
    });
  } catch (err) {
    console.error('test failed:', t);
    process.stdout.write(String(err.stdout || ''));
    process.stderr.write(String(err.stderr || ''));
    process.exit(1);
  }
  if (fs.existsSync(out)) {
    JSON.parse(fs.readFileSync(out, 'utf8')).forEach(([name, n]) => {
      hits.set(name, (hits.get(name) || 0) + n);
    });
  }
}

const called = UNIQUE.filter(n => (hits.get(n) || 0) > 0);
const missed = UNIQUE.filter(n => !(hits.get(n) || 0));
const pct = UNIQUE.length ? (called.length / UNIQUE.length) * 100 : 0;
const minArg = process.argv.find(a => a.startsWith('--min='));
const min = minArg ? Number(minArg.slice(6)) : 95;

console.log(`function coverage: ${called.length}/${UNIQUE.length} = ${pct.toFixed(1)}%`);
if (missed.length) console.log('not called: ' + missed.join(', '));
fs.rmSync(tmp, { recursive: true, force: true });
if (pct < min) {
  console.error(`coverage below ${min}%`);
  process.exitCode = 1;
}
