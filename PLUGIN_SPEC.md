# NEON//SCOPE 插件规范

版本：`3`（apiVersion 1 / 2 / 3；当前宿主 API 3）
适用范围：NEON//SCOPE 桌面版 / 浏览器版插件管理器
最后同步：2026-12-24（宿主 V0.1.4_Alpha_Canary_1222_04）

## 1. 命名规范

插件仓库名或 PNPM 包名必须满足：

```text
Tatsukini-Neon-<name>[-<detail>...]
```

- 不区分大小写，内部统一转小写。
- 前两段必须是 `Tatsukini-Neon-`，后续可以继续使用 `-` 分段。
- 合法示例：
  - `Tatsukini-Neon-Spectrum-Pack`
  - `Tatsukini-Neon-Audio-Rings`
  - `tatsukini-neon-midi-layers`
- 非法示例：`Neon-Scope-Pack`、`Tatsukini-Plugin-X`

插件管理器会同时校验仓库名 / 包名与 `plugin.json` 的 `name`。

## 2. 仓库或包结构

最小结构：

```text
Tatsukini-Neon-Example/
├─ plugin.json
├─ index.js
└─ README.md        # 可选
```

- `plugin.json`：插件清单，必须是合法 JSON。
- `index.js`：入口 ESM 文件，必须导出 `activate(context)`。
- 入口必须是单文件，或者已经在构建阶段打包成单文件；当前加载器不会解析远程相对 import。
- 入口不能使用 `..`、绝对路径或目录外文件。

## 3. plugin.json

```json
{
  "name": "Tatsukini-Neon-Example",
  "id": "tatsukini-neon-example",
  "version": "1.0.0",
"apiVersion": 3,
  "entry": "index.js",
  "description": "An example NEON//SCOPE plugin",
  "author": "your-name",
  "license": "MIT",
  "repository": "https://github.com/you/Tatsukini-Neon-Example",
  "permissions": ["modules"],
"keywords": ["visualizer", "spectrum"],
"entrypoints": { "main": "index.js" },
"depends": { "neon-scope": ">=0.1.4" }
}
```

必需字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `name` | string | 必须匹配 `Tatsukini-Neon-*` |
| `version` | string | 语义化版本 |
| `apiVersion` | number | `1` / `2` / `3`。`1`、`2` 按 v2 能力面加载；`3` 额外支持 `hooks`、`entrypoints`、`depends`、`conflicts`、`loadAfter` / `loadBefore`（见 §11）。 |
| `entry` | string | 入口文件，相对于插件根目录 |

可选字段：`id`、`description`、`author`、`license`、`repository`、`permissions`、`keywords`、`icon`、`entrypoints`、`depends`、`conflicts`、`loadAfter`、`loadBefore`。

`permissions` 用于声明插件能力，安装时会向用户确认；未声明的能力在运行时会被拒绝：

| 值 | 说明 |
| --- | --- |
| `modules` | 注册绘制模块（默认能力） |
| `network` | `context.net.fetch()` 与远程 `context.loadImage()` |
| `storage` | `context.storage` / `context.settings` 的本机读写 |
| `assets` | 图片等资源的本机存储 |
| `clipboard` | `context.clipboard.writeText()` |
| `openExternal` | `context.openExternal()` |

未知的权限值会被忽略并提示；不写 `permissions` 的旧插件仍可加载，但不能使用需要权限的 API。

## 4. 生命周期

入口模块：

```js
export async function activate(context) {
  // 注册模块、读取本地配置等
}

export async function deactivate() {
  // 可选：清理定时器、事件监听、Worker 等
}
```

- `activate(context)` 在安装后、启用后、应用启动时调用。
- `deactivate()` 在停用、卸载、重新加载前调用。
- 插件代码在应用主上下文中执行，拥有与页面相同的权限；只安装可信插件。
- 插件模块的文字颜色由 `draw` 自行设置 `ctx.fillStyle`；内置模块才受主题文字色约束。绘制上下文在每帧调用前已 `save()`，`draw` 结束时应用会 `restore()`。

### 热加载

- 安装、重载或更新插件后会**立即**重新执行入口脚本，无需重启应用。
- 更新时先执行旧实例的 `deactivate()`，再整体替换该插件的模块注册（模块定义、选项与 `draw`）；已经摆放在舞台上的模块会直接使用新版 `draw`，位置、尺寸与选项值保留。
- 新版本激活失败时保留上一个可用版本的渲染与启用状态，只记录 `lastError`。
- 原生版本的设置窗口与主窗口是两个 WebView；在设置窗口安装 / 启用 / 停用 / 卸载插件会通知主窗口立即同步，主窗口负责实际激活。

