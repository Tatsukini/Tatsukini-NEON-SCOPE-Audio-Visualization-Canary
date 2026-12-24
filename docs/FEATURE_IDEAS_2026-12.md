# NEON//SCOPE 新功能候选（2026-12-20 调研）

> 来源：其他开源音频可视化 / 歌词视频 / VJ 工具公开功能。供选择，不代表已排期。
> 优先级只是建议：S=小改动，M=中等，L=大工程。
>
> **2026-12-24 进度**：A1（PRO SPECTRUM）、A2（RADIAL SPECTRUM）、A4（封面配色）、B2（Drop Trigger 插件）、B3（Beat Grid 插件）、B4（Section Markers 插件）、D2（片段 / 批量导出）、D3（画幅模板）已完成；A5（视频 / 摄像头背景）、D1（透明 / 绿幕舞台）、D5（场景 / 预设市场）待做。A3 / A6 / A7 / B1 / C1–C4 / D4 未开始。

## 参考项目

- [Butterchurn](https://github.com/jberg/butterchurn) — MilkDrop 的 WebGL 实现，数千预设、节拍切换
- [projectM](https://github.com/projectM-visualizer/projectm) — Milkdrop-compatible 的可视化库
- [audioMotion-analyzer](https://github.com/hvianna/audiomotion-analyzer) — 专业频谱分析：octave bands、ANSI 频带中心、radial/LED 模式
- [OpenVJ](https://github.com/kniessner/openvj) — 浏览器 VJ：WebMIDI 控制器 CC 映射 / MIDI learn、三频段分析
- [Fosfora](https://github.com/kevinraymond/fosfora) — 演出用可视化器：58 效果、8 层、MIDI/OSC、摄像头、NDI/Spout/虚拟摄像头
- [coverbeat](https://pypi.org/project/coverbeat/) — 封面 + 歌词 + 节拍，build-up/drop/人声驱动
- [Karaoke-Video-Maker](https://github.com/tienqnguyen/Karaoke-Video-Maker-v4) — LRC 逐字、圆形/镜像频谱
- [particle-wave-visualizer](https://github.com/alonehuntert/particle-wave-visualizer)、[Nikkiro](https://github.com/koyboiii-coder/Nikkiro-Audio-Visualizer)、[Artsci_MusicVision](https://github.com/AlexanderTsui/Artsci_MusicVision) — 3D 粒子 / 环形频谱 / 液体球等形态

## A. 画面与模块

| ID | 功能 | 参考 | 说明 | 成本 |
| --- | --- | --- | --- | --- |
| A1 | **高级频谱模块**：ANSI 1/n 倍频程、对数/梅尔刻度、radial 环形、LED/lumi 条、峰值帽 | audioMotion | 现有 spectrum 模块的「专业版」；可新建一个模块类型而不是改旧模块 | M |
| A2 | **360° 环形频谱 / 径向波形** | Artsci、audioMotion radial | 环形 bar、同心圆脉冲；适合当中心主视觉 | M |
| A3 | **3D 粒子波 / 液体球 / 流体模块** | particle-wave、Nikkiro、coverbeat | Three.js / WebGL 粒子或 2D 流体，节拍时爆发 | M–L |
| A4 | **封面主导配色**：从专辑封面取 3–5 色做主题/模块配色 | coverbeat | 现有的 `_resolveThemeColors` 可接一个 palette；低风险 | S–M |
| A5 | **视频 / 摄像头背景**（本地视频循环、摄像头画面） | Fosfora webcam | 背景模式增加 video 源；注意 WebView2 权限 | M |
| A6 | **自定义 GLSL 着色器模块**：插件提供 shader + 参数 | Butterchurn / Shadertoy | 开放给插件作者；含参数面板 | L |
| A7 | **MilkDrop 预设背景**（集成 Butterchurn 或导入 .milk） | Butterchurn、projectM | 直接获得海量 preset；但包体/许可证/性能要评估 | L |

## B. 歌词与节拍

| ID | 功能 | 参考 | 说明 | 成本 |
| --- | --- | --- | --- | --- |
| B1 | **LRC 歌词模块**：行级 + 逐字（enhanced LRC）计时、卡拉 OK 扫色 | Karaoke-Video-Maker、Rondo、Visual Lyrics | 导入 .lrc，自动对齐；可导出进视频 | M |
| B2 | **节拍 / build-up / drop 检测 + 动画自动触发** | coverbeat、Butterchurn BPM sync | 离线分析能量/onset，生成 kick/drop 事件；可自动挂现有动画动作 | M |
| B3 | **节拍网格 / Tap tempo / 自动 BPM** | Butterchurn | 显示 beat grid、拍点闪烁；与时间轴对齐 | M |
| B4 | **歌曲段落标记**（intro/verse/chorus 自动或手动） | 歌词/短视剪工具常用 | 时间轴色块 + 按段落切预设/导出范围 | M |

## C. 控制与现场

| ID | 功能 | 参考 | 说明 | 成本 |
| --- | --- | --- | --- | --- |
| C1 | **WebMIDI 控制器**：旋钮/推子 CC 映射到模块参数，MIDI Learn | OpenVJ、Fosfora | WebView2/Chromium 支持 WebMIDI；做一个“学习”界面 | M |
| C2 | **OSC / 手机控制端** | Fosfora | 本地 WebSocket/HTTP 控制、手机当面板 | L |
| C3 | **节拍同步预设切换 / 自动 VJ**：按小节随机或顺序切预设，双预设混合 | Butterchurn、projectM | 配合 B2 的节拍事件 | S–M |
| C4 | **演出热键垫 / 场景启动器**（一键触发多组动作） | Fosfora | 与现有快捷键/动画动作体系打通 | M |

## D. 输出与工作流

| ID | 功能 | 参考 | 说明 | 成本 |
| --- | --- | --- | --- | --- |
| D1 | **透明 / 绿幕舞台窗口 + OBS**：透明背景或绿幕、可直接被 OBS 浏览器源/窗口采集 | Fosfora（NDI/Spout/vcam） | 先做「透明舞台窗口 / 绿幕」最省；真 NDI/虚拟摄像头是 L | M |
| D2 | **时间轴选区导出 / 循环片段批量导出** | 视频工具常规 | 拖出 [a,b] 区间导出、多段排队 | M |
| D3 | **竖屏/方屏模板**（9:16、1:1 布局预设 + 安全区） | Shorts/TikTok 工具 | 配合 B1 歌词做短视频很顺 | S–M |
| D4 | **内录音频 / 麦克风输入**（WASAPI loopback / 麦克风） | Butterchurn 任何音源 | 不一定要导入文件；直播时可视化系统声音 | M |
| D5 | **场景 / 预设市场**（可分享的模块布局+主题+动作 JSON） | Butterchurn 预设库 | 跟现有插件市场同机制，上传 .nvpreset 之类 | M |

## 建议优先（如果只挑 1–3 个）

1. **B1 LRC 歌词模块** — 对 B 站 MV 提升最直接，且不依赖新底层
2. **B2 节拍/drop 检测 + 自动触发** — 让现有动画动作真正“跟歌走”
3. **C1 WebMIDI 控制器** — 现场/直播差异点，技术风险可控
4. **A1 高级频谱 / A4 封面配色** — 相对小、观感提升明显
5. **D1 透明舞台窗口** — 给 OBS/直播使用场景铺路

> 选 1–3 个 ID 即可；其中 A1/A4/C3/D3 可以先做小步快跑，B1/B2/C1 需要单独设计阶段。
