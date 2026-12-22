# NEON//SCOPE 架构与模块边界（2026-12-20）

> 目的：把 13,000 行的 `app.js` 拆成可独立查阅的领域模块，让上下文装不下整个软件的人/AI 也能高精度地找到
> 并修改一个功能，而不必通读全部源码。**用户可见行为与拆分前完全一致。**

## 1. 分层总览

```
index.html + styles.css + js/i18n.js（静态文案）
        │
        ▼
js/app.js（1.8k 行）── 启动装配
  ├─ import 共享层 / 引擎层
  ├─ class NeonScopeApp { constructor() { … } }
  ├─ __APP_CTX = { 151 个顶层常量/导入/工具 }
  └─ Object.assign(NeonScopeApp.prototype, 18 个 domain mixin(__APP_CTX))
        │
        ├── js/app/*.js        领域方法（18 个文件，450 个方法）
        │     lifecycle / ui-bindings / ui-misc / updates / timeline / archive /
        │     plugins / info-keyframes / action-builder / panels / shortcuts /
        │     playback / autosave / modules / theme-color / settings-power /
        │     export-ui / app-core
        │
        ├── 共享与引擎（ES module，纯函数优先）
        │     core.js      常量、默认设置、模块定义、纯工具、模块位置规则
        │     audio.js     AudioEngine（解码/播放/分析）
        │     visualizer.js Visualizer（canvas、模块拖拽/缩放、overlay、主题绘制）
        │     modules.js   每个可视化模块的 Canvas 绘制函数
        │     background.js 动态 GPU 等离子 / 背景渲染
        │     exporter.js + hdr.js  导出管线（MediaRecorder → FFmpeg）
        │     midi.js / music.js / demo.js    MIDI 解析、乐理、示例
        │     archive-store.js / neonzip.js  IndexedDB 存档 + ZIP
        │     market.js / sfx.js / crash.js / i18n.js
        │
        └── native/*.cs（WinForms + WebView2 + Kestrel 宿主）
              Program / AppPaths / ChildProcessGuard
              MainForm / SettingsForm / StageForm / ExportLogForm …
              ServerHost（/api/*：ffmpeg 转码、上传、日志、本地文件）
```

## 2. app 领域模块表（自动生成）

| 文件 | 职责 | 方法数 | ctx 依赖数 |
| --- | --- | ---: | ---: |
| `js/app/action-builder.js` | 动画动作构建器（字段表单 / 生成动作文本 / 插入） | 19 | 7 |
| `js/app/app-core.js` | 专注模式 / 弹窗 / 新工程流程 / 健康检查 / 持久化保存 / toast | 14 | 10 |
| `js/app/archive.js` | 工程存档（.NEON）读写 / 布局槽 / 文件选择与读取 | 20 | 14 |
| `js/app/autosave.js` | 自动存档、退出冲洗、会话恢复、示例音轨与音频/MIDI 装载 | 20 | 20 |
| `js/app/export-ui.js` | 导出面板 UI / 导出设置 / 纯音频导出 / 开始录制导出 | 19 | 17 |
| `js/app/info-keyframes.js` | 歌曲信息、封面、关键帧编辑器、自动化曲线 | 24 | 10 |
| `js/app/lifecycle.js` | 启动 / 设置加载 / 状态归一化 / 原生桥接基础 | 19 | 30 |
| `js/app/modules.js` | 模块库 / 添加 / 选中 / 几何属性 / MIDI 总线 / 鼓机步进板 | 50 | 31 |
| `js/app/panels.js` | 面板 / 子面板：浮动、拖拽、显隐、布局记忆 | 29 | 3 |
| `js/app/playback.js` | 播放/暂停/跳转、音频状态、tick、开始遮罩、启动引导（_boot） | 16 | 8 |
| `js/app/plugins.js` | 插件系统：安装 / 权限 / 钩子 / 设置面板 / 插件市场 / 插件包 | 88 | 48 |
| `js/app/settings-power.js` | 模块右键菜单 / 硬件监控与配额 / 设置同步 / 背景图片设置 | 22 | 15 |
| `js/app/shortcuts.js` | shortcuts：全局按键、动作分发、键位录制与映射表 | 17 | 9 |
| `js/app/theme-color.js` | 预设布局应用 / 主题配色 / 界面缩放 / 颜色选择器 | 24 | 19 |
| `js/app/timeline.js` | 时间轴 / 关键帧动画 / 动画脚本 / 动作时间线 | 39 | 9 |
| `js/app/ui-bindings.js` | _bindUI：所有 DOM 控件的事件绑定（启动时执行一次） | 1 | 15 |
| `js/app/ui-misc.js` | 存档栏 UI、确认框、关于页、应用命令 | 8 | 8 |
| `js/app/updates.js` | 版本比较 / 更新通道 / 更新下载 / 独立舞台窗口 | 21 | 9 |