### 更新与卸载

- 插件管理器提供「检查更新」：GitHub 插件读取默认分支的 `plugin.json`，PNPM 插件读取 registry 的 `latest`，版本号更高时才视为更新。原生版会弹出 Windows 对话框勾选要更新的插件。
- 更新会替换插件记录里的清单与入口代码，并复用热加载流程；已有的模块实例与选项保持不变。
- 应用会记录入口代码的 SHA-256；检查更新时版本号或代码哈希任一变化都会提示更新（哈希不同但版本相同标注「代码已变化」）。「重载」对远程插件会重新下载后再激活。
- GitHub 插件先解析分支最新 commit SHA（`main` / `master`，仅 1 次 API 调用），再按该 SHA 从 raw 读取清单与入口，保证两者同版本且不受 CDN 缓存影响；API 未认证限流（60 次/小时）时回退到 raw 分支路径，状态栏会注明。PNPM 插件读取 registry 的 `latest` 与对应版本文件。
- 卸载会清理模块注册、绘制器、舞台实例、选中状态、工程存档与排版槽位中的引用；也会清理该插件 `generatedBy` 的时间轴动作、插件设置 / 存储 / 资源；不会删除插件自行写入的任意 localStorage 键。

## 5. context API

```ts
interface PluginContext {
apiVersion: 1 | 2 | 3;        // 当前宿主提供 3
app: 'NEON//SCOPE';
version: { app: string; channel: string; api: number };
plugin: { id: string; name: string; version: string };
/** 命名钩子总线（apiVersion 3；见 §11）。 */
hooks: {
  on(name: string, fn: (payload: unknown) => void, options?: { priority?: number | string }): () => void;
  wrap(name: string, fn: (value: unknown, ...extra: unknown[]) => unknown, options?: { priority?: number | string }): () => void;
  emit(name: string, payload: unknown): void;
  list(): { listeners: string[]; wrappers: string[] };
};
registerModule(spec: ModuleSpec): void;
  /** 在属性检查器里注入一个面板（板块），选中模块时显示。 */
  registerInspectorSection(spec: InspectorSectionSpec): void;
  /** 在 设置 → 插件 页里注入一块面板（给插件管理器这类插件用）。 */
  registerSettingsPanel(spec: SettingsPanelSpec): void;
  /** 插件管理能力（安装 / 启用 / 停用 / 卸载 / 列表）。 */
  addons: AddonsApi;
  log(...args: unknown[]): void;
  toast(message: string, tone?: 'info' | 'success' | 'error'): void;

  // 插件级设置（不写入 .NEON 工程）
  settings: {
    define(schema: SettingField[]): void;
    get(key: string, fallback?: unknown): unknown;
    all(): Record<string, unknown>;
    set(key: string, value: unknown): void;
    onChange(handler: (event: { plugin: string; key: string; value: unknown }) => void): () => void;
  };

  // 插件私有本地存储（按插件命名空间，卸载时清除）
  storage: {
    get(key: string, fallback?: unknown): unknown;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    clear(): void;
    keys(): string[];
  };

  // 图片资源（按插件命名空间，卸载时清除）
  assets: {
    put(dataUrl: string, meta?: { id?: string }): string; // 返回资源引用 id
    get(ref: string): string | null;                      // data URL
    image(ref: string): HTMLImageElement | null;          // 首次调用返回 null，加载完成后重新调用
    remove(ref: string): boolean;
  };

  // 网络（需要 network 权限；CORS 失败时自动走本机代理）
  net: {
    fetch(url: string, init?: RequestInit & { timeout?: number; proxy?: boolean; binary?: boolean }): Promise<Response>;
  };
  loadImage(src: string, options?: { timeout?: number }): Promise<HTMLImageElement>;

// 事件；返回取消订阅函数
on(event: 'transport' | 'theme' | 'settings' | 'options' | 'project' | 'analysis', handler: (payload: unknown) => void): () => void;

  clipboard: { writeText(text: string): Promise<void> }; // clipboard 权限
  openExternal(url: string): void;                       // openExternal 权限

  // ── 音频分析（只读，无需权限）────────────────────────────────────
  audio: {
    frame(): AnalysisFrame | null;   // 上一帧完整分析结果
    readonly time: number;
    readonly duration: number;
    readonly playing: boolean;
    readonly hasAudio: boolean;
    readonly bpm: number;
    readonly beatPhase: number;      // 0–1，拍内相位
    level(): { rmsL; rmsR; peakL; peakR; low; mid; high; energy; centroid } | null;
    spectrum(bars?: number): Float32Array;  // 4–512 段归一化频谱
waveform(): Float32Array;               // 时域 -1…1
analyze(options?: { force?: boolean }): Promise<AnalysisResult>; // 离线整首分析（按当前音频缓存）
getAnalysis(): AnalysisResult | null;                            // 已缓存结果或 null
};

  // ── 舞台（只读）──────────────────────────────────────────────────
  stage: {
    readonly width: number;   // 逻辑舞台宽，固定 1920
    readonly height: number;  // 逻辑舞台高，固定 1080
    readonly fps: number;
    readonly exporting: boolean;
    readonly editing: boolean;
  };

  // ── 工程快照（只读副本，改它不会影响工程）────────────────────────
  project: {
    modules(): Array<{ id; type; title; x; y; w; h; hidden; opacity; rotation }>;
    selected(): ({ id; type; title; x; y; w; h }) | null;
    info(): Record<string, unknown>;
    midi(): ({ files; tracks; notes; duration; bpm }) | null;
  animation(): Array<{ id; type; time; duration }>;
};

// ── 时间轴写入（受控；2026-12-22 / 宿主 1222_04 起）─────────────────
timeline: {
  cues(): Array<{ id; type; time; duration; effect; value; generatedBy }>;
  addCue(script: string | string[]): Array<{ id; type; time; duration }>;
  addEffects(effects: EffectCueInput[]): Array<{ id; type; time; duration; effect }>;
  generated(): Array<{ id; type; time; duration; effect }>;
  removeGenerated(): number;
};

theme: {
    get(): { bg: string; window: string; text: string; chart: string };
    readonly accent: string;
  };

  // ── 交互 ─────────────────────────────────────────────────────────
  ui: {
    confirm(message: string, options?: { title?: string; confirmText?: string; cancelText?: string }): Promise<boolean>;
    setEditing(value: boolean): void;
    seek(seconds: number): void;
  };

  // ── 绘制小工具（与内置模块同一套实现）────────────────────────────
  draw: {
    roundRect(ctx, x, y, w, h, r?): void;
    spacedText(ctx, text, x, y, spacing?, align?): number;
    fitCanvasText(ctx, text, maxWidth, startSize?, minSize?, font?): number;
    withAlpha(hex: string, alpha: number): string;
    rgba(hex: string, alpha?: number): string;
    mixHex(a: string, b: string, t: number): string;
    lighten(hex: string, amount?: number): string;
    darken(hex: string, amount?: number): string;
    clamp(v: number, a: number, b: number): number;
    lerp(a: number, b: number, t: number): number;
    hexToRgb(hex: string): { r: number; g: number; b: number };
    luminance(hex: string): number;
  };

  files: {
    pick(options?: { accept?: string; multiple?: boolean }): Promise<File[]>;
    readText(file: File): Promise<string>;
    readBytes(file: File): Promise<ArrayBuffer>;
  };
}
```

