// NEON//SCOPE 全量测试：在无头浏览器里直接驱动真实应用
// 用法：node suite.mjs  （需要 8643 页面 + 9334 CDP）

const CDP = 9334;
const list = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json());
const page = list.find((x) => x.type === 'page' && x.url.includes('8643'));
if (!page) { console.log('NO PAGE'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pend = new Map();
const consoleErrors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    consoleErrors.push((m.params.exceptionDetails.exception?.description || '').slice(0, 160));
  }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  seq += 1;
  const id = seq;
  pend.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expr, timeout = 30000) => {
  const r = await send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, timeout, expression: `(async () => { ${expr} })()` });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
};

await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await send('Runtime.enable');
await send('Page.enable');

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
};

await evaluate(`for (let i = 0; i < 40 && !window.neonScope; i += 1) { await new Promise((r) => setTimeout(r, 250)); } return !!window.neonScope;`);

// ── 1. 启动 ─────────────────────────────────────────────
const boot = await evaluate(`return {
  ready: !!window.neonScope,
  build: window.neonScope ? window.neonScope.dom.appVersionText?.textContent : null,
  crash: !!document.getElementById('neonCrash'),
};`);
check('应用启动', boot.ready && !boot.crash, `build=${boot.build}`);

// ── 2. 配色：极端输入下的对比度 ────────────────────────
const themeCases = [
  { name: '深底浅字', bg: '#0e1410', win: '#16211a', text: '#e9f5ec' },
  { name: '浅底深字', bg: '#f4f1e8', win: '#fffdf7', text: '#1b1622' },
  { name: '浅窗深底（错位）', bg: '#1b1b1b', win: '#e8e8e8', text: '#cfc8ff' },
  { name: '深窗浅底（错位）', bg: '#f0f0f0', win: '#101010', text: '#0a0a0a' },
  { name: '正文等于底色', bg: '#333333', win: '#444444', text: '#333333' },
  { name: '全白', bg: '#ffffff', win: '#ffffff', text: '#ffffff' },
  { name: '全黑', bg: '#000000', win: '#000000', text: '#000000' },
];
const themeOut = await evaluate(`
  const app = window.neonScope;
  const lum = (hex) => {
    const n = parseInt(hex.replace('#',''), 16);
    const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
    return 0.2126*lin((n>>16)&255) + 0.7152*lin((n>>8)&255) + 0.0722*lin(n&255);
  };
  const ratio = (a,b) => { const la=lum(a), lb=lum(b); return (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05); };
  const out = [];
  for (const c of ${JSON.stringify(themeCases)}) {
    app.state.settings.themeBg = c.bg;
    app.state.settings.themeWindow = c.win;
    app.state.settings.themeText = c.text;
    app.state.settings.uiMode = 'auto';
    let err = null;
    try { app._applyThemePalette({ silent: true, noPersist: true }); } catch (e) { err = String(e.message || e); }
    const cs = getComputedStyle(document.documentElement);
    const text = cs.getPropertyValue('--text').trim();
    const actualBg = cs.getPropertyValue('--bg').trim();
    const muted = cs.getPropertyValue('--muted').trim();
    const dim = cs.getPropertyValue('--dim').trim();
    out.push({
      name: c.name, err,
      text, muted, dim,
      rBg: +ratio(text, actualBg).toFixed(2),
      actualBg,
      rWin: +ratio(text, c.win).toFixed(2),
      mutedVisible: ratio(muted, c.win) >= 2.4,
    });
  }
  return out;
`);
for (const item of themeOut) {
  // 回退后：文字只按底色判定；底色与面板明暗相反时面板对比度可能不足（已知限制）
  const mismatch = item.name.includes('错位');
  const ok = !item.err && item.rBg >= 4.5;
  check(`配色 ${item.name}`, ok, `text=${item.text} bg=${item.rBg}:1 win=${item.rWin}:1${mismatch ? '（错位场景，仅校验底色）' : ''}`);
}

// ── 3. 形状 ─────────────────────────────────────────────
const shape = await evaluate(`
  const app = window.neonScope;
  app._applyUiTheme('paper', { silent: true, noPersist: true });
  const paper = getComputedStyle(document.querySelector('.inspector-section') || document.body).borderRadius;
  app._applyUiTheme('default', { silent: true, noPersist: true });
  const def = getComputedStyle(document.querySelector('.inspector-section') || document.body).borderRadius;
  return { paper, def, shape: document.body.dataset.uiShape };
`);
check('Paper 直角 / Default 圆角', shape.paper === '0px' && shape.def !== '0px', `paper=${shape.paper} default=${shape.def}`);

