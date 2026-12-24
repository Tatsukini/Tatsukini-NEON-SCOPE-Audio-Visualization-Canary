# 插件 API 3 扩展：离线音频分析 / 时间轴写入（2026-12-22，宿主 1222_04）

> 面向插件作者。`apiVersion` 仍为 **3**，新增能力全部是可选的附加接口；旧插件不需要改。
> 实现主要在插件 API 层（`js/app/plugins.js` 的 `context` 构造 + 新 `js/analysis.js`），
> 插件管理器代码基本不变；市场按作者仓库自动收录（`Tatsukini-Neon-*`）。

## 1. context.audio 新增：离线分析

```js
await context.audio.analyze({ force: false }); // 整首音频分析；按当前 AudioBuffer 缓存
context.audio.getAnalysis();                   // 已缓存结果或 null
```

- `analyze()` 第一次调用会跑 `js/analysis.js` 的 `analyzeAudioBuffer(buffer, { bpmHint })`，结果缓存在宿主；
  同一音频重复调用直接返回缓存（`force:true` 重算）；切歌后缓存自动失效重算。
- **BPM 提示**：工程里已有 MIDI 的 BPM 时（`state.midiMerged.bpm`），自动分析优先采用该 BPM（`bpmSource: 'midi'`）；
  没有 MIDI 时用能量/起音自相关估计（`bpmSource: 'auto'`）。
- 分析在 `setTimeout(0)` 后运行，不阻塞 UI；demo 4:42 实测约 100ms。返回结果里的 TypedArray 是普通数组/ Float32Array，可直接读。
- 分析完成后宿主会发出插件事件 `'analysis'`（`{ duration, bpm, drops }`，其中 `drops` 是候选 Drop 数量），可 `context.on('analysis', fn)` 监听。

### 返回结构（`AnalysisResult`）

```ts
{
  version: 1,
  duration: number, sampleRate: number, hop: number, hopSeconds: number, fps: number,
  bpm: number,                 // 0 = 未估计出
  bpmSource: 'midi' | 'auto' | 'none',
  beatOffset: number,          // 第一个拍点时间（秒）
  beats: number[],             // 拍点时间（秒），从 beatOffset 起按 60/bpm 推进
  onsets: number[],            // 起音时间（秒）
  onsetEnv: Float32Array,      // 每帧起音强度（0..1.6）
  energy: Float32Array,        // 整体能量包络（按 p97 归一化，约 0..1.4；每 hop 一帧）
  rms: Float32Array,           // RMS 包络（同上）
  bands: { low: Float32Array, mid: Float32Array, high: Float32Array },
  drops: Array<{ time, strength, rise, energy }>,   // 段落进入点；strength 0.15..1
  buildUps: Array<{ start, end, strength }>,        // drop 前 6s 内低点 → drop 的爬升段
}
```

### 算法（可调点都在 `js/analysis.js`）

- 能量：hop=1024 的 RMS + 单极点低通（150Hz）/中频差（150–2000Hz）/高频；按 97 分位归一化。
- 起音：整体 + 低频上升沿 `flux`；平滑后归一化。BPM 用 `onsetEnv` 自相关（lag 60–200 BPM 范围 + 120 BPM 先验）+
  抛物线插值（demo 实测 120 BPM 合成点击误差 ≤0.2）；拍点相位用 `onsetEnv` 梳状搜索。
- Drop：0.5s 平滑能量相对前 3s 均值抬升 > 0.18、且 ±1.5s 内局部峰值、自身 > 0.6、间隔 ≥6s；
  触发时间回退到「基线 + 35% 抬升」的起点（避免峰值滞后）；无结果时逐级放宽阈值。
  demo 4:42 产出 16 个候选（34.65 / 54.57 / 108.07 / 114.73 / 156.95 / 169.32 / 183.17 / 191.89 / 204.07 /
  230.29 / 239.15 / 245.95 / 252.18 / 260.91 / 269.63 / 276.93s）。插件可再按强度阈值 / 数量 / 间隔筛选。
- Build-up：每个 drop 前 6s 内能量最低点 → drop；要求持续 ≥0.7s 且抬升 >0.1。

## 2. context.timeline 新增：受控时间轴写入

```js
context.timeline.cues();            // 全部动画 cue 的快照
context.timeline.generated();       // 仅本插件生成的 cue
context.timeline.addCue(script);    // 动画脚本字符串（同时间轴脚本语法）；返回创建的 cue 摘要
context.timeline.addEffects([...]); // 按效果描述批量创建 effect cue；返回摘要
context.timeline.removeGenerated(); // 移除本插件生成的所有 cue；返回移除数量
```

`addEffects` 的每一项：

```js
{
  time: 34.65, duration: 0.9,
  effect: 'chroma-shake' | 'glow' | 'exposure' | 'blur' | 'motion-blur',
  amount: 20..100,
  // 仅 chroma-shake：split:'rg'|'rb'|'gb', direction, jitter, tear, noise, scan, border, sensitivity
  track: 0,
}
```

