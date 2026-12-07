// NEON//SCOPE 崩溃界面（参考 Forge 的加载失败页）
// 目标：启动失败或运行时严重报错时，不让用户面对一片黑，而是给出可读的原因与操作。

const MAX_LOG = 60;
const STORE_KEY = 'neon.crashlog';

const state = {
  logs: [],
  installed: false,
  overlay: null,
};

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function push(level, text) {
  state.logs.push({ at: stamp(), level, text: String(text).slice(0, 4000) });
  if (state.logs.length > MAX_LOG) state.logs.shift();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.logs.slice(-20)));
  } catch { /* 存储不可用时忽略 */ }
}

function logText() {
  return state.logs.map((item) => `[${item.at}] ${item.level} ${item.text}`).join('\n');
}

function ensureOverlay(info) {
  if (state.overlay) return state.overlay;
  const style = document.createElement('style');
  style.textContent = `
    #neonCrash { position: fixed; inset: 0; z-index: 999999; display: flex; align-items: center; justify-content: center;
      background: #0b0710; color: #f2eef5; font: 13px/1.6 "Segoe UI", "Microsoft YaHei UI", sans-serif; padding: 24px; }
    #neonCrash .box { width: min(880px, 100%); max-height: 100%; overflow: auto; border: 1px solid rgba(242,238,245,.18);
      background: #140d1b; padding: 22px 24px; }
    #neonCrash h1 { margin: 0 0 6px; font-size: 20px; letter-spacing: .04em; }
    #neonCrash .meta { color: #a89bb4; font-size: 11px; letter-spacing: .06em; margin-bottom: 14px; }
    #neonCrash .msg { color: #ffb3c7; font-family: Consolas, monospace; font-size: 12px; white-space: pre-wrap;
      border-left: 3px solid #ff5c8a; padding: 8px 10px; background: rgba(255,92,138,.06); margin-bottom: 12px; }
    #neonCrash pre { max-height: 280px; overflow: auto; background: #0d0812; border: 1px solid rgba(242,238,245,.12);
      padding: 10px; font: 11px/1.5 Consolas, monospace; color: #cbbfd6; margin: 0 0 14px; }
    #neonCrash .hint { color: #a89bb4; font-size: 11px; margin-bottom: 14px; }
    #neonCrash .row { display: flex; gap: 8px; flex-wrap: wrap; }
    #neonCrash button { cursor: pointer; padding: 7px 16px; border: 1px solid rgba(242,238,245,.2);
      background: rgba(242,238,245,.06); color: #f2eef5; font-size: 12px; }
    #neonCrash button:hover { background: rgba(242,238,245,.12); }
  `;
  const root = document.createElement('div');
  root.id = 'neonCrash';
  root.innerHTML = `
    <div class="box">
      <h1>NEON//SCOPE 启动/运行出错</h1>
      <div class="meta" id="neonCrashMeta"></div>
      <div class="msg" id="neonCrashMsg"></div>
      <pre id="neonCrashStack"></pre>
      <p class="hint">可以复制日志发给开发者；如果只是某个插件的问题，试着在 设置 → 插件 里停用它。</p>
      <div class="row">
        <button data-crash="copy">复制日志</button>
        <button data-crash="download">下载日志</button>
        <button data-crash="reload">重新加载</button>
        <button data-crash="dismiss">继续 (可能仍不可用)</button>
      </div>
    </div>`;
  document.documentElement.appendChild(root);
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-crash]');
    if (!btn) return;
    if (btn.dataset.crash === 'copy') {
      try { await navigator.clipboard.writeText(info.report); btn.textContent = '已复制'; } catch { btn.textContent = '复制失败'; }
    } else if (btn.dataset.crash === 'download') {
      const blob = new Blob([info.report], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `neon-crash-${Date.now()}.log`;
      a.click();
      URL.revokeObjectURL(a.href);
    } else if (btn.dataset.crash === 'reload') {
      location.reload();
    } else {
      root.remove();
      state.overlay = null;
    }
  });
  state.overlay = root;
  return root;
}

function show({ title, message, stack, fatal }) {
  const build = globalThis.__NEON_BUILD__ || 'unknown';
  const report = [
    `NEON//SCOPE crash report`,
    `build: ${build}`,
    `time: ${stamp()}`,
    `agent: ${navigator.userAgent}`,
    '',
    `[message] ${message || '(none)'}`,
    stack ? `\n[stack]\n${stack}` : '',
    '',
    `[log]`,
    logText(),
  ].join('\n');
  const root = ensureOverlay({ report });
  root.querySelector('#neonCrashMeta').textContent = `${build} · ${stamp()}${fatal ? ' · 致命' : ''}`;
  root.querySelector('#neonCrashMsg').textContent = message || '(无错误信息)';
  root.querySelector('#neonCrashStack').textContent = stack || '(无堆栈)';
  const info = { report };
  state.overlay = root;
  return info;
}

export function installCrashHandler({ build = 'unknown' } = {}) {
  if (state.installed) return;
  state.installed = true;
  globalThis.__NEON_BUILD__ = build;
  push('info', `build ${build} 启动`);

  window.addEventListener('error', (e) => {
    const err = e.error;
    push('error', `${e.message} @ ${e.filename}:${e.lineno}`);
    show({
      message: e.message || String(err || '未知错误'),
      stack: err && err.stack ? err.stack : `${e.filename}:${e.lineno}`,
      fatal: false,
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    const message = reason && reason.message ? reason.message : String(reason);
    push('reject', message);
    show({
      message: `未处理的 Promise 拒绝：${message}`,
      stack: reason && reason.stack ? reason.stack : '',
      fatal: false,
    });
  });

  // 启动看门狗：8 秒后宿主仍未就绪，视为启动失败
  setTimeout(() => {
    if (!globalThis.neonScope) {
      push('boot', '宿主未在 8 秒内初始化');
      show({
        message: '应用未能正常启动：宿主脚本没有完成初始化。可能是资源加载失败或某个插件在启动阶段抛错。',
        stack: logText(),
        fatal: true,
      });
    }
  }, 8000);

  // 记录控制台报错，便于崩溃报告带上上下文
  const originalError = console.error;
  console.error = (...args) => {
    push('console', args.map((a) => (a && a.stack ? a.stack : String(a))).join(' '));
    originalError.apply(console, args);
  };

  return { log: push, show, logText };
}

export const crashLog = { push, logText };