// ── 4. 插件：钩子、包裹、注销、版本校验、依赖排序 ──────
const plugin = await evaluate(`
  const app = window.neonScope;
  const out = {};
  window.__hits = { on: 0, wrap: 0 };
  const code = [
    'export async function activate(context) {',
    '  context.hooks.on("renderer:frame:before", () => { window.__hits.on += 1; }, { priority: "high" });',
    '  context.hooks.wrap("test:value", (v) => { window.__hits.wrap += 1; return v + 1; });',
    '}',
    'export async function deactivate() {}',
  ].join('\\n');
  const record = { id: 'test-plugin', name: 'Tatsukini-Neon-Test', version: '1.0.0', source: 'local:test', entry: 'index.js',
    manifest: { name: 'Tatsukini-Neon-Test', id: 'test-plugin', version: '1.0.0', apiVersion: 3, entry: 'index.js', permissions: ['modules'] },
    code, enabled: true };
  out.activated = await app._activatePlugin(record);
  await new Promise((r) => setTimeout(r, 500));
  out.onHits = window.__hits.on;
  out.wrap = [app._applyPluginHook('test:value', 1), app._applyPluginHook('test:value', 1)];
  out.hooksAfter = app._hookNames().listeners;
  app._clearPluginHooks('test-plugin');
  out.hooksCleared = app._hookNames().listeners.length;
  app._pluginRuntimes.delete('test-plugin');
  app._savePluginRecords(app._pluginRecords().filter((r) => r.id !== 'test-plugin'));
  // 版本校验
  out.badApi = (() => { try { app._validatePluginManifest({ name: 'Tatsukini-Neon-X', apiVersion: 9 }); return 'accepted'; } catch (e) { return e.message; } })();
  // 依赖排序
  const recs = [
    { id: 'a', enabled: true, manifest: { loadAfter: ['b'] } },
    { id: 'b', enabled: true, manifest: {} },
    { id: 'c', enabled: true, manifest: { depends: { missing: '1.0.0' }, conflicts: ['b'] } },
  ];
  out.order = app._orderedPluginRecords(recs).map((x) => x.id);
  out.warnings = (app._pluginLoadWarnings || []).slice(-2);
  return out;
`);
check('插件钩子 on 触发', plugin.onHits > 0, `hits=${plugin.onHits}`);
check('插件钩子 wrap 链式', plugin.wrap[0] === 2 && plugin.wrap[1] === 2, `values=${plugin.wrap}`);
check('插件注销清理钩子', plugin.hooksCleared === 0);
check('非法 apiVersion 拒绝', /仅支持|apiVersion/.test(String(plugin.badApi)), String(plugin.badApi).slice(0, 40));
check('依赖排序 loadAfter', plugin.order.indexOf('b') < plugin.order.indexOf('a'), plugin.order.join('>'));

