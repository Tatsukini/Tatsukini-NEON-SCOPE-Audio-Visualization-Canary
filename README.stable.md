# NEON//SCOPE

**稳定版频道 · Stable channel**

[![Stable](https://img.shields.io/badge/stable-V0.1.4__Alpha__Canary__1117__5-ff4f8b)](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/releases/tag/V0.1.4_Alpha_Canary_1117_5)
[![License](https://img.shields.io/badge/license-GPL--3.0--or--later-1f6feb)](LICENSE)
[![Canary](https://img.shields.io/badge/canary-experimental-6e7681)](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary)

实时音频 / MIDI 可视化工作台。导入音频或 MIDI，在仪表盘上自由编排模块，实时渲染并导出带音频的视频；支持第三方插件扩展模块。

> 本仓库是**稳定版频道**，面向日常使用与出片。功能先在 [Canary 频道](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary) 落地，沉淀并回归后再进入这里。

![NEON//SCOPE 工作台](docs/screenshots/workspace.png)

---

## 预览

| 工作台 · 模块编排与属性检查器 |
| --- |
| ![工作台](docs/screenshots/workspace.png) |

| 舞台全屏 · 18 模块同屏 |
| --- |
| ![舞台](docs/screenshots/stage.png) |

| 硬件设置 · 资源配额与实时图表 |
| --- |
| ![硬件设置](docs/screenshots/hardware.png) |

| 插件管理器 |
| --- |
| ![插件管理器](docs/screenshots/plugins.png) |

| 导出设置 |
| --- |
| ![导出设置](docs/screenshots/export.png) |

| CATBOT PAPER 主题 |
| --- |
| ![CATBOT 主题](docs/screenshots/theme-catbot.png) |

---

## 直接运行（推荐）

**双击 `dist\NEON-SCOPE.exe`** 即可。不需要安装 Node.js，也不需要安装 .NET 运行时。

- 运行环境：Windows 10 / 11 x64。
- 依赖系统自带的 **Microsoft Edge WebView2 Runtime**。如果系统没有，程序会提示下载地址。
- 首次运行可能出现 Windows SmartScreen 提示（程序尚未完成可信签名），选择「更多信息 → 仍要运行」。
- 导出的视频默认保存到 `下载 / Downloads` 文件夹。
- 布局、主色和偏好设置会自动保存，下次启动恢复。

也可以使用 `NEON-SCOPE-win64.zip` 便携包，内含 EXE、使用说明与可替换的 `assets` 示例素材。

### 数据位置

优先使用：

```text
%LOCALAPPDATA%\NEONScope\
```

如果该位置不可写，会自动回退到 EXE 同目录的 `NEONScopeData\`。日志文件为其中的 `neon-scope.log`。

---

## 功能

### 音频与 MIDI

- **导入音频**：WAV / MP3 / FLAC / OGG / M4A / AAC。
- **导入 MIDI**：内置 Standard MIDI File（Format 0/1）解析器；可一次选择多个 MIDI，所有文件、所有轨道强制合并进同一个 3D 钢琴卷帘模块。MIDI 只驱动可视化，不合成音频、不替换当前音轨，播放时间轴仍来自当前音频或 DEMO。
- **MIDI 模块总线**：统一管理合并后的全部 MIDI 轨道，可调整 MIDI 偏移（10ms 步进）、音符样式、MIDI 缩放、滚动速度、时间窗口、默认深度、音符厚度、垂直中心、Vibrato、标题 / 和弦叠加，并逐轨设置 M/S、颜色与视觉深度。默认读取 MIDI 的 BPM / 拍号，并结合当前音频长度校准速度，以「显示小节数」自动计算显示范围；「MIDI 缩放」只改变音符横向密度，「滚动速度」只改变实际滚动速率。
- **MIDI 钢琴卷帘**：所有导入 MIDI 强制合并进同一个 3D 模块；轨道列表顺序决定 3D 纵深，上远下近，音符近大远小、近快远慢；行尾 × 或 `Ctrl+Shift+左键` 可删除轨道。
- **示例工程**：首次打开自动载入 `When Rain In My Mind Vol.2.mp3` 与 6 个配套 MIDI 文件，并强制合并成一个 3D 钢琴卷帘。

### 可视化模块

稳定版内置 **21 个模块**：

| 分类 | 模块 |
| --- | --- |
| 电平 / 响度 | VU 电平表、响度监视器（LUFS）、模拟 VU 表 |
| 时域 | 示波器、X-Y 李萨如图、环形示波器、全局波形 |
| 频域 | 频谱分析仪、声谱图、峰值倾斜、峰值频谱、三段能量环 |
| 声场 | 相位相关表、立体声场、声场分布 |
| 节奏 / 动态 | 节奏引擎、节拍脉冲、动态分析 |
| MIDI | MIDI 钢琴卷帘 |
| 物理 | 克拉尼图形 |
| 信息 | 基础信息 |

- **克拉尼图形**：用近似克拉尼方程生成方形板驻波场与沙粒聚集，可调振动模态、沙子数量、振动幅度、采样精度、沙粒响应与驻波场显隐；低频 / 中频 / 高频与节拍共同驱动模态，暂停音乐后完全静止。
- **基础信息**：曲绘、歌曲名、作曲、风格、BPM、曲序、采样率与时长的一体化信息卡，内部元素随模块缩放。
- **模块专属参数**：每个模块有独立参数，例如 VU 表的 LED 段数与峰值保持、示波器的线宽与余晖、频谱的频段数量、声谱图的色图与增益、波形的 BAR / LINE / FILL 样式。

### 工作区

- **自由布局**：拖动移动、四角缩放、属性面板精确输入、图层顺序、复制 / 删除。
- **窗口化工作区**：左侧「模块与素材」、中央舞台、右侧「属性检查器」都有窗口化 / 关闭按钮；每张内部卡片也可独立浮动、关闭、拖动和缩放，像 OBS 面板一样排列。顶部九宫格按钮可恢复。
- **DAW 式吸附对齐**：顶部磁铁开关或 `G`。吸附画布边缘、中心线、其他模块边缘 / 中心线，并显示参考线。
- **舞台排版存档**：设置 → 文件提供 5 个独立快速槽位，只保存模块布局 / 尺寸 / 颜色 / 参数；支持导入导出 `.NEONMDUL`，不包含音频与动画。
- **时间轴**：`Ctrl + 滚轮` 以时间轴为轴心横向缩放，`Alt + 滚轮` 以第一轨为轴心纵向缩放，空白处普通滚轮左右平移。

### 动画与导出

- **动画设计面板**：初始隐藏；可按时间码添加闪白、文字、字幕、标题卡、开场卡、颜色染色、淡出动作，支持删除 / 清空、撤销 / 重做，动作会直接进入导出视频。
- **关键帧编辑器**：每个动作参数可单独绘制自动化曲线；单击曲线添加关键帧，拖动圆点同时修改时间与数值，也可在下方列表精确输入时间 / 数值或取色；颜色关键帧按时间插值。
- **动画脚本**：支持 `00:00.000 text ...`、`mash`、`color`、`effect blur`、`bpm` 等时间码脚本的导入 / 导出。
- **工程存档**：保存为单个 `.NEON`（ZIP 工程包），包含 `project.json`、动画、音频源文件、MIDI 源文件、背景和封面。`Ctrl+S` 快速保存。
- **视频导出**：720P / 1080P / 2K / 4K；24 / 30 / 60 / 120 FPS 快捷档与自定义帧率；MP4 / WebM / MKV / MOV；H.264 / H.265 / AV1 / VP9 / VP8；硬件编码（NVENC / AMF / QSV）自动探测并可回退；CRF 画质、编码预设、GOP、音频编码 / 码率 / 采样率等高级设置。导出时按性能自动降速录制并在封装阶段恢复原速，保证输出帧率与请求一致；进度页内置 FFmpeg 实时日志，可随时取消。

### 外观

- **三种界面风格**：NEON GRID（霓虹仪表盘）、VIDI STUDIO（深色青色霓虹剪辑台）、CATBOT PAPER（浅色直角几何编辑界面）。
- **明暗模式**：跟随主题 / 深色 / 浅色。
- **四色主题**：分别定义背景、窗口、字符与图表颜色；图表颜色可跟随前三项。
- **界面缩放**：70%–150%，设置窗口同步缩放；`Ctrl + 滚轮` / `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` 快速调整。
- **背景图片**：上传后实时预览并持久化；支持暗化、模糊、完整显示、Ken Burns 缓慢推拉、漂移、呼吸、轻摇和强节拍动效。

### 性能与硬件

- **硬件设置**：设置 →「硬件」提供自动资源分配、CPU / GPU / 内存 / 显存配额、FFT 解算精度（1024–16384）、预览渲染缩放（50%–120%）。
- **实时硬件图表**：FPS、帧耗时、CPU 负载、GPU 负载、RAM、显存估算与渲染分辨率；独立设置窗口也能读取主窗口数据。
- **计算架构**：分帧缓存 / 逐帧质量 / 主线程直绘。
- **渲染架构**：自适应分层 / 性能优先 / 逐帧直绘。静态模块离屏缓存，慢模块分帧更新，快模块逐帧直绘。
- **动态分辨率**：按实际帧耗时自动升降预览渲染分辨率，导出保持完整分辨率。
- **性能优化**：一键清空模块状态与背景缓存并降低解算精度；恢复默认带确认框。

### 插件

- **插件管理器**：设置 →「插件」支持从 GitHub 仓库、PNPM 包或本地文件夹安装；插件名必须以 `Tatsukini-Neon-` 开头，支持启用、停用、重载和卸载。
- **插件能力**：注册新的 Canvas2D 可视化模块，使用与内置模块相同的选项 schema；读取音频分析帧；通过 `activate()` / `deactivate()` 管理生命周期。

完整规范见 [PLUGIN_SPEC.md](PLUGIN_SPEC.md)。

---

## 频道

| | **稳定版（本仓库）** | **Canary** |
| --- | --- | --- |
| 定位 | 日常使用与出片 | 前沿功能试验场 |
| 更新节奏 | 功能沉淀回归后发布 | 每轮改动单独构建、单独发版 |
| 稳定性 | 冻结键位与工作流 | 可能引入行为变更、UI 重排 |
| 存档兼容 | 尽量保持兼容 | 每个构建都可能调整 |
| 许可 | **GPL-3.0-or-later** | **AGPL-3.0-or-later** |
| 下载 | [Releases](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/releases) | [Canary Releases](https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary/releases) |

---

## 快捷键

按 `F1` 或点击顶部键盘图标打开**快捷键映射**窗口，可搜索、重绑定、恢复默认。`Tab`、`Esc` 和鼠标按键不可绑定。

| 键 | 操作 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `Home` | 停止并回到开头 |
| `G` | 吸附对齐开关 |
| `E` | 编辑 / 预览模式 |
| `F` | 专注预览 |
| `L` | 循环播放 |
| `Ctrl + Shift + E` | 打开视频导出 |
| `Ctrl + ,` | 打开设置 |
| `F1` | 快捷键映射 |
| `F2` | 工作台指南 |
| `F3` | 独立舞台窗口 |
| `T` | 动画时间轴 |
| `K` | 关键帧管理总线 |
| `A` | 添加动画动作 |
| `Ctrl + Z` / `Ctrl + Shift + Z` | 撤销 / 重做动画编辑 |
| `Ctrl + D` | 复制所选模块 |
| `Delete` | 删除所选模块 |
| `Esc` | 关闭窗口 / 取消选择 |

---

## 技术实现

```
音频文件 / MIDI
      ↓
Web Audio AudioBuffer ─► ChannelSplitter ─► AnalyserNode L/R
      ↓                                        ↓
      └──► destination / MediaStreamDestination  实时分析数据
                                                   ↓
                        WebGL 背景着色器 + Canvas2D 模块合成
                                                   ↓
                                      Canvas.captureStream + 音轨
                                                   ↓
                             MediaRecorder (MP4/H.264 或 WebM/VP9)
                                                   ↓
                             可选：本机 FFmpeg → MP4 / MKV / MOV / WebM
```

- **桌面外壳**：C# WinForms + WebView2，内嵌 ASP.NET Core Kestrel 本地服务（仅监听 `127.0.0.1`）。
- **分析**：Web Audio `AnalyserNode` 获取时域与频域数据，并计算 RMS、峰值、相关度、低 / 中 / 高频能量、节拍包络和 BPM。
- **MIDI**：自写 SMF 解析器处理 tempo map、velocity、program、CC10 pan、CC7 volume 与鼓通道；解析结果只供钢琴卷帘滚动显示。
- **渲染**：GPU 模式使用 WebGL fragment shader 渲染背景；CPU 模式提供 Canvas2D 回退。模块由高分辨率 Canvas2D 合成。
- **导出**：`CaptureStream` 录制画布并混合音轨；降速导出时调用本地 FFmpeg 把原始音频与录制画面重新封装并恢复原速。

### 工程结构

```
index.html / styles.css          工作台界面
js/                              前端模块、音频分析、MIDI、导出
server.mjs                       网页版本地服务
native/                          C# 桌面外壳源码
  MainForm.cs                    WinForms + WebView2 窗口
  ServerHost.cs                  内嵌 Kestrel + FFmpeg 转换 API
  AppPaths.cs                    可写数据目录与日志
build-native.ps1                 重建 EXE
dist/NEON-SCOPE.exe              可分发 EXE
```

---

## 重新构建

要求：.NET 8 SDK。

```powershell
powershell -ExecutionPolicy Bypass -File .\build-native.ps1
```

脚本会在 `dist\` 生成 `NEON-SCOPE.exe` 并打包 `NEON-SCOPE-win64.zip`。

仓库包含 [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)，推送 `V*` 标签或手动触发时会在 `windows-latest` 上构建并上传未签名产物。

### 网页版（开发用）

**双击 `启动 NEON SCOPE.bat`**，或：

```bash
node server.mjs
```

要求 Node.js 18+。EXE 和网页版共用同一套 `index.html / styles.css / js` 资源。

---

## 许可 / License

源代码使用 **GNU General Public License v3.0 or later**，见 [LICENSE](LICENSE)。

`assets/` 下的示例音频、MIDI、字体和图片仍归各自作者所有，不包含在 GPL 许可范围内；详见 [NOTICE](NOTICE)。

## 隐私 / Privacy

见 [PRIVACY.md](PRIVACY.md)。应用本地运行，不上传音频、MIDI、工程文件或个人信息；插件可能按其自身逻辑联网，请只安装可信插件。

---

## 已知限制

- 画布固定 16:9（逻辑分辨率 1920×1080），所有导出分辨率均为 16:9。
- 视频导出为实时录制，不支持后台静默渲染；4K/60FPS 对性能要求较高，建议先用 1080P。导出期间切到后台会暂停画布出帧，程序会提示并中止本次导出。
- 硬件无法稳定跑满请求帧率时会自动降速录制，实际录制耗时约为成片时长的 1–2 倍；恢复原速需要 FFmpeg。
- MIDI 只作为钢琴卷帘可视化数据，不参与音频分析或合成。
- 稳定版构建尚未完成可信代码签名，SmartScreen 可能提示「未知发布者」。
- 如果系统没有 WebView2 Runtime，需要先安装（Windows 10/11 通常已经自带）。

## 开发者

Tatsukini · [爱发电](https://afdian.com/a/tatsukini2333) · [Unifans](https://app.unifans.io/c/tatsukini2333)
