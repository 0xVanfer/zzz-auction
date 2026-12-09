/* 页面脚本的最小 DOM 模拟，供 Node 环境直接执行 index.html 里的脚本。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const RAW_SCRIPT = HTML.match(/<script>([\s\S]*?)<\/script>/)[1];

/* 覆盖率插桩：每个具名函数入口加一次计数，仅在 PAGE_COVERAGE=1 时启用。
   插桩只用于测试进程，不进入页面文件。 */
function instrument(script) {
  return script.replace(/function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g,
    (m, name, args) => `function ${name}(${args}) { __hit(${JSON.stringify(name)});`);
}
const COVERAGE = process.env.PAGE_COVERAGE === '1';
const SCRIPT = COVERAGE ? instrument(RAW_SCRIPT) : RAW_SCRIPT;
const HITS = new Map();
function __hit(name) { HITS.set(name, (HITS.get(name) || 0) + 1); }
if (COVERAGE) {
  process.on('exit', () => {
    const out = process.env.PAGE_COVERAGE_OUT;
    if (!out) return;
    fs.writeFileSync(out, JSON.stringify(Array.from(HITS.entries())));
  });
}
const CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
const TABS = Array.from(HTML.matchAll(/data-tab="([^"]+)"/g)).map(m => m[1]);

class ClassList {
  constructor() { this.set = new Set(); }
  add(...xs) { xs.forEach(x => x && this.set.add(x)); }
  remove(...xs) { xs.forEach(x => this.set.delete(x)); }
  contains(x) { return this.set.has(x); }
  toggle(x, force) {
    const on = force === undefined ? !this.set.has(x) : !!force;
    on ? this.set.add(x) : this.set.delete(x);
    return on;
  }
}

/* 元素设置 id 后登记到全局表，document.querySelector('#x') 才能命中真实节点 */
const ID_REGISTRY = new Map();

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.classList = new ClassList();
    this.value = '';
    this.textContent = '';
    this._html = '';
    this.hidden = false;
    this.checked = tag === 'input' ? false : undefined;
    this.title = '';
    this.type = '';
    this._className = '';
    this.parentNode = null;
    this._id = '';
  }
  set id(v) {
    this._id = v || '';
    if (this._id) ID_REGISTRY.set(this._id, this);
  }
  get id() { return this._id; }
  set className(v) {
    this._className = v || '';
    this.classList = new ClassList();
    this.classList.add(...this._className.split(/\s+/));
  }
  get className() { return this._className; }
  set innerHTML(v) { this._html = v; if (v === '') this.children = []; }
  get innerHTML() { return this._html; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  emit(t, event = {}) { (this.listeners[t] || []).forEach(f => f(event)); }
  setAttribute(k, v) { this[k] = String(v); }
  getAttribute(k) { return this[k] == null ? null : this[k]; }
  click() { this.emit('click'); }
  querySelector(sel) { return findAll(this, sel)[0] || null; }
  querySelectorAll(sel) { return findAll(this, sel); }
}

function matches(el, sel) {
  if (sel.startsWith('.')) return !!(el.classList && el.classList.contains(sel.slice(1)));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  return el.tagName === sel;
}

function walk(root, fn) { (root.children || []).forEach(c => { fn(c); walk(c, fn); }); }

function findAll(root, sel) {
  const parts = sel.trim().split(/\s+/);
  let nodes = [root];
  parts.forEach((p, i) => {
    const out = [];
    nodes.forEach(n => walk(n, el => { if (el !== n && matches(el, p)) out.push(el); }));
    nodes = i === 0 ? out : nodes.concat(out);
  });
  return nodes;
}

function createEnv(options = {}) {
  /* 每个环境独立，避免上一个环境的节点泄漏到下一个 */
  ID_REGISTRY.clear();
  const location = Object.assign(
    { protocol: 'http:', hostname: '127.0.0.1', port: '8765', search: '', pathname: '/index.html' },
    options.location || {}
  );
  const fetchLog = [];
  const registry = new Map();
  const classRegistry = new Map();
  const documentListeners = {};
  const document = {
    body: new El('body'),
    createElement: tag => new El(tag),
    createTextNode: text => ({ nodeType: 3, textContent: text }),
    querySelector(sel) {
      if (sel.includes(' ') || sel.startsWith('.')) return this.querySelectorAll(sel)[0] || null;
      if (sel.startsWith('#') && ID_REGISTRY.has(sel.slice(1))) return ID_REGISTRY.get(sel.slice(1));
      if (!registry.has(sel)) {
        const el = new El('div');
        el.id = sel.replace(/^#/, '');
        registry.set(sel, el);
      }
      return registry.get(sel);
    },
    querySelectorAll(sel) {
      if (sel === '.tab-btn') {
        return TABS.map(tab => {
          const e = new El('button');
          const m = HTML.match(new RegExp('data-tab="' + tab + '"[^>]*>([^<]+)</button>'));
          e.dataset.tab = tab;
          e.textContent = m ? m[1] : '';
          e.className = 'tab-btn';
          return e;
        });
      }
      if (sel === 'main section') {
        return TABS.map(tab => {
          const e = new El('section');
          e.id = 'tab-' + tab;
          return e;
        });
      }
      const [rootSel, ...rest] = sel.split(' ');
      if (!rest.length && sel.startsWith('.')) {
        // 裸类选择器：从 index.html 里按出现顺序建出对应节点，checked 属性照搬。
        // 结果按选择器缓存，保证多次查询拿到同一批实例，事件监听才能挂得上。
        if (!classRegistry.has(sel)) {
          const cls = sel.slice(1);
          const re = new RegExp('<(\\w+)[^>]*class="' + cls + '"[^>]*>', 'g');
          const out = [];
          let m;
          while ((m = re.exec(HTML))) {
            const e = new El(m[1]);
            e.className = cls;
            e.checked = /\schecked(\s|>|$)/.test(m[0]);
            out.push(e);
          }
          classRegistry.set(sel, out);
        }
        return classRegistry.get(sel);
      }
      const root = rootSel.startsWith('#') ? this.querySelector(rootSel) : this.body;
      return rest.length ? findAll(root, rest.join(' ')) : [];
    },
    addEventListener(t, f) { (documentListeners[t] ||= []).push(f); },
    emit(t, event = {}) { (documentListeners[t] || []).forEach(f => f(event)); },
    elementFromPoint() { return null; }
  };
  const ctx = {
    document, console, setTimeout, clearTimeout, location, __hit,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob, TextEncoder, Uint8Array, Uint32Array, DataView,
    Date, Math, Number, String, Array, Object, Set, JSON, RegExp, Promise,
    fetch(p) {
      fetchLog.push(p);
      if ((options.failFetch || []).includes(p)) {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.reject(500) });
      }
      if (p === 'data/catalog.json') {
        const data = options.brokenCatalog ? { error: 'not an array' } : CATALOG;
        return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
      }
      return Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(fs.readFileSync(path.join(ROOT, p)))
      });
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const defaults = {
    modalValue: '0',
    statGroup: 'quality', statValue: 'Z'
  };
  Object.entries(defaults).forEach(([id, value]) => { document.querySelector('#' + id).value = value; });
  document.querySelector('#hideTop').checked = true;
  vm.runInContext(SCRIPT, ctx);
  return { ctx, document, documentListeners, catalog: CATALOG, html: HTML, script: SCRIPT, location, fetchLog };
}

module.exports = { ROOT, HTML, SCRIPT, CATALOG, El, createEnv, vm };