> `apiVersion` 2 起新增 `version` / `audio` / `stage` / `project` / `theme` / `ui` / `draw` / `files`。只写 `apiVersion: 1 / 2 / 3` 的插件照常加载，这些字段对它是附加能力。
>
> **2026-12-22 追加（宿主 1222_04，仍属 API 3，旧插件不受影响）**：`audio.analyze()` / `audio.getAnalysis()`、`timeline.*`、`analysis` 事件。结构见 §5.6 / §5.7 与 `docs/PLUGIN_API_EXTENSIONS.md`。

### 5.1 插件设置

```js
context.settings.define([
  { key: 'apiKey', label: 'API Key', type: 'password', maxLength: 200, help: '只保存在本机' },
  { key: 'model', label: '模型', type: 'select', options: [['fast', '快速'], ['deep', '深度']], default: 'fast' },
  { key: 'avatar', label: '头像', type: 'image' },
]);

const key = context.settings.get('apiKey', '');
context.settings.set('model', 'deep');
context.settings.onChange(({ key, value }) => { /* 更新缓存，下一帧生效 */ });
```

- 设置值只写入本机（`neon-scope.plugin-settings.v1:<pluginId>`），**不会进入 `.NEON` 工程存档**，分享工程不会带走密钥。
- 设置界面出现在插件管理器的「设置」按钮里；支持的字段类型：`text`、`password`、`textarea`、`toggle`、`select`、`color`、`number`、`range`、`image`。
- 卸载插件时会清除该插件的设置、存储与资源。

### 5.2 存储与资源