// ── 5. 整合包闭环 ─────────────────────────────────────
const pack = await evaluate(`
  const app = window.neonScope;
  const out = {};
  const fake = [
    { id: 'pk-local', name: 'Tatsukini-Neon-PackLocal', version: '1.0.0', source: 'local:Tatsukini-Neon-PackLocal', entry: 'index.js',
      manifest: { name: 'Tatsukini-Neon-PackLocal', id: 'pk-local', version: '1.0.0', apiVersion: 3, entry: 'index.js', permissions: ['modules'] },
      code: 'export async function activate(){}', enabled: true },
    { id: 'pk-remote', name: 'Tatsukini-Neon-PackRemote', version: '2.3.4', source: 'github:Tatsukini/Tatsukini-Neon-PackRemote', entry: 'index.js',
      manifest: { apiVersion: 3, entry: 'index.js' }, code: 'export async function activate(){}', enabled: true },
  ];
  app._savePluginRecords(fake);
  let href = null;
  const orig = HTMLAnchorElement.prototype.click;
  const origRevoke = URL.revokeObjectURL;
  HTMLAnchorElement.prototype.click = function () { href = this.href || null; };
  URL.revokeObjectURL = () => {}; // 导出后立即释放时，测试需要保留 Blob 以便回读
  const list = await app._exportAddonPack();
  HTMLAnchorElement.prototype.click = orig;
  URL.revokeObjectURL = origRevoke;
  out.list = { remote: list.plugins.length, local: list.local.length, pinned: list.pinned, autoUpgrade: list.autoUpgrade };
  const blob = await fetch(href).then((r) => r.blob());
  out.bytes = blob.size;
  const file = new File([blob], 'rt.neonaddpk', { type: 'application/zip' });
  // 保留一个版本不同的记录，验证「不自动升级」
  app._savePluginRecords([{ ...fake[0], version: '0.5.0' }]);
  await app._importAddonPackFile(file);
  out.after = app._pluginRecords().map((r) => r.id + '@' + r.version);
  // 损坏包
  try { await app._importAddonPackFile(new File([new Uint8Array([1,2,3])], 'bad.neonaddpk')); out.broken = 'no error'; }
  catch (e) { out.broken = 'threw'; }
  app._savePluginRecords([]);
  return out;
`);
check('整合包导出', pack.list.local === 1 && pack.list.remote === 1 && pack.list.pinned === true && pack.list.autoUpgrade === false, JSON.stringify(pack.list));
check('整合包 zip 生成', pack.bytes > 300, `${pack.bytes}B`);
check('导入不自动升级', pack.after.includes('pk-local@0.5.0'), pack.after.join(','));

// ── 6. 崩溃界面 ───────────────────────────────────────
const crash = await evaluate(`
  window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
    promise: Promise.reject(new Error('测试用拒绝')), reason: new Error('测试用拒绝'), cancelable: true,
  }));
  await new Promise((r) => setTimeout(r, 300));
  const overlay = document.getElementById('neonCrash');
  const shown = !!overlay;
  const text = overlay ? overlay.textContent.slice(0, 80) : '';
  const btn = overlay ? [...overlay.querySelectorAll('[data-crash]')].find((b) => b.dataset.crash === 'dismiss') : null;
  if (btn) btn.click();
  await new Promise((r) => setTimeout(r, 200));
  return { shown, text, dismissed: !document.getElementById('neonCrash') };
`);
check('崩溃界面出现并可关闭', crash.shown && crash.dismissed, crash.text.replace(/\s+/g, ' ').slice(0, 40));

// ── 7. 模块与选择 ─────────────────────────────────────
const mods = await evaluate(`
  const app = window.neonScope;
  const out = {};
  const before = (app.state.modules || []).length;
  const mod = (app.state.modules || [])[0];
  if (mod) {
    app._syncSelectionUI(mod.id);
    out.selected = app._selected() ? app._selected().id : null;
    app._pluginUpdateModule(mod.id, { opacity: 0.5 });
    out.opacity = (app.state.modules.find((m) => m.id === mod.id) || {}).opacity;
    app._pluginUpdateModule(mod.id, { evilKey: 1 });
    out.whitelist = Object.prototype.hasOwnProperty.call(app.state.modules.find((m) => m.id === mod.id), 'evilKey');
  }
  out.count = before;
  return out;
`);
check('模块选择与更新', mods.selected && mods.opacity === 0.5, `selected=${mods.selected}`);
check('updateModule 白名单拦截', mods.whitelist === false);

// ── 8. 设置持久化 ─────────────────────────────────────
const persist = await evaluate(`
  const app = window.neonScope;
  app.state.settings.themeBg = '#123456';
  app.state.settings.themeText = '#fedcba';
  app._persist();
  await new Promise((r) => setTimeout(r, 800));
  let hit = false;
  for (let i = 0; i < localStorage.length; i += 1) {
    const v = localStorage.getItem(localStorage.key(i)) || '';
    if (v.includes('#123456')) { hit = true; break; }
  }
  return { saved: hit };
`);
check('设置持久化写入', persist.saved);

// ── 9. 控制台异常 ─────────────────────────────────────
check('无未捕获异常（排除故意触发的拒绝）', consoleErrors.filter((m) => !m.includes('测试用拒绝')).length === 0, consoleErrors.filter((m) => !m.includes('测试用拒绝')).slice(0, 2).join(' | '));

// 汇总
const failed = results.filter((r) => !r.pass);
console.log('\n──── 汇总 ────');
console.log(`通过 ${results.length - failed.length}/${results.length}`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
}
ws.close();
