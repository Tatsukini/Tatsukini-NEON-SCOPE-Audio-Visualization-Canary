# NEON//SCOPE V0.1.4_Alpha_Canary_1222_04 — 2026-12-24 发布

> 对应 GitHub Release：<https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary/releases/tag/V0.1.4_Alpha_Canary_1222_04>（2026-12-24 发布；构建时间 2026-12-22）。
> 自上次 GitHub Release（`V0.1.4_Alpha_Canary_1208_03`）以来的**累积发布**，覆盖 1215 / 1220 / 1222 共 26 个提交。更早的 1202_38–1215 之前改动见 `CHANGELOG.md` 的累积记录。

## 下载

| 文件 | 说明 |
| --- | --- |
| `NEON-SCOPE.exe` | 单文件（90,830,013 bytes），双击即用 |
| `NEON-SCOPE-win64.zip` | 便携包（95,280,190 bytes）：EXE + 使用说明 + LICENSE + NOTICE + 可替换示例 assets |

## 新增功能

- **快捷键补全（1215_18）**：新增 13 个映射——Alt+←/→ 前后 5 秒、`[`/`]` 音量 ±5%、M 静音、Ctrl+O 导入音频、Ctrl+Shift+M 导入 MIDI、Ctrl+Shift+S 另存、Ctrl+[ / Ctrl+] 图层、Alt+= / Alt+- 时间轴缩放、W 适配舞台；界面缩放改 **Ctrl+Shift+滚轮**。
- **封面配色（1222_03）**：从封面提取 5 色写入四色主题。
- **PRO SPECTRUM（1222_03）**：ANSI 1/3、1/6 倍频程或 16–96 频段；Log / Mel / Bark；柱 / LED / Lumi / 轮廓。
- **RADIAL SPECTRUM（1222_03）**：360° 径向柱 / Lumi / 闭合环形波形，32–128 频段。
- **导出画幅模板（1220_02）**：16:9 / 9:16 / 1:1 / 4:5；非 16:9 居中裁切并提示安全区。
- **片段 / 批量导出（1222_01）**：起点 / 终点、`12.5-32; 45-78.2` 批量片段、按动画时段 / 播放头带入；多段文件名追加 `-p01`…。
- **插件 API 3 扩展 + 两个 GitHub 插件（1222_04）**：`context.audio.analyze()/getAnalysis()`、`context.timeline.*`；**Beat Grid**（`Tatsukini/Tatsukini-Neon-Beat-Grid`）、**Drop Trigger**（`Tatsukini/Tatsukini-Neon-Drop-Trigger`）。文档见 `docs/PLUGIN_API_EXTENSIONS.md`。

## 修复

- **桌面版启动失败（1222_02，重要）**：模块化新增的 `js/app/*.js` 未嵌入 exe → 初始化失败、「我已知晓」点不动 / 「宿主未在 8 秒内初始化」。已补嵌入并验证。
- **插件 context getter**：`audio.time/hasAudio/...`、`stage.*`、`theme.accent` 的 `this` 绑定错误；已修复。
- **开始遮罩（1215_16）**：已淡出的开始按钮仍拦截模块点击 → 修复。
- **旋转 180° 缩放（1215_17）**：手柄方向反了；改按模块本地坐标并保持对侧角固定。
- **模块位置 / 尺寸（1215_16/17/18）**：允许最多一半面积移出舞台；宽高上限提升到舞台 150%。
- **自动存档（1215_12/17）**：恢复 autosave 仍打开示例的问题；退出失败显示原因 / 路径。
- **存档不含主题（1215_08）**：工程存档不再写软件主题 / 界面设置，导入不覆盖本机主题。
- **原生文件对话框（1215_04/06/07/15）**：背景图、封面、存档导入、音频 / MIDI / 布局 / 插件包全部走宿主文件选择器。
- **导出**：Hi-Res 改 MKV + FLAC 24bit 无损（1215_11）；5.1 杜比上混改 E-AC-3 5.1（1215_13）；HDR 路径正确应用音频参数与原速（1215_09/10）；纯音频 HiRes / Dolby 改 FFmpeg（1215_03）；退出用 Job Object 清理子 ffmpeg（1215_02）；导出日志镜像静默 / 分块上传（1215_01）。
- **UI 缩放（1215_05）**：高缩放比例下弹窗被裁切 → 按缩放适配。
- **预览帧率设置（1215_17）**：从「动效」移到「硬件」。
- **模块化（1220_01）**：`app.js` 13,053 行 → 1,846 行，450 方法拆入 18 个领域 mixin；新增 `docs/ARCHITECTURE.md`、`docs/APP_METHOD_INDEX.md`。

## 使用提示

- 仍为 Alpha Canary；更新通道检查读取本 Release 的 tag 与 `NEON-SCOPE.exe` 资产。
- 9:16 / 1:1 / 4:5 是居中裁切（舞台仍按 16:9 布局，靠边模块会被裁掉）。
- 片段导出目前没有独立拖拽选区 / 循环重复拼接。
- 两个新插件需在「设置 → 插件」里从 GitHub 安装（公开仓库，均 v1.0.0）。
- 若 exe 被设置「以管理员身份运行」兼容性标记，自动化工具只能截图、不能点击；物理鼠标不受影响。