- `storage` 与 `assets` 都按插件 id 隔离；`storage` 值需可 JSON 序列化，单个值上限 128 KB。
- `assets.put` 只接受 PNG / JPEG / WebP 的 data URL，上限约 2 MB；返回的 id 可放进模块选项（`image` 类型）或插件设置。
- 若模块选项使用 `image` 类型，宿主的文件选择器会压缩图片（最长边 512 px）后存入资源区，选项里只保存引用 id。

### 5.3 网络与图片

- `context.net.fetch` 先直接 `fetch`；失败（通常是 CORS）时自动回退到本机代理 `/api/net-proxy`。代理仅允许公网 http(s)，拒绝 localhost 与内网地址，按请求设置超时（1–60 秒），响应上限 5 MB。
- 远程图片建议使用 `context.loadImage`：它会用 `crossOrigin="anonymous"` 加载，失败时经代理取回再转 blob URL，避免画布被污染导致导出失败。
- 插件必须声明 `"permissions": ["network"]` 才能使用上述接口。

### 5.4 事件

| 事件 | 载荷 | 触发时机 |
| --- | --- | --- |
| `transport` | `{ playing, time, duration, bpm, loop }` | 播放 / 暂停 / 跳转 / 播放结束 |
| `theme` | `{ accent, palette: { bg, window, text, chart } }` | 界面四色或强调色变化 |
| `settings` | `{ plugin, key, value }` | 插件设置变更（本窗口或其他窗口保存） |
| `options` | `{ type, id, key, value, options }` | 模块参数变更 |
| `project` | `{ action: 'load' }` | 载入工程存档 |
| `analysis` | `{ duration, bpm, drops }`（`drops` 为候选数量） | 离线分析完成（含 `force` 重算）；此时 `audio.getAnalysis()` 可取完整结果 |

事件在任意窗口保存设置后都会同步；绘制仍是连续进行的，事件只用于更新缓存或发起请求。

### 5.5 模块交互与尺寸

- `hiddenByDefault: true`：新添加的模块默认隐藏（可从模块库的显示按钮打开）。
- `minW / maxW / minH / maxH`：拖拽缩放时的尺寸边界（像素）。
- `icon`：模块库图标，支持 PNG / JPEG / WebP / SVG 的 data URL，建议 ≤ 32 KB。
- `onPointer(mod, event)`：在编辑模式下接收 `enter` / `leave` / `down` / `move` / `up`；`event` 包含模块内坐标 `x`、`y`、舞台坐标 `stageX`、`stageY` 与修饰键状态。回调必须快速返回，不能阻塞拖动。

### ModuleSpec

```js
context.registerModule({
  id: 'spectrum-rings',
  name: '频谱环',
  code: 'SPECTRUM RINGS',
  glyph: '◎',
  about: 'A plugin-provided spectrum ring module.',
  w: 360,
  h: 260,
  category: 'PLUGIN',
  options: [
    {
      key: 'rings',
      label: '环数量',
      type: 'range',
      min: 2,
      max: 12,
      step: 1,
      default: 5,
      unit: ''
    }
  ],
  draw(ctx, mod, body, frame, state, env) {
    // Canvas2D 绘制；body 是模块内容区域
  }
});
```

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 插件内唯一；最终类型为 `pluginId:localId` |
| `name` | string | 模块库显示名称 |
| `code` | string | 模块角标 |
| `glyph` | string | 模块库图标，最多 2 字符 |
| `about` | string | 模块说明 |
| `w` / `h` | number | 默认尺寸，受舞台尺寸限制 |
| `category` | string | 分类角标，默认 `PLUGIN` |
| `hiddenByDefault` | boolean | 新添加时默认隐藏 |
| `minW` / `maxW` / `minH` / `maxH` | number | 拖拽缩放的尺寸边界（像素） |
| `icon` | string | 模块库图标 data URL（PNG / JPEG / WebP / SVG），建议 ≤ 32 KB |
| `options` | array | 选项 schema |
| `onPointer` | function | 编辑模式下的鼠标交互回调，见 5.5 |
| `draw` | function | Canvas2D 绘制函数 |

### InspectorSectionSpec（属性检查器面板）

```js
context.registerInspectorSection({
  id: 'groups',            // 插件内唯一
  label: '模块组管理',      // 面板标题
  code: 'GROUPS',          // 右侧小字角标
  mount(envelope) {
    // envelope.container 是一个空的 <div>，直接往里塞 DOM
    // envelope.modules()      → 模块快照数组
    // envelope.selected()     → 当前选中模块 id
    // envelope.updateModule(id, patch) → 改模块外观与几何，返回是否成功
    // envelope.toast(message, tone)
    // envelope.refresh()      → 重新挂载所有插件面板
  },
});
```

