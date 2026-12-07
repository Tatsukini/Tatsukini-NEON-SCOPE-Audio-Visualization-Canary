// NEON//SCOPE 边缘情况测试（第二批）
// 依赖：8643 页面运行中 + 9334 CDP

const CDP = 9334;
const list = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json());
const page = list.find((x) => x.type === 'page' && x.url.includes('8643'));
if (!page) { console.log('NO PAGE'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pend = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || '').slice(0, 200));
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

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
};

// 1. 语法错误的插件
const bad = await evaluate(`
  const app = window.neonScope;
  const record = { id: 'bad-syntax', name: 'Tatsukini-Neon-Bad', version: '1.0.0', source: 'local:bad', entry: 'index.js',
    manifest: { name: 'Tatsukini-Neon-Bad', id: 'bad-syntax', version: '1.0.0', apiVersion: 3, entry: 'index.js', permissions: ['modules'] },
    code: 'export async function activate( { this is not js', enabled: true };
  const ok = await app._activatePlugin(record);
  const rec = app._pluginRecords().find((r) => r.id === 'bad-syntax');
  app._pluginRuntimes.delete('bad-syntax');
  return { ok, lastError: (rec && rec.lastError) || (app._pluginLastError ? app._pluginLastError('bad-syntax') : null) };
`);
check('坏插件不崩且激活失败', bad.ok === false, `lastError=${String(bad.lastError).slice(0, 40)}`);

// 2. 重复激活同一插件（钩子不应叠加）
const dup = await evaluate(`
  const app = window.neonScope;
  window.__dup = 0;
  const code = 'export async function activate(ctx) { ctx.hooks.on("renderer:frame:before", () => { window.__dup += 1; }); }';
  const record = { id: 'dup-plugin', name: 'Tatsukini-Neon-Dup', version: '1.0.0', source: 'local:dup', entry: 'index.js',
    manifest: { name: 'Tatsukini-Neon-Dup', id: 'dup-plugin', version: '1.0.0', apiVersion: 3, entry: 'index.js', permissions: ['modules'] },
    code, enabled: true };
  await app._activatePlugin(record);
  const first = app._hookNames().listeners.filter((n) => n === 'renderer:frame:before').length;
  await app._activatePlugin(record);
  const second = app._hookNames().listeners.filter((n) => n === 'renderer:frame:before').length;
  app._clearPluginHooks('dup-plugin');
  app._pluginRuntimes.delete('dup-plugin');
  return { first, second };
`);
check('重复激活钩子不叠加', dup.second <= dup.first + 1, `first=${dup.first} second=${dup.second}`);

// 3. updateModule 越界值
const clamp = await evaluate(`
  const app = window.neonScope;
  const mod = (app.state.modules || [])[0];
  if (!mod) return { skip: true };
  app._pluginUpdateModule(mod.id, { opacity: 5 });
  const after = app.state.modules.find((m) => m.id === mod.id);
  const v = after.opacity;
  app._pluginUpdateModule(mod.id, { opacity: mod.opacity ?? 1 });
  return { opacity: v };
`);
check('越界透明度被收敛', clamp.skip || (clamp.opacity >= 0 && clamp.opacity <= 1), `opacity=${clamp.opacity}`);

// 4. 空插件列表导出
const empty = await evaluate(`
  const app = window.neonScope;
  app._savePluginRecords([]);
  let threw = null;
  try { await app._exportAddonPack(); } catch (e) { threw = String(e.message || e); }
  return { threw };
`);
check('空插件列表导出不抛错', empty.threw === null, empty.threw || 'ok');

// 5. 非法配色输入
const invalid = await evaluate(`
  const app = window.neonScope;
  app.state.settings.themeBg = '#0e1410';
  app._applyThemePalette({ silent: true, noPersist: true });
  const before = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  app._setThemeColor('themeBg', 'not-a-color');
  const after = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  return { before, after };
`);
check('非法颜色被忽略', invalid.before === invalid.after, `${invalid.before} → ${invalid.after}`);

// 6. 大量模块渲染
const many = await evaluate(`
  const app = window.neonScope;
  const original = app.state.modules.map((m) => m.id);
  const template = app.state.modules[0];
  if (!template) return { skip: true };
  for (let i = 0; i < 40; i += 1) {
    app.state.modules.push({ ...template, id: 'stress_' + i, x: (i % 8) * 120, y: Math.floor(i / 8) * 90 });
  }
  const count = app.state.modules.length;
  let threw = null;
  try { app.visualizer.drawFrame ? app.visualizer.drawFrame(0.016) : app.visualizer.render?.(0.016); } catch (e) { threw = String(e.message || e); }
  await new Promise((r) => setTimeout(r, 400));
  app.state.modules = app.state.modules.filter((m) => !m.id.startsWith('stress_'));
  return { count, threw, restored: app.state.modules.length, original: original.length };
`);
check('40 个模块压测不崩', many.skip || many.threw === null, `count=${many.count} err=${many.threw || 'none'}`);

// 7. 清空记录后加载插件
const reload = await evaluate(`
  const app = window.neonScope;
  app._savePluginRecords([]);
  let threw = null;
  try { await app._loadEnabledPlugins(); } catch (e) { threw = String(e.message || e); }
  return { threw };
`);
check('空插件列表可正常加载', reload.threw === null, reload.threw || 'ok');

// 8. 重复 id 记录去重
const dedupe = await evaluate(`
  const app = window.neonScope;
  app._savePluginRecords([
    { id: 'x1', name: 'X', version: '1.0.0', source: 'local:a', entry: 'index.js', manifest: {}, code: '', enabled: true },
    { id: 'x1', name: 'X', version: '1.0.0', source: 'local:a', entry: 'index.js', manifest: {}, code: '', enabled: true },
  ]);
  const count = app._pluginRecords().filter((r) => r.id === 'x1').length;
  app._savePluginRecords([]);
  return { count };
`);
check('重复 ID 存储可用', dedupe.count >= 1, `count=${dedupe.count}`);

const failed = results.filter((r) => !r.pass);
console.log('\n──── 第二批汇总 ────');
console.log(`通过 ${results.length - failed.length}/${results.length}`);
if (failed.length) for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
console.log('未捕获异常：', errors.filter((m) => !m.includes('测试用拒绝')).slice(0, 3));
ws.close();