- 宿主用 `parseAnimationScript` 生成标准 `effect` cue，因此时间轴渲染、编辑、保存、播放、导出都沿用现有动画引擎（**不是**旁路特效）。
- 每个生成的 cue 带 `generatedBy: pluginId`。插件停用 / 重载 / 卸载时宿主自动清理它生成的 cue（`_removePluginModules` → `_pluginTimelineRemoveGenerated`）；
  插件也可以在 `deactivate()` 里自己调 `removeGenerated()`。
- 写入/删除会调 `_pushAnimationHistory()`（Ctrl+Z 一次可撤销）并 `_persist()`，随工程保存 / 自动存档。
- 插件改设置后不会自动重写已生成 cue；重新生成即可（B2 插件提供「按当前设置重新生成」）。
- `addCue` 接受动画脚本文本（如 `00:10.00 intro duration=2 blur=30`）；`addEffects` 是更安全的常用路径。

## 3. 顺手修复：context 的 getter this 绑定（重要）

之前 `context.audio.time / duration / playing / hasAudio / bpm / beatPhase`、`stage.fps / exporting / editing`、
`theme.accent` 用对象 getter 实现，但 getter 里的 `this` 指向 context 子对象（`audio`/`stage`/`theme`）而不是 `NeonScopeApp`，
所以调用时会报 `Cannot read properties of undefined (reading 'hasAudio' / 'getTime')`。本次用闭包 `self` 捕获宿主实例修复。
以前没用过这些 getter 的插件不受影响；现在文档写过的 API 真正可用。

## 4. 新插件（GitHub 分发）

| 插件 | 仓库 | 内容 |
| --- | --- | --- |
| **Beat Grid** | `Tatsukini/Tatsukini-Neon-Beat-Grid` | 节拍网格 / Tap tempo / 自动 BPM：舞台拍线 + 小节号 + 拍点脉冲 + 节拍网格模块；设置页提供自动分析、Tap、手动 BPM、偏移、每小节拍数 |
| **Drop Trigger** | `Tatsukini/Tatsukini-Neon-Drop-Trigger` | Drop / build-up 检测 + 自动动画触发：按阈值/数量/间隔挑选 Drop，生成 chroma-shake/glow/exposure 等 effect cue 写入时间轴；可清除/重新生成 |
| **Section Markers** | `Tatsukini/Tatsukini-Neon-Section-Markers` | 歌曲段落标记：自动分段（intro / verse / pre-chorus / chorus / build / drop / breakdown / bridge / outro）+ 手动编辑；舞台顶部段落轨道、当前段落徽标、段落时间轴模块；按段落一键生成 glow / chroma-shake 动作 |

安装：设置 → 插件 → 从 GitHub 安装 `Tatsukini/Tatsukini-Neon-Beat-Grid` / `Tatsukini/Tatsukini-Neon-Drop-Trigger` / `Tatsukini/Tatsukini-Neon-Section-Markers`。
三插件均只声明 `modules` 权限，不请求网络 / 剪贴板（Section Markers 用宿主自带的插件存储保存段落）。

## 5. 验证（2026-12-22 / 2026-12-24，headless dev）

- 离线分析：合成点击轨 90/120/140 BPM → 90.3 / 120.2 / 139.8；静音 → bpm 0、无 beats/drops；demo 4:42 → MIDI BPM 110、16 个 drops、13 个 buildUps，约 100ms。
- 时间轴：`addEffects` 写入 2 条 effect（参数原样保留），`generated`=2，`removeGenerated`=2，撤销历史增加一步。
- 真正从 GitHub 安装两个插件：records enabled、runtime 存在、库出现「节拍网格」、设置页出现两个插件面板。
- B3：自动分析 110.0 BPM（MIDI），Tap 3 次 → 113.1 BPM（MANUAL），恢复自动 → 110.0；舞台网格 + 节拍网格模块截图正常。
- B2：自动触发开启时播放并分析 → 选中 10 个 Drop、生成 18 个动作（10 drop + 8 build-up glow），总 cue 18；清除→0，重新生成→18；无异常。
- B4（Section Markers v1.0.1，2026-12-24）：真实 GitHub 安装；demo 4:42 自动分段 → 14 段（intro / build / drop / chorus / verse / breakdown / outro）；改标签、播放头分段、生成/清除动画均通过；截图确认顶部段落轨道、当前段徽标与「段落时间轴」模块；无异常。
- 回归：suite 22/22、edge 8/8、features 5/5。

## 6. 后续 / 尚未做（Batch 3 剩余）

- **D1** 透明 / 绿幕舞台窗口、**D5** 场景 / 预设市场、**A5** 视频 / 摄像头背景。
- 宿主 `audio.analysis.sections` 仍未提供；**B4 Section Markers 已用 `drops / buildUps / energy` 在插件里自行推导**，目前不需要宿主字段。若以后多个插件要共享同一份段落数据，再提升为宿主字段。
- 音频分析是纯 JS 单线程（约 100ms/4:42）；超长曲目（>15 分钟）可能到几百毫秒，后续可做 Worker。
- 多段自动写 cue 的交互式预览 / 按段落切预设（Section Markers 目前只做段落边界动画）留给 D5 / 后续。

> 协议正本（`PLUGIN_SPEC.md`，主仓库与插件管理器仓库同一份）已于 2026-12-24 同步本页新增字段；两边如有出入，以 `PLUGIN_SPEC.md` 的 API 字段表为准。