- **`placement`（可选，`'section'` | `'inline'`）**：`'section'` 为默认，单独成一块；`'inline'` 表示这是对「模块外观」的追加设置，渲染在外观面板内部、带分割线。
- **板块头部由宿主渲染**：插件只提供 `label`（标题）与 `code`（右侧小字），宿主统一套 `.section-head`（inline 时套 `.section-head.section-subhead`）。插件**不得**自己画标题或引入自定义头部样式，否则会和其它板块对不齐。
- 不传 `label` 时宿主不渲染头部，只渲染内容区（用于纯追加字段）。
- 面板只在**选中模块时**显示，取消选中会清空。
- 重新选模块、刷新、插件重载都会重新 `mount`，所以面板内部状态请自己存在 `context.storage` 里，不要依赖 DOM。
- `updateModule(id, patch)` 只放行外观与几何字段：`x` / `y` / `w` / `h` / `opacity` / `bgOpacity` / `chartOpacity` / `rotation` / `color` / `hidden`，越界值会被钳制到舞台范围内，其余字段一律忽略。
- `mount` 抛错时面板会显示错误文本，不影响其它面板。

### SettingsPanelSpec（设置 → 插件 页面板）

```js
context.registerSettingsPanel({
  id: 'manager',
  label: '插件管理器',
  mount(envelope) {
    // envelope.container 空 <div>
    // envelope.addons  → 与 context.addons 同一个接口
    // envelope.toast() / envelope.refresh()
  },
});
```

### AddonsApi（插件管理能力）

```ts
interface AddonsApi {
  list(): Array<{ id; name; version; enabled; source; modules }>;
  install(source: string, kind?: 'github' | 'pnpm'): Promise<{ id; name; version } | null>;
  remove(id: string): Promise<boolean>;
  enable(id: string): Promise<boolean>;
  disable(id: string): Promise<boolean>;
}
```

- 这是给「插件管理器」插件用的特权接口：它能让一个插件去安装 / 卸载别的插件，等于把管理权交给了插件本身，**只应交给可信来源**。
- `install` 走的是和设置页同一个安装流程（含权限确认弹窗）。
- `disable` / `remove` 会先调用目标的 `deactivate()`，再摘掉它注册的模块、属性检查器面板与设置面板。

