# NEON//SCOPE `CANARY`

**前沿测试频道 · 功能最先落地 · 不保证稳定**

[![Canary build](https://img.shields.io/badge/canary-V0.1.4__Alpha__Canary__1222__04-e5397f)](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary/releases/tag/V0.1.4_Alpha_Canary_1202_18)
[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-1f6feb)](LICENSE)
[![Stable channel](https://img.shields.io/badge/stable-V0.1.4__Alpha__Canary__1117__5-6e7681)](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization)

> [!WARNING]
> **这是 Canary 测试频道，不是稳定版。**
> 本仓库的每个构建都直接对应一轮开发对话的改动，可能包含未完成的功能、行为变更、UI 重排与键位调整；存档与设置结构也可能随构建变化而不再兼容。跨构建恢复失败属于预期内的测试风险。
> 需要稳定出片，请使用 [稳定版频道](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/releases)。

Canary 与稳定版共享同一套前端资源与桌面外壳，代码同源；差别只在发布节奏与验收强度。本仓库的 Release 说明均由该轮开发对话的实际改动汇总而成，涉及界面的版本会附上对应的测试截图。

---

## 频道对照

| | **Canary（本仓库）** | **Stable** |
| --- | --- | --- |
| 定位 | 前沿功能试验场，供测试与尝鲜 | 面向日常使用与出片 |
| 更新节奏 | 每轮改动单独构建、单独发版 | 功能沉淀并回归后发布 |
| 稳定性 | 可能引入行为变更、UI 重排、键位调整 | 冻结键位与工作流 |
| 存档兼容 | 每个构建都可能调整存档 / 设置结构 | 尽量保持兼容 |
| 问题反馈 | 本仓库 Issues，请注明构建号 | 稳定版仓库 Issues |
| 许可 | **AGPL-3.0-or-later**（比稳定版 GPL 更严格） | GPL-3.0-or-later |

---

## 界面测试图

以下截图取自当前构建 `V0.1.4_Alpha_Canary_1222_04`，1920×1080，示例工程 `WHEN RAIN`。

| 工作台 · 编辑与吸附 | 专注预览 · 无侧栏 |
| --- | --- |
| ![工作台](docs/screenshots/workspace.png) | ![专注预览](docs/screenshots/stage.png) |

| 设置 · 硬件（FFT 与资源配额） | 插件管理器 |
| --- | --- |
| ![硬件设置](docs/screenshots/settings-engine.png) | ![插件管理器](docs/screenshots/plugins.png) |

| 视频导出 | CATBOT PAPER 主题 |
| --- | --- |
| ![视频导出](docs/screenshots/export.png) | ![CATBOT 主题](docs/screenshots/theme-catbot.png) |

---

## 本构建

| 项目 | 值 |
| --- | --- |
| 构建号 | `V0.1.4_Alpha_Canary_1222_04` |
| 通道 | Canary / Alpha |
| 基于 | `V0.1.4_Alpha_Canary_1202_37`（上一份逐版写入 CHANGELOG 的构建；1202_38–1222_04 为累积记录） |
| 构建日期 | 2026-12-22 |
| 许可 | AGPL-3.0-or-later（见 [LICENSE](LICENSE)、[NOTICE](NOTICE)） |
| 可执行文件 | `dist\NEON-SCOPE.exe`、`NEON-SCOPE-win64.zip` |

### 本轮改动（1202_38 → 1222_04 累积）

#### 插件 API 与插件

- **插件 API 3 扩展**：`context.audio.analyze()/getAnalysis()` 离线分析（BPM / beats / 能量 / 频段 / onset / drops / buildUps）；`context.timeline.addCue/addEffects/generated/removeGenerated` 受控写入标准 effect 动作（带 `generatedBy`、可撤销、随存档、导出触发、停用自动清理）；新增 `analysis` 事件；修复 context getter 的 `this` 绑定（`audio.hasAudio/time` 等此前会报 undefined）。详见 [`docs/PLUGIN_API_EXTENSIONS.md`](docs/PLUGIN_API_EXTENSIONS.md)。
- **新官方插件**：**节拍网格** `Tatsukini-Neon-Beat-Grid`（自动 BPM / Tap tempo / 舞台拍线 / 节拍网格模块）、**Drop 自动触发** `Tatsukini-Neon-Drop-Trigger`（检测 Drop / build-up → chroma-shake / glow 等动作）、**段落标记** `Tatsukini-Neon-Section-Markers`（自动 / 手动段落、顶部轨道与徽标、段落时间轴模块、按段落生成动画）。
- **模块化重构**：`app.js` 拆为 18 个领域 mixin（450 方法，行为不变）；新增 `docs/ARCHITECTURE.md`、`docs/APP_METHOD_INDEX.md`；修复模块化后 `js/app/*.js` 未嵌入 exe 导致的桌面版启动失败。

#### 画面与音频

- **A4 封面配色**（从封面提取 5 色写入四色主题）；**A1 高级频谱 PRO SPECTRUM**（ANSI 1/3、1/6 倍频程或 16–96 频段，Log / Mel / Bark）；**A2 环形频谱 RADIAL SPECTRUM**。
- **D3 导出画幅模板**（16:9 / 9:16 / 1:1 / 4:5，非 16:9 为居中裁切）；**D2 片段范围 / 批量导出**（起点终点、`12.5-32; 45-78.2`、按动画时段 / 播放头带入）。
- **快捷键补全**：新增 13 项可重绑定动作（Alt+←/→ 5 秒、`[`/`]` 音量、M 静音、Ctrl+O 导入音频、Ctrl+Shift+M 导入 MIDI、Ctrl+Shift+S 另存、Ctrl+[ / Ctrl+] 图层、Alt+= / Alt+- 时间轴缩放、W 适配舞台）；**界面缩放改为 Ctrl+Shift+滚轮**（单独的 Ctrl+滚轮不再缩放，避免 WebView2 页面缩放抢占）。
- **模块交互**：旋转 180° 缩放手柄修正；允许模块最多一半移出舞台、宽高上限提升到舞台 150%；修复开始遮罩拦截点击；自动存档恢复修复、退出自动存档失败显示原因 / 路径；预览帧率设置移到「硬件」页。
- **原生文件选择器**：背景图、封面、存档导入、音频 / MIDI、插件包导入全部走宿主文件选择器（修复 WebView2 隐藏 input 失效）。
- **导出**：Hi-Res 改为 MKV + FLAC 24bit 无损；Dolby 5.1 改 E-AC-3 5.1（无 JOC）；HDR 路径应用音频设置并保持原速；纯音频 HiRes / Dolby 交 FFmpeg；应用退出时用 Job Object 清理子 ffmpeg；导出日志原生窗口 / 静默镜像 / 分块上传；修复日志 TDZ。
- **工程存档**不再写入界面主题 / 界面设置；导入旧存档时忽略主题字段，不覆盖本机主题。

### 测试重点（1222_04）

1. **插件安装**：设置 → 插件 → 从 GitHub 安装 Beat Grid / Drop Trigger / Section Markers；三插件启用、模块库出现「节拍网格」「段落时间轴」；设置页出现各自控制面板；重启后仍启用。
2. **B3 节拍网格**：播放 demo → 自动分析 110 BPM；Tap 3 次 ≈ 113 BPM；恢复自动 → 110；舞台顶部拍线 / 拍点脉冲 / 节拍网格模块正常。
3. **B2 Drop 自动触发**：播放并分析 → 生成 Drop / build-up 动作（demo：10 Drop + 8 build-up = 18 条）；清除 → 0；重新生成 → 18；动作在对应时间触发。
4. **B4 段落标记**：播放 / 自动分段 → 14 段（intro / build / drop / chorus / verse / breakdown / outro）；改标签、播放头分段、删除、跳转；顶部轨道 / 当前段徽标 / 段落时间轴；按段落生成动画 / 清除。
5. **导出画幅 / 片段**：9:16 / 1:1 / 4:5 尺寸正确且居中裁切；`12.5-32; 45-78.2` 生成多段文件；用动画时段带入起止点。
6. **快捷键**：13 个新动作逐项验证；Ctrl+滚轮不再缩放、Ctrl+Shift+滚轮缩放界面（时间轴面板内为时间轴缩放）；旧键位映射可加载。
7. **旧工程兼容**：2612 / 1202_37 时代的 `.NEON` 应能载入；旧主题字段被忽略；旧模块 / 动画 / MIDI 正常。
8. **回归**：`node tests/suite.mjs` 22/22、`node tests/edge.mjs` 8/8、`node tests/features.mjs` 5/5。

### 回归清单

- [x] headless：suite 22/22、edge 8/8、features 5/5
- [x] 插件安装 / 启用 / 重载 / 停用（B2 / B3 / B4 三个 GitHub 插件）
- [x] demo 分析 / Tap / 自动 BPM；Drop 生成 / 清除 / 重新生成；段落自动分段 / 编辑 / 动画
- [ ] 手动：9:16 / 1:1 / 4:5 导出实看安全区（居中裁切，靠边模块会被裁掉）
- [ ] 手动：批量片段导出多文件命名 `-p01`…
- [ ] 手动：Hi-Res（MKV + FLAC 24bit）/ Dolby（E-AC-3 5.1）导出在播放器里确认音轨
- [ ] 手动：旧 `.NEON` 工程（2612 及以前）打开后模块、动画、MIDI、音频齐全
- [ ] 手动：Ctrl+滚轮 / Ctrl+Shift+滚轮；旧自定义键位与新增默认键冲突时是否被重置
- [ ] 手动：退出自动存档失败路径提示；自动存档恢复开关

---

## 快速开始（EXE）

**双击 `dist\NEON-SCOPE.exe`**。无需安装 Node.js 或 .NET 运行时。

- 运行环境：Windows 10 / 11 x64 + **Microsoft Edge WebView2 Runtime**；视频导出可选安装 **FFmpeg**（硬件编码、手动码率 / CRF 等进阶选项需要，详见下方「运行环境与硬件下限」）。
- 未签名构建，首次运行可能出现 SmartScreen 提示：更多信息 → 仍要运行。
- 数据目录优先 `%LOCALAPPDATA%\NEONScope\`，不可写时回退到 EXE 同目录的 `NEONScopeData\`；日志为其中的 `neon-scope.log`。
- 设置、布局与主色自动保存；工程状态默认不跨启动恢复，可在 设置 → 文件 开启「自动存档恢复」。
- 导出视频默认保存到系统「下载」文件夹。

网页版（开发 / 调试）：

```bash
node server.mjs
```

需要 Node.js 18+；加 `--no-open` 可避免自动拉起浏览器。EXE 与网页版共用同一套 `index.html / styles.css / js` 资源。

---

## 运行环境与硬件下限

当前构建仍是 **WinForms 外壳 + WebView2（Chromium）**：界面、音频分析与 Canvas 2D 渲染全部运行在 WebView2 内，EXE 已自带 .NET 运行时，不需要额外安装 Node.js 或 .NET。

| 项目 | 要求 |
| --- | --- |
| 平台 | Windows 10 1803（17134）及以上 / Windows 11，仅 x64；深色标题栏在 1809 及以上生效；暂无 ARM64 原生构建 |
| 运行时 | Microsoft Edge WebView2 Runtime（Windows 11 通常预装；Windows 10 随 Edge 更新安装，缺失时程序会给出下载地址） |
| 视频导出 | 可选。建议安装 FFmpeg 并加入 PATH，或把 `ffmpeg.exe` 放在 EXE 同目录 / `resources\` 下；硬件编码、手动码率 / CRF / 预设、降速录制恢复原速与 MKV / MOV 封装都需要它。未安装时，默认设置下使用 WebView2 原生直录（运行时支持 MP4/H.264 时输出 MP4，否则回退 WebM）；选择上述进阶选项时会回退到 WebM 直录 |
| 内存 | 8 GB 起；4K 导出建议 16 GB |
| 显卡 | 支持 DirectX 11 的 GPU，并启用硬件加速；无独显时依赖核显 |
| 磁盘 | 程序与示例资源约 100 MB；默认 24 Mbps 导出约 180 MB/分钟，40 Mbps 约 300 MB/分钟 |
| 显示 | 1366×768 起可编辑；1920×1080 及以上推荐 |
| 音频 | 任意可用的 Windows 输出设备；导出音频直接取自 WebAudio，无需声卡回录或虚拟声卡 |

### 硬件下限

推算依据（当前应用结构）：WebView2 / Chromium 多进程 + Canvas 2D 直绘；预览画布按 CSS 宽度 × DPR（上限 1.5）计算后截断到最大 1920×1080，导出可到 3840×2160；默认 FFT 8192、双声道分析；示例工程 19 个模块，单帧逐模块绘制并叠加辉光与扫描线；导出为实时录制，安装 FFmpeg 时再转码 / 封装。

| 平台 | 最低配置 | 推荐配置 |
| --- | --- | --- |
| Intel | 第 8 代 Core i3-8100 / i5-8250U（4 核起）+ UHD 620 / 630 核显 + 8 GB 内存 | 第 12 代 Core i5-12400 及以上 + UHD 730 / 770 或 Arc A380 / RTX 3050 + 16 GB 内存 |
| AMD | Ryzen 3 1200 + RX 550，或 Ryzen 3 2200G（Vega 8 核显），4 核起 + 8 GB 内存 | Ryzen 5 5600 及以上 + RX 6600 或更强 + 16 GB 内存 |

- **最低配置**：1080p 预览约 30 FPS，适合 1080p30 导出；模块较多时把 `设置 → 硬件 → FFT` 降到 4096 / 2048，或隐藏部分模块。
- **推荐配置**：1080p60 预览流畅，可进行 4K60 录制。
- **低于下限**（双核酷睿、FX 系列、仅支持 DX10 的显卡）：预览会明显掉帧，导出可能降速，不保证可用。

---

## 联系方式

- 邮箱：arebilaitbrown@gmail.com
- 爱发电：<https://afdian.com/a/tatsukini2333>
- Bilibili：<https://space.bilibili.com/3546631108561311>
- Issues：<https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/issues>

---

## 插件

插件从 **设置 → 插件 → 从 GitHub 安装** 装，填仓库名即可（例如 `Tatsukini/Tatsukini-Neon-Text-Spectrum`）。插件规范见 [`PLUGIN_SPEC.md`](PLUGIN_SPEC.md)。

官方插件：

| 插件 | 仓库 | 说明 |
| --- | --- | --- |
| 文字频谱 | [`Tatsukini/Tatsukini-Neon-Text-Spectrum`](https://github.com/Tatsukini/Tatsukini-Neon-Text-Spectrum) | 用文字与数字构成频谱柱，可竖排或环形排列，字符集 / 字号 / 字重 / 间距 / 描边 / 反相 / 乱序全可调 |
| 模块组管理 | [`Tatsukini/Tatsukini-Neon-Module-Groups`](https://github.com/Tatsukini/Tatsukini-Neon-Module-Groups) | 把不同模块划进同一模块组，统一套用模块外观与位置尺寸，不动模块专属参数 |
| 插件公共 API | [`Tatsukini/Tatsukini-Neon-Addon-API`](https://github.com/Tatsukini/Tatsukini-Neon-Addon-API) | 给插件开发用的共享工具箱与注册表：频谱分段、颜色工具、防抖、跨插件注册表 |
| 插件管理器 | [`Tatsukini/Tatsukini_N-S_Addon_Manager-C`](https://github.com/Tatsukini/Tatsukini_N-S_Addon_Manager-C)（Canary）<br>[`-R`](https://github.com/Tatsukini/Tatsukini_N-S_Addon_Manager-R)（稳定版） | 插件管理器本体。**发布包不再内置**，首次打开 设置 → 插件 点「下载插件管理器」即可 |

---

## 快捷键

按 `F1` 打开可搜索、可重绑定的完整快捷键映射，下表与程序里的默认键位一一对应（当前共 47 项可重绑定 + 7 项固定键）。

### 播放

| 键 | 操作 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `Home` | 停止并回到开头 |
| `L` | 循环播放 |
| `←` / `→` | 后退 / 前进 1 秒（长按连续步进） |
| `Alt + ←` / `Alt + →` | 后退 / 前进 5 秒 |
| `[` / `]` | 音量 -5% / +5% |
| `M` | 静音 / 恢复音量 |
| `Ctrl + Shift + E` | 打开视频导出 |

### 文件

| 键 | 操作 |
| --- | --- |
| `Ctrl + S` | 保存工程存档 |
| `Ctrl + Shift + S` | 工程存档另存为… |
| `Ctrl + O` | 导入音频… |
| `Ctrl + Shift + M` | 导入 MIDI… |

### 编辑

| 键 | 操作 |
| --- | --- |
| `E` | 编辑 / 预览模式 |
| `G` | 吸附对齐 |
| `Delete` | 删除所选动画动作或模块 |
| `Ctrl + D` | 复制所选模块 |
| `Ctrl + [` / `Ctrl + ]` | 所选模块下移 / 上移一层 |
| `Shift + H` / `Shift + V` | 模块水平 / 垂直居中 |
| `↑` / `↓` | 微调所选模块 1 px |
| `Shift + ←` / `Shift + →` | 微调所选模块 10 px |
| `Ctrl + ←` / `Ctrl + →` | 微调所选模块 1 px |

### 动画

| 键 | 操作 |
| --- | --- |
| `A` | 添加动画动作 |
| `Ctrl + Z` / `Ctrl + Shift + Z` | 撤销 / 重做动画编辑 |
| `Ctrl + K` | 时间轴对齐参考 |
| `Alt + =` / `Alt + -` | 放大 / 缩小时间轴 |

### 窗口

| 键 | 操作 |
| --- | --- |
| `F` | 专注预览模式 |
| `T` | 显示 / 收起时间轴 |
| `K` | 显示关键帧管理总线 |
| `Ctrl + ,` | 打开设置 |
| `Ctrl + =` / `Ctrl + -` / `Ctrl + 0` | 界面放大 / 缩小 / 复位 100% |
| `F1` | 快捷键映射表 |
| `F2` | 工作台指南 |
| `F3` | 打开独立舞台窗口 |
| `W` | 舞台画布适配窗口 |
| `Ctrl + Shift + R` | 恢复默认面板布局 |

### 固定键位（不参与重绑定）

| 键 | 操作 |
| --- | --- |
| `Esc` | 关闭弹窗 / 退出专注预览 / 取消模块选择 |
| `Ctrl + Y` | 重做动画编辑（等价于 `Ctrl + Shift + Z`） |
| `Ctrl + Shift + 滚轮` | 界面缩放（时间轴面板内为时间轴缩放）；单独的 Ctrl + 滚轮不缩放 |
| `Delete` / `Num .` | 关键帧编辑器内删除所选关键帧 |
| `Esc` / `Tab` | 快捷键录制时取消录制 |
| `Ctrl + Shift + 左键` | MIDI 轨道行内删除该轨道 |
| `Shift + 拖动` | 拖动模块时临时关闭吸附 |

---

## 与稳定版的差异

Canary 具备稳定版的全部工作台能力，并先行接收新功能；完整功能清单、插件规范与架构说明以[稳定版 README](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization)为准。当前基于 `V0.1.4` 线先行落地：

- **预览原生分辨率直绘**：按画布原生分辨率直接绘制（最大 1920×1080），不由 CSS 放大；预览与导出共用同一套绘制路径。
- **界面音效**：开关、按钮与关键操作使用合成音效，无外部音频文件。
- **退出自动存档握手**：退出前等待存档写完，失败时显示状态覆盖层。
- **方向键 / Delete 语义**：←/→ 快退 / 快进 1 秒（长按连续步进）；Shift / Ctrl + 方向键微调模块；Delete 无需先聚焦面板即可删除。
- **设置侧边栏纵向布局**：窄窗口收为图标栏，不再退化成横向按钮条。

---

## 已知限制

- 实时录制导出，不支持后台静默渲染；导出期间保持窗口在前台。
- 4K / 60FPS 对性能要求高；硬件不稳时会自动降速录制。安装 FFmpeg 时由其恢复原速并封装；未安装时只能按原速直录，帧率不足会出现掉帧。
- MIDI 仅驱动可视化，不参与音频合成或分析。
- Canary 构建间的存档、设置与键位可能变化；跨构建异常请先清空应用数据目录再复测。
- 未签名构建在签名启用前仍可能触发 SmartScreen 提示。

---

## 许可 / License

**本仓库自 `V0.1.4_Alpha_Canary_1114_7` 起使用 GNU Affero General Public License v3.0 或更高版本（AGPL-3.0-or-later）**，比稳定版仓库的 GPL-3.0-or-later 更严格：

- 分发修改后的程序时，必须按 AGPL 提供完整对应源代码。
- 如果你修改程序并通过网络让其他用户使用，必须向这些用户提供修改版的对应源代码（AGPL 第 13 条）。
- 不得对 Canary 构建附加额外限制条款；如需更宽松的条款，请使用稳定版仓库的 GPL 构建。

`assets/` 下的示例音频、MIDI、字体与图片仍归各自作者所有，不在 AGPL 范围内；详见 [NOTICE](NOTICE)。应用内 设置 → 关于 → 许可与版权声明 同步列出本程序的 AGPL 条目。

---

## 开发者

```powershell
powershell -ExecutionPolicy Bypass -File .\build-native.ps1
```

要求 .NET 8 SDK；脚本在 `dist\` 生成 `NEON-SCOPE.exe` 并打包 `NEON-SCOPE-win64.zip`。

```
index.html / styles.css    工作台界面
js/                        前端模块、音频分析、MIDI、导出、音效
server.mjs                 网页版本地服务
native/                    C# 桌面外壳（WinForms + WebView2 + Kestrel）
build-native.ps1           重建 EXE
dist/                      可分发 EXE
```

GitHub Actions（`.github/workflows/build-windows.yml`）在推送 `V*` 标签或手动触发时构建未签名产物；当前仍未启用代码签名，EXE 首次运行可能触发 SmartScreen。

反馈请使用本仓库 Issues，并注明构建号与复现步骤。