> 每个文件顶部的 `const { … } = ctx;` 就是该领域真正用到的共享名清单（依赖边界一目了然）。
> 450 个方法的完整查找表见 [APP_METHOD_INDEX.md](APP_METHOD_INDEX.md)。

### 为什么是 mixin 而不是一次改成独立类？

`NeonScopeApp` 的方法共享 `this`（this.state / this.dom / this.audio / this.visualizer / this.exporter …）。
把它们搬成独立类需要把所有调用点从 `this._foo()` 改成注入的服务，一次做完风险极高。
现在先把**文件**拆开（最小侵入、行为可证等价），边界如下：

- 领域方法之间通过 `this._methodName()` 调用（同一实例、同一语义，与拆分前完全一致）。
- 领域方法是 `Object.assign(NeonScopeApp.prototype, mixin(__APP_CTX))` 装上去的普通方法对象；
  没有静态方法/私有字段/getter（拆分时用 acorn AST 验证过：0 个 super、0 个 private 字段、0 个 static）。
- 共享常量/工具（core 的导入、app.js 顶层的纯函数/常量）由 app.js 的 `__APP_CTX` 以工厂参数注入，
  不在各模块间互相 import，避免出现循环依赖。
- **app.js 只负责装配**；不要再把领域方法加回 app.js。

## 3. 运行时主线（读代码的顺序）

1. **启动**：`js/app.js boot()` → `new NeonScopeApp()`（构造器在 app.js）
   → `_loadPersisted()`（lifecycle）→ `_cacheDom()` → `_initVisualizer()` → `_bindUI()`（ui-bindings，绑定所有 DOM）
   → `_enterSettingsStandalone()`（`?settings=1` 独立设置窗口）或 `_boot()`（playback）
   → 恢复 pending/autosave（autosave.js）→ 没有就 `_loadDemo(false)`。
2. **状态**：单一状态树 `this.state`（modules / settings / info / midiLayers / animationCues …）+ `this.exportSettings`。
   修改后调 `this._persist()`（app-core → 防抖 `_saveNow` → localStorage `neon-scope.project.v1`）。
   原生路径的自动存档另见 autosave.js（`/api/autosave`）。
3. **交互**：DOM 事件绑定集中在 ui-bindings.js（一次绑定）；拖拽/缩放/手柄在 visualizer.js；
   快捷键 → shortcuts.js `_handleGlobalKeydown` → `_runShortcut`。
4. **渲染**：visualizer.js 每帧 `_draw` 调 modules.js 的 `drawVisualModule`；背景在 background.js；
   插件钩子经 `hookEmit/hookApply`（app.js 传入的 callbacks）。
5. **导出**：export-ui.js（设置面板、`_startExport`）→ exporter.js（MediaRecorder 录制、上传）
   → native ServerHost.cs `/api/convert` 或 `/api/hdr-transcode` → 下载保存。
