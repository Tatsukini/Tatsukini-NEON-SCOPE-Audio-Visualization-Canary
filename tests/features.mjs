// 新功能回归：插件去重、模块级钩子
const CDP = 9334;
const list = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json());
const page = list.find((x) => x.type === 'page' && x.url.includes('8643'));
if (!page) { console.log('NO PAGE'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pend = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  seq += 1; const id = seq;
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

// 1. 去重：同源两条，保留高版本
const dedupe = await evaluate(`
  const app = window.neonScope;
  const base = { name: 'Tatsukini-Neon-Dupe', source: 'github:Tatsukini/Tatsukini-Neon-Dupe', entry: 'index.js',
    manifest: { apiVersion: 3, entry: 'index.js' }, code: 'export async function activate(){}', enabled: true };
  app._savePluginRecords([
    { ...base, id: 'dupe', version: '1.0.0' },
    { ...base, id: 'dupe', version: '1.2.0' },
  ]);
  const report = await app._dedupePluginRecords({ silent: true });
  const kept = app._pluginRecords().filter((r) => r.id === 'dupe');
  app._savePluginRecords([]);
  return { count: kept.length, version: kept[0] && kept[0].version, removed: report.removed };
`);
check('同源重复被合并', dedupe.count === 1 && dedupe.version === '1.2.0', `kept=${dedupe.version} removed=${dedupe.removed}`);

// 2. 去重：同名不同 ID 不合并，只提示
const suggest = await evaluate(`
  const app = window.neonScope;
  app._savePluginRecords([
    { id: 'n1', name: 'Tatsukini-Neon-Same', version: '1.0.0', source: 'github:a/b', entry: 'index.js', manifest: { apiVersion: 3 }, code: 'x', enabled: true },
    { id: 'n2', name: 'Tatsukini-Neon_Same', version: '1.0.0', source: 'github:c/d', entry: 'index.js', manifest: { apiVersion: 3 }, code: 'y', enabled: true },
  ]);
  const report = await app._dedupePluginRecords({ silent: true });
  const count = app._pluginRecords().length;
  app._savePluginRecords([]);
  return { count, suggested: report.suggested.length };
`);
check('同名不同 ID 不自动合并', suggest.count === 2 && suggest.suggested >= 1, `count=${suggest.count} suggested=${suggest.suggested}`);

// 3. 模块钩子：transform 生效 + before/after 触发
const hooks = await evaluate(`
  const app = window.neonScope;
  window.__mh = { before: 0, after: 0, transformed: null };
  const code = [
    'export async function activate(ctx) {',
    '  ctx.hooks.on("renderer:module:before", (p) => { window.__mh.before += 1; window.__mh.transformed = p.body && p.body.x; });',
    '  ctx.hooks.on("renderer:module:after", () => { window.__mh.after += 1; });',
    '  ctx.hooks.wrap("renderer:module:transform", (body) => ({ ...body, x: body.x + 40 }));',
    '}',
  ].join('\\n');
  const record = { id: 'hook-mod', name: 'Tatsukini-Neon-HookMod', version: '1.0.0', source: 'local:hook-mod', entry: 'index.js',
    manifest: { name: 'Tatsukini-Neon-HookMod', id: 'hook-mod', version: '1.0.0', apiVersion: 3, entry: 'index.js', permissions: ['modules'] },
    code, enabled: true };
  await app._activatePlugin(record);
  const mod = (app.state.modules || [])[0];
  const originalX = mod ? mod.x : null;
  await new Promise((r) => setTimeout(r, 700));
  const out = { before: window.__mh.before, after: window.__mh.after, seenX: window.__mh.transformed, originalX };
  app._clearPluginHooks('hook-mod');
  app._pluginRuntimes.delete('hook-mod');
  app._savePluginRecords(app._pluginRecords().filter((r) => r.id !== 'hook-mod'));
  return out;
`);
check('模块钩子 before/after 触发', hooks.before > 0 && hooks.after > 0, `before=${hooks.before} after=${hooks.after}`);
check('transform 改写被应用', hooks.seenX === hooks.originalX + 40, `seen=${hooks.seenX} origin=${hooks.originalX}`);

// 4. 钩子清理后不再触发
const cleaned = await evaluate(`
  await new Promise((r) => setTimeout(r, 300));
  return { before: window.__mh.before };
`);
const cleaned2 = await evaluate(`
  await new Promise((r) => setTimeout(r, 500));
  return { before: window.__mh.before };
`);
check('清理后钩子停止触发', cleaned2.before === cleaned.before, `${cleaned.before} → ${cleaned2.before}`);

const failed = results.filter((r) => !r.pass);
console.log('\n──── 功能回归汇总 ────');
console.log(`通过 ${results.length - failed.length}/${results.length}`);
if (failed.length) for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
ws.close();