### 绘制函数```js
draw(ctx, mod, body, frame, state, env)
```

- `ctx`：Canvas2D 上下文。
- `mod`：模块实例，包含 `type`、`options`、`opacity`、`w`、`h` 等。
- `body`：`{ x, y, w, h, accent }` 内容区域，已裁剪。
- `frame`：音频分析帧：
  - `tdL`、`tdR`：时域 Float32Array
  - `freqL`、`freqR`：dB 频谱
  - `rms`、`peak`、`low`、`mid`、`high`
  - `beatPulse`、`beatPhase`、`bpm`、`energy`
  - `sampleRate`、`binCount`、`time`、`playing`
- `state`：该模块的持久绘制状态对象，可用于缓存。
- `env`：`{ settings, palette, ... }`。

### 选项 schema

```js
{ key, label, type, default, min, max, step, unit, options, maxLength, rows, placeholder, text, onPress }
```

支持的 `type`：

| 类型 | 说明 |
| --- | --- |
| `range` / `number` | 数值，`min` / `max` / `step` 生效 |
| `toggle` | 布尔开关 |
| `select` | 下拉；`options` 可以是数组 `[[value, label], ...]`，也可以是函数 `(mod, app) => 数组`（每次渲染时求值） |
| `color` | 颜色（含透明度约定与内置模块一致） |
| `text` | 单行文本，`maxLength` 默认 80 |
| `password` | 掩码文本，带「显示 / 隐藏」；仅用于防窥，值仍会写入工程选项——敏感数据请用 `context.settings` |
| `textarea` | 多行文本，`maxLength` 默认 2000，`rows` 默认 3 |
| `image` | 文件选择器，图片压缩后存资源区，选项中是资源引用 id；用 `context.assets.image(ref)` 取图像 |
| `button` | 仅显示按钮，不保存值；`onPress({ mod, options, setOption, toast, app })` 在点击时调用 |

选项值会随模块写入 `.NEON` 存档；插件级配置请用 `context.settings`，不会进入存档。

读取示例：

```js
const rings = Number(mod.options?.rings ?? 5);
const accent = body.accent;
```

### 5.6 离线音频分析（2026-12-22 起；宿主 ≥ 1222_04）

```js
const a = await context.audio.analyze();       // 整首分析；同一音频重复调用直接返回缓存
const again = await context.audio.analyze({ force: true }); // 强制重算
const cached = context.audio.getAnalysis();    // 没分析过时为 null
```

- 按当前音频缓存；换歌后自动失效重算。分析在 `setTimeout(0)` 后运行，不阻塞当前事件（demo 4:42 实测约 100ms）。
- 工程里已有 MIDI BPM 时优先采用（`bpmSource: 'midi'`）；否则用能量 / 起音的离线估计（`bpmSource: 'auto'`）。
- 完成后触发 `analysis` 事件；可用 `context.on('analysis', fn)` 监听。
- 只读、无需额外权限。

`AnalysisResult`：

| 字段 | 说明 |
| --- | --- |
| `duration` / `sampleRate` / `hop` / `hopSeconds` / `fps` | 音频时长、采样率、分析 hop（默认 1024）、每帧秒数、帧率 |
| `bpm` / `bpmSource` / `beatOffset` | BPM（0 = 未估计出）、来源 `midi` / `auto` / `none`、第一个拍点时间（秒） |
| `beats` | 拍点时间数组（秒），从 `beatOffset` 起按 `60 / bpm` 推进 |
| `onsets` | 起音时间数组（秒） |
| `onsetEnv` | 每帧起音强度（`Float32Array`，约 0–1.6） |
| `energy` / `rms` | 整体能量 / RMS 包络（`Float32Array`，按 p97 归一化，约 0–1.4，每 hop 一帧） |
| `bands` | `{ low, mid, high }` 三段能量包络（`Float32Array`；150Hz / 2000Hz 分界） |
| `drops` | `Array<{ time, strength, rise, energy }>`：结构骤升点，`strength` 0.15–1 |
| `buildUps` | `Array<{ start, end, strength }>`：drop 前 6s 内低点到 drop 的爬升段 |

### 5.7 时间轴写入（2026-12-22 起；宿主 ≥ 1222_04）

```js
context.timeline.cues();            // 全部动画 cue 快照
context.timeline.generated();       // 仅本插件生成的 cue
context.timeline.addEffects([{ time: 34.65, duration: 0.9, effect: 'chroma-shake', amount: 65 }]);
context.timeline.addCue('00:10.00 intro duration=2 blur=30');
context.timeline.removeGenerated(); // 移除本插件生成的 cue，返回数量
```

`EffectCueInput`：`{ time, duration, effect, amount, track? }`；`effect` 支持
`chroma-shake` / `glow` / `exposure` / `blur` / `motion-blur`；`chroma-shake` 还可带
`split` / `direction` / `jitter` / `tear` / `noise` / `scan` / `border` / `sensitivity`。

- 宿主用 `parseAnimationScript` 生成标准 `effect` cue → 时间轴渲染、编辑、存档、播放、导出全部沿用现有动画引擎，**不是**旁路特效。
- 每个生成的 cue 带 `generatedBy: pluginId`；插件停用 / 重载 / 卸载时宿主自动清理（插件也可在 `deactivate()` 里主动 `removeGenerated()`）。
- 写入 / 删除会 `_pushAnimationHistory()`（Ctrl+Z 一次可撤销）并 `_persist()`（进工程存档 / 自动存档）。
- 插件改设置后不会自动重写已有 cue；需要时重新生成（如 B2 Drop Trigger 的「按当前设置重新生成」）。

## 6. 安装来源

### GitHub

输入：

```text
owner/Tatsukini-Neon-Example
https://github.com/owner/Tatsukini-Neon-Example
github:owner/Tatsukini-Neon-Example
```

加载器通过 GitHub API 读取默认分支，然后从：

```text
https://raw.githubusercontent.com/<owner>/<repo>/<branch>/plugin.json
https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<entry>
```

下载。

### PNPM / npm 包

输入：

```text
Tatsukini-Neon-Example
pnpm:Tatsukini-Neon-Example
```

加载器通过 npm registry 读取最新版本，再从 unpkg 读取：

```text
https://unpkg.com/<package>@<version>/plugin.json
https://unpkg.com/<package>@<version>/<entry>
```

当前只支持无 scope 的包名。

## 7. 版本与兼容

- `apiVersion` 支持 `1` / `2` / `3`：`1` / `2` 按 v2 能力面加载；`3` 额外启用 `hooks`、`entrypoints`、`depends` / `conflicts` / `loadAfter` / `loadBefore`（§11）。不支持的 `apiVersion` 会在加载时被拒绝。
- 当前宿主 API 为 `3`（`context.apiVersion === 3`、`context.version.api === 3`）。新能力以**可选附加字段**方式加在 API 3 上（如 1222_04 的 `audio.analyze()` / `timeline.*`），旧插件不受影响。
- 插件应自行检查 `context.plugin.version`、`context.version.app`（当前宿主版本）与 `context.version.api`，并在 README 写明所需宿主最低版本（例如用到离线分析的插件写 `>=0.1.4`）。
- v3 清单里的 `depends` 目前做存在性 / 依赖顺序 / 循环校验并告警，**未做 semver 区间比较**（见 §11.5）；`apiVersion` 不匹配的插件不会被静默加载。

## 8. 安全与限制

- 插件是远程 JavaScript，默认拥有页面权限；只安装可信来源。`permissions` 只影响宿主提供的 API，不构成沙箱。
- 不在插件中读取或上传用户工程、音频、MIDI 等私有数据，除非明确说明。
- 密钥等敏感值请放在 `context.settings`（本机、不进工程存档）；不要放在模块选项里。
- 网络代理只放行公网 http(s)，拒绝 localhost / 内网地址，单次响应上限 5 MB；不要依赖它访问本机服务。
- 不要依赖相对路径 import；请打包为单文件 ESM。
- 不要阻塞主线程；重计算请分帧或使用 Worker。`onPointer` 在拖拽过程中调用，必须尽快返回。
- 插件绘制函数应避免每帧创建大量 Canvas / gradient 对象。

## 9. 完整示例

`index.js`：

```js
export function activate(context) {
  context.registerModule({
    id: 'pulse-bar',
    name: '插件脉冲条',
    code: 'PLUGIN PULSE',
    glyph: '│',
    about: 'A minimal plugin module.',
    w: 320,
    h: 180,
    category: 'PLUGIN',
    options: [
      { key: 'gain', label: '增益', type: 'range', min: 50, max: 200, step: 5, default: 100, unit: '%' }
    ],
    draw(ctx, mod, body, frame) {
      const gain = Number(mod.options?.gain ?? 100) / 100;
      const level = Math.min(1, (frame.rms || 0) * 3 * gain);
      ctx.fillStyle = body.accent;
      ctx.fillRect(body.x + 8, body.y + body.h - level * body.h, body.w - 16, level * body.h);
    }
  });
}
```

## 10. 发布检查清单

- [ ] 仓库 / 包名以 `Tatsukini-Neon-` 开头
- [ ] `plugin.json` 合法且 `apiVersion: 1 / 2 / 3`
- [ ] 入口是单文件 ESM，导出 `activate`
- [ ] 模块 `draw` 不抛异常
- [ ] 停用 / 卸载后能释放定时器和监听；如用 `timeline.addEffects/addCue` 生成动作，确认 `generatedBy` 清理与 `deactivate()` 行为
- [ ] README 说明插件用途、权限与数据访问；用到 1222_04 新 API（`audio.analyze()` / `timeline.*` / `analysis` 事件）时注明宿主最低版本
- [ ] 不在每帧钩子 / `draw` 中同步跑重计算；`audio.analyze()` 结果自行缓存，不要每帧调用


---

## 11. 插件 API v3：加载器 / 钩子（Loader / API 分层）

参考 Fabric 的分工：**Loader 负责发现、校验、排序、注入；API 负责能力面（钩子与事件）**。
NEON//SCOPE 把两者拆开，宿主内部实现不暴露给插件，插件只能通过命名钩子介入。

### 11.1 清单新增字段（`apiVersion: 3`）

```json
{
  "name": "Tatsukini-Neon-Example",
  "apiVersion": 3,
  "entry": "index.js",
  "entrypoints": { "main": "index.js" },
  "depends": { "neon-scope": ">=0.1.4", "tatsukini-neon-module-groups": "^1.0.0" },
  "conflicts": ["tatsukini-neon-legacy-jitter"],
  "loadAfter": ["tatsukini-neon-module-groups"],
  "loadBefore": []
}
```

- `entrypoints`：按用途分入口，目前只消费 `main`；其余保留给后续按类型加载
- `depends`：声明依赖的其他插件与宿主版本；缺依赖会在插件管理器里告警
- `conflicts`：声明互斥插件；同时启用时告警
- `loadAfter` / `loadBefore`：加载顺序约束，加载器做拓扑排序，循环依赖会被检测并告警

`apiVersion: 1 / 2` 的插件继续可用，全部按 v2 能力面加载。

### 11.2 钩子总线（API 层）

```js
context.hooks.on(name, fn, { priority })    // 事件：按优先级顺序调用，不可改变宿主流程
context.hooks.wrap(name, fn, { priority })  // 变换器：返回值链式传递，相当于受控的 mixin
context.hooks.emit(name, payload)           // 插件之间广播（名字会被加 plugin: 前缀）
context.hooks.list()                        // 查看当前挂载点
```

优先级：`highest` / `high` / `normal` / `low` / `lowest`，或直接给数字（大的先执行）。

`wrap` 的签名是 `(value, ...context) => nextValue`；返回 `undefined` 表示不改动。

### 11.3 宿主声明的钩子（v3 已实现）

| 钩子 | 类型 | 载荷 | 说明 |
| --- | --- | --- | --- |
| `renderer:frame:before` | on | `{ ctx, w, h, frame, settings }` | 整帧开始绘制前 |
| `renderer:module:transform` | wrap | `(body, { mod, frame })` | 模块绘制矩形 `{ x, y, w, h }` 变换；返回需包含要改的字段，返回 `undefined` 不改 |
| `renderer:module:before` | on | `{ mod, body, frame, settings }` | 每个模块绘制前（`body` 为当前绘制矩形） |
| `renderer:module:after` | on | `{ mod, body, frame, settings }` | 每个模块绘制后 |
| `renderer:frame:after` | on | `{ ctx, w, h, frame, settings }` | 整帧绘制完成后（导出同样生效） |
| `app:plugins-ready` | on | `{ count }` | 全部启用插件加载完毕 |
| `plugin:<name>` | on | 自定义 | 插件间通信，必须带 `plugin:` 前缀 |

调用顺序：`renderer:frame:before` → 逐模块（`renderer:module:transform` → `before` → 绘制 → `after`）→ `renderer:frame:after` → `app:plugins-ready`（仅启动加载完成时）。
`renderer:frame:before` 在 `ctx.setTransform` 之前触发；其余帧内钩子在舞台坐标（1920×1080 逻辑坐标）下触发。

### 11.4 为什么不做真正的 Mixin

Mixin 能改任意宿主实现，代价是宿主内部结构被永久冻结成 API。本项目渲染层仍在快速演进（HDR、零丢帧、模块层都在动），过早开放任意注入会把实现焊死。

所以 v3 的取舍是：

- **只开放命名钩子**，宿主保证调用时机与顺序，导出路径的确定性不被破坏
- **`wrap` 取代字节码注入**：能改值，不能改控制流
- 需要更深的介入时，先在宿主里**新增一个命名钩子**，再由插件挂载 —— 这是唯一合法路径

### 11.5 后续（未实现）

以下按需推进，实现前不要写进插件：

- `exporter:frame:before`（每一帧采集前的最后改写点）
- 按 `entrypoints` 分类型加载（`module` / `inspector` / `settings` / `hooks`）
- 宿主 API / 依赖版本的 semver 区间比较（当前只做存在性与循环依赖告警）
- `audio.analysis.sections`（深度段落结构；当前由 `Section Markers` 插件用 `drops / buildUps / energy` 自行推导，宿主不提供）
- 音频分析 Worker 化（当前单线程；demo 4:42 约 100ms，超长曲目可能到几百毫秒）

> 已实现、不要再当“未实现”的项：`renderer:module:before` / `renderer:module:after`、`renderer:module:transform`（2026-12-24 核对宿主源码；此前本清单误列为未实现）。

## 12. 文档同步记录

- **2026-12-24**：与宿主 `V0.1.4_Alpha_Canary_1222_04` 对齐。
  - 顶部 / 字段表 / §7：`apiVersion` 改为 `1 / 2 / 3`（不再是“必须为 1”），补 v3 清单字段与依赖告警说明。
  - context API：`audio` 补 `analyze()` / `getAnalysis()`；新增 `timeline.*`；`5.4` 事件表补 `analysis`；新增 §5.6 / §5.7。
  - 钩子：§11.3 补 `renderer:module:transform` / `before` / `after` 与调用顺序；§11.5 移除已实现项，改为真正未实现清单。
  - 生命周期 / 检查清单：卸载会清理插件生成的时间轴动作；新增 API 插件需注明宿主最低版本。
  - 本文件与插件管理器仓库 `Tatsukini_N-S_Addon_Manager-C/docs/PLUGIN_SPEC.md` 保持同一份内容。
- **2026-12-22**：API 3 扩展（离线音频分析 / 时间轴写入），另见 `docs/PLUGIN_API_EXTENSIONS.md`。
- **2026-12-02**：API v3 加载器 / 钩子分层（原 §8.1–8.5）。