6. **插件**：plugins.js（记录、权限、钩子、市场、插件包）+ app.js 里 plugins 的顶层 utils；
插件 UI 代码在 `js/plugins/*`（若存在）/ `js/market.js`。
2026-12-22 起插件 API 3 扩展：`context.audio.analyze()/getAnalysis()`（离线分析，`js/analysis.js`）与
`context.timeline.addEffects()/addCue()/generated()/removeGenerated()`（受控写入动画 cue）；详见
[PLUGIN_API_EXTENSIONS.md](PLUGIN_API_EXTENSIONS.md)。对应插件：`Tatsukini-Neon-Beat-Grid`、`Tatsukini-Neon-Drop-Trigger`。
7. **原生桥**：`window.chrome.webview.postMessage` ↔ MainForm/SettingsForm 的 `OnWebMessageReceived`
   ↔ 页面 `_bindNativeBridge`（lifecycle）/ `_resolveNativeRequest`（updates）。

## 4. 常见任务该改哪里（速查）

| 想改的东西 | 主文件 | 相关 |
| --- | --- | --- |
| 新增一个快捷键动作 | app.js 顶部 `SHORTCUT_ACTIONS` + js/app/shortcuts.js `_runShortcut` | 快捷键弹窗会自动列出来；默认绑定要唯一 |
| 新设置项 | js/core.js `DEFAULT_SETTINGS`（+ normalize） | index.html 控件 → ui-bindings 绑定 → settings-power.js `_syncSettingsUI` |
| 新可视化模块类型 | js/core.js `MODULE_DEFS/MODULE_OPTIONS` + js/modules.js 绘制 | visualizer.js 绘制分发；app 的 modules.js 负责添加/几何 |
| 模块拖拽/缩放/旋转 | js/visualizer.js（`_beginDrag`/`_moveDrag`/`_resizeGeometry`/`_applyResize`） | 位置规则在 core.js（`clampModulePosition` 等，ToDo 16/18） |
| 导出参数/面板 | js/app/export-ui.js + js/exporter.js | native/ServerHost.cs `BuildArgs` / hdr；core.js `EXPORT_*` |
| 工程存档字段 | js/app/archive.js（`_buildArchive` 等） | core 的 STORAGE / 设置字段；archive-store.js |
| 自动存档/恢复 | js/app/autosave.js | ServerHost.cs `/api/autosave`；archive-store.js |
| 主题/颜色 | js/app/theme-color.js + js/core.js `resolveThemeColors` | styles.css 变量 |
| 面板/子面板显隐浮动 | js/app/panels.js | ui-bindings 的菜单按钮 |
| 插件钩子/API | js/app/plugins.js（`_activatePlugin` 起） | modules.js 注册 drawers；docs 的插件规范 |
| 原生窗口/系统对话框 | native/MainForm.cs, SettingsForm.cs | NativeFilePicker.cs / NativeImagePicker.cs；“不要用隐藏 input 触发选择器”见 docs/TROUBLESHOOTING_FILE_DIALOG.md |
| 快捷键录制/键位表 UI | js/app/shortcuts.js | app.js 顶部 FIXED_SHORTCUTS / normalizeKeybinds |

## 5. 边界规则（防止变回屎山）

1. **领域方法进 js/app/<domain>.js**，不要往 app.js 的 class 里加方法；app.js 只放 constructor 与装配。
2. 新领域模块照现有模板：`export function xxxMixin(ctx) { const { 需要的共享名 } = ctx; return { 方法… }; }`，
   然后在 app.js 顶部 import、末尾 `Object.assign(NeonScopeApp.prototype, …)` 里加一行。
   需要的共享常量/工具先在 app.js 声明再列入 `__APP_CTX`，不要在 mixin 里直接 import app.js。
3. 纯函数/无状态工具放 `js/core.js`（或独立 engine 模块），不要复制到多个领域文件。
4. 跨领域只通过 `this._method()` / `this.state` / 现有回调（callbacks/hookEmit/hookApply）交互；
   不要直接读别的领域的私有字段（约定：`_` 开头的是内部方法）。
