// Copyright (C) 2026 Tatsukini
import {
  STAGE_W, STAGE_H, MODULE_DEFS, MODULE_ORDER, DEFAULT_SETTINGS,
  EXPORT_QUALITIES, LAYOUT_PRESETS, makeStudioLayout, makeScopeLayout, makeMinimalLayout,
  createModule, uid, hexToRgb, rgbToHex, mixHex, resolveThemeColors, luminance, normalizeHexInput, clamp, formatTime, formatTC,
  isHexColor, hexAlpha, withAlpha, SCHEME_COLORS, roundRect, spacedText, fitCanvasText, rgba, lighten, darken, lerp,
  AUTOMATION_PROPERTIES, automationValueAt,
  formatShortTime, humanBytes, safeRead, safeStore, safeParse, debounce,
  APP_VERSION, APP_CHANNEL, APP_BUILD, APP_CHANNEL_KIND, APP_VERSION_TAG, APP_RELEASE_REPO,
  APP_ADDON_MANAGER_BUNDLED,
  clampModulePosition, moduleVisibleEnough, MAX_MODULE_W, MAX_MODULE_H,
} from './core.js';
import { AudioEngine } from './audio.js';
import { createZip, readZip } from './neonzip.js';
import { putPendingArchive, takePendingArchive, clearLastAudio, clearPendingArchive, putAutosaveArchive, getAutosaveArchive, clearAutosaveArchive } from './archive-store.js';
import { parseMidi } from './midi.js';
import { resolveTimeSignature, formatTimeSignature, parseTimeSignature, parseKey, suggestDrumTracks, resolveMidiTrackIndex, midiTrackKey, drumStepRows, stepCountFor, emptyPattern, STEPS_PER_BEAT, DRUM_TRACK_LIMIT, GM_DRUMS } from './music.js';
import { Visualizer } from './visualizer.js';
import { VideoExporter, downloadBlob, checkFfmpeg, sanitizeFilename, pickMime, pickDirectMime, convertTempEstimate, resampleBuffer, encodeWav } from './exporter.js';
import { registerPluginDrawer, unregisterPluginDrawer } from './modules.js';
import { createMarketClient, collectMarketSources, collectAuthorSources, aggregateLocalMarket, compareVersion } from './market.js';
import { Sfx } from './sfx.js';
import { LANGUAGES, normalizeLanguage, setLanguage, getLanguage, t, applyStaticDom } from './i18n.js';
import { lifecycleMixin } from './app/lifecycle.js';
import { uiBindingsMixin } from './app/ui-bindings.js';
import { uiMiscMixin } from './app/ui-misc.js';
import { updatesMixin } from './app/updates.js';
import { timelineMixin } from './app/timeline.js';
import { archiveMixin } from './app/archive.js';
import { pluginsMixin } from './app/plugins.js';
import { infoKeyframesMixin } from './app/info-keyframes.js';
import { actionBuilderMixin } from './app/action-builder.js';
import { panelsMixin } from './app/panels.js';
import { shortcutsMixin } from './app/shortcuts.js';
import { playbackMixin } from './app/playback.js';
import { autosaveMixin } from './app/autosave.js';
import { modulesMixin } from './app/modules.js';
import { themeColorMixin } from './app/theme-color.js';
import { settingsPowerMixin } from './app/settings-power.js';
import { exportUiMixin } from './app/export-ui.js';
import { appCoreMixin } from './app/app-core.js';