5. 一次修改只动一个领域文件 + 它的直接上下游；改 public 行为后跑 `tests/suite.mjs` + `tests/edge.mjs` + `tests/features.mjs`。
6. 文件头/节头注释写清“这个模块负责什么、不负责什么”。
7. **已知还未拆的大块**（下一步可选）：`js/visualizer.js`（1.7k 行）、`js/modules.js`（3.3k 行 的画图函数）、
   `js/exporter.js`、`js/app/ui-bindings.js`（一个方法 813 行）、`native/ServerHost.cs`（1.8k 行）。
   这些先把边界标在文档里，动手时同样用“先拆 mixin/子模块、跑回归”的方式推进。

8. **静态资源嵌入（2026-12-22 踩坑）**：桌面 exe 的网页资源来自 `native/NeonScope.csproj` 的 `EmbeddedResource`，
   `..\js\*.js` **不会递归包含子目录**！当前显式包含 `..\js\*.js` 与 `..\js\app\*.js`。新增 js 子目录（如 `js/plugins/`）或新 mixin 文件时，
   必须同步加对应的 `<EmbeddedResource Include="..\js\<dir>\*.js"><LogicalName>web/js/<dir>/%(Filename)%(Extension)</LogicalName></EmbeddedResource>`。
   否则 dev 服务器与 headless 测试全过，但桌面 exe 里 `app.js` 的 `import` 404 → JS 初始化失败 →「我已知晓」按钮无响应、8 秒后报
   「宿主未在 8 秒内初始化」（2026-12-22 的 1222_02 已修，见 ToDo 38）。
   **改完 JS 资源结构后，验证必须包含一次真实桌面 exe 启动**，不能只看 headless。

## 6. 测试与验证（上下文不够时最小可信闭环）

```
node server.mjs --no-open           # 8643 dev 服务
msedge --headless=new --remote-debugging-port=9334 http://127.0.0.1:8643/
cd tests; node suite.mjs; node edge.mjs; node features.mjs
```

- 期望：suite 22/22、edge 8/8、features 5/5（拆分后 2026-12-20 已跑通）。
- 构建：`dotnet publish native/NeonScope.csproj -c Release -r win-x64 --self-contained …`
  （C 盘紧张时把 `TEMP`/`NUGET_PACKAGES`/`BaseIntermediateOutputPath`/`BaseOutputPath` 指向其他盘）。
- 打包前改 `js/core.js` 的 `APP_BUILD`。版本命名：`V0.1.4_Alpha_Canary_MMDD_n`（MMDD 是**打包当天**日期，例如 12-22 → 1222_01）。
- 桌面启动自检：`dist\NEON-SCOPE.exe` 启动后应显示 Alpha 提示并能点「我已知晓」；若看到「宿主未在 8 秒内初始化」，
  优先检查是否有 JS/资源未嵌入（见规则 8）或插件启动报错。
- 自动化注意：若 `dist\NEON-SCOPE.exe` 在 `HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers` 有 `RUNASADMIN` 兼容性标记，
  它会以管理员运行，CUA 低权限辅助进程只能截图、不能点击/读树（UIPI）；物理鼠标点击不受影响。不是代码问题。
- 备份在 `E:\DSH_TEMP`（原 X 盘不可用时）；`Desktop\__Temp__\NeonScope_To_Do` 是 ToDo 工作区。

## 7. 拆分后自检（2026-12-20）

- 450 个方法全部分配到 18 个文件，无遗漏无重复；app.js 从 13,053 行降到 1,846 行。
- acorn AST 检查：0 个 static、0 个 getter/setter、0 个 super、0 个 private 字段（可安全搬为对象方法）。
- 每个 mixin 的 `const { … } = ctx;` 只解构实际用到的共享名（脚本按标识符扫描生成）。
- 回归：suite 22/22、edge 8/8、features 5/5；无未捕获异常。