const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const STORAGE_KEY = 'neon-scope.project.v1';
const LAYOUT_SLOTS_KEY = 'neon-scope.layout-slots.v1';
const HW_STATS_KEY = 'neon-scope.hw-stats.v1';
const PLUGINS_KEY = 'neon-scope.plugins.v1';
const PLUGIN_PREFIX = 'tatsukini-neon-';
const PLUGIN_SETTINGS_PREFIX = 'neon-scope.plugin-settings.v1:';
const PLUGIN_DATA_PREFIX = 'neon-scope.plugin-data.v1:';
const PLUGIN_ASSET_PREFIX = 'neon-scope.plugin-assets.v1:';
const PLUGIN_ALLOWED_PERMISSIONS = ['modules', 'network', 'storage', 'assets', 'clipboard', 'openExternal'];
const PLUGIN_ASSET_MAX_BYTES = 2 * 1024 * 1024;
const PLUGIN_DATA_MAX_CHARS = 128 * 1024;
const SETTINGS_SYNC_KEY = 'neon-scope.settings-sync.v1';
const CHANNEL_SWITCH_KEY = 'neon-scope.channel-switch.v1';
const APP_CHANNELS = {
  canary: {
    id: 'canary',
    label: 'Canary',
    badge: 'CANARY',
    repo: APP_RELEASE_REPO,
    summary: '最新功能先行，可能包含未完成的改动，稳定性最低。',
  },
  stable: {
    id: 'stable',
    label: '正式版',
    badge: 'STABLE',
    repo: 'Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization',
    summary: '功能经过回归后发布，更新频率较低但更稳定。',
  },
};
const FORCE_RESTORE_KEY = 'neon-scope.force-restore';
const NEW_PROJECT_KEY = 'neon-scope.new-project-once';
const BG_PREVIEW_KEY = 'neon-scope.bg-preview.v1';
const BG_IMAGE_KEY = 'neon-scope.bg-image.v1';
const DEMO_META = { name: 'When Rain In My Mind Vol.2', kind: 'demo', bpm: 140, artist: 'NEON//SCOPE' };
const DEMO_ASSET_VERSION = '2026-11-04-3';
const DEMO_VERSION_KEY = 'neon-scope.demo-asset-version';
const EXPORT_DEFAULTS = {
  quality: 1080, fps: 60, bitrate: 24, format: 'mp4', range: 'full',
  aspect: '16:9', rangeStart: 0, rangeEnd: 0, batchSegments: '',
  aspect: '16:9', rangeStart: 0, rangeEnd: 0, batchSegments: '',
  codec: 'h264', encoder: 'auto', crf: 'auto', preset: 'medium',
  audioCodec: 'aac', audioBitrate: 192, sampleRate: 48000, gop: 2,
  advancedOpen: false, advPage: 1, fakeHires: false, fakeDolby: false, bitDepth: '24', hdr: false,
};
const EXPORT_CONTAINER_CODECS = {
  mp4: ['h264', 'h265', 'av1'],
  mov: ['h264', 'h265', 'av1'],
  mkv: ['h264', 'h265', 'av1', 'vp9', 'vp8'],
  webm: ['vp9', 'vp8', 'av1'],
};
const EXPORT_CONTAINER_AUDIO = {
  mp4: ['aac'], mov: ['aac'], mkv: ['aac', 'opus'], webm: ['opus'],
};
const EXPORT_CODEC_LABELS = { h264: 'H.264', h265: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8' };
/** 采样率白名单：88.2 kHz 以上属于升采样模拟，导出时由 FFmpeg 重采样写出。 */
const EXPORT_SAMPLE_RATES = [44100, 48000, 88200, 96000, 192000];
function dataUrlToBytes(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return null;
  const type = match[1] || 'application/octet-stream';
  const ext = (type.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
  try {
    const raw = match[2] ? atob(match[3]) : decodeURIComponent(match[3]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 0xFF;
    return { bytes, type, ext };
  } catch {
    return null;
  }
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const DEMO_MIDI_FILES = [
  ['assets/demo-1.mid', 'When Rain In My Mind Pt.2 (1).mid'],
  ['assets/demo-2.mid', 'When Rain In My Mind Pt.2 (2).mid'],
  ['assets/demo-3.mid', 'When Rain In My Mind Pt.2 (3).mid'],
  ['assets/demo-4.mid', 'When Rain In My Mind Pt.2 (4).mid'],
  ['assets/demo-5.mid', 'When Rain In My Mind Pt.2 (5).mid'],
  ['assets/demo-6.mid', 'When Rain In My Mind Pt.2.mid'],
];

const SHORTCUT_ACTIONS = [
  { id: 'play_pause', label: '播放 / 暂停', code: 'PLAYBACK', group: '播放', default: 'Space' },
  { id: 'stop', label: '停止并回到开头', code: 'STOP', group: '播放', default: 'Home' },
  { id: 'loop', label: '循环播放', code: 'LOOP', group: '播放', default: 'KeyL' },
  { id: 'seek_back', label: '后退 1 秒（长按连续后退）', code: 'SEEK -1S', group: '播放', default: 'ArrowLeft' },
  { id: 'seek_forward', label: '前进 1 秒（长按连续前进）', code: 'SEEK +1S', group: '播放', default: 'ArrowRight' },
  { id: 'seek_back_5', label: '后退 5 秒', code: 'SEEK -5S', group: '播放', default: 'Alt+ArrowLeft' },
  { id: 'seek_forward_5', label: '前进 5 秒', code: 'SEEK +5S', group: '播放', default: 'Alt+ArrowRight' },
  { id: 'volume_down', label: '音量 -5%', code: 'VOL -', group: '播放', default: 'BracketLeft' },
  { id: 'volume_up', label: '音量 +5%', code: 'VOL +', group: '播放', default: 'BracketRight' },
  { id: 'mute_toggle', label: '静音 / 恢复音量', code: 'MUTE', group: '播放', default: 'KeyM' },
  { id: 'open_export', label: '打开视频导出', code: 'EXPORT', group: '播放', default: 'Ctrl+Shift+KeyE' },
  { id: 'save_archive', label: '保存工程存档', code: 'SAVE', group: '文件', default: 'Ctrl+KeyS' },
  { id: 'save_archive_as', label: '工程存档另存为…', code: 'SAVE AS', group: '文件', default: 'Ctrl+Shift+KeyS' },
  { id: 'import_audio', label: '导入音频…', code: 'IMPORT AUDIO', group: '文件', default: 'Ctrl+KeyO' },
  { id: 'import_midi', label: '导入 MIDI…', code: 'IMPORT MIDI', group: '文件', default: 'Ctrl+Shift+KeyM' },
  { id: 'snap', label: '吸附对齐', code: 'SNAP', group: '编辑', default: 'KeyG' },
  { id: 'timeline_align', label: '时间轴对齐参考', code: 'ALIGN', group: '动画', default: 'Ctrl+KeyK' },
  { id: 'anim_undo', label: '撤销动画编辑', code: 'UNDO', group: '动画', default: 'Ctrl+KeyZ' },
  { id: 'anim_redo', label: '重做动画编辑', code: 'REDO', group: '动画', default: 'Ctrl+Shift+KeyZ' },
  { id: 'edit_mode', label: '编辑 / 预览模式', code: 'EDIT', group: '编辑', default: 'KeyE' },
  { id: 'delete_module', label: '删除所选动作或模块', code: 'DELETE', group: '编辑', default: 'Delete' },
  { id: 'duplicate_module', label: '复制所选模块', code: 'DUPLICATE', group: '编辑', default: 'Ctrl+KeyD' },
  { id: 'layer_forward', label: '所选模块上移一层', code: 'LAYER +', group: '编辑', default: 'Ctrl+BracketRight' },
  { id: 'layer_backward', label: '所选模块下移一层', code: 'LAYER -', group: '编辑', default: 'Ctrl+BracketLeft' },
  { id: 'center_h', label: '模块水平居中', code: 'CENTER H', group: '编辑', default: 'Shift+KeyH' },
  { id: 'center_v', label: '模块垂直居中', code: 'CENTER V', group: '编辑', default: 'Shift+KeyV' },
  { id: 'nudge_left', label: '微调：向左 10px', code: 'NUDGE', group: '编辑', default: 'Shift+ArrowLeft' },
  { id: 'nudge_right', label: '微调：向右 10px', code: 'NUDGE', group: '编辑', default: 'Shift+ArrowRight' },
  { id: 'nudge_left_fine', label: '微调：向左 1px', code: 'NUDGE FINE', group: '编辑', default: 'Ctrl+ArrowLeft' },
  { id: 'nudge_right_fine', label: '微调：向右 1px', code: 'NUDGE FINE', group: '编辑', default: 'Ctrl+ArrowRight' },
  { id: 'nudge_up', label: '微调：向上', code: 'NUDGE', group: '编辑', default: 'ArrowUp' },
  { id: 'nudge_down', label: '微调：向下', code: 'NUDGE', group: '编辑', default: 'ArrowDown' },
  { id: 'focus', label: '专注预览模式', code: 'FOCUS', group: '窗口', default: 'KeyF' },
  { id: 'open_settings', label: '打开设置', code: 'SETTINGS', group: '窗口', default: 'Ctrl+Comma' },
  { id: 'ui_scale_up', label: '界面放大 5%', code: 'UI ZOOM +', group: '窗口', default: 'Ctrl+Equal' },
  { id: 'ui_scale_down', label: '界面缩小 5%', code: 'UI ZOOM -', group: '窗口', default: 'Ctrl+Minus' },
  { id: 'ui_scale_reset', label: '界面缩放复位 100%', code: 'UI ZOOM 100', group: '窗口', default: 'Ctrl+Digit0' },
  { id: 'open_shortcuts', label: '快捷键映射表', code: 'KEY MAP', group: '窗口', default: 'F1' },
  { id: 'open_help', label: '工作台指南', code: 'HELP', group: '窗口', default: 'F2' },
  { id: 'toggle_timeline', label: '显示 / 收起时间轴', code: 'TIMELINE', group: '窗口', default: 'KeyT' },
  { id: 'timeline_zoom_in', label: '放大时间轴', code: 'TL ZOOM +', group: '动画', default: 'Alt+Equal' },
  { id: 'timeline_zoom_out', label: '缩小时间轴', code: 'TL ZOOM -', group: '动画', default: 'Alt+Minus' },
  { id: 'fit_stage', label: '舞台画布适配窗口', code: 'FIT STAGE', group: '窗口', default: 'KeyW' },
  { id: 'toggle_keyframes', label: '显示关键帧管理总线', code: 'KEYFRAMES', group: '窗口', default: 'KeyK' },
  { id: 'add_action', label: '添加动画动作', code: 'ADD ACTION', group: '动画', default: 'KeyA' },
  { id: 'open_stage_window', label: '打开独立舞台窗口', code: 'STAGE', group: '窗口', default: 'F3' },
  { id: 'reset_panels', label: '恢复默认面板布局', code: 'RESET LAYOUT', group: '窗口', default: 'Ctrl+Shift+KeyR' },
];
const DEFAULT_KEYBINDS = Object.fromEntries(SHORTCUT_ACTIONS.map((action) => [action.id, action.default]));

/**
 * 固定快捷键：直接绑死在交互逻辑里，不参与重绑定。
 * 键位映射表把它们单独列出来，避免"代码里能用、表里查不到"。
 */
const FIXED_SHORTCUTS = [
  { keys: 'Esc', label: '关闭当前弹窗 / 退出专注预览 / 取消模块选择' },
  { keys: 'Ctrl + Y', label: '重做动画编辑（Ctrl + Shift + Z 之外的等价键）' },
  { keys: 'Ctrl + Shift + 滚轮', label: '界面缩放（时间轴面板内为时间轴缩放）；单独的 Ctrl + 滚轮不再触发缩放' },
  { keys: 'Delete / Num .', label: '关键帧编辑器内删除所选关键帧' },
  { keys: 'Esc / Tab', label: '快捷键录制时取消录制' },
  { keys: 'Ctrl + Shift + 左键', label: 'MIDI 轨道行内删除该轨道' },
  { keys: '↑ ↓ / Shift + 拖动', label: '模块拖动时按住 Shift 关闭吸附微调' },
];

function normalizeKeybinds(raw) {
  const kb = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return kb;
  for (const action of SHORTCUT_ACTIONS) {
    const binding = raw[action.id];
    if (typeof binding === 'string' && binding && !FORBIDDEN_BINDINGS.has(bindingParts(binding).at(-1))) {
      kb[action.id] = binding;
    }
  }
  // Arrow keys drove nudging before they became seek keys; keep old layouts
  // working by moving lateral nudges onto Shift + arrows.
  if (raw.nudge_left === 'ArrowLeft') kb.nudge_left = 'Shift+ArrowLeft';
  if (raw.nudge_right === 'ArrowRight') kb.nudge_right = 'Shift+ArrowRight';
  const seen = new Set();
  for (const action of SHORTCUT_ACTIONS) {
    const binding = kb[action.id];
    if (!binding) continue;
    if (!seen.has(binding)) { seen.add(binding); continue; }
    const fallback = DEFAULT_KEYBINDS[action.id];
    kb[action.id] = fallback && !seen.has(fallback) ? fallback : '';
    if (kb[action.id]) seen.add(kb[action.id]);
  }
  return kb;
}

const MODULE_OPTIONS = {
  levels: [
    { key: 'segments', label: 'LED 段数', type: 'select', default: '30', options: [['18', '18 段 · 粗颗粒'], ['30', '30 段 · 标准'], ['45', '45 段 · 精细']] },
    { key: 'peakHold', label: '峰值保持标记', type: 'toggle', default: true },
  ],
  loudness: [
    { key: 'target', label: '目标响度', type: 'select', default: '-14', options: [['-9', '-9 LUFS · 流媒体'], ['-14', '-14 LUFS · 标准'], ['-16', '-16 LUFS · 播客'], ['-23', '-23 LUFS · 广播']] },
    { key: 'history', label: '历史长度', type: 'range', min: 40, max: 180, step: 10, default: 180, unit: ' 帧' },
  ],
  dial: [
    { key: 'ballistics', label: '指针阻尼', type: 'select', default: 'medium', options: [['slow', '慢速 · 模拟'], ['medium', '中速 · 标准'], ['fast', '快速 · 峰值']] },
    { key: 'peakHold', label: '峰值记忆刻线', type: 'toggle', default: true },
  ],
  scope: [
    { key: 'channel', label: '显示声道', type: 'select', default: 'auto', options: [['auto', '自动 · 按标题推断'], ['BOTH', 'L + R 双通道'], ['L', '仅左声道 L'], ['R', '仅右声道 R']] },
    { key: 'lineWidth', label: '轨迹线宽', type: 'range', min: 0.5, max: 4, step: 0.1, default: 1.25, unit: ' px' },
    { key: 'persistence', label: '荧光余晖', type: 'range', min: 0, max: 100, step: 5, default: 45, unit: '%' },
    { key: 'grid', label: '显示时间网格', type: 'toggle', default: true },
  ],
  lissajous: [
    { key: 'trail', label: '拖尾长度', type: 'range', min: 0, max: 100, step: 5, default: 70, unit: '%' },
    { key: 'dotSize', label: '散点尺寸', type: 'range', min: 0.5, max: 3, step: 0.1, default: 1.2, unit: ' px' },
    { key: 'rings', label: '极坐标环', type: 'toggle', default: true },
  ],
  spectrum: [
    { key: 'bars', label: '频段数量', type: 'select', default: 'auto', options: [['auto', '自动 · 随宽度'], ['32', '32 Bands'], ['48', '48 Bands'], ['64', '64 Bands'], ['96', '96 Bands']] },
    { key: 'peakHold', label: '峰值保持线', type: 'toggle', default: true },
    { key: 'grid', label: '频率网格与刻度', type: 'toggle', default: true },
  ],
  phase: [
    { key: 'ballistics', label: '指针响应', type: 'select', default: 'medium', options: [['slow', '慢速'], ['medium', '标准'], ['fast', '快速']] },
    { key: 'showWidth', label: '显示相位宽度条', type: 'toggle', default: true },
  ],
  rhythm: [
    { key: 'showBands', label: '低 / 中 / 高能量', type: 'toggle', default: true },
    { key: 'pulseRings', label: '脉冲环数量', type: 'range', min: 0, max: 6, step: 1, default: 3 },
    { key: 'beatDots', label: '四拍指示点', type: 'toggle', default: true },
  ],
  dynamics: [
    { key: 'historyLength', label: 'RMS 历史长度', type: 'range', min: 40, max: 110, step: 10, default: 110, unit: ' 帧' },
    { key: 'showValues', label: '显示数值', type: 'toggle', default: true },
    { key: 'grid', label: '动态刻度线', type: 'toggle', default: true },
  ],
  spectrogram: [
    { key: 'palette', label: '色图', type: 'select', default: 'neon', options: [['neon', 'NEON · 主色'], ['heat', 'HEAT · 热力'], ['ice', 'ICE · 冷色']] },
    { key: 'gain', label: '能量增益', type: 'range', min: 50, max: 200, step: 10, default: 100, unit: '%' },
    { key: 'labels', label: '频率刻度', type: 'toggle', default: true },
  ],
  stereometer: [
    { key: 'trail', label: '余晖长度', type: 'range', min: 0, max: 100, step: 5, default: 80, unit: '%' },
    { key: 'dotSize', label: '散点尺寸', type: 'range', min: 0.5, max: 3, step: 0.1, default: 1.2, unit: ' px' },
    { key: 'rings', label: '同心环', type: 'toggle', default: true },
  ],
  waveform: [
    { key: 'style', label: '波形样式', type: 'select', default: 'bars', options: [['bars', 'BAR · 柱状'], ['line', 'LINE · 轮廓'], ['filled', 'FILL · 填充']] },
    { key: 'gain', label: '波幅', type: 'range', min: 50, max: 160, step: 10, default: 100, unit: '%' },
    { key: 'timeline', label: '显示时间刻度', type: 'toggle', default: true },
  ],
  pianoRoll: [
    { key: 'autoSpeed', label: '跟随 MIDI BPM', type: 'toggle', default: true },
    { key: 'syncAudioLength', label: '按音频长度校准', type: 'toggle', default: true },
    { key: 'barsVisible', label: '显示小节', type: 'select', default: '16', options: [['2', '2 小节'], ['4', '4 小节'], ['8', '8 小节'], ['16', '16 小节'], ['32', '32 小节']] },
    { key: 'window', label: '手动时间窗口', type: 'select', default: '10', options: [['4', '4 秒'], ['6', '6 秒'], ['10', '10 秒'], ['16', '16 秒'], ['20', '20 秒']] },
    { key: 'midiOffset', label: 'MIDI 偏移', type: 'range', min: -2000, max: 2000, step: 10, default: 0, unit: ' ms' },
    { key: 'midiZoom', label: 'MIDI 缩放', type: 'range', min: 50, max: 200, step: 5, default: 100, unit: '%' },
    { key: 'speed', label: '滚动速度', type: 'range', min: 25, max: 200, step: 5, default: 100, unit: '%' },
    { key: 'noteStyle', label: '音符样式', type: 'select', default: 'rect', options: [['rect', '长方形'], ['rounded', '圆角长方形']] },
    { key: 'allTrackColor', label: '统一轨道颜色', type: 'toggle', default: false },
    { key: 'globalTrackColor', label: '统一颜色', type: 'color', default: '#ffc46b' },
    { key: 'noteThickness', label: '音符厚度', type: 'range', min: 50, max: 200, step: 5, default: 100, unit: '%' },
    { key: 'centerY', label: '垂直中心', type: 'range', min: 0, max: 100, step: 5, default: 50, unit: '%' },
    { key: 'vibrato', label: 'Vibrato', type: 'range', min: 0, max: 100, step: 5, default: 0, unit: '%' },
    { key: 'trackDepth', label: '单轨道深度', type: 'range', min: 0, max: 500, step: 5, default: 275, unit: '' },
    { key: 'grid', label: '节拍网格', type: 'toggle', default: true },
    { key: 'labels', label: '音名标签', type: 'toggle', default: true },
    { key: 'showTitle', label: '显示标题', type: 'toggle', default: true },
    { key: 'title', label: '标题文字', type: 'text', default: '' },
    { key: 'titlePosition', label: '标题位置', type: 'select', default: 'topLeft', options: [['topLeft', '左上'], ['topCenter', '顶部居中'], ['topRight', '右上']] },
    { key: 'titleColor', label: '标题颜色', type: 'color', default: '#C7F8FF' },
    { key: 'titleSize', label: '标题字号', type: 'range', min: 12, max: 64, step: 1, default: 40, unit: 'px' },
    { key: 'titleFont', label: '标题字体', type: 'select', default: 'Bahnschrift', options: [['Bahnschrift', 'Bahnschrift'], ['Segoe UI', 'Segoe UI'], ['Microsoft YaHei UI', '微软雅黑'], ['Georgia', 'Georgia'], ['Cascadia Code', 'Cascadia Code']] },
    { key: 'titleAnimation', label: '标题动画', type: 'select', default: 'slide', options: [['none', '无'], ['slide', '滑入'], ['fade', '淡入']] },
    { key: 'showChords', label: '显示和弦', type: 'toggle', default: true },
    { key: 'chordColor', label: '和弦颜色', type: 'color', default: '#9DDBFF' },
  ],
  peakSlope: [
    { key: 'historyLength', label: '历史长度', type: 'range', min: 100, max: 340, step: 20, default: 340, unit: ' 帧' },
    { key: 'fill', label: '曲线下方填充', type: 'toggle', default: true },
    { key: 'beatTicks', label: '节拍垂直线', type: 'toggle', default: true },
  ],
  stereoField: [
    { key: 'density', label: '散点密度', type: 'range', min: 30, max: 100, step: 10, default: 100, unit: '%' },
    { key: 'histogram', label: '声像分布柱', type: 'toggle', default: true },
    { key: 'balanceLine', label: '声像平衡线', type: 'toggle', default: true },
  ],
  bandRings: [
    { key: 'bandStyle', label: '显示样式', type: 'select', default: 'rings', options: [['rings', '同心环'], ['bars', '三段柱']] },
    { key: 'bandGain', label: '响应增益', type: 'range', min: 50, max: 200, step: 5, default: 100, unit: '%' },
    { key: 'bandLabels', label: '显示频段标签', type: 'toggle', default: true },
  ],
  peakSpectrum: [
    { key: 'bars', label: '频谱柱数', type: 'select', default: 'auto', options: [['auto', '自动'], ['32', '32'], ['48', '48'], ['64', '64'], ['96', '96']] },
    { key: 'peakHold', label: '峰值保持', type: 'toggle', default: true },
    { key: 'tilt', label: '高频倾斜', type: 'range', min: 0, max: 100, step: 5, default: 35, unit: '%' },
    { key: 'lowColor', label: '低频颜色', type: 'color', default: SCHEME_COLORS[0] },
    { key: 'midColor', label: '中频颜色', type: 'color', default: SCHEME_COLORS[1] },
    { key: 'highColor', label: '高频颜色', type: 'color', default: SCHEME_COLORS[2] },
  ],
  proSpectrum: [
    { key: 'proBands', label: '频段数量', type: 'select', default: '32', options: [['16', '16'], ['24', '24'], ['32', '32'], ['48', '48'], ['64', '64'], ['96', '96']] },
    { key: 'proOctave', label: 'ANSI 倍频程', type: 'select', default: 'off', options: [['off', '关闭 · N 频段'], ['third', '1/3 倍频程'], ['sixth', '1/6 倍频程']] },
    { key: 'proScale', label: '频率刻度', type: 'select', default: 'log', options: [['log', 'Log 对数'], ['mel', 'Mel'], ['bark', 'Bark']] },
    { key: 'proStyle', label: '显示形态', type: 'select', default: 'bars', options: [['bars', '柱形 BARS'], ['led', 'LED 段'], ['lumi', 'Lumi 发光'], ['outline', '轮廓 OUTLINE']] },
    { key: 'proTilt', label: '高频倾斜', type: 'range', min: 0, max: 100, step: 5, default: 35, unit: '%' },
    { key: 'proSmooth', label: '响应平滑', type: 'range', min: 0, max: 100, step: 5, default: 45, unit: '%' },
    { key: 'proPeak', label: '峰值帽', type: 'toggle', default: true },
    { key: 'proGrid', label: '频率刻度线', type: 'toggle', default: true },
  ],
  radialSpectrum: [
    { key: 'radialBands', label: '频段数量', type: 'select', default: '64', options: [['32', '32'], ['48', '48'], ['64', '64'], ['96', '96'], ['128', '128']] },
    { key: 'radialStyle', label: '显示形态', type: 'select', default: 'bars', options: [['bars', '径向柱'], ['lumi', 'Lumi 发光'], ['ring', '环形波形']] },
    { key: 'radialInner', label: '内圈比例', type: 'range', min: 15, max: 70, step: 5, default: 36, unit: '%' },
    { key: 'radialStart', label: '起始角度', type: 'range', min: -180, max: 180, step: 15, default: -90, unit: '°' },
    { key: 'radialTilt', label: '高频倾斜', type: 'range', min: 0, max: 100, step: 5, default: 20, unit: '%' },
    { key: 'radialPeak', label: '峰值帽', type: 'toggle', default: true },
    { key: 'radialPulse', label: '低频脉冲环', type: 'toggle', default: true },
  ],
  midiOC: [
    { key: 'detect', label: '识别范围', type: 'range', min: 0.1, max: 10, step: 0.1, default: 1, unit: ' s' },
    { key: 'x', label: 'X 偏移', type: 'number', min: -960, max: 960, step: 1, default: 0 },
    { key: 'y', label: 'Y 偏移', type: 'number', min: -540, max: 540, step: 1, default: 0 },
    { key: 'showIncrease', label: '显示增加 (+)', type: 'toggle', default: true },
    { key: 'increaseColor', label: '增加颜色', type: 'color', default: SCHEME_COLORS[0] },
    { key: 'showDecrease', label: '显示减少 (−)', type: 'toggle', default: true },
    { key: 'decreaseColor', label: '减少颜色', type: 'color', default: SCHEME_COLORS[1] },
    { key: 'showHold', label: '显示保持', type: 'toggle', default: true },
    { key: 'holdColor', label: '保持颜色', type: 'color', default: SCHEME_COLORS[2] },
    { key: 'fadeIn', label: '淡入时间', type: 'range', min: 0, max: 2, step: 0.1, default: 0.3, unit: ' s' },
    { key: 'fadeOut', label: '淡出时间', type: 'range', min: 0, max: 2, step: 0.1, default: 0.5, unit: ' s' },
    { key: 'frame', label: '显示面板边框', type: 'toggle', default: false },
  ],
  flPlaylist: [
    { key: 'ruler', label: '小节刻度', type: 'toggle', default: true },
    { key: 'playhead', label: '播放头与当前小节', type: 'toggle', default: true },
    { key: 'intensity', label: '按音符密度着色', type: 'toggle', default: true },
    { key: 'rowHeight', label: '行高上限', type: 'range', min: 12, max: 44, step: 2, default: 28, unit: ' px' },
  ],
  harmony: [
    { key: 'track', label: '推算和弦的轨道', type: 'select', default: 'auto', options: [['auto', '自动 · 最具和声性']] },
    { key: 'followChart', label: '高亮跟随主题图表色', type: 'toggle', default: true },
    { key: 'highlight', label: '自定义高亮颜色', type: 'color', default: '#9DDBFF' },
    { key: 'key', label: '调性（留空用基础信息 / 自动）', type: 'text', default: '' },
    { key: 'division', label: '和弦细分', type: 'select', default: '2', options: [['1', '每拍 1 格'], ['2', '每拍 2 格'], ['4', '每拍 4 格']] },
    { key: 'showKeyboard', label: '键盘高亮', type: 'toggle', default: true },
    { key: 'showProgression', label: '和弦进行预览', type: 'toggle', default: true },
  ],
  drumStep: [
    { key: 'showVelocity', label: '按力度显示大小', type: 'toggle', default: false },
    { key: 'playhead', label: '小节播放头', type: 'toggle', default: true },
  ],
  beatPulse: [
    { key: 'pulseSensitivity', label: '节拍灵敏度', type: 'range', min: 50, max: 200, step: 5, default: 100, unit: '%' },
    { key: 'pulseRings', label: '脉冲环数量', type: 'range', min: 3, max: 10, step: 1, default: 6, unit: '' },
    { key: 'showBpm', label: '显示 BPM', type: 'toggle', default: true },
  ],
  circularScope: [
    { key: 'scopeSamples', label: '采样点数', type: 'select', default: '256', options: [['128', '128'], ['256', '256'], ['512', '512']] },
    { key: 'scopeWidth', label: '线宽', type: 'range', min: 1, max: 4, step: 0.5, default: 1.5, unit: 'px' },
    { key: 'scopeGlow', label: '辉光', type: 'toggle', default: true },
  ],
  chladni: [
    { key: 'chladniMode', label: '振动模态', type: 'select', default: '3,4', options: [['2,3', '2 × 3'], ['3,4', '3 × 4'], ['4,5', '4 × 5'], ['5,6', '5 × 6'], ['2,5', '2 × 5']] },
    { key: 'sandCount', label: '沙子数量', type: 'range', min: 1000, max: 12000, step: 500, default: 4500, unit: '' },
    { key: 'vibration', label: '振动幅度', type: 'range', min: 0, max: 100, step: 5, default: 45, unit: '%' },
    { key: 'sampling', label: '采样精度', type: 'range', min: 8, max: 32, step: 2, default: 16, unit: '' },
    { key: 'grainResponse', label: '沙粒响应', type: 'range', min: 10, max: 100, step: 5, default: 70, unit: '%' },
    { key: 'showField', label: '显示驻波场', type: 'toggle', default: true },
  ],
  basicInfo: [
    { key: 'primaryColor', label: '主字体颜色', type: 'color', default: '#101a3b' },
    { key: 'secondaryColor', label: '次字体颜色', type: 'color', default: '#6d6782' },
    { key: 'cardBg', label: '背景颜色', type: 'color', default: '#eeebf4' },
  ],
};
const MODIFIER_CODES = new Set(['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);
const FORBIDDEN_BINDINGS = new Set(['Tab', 'Escape']);

function ensureUiRoot() {
  if (document.getElementById('ui-root')) return document.getElementById('ui-root');
  const root = document.createElement('div');
  root.id = 'ui-root';
  const nodes = Array.from(document.body.children).filter((el) => el.tagName !== 'SCRIPT');
  for (const node of nodes) root.appendChild(node);
  document.body.appendChild(root);
  return root;
}

function clampByte(v) { return clamp(Math.round(Number(v) || 0), 0, 255); }

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-7) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

function bindingParts(binding) {
  return String(binding || '').split('+').filter(Boolean);
}

function bindingLabel(binding) {
  return bindingParts(binding).map((part) => {
    if (part === 'Ctrl') return 'Ctrl';
    if (part === 'Shift') return 'Shift';
    if (part === 'Alt') return 'Alt';
    if (part === 'Meta') return 'Meta';
    if (part === 'Space') return 'Space';
    if (part === 'Delete') return 'Delete';
    if (part === 'Backspace') return 'Backspace';
    if (part === 'Enter') return 'Enter';
    if (part === 'Home') return 'Home';
    if (part === 'End') return 'End';
    if (part === 'PageUp') return 'PgUp';
    if (part === 'PageDown') return 'PgDn';
    if (part === 'Insert') return 'Ins';
    if (part === 'ArrowLeft') return '←';
    if (part === 'ArrowRight') return '→';
    if (part === 'ArrowUp') return '↑';
    if (part === 'ArrowDown') return '↓';
    if (part === 'Comma') return ',';
    if (part === 'Period') return '.';
    if (part === 'Slash') return '/';
    if (part === 'Semicolon') return ';';
    if (part === 'Quote') return "'";
    if (part === 'BracketLeft') return '[';
    if (part === 'BracketRight') return ']';
    if (part === 'Backslash') return '\\';
    if (part === 'Minus') return '-';
    if (part === 'Equal') return '=';
    if (part === 'Backquote') return '`';
    if (part.startsWith('Key')) return part.slice(3);
    if (part.startsWith('Digit')) return part.slice(5);
    if (part.startsWith('Numpad')) return `Num ${part.slice(6)}`;
    return part;
  }).join(' + ');
}

function eventToBinding(e, ignoreShift = false) {
  if (!e || MODIFIER_CODES.has(e.code)) return '';
  if (FORBIDDEN_BINDINGS.has(e.code)) return '';
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey && !ignoreShift) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  parts.push(e.code);
  return parts.join('+');
}

function saveShortcutMatch(keybinds, binding) {
  return SHORTCUT_ACTIONS.find((action) => keybinds[action.id] === binding) || null;
}

class NeonScopeApp {
  constructor() {
    this.state = {
      modules: makeStudioLayout(),
      selectedId: null,
      settings: { ...DEFAULT_SETTINGS },
      midi: null,
      midiLayers: [],
      // 总线设置独立于舞台上的 MIDI 3D 模块：删掉卷帘模块后，轨道配色、
      // M/S、深度与统一颜色仍然保留并可继续配置。
      midiBus: {},
      preset: 'studio',
      info: { title: '', artist: '', composer: '', album: '', genre: '', bpm: '', trackNo: '', cover: '', show: false, timeSignature: '', key: '' },
      drumBoard: { tracks: [], initialized: false },
      animationCues: [],
      ffmpegAvailable: false,
      ffmpegCodecs: [],
      ffmpegEncoders: [],
      ffmpegHwVendors: [],
      ffmpegFreeBytes: -1,
      exporting: false,
    };
    this.exportSettings = { ...EXPORT_DEFAULTS };
    this.demoBuffer = null;
    this.demoPromise = null;
    this.demoToken = 0;
    this.demoBytes = null;
    this.audioAsset = null;
    this.loadToken = 0;
    this.bgImageUrl = null;
    this.bgImage = null;
    this._draggingFiles = 0;
    this._lastUi = 0;
    this._lastBgPreview = 0;
    this._lastSeekDraw = 0;
    this._frame = null;
    this._activeModal = null;
    this._modalStack = [];
    const params = new URLSearchParams(location.search);
    this._settingsTab = params.get('tab') || 'appearance';
    this._sessionBaseline = '';
    this._sessionBaselineTimer = 0;
    this._keyCapture = null;
    this._moduleMenuId = null;
    this._colorTarget = null;
    this._colorApply = null;
    this._picker = { h: 340, s: 0.75, v: 1, a: 1, hex: '#ff4f8b' };
    this.keybinds = { ...DEFAULT_KEYBINDS };
    this._captureKeyHandler = (e) => this._handleCaptureKey(e);
    this.panelState = {
      left: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
      stage: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
      right: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
    };
    this._panelZ = 66;
    this.subpanelState = {};
    this.timelineState = { floating: false, x: null, y: null, w: null, h: null, height: 220, labelWidth: 148, yScale: 1, align: true };
    this._started = false;
    this._isNative = !!window.chrome?.webview;
    this._standaloneSettings = new URLSearchParams(location.search).has('settings');
    this._forceRestore = (() => {
      try { return localStorage.getItem(FORCE_RESTORE_KEY) === '1'; } catch { return false; }
    })();
    this._autoSaveTimer = null;
    this._autoSaveDirty = false;
    this._autoSaveIdleCount = 0;
    this._autoSavePaused = false;
    this._autoSaveBusy = false;
    this._autoSaveSignature = '';
    this._pluginRuntimes = new Map();
    this._pluginSections = new Map();
    this._pluginSettingsPanels = new Map();
    this.audio = new AudioEngine();
    this.sfx = new Sfx();
    this._loadPersisted();
    this._cacheDom();
    this._setUiScale(this.state.settings.uiScale, { silent: true, noPersist: true });
    this._applySettingsToState();
    this._applySfxSettings();
    this.audio.setVolume(this.state.settings.volume / 100);
    this.audio.setSmoothing(this.state.settings.smoothing);
    this.audio.setFftSize(this.state.settings.fftSize);
    this.audio.onState = (s) => this._onAudioState(s);
    this._initVisualizer();
    this._bindUI();
    this._bindSfx();
    this._initPanels();
    this._initSubpanels();
    this._applyThemePalette({ silent: true, noPersist: true });
    this._applyUiTheme(this.state.settings.uiTheme, { silent: true, noPersist: true });
    this._applyUiMode(this.state.settings.uiMode, { silent: true, noPersist: true });
    this._applyUiFont(this.state.settings.uiFont, { silent: true, noPersist: true });
    this._syncSettingsUI();
    this._restoreBackgroundImage();
    this._renderLibrary();
    this._syncCanvasMeta();
    this._syncSelectionUI();
    this._refreshTrackUI();
    this._setupKeyboard();
    window.addEventListener('beforeunload', () => {
      if (this._skipUnloadSave) return;
      try { this._saveNow(); } catch { /* noop */ }
    });
    document.addEventListener('visibilitychange', () => {
      // The archive write is asynchronous, so a close that lands between two
      // interval ticks would lose the last edits. Flush as soon as the window
      // starts going away, then again on the next tick if it is still here.
      if (document.hidden && !this._skipUnloadSave) this._flushAutoSave().catch(() => {});
    });
    this._bindNativeBridge();
    this._notifyNativePaths();
    this._bindExternalSettingsSync();
    if (this._standaloneSettings) {
      this._enterSettingsStandalone();
    } else {
      this._initAlphaNotice();
      this._setupDragDrop();
      this._checkHealth();
      this.visualizer.start();
      this._updateStartOverlay('loading');
      this._boot();
      window.setTimeout(() => this._drawSeekWave(0), 150);
    }
  }

  

  

  

  

  /** 选背景图：原生宿主走系统对话框（隐藏的 file input 在 WebView2 设置窗口里可能不弹） */
  

  

  

  

  

  

  

  

  

  

  

  /** 切换界面语言，并把带 data-i18n 的静态节点刷一遍。 */
  

  

  

  

  

  

  

  

  

  

  /** 原生菜单栏 / 托盘菜单下发的通用命令。 */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /** 存档里不保存的主题 / 界面字段（只属于本机软件，不属于工程） */
  

  /** 导入旧存档时，主题相关字段用当前软件的设置覆盖（不随存档改变） */
  

  

  

  

  /** 选存档：原生宿主走系统对话框（隐藏的 file input 在 WebView2 设置窗口里点不出） */
  /** 宿主文件选择：选择框结果通过 local-files-picked 消息异步返回 */
  

  

  

  
  

  

  

  /**
   * 插件去重与修复。
   * 自动合并的范围只限「同源且同 ID」；其余情况只给建议，避免误合并。
   */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /** 插件通过 updateModule 改模块的外观与几何（只放行安全字段）。 */
  

  /** 渲染插件注入到属性检查器里的面板。 */
  

  /** 插件管理器的两个频道仓库，随更新通道切换。 */
  

  /** 程序本体是否自带插件管理器：自用/dev 构建自带，发布包靠安装管理器插件。 */
  

  

  /** 渲染插件注入到 设置 → 插件 页里的面板。 */
  

  

  

  

  

  /** 读取插件包里的 1:1 图标，转成 data URL 存进记录（上限 96KB）。 */
  

  
  

  

  

  

  

  // ── 整合包（.neonaddpk）──────────────────────────────────────────
  // 结构：info.json + addon_list.json + local_pack/<id>/…（本地插件源码）
  

  

  

  // ── 插件市场 ─────────────────────────────────────────────
  

  

  

  

  
  

  /** 安装入口的公共实现：给 UI 和插件管理器插件共用，返回安装后的记录。 */
  

  

  

  

  

  

  

  

  

  

  

  

  

  // ── 插件钩子总线（Fabric API 里 hook / event 那一层） ────────────────
  // 插件不再去改宿主代码，只能在宿主声明的命名钩子上挂载：
  //   hooks.on(name, fn, { priority })   事件，按优先级顺序调用
  //   hooks.wrap(name, fn, { priority }) 变换器，返回值链式传递（相当于受控的 mixin）
  

  

  

  

  

  

  

  

  /** API 模组（Addon Manager）自检：缺失时静默补装一次，失败不阻塞启动 */
  

  /**
   * 依赖排序 + 冲突检查（Fabric loader 那一层）。
   * 支持 depends / conflicts / loadAfter / loadBefore，版本用简单 semver 范围。
   */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /** Update key rows in place so the focused input (color picker / caret) survives. */
  

  

  

  

  

  

  

  

  /** 选封面：原生宿主走系统对话框（隐藏的 file input 在 WebView2 里点不出） */
  

  
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /**
   * 模块动作：只填了终值、没打关键帧时，自动补一对（模块当前值 → 填写的值），
   * 否则播放时是一步跳变而不是渐变。
   */
  

  /**
   * 舞台上拖动 / 旋转后，如果此刻选中的是「模块动作」，就把当前坐标与角度
   * 记成当前播放时间上的关键帧 —— 首帧、末帧都由你在舞台上摆出来，
   * 不用在编辑器里手输数值。
   */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /** True when the project differs from the state captured after boot. */
  

  

  

  

  

  

  

  

  

  

  

  

  /** 自动存档跟随「存档位置」设置；空值或相对路径时由服务端退回默认目录。 */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /**
   * 总线设置的读写入口。舞台上有 MIDI 3D 主模块时以模块参数为准，
   * 没有时退回工程级总线（state.midiBus），这样删掉卷帘模块后轨道配色、
   * M/S、深度与统一颜色都不会丢。
   */
  

  

  /** 写一个总线参数，同时同步到工程级总线，保证拆掉模块也不丢。 */
  

  /** 把舞台主模块上的总线参数镜像到工程级总线。 */
  

  /** 新建 MIDI 3D 模块时把工程级总线设置带过去。 */
  

  

  

  

  

  

  

  

  

  

  

  

  

  // ── Drum step board ───────────────────────────────────────────────────────

  

  

  

  

  /** Fill board rows from the MIDI bar under the playhead (sequencer "record"). */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  /** 高级设置分页：视频参数在第 1 页，音频参数在第 2 页。 */
  

  /** 纯音频导出：按当前采样率 / 位深 / 声道设置生成 WAV，不录视频。 */
  

  /** 仅音频（WAV/FLAC）统一走本机 FFmpeg：原始音频直接交过去，重采样与上混都在服务端做 */
  

  /** 纯音频 FLAC 导出：生成 WAV 后交给本机 FFmpeg 编码，需要原生宿主。 */
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  

  
}

function formatCueTime(seconds) {
  const t = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.round((t - Math.floor(t)) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function parseCueTime(value) {
  const m = String(value || '').match(/^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/);
  if (!m) return NaN;
  const frac = m[3] ? Number(`0.${m[3].padEnd(3, '0')}`) : 0;
  return Number(m[1]) * 60 + Number(m[2]) + frac;
}

function parseAnimationScript(text) {
  const cues = [];
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const match = line.match(/^(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\s+([a-zA-Z]+)\s*(.*)$/);
    if (!match) continue;
    const time = parseCueTime(match[1]);
    if (!Number.isFinite(time)) continue;
    const type = match[2].toLowerCase();
    const rest = match[3].trim();
    const firstToken = rest.split(/\s+/)[0] || '';
    const tokens = {};
    const tokenRe = /([a-zA-Z_]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g;
    let firstBare = '';
    let tm;
    while ((tm = tokenRe.exec(rest))) {
      const key = tm[1];
      const value = tm[2] ?? tm[3] ?? tm[4];
      if (value === undefined) { if (!firstBare) firstBare = key; continue; }
      tokens[key] = value;
    }
    const num = (key, fallback) => Number.isFinite(Number(tokens[key])) ? Number(tokens[key]) : fallback;
    const rawDuration = num('duration', num('hold', 1));
    const duration = Math.max(0, rawDuration);
    const base = { id: uid('cue'), time, duration, type, value: '', params: {} };
    if (type === 'effect') {
      base.type = 'effect';
      base.params.effect = tokens.effect || firstToken || 'blur';
      base.params.amount = num('amount', 35);
      base.duration = Math.max(0.1, base.duration);
      base.value = base.params.effect;
      if (base.params.effect === 'chroma-shake') {
        base.params.split = ['rg', 'rb', 'gb'].includes(tokens.split) ? tokens.split : 'rg';
        base.params.direction = clamp(num('direction', 0), -360, 360);
        base.params.jitter = clamp(num('jitter', 45), 0, 100);
        base.params.tear = clamp(num('tear', 25), 0, 100);
        base.params.noise = clamp(num('noise', 18), 0, 100);
        base.params.scan = clamp(num('scan', 30), 0, 100);
        base.params.border = clamp(num('border', 20), 0, 100);
        base.params.sensitivity = clamp(num('sensitivity', 100), 0, 300);
      }
    } else if (type === 'text' || type === 'subtitle') {
      base.type = type === 'subtitle' ? 'subtitle' : 'text';
      const rawText = tokens.text ?? tokens.value ?? rest.replace(/[a-zA-Z_]+=(?:"[^"]*"|'[^']*'|[^\s]+)/g, '').trim();
      base.params.text = String(rawText).replace(/\\n/g, '\n');
      base.params.x = num('x', 0);
      base.params.y = num('y', type === 'subtitle' ? 360 : 0);
      base.params.size = num('size', 26);
      base.params.fadeIn = Math.max(0, num('fadeIn', 0.35));
      base.params.fadeOut = Math.max(0, num('fadeOut', 0.35));
      base.params.coordMode = 'absolute';
      if (base.type === 'subtitle') {
        base.params.lineGap = Math.max(0, num('lineGap', 8));
        base.params.scaleX = clamp(num('scaleX', 100), 20, 400);
        base.params.scaleY = clamp(num('scaleY', 100), 20, 400);
        base.params.role = tokens.role || 'main';
      }
      base.duration = Math.max(0.1, base.duration);
      base.value = base.params.text || '';
    } else if (type === 'genre') {
      base.type = 'genre';
      base.params.name = tokens.name || tokens.genre || firstBare || 'Genre';
      base.value = base.params.name;
    } else if (type === 'intro') {
      base.type = 'intro';
      base.params.blur = num('blur', 35);
      base.duration = Math.max(0.1, base.duration);
      base.value = 'intro';
    } else if (type === 'mash') {
      base.type = 'mash';
      base.params.title = tokens.title || 'Title';
      base.params.author = tokens.author || 'Artist';
      base.params.origin = tokens.origin || 'Origin';
      base.params.x = num('x', 0);
      base.params.y = num('y', 0);
      base.params.sizeTitle = clamp(num('sizeTitle', 38), 6, 240);
      base.params.sizeAuthor = clamp(num('sizeAuthor', 15), 6, 240);
      base.params.sizeOrigin = clamp(num('sizeOrigin', 10), 6, 240);
      base.params.scaleX = clamp(num('scaleX', 100), 20, 400);
      base.params.scaleY = clamp(num('scaleY', 100), 20, 400);
      base.duration = Math.max(0.1, base.duration);
      base.value = base.params.title;
    } else if (type === 'color') {
      base.type = 'color';
      base.params.bg = tokens.bg || '#DCDCE8';
      base.params.primary = tokens.primary || '#0F1C4A';
      base.params.accent = tokens.accent || '#DE9FCA';
      base.params.ink = tokens.ink || '#0a0a0a';
      base.params.chartFollow = ['bg', 'primary', 'accent'].includes(tokens.chartFollow) ? tokens.chartFollow : 'custom';
      base.params.fadeIn = Math.max(0, num('fadeIn', 0.35));
      base.params.fadeOut = Math.max(0, num('fadeOut', 0.35));
      base.duration = Math.max(0, base.duration);
      base.value = base.params.accent;
    } else if (type === 'call' || type === 'batch') {
      base.type = 'batch';
      base.params.batch = tokens.batch || firstToken || 'batch-name';
      base.params.split = tokens.split === 'true';
      base.params.role = tokens.role || 'main';
      base.params.x = num('x', 0.5);
      base.params.y = num('y', 0.95);
      base.duration = Math.max(0.1, base.duration);
      base.value = base.params.batch;
    } else if (type === 'bpm') {
      base.type = 'bpm';
      base.params.bpm = num('bpm', Number(rest) || 120);
      base.duration = Math.max(0.1, num('duration', 0.35));
      base.value = String(base.params.bpm);
    } else if (type === 'modfx') {
      const target = tokens.target || firstBare || '';
      if (!target || target === 'none') continue;
      base.type = 'modfx';
      base.params.target = target;
      base.params.x = num('x', 0);
      base.params.y = num('y', 0);
      base.params.rotation = clamp(num('rotation', 0), -180, 180);
      base.params.opacity = clamp(num('opacity', 1), 0, 1);
      base.params.bgOpacity = clamp(num('bgOpacity', 1), 0, 1);
      base.params.chartOpacity = clamp(num('chartOpacity', 1), 0, 1);
      base.duration = Math.max(0, num('duration', 0));
      base.value = target;
    } else if (['flash', 'tint', 'fade'].includes(type)) {
      base.type = type;
      base.value = tokens.color || tokens.value || '';
    } else {
      continue;
    }
    cues.push(base);
  }
  return cues.sort((a, b) => a.time - b.time);
}

function serializeAnimationCues(cues) {
  return (cues || []).slice().sort((a, b) => a.time - b.time).map((cue) => {
    const t = formatCueTime(cue.time);
    const p = cue.params || {};
    if (cue.type === 'effect') {
      const effect = p.effect || 'blur';
      let line = `${t} effect ${effect} duration=${Number(cue.duration).toFixed(2)} amount=${p.amount ?? 35}`;
      if (effect === 'chroma-shake') {
        line += ` split=${p.split || 'rg'} direction=${p.direction ?? 0} jitter=${p.jitter ?? 45}`
          + ` tear=${p.tear ?? 25} noise=${p.noise ?? 18} scan=${p.scan ?? 30}`
          + ` border=${p.border ?? 20} sensitivity=${p.sensitivity ?? 100}`;
      }
      return line;
    }
    if (cue.type === 'text' || cue.type === 'subtitle') {
      const text = p.text ?? cue.value ?? 'Text overlay';
      if (cue.type === 'subtitle') {
        return `${t} subtitle text="${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}" duration=${Number(cue.duration).toFixed(2)} x=${p.x ?? 0} y=${p.y ?? 360} size=${p.size ?? 26} fadeIn=${Number(p.fadeIn ?? 0.35).toFixed(2)} fadeOut=${Number(p.fadeOut ?? 0.35).toFixed(2)} lineGap=${Number(p.lineGap ?? 8).toFixed(1)} scaleX=${Number(p.scaleX ?? 100).toFixed(1)} scaleY=${Number(p.scaleY ?? 100).toFixed(1)} role=${p.role || 'main'}`;
      }
      return `${t} text text="${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}" duration=${Number(cue.duration).toFixed(2)} x=${p.x ?? 0} y=${p.y ?? 0} size=${p.size ?? 26} fadeIn=${Number(p.fadeIn ?? 0.35).toFixed(2)} fadeOut=${Number(p.fadeOut ?? 0.35).toFixed(2)}`;
    }
    if (cue.type === 'genre') return `${t} genre name=${/^[^\s"']+$/.test(p.name || cue.value || 'Genre') ? (p.name || cue.value || 'Genre') : `"${String(p.name || cue.value || 'Genre').replace(/"/g, '\\"')}"`}`;
    if (cue.type === 'intro') return `${t} intro duration=${Number(cue.duration).toFixed(2)} blur=${p.blur ?? 0}`;
    if (cue.type === 'batch') {
      const split = p.split === true ? 'true' : 'false';
      const role = split === 'true' ? ` role=${p.role || 'main'}` : '';
      return `${t} call ${p.batch || cue.value || 'batch-name'} split=${split}${role} x=${p.x ?? 0.5} y=${p.y ?? 0.95}`;
    }
    if (cue.type === 'mash') {
      return `${t} mash title="${String(p.title || cue.value || 'Title').replace(/"/g, '\\"')}" author="${String(p.author || 'Artist').replace(/"/g, '\\"')}" origin="${String(p.origin || 'Origin').replace(/"/g, '\\"')}" hold=${Number(cue.duration).toFixed(2)} x=${p.x ?? 0} y=${p.y ?? 0} sizeTitle=${Number(p.sizeTitle ?? 38).toFixed(1)} sizeAuthor=${Number(p.sizeAuthor ?? 15).toFixed(1)} sizeOrigin=${Number(p.sizeOrigin ?? 10).toFixed(1)} scaleX=${Number(p.scaleX ?? 100).toFixed(1)} scaleY=${Number(p.scaleY ?? 100).toFixed(1)}`;
    }
    if (cue.type === 'color') {
      return `${t} color bg=${p.bg || '#DCDCE8'} primary=${p.primary || '#0F1C4A'} accent=${p.accent || '#DE9FCA'} ink=${p.ink || '#0a0a0a'} chartFollow=${p.chartFollow || 'custom'} duration=${Number(cue.duration).toFixed(2)} fadeIn=${Number(p.fadeIn || 0).toFixed(2)} fadeOut=${Number(p.fadeOut || 0).toFixed(2)}`;
    }
    if (cue.type === 'bpm') return `${t} bpm ${p.bpm ?? cue.value ?? 120}`;
    if (cue.type === 'modfx') {
      return `${t} modfx target=${p.target || 'none'} x=${p.x ?? 0} y=${p.y ?? 0} rotation=${p.rotation ?? 0} opacity=${p.opacity ?? 1} bgOpacity=${p.bgOpacity ?? 1} chartOpacity=${p.chartOpacity ?? 1} duration=${Number(cue.duration).toFixed(2)}`;
    }
    return `${t} ${cue.type}${cue.value ? ` text="${String(cue.value).replace(/"/g, '\\"')}"` : ''} duration=${Number(cue.duration).toFixed(2)}`;
  }).join('\n');
}

function bootStageMirror() {
  document.body.classList.add('stage-window');
  document.title = 'NEON//SCOPE — 独立舞台';
  const canvas = document.getElementById('stageMirrorCanvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  try {
    const channel = new BroadcastChannel('neon-scope-stage-v1');
    let drawing = false;
    channel.onmessage = async (event) => {
      const data = event.data;
      if (data?.type !== 'frame' || !data.blob || drawing) return;
      drawing = true;
      try {
        const bitmap = await createImageBitmap(data.blob);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
      } catch { /* ignore malformed frame */ }
      drawing = false;
    };
    channel.postMessage({ type: 'stage-ready' });
    const heartbeat = setInterval(() => channel.postMessage({ type: 'stage-heartbeat' }), 1000);
    window.addEventListener('beforeunload', () => {
      clearInterval(heartbeat);
      try { channel.postMessage({ type: 'stage-closed' }); channel.close(); } catch { /* noop */ }
    });
  } catch {
    ctx.fillStyle = '#f4e6ec';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('当前浏览器不支持独立舞台通道', canvas.width / 2, canvas.height / 2);
  }
}


// ── 模块化装配：js/app/*.js 中的领域 mixin 全部安装到 NeonScopeApp.prototype ──
//    app.js 只保留：导入与常量、NeonScopeApp 构造器、上下文装配、boot()。
const __APP_CTX = {
  STAGE_W, STAGE_H, MODULE_DEFS, MODULE_ORDER, DEFAULT_SETTINGS, EXPORT_QUALITIES, LAYOUT_PRESETS, makeStudioLayout, makeScopeLayout, makeMinimalLayout, createModule, uid, hexToRgb, rgbToHex, mixHex, resolveThemeColors, luminance, normalizeHexInput, clamp, formatTime, formatTC, isHexColor, hexAlpha, withAlpha, SCHEME_COLORS, roundRect, spacedText, fitCanvasText, rgba, lighten, darken, lerp, AUTOMATION_PROPERTIES, automationValueAt, formatShortTime, humanBytes, safeRead, safeStore, safeParse, debounce, APP_VERSION, APP_CHANNEL, APP_BUILD, APP_CHANNEL_KIND, APP_VERSION_TAG, APP_RELEASE_REPO, APP_ADDON_MANAGER_BUNDLED, clampModulePosition, moduleVisibleEnough, MAX_MODULE_W, MAX_MODULE_H, AudioEngine, createZip, readZip, putPendingArchive, takePendingArchive, clearLastAudio, clearPendingArchive, putAutosaveArchive, getAutosaveArchive, clearAutosaveArchive, parseMidi, resolveTimeSignature, formatTimeSignature, parseTimeSignature, parseKey, suggestDrumTracks, resolveMidiTrackIndex, midiTrackKey, drumStepRows, stepCountFor, emptyPattern, STEPS_PER_BEAT, DRUM_TRACK_LIMIT, GM_DRUMS, Visualizer, VideoExporter, downloadBlob, checkFfmpeg, sanitizeFilename, pickMime, pickDirectMime, convertTempEstimate, resampleBuffer, encodeWav, registerPluginDrawer, unregisterPluginDrawer, createMarketClient, collectMarketSources, collectAuthorSources, aggregateLocalMarket, compareVersion, Sfx, LANGUAGES, normalizeLanguage, setLanguage, getLanguage, t, applyStaticDom, $, $$, STORAGE_KEY, LAYOUT_SLOTS_KEY, HW_STATS_KEY, PLUGINS_KEY, PLUGIN_PREFIX, PLUGIN_SETTINGS_PREFIX, PLUGIN_DATA_PREFIX, PLUGIN_ASSET_PREFIX, PLUGIN_ALLOWED_PERMISSIONS, PLUGIN_ASSET_MAX_BYTES, PLUGIN_DATA_MAX_CHARS, SETTINGS_SYNC_KEY, CHANNEL_SWITCH_KEY, APP_CHANNELS, FORCE_RESTORE_KEY, NEW_PROJECT_KEY, BG_PREVIEW_KEY, BG_IMAGE_KEY, DEMO_META, DEMO_ASSET_VERSION, DEMO_VERSION_KEY, EXPORT_DEFAULTS, EXPORT_CONTAINER_CODECS, EXPORT_CONTAINER_AUDIO, EXPORT_CODEC_LABELS, EXPORT_SAMPLE_RATES, dataUrlToBytes, bytesToBase64, DEMO_MIDI_FILES, SHORTCUT_ACTIONS, DEFAULT_KEYBINDS, FIXED_SHORTCUTS, normalizeKeybinds, MODULE_OPTIONS, MODIFIER_CODES, FORBIDDEN_BINDINGS, ensureUiRoot, clampByte, rgbToHsv, hsvToRgb, bindingParts, bindingLabel, eventToBinding, saveShortcutMatch, formatCueTime, parseCueTime, parseAnimationScript, serializeAnimationCues, bootStageMirror, boot,
};
Object.assign(
  NeonScopeApp.prototype,
  lifecycleMixin(__APP_CTX),
  uiBindingsMixin(__APP_CTX),
  uiMiscMixin(__APP_CTX),
  updatesMixin(__APP_CTX),
  timelineMixin(__APP_CTX),
  archiveMixin(__APP_CTX),
  pluginsMixin(__APP_CTX),
  infoKeyframesMixin(__APP_CTX),
  actionBuilderMixin(__APP_CTX),
  panelsMixin(__APP_CTX),
  shortcutsMixin(__APP_CTX),
  playbackMixin(__APP_CTX),
  autosaveMixin(__APP_CTX),
  modulesMixin(__APP_CTX),
  themeColorMixin(__APP_CTX),
  settingsPowerMixin(__APP_CTX),
  exportUiMixin(__APP_CTX),
  appCoreMixin(__APP_CTX),
);

function boot() {
  try {
    if (new URLSearchParams(location.search).has('stage')) {
      bootStageMirror();
      return;
    }
    ensureUiRoot();
    window.neonScope = new NeonScopeApp();
  } catch (err) {
    console.error(err);
    const body = document.body;
    body.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;background:#08040d;color:#f6e3ea;font-family:Segoe UI,sans-serif;padding:32px;">
      <div style="max-width:560px;border:1px solid rgba(255,79,139,.35);border-radius:12px;padding:28px;background:rgba(20,12,25,.9);">
        <div style="font:10px monospace;letter-spacing:.18em;color:#ff4f8b;margin-bottom:10px;">NEON//SCOPE · BOOT FAILURE</div>
        <h1 style="font-size:22px;margin:0 0 12px;">无法启动可视化工作台</h1>
        <p style="font-size:13px;line-height:1.8;color:#a68d9a;">${String(err.message || err)}</p>
        <p style="font-size:12px;line-height:1.8;color:#7f6875;">建议使用最新版 Chrome / Edge，并确认通过本地服务器启动（双击“启动 NEON SCOPE.bat”）。</p>
      </div>
    </div>`;
  }
}

boot();
