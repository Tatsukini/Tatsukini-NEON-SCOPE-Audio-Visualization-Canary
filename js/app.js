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

  _initAlphaNotice() {
    if (!this.dom.alphaNotice) return;
    // 版本号只有 js/core.js 一处是真源，这里跟着它走，别再手写死。
    if (this.dom.alphaBuildText) this.dom.alphaBuildText.textContent = `ALPHA BUILD / ${APP_VERSION_TAG}`;
    this.dom.alphaNotice.classList.remove('hidden');
    document.body.classList.add('alpha-locked');
    const dismiss = () => {
      this.dom.alphaNotice.classList.add('hidden');
      document.body.classList.remove('alpha-locked');
      this.dom.alphaNoticeBtn?.blur();
    };
    this.dom.alphaNoticeBtn?.addEventListener('click', dismiss, { once: true });
  }

  _enterSettingsStandalone() {
    this.dom.alphaNotice?.classList.add('hidden');
    document.body.classList.remove('alpha-locked');
    document.body.classList.add('settings-standalone');
    document.title = 'NEON//SCOPE — 设置';
    this.dom.settingsModal.classList.remove('hidden');
    this.dom.settingsModal.style.zIndex = '1';
    this._activeModal = 'settings';
    this._modalStack = ['settings'];
    this._switchSettingsTab(this._settingsTab);
    this._syncSettingsUI();
    setTimeout(() => {
      this._loadBackgroundThumbnailForSettings();
      this.dom.colorModal.classList.add('hidden');
      this.dom.shortcutsModal.classList.add('hidden');
      this._activeModal = 'settings';
      this._modalStack = ['settings'];
      this._refreshBgPreview(true);
    }, 80);
    this._settingsPreviewTimer = setInterval(() => {
      if (!this.dom.settingsModal.classList.contains('hidden') && this._settingsTab === 'background') {
        this._refreshBgPreview(true);
      }
    }, 120);
  }

  _bindNativeBridge() {
    if (!this._isNative) return;
    window.chrome.webview.addEventListener('message', (event) => {
      let data = event.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (this._resolveNativeRequest(data)) return;
      if (data?.action === 'apply-settings' || data?.action === 'settings-updated') this._applyExternalSettings(data);
      else if (data?.action === 'background-image' && data.dataUrl) this._applyIncomingBackgroundImage(data.dataUrl, data.name);
    else if (data?.action === 'cover-image' && data.dataUrl) this._applyIncomingCoverImage(data.dataUrl, data.name);
    else if (data?.action === 'local-files-picked') {
      const pending = this._pendingHostPick?.get(data.requestId);
      if (pending) { this._pendingHostPick.delete(data.requestId); pending(Array.isArray(data.items) ? data.items : []); }
    }
    else if (data?.action === 'archive-import-path' && data.path) {
      fetch('/api/local-file?path=' + encodeURIComponent(data.path)).then((r) => r.ok ? r.arrayBuffer() : Promise.reject(new Error('读取存档失败 HTTP ' + r.status))).then((bytes) => {
        const file = new File([bytes], data.name || 'archive.neon');
        this._importArchive(file);
      }).catch((err) => this._toast('存档导入失败：' + err.message, 'error', 4800));
    }
      else if (data?.action === 'folder-chosen' && data.path) {
        const key = this._pathName(data.kind);
        this.state.settings[key] = data.path;
        if (this.dom.savePathInput) this.dom.savePathInput.value = this.state.settings.savePath || '';
        if (this.dom.exportPathInput) this.dom.exportPathInput.value = this.state.settings.exportPath || '';
        this._persist();
        this._toast(`${data.kind === 'save' ? '存档' : '导出'}路径已设置`, 'success');
      } else if (data?.action === 'archive-saved') {
        this._toast(`存档已保存 · ${data.path || ''}`, 'success', 4200);
      } else if (data?.action === 'archive-error') {
        this._toast(`存档保存失败：${data.message || '未知错误'}`, 'error', 5000);
      } else if (data?.action === 'archive-import' && data.archive) {
        this._applyArchive(data.archive);
      } else if (data?.action === 'save-archive-request') {
        this._saveArchive();
      } else if (data?.action === 'archive-restore-request') {
        this._skipUnloadSave = true;
        location.reload();
      } else if (data?.action === 'new-archive-request') {
        this._newArchiveFlow();
      } else if (data?.action === 'app-command' && data.command) {
        this._runAppCommand(String(data.command));
      } else if (data?.action === 'plugins-changed') {
        if (this._standaloneSettings) {
          this._renderPluginManager();
          this._renderLibrary();
          if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = '插件列表已同步';
        } else {
          this._reloadPluginsFromStorage().catch((err) => {
            console.error('[NEON//SCOPE] Plugin reload failed:', err);
            this._toast(`插件重载失败：${err.message}`, 'error', 4200);
          });
        }
      } else if (data?.action === 'plugin-update-apply') {
        this._applyPluginUpdates(data.ids).catch((err) => {
          console.error('[NEON//SCOPE] Plugin update failed:', err);
          this._toast(`插件更新失败：${err.message}`, 'error', 4200);
        });
      } else if (data?.action === 'plugin-update-cancel') {
        if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = '已取消插件更新';
      } else if (data?.action === 'plugin-settings-changed') {
        if (this._standaloneSettings) {
          this._renderPluginManager();
        } else {
          this._dispatchPluginSettings(data.id, String(data.key || ''));
        }
      } else if (data?.action === 'app-update-progress') {
        this._onAppUpdateProgress(data);
      } else if (data?.action === 'app-update-downloaded') {
        this._onAppUpdateDownloaded(data).catch(() => {});
      } else if (data?.action === 'app-update-error') {
        this._onAppUpdateError(data);
      } else if (data?.action === 'flush-autosave') {
        // The host tears the WebView down as soon as this returns, so the
        // save must complete before answering. ok:false 会让宿主中断退出。
        this._flushExitAutosave()
          .then((ok) => window.chrome.webview.postMessage({
            action: 'autosave-flushed',
            ok: ok !== false,
            message: ok === false ? (this._lastAutoSaveError || '自动存档未写成（原因未知）') : '',
          }))
          .catch((err) => window.chrome.webview.postMessage({
            action: 'autosave-flushed',
            ok: false,
            message: String(err?.message || err || ''),
          }));
      }
    });
  }

  _applyIncomingBackgroundImage(dataUrl, name = 'background') {
    const img = new Image();
    img.onload = () => {
      this.bgImage = img;
      this.visualizer.setBackgroundImage(img, { name });
      this.state.settings.bgMode = 'image';
      this.visualizer.applyBackgroundSettings();
      this._syncBgModeUI();
      this._refreshBgPreview(true);
      this._storeBackgroundImage(img);
      this._storeBackgroundThumbnail(img);
      this._persist();
      // 设置窗口里收到图片后，同步给主窗口
      if (this._standaloneSettings && this._isNative) {
        try { window.chrome.webview.postMessage({ action: 'background-image', dataUrl, name }); } catch { /* noop */ }
      }
    };
    img.src = dataUrl;
  }

  /** 选背景图：原生宿主走系统对话框（隐藏的 file input 在 WebView2 设置窗口里可能不弹） */
  _pickBackgroundImage() {
    if (this._isNative && window.chrome?.webview) {
      try { window.chrome.webview.postMessage({ action: 'choose-image' }); return; } catch { /* 回退 */ }
    }
    this.dom.bgFile?.click();
  }

  _storeBackgroundImage(img) {
    try {
      const max = 1920;
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.min(1, max / Math.max(iw, ih));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(iw * scale));
      canvas.height = Math.max(2, Math.round(ih * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      safeStore(BG_IMAGE_KEY, canvas.toDataURL('image/jpeg', 0.86));
    } catch { /* optional */ }
  }

  _restoreBackgroundImage() {
    if (this.bgImage) return;
    if (!this.state.settings.restoreAutosave && !this._forceRestore && !this._standaloneSettings) {
      if (this.state.settings.bgMode === 'image') {
        this.state.settings.bgMode = 'plasma';
        this._syncBgModeUI();
      }
      return;
    }
    const raw = safeRead(BG_IMAGE_KEY);
    if (!raw) {
      if (this.state.settings.bgMode === 'image') {
        this.state.settings.bgMode = 'plasma';
        this._syncBgModeUI();
      }
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (this.bgImage) return;
      this.bgImage = img;
      this.visualizer.setBackgroundImage(img, { name: 'restored-background', restored: true });
      if (this.state.settings.bgMode === 'image') this.visualizer.applyBackgroundSettings();
      this._syncBgModeUI();
      this._refreshBgPreview(true);
    };
    img.onerror = () => {
      if (this.state.settings.bgMode === 'image') {
        this.state.settings.bgMode = 'plasma';
        this._syncBgModeUI();
      }
    };
    img.src = raw;
  }

  _storeBackgroundThumbnail(img) {
    try {
      const max = 720;
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.min(1, max / Math.max(iw, ih));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(iw * scale));
      canvas.height = Math.max(2, Math.round(ih * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      safeStore(BG_PREVIEW_KEY, canvas.toDataURL('image/jpeg', 0.78));
    } catch { /* optional */ }
  }

  _loadBackgroundThumbnailForSettings() {
    if (this.bgImage) return;
    const raw = safeRead(BG_PREVIEW_KEY);
    if (!raw) return;
    const img = new Image();
    img.onload = () => {
      if (this.bgImage) return;
      this.bgImage = img;
      this.visualizer.setBackgroundImage(img, { name: 'background-preview', thumbnail: true });
      if (this.state.settings.bgMode === 'image') this.visualizer.applyBackgroundSettings();
      this._refreshBgPreview(true);
    };
    img.src = raw;
  }

  _bindExternalSettingsSync() {
    window.addEventListener('storage', (event) => {
      if (!event.key || !event.key.startsWith(PLUGIN_SETTINGS_PREFIX) || !event.newValue) return;
      const id = event.key.slice(PLUGIN_SETTINGS_PREFIX.length);
      if (this._standaloneSettings) this._renderPluginManager();
      else this._dispatchPluginSettings(id);
    });
    if (this._standaloneSettings) return;
    window.addEventListener('storage', (event) => {
      if ((event.key !== STORAGE_KEY && event.key !== SETTINGS_SYNC_KEY) || !event.newValue) return;
      try {
        const data = JSON.parse(event.newValue);
        if (data?.settings) this._applyExternalSettings(data);
      } catch {
        // Ignore partial writes from older builds.
      }
    });
  }

  _applyExternalSettings(data) {
    if (!data || typeof data !== 'object') return;
    if (data.settings && typeof data.settings === 'object') {
      const s = { ...DEFAULT_SETTINGS };
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (!(key in data.settings)) continue;
        const value = data.settings[key];
        if (typeof DEFAULT_SETTINGS[key] === 'boolean') s[key] = !!value;
        else if (typeof DEFAULT_SETTINGS[key] === 'number') s[key] = Number.isFinite(Number(value)) ? Number(value) : DEFAULT_SETTINGS[key];
        else s[key] = value;
      }
      if (!isHexColor(s.accent)) s.accent = DEFAULT_SETTINGS.accent;
      for (const key of ['themeBg', 'themeWindow', 'themeText', 'themeChart']) {
        if (!isHexColor(s[key])) s[key] = DEFAULT_SETTINGS[key];
      }
      if (!['custom', 'bg', 'primary', 'accent'].includes(s.themeChartFollow)) s.themeChartFollow = 'custom';
      if (!isHexColor(s.bgColor)) s.bgColor = DEFAULT_SETTINGS.bgColor;
      if (!['plasma', 'image', 'color'].includes(s.bgMode)) s.bgMode = 'plasma';
      if (!['gpu', 'cpu'].includes(s.rendererMode)) s.rendererMode = 'gpu';
      s.accentAlpha = clamp(Number(s.accentAlpha), 0, 1);
      s.bgColorAlpha = clamp(Number(s.bgColorAlpha), 0, 1);
      if (!['static', 'kenburns', 'drift', 'breathe', 'sway', 'beat'].includes(s.bgMotion)) s.bgMotion = 'kenburns';
      if (!['auto', 'left', 'right', 'up', 'down'].includes(s.bgMotionDirection)) s.bgMotionDirection = 'auto';
      s.uiTheme = ['catbot', 'aura', 'paper'].includes(s.uiTheme) ? 'paper' : 'default';
      if (!['auto', 'dark', 'light'].includes(s.uiMode)) s.uiMode = 'auto';
      if (!['default', 'Bahnschrift', 'Segoe UI', 'Microsoft YaHei UI', 'Georgia', 'Arial', 'Times New Roman', 'Cascadia Code', 'Consolas'].includes(s.uiFont)) s.uiFont = 'default';
      s.bgMotionAmount = clamp(s.bgMotionAmount, 0, 100);
      s.bgMotionSpeed = clamp(s.bgMotionSpeed, 0, 200);
      s.exportFadeIn = clamp(s.exportFadeIn, 0, 3);
      s.exportFadeOut = clamp(s.exportFadeOut, 0, 3);
      s.exportPulse = clamp(s.exportPulse, 0, 100);
      s.uiScale = clamp(Number(s.uiScale) || 100, 70, 150);
      s.previewFps = [0, 10, 15, 20, 24, 30, 45, 60, 90, 120, 144, 165, 240].includes(Number(s.previewFps)) ? Number(s.previewFps) : 60;
      s.previewVsync = s.previewVsync !== false;
      s.volume = clamp(s.volume, 0, 100);
      s.glow = clamp(s.glow, 0, 100);
      s.bgDim = clamp(s.bgDim, 0, 90);
      s.bgBlur = clamp(s.bgBlur, 0, 30);
      s.bgEnergy = clamp(s.bgEnergy, 0, 150);
      s.sensitivity = clamp(s.sensitivity, 40, 200);
      s.smoothing = clamp(s.smoothing, 0, 96);
      s.fftSize = [1024, 2048, 4096, 8192, 16384].includes(Number(s.fftSize)) ? Number(s.fftSize) : 8192;
      s.hardwareAuto = s.hardwareAuto !== false;
      s.cpuBudget = clamp(Number(s.cpuBudget) || 100, 25, 100);
      s.gpuBudget = clamp(Number(s.gpuBudget) || 100, 25, 100);
      s.memBudget = clamp(Number(s.memBudget) || 80, 25, 100);
      s.vramBudget = clamp(Number(s.vramBudget) || 80, 25, 100);
      s.computeArchitecture = ['deferred', 'quality', 'main'].includes(s.computeArchitecture) ? s.computeArchitecture : 'deferred';
      s.renderArchitecture = ['adaptive', 'performance', 'direct'].includes(s.renderArchitecture) ? s.renderArchitecture : 'adaptive';
      s.autoSaveInterval = clamp(Number(s.autoSaveInterval) || 360, 10, 86400);
      s.restoreAutosave = s.restoreAutosave === true;
      s.autoUpdate = s.autoUpdate === true;
      s.updateChannel = s.updateChannel === 'stable' ? 'stable' : 'canary';
      s.sfx = s.sfx !== false;
      s.sfxVolume = clamp(Number.isFinite(Number(s.sfxVolume)) ? Number(s.sfxVolume) : 55, 0, 100);
      this.state.settings = s;
      this._applySettingsToState();
      this._applySfxSettings();
      this.audio.setVolume(s.volume / 100);
      this.audio.setSmoothing(s.smoothing);
      this.audio.setSensitivity(s.sensitivity);
      this.audio.setLoop(s.loop);
      this._setUiScale(s.uiScale, { silent: true, noPersist: true });
      this._applyThemePalette({ silent: true, noPersist: true });
      this._applyUiTheme(s.uiTheme, { silent: true, noPersist: true });
      this._applyUiMode(s.uiMode, { silent: true, noPersist: true });
      this._applyUiFont(s.uiFont, { silent: true, noPersist: true });
      this.visualizer.applyBackgroundSettings();
      this._syncSettingsUI();
      this._syncWatermark();
      this._syncCanvasMeta();
      this._renderLibrary();
      this._syncExportUI();
      this._persist();
      this._scheduleAutoSave();
    }
    if (data.layoutPreset && LAYOUT_PRESETS[data.layoutPreset]) {
      this._applyPreset(data.layoutPreset, true);
    }
    if (data.keybinds && typeof data.keybinds === 'object') {
      this.keybinds = normalizeKeybinds(data.keybinds);
      this._refreshKeybindLabels?.();
      this._renderShortcutList?.();
    }
  }

  _cacheDom() {
    this.dom = {
      playBtn: $('#playBtn'), stopBtn: $('#stopBtn'), seek: $('#seek'), seekWave: $('#seekWave'),
      curTime: $('#curTime'), durTime: $('#durTime'), loopBtn: $('#loopBtn'), volume: $('#volume'),
      snapBtn: $('#snapBtn'), editBtn: $('#editBtn'), exportBtn: $('#exportBtn'), helpBtn: $('#helpBtn'),
      stage: $('#stage'), stageCanvas: $('#stageCanvas'), stageOverlay: $('#stageOverlay'),
      guideV: $('#guideV'), guideH: $('#guideH'), stageViewport: $('#stageViewport'),
      stageDims: $('#stageDims'), stageMode: $('#stageMode'), snapMeta: $('#snapMeta'),
      moduleMeta: $('#moduleMeta'), chipText: $('#chipText'), stageWatermark: $('#stageWatermark'),
      watermarkTime: $('#watermarkTime'), startOverlay: $('#startOverlay'), startPlayBtn: $('#startPlayBtn'),
      exportVeil: $('#exportVeil'), exportVeilTime: $('#exportVeilTime'),
      moduleLibrary: $('#moduleLibrary'), moduleCount: $('#moduleCount'),
      trackName: $('#trackName'), trackMeta: $('#trackMeta'), trackBadge: $('#trackBadge'),
      trackCard: $('#trackCard'), audioFile: $('#audioFile'), midiFile: $('#midiFile'), bgFile: $('#bgFile'),
      importAudioBtn: $('#importAudioBtn'), importMidiBtn: $('#importMidiBtn'), demoBtn: $('#demoBtn'),
      dropzone: $('#dropzone'), dragVeil: $('#dragVeil'),
      engineDot: $('#engineDot'), engineStatus: $('#engineStatus'), fpsRead: $('#fpsRead'),
      footerAccentDot: $('#footerAccentDot'), footerAccentHex: $('#footerAccentHex'),
      footerEngine: $('#footerEngine'), footerTrack: $('#footerTrack'), footerRate: $('#footerRate'),
      footerFfmpeg: $('#footerFfmpeg'),
      panelModules: $('#panelModules'),
      panelMenuBtn: $('#panelMenuBtn'), panelMenu: $('#panelMenu'), panelMenuList: $('#panelMenuList'),
      subpanelMenuList: $('#subpanelMenuList'), subpanelLayer: $('#subpanelLayer'),
      panelMenuSettingsBtn: $('#panelMenuSettingsBtn'),
      resetPanelsBtn: $('#resetPanelsBtn'), stageDockPlaceholder: $('#stageDockPlaceholder'),
      restoreStageBtn: $('#restoreStageBtn'),
      shortcutsBtn: $('#shortcutsBtn'), settingsFab: $('#settingsFab'),
      settingsModal: $('#settingsModal'), settingsWindow: $('#settingsWindow'),
      openShortcutsBtn: $('#openShortcutsBtn'), openShortcutsBtn2: $('#openShortcutsBtn2'),
      shortcutsModal: $('#shortcutsModal'), shortcutSearch: $('#shortcutSearch'),
      shortcutCount: $('#shortcutCount'), shortcutList: $('#shortcutList'), resetShortcutsBtn: $('#resetShortcutsBtn'),
      colorModal: $('#colorModal'), colorFieldWrap: $('#colorFieldWrap'), colorField: $('#colorField'),
      colorFieldCursor: $('#colorFieldCursor'), colorPreview: $('#colorPreview'), colorHexLabel: $('#colorHexLabel'),
      colorRgbaLabel: $('#colorRgbaLabel'), hueSlider: $('#hueSlider'), hueOut: $('#hueOut'),
      alphaSlider: $('#alphaSlider'), alphaOut: $('#alphaOut'), colorR: $('#colorR'), colorG: $('#colorG'),
      colorB: $('#colorB'), colorA: $('#colorA'), colorApplyBtn: $('#colorApplyBtn'),
      moduleMenu: $('#moduleMenu'),
      accentPickBtn: $('#accentPickBtn'), accentSwatch: $('#accentSwatch'), accentValue: $('#accentValue'),
      themeBg: $('#themeBg'), themeWindow: $('#themeWindow'), themeText: $('#themeText'), themeChart: $('#themeChart'),
      themeChartFollow: $('#themeChartFollow'),
      glow: $('#glow'), glowOut: $('#glowOut'),
      bgMode: $('#bgMode'), bgPreviewCanvas: $('#bgPreviewCanvas'),
      bgPreviewLabel: $('#bgPreviewLabel'), bgUploadBtn: $('#bgUploadBtn'), bgImageControls: $('#bgImageControls'),
      bgColorControls: $('#bgColorControls'), bgColorPickBtn: $('#bgColorPickBtn'), bgColorSwatch: $('#bgColorSwatch'),
      bgColorValue: $('#bgColorValue'),
      bgDim: $('#bgDim'), dimOut: $('#dimOut'), bgBlur: $('#bgBlur'), blurOut: $('#blurOut'),
      bgContain: $('#bgContain'), removeBgBtn: $('#removeBgBtn'), bgEnergy: $('#bgEnergy'), bgEnergyOut: $('#bgEnergyOut'),
      rendererMode: $('#rendererMode'), sensitivity: $('#sensitivity'), sensitivityOut: $('#sensitivityOut'),
      smoothing: $('#smoothing'), smoothingOut: $('#smoothingOut'), fftSize: $('#fftSize'), watermarkToggle: $('#watermarkToggle'),
      hardwareAuto: $('#hardwareAuto'), hardwareInfo: $('#hardwareInfo'), computeArchitecture: $('#computeArchitecture'), renderArchitecture: $('#renderArchitecture'),
      hwFpsValue: $('#hwFpsValue'), hwFrameValue: $('#hwFrameValue'),
      hwHeapValue: $('#hwHeapValue'), hwResValue: $('#hwResValue'), hwCpuValue: $('#hwCpuValue'), hwGpuValue: $('#hwGpuValue'),
      hwVramValue: $('#hwVramValue'), hwFpsChart: $('#hwFpsChart'), hwFrameChart: $('#hwFrameChart'),
      hwHeapChart: $('#hwHeapChart'), hwResChart: $('#hwResChart'), hwCpuChart: $('#hwCpuChart'),
      hwGpuChart: $('#hwGpuChart'), hwVramChart: $('#hwVramChart'),
      cpuBudget: $('#cpuBudget'), cpuBudgetOut: $('#cpuBudgetOut'), gpuBudget: $('#gpuBudget'), gpuBudgetOut: $('#gpuBudgetOut'),
      memBudget: $('#memBudget'), memBudgetOut: $('#memBudgetOut'), vramBudget: $('#vramBudget'), vramBudgetOut: $('#vramBudgetOut'),
      hardwareOptimizeBtn: $('#hardwareOptimizeBtn'), hardwareResetBtn: $('#hardwareResetBtn'),
      scanlineToggle: $('#scanlineToggle'), resetLayoutBtn: $('#resetLayoutBtn'),
      uiScale: $('#uiScale'), uiScaleOut: $('#uiScaleOut'), footerUiScale: $('#footerUiScale'), settingsZoom: $('#settingsZoom'), uiFont: $('#uiFont'), uiFontReset: $('#uiFontReset'),
      bgMotion: $('#bgMotion'), bgMotionAmount: $('#bgMotionAmount'), bgMotionAmountOut: $('#bgMotionAmountOut'),
      bgMotionSpeed: $('#bgMotionSpeed'), bgMotionSpeedOut: $('#bgMotionSpeedOut'), bgMotionDirection: $('#bgMotionDirection'),
      previewFps: $('#previewFps'), previewVsync: $('#previewVsync'), profilerToggle: $('#profilerToggle'),
      languageSelect: $('#languageSelect'),
      exportFadeIn: $('#exportFadeIn'), exportFadeInOut: $('#exportFadeInOut'),
      exportFadeOut: $('#exportFadeOut'), exportFadeOutOut: $('#exportFadeOutOut'),
      exportPulse: $('#exportPulse'), exportPulseOut: $('#exportPulseOut'),
      inspectorEmpty: $('#inspectorEmpty'), inspectorModule: $('#inspectorModule'), selectionBadge: $('#selectionBadge'),
      selectedSwatch: $('#selectedSwatch'), selectedName: $('#selectedName'), selectedType: $('#selectedType'),
      deleteModuleBtn: $('#deleteModuleBtn'), propX: $('#propX'), propY: $('#propY'), propW: $('#propW'), propH: $('#propH'),
      centerHBtn: $('#centerHBtn'), centerVBtn: $('#centerVBtn'), matchBtn: $('#matchBtn'),
      moduleOptions: $('#moduleOptions'), moduleOptionsType: $('#moduleOptionsType'),
      moduleOptionsHelp: $('#moduleOptionsHelp'), resetModuleOptionsBtn: $('#resetModuleOptionsBtn'),
      infoTitle: $('#infoTitle'), infoArtist: $('#infoArtist'), infoComposer: $('#infoComposer'),
      infoAlbum: $('#infoAlbum'), infoGenre: $('#infoGenre'), infoBpm: $('#infoBpm'), infoTrackNo: $('#infoTrackNo'),
      infoTimeSig: $('#infoTimeSig'), infoKey: $('#infoKey'),
      infoCoverBtn: $('#infoCoverBtn'),
      infoCoverFile: $('#infoCoverFile'), infoCoverPreview: $('#infoCoverPreview'), infoOverlay: $('#infoOverlay'),
      animOpenBuilder: $('#animOpenBuilder'), animCueList: $('#animCueList'), animClearBtn: $('#animClearBtn'),
      actionBuilderModal: $('#actionBuilderModal'), actionBuilderTitle: $('#actionBuilderTitle'), actionBuilderType: $('#actionBuilderType'),
      actionBuilderTime: $('#actionBuilderTime'), actionBuilderFields: $('#actionBuilderFields'),
      actionBuilderPreview: $('#actionBuilderPreview'), actionBuilderInsert: $('#actionBuilderInsert'),
      animScript: $('#animScript'), animScriptApply: $('#animScriptApply'), animScriptExport: $('#animScriptExport'),
      animScriptImport: $('#animScriptImport'), animScriptFile: $('#animScriptFile'),
      archiveSaveBtn: $('#archiveSaveBtn'), archiveExportBtn: $('#archiveExportBtn'), archiveImportBtn: $('#archiveImportBtn'),
      layoutSlotSelect: $('#layoutSlotSelect'), layoutSaveBtn: $('#layoutSaveBtn'), layoutLoadBtn: $('#layoutLoadBtn'),
      layoutExportBtn: $('#layoutExportBtn'), layoutImportBtn: $('#layoutImportBtn'), layoutFile: $('#layoutFile'),
      layoutSlotInfo: $('#layoutSlotInfo'),
      pluginSourceInput: $('#pluginSourceInput'), pluginInstallGithub: $('#pluginInstallGithub'), pluginInstallPnpm: $('#pluginInstallPnpm'),
      pluginCheckUpdates: $('#pluginCheckUpdates'),
      pluginImportLocal: $('#pluginImportLocal'), pluginFolder: $('#pluginFolder'),
      pluginReloadAll: $('#pluginReloadAll'), pluginStatus: $('#pluginStatus'), pluginList: $('#pluginList'),
      archiveFile: $('#archiveFile'), fileAnimExportBtn: $('#fileAnimExportBtn'), fileAnimImportBtn: $('#fileAnimImportBtn'),
      savePathInput: $('#savePathInput'), exportPathInput: $('#exportPathInput'),
      savePathBrowse: $('#savePathBrowse'), exportPathBrowse: $('#exportPathBrowse'),
      savePathView: $('#savePathView'), exportPathView: $('#exportPathView'),
      timelinePanel: $('#timelinePanel'), timelineToggle: $('#timelineToggle'), timelineLabels: $('#timelineLabels'),
      timelineRuler: $('#timelineRuler'), timelineLanes: $('#timelineLanes'), timelinePlayhead: $('#timelinePlayhead'),
      timelineContent: $('#timelineContent'), timelineScroll: $('#timelineScroll'), timelineZoomLabel: $('#timelineZoomLabel'),
      timelineTime: $('#timelineTime'), timelineAddCue: $('#timelineAddCue'),
      timelineZoomOut: $('#timelineZoomOut'), timelineZoomIn: $('#timelineZoomIn'),
      timelineFloatBtn: $('#timelineFloatBtn'), timelineSplitter: $('#timelineSplitter'), timelineResizer: $('#timelineResizer'),
      stageTimelineSplitter: $('#stageTimelineSplitter'), stageDetachBtn: $('#stageDetachBtn'),
      stageWindowView: $('#stageWindowView'), stageMirrorCanvas: $('#stageMirrorCanvas'),
      timelineMenu: $('#timelineMenu'), keyframeMenu: $('#keyframeMenu'), keyframePanel: $('#keyframePanel'), keyframeList: $('#keyframeList'),
      midiBusPanel: $('#midiBusPanel'), midiBusList: $('#midiBusList'), midiBusCount: $('#midiBusCount'), midiBusImportBtn: $('#midiBusImportBtn'),
      drumBoardPanel: $('#drumBoardPanel'), drumBoardList: $('#drumBoardList'), drumBoardCount: $('#drumBoardCount'),
      drumBoardAddBtn: $('#drumBoardAddBtn'), drumBoardAutoBtn: $('#drumBoardAutoBtn'), drumBoardClearBtn: $('#drumBoardClearBtn'),
      drumBoardSampleBtn: $('#drumBoardSampleBtn'),
      aboutDeveloperBtn: $('#aboutDeveloperBtn'), aboutLicensesBtn: $('#aboutLicensesBtn'), aboutRepositoryBtn: $('#aboutRepositoryBtn'),
      aboutAfdianBtn: $('#aboutAfdianBtn'), aboutUnifansBtn: $('#aboutUnifansBtn'),
      appVersionText: $('#appVersionText'), appBuildText: $('#appBuildText'), appRuntimeText: $('#appRuntimeText'),
      autoUpdateToggle: $('#autoUpdateToggle'), checkUpdateBtn: $('#checkUpdateBtn'), updateStatusText: $('#updateStatusText'),
      updateChannelSwitch: $('#updateChannelSwitch'), updateChannelHint: $('#updateChannelHint'),
      channelSwitchModal: $('#channelSwitchModal'), channelSwitchTitle: $('#channelSwitchTitle'),
      channelSwitchIntro: $('#channelSwitchIntro'), channelRiskList: $('#channelRiskList'),
      channelSwitchConfirm: $('#channelSwitchConfirm'),
      licenseModal: $('#licenseModal'), licenseList: $('#licenseList'),
      developerModal: $('#developerModal'), developerSiteBtn: $('#developerSiteBtn'),
      confirmModal: $('#confirmModal'), confirmMessage: $('#confirmMessage'),
      confirmOk: $('#confirmModal [data-confirm-ok]'),
      keyframeCount: $('#keyframeCount'), keyframeAddBtn: $('#keyframeAddBtn'),
      keyframeEditorModal: $('#keyframeEditorModal'), keyframeEditorTitle: $('#keyframeEditorTitle'),
      keyframeEditorCue: $('#keyframeEditorCue'), keyframePropSelect: $('#keyframePropSelect'),
      keyframeEditorAdd: $('#keyframeEditorAdd'), keyframeEditorDelete: $('#keyframeEditorDelete'),
      keyframeEditorRange: $('#keyframeEditorRange'), keyframeGraph: $('#keyframeGraph'),
      keyframeKeyList: $('#keyframeKeyList'), keyframeEditorHint: $('#keyframeEditorHint'),
      timelineSelectionLabel: $('#timelineSelectionLabel'), timelineSelStart: $('#timelineSelStart'),
      timelineSelEnd: $('#timelineSelEnd'), timelineSelectionEdit: $('#timelineSelectionEdit'),
      timelineSelectionDelete: $('#timelineSelectionDelete'), timelineSnap: $('#timelineSnap'),
      timelineAlign: $('#timelineAlign'), timelineAlignGuide: $('#timelineAlignGuide'),
      useGlobalColor: $('#useGlobalColor'), moduleColorPickBtn: $('#moduleColorPickBtn'), moduleColorSwatch: $('#moduleColorSwatch'),
      moduleColorValue: $('#moduleColorValue'),
      opacity: $('#opacity'), opacityOut: $('#opacityOut'), moduleVisible: $('#moduleVisible'),
      bgOpacity: $('#bgOpacity'), bgOpacityOut: $('#bgOpacityOut'),
      chartOpacity: $('#chartOpacity'), chartOpacityOut: $('#chartOpacityOut'),
      rotation: $('#rotation'), rotationOut: $('#rotationOut'),
      layerUpBtn: $('#layerUpBtn'), layerDownBtn: $('#layerDownBtn'), duplicateBtn: $('#duplicateBtn'),
      moduleAbout: $('#moduleAbout'), pluginInspectorSections: $('#pluginInspectorSections'),
      alphaBuildText: $('#alphaBuildText'),
      pluginAddonPanels: $('#pluginAddonPanels'), previewQuality: $('#previewQuality'), exportPresetLabel: $('#exportPresetLabel'),
      openExportBtn: $('#openExportBtn'), autoSave: $('#autoSave'),
      autoSaveIntervalInput: $('#autoSaveIntervalInput'), restoreAutosaveToggle: $('#restoreAutosaveToggle'),
      sfxToggle: $('#sfxToggle'), sfxVolume: $('#sfxVolume'), sfxVolumeOut: $('#sfxVolumeOut'),
      chromaShakeToggle: $('#chromaShakeToggle'), chromaShakeAmount: $('#chromaShakeAmount'),
      chromaShakeAmountOut: $('#chromaShakeAmountOut'), chromaShakeDirection: $('#chromaShakeDirection'),
      chromaShakeDirectionOut: $('#chromaShakeDirectionOut'),
      chromaShakeThreshold: $('#chromaShakeThreshold'), chromaShakeThresholdOut: $('#chromaShakeThresholdOut'),
      chromaShakeSplit: $('#chromaShakeSplit'),
      chromaShakeSpread: $('#chromaShakeSpread'), chromaShakeSpreadOut: $('#chromaShakeSpreadOut'),
      chromaShakeJitterOn: $('#chromaShakeJitterOn'), chromaShakeTearOn: $('#chromaShakeTearOn'),
      chromaShakeNoiseOn: $('#chromaShakeNoiseOn'), chromaShakeScanOn: $('#chromaShakeScanOn'),
      chromaShakeBorderOn: $('#chromaShakeBorderOn'),
      exportModal: $('#exportModal'), exportSetup: $('#exportSetup'), exportProgress: $('#exportProgress'),
      startExportBtn: $('#startExportBtn'), cancelExportBtn: $('#cancelExportBtn'), qualityGrid: $('#qualityGrid'),
      fpsSeg: $('#fpsSeg'), formatSeg: $('#formatSeg'), bitrateSelect: $('#bitrateSelect'), rangeSelect: $('#rangeSelect'),
      exportAdvanced: $('#exportAdvanced'), exportAdvancedBtn: $('#exportAdvancedBtn'), exportAdvancedReset: $('#exportAdvancedReset'),
      exportAdvPager: $('#exportAdvPager'), fakeHiresToggle: $('#fakeHiresToggle'), fakeDolbyToggle: $('#fakeDolbyToggle'),
      bitDepthSelect: $('#bitDepthSelect'), exportWavBtn: $('#exportWavBtn'), exportFlacBtn: $('#exportFlacBtn'), hdrToggle: $('#hdrToggle'),
      fpsInput: $('#fpsInput'), bitrateInput: $('#bitrateInput'), codecSelect: $('#codecSelect'),
      encoderSelect: $('#encoderSelect'), encoderHint: $('#encoderHint'), crfSelect: $('#crfSelect'),
      presetSelect: $('#presetSelect'), gopInput: $('#gopInput'), audioCodecSelect: $('#audioCodecSelect'),
      audioBitrateSelect: $('#audioBitrateSelect'), sampleRateSelect: $('#sampleRateSelect'),
      exportSummaryQuality: $('#exportSummaryQuality'), exportSummaryDuration: $('#exportSummaryDuration'),
      exportSummarySize: $('#exportSummarySize'), exportSummaryEncoder: $('#exportSummaryEncoder'),
      exportWarning: $('#exportWarning'), progressFill: $('#progressFill'), progressTime: $('#progressTime'),
      progressPercent: $('#progressPercent'), progressTitle: $('#progressTitle'), progressHint: $('#progressHint'),
      exportLog: $('#exportLog'), exportLogState: $('#exportLogState'),
      alphaNotice: $('#alphaNotice'), alphaNoticeBtn: $('#alphaNoticeBtn'),
      helpModal: $('#helpModal'), toastStack: $('#toastStack'), fitBtn: $('#fitBtn'), theaterBtn: $('#theaterBtn'),
      stageTitle: $('.stage-title'), stageFooter: $('.stage-footer'),
      autosaveLayer: $('#autosaveLayer'), autosaveFill: $('#autosaveFill'),
      autosavePercent: $('#autosavePercent'), autosaveStage: $('#autosaveStage'),
      autosaveTitle: $('#autosaveTitle'), autosaveHint: $('#autosaveHint'), autosaveDetail: $('#autosaveDetail'),
    };
  }

  _loadPersisted() {
    const raw = safeRead(STORAGE_KEY);
    if (!raw) return;
    const data = safeParse(raw, null);
    if (!data) return;
    if (data.settings && typeof data.settings === 'object') {
      const s = { ...DEFAULT_SETTINGS };
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (!(key in data.settings)) continue;
        const value = data.settings[key];
        if (typeof DEFAULT_SETTINGS[key] === 'boolean') s[key] = !!value;
        else if (typeof DEFAULT_SETTINGS[key] === 'number') s[key] = Number.isFinite(Number(value)) ? Number(value) : DEFAULT_SETTINGS[key];
        else s[key] = value;
      }
      if (!isHexColor(s.accent)) s.accent = DEFAULT_SETTINGS.accent;
      for (const key of ['themeBg', 'themeWindow', 'themeText', 'themeChart']) {
        if (!isHexColor(s[key])) s[key] = DEFAULT_SETTINGS[key];
      }
      if (!['custom', 'bg', 'primary', 'accent'].includes(s.themeChartFollow)) s.themeChartFollow = 'custom';
      if (!isHexColor(s.bgColor)) s.bgColor = DEFAULT_SETTINGS.bgColor;
      if (!['plasma', 'image', 'color'].includes(s.bgMode)) s.bgMode = 'plasma';
      if (!['gpu', 'cpu'].includes(s.rendererMode)) s.rendererMode = 'gpu';
      s.volume = clamp(s.volume, 0, 100);
      s.glow = clamp(s.glow, 0, 100);
      s.accentAlpha = clamp(Number(s.accentAlpha) || 0, 0, 1);
      s.bgColorAlpha = clamp(Number(s.bgColorAlpha) || 0, 0, 1);
      if (!['static', 'kenburns', 'drift', 'breathe', 'sway', 'beat'].includes(s.bgMotion)) s.bgMotion = 'kenburns';
      if (!['auto', 'left', 'right', 'up', 'down'].includes(s.bgMotionDirection)) s.bgMotionDirection = 'auto';
      s.uiTheme = ['catbot', 'aura', 'paper'].includes(s.uiTheme) ? 'paper' : 'default';
      if (!['auto', 'dark', 'light'].includes(s.uiMode)) s.uiMode = 'auto';
      if (!['default', 'Bahnschrift', 'Segoe UI', 'Microsoft YaHei UI', 'Georgia', 'Arial', 'Times New Roman', 'Cascadia Code', 'Consolas'].includes(s.uiFont)) s.uiFont = 'default';
      s.bgMotionAmount = clamp(s.bgMotionAmount, 0, 100);
      s.bgMotionSpeed = clamp(s.bgMotionSpeed, 0, 200);
      s.exportFadeIn = clamp(s.exportFadeIn, 0, 3);
      s.exportFadeOut = clamp(s.exportFadeOut, 0, 3);
      s.exportPulse = clamp(s.exportPulse, 0, 100);
      s.bgDim = clamp(s.bgDim, 0, 90);
      s.bgBlur = clamp(s.bgBlur, 0, 30);
      s.bgEnergy = clamp(s.bgEnergy, 0, 150);
      s.sensitivity = clamp(s.sensitivity, 40, 200);
      s.smoothing = clamp(s.smoothing, 0, 96);
      s.fftSize = [1024, 2048, 4096, 8192, 16384].includes(Number(s.fftSize)) ? Number(s.fftSize) : 8192;
      s.hardwareAuto = s.hardwareAuto !== false;
      s.cpuBudget = clamp(Number(s.cpuBudget) || 100, 25, 100);
      s.gpuBudget = clamp(Number(s.gpuBudget) || 100, 25, 100);
      s.memBudget = clamp(Number(s.memBudget) || 80, 25, 100);
      s.vramBudget = clamp(Number(s.vramBudget) || 80, 25, 100);
      s.computeArchitecture = ['deferred', 'quality', 'main'].includes(s.computeArchitecture) ? s.computeArchitecture : 'deferred';
      s.renderArchitecture = ['adaptive', 'performance', 'direct'].includes(s.renderArchitecture) ? s.renderArchitecture : 'adaptive';
      s.uiScale = clamp(Number(s.uiScale) || 100, 70, 150);
      s.previewFps = [0, 10, 15, 20, 24, 30, 45, 60, 90, 120, 144, 165, 240].includes(Number(s.previewFps)) ? Number(s.previewFps) : 60;
      s.previewVsync = s.previewVsync !== false;
      s.autoSaveInterval = clamp(Number(s.autoSaveInterval) || 360, 10, 86400);
      s.restoreAutosave = s.restoreAutosave === true;
      s.autoUpdate = s.autoUpdate === true;
      s.updateChannel = s.updateChannel === 'stable' ? 'stable' : 'canary';
      s.sfx = s.sfx !== false;
      s.sfxVolume = clamp(Number.isFinite(Number(s.sfxVolume)) ? Number(s.sfxVolume) : 55, 0, 100);
      this.state.settings = s;
    }
    if (data.keybinds && typeof data.keybinds === 'object') {
      this.keybinds = normalizeKeybinds(data.keybinds);
    }
    if (data.exportSettings && typeof data.exportSettings === 'object') {
      Object.assign(this.exportSettings, data.exportSettings);
      this._normalizeExportSettings();
    }
    // Project content only comes back when the user asked for autosave recovery,
    // or when an explicit archive import is finishing after a reload.
    if (!this.state.settings.restoreAutosave && !this._forceRestore) return;
    if (Array.isArray(data.modules) && data.modules.length) {
      const normalized = this._sanitizeModules(data.modules);
      if (normalized.length) this.state.modules = normalized;
    }
    if (typeof data.preset === 'string') this.state.preset = data.preset;
    if (Array.isArray(data.midiLayers) && data.midiLayers.length) {
      this.state.midiLayers = data.midiLayers.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
    } else if (data.midi && Array.isArray(data.midi.notes) && data.midi.notes.length) {
      this.state.midiLayers = [{ ...data.midi, id: data.midi.id || uid('midi') }];
    }
    if (this.state.midiLayers.length) {
      this._rebuildMidiMerged();
      // Respect a project where the MIDI 3D module was deliberately removed;
      // importing MIDI or adding a piano roll brings the bus back.
      if (this.state.modules.some((m) => m.type === 'pianoRoll')) this._ensureMidiMaster();
    }
    // 旧工程没有工程级总线时，从舞台主模块迁移一份，之后删掉模块也不丢配色。
    this._mirrorBusToProject();
    if (data.info && typeof data.info === 'object') {
      const info = data.info;
      this.state.info = {
        title: typeof info.title === 'string' ? info.title.slice(0, 80) : '',
        artist: typeof info.artist === 'string' ? info.artist.slice(0, 80) : '',
        composer: typeof info.composer === 'string' ? info.composer.slice(0, 80) : '',
        album: typeof info.album === 'string' ? info.album.slice(0, 80) : '',
        genre: typeof info.genre === 'string' ? info.genre.slice(0, 40) : '',
        bpm: info.bpm === '' ? '' : String(info.bpm ?? '').slice(0, 12),
        trackNo: typeof info.trackNo === 'string' ? info.trackNo.slice(0, 12) : '',
        cover: typeof info.cover === 'string' ? info.cover : '',
        show: !!info.show,
        timeSignature: typeof info.timeSignature === 'string' ? info.timeSignature.slice(0, 8) : '',
        key: typeof info.key === 'string' ? info.key.slice(0, 24) : '',
      };
    }
    if (data.drumBoard && typeof data.drumBoard === 'object') {
      this.state.drumBoard = {
        tracks: this._sanitizeDrumTracks(data.drumBoard.tracks),
        initialized: !!data.drumBoard.initialized,
      };
    }
    if (data.midiBus && typeof data.midiBus === 'object') {
      const bus = {};
      for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder',
        'allTrackColor', 'globalTrackColor', 'midiOffset']) {
        if (data.midiBus[key] !== undefined) bus[key] = data.midiBus[key];
      }
      this.state.midiBus = bus;
    }
    if (Array.isArray(data.animationCues)) {
      this.state.animationCues = data.animationCues
        .filter((cue) => cue && typeof cue === 'object')
        .slice(0, 80)
        .map((cue) => {
          const type = ['flash', 'text', 'subtitle', 'tint', 'fade', 'effect', 'mash', 'color', 'bpm', 'genre', 'intro', 'batch', 'modfx'].includes(cue.type) ? cue.type : 'flash';
          return {
            id: typeof cue.id === 'string' ? cue.id : uid('cue'),
            time: clamp(Number(cue.time) || 0, 0, 36000),
            // 模块动作的 0 秒持续表示"从该时间点起常驻"，其余动作最短 0.1 秒。
            duration: type === 'modfx'
              ? clamp(Number(cue.duration) || 0, 0, 36000)
              : clamp(Number(cue.duration) || 1, 0.1, 60),
            type,
            value: typeof cue.value === 'string' ? cue.value.slice(0, 200) : '',
            params: cue.params && typeof cue.params === 'object' ? cue.params : {},
            keys: cue.keys && typeof cue.keys === 'object' ? cue.keys : {},
          };
        });
      for (const cue of this.state.animationCues) {
        if (cue.type !== 'text' && cue.type !== 'subtitle') continue;
        const p = cue.params;
        if (!p.coordMode) {
          const x = Number(p.x);
          const y = Number(p.y);
          if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
            p.x = (x - 0.5) * STAGE_W;
            p.y = (y - 0.5) * STAGE_H;
          }
          for (const [prop, span] of [['x', STAGE_W], ['y', STAGE_H]]) {
            if (!Array.isArray(cue.keys?.[prop])) continue;
            cue.keys[prop] = cue.keys[prop].map((key) => {
              const v = Number(key.v);
              return Number.isFinite(v) && v >= 0 && v <= 1
                ? { ...key, v: (v - 0.5) * span }
                : key;
            });
          }
          p.coordMode = 'absolute';
        }
        delete p.align;
        p.fadeIn = Math.max(0, Number(p.fadeIn) || 0.35);
        p.fadeOut = Math.max(0, Number(p.fadeOut) || 0.35);
      }
    }
    if (data.subpanelState && typeof data.subpanelState === 'object') {
      for (const [id, raw] of Object.entries(data.subpanelState)) {
        if (!raw || typeof raw !== 'object') continue;
        const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
        this.subpanelState[id] = {
          hidden: !!raw.hidden,
          floating: !!raw.floating,
          x: num(raw.x),
          y: num(raw.y),
          w: num(raw.w),
          h: num(raw.h),
        };
      }
    }
    if (data.timelineState && typeof data.timelineState === 'object') {
      const raw = data.timelineState;
      const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
      this.timelineState = {
        floating: !!raw.floating,
        x: num(raw.x),
        y: num(raw.y),
        w: num(raw.w),
        h: num(raw.h),
        height: clamp(Number(raw.height) || 220, 80, 620),
        labelWidth: clamp(Number(raw.labelWidth) || 148, 110, 420),
        yScale: clamp(Number(raw.yScale) || 1, 0.6, 3),
        align: raw.align !== false,
      };
      this._timelineYScale = this.timelineState.yScale;
    }
    if (data.panelState && typeof data.panelState === 'object') {
      for (const id of ['left', 'stage', 'right']) {
        const raw = data.panelState[id];
        if (!raw || typeof raw !== 'object') continue;
        const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
        this.panelState[id] = {
          hidden: !!raw.hidden,
          floating: !!raw.floating,
          x: num(raw.x),
          y: num(raw.y),
          w: num(raw.w),
          h: num(raw.h),
        };
      }
      // A detached panel cannot also be hidden; keep the state deterministic.
      for (const id of ['left', 'stage', 'right']) {
        if (this.panelState[id].floating) this.panelState[id].hidden = false;
      }
    }
  }

  _sanitizeModules(list) {
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      if (!raw || !MODULE_DEFS[raw.type]) continue;
      const def = MODULE_DEFS[raw.type];
      let id = typeof raw.id === 'string' && raw.id ? raw.id : uid(raw.type);
      if (seen.has(id)) id = uid(raw.type);
      seen.add(id);
      let w = clamp(Number(raw.w) || def.w, def.minW || 100, MAX_MODULE_W);
      let h = clamp(Number(raw.h) || def.h, def.minH || 80, MAX_MODULE_H);
      const startPos = clampModulePosition({ w, h, rotation: Number(raw.rotation) || 0 }, Number(raw.x) || 0, Number(raw.y) || 0);
      let x = startPos.x;
      let y = startPos.y;
      const color = typeof raw.color === 'string' && isHexColor(raw.color) ? raw.color.toUpperCase() : null;
      const options = {};
      for (const option of (MODULE_OPTIONS[raw.type] || [])) {
        const v = raw.options?.[option.key];
        if (v === undefined || v === null) continue;
        if (option.type === 'toggle') options[option.key] = !!v;
        else if (option.type === 'range') {
          const num = Number(v);
          if (Number.isFinite(num)) options[option.key] = clamp(num, option.min, option.max);
        } else if (option.type === 'number') {
          const num = Number(v);
          if (Number.isFinite(num)) options[option.key] = clamp(num, option.min ?? -99999, option.max ?? 99999);
        } else if (option.type === 'color') {
          if (isHexColor(v)) options[option.key] = normalizeHexInput(v, option.default);
        } else if (option.type === 'text' || option.type === 'password' || option.type === 'textarea') {
          if (typeof v !== 'string') continue;
          const maxLength = clamp(Number(option.maxLength) || (option.type === 'textarea' ? 2000 : (option.type === 'password' ? 200 : 80)), 1, 20000);
          options[option.key] = v.slice(0, maxLength);
        } else if (option.type === 'image') {
          if (typeof v === 'string' && /^[a-z0-9_-]{1,48}$/i.test(v)) options[option.key] = v;
        } else if (option.type === 'button') {
          continue;
        } else if (typeof option.options === 'function') {
          if (typeof v === 'string' && v.length <= 64) options[option.key] = v;
        } else if (option.options?.some(([value]) => String(value) === String(v))) {
          options[option.key] = String(v);
        }
      }
      if (raw.type === 'pianoRoll' && raw.options && typeof raw.options === 'object') {
        if (typeof raw.options.midiId === 'string') options.midiId = raw.options.midiId;
        if (Array.isArray(raw.options.trackOrder)) {
          const seen = new Set();
          options.trackOrder = raw.options.trackOrder.slice(0, 32).map(Number)
            .filter((v) => Number.isInteger(v) && v >= 0 && v < 32 && !seen.has(v) && seen.add(v))
            .filter((v) => v !== false);
        }
        if (Array.isArray(raw.options.trackColors)) {
          options.trackColors = raw.options.trackColors.slice(0, 16).map((v) => isHexColor(v) ? normalizeHexInput(v, '#FF4F8B') : null);
        }
        if (Array.isArray(raw.options.trackDepths)) {
          options.trackDepths = raw.options.trackDepths.slice(0, 16).map((v) => clamp(Number(v) || 0, 0, 100));
        }
        if (Array.isArray(raw.options.trackMutes)) options.trackMutes = raw.options.trackMutes.slice(0, 16).map(Boolean);
        if (Array.isArray(raw.options.trackSolos)) options.trackSolos = raw.options.trackSolos.slice(0, 16).map(Boolean);
        const depthVersion = Number(raw.options.depthVersion) || 1;
        if (depthVersion < 2) {
          if (Number.isFinite(Number(options.trackDepth))) options.trackDepth = clamp(Number(options.trackDepth) * 5, 0, 500);
          if (Array.isArray(options.trackDepths)) options.trackDepths = options.trackDepths.map((value) => clamp(Number(value) * 5, 0, 500));
          options.depthVersion = 2;
        } else {
          options.depthVersion = 2;
        }
      }
      if (raw.type === 'harmony' && raw.options?.track !== undefined && raw.options.track !== null) {
        const track = String(raw.options.track).slice(0, 64);
        if (track === 'auto' || /^\d{1,2}$/.test(track) || /^[\w-]{1,48}:\d{1,2}$/.test(track)) options.track = track;
      }
      out.push({
        id, type: raw.type, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
        color, colorAlpha: clamp(Number(raw.colorAlpha) || 1, 0, 1),
        opacity: raw.opacity === undefined ? 1 : clamp(Number(raw.opacity) || 0, 0, 1),
        bgOpacity: raw.bgOpacity === undefined ? 1 : clamp(Number(raw.bgOpacity) || 0, 0, 1),
        chartOpacity: raw.chartOpacity === undefined ? 1 : clamp(Number(raw.chartOpacity) || 0, 0, 1),
        rotation: (() => {
          const value = Number(raw.rotation);
          return Number.isFinite(value) ? clamp(value, -180, 180) : 0;
        })(),
        hidden: !!raw.hidden,
        title: typeof raw.title === 'string' ? raw.title.slice(0, 44) : null,
        options,
      });
    }
    return out;
  }

  _applySettingsToState() {
    const s = this.state.settings;
    this.state.modules.forEach((m) => { m.color = m.color || null; });
    document.body.classList.toggle('editing', s.editing);
    this.audio.setLoop(s.loop);
    this.audio.setFftSize(s.fftSize);
    this.visualizer?._applyPreviewResolution?.();
    this._applyLanguage(s.language, { silent: true });
  }

  /** 切换界面语言，并把带 data-i18n 的静态节点刷一遍。 */
  _applyLanguage(code = this.state.settings.language, { silent = false } = {}) {
    const next = normalizeLanguage(code);
    this.state.settings.language = next;
    setLanguage(next);
    if (this.dom?.languageSelect) this.dom.languageSelect.value = next;
    applyStaticDom();
    if (!silent) {
      const label = LANGUAGES.find((item) => item.code === next)?.label || next;
      this._toast(`${t('settings.language')} · ${label}`, 'info', 1800);
    }
    return next;
  }

  _applySfxSettings() {
    if (!this.sfx) return;
    const s = this.state.settings;
    this.sfx.setEnabled(s.sfx !== false);
    this.sfx.setVolume(s.sfxVolume ?? 55);
  }

  _bindSfx() {
    const sfx = this.sfx;
    if (!sfx) return;
    document.addEventListener('pointerdown', (e) => {
      sfx.unlock();
      const range = e.target instanceof Element ? e.target.closest('input[type="range"]') : null;
      if (range && !range.disabled) sfx.play('sliderDown');
    }, true);
    document.addEventListener('pointerup', (e) => {
      const range = e.target instanceof Element ? e.target.closest('input[type="range"]') : null;
      if (range) sfx.play('sliderUp');
    }, true);
    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest('#confirmModal, .autosave-layer')) return;
      const hit = target.closest('button, a, .lib-item, .theme-card, .preset-btn, .seg-btn, select, label.check-row, .mini-action');
      if (hit && !hit.disabled) sfx.play('click');
    }, true);
  }

  _initVisualizer() {
    this.visualizer = new Visualizer({
      canvas: this.dom.stageCanvas,
      stage: this.dom.stage,
      overlay: this.dom.stageOverlay,
      guideV: this.dom.guideV,
      guideH: this.dom.guideH,
      engine: this.audio,
      state: this.state,
      // 插件钩子发射器：渲染层只负责在命名时机调用，不关心谁挂载
      hookEmit: (name, payload) => this._emitPluginHook(name, payload),
      // 值变换钩子：插件可改写绘制矩形等参数
      hookApply: (name, value, extra) => this._applyPluginHook(name, value, extra),
      callbacks: {
        onSelect: (id) => this._syncSelectionUI(id),
        onGeometry: (mod) => this._syncGeometryFields(mod),
        onLayoutCommit: () => { this.state.preset = 'custom'; this._recordModuleToCue?.(); this._persist(); },
      onModuleRotate: () => { this._recordModuleToCue?.(); this._persist(); },
        onStageResize: () => { this.dom.stageDims.textContent = '1920 × 1080 / 16:9'; },
        onPreviewResize: ({ width, height }) => {
          this.dom.previewQuality.textContent = `${width} × ${height}`;
        },
        onFps: (fps) => {
          this.dom.fpsRead.textContent = `${Math.round(fps)} FPS`;
          this._broadcastHardwareStats(fps);
        },
        onTick: (frame, fps, dt) => this._onTick(frame, fps, dt),
        onEnded: () => this._onTrackEnded(),
        onModuleMenu: (id, x, y) => this._openModuleMenu(id, x, y),
      },
    });
    this.visualizer.applyBackgroundSettings();
    this.visualizer.syncOverlay();
    this._applyHardwareAuto({ persist: false });
  }

  _bindUI() {
    const d = this.dom;
    window.addEventListener('resize', () => this._syncSubpanelResizers());
    window.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target.closest?.('#timelinePanel')) return;
      e.preventDefault();
      // WebView2 自带 Ctrl+滚轮 页面缩放，界面缩放改用 Ctrl+Shift+滚轮
      if (!e.shiftKey) return;
      const step = e.deltaY < 0 ? 5 : -5;
      this._setUiScale((this.state.settings.uiScale || 100) + step, { silent: true });
    }, { passive: false });
    d.playBtn.addEventListener('click', () => this._togglePlay());
    d.startPlayBtn.addEventListener('click', () => {
      // 已淡出的开始遮罩不能再触发播放/暂停（ToDo 15）
      if (this.dom.startOverlay.classList.contains('dismissed')) return;
      this._togglePlay();
    });
    d.stopBtn.addEventListener('click', () => {
      if (this.state.exporting) return;
      this.audio.stop();
      this.dom.seek.value = 0;
      this._updateTransport(this.audio.currentTime);
    });
    d.seek.addEventListener('pointerdown', () => { this._seeking = true; });
    d.seek.addEventListener('pointerup', () => { this._seeking = false; });
    d.seek.addEventListener('input', () => {
      if (this.state.exporting || !this.audio.hasAudio) return;
      const t = (Number(d.seek.value) / 1000) * this.audio.duration;
      this.audio.seek(t);
      this._emitPluginEvent('transport', this._transportSnapshot());
      this._updateTransport(t);
    });
    d.volume.addEventListener('input', () => {
      const value = clamp(Number(d.volume.value), 0, 100);
      this.state.settings.volume = value;
      this.audio.setVolume(value / 100);
      this._persist();
    });
    d.loopBtn.addEventListener('click', () => this._toggleLoop());
    d.snapBtn.addEventListener('click', () => this._setSnap(!this.state.settings.snap));
    d.editBtn.addEventListener('click', () => this._setEditing(!this.state.settings.editing));
    d.exportBtn.addEventListener('click', () => this._openExport());
    d.helpBtn.addEventListener('click', () => this._openModal('help'));
    d.shortcutsBtn.addEventListener('click', () => this._openShortcuts());
    d.settingsFab.addEventListener('click', () => this._openSettings());
    $('#marketFab')?.addEventListener('click', () => this._openMarket());
    $('#marketRefresh')?.addEventListener('click', () => this._renderMarket());
    $$('#marketModal [data-market-close]').forEach((el) => el.addEventListener('click', () => this._closeMarket()));
    d.openExportBtn.addEventListener('click', () => this._openExport());
    d.fitBtn.addEventListener('click', () => { this.visualizer._resize(); this._toast('画布已适配窗口'); });
    d.theaterBtn.addEventListener('click', () => this._toggleFocus());
    d.theaterBtn.textContent = 'FOCUS';

    d.importAudioBtn.addEventListener('click', () => this._openFilePicker(d.audioFile, 'audio'));
    d.importMidiBtn.addEventListener('click', () => this._openFilePicker(d.midiFile, 'midi', { multiple: true }));
    d.dropzone.addEventListener('click', () => this._openFilePicker(d.audioFile, 'audio'));
    d.demoBtn.addEventListener('click', () => this._loadDemo(true));
    d.audioFile.addEventListener('change', () => {
      const file = d.audioFile.files?.[0];
      d.audioFile.value = '';
      if (file) this._loadAudioFile(file);
    });
    d.midiFile.addEventListener('change', () => {
      const files = Array.from(d.midiFile.files || []);
      d.midiFile.value = '';
      if (files.length) this._loadMidiFiles(files);
    });
    d.midiBusImportBtn?.addEventListener('click', () => this._openFilePicker(d.midiFile, 'midi', { multiple: true }));
    this._bindMidiBus();
    this._bindDrumBoard();
    d.bgFile.addEventListener('change', () => {
      const file = d.bgFile.files?.[0];
      d.bgFile.value = '';
      if (file) this._loadBackgroundFile(file);
    });

    d.moduleLibrary.addEventListener('click', (e) => this._handleLibraryClick(e));
    d.moduleLibrary.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button')) return;
      const item = e.target.closest('.lib-item');
      if (!item) return;
      e.preventDefault();
      this._handleLibraryRow(item.dataset.type);
    });
    d.resetLayoutBtn.addEventListener('click', () => this._applyPreset('studio', true));

    // Settings tabs, accent picker and layout presets.
    d.settingsModal.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-settings-tab]');
      if (tab) this._switchSettingsTab(tab.dataset.settingsTab);
      const preset = e.target.closest('.preset-btn');
      if (preset) this._applyPreset(preset.dataset.preset);
      const scale = e.target.closest('[data-ui-scale]');
      if (scale) this._setUiScale(Number(scale.dataset.uiScale));
      const theme = e.target.closest('[data-theme-color]');
      if (theme) this._applyAccent(theme.dataset.themeColor, this.state.settings.accentAlpha);
      const uiTheme = e.target.closest('.theme-card[data-ui-shape]');
      if (uiTheme) this._applyUiTheme(uiTheme.dataset.uiShape);
      const uiMode = e.target.closest('[data-ui-mode-btn]');
      if (uiMode) this._applyUiMode(uiMode.dataset.uiModeBtn);
    });
    d.accentPickBtn.addEventListener('click', () => this._openColorPicker('accent'));
    for (const [key, input] of [['themeBg', d.themeBg], ['themeWindow', d.themeWindow], ['themeText', d.themeText], ['themeChart', d.themeChart]]) {
      input?.addEventListener('input', () => this._setThemeColor(key, input.dataset.color8 || input.value));
    }
    d.themeChartFollow?.addEventListener('change', () => {
      this.state.settings.themeChartFollow = d.themeChartFollow.value;
      this._applyThemePalette({ silent: true });
    });
    d.bgColorPickBtn.addEventListener('click', () => this._openColorPicker('background'));
    d.openShortcutsBtn.addEventListener('click', () => this._openShortcuts());
    d.openShortcutsBtn2.addEventListener('click', () => this._openShortcuts());
    d.glow.addEventListener('input', () => {
      this.state.settings.glow = Number(d.glow.value);
      d.glowOut.textContent = `${d.glow.value}%`;
      this._persist();
    });


    // Background.
    d.bgMode.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      const mode = btn.dataset.mode;
      if (mode === 'image' && !this.bgImage) {
      this._pickBackgroundImage();
        return;
      }
      this._setBgMode(mode);
    });
    d.bgUploadBtn.addEventListener('click', () => this._pickBackgroundImage());
    d.removeBgBtn.addEventListener('click', () => this._removeBackground());
    d.bgDim.addEventListener('input', () => {
      this.state.settings.bgDim = Number(d.bgDim.value);
      d.dimOut.textContent = `${d.bgDim.value}%`;
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgBlur.addEventListener('input', () => {
      this.state.settings.bgBlur = Number(d.bgBlur.value);
      d.blurOut.textContent = `${d.bgBlur.value}px`;
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgContain.addEventListener('change', () => {
      this.state.settings.bgContain = d.bgContain.checked;
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgEnergy.addEventListener('input', () => {
      this.state.settings.bgEnergy = Number(d.bgEnergy.value);
      d.bgEnergyOut.textContent = `${d.bgEnergy.value}%`;
      this._persist();
    });
    d.previewFps.addEventListener('change', () => {
      this.state.settings.previewFps = Number(d.previewFps.value);
      this._persist();
      this._toast(`预览帧率 · ${this.state.settings.previewFps ? `${this.state.settings.previewFps} FPS` : '无限制'}`, 'info', 1600);
    });
    d.previewVsync.addEventListener('change', () => {
      this.state.settings.previewVsync = d.previewVsync.checked;
      this._persist();
      this._toast(`垂直同步 · ${d.previewVsync.checked ? '开启' : '关闭'}`, 'info', 1600);
    });
    d.languageSelect?.addEventListener('change', () => {
      this._applyLanguage(d.languageSelect.value);
      this._persist();
    });
    d.profilerToggle?.addEventListener('change', () => {      this.state.settings.profiler = d.profilerToggle.checked;
      if (this.visualizer) {
        this.visualizer._needsRedraw = true;
        if (!d.profilerToggle.checked) this.visualizer.moduleCosts.clear();
      }
      this._persist();
      this._toast(`性能分析模式 · ${d.profilerToggle.checked ? '开启' : '关闭'}`, 'info', 1600);
    });
    d.bgMotion.addEventListener('change', () => {
      this.state.settings.bgMotion = d.bgMotion.value;
      this.visualizer.applyBackgroundSettings();
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgMotionDirection.addEventListener('change', () => {
      this.state.settings.bgMotionDirection = d.bgMotionDirection.value;
      this.visualizer.applyBackgroundSettings();
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgMotionAmount.addEventListener('input', () => {
      this.state.settings.bgMotionAmount = Number(d.bgMotionAmount.value);
      d.bgMotionAmountOut.textContent = `${d.bgMotionAmount.value}%`;
      this.visualizer.applyBackgroundSettings();
      this._refreshBgPreview(true);
      this._persist();
    });
    d.bgMotionSpeed.addEventListener('input', () => {
      this.state.settings.bgMotionSpeed = Number(d.bgMotionSpeed.value);
      d.bgMotionSpeedOut.textContent = `${d.bgMotionSpeed.value}%`;
      this.visualizer.applyBackgroundSettings();
      this._refreshBgPreview(true);
      this._persist();
    });
    d.exportFadeIn.addEventListener('input', () => {
      this.state.settings.exportFadeIn = Number(d.exportFadeIn.value);
      d.exportFadeInOut.textContent = `${Number(d.exportFadeIn.value).toFixed(1)}s`;
      this._persist();
    });
    d.exportFadeOut.addEventListener('input', () => {
      this.state.settings.exportFadeOut = Number(d.exportFadeOut.value);
      d.exportFadeOutOut.textContent = `${Number(d.exportFadeOut.value).toFixed(1)}s`;
      this._persist();
    });
    d.exportPulse.addEventListener('input', () => {
      this.state.settings.exportPulse = Number(d.exportPulse.value);
      d.exportPulseOut.textContent = `${d.exportPulse.value}%`;
      this._persist();
    });
    d.rendererMode.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-renderer]');
      if (!btn) return;
      this.state.settings.rendererMode = btn.dataset.renderer;
      this._syncSettingsUI();
      this._refreshBgPreview(true);
      this._persist();
    });
    d.sensitivity.addEventListener('input', () => {
      this.state.settings.sensitivity = Number(d.sensitivity.value);
      d.sensitivityOut.textContent = `${d.sensitivity.value}%`;
      this.audio.setSensitivity(this.state.settings.sensitivity);
      this._persist();
    });
    d.smoothing.addEventListener('input', () => {
      this.state.settings.smoothing = Number(d.smoothing.value);
      d.smoothingOut.textContent = `${d.smoothing.value}%`;
      this.audio.setSmoothing(this.state.settings.smoothing);
      this._persist();
    });
    d.hardwareAuto.addEventListener('change', () => {
      this.state.settings.hardwareAuto = d.hardwareAuto.checked;
      this._applyHardwareAuto({ persist: true });
      this._toast(`硬件资源分配 · ${d.hardwareAuto.checked ? '自动' : '手动'}`, 'info', 1800);
    });
    d.hardwareOptimizeBtn.addEventListener('click', () => this._optimizeHardware());
    d.hardwareResetBtn.addEventListener('click', () => this._resetHardwareSettings());
    for (const [key, select] of [['computeArchitecture', d.computeArchitecture], ['renderArchitecture', d.renderArchitecture]]) {
      select.addEventListener('change', () => {
        this.state.settings[key] = select.value;
        if (this.state.settings.hardwareAuto) {
          this.state.settings.hardwareAuto = false;
          d.hardwareAuto.checked = false;
          this._applyHardwareAuto({ persist: false });
        }
        if (key === 'renderArchitecture') this.visualizer._applyPreviewResolution();
        this._persist();
        this._toast(`${key === 'computeArchitecture' ? '计算架构' : '渲染架构'} · ${select.options[select.selectedIndex].textContent}`, 'info', 2200);
      });
    }
    for (const [key, input, output] of [
      ['cpuBudget', d.cpuBudget, d.cpuBudgetOut],
      ['gpuBudget', d.gpuBudget, d.gpuBudgetOut],
      ['memBudget', d.memBudget, d.memBudgetOut],
      ['vramBudget', d.vramBudget, d.vramBudgetOut],
    ]) {
      input.addEventListener('input', () => {
        this.state.settings[key] = Number(input.value);
        output.textContent = `${input.value}%`;
        if (this.state.settings.hardwareAuto) this._applyHardwareAuto({ persist: false });
        this._persist();
      });
    }
    d.fftSize.addEventListener('change', () => {
      const next = Number(d.fftSize.value);
      if (this.state.settings.hardwareAuto) {
        this.state.settings.hardwareAuto = false;
        d.hardwareAuto.checked = false;
        this._applyHardwareAuto({ persist: false });
      }
      this.state.settings.fftSize = next;
      d.fftSize.value = String(next);
      this.audio.setFftSize(next);
      this._persist();
      this._toast(`FFT 解算精度 · ${next}`, 'info', 1800);
    });
    d.watermarkToggle.addEventListener('change', () => {
      this.state.settings.watermark = d.watermarkToggle.checked;
      this._syncWatermark();
      this._persist();
    });
    d.scanlineToggle.addEventListener('change', () => {
      this.state.settings.scanlines = d.scanlineToggle.checked;
      this._persist();
    });
    d.sfxToggle?.addEventListener('change', () => {
      this.state.settings.sfx = d.sfxToggle.checked;
      this._applySfxSettings();
      this._persist();
      if (d.sfxToggle.checked) this.sfx.play('confirm');
    });
    d.sfxVolume?.addEventListener('input', () => {
      this.state.settings.sfxVolume = clamp(Number(d.sfxVolume.value) || 0, 0, 100);
      d.sfxVolumeOut.textContent = `${this.state.settings.sfxVolume}%`;
      this._applySfxSettings();
      this._persist();
    });
    d.sfxVolume?.addEventListener('change', () => this.sfx.play('success'));
    d.chromaShakeToggle?.addEventListener('change', () => {
      this.state.settings.chromaShake = d.chromaShakeToggle.checked;
      this.visualizer?.syncOverlay?.();
      this._persist();
    });
    d.chromaShakeAmount?.addEventListener('input', () => {
      this.state.settings.chromaShakeAmount = clamp(Number(d.chromaShakeAmount.value) || 0, 0, 100);
      d.chromaShakeAmountOut.textContent = String(this.state.settings.chromaShakeAmount);
      this._persist();
    });
    d.chromaShakeThreshold?.addEventListener('input', () => {
      this.state.settings.chromaShakeThreshold = clamp(Number(d.chromaShakeThreshold.value) || 0, 0, 90);
      d.chromaShakeThresholdOut.textContent = `${this.state.settings.chromaShakeThreshold}%`;
      this._persist();
    });
    for (const key of ['chromaShakeJitterOn', 'chromaShakeTearOn', 'chromaShakeNoiseOn', 'chromaShakeScanOn', 'chromaShakeBorderOn']) {
      d[key]?.addEventListener('change', () => {
        this.state.settings[key] = d[key].checked;
        this._persist();
      });
    }
    d.chromaShakeSpread?.addEventListener('input', () => {
      this.state.settings.chromaShakeSpread = clamp(Number(d.chromaShakeSpread.value) || 0, 0, 180);
      d.chromaShakeSpreadOut.textContent = this.state.settings.chromaShakeSpread + '°';
      this._persist();
    });
    d.chromaShakeSplit?.addEventListener('change', () => {
      const value = d.chromaShakeSplit.value;
      this.state.settings.chromaShakeSplit = ['rg', 'rb', 'gb'].includes(value) ? value : 'rg';
      this._persist();
    });
    d.chromaShakeDirection?.addEventListener('input', () => {
      this.state.settings.chromaShakeDirection = clamp(Number(d.chromaShakeDirection.value) || 0, -180, 180);
      d.chromaShakeDirectionOut.textContent = `${this.state.settings.chromaShakeDirection}°`;
      this._persist();
    });
    d.autoSave.addEventListener('change', () => {
      this.state.settings.autoSave = d.autoSave.checked;
      if (d.autoSave.checked) {
        this._scheduleAutoSave();
      } else if (this._autoSaveTimer) {
        clearInterval(this._autoSaveTimer);
        this._autoSaveTimer = null;
      }
      this._persist();
      if (d.autoSave.checked) {
        // Turning autosave on mid-session writes one snapshot immediately;
        // waiting a full interval would lose short sessions entirely.
        this._autoSaveDirty = true;
        this._autoSaveTick();
      }
    });
    d.uiScale.addEventListener('input', () => {
      this._setUiScale(Number(d.uiScale.value), { silent: true });
    });

    // Inspector.
    d.deleteModuleBtn.addEventListener('click', () => this._deleteSelected());
    d.duplicateBtn.addEventListener('click', () => this._duplicateSelected());
    d.layerUpBtn.addEventListener('click', () => this._layerSelected(1));
    d.layerDownBtn.addEventListener('click', () => this._layerSelected(-1));
    d.centerHBtn.addEventListener('click', () => this._centerSelected('h'));
    d.centerVBtn.addEventListener('click', () => this._centerSelected('v'));
    d.matchBtn.addEventListener('click', () => this._alignSelectedLeft());
    d.useGlobalColor.addEventListener('change', () => {
      const mod = this._selected();
      if (!mod) return;
      if (d.useGlobalColor.checked) {
        mod.color = null;
        mod.colorAlpha = 1;
        this._syncSelectionUI();
        this._persist();
      } else {
        mod.color = this.state.settings.accent;
        mod.colorAlpha = this.state.settings.accentAlpha ?? 1;
        this._syncSelectionUI();
        this._openColorPicker('module');
      }
    });
    d.moduleColorPickBtn.addEventListener('click', () => this._openColorPicker('module'));
    d.moduleOptions.addEventListener('input', (e) => {
      const mod = this._selected();
      if (!mod) return;
      const midiColor = e.target.closest('[data-midi-color]');
      if (midiColor) {
        const index = Number(midiColor.dataset.midiColor);
        const colors = Array.isArray(mod.options?.trackColors) ? mod.options.trackColors.slice() : [];
        colors[index] = midiColor.dataset.color8 || midiColor.value;
        mod.options = { ...(mod.options || {}), trackColors: colors };
        this._persist();
        return;
      }
      const midiDepth = e.target.closest('[data-midi-depth]');
      if (midiDepth) {
        const index = Number(midiDepth.dataset.midiDepth);
        const depths = Array.isArray(mod.options?.trackDepths) ? mod.options.trackDepths.slice() : [];
        depths[index] = Number(midiDepth.value);
        mod.options = { ...(mod.options || {}), trackDepths: depths };
        const output = d.moduleOptions.querySelector(`[data-midi-depth-out="${index}"]`);
        if (output) output.textContent = `${Math.round(depths[index])}`;
        this._persist();
        return;
      }
      const control = e.target.closest('[data-opt-key]');
      if (!control) return;
      const key = control.dataset.optKey;
      const schema = (MODULE_OPTIONS[mod.type] || []).find((option) => option.key === key);
      if (!schema) return;
      let value;
      if (schema.type === 'toggle') value = !!control.checked;
      else if (schema.type === 'range') value = Number(control.value);
      else if (schema.type === 'number') value = clamp(Number(control.value), schema.min ?? -99999, schema.max ?? 99999);
      else if (schema.type === 'color') value = normalizeHexInput(control.dataset.color8 || control.value, schema.default);
      else {
        const maxLength = Number(schema.maxLength) || (schema.type === 'textarea' ? 2000 : (schema.type === 'password' ? 200 : 80));
        value = String(control.value).slice(0, maxLength);
      }
      mod.options = { ...(mod.options || {}), [key]: value };
      if (key === 'channel' && mod.type === 'scope' && (value === 'L' || value === 'R' || value === 'BOTH')) {
        const base = String(mod.title || MODULE_DEFS[mod.type].code).toUpperCase().replace(/\s*·\s*(L|R|BOTH)\s*$/, '');
        mod.title = `${base} · ${value}`;
        d.selectedName.textContent = mod.title;
      }
      if (schema.type === 'range') {
        const output = d.moduleOptions.querySelector(`[data-opt-output="${key}"]`);
        if (output) output.textContent = key === 'midiOffset'
          ? `${value > 0 ? '+' : ''}${Math.round(value)} ms`
          : `${this._formatStepValue(value, schema.step)}${schema.unit || ''}`;
      }
      this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value, options: { ...(mod.options || {}) } });
      this._persist();
    });
    d.moduleOptions.addEventListener('change', async (e) => {
      const fileInput = e.target.closest('[data-opt-image-file]');
      if (!fileInput) return;
      const mod = this._selected();
      const file = fileInput.files?.[0];
      if (!mod || !file) return;
      const key = fileInput.dataset.optImageFile;
      const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
      try {
        const dataUrl = await this._imageFileToDataUrl(file);
        const previous = mod.options?.[key];
        if (previous) this._pluginAssetsApi(pluginId).remove(previous);
        const ref = this._pluginAssetPut(pluginId, dataUrl);
        mod.options = { ...(mod.options || {}), [key]: ref };
        this._syncModuleOptions(mod);
        this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value: ref, options: { ...mod.options } });
        this._persist();
        this._toast('图片已更新');
      } catch (err) {
        this._toast(`图片读取失败：${err.message}`, 'error', 4200);
      } finally {
        fileInput.value = '';
      }
    });
    d.moduleOptions.addEventListener('click', (e) => {
      const mod = this._selected();
      if (!mod) return;
      const reveal = e.target.closest('[data-opt-reveal]');
      if (reveal) {
        const input = d.moduleOptions.querySelector(`[data-opt-key="${CSS.escape(reveal.dataset.optReveal)}"]`);
        if (input) {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          reveal.textContent = show ? '隐藏' : '显示';
        }
        return;
      }
      const pick = e.target.closest('[data-opt-image-pick]');
      if (pick) {
        this._openFilePicker(d.moduleOptions.querySelector(`[data-opt-image-file="${CSS.escape(pick.dataset.optImagePick)}"]`), 'image');
        return;
      }
      const clear = e.target.closest('[data-opt-image-clear]');
      if (clear) {
        const key = clear.dataset.optImageClear;
        const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
        const ref = mod.options?.[key];
        if (ref) this._pluginAssetsApi(pluginId).remove(ref);
        const next = { ...(mod.options || {}) };
        delete next[key];
        mod.options = next;
        this._syncModuleOptions(mod);
        this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value: '', options: { ...mod.options } });
        this._persist();
        return;
      }
      const action = e.target.closest('[data-opt-action]');
      if (action) {
        const key = action.dataset.optAction;
        const schema = (MODULE_OPTIONS[mod.type] || []).find((option) => option.key === key);
        if (typeof schema?.onPress !== 'function') {
          this._toast('该按钮没有绑定动作', 'error', 3200);
          return;
        }
        const setOption = (optionKey, value) => {
          mod.options = { ...(mod.options || {}), [optionKey]: value };
          this._syncModuleOptions(mod);
          this._emitPluginEvent('options', { type: mod.type, id: mod.id, key: optionKey, value, options: { ...mod.options } });
          this._persist();
        };
        Promise.resolve()
          .then(() => schema.onPress({ mod, options: { ...(mod.options || {}) }, setOption, toast: (message, tone) => this._toast(String(message), tone || 'info', 3200), app: this }))
          .catch((err) => this._toast(String(err?.message || err), 'error', 4200));
        return;
      }
      const midi = (this.state.midiLayers || []).find((layer) => layer.id === mod.options?.midiId) || this.state.midi;
      const deleteTrack = e.target.closest('[data-midi-delete]');
      if (deleteTrack) {
        this._deleteMidiTrack(midi, Number(deleteTrack.dataset.midiDelete));
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.target.closest('input, button, select')) {
        const row = e.target.closest('[data-midi-track]');
        if (row) {
          this._deleteMidiTrack(midi, Number(row.dataset.midiTrack));
          return;
        }
      }
      const up = e.target.closest('[data-midi-up]');
      if (up) {
        this._moveMidiTrack(midi, Number(up.dataset.midiUp), -1);
        this._syncModuleOptions(mod);
        return;
      }
      const down = e.target.closest('[data-midi-down]');
      if (down) {
        this._moveMidiTrack(midi, Number(down.dataset.midiDown), 1);
        this._syncModuleOptions(mod);
        return;
      }
      const mute = e.target.closest('[data-midi-mute]');
      if (mute) {
        const index = Number(mute.dataset.midiMute);
        const mutes = Array.isArray(mod.options?.trackMutes) ? mod.options.trackMutes.slice() : [];
        mutes[index] = !mutes[index];
        mod.options = { ...(mod.options || {}), trackMutes: mutes };
        this._mirrorBusToProject();
        mute.classList.toggle('active', mutes[index]);
        mute.classList.toggle('mute', mutes[index]);
        this._persist();
        return;
      }
      const solo = e.target.closest('[data-midi-solo]');
      if (solo) {
        const index = Number(solo.dataset.midiSolo);
        const solos = Array.isArray(mod.options?.trackSolos) ? mod.options.trackSolos.slice() : [];
        solos[index] = !solos[index];
        mod.options = { ...(mod.options || {}), trackSolos: solos };
        solo.classList.toggle('active', solos[index]);
        solo.classList.toggle('solo', solos[index]);
        this._persist();
      }
    });
    d.resetModuleOptionsBtn.addEventListener('click', () => {
      const mod = this._selected();
      if (!mod) return;
      const midiId = mod.options?.midiId;
      mod.options = midiId ? { midiId } : {};
      this._syncModuleOptions(mod);
      this._persist();
      this._toast('模块专属参数已恢复默认');
    });
    d.opacity.addEventListener('input', () => {
      const mod = this._selected();
      if (!mod) return;
      mod.opacity = clamp(Number(d.opacity.value) / 100, 0, 1);
      d.opacityOut.textContent = `${d.opacity.value}%`;
      this._persist();
    });
    for (const [input, out, key, scale] of [
      [d.bgOpacity, d.bgOpacityOut, 'bgOpacity', true],
      [d.chartOpacity, d.chartOpacityOut, 'chartOpacity', true],
      [d.rotation, d.rotationOut, 'rotation', false],
    ]) {
      if (!input) continue;
      input.addEventListener('input', () => {
        const mod = this._selected();
        if (!mod) return;
        const raw = Number(input.value);
        const value = Number.isFinite(raw) ? raw : 0;
        mod[key] = scale ? clamp(value / 100, 0, 1) : clamp(value, -180, 180);
        if (out) out.textContent = scale ? `${Math.round(value)}%` : `${Math.round(value)}°`;
        this._persist();
      });
    }
    d.moduleVisible.addEventListener('change', () => {
      const mod = this._selected();
      if (!mod) return;
      mod.hidden = !d.moduleVisible.checked;
      this.visualizer.syncOverlay();
      this._renderLibrary();
      this._persist();
    });
    for (const [input, key, min, max] of [
      [d.propX, 'x', 0, STAGE_W], [d.propY, 'y', 0, STAGE_H],
      [d.propW, 'w', 150, STAGE_W], [d.propH, 'h', 100, STAGE_H],
    ]) {
      input.addEventListener('change', () => {
        const mod = this._selected();
        if (!mod) return;
        let value = Number(input.value);
        if (!Number.isFinite(value)) { this._syncGeometryFields(mod); return; }
        if (key === 'w' || key === 'h') {
          const cap = key === 'w' ? MAX_MODULE_W : MAX_MODULE_H;
          value = clamp(value, min, Math.max(min, cap));
          mod[key] = Math.round(value);
          if (!moduleVisibleEnough(mod)) {
            const pos = clampModulePosition(mod, mod.x, mod.y);
            mod.x = Math.round(pos.x);
            mod.y = Math.round(pos.y);
          }
        } else {
          const pos = clampModulePosition(mod, key === 'x' ? value : mod.x, key === 'y' ? value : mod.y);
          mod.x = Math.round(pos.x);
          mod.y = Math.round(pos.y);
        }
        this.visualizer.syncOverlay();
        this._syncGeometryFields(mod);
        this._persist();
      });
    }

    // Export dialog.
    d.qualityGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-quality]');
      if (!btn) return;
      this.exportSettings.quality = Number(btn.dataset.quality);
      this._syncExportUI();
    });
    d.fpsSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-fps]');
      if (!btn) return;
      this.exportSettings.fps = Number(btn.dataset.fps);
      this._syncExportUI();
    });
    d.formatSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-format]');
      if (!btn) return;
      this.exportSettings.format = btn.dataset.format;
      this._syncExportUI();
    });
    d.bitrateSelect.addEventListener('change', () => {
      if (d.bitrateSelect.value === 'custom') {
        this._toggleExportAdvanced(true);
        d.bitrateInput.focus();
        d.bitrateInput.select();
        return;
      }
      this.exportSettings.bitrate = Number(d.bitrateSelect.value);
      this._syncExportUI();
      this._persist();
    });
    d.rangeSelect.addEventListener('change', () => {
      this.exportSettings.range = d.rangeSelect.value;
      this._syncExportUI();
    });
    d.exportAdvancedBtn.addEventListener('click', () => {
      this._toggleExportAdvanced(!this.exportSettings.advancedOpen);
    });
    d.exportAdvPager?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-export-page]');
      if (btn) this._setExportAdvPage(Number(btn.dataset.exportPage));
    });
    d.fakeHiresToggle?.addEventListener('change', () => {
      this.exportSettings.fakeHires = d.fakeHiresToggle.checked;
      if (this.exportSettings.fakeHires) this.exportSettings.sampleRate = 96000;
      this._syncExportUI();
      this._persist();
    });
    d.fakeDolbyToggle?.addEventListener('change', () => {
      this.exportSettings.fakeDolby = d.fakeDolbyToggle.checked;
      this._syncExportUI();
      this._persist();
    });
    d.hdrToggle?.addEventListener('change', () => {
      this.exportSettings.hdr = d.hdrToggle.checked;
      if (d.hdrToggle.checked && this.exportSettings.format !== 'mkv') {
        this.exportSettings.format = 'mkv';
        this._toast('HDR10 只输出 MKV，容器已切过去', 'info', 3600);
      }
      this._syncExportUI();
      this._persist();
    });
    d.bitDepthSelect?.addEventListener('change', () => {
      this.exportSettings.bitDepth = d.bitDepthSelect.value;
      this._persist();
    });
    d.exportWavBtn?.addEventListener('click', () => {
      this._exportAudioOnlyWav().catch((err) => this._toast(`音频导出失败：${err.message}`, 'error', 6000));
    });
    d.exportFlacBtn?.addEventListener('click', () => {
      this._exportAudioOnlyFlac().catch((err) => this._toast(`FLAC 导出失败：${err.message}`, 'error', 6000));
    });
    d.exportAdvancedReset.addEventListener('click', () => {
      const es = this.exportSettings;
      Object.assign(es, {
        fps: 60, bitrate: 24, encoder: 'auto', crf: 'auto', preset: 'medium', gop: 2,
        codec: this._defaultCodec(es.format),
        audioCodec: this._containerAudio(es.format)[0],
        audioBitrate: 192, sampleRate: 48000, fakeHires: false, fakeDolby: false, advPage: 1,
      });
      this._syncExportUI();
      this._persist();
    });
    d.fpsInput.addEventListener('change', () => {
      this.exportSettings.fps = clamp(Math.round(Number(d.fpsInput.value) || 60), 1, 240);
      this._syncExportUI();
      this._persist();
    });
    d.bitrateInput.addEventListener('change', () => {
      this.exportSettings.bitrate = clamp(Math.round(Number(d.bitrateInput.value) || 24), 1, 200);
      this._syncExportUI();
      this._persist();
    });
    d.codecSelect.addEventListener('change', () => {
      this.exportSettings.codec = d.codecSelect.value;
      this._syncExportUI();
      this._persist();
    });
    d.encoderSelect.addEventListener('change', () => {
      this.exportSettings.encoder = d.encoderSelect.value;
      this._syncExportUI();
      this._persist();
    });
    d.crfSelect.addEventListener('change', () => {
      this.exportSettings.crf = d.crfSelect.value;
      this._syncExportUI();
      this._persist();
    });
    d.presetSelect.addEventListener('change', () => {
      this.exportSettings.preset = d.presetSelect.value;
      this._syncExportUI();
      this._persist();
    });
    d.gopInput.addEventListener('change', () => {
      this.exportSettings.gop = clamp(Number(d.gopInput.value) || 2, 0.5, 10);
      this._syncExportUI();
      this._persist();
    });
    d.audioCodecSelect.addEventListener('change', () => {
      this.exportSettings.audioCodec = d.audioCodecSelect.value;
      this._syncExportUI();
      this._persist();
    });
    d.audioBitrateSelect.addEventListener('change', () => {
      this.exportSettings.audioBitrate = Number(d.audioBitrateSelect.value) || 192;
      this._syncExportUI();
      this._persist();
    });
    d.sampleRateSelect.addEventListener('change', () => {
      const value = Number(d.sampleRateSelect.value);
      this.exportSettings.sampleRate = EXPORT_SAMPLE_RATES.includes(value) ? value : 48000;
      this._syncExportUI();
      this._persist();
    });
    d.startExportBtn.addEventListener('click', () => this._startExport());
    d.cancelExportBtn.addEventListener('click', () => {
      if (this._exporter) {
        this._exporter.cancel();
        d.progressHint.textContent = '正在取消导出…';
        d.cancelExportBtn.disabled = true;
      }
    });
    document.getElementById('exportLogWindowBtn')?.addEventListener('click', () => {
      fetch('/api/log-open', { method: 'POST' }).catch(() => {});
    });
    $$('[data-close]').forEach((el) => {
      el.addEventListener('click', () => {
        const name = el.dataset.close;
        if (name === 'export' && this.state.exporting) return;
        this._closeModal(name);
      });
    });
    d.helpModal.addEventListener('click', (e) => {
      if (e.target === d.helpModal) this._closeModal('help');
    });
    d.exportModal.addEventListener('click', (e) => {
      if (e.target === d.exportModal && !this.state.exporting) this._closeModal('export');
    });

    window.addEventListener('resize', debounce(() => {
      this._applyResponsiveUI();
      this._drawSeekWave(this.audio.getTime());
      this._refreshBgPreview(true);
      this.visualizer?._resize();
    }, 120));
    document.getElementById('stageViewport').addEventListener('dblclick', (e) => {
      if (this.state.exporting) return;
      const box = e.target.closest('.module-box');
      if (box) return;
      this.visualizer.select(null);
    });

    this._bindColorPickerUI();
    this._bindAlphaColorInputs();
    this._bindShortcutUI();
    this._bindModuleMenuUI();
    this._bindWindowDrag();
    this._bindSettingsKeybindLabels();
    this._bindPanels();
    this._bindInfoAnimationUI();
    this._bindArchiveUI();
    this._bindTimeline();
  }

  _bindArchiveUI() {
    if (!this.dom.archiveSaveBtn) return;
    this.dom.archiveSaveBtn.addEventListener('click', () => this._saveArchive());
    this.dom.archiveExportBtn.addEventListener('click', () => this._saveArchive({ as: true }));
    this.dom.archiveImportBtn.addEventListener('click', () => this._pickArchive());
    this.dom.archiveFile.addEventListener('change', () => {
      const file = this.dom.archiveFile.files?.[0];
      this.dom.archiveFile.value = '';
      if (file) this._importArchive(file);
    });
    this.dom.layoutSlotSelect?.addEventListener('change', () => this._renderLayoutSlotInfo());
    this.dom.layoutSaveBtn?.addEventListener('click', () => this._saveLayoutSlot());
    this.dom.layoutLoadBtn?.addEventListener('click', () => this._loadLayoutSlot());
    this.dom.layoutExportBtn?.addEventListener('click', () => this._exportLayoutSlot());
    this.dom.layoutImportBtn?.addEventListener('click', () => this._openFilePicker(this.dom.layoutFile, 'layout'));
    this.dom.layoutFile?.addEventListener('change', () => {
      const file = this.dom.layoutFile.files?.[0];
      this.dom.layoutFile.value = '';
      if (file) this._importLayoutFile(file);
    });
    this._renderLayoutSlotInfo();
    this.dom.pluginInstallGithub?.addEventListener('click', () => this._installPlugin('github'));
    this.dom.pluginInstallPnpm?.addEventListener('click', () => this._installPlugin('pnpm'));
    this.dom.pluginList?.addEventListener('click', (e) => {
      if (e.target.closest('[data-addon-manager-install]')) {
        this._installAddonManager().catch(() => {});
      }
    });
    this.dom.pluginCheckUpdates?.addEventListener('click', () => this._checkPluginUpdates());
    this.dom.pluginImportLocal?.addEventListener('click', () => this._openFilePicker(this.dom.pluginFolder, 'plugin-folder', { directory: true }));
    $('#pluginDedupe')?.addEventListener('click', () => this._dedupePluginRecords({ silent: false }));
    $('#addonPackExport')?.addEventListener('click', () => this._exportAddonPack());
    $('#addonPackImport')?.addEventListener('click', () => this._openFilePicker($('#addonPackFile'), 'addonpack'));
    $('#addonPackFile')?.addEventListener('change', () => {
      const input = $('#addonPackFile');
      const file = input?.files?.[0];
      if (input) input.value = '';
      if (file) this._importAddonPackFile(file);
    });
    this.dom.pluginFolder?.addEventListener('change', () => {
      const files = Array.from(this.dom.pluginFolder.files || []);
      this.dom.pluginFolder.value = '';
      if (files.length) this._installLocalPluginFiles(files);
    });
    this.dom.pluginReloadAll?.addEventListener('click', async () => {
      this.dom.pluginStatus.textContent = '正在重新加载已启用插件…';
      await this._loadEnabledPlugins();
      this.dom.pluginStatus.textContent = '插件已重新加载';
    });
    this.dom.pluginList?.addEventListener('click', (e) => {
      const reveal = e.target.closest('[data-plugin-reveal]');
      if (reveal) {
        const input = this.dom.pluginList.querySelector(`[data-plugin-key="${CSS.escape(reveal.dataset.pluginReveal)}"][data-plugin-id="${CSS.escape(reveal.dataset.pluginId || '')}"]`);
        if (input) {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          reveal.textContent = show ? '隐藏' : '显示';
        }
        return;
      }
      const pick = e.target.closest('[data-plugin-image-pick]');
      if (pick) {
        this._openFilePicker(this.dom.pluginList.querySelector(`[data-plugin-image-file="${CSS.escape(pick.dataset.pluginImagePick)}"][data-plugin-id="${CSS.escape(pick.dataset.pluginId || '')}"]`), 'image');
        return;
      }
      const clear = e.target.closest('[data-plugin-image-clear]');
      if (clear) {
        const id = clear.dataset.pluginId;
        const key = clear.dataset.pluginImageClear;
        const values = this._pluginSettingsValues(id);
        if (values[key]) this._pluginAssetsApi(id).remove(values[key]);
        this._pluginSettingsSet(id, key, '');
        this._pluginNotifySettingsChanged(id, key);
        this._renderPluginManager();
        return;
      }
      const button = e.target.closest('[data-plugin-action]');
      if (!button) return;
      const id = button.dataset.pluginId;
      if (button.dataset.pluginAction === 'settings') {
        this._pluginSettingsOpenId = this._pluginSettingsOpenId === id ? null : id;
        this._renderPluginManager();
        return;
      }
      if (button.dataset.pluginAction === 'remove') this._removePlugin(id);
      else if (button.dataset.pluginAction === 'toggle') this._togglePlugin(id);
      else if (button.dataset.pluginAction === 'reload') {
        if (this._standaloneSettings) {
          this._notifyPluginsChanged();
          this.dom.pluginStatus.textContent = '已通知主窗口重载插件';
          return;
        }
        this._reloadPlugin(id).then(() => this._renderPluginManager());
      }
    });
    const savePluginSetting = (input) => {
      const id = input.dataset.pluginId;
      const key = input.dataset.pluginKey;
      const record = this._pluginRecords().find((item) => item.id === id);
      const schema = this._pluginSettingsSchema(record).find((item) => item.key === key);
      if (!schema) return;
      let value;
      if (schema.type === 'toggle') value = !!input.checked;
      else if (schema.type === 'number' || schema.type === 'range') value = clamp(Number(input.value), schema.min ?? -99999, schema.max ?? 99999);
      else if (schema.type === 'color') value = normalizeHexInput(input.dataset.color8 || input.value, schema.default);
      else value = String(input.value).slice(0, Number(schema.maxLength) || (schema.type === 'textarea' ? 2000 : 200));
      this._pluginSettingsSet(id, key, value);
      this._pluginNotifySettingsChanged(id, key);
      if (schema.type === 'range') {
        const output = this.dom.pluginList.querySelector(`[data-plugin-output="${CSS.escape(key)}"][data-plugin-id="${CSS.escape(id)}"]`);
        if (output) output.textContent = `${this._formatStepValue(value, schema.step)}${schema.unit || ''}`;
      }
    };
    this.dom.pluginList?.addEventListener('input', (e) => {
      const input = e.target.closest('[data-plugin-key]');
      if (input) savePluginSetting(input);
    });
    this.dom.pluginList?.addEventListener('change', async (e) => {
      const fileInput = e.target.closest('[data-plugin-image-file]');
      if (fileInput) {
        const file = fileInput.files?.[0];
        const id = fileInput.dataset.pluginId;
        const key = fileInput.dataset.pluginImageFile;
        if (file) {
          try {
            const dataUrl = await this._imageFileToDataUrl(file);
            const values = this._pluginSettingsValues(id);
            if (values[key]) this._pluginAssetsApi(id).remove(values[key]);
            const ref = this._pluginAssetPut(id, dataUrl);
            this._pluginSettingsSet(id, key, ref);
            this._pluginNotifySettingsChanged(id, key);
            this._renderPluginManager();
          } catch (err) {
            this._toast(`图片读取失败：${err.message}`, 'error', 4200);
          }
        }
        fileInput.value = '';
        return;
      }
      const input = e.target.closest('[data-plugin-key]');
      if (input) savePluginSetting(input);
    });
    this._renderPluginManager();
    this.dom.savePathInput.addEventListener('change', () => {
      this.state.settings.savePath = this.dom.savePathInput.value.trim();
      this._notifyNativePaths();
      this._persist();
    });
    this.dom.exportPathInput.addEventListener('change', () => {
      this.state.settings.exportPath = this.dom.exportPathInput.value.trim();
      this._notifyNativePaths();
      this._persist();
    });
    this.dom.autoSaveIntervalInput?.addEventListener('change', () => {
      const value = clamp(Number(this.dom.autoSaveIntervalInput.value) || 360, 10, 86400);
      this.state.settings.autoSaveInterval = Math.round(value);
      this.dom.autoSaveIntervalInput.value = String(this.state.settings.autoSaveInterval);
      this._persist();
      this._scheduleAutoSave();
      this._toast(`自动存档间隔 · ${this.state.settings.autoSaveInterval} 秒`, '', 2400);
    });
    this.dom.restoreAutosaveToggle?.addEventListener('change', () => {
      this.state.settings.restoreAutosave = this.dom.restoreAutosaveToggle.checked;
      this._persist();
      this._toast(
        this.state.settings.restoreAutosave ? '下次启动将恢复上一次自动存档' : '下次启动将不再恢复关闭时的状态',
        'success',
        3000,
      );
    });
    this.dom.uiFont?.addEventListener('change', () => this._applyUiFont(this.dom.uiFont.value));
    this.dom.uiFontReset?.addEventListener('click', () => this._applyUiFont('default'));
    this.dom.savePathBrowse.addEventListener('click', () => this._chooseFolder('save'));
    this.dom.exportPathBrowse.addEventListener('click', () => this._chooseFolder('export'));
    this.dom.savePathView.addEventListener('click', () => this._openFolder('save'));
    this.dom.exportPathView.addEventListener('click', () => this._openFolder('export'));
    this.dom.animScriptApply.addEventListener('click', () => this._applyAnimationScript());
    this.dom.animScriptImport.addEventListener('click', () => this._openFilePicker(this.dom.animScriptFile, 'animation'));
    this.dom.animScriptFile.addEventListener('change', async () => {
      const file = this.dom.animScriptFile.files?.[0];
      this.dom.animScriptFile.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const trimmed = text.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          let payload;
          try { payload = JSON.parse(trimmed); } catch (err) { throw new Error(`JSON 解析失败：${err.message}`); }
          const cues = Array.isArray(payload) ? payload : payload?.cues;
          if (!Array.isArray(cues) || !cues.length) throw new Error('JSON 中没有动画动作');
          this._pushAnimationHistory();
          this.state.animationCues = cues.map((cue) => ({
            ...cue,
            id: cue?.id || uid('cue'),
            time: Math.max(0, Number(cue?.time) || 0),
            duration: Math.max(0, Number(cue?.duration) || 0),
            params: cue?.params && typeof cue.params === 'object' ? cue.params : {},
          })).sort((a, b) => a.time - b.time);
          this.dom.animScript.value = serializeAnimationCues(this.state.animationCues);
          this._renderAnimationCues();
          this._persist();
          this._toast(`已载入动画 JSON · ${this.state.animationCues.length} 个动作`, 'success');
          return;
        }
        this.dom.animScript.value = text;
        this._applyAnimationScript();
      } catch (err) {
        this._toast(`动画脚本读取失败：${err.message}`, 'error');
      }
    });
    this.dom.animScriptExport.addEventListener('click', () => this._exportAnimationScript());
    this.dom.fileAnimExportBtn.addEventListener('click', () => this._exportAnimationScript());
    this.dom.fileAnimImportBtn.addEventListener('click', () => this._openFilePicker(this.dom.animScriptFile, 'animation'));
    this.dom.animScript.value = serializeAnimationCues(this.state.animationCues || []);
  }

  _bindConfirmUI() {
    this.dom.confirmOk?.addEventListener('click', () => this._closeConfirm(true));
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-confirm-cancel]')) this._closeConfirm(false);
    });
    document.addEventListener('keydown', (e) => {
      if (!this.dom.confirmModal || this.dom.confirmModal.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this._closeConfirm(false);
      }
    }, true);
  }

  _showConfirm(message, { title = '确认操作', confirmText = '确认恢复', cancelText = '取消' } = {}) {
    if (!this.dom.confirmModal) return Promise.resolve(false);
    // A newer request supersedes a modal that is still waiting for an answer.
    if (this._confirmResolve) {
      const previous = this._confirmResolve;
      this._confirmResolve = null;
      previous(false);
    }
    this.dom.confirmMessage.textContent = message;
    const titleEl = this.dom.confirmModal.querySelector('#confirmTitle');
    if (titleEl) titleEl.textContent = title;
    const ok = this.dom.confirmModal.querySelector('[data-confirm-ok]');
    if (ok) ok.textContent = confirmText;
    for (const btn of this.dom.confirmModal.querySelectorAll('[data-confirm-cancel]')) {
      if (btn.classList.contains('btn')) btn.textContent = cancelText;
    }
    this.dom.confirmModal.classList.remove('hidden');
    return new Promise((resolve) => {
      this._confirmResolve = resolve;
      requestAnimationFrame(() => this.dom.confirmOk?.focus());
    });
  }

  _closeConfirm(value) {
    if (!this.dom.confirmModal || this.dom.confirmModal.classList.contains('hidden')) return;
    this.dom.confirmModal.classList.add('hidden');
    if (value) this.sfx?.play('confirm');
    const resolve = this._confirmResolve;
    this._confirmResolve = null;
    if (resolve) resolve(!!value);
  }

  _bindAboutUI() {
    if (this.dom.appVersionText) this.dom.appVersionText.textContent = APP_VERSION_TAG;
    if (this.dom.appBuildText) this.dom.appBuildText.textContent = `${APP_CHANNEL.replace(/_/g, ' ')} · ${APP_BUILD}`;
    if (this.dom.appRuntimeText) this.dom.appRuntimeText.textContent = this._isNative ? '桌面应用 (WebView2)' : '浏览器预览';
    if (this.dom.autoUpdateToggle) {
      this.dom.autoUpdateToggle.checked = this.state.settings.autoUpdate === true;
      this.dom.autoUpdateToggle.addEventListener('change', () => {
        this.state.settings.autoUpdate = this.dom.autoUpdateToggle.checked;
        this._persist();
        if (this._isNative && this._standaloneSettings) {
          try {
            window.chrome.webview.postMessage({ action: 'settings-updated', settings: this.state.settings, keybinds: this.keybinds });
          } catch { /* bridge is optional */ }
        }
      });
    }
    this.dom.checkUpdateBtn?.addEventListener('click', () => { this._checkAppUpdate().catch(() => {}); });
    this.dom.updateChannelSwitch?.addEventListener('click', (e) => {
      const button = e.target.closest('[data-channel]');
      if (!button) return;
      this._requestChannelSwitch(button.dataset.channel);
    });
    this.dom.channelSwitchConfirm?.addEventListener('click', () => { this._confirmChannelSwitch().catch(() => {}); });
    this._syncUpdateUI();
    this.dom.aboutDeveloperBtn?.addEventListener('click', () => this._openModal('developer'));
    this.dom.aboutRepositoryBtn?.addEventListener('click', () => {
      this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary');
    });
    this.dom.aboutAfdianBtn?.addEventListener('click', () => {
      this._openExternal('https://afdian.com/a/tatsukini2333');
    });
    this.dom.aboutUnifansBtn?.addEventListener('click', () => {
      this._openExternal('https://app.unifans.io/c/tatsukini2333');
    });
    this.dom.developerSiteBtn?.addEventListener('click', () => {
      this._openExternal('https://space.bilibili.com/3546631108561311');
    });
    this.dom.aboutLicensesBtn?.addEventListener('click', () => {
      this._renderLicenses();
      this._openModal('licenses');
    });    this.dom.licenseList?.addEventListener('click', (e) => {
      const link = e.target.closest('a[href]');
      if (!link) return;
      e.preventDefault();
      this._openExternal(link.href);
    });
  }

  /** 原生菜单栏 / 托盘菜单下发的通用命令。 */
  _runAppCommand(command) {
    switch (command) {
      case 'new-archive': this._newArchiveFlow(); break;
      case 'open-archive': this._pickArchive(); break;
      case 'save-archive': this._saveArchive(); break;
      case 'import-audio': this._openFilePicker(this.dom.audioFile, 'audio'); break;
      case 'import-midi': this._openFilePicker(this.dom.midiFile, 'midi', { multiple: true }); break;
      case 'import-layout': this.dom.layoutImportBtn?.click(); break;
      case 'export-layout': this.dom.layoutExportBtn?.click(); break;
      case 'export-video': this._openExport(); break;
      case 'export-animation': this._exportAnimationScript(); break;
      case 'import-animation': this._openFilePicker(this.dom.animScriptFile, 'animation'); break;
      case 'editing-toggle': this._setEditing(!this.state.settings.editing); break;
      case 'snap-toggle': this._setSnap(!this.state.settings.snap); break;
      case 'loop-toggle': this._toggleLoop(); break;
      case 'focus-toggle': this._toggleFocus(); break;
      case 'timeline-toggle': this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false)); break;
      case 'keyframes-open': this._showKeyframeRack(); break;
      case 'add-action': this._openActionBuilder('effect'); break;
      case 'animation-undo': this._undoAnimation(); break;
      case 'animation-redo': this._redoAnimation(); break;
      case 'reset-panels': this._resetPanels(); break;
      case 'shortcuts': this._openShortcuts(); break;
      case 'help': this._openModal('help'); break;
      case 'check-update': this._checkAppUpdate().catch(() => {}); break;
      case 'plugins-refresh':
        this._reloadPluginsFromStorage().catch((err) => this._toast(`插件重载失败：${err.message}`, 'error', 4200));
        break;
      case 'open-wiki':
        this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/wiki');
        break;
      case 'open-issues':
        this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/issues');
        break;
      case 'open-repository':
        this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary');
        break;
      case 'open-afdian': this._openExternal('https://afdian.com/a/tatsukini2333'); break;
      case 'open-bilibili': this._openExternal('https://space.bilibili.com/3546631108561311'); break;
      default: break;
    }
  }

  _openExternal(url) {
    try {
      if (this._isNative && window.chrome?.webview) {
        window.chrome.webview.postMessage({ action: 'open-external', url });
        return;
      }
    } catch { /* fall through */ }
    window.open(url, '_blank', 'noopener');
  }

  _renderLicenses() {
    if (!this.dom.licenseList) return;
    const items = [
      {
        name: 'NEON//SCOPE（本程序）',
        copyright: 'Copyright © 2026 Tatsukini.',
        license: '以 GNU Affero General Public License v3.0 或更高版本发布（AGPL-3.0-or-later）。通过网络提供修改后的版本时，须向使用者提供对应源代码。',
        source: 'https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary',
        doc: 'https://www.gnu.org/licenses/agpl-3.0.html',
      },
      {
        name: '.NET Runtime / Windows Forms / ASP.NET Core',
        copyright: 'Copyright © .NET Foundation and contributors.',
        license: 'Licensed under the MIT License.',
        source: 'https://github.com/dotnet/runtime',
        doc: 'https://github.com/dotnet/runtime/blob/main/LICENSE.TXT',
      },
      {
        name: 'Microsoft.Web.WebView2 SDK',
        copyright: 'Copyright © Microsoft Corporation.',
        license: 'Licensed under the BSD 3-Clause License.',
        source: 'https://learn.microsoft.com/microsoft-edge/webview2/',
        doc: 'https://github.com/MicrosoftEdge/WebView2Samples/blob/main/LICENSE.txt',
      },
      {
        name: 'FFmpeg（可选外部组件）',
        copyright: 'Copyright © FFmpeg developers.',
        license: '通常以 LGPL 2.1+ 分发；具体取决于所使用的构建。本程序不捆绑 FFmpeg。',
        source: 'https://ffmpeg.org/',
        doc: 'https://ffmpeg.org/legal.html',
      },
    ];
    this.dom.licenseList.innerHTML = items.map((item) => `
      <div class="license-item">
        <div class="license-name">${item.name}</div>
        <div>
          <div class="license-copy">${item.copyright}<br>${item.license}</div>
          <div class="license-links">
            <a href="${item.source}" target="_blank" rel="noopener">查看来源网站</a>
            <a href="${item.doc}" target="_blank" rel="noopener">查看许可文档</a>
          </div>
        </div>
      </div>`).join('');
  }

  _appVersionTuple(tag) {
    const text = String(tag || '').trim();
    const base = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(text);
    if (!base) return null;
    const date = /_(\d{3,4})(?=_|$)/.exec(text.slice(base[0].length));
    const num = /_num\.(\d+)/i.exec(text);
    const hotfix = /_hotfix(\d+)/i.exec(text);
    const tail = /_(\d+)$/.exec(text);
    return [
      Number(base[1]), Number(base[2]), Number(base[3]),
      Number(date?.[1] || 0),
      Number(num?.[1] || 0),
      Number(hotfix?.[1] || 0),
      Number(tail?.[1] || 0),
    ];
  }

  _compareAppVersions(a, b) {
    const left = this._appVersionTuple(a);
    const right = this._appVersionTuple(b);
    if (left && right) {
      for (let i = 0; i < left.length; i += 1) {
        if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
      }
      return 0;
    }
    return String(a || '').localeCompare(String(b || ''), 'en', { numeric: true, sensitivity: 'base' });
  }

  _currentChannel() {
    return APP_CHANNELS[this.state.settings.updateChannel] || APP_CHANNELS.canary;
  }

  _channelRisks(target) {
    const items = [];
    if (target === 'stable') {
      items.push({ tone: 'fatal', text: '正式版可能无法识别 Canary 新增的模块类型、选项和设置项；未备份的工程内容会在打开或保存时被丢弃。' });
      items.push({ tone: 'fatal', text: '依赖 Canary 新 API 的插件在正式版中会加载失败并被停用。' });
      items.push({ tone: 'fatal', text: '切换会替换当前 EXE 并重启应用；请先保存正在编辑的工程。' });
      items.push({ tone: 'warn', text: '正式版更新频率更低，你正在使用的 Canary 新功能可能暂时缺失。' });
    } else {
      items.push({ tone: 'fatal', text: 'Canary 可能随时调整存档结构，在 Canary 保存的工程可能无法再被正式版正确打开。' });
      items.push({ tone: 'fatal', text: 'Canary 包含测试中的功能，可能崩溃或影响正在进行的导出。' });
      items.push({ tone: 'warn', text: '插件可能依赖即将变化的 API，升级前建议确认插件兼容性。' });
    }
    items.push({ tone: 'warn', text: '切换会下载约 90 MB 的安装包并重启应用；自动更新、插件与其它本机设置会保留。' });
    items.push({ tone: 'warn', text: 'GitHub 下载可能受网络或接口限流影响；失败时可用发布页手动下载。' });
    return items;
  }

  async _githubJson(url) {
    const headers = { Accept: 'application/vnd.github+json' };
    let response = null;
    try { response = await fetch(url, { cache: 'no-store', headers }); } catch { response = null; }
    if (!response || !response.ok) {
      response = await this._pluginProxyFetch(url, { headers, timeout: 20000 });
    }
    if (!response.ok) {
      if (response.status === 404) throw new Error('目标通道还没有发布版本');
      throw new Error(response.status === 403 || response.status === 429
        ? `GitHub API 限流 (HTTP ${response.status})，请稍后再试`
        : `GitHub API 请求失败 (HTTP ${response.status})`);
    }
    const data = await response.json().catch(() => null);
    if (!data || typeof data !== 'object') throw new Error('GitHub 返回了无法识别的数据');
    return data;
  }

  async _channelLatestRelease(channelId) {
    const channel = APP_CHANNELS[channelId] || APP_CHANNELS.canary;
    const release = await this._githubJson(`https://api.github.com/repos/${channel.repo}/releases/latest`);
    if (typeof release.tag_name !== 'string') throw new Error('目标通道还没有发布版本');
    return release;
  }

  _syncUpdateUI() {
    const channel = this._currentChannel();
    if (this.dom.autoUpdateToggle) this.dom.autoUpdateToggle.checked = this.state.settings.autoUpdate === true;
    if (this.dom.updateChannelSwitch) {
      for (const button of this.dom.updateChannelSwitch.querySelectorAll('[data-channel]')) {
        button.classList.toggle('active', button.dataset.channel === channel.id);
        button.setAttribute('aria-pressed', button.dataset.channel === channel.id ? 'true' : 'false');
      }
    }
    if (this.dom.updateChannelHint) {
      this.dom.updateChannelHint.textContent = `${channel.label}：${channel.summary}`;
    }
  }

  _requestChannelSwitch(target) {
    const next = APP_CHANNELS[target];
    const current = this._currentChannel();
    if (!next || next.id === current.id) return;
    this._pendingChannelTarget = next.id;
    if (this.dom.channelSwitchTitle) this.dom.channelSwitchTitle.textContent = `切换到${next.label}通道`;
    if (this.dom.channelSwitchIntro) {
      this.dom.channelSwitchIntro.textContent = `当前通道：${current.label}。${next.summary}切换前会自动把当前工程与设置备份为 JSON。`;
    }
    if (this.dom.channelRiskList) {
      this.dom.channelRiskList.innerHTML = this._channelRisks(next.id).map((item) => (
        `<li class="${item.tone === 'fatal' ? 'risk-fatal' : 'risk-warn'}"><b>${item.tone === 'fatal' ? '致命风险' : '注意'}</b><span>${item.text}</span></li>`
      )).join('');
    }
    this._openModal('channelSwitch');
  }

  async _confirmChannelSwitch() {
    const target = this._pendingChannelTarget;
    const next = APP_CHANNELS[target];
    if (!next) return;
    this._closeModal('channelSwitch');
    this._pendingChannelTarget = null;
    const from = this._currentChannel();
    const status = (text) => {
      if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = text;
    };
    status(`正在准备切换到${next.label}…`);
    const backupPath = await this._backupProjectForChannelSwitch(from.id, next.id);
    this.state.settings.updateChannel = next.id;
    this._persist();
    this._syncUpdateUI();
    if (this._isNative) {
      try {
        window.chrome.webview.postMessage({ action: 'settings-updated', settings: this.state.settings, keybinds: this.keybinds });
      } catch { /* bridge is optional */ }
    }
    try {
      const release = await this._channelLatestRelease(next.id);
      const latestTag = release.tag_name;
      const asset = (release.assets || []).find((item) => /\.exe$/i.test(String(item.name || '')));
      const pageUrl = release.html_url ||
        `https://github.com/${next.repo}/releases/tag/${encodeURIComponent(latestTag)}`;
      this._pendingAppUpdate = {
        tag: latestTag,
        name: asset?.name || '',
        url: asset?.browser_download_url || '',
        size: Number(asset?.size) || 0,
        pageUrl,
        channel: next.id,
      };
      safeStore(CHANNEL_SWITCH_KEY, JSON.stringify({
        from: from.id,
        to: next.id,
        at: Date.now(),
        version: APP_VERSION_TAG,
        targetTag: latestTag,
        backupPath,
        notified: false,
      }));
      status(`正在下载${next.label} ${latestTag}…`);
      await this._downloadAppUpdate();
    } catch (err) {
      status(`切换失败：${err.message}`);
      this._toast(`切换通道失败：${err.message}`, 'error', 5200);
    }
  }

  async _backupProjectForChannelSwitch(from, to) {
    let project = {};
    try { project = JSON.parse(safeRead(STORAGE_KEY) || '{}'); } catch { project = {}; }
    const snapshot = {
      app: 'NEON//SCOPE',
      createdAt: new Date().toISOString(),
      from,
      to,
      version: APP_VERSION_TAG,
      settings: this.state.settings,
      keybinds: this.keybinds,
      exportSettings: this.exportSettings,
      project,
    };
    const json = JSON.stringify(snapshot);
    if (this._isNative) {
      try {
        const reply = await this._nativeRequest(
          { action: 'app-channel-backup', from, to, payload: json },
          'channel-backup-done',
          'channel-backup-error',
          8000,
        );
        if (reply?.path) return reply.path;
      } catch (err) {
        this._toast(`工程备份失败：${err.message}`, 'error', 5200);
      }
      return '';
    }
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `neon-scope-${from}-to-${to}-${Date.now()}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return anchor.download;
    } catch {
      return '';
    }
  }

  _nativeRequest(payload, okAction, errorAction, timeout = 6000) {
    if (!this._isNative || !window.chrome?.webview) return Promise.reject(new Error('桌面桥不可用'));
    this._nativeReplies = this._nativeReplies || new Map();
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject };
      entry.timer = setTimeout(() => {
        this._nativeReplies.delete(okAction);
        if (errorAction) this._nativeReplies.delete(errorAction);
        reject(new Error('等待桌面响应超时'));
      }, timeout);
      this._nativeReplies.set(okAction, { ...entry, ok: true });
      if (errorAction) this._nativeReplies.set(errorAction, { ...entry, ok: false });
      try {
        window.chrome.webview.postMessage(payload);
      } catch (err) {
        clearTimeout(entry.timer);
        this._nativeReplies.delete(okAction);
        if (errorAction) this._nativeReplies.delete(errorAction);
        reject(err);
      }
    });
  }

  _resolveNativeRequest(data) {
    const waiter = this._nativeReplies?.get(data?.action);
    if (!waiter) return false;
    clearTimeout(waiter.timer);
    this._nativeReplies.delete(data.action);
    const other = data.action === 'channel-backup-done' ? 'channel-backup-error' : 'channel-backup-done';
    this._nativeReplies.delete(other);
    if (waiter.ok) waiter.resolve(data);
    else waiter.reject(new Error(data?.message || '桌面操作失败'));
    return true;
  }

  async _checkAppUpdate({ auto = false } = {}) {
    if (this._appUpdateBusy) return;
    this._appUpdateBusy = true;
    const status = (text) => {
      if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = text;
    };
    if (this.dom.checkUpdateBtn) this.dom.checkUpdateBtn.disabled = true;
    const channel = this._currentChannel();
    status(`正在检查${channel.label}更新…`);
    try {
      const latest = await this._channelLatestRelease(channel.id);
      const latestTag = latest.tag_name;
      const sameBuildChannel = channel.id === APP_CHANNEL_KIND;
      const newer = this._compareAppVersions(latestTag, APP_VERSION_TAG) > 0;
      if (latestTag === APP_VERSION_TAG || (sameBuildChannel && !newer)) {
        status(`已是最新版本 · ${APP_VERSION_TAG}`);
        this._pendingAppUpdate = null;
        this._appUpdateNotifiedTag = null;
        if (!auto) this._toast('当前已是最新版本', 'success', 2600);
        return;
      }
      if (auto && !sameBuildChannel) {
        // The channel preference changed but the switch has not been installed yet;
        // never auto-replace the running channel in the background.
        status(`已选择${channel.label}通道，请手动检查更新完成切换`);
        return;
      }
      const asset = (latest.assets || []).find((item) => /\.exe$/i.test(String(item.name || '')));
      const pageUrl = latest.html_url ||
        `https://github.com/${channel.repo}/releases/tag/${encodeURIComponent(latestTag)}`;
      this._pendingAppUpdate = {
        tag: latestTag,
        name: asset?.name || '',
        url: asset?.browser_download_url || '',
        size: Number(asset?.size) || 0,
        pageUrl,
        channel: channel.id,
      };
      status(`发现${channel.label}新版本 ${latestTag}`);
      if (auto) {
        if (this._appUpdateNotifiedTag === latestTag) return;
        this._appUpdateNotifiedTag = latestTag;
        this._toast(`发现${channel.label}新版本 ${latestTag}，正在后台下载…`, 'info', 4200);
        await this._downloadAppUpdate();
        return;
      }
      const accepted = await this._showConfirm(
        `发现${channel.label}新版本 ${latestTag}（当前 ${APP_VERSION_TAG}）。现在下载并安装吗？`,
        { title: '软件更新', confirmText: '下载更新', cancelText: '稍后' },
      );
      if (accepted) await this._downloadAppUpdate();
      else status('已取消更新');
    } catch (err) {
      status(`检查失败：${err.message}`);
      if (!auto) this._toast(`检查更新失败：${err.message}`, 'error', 5200);
    } finally {
      this._appUpdateBusy = false;
      if (this.dom.checkUpdateBtn) this.dom.checkUpdateBtn.disabled = false;
    }
  }

  async _downloadAppUpdate() {
    const pending = this._pendingAppUpdate;
    if (!pending) return;
    if (!this._isNative || !pending.url) {
      this._openExternal(pending.pageUrl);
      if (this.dom.updateStatusText) {
        this.dom.updateStatusText.textContent = pending.url ? '请在发布页下载新版本' : '该版本没有可下载的 EXE，已打开发布页';
      }
      return;
    }
    this._appUpdateDownloadingTag = pending.tag;
    if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `正在下载 ${pending.tag}…`;
    try {
      window.chrome.webview.postMessage({
        action: 'app-update-download',
        url: pending.url,
        tag: pending.tag,
        name: pending.name,
        size: pending.size,
      });
    } catch { /* bridge is optional */ }
  }

  _onAppUpdateProgress(data) {
    if (!this.dom.updateStatusText) return;
    const percent = Number(data?.percent);
    const tag = data?.tag || this._appUpdateDownloadingTag || '';
    this.dom.updateStatusText.textContent = Number.isFinite(percent)
      ? `正在下载 ${tag} ${Math.round(clamp(percent, 0, 100))}%`
      : `正在下载 ${tag}…`;
  }

  async _onAppUpdateDownloaded(data) {
    const tag = data?.tag || this._pendingAppUpdate?.tag || '';
    this._appUpdateDownloadingTag = '';
    if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `更新已下载 · ${tag}`;
    this._toast(`更新已下载 · ${tag}`, 'success', 4200);
    const restart = await this._showConfirm(
      `新版本 ${tag} 已下载完成。立即重启并安装吗？应用会关闭，替换为新版本后自动重新启动。`,
      { title: '安装更新', confirmText: '立即重启安装', cancelText: '稍后手动重启' },
    );
    if (!restart) {
      if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = '更新已下载，再次检查更新即可安装';
      return;
    }
    try { window.chrome.webview.postMessage({ action: 'app-update-apply', tag }); } catch { /* bridge is optional */ }
  }

  _onAppUpdateError(data) {
    const message = data?.message || '下载更新失败';
    this._appUpdateDownloadingTag = '';
    if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `更新失败：${message}`;
    this._toast(`更新失败：${message}`, 'error', 5200);
  }

  _openStageWindow() {
    if (this._isNative) {
      try { window.chrome.webview.postMessage({ action: 'open-stage-window' }); } catch { /* noop */ }
    } else {
      const win = window.open(`${location.origin}/?stage=1`, 'neon-stage', 'width=1280,height=720');
      if (!win) this._toast('舞台窗口被浏览器拦截，请允许弹出窗口', 'error');
    }
    this._initStageBroadcast();
  }

  _initStageBroadcast() {
    if (this._stageChannel) return;
    try {
      this._stageChannel = new BroadcastChannel('neon-scope-stage-v1');
      this._stageLastSeen = 0;
      this._stageChannel.onmessage = (event) => {
        const data = event.data;
        if (data?.type === 'stage-ready' || data?.type === 'stage-heartbeat') {
          this._stageLastSeen = performance.now();
          this._startStageFrames();
        }
      };
      this._stageWatch = setInterval(() => {
        if (!this._stageLastSeen) return;
        if (performance.now() - this._stageLastSeen > 3200) this._stopStageFrames();
      }, 900);
    } catch { /* BroadcastChannel is optional */ }
  }

  _startStageFrames() {
    if (this._stageTimer || !this._stageChannel) return;
    const off = document.createElement('canvas');
    off.width = 960;
    off.height = 540;
    const offCtx = off.getContext('2d');
    let busy = false;
    this._stageTimer = setInterval(() => {
      if (busy || !this.visualizer?.canvas) return;
      busy = true;
      try {
        offCtx.drawImage(this.visualizer.canvas, 0, 0, off.width, off.height);
        off.toBlob((blob) => {
          busy = false;
          if (!blob || !this._stageChannel) return;
          this._stageChannel.postMessage({ type: 'frame', blob, time: this.audio.getTime() });
        }, 'image/jpeg', 0.78);
      } catch {
        busy = false;
      }
    }, 105);
  }

  _stopStageFrames() {
    if (this._stageTimer) clearInterval(this._stageTimer);
    this._stageTimer = null;
    this._stageLastSeen = 0;
  }

  _bindTimeline() {
    if (!this.dom.timelinePanel) return;
    this._timelineZoom = 1;
    this._timelineYScale = this.timelineState.yScale || 1;
    this._timelineHome = { parent: this.dom.timelinePanel.parentNode, next: this.dom.timelinePanel.nextSibling };
    this._tlSelectedId = null;
    this._timelineScrubbing = false;
    this._animUndoStack = [];
    this._animRedoStack = [];
    this._pendingCueDelete = null;
    this._timelineSnap = this.state.settings.snap !== false;
    this.dom.timelineSnap.checked = this._timelineSnap;
    this._timelineAlign = this.timelineState.align !== false;
    if (this.dom.timelineAlign) this.dom.timelineAlign.checked = this._timelineAlign;
    this._tlPps = 1;
    this._tlDuration = 1;
    this.dom.timelineToggle.addEventListener('click', () => {
      this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false));
    });
    this.dom.timelineZoomOut.addEventListener('click', () => {
      this._timelineZoom = clamp(this._timelineZoom - 0.25, 0.5, 4);
      this._renderTimeline();
    });
    this.dom.timelineZoomIn.addEventListener('click', () => {
      this._timelineZoom = clamp(this._timelineZoom + 0.25, 0.5, 4);
      this._renderTimeline();
    });
    this.dom.timelineAddCue.addEventListener('click', () => this._openActionBuilder('effect'));
    this.dom.timelinePanel.addEventListener('wheel', (e) => {
      const scroll = this.dom.timelineScroll;
      const zoomMod = e.ctrlKey && e.shiftKey;
      if (!zoomMod && !e.altKey) {
        // Plain wheel pans the visible time range instead of scrolling vertically.
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroll.clientWidth : 1;
        const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
        if (!delta) return;
        e.preventDefault();
        const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
        scroll.scrollLeft = clamp(scroll.scrollLeft + delta, 0, max);
        return;
      }
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      if (zoomMod) {
        const scroll = this.dom.timelineScroll;
        const rect = scroll.getBoundingClientRect();
        const localX = clamp(e.clientX - rect.left, 0, rect.width);
        const anchorTime = (scroll.scrollLeft + localX) / (this._tlPps || 1);
        this._timelineZoom = clamp((this._timelineZoom || 1) * factor, 0.5, 4);
        this._renderTimeline();
        requestAnimationFrame(() => {
          scroll.scrollLeft = Math.max(0, anchorTime * (this._tlPps || 1) - localX);
        });
      } else {
        this._timelineYScale = clamp((this._timelineYScale || 1) * factor, 0.6, 3);
        this.timelineState.yScale = this._timelineYScale;
        this._persist();
        this._renderTimeline();
        requestAnimationFrame(() => { this.dom.timelineScroll.scrollTop = 0; });
      }
    }, { passive: false });
    this.dom.timelineScroll.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.tl-bar')) return;
      this._timelineScrubbing = true;
      this._seekFromTimeline(e.clientX);
    });
    document.addEventListener('pointermove', (e) => {
      if (this._timelineScrubbing) this._seekFromTimeline(e.clientX);
    });
    document.addEventListener('pointerup', () => { this._timelineScrubbing = false; });
    this.dom.stageDetachBtn.addEventListener('click', () => this._openStageWindow());
    this._initStageBroadcast();
    this.dom.timelineContent.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this._openTimelineMenu(e);
    });
    this.dom.timelineMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.dom.timelineMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-timeline-menu]');
      if (!btn) return;
      this._runTimelineMenuAction(btn.dataset.timelineMenu);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#timelineMenu')) this._closeTimelineMenu();
    });
    this.dom.timelineContent.addEventListener('click', (e) => {
      const del = e.target.closest('.tl-del');
      if (!del) return;
      e.preventDefault();
      e.stopPropagation();
      const guard = this._delPointer;
      this._delPointer = null;
      if (guard && Math.hypot(e.clientX - guard.x, e.clientY - guard.y) > 4) return;
      // Defer so a double-click (edit gesture) cancels the delete instead of
      // silently removing the cue from under the second click.
      if (e.detail > 1) return;
      this._cancelPendingCueDelete();
      const cueId = del.dataset.cueId;
      const timer = setTimeout(() => {
        if (this._pendingCueDelete?.timer !== timer) return;
        this._pendingCueDelete = null;
        if (!this.state.animationCues.some((cue) => cue.id === cueId)) return;
        this._pushAnimationHistory();
        this.state.animationCues = this.state.animationCues.filter((cue) => cue.id !== cueId);
        if (this._tlSelectedId === cueId) this._tlSelectedId = null;
        this._renderAnimationCues();
        this._persist();
      }, 280);
      this._pendingCueDelete = { timer, cueId };
    });
    this.dom.timelineContent.addEventListener('dblclick', (e) => {
      this._cancelPendingCueDelete();
      const bar = e.target.closest('.tl-bar');
      if (bar) {
        const cue = this.state.animationCues.find((item) => item.id === bar.dataset.cueId);
        if (cue) {
          this._selectTimelineCue(cue.id);
          this._openActionBuilder(cue.type, cue);
        }
        return;
      }
      const rect = this.dom.timelineContent.getBoundingClientRect();
      const time = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * (this._tlDuration || 0);
      this._openActionBuilder('effect', null, time);
    });
    this.dom.timelineSelStart.addEventListener('change', () => {
      const cue = this._selectedTimelineCue();
      if (!cue) return;
      this._pushAnimationHistory();
      const start = clamp(Number(this.dom.timelineSelStart.value) || 0, 0, 36000);
      const end = start + cue.duration;
      cue.time = start;
      this.state.animationCues.sort((a, b) => a.time - b.time);
      this._renderTimeline();
      this._syncTimelineSelection();
      this.dom.timelineSelEnd.value = end.toFixed(2);
      this._persist();
    });
    this.dom.timelineSelEnd.addEventListener('change', () => {
      const cue = this._selectedTimelineCue();
      if (!cue) return;
      this._pushAnimationHistory();
      const end = clamp(Number(this.dom.timelineSelEnd.value) || 0, cue.time + 0.1, 36000);
      cue.duration = clamp(end - cue.time, 0.1, 60);
      this._renderTimeline();
      this._syncTimelineSelection();
      this._persist();
    });
    this.dom.timelineSelectionEdit.addEventListener('click', () => {
      const cue = this._selectedTimelineCue();
      if (cue) this._openActionBuilder(cue.type, cue);
    });
    this.dom.timelineSelectionDelete.addEventListener('click', () => this._deleteSelectedTimelineCue());
    this.dom.timelineSnap.addEventListener('change', () => {
      this._setSnap(this.dom.timelineSnap.checked);
    });
    this.dom.timelineAlign?.addEventListener('change', () => {
      this._setTimelineAlign(this.dom.timelineAlign.checked, { silent: true });
    });
    this.dom.timelineScroll.addEventListener('scroll', () => this._syncTimelineLabelScroll());
    this.dom.timelineContent.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const keyMarker = e.target.closest('.tl-key-marker');
      const del = e.target.closest('.tl-del');
      const bar = e.target.closest('.tl-bar');
      if (keyMarker) {
        e.preventDefault();
        e.stopPropagation();
        const cue = this.state.animationCues.find((item) => item.id === keyMarker.dataset.keyCue);
        if (cue) {
          this._selectTimelineCue(cue.id);
          this.audio.seek(cue.time);
          this._updateTransport(cue.time);
          this._syncTimelinePlayhead(cue.time);
        }
        return;
      }
      if (del) {
        e.preventDefault();
        e.stopPropagation();
        // Delete only on click, never as a side effect of starting a drag.
        this._delPointer = { x: e.clientX, y: e.clientY };
        return;
      }
      if (!bar) return;
      const cue = this.state.animationCues.find((item) => item.id === bar.dataset.cueId);
      if (!cue) return;
      e.preventDefault();
      e.stopPropagation();
      this._selectTimelineCue(cue.id);
      const leftTrim = !!e.target.closest('.tl-trim-left');
      const rightTrim = !!e.target.closest('.tl-resize');
      const canMoveTrack = !leftTrim && !rightTrim;
      const startX = e.clientX;
      const startY = e.clientY;
      const startTime = cue.time;
      const startDuration = cue.duration;
      const startTrack = Number.isInteger(cue.track) ? cue.track : 0;
      const screenPps = this.dom.timelineContent.getBoundingClientRect().width / Math.max(0.1, this._tlDuration);
      const snap = (value) => this._timelineSnap ? Math.round(value * 10) / 10 : value;
      const alignTargets = this._timelineAlignTargets(cue);
      const alignThreshold = Math.min(1, 8 / Math.max(1, screenPps));
      const nearestTarget = (value) => {
        if (!this._timelineAlign) return null;
        let best = null;
        for (const target of alignTargets) {
          const distance = Math.abs(target - value);
          if (distance > alignThreshold) continue;
          if (!best || distance < best.distance) best = { target, distance };
        }
        return best;
      };
      let dropTrack = startTrack;
      let dropNew = false;
      let historyPushed = false;
      let changed = false;
      const markHistory = (ev) => {
        if (ev.clientX === startX && ev.clientY === startY) return;
        changed = true;
        if (historyPushed) return;
        historyPushed = true;
        this._pushAnimationHistory();
      };
      const paintDrop = () => {
        const rows = [...this.dom.timelineLanes.querySelectorAll('.tl-row[data-track]')];
        for (const row of rows) {
          row.classList.toggle('tl-drop-target', !dropNew && Number(row.dataset.track) === dropTrack && dropTrack !== startTrack);
        }
        for (const el of this.dom.timelinePanel.querySelectorAll('.tl-drop-row')) {
          el.classList.toggle('tl-drop-target', dropNew);
        }
      };
      const trackAtY = (clientY) => {
        const rows = [...this.dom.timelineLanes.querySelectorAll('.tl-row[data-track]')];
        if (!rows.length) return { track: 0, fresh: true };
        for (const row of rows) {
          const r = row.getBoundingClientRect();
          if (clientY >= r.top && clientY <= r.bottom) return { track: Number(row.dataset.track), fresh: false };
        }
        const last = rows[rows.length - 1].getBoundingClientRect();
        if (clientY > last.bottom) {
          return { track: Math.max(...rows.map((row) => Number(row.dataset.track))) + 1, fresh: true };
        }
        return { track: Number(rows[0].dataset.track), fresh: false };
      };
      if (canMoveTrack) this.dom.timelinePanel.classList.add('tl-dragging');
      const move = (ev) => {
        markHistory(ev);
        const delta = (ev.clientX - startX) / Math.max(0.001, screenPps);
        if (rightTrim) {
          let end = snap(startTime + startDuration + delta);
          const hit = nearestTarget(end);
          if (hit) { end = hit.target; this._showTimelineGuide(end); } else { this._hideTimelineGuide(); }
          cue.duration = clamp(end - cue.time, 0.1, 60);
        } else if (leftTrim) {
          let nextTime = snap(startTime + delta);
          const hit = nearestTarget(nextTime);
          if (hit) { nextTime = hit.target; this._showTimelineGuide(nextTime); } else { this._hideTimelineGuide(); }
          nextTime = clamp(nextTime, 0, startTime + startDuration - 0.1);
          cue.duration = clamp(startTime + startDuration - nextTime, 0.1, 60);
          cue.time = nextTime;
        } else {
          let nextTime = clamp(snap(startTime + delta), 0, Math.max(0.1, this._tlDuration));
          if (this._timelineAlign) {
            let best = null;
            for (const target of alignTargets) {
              const fromStart = Math.abs(target - nextTime);
              const fromEnd = Math.abs(target - (nextTime + cue.duration));
              if (fromStart <= alignThreshold && (!best || fromStart < best.distance)) best = { target, distance: fromStart, edge: 0 };
              if (fromEnd <= alignThreshold && (!best || fromEnd < best.distance)) best = { target, distance: fromEnd, edge: 1 };
            }
            if (best) {
              nextTime = clamp(best.target - (best.edge ? cue.duration : 0), 0, Math.max(0.1, this._tlDuration));
              this._showTimelineGuide(best.target);
            } else {
              this._hideTimelineGuide();
            }
          } else {
            this._hideTimelineGuide();
          }
          cue.time = nextTime;
          const spot = trackAtY(ev.clientY);
          dropTrack = spot.track;
          dropNew = spot.fresh;
        }
        this.state.animationCues.sort((a, b) => a.time - b.time);
        this._renderTimeline();
        paintDrop();
        this._syncTimelineSelection();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        if (canMoveTrack) {
          this.dom.timelinePanel.classList.remove('tl-dragging');
          if (dropTrack !== startTrack) {
            cue.track = dropTrack;
            this._normalizeCueTracks();
          }
        }
        this._hideTimelineGuide();
        if (changed || dropTrack !== startTrack) {
          this._renderAnimationCues();
          this._persist();
        } else {
          this._syncTimelineSelection();
        }
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
    this._bindTimelineFloat();
    this._applyTimelineOpen(this.state.settings.timelineOpen !== false, { silent: true });
    this._applyTimelineLayout();
    this._renderTimeline();
  }

  _openTimelineMenu(e) {
    const marker = e.target.closest('.tl-key-marker');
    const bar = e.target.closest('.tl-bar');
    const barCue = bar ? this.state.animationCues.find((cue) => cue.id === bar.dataset.cueId) : null;
    const markerCue = marker ? this.state.animationCues.find((cue) => cue.id === marker.dataset.keyCue) : null;
    const cue = barCue || markerCue || null;
    if (cue) this._selectTimelineCue(cue.id);
    const rect = this.dom.timelineContent.getBoundingClientRect();
    const time = cue ? cue.time : clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * (this._tlDuration || 0);
    this._timelineMenuCueId = cue?.id || null;
    this._timelineMenuTime = time;
    const edit = this.dom.timelineMenu.querySelector('[data-timeline-menu="edit"]');
    const keys = this.dom.timelineMenu.querySelector('[data-timeline-menu="keys"]');
    const duplicate = this.dom.timelineMenu.querySelector('[data-timeline-menu="duplicate"]');
    const del = this.dom.timelineMenu.querySelector('[data-timeline-menu="delete"]');
    if (edit) edit.disabled = !cue;
    if (keys) keys.disabled = !cue;
    if (duplicate) duplicate.disabled = !cue;
    if (del) del.disabled = !cue;
    const snap = this.dom.timelineMenu.querySelector('[data-timeline-menu="snap"] .menu-state');
    if (snap) snap.textContent = this.state.settings.snap !== false ? 'ON' : 'OFF';
    const align = this.dom.timelineMenu.querySelector('[data-timeline-menu="align"] .menu-state');
    if (align) align.textContent = this._timelineAlign ? 'ON' : 'OFF';
    this.dom.timelineMenu.classList.remove('hidden');
    const vp = this._panelViewport();
    const localX = e.clientX / vp.scale;
    const localY = e.clientY / vp.scale;
    const mw = this.dom.timelineMenu.offsetWidth || 218;
    const mh = this.dom.timelineMenu.offsetHeight || 240;
    this.dom.timelineMenu.style.left = `${clamp(localX, 8, vp.w - mw - 8)}px`;
    this.dom.timelineMenu.style.top = `${clamp(localY, 8, vp.h - mh - 8)}px`;
  }

  _closeTimelineMenu() {
    this.dom.timelineMenu?.classList.add('hidden');
    this._timelineMenuCueId = null;
  }

  _runTimelineMenuAction(action) {
    const cue = this.state.animationCues.find((item) => item.id === this._timelineMenuCueId) || null;
    const time = Number(this._timelineMenuTime) || 0;
    this._closeTimelineMenu();
    if (action === 'add') { this._openActionBuilder('effect', null, time); return; }
    if (!cue && ['edit', 'duplicate', 'delete'].includes(action)) return;
    if (action === 'edit') { this._openActionBuilder(cue.type, cue); return; }
    if (action === 'keys') { this._openKeyframeEditor(cue); return; }
    if (action === 'duplicate') {
      this._pushAnimationHistory();
      const copy = JSON.parse(JSON.stringify(cue));
      copy.id = uid('cue');
      copy.time = clamp(cue.time + 0.5, 0, 36000);
      this.state.animationCues.push(copy);
      this.state.animationCues.sort((a, b) => a.time - b.time);
      this._tlSelectedId = copy.id;
      this._renderAnimationCues();
      this._persist();
      return;
    }
    if (action === 'delete') {
      this._pushAnimationHistory();
      this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
      this._tlSelectedId = null;
      this._renderAnimationCues();
      this._persist();
      return;
    }
    if (action === 'locate') {
      const t = cue ? cue.time : time;
      this.audio.seek(t);
      this._updateTransport(t);
      this._syncTimelinePlayhead(t);
      return;
    }
    if (action === 'keyframes') {
      this._showKeyframeRack();
      return;
    }
    if (action === 'float') { this._toggleTimelineFloat(); return; }
    if (action === 'snap') {
      this._setSnap(this.state.settings.snap === false);
      return;
    }
    if (action === 'align') {
      this._setTimelineAlign(!this._timelineAlign);
    }
  }

  _showKeyframeRack() {
    const st = this.subpanelState.keyframes;
    if (!st) return;
    if (st.hidden || !st.floating) {
      st.hidden = false;
      st.floating = true;
      this._applySubpanelState();
    }
  }

  _applyTimelineLabelWidth() {
    const width = clamp(Number(this.timelineState.labelWidth) || 148, 110, 420);
    this.timelineState.labelWidth = width;
    if (this.dom.timelineLabels) {
      this.dom.timelineLabels.style.width = `${width}px`;
      this.dom.timelineLabels.style.flexBasis = `${width}px`;
      this.dom.timelineLabels.style.flexGrow = '0';
      this.dom.timelineLabels.style.flexShrink = '0';
    }
  }

  _applyTimelineLayout() {
    const panel = this.dom.timelinePanel;
    if (!panel) return;
    const st = this.timelineState;
    const layer = this.dom.subpanelLayer;
    st.height = clamp(Number(st.height) || 220, 80, 620);
    panel.style.setProperty('--timeline-height', `${st.height}px`);
    if (this.dom.stageTimelineSplitter) this.dom.stageTimelineSplitter.style.display = st.floating ? 'none' : '';
    this._applyTimelineLabelWidth();
    if (st.floating) {
      if (layer && panel.parentNode !== layer) layer.appendChild(panel);
      panel.classList.add('timeline-floating');
      const vp = this._panelViewport();
      if (!Number.isFinite(st.w)) st.w = clamp(840, 500, vp.w - 24);
      if (!Number.isFinite(st.h)) st.h = clamp(300, 210, vp.h - 60);
      st.w = Math.round(clamp(st.w, 500, vp.w - 24));
      st.h = Math.round(clamp(st.h, 210, vp.h - 60));
      if (!Number.isFinite(st.x)) st.x = Math.round((vp.w - st.w) / 2);
      if (!Number.isFinite(st.y)) st.y = Math.round(vp.h - st.h - 64);
      st.x = Math.round(clamp(st.x, 4, vp.w - st.w - 4));
      st.y = Math.round(clamp(st.y, 4, vp.h - st.h - 4));
      panel.style.left = `${st.x}px`;
      panel.style.top = `${st.y}px`;
      panel.style.width = `${st.w}px`;
      panel.style.height = `${st.h}px`;
      if (this.dom.timelineFloatBtn) {
        const use = this.dom.timelineFloatBtn.querySelector('use');
        if (use) use.setAttribute('href', '#i-dock');
        this.dom.timelineFloatBtn.classList.add('active');
        this.dom.timelineFloatBtn.title = '停靠时间轴';
      }
    } else {
      panel.classList.remove('timeline-floating');
      panel.style.left = '';
      panel.style.top = '';
      panel.style.width = '';
      panel.style.height = '';
      if (this._timelineHome && this._timelineHome.parent && panel.parentNode !== this._timelineHome.parent) {
        this._timelineHome.parent.insertBefore(panel, this._timelineHome.next);
      }
      if (this.dom.timelineFloatBtn) {
        const use = this.dom.timelineFloatBtn.querySelector('use');
        if (use) use.setAttribute('href', '#i-window');
        this.dom.timelineFloatBtn.classList.remove('active');
        this.dom.timelineFloatBtn.title = '浮动时间轴';
      }
    }
    requestAnimationFrame(() => this._renderTimeline());
  }

  _toggleTimelineFloat() {
    this.timelineState.floating = !this.timelineState.floating;
    this._applyTimelineLayout();
    this._persist();
  }

  _bindTimelineFloat() {
    const panel = this.dom.timelinePanel;
    if (!panel) return;
    this.dom.timelineFloatBtn.addEventListener('click', () => this._toggleTimelineFloat());

    this.dom.timelineSplitter.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = Number(this.timelineState.labelWidth) || 148;
      const scale = this._panelViewport().scale || 1;
      const maxWidth = Math.max(180, panel.clientWidth - 220);
      const move = (ev) => {
        this.timelineState.labelWidth = clamp(startWidth + (ev.clientX - startX) / scale, 110, Math.min(420, maxWidth));
        this._applyTimelineLabelWidth();
        this._renderTimeline();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        this.dom.timelineSplitter.classList.remove('dragging');
        this._persist();
      };
      this.dom.timelineSplitter.classList.add('dragging');
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    const head = panel.querySelector('.timeline-head');
    head.addEventListener('pointerdown', (e) => {
      if (!this.timelineState.floating || e.target.closest('button, input, select, .mini-action')) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = Number(panel.style.left.replace('px', '')) || 0;
      const startTop = Number(panel.style.top.replace('px', '')) || 0;
      const scale = this._panelViewport().scale || 1;
      const move = (ev) => {
        const vp = this._panelViewport();
        const left = clamp(startLeft + (ev.clientX - startX) / scale, 4, vp.w - panel.offsetWidth - 4);
        const top = clamp(startTop + (ev.clientY - startY) / scale, 4, vp.h - panel.offsetHeight - 4);
        this.timelineState.x = Math.round(left);
        this.timelineState.y = Math.round(top);
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        this._persist();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    this.dom.stageTimelineSplitter?.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.timelineState.floating) return;
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = this.timelineState.height;
      const scale = this._panelViewport().scale || 1;
      const maxHeight = Math.max(90, (this.dom.timelinePanel.parentElement?.clientHeight || 900) - 150);
      const move = (ev) => {
        const h = clamp(startHeight - (ev.clientY - startY) / scale, 80, maxHeight);
        this.timelineState.height = Math.round(h);
        this.dom.timelinePanel.style.setProperty('--timeline-height', `${this.timelineState.height}px`);
        this._renderTimeline();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        this.dom.stageTimelineSplitter.classList.remove('dragging');
        this._persist();
      };
      this.dom.stageTimelineSplitter.classList.add('dragging');
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    this.dom.timelineResizer.addEventListener('pointerdown', (e) => {
      if (!this.timelineState.floating) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const startW = panel.offsetWidth;
      const startH = panel.offsetHeight;
      const scale = this._panelViewport().scale || 1;
      const move = (ev) => {
        const vp = this._panelViewport();
        const w = clamp(startW + (ev.clientX - startX) / scale, 500, vp.w - this.timelineState.x - 4);
        const h = clamp(startH + (ev.clientY - startY) / scale, 210, vp.h - this.timelineState.y - 4);
        this.timelineState.w = Math.round(w);
        this.timelineState.h = Math.round(h);
        panel.style.width = `${w}px`;
        panel.style.height = `${h}px`;
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        this._renderTimeline();
        this._persist();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  _applyTimelineOpen(open, { silent = false } = {}) {
    this.state.settings.timelineOpen = !!open;
    this.dom.timelinePanel?.classList.toggle('collapsed', !open);
    this.dom.timelineToggle?.classList.toggle('active', !!open);
    if (open) requestAnimationFrame(() => this._renderTimeline());
    if (!silent) this._persist();
  }

  _timelineLabel(cue) {
    const p = cue.params || {};
    if (cue.type === 'text' || cue.type === 'subtitle') {
      return String(p.text || cue.value || cue.type).replace(/\s+/g, ' ').slice(0, 80);
    }
    if (cue.type === 'mash') return String(p.title || cue.value || 'mash').replace(/\s+/g, ' ').slice(0, 80);
    if (cue.type === 'color') return p.ink || p.accent || 'color';
    if (cue.type === 'effect') return p.effect || 'effect';
    if (cue.type === 'bpm') return `${p.bpm ?? cue.value ?? ''} BPM`;
    if (cue.type === 'genre') return p.name || cue.value || 'genre';
    if (cue.type === 'intro') return `blur ${p.blur ?? 0}`;
    if (cue.type === 'batch') return p.batch || cue.value || 'call';
    if (cue.type === 'modfx') {
      const target = (this.state.modules || []).find((m) => m.id === p.target);
      const name = target ? (target.title || MODULE_DEFS[target.type]?.name || target.type) : '模块动作';
      return `模块动作 · ${name}`;
    }
    return cue.value || cue.type;
  }

  _addTimelineCue() {
    this._openActionBuilder('text');
  }

  _seekFromTimeline(clientX) {
    const rect = this.dom.timelineContent.getBoundingClientRect();
    // getBoundingClientRect is in screen pixels (UI scale included); _tlPps is
    // in local CSS pixels. Use the rendered width so a click at 20s is 20s at
    // every UI scale.
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const raw = ratio * (this._tlDuration || 0);
    const t = this._timelineSnap ? Math.round(raw * 10) / 10 : raw;
    this.audio.seek(t);
    this._emitPluginEvent('transport', this._transportSnapshot());
    this._updateTransport(t);
    this._syncTimelinePlayhead(t);
  }

  _selectedTimelineCue() {
    return (this.state.animationCues || []).find((cue) => cue.id === this._tlSelectedId) || null;
  }

  _selectTimelineCue(id) {
    this._tlSelectedId = id;
    this._lastSelectionKind = 'cue';
    this._syncTimelineSelection();
    for (const bar of this.dom.timelineLanes?.querySelectorAll('.tl-bar') || []) {
      bar.classList.toggle('selected', bar.dataset.cueId === id);
    }
    for (const marker of this.dom.timelineLanes?.querySelectorAll('.tl-key-marker') || []) {
      marker.classList.toggle('selected', marker.dataset.keyCue === id);
    }
    this._renderKeyframeManager();
  }

  _deleteSelectedTimelineCue() {
    const cue = this._selectedTimelineCue();
    if (!cue) return;
    this._pushAnimationHistory();
    this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
    this._tlSelectedId = null;
    this._renderAnimationCues();
    this._persist();
  }

  _animationSnapshot() {
    return JSON.stringify({ cues: this.state.animationCues || [], selected: this._tlSelectedId || null });
  }

  _restoreAnimationSnapshot(snapshot) {
    let data;
    try {
      data = JSON.parse(snapshot);
    } catch {
      return;
    }
    this.state.animationCues = Array.isArray(data.cues) ? data.cues : [];
    this._tlSelectedId = data.selected || null;
    this._normalizeCueTracks();
    this._renderAnimationCues();
    this._persist();
  }

  _pushAnimationHistory() {
    if (!this._animUndoStack) {
      this._animUndoStack = [];
      this._animRedoStack = [];
    }
    const snapshot = this._animationSnapshot();
    if (this._animUndoStack[this._animUndoStack.length - 1] === snapshot) return null;
    this._animUndoStack.push(snapshot);
    if (this._animUndoStack.length > 80) this._animUndoStack.shift();
    this._animRedoStack.length = 0;
    return snapshot;
  }

  _undoAnimation() {
    this._cancelPendingCueDelete();
    if (!this._animUndoStack?.length) {
      this._toast('没有可撤销的动画编辑', 'info', 1600);
      return;
    }
    const current = this._animationSnapshot();
    const snapshot = this._animUndoStack.pop();
    this._animRedoStack.push(current);
    this._restoreAnimationSnapshot(snapshot);
    this._toast('已撤销动画编辑', 'info', 1400);
  }

  _redoAnimation() {
    this._cancelPendingCueDelete();
    if (!this._animRedoStack?.length) {
      this._toast('没有可重做的动画编辑', 'info', 1600);
      return;
    }
    const current = this._animationSnapshot();
    const snapshot = this._animRedoStack.pop();
    this._animUndoStack.push(current);
    this._restoreAnimationSnapshot(snapshot);
    this._toast('已重做动画编辑', 'info', 1400);
  }

  _cancelPendingCueDelete() {
    if (!this._pendingCueDelete) return;
    clearTimeout(this._pendingCueDelete.timer);
    this._pendingCueDelete = null;
  }

  _syncTimelineSelection() {
    if (!this.dom.timelineSelectionLabel) return;
    const cue = this._selectedTimelineCue();
    const has = !!cue;
    for (const el of [this.dom.timelineSelStart, this.dom.timelineSelEnd, this.dom.timelineSelectionEdit, this.dom.timelineSelectionDelete]) {
      if (el) el.disabled = !has;
    }
    if (!has) {
      this.dom.timelineSelectionLabel.textContent = '未选择动作';
      this.dom.timelineSelStart.value = '';
      this.dom.timelineSelEnd.value = '';
      return;
    }
    this.dom.timelineSelectionLabel.textContent = `${this._timelineLabel(cue)} · ${cue.type}`;
    this.dom.timelineSelStart.value = Number(cue.time).toFixed(2);
    this.dom.timelineSelEnd.value = Number(cue.time + cue.duration).toFixed(2);
  }

  _renderTimeline() {
    if (!this.dom.timelinePanel || !this.dom.timelineContent) return;
    if (!this.dom.timelineScroll.clientWidth) return;
    const duration = Math.max(1, this.audio.duration || 36, ...this.state.animationCues.map((c) => c.time + c.duration));
    this._tlDuration = duration;
    this.dom.timelinePanel.style.setProperty('--tl-y-scale', this._timelineYScale || 1);
    const viewport = Math.max(120, this.dom.timelineScroll.clientWidth);
    const width = Math.round(viewport * (this._timelineZoom || 1));
    this.dom.timelineContent.style.width = `${width}px`;
    this._tlPps = width / duration;
    this.dom.timelineZoomLabel.textContent = `${Math.round((this._timelineZoom || 1) * 100)}%`;
    const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const cues = this.state.animationCues.slice().sort((a, b) => a.time - b.time);
    const labelsMap = { text: 'TEXT', subtitle: 'SUB', mash: 'MASH', color: 'COLOR', effect: 'FX', bpm: 'BPM', genre: 'GENRE', intro: 'INTRO', batch: 'CALL', modfx: 'MODFX', flash: 'FLASH', tint: 'TINT', fade: 'FADE' };
    const trackIds = [];
    for (const cue of cues) {
      const track = Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0;
      cue.track = track;
      if (!trackIds.includes(track)) trackIds.push(track);
    }
    trackIds.sort((a, b) => a - b);
    const labels = [];
    const lanes = [];
    const keyMarkers = [];
    for (const cue of cues) {
      const kfStart = cue.time * this._tlPps;
      const kfEnd = (cue.time + cue.duration) * this._tlPps;
      const kfSel = this._tlSelectedId === cue.id ? ' selected' : '';
      keyMarkers.push(`<span class="tl-key-marker ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${kfStart}px" title="${formatCueTime(cue.time)} · start"></span>`);
      keyMarkers.push(`<span class="tl-key-marker tl-key-marker-end ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${kfEnd}px" title="${formatCueTime(cue.time + cue.duration)} · end"></span>`);
      for (const [prop, keys] of Object.entries(cue.keys || {})) {
        if (!Array.isArray(keys)) continue;
        for (const key of keys) {
          if (key.t <= 0.01 || (cue.duration > 0 && key.t >= cue.duration - 0.01)) continue;
          const x = (cue.time + key.t) * this._tlPps;
          keyMarkers.push(`<span class="tl-key-marker tl-key-marker-auto ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${x}px" title="${formatCueTime(cue.time + key.t)} · ${prop}"></span>`);
        }
      }
    }
    for (const track of trackIds) {
      const trackCues = cues.filter((cue) => cue.track === track);
      const kinds = [...new Set(trackCues.map((cue) => labelsMap[cue.type] || cue.type.toUpperCase()))].slice(0, 3).join(' · ');
      labels.push(`<div class="tl-row-label tl-track-label" data-track-label="${track}"><span class="tl-track-no">TRACK ${String(track + 1).padStart(2, '0')}</span><span class="tl-track-meta">${trackCues.length} · ${kinds}</span></div>`);
      const bars = trackCues.map((cue) => {
        const left = cue.time * this._tlPps;
        const bw = Math.max(10, cue.duration * this._tlPps);
        const tight = bw < 44 ? ' tl-bar-tight' : '';
        return `<div class="tl-bar ${cue.type} ${this._tlSelectedId === cue.id ? 'selected' : ''}${tight}" data-cue-id="${cue.id}" style="left:${left}px;width:${bw}px" title="${formatCueTime(cue.time)} · ${cue.type}">
          <span class="tl-keyframe" title="起始关键帧"></span>
          <span class="tl-keyframe tl-keyframe-end" title="结束关键帧"></span>
          <span class="tl-trim-left" title="拖动改变开始时间"></span>
          <span class="tl-label">${esc(this._timelineLabel(cue))}</span>
          <span class="tl-del" data-cue-id="${cue.id}" title="删除动作">×</span>
          <span class="tl-resize" title="拖动改变结束时间"></span>
        </div>`;
      }).join('');
      lanes.push(`<div class="tl-row" data-track="${track}">${bars}</div>`);
    }
    if (!cues.length) {
      labels.push('<div class="tl-row-label"><span class="tl-type">EMPTY</span></div>');
      lanes.push('<div class="tl-row"><div class="timeline-empty">还没有动画动作 · 点击「+ 动作」或导入动画脚本 · 拖动动作到下方可新建轨道</div></div>');
    }
    labels.push('<div class="tl-row-label tl-drop-row"><span class="tl-track-no">+</span><span class="tl-track-meta">拖到此处新建轨道</span></div>');
    lanes.push('<div class="tl-row tl-drop-row"><span>松开以新建轨道</span></div>');
    this.dom.timelineLabels.innerHTML = `<div class="tl-label-spacer"></div><div class="tl-label-rows"><div class="tl-row-label tl-key-label"><span class="tl-type">KEYS</span><span class="tl-value">${cues.length * 2} keyframes</span></div>${labels.join('')}</div>`;
    this.dom.timelineLanes.innerHTML = `<div class="tl-key-row">${keyMarkers.join('')}</div>${lanes.join('')}`;
    const ruler = [];
    const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find((s) => s * this._tlPps >= 54) || 600;
    for (let t = 0; t <= duration + 0.001; t += step) {
      const x = t * this._tlPps;
      ruler.push(`<div class="tl-tick" style="left:${x}px"><span>${formatCueTime(t).slice(0, 6)}</span></div>`);
    }
    this.dom.timelineRuler.innerHTML = ruler.join('');
    if (this._tlSelectedId && !this.state.animationCues.some((cue) => cue.id === this._tlSelectedId)) {
      this._tlSelectedId = null;
    }
    this._syncTimelineSelection();
    this._syncTimelineLabelScroll();
    this._syncTimelinePlayhead(this.audio.getTime() || 0);
    this._renderKeyframeManager();
  }

  _syncTimelineLabelScroll() {
    const rows = this.dom.timelineLabels?.querySelector('.tl-label-rows');
    if (rows) rows.style.transform = `translateY(${-this.dom.timelineScroll.scrollTop}px)`;
  }

  _timelineAlignTargets(exclude) {
    const targets = [0, this.audio.duration || 0, this.audio.getTime() || 0];
    for (const cue of this.state.animationCues || []) {
      if (cue === exclude) continue;
      targets.push(cue.time, cue.time + cue.duration);
    }
    return targets;
  }

  _showTimelineGuide(time) {
    if (!this.dom.timelineAlignGuide) return;
    this.dom.timelineAlignGuide.style.left = `${Math.max(0, time) * (this._tlPps || 1)}px`;
    this.dom.timelineAlignGuide.classList.remove('hidden');
  }

  _hideTimelineGuide() {
    this.dom.timelineAlignGuide?.classList.add('hidden');
  }

  _normalizeCueTracks() {
    const cues = this.state.animationCues || [];
    const used = [...new Set(cues.map((cue) => (Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0)))].sort((a, b) => a - b);
    const map = new Map(used.map((track, index) => [track, index]));
    for (const cue of cues) cue.track = map.get(Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0) ?? 0;
  }

  _setTimelineAlign(value, { silent = false } = {}) {
    this._timelineAlign = !!value;
    this.timelineState.align = this._timelineAlign;
    if (this.dom.timelineAlign) this.dom.timelineAlign.checked = this._timelineAlign;
    this._persist();
    if (!silent) this._toast(this._timelineAlign ? '时间轴对齐参考已开启' : '时间轴对齐参考已关闭');
  }

  _renderKeyframeManager() {
    if (!this.dom.keyframeList) return;
    const cues = (this.state.animationCues || []).slice().sort((a, b) => a.time - b.time);
    const total = Math.max(1, this.audio.duration || 36, ...cues.map((cue) => cue.time + cue.duration));
    const totalKeys = cues.reduce((sum, cue) => {
      const tracks = Object.values(cue.keys || {}).filter(Array.isArray);
      return sum + (tracks.length ? tracks.reduce((n, keys) => n + keys.length, 0) : 2);
    }, 0);
    this.dom.keyframeCount.textContent = `${cues.length} 个动画 · ${totalKeys} 关键帧`;
    if (!cues.length) {
      this.dom.keyframeList.innerHTML = '<div class="kf-empty">总线为空。点击「新建动作」或在时间轴右键添加动画。</div>';
      return;
    }
    const labels = { bpm: 'BPM', color: 'COLOR', genre: 'GENRE', effect: 'FX', intro: 'INTRO', text: 'TEXT', subtitle: 'SUB', mash: 'MASH', batch: 'CALL', modfx: 'MODFX', flash: 'FLASH', tint: 'TINT', fade: 'FADE' };
    this.dom.keyframeList.innerHTML = cues.map((cue, index) => {
      const start = clamp(cue.time / total, 0, 1) * 100;
      const width = Math.max(1, cue.duration / total * 100);
      const extraKeys = [];
      for (const keys of Object.values(cue.keys || {})) {
        if (!Array.isArray(keys)) continue;
        for (const key of keys) {
          if (key.t <= 0.01 || (cue.duration > 0 && key.t >= cue.duration - 0.01)) continue;
          extraKeys.push(`<span class="kf-key kf-key-auto" style="left:${clamp((cue.time + key.t) / total, 0, 1) * 100}%"></span>`);
        }
      }
      return `<div class="kf-item ${this._tlSelectedId === cue.id ? 'selected' : ''}" data-kf-id="${cue.id}">
        <span class="kf-no">${String(index + 1).padStart(2, '0')}</span>
        <span class="kf-kind ${cue.type}">${labels[cue.type] || cue.type}</span>
        <div class="kf-main">
          <div class="kf-title">${String(this._timelineLabel(cue)).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]))}</div>
          <div class="kf-track" title="${formatCueTime(cue.time)} → ${formatCueTime(cue.time + cue.duration)}">
            <span class="kf-fill" style="left:${start}%;width:${width}%"></span>
            <span class="kf-key" style="left:${start}%"></span>
            <span class="kf-key kf-key-end" style="left:${clamp(start + width, 0, 100)}%"></span>
            ${extraKeys.join('')}
          </div>
        </div>
        <span class="kf-time">${formatCueTime(cue.time).slice(0, 6)}</span>
        <div class="kf-actions">
          <button data-kf-action="locate" title="定位">◎</button>
          <button data-kf-action="keys" title="关键帧曲线">∿</button>
          <button data-kf-action="edit" title="编辑动作">✎</button>
          <button data-kf-action="delete" title="删除">×</button>
        </div>
      </div>`;
    }).join('');
  }

  _syncTimelinePlayhead(t) {
    if (!this.dom.timelinePlayhead) return;
    const time = clamp(Number(t) || 0, 0, this._tlDuration || 1);
    this.dom.timelinePlayhead.style.left = `${time * (this._tlPps || 1)}px`;
    if (this.dom.timelineTime) this.dom.timelineTime.textContent = formatCueTime(time);
  }

  _notifyNativePaths() {
    if (!this._isNative || this._standaloneSettings) return;
    try {
      window.chrome.webview.postMessage({
        action: 'paths-updated',
        savePath: this.state.settings.savePath || '',
        exportPath: this.state.settings.exportPath || '',
      });
    } catch { /* noop */ }
  }

  _chooseFolder(kind) {
    if (this._isNative) {
      try {
        window.chrome.webview.postMessage({ action: 'choose-folder', kind });
        return;
      } catch { /* fall through */ }
    }
    this._toast('网页版请直接输入路径；EXE 中可用原生文件夹选择器', 'info', 3200);
  }

  _openFolder(kind) {
    const path = kind === 'save' ? this.state.settings.savePath : this.state.settings.exportPath;
    if (this._isNative) {
      try {
        window.chrome.webview.postMessage({ action: 'open-folder', kind, path: String(path || '') });
        return;
      } catch { /* fall through */ }
    }
    this._toast('网页版无法打开系统文件夹；EXE 中可用「查看文件」', 'info', 3200);
  }

  _pathName(kind) {
    return kind === 'save' ? 'savePath' : 'exportPath';
  }

  _applyAnimationScript() {
    const text = this.dom.animScript.value;
    const cues = parseAnimationScript(text);
    if (!cues.length) {
      this._toast('没有解析到动画动作，请检查时间码与格式', 'error', 4200);
      return;
    }
    this._pushAnimationHistory();
    this.state.animationCues = cues;
    this._renderAnimationCues();
    this._persist();
    this._toast(`已应用动画脚本 · ${cues.length} 个动作`, 'success');
  }

  _animationScriptJSON() {
    return JSON.stringify({
      format: 'neon-scope-animation',
      version: 1,
      savedAt: new Date().toISOString(),
      title: this.audio.track?.name || 'NEON//SCOPE',
      cues: this.state.animationCues || [],
    }, null, 2);
  }

  _exportAnimationScript() {
    const text = this._animationScriptJSON();
    if (!text.trim()) {
      this._toast('还没有动画动作可以导出', 'error');
      return;
    }
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `${sanitizeFilename(this.audio.track?.name || 'neon-scope')}-animation.json`);
    this._toast(`已导出动画脚本 · ${this.state.animationCues.length} 个动作`, 'success');
  }

  /** 存档里不保存的主题 / 界面字段（只属于本机软件，不属于工程） */
  _archiveSettingsForSave() {
    const keys = ['uiTheme', 'uiMode', 'uiFont', 'uiScale', 'language', 'themeBg', 'themeWindow', 'themeText', 'themeChart', 'themeChartFollow', 'accent', 'accentAlpha', 'sfx', 'sfxVolume', 'savePath', 'exportPath', 'restoreAutosave'];
    const settings = { ...(this.state.settings || {}) };
    for (const key of keys) delete settings[key];
    return settings;
  }

  /** 导入旧存档时，主题相关字段用当前软件的设置覆盖（不随存档改变） */
  _archiveSettingsForImport(incoming) {
    const keys = ['uiTheme', 'uiMode', 'uiFont', 'uiScale', 'language', 'themeBg', 'themeWindow', 'themeText', 'themeChart', 'themeChartFollow', 'accent', 'accentAlpha', 'sfx', 'sfxVolume', 'savePath', 'exportPath', 'restoreAutosave'];
    const merged = { ...(incoming || {}) };
    for (const key of keys) {
      if (key in this.state.settings) merged[key] = this.state.settings[key];
    }
    return merged;
  }

  _buildArchive() {
    return {
      format: 'neon-scope-project',
      version: 1,
      app: '1.3',
      savedAt: new Date().toISOString(),
      title: this.audio.track?.name || 'Untitled signal',
      backgroundImage: safeRead(BG_IMAGE_KEY) || '',
      project: {
        version: 1,
        settings: this._archiveSettingsForSave(),
        modules: this.state.modules,
        preset: this.state.preset,
        keybinds: this.keybinds,
        panelState: this.panelState,
        subpanelState: this.subpanelState,
        timelineState: this.timelineState,
        info: this.state.info,
        midi: this.state.midi,
        midiLayers: this.state.midiLayers,
        midiBus: this.state.midiBus,
        drumBoard: this.state.drumBoard,
        animationCues: this.state.animationCues,
        exportSettings: this.exportSettings,
        // Track identity only: byte payloads live in the zip entries, and the
        // MIDI layers are written to midi/layers.json.
        track: {
          name: this.audio.track?.name || '',
          artist: this.audio.track?.artist || '',
          bpm: this.audio.track?.bpm || 0,
          duration: this.audio.duration || 0,
        },
        audioAsset: this.audioAsset
          ? { name: this.audioAsset.name, type: this.audioAsset.type || 'audio/wav' }
          : null,
      },
    };
  }

  async _buildArchivePackage({ filename = null } = {}) {
    const archive = this._buildArchive();
    const files = [];
    const encoder = new TextEncoder();
    const audio = this.audioAsset;
    if (audio?.bytes) {
      const ext = (audio.name.match(/\.[^.]+$/) || ['.wav'])[0];
      const path = `assets/audio${ext}`;
      files.push({ name: path, data: audio.bytes });
      archive.files = { ...(archive.files || {}), audio: { path, name: audio.name, type: audio.type || 'audio/wav' } };
    }
    const rawMidi = [];
    (this.state.midiLayers || []).forEach((layer, index) => {
      const bytes = layer.bytes instanceof Uint8Array ? layer.bytes : (layer.bytes ? new Uint8Array(Object.values(layer.bytes)) : null);
      if (!bytes?.length) return;
      const ext = (layer.fileName?.match(/\.[^.]+$/) || ['.mid'])[0];
      const path = `assets/midi/${String(index + 1).padStart(2, '0')}${ext}`;
      files.push({ name: path, data: bytes });
      rawMidi.push({ path, name: layer.fileName || `MIDI ${index + 1}`, type: layer.mimeType || 'audio/midi', index });
    });
    const layers = (this.state.midiLayers || []).map(({ bytes, tickToSec, ...rest }) => rest);
    files.push({ name: 'midi/layers.json', data: encoder.encode(JSON.stringify({ layers })) });
    archive.files = { ...(archive.files || {}), midi: rawMidi };
    const background = safeRead(BG_IMAGE_KEY);
    if (background) {
      const parsed = dataUrlToBytes(background);
      if (parsed) {
        const path = `assets/background.${parsed.ext}`;
        files.push({ name: path, data: parsed.bytes });
        archive.files.background = { path, type: parsed.type };
        archive.backgroundImage = '';
      }
    }
    archive.project.midi = null;
    archive.project.midiLayers = [];
    files.push({ name: 'project.json', data: encoder.encode(JSON.stringify(archive, null, 2)) });
    const bytes = await createZip(files);
    return {
      bytes,
      filename: filename || `${sanitizeFilename(this.audio.track?.name || 'neon-scope')}-${new Date().toISOString().slice(0, 10)}.NEON`,
    };
  }

  async _saveArchive({ as = false, filename = null } = {}) {
    try {
      if (this._standaloneSettings) {
        if (this._isNative) {
          window.chrome.webview.postMessage({ action: 'save-archive-request' });
          this._toast('已请求主窗口保存存档…', 'success', 2600);
        } else {
          this._toast('请在主窗口保存工程存档', '', 3000);
        }
        return false;
      }
      if (!this.audioAsset?.bytes?.byteLength) {
        this._toast('当前没有载入音频，本次存档不会包含音频轨道', '', 4200);
      }
      this._toast('正在打包 .NEON 工程…', 'info', 2200);
      const pack = await this._buildArchivePackage({ filename });
      const bytes = pack.bytes;
      const targetName = pack.filename;
      if (this._isNative) {
        try {
          const params = new URLSearchParams({ filename: targetName, folder: this.state.settings.savePath || '' });
          const response = await fetch(`/api/save-archive?${params.toString()}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/zip' },
            body: bytes,
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.message || `HTTP ${response.status}`);
          this._toast(`存档已保存 · ${result.path || targetName}`, 'success', 4200);
          return true;
        } catch (err) {
          console.warn('Native archive save failed:', err);
          // A named archive is part of a destructive flow: never fall back to a
          // download that the caller cannot verify.
          if (filename) throw err;
        }
      }
      try {
        if (window.showSaveFilePicker) {
          const handle = await window.showSaveFilePicker({
            suggestedName: targetName,
            types: [{ description: 'NEON//SCOPE 工程存档', accept: { 'application/zip': ['.NEON'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(bytes);
          await writable.close();
          this._toast(`存档已保存 · ${handle.name}`, 'success', 3600);
          return true;
        }
      } catch (err) {
        if (err?.name !== 'AbortError') console.warn('Archive save failed:', err);
        if (err?.name === 'AbortError') return false;
      }
      downloadBlob(new Blob([bytes], { type: 'application/zip' }), targetName);
      this._toast('存档已下载', 'success');
      return true;
    } catch (err) {
      console.error(err);
      this._toast(`存档保存失败：${err.message}`, 'error', 5200);
      return false;
    }
  }

  /** 选存档：原生宿主走系统对话框（隐藏的 file input 在 WebView2 设置窗口里点不出） */
  /** 宿主文件选择：选择框结果通过 local-files-picked 消息异步返回 */
  _hostPickFiles(kind, opts = {}) {
    return new Promise((resolve) => {
      if (!this._pendingHostPick) this._pendingHostPick = new Map();
      const requestId = 'p' + Math.random().toString(36).slice(2);
      this._pendingHostPick.set(requestId, resolve);
      window.chrome.webview.postMessage({ action: 'choose-file', requestId, kind, multiple: !!opts.multiple, directory: !!opts.directory });
    });
  }

  async _pickIntoInput(input, kind, opts = {}) {
    if (!input) return;
    const items = await this._hostPickFiles(kind, opts);
    if (!items.length) return;
    const dt = new DataTransfer();
    for (const item of items) {
      try {
        const res = await fetch('/api/local-file?path=' + encodeURIComponent(item.path));
        if (!res.ok) continue;
        const blob = await res.blob();
        const file = new File([blob], item.name || 'file', { type: blob.type || '' });
        if (item.relativePath) Object.defineProperty(file, 'webkitRelativePath', { value: item.relativePath });
        dt.items.add(file);
      } catch { /* 单个文件失败不影响其他 */ }
    }
    if (!dt.files.length) { this._toast('没有读到所选文件', 'error', 3600); return; }
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  _openFilePicker(input, kind, opts = {}) {
    if (!input) return;
    if (this._isNative && window.chrome?.webview) {
      this._pickIntoInput(input, kind, opts).catch((err) => this._toast('导入失败：' + (err?.message || err), 'error', 4600));
      return;
    }
    input.click();
  }

  _pickArchive() {
    if (this._isNative && window.chrome?.webview) {
      try { window.chrome.webview.postMessage({ action: 'choose-archive' }); return; } catch { /* 回退 */ }
    }
    this.dom.archiveFile?.click();
  }
  async _importArchive(file) {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        await this._importZipArchive(file.name, buffer);
        return;
      }
      const text = new TextDecoder().decode(bytes);
      const data = JSON.parse(text);
      const archive = data?.format === 'neon-scope-project' ? data : { project: data };
      if (!archive.project || typeof archive.project !== 'object') throw new Error('不是有效的 NEON//SCOPE 存档');
      const confirmed = await this._showConfirm('导入旧版 JSON 存档会覆盖当前工程，继续吗？', {
        title: '导入工程', confirmText: '导入', cancelText: '取消',
      });
      if (!confirmed) return;
      this._applyArchive(archive);
    } catch (err) {
      this._toast(`存档导入失败：${err.message}`, 'error', 5200);
    }
  }

  _pluginRecords() {
    try {
      const parsed = JSON.parse(safeRead(PLUGINS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((p) => p && p.id) : [];
    } catch {
      return [];
    }
  }

  _savePluginRecords(records) {
    safeStore(PLUGINS_KEY, JSON.stringify(records));
  }

  /**
   * 插件去重与修复。
   * 自动合并的范围只限「同源且同 ID」；其余情况只给建议，避免误合并。
   */
  async _dedupePluginRecords({ persist = true, silent = true } = {}) {
    const records = this._pluginRecords();
    const report = { merged: [], isolated: [], suggested: [], removed: 0 };
    const normName = (value) => String(value || '').toLowerCase().replace(/[-_\s]+/g, '');
    const keep = [];
    const groups = new Map();

    const broken = (record) => !record || !record.id || !record.manifest || !record.code;

    for (const record of records) {
      if (broken(record)) {
        report.isolated.push({ id: record?.id || '(未知)', reason: '记录缺少代码或清单' });
        continue;
      }
      const key = `${record.id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }

    for (const [id, list] of groups) {
      if (list.length === 1) {
        keep.push(list[0]);
        continue;
      }
      // 同来源的合并：保留版本更高的一条，其余记为可回退
      const bySource = new Map();
      for (const record of list) {
        const source = String(record.source || 'local');
        if (!bySource.has(source)) bySource.set(source, []);
        bySource.get(source).push(record);
      }
      const survivors = [];
      for (const [source, sameSource] of bySource) {
        if (sameSource.length === 1) {
          survivors.push(sameSource[0]);
          continue;
        }
        sameSource.sort((a, b) => (this._versionNewer(a.version, b.version) ? -1 : 1));
        const best = sameSource[0];
        survivors.push(best);
        report.merged.push({ id, source, kept: best.version, dropped: sameSource.slice(1).map((item) => item.version) });
        report.removed += sameSource.length - 1;
      }
      if (survivors.length > 1) {
        // 不同来源同 ID：保留可信度最高的，其余进建议列表
        const rank = (record) => {
          const source = String(record.source || '');
          if (source.startsWith('github:')) return 3;
          if (source.startsWith('pnpm:')) return 2;
          if (source.startsWith('local:')) return 1;
          return 0;
        };
        survivors.sort((a, b) => {
          const delta = rank(b) - rank(a);
          if (delta !== 0) return delta;
          return this._versionNewer(a.version, b.version) ? -1 : 1;
        });
        const kept = survivors[0];
        keep.push(kept);
        for (const other of survivors.slice(1)) {
          report.suggested.push({
            id,
            kept: { source: kept.source, version: kept.version },
            other: { source: other.source, version: other.version },
          });
          report.removed += 1;
        }
        continue;
      }
      keep.push(survivors[0]);
    }

    // 同名不同 ID：只提示，不动数据
    const byName = new Map();
    for (const record of keep) {
      const key = normName(record.name);
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(record);
    }
    for (const [, list] of byName) {
      if (list.length > 1) {
        report.suggested.push({
          name: list[0].name,
          ids: list.map((item) => item.id),
          note: '同名不同 ID，未自动合并',
        });
      }
    }

    if (persist && report.removed > 0) {
      // 被移除记录的 storage 保留，避免用户配置丢失
      this._savePluginRecords(keep);
      this._renderPluginManager();
      this._notifyPluginsChanged?.();
    }
    if (!silent) {
      const text = report.merged.length || report.removed
        ? `去重完成：合并 ${report.merged.length} 组，移除 ${report.removed} 条，隔离 ${report.isolated.length} 条`
        : '没有发现重复插件';
      this._toast(text, report.isolated.length ? 'info' : 'success', 4200);
    }
    return report;
  }

  _readPluginJson(prefix, id) {
    try {
      const parsed = JSON.parse(safeRead(prefix + id) || 'null');
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  _writePluginJson(prefix, id, value) {
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) {
      safeStore(prefix + id, '');
      return;
    }
    safeStore(prefix + id, JSON.stringify(value));
  }

  _pluginSettingsSchema(record) {
    return Array.isArray(record?.settingsSchema)
      ? record.settingsSchema.filter((item) => item && item.key)
      : [];
  }

  _pluginSettingsSchemaShape(schema) {
    const allowed = ['toggle', 'select', 'color', 'number', 'range', 'text', 'textarea', 'password', 'image'];
    return (Array.isArray(schema) ? schema : [])
      .filter((item) => item && item.key)
      .slice(0, 32)
      .map((item) => {
        const type = allowed.includes(item.type) ? item.type : 'text';
        const out = {
          key: String(item.key).slice(0, 48),
          label: String(item.label || item.key).slice(0, 64),
          type,
          default: item.default ?? '',
          help: item.help ? String(item.help).slice(0, 200) : '',
          placeholder: item.placeholder ? String(item.placeholder).slice(0, 120) : '',
          maxLength: clamp(Number(item.maxLength) || (type === 'textarea' ? 2000 : (type === 'password' ? 200 : 80)), 1, 4000),
          rows: clamp(Number(item.rows) || 3, 2, 10),
        };
        if (Number.isFinite(Number(item.min))) out.min = Number(item.min);
        if (Number.isFinite(Number(item.max))) out.max = Number(item.max);
        if (Number.isFinite(Number(item.step))) out.step = Number(item.step);
        if (Array.isArray(item.options)) {
          out.options = item.options.slice(0, 64).map(([value, label]) => [String(value), String(label ?? value).slice(0, 80)]);
        }
        return out;
      });
  }

  _dispatchPluginSettings(pluginId, key = '') {
    const handlers = this._pluginEventMap?.get(pluginId)?.get('settings');
    if (!handlers?.size) return;
    const values = this._pluginSettingsValues(pluginId);
    for (const handler of handlers) {
      try { handler({ plugin: pluginId, key, value: key ? values[key] : { ...values } }); }
      catch (err) { console.warn('[NEON//SCOPE] Plugin settings handler failed:', err); }
    }
  }

  _pluginNotifySettingsChanged(pluginId, key) {
    if (!this._isNative) return;
    try {
      window.chrome.webview.postMessage({ action: 'plugin-settings-changed', id: pluginId, key: String(key || '') });
    } catch { /* bridge is optional */ }
  }

  _pluginSettingsValues(id) {
    return this._readPluginJson(PLUGIN_SETTINGS_PREFIX, id) || {};
  }

  _pluginSettingsSet(id, key, value) {
    const values = this._pluginSettingsValues(id);
    if (value === undefined || value === null || value === '') delete values[key];
    else values[key] = value;
    this._writePluginJson(PLUGIN_SETTINGS_PREFIX, id, values);
    return values;
  }

  _pluginDataApi(id) {
    const read = () => this._readPluginJson(PLUGIN_DATA_PREFIX, id) || {};
    const write = (data) => this._writePluginJson(PLUGIN_DATA_PREFIX, id, data);
    return {
      get: (key, fallback = null) => {
        const data = read();
        return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : fallback;
      },
      set: (key, value) => {
        if (typeof key !== 'string' || !key) throw new Error('storage.set 需要字符串 key');
        const text = JSON.stringify(value);
        if (text && text.length > PLUGIN_DATA_MAX_CHARS) throw new Error('storage 值过大（上限 128 KB）');
        const data = read();
        data[key] = value === undefined ? null : value;
        write(data);
      },
      delete: (key) => {
        const data = read();
        delete data[key];
        write(data);
      },
      clear: () => write({}),
      keys: () => Object.keys(read()),
    };
  }

  _pluginAssetStore(id) {
    return this._readPluginJson(PLUGIN_ASSET_PREFIX, id) || {};
  }

  _pluginAssetDataUrl(id, ref) {
    if (typeof ref !== 'string' || !ref) return '';
    const asset = this._pluginAssetStore(id)[ref];
    return typeof asset === 'string' && asset.startsWith('data:') ? asset : '';
  }

  _imageFileToDataUrl(file, { max = 512, quality = 0.84 } = {}) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('无法读取文件'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('不是有效的图片'));
        img.onload = () => {
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const scale = Math.min(1, max / Math.max(iw, ih));
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const png = /^image\/(png|webp)$/i.test(String(file.type || ''));
          resolve(canvas.toDataURL(png ? 'image/png' : 'image/jpeg', quality));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  _pluginAssetPut(id, dataUrl, meta = {}) {
    const text = String(dataUrl || '');
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(text)) throw new Error('只支持 PNG / JPEG / WebP 图片');
    if (text.length > PLUGIN_ASSET_MAX_BYTES) throw new Error('图片过大（上限约 2 MB）');
    const assets = this._pluginAssetStore(id);
    const ref = meta.id && /^[a-z0-9_-]{1,48}$/i.test(meta.id)
      ? meta.id
      : `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    assets[ref] = text;
    this._writePluginJson(PLUGIN_ASSET_PREFIX, id, assets);
    this._pluginAssetImages?.delete(`${id}:${ref}`);
    return ref;
  }

  _pluginAssetImage(id, ref) {
    this._pluginAssetImages = this._pluginAssetImages || new Map();
    const cacheKey = `${id}:${ref}`;
    const cached = this._pluginAssetImages.get(cacheKey);
    if (cached) return cached.complete && cached.naturalWidth ? cached : null;
    const dataUrl = this._pluginAssetDataUrl(id, ref);
    if (!dataUrl) return null;
    const img = new Image();
    img.onload = () => this.visualizer?.syncOverlay();
    img.src = dataUrl;
    this._pluginAssetImages.set(cacheKey, img);
    return null;
  }

  _pluginAssetsApi(id) {
    return {
      put: (dataUrl, meta) => this._pluginAssetPut(id, dataUrl, meta || {}),
      get: (ref) => this._pluginAssetDataUrl(id, ref) || null,
      image: (ref) => this._pluginAssetImage(id, ref),
      remove: (ref) => {
        const assets = this._pluginAssetStore(id);
        if (!Object.prototype.hasOwnProperty.call(assets, ref)) return false;
        delete assets[ref];
        this._writePluginJson(PLUGIN_ASSET_PREFIX, id, assets);
        this._pluginAssetImages?.delete(`${id}:${ref}`);
        return true;
      },
    };
  }

  _pluginPermissions(record) {
    const declared = record?.manifest?.permissions;
    return Array.isArray(declared) ? declared.map((item) => String(item)) : null;
  }

  _pluginCan(record, permission) {
    const declared = this._pluginPermissions(record);
    return Array.isArray(declared) && declared.includes(permission);
  }

  _requirePluginPermission(record, permission, apiName) {
    if (this._pluginCan(record, permission)) return;
    throw new Error(`${apiName} 需要在 plugin.json 的 permissions 中声明 "${permission}"`);
  }

  _pluginEvents(pluginId) {
    this._pluginEventMap = this._pluginEventMap || new Map();
    let events = this._pluginEventMap.get(pluginId);
    if (!events) {
      events = new Map();
      this._pluginEventMap.set(pluginId, events);
    }
    return events;
  }

  _pluginOn(pluginId, event, handler) {
    if (typeof handler !== 'function') throw new Error('on() 需要回调函数');
    const events = this._pluginEvents(pluginId);
    if (!events.has(event)) events.set(event, new Set());
    events.get(event).add(handler);
    return () => events.get(event)?.delete(handler);
  }

  _emitPluginEvent(event, payload) {
    if (!this._pluginEventMap) return;
    for (const events of this._pluginEventMap.values()) {
      const handlers = events.get(event);
      if (!handlers?.size) continue;
      for (const handler of handlers) {
        try { handler(payload); } catch (err) { console.warn('[NEON//SCOPE] Plugin event handler failed:', err); }
      }
    }
  }

  _transportSnapshot() {
    return {
      playing: Boolean(this.audio?.playing),
      time: Number(this.audio?.getTime?.()) || 0,
      duration: Number(this.audio?.duration) || 0,
      bpm: Number(this.state?.bpm) || Number(this.state?.basicInfo?.bpm) || 0,
      loop: Boolean(this.state?.settings?.loop),
    };
  }

  _pluginImageFromUrl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = src;
    });
  }

  async _pluginLoadImage(record, src, { timeout = 15000 } = {}) {
    const url = String(src || '');
    if (!url) throw new Error('loadImage 需要 url 或 data URL');
    if (/^https?:/i.test(url)) this._requirePluginPermission(record, 'network', 'loadImage');
    this._pluginImageCache = this._pluginImageCache || new Map();
    if (this._pluginImageCache.has(url)) return this._pluginImageCache.get(url);
    try {
      const img = await this._pluginImageFromUrl(url);
      this._pluginImageCache.set(url, img);
      return img;
    } catch (err) {
      if (!/^https?:/i.test(url)) throw err;
      const res = await this._pluginProxyFetch(url, { timeout, binary: true });
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = await this._pluginImageFromUrl(objectUrl);
        this._pluginImageCache.set(url, img);
        return img;
      } finally {
        setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      }
    }
  }

  _normalizeProxyHeaders(headers) {
    const out = {};
    if (!headers) return out;
    const entries = headers instanceof Headers
      ? Array.from(headers.entries())
      : (Array.isArray(headers) ? headers : Object.entries(headers));
    for (const [key, value] of entries) {
      if (key === undefined || value === undefined) continue;
      out[String(key)] = String(value);
    }
    return out;
  }

  async _pluginProxyFetch(url, { method = 'GET', headers = null, body = null, timeout = 15000, binary = false } = {}) {
    if (typeof body === 'string' || body === undefined || body === null) {
      // plain payloads only
    } else {
      throw new Error('代理回退只支持字符串 body');
    }
    const payload = {
      url: String(url),
      method: String(method || 'GET').toUpperCase(),
      headers: this._normalizeProxyHeaders(headers),
      body: typeof body === 'string' ? body : null,
      timeoutMs: clamp(Number(timeout) || 15000, 1000, 60000),
      binary: Boolean(binary),
    };
    const res = await fetch('/api/net-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`代理请求失败 HTTP ${res.status}`);
    const data = await res.json().catch(() => null);
    if (!data || data.error) throw new Error(data?.error || '代理返回无效数据');
    let responseBody = data.text ?? '';
    if (data.base64) {
      const raw = atob(data.base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
      responseBody = bytes;
    }
    const status = clamp(Number(data.status) || 200, 200, 599);
    return new Response(responseBody, {
      status,
      statusText: data.statusText || '',
      headers: data.headers || {},
    });
  }

  async _pluginNetFetch(record, url, options = {}) {
    this._requirePluginPermission(record, 'network', 'net.fetch');
    const timeout = clamp(Number(options.timeout) || 15000, 1000, 60000);
    const { timeout: _ignored, proxy, ...init } = options;
    const target = String(url || '');
    if (!/^https?:\/\//i.test(target) && !target.startsWith('/')) throw new Error('net.fetch 只支持 http(s) 或同源路径');
    if (!proxy) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        return await fetch(target, { ...init, cache: 'no-store', signal: controller.signal });
      } catch (err) {
        // fall through to the host proxy
      } finally {
        clearTimeout(timer);
      }
    }
    return this._pluginProxyFetch(target, { ...init, timeout, binary: Boolean(options.binary) });
  }

  _clearPluginScopedData(id) {
    safeStore(PLUGIN_SETTINGS_PREFIX + id, '');
    safeStore(PLUGIN_DATA_PREFIX + id, '');
    safeStore(PLUGIN_ASSET_PREFIX + id, '');
    this._pluginEventMap?.delete(id);
    if (this._pluginAssetImages) {
      for (const key of [...this._pluginAssetImages.keys()]) {
        if (key.startsWith(`${id}:`)) this._pluginAssetImages.delete(key);
      }
    }
  }

  _validPluginName(name) {
    const id = String(name || '').trim().toLowerCase();
    if (id.startsWith(PLUGIN_PREFIX) && id.length > PLUGIN_PREFIX.length) return true;
    // 插件管理器本体是唯一豁免：它的名字叫 Tatsukini_N//S_Addon_Manager，
    // R / C 两个频道各一个仓库。只有它拆出去的 API 插件才必须叫 Tatsukini-Neon-*。
    return /^tatsukini[_-]?n[_\/-]*s[_-]?addon[_-]?manager(-[rc])?$/.test(id);
  }

  _esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** 插件通过 updateModule 改模块的外观与几何（只放行安全字段）。 */
  _pluginUpdateModule(id, patch = {}) {
    const mod = (this.state.modules || []).find((m) => m && m.id === id);
    if (!mod) return false;
    const num = (value, min, max, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? clamp(n, min, max) : fallback;
    };
    if (patch.x !== undefined || patch.y !== undefined) {
      const px = patch.x !== undefined ? num(patch.x, -STAGE_W, STAGE_W * 2, mod.x) : mod.x;
      const py = patch.y !== undefined ? num(patch.y, -STAGE_H, STAGE_H * 2, mod.y) : mod.y;
      const ppos = clampModulePosition(mod, px, py);
      mod.x = Math.round(ppos.x);
      mod.y = Math.round(ppos.y);
    }
    if (patch.w !== undefined) mod.w = Math.round(num(patch.w, 100, MAX_MODULE_W, mod.w));
    if (patch.h !== undefined) mod.h = Math.round(num(patch.h, 60, MAX_MODULE_H, mod.h));
    if (patch.opacity !== undefined) mod.opacity = clamp(num(patch.opacity, 0, 1, mod.opacity ?? 1), 0, 1);
    if (patch.bgOpacity !== undefined) mod.bgOpacity = clamp(num(patch.bgOpacity, 0, 1, mod.bgOpacity ?? 1), 0, 1);
    if (patch.chartOpacity !== undefined) mod.chartOpacity = clamp(num(patch.chartOpacity, 0, 1, mod.chartOpacity ?? 1), 0, 1);
    if (patch.rotation !== undefined) mod.rotation = clamp(num(patch.rotation, -180, 180, mod.rotation || 0), -180, 180);
    if (typeof patch.color === 'string') {
      mod.color = isHexColor(patch.color) ? normalizeHexInput(patch.color, '#FF4F8B') : null;
    }
    if (patch.hidden !== undefined) {
      mod.hidden = !!patch.hidden;
      this._renderLibrary();
    }
    this.visualizer?.syncOverlay();
    if (this.state.selectedId === mod.id) {
      this._syncGeometryFields(mod);
      this._syncModuleColorFields(mod);
    }
    this._persist();
    return true;
  }

  /** 渲染插件注入到属性检查器里的面板。 */
  _renderPluginInspectorSections() {
    const host = this.dom.pluginInspectorSections;
    if (!host) return;
    // 插件设置是「模块外观」的追加项，不另起板块：把它挪进外观面板末尾
    const appearanceHead = document.querySelector('[data-i18n="inspector.appearance"]');
    const appearanceSection = appearanceHead?.closest('.inspector-section');
    if (appearanceSection && host.parentElement !== appearanceSection) {
      appearanceSection.appendChild(host);
    }
    const mod = this._selected();
    if (!mod || !this._pluginSections.size) {
      host.innerHTML = '';
      return;
    }
    host.innerHTML = '';
    for (const [pluginId, sections] of this._pluginSections) {
      if (!this._pluginRuntimes.has(pluginId)) continue;
      for (const section of sections) {
        // placement: 'section'（默认）单独成块；'inline' 追加进「模块外观」面板内部。
        // 头部一律由宿主渲染，插件只提供 label / code 文本，禁止自带样式。
        const inline = section.placement === 'inline';
        const wrap = document.createElement('div');
        wrap.className = inline ? 'plugin-inset-section' : 'inspector-section plugin-inspector-section';
        wrap.dataset.pluginSection = `${pluginId}:${section.id}`;
        if (section.label) {
          const head = document.createElement('div');
          head.className = inline ? 'section-head section-subhead' : 'section-head';
          const title = document.createElement('span');
          title.textContent = section.label;
          head.appendChild(title);
          if (section.code) {
            const code = document.createElement('em');
            code.textContent = section.code;
            head.appendChild(code);
          }
          wrap.appendChild(head);
        }
        const body = document.createElement('div');
        body.className = 'plugin-section-body';
        wrap.appendChild(body);
        host.appendChild(wrap);
        try {
          section.mount({
            pluginId,
            container: body,
            modules: () => (this.state.modules || []).map((item) => ({
              id: item.id, type: item.type, title: item.title || '',
              x: item.x, y: item.y, w: item.w, h: item.h,
              opacity: item.opacity ?? 1, bgOpacity: item.bgOpacity ?? 1,
              chartOpacity: item.chartOpacity ?? 1, rotation: item.rotation || 0,
              color: item.color || null, hidden: !!item.hidden,
            })),
            selected: () => mod.id,
            updateModule: (id, patch) => this._pluginUpdateModule(id, patch),
            toast: (message, tone) => this._toast(String(message), tone || 'info', 3200),
            refresh: () => this._renderPluginInspectorSections(),
          });
        } catch (err) {
          body.textContent = `面板渲染失败：${err.message}`;
          console.warn('[NEON//SCOPE] Plugin section failed:', pluginId, section.id, err);
        }
      }
    }
  }

  /** 插件管理器的两个频道仓库，随更新通道切换。 */
  _addonManagerRepo(channel = this._currentChannel()) {
    return channel === 'release'
      ? 'Tatsukini/Tatsukini_N-S_Addon_Manager-R'
      : 'Tatsukini/Tatsukini_N-S_Addon_Manager-C';
  }

  /** 程序本体是否自带插件管理器：自用/dev 构建自带，发布包靠安装管理器插件。 */
  _pluginManagerAvailable() {
    if (this._forceManagerDownload) return false;
    if (APP_ADDON_MANAGER_BUNDLED) return true;
    const ids = ['tatsukini-n-s-addon-manager', 'tatsukini-n-s-addon-manager-r', 'tatsukini-n-s-addon-manager-c'];
    return this._pluginRecords().some((record) => ids.includes(String(record.id || '').toLowerCase()) && record.enabled !== false);
  }

  async _installAddonManager() {
    const repo = this._addonManagerRepo();
    if (this.dom.pluginSourceInput) this.dom.pluginSourceInput.value = repo;
    if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `正在下载插件管理器 · ${repo}`;
    await this._installPlugin('github');
    this._renderPluginManager();
  }

  /** 渲染插件注入到 设置 → 插件 页里的面板。 */
  _renderPluginSettingsPanels() {
    const host = this.dom.pluginAddonPanels;
    if (!host) return;
    host.innerHTML = '';
    if (!this._pluginSettingsPanels.size) return;
    for (const [pluginId, panels] of this._pluginSettingsPanels) {
      if (!this._pluginRuntimes.has(pluginId)) continue;
      for (const panel of panels) {
        const wrap = document.createElement('div');
        wrap.className = 'plugin-addon-panel';
        wrap.dataset.pluginPanel = `${pluginId}:${panel.id}`;
        const head = document.createElement('div');
        head.className = 'plugin-addon-panel-head';
        head.textContent = panel.label;
        const body = document.createElement('div');
        body.className = 'plugin-addon-panel-body';
        wrap.append(head, body);
        host.appendChild(wrap);
        try {
          panel.mount({
            pluginId,
            container: body,
            addons: this._pluginRuntimes.get(pluginId)?.addons || null,
            toast: (message, tone) => this._toast(String(message), tone || 'info', 3200),
            refresh: () => this._renderPluginSettingsPanels(),
          });
        } catch (err) {
          body.textContent = `面板渲染失败：${err.message}`;
          console.warn('[NEON//SCOPE] Plugin settings panel failed:', pluginId, panel.id, err);
        }
      }
    }
  }

  _renderPluginManager() {
    if (!this.dom.pluginList) return;
    if (!this._pluginManagerAvailable()) {
      const channel = this._currentChannel();
      const repo = this._addonManagerRepo(channel);
      this.dom.pluginList.innerHTML = `
        <div class="plugin-card plugin-card-addon">
          <div class="plugin-card-main">
            <div class="plugin-card-name">Tatsukini_N//S_Addon_Manager <em>未安装</em></div>
            <div class="plugin-card-meta" title="${this._esc(repo)}">${this._esc(repo)}</div>
            <p class="plugin-addon-note">这个版本的 NEON//SCOPE 不再内置插件管理器。装上它才能在这里安装、更新、启用插件。插件管理器的频道会跟着更新通道切换（当前：${channel === 'release' ? '稳定版 R' : 'Canary C'}）。</p>
          </div>
          <button type="button" class="mini-action" data-addon-manager-install>下载插件管理器</button>
        </div>`;
      return;
    }
    const records = this._pluginRecords();
    if (!records.length) {
      this.dom.pluginList.innerHTML = '<div class="plugin-empty">还没有安装插件 · 从 GitHub 或 PNPM 安装</div>';
      return;
    }
    this.dom.pluginList.innerHTML = records.map((plugin) => {
      const settings = this._pluginSettingsSchema(plugin);
      const open = this._pluginSettingsOpenId === plugin.id;
      return `
      <div class="plugin-card">
        <div class="plugin-card-main">
          <div class="plugin-card-head">
            ${plugin.iconData ? `<img class="plugin-card-icon" src="${this._esc(plugin.iconData)}" alt="" loading="lazy" />` : ''}
            <div class="plugin-card-name">${this._esc(plugin.name)} <em>v${this._esc(plugin.version)}</em> <em>${plugin.enabled ? 'ENABLED' : 'DISABLED'}</em></div>
          </div>
          <div class="plugin-card-meta" title="${this._esc(plugin.source)}">${this._esc(plugin.source)}</div>
          <div class="plugin-card-meta">${this._esc(plugin.lastError || `${plugin.moduleCount || 0} 个模块${plugin.codeHash ? ` · CODE ${plugin.codeHash.slice(0, 8)}` : ''}`)}</div>
        </div>
        <div class="plugin-card-actions">
          ${settings.length ? `<button class="mini-action" data-plugin-action="settings" data-plugin-id="${this._esc(plugin.id)}">${open ? '收起' : '设置'}</button>` : ''}
          <button class="mini-action" data-plugin-action="toggle" data-plugin-id="${this._esc(plugin.id)}">${plugin.enabled ? '停用' : '启用'}</button>
          <button class="mini-action" data-plugin-action="reload" data-plugin-id="${this._esc(plugin.id)}">重载</button>
          <button class="mini-action" data-plugin-action="remove" data-plugin-id="${this._esc(plugin.id)}">卸载</button>
        </div>
      </div>${open ? this._renderPluginSettingsPanel(plugin, settings) : ''}`;
    }).join('');
  }

  _renderPluginSettingsPanel(plugin, schema) {
    const values = this._pluginSettingsValues(plugin.id);
    const fields = schema.map((option) => {
      const raw = Object.prototype.hasOwnProperty.call(values, option.key) ? values[option.key] : option.default;
      const help = option.help ? `<small class="plugin-setting-help">${this._esc(option.help)}</small>` : '';
      if (option.type === 'toggle') {
        return `<label class="check-row compact"><input type="checkbox" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" ${raw ? 'checked' : ''}/><span>${this._esc(option.label)}</span></label>${help}`;
      }
      if (option.type === 'select') {
        const opts = (option.options || []).map(([value, label]) => `<option value="${this._esc(value)}" ${String(raw) === String(value) ? 'selected' : ''}>${this._esc(label)}</option>`).join('');
        return `<label class="module-option-field"><span>${this._esc(option.label)}</span><select data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}">${opts}</select></label>${help}`;
      }
      if (option.type === 'color') {
        return `<label class="module-option-field module-option-color"><span>${this._esc(option.label)}</span><input type="color" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" ${this._colorInputAttrs(raw, option.default)} /></label>${help}`;
      }
      if (option.type === 'number' || option.type === 'range') {
        if (option.type === 'range') {
          const output = `${this._formatStepValue(Number(raw) || 0, option.step)}${option.unit || ''}`;
          return `<div class="field-row module-option-range"><label class="field-label">${this._esc(option.label)} <output data-plugin-output="${option.key}" data-plugin-id="${this._esc(plugin.id)}">${output}</output></label><input type="range" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" min="${option.min ?? 0}" max="${option.max ?? 100}" step="${option.step ?? 1}" value="${Number(raw) || 0}" /></div>${help}`;
        }
        return `<label class="module-option-field"><span>${this._esc(option.label)}</span><input type="number" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" min="${option.min ?? ''}" max="${option.max ?? ''}" step="${option.step ?? 'any'}" value="${Number(raw)}" /></label>${help}`;
      }
      if (option.type === 'textarea') {
        return `<label class="module-option-field module-option-textarea"><span>${this._esc(option.label)}</span><textarea data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" rows="${option.rows || 3}" maxlength="${option.maxLength || 2000}" placeholder="${this._esc(option.placeholder || '')}">${this._esc(String(raw ?? ''))}</textarea></label>${help}`;
      }
      if (option.type === 'image') {
        const dataUrl = this._pluginAssetDataUrl(plugin.id, String(raw ?? ''));
        return `<div class="module-option-field module-option-image"><span>${this._esc(option.label)}</span><div class="opt-image-row">${dataUrl ? `<img src="${dataUrl}" alt="" />` : '<span class="opt-image-empty">未选择图片</span>'}<button type="button" class="mini-action" data-plugin-image-pick="${option.key}" data-plugin-id="${this._esc(plugin.id)}">选择图片…</button>${dataUrl ? `<button type="button" class="mini-action" data-plugin-image-clear="${option.key}" data-plugin-id="${this._esc(plugin.id)}">清除</button>` : ''}<input type="file" accept="image/png,image/jpeg,image/webp" data-plugin-image-file="${option.key}" data-plugin-id="${this._esc(plugin.id)}" hidden /></div></div>${help}`;
      }
      const type = option.type === 'password' ? 'password' : 'text';
      return `<label class="module-option-field${type === 'password' ? ' module-option-password' : ''}"><span>${this._esc(option.label)}</span><span class="opt-secret"><input type="${type}" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" value="${this._esc(String(raw ?? ''))}" maxlength="${option.maxLength || 80}" placeholder="${this._esc(option.placeholder || '')}" autocomplete="off" />${type === 'password' ? `<button type="button" class="mini-action" data-plugin-reveal="${option.key}" data-plugin-id="${this._esc(plugin.id)}">显示</button>` : ''}</span></label>${help}`;
    }).join('');
    return `<div class="plugin-settings-panel">
      <div class="plugin-settings-title">插件设置 · ${this._esc(plugin.name)}</div>
      ${fields}
      <p class="plugin-settings-note">这些值只保存在本机，不写入 .NEON 工程；卸载插件时会一并清除。</p>
    </div>`;
  }

  async _fetchPluginText(url) {
    const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'text/plain, application/json, */*' } });
    if (!response.ok) throw new Error(`下载失败 HTTP ${response.status}`);
    return response.text();
  }

  _validatePluginManifest(manifest, fallbackName) {
    if (!manifest || typeof manifest !== 'object') throw new Error('缺少 plugin.json');
    const apiVersion = Number(manifest.apiVersion);
    if (![1, 2, 3].includes(apiVersion)) throw new Error('仅支持 apiVersion: 1 / 2 / 3');
    const name = manifest.name || fallbackName;
    if (!this._validPluginName(name)) throw new Error(`插件名必须以 ${PLUGIN_PREFIX} 开头`);
    const entry = String(manifest.entry || 'index.js');
    const icon = manifest.icon ? String(manifest.icon) : '';
    if (icon && (icon.includes('..') || icon.startsWith('/') || icon.startsWith('\\'))) throw new Error('icon 必须位于插件根目录');
    if (entry.includes('..') || entry.startsWith('/') || entry.startsWith('\\')) throw new Error('entry 必须位于插件根目录');
    const declared = Array.isArray(manifest.permissions) ? manifest.permissions.map((item) => String(item)) : [];
    const permissions = declared.filter((item) => PLUGIN_ALLOWED_PERMISSIONS.includes(item));
    const unknownPermissions = declared.filter((item) => !PLUGIN_ALLOWED_PERMISSIONS.includes(item));
    const asList = (value) => (Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : []);
    return {
      ...manifest,
      name,
      entry,
      apiVersion,
      permissions,
      unknownPermissions,
      entrypoints: manifest.entrypoints && typeof manifest.entrypoints === 'object' ? manifest.entrypoints : { main: entry },
      depends: manifest.depends && typeof manifest.depends === 'object' ? manifest.depends : {},
      conflicts: asList(manifest.conflicts),
      loadAfter: asList(manifest.loadAfter),
      loadBefore: asList(manifest.loadBefore),
    };
  }

  /** 读取插件包里的 1:1 图标，转成 data URL 存进记录（上限 96KB）。 */
  async _pluginIconDataFromUrl(url) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return '';
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) return '';
      if (blob.size > 96 * 1024) return '';
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
    } catch { return ''; }
  }

  async _pluginIconDataFromFile(file) {
    if (!file || !String(file.type).startsWith('image/')) return '';
    if (file.size > 96 * 1024) return '';
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }
  async _confirmPluginPermissions(manifest) {
    const perms = (manifest.permissions || []).filter((item) => item !== 'modules');
    if (!perms.length) return true;
    const labels = {
      network: '访问网络（net.fetch / loadImage）',
      storage: '在本机保存插件数据',
      assets: '在本机保存图片资源',
      clipboard: '写入剪贴板',
      openExternal: '打开外部链接',
    };
    const text = `插件「${manifest.name}」请求：${perms.map((item) => labels[item] || item).join('；')}。只安装可信插件，继续吗？`;
    return this._showConfirm(text, { title: '插件权限', confirmText: '安装', cancelText: '取消' });
  }

  async _fetchGithubRef(owner, repo, branch) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}?t=${Date.now()}`,
        { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) return '';
      const data = await res.json().catch(() => null);
      return data?.object?.sha || '';
    } catch {
      return '';
    }
  }

  async _fetchGithubFile(owner, repo, ref, filePath) {
    const clean = String(filePath || '').replace(/^\.?\//, '');
    const encoded = clean.split('/').map((part) => encodeURIComponent(part)).join('/');
    // A commit SHA is immutable and raw serves it without CDN staleness, so
    // pinned reads skip the API entirely (the 60/hr unauthenticated quota is
    // shared by every Contents request).
    if (/^[0-9a-f]{40}$/i.test(String(ref || ''))) {
      const pinned = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encoded}`, { cache: 'force-cache', headers: { Accept: 'text/plain, */*' } });
      if (!pinned.ok) throw new Error(`下载失败 HTTP ${pinned.status}`);
      return pinned.text();
    }
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}&t=${Date.now()}`;
    try {
      const res = await fetch(apiUrl, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github.raw' },
      });
      if (res.ok) return await res.text();
      // 403 / 429 is the unauthenticated rate limit; fall back to raw.
      if (res.status !== 403 && res.status !== 429) throw new Error(`下载失败 HTTP ${res.status}`);
      this._githubApiLimited = true;
    } catch (err) {
      if (err?.message?.startsWith('下载失败')) throw err;
    }
    // raw.githubusercontent ignores query strings for caching, so only use it
    // as a best-effort fallback when the Contents API is rate limited.
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encoded}?t=${Date.now()}`;
    const res = await fetch(rawUrl, { cache: 'reload', headers: { Accept: 'text/plain, */*' } });
    if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
    return res.text();
  }

  async _fetchGithubPlugin(raw) {
    let text = String(raw || '').trim().replace(/^github:/i, '');
    const match = text.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
    if (match) text = `${match[1]}/${match[2]}`;
    text = text.replace(/\.git$/i, '').replace(/\/+$/, '');
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text)) throw new Error('请输入 owner/repo 或 GitHub 仓库地址');
    const [owner, repo] = text.split('/');
    if (!this._validPluginName(repo)) throw new Error(`仓库名必须以 ${PLUGIN_PREFIX} 开头`);
    let ref = '';
    for (const branch of ['main', 'master']) {
      ref = await this._fetchGithubRef(owner, repo, branch);
      if (ref) break;
    }
    const candidates = ref ? [ref] : ['main', 'master'];
    let manifest = null;
    let code = '';
    let lastError = null;
    for (const candidate of candidates) {
      try {
        manifest = this._validatePluginManifest(
          JSON.parse(await this._fetchGithubFile(owner, repo, candidate, 'plugin.json')), repo);
        code = await this._fetchGithubFile(owner, repo, candidate, manifest.entry);
        lastError = null;
        break;
      } catch (err) {
        manifest = null;
        lastError = err;
      }
    }
    if (!manifest) {
      throw lastError || new Error(`无法读取 ${owner}/${repo} 的插件清单`);
    }
    if (!manifest.repository) manifest.repository = `https://github.com/${owner}/${repo}`;
    return {
      manifest,
      code,
      source: `github:${owner}/${repo}`,
      version: manifest.version || '0.0.0',
      pinned: Boolean(ref),
    };
  }

  async _fetchPnpmPlugin(raw) {
    const pkg = String(raw || '').trim().replace(/^(pnpm|npm):/i, '');
    if (!pkg || pkg.startsWith('@')) throw new Error('暂只支持无 scope 的 PNPM 包名');
    if (!this._validPluginName(pkg)) throw new Error(`包名必须以 ${PLUGIN_PREFIX} 开头`);
    const meta = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`, { cache: 'no-store' }).then(async (res) => {
      if (!res.ok) throw new Error(`PNPM 包不存在或不可访问 HTTP ${res.status}`);
      return res.json();
    });
    if (!this._validPluginName(meta.name)) throw new Error(`包名必须以 ${PLUGIN_PREFIX} 开头`);
    const version = meta.version || '0.0.0';
    const base = `https://unpkg.com/${encodeURIComponent(pkg)}@${encodeURIComponent(version)}/`;
    const manifest = this._validatePluginManifest(JSON.parse(await this._fetchPluginText(`${base}plugin.json`)), meta.name);
    const code = await this._fetchPluginText(`${base}${manifest.entry}`);
    return { manifest, code, source: `pnpm:${pkg}`, version };
  }

  // ── 整合包（.neonaddpk）──────────────────────────────────────────
  // 结构：info.json + addon_list.json + local_pack/<id>/…（本地插件源码）
  _addonPackName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `NEON-addonpack-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }

  async _exportAddonPack() {
    const records = this._pluginRecords();
    if (!records.length) {
      this._toast('还没有安装插件，没什么可导出的', 'info', 2600);
      return;
    }
    const encoder = new TextEncoder();
    const entries = [];
    const remote = [];
    const locals = [];
    for (const record of records) {
      const source = String(record.source || '');
      if (source.startsWith('local:')) locals.push(record);
      else remote.push({ id: record.id, name: record.name, source, version: record.version || '0.0.0', enabled: record.enabled !== false });
    }
    const name = this._addonPackName();
    const info = {
      format: 'neonaddpk',
      formatVersion: 1,
      name,
      version: '1.0.0',
      author: 'NEON//SCOPE',
      createdAt: new Date().toISOString(),
      app: APP_VERSION_TAG,
      description: `整合包，包含 ${remote.length} 个远程插件与 ${locals.length} 个本地插件`,
    };
    entries.push({ name: 'info.json', data: encoder.encode(JSON.stringify(info, null, 2)) });
    const addonList = {
      format: 'neonaddpk',
      formatVersion: 1,
      pinned: true,
      autoUpgrade: false,
      createdAt: info.createdAt,
      plugins: remote,
      local: locals.map((record) => ({ id: record.id, name: record.name, version: record.version || '0.0.0', path: `local_pack/${record.id}` })),
    };
    entries.push({ name: 'addon_list.json', data: encoder.encode(JSON.stringify(addonList, null, 2)) });
    for (const record of locals) {
      const entry = String(record.entry || 'index.js').replace(/^\.\//, '');
      const manifest = {
        ...(record.manifest || {}),
        name: record.name,
        id: record.id,
        version: record.version || '0.0.0',
        entry,
        apiVersion: Number(record.manifest?.apiVersion) || 3,
        permissions: record.manifest?.permissions || ['modules'],
      };
      entries.push({ name: `local_pack/${record.id}/plugin.json`, data: encoder.encode(JSON.stringify(manifest, null, 2)) });
      entries.push({ name: `local_pack/${record.id}/${entry}`, data: encoder.encode(String(record.code || '')) });
      if (typeof record.iconData === 'string' && record.iconData.startsWith('data:image/')) {
        const base64 = record.iconData.split(',')[1] || '';
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        entries.push({ name: `local_pack/${record.id}/icon.png`, data: bytes });
      }
    }
    entries.push({
      name: 'README.txt',
      data: encoder.encode([
        'NEON//SCOPE 整合包（.neonaddpk）',
        '',
        'zip 结构：',
        '  info.json        整合包基本信息（名称 / 版本 / 创建时间 / 宿主版本）',
        '  addon_list.json  所需插件清单，含版本号；合并时不会自动升级已安装插件',
        '  local_pack/      本地插件源码，导入时自动放入插件目录',
        '',
        '这个压缩包就是一个普通 zip，扩展名只是约定。',
      ].join('\n')),
    });
    const zip = await createZip(entries);
    const blob = new Blob([zip], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.neonaddpk`;
    a.click();
    URL.revokeObjectURL(url);
    this._toast(`已导出整合包：${remote.length} 个远程插件 · ${locals.length} 个本地插件`, 'success', 4200);
    return addonList;
  }

  async _importAddonPackFile(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const files = await readZip(bytes);
      const decoder = new TextDecoder();
      const readJson = (path) => {
        const data = files.get(path);
        return data ? JSON.parse(decoder.decode(data)) : null;
      };
      const list = readJson('addon_list.json');
      if (!list) throw new Error('整合包里缺少 addon_list.json');
      const info = readJson('info.json') || {};
      const installed = new Map(this._pluginRecords().map((item) => [item.id, item]));

      // 本地插件：把 local_pack 下的文件还原成 File 列表，走本地安装流程
      const groups = new Map();
      for (const [path, data] of files) {
        if (!path.startsWith('local_pack/')) continue;
        const relative = path.slice('local_pack/'.length);
        const [dir, ...rest] = relative.split('/');
        if (!dir || !rest.length) continue;
        if (!groups.has(dir)) groups.set(dir, []);
        const fileName = rest.join('/');
        const fake = new File([data], fileName.split('/').pop(), { type: 'text/plain' });
        Object.defineProperty(fake, 'webkitRelativePath', { value: `${dir}/${fileName}` });
        groups.get(dir).push(fake);
      }
      let localInstalled = 0;
      const skipped = [];
      for (const [dir, group] of groups) {
        try {
          // 已安装且版本不同则跳过：整合包不自动升级本地插件
          const manifestFile = group.find((file) => String(file.webkitRelativePath || '').endsWith('/plugin.json'));
          let packManifest = null;
          if (manifestFile) {
            try { packManifest = JSON.parse(await manifestFile.text()); } catch { packManifest = null; }
          }
          const packId = String(packManifest?.id || dir);
          const existing = this._pluginRecords().find((record) => record.id === packId);
          if (existing && packManifest && String(existing.version) !== String(packManifest.version)) {
            skipped.push(`${existing.name}（已装 ${existing.version}，包内 ${packManifest.version}，不自动升级）`);
            continue;
          }
          await this._installLocalPluginFiles(group);
          localInstalled += 1;
        } catch (err) {
          this._toast(`本地插件导入失败：${err.message}`, 'error', 4200);
        }
      }

      // 远程插件：已装的一律跳过，不自动升级；只补缺
      let remoteInstalled = 0;
      for (const item of list.plugins || []) {
        const source = String(item.source || '');
        const existing = installed.get(item.id);
        if (existing) {
          if (String(existing.version) !== String(item.version)) skipped.push(`${item.name}（已装 ${existing.version}，包内 ${item.version}，不自动升级）`);
          continue;
        }
        try {
          const kind = source.startsWith('pnpm:') ? 'pnpm' : 'github';
          const target = source.includes(':') ? source.slice(source.indexOf(':') + 1) : source;
          await this._installPluginSource(kind, target);
          remoteInstalled += 1;
        } catch (err) {
          this._toast(`安装 ${item.name} 失败：${err.message}`, 'error', 5000);
        }
      }
      const parts = [`本地 ${localInstalled} 个`, `远程 ${remoteInstalled} 个`];
      if (skipped.length) parts.push(`跳过 ${skipped.length} 个（版本不同，未升级）`);
      this._toast(`整合包「${info.name || file.name}」导入完成：${parts.join(' · ')}`, 'success', 5200);
      this._renderPluginManager();
    } catch (err) {
      this._toast(`整合包导入失败：${err.message}`, 'error', 6000);
    }
  }

  // ── 插件市场 ─────────────────────────────────────────────
  _openMarket() {
    const modal = $('#marketModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    const host = $('#marketHost');
    if (host && !host.value) host.value = safeRead('neon.market.host') || '';
    this._renderMarket();
  }

  _closeMarket() {
    $('#marketModal')?.classList.add('hidden');
  }

  async _renderMarket() {
    const host = String($('#marketHost')?.value || '').trim();
    try { safeStore('neon.market.host', host); } catch { /* 存储不可用 */ }
    const list = $('#marketResults');
    const status = $('#marketStatus');
    if (!list) return;
    list.innerHTML = '';
    if (status) status.textContent = '正在加载…';
    try {
      if (host) {
        const client = createMarketClient();
        const data = await client.list(host, { limit: 40 });
        if (status) status.textContent = `远程市场 · ${data.total || data.items.length} 个插件`;
        for (const item of data.items) {
          list.appendChild(this._marketCard({
            name: item.name || item.id,
            version: item.latestVersion || '',
            subtitle: `${item.author || '未知作者'} · ${(item.tags || []).join(' / ')}`,
            sources: item.sources || [],
          }));
        }
        if (!data.items.length) list.innerHTML = '<p class="section-help">市场里没有插件</p>';
      } else {
        const records = this._pluginRecords();
        const history = this._pluginHistory();
        const sources = collectMarketSources(records, history);
        // 作者仓库：把 Tatsukini 名下的插件仓库也纳入本地聚合
        const authorSources = await collectAuthorSources('Tatsukini');
        const knownSources = new Set(sources.map((item) => item.source));
        for (const item of authorSources) {
          if (!knownSources.has(item.source)) sources.push(item);
        }
        if (!sources.length) {
          if (status) status.textContent = '本地聚合：没有可查询的来源';
          list.innerHTML = '<p class="section-help">还没有安装过插件，安装后会在这里列出可下载版本。</p>';
          return;
        }
        const entries = await aggregateLocalMarket(sources, {
          onError: (source, err) => console.warn('[market] 聚合失败', source, err),
        });
        if (status) status.textContent = `本地聚合 · ${entries.length} 个插件 · ${sources.length} 个来源`;
        for (const entry of entries) {
          list.appendChild(this._marketCard({
            name: entry.name,
            version: entry.latestVersion || '',
            subtitle: entry.source,
            versions: entry.versions.map((v) => v.version),
            sources: [{ type: entry.source.split(':')[0], source: entry.source }],
          }));
        }
      }
    } catch (err) {
      if (status) status.textContent = `市场不可用：${err.message}`;
      list.innerHTML = `<p class="section-help">${this._esc(err.message)}</p>`;
    }
  }

  _marketCard({ name, version, subtitle = '', versions = [], sources = [] }) {
    const card = document.createElement('div');
    card.className = 'market-item';
    const source = sources[0]?.source || sources[0]?.repo || '';
    const options = (versions.length ? versions : [version]).filter(Boolean)
      .map((v) => `<option value="${this._esc(v)}">${this._esc(v)}</option>`).join('');
    card.innerHTML = `
      <div class="market-item-main">
        <div class="market-item-name">${this._esc(name)} <em style="color:var(--muted);font-style:normal">${this._esc(version || '')}</em></div>
        <div class="market-item-meta">${this._esc(subtitle || source)}</div>
      </div>
      ${options ? `<select class="select">${options}</select>` : ''}
      <button class="btn ghost" data-market-install ${source ? '' : 'disabled'}>安装</button>`;
    const select = card.querySelector('select');
    const button = card.querySelector('[data-market-install]');
    button?.addEventListener('click', async () => {
      const target = source || (sources[0]?.repo ? `github:${sources[0].repo}` : '');
      if (!target) return;
      button.disabled = true;
      button.textContent = '安装中…';
      try {
        const kind = target.startsWith('pnpm:') ? 'pnpm' : 'github';
        const value = target.replace(/^(github|pnpm):/, '');
        await this._installPluginSource(kind, value);
        await this._dedupePluginRecords({ silent: true });
        button.textContent = '已安装';
      } catch (err) {
        button.disabled = false;
        button.textContent = '安装';
        this._toast(`安装失败：${err.message}`, 'error', 5000);
      }
    });
    if (select && version) select.value = version;
    return card;
  }

  _pluginHistory() {
    try {
      const parsed = JSON.parse(safeRead('neon.plugin.history') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  async _installPlugin(kind) {
    const raw = this.dom.pluginSourceInput?.value || '';
    try {
      await this._installPluginSource(kind, raw);
    } catch (err) {
      this.dom.pluginStatus.textContent = `插件安装失败：${err.message}`;
      this._toast(`插件安装失败：${err.message}`, 'error', 5200);
    }
  }

  /** 安装入口的公共实现：给 UI 和插件管理器插件共用，返回安装后的记录。 */
  async _installPluginSource(kind, raw) {
    this.dom.pluginStatus.textContent = '正在下载并校验插件…';
    const data = kind === 'github' ? await this._fetchGithubPlugin(raw) : await this._fetchPnpmPlugin(raw);
    if (!(await this._confirmPluginPermissions(data.manifest))) {
      this.dom.pluginStatus.textContent = '已取消安装';
      return null;
    }
    if (data.manifest.unknownPermissions?.length) {
      this._toast(`已忽略未知权限：${data.manifest.unknownPermissions.join('、')}`, 'info', 4200);
    }
    const records = this._pluginRecords().filter((p) => p.id !== (data.manifest.id || data.manifest.name.toLowerCase()));
    const record = {
      id: String(data.manifest.id || data.manifest.name.toLowerCase()),
      name: data.manifest.name,
      version: data.version,
      source: data.source,
      entry: data.manifest.entry,
      manifest: data.manifest,
      code: data.code,
      enabled: true,
      installedAt: new Date().toISOString(),
      lastError: '',
    };
    // 包里若有 1:1 图标就一起存下来，插件列表里当图标用
    if (data.manifest.icon) {
      const iconName = String(data.manifest.icon);
      const src = String(data.source || '');
      let iconUrl = '';
      if (src.startsWith('github:')) iconUrl = `https://raw.githubusercontent.com/${src.slice(7)}/HEAD/${iconName}`;
      else if (src.startsWith('pnpm:')) iconUrl = `https://unpkg.com/${src.slice(5)}/${iconName}`;
      if (iconUrl) record.iconData = await this._pluginIconDataFromUrl(iconUrl);
    }
    records.push(record);
    this._savePluginRecords(records);
    if (this._standaloneSettings) {
      this._renderPluginManager();
      this._notifyPluginsChanged();
      this.dom.pluginStatus.textContent = `已安装 ${record.name}，主窗口正在启用`;
      this._toast(`插件已安装 · ${record.name}`, 'success', 2800);
      return record;
    }
    const loaded = await this._activatePlugin(record);
    this._renderPluginManager();
    this.dom.pluginStatus.textContent = loaded ? `已安装并启用 ${record.name}` : `已安装 ${record.name}，但激活失败`;
    if (loaded) this._toast(`插件已安装 · ${record.name}`, 'success', 2800);
    return record;
  }

  async _installLocalPluginFiles(fileList) {
    try {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      const normalized = (file) => String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
      const manifests = files.filter((file) => normalized(file).toLowerCase().endsWith('/plugin.json') || normalized(file).toLowerCase() === 'plugin.json');
      manifests.sort((a, b) => normalized(a).split('/').length - normalized(b).split('/').length);
      if (!manifests.length) throw new Error('文件夹根目录缺少 plugin.json');
      const manifestFile = manifests[0];
      const manifestPath = normalized(manifestFile);
      const root = manifestPath.split('/').slice(0, -1).join('/');
      const folderName = root.split('/').filter(Boolean).pop() || '';
      const manifest = this._validatePluginManifest(JSON.parse(await manifestFile.text()), folderName);
      if (!(await this._confirmPluginPermissions(manifest))) {
        this.dom.pluginStatus.textContent = '已取消安装';
        return;
      }
      if (manifest.unknownPermissions?.length) {
        this._toast(`已忽略未知权限：${manifest.unknownPermissions.join('、')}`, 'info', 4200);
      }
      const entryPath = (root ? `${root}/` : '') + manifest.entry.replace(/^\.\//, '');
      const entryFile = files.find((file) => normalized(file) === entryPath);
      if (!entryFile) throw new Error(`文件夹中缺少入口文件：${manifest.entry}`);
      const code = await entryFile.text();
      const id = String(manifest.id || manifest.name.toLowerCase());
      const records = this._pluginRecords().filter((p) => p.id !== id);
      const record = {
        id,
        name: manifest.name,
        version: manifest.version || '0.0.0',
        source: `local:${folderName || manifest.name}`,
        entry: manifest.entry,
        manifest,
        code,
        enabled: true,
        installedAt: new Date().toISOString(),
        lastError: '',
      };
      records.push(record);
      this._savePluginRecords(records);
      if (this._standaloneSettings) {
        this._renderPluginManager();
        this._notifyPluginsChanged();
        this.dom.pluginStatus.textContent = `已导入本地插件 ${record.name}，主窗口正在启用`;
        this._toast(`本地插件已导入 · ${record.name}`, 'success', 2800);
        return;
      }
      const loaded = await this._activatePlugin(record);
      this._renderPluginManager();
      this.dom.pluginStatus.textContent = loaded ? `已导入本地插件 ${record.name}` : `已导入 ${record.name}，但激活失败`;
      if (loaded) this._toast(`本地插件已导入 · ${record.name}`, 'success', 2800);
    } catch (err) {
      this.dom.pluginStatus.textContent = `本地插件导入失败：${err.message}`;
      this._toast(`本地插件导入失败：${err.message}`, 'error', 5200);
    }
  }

  async _checkPluginUpdates() {
    const records = this._pluginRecords();
    if (!records.length) {
      this.dom.pluginStatus.textContent = '还没有安装插件';
      return;
    }
    const remote = records.filter((record) => !String(record.source || '').startsWith('local:'));
    if (!remote.length) {
      this.dom.pluginStatus.textContent = '本地插件没有更新源，请重新导入文件夹';
      return;
    }
    this.dom.pluginStatus.textContent = '正在检查插件更新…';
    this._githubApiLimited = false;
    const updates = [];
    const failures = [];
    let checked = 0;
    for (const record of remote) {
      try {
        const data = await this._fetchPluginUpdate(record);
        checked += 1;
        if (!data) continue;
        const newer = this._versionNewer(data.version, record.version);
        const remoteHash = await this._pluginCodeHash(data.code);
        const drifted = record.codeHash
          ? Boolean(remoteHash) && remoteHash !== record.codeHash
          : typeof record.code === 'string' && record.code !== data.code;
        if (newer || drifted) {
          updates.push({
            id: record.id,
            name: record.name,
            currentVersion: record.version || '0.0.0',
            latestVersion: data.version,
            note: !newer && drifted ? '代码已变化' : '',
            source: record.source,
          });
        }
      } catch (err) {
        failures.push(`${record.name}: ${err.message}`);
        console.warn(`[NEON//SCOPE] Update check failed for ${record.id}:`, err);
      }
    }
    const fallbackNote = this._githubApiLimited ? '（GitHub API 限流，已用 CDN 回退）' : '';
    if (!updates.length) {
      this.dom.pluginStatus.textContent = checked
        ? `已检查 ${checked} 个插件，均为最新版本${fallbackNote}`
        : `更新检查失败：${failures[0] || '请检查网络后重试'}`;
      if (checked) this._toast('所有插件均为最新版本', 'success', 2600);
      return;
    }
    this.dom.pluginStatus.textContent = `发现 ${updates.length} 个可用更新`;
    if (this._isNative) {
      try { window.chrome.webview.postMessage({ action: 'plugin-update-prompt', updates }); } catch { /* bridge is optional */ }
      return;
    }
    const confirmed = await this._showConfirm(
      `发现 ${updates.length} 个插件更新，全部更新吗？`,
      { title: '插件更新', confirmText: '全部更新', cancelText: '取消' }
    );
    if (confirmed) await this._applyPluginUpdates(updates.map((item) => item.id));
  }

  _versionNewer(latest, current) {
    const parse = (value) => String(value || '0').split(/[.-]/).map((part) => {
      const match = String(part).match(/^\d+/);
      return match ? Number(match[0]) : 0;
    });
    const a = parse(latest);
    const b = parse(current);
    const length = Math.max(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
      const left = a[i] || 0;
      const right = b[i] || 0;
      if (left !== right) return left > right;
    }
    return false;
  }

  async _fetchPluginUpdate(record) {
    const source = String(record.source || '');
    if (source.startsWith('github:')) return this._fetchGithubPlugin(source.slice(7));
    if (source.startsWith('pnpm:')) return this._fetchPnpmPlugin(source.slice(5));
    throw new Error('本地插件没有更新源');
  }

  async _applyPluginUpdates(ids) {
    const wanted = new Set((Array.isArray(ids) ? ids : []).map((item) => String(item)));
    if (!wanted.size) return;
    if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `正在更新 ${wanted.size} 个插件…`;
    let updated = 0;
    const failures = [];
    for (const id of wanted) {
      const record = this._pluginRecords().find((item) => item.id === id);
      if (!record) continue;
      try {
        const data = await this._fetchPluginUpdate(record);
        if (!data) throw new Error('更新源没有返回数据');
        const next = {
          ...record,
          name: data.manifest.name,
          version: data.version,
          entry: data.manifest.entry,
          manifest: data.manifest,
          code: data.code,
          enabled: true,
          installedAt: new Date().toISOString(),
          lastError: '',
        };
        const records = this._pluginRecords().filter((item) => item.id !== id);
        records.push(this._pluginPersistRecord(next));
        this._savePluginRecords(records);
        const ok = await this._activatePlugin(next);
        if (ok) updated += 1;
        else failures.push(`${record.name}: ${next.lastError || '激活失败'}`);
      } catch (err) {
        failures.push(`${record.name}: ${err.message}`);
      }
    }
    this._renderPluginManager();
    this._renderLibrary();
    this.visualizer?.syncOverlay();
    if (this.dom.pluginStatus) {
      this.dom.pluginStatus.textContent = failures.length
        ? `已更新 ${updated} 个，${failures.length} 个失败：${failures.join('；')}`
        : `已更新 ${updated} 个插件`;
    }
    this._toast(failures.length ? `插件更新完成，${failures.length} 个失败` : `插件已更新 · ${updated} 个`,
      failures.length ? 'error' : 'success', 4200);
    if (this._isNative) this._notifyPluginsChanged();
  }

  async _reloadPlugin(id) {
    const record = this._pluginRecords().find((item) => item.id === id);
    if (!record) return;
    const remote = String(record.source || '').startsWith('github:') || String(record.source || '').startsWith('pnpm:');
    if (!remote) {
      await this._activatePlugin(record);
      return;
    }
    try {
      const data = await this._fetchPluginUpdate(record);
      if (!data) throw new Error('更新源没有返回数据');
      const next = {
        ...record,
        name: data.manifest.name,
        version: data.version,
        entry: data.manifest.entry,
        manifest: data.manifest,
        code: data.code,
        enabled: true,
        installedAt: new Date().toISOString(),
        lastError: '',
      };
      // 更新时同样拉一次图标，避免只有全新安装才带图标
      if (data.manifest.icon) {
        const iconName = String(data.manifest.icon);
        const src = String(data.source || record.source || '');
        let iconUrl = '';
        if (src.startsWith('github:')) iconUrl = `https://raw.githubusercontent.com/${src.slice(7)}/HEAD/${iconName}`;
        else if (src.startsWith('pnpm:')) iconUrl = `https://unpkg.com/${src.slice(5)}/${iconName}`;
        if (iconUrl) next.iconData = await this._pluginIconDataFromUrl(iconUrl);
      }
      const records = this._pluginRecords().filter((item) => item.id !== id);
      records.push(this._pluginPersistRecord(next));
      this._savePluginRecords(records);
      const ok = await this._activatePlugin(next);
      if (this.dom.pluginStatus) {
        this.dom.pluginStatus.textContent = ok
          ? `已重新下载并加载 ${record.name}`
          : `重载 ${record.name} 失败：${next.lastError || '激活失败'}`;
      }
    } catch (err) {
      if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `重载 ${record.name} 失败：${err.message}`;
      this._toast(`插件重载失败：${err.message}`, 'error', 4200);
    }
  }

  _pluginPersistRecord(record) {
    const { _deactivate, _modules, ...rest } = record;
    return rest;
  }

  async _pluginCodeHash(code) {
    try {
      const bytes = new TextEncoder().encode(String(code || ''));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      return '';
    }
  }

  _notifyPluginsChanged() {
    // 让另一个窗口（设置窗口）装完插件后，主窗口立刻热加载，不用重启程序。
    try { localStorage.setItem('neon.plugins.rev', String(Date.now())); } catch { /* storage may be unavailable */ }
    if (!this._isNative) return;
    try { window.chrome.webview.postMessage({ action: 'plugins-changed' }); } catch { /* bridge is optional */ }
  }

  _watchPluginChangesAcrossWindows() {
    if (this._pluginWatchBound) return;
    this._pluginWatchBound = true;
    window.addEventListener('storage', (event) => {
      if (event.key !== 'neon.plugins.rev') return;
      if (this._standaloneSettings) return;
      this._reloadPluginsFromStorage?.().catch(() => {});
    });
  }

  async _activatePlugin(record) {
    const previous = this._pluginRuntimes.get(record.id);
    try {
      if (previous?.deactivate) { try { await previous.deactivate(); } catch { /* ignore */ } }
      const blob = new Blob([record.code], { type: 'text/javascript' });
      const url = URL.createObjectURL(blob);
      let module;
      try { module = await import(url); } finally { URL.revokeObjectURL(url); }
      if (typeof module.activate !== 'function') throw new Error('插件必须导出 activate(context)');
      const pending = [];
      const pendingSections = [];
      const pendingPanels = [];
      const pluginId = record.id;
      const runtime = { deactivate: null, types: [], settingsSchema: [] };
      const emitSettings = (key, value) => {
        const handlers = this._pluginEventMap?.get(pluginId)?.get('settings');
        if (!handlers?.size) return;
        for (const handler of handlers) {
          try { handler({ plugin: pluginId, key, value }); } catch (err) { console.warn('[NEON//SCOPE] Plugin settings handler failed:', err); }
        }
      };
      const context = {
        apiVersion: 3,
        app: 'NEON//SCOPE',
        version: { app: APP_VERSION_TAG, channel: APP_CHANNEL_KIND, api: 3 },
        plugin: { id: pluginId, name: record.name, version: record.version },
        // 宿主声明的命名钩子：插件只能在这里挂载，不直接改宿主代码
        hooks: {
          on: (name, fn, options = {}) => this._addPluginHook(pluginId, 'listener', name, fn, options.priority),
          wrap: (name, fn, options = {}) => this._addPluginHook(pluginId, 'wrap', name, fn, options.priority),
          emit: (name, payload) => this._emitPluginHook(`plugin:${name}`, payload),
          list: () => this._hookNames(),
        },
        registerModule: (spec) => pending.push(spec),
        /** 在设置 → 插件 页里注入一块面板（给插件管理器这类插件用）。 */
        registerSettingsPanel: (spec) => {
          if (!spec || typeof spec.mount !== 'function') return;
          pendingPanels.push({
            id: String(spec.id || `panel-${pendingPanels.length + 1}`).slice(0, 48),
            label: String(spec.label || '插件面板').slice(0, 32),
            mount: spec.mount,
          });
        },
        /** 插件管理能力：给「插件管理器」插件用的特权接口。 */
        addons: {
          list: () => this._pluginRecords().map((p) => ({
            id: p.id, name: p.name, version: p.version,
            enabled: p.enabled !== false, source: p.source || '',
            // 让管理器能看到每个插件声明的 API 版本，便于判断是否需要升级
            apiVersion: Number(p.manifest?.apiVersion) || 2,
            modules: Array.isArray(p._modules) ? p._modules.length : (Number(p.moduleCount) || 0),
          })),
          install: async (source, kind = 'github') => {
            const record = await this._installPluginSource(kind, String(source || ''));
            return record ? { id: record.id, name: record.name, version: record.version } : null;
          },
          remove: async (id) => {
            const record = this._pluginRecords().find((p) => p.id === id);
            if (!record) return false;
            const runtime = this._pluginRuntimes.get(id);
            if (runtime?.deactivate) { try { await runtime.deactivate(); } catch { /* ignore */ } }
            this._pluginRuntimes.delete(id);
            this._pluginSections.delete(id);
            this._pluginSettingsPanels?.delete(id);
            this._removePluginModules(record);
            this._clearPluginScopedData?.(id);
            this._savePluginRecords(this._pluginRecords().filter((p) => p.id !== id));
            this._renderPluginManager();
            this._renderPluginInspectorSections();
            this._renderLibrary();
            this._notifyPluginsChanged?.();
            this._persist();
            return true;
          },
          enable: async (id) => {
            const record = this._pluginRecords().find((p) => p.id === id);
            if (!record || record.enabled !== false) return false;
            const records = this._pluginRecords().map((p) => (p.id === id ? { ...p, enabled: true } : p));
            this._savePluginRecords(records);
            await this._activatePlugin(this._pluginRecords().find((p) => p.id === id));
            this._renderPluginManager();
            return true;
          },
          disable: async (id) => {
            const record = this._pluginRecords().find((p) => p.id === id);
            if (!record || record.enabled === false) return false;
            const runtime = this._pluginRuntimes.get(id);
            if (runtime?.deactivate) { try { await runtime.deactivate(); } catch { /* ignore */ } }
            this._pluginRuntimes.delete(id);
            this._pluginSections.delete(id);
            this._pluginSettingsPanels?.delete(id);
            this._removePluginModules(record);
            const records = this._pluginRecords().map((p) => (p.id === id ? { ...p, enabled: false } : p));
            this._savePluginRecords(records);
            this._renderPluginManager();
            this._renderPluginInspectorSections();
            this._renderLibrary();
            this._persist();
            return true;
          },
        },
        registerInspectorSection: (spec) => {
          if (!spec || typeof spec.mount !== 'function') return;
          pendingSections.push({
            id: String(spec.id || `section-${pendingSections.length + 1}`).slice(0, 48),
            label: String(spec.label || '插件面板').slice(0, 32),
            code: String(spec.code || 'PLUGIN').slice(0, 24),
            mount: spec.mount,
          });
        },
        log: (...args) => console.log(`[plugin:${pluginId}]`, ...args),
        toast: (message, tone = 'info') => this._toast(String(message), tone, 3000),
        settings: {
          define: (schema) => { runtime.settingsSchema = this._pluginSettingsSchemaShape(schema); },
          get: (key, fallback = null) => {
            const values = this._pluginSettingsValues(pluginId);
            return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : fallback;
          },
          all: () => ({ ...this._pluginSettingsValues(pluginId) }),
          set: (key, value) => {
            if (typeof key !== 'string' || !key) throw new Error('settings.set 需要字符串 key');
            this._pluginSettingsSet(pluginId, key, value);
            emitSettings(key, value);
            this._pluginNotifySettingsChanged(pluginId, key);
          },
          onChange: (handler) => this._pluginOn(pluginId, 'settings', handler),
        },
        storage: this._pluginDataApi(pluginId),
        assets: this._pluginAssetsApi(pluginId),
        net: { fetch: (url, options) => this._pluginNetFetch(record, url, options) },
        loadImage: (src, options) => this._pluginLoadImage(record, src, options),
        on: (event, handler) => this._pluginOn(pluginId, String(event), handler),
        openExternal: (url) => {
          this._requirePluginPermission(record, 'openExternal', 'openExternal');
          this._openExternal(String(url));
        },
        clipboard: {
          writeText: async (text) => {
            this._requirePluginPermission(record, 'clipboard', 'clipboard.writeText');
            await navigator.clipboard.writeText(String(text ?? ''));
          },
        },

        // ── 音频分析（只读，无需权限）──────────────────────────────────
        audio: {
          frame: () => this.audio._lastFrame || null,
          get time() { return this.audio.getTime() || 0; },
          get duration() { return Number(this.audio.duration) || 0; },
          get playing() { return !!this.audio.playing; },
          get hasAudio() { return !!this.audio.hasAudio; },
          get bpm() { return Number(this.audio._lastFrame?.bpm) || 0; },
          get beatPhase() { return Number(this.audio._lastFrame?.beatPhase) || 0; },
          level: () => {
            const f = this.audio._lastFrame;
            return f ? {
              rmsL: f.rmsL, rmsR: f.rmsR, peakL: f.peakL, peakR: f.peakR,
              low: f.low, mid: f.mid, high: f.high, energy: f.energy, centroid: f.centroid,
            } : null;
          },
          spectrum: (bars = 64) => {
            const size = clamp(Math.round(Number(bars) || 64), 4, 512);
            const out = new Float32Array(size);
            try { this.audio.getMiniSpectrum(out, size); } catch { /* silent */ }
            return out;
          },
          waveform: () => this.audio._lastFrame?.tdL || new Float32Array(0),
        },

        // ── 舞台与工程（只读）──────────────────────────────────────────
        stage: {
          get width() { return STAGE_W; },
          get height() { return STAGE_H; },
          get fps() { return Number(this.visualizer?.fps) || 0; },
          get exporting() { return !!this.state.exporting; },
          get editing() { return !!this.state.settings.editing; },
        },
        project: {
          modules: () => (this.state.modules || []).map((mod) => ({
            id: mod.id, type: mod.type, title: mod.title || '',
            x: mod.x, y: mod.y, w: mod.w, h: mod.h,
            hidden: !!mod.hidden, opacity: mod.opacity ?? 1,
            rotation: mod.rotation || 0,
          })),
          selected: () => {
            const mod = this._selected();
            return mod ? { id: mod.id, type: mod.type, title: mod.title || '', x: mod.x, y: mod.y, w: mod.w, h: mod.h } : null;
          },
          info: () => ({ ...(this.state.info || {}) }),
          midi: () => {
            const midi = this.state.midiMerged || this.state.midi;
            return midi ? {
              files: (this.state.midiLayers || []).length,
              tracks: Number(midi.trackCount) || 0,
              notes: Number(midi.noteCount) || 0,
              duration: Number(midi.duration) || 0,
              bpm: Number(midi.bpm) || 0,
            } : null;
          },
          animation: () => (this.state.animationCues || []).map((cue) => ({
            id: cue.id, type: cue.type, time: cue.time, duration: cue.duration,
          })),
        },
        theme: {
          get: () => this._resolveThemeColors(),
          get accent() { return this.state.settings.accent; },
        },
        ui: {
          confirm: (message, options = {}) => this._showConfirm(String(message), {
            title: options.title || '确认操作',
            confirmText: options.confirmText || '确认',
            cancelText: options.cancelText || '取消',
          }),
          setEditing: (value) => this._setEditing(!!value),
          seek: (seconds) => this.audio.seek(clamp(Number(seconds) || 0, 0, Number(this.audio.duration) || 0)),
        },
        draw: {
          roundRect, spacedText, fitCanvasText, withAlpha, rgba, mixHex, lighten, darken,
          clamp, lerp, hexToRgb, luminance,
        },
        files: {
          pick: ({ accept = '', multiple = false } = {}) => new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            if (accept) input.accept = String(accept);
            input.multiple = !!multiple;
            input.style.display = 'none';
            document.body.appendChild(input);
            const done = (result) => { input.remove(); resolve(result); };
            input.addEventListener('change', () => done(Array.from(input.files || [])), { once: true });
            input.addEventListener('cancel', () => done([]), { once: true });
            input.click();
          }),
          readText: (file) => (typeof file?.text === 'function' ? file.text() : Promise.reject(new Error('readText 需要 File 对象'))),
          readBytes: (file) => (typeof file?.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.reject(new Error('readBytes 需要 File 对象'))),
        },
      };
      await module.activate(context);

      // Validate everything before touching the live registry so a broken
      // update leaves the previously working version in place.
      const prepared = pending.map((spec) => this._buildPluginModule(record, spec));

      if (previous?.types?.length) {
        for (const type of previous.types) {
          delete MODULE_DEFS[type];
          delete MODULE_OPTIONS[type];
          unregisterPluginDrawer(type);
          const index = MODULE_ORDER.indexOf(type);
          if (index >= 0) MODULE_ORDER.splice(index, 1);
        }
      }

      const registered = [];
      for (const item of prepared) {
        MODULE_DEFS[item.type] = item.def;
        if (!MODULE_ORDER.includes(item.type)) MODULE_ORDER.push(item.type);
        MODULE_OPTIONS[item.type] = item.options;
        registerPluginDrawer(item.type, item.draw);
        registered.push(item.type);
      }

      runtime.deactivate = typeof module.deactivate === 'function' ? module.deactivate : null;
      runtime.types = registered;
      runtime.sections = pendingSections;
      runtime.panels = pendingPanels;
      runtime.addons = context.addons;
      this._pluginRuntimes.set(record.id, runtime);
      if (pendingSections.length) this._pluginSections.set(record.id, pendingSections);
      else this._pluginSections.delete(record.id);
      if (pendingPanels.length) this._pluginSettingsPanels.set(record.id, pendingPanels);
      else this._pluginSettingsPanels.delete(record.id);
      this._renderPluginInspectorSections();
      this._renderPluginSettingsPanels();
      record._deactivate = runtime.deactivate;
      record._modules = registered;
      record.moduleCount = registered.length;
      record.settingsSchema = runtime.settingsSchema;
      record.codeHash = await this._pluginCodeHash(record.code);
      record.lastError = '';
      record.enabled = true;
      const records = this._pluginRecords();
      const index = records.findIndex((p) => p.id === record.id);
      const persistable = this._pluginPersistRecord(record);
      if (index >= 0) {
        records[index] = {
          ...records[index],
          enabled: true,
          moduleCount: registered.length,
          settingsSchema: runtime.settingsSchema,
          codeHash: record.codeHash,
          lastError: '',
        };
      } else records.push(persistable);
      this._savePluginRecords(records);
      this._renderLibrary();
      this.visualizer?.syncOverlay();
      return true;
    } catch (err) {
      record.lastError = err.message;
      record.enabled = Boolean(previous);
      this._pluginEventMap?.delete(record.id);
      const records = this._pluginRecords();
      const index = records.findIndex((p) => p.id === record.id);
      if (index >= 0) records[index] = { ...records[index], enabled: record.enabled, lastError: err.message };
      this._savePluginRecords(records);
      console.error(`[NEON//SCOPE] Plugin "${record.id}" failed:`, err);
      return false;
    }
  }

  _buildPluginModule(plugin, spec) {
    if (!spec || typeof spec !== 'object') throw new Error('registerModule 需要模块描述对象');
    if (typeof spec.draw !== 'function') throw new Error('模块缺少 draw 函数');
    const localId = String(spec.id || '').replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    if (!localId) throw new Error('模块缺少 id');
    const type = `${plugin.id}:${localId}`;
    const def = {
      name: String(spec.name || localId),
      code: String(spec.code || 'PLUGIN MODULE'),
      glyph: String(spec.glyph || '◆').slice(0, 2),
      about: String(spec.about || `Plugin module from ${plugin.name}`),
      w: clamp(Number(spec.w) || 360, 100, 1200),
      h: clamp(Number(spec.h) || 220, 80, 800),
      category: String(spec.category || 'PLUGIN'),
      plugin: plugin.id,
    };
    if (spec.hiddenByDefault) def.defaultHidden = true;
    for (const [key, limit] of [['minW', 1200], ['maxW', 1200], ['minH', 800], ['maxH', 800]]) {
      const value = Number(spec[key]);
      if (Number.isFinite(value) && value > 0) def[key] = Math.min(value, limit);
    }
    if (def.minW && def.maxW && def.minW > def.maxW) [def.minW, def.maxW] = [def.maxW, def.minW];
    if (def.minH && def.maxH && def.minH > def.maxH) [def.minH, def.maxH] = [def.maxH, def.minH];
    if (typeof spec.onPointer === 'function') def.onPointer = spec.onPointer;
    if (typeof spec.icon === 'string' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(spec.icon) && spec.icon.length < 96 * 1024) {
      def.icon = spec.icon;
    }
    return {
      type,
      def,
      options: Array.isArray(spec.options) ? spec.options.filter((o) => o && o.key).slice(0, 40) : [],
      draw: spec.draw,
    };
  }

  // ── 插件钩子总线（Fabric API 里 hook / event 那一层） ────────────────
  // 插件不再去改宿主代码，只能在宿主声明的命名钩子上挂载：
  //   hooks.on(name, fn, { priority })   事件，按优先级顺序调用
  //   hooks.wrap(name, fn, { priority }) 变换器，返回值链式传递（相当于受控的 mixin）
  _hookState() {
    if (!this._hooks) this._hooks = { listeners: new Map(), wrappers: new Map() };
    return this._hooks;
  }

  _hookPriority(priority) {
    const table = { highest: 400, high: 200, normal: 0, low: -200, lowest: -400 };
    if (typeof priority === 'number' && Number.isFinite(priority)) return priority;
    return table[String(priority || 'normal')] ?? 0;
  }

  _addPluginHook(pluginId, kind, name, fn, priority) {
    if (typeof name !== 'string' || !name || typeof fn !== 'function') return () => {};
    const state = this._hookState();
    const map = kind === 'wrap' ? state.wrappers : state.listeners;
    if (!map.has(name)) map.set(name, []);
    const entry = { pluginId, fn, priority: this._hookPriority(priority) };
    map.get(name).push(entry);
    map.get(name).sort((a, b) => b.priority - a.priority);
    return () => {
      const list = map.get(name);
      if (!list) return;
      const index = list.indexOf(entry);
      if (index >= 0) list.splice(index, 1);
      if (!list.length) map.delete(name);
    };
  }

  _clearPluginHooks(pluginId) {
    const state = this._hookState();
    for (const map of [state.listeners, state.wrappers]) {
      for (const [name, list] of map) {
        const kept = list.filter((entry) => entry.pluginId !== pluginId);
        if (kept.length) map.set(name, kept);
        else map.delete(name);
      }
    }
  }

  _emitPluginHook(name, payload) {
    const list = this._hookState().listeners.get(name);
    if (!list || !list.length) return payload;
    for (const entry of [...list]) {
      try { entry.fn(payload); } catch (err) { console.warn('[NEON//SCOPE] hook failed:', name, entry.pluginId, err); }
    }
    return payload;
  }

  _applyPluginHook(name, value, ...extra) {
    const list = this._hookState().wrappers.get(name);
    if (!list || !list.length) return value;
    let current = value;
    for (const entry of [...list]) {
      try {
        const next = entry.fn(current, ...extra);
        if (next !== undefined) current = next;
      } catch (err) { console.warn('[NEON//SCOPE] wrap failed:', name, entry.pluginId, err); }
    }
    return current;
  }

  _hookNames() {
    const state = this._hookState();
    return {
      listeners: [...state.listeners.keys()].sort(),
      wrappers: [...state.wrappers.keys()].sort(),
    };
  }

  async _loadEnabledPlugins() {
    // 每次加载插件前先核对 API 模组（插件管理器）在不在，缺了就按当前频道自动下载
    await this._ensureAddonApi();
    const records = this._orderedPluginRecords(this._pluginRecords());
    for (const record of records) {
      if (!record.enabled) continue;
      await this._activatePlugin(record);
    }
    this._restorePluginModulesFromStorage();
    this._renderPluginManager();
    this._emitPluginHook('app:plugins-ready', { count: records.length });
  }

  /** API 模组（Addon Manager）自检：缺失时静默补装一次，失败不阻塞启动 */
  async _ensureAddonApi() {
    try {
      if (this._pluginManagerAvailable()) return true;
      await this._installAddonManager();
      if (this._pluginManagerAvailable()) {
        this._toast('已自动安装 API 模组（插件管理器）', 'success', 3200);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[NEON//SCOPE] API 模组自动安装失败：', err);
      return false;
    }
  }

  /**
   * 依赖排序 + 冲突检查（Fabric loader 那一层）。
   * 支持 depends / conflicts / loadAfter / loadBefore，版本用简单 semver 范围。
   */
  _orderedPluginRecords(records) {
    const list = (records || []).filter((record) => record && record.enabled !== false);
    const byId = new Map(list.map((record) => [record.id, record]));
    const manifestOf = (record) => record.manifest || {};
    const result = [];
    const state = new Map(); // id -> 'visiting' | 'done'

    const conflictsWith = (record) => {
      const meta = manifestOf(record);
      const declared = Array.isArray(meta.conflicts) ? meta.conflicts : [];
      return declared
        .map((item) => String(item).replace(/@.*/, ''))
        .filter((id) => byId.has(id));
    };

    const visit = (record, stack) => {
      const mark = state.get(record.id);
      if (mark === 'done') return;
      if (mark === 'visiting') {
        this._pluginLoadWarning(record.id, `循环依赖：${[...stack, record.id].join(' → ')}`);
        return;
      }
      state.set(record.id, 'visiting');
      const meta = manifestOf(record);
      // loadAfter 先加载，loadBefore 后加载（这里只保证 after 的顺序）
      const after = Array.isArray(meta.loadAfter) ? meta.loadAfter.map(String) : [];
      for (const dep of after) {
        const target = byId.get(dep);
        if (target) visit(target, [...stack, record.id]);
      }
      const depends = meta.depends && typeof meta.depends === 'object' ? meta.depends : {};
      for (const [depId, range] of Object.entries(depends)) {
        if (depId === 'neon-scope' || depId === 'api') continue;
        if (!byId.has(depId)) this._pluginLoadWarning(record.id, `缺少依赖 ${depId}${range ? `（${range}）` : ''}`);
      }
      for (const other of conflictsWith(record)) {
        this._pluginLoadWarning(record.id, `与已安装插件 ${other} 声明冲突`);
      }
      state.set(record.id, 'done');
      result.push(record);
    };

    for (const record of list) visit(record, []);
    // 关闭的插件保持原顺序排在后面，不参与排序但也不丢
    for (const record of records || []) {
      if (!list.includes(record)) result.push(record);
    }
    return result;
  }

  _pluginLoadWarning(pluginId, message) {
    const record = this._pluginRecords().find((item) => item.id === pluginId);
    const text = `插件 ${record?.name || pluginId}：${message}`;
    console.warn('[NEON//SCOPE]', text);
    this._pluginLoadWarnings = this._pluginLoadWarnings || [];
    this._pluginLoadWarnings.push(text);
    if (this._pluginLoadWarnings.length > 40) this._pluginLoadWarnings.shift();
  }

  async _reloadPluginsFromStorage() {
    const records = this._pluginRecords();
    const enabled = new Set(records.filter((record) => record.enabled).map((record) => record.id));
    for (const id of [...this._pluginRuntimes.keys()]) {
      if (enabled.has(id)) continue;
      this._removePluginModules({ id, _modules: [] });
      this._clearPluginHooks(id);
    }
    for (const record of this._orderedPluginRecords(records)) {
      if (!record.enabled) continue;
      await this._activatePlugin(record);
    }
    this._restorePluginModulesFromStorage({ allowWithoutRestore: true });
    this._renderPluginManager();
    this._renderLibrary();
    this.visualizer?.syncOverlay();
    this._persist();
  }

  _restorePluginModulesFromStorage({ allowWithoutRestore = false } = {}) {
    try {
      // The persisted project is only authoritative when the user asked for it.
      // Running this on a fresh boot re-appended the previous session's whole
      // module list (with fresh timestamp IDs) on top of the default project,
      // which duplicated modules on every launch.
      if (!allowWithoutRestore && !this._forceRestore && !this.state.settings.restoreAutosave) return;
      const pluginTypes = new Set();
      for (const runtime of this._pluginRuntimes.values()) {
        for (const type of runtime.types || []) pluginTypes.add(type);
      }
      if (!pluginTypes.size) return;
      const raw = JSON.parse(safeRead(STORAGE_KEY) || '{}');
      if (!Array.isArray(raw.modules)) return;
      const existing = new Set((this.state.modules || []).map((m) => m.id));
      const missing = [];
      for (const mod of raw.modules) {
        if (!mod || !pluginTypes.has(mod.type) || existing.has(mod.id)) continue;
        existing.add(mod.id);
        missing.push(mod);
      }
      if (!missing.length) return;
      const restored = this._sanitizeModules(missing);
      this.state.modules = [...(this.state.modules || []), ...restored];
      this.visualizer?.syncOverlay();
      this._renderLibrary();
      this._persist();
    } catch { /* ignore corrupt legacy state */ }
  }

  _removePluginModules(record) {
    const runtime = this._pluginRuntimes.get(record.id);
    const types = runtime?.types?.length ? runtime.types : (record._modules || []);
    for (const type of types) {
      delete MODULE_DEFS[type];
      delete MODULE_OPTIONS[type];
      unregisterPluginDrawer(type);
      const index = MODULE_ORDER.indexOf(type);
      if (index >= 0) MODULE_ORDER.splice(index, 1);
    }
    this._pluginRuntimes.delete(record.id);
    this._pluginEventMap?.delete(record.id);
    const removed = (this.state.modules || []).filter((m) => String(m.type).startsWith(`${record.id}:`));
    for (const mod of removed) {
      this.visualizer?.states?.delete(mod.id);
      if (this._moduleMenuId === mod.id) this._moduleMenuId = null;
    }
    if (removed.length) {
      const removedIds = new Set(removed.map((mod) => mod.id));
      this.state.modules = (this.state.modules || []).filter((m) => !removedIds.has(m.id));
      if (this.state.selectedId && removedIds.has(this.state.selectedId)) {
        this.state.selectedId = null;
        this._syncSelectionUI(null);
      }
    }
    const slots = this._layoutSlots();
    let slotsChanged = false;
    for (const slot of slots) {
      const modules = slot?.layout?.modules;
      if (!Array.isArray(modules)) continue;
      const kept = modules.filter((m) => !String(m?.type).startsWith(`${record.id}:`));
      if (kept.length !== modules.length) {
        slot.layout.modules = kept;
        slotsChanged = true;
      }
    }
    if (slotsChanged) safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
    record._modules = [];
  }

  async _removePlugin(id) {
    const records = this._pluginRecords();
    const record = records.find((p) => p.id === id);
    if (!record) return;
    if (this._standaloneSettings) {
      this._savePluginRecords(records.filter((p) => p.id !== id));
      this._clearPluginScopedData(id);
      this._renderPluginManager();
      this._notifyPluginsChanged();
      this._toast(`插件已卸载 · ${record.name}`, 'info', 2400);
      return;
    }
    if (record._deactivate) { try { await record._deactivate(); } catch { /* ignore */ } }
    this._removePluginModules(record);
    this._clearPluginScopedData(id);
    this._savePluginRecords(records.filter((p) => p.id !== id));
    this._renderPluginManager();
    this._renderLibrary();
    this.visualizer?.syncOverlay();
    this._persist();
    this._toast(`插件已卸载 · ${record.name}`, 'info', 2400);
  }

  async _togglePlugin(id) {
    const records = this._pluginRecords();
    const record = records.find((p) => p.id === id);
    if (!record) return;
    if (this._standaloneSettings) {
      record.enabled = !record.enabled;
      this._savePluginRecords(records);
      this._renderPluginManager();
      this._notifyPluginsChanged();
      return;
    }
    if (record.enabled) {
      if (record._deactivate) { try { await record._deactivate(); } catch { /* ignore */ } }
      this._removePluginModules(record);
      record.enabled = false;
      this._savePluginRecords(records);
    } else {
      await this._activatePlugin(record);
    }
    this._renderPluginManager();
    this._renderLibrary();
    this.visualizer?.syncOverlay();
    this._persist();
  }

  _layoutSlots() {
    try {
      const parsed = JSON.parse(safeRead(LAYOUT_SLOTS_KEY) || '[]');
      return Array.from({ length: 5 }, (_, index) => parsed[index] || null);
    } catch {
      return Array.from({ length: 5 }, () => null);
    }
  }

  _layoutPayload() {
    return {
      format: 'neon-scope-layout',
      version: 1,
      savedAt: new Date().toISOString(),
      title: this.audio.track?.name || 'NEON//SCOPE',
      preset: this.state.preset || 'custom',
      modules: JSON.parse(JSON.stringify(this.state.modules || [])),
    };
  }

  _renderLayoutSlotInfo() {
    if (!this.dom.layoutSlotInfo || !this.dom.layoutSlotSelect) return;
    const index = Number(this.dom.layoutSlotSelect.value) - 1;
    const slot = this._layoutSlots()[index];
    this.dom.layoutSlotInfo.textContent = slot
      ? `SLOT ${index + 1} · ${slot.layout?.modules?.length || 0} 个模块 · ${new Date(slot.savedAt).toLocaleString()}`
      : `SLOT ${index + 1} 为空 · 仅保存舞台排版，不影响 .NEON 工程与音频`;
  }

  _saveLayoutSlot() {
    const index = Number(this.dom.layoutSlotSelect.value) - 1;
    const slots = this._layoutSlots();
    const layout = this._layoutPayload();
    slots[index] = { savedAt: layout.savedAt, layout };
    safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
    this._renderLayoutSlotInfo();
    this._toast(`舞台排版已保存到 SLOT ${index + 1}`, 'success', 2200);
  }

  _applyLayout(layout) {
    if (!layout || !Array.isArray(layout.modules)) throw new Error('不是有效的 .NEONMDUL 排版');
    const modules = layout.modules
      .filter((mod) => mod && MODULE_DEFS[mod.type])
      .map((mod) => this._sanitizeModules([mod])[0])
      .filter(Boolean);
    if (layout.modules.length && !modules.length) {
      throw new Error('排版中的模块类型当前不可用（可能缺少对应插件）');
    }
    this.state.modules = modules;
    this.state.selectedId = null;
    this.state.preset = layout.preset || 'custom';
    this._autoSaveSignature = '';
    this._markDirty();
    this.visualizer.states.clear();
    this.visualizer.syncOverlay();
    this._syncSelectionUI(null);
    this._renderLibrary();
    this._syncCanvasMeta();
    this._renderMidiBus();
    this._persist();
    this._toast(`排版已应用 · ${modules.length} 个模块`, 'success', 2200);
  }

  async _loadLayoutSlot() {
    const index = Number(this.dom.layoutSlotSelect.value) - 1;
    const slot = this._layoutSlots()[index];
    if (!slot?.layout) {
      this._toast(`SLOT ${index + 1} 还没有保存排版`, 'info', 2200);
      return;
    }
    const confirmed = await this._showConfirm(`读取 SLOT ${index + 1} 会替换当前舞台排版，继续吗？`, {
      title: '读取舞台排版', confirmText: '读取', cancelText: '取消',
    });
    if (!confirmed) return;
    this._applyLayout(slot.layout);
    this._toast(`已读取 SLOT ${index + 1} 舞台排版`, 'success', 2400);
  }

  async _exportLayoutSlot() {
    const index = Number(this.dom.layoutSlotSelect.value) - 1;
    const slot = this._layoutSlots()[index];
    if (!slot?.layout) {
      this._toast(`SLOT ${index + 1} 还没有保存排版`, 'info', 2200);
      return;
    }
    const filename = `${sanitizeFilename(slot.layout.title || 'neon-scope')}-layout-${index + 1}.NEONMDUL`;
    const content = JSON.stringify(slot.layout, null, 2);
    try {
      if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'NEON//SCOPE 舞台排版', accept: { 'application/json': ['.NEONMDUL'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        this._toast(`排版已导出 · ${handle.name}`, 'success', 3000);
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    downloadBlob(new Blob([content], { type: 'application/json' }), filename);
    this._toast('舞台排版已导出', 'success');
  }

  async _importLayoutFile(file) {
    try {
      const layout = JSON.parse(await file.text());
      const data = layout?.layout && Array.isArray(layout.layout.modules) ? layout.layout : layout;
      if (!Array.isArray(data.modules)) throw new Error('不是有效的 .NEONMDUL 排版');
      const index = Number(this.dom.layoutSlotSelect.value) - 1;
      const confirmed = await this._showConfirm(`导入并应用到 SLOT ${index + 1}？当前舞台排版会被替换。`, {
        title: '导入舞台排版', confirmText: '导入', cancelText: '取消',
      });
      if (!confirmed) return;
      const slots = this._layoutSlots();
      slots[index] = { savedAt: new Date().toISOString(), layout: data };
      safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
      this._applyLayout(data);
      this._renderLayoutSlotInfo();
      this._toast(`排版已导入 SLOT ${index + 1}`, 'success', 2600);
    } catch (err) {
      this._toast(`排版导入失败：${err.message}`, 'error', 5200);
    }
  }

  async _importZipArchive(fileName, buffer, { confirm = true } = {}) {
    const files = await readZip(buffer);
    const decoder = new TextDecoder();
    const projectBytes = files.get('project.json');
    if (!projectBytes) throw new Error('.NEON 中缺少 project.json');
    const archive = JSON.parse(decoder.decode(projectBytes));
    if (archive.project && archive.project.settings) archive.project.settings = this._archiveSettingsForImport(archive.project.settings);
    if (!archive.project || typeof archive.project !== 'object') throw new Error('不是有效的 NEON//SCOPE 存档');
    if (confirm) {
      const confirmed = await this._showConfirm(`导入 ${fileName} 会覆盖当前工程，继续吗？`, {
        title: '导入工程', confirmText: '导入', cancelText: '取消',
      });
      if (!confirmed) return;
    }
    const layersFile = files.get('midi/layers.json');
    let layers = layersFile ? (JSON.parse(decoder.decode(layersFile)).layers || []) : [];
    if (!layers.length) {
      // Older archives only carry the parsed layers inside project.json.
      const stored = Array.isArray(archive.project?.midiLayers) ? archive.project.midiLayers
        : (archive.project?.midi?.notes?.length ? [archive.project.midi] : []);
      layers = stored.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
    }
    const midiFiles = archive.files?.midi || [];
    layers.forEach((layer, index) => {
      const descriptor = midiFiles.find((item) => item.index === index) || midiFiles[index];
      if (descriptor && files.has(descriptor.path)) layer.bytes = files.get(descriptor.path);
    });
    const audioDescriptor = archive.files?.audio;
    let audioBytes = audioDescriptor ? files.get(audioDescriptor.path) : null;
    if (!audioBytes?.byteLength) {
      // Older archives may not describe the audio entry; fall back to any bundled audio file.
      const fallback = [...files.keys()].find((name) => /^assets\/audio\.[a-z0-9]+$/i.test(name));
      if (fallback) audioBytes = files.get(fallback);
      if (audioBytes?.byteLength && !audioDescriptor) {
        const ext = (fallback.match(/\.[^.]+$/) || ['.wav'])[0].toLowerCase();
        const type = ext === '.mp3' ? 'audio/mpeg' : ext === '.flac' ? 'audio/flac' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';
        archive.files = {
          ...(archive.files || {}),
          audio: { path: fallback, name: fileName.replace(/\.NEON$/i, '') + ext, type },
        };
      }
    }
    const backgroundDescriptor = archive.files?.background;
    const backgroundBytes = backgroundDescriptor ? files.get(backgroundDescriptor.path) : null;
    if (backgroundBytes) {
      const dataUrl = `data:${backgroundDescriptor.type || 'image/png'};base64,${bytesToBase64(backgroundBytes)}`;
      safeStore(BG_IMAGE_KEY, dataUrl);
    } else {
      localStorage.removeItem(BG_IMAGE_KEY);
    }
    const pending = {
      audio: audioBytes ? {
        name: audioDescriptor?.name || archive.files?.audio?.name || 'audio.wav',
        type: audioDescriptor?.type || archive.files?.audio?.type || 'audio/wav',
        bytes: audioBytes,
      } : null,
      layers,
      // The archive already carries the full project; hand it to the next page
      // load so autosave restore and archive import cannot drop module/MIDI state.
      project: archive.project,
    };
    await putPendingArchive(pending);
    this._skipUnloadSave = true;
    this._flagForceRestore();
    safeStore(STORAGE_KEY, JSON.stringify(archive.project));
    if (this._standaloneSettings) {
      if (this._isNative) window.chrome.webview.postMessage({ action: 'archive-restore-request' });
      this._toast(audioBytes ? '存档已导入，主窗口正在恢复音频与 MIDI…' : '存档已导入（其中没有音频轨道）', 'success', 3200);
      return;
    }
    this._toast(
      audioBytes ? '存档已导入，正在恢复音频与 MIDI…' : '存档已导入，但没有找到音频轨道',
      audioBytes ? 'success' : '',
      2200,
    );
    setTimeout(() => location.reload(), 450);
  }

  _applyArchive(archive) {
    const project = archive.project || archive;
    if (project.settings) project.settings = this._archiveSettingsForImport(project.settings);
    this._skipUnloadSave = true;
    this._flagForceRestore();
    safeStore(STORAGE_KEY, JSON.stringify(project));
    try {
      if (archive.backgroundImage) safeStore(BG_IMAGE_KEY, archive.backgroundImage);
      else localStorage.removeItem(BG_IMAGE_KEY);
    } catch { /* optional */ }
    this._emitPluginEvent('project', { action: 'load' });
    this._toast('存档已恢复，正在重新载入…', 'success', 1200);
    setTimeout(() => location.reload(), 420);
  }

  _bindInfoAnimationUI() {
    const fields = [
      ['title', this.dom.infoTitle], ['artist', this.dom.infoArtist],
      ['composer', this.dom.infoComposer], ['album', this.dom.infoAlbum],
      ['genre', this.dom.infoGenre], ['bpm', this.dom.infoBpm], ['trackNo', this.dom.infoTrackNo],
      ['timeSignature', this.dom.infoTimeSig], ['key', this.dom.infoKey],
    ];
    for (const [key, el] of fields) {
      el.addEventListener('input', () => {
        this.state.info[key] = el.value;
        if (key === 'bpm') this.audio.setManualBpm(el.value);
        if (key === 'timeSignature' || key === 'key') this._applyTimeSignature();
        this._persist();
      });
    }
    this.dom.infoOverlay.addEventListener('change', () => {
      this.state.info.show = this.dom.infoOverlay.checked;
      this._persist();
    });
    this.dom.infoCoverBtn.addEventListener('click', () => this._pickInfoCover());
    this.dom.infoCoverFile.addEventListener('change', () => {
      const file = this.dom.infoCoverFile.files?.[0];
      this.dom.infoCoverFile.value = '';
      if (file) this._loadInfoCover(file);
    });
    this.dom.animOpenBuilder.addEventListener('click', () => this._openActionBuilder('effect'));
    this.dom.animClearBtn.addEventListener('click', () => {
      if (!this.state.animationCues.length) return;
      this._pushAnimationHistory();
      this.state.animationCues = [];
      this._tlSelectedId = null;
      this._renderAnimationCues();
      this._persist();
    });
    this.dom.animCueList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cue-delete]');
      if (!btn) return;
      this._pushAnimationHistory();
      this.state.animationCues = this.state.animationCues.filter((cue) => cue.id !== btn.dataset.cueDelete);
      if (this._tlSelectedId === btn.dataset.cueDelete) this._tlSelectedId = null;
      this._renderAnimationCues();
      this._persist();
    });
    this.dom.actionBuilderType.addEventListener('change', () => {
      this._renderActionBuilderFields();
      this._captureActionBuilderSnapshot();
    });
    this.dom.actionBuilderTime.addEventListener('input', () => this._updateActionBuilderPreview());
    this.dom.actionBuilderFields.addEventListener('input', () => this._updateActionBuilderPreview());
    this.dom.actionBuilderFields.addEventListener('change', (e) => {
      // 切换「模块动作」的目标模块时，把该模块当前的坐标 / 旋转 / 透明度
      // 带进表单，省得手填一遍再改。
      if (e.target?.dataset?.actionField === 'target' && this.dom.actionBuilderType.value === 'modfx') {
        const mod = (this.state.modules || []).find((m) => m.id === e.target.value);
        if (mod) {
          const put = (name, value) => {
            const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`);
            if (el) el.value = String(value);
          };
          put('x', mod.x); put('y', mod.y);
          put('rotation', mod.rotation ?? 0);
          put('opacity', mod.opacity ?? 1);
          put('bgOpacity', mod.bgOpacity ?? 1);
          put('chartOpacity', mod.chartOpacity ?? 1);
        }
      }
      this._updateActionBuilderPreview();
    });
    this.dom.actionBuilderFields.addEventListener('click', (e) => {
      const pageBtn = e.target.closest('[data-action-page-btn]');
      if (pageBtn) {
        this._setActionBuilderPage(pageBtn.dataset.actionPageBtn);
        return;
      }
      if (e.target.closest('[data-action-reset]')) {
        this._resetActionBuilderFields();
        return;
      }
      if (!e.target.closest('[data-action-use-colors]')) return;
      const palette = this._resolveThemeColors();
      const colors = {
        bg: palette.bg,
        primary: palette.window,
        accent: palette.text,
        ink: palette.chart,
        chartFollow: this.state.settings.themeChartFollow || 'custom',
      };
      for (const [slot, value] of Object.entries(colors)) {
        const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${slot}"]`);
        if (el) el.value = value;
      }
      this._updateActionBuilderPreview();
    });
    this.dom.actionBuilderInsert.addEventListener('click', () => this._insertActionFromBuilder());
    this.dom.actionBuilderModal.addEventListener('keydown', (e) => {
      // Never let a keystroke typed into the builder reach global shortcuts.
      if (e.isComposing || e.keyCode === 229) return;
      if (!this._isTypingTarget(e.target)) return;
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.target.blur();
      }
    });
    this.dom.actionBuilderModal.addEventListener('click', (e) => {
      if (e.target === this.dom.actionBuilderModal || e.target.closest('[data-action-builder-cancel]')) {
        this._closeActionBuilder();
      }
    });
    this.dom.keyframeAddBtn.addEventListener('click', () => this._openActionBuilder('effect'));
    this.dom.keyframeList.addEventListener('click', (e) => {
      const action = e.target.closest('[data-kf-action]');
      const row = e.target.closest('[data-kf-id]');
      if (!row) return;
      const cue = this.state.animationCues.find((item) => item.id === row.dataset.kfId);
      if (!cue) return;
      this._selectTimelineCue(cue.id);
      if (!action) return;
      const kind = action.dataset.kfAction;
      if (kind === 'locate') {
        this.audio.seek(cue.time);
        this._updateTransport(cue.time);
        this._syncTimelinePlayhead(cue.time);
      } else if (kind === 'keys') {
        this._openKeyframeEditor(cue);
      } else if (kind === 'edit') {
        this._openActionBuilder(cue.type, cue);
      } else if (kind === 'delete') {
        this._pushAnimationHistory();
        this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
        if (this._tlSelectedId === cue.id) this._tlSelectedId = null;
        this._renderAnimationCues();
        this._persist();
      }
    });
    this.dom.keyframeList.addEventListener('dblclick', (e) => {
      const row = e.target.closest('[data-kf-id]');
      if (!row) return;
      const cue = this.state.animationCues.find((item) => item.id === row.dataset.kfId);
      if (cue) this._openActionBuilder(cue.type, cue);
    });
    this._bindKeyframeEditor();
    this._bindConfirmUI();
    this._bindAboutUI();
    this._syncInfoPanel();
    this._renderAnimationCues();
  }

  _bindKeyframeEditor() {
    this.dom.keyframePropSelect.addEventListener('change', () => {
      this._kfProp = this.dom.keyframePropSelect.value;
      this._kfSelectedKey = 0;
      this._ensureAutomation();
      this._renderKeyframeEditor();
    });
    this.dom.keyframeEditorAdd.addEventListener('click', () => this._addAutomationKey());
    this.dom.keyframeEditorDelete.addEventListener('click', () => this._deleteAutomationKey());
    this.dom.keyframeKeyList.addEventListener('change', (e) => this._onAutomationListChange(e));
    this.dom.keyframeKeyList.addEventListener('input', (e) => this._onAutomationFieldInput(e));
    this.dom.keyframeKeyList.addEventListener('click', (e) => {
      const del = e.target.closest('[data-kf-delete]');
      if (del) {
        e.preventDefault();
        e.stopPropagation();
        this._kfSelectedKey = Number(del.dataset.kfDelete);
        this._deleteAutomationKey();
        return;
      }
      const row = e.target.closest('[data-kf-row]');
      if (!row) return;
      // Never rebuild the list while a native picker or text caret is active:
      // replacing the focused input cancels color picking and loses edits.
      if (e.target.closest('input, select, label')) {
        const index = Number(row.dataset.kfRow);
        if (this._kfSelectedKey !== index) {
          this._kfSelectedKey = index;
          this._syncKeyframeSelection();
        }
        return;
      }
      const index = Number(row.dataset.kfRow);
      if (this._kfSelectedKey !== index) {
        this._kfSelectedKey = index;
        this._renderKeyframeEditor();
      }
    });
    this.dom.keyframeKeyList.addEventListener('focusin', (e) => {
      const row = e.target.closest('[data-kf-row]');
      if (!row) return;
      const index = Number(row.dataset.kfRow);
      if (this._kfSelectedKey !== index) {
        this._kfSelectedKey = index;
        this._syncKeyframeSelection();
      }
    });
    this.dom.keyframeEditorModal.addEventListener('click', (e) => {
      if (e.target === this.dom.keyframeEditorModal || e.target.closest('[data-keyframe-editor-close]')) {
        this._closeModal('keyframeEditor');
      }
    });
    this.dom.keyframeGraph.addEventListener('pointerdown', (e) => this._onAutomationGraphPointer(e));
    this.dom.keyframeGraph.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const point = e.target.closest('[data-kf-point]');
      if (!point) return;
      this._kfSelectedKey = Number(point.dataset.kfPoint);
      this._renderKeyframeEditor();
      this._openKeyframeMenu(e);
    });
    this.dom.keyframeMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.dom.keyframeMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-keyframe-menu]');
      if (!btn) return;
      const action = btn.dataset.keyframeMenu;
      this._closeKeyframeMenu();
      if (action === 'delete') this._deleteAutomationKey();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#keyframeMenu')) this._closeKeyframeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (this._activeModal !== 'keyframeEditor') return;
      if (this._isTypingTarget(e.target)) return;
      if (e.key === 'Delete' || e.code === 'NumpadDecimal' || e.code === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        this._deleteAutomationKey();
      }
    });
  }

  _openKeyframeMenu(e) {
    const vp = this._panelViewport();
    this.dom.keyframeMenu.classList.remove('hidden');
    const mw = this.dom.keyframeMenu.offsetWidth || 180;
    const mh = this.dom.keyframeMenu.offsetHeight || 64;
    this.dom.keyframeMenu.style.left = `${clamp(e.clientX / vp.scale, 8, vp.w - mw - 8)}px`;
    this.dom.keyframeMenu.style.top = `${clamp(e.clientY / vp.scale, 8, vp.h - mh - 8)}px`;
  }

  _closeKeyframeMenu() {
    this.dom.keyframeMenu?.classList.add('hidden');
  }

  _automationCue() {
    return this.state.animationCues.find((cue) => cue.id === this._kfCueId) || null;
  }

  _automationSpan(cue) {
    const maxKey = Object.values(cue.keys || {}).flat().reduce((max, key) => Math.max(max, Number(key.t) || 0), 0);
    return Math.max(0.1, cue.duration > 0 ? cue.duration : Math.max(5, this.audio.duration || 36, maxKey + 1));
  }

  _automationSpec(cue, prop) {
    return (AUTOMATION_PROPERTIES[cue.type] || { opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' } })[prop];
  }

  _automationBase(cue, prop, spec) {
    const p = cue.params || {};
    if (prop === 'opacity') return p.opacity ?? 1;
    if (prop === 'bgOpacity') return p.bgOpacity ?? 1;
    if (prop === 'chartOpacity') return p.chartOpacity ?? 1;
    if (prop === 'rotation') return p.rotation ?? 0;
    if (prop === 'x') return p.x ?? 0;
    if (prop === 'y') return p.y ?? (cue.type === 'subtitle' ? 360 : 0);
    if (prop === 'size') return p.size ?? (cue.type === 'subtitle' ? 26 : 86);
    if (prop === 'sizeTitle') return p.sizeTitle ?? 38;
    if (prop === 'sizeAuthor') return p.sizeAuthor ?? 15;
    if (prop === 'sizeOrigin') return p.sizeOrigin ?? 10;
    if (prop === 'fadeIn') return p.fadeIn ?? 0.35;
    if (prop === 'fadeOut') return p.fadeOut ?? 0.35;
    if (prop === 'lineGap') return p.lineGap ?? 8;
    if (prop === 'scaleX') return p.scaleX ?? 100;
    if (prop === 'scaleY') return p.scaleY ?? 100;
    if (prop === 'amount') return p.amount ?? 35;
    if (prop === 'blur') return p.blur ?? 35;
    if (prop === 'bpm') return p.bpm ?? (Number(cue.value) || 120);
    if (spec.kind === 'color') {
      return p[prop] || (prop === 'accent' ? this.state.settings.accent : prop === 'bg' ? this.state.settings.bgColor : '#0F1C4A');
    }
    return p[prop] ?? 0;
  }

  _ensureAutomation() {
    const cue = this._automationCue();
    const prop = this._kfProp;
    if (!cue || !prop) return null;
    cue.keys = cue.keys && typeof cue.keys === 'object' ? cue.keys : {};
    const spec = this._automationSpec(cue, prop);
    if (!spec) return null;
    if (!Array.isArray(cue.keys[prop])) {
      const base = this._automationBase(cue, prop, spec);
      const span = this._automationSpan(cue);
      cue.keys[prop] = [{ t: 0, v: base }, { t: span, v: base }];
    }
    cue.keys[prop].sort((a, b) => a.t - b.t);
    return cue.keys[prop];
  }

  _openKeyframeEditor(cue, prop = null) {
    if (!cue) return;
    this._kfCueId = cue.id;
    const props = AUTOMATION_PROPERTIES[cue.type] || { opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' } };
    this.dom.keyframePropSelect.innerHTML = Object.entries(props)
      .map(([key, spec]) => `<option value="${key}">${spec.label}</option>`).join('');
    this._kfProp = prop && props[prop] ? prop : Object.keys(props)[0];
    this.dom.keyframePropSelect.value = this._kfProp;
    this._kfSelectedKey = 0;
    this._ensureAutomation();
    this._openModal('keyframeEditor');
    this._renderKeyframeEditor();
  }

  _renderKeyframeEditor() {
    const cue = this._automationCue();
    if (!cue) return;
    const keys = this._ensureAutomation();
    const spec = this._automationSpec(cue, this._kfProp);
    if (!keys || !spec) return;
    const span = this._automationSpan(cue);
    const cueLabel = this._timelineLabel(cue).replace(/\s+/g, ' ').slice(0, 54);
    this.dom.keyframeEditorTitle.textContent = `关键帧编辑器 · ${cueLabel}`;
    this.dom.keyframeEditorCue.textContent = `${cue.type.toUpperCase()} · ${formatCueTime(cue.time)}`;
    this.dom.keyframeEditorRange.textContent = `${spec.label} · 0–${formatCueTime(span).slice(0, 6)}`;
    this.dom.keyframeEditorHint.textContent = spec.kind === 'color'
      ? '颜色关键帧会按时间自动插值。单击曲线轨道添加关键帧，拖动圆点调整时间。'
      : '单击曲线添加关键帧，拖动圆点调整时间和数值；数值会在关键帧之间自动插值。';
    this._renderAutomationGraph(cue, keys, spec, span);
    const selected = clamp(Number(this._kfSelectedKey) || 0, 0, Math.max(0, keys.length - 1));
    this._kfSelectedKey = selected;
    this.dom.keyframeKeyList.innerHTML = keys.map((key, index) => `
      <div class="kf-key-row ${index === selected ? 'selected' : ''}" data-kf-row="${index}">
        <span class="kf-key-no">${index + 1}</span>
        <input data-kf-field="time" type="number" min="0" step="0.01" value="${Number(key.t).toFixed(2)}" title="时间 s" />
        ${spec.kind === 'color'
          ? `<input data-kf-field="value" type="color" ${this._colorInputAttrs(key.v, '#ff4f8b')} />`
          : `<input data-kf-field="value" type="number" min="${spec.min ?? ''}" max="${spec.max ?? ''}" step="${spec.step ?? 'any'}" value="${Number(key.v).toFixed(3)}" />`}
        <button data-kf-delete="${index}" title="删除关键帧">×</button>
      </div>`).join('');
  }

  _syncKeyframeSelection() {
    for (const row of this.dom.keyframeKeyList?.querySelectorAll('[data-kf-row]') || []) {
      row.classList.toggle('selected', Number(row.dataset.kfRow) === this._kfSelectedKey);
    }
    for (const point of this.dom.keyframeGraph?.querySelectorAll('[data-kf-point]') || []) {
      point.classList.toggle('selected', Number(point.dataset.kfPoint) === this._kfSelectedKey);
    }
  }

  /** Update key rows in place so the focused input (color picker / caret) survives. */
  _syncKeyframeRows() {
    const keys = this._ensureAutomation();
    const cue = this._automationCue();
    const spec = cue ? this._automationSpec(cue, this._kfProp) : null;
    if (!keys || !spec) return;
    const rows = [...this.dom.keyframeKeyList.querySelectorAll('[data-kf-row]')];
    if (rows.length !== keys.length) {
      this._renderKeyframeEditor();
      return;
    }
    keys.forEach((key, index) => {
      const row = rows[index];
      row.classList.toggle('selected', index === this._kfSelectedKey);
      const timeInput = row.querySelector('[data-kf-field="time"]');
      if (timeInput && document.activeElement !== timeInput) timeInput.value = Number(key.t).toFixed(2);
      const valueInput = row.querySelector('[data-kf-field="value"]');
      if (valueInput && document.activeElement !== valueInput) {
        if (spec.kind === 'color') this._setColorInputValue(valueInput, key.v);
        else valueInput.value = Number(key.v).toFixed(3);
      }
    });
    for (const point of this.dom.keyframeGraph.querySelectorAll('[data-kf-point]')) {
      point.classList.toggle('selected', Number(point.dataset.kfPoint) === this._kfSelectedKey);
    }
  }

  _renderAutomationGraph(cue, keys, spec, span) {
    const W = 720, H = 300, L = 44, R = 12, T = 16, B = 26;
    const plotW = W - L - R;
    const plotH = H - T - B;
    const kind = spec.kind;
    const min = kind === 'color' ? 0 : spec.min ?? 0;
    const max = kind === 'color' ? 1 : spec.max ?? 1;
    const xFor = (t) => L + clamp(t / span, 0, 1) * plotW;
    const yFor = (v) => kind === 'color' ? T + plotH / 2 : T + (1 - clamp((v - min) / Math.max(0.0001, max - min), 0, 1)) * plotH;
    const grid = [];
    for (let i = 0; i <= 4; i += 1) {
      const y = T + (plotH / 4) * i;
      grid.push(`<line class="kf-grid-line ${i === 0 || i === 4 ? 'major' : ''}" x1="${L}" y1="${y}" x2="${W - R}" y2="${y}"/>`);
      if (kind !== 'color') {
        const value = max - ((max - min) / 4) * i;
        grid.push(`<text class="kf-axis-label" x="4" y="${y + 3}">${Number(value).toFixed(value < 10 ? 2 : 0)}</text>`);
      }
    }
    for (let i = 0; i <= 6; i += 1) {
      const x = L + (plotW / 6) * i;
      grid.push(`<line class="kf-grid-line" x1="${x}" y1="${T}" x2="${x}" y2="${H - B}"/>`);
      const tickTime = span * i / 6;
      const tickLabel = span <= 10 ? `${tickTime.toFixed(1)}s` : formatCueTime(tickTime).slice(0, 6);
      grid.push(`<text class="kf-axis-label" x="${x}" y="${H - 8}" text-anchor="middle">${tickLabel}</text>`);
    }
    let curve = '';
    if (kind === 'color') {
      const stops = keys.map((key) => {
        const full = isHexColor(key.v) ? normalizeHexInput(key.v, '#ff4f8b') : '#ff4f8b';
        return `<stop offset="${clamp(key.t / span, 0, 1) * 100}%" stop-color="${full.slice(0, 7)}" stop-opacity="${hexAlpha(full)}"/>`;
      }).join('');
      curve = `<defs><linearGradient id="kfColorGradient">${stops}</linearGradient></defs>
        <rect class="kf-color-track" x="${L}" y="${T + plotH / 2 - 10}" width="${plotW}" height="20" fill="url(#kfColorGradient)" stroke="rgba(255,255,255,.2)"/>`;
    } else {
      const points = keys.map((key) => `${xFor(key.t).toFixed(1)},${yFor(Number(key.v) || 0).toFixed(1)}`).join(' ');
      curve = `<polyline class="kf-curve" points="${points}"/>`;
    }
    const circles = keys.map((key, index) => `<circle class="kf-curve-point ${index === this._kfSelectedKey ? 'selected' : ''}" data-kf-point="${index}" cx="${xFor(key.t)}" cy="${yFor(Number(key.v) || 0)}" r="6"/>`).join('');
    const rel = clamp(this.audio.getTime() - cue.time, 0, span);
    const playhead = cue.duration > 0 ? `<line class="kf-playhead" x1="${xFor(rel)}" y1="${T}" x2="${xFor(rel)}" y2="${H - B}"/>` : '';
    this.dom.keyframeGraph.innerHTML = `${grid.join('')}${curve}${playhead}${circles}`;
  }

  _automationPointFromEvent(e) {
    const cue = this._automationCue();
    const keys = this._ensureAutomation();
    const spec = this._automationSpec(cue, this._kfProp);
    if (!cue || !keys || !spec) return null;
    const W = 720, H = 300, L = 44, R = 12, T = 16, B = 26;
    const plotW = W - L - R, plotH = H - T - B;
    const rect = this.dom.keyframeGraph.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * W;
    const y = (e.clientY - rect.top) / rect.height * H;
    const span = this._automationSpan(cue);
    const t = clamp((x - L) / plotW, 0, 1) * span;
    const min = spec.kind === 'color' ? 0 : spec.min ?? 0;
    const max = spec.kind === 'color' ? 1 : spec.max ?? 1;
    const value = spec.kind === 'color' ? null : clamp(min + (1 - (y - T) / plotH) * (max - min), min, max);
    return { t, value, keys, spec, span };
  }

  _onAutomationGraphPointer(e) {
    if (e.button !== 0) return;
    const cue = this._automationCue();
    const data = this._automationPointFromEvent(e);
    if (!cue || !data) return;
    e.preventDefault();
    const point = e.target.closest('[data-kf-point]');
    let historyPushed = false;
    let key = null;
    if (point) {
      key = data.keys[clamp(Number(point.dataset.kfPoint), 0, data.keys.length - 1)] || null;
    } else {
      this._pushAnimationHistory();
      historyPushed = true;
      const value = data.spec.kind === 'color'
        ? automationValueAt(data.keys, data.t, this._automationBase(cue, this._kfProp, data.spec), 'color')
        : data.value;
      const existing = data.keys.findIndex((item) => Math.abs(item.t - data.t) < 0.02);
      if (existing >= 0) {
        key = data.keys[existing];
        key.v = value;
      } else {
        key = { t: Math.round(data.t * 100) / 100, v: value };
        data.keys.push(key);
      }
      data.keys.sort((a, b) => a.t - b.t);
      this._renderKeyframeEditor();
    }
    if (!key) return;
    this._kfSelectedKey = data.keys.indexOf(key);
    const snap = (v) => Math.round(v * 100) / 100;
    const move = (ev) => {
      ev.preventDefault();
      if (!historyPushed) {
        historyPushed = true;
        this._pushAnimationHistory();
      }
      const next = this._automationPointFromEvent(ev);
      if (!next || !data.keys.includes(key)) return;
      key.t = snap(clamp(next.t, 0, next.span));
      if (next.spec.kind !== 'color') key.v = next.value;
      data.keys.sort((a, b) => a.t - b.t);
      this._kfSelectedKey = data.keys.indexOf(key);
      this._renderAutomationGraph(cue, data.keys, next.spec, next.span);
      this._syncKeyframeRows();
      this._renderTimeline();
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      this._renderKeyframeEditor();
      this._renderTimeline();
      this._persist();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    this._syncKeyframeSelection();
  }

  _onAutomationFieldInput(e) {
    const row = e.target.closest('[data-kf-row]');
    if (!row) return;
    const field = e.target.dataset.kfField;
    if (field !== 'time' && field !== 'value') return;
    const cue = this._automationCue();
    const keys = this._ensureAutomation();
    const spec = cue ? this._automationSpec(cue, this._kfProp) : null;
    if (!cue || !keys || !spec) return;
    const index = clamp(Number(row.dataset.kfRow), 0, keys.length - 1);
    const key = keys[index];
    if (!key) return;
    if (field === 'value') {
      key.v = spec.kind === 'color' ? normalizeHexInput(e.target.dataset.color8 || e.target.value, '#FF4F8B') : (Number(e.target.value) || 0);
    } else {
      key.t = clamp(Number(e.target.value) || 0, 0, this._automationSpan(cue));
    }
    const span = this._automationSpan(cue);
    this._renderAutomationGraph(cue, keys, spec, span);
    this._kfSelectedKey = index;
    this._syncKeyframeSelection();
    this._renderTimeline();
    clearTimeout(this._kfPersistTimer);
    this._kfPersistTimer = setTimeout(() => this._persist(), 220);
  }

  _addAutomationKey() {
    const cue = this._automationCue();
    const keys = this._ensureAutomation();
    if (!cue || !keys) return;
    this._pushAnimationHistory();
    const spec = this._automationSpec(cue, this._kfProp);
    const span = this._automationSpan(cue);
    const t = Math.round(clamp(this.audio.getTime() - cue.time, 0, span) * 100) / 100;
    const value = automationValueAt(keys, t, this._automationBase(cue, this._kfProp, spec), spec.kind);
    const existing = keys.findIndex((key) => Math.abs(key.t - t) < 0.02);
    if (existing >= 0) keys[existing].v = value;
    else keys.push({ t, v: value });
    keys.sort((a, b) => a.t - b.t);
    this._kfSelectedKey = keys.findIndex((key) => Math.abs(key.t - t) < 0.02);
    this._renderKeyframeEditor();
    this._renderTimeline();
    this._persist();
  }

  _deleteAutomationKey() {
    const keys = this._ensureAutomation();
    if (!keys || !keys.length) return;
    this._pushAnimationHistory();
    keys.splice(clamp(Number(this._kfSelectedKey) || 0, 0, keys.length - 1), 1);
    this._kfSelectedKey = Math.max(0, Math.min(this._kfSelectedKey, keys.length - 1));
    this._renderKeyframeEditor();
    this._renderTimeline();
    this._persist();
  }

  _onAutomationListChange(e) {
    const row = e.target.closest('[data-kf-row]');
    if (!row) return;
    const keys = this._ensureAutomation();
    if (!keys) return;
    const cue = this._automationCue();
    const spec = this._automationSpec(cue, this._kfProp);
    const index = clamp(Number(row.dataset.kfRow), 0, keys.length - 1);
    const field = e.target.dataset.kfField;
    this._pushAnimationHistory();
    if (field === 'time') keys[index].t = clamp(Number(e.target.value) || 0, 0, this._automationSpan(cue));
    if (field === 'value') keys[index].v = spec.kind === 'color' ? normalizeHexInput(e.target.dataset.color8 || e.target.value, '#FF4F8B') : (Number(e.target.value) || 0);
    keys.sort((a, b) => a.t - b.t);
    this._kfSelectedKey = Math.min(index, keys.length - 1);
    this._renderKeyframeEditor();
    this._renderTimeline();
    this._persist();
  }

  /** 选封面：原生宿主走系统对话框（隐藏的 file input 在 WebView2 里点不出） */
  _pickInfoCover() {
    if (this._isNative && window.chrome?.webview) {
      try { window.chrome.webview.postMessage({ action: 'choose-image', kind: 'cover' }); return; } catch { /* 回退 */ }
    }
    this.dom.infoCoverFile?.click();
  }

  _applyIncomingCoverImage(dataUrl, name = 'cover.jpg') {
    fetch(dataUrl).then((r) => r.blob()).then((blob) => {
      const file = new File([blob], name || 'cover.jpg', { type: blob.type || 'image/jpeg' });
      this._loadInfoCover(file);
    }).catch(() => {});
  }
  _loadInfoCover(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 640;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(2, Math.round(img.width * scale));
        canvas.height = Math.max(2, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        this.state.info.cover = canvas.toDataURL('image/jpeg', 0.86);
        this._syncInfoPanel();
        this._persist();
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  _syncInfoPanel() {
    const info = this.state.info;
    this.dom.infoTitle.value = info.title || '';
    this.dom.infoArtist.value = info.artist || '';
    this.dom.infoComposer.value = info.composer || '';
    this.dom.infoAlbum.value = info.album || '';
    this.dom.infoGenre.value = info.genre || '';
    this.dom.infoBpm.value = info.bpm || '';
    this.audio?.setManualBpm(info.bpm);
    this.dom.infoTrackNo.value = info.trackNo || '';
    if (this.dom.infoTimeSig) this.dom.infoTimeSig.value = info.timeSignature || '';
    if (this.dom.infoKey) this.dom.infoKey.value = info.key || '';
    this._applyTimeSignature();
    this.dom.infoOverlay.checked = !!info.show;
    if (info.cover) {
      this.dom.infoCoverPreview.innerHTML = `<img alt="cover" src="${info.cover}">`;
    } else {
      this.dom.infoCoverPreview.innerHTML = '<span>COVER</span>';
    }
  }

  _actionArg(value) {
    const raw = String(value ?? '').trim().replace(/\r\n?/g, '\n');
    if (!raw) return '""';
    if (/^[^\s"']+$/.test(raw)) return raw;
    return `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  }

  _openActionBuilder(type = 'effect', cue = null, atTime = null) {
    if (!this.dom.actionBuilderModal) return;
    if (cue && !['bpm', 'color', 'genre', 'effect', 'intro', 'text', 'subtitle', 'mash', 'batch', 'modfx'].includes(cue.type)) {
      this._toast('该旧动作请在动画脚本区直接编辑', 'info');
      return;
    }
    this._editingCueId = cue?.id || null;
    if (this.dom.actionBuilderTitle) this.dom.actionBuilderTitle.textContent = cue ? '编辑动作' : '添加动作';
    if (this.dom.actionBuilderInsert) this.dom.actionBuilderInsert.textContent = cue ? '更新动作' : '插入动作';
    this.dom.actionBuilderType.value = type;
    const time = cue ? cue.time : (Number.isFinite(atTime) ? atTime : this.audio.getTime() || 0);
    this.dom.actionBuilderTime.value = formatCueTime(time);
    this._renderActionBuilderFields();
    if (cue) this._fillActionBuilderFromCue(cue);
    this._captureActionBuilderSnapshot();
    this._openModal('action');
    requestAnimationFrame(() => {
      this.dom.actionBuilderTime.focus();
      this.dom.actionBuilderTime.select();
    });
  }

  _fillActionBuilderFromCue(cue) {
    const p = cue.params || {};
    const set = (name, value) => {
      const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`);
      if (el && value !== undefined && value !== null) el.value = String(value);
    };
    if (cue.type === 'bpm') set('bpm', p.bpm ?? cue.value);
    if (cue.type === 'color') {
      for (const slot of ['bg', 'primary', 'accent', 'ink']) set(slot, p[slot]);
      set('chartFollow', p.chartFollow || 'custom');
      set('duration', cue.duration);
      set('fadeIn', p.fadeIn ?? 0.35);
      set('fadeOut', p.fadeOut ?? 0.35);
    }
    if (cue.type === 'genre') set('genre', p.name || cue.value);
    if (cue.type === 'effect') {
      set('effect', p.effect || 'blur');
      set('duration', cue.duration);
      set('amount', p.amount ?? 35);
      set('split', p.split || 'rg');
      set('direction', p.direction ?? 0);
      set('jitter', p.jitter ?? 45);
      set('tear', p.tear ?? 25);
      set('noise', p.noise ?? 18);
      set('scan', p.scan ?? 30);
      set('border', p.border ?? 20);
      set('sensitivity', p.sensitivity ?? 100);
    }
    if (cue.type === 'intro') {
      set('duration', cue.duration);
      set('blur', p.blur ?? 35);
    }
    if (cue.type === 'text' || cue.type === 'subtitle') {
      set('text', p.text || cue.value);
      set('duration', cue.duration);
      set('x', p.x ?? 0);
      set('y', p.y ?? (cue.type === 'subtitle' ? 360 : 0));
      set('size', p.size ?? (cue.type === 'subtitle' ? 26 : 86));
      set('fadeIn', p.fadeIn ?? 0.35);
      set('fadeOut', p.fadeOut ?? 0.35);
      set('lineGap', p.lineGap ?? 8);
      set('scaleX', p.scaleX ?? 100);
      set('scaleY', p.scaleY ?? 100);
      set('role', p.role || 'main');
    }
    if (cue.type === 'mash') {
      set('title', p.title || cue.value);
      set('author', p.author || 'Artist');
      set('origin', p.origin || 'Origin');
      set('hold', cue.duration);
      set('x', p.x ?? 0);
      set('y', p.y ?? 0);
      set('sizeTitle', p.sizeTitle ?? 38);
      set('sizeAuthor', p.sizeAuthor ?? 15);
      set('sizeOrigin', p.sizeOrigin ?? 10);
      set('scaleX', p.scaleX ?? 100);
      set('scaleY', p.scaleY ?? 100);
    }
    if (cue.type === 'batch') {
      set('batch', p.batch || cue.value);
      set('split', p.split ? 'true' : 'false');
      set('role', p.role || 'main');
      set('x', p.x ?? 0.5);
      set('y', p.y ?? 0.95);
    }
    if (cue.type === 'modfx') {
      set('target', p.target || '');
      set('x', p.x ?? 0);
      set('y', p.y ?? 0);
      set('rotation', p.rotation ?? 0);
      set('opacity', p.opacity ?? 1);
      set('bgOpacity', p.bgOpacity ?? 1);
      set('chartOpacity', p.chartOpacity ?? 1);
      set('duration', cue.duration);
    }
    this._updateActionBuilderPreview();
  }

  _closeActionBuilder() {
    this._editingCueId = null;
    this._closeModal('action');
  }

  _actionField(name, label, { type = 'text', value = '', placeholder = '', wide = false, min = '', max = '', step = '' } = {}) {
    return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
      <input data-action-field="${name}" type="${type}" value="${String(value).replace(/"/g, '&quot;')}" placeholder="${placeholder}" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''} ${step !== '' ? `step="${step}"` : ''} />
    </label>`;
  }

  _actionPager() {
    return `<div class="action-builder-pager">
      <button type="button" data-action-page-btn="prev" title="上一页">&lt;</button>
      <button type="button" data-action-page-btn="1" class="active">1</button>
      <button type="button" data-action-page-btn="2">2</button>
      <button type="button" data-action-page-btn="next" title="下一页">&gt;</button>
    </div>`;
  }

  _actionTextarea(name, label, value, { rows = 3, wide = true } = {}) {
    const text = String(value ?? '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
    return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
      <textarea data-action-field="${name}" rows="${rows}" spellcheck="false">${text}</textarea>
    </label>`;
  }

  _actionSelect(name, label, options, value, { wide = false } = {}) {
    const html = options.map((opt) => {
      const [val, text] = Array.isArray(opt) ? opt : [opt, opt];
      return `<option value="${val}" ${String(val) === String(value) ? 'selected' : ''}>${text}</option>`;
    }).join('');
    return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
      <select data-action-field="${name}">${html}</select>
    </label>`;
  }

  _captureActionBuilderSnapshot() {
    this._actionBuilderSnapshot = {};
    for (const el of this.dom.actionBuilderFields.querySelectorAll('[data-action-field]')) {
      this._actionBuilderSnapshot[el.dataset.actionField] = el.value;
    }
  }

  _setActionBuilderPage(page) {
    const pages = [...this.dom.actionBuilderFields.querySelectorAll('[data-action-page-index]')];
    if (!pages.length) return;
    const max = pages.length;
    const next = page === 'prev' ? Math.max(1, (this._actionBuilderPage || 1) - 1)
      : page === 'next' ? Math.min(max, (this._actionBuilderPage || 1) + 1)
        : clamp(Number(page) || 1, 1, max);
    this._actionBuilderPage = next;
    for (const el of pages) {
      el.classList.toggle('hidden', Number(el.dataset.actionPageIndex) !== next);
    }
    for (const btn of this.dom.actionBuilderFields.querySelectorAll('[data-action-page-btn]')) {
      const value = btn.dataset.actionPageBtn;
      btn.classList.toggle('active', value === String(next));
    }
  }

  async _resetActionBuilderFields() {
    if (!this._actionBuilderSnapshot) return;
    const confirmed = await this._showConfirm('是否将所有参数恢复为设置前的状态');
    if (!confirmed) return;
    for (const el of this.dom.actionBuilderFields.querySelectorAll('[data-action-field]')) {
      const value = this._actionBuilderSnapshot[el.dataset.actionField];
      if (value !== undefined) el.value = value;
    }
    this._setActionBuilderPage(1);
    this._updateActionBuilderPreview();
  }

  _renderActionBuilderFields() {
    const type = this.dom.actionBuilderType.value || 'effect';
    const d = this.dom.actionBuilderFields;
    const palette = this._resolveThemeColors();
    const colors = {
      bg: palette.bg,
      primary: palette.window,
      accent: palette.text,
      ink: palette.chart,
      chartFollow: this.state.settings.themeChartFollow || 'custom',
    };
    let body = '';
    if (type === 'bpm') {
      body = this._actionField('bpm', 'BPM', { type: 'number', value: '180', min: 1, max: 999, step: '0.01', wide: true });
    } else if (type === 'color') {
      body = [
        this._actionField('bg', '背景色', { value: colors.bg }),
        this._actionField('primary', '窗口颜色', { value: colors.primary }),
        this._actionField('accent', '字符颜色', { value: colors.accent }),
        this._actionField('ink', '图表颜色', { value: colors.ink }),
        this._actionSelect('chartFollow', '跟随颜色', [
          ['custom', '自定义图表颜色'],
          ['bg', '跟随背景色'],
          ['primary', '跟随窗口颜色'],
          ['accent', '跟随字符颜色'],
        ], colors.chartFollow),
        this._actionField('duration', '持续', { type: 'number', value: '0', min: 0, step: '0.1' }),
        this._actionField('fadeIn', '颜色淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        this._actionField('fadeOut', '颜色淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        `<button class="mini-action action-builder-use-colors" data-action-use-colors type="button">使用当前 UI 配色</button>`,
      ].join('');
    } else if (type === 'genre') {
      body = this._actionField('genre', 'Genre', { value: this.state.info.genre || 'Drum & Bass', wide: true });
    } else if (type === 'effect') {
      body = [
        this._actionSelect('effect', '特效', ['blur', 'motion-blur', 'exposure', 'glow', 'chroma-shake', 'shake-x', 'shake-y', 'shake-zoom'], 'blur'),
        this._actionField('duration', '持续', { type: 'number', value: '1', min: 0.01, step: 'any' }),
        this._actionField('amount', '强度', { type: 'number', value: '35', min: 0, max: 100, step: 1 }),
        `<p class="action-builder-note">0–100；shake-* 的 duration 是单次摆动长度。</p>`,
        `<div class="action-builder-page-group" data-action-chroma>
          <p class="action-builder-note">色差震动参数：</p>
          ${this._actionSelect('split', '分离通道', [['rg', '红 / 青'], ['rb', '红 / 蓝'], ['gb', '绿 / 蓝']], 'rg')}
          ${this._actionField('direction', '色差方向（度）', { type: 'number', value: '0', min: -360, max: 360, step: 1 })}
          ${this._actionField('jitter', '抖动频率', { type: 'number', value: '45', min: 0, max: 100, step: 1 })}
          ${this._actionField('tear', '撕裂强度', { type: 'number', value: '25', min: 0, max: 100, step: 1 })}
          ${this._actionField('noise', '噪点密度', { type: 'number', value: '18', min: 0, max: 100, step: 1 })}
          ${this._actionField('scan', '扫描线', { type: 'number', value: '30', min: 0, max: 100, step: 1 })}
          ${this._actionField('border', '边框抖动', { type: 'number', value: '20', min: 0, max: 100, step: 1 })}
          ${this._actionField('sensitivity', '随音频敏感度', { type: 'number', value: '100', min: 0, max: 300, step: 1 })}
        </div>`,
      ].join('');
    } else if (type === 'intro') {
      body = [
        this._actionField('duration', '持续', { type: 'number', value: '5', min: 0.1, step: 0.1 }),
        this._actionField('blur', 'Blur', { type: 'number', value: '35', min: 0, max: 100, step: 1 }),
      ].join('');
    } else if (type === 'text') {
      body = [
        this._actionField('text', '文字', { value: 'Text overlay', wide: true }),
        this._actionField('duration', '持续', { type: 'number', value: '3', min: 0.1, step: 0.1 }),
        this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
        this._actionField('y', 'Y（绝对）', { type: 'number', value: '0', step: 1 }),
        this._actionField('size', '大小', { type: 'number', value: '86', min: 12, step: 1 }),
        this._actionField('fadeIn', '淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        this._actionField('fadeOut', '淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        `<p class="action-builder-note">X / Y 为绝对像素偏移，0 / 0 是画面正中心。</p>`,
      ].join('');
    } else if (type === 'subtitle') {
      const page1 = [
        this._actionTextarea('text', '字幕文字（可换行）', 'Subtitle line', { rows: 3 }),
        this._actionField('duration', '持续', { type: 'number', value: '4', min: 0.1, step: 0.1 }),
        this._actionField('size', '字号', { type: 'number', value: '26', min: 8, max: 200, step: 1 }),
        this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
        this._actionField('y', 'Y（绝对）', { type: 'number', value: '360', step: 1 }),
        this._actionField('fadeIn', '淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        this._actionField('fadeOut', '淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
        this._actionField('lineGap', '行间距', { type: 'number', value: '8', min: 0, step: 1 }),
      ].join('');
      const page2 = [
        this._actionField('scaleX', '横向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
        this._actionField('scaleY', '纵向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
        this._actionSelect('role', '字幕角色', ['main', 'sub'], 'main'),
        `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
      ].join('');
      body = `
        <div class="action-builder-page" data-action-page-index="1">${page1}</div>
        <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
        ${this._actionPager()}`;
    } else if (type === 'mash') {
      const page1 = [
        this._actionField('title', '标题', { value: 'Title', wide: true }),
        this._actionField('author', '作者', { value: 'Artist' }),
        this._actionField('origin', '来源', { value: 'Origin' }),
        this._actionField('hold', '保留', { type: 'number', value: '3', min: 0.1, step: 0.1 }),
        this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
        this._actionField('y', 'Y（绝对）', { type: 'number', value: '0', step: 1 }),
      ].join('');
      const page2 = [
        this._actionField('sizeTitle', '标题字号', { type: 'number', value: '38', min: 6, max: 240, step: 1 }),
        this._actionField('sizeAuthor', '作者字号', { type: 'number', value: '15', min: 6, max: 240, step: 1 }),
        this._actionField('sizeOrigin', '来源字号', { type: 'number', value: '10', min: 6, max: 240, step: 1 }),
        this._actionField('scaleX', '横向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
        this._actionField('scaleY', '纵向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
        `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
      ].join('');
      body = `
        <div class="action-builder-page" data-action-page-index="1">${page1}</div>
        <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
        ${this._actionPager()}`;
    } else if (type === 'batch') {
      body = [
        this._actionField('batch', '动作组名称', { value: 'batch-name', wide: true }),
        this._actionSelect('split', '拆分子幕', ['false', 'true'], 'false'),
        this._actionSelect('role', '字幕角色', ['main', 'sub'], 'main'),
        this._actionField('x', 'X', { type: 'number', value: '0.5', step: 0.01 }),
        this._actionField('y', 'Y', { type: 'number', value: '0.95', step: 0.01 }),
        `<p class="action-builder-note">动作组需先在动画脚本中定义；这里生成 call 调用。</p>`,
      ].join('');
    } else if (type === 'modfx') {
      const mods = (this.state.modules || []).filter((m) => MODULE_DEFS[m.type]);
      const options = mods.map((m) => [m.id, `${MODULE_DEFS[m.type].name}${m.title ? ` · ${m.title}` : ''}`]);
      const selected = mods.some((m) => m.id === this.state.selectedId) ? this.state.selectedId : (options[0]?.[0] || '');
      const target = mods.find((m) => m.id === selected) || null;
      const page1 = [
        this._actionSelect('target', '目标模块', options.length ? options : [['none', '（当前没有模块）']], selected, { wide: true }),
        this._actionField('x', 'X 坐标', { type: 'number', value: String(target?.x ?? 0), min: 0, max: 1920, step: 1 }),
        this._actionField('y', 'Y 坐标', { type: 'number', value: String(target?.y ?? 0), min: 0, max: 1080, step: 1 }),
        this._actionField('rotation', '旋转（度）', { type: 'number', value: String(target?.rotation ?? 0), min: -180, max: 180, step: 1 }),
        `<p class="action-builder-note">坐标是舞台绝对坐标（1920 × 1080）。关键帧管理器里可以对坐标、旋转、三种透明度分别打点。</p>`,
      ].join('');
      const page2 = [
        this._actionField('opacity', '全局透明度（0–1）', { type: 'number', value: String(target?.opacity ?? 1), min: 0, max: 1, step: 0.01 }),
        this._actionField('bgOpacity', '窗口透明度（0–1）', { type: 'number', value: String(target?.bgOpacity ?? 1), min: 0, max: 1, step: 0.01 }),
        this._actionField('chartOpacity', '图表透明度（0–1）', { type: 'number', value: String(target?.chartOpacity ?? 1), min: 0, max: 1, step: 0.01 }),
        this._actionField('duration', '持续（0 = 常驻）', { type: 'number', value: '0', min: 0, step: 0.1 }),
        `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
      ].join('');
      body = `
        <div class="action-builder-page" data-action-page-index="1">${page1}</div>
        <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
        ${this._actionPager()}`;
    }
    d.innerHTML = body;
    this._setActionBuilderPage(1);
    this._updateActionBuilderPreview();
  }

  _actionFieldValue(name) {
    return this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`)?.value.trim() || '';
  }

  _generateActionLine() {
    const type = this.dom.actionBuilderType.value;
    const time = this.dom.actionBuilderTime.value.trim() || formatCueTime(this.audio.getTime() || 0);
    if (type === 'bpm') return `${time} bpm ${this._actionFieldValue('bpm') || '180'}`;
    if (type === 'color') {
      const slots = ['bg', 'primary', 'accent', 'ink']
        .map((slot) => `${slot}=${this._actionFieldValue(slot)}`)
        .filter((part) => !part.endsWith('='));
      const follow = this._actionFieldValue('chartFollow') || 'custom';
      return `${time} color ${slots.join(' ')} chartFollow=${follow} duration=${this._actionFieldValue('duration') || '0'} fadeIn=${this._actionFieldValue('fadeIn') || '0'} fadeOut=${this._actionFieldValue('fadeOut') || '0'}`.trim();
    }
    if (type === 'genre') return `${time} genre name=${this._actionArg(this._actionFieldValue('genre') || 'Genre')}`;
    if (type === 'effect') {
      const effect = this._actionFieldValue('effect') || 'blur';
      const parts = [
        `${time} effect ${effect}`,
        `duration=${this._actionFieldValue('duration') || '1'}`,
        `amount=${this._actionFieldValue('amount') || '35'}`,
      ];
      if (effect === 'glow') parts.push('colors=2,3');
      if (effect === 'chroma-shake') {
        parts.push(`split=${this._actionFieldValue('split') || 'rg'}`);
        parts.push(`direction=${this._actionFieldValue('direction') || '0'}`);
        parts.push(`jitter=${this._actionFieldValue('jitter') || '45'}`);
        parts.push(`tear=${this._actionFieldValue('tear') || '25'}`);
        parts.push(`noise=${this._actionFieldValue('noise') || '18'}`);
        parts.push(`scan=${this._actionFieldValue('scan') || '30'}`);
        parts.push(`border=${this._actionFieldValue('border') || '20'}`);
        parts.push(`sensitivity=${this._actionFieldValue('sensitivity') || '100'}`);
      }
      return parts.join(' ');
    }
    if (type === 'intro') return `${time} intro duration=${this._actionFieldValue('duration') || '5'} blur=${this._actionFieldValue('blur') || '35'}`;
    if (type === 'text') {
      return `${time} text text=${this._actionArg(this._actionFieldValue('text') || 'Text overlay')} duration=${this._actionFieldValue('duration') || '3'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '0'} size=${this._actionFieldValue('size') || '86'} fadeIn=${this._actionFieldValue('fadeIn') || '0.35'} fadeOut=${this._actionFieldValue('fadeOut') || '0.35'}`;
    }
    if (type === 'subtitle') {
      return `${time} subtitle text=${this._actionArg(this._actionFieldValue('text') || 'Subtitle')} duration=${this._actionFieldValue('duration') || '4'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '360'} size=${this._actionFieldValue('size') || '26'} fadeIn=${this._actionFieldValue('fadeIn') || '0.35'} fadeOut=${this._actionFieldValue('fadeOut') || '0.35'} lineGap=${this._actionFieldValue('lineGap') || '8'} scaleX=${this._actionFieldValue('scaleX') || '100'} scaleY=${this._actionFieldValue('scaleY') || '100'} role=${this._actionFieldValue('role') || 'main'}`;
    }
    if (type === 'mash') {
      return `${time} mash title=${this._actionArg(this._actionFieldValue('title') || 'Title')} author=${this._actionArg(this._actionFieldValue('author') || 'Artist')} origin=${this._actionArg(this._actionFieldValue('origin') || 'Origin')} hold=${this._actionFieldValue('hold') || '3'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '0'} sizeTitle=${this._actionFieldValue('sizeTitle') || '38'} sizeAuthor=${this._actionFieldValue('sizeAuthor') || '15'} sizeOrigin=${this._actionFieldValue('sizeOrigin') || '10'} scaleX=${this._actionFieldValue('scaleX') || '100'} scaleY=${this._actionFieldValue('scaleY') || '100'}`;
    }
    if (type === 'batch') {
      const split = this._actionFieldValue('split') || 'false';
      const role = split === 'true' ? ` role=${this._actionFieldValue('role') || 'main'}` : '';
      return `${time} call ${this._actionFieldValue('batch') || 'batch-name'} split=${split}${role} x=${this._actionFieldValue('x') || '0.5'} y=${this._actionFieldValue('y') || '0.95'}`;
    }
    if (type === 'modfx') {
      return [
        `${time} modfx`,
        `target=${this._actionFieldValue('target') || 'none'}`,
        `x=${this._actionFieldValue('x') || '0'}`,
        `y=${this._actionFieldValue('y') || '0'}`,
        `rotation=${this._actionFieldValue('rotation') || '0'}`,
        `opacity=${this._actionFieldValue('opacity') || '1'}`,
        `bgOpacity=${this._actionFieldValue('bgOpacity') || '1'}`,
        `chartOpacity=${this._actionFieldValue('chartOpacity') || '1'}`,
        `duration=${this._actionFieldValue('duration') || '0'}`,
      ].join(' ');
    }
    return `${time} bpm 180`;
  }

  _updateActionBuilderPreview() {
    // 色差震动的细分参数只在选中该特效时出现。
    if (this.dom.actionBuilderType?.value === 'effect') {
      const group = this.dom.actionBuilderFields.querySelector('[data-action-chroma]');
      if (group) {
        const effect = this.dom.actionBuilderFields.querySelector('[data-action-field="effect"]')?.value;
        group.classList.toggle('hidden', effect !== 'chroma-shake');
      }
    }
    if (this.dom.actionBuilderPreview) this.dom.actionBuilderPreview.textContent = this._generateActionLine();
  }

  /**
   * 模块动作：只填了终值、没打关键帧时，自动补一对（模块当前值 → 填写的值），
   * 否则播放时是一步跳变而不是渐变。
   */
  _autoSeedModfxKeys(cue, existing = {}) {
    if (!cue || cue.type !== 'modfx') return cue;
    const target = (this.state.modules || []).find((m) => m.id === cue.params?.target);
    if (!target) return cue;
    const span = Number(cue.duration) > 0 ? Number(cue.duration) : 4;
    const pairs = [
      ['x', 'x'], ['y', 'y'], ['rotation', 'rotation'],
      ['opacity', 'opacity'], ['bgOpacity', 'bgOpacity'], ['chartOpacity', 'chartOpacity'],
    ];
    const seeded = { ...(existing || {}) };
    let touched = false;
    for (const [prop, modKey] of pairs) {
      if (Array.isArray(seeded[prop]) && seeded[prop].length) continue;
      const end = Number(cue.params?.[prop]);
      const start = Number(target[modKey] ?? (prop.endsWith('Opacity') ? 1 : 0));
      if (!Number.isFinite(end) || !Number.isFinite(start)) continue;
      if (Math.abs(end - start) < 1e-6) continue;
      seeded[prop] = [{ t: 0, v: start }, { t: span, v: end }];
      touched = true;
    }
    if (touched) {
      cue.keys = seeded;
      if (!(Number(cue.duration) > 0)) cue.duration = span;
    }
    return cue;
  }

  /**
   * 舞台上拖动 / 旋转后，如果此刻选中的是「模块动作」，就把当前坐标与角度
   * 记成当前播放时间上的关键帧 —— 首帧、末帧都由你在舞台上摆出来，
   * 不用在编辑器里手输数值。
   */
  _recordModuleToCue() {
    const cue = (this.state.animationCues || []).find((item) => item.id === this._tlSelectedId);
    if (!cue || cue.type !== 'modfx') return;
    const mod = (this.state.modules || []).find((item) => item.id === cue.params?.target);
    if (!mod) return;
    const t = Math.max(0, (this.audio?.getTime?.() || 0) - Number(cue.time || 0));
    cue.keys = cue.keys && typeof cue.keys === 'object' ? cue.keys : {};
    const setKey = (prop, value) => {
      const list = Array.isArray(cue.keys[prop]) ? cue.keys[prop].slice() : [];
      const index = list.findIndex((key) => Math.abs(Number(key.t) - t) < 0.05);
      if (index >= 0) list[index] = { t, v: value };
      else list.push({ t, v: value });
      list.sort((a, b) => a.t - b.t);
      cue.keys[prop] = list;
    };
    setKey('x', Number(mod.x) || 0);
    setKey('y', Number(mod.y) || 0);
    setKey('rotation', Number(mod.rotation) || 0);
    if (!(Number(cue.duration) > 0)) cue.duration = Math.max(1, t + 0.5);
    this._renderTimeline?.();
    this._renderAnimationCues?.();
  }

  _insertActionFromBuilder() {
    const line = this._generateActionLine();
    const cues = parseAnimationScript(line);
    if (!cues.length) {
      this._toast('动作参数不完整，无法生成', 'error');
      return;
    }
    this._pushAnimationHistory();
    const editing = this._editingCueId ? this.state.animationCues.find((cue) => cue.id === this._editingCueId) : null;
    if (editing) {
      const replacement = cues[0];
      replacement.id = editing.id;
      replacement.keys = editing.keys || {};
      replacement.track = Number.isInteger(editing.track) ? editing.track : 0;
      this._autoSeedModfxKeys(replacement, replacement.keys);
      const index = this.state.animationCues.indexOf(editing);
      this.state.animationCues[index] = replacement;
      this._tlSelectedId = replacement.id;
      this._toast('动作已更新', 'success');
    } else {
      const active = this._selectedTimelineCue();
      const track = Number.isInteger(active?.track) ? active.track : 0;
      for (const cue of cues) {
        cue.track = track;
        this._autoSeedModfxKeys(cue, cue.keys);
      }
      this.state.animationCues.push(...cues);
      this._tlSelectedId = cues[0].id;
      this._toast('动作已插入', 'success');
    }
    this.state.animationCues.sort((a, b) => a.time - b.time);
    this._renderAnimationCues();
    this._persist();
    this._closeActionBuilder();
  }

  _renderAnimationCues() {
    if (!this.dom.animCueList) return;
    this._normalizeCueTracks();
    const labels = { flash: '闪白', text: '文字', subtitle: '字幕', tint: '染色', fade: '淡出', effect: '效果', mash: '标题卡', color: '调色', bpm: 'BPM', genre: '流派', intro: '开场', batch: '动作组', modfx: '模块动作' };
    const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const cues = this.state.animationCues || [];
    if (!cues.length) {
      this.dom.animCueList.innerHTML = '<div class="anim-empty">还没有动作。点击「添加动作」或右键时间轴创建。</div>';
      this._renderTimeline();
      this._renderKeyframeManager();
      return;
    }
    this.dom.animCueList.innerHTML = cues.map((cue) => {
      const p = cue.params || {};
      const detail = cue.type === 'mash' ? (p.title || cue.value)
        : cue.type === 'color' ? `${p.ink || p.accent || ''}`
        : cue.type === 'effect' ? `${p.effect || 'blur'} ${p.amount ?? ''}`
        : cue.type === 'bpm' ? `${p.bpm ?? cue.value} BPM`
        : cue.type === 'genre' ? (p.name || cue.value)
        : cue.type === 'intro' ? `blur ${p.blur ?? 0}`
        : cue.type === 'batch' ? (p.batch || cue.value)
        : cue.type === 'modfx' ? this._timelineLabel(cue)
        : (p.text || cue.value || '');
      return `
      <div class="anim-cue">
        <span class="time">${Number(cue.time).toFixed(1)}s</span>
        <span class="kind">${labels[cue.type] || esc(cue.type)}</span>
        <span class="value">${esc(detail || `${Number(cue.duration).toFixed(1)}s`)} · ${Number(cue.duration).toFixed(1)}s</span>
        <button data-cue-delete="${esc(cue.id)}" title="删除">×</button>
      </div>`;
    }).join('');
    if (this.dom.animScript && document.activeElement !== this.dom.animScript) {
      this.dom.animScript.value = serializeAnimationCues(cues);
    }
    this._renderTimeline();
    this._renderKeyframeManager();
  }

  _panelElements() {
    return {
      left: $('.left-sidebar'),
      stage: $('.stage-column'),
      right: $('.right-sidebar'),
    };
  }

  _initPanels() {
    this._panels = this._panelElements();
    this._panelLabels = {
      left: { title: '模块与素材', sub: 'WORKSPACE' },
      stage: { title: '舞台监视器', sub: 'PROGRAM' },
      right: { title: '属性检查器', sub: 'INSPECTOR' },
    };
    this._panelResize = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.dataset.panelId;
        if (!id || !this.panelState[id]?.floating) continue;
        this.panelState[id].w = Math.round(entry.target.offsetWidth);
        this.panelState[id].h = Math.round(entry.target.offsetHeight);
      }
      this._savePanelState();
    });
    for (const [id, el] of Object.entries(this._panels)) {
      if (!el) continue;
      el.dataset.panelId = id;
      if (!el.querySelector('.panel-resizer')) {
        const grip = document.createElement('div');
        grip.className = 'panel-resizer';
        grip.dataset.resizePanel = id;
        grip.title = '拖动调整面板大小';
        el.appendChild(grip);
      }
      this._panelResize.observe(el);
    }
    this._bindResizeHandles();
    this._applyPanelState();
  }

  _panelViewport() {
    const scale = (this.state.settings.uiScale || 100) / 100;
    return { w: window.innerWidth / scale, h: window.innerHeight / scale, scale };
  }

  _panelDefaults(id) {
    const vp = this._panelViewport();
    const height = Math.max(360, Math.min(690, vp.h - 104));
    if (id === 'left') return { x: 18, y: 82, w: Math.min(312, vp.w - 40), h: height };
    if (id === 'right') return { x: Math.max(18, vp.w - Math.min(320, vp.w - 40) - 18), y: 82, w: Math.min(320, vp.w - 40), h: height };
    return {
      x: Math.round(Math.max(16, Math.min(110, vp.w * 0.08))),
      y: 76,
      w: Math.min(980, Math.max(460, vp.w - 140)),
      h: Math.min(720, Math.max(360, vp.h - 116)),
    };
  }

  _applyPanelState() {
    if (!this._panels) return;
    const vp = this._panelViewport();
    const workspace = $('.workspace');
    for (const [id, el] of Object.entries(this._panels)) {
      if (!el) continue;
      const ps = this.panelState[id];
      el.classList.toggle('panel-hidden', ps.hidden);
      const floating = !!(ps.floating && !ps.hidden);
      el.classList.toggle('panel-floating', floating);
      if (floating) {
        const defaults = this._panelDefaults(id);
        if (!Number.isFinite(ps.w)) ps.w = defaults.w;
        if (!Number.isFinite(ps.h)) ps.h = defaults.h;
        if (!Number.isFinite(ps.x)) ps.x = defaults.x;
        if (!Number.isFinite(ps.y)) ps.y = defaults.y;
        const w = clamp(ps.w, id === 'stage' ? 460 : 250, vp.w - 16);
        const h = clamp(ps.h, id === 'stage' ? 300 : 220, vp.h - 16);
        ps.w = Math.round(w); ps.h = Math.round(h);
        ps.x = Math.round(clamp(ps.x, 4, vp.w - w - 4));
        ps.y = Math.round(clamp(ps.y, 4, vp.h - h - 4));
        el.style.left = `${ps.x}px`;
        el.style.top = `${ps.y}px`;
        el.style.width = `${ps.w}px`;
        el.style.height = `${ps.h}px`;
        el.style.zIndex = String(ps.z || 65);
      } else {
        el.style.left = '';
        el.style.top = '';
        el.style.width = '';
        el.style.height = '';
        el.style.zIndex = '';
      }
      for (const btn of $$(`[data-panel-float="${id}"]`)) {
        btn.title = id === 'stage' ? '在桌面新建独立舞台窗口' : (floating ? '停靠面板' : '浮动面板');
        const use = btn.querySelector('use');
        if (use) use.setAttribute('href', floating ? '#i-dock' : '#i-window');
      }
    }
    if (workspace) {
      workspace.classList.toggle('panel-left-hidden', this.panelState.left.hidden || this.panelState.left.floating);
      workspace.classList.toggle('panel-right-hidden', this.panelState.right.hidden || this.panelState.right.floating);
    }
    const stageDetached = this.panelState.stage.hidden || this.panelState.stage.floating;
    this.dom.stageDockPlaceholder?.classList.toggle('hidden', !stageDetached);
    if (stageDetached) {
      const strong = this.dom.stageDockPlaceholder?.querySelector('strong');
      const p = this.dom.stageDockPlaceholder?.querySelector('p');
      if (strong) strong.textContent = this.panelState.stage.hidden ? '舞台已关闭' : '舞台正在浮动';
      if (p) p.textContent = this.panelState.stage.hidden ? '舞台已从主工作区关闭，可从面板菜单恢复。' : '舞台正在独立浮动窗口中显示，可拖拽标题栏移动。';
    }
    this._renderPanelMenu();
    this._savePanelState();
    setTimeout(() => this.visualizer?._resize(), 60);
  }

  _bindPanels() {
    document.addEventListener('click', (e) => {
      const floatBtn = e.target.closest('[data-panel-float]');
      if (floatBtn) {
        if (floatBtn.dataset.panelFloat === 'stage') this._openStageWindow();
        else this._togglePanelFloat(floatBtn.dataset.panelFloat);
        return;
      }
      const closeBtn = e.target.closest('[data-panel-close]');
      if (closeBtn) {
        this._closePanel(closeBtn.dataset.panelClose);
        return;
      }
      const row = e.target.closest('[data-panel-toggle]');
      if (row) {
        this._togglePanelFromMenu(row.dataset.panelToggle);
      }
    });
    this.dom.panelMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._togglePanelMenu();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.dom.panelMenu.classList.contains('hidden') && !e.target.closest('#panelMenu') && !e.target.closest('#panelMenuBtn')) {
        this._closePanelMenu();
      }
    }, true);
    this.dom.resetPanelsBtn.addEventListener('click', () => {
      this._resetPanels();
    });
    this.dom.panelMenuSettingsBtn.addEventListener('click', () => {
      this._closePanelMenu();
      this._openSettings();
    });
    this.dom.restoreStageBtn?.addEventListener('click', () => {
      this.panelState.stage.hidden = false;
      this.panelState.stage.floating = false;
      this._applyPanelState();
    });
    this._bindPanelDrag();
  }

  _bindPanelDrag() {
    for (const handle of $$('[data-panel-drag]')) {
      const id = handle.dataset.panelDrag;
      handle.addEventListener('pointerdown', (e) => {
        if (!this.panelState[id]?.floating || e.button !== 0) return;
        if (e.target.closest('button, input, select')) return;
        const el = this._panels[id];
        if (!el) return;
        const ps = this.panelState[id];
        ps.z = ++this._panelZ;
        el.style.zIndex = String(ps.z);
        const start = { x: e.clientX, y: e.clientY, left: ps.x, top: ps.y };
        const move = (ev) => {
          const vp = this._panelViewport();
          const dx = (ev.clientX - start.x) / vp.scale;
          const dy = (ev.clientY - start.y) / vp.scale;
          ps.x = Math.round(clamp(start.left + dx, 4, vp.w - el.offsetWidth - 4));
          ps.y = Math.round(clamp(start.top + dy, 4, vp.h - el.offsetHeight - 4));
          el.style.left = `${ps.x}px`;
          el.style.top = `${ps.y}px`;
        };
        const up = () => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          this._savePanelState();
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        e.preventDefault();
      });
    }
  }

  _togglePanelFloat(id) {
    const ps = this.panelState[id];
    if (!ps) return;
    if (ps.hidden) ps.hidden = false;
    ps.floating = !ps.floating;
    if (ps.floating) {
      const d = this._panelDefaults(id);
      if (!Number.isFinite(ps.x)) ps.x = d.x;
      if (!Number.isFinite(ps.y)) ps.y = d.y;
      if (!Number.isFinite(ps.w)) ps.w = d.w;
      if (!Number.isFinite(ps.h)) ps.h = d.h;
      ps.z = ++this._panelZ;
    }
    this._applyPanelState();
    this._toast(ps.floating ? `${this._panelLabels[id].title} 已浮动` : `${this._panelLabels[id].title} 已停靠`);
  }

  _closePanel(id) {
    const ps = this.panelState[id];
    if (!ps) return;
    ps.hidden = true;
    ps.floating = false;
    this._applyPanelState();
    this._toast(`${this._panelLabels[id].title} 已关闭 · 从顶部面板按钮恢复`);
  }

  _togglePanelFromMenu(id) {
    const ps = this.panelState[id];
    if (!ps) return;
    if (ps.hidden) {
      ps.hidden = false;
      ps.floating = false;
      this._applyPanelState();
    } else if (ps.floating) {
      ps.floating = false;
      this._applyPanelState();
    } else {
      this._closePanel(id);
    }
    this._closePanelMenu();
  }

  _togglePanelMenu() {
    if (this.dom.panelMenu.classList.contains('hidden')) this._openPanelMenu();
    else this._closePanelMenu();
  }

  _openPanelMenu() {
    this._renderPanelMenu();
    const btn = this.dom.panelMenuBtn;
    const r = btn.getBoundingClientRect();
    const vp = this._panelViewport();
    const menu = this.dom.panelMenu;
    menu.classList.remove('hidden');
    requestAnimationFrame(() => {
      const width = menu.offsetWidth || 244;
      menu.style.left = `${clamp(r.right / vp.scale - width, 8, vp.w - width - 8)}px`;
      menu.style.top = `${(r.bottom + 6) / vp.scale}px`;
    });
  }

  _closePanelMenu() {
    this.dom.panelMenu.classList.add('hidden');
  }

  _renderPanelMenu() {
    if (!this.dom.panelMenuList) return;
    const rows = ['left', 'stage', 'right'].map((id) => {
      const ps = this.panelState[id];
      const status = ps.hidden ? '已关闭' : ps.floating ? '浮动' : '停靠';
      const off = ps.hidden || ps.floating;
      return `<button class="panel-menu-row ${off ? 'is-off' : ''}" data-panel-toggle="${id}">
        <svg class="icon"><use href="#i-window"/></svg><span>${this._panelLabels[id].title}</span><em>${status}</em>
      </button>`;
    }).join('');
    this.dom.panelMenuList.innerHTML = rows;
    this._renderSubpanelMenu();
  }

  _resetPanels() {
    this.panelState = {
      left: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
      stage: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
      right: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
    };
    this._applyPanelState();
    this._resetSubpanels();
    this._closePanelMenu();
    this._toast('面板布局已恢复默认');
  }

  _savePanelState() {
    if (this.state.settings.autoSave) this._saveDebounced();
  }

  _initSubpanels() {
    const specs = [];
    const reserve = new Set(['source', 'library', 'info', 'animation', 'keyframes', 'midiBus', 'drumBoard', 'geometry', 'style', 'options', 'layer', 'about', 'output', 'tips']);
    const add = (id, el, title) => {
      if (!el || !reserve.has(id)) return;
      specs.push({ id, el, title: title || el.querySelector('.section-head > span')?.textContent || id });
    };
    const leftSections = $$('#panelModules > .panel-section');
    add('source', leftSections[0], '信号源');
    add('library', leftSections[1], '模块库');
    add('info', leftSections[2], '信息编辑');
    add('animation', leftSections[3], '动画设计');
    add('keyframes', leftSections[4], '关键帧管理总线');
    add('midiBus', leftSections[5], 'MIDI 模块总线');
    add('drumBoard', leftSections[6], '鼓组步进');
    const propSections = $$('#inspectorModule > .inspector-section');
    add('geometry', propSections[0], '位置与尺寸');
    add('style', propSections[1], '模块外观');
    add('options', propSections[2], '模块专属');
    add('layer', propSections[3], '图层');
    add('about', propSections[4], '模块信息');
    add('output', $('.canvas-inspector'), '画布与输出');
    add('tips', $$('.right-sidebar .inspector-section').at(-1), '快速提示');

    this._subpanelSpecs = specs;
    this._subpanels = {};
    for (const [index, spec] of specs.entries()) {
      const st = this.subpanelState[spec.id] || {
        hidden: spec.id === 'info' || spec.id === 'animation' || spec.id === 'keyframes' || spec.id === 'midiBus' || spec.id === 'drumBoard',
        floating: false, x: null, y: null, w: null, h: null,
      };
      if (st.hidden && st.floating) st.floating = false;
      this.subpanelState[spec.id] = st;
      const head = spec.el.querySelector('.section-head');
      if (head && !head.querySelector('.subpanel-tools')) {
        const tools = document.createElement('div');
        tools.className = 'panel-tools subpanel-tools';
        tools.innerHTML = `<button data-subpanel-float="${spec.id}" title="浮动此板块"><svg class="icon"><use href="#i-window"/></svg></button><button data-subpanel-close="${spec.id}" title="关闭此板块"><svg class="icon"><use href="#i-close"/></svg></button>`;
        head.appendChild(tools);
        head.dataset.subpanelDrag = spec.id;
      }
      let grip = spec.el.querySelector('.subpanel-resizer');
      if (!grip) {
        grip = document.createElement('div');
        grip.className = 'subpanel-resizer';
        grip.dataset.resizeSubpanel = spec.id;
        grip.title = '拖动调整板块大小';
        spec.el.appendChild(grip);
      }
      this._subpanels[spec.id] = {
        spec, el: spec.el, head, index, grip,
        parent: spec.el.parentNode,
        placeholder: null,
        z: 80,
      };
      if (head) this._bindSubpanelDrag(spec.id, head);
      this._subpanelResize = this._subpanelResize || new ResizeObserver((entries) => {
        for (const entry of entries) {
          const id = entry.target.dataset.subpanelId;
          if (!id || !this.subpanelState[id]?.floating) continue;
          this.subpanelState[id].w = Math.round(entry.target.offsetWidth);
          this.subpanelState[id].h = Math.round(entry.target.offsetHeight);
        }
        this._savePanelState();
      });
      this._subpanelResize.observe(spec.el);
    }
    this._bindSubpanelEvents();
    this._applySubpanelState();
    this._renderMidiBus();
    if (this._ensureDrumBoard()) this._sampleDrumPattern(null, { quiet: true });
    this._renderDrumBoard();
  }

  _subpanelDefaults(index, el = null) {
    const vp = this._panelViewport();
    if (el?.id === 'midiBusPanel') {
      const mw = Math.round(clamp(vp.w * 0.32, 380, 460));
      const mh = Math.round(clamp(vp.h * 0.58, 360, 540));
      return {
        x: Math.round(clamp(vp.w - mw - 36, 8, vp.w - mw - 8)),
        y: Math.round(clamp(vp.h - mh - 72, 8, vp.h - mh - 8)),
        w: mw,
        h: mh,
      };
    }
    if (el?.id === 'drumBoardPanel') {
      const dw = Math.round(clamp(vp.w * 0.3, 360, 440));
      const dh = Math.round(clamp(vp.h * 0.42, 280, 420));
      return {
        x: Math.round(clamp(vp.w - dw - 36, 8, vp.w - dw - 8)),
        y: Math.round(clamp(vp.h - dh - 72, 8, vp.h - dh - 8)),
        w: dw,
        h: dh,
      };
    }
    if (el?.id === 'keyframePanel') {
      const kw = Math.round(clamp(vp.w * 0.30, 340, 430));
      const kh = Math.round(clamp(vp.h * 0.38, 260, 370));
      return {
        x: Math.round(clamp(vp.w - kw - 36, 8, vp.w - kw - 8)),
        y: Math.round(clamp(vp.h - kh - 72, 8, vp.h - kh - 8)),
        w: kw,
        h: kh,
      };
    }
    const w = Math.min(330, Math.max(270, vp.w * 0.24));
    const measured = el ? el.scrollHeight + 18 : 280;
    const h = clamp(measured, 180, Math.min(570, vp.h - 26));
    const col = index % 3;
    const row = Math.floor(index / 3);
    const stepX = Math.min(360, Math.max(275, vp.w * 0.245));
    const stepY = Math.min(285, Math.max(205, vp.h * 0.29));
    return {
      x: Math.round(clamp(44 + col * stepX, 8, vp.w - w - 8)),
      y: Math.round(clamp(80 + row * stepY, 8, vp.h - h - 8)),
      w: Math.round(w),
      h: Math.round(h),
    };
  }

  _applySubpanelState() {
    if (!this._subpanelSpecs) return;
    const layer = this.dom.subpanelLayer;
    if (!layer) return;
    const vp = this._panelViewport();
    for (const spec of this._subpanelSpecs) {
      const rec = this._subpanels[spec.id];
      const st = this.subpanelState[spec.id];
      if (!rec || !st) continue;
      const floating = !!(st.floating && !st.hidden);
      rec.el.dataset.subpanelId = spec.id;
      if (st.hidden && st.floating) st.floating = false;
      rec.el.classList.toggle('subpanel-hidden', !!st.hidden);
      if (floating) {
        if (rec.el.parentNode !== layer) {
          if (!rec.placeholder) {
            const marker = document.createElement('span');
            marker.className = 'subpanel-placeholder';
            marker.hidden = true;
            rec.parent.insertBefore(marker, rec.el);
            rec.placeholder = marker;
          }
          layer.appendChild(rec.el);
        }
        rec.el.classList.add('subpanel-floating');
        const defaults = this._subpanelDefaults(rec.index, rec.el);
        if (!Number.isFinite(st.w)) st.w = defaults.w;
        if (!Number.isFinite(st.h)) st.h = defaults.h;
        if (!Number.isFinite(st.x)) st.x = defaults.x;
        if (!Number.isFinite(st.y)) st.y = defaults.y;
        const w = clamp(st.w, 240, vp.w - 16);
        const h = clamp(st.h, 160, vp.h - 16);
        st.w = Math.round(w); st.h = Math.round(h);
        st.x = Math.round(clamp(st.x, 4, vp.w - w - 4));
        st.y = Math.round(clamp(st.y, 4, vp.h - h - 4));
        rec.el.style.left = `${st.x}px`;
        rec.el.style.top = `${st.y}px`;
        rec.el.style.width = `${st.w}px`;
        rec.el.style.height = `${st.h}px`;
        rec.el.style.zIndex = String(rec.z || 80);
        if (rec.grip && rec.grip.parentNode !== layer) layer.appendChild(rec.grip);
        rec.grip?.classList.add('subpanel-resizer-overlay');
        if (rec.grip) rec.grip.style.display = 'block';
      } else {
        rec.el.classList.remove('subpanel-floating');
        if (rec.placeholder) {
          if (rec.placeholder.parentNode) rec.placeholder.parentNode.insertBefore(rec.el, rec.placeholder);
          rec.placeholder.remove();
          rec.placeholder = null;
        } else if (rec.el.parentNode === layer) {
          rec.parent.appendChild(rec.el);
        }
        rec.el.style.left = '';
        rec.el.style.top = '';
        rec.el.style.width = '';
        rec.el.style.height = '';
        rec.el.style.zIndex = '';
        if (rec.grip && rec.grip.parentNode === layer) rec.el.appendChild(rec.grip);
        rec.grip?.classList.remove('subpanel-resizer-overlay');
        if (rec.grip) rec.grip.style.display = '';
      }
      for (const btn of $$(`[data-subpanel-float="${spec.id}"]`)) {
        btn.title = floating ? '停靠此板块' : '浮动此板块';
        const use = btn.querySelector('use');
        if (use) use.setAttribute('href', floating ? '#i-dock' : '#i-window');
      }
    }
    this._syncSubpanelResizers();
    this._renderSubpanelMenu();
    this._savePanelState();
  }

  _syncSubpanelResizers() {
    if (!this._subpanels) return;
    for (const rec of Object.values(this._subpanels)) {
      const el = rec?.el;
      if (!el?.classList.contains('subpanel-floating')) continue;
      const grip = rec.grip;
      const st = this.subpanelState[rec.spec.id];
      if (!grip || !st) continue;
      grip.style.left = `${Math.round(st.x + st.w - 17)}px`;
      grip.style.top = `${Math.round(st.y + st.h - 17)}px`;
      grip.style.display = 'block';
    }
  }

  _bindResizeHandles() {
    document.addEventListener('pointerdown', (e) => {
      const primary = e.target.closest('[data-resize-panel]');
      const card = e.target.closest('[data-resize-subpanel]');
      if (!primary && !card) return;
      const id = primary ? primary.dataset.resizePanel : card.dataset.resizeSubpanel;
      const el = primary ? this._panels[id] : this._subpanels[id]?.el;
      const st = primary ? this.panelState[id] : this.subpanelState[id];
      if (!el || !st) return;
      if (!el.classList.contains('panel-floating') && !el.classList.contains('subpanel-floating')) return;
      e.preventDefault();
      e.stopPropagation();
      const start = {
        x: e.clientX, y: e.clientY,
        w: el.offsetWidth, h: el.offsetHeight,
      };
      const minW = primary ? (id === 'stage' ? 460 : 250) : 240;
      const minH = primary ? (id === 'stage' ? 300 : 220) : 170;
      try { el.setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
      const move = (ev) => {
        const vp = this._panelViewport();
        const maxW = vp.w - (st.x ?? 0) - 4;
        const maxH = vp.h - (st.y ?? 0) - 4;
        const w = Math.round(clamp(start.w + (ev.clientX - start.x) / vp.scale, minW, maxW));
        const h = Math.round(clamp(start.h + (ev.clientY - start.y) / vp.scale, minH, maxH));
        st.w = w;
        st.h = h;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        if (!primary) this._syncSubpanelResizers();
      };
      const up = (ev) => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        try { el.releasePointerCapture?.(ev.pointerId); } catch { /* noop */ }
        if (primary) this._applyPanelState(); else this._applySubpanelState();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  _bindSubpanelEvents() {
    document.addEventListener('click', (e) => {
      const floatBtn = e.target.closest('[data-subpanel-float]');
      if (floatBtn) {
        this._toggleSubpanelFloat(floatBtn.dataset.subpanelFloat);
        return;
      }
      const closeBtn = e.target.closest('[data-subpanel-close]');
      if (closeBtn) {
        this._closeSubpanel(closeBtn.dataset.subpanelClose);
        return;
      }
      const row = e.target.closest('[data-subpanel-toggle]');
      if (row) {
        this._toggleSubpanelFromMenu(row.dataset.subpanelToggle);
      }
    });
  }

  _bindSubpanelDrag(id, head) {
    head.addEventListener('pointerdown', (e) => {
      const st = this.subpanelState[id];
      if (!st?.floating || e.button !== 0) return;
      if (e.target.closest('button, input, select')) return;
      const rec = this._subpanels[id];
      const el = rec?.el;
      if (!el) return;
      rec.z = ++this._panelZ;
      el.style.zIndex = String(rec.z);
      const start = { x: e.clientX, y: e.clientY, left: st.x, top: st.y };
      const move = (ev) => {
        const vp = this._panelViewport();
        st.x = Math.round(clamp(start.left + (ev.clientX - start.x) / vp.scale, 4, vp.w - el.offsetWidth - 4));
        st.y = Math.round(clamp(start.top + (ev.clientY - start.y) / vp.scale, 4, vp.h - el.offsetHeight - 4));
        el.style.left = `${st.x}px`;
        el.style.top = `${st.y}px`;
        this._syncSubpanelResizers();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        this._savePanelState();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      e.preventDefault();
    });
  }

  _toggleSubpanelFloat(id) {
    const st = this.subpanelState[id];
    if (!st) return;
    if (st.hidden) st.hidden = false;
    st.floating = !st.floating;
    if (st.floating) {
      const rec = this._subpanels[id];
      const defaults = this._subpanelDefaults(rec?.index || 0, rec?.el);
      if (!Number.isFinite(st.x)) st.x = defaults.x;
      if (!Number.isFinite(st.y)) st.y = defaults.y;
      if (!Number.isFinite(st.w)) st.w = defaults.w;
      if (!Number.isFinite(st.h)) st.h = defaults.h;
      this._subpanels[id].z = ++this._panelZ;
    }
    this._applySubpanelState();
  }

  _ensureSubpanelParent(id) {
    const side = ['source', 'library'].includes(id) ? 'left' : 'right';
    const ps = this.panelState[side];
    if (ps?.hidden) {
      ps.hidden = false;
      ps.floating = false;
      this._applyPanelState();
    }
  }

  _closeSubpanel(id) {
    const st = this.subpanelState[id];
    if (!st) return;
    st.floating = false;
    st.hidden = true;
    this._applySubpanelState();
    this._toast(`${this._subpanels[id]?.spec.title || '板块'} 已关闭 · 从顶部面板按钮恢复`);
  }

  _toggleSubpanelFromMenu(id) {
    const st = this.subpanelState[id];
    if (!st) return;
    if (st.hidden) {
      this._ensureSubpanelParent(id);
      st.hidden = false;
      st.floating = id === 'keyframes' || id === 'midiBus' || id === 'drumBoard';
      this._applySubpanelState();
      if (id !== 'keyframes' && id !== 'midiBus' && id !== 'drumBoard') {
        setTimeout(() => this._subpanels[id]?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 40);
      }
    } else if (st.floating) {
      st.floating = false;
      this._applySubpanelState();
    } else {
      this._closeSubpanel(id);
    }
    this._closePanelMenu();
  }

  _resetSubpanels() {
    for (const spec of this._subpanelSpecs || []) {
      this.subpanelState[spec.id] = {
        hidden: spec.id === 'keyframes' || spec.id === 'midiBus' || spec.id === 'drumBoard',
        floating: false, x: null, y: null, w: null, h: null,
      };
    }
    this._applySubpanelState();
  }

  _renderSubpanelMenu() {
    if (!this.dom.subpanelMenuList) return;
    const rows = (this._subpanelSpecs || []).map((spec) => {
      const st = this.subpanelState[spec.id] || {};
      const status = st.hidden ? '已关闭' : st.floating ? '浮动' : '停靠';
      const off = st.hidden || st.floating;
      return `<button class="panel-menu-row ${off ? 'is-off' : ''}" data-subpanel-toggle="${spec.id}">
        <svg class="icon"><use href="#i-window"/></svg><span>${spec.title}</span><em>${status}</em>
      </button>`;
    }).join('');
    this.dom.subpanelMenuList.innerHTML = rows || '<div class="shortcut-empty">没有独立板块</div>';
  }

  _switchSettingsTab(name) {
    this._settingsTab = name || 'appearance';
    $$('#settingsModal [data-settings-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.settingsTab === this._settingsTab);
    });
    $$('#settingsModal [data-settings-panel]').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.settingsPanel !== this._settingsTab);
    });
    if (this._settingsTab === 'background') this._refreshBgPreview(true);
    if (this._settingsTab === 'plugins') this._renderPluginManager();
    if (this._settingsTab === 'engine') {
      this._applyHardwareAuto({ persist: false });
      this._startHardwareMonitor();
    } else {
      this._stopHardwareMonitor();
    }
  }

  _bindSettingsKeybindLabels() {
    const update = () => {
      const snapKbd = this.dom.snapBtn.querySelector('kbd');
      const editKbd = this.dom.editBtn.querySelector('kbd');
      if (snapKbd) snapKbd.textContent = bindingLabel(this.keybinds.snap);
      if (editKbd) editKbd.textContent = bindingLabel(this.keybinds.edit_mode);
      $$('#moduleMenu [data-menu-key]').forEach((el) => {
        const action = SHORTCUT_ACTIONS.find((a) => a.id === el.dataset.menuKey);
        if (action) el.textContent = bindingLabel(this.keybinds[action.id]).toUpperCase();
      });
    };
    this._refreshKeybindLabels = update;
    update();
  }

  _bindWindowDrag() {
    for (const head of $$('[data-window-drag]')) {
      const card = head.closest('.window-card');
      if (!card) continue;
      let drag = null;
      head.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button') || e.button !== 0) return;
        const current = card.style.translate ? card.style.translate.match(/-?[\d.]+/g)?.map(Number) || [0, 0] : [0, 0];
        drag = { x: e.clientX, y: e.clientY, baseX: current[0] || 0, baseY: current[1] || 0 };
        head.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      });
      head.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const scale = (this.state.settings.uiScale || 100) / 100;
        const dx = (e.clientX - drag.x) / scale;
        const dy = (e.clientY - drag.y) / scale;
        card.style.translate = `${drag.baseX + dx}px ${drag.baseY + dy}px`;
      });
      const end = (e) => {
        if (!drag) return;
        drag = null;
        try { head.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
      };
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
    }
  }

  _setupKeyboard() {
    window.addEventListener('keydown', (e) => this._handleGlobalKeydown(e));
    window.addEventListener('keyup', (e) => {
      if (this._seekHold && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this._stopSeekHold();
    });
    window.addEventListener('blur', () => this._stopSeekHold());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._stopSeekHold();
    });
  }

  _startSeekHold(direction) {
    this._stopSeekHold();
    this._seekHold = {
      direction,
      timer: setInterval(() => this._seekBy(direction), 200),
    };
  }

  _stopSeekHold() {
    if (this._seekHold?.timer) clearInterval(this._seekHold.timer);
    this._seekHold = null;
  }

  _seekBy(step) {
    if (this.state.exporting || !this.audio.hasAudio) return;
    const duration = this.audio.duration || 0;
    if (duration <= 0) return;
    const target = clamp(this.audio.currentTime + step, 0, duration);
    this.audio.seek(target);
    this._updateTransport(target);
  }

  _isTypingTarget(target) {
    const tag = (target?.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
  }

  _handleGlobalKeydown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (this.dom.alphaNotice && !this.dom.alphaNotice.classList.contains('hidden')) return;
    if (e.key === 'Escape' && !this.dom.panelMenu.classList.contains('hidden')) {
      this._closePanelMenu();
      e.preventDefault();
      return;
    }
    if (this._moduleMenuId && e.key === 'Escape') {
      this._closeModuleMenu();
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && !this._keyCapture) {
      if (this._activeModal === 'export' && this.state.exporting) return;
      if (this._activeModal) {
        this._closeModal(this._activeModal);
        e.preventDefault();
        return;
      }
      if (document.body.classList.contains('focus-mode')) {
        this._toggleFocus();
        return;
      }
      this.visualizer.select(null);
      return;
    }
    if (this._keyCapture || this.state.exporting) return;
    if (this._isTypingTarget(e.target)) return;
    if (this._activeModal) return;
    let binding = eventToBinding(e);
    if (!binding) return;
    let action = SHORTCUT_ACTIONS.find((a) => this.keybinds[a.id] === binding);
    let fastNudge = false;
    if (!action && e.shiftKey) {
      const base = eventToBinding(e, true);
      const baseAction = SHORTCUT_ACTIONS.find((a) => this.keybinds[a.id] === base);
      if (baseAction && baseAction.id.startsWith('nudge_')) {
        action = baseAction;
        fastNudge = true;
      }
    }
    if (!action && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyY') {
      action = { id: 'anim_redo' };
    }
    // Ctrl + + / Ctrl + _ 在带上 Shift 后是同一个物理键，按缩放处理。
    if (!action && e.ctrlKey && !e.altKey && !e.metaKey && e.shiftKey) {
      if (e.code === 'Equal') action = { id: 'ui_scale_up' };
      else if (e.code === 'Minus') action = { id: 'ui_scale_down' };
    }
    if (!action) return;
    if (e.repeat && !action.id.startsWith('nudge_')) return;
    e.preventDefault();
    e.stopPropagation();
    this._runShortcut(action.id, { shiftKey: e.shiftKey, fastNudge });
  }

  _runShortcut(id, { shiftKey = false, fastNudge = false } = {}) {
    const editing = this.state.settings.editing;
    const selected = this._selected();
    switch (id) {
      case 'play_pause': this._togglePlay(); break;
      case 'stop':
        if (this.state.exporting) return;
        this.audio.stop();
        this.dom.seek.value = 0;
        this._updateTransport(this.audio.currentTime);
        break;
      case 'loop': this._toggleLoop(); break;
      case 'seek_back':
      case 'seek_forward': {
        if (this.state.exporting) return;
        const direction = id === 'seek_back' ? -1 : 1;
        this._seekBy(direction);
        this._startSeekHold(direction);
        break;
      }
      case 'open_export': this._openExport(); break;
      case 'save_archive': this._saveArchive(); break;
      case 'snap': this._setSnap(!this.state.settings.snap); break;
      case 'timeline_align': this._setTimelineAlign(!this._timelineAlign); break;
      case 'anim_undo': this._undoAnimation(); break;
      case 'anim_redo': this._redoAnimation(); break;
      case 'edit_mode': this._setEditing(!this.state.settings.editing); break;
      case 'delete_module': {
        const cue = this._selectedTimelineCue();
        const mod = this._selected();
        const cueFirst = cue && (this._lastSelectionKind === 'cue' || !mod);
        if (cueFirst) this._deleteSelectedTimelineCue();
        else if (mod) this._deleteSelected();
        else if (cue) this._deleteSelectedTimelineCue();
        break;
      }
      case 'duplicate_module':
        if (editing && selected) this._duplicateSelected();
        break;
      case 'center_h':
        if (editing && selected) this._centerSelected('h');
        break;
      case 'center_v':
        if (editing && selected) this._centerSelected('v');
        break;
      case 'nudge_left':
      case 'nudge_right':
      case 'nudge_left_fine':
      case 'nudge_right_fine':
      case 'nudge_up':
      case 'nudge_down': {
        if (!editing || !selected) return;
        const fine = id.endsWith('_fine');
        const step = fine ? 1 : (shiftKey || fastNudge ? 10 : 1);
        const left = id === 'nudge_left' || id === 'nudge_left_fine';
        const right = id === 'nudge_right' || id === 'nudge_right_fine';
        const dx = left ? -step : right ? step : 0;
        const dy = id === 'nudge_up' ? -step : id === 'nudge_down' ? step : 0;
        this.visualizer.nudgeSelected(dx, dy);
        this._persist();
        break;
      }
      case 'focus': this._toggleFocus(); break;
      case 'open_settings': this._openSettings(); break;
      case 'ui_scale_up': this._setUiScale((this.state.settings.uiScale || 100) + 5, { silent: true }); break;
      case 'ui_scale_down': this._setUiScale((this.state.settings.uiScale || 100) - 5, { silent: true }); break;
      case 'ui_scale_reset': this._setUiScale(100, { silent: true }); break;
      case 'open_shortcuts': this._openShortcuts(); break;
      case 'open_help': this._openModal('help'); break;
      case 'toggle_timeline': this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false)); break;
      case 'toggle_keyframes': this._showKeyframeRack(); break;
      case 'add_action': this._openActionBuilder('effect'); break;
      case 'open_stage_window': this._openStageWindow(); break;
      case 'reset_panels': this._resetPanels(); break;
  case 'seek_back_5':
  case 'seek_forward_5': {
    if (this.state.exporting) return;
    this._seekBy(id === 'seek_forward_5' ? 5 : -5);
    break;
  }
  case 'volume_down':
  case 'volume_up': {
    const value = clamp((Number(this.state.settings.volume) || 0) + (id === 'volume_up' ? 5 : -5), 0, 100);
    this.state.settings.volume = value;
    this.audio.setVolume(value / 100);
    if (this.dom.volume) this.dom.volume.value = String(value);
    this._toast(`音量 · ${value}%`, '', 1600);
    this._persist();
    break;
  }
  case 'mute_toggle': {
    const current = Number(this.state.settings.volume) || 0;
    if (current > 0) { this._muteVolume = current; this.state.settings.volume = 0; }
    else { this.state.settings.volume = clamp(Number(this._muteVolume) || 50, 5, 100); }
    this.audio.setVolume(this.state.settings.volume / 100);
    if (this.dom.volume) this.dom.volume.value = String(this.state.settings.volume);
    this._toast(this.state.settings.volume > 0 ? `音量 · ${this.state.settings.volume}%` : '已静音', '', 1600);
    this._persist();
    break;
  }
  case 'import_audio': this._openFilePicker(this.dom.audioFile, 'audio'); break;
  case 'import_midi': this._openFilePicker(this.dom.midiFile, 'midi', { multiple: true }); break;
  case 'save_archive_as': this._saveArchive({ as: true }); break;
  case 'fit_stage': this.visualizer._resize(); this._toast('画布已适配窗口'); break;
  case 'layer_forward':
  case 'layer_backward':
    if (editing && selected) this._layerSelected(id === 'layer_forward' ? 1 : -1);
    break;
  case 'timeline_zoom_in':
  case 'timeline_zoom_out': {
    const delta = id === 'timeline_zoom_in' ? 0.25 : -0.25;
    this._timelineZoom = clamp((this._timelineZoom || 1) + delta, 0.5, 4);
    this._renderTimeline();
    break;
  }
  default: break;
}
  }

  _bindShortcutUI() {
    const d = this.dom;
    d.shortcutSearch.addEventListener('input', () => this._renderShortcutList());
    d.shortcutList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-shortcut-action]');
      if (!btn) return;
      this._beginKeyCapture(btn.dataset.shortcutAction);
    });
    d.resetShortcutsBtn.addEventListener('click', () => this._resetKeybinds());
    d.shortcutsModal.addEventListener('mousedown', (e) => {
      if (!this._keyCapture) return;
      if (!e.target.closest('.shortcut-key-btn')) {
        this._cancelKeyCapture();
      }
    });
  }

  _openShortcuts() {
    this._openModal('shortcuts');
    this._renderShortcutList();
    setTimeout(() => this.dom.shortcutSearch.focus(), 80);
  }

  _renderShortcutList() {
    if (!this.dom.shortcutList) return;
    const query = (this.dom.shortcutSearch.value || '').trim().toLowerCase();
    const rows = SHORTCUT_ACTIONS.filter((action) => {
      if (!query) return true;
      return `${action.label} ${action.code} ${action.group} ${bindingLabel(this.keybinds[action.id])}`.toLowerCase().includes(query);
    });
    if (this.dom.shortcutCount) this.dom.shortcutCount.textContent = `${rows.length} / ${SHORTCUT_ACTIONS.length}`;
    if (!rows.length) {
      this.dom.shortcutList.innerHTML = '<div class="shortcut-empty">没有匹配的功能</div>';
      return;
    }
    const fixed = query
      ? FIXED_SHORTCUTS.filter((item) => `${item.keys} ${item.label}`.toLowerCase().includes(query))
      : FIXED_SHORTCUTS;
    const fixedHtml = fixed.length ? `<div class="shortcut-fixed-head">固定快捷键 · 不可重绑定</div>
      ${fixed.map((item) => `<div class="shortcut-row shortcut-row-fixed">
        <div class="shortcut-row-main"><strong>${item.label}</strong><span>FIXED</span></div>
        <span class="shortcut-key-static">${item.keys}</span>
      </div>`).join('')}` : '';
    this.dom.shortcutList.innerHTML = rows.map((action) => {
      const listening = this._keyCapture === action.id;
      return `
        <div class="shortcut-row">
          <div class="shortcut-row-main"><strong>${action.label}</strong><span>${action.group.toUpperCase()} / ${action.code}</span></div>
          <button class="shortcut-key-btn ${listening ? 'listening' : ''}" data-shortcut-action="${action.id}">
            ${listening ? '按下新键位…' : bindingLabel(this.keybinds[action.id])}
          </button>
        </div>`;
    }).join('') + fixedHtml;
  }

  _beginKeyCapture(actionId) {
    if (this._keyCapture) document.removeEventListener('keydown', this._captureKeyHandler, true);
    this._keyCapture = actionId;
    this._renderShortcutList();
    document.addEventListener('keydown', this._captureKeyHandler, true);
    setTimeout(() => this.dom.shortcutList.querySelector(`[data-shortcut-action="${actionId}"]`)?.focus(), 20);
  }

  _cancelKeyCapture() {
    if (!this._keyCapture) return;
    this._keyCapture = null;
    document.removeEventListener('keydown', this._captureKeyHandler, true);
    this._renderShortcutList();
  }

  _handleCaptureKey(e) {
    const actionId = this._keyCapture;
    if (!actionId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape' || e.code === 'Tab') {
      this._toast('Tab 和 Esc 不能绑定为快捷键', 'error');
      this._cancelKeyCapture();
      return;
    }
    if (MODIFIER_CODES.has(e.code)) return;
    const binding = eventToBinding(e);
    if (!binding) return;
    const conflict = SHORTCUT_ACTIONS.find((action) => action.id !== actionId && this.keybinds[action.id] === binding);
    if (conflict) {
      this._toast(`该键位已用于「${conflict.label}」`, 'error');
      return;
    }
    this.keybinds[actionId] = binding;
    this._keyCapture = null;
    document.removeEventListener('keydown', this._captureKeyHandler, true);
    this._renderShortcutList();
    this._refreshKeybindLabels?.();
    this._persist();
    const action = SHORTCUT_ACTIONS.find((a) => a.id === actionId);
    this._toast(`「${action?.label || actionId}」已映射为 ${bindingLabel(binding)}`, 'success');
  }

  _resetKeybinds() {
    this.keybinds = { ...DEFAULT_KEYBINDS };
    this._cancelKeyCapture();
    this._renderShortcutList();
    this._refreshKeybindLabels?.();
    this._persist();
    this._toast('快捷键已恢复默认');
  }

  _setupDragDrop() {
    const isFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      this._draggingFiles++;
      document.body.classList.add('dragging');
      this.dom.dragVeil.classList.remove('hidden');
    });
    window.addEventListener('dragover', (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      if (!isFiles(e)) return;
      this._draggingFiles = Math.max(0, this._draggingFiles - 1);
      if (this._draggingFiles === 0) {
        document.body.classList.remove('dragging');
        this.dom.dragVeil.classList.add('hidden');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this._draggingFiles = 0;
      document.body.classList.remove('dragging');
      this.dom.dragVeil.classList.add('hidden');
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;
      const archive = files.find((f) => /\.neon$/i.test(f.name));
      if (archive) { this._importArchive(archive); return; }
      const image = files.find((f) => f.type.startsWith('image/'));
      const midis = files.filter((f) => /\.(mid|midi)$/i.test(f.name));
      const audio = files.find((f) => f.type.startsWith('audio/') || /\.(wav|mp3|flac|ogg|m4a|aac)$/i.test(f.name));
      if (image) this._loadBackgroundFile(image);
      if (midis.length) this._loadMidiFiles(midis);
      else if (audio) this._loadAudioFile(audio);
    });
  }

  _setEngineStatus(text, kind = '') {
    this.dom.engineStatus.textContent = text;
    this.dom.engineDot.className = `status-dot ${kind}`;
  }

  _onAudioState(state) {
    const playing = state === 'playing';
    const use = this.dom.playBtn.querySelector('use');
    if (use) use.setAttribute('href', playing ? '#i-pause' : '#i-play');
    this.dom.playBtn.classList.toggle('playing', playing);
    this.dom.playBtn.setAttribute('aria-label', playing ? '暂停' : '播放');
    if (playing) {
      this.dom.startOverlay.classList.add('dismissed');
      this.dom.startOverlay.inert = true;
      this._setEngineStatus('实时分析中', 'ready');
    } else if (state === 'paused' || state === 'stopped') {
      this._setEngineStatus(this.audio.hasAudio ? '引擎就绪' : '等待信号', this.audio.hasAudio ? 'ready' : '');
    } else if (state === 'loaded') {
      this._refreshTrackUI();
      this._setEngineStatus('音频就绪', 'ready');
    }
  }

  _onTrackEnded() {
    this._emitPluginEvent('transport', this._transportSnapshot());
    this.dom.playBtn.classList.remove('playing');
    const use = this.dom.playBtn.querySelector('use');
    if (use) use.setAttribute('href', '#i-play');
    this._updateTransport(this.audio.duration);
    this._setEngineStatus('播放结束', 'ready');
  }

  async _togglePlay() {
    if (this.state.exporting) return;
    if (!this.audio.hasAudio) {
      this._toast('请先导入音频或载入内置 DEMO', 'error');
      return;
    }
    if (this.audio.playing) {
      this.audio.pause();
      this._emitPluginEvent('transport', this._transportSnapshot());
      return;
    }
    const offset = this.audio.getTime() >= this.audio.duration - 0.05 ? 0 : this.audio.getTime();
    const ok = await this.audio.play(offset);
    if (!ok) this._toast('音频引擎尚未就绪，请再点一次', 'error');
    this.dom.startOverlay.classList.add('dismissed');
      this.dom.startOverlay.inert = true;
    this._emitPluginEvent('transport', this._transportSnapshot());
  }

  _toggleLoop() {
    const loop = !this.state.settings.loop;
    this.state.settings.loop = loop;
    this.audio.setLoop(loop);
    this.dom.loopBtn.classList.toggle('active', loop);
    this.dom.loopBtn.style.color = loop ? 'var(--accent)' : '';
    this._persist();
  }

  _setSnap(v) {
    this.state.settings.snap = !!v;
    this._timelineSnap = this.state.settings.snap;
    if (this.dom.timelineSnap) this.dom.timelineSnap.checked = this._timelineSnap;
    this.dom.snapBtn.classList.toggle('active', this.state.settings.snap);
    this.dom.snapMeta.textContent = this.state.settings.snap ? 'SNAP ON' : 'SNAP OFF';
    this._syncCanvasMeta();
    this._persist();
  }

  _setEditing(v) {
    this.state.settings.editing = !!v;
    document.body.classList.toggle('editing', this.state.settings.editing);
    this.dom.editBtn.classList.toggle('active', this.state.settings.editing);
    this.dom.stageOverlay.classList.toggle('editing-off', !this.state.settings.editing);
    this.visualizer.overlay.style.pointerEvents = this.state.settings.editing ? '' : 'none';
    this._syncCanvasMeta();
    this._persist();
  }

  _syncCanvasMeta() {
    const visible = this.state.modules.filter((m) => !m.hidden).length;
    this.dom.moduleMeta.textContent = `${visible} MODULES`;
    this.dom.moduleCount.textContent = `${this.state.modules.length}`;
    this.dom.stageMode.textContent = this.state.settings.editing ? 'EDIT MODE' : 'PREVIEW';
    this.dom.snapMeta.textContent = this.state.settings.snap ? 'SNAP ON' : 'SNAP OFF';
    this.dom.chipText.textContent = this.state.settings.editing
      ? (this.state.settings.snap ? 'EDIT / SNAP' : 'EDIT / FREE')
      : 'PREVIEW / LOCKED';
    this._syncWatermark();
  }

  _syncWatermark() {
    this.dom.stageWatermark.classList.toggle('hidden', !this.state.settings.watermark);
  }

  _onTick(frame, fps, dt) {
    this._frame = frame;
    const now = performance.now();
    if (now - this._lastUi > 90) {
      this._lastUi = now;
      this._updateTransport(frame.time);
      this.dom.watermarkTime.textContent = formatTC(frame.time, this.exportSettings.fps);
      if (!this._seeking && this.audio.hasAudio && now - this._lastSeekDraw > 120) {
        this._lastSeekDraw = now;
        this._drawSeekWave(frame.time);
      }
    }
    if (now - this._lastBgPreview > 280 && this._settingsTab === 'background' && !this.dom.settingsModal.classList.contains('hidden')) {
      this._lastBgPreview = now;
      this._refreshBgPreview(false);
    }
    if (this.state.exporting) {
      this.dom.exportVeilTime.textContent = formatShortTime(frame.time);
    }
  }

  _updateTransport(t) {
    const dur = this.audio.duration || 0;
    this.dom.curTime.textContent = formatTime(t, true);
    this.dom.durTime.textContent = formatTime(dur, true);
    if (!this._seeking && dur > 0) {
      this.dom.seek.value = String(clamp(t / dur, 0, 1) * 1000);
    }
    if (this.state.exporting) this.dom.exportVeilTime.textContent = formatShortTime(t);
    this._syncTimelinePlayhead(t);
  }

  _drawSeekWave(t) {
    const canvas = this.dom.seekWave;
    const wrap = this.dom.seek?.parentElement;
    if (!canvas || !wrap) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(20, Math.round(wrap.clientWidth));
    const ch = Math.max(18, Math.round(wrap.clientHeight || 22));
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const dur = this.audio.duration || 0;
    const progress = dur > 0 ? clamp(t / dur, 0, 1) : 0;
    if (!this.audio.overviewMin || !this.audio.overviewMax || !dur) {
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      ctx.fillRect(0, ch / 2, cw, 1);
      return;
    }
    const min = this.audio.overviewMin;
    const max = this.audio.overviewMax;
    const n = min.length;
    const mid = ch / 2;
    const bars = Math.max(30, Math.floor(cw));
    const acRgb = hexToRgb(this.state.settings.accent);
    for (let i = 0; i < bars; i++) {
      const bi = Math.floor((i / bars) * n);
      const lo = Math.min(0, min[bi]);
      const hi = Math.max(0, max[bi]);
      const x = (i / bars) * cw;
      const top = mid - hi * (ch * 0.47);
      const bottom = mid - lo * (ch * 0.47);
      const played = i / bars <= progress;
      ctx.fillStyle = played ? `rgba(${acRgb.r},${acRgb.g},${acRgb.b},.82)` : 'rgba(255,255,255,.16)';
      ctx.fillRect(x, top, Math.max(0.7, cw / bars - 0.3), Math.max(1, bottom - top));
    }
    // Playhead.
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillRect(progress * cw, 2, 1, ch - 4);
  }

  _refreshTrackUI() {
    const track = this.audio.track;
    const d = this.dom;
    if (!track) {
      d.trackName.textContent = '尚未加载音频';
      d.trackMeta.textContent = '导入 WAV / MP3 / FLAC / OGG 或 MIDI';
      d.trackBadge.textContent = 'IDLE';
      d.footerTrack.textContent = 'NO SIGNAL';
      d.footerRate.textContent = '—';
      d.durTime.textContent = '00:00.000';
      d.seek.value = '0';
      this._drawSeekWave(0);
      this._renderTimeline();
      return;
    }
    const kind = track.kind || 'AUDIO';
    d.trackName.textContent = track.name || 'Untitled';
    const sample = this.audio.sampleRate || track.sampleRate || 0;
    const channels = this.audio.channels || track.channels || 2;
    const bpm = track.bpm ? ` · ${Math.round(track.bpm)} BPM` : '';
    d.trackMeta.textContent = `${formatShortTime(this.audio.duration)} · ${(sample / 1000).toFixed(1)} kHz · ${channels === 1 ? 'MONO' : 'STEREO'}${bpm}`;
    d.trackBadge.textContent = kind.toUpperCase();
    d.footerTrack.textContent = track.name || 'UNTITLED';
    d.footerRate.textContent = sample ? `${(sample / 1000).toFixed(1)} kHz / ${channels}ch` : '—';
    d.durTime.textContent = formatTime(this.audio.duration, true);
    d.seek.value = '0';
    d.currentTime = 0;
    this._drawSeekWave(0);
    this._updateTransport(0);
    this._renderTimeline();
  }

  _updateStartOverlay(mode) {
    const kicker = this.dom.startOverlay.querySelector('.start-kicker');
    const title = this.dom.startOverlay.querySelector('.start-title');
    const desc = this.dom.startOverlay.querySelector('.start-desc');
    if (mode === 'loading') {
      kicker.textContent = 'LOADING DEMO SIGNAL // PLEASE WAIT';
      title.textContent = '正在加载示例音轨';
      desc.textContent = '正在载入 When Rain In My Mind Vol.2 与配套 MIDI 示例。';
      this.dom.startPlayBtn.disabled = true;
      this.dom.startPlayBtn.style.opacity = '.45';
    } else if (mode === 'ready') {
      kicker.textContent = `DEMO READY // ${formatShortTime(this.audio.duration)}`;
      title.textContent = '启动示例音轨';
      desc.textContent = 'When Rain In My Mind Vol.2 · 示例 MIDI 已合并进 3D 钢琴卷帘。';
      this.dom.startPlayBtn.disabled = false;
      this.dom.startPlayBtn.style.opacity = '';
    } else if (mode === 'custom') {
      kicker.textContent = 'SIGNAL LOCKED // READY';
      title.textContent = '播放你的音轨';
      desc.textContent = `${this.audio.track?.name || '音频'} 已加载。按空格播放，或拖动模块开始自定义视觉。`;
      this.dom.startPlayBtn.disabled = false;
      this.dom.startPlayBtn.style.opacity = '';
    } else if (mode === 'empty') {
      kicker.textContent = 'NO SIGNAL // IMPORT REQUIRED';
      title.textContent = '导入音频或 MIDI';
      desc.textContent = '支持 WAV / MP3 / FLAC / OGG 与标准 MIDI 文件。';
      this.dom.startPlayBtn.disabled = true;
      this.dom.startPlayBtn.style.opacity = '.45';
    }
  }

  async _boot() {
    try {
      if (this._consumeNewProject()) {
        this._updateStartOverlay('empty');
        this._setEngineStatus('等待信号', '');
        return;
      }
      if (!this._standaloneSettings) await this._loadEnabledPlugins();
    this._watchPluginChangesAcrossWindows();
      const forced = this._consumeForceRestore();
      if (!forced && !this.state.settings.restoreAutosave) await this._clearSessionResidue();
      let restored = await this._restorePendingArchive();
      if (!restored && this.state.settings.restoreAutosave) {
        restored = await this._restoreAutosaveArchive();
      }
      if (!restored) await this._loadDemo(false);
      if (!restored && this.state.settings.restoreAutosave) {
        this._toast('自动存档恢复失败：' + (this._lastAutosaveRestoreError || '未知原因'), 'error', 6000);
      }
    } catch (err) {
      console.error(err);
      this._toast(`恢复存档失败：${err.message}`, 'error', 5200);
      await this._loadDemo(false);
    } finally {
      this._scheduleAutoSave();
      this._armSessionBaseline();
      if (!this._standaloneSettings) this._notifyChannelMigration();
      if (!this._standaloneSettings && this._isNative && this.state.settings.autoUpdate) {
        setTimeout(() => this._checkAppUpdate({ auto: true }).catch(() => {}), 6000);
      }
    }
  }

  _notifyChannelMigration() {
    let record = null;
    try { record = JSON.parse(safeRead(CHANNEL_SWITCH_KEY) || 'null'); } catch { record = null; }
    if (!record || record.notified) return;
    if (Date.now() - Number(record.at || 0) > 60 * 60 * 1000) {
      record.notified = true;
      safeStore(CHANNEL_SWITCH_KEY, JSON.stringify(record));
      return;
    }
    record.notified = true;
    safeStore(CHANNEL_SWITCH_KEY, JSON.stringify(record));
    const channel = APP_CHANNELS[record.to];
    const backup = record.backupPath ? ` · 旧工程备份：${record.backupPath}` : '';
    setTimeout(() => {
      this._toast(`已切换到${channel ? channel.label : record.to}通道${backup}`, 'info', 7000);
    }, 1800);
  }

  _consumeNewProject() {
    try {
      if (sessionStorage.getItem(NEW_PROJECT_KEY) !== '1') return false;
      sessionStorage.removeItem(NEW_PROJECT_KEY);
      return true;
    } catch { return false; }
  }

  _armSessionBaseline() {
    clearTimeout(this._sessionBaselineTimer);
    this._sessionBaselineTimer = setTimeout(() => {
      if (!this._sessionBaseline) this._sessionBaseline = this._projectSignature();
    }, 1200);
  }

  /** True when the project differs from the state captured after boot. */
  _sessionHasChanges() {
    if (!this._sessionBaseline) return true;
    try { return this._projectSignature() !== this._sessionBaseline; } catch { return true; }
  }

  _consumeForceRestore() {
    if (!this._forceRestore) return false;
    this._forceRestore = false;
    try { localStorage.removeItem(FORCE_RESTORE_KEY); } catch { /* private mode */ }
    return true;
  }

  _flagForceRestore() {
    this._forceRestore = true;
    try { localStorage.setItem(FORCE_RESTORE_KEY, '1'); } catch { /* private mode */ }
  }

  async _clearSessionResidue() {
    try { localStorage.removeItem(BG_IMAGE_KEY); } catch { /* optional */ }
    if (this.state.settings.bgMode === 'image') {
      this.state.settings.bgMode = 'plasma';
      this._syncBgModeUI();
    }
    const settingsOnly = {
      version: 1,
      settings: this.state.settings,
      keybinds: this.keybinds,
      exportSettings: this.exportSettings,
    };
    safeStore(STORAGE_KEY, JSON.stringify(settingsOnly));
    await Promise.allSettled([clearLastAudio(), clearPendingArchive()]);
  }

  _scheduleAutoSave() {
    if (this._autoSaveTimer) {
      clearInterval(this._autoSaveTimer);
      this._autoSaveTimer = null;
    }
    this._autoSavePaused = false;
    this._autoSaveIdleCount = 0;
    if (this._standaloneSettings) return;
    if (!this.state.settings.autoSave) return;
    const seconds = clamp(Number(this.state.settings.autoSaveInterval) || 360, 10, 86400);
    this._autoSaveTimer = setInterval(() => this._autoSaveTick(), seconds * 1000);
    // Never let the first interval elapse before the very first snapshot:
    // a session shorter than the interval would otherwise lose everything.
    setTimeout(() => { this._autoSaveTick(); }, 1200);
  }

  _markDirty() {
    if (!this.state.settings.autoSave) return;
    this._autoSaveDirty = true;
    this._autoSaveIdleCount = 0;
    if (this._autoSavePaused) {
      this._autoSavePaused = false;
      this._scheduleAutoSave();
    }
  }

  _projectSignature() {
    const layers = (this.state.midiLayers || []).map((layer) => [
      layer.id,
      layer.fileName || layer.title || '',
      Array.isArray(layer.notes) ? layer.notes.length : 0,
      layer.bytes?.byteLength || 0,
    ]);
    const audio = this.audioAsset
      ? [this.audioAsset.name, this.audioAsset.bytes?.byteLength || 0]
      : null;
    const bg = safeRead(BG_IMAGE_KEY) || '';
    return JSON.stringify({
      modules: this.state.modules,
      preset: this.state.preset,
      panelState: this.panelState,
      subpanelState: this.subpanelState,
      timelineState: this.timelineState,
      info: this.state.info,
      cues: this.state.animationCues,
      exportSettings: this.exportSettings,
      audio,
      layers,
      bg: bg.length,
    });
  }

  async _autoSaveTick() {
    if (this._standaloneSettings || this._autoSaveBusy || this._skipUnloadSave) return;
    if (!this.state.settings.autoSave) return;
    const signature = this._projectSignature();
    if (signature === this._autoSaveSignature) {
      this._autoSaveIdleCount += 1;
      if (this._autoSaveIdleCount >= 5) {
        this._autoSavePaused = true;
        if (this._autoSaveTimer) {
          clearInterval(this._autoSaveTimer);
          this._autoSaveTimer = null;
        }
        this._toast('自动存档已暂停：连续 5 次没有检测到改动', '', 3200);
      }
      return;
    }
    if (this._autoSaveBusy) return;
    this._autoSaveBusy = true;
    this._autoSaveDirty = false;
    this._autoSaveIdleCount = 0;
    this._autoSaveSignature = signature;
    try {
      const { bytes } = await this._buildArchivePackage();
      if (this._isNative) {
        const response = await fetch(`/api/autosave${this._autosaveQuery()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: bytes,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
      } else {
        await putAutosaveArchive({ savedAt: Date.now(), bytes });
      }
      this._lastAutoSaveAt = Date.now();
      this._toast('自动存档已更新', 'success', 1600);
    } catch (err) {
      // A failed write must not look like a successful one on the next tick,
      // otherwise the signature check would suppress the retry forever.
      this._autoSaveSignature = '';
      this._autoSaveDirty = true;
      this._lastAutoSaveError = (err && (err.message || String(err))) || '未知错误';
      console.warn('Autosave failed:', err);
    } finally {
      this._autoSaveBusy = false;
    }
  }

  async _flushAutoSave() {
    if (this._standaloneSettings || !this.state.settings.autoSave) return false;
    const start = performance.now();
    while (this._autoSaveBusy && performance.now() - start < 4000) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    this._autoSaveDirty = true;
    // The tick is the only writer; wait for the write it actually started
    // instead of racing a second concurrent one.
    await this._autoSaveTick();
    const waitUntil = performance.now() + 15000;
    while (this._autoSaveBusy && performance.now() < waitUntil) {
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    const ok = !this._autoSaveDirty && !this._autoSaveBusy;
    if (!ok && !this._lastAutoSaveError) this._lastAutoSaveError = '自动存档在 15 秒内未完成';
    return ok;
  }

  _showAutosaveOverlay() {
    const d = this.dom;
    if (!d.autosaveLayer) return { shownAt: performance.now(), stop: () => {} };
    d.autosaveLayer.className = 'autosave-layer';
    d.autosaveFill.style.width = '4%';
    d.autosavePercent.textContent = '4%';
    d.autosaveStage.textContent = 'AUTOSAVE · PACKAGING';
    d.autosaveTitle.textContent = '正在自动存档…';
    d.autosaveHint.textContent = '正在打包工程、音频与 MIDI，完成后将自动退出';
    const steps = ['读取工程状态', '打包音频与 MIDI', '写入存档文件'];
    const started = performance.now();
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (performance.now() - started) / 1100);
      // Approach 92% asymptotically so the bar keeps moving while packing.
      const value = Math.min(92, 4 + 88 * (1 - Math.pow(1 - t, 2.2)));
      d.autosaveFill.style.width = `${value.toFixed(1)}%`;
      d.autosavePercent.textContent = `${Math.round(value)}%`;
      d.autosaveDetail.textContent = steps[Math.min(steps.length - 1, Math.floor(t * steps.length))];
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return { shownAt: started, stop: () => cancelAnimationFrame(raf) };
  }

  async _finishAutosaveOverlay(ok) {
    const d = this.dom;
    if (!d.autosaveLayer || d.autosaveLayer.classList.contains('hidden')) return;
    d.autosaveLayer.classList.toggle('done', ok);
    d.autosaveLayer.classList.toggle('failed', !ok);
    d.autosaveFill.style.width = '100%';
    d.autosavePercent.textContent = '100%';
    d.autosaveDetail.textContent = ok ? '已写入 Autosave\\autosave.NEON' : '存档失败，已保留上次存档';
    d.autosaveStage.textContent = ok ? 'AUTOSAVE · SAVED' : 'AUTOSAVE · FAILED';
    d.autosaveTitle.textContent = ok ? '存档完成' : '自动存档失败';
    d.autosaveHint.textContent = ok ? '工程状态已保存，窗口即将关闭' : '关闭前未能写入存档，请检查磁盘空间或权限';
    await new Promise((resolve) => setTimeout(resolve, ok ? 420 : 900));
    d.autosaveLayer.classList.add('leaving');
    await new Promise((resolve) => setTimeout(resolve, 260));
    d.autosaveLayer.className = 'autosave-layer hidden';
  }

  async _flushExitAutosave() {
    // Launch → close with no project edits: nothing to persist, exit immediately.
    if (!this._sessionHasChanges()) return true;
    const willSave = !this._standaloneSettings && this.state.settings.autoSave && this._isNative;
    if (!willSave) {
      // 浏览器版仍冲刷 IndexedDB；关掉自动存档时没有东西要写，直接放行退出。
      if (this.state.settings.autoSave && !this._standaloneSettings) return this._flushAutoSave();
      return true;
    }
    const overlay = this._showAutosaveOverlay();
    let ok = false;
    try {
      ok = await this._flushAutoSave();
    } catch {
      ok = false;
    } finally {
      // Keep the animation on screen long enough to read even when the
      // archive writes instantly.
      const elapsed = performance.now() - overlay.shownAt;
      if (elapsed < 880) await new Promise((resolve) => setTimeout(resolve, 880 - elapsed));
      overlay.stop();
      await this._finishAutosaveOverlay(ok);
    }
    return ok;
  }

  /** 自动存档跟随「存档位置」设置；空值或相对路径时由服务端退回默认目录。 */
  _autosaveQuery() {
    const folder = String(this.state.settings.savePath || '').trim();
    return folder ? `?folder=${encodeURIComponent(folder)}` : '';
  }

  async _restoreAutosaveArchive() {
    this._lastAutosaveRestoreError = '';
    try {
      if (this._isNative) {
        const query = this._autosaveQuery();
        let response = await fetch(`/api/autosave${query}`, { cache: 'no-store' });
        // 保存时带了自定义 folder，但读取时该目录可能已不可用——再试一次默认路径
        if (!response.ok && query) response = await fetch('/api/autosave', { cache: 'no-store' });
        if (!response.ok) { this._lastAutosaveRestoreError = '未找到自动存档（HTTP ' + response.status + '）'; return false; }
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength <= 1024) { this._lastAutosaveRestoreError = '自动存档为空或损坏'; return false; }
        const name = decodeURIComponent(response.headers.get('X-File-Name') || 'autosave.NEON');
        await this._importZipArchive(name, buffer, { confirm: false });
        return true;
      }
      const record = await getAutosaveArchive();
      if (!record?.bytes?.byteLength) { this._lastAutosaveRestoreError = '没有可用的自动存档'; return false; }
      await this._importZipArchive('autosave.NEON', record.bytes, { confirm: false });
      return true;
    } catch (err) {
      this._lastAutosaveRestoreError = String(err?.message || err || '未知错误');
      console.warn('Autosave restore failed:', err);
      return false;
    }
  }

  async _restorePendingArchive() {
    const pending = await takePendingArchive();
    if (!pending) return false;
    if (!Array.isArray(pending.layers) || !pending.layers.length) {
      const project = pending.project || {};
      const stored = Array.isArray(project.midiLayers) && project.midiLayers.length
        ? project.midiLayers
        : (project.midi && Array.isArray(project.midi.notes) && project.midi.notes.length ? [project.midi] : []);
      if (stored.length) {
        pending.layers = stored.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
      }
    }
    // The archive knows the track identity even when the audio entry is
    // missing; keep the title/BPM instead of showing NO SIGNAL.
    const pendingMeta = pending.project?.project?.track || null;
    if (pendingMeta?.name) {
      this.audio.setSilentTrack(pendingMeta);
    }
    if (pending.audio?.bytes) {
      const file = new File([pending.audio.bytes], pending.audio.name || 'audio.wav', { type: pending.audio.type || 'audio/wav' });
      const buffer = await this.audio.decodeFile(file);
      this.audio.setBuffer(buffer, {
        name: (pending.audio.name || 'audio').replace(/\.[^.]+$/, ''),
        kind: 'audio',
        file: pending.audio.name,
      });
      this.audioAsset = { name: pending.audio.name, type: pending.audio.type, bytes: pending.audio.bytes };
      this._markDirty();
    }
    if (Array.isArray(pending.layers) && pending.layers.length) {
      this.state.midiLayers = pending.layers;
      this._rebuildMidiMerged();
      this._ensureMidiMaster();
      this._renderMidiBus();
    }
    this.visualizer.states.clear();
    this._refreshTrackUI();
    this._updateStartOverlay(pending.audio ? 'custom' : 'empty');
    this._setEngineStatus(pending.audio ? '存档音频就绪' : '等待信号', pending.audio ? 'ready' : '');
    if (pending.audio) this._toast('存档已恢复 · 音频、MIDI 与动画已载入', 'success', 3600);
    return true;
  }

  async _loadDemo(autoplay = false) {
    const token = ++this.loadToken;
    try {
      this._setEngineStatus('加载示例音轨…', 'busy');
      this._setBusyTrack('加载示例音频…', 'SAMPLE AUDIO', 'WAV');
      if (!this.demoBuffer) {
        if (!this.demoPromise) {
          this.demoPromise = (async () => {
            const response = await fetch('assets/demo.mp3');
            if (!response.ok) throw new Error(`示例音频加载失败 (${response.status})`);
            this.demoBytes = new Uint8Array(await response.arrayBuffer());
            const file = new File([this.demoBytes], 'When Rain In My Mind Vol.2.mp3', { type: 'audio/mpeg' });
            return this.audio.decodeFile(file);
          })().catch((err) => {
            this.demoPromise = null;
            throw err;
          });
        }
        this.demoBuffer = await this.demoPromise;
      }
      if (token !== this.loadToken) return;
      this.audio.setBuffer(this.demoBuffer, { ...DEMO_META, file: 'When Rain In My Mind Vol.2.mp3' });
      this.audioAsset = {
        name: 'When Rain In My Mind Vol.2.mp3',
        type: 'audio/mpeg',
        bytes: this.demoBytes,
      };
      this.state.preset = this.state.preset || 'studio';
      this._refreshTrackUI();
      this._updateStartOverlay('ready');
      this._setEngineStatus('示例音频就绪', 'ready');
      const demoLayers = (this.state.midiLayers || []).filter((layer) => /^When Rain In My Mind/i.test(layer.title || layer.fileName || ''));
      if (demoLayers.length === 6 && demoLayers.length === (this.state.midiLayers || []).length && safeRead(DEMO_VERSION_KEY) !== DEMO_ASSET_VERSION) {
        this.state.midiLayers = [];
        this.state.midi = null;
      }
      if (!this.state.midiLayers?.length) {
        await this._loadBundledMidi();
        safeStore(DEMO_VERSION_KEY, DEMO_ASSET_VERSION);
      } else if (demoLayers.length) {
        safeStore(DEMO_VERSION_KEY, DEMO_ASSET_VERSION);
      }
      if (autoplay) {
        await this._togglePlay();
      }
    } catch (err) {
      console.error(err);
      if (token !== this.loadToken) return;
      this._setEngineStatus('示例音频加载失败', 'error');
      this._updateStartOverlay('empty');
      this._toast(`示例音频加载失败：${err.message}`, 'error', 5200);
    }
  }

  async _loadBundledMidi() {
    try {
      const files = [];
      for (const [path, name] of DEMO_MIDI_FILES) {
        const response = await fetch(path);
        if (!response.ok) continue;
        const bytes = new Uint8Array(await response.arrayBuffer());
        files.push(new File([bytes], name, { type: 'audio/midi' }));
      }
      if (files.length) await this._loadMidiFiles(files, { openBus: false });
    } catch (err) {
      console.warn('Bundled MIDI load failed:', err);
    }
  }

  _setBusyTrack(text, meta = 'DECODING AUDIO', badge = 'LOAD') {
    this.dom.trackName.textContent = text;
    this.dom.trackMeta.textContent = meta;
    this.dom.trackBadge.textContent = badge;
  }

  async _loadAudioFile(file) {
    if (!file) return;
    const token = ++this.loadToken;
    this._setEngineStatus('解码音频…', 'busy');
    this._setBusyTrack(file.name);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const buffer = await this.audio.decodeFile(new File([bytes], file.name, { type: file.type || 'audio/wav' }));
      if (token !== this.loadToken) return;
      const name = file.name.replace(/\.[^.]+$/, '');
      this.audio.setBuffer(buffer, { name, kind: 'audio', file: file.name });
      this.audioAsset = { name: file.name, type: file.type || 'audio/wav', bytes };
      this._markDirty();
      this._refreshTrackUI();
      this._updateStartOverlay('custom');
      this._setEngineStatus('音频就绪', 'ready');
      this.visualizer.states.clear();
      await this.audio.play(0);
      this.dom.startOverlay.classList.add('dismissed');
      this.dom.startOverlay.inert = true;
      this._toast(`已载入 ${file.name}`, 'success');
    } catch (err) {
      console.error(err);
      if (token !== this.loadToken) return;
      this._setEngineStatus('解码失败', 'error');
      this._updateStartOverlay('empty');
      this._toast(`无法解码音频：${err.message}`, 'error', 5000);
    }
  }

  async _loadMidiFile(file) {
    if (!file) return this._loadMidiFiles([]);
    return this._loadMidiFiles([file]);
  }

  async _loadMidiFiles(files, { openBus = true } = {}) {
    if (!files?.length) return;
    const token = (this._midiLoadToken = (this._midiLoadToken || 0) + 1);
    this._setEngineStatus('解析 MIDI…', 'busy');
    this._toast(`正在解析 ${files.length} 个 MIDI 可视化数据…`, '', 1800);
    const loaded = [];
    const failed = [];
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        if (token !== this._midiLoadToken) return;
        const midi = parseMidi(buf);
        midi.title = file.name.replace(/\.[^.]+$/, '');
        midi.fileName = file.name;
        midi.mimeType = file.type || 'audio/midi';
        midi.bytes = new Uint8Array(buf);
        loaded.push(midi);
      } catch (err) {
        failed.push(`${file.name}: ${err.message || '解析失败'}`);
      }
    }
    if (token !== this._midiLoadToken) return;
    this._pruneMidiLayers();
    if (loaded.length && (this.state.midiLayers || []).length) {
      // The bundled demo MIDI is a placeholder: importing real stems replaces it
      // without asking, so the bus never shows demo tracks mixed with the user's.
      const isDemo = (layer) => /^When Rain In My Mind/i.test(layer.title || layer.fileName || '');
      const realLayers = this.state.midiLayers.filter((layer) => !isDemo(layer));
      if (!realLayers.length) {
        this.state.midiLayers = [];
        this.state.drumBoard = { tracks: [], initialized: false };
      } else {
        // Mixing stems from two different songs silently is what makes the bus
        // look "wrong"; ask only when the tempo actually differs.
        const base = realLayers.find((layer) => Number(layer.bpm) > 0);
        const oldBpm = Number(base?.bpm) || 0;
        const newBpm = Number(loaded[0].bpm) || 0;
        if (oldBpm && newBpm && Math.abs(oldBpm - newBpm) > 0.5) {
          const replace = await this._showConfirm(
            `当前工程已有 ${realLayers.length} 个 MIDI 文件（${Math.round(oldBpm)} BPM），本次导入 ${loaded.length} 个文件为 ${Math.round(newBpm)} BPM。`
            + '选择「替换现有 MIDI」只保留本次导入；选择「追加导入」会把两批轨道合并。',
            { title: '导入 MIDI', confirmText: '替换现有 MIDI', cancelText: '追加导入' }
          );
          if (token !== this._midiLoadToken) return;
          if (replace) {
            this.state.midiLayers = [];
            this.state.drumBoard = { tracks: [], initialized: false };
          }
        }
      }
    }
    for (const midi of loaded) {
      const id = uid('midi');
      this.state.midiLayers.push({ ...midi, id });
    }
    if (loaded.length) {
      this._rebuildMidiMerged();
      const mod = this._ensureMidiMaster();
      this._syncSelectionUI(mod.id);
      this.visualizer.syncOverlay();
      this._renderLibrary();
      this._syncCanvasMeta();
      this._persist();
      this._renderMidiBus();
      this._applyTimeSignature();
      if (this._ensureDrumBoard()) this._sampleDrumPattern(null, { quiet: true });
      this._renderDrumBoard();
      if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
      const bus = this.subpanelState.midiBus;
      if (openBus && bus?.hidden) {
        bus.hidden = false;
        bus.floating = true;
        this._applySubpanelState();
      }
    }
    this._setEngineStatus(loaded.length ? 'MIDI 可视化已载入' : 'MIDI 解析失败', loaded.length ? 'ready' : 'error');
    if (!this.audio.hasAudio) {
      this._toast(`${loaded.length} 个 MIDI 已载入 · 请导入音频或播放 DEMO 作为时间轴`, 'info', 5200);
    } else if (loaded.length) {
      this._toast(`${loaded.length} 个 MIDI 可视化已载入${failed.length ? ` · ${failed.length} 个失败` : ''}`, 'success', 3800);
    }
    if (failed.length) this._toast(failed[0], 'error', 5200);
  }

  _ensurePianoRoll(layer = null) {
    let mod = this.state.modules.find((m) => m.type === 'pianoRoll' && (!layer || m.options?.midiId === layer.id));
    if (mod) {
      if (mod.hidden) {
        mod.hidden = false;
        this.visualizer.syncOverlay();
      }
      if (layer && !mod.options?.midiId) mod.options = { ...(mod.options || {}), midiId: layer.id };
      return mod;
    }
    const placement = this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h);
    mod = createModule('pianoRoll', placement);
    if (layer) {
      mod.title = String(layer.title || 'MIDI').slice(0, 44);
      mod.options = { ...(mod.options || {}), midiId: layer.id };
    }
    this.state.modules.push(mod);
    this.visualizer.syncOverlay();
    this._renderLibrary();
    this._syncCanvasMeta();
    this._persist();
    return mod;
  }

  _handleLibraryClick(e) {
    const add = e.target.closest('.lib-add');
    const eye = e.target.closest('.lib-eye');
    const item = e.target.closest('.lib-item');
    if (!item) return;
    const type = item.dataset.type;
    if (add) {
      e.stopPropagation();
      this._addModule(type);
      return;
    }
    if (eye) {
      e.stopPropagation();
      this._toggleTypeVisibility(type);
      return;
    }
    this._handleLibraryRow(type);
  }

  _handleLibraryRow(type) {
    const matches = this.state.modules.filter((m) => m.type === type);
    if (!matches.length) { this._addModule(type); return; }
    const visible = matches.find((m) => !m.hidden);
    if (!visible) {
      matches.forEach((m) => { m.hidden = false; });
      this.visualizer.syncOverlay();
      this._renderLibrary();
      this._syncCanvasMeta();
    }
    const target = visible || matches[0];
    this.visualizer.select(target.id);
    this.state.settings.editing = true;
    this._setEditing(true);
  }

  _toggleTypeVisibility(type) {
    const matches = this.state.modules.filter((m) => m.type === type);
    if (!matches.length) { this._addModule(type); return; }
    const anyVisible = matches.some((m) => !m.hidden);
    matches.forEach((m) => { m.hidden = anyVisible; });
    if (this.state.selectedId && matches.some((m) => m.id === this.state.selectedId) && anyVisible) {
      this.visualizer.select(null);
    }
    this.visualizer.syncOverlay();
    this._renderLibrary();
    this._syncCanvasMeta();
    this._persist();
    this._toast(`${MODULE_DEFS[type].name} 已${anyVisible ? '隐藏' : '显示'}`);
  }

  _renderLibrary() {
    const parts = [];
    for (const type of MODULE_ORDER) {
      const def = MODULE_DEFS[type];
      const matches = this.state.modules.filter((m) => m.type === type);
      const visible = matches.some((m) => !m.hidden);
      const count = matches.length;
      const glyph = def.icon
        ? `<img class="lib-glyph-img" src="${def.icon}" alt="" />`
        : this._esc(def.glyph);
      parts.push(`
        <div class="lib-item ${count ? 'active' : ''} ${count && !visible ? 'hidden-type' : ''}" data-type="${type}" role="button" tabindex="0" aria-label="添加 ${def.name}">
          <span class="lib-glyph">${glyph}</span>
          <span class="lib-text"><strong>${def.name}</strong><small>${def.category}</small></span>
          <span class="lib-count">${count ? `×${count}` : ''}</span>
          ${count ? `<button class="lib-eye" title="${visible ? '隐藏该类模块' : '显示该类模块'}" aria-label="显隐"><svg class="icon"><use href="#${visible ? 'i-eye' : 'i-eye-off'}"/></svg></button>` : '<span class="lib-eye-spacer" aria-hidden="true"></span>'}
          <button class="lib-add" title="添加模块" aria-label="添加"><svg class="icon"><use href="#i-plus"/></svg></button>
        </div>`);
    }
    this.dom.moduleLibrary.innerHTML = parts.join('');
    this.dom.moduleCount.textContent = `${this.state.modules.length}`;
    this.dom.moduleMeta.textContent = `${this.state.modules.filter((m) => !m.hidden).length} MODULES`;
  }

  _findPlacement(w, h) {
    const margin = 24;
    const step = 32;
    const collides = (x, y) => this.state.modules.some((m) => !m.hidden &&
      !(x + w + 12 <= m.x || x >= m.x + m.w + 12 || y + h + 12 <= m.y || y >= m.y + m.h + 12));
    for (let y = margin; y <= STAGE_H - h - margin; y += step) {
      for (let x = margin; x <= STAGE_W - w - margin; x += step) {
        if (!collides(x, y)) return { x, y, w, h };
      }
    }
    const n = this.state.modules.length;
    return {
      x: clamp(80 + (n % 6) * 40, margin, STAGE_W - w - margin),
      y: clamp(80 + (n % 4) * 40, margin, STAGE_H - h - margin),
      w, h,
    };
  }

  _addModule(type, preset = null) {
    const def = MODULE_DEFS[type];
    if (!def) return null;
    const placement = preset || this._findPlacement(def.w, def.h);
    const mod = createModule(type, {
      ...placement,
      title: def.code,
    });
    if (this.state.modules.some((m) => m.type === type && m.title === def.code)) {
      mod.title = `${def.code} ${this.state.modules.filter((m) => m.type === type).length + 1}`;
    }
    if (def.defaultHidden && !preset) mod.hidden = true;
    if (type === 'drumStep') {
      mod.hidden = true;
      const detected = this._ensureDrumBoard();
      if (detected) this._sampleDrumPattern(null, { quiet: true });
      const boardState = this.subpanelState.drumBoard;
      if (boardState?.hidden) {
        boardState.hidden = false;
        boardState.floating = true;
        this._applySubpanelState();
      }
      this._renderDrumBoard();
      this._toast(detected
        ? '已从 MIDI 识别鼓轨 · 鼓组步进模块默认隐藏，用模块库眼睛图标显示'
        : '鼓组步进模块已添加（默认隐藏）· 在「鼓组步进」板块定义鼓轨', 'info', 4200);
    }
    this.state.modules.push(mod);
    this.state.selectedId = mod.id;
    this.visualizer.states.delete(mod.id);
    this.visualizer.syncOverlay();
    this._syncSelectionUI(mod.id);
    this.sfx?.play('module');
    if (!this.state.settings.editing) this._setEditing(true);
    this._renderLibrary();
    this._syncCanvasMeta();
    this._persist();
    return mod;
  }

  _selected() {
    return this.state.modules.find((m) => m.id === this.state.selectedId) || null;
  }

  _syncSelectionUI(id = this.state.selectedId) {
    this.state.selectedId = id;
    const mod = this._selected();
    const d = this.dom;
    if (!mod) {
      d.inspectorEmpty.classList.remove('hidden');
      d.inspectorModule.classList.add('hidden');
      d.selectionBadge.textContent = 'NO SELECTION';
      d.selectionBadge.title = '';
      d.selectionBadge.classList.remove('active');
      this._renderPluginInspectorSections();
      this.visualizer.updateSelectionClasses();
      return;
    }
    d.inspectorEmpty.classList.add('hidden');
    d.inspectorModule.classList.remove('hidden');
    const shortType = String(mod.type).includes(':') ? String(mod.type).split(':').pop() : String(mod.type);
    d.selectionBadge.textContent = `${shortType.toUpperCase()} SELECTED`;
    d.selectionBadge.title = mod.type;
    d.selectionBadge.classList.add('active');
    this._lastSelectionKind = 'module';
    const def = MODULE_DEFS[mod.type];
    d.selectedName.textContent = (mod.title || def.code).toUpperCase();
    d.selectedType.textContent = `${mod.type} · ${mod.w} × ${mod.h}`;
    const swatchColor = mod.color || this.state.settings.accent;
    const swatchAlpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
    const swatchRgb = hexToRgb(swatchColor);
    d.selectedSwatch.style.background = `linear-gradient(rgba(${swatchRgb.r},${swatchRgb.g},${swatchRgb.b},${swatchAlpha}), rgba(${swatchRgb.r},${swatchRgb.g},${swatchRgb.b},${swatchAlpha})), repeating-conic-gradient(#24202a 0% 25%, #141118 0% 50%) 50% / 10px 10px`;
    d.selectedSwatch.style.borderColor = swatchColor;
    d.propX.value = mod.x;
    d.propY.value = mod.y;
    d.propW.value = mod.w;
    d.propH.value = mod.h;
    d.opacity.value = Math.round((mod.opacity ?? 1) * 100);
    d.opacityOut.textContent = `${Math.round((mod.opacity ?? 1) * 100)}%`;
    d.bgOpacity.value = Math.round((mod.bgOpacity ?? 1) * 100);
    d.bgOpacityOut.textContent = `${Math.round((mod.bgOpacity ?? 1) * 100)}%`;
    d.chartOpacity.value = Math.round((mod.chartOpacity ?? 1) * 100);
    d.chartOpacityOut.textContent = `${Math.round((mod.chartOpacity ?? 1) * 100)}%`;
    d.rotation.value = Math.round(mod.rotation || 0);
    d.rotationOut.textContent = `${Math.round(mod.rotation || 0)}°`;
    d.moduleVisible.checked = !mod.hidden;
    d.useGlobalColor.checked = !mod.color;
    this._syncModuleColorFields(mod);
    this._syncModuleOptions(mod);
    d.moduleAbout.textContent = def.about;
    this._renderPluginInspectorSections();
    this.visualizer.updateSelectionClasses();
  }

  _syncGeometryFields(mod) {
    if (!mod || mod.id !== this.state.selectedId) return;
    const d = this.dom;
    d.propX.value = mod.x; d.propY.value = mod.y;
    d.propW.value = mod.w; d.propH.value = mod.h;
    d.selectedType.textContent = `${mod.type} · ${mod.w} × ${mod.h}`;
  }

  _syncModuleColorFields(mod) {
    const d = this.dom;
    const color = mod.color || this.state.settings.accent;
    const alpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
    const rgb = hexToRgb(color);
    d.moduleColorSwatch?.style.setProperty('--swatch', `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`);
    if (d.moduleColorValue) d.moduleColorValue.textContent = `${color.toUpperCase()} · ${Math.round(alpha * 100)}%`;
    if (this._pickerTargetIs('module')) this._loadPickerFromColor(color, alpha);
  }

  _moduleOptionValue(mod, option) {
    const raw = mod.options?.[option.key];
    if (raw === undefined || raw === null || raw === '') return option.default;
    return raw;
  }

  _formatStepValue(value, step) {
    const text = String(step ?? '');
    const dot = text.indexOf('.');
    const decimals = dot >= 0 ? text.length - dot - 1 : 0;
    return decimals > 0 ? Number(value).toFixed(decimals) : String(Math.round(Number(value)));
  }

  _moduleSchema(mod) {
    const schema = MODULE_OPTIONS[mod.type] || [];
    if (mod.type !== 'harmony') return schema;
    const midi = this.state.midiMerged || this.state.midi;
    const options = [['auto', '自动 · 全部轨道（排除鼓）']];
    const tracks = midi?.tracks || [];
    // Legacy projects stored a positional index; convert it once to a stable
    // layer+track key so later imports or deletions cannot re-point it.
    const legacy = /^\d{1,2}$/.test(String(mod.options?.track ?? '')) ? Number(mod.options.track) : -1;
    if (legacy >= 0) {
      const track = tracks.find((item) => item.index === legacy);
      if (track) mod.options = { ...(mod.options || {}), track: midiTrackKey(track) };
      else mod.options = { ...(mod.options || {}), track: 'auto' };
    }
    for (const track of tracks.slice(0, 64)) {
      const label = track.name || track.trackName || `Track ${track.index + 1}`;
      options.push([midiTrackKey(track), `${String(track.index + 1).padStart(2, '0')} · ${label}`]);
    }
    return schema.map((option) => option.key === 'track' ? { ...option, options } : option);
  }

  _syncModuleOptions(mod) {
    const d = this.dom;
    if (!d.moduleOptions) return;
    const schema = this._moduleSchema(mod);
    const def = MODULE_DEFS[mod.type];
    d.moduleOptionsType.textContent = (def?.code || mod.type).toUpperCase();
    d.moduleOptionsHelp.textContent = mod.type === 'pianoRoll'
      ? '所有导入 MIDI 的轨道强制合并进同一 3D 场景；列表顺序决定纵深（上远下近），近大远小、近快远慢。'
      : mod.type === 'harmony'
        ? '「自动」用全部轨道（排除鼓）合并推算；也可以指定单条轨道，调性留空时依次使用基础信息里的调性与自动推断。'
        : mod.type === 'drumStep'
          ? '鼓轨在「鼓组步进」板块里增删（上限 7 条），这里只控制步进显示。'
          : mod.type === 'flPlaylist'
            ? '色块只表示该小节有没有音符；轨道颜色沿用 MIDI 总线设置，纵向放不下时自动收缩。'
            : schema.length
              ? '这类模块的独立参数；与布局一起自动保存。'
              : '这个模块暂时没有额外参数。';
    const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
    d.moduleOptions.innerHTML = schema.map((option) => {
      const value = this._moduleOptionValue(mod, option);
      if (option.type === 'toggle') {
        return `<label class="check-row compact"><input type="checkbox" data-opt-key="${option.key}" ${value ? 'checked' : ''}/><span>${this._esc(option.label)}</span></label>`;
      }
      if (option.type === 'select') {
        const list = typeof option.options === 'function' ? (option.options(mod, this) || []) : (option.options || []);
        const opts = list.map(([val, label]) => `<option value="${this._esc(val)}" ${String(value) === String(val) ? 'selected' : ''}>${this._esc(label)}</option>`).join('');
        return `<label class="module-option-field"><span>${this._esc(option.label)}</span><select data-opt-key="${option.key}">${opts}</select></label>`;
      }
      if (option.type === 'color') {
        return `<label class="module-option-field module-option-color"><span>${this._esc(option.label)}</span><input type="color" data-opt-key="${option.key}" ${this._colorInputAttrs(value, option.default)} /></label>`;
      }
      if (option.type === 'number') {
        return `<label class="module-option-field"><span>${this._esc(option.label)}</span><input type="number" data-opt-key="${option.key}" min="${option.min ?? ''}" max="${option.max ?? ''}" step="${option.step ?? 'any'}" value="${Number(value)}" /></label>`;
      }
      if (option.type === 'text' || option.type === 'password') {
        const maxLength = clamp(Number(option.maxLength) || 80, 1, 4000);
        const type = option.type === 'password' ? 'password' : 'text';
        return `<label class="module-option-field${option.type === 'password' ? ' module-option-password' : ''}"><span>${this._esc(option.label)}</span><span class="opt-secret"><input type="${type}" data-opt-key="${option.key}" value="${this._esc(String(value ?? ''))}" maxlength="${maxLength}" placeholder="${this._esc(option.placeholder || '')}" autocomplete="off" />${option.type === 'password' ? `<button type="button" class="mini-action" data-opt-reveal="${option.key}">显示</button>` : ''}</span></label>`;
      }
      if (option.type === 'textarea') {
        const maxLength = clamp(Number(option.maxLength) || 2000, 1, 20000);
        return `<label class="module-option-field module-option-textarea"><span>${this._esc(option.label)}</span><textarea data-opt-key="${option.key}" rows="${clamp(Number(option.rows) || 3, 2, 10)}" maxlength="${maxLength}" placeholder="${this._esc(option.placeholder || '')}">${this._esc(String(value ?? ''))}</textarea></label>`;
      }
      if (option.type === 'image') {
        const dataUrl = this._pluginAssetDataUrl(pluginId, String(value ?? ''));
        return `<div class="module-option-field module-option-image"><span>${this._esc(option.label)}</span><div class="opt-image-row">${dataUrl ? `<img data-opt-preview="${option.key}" src="${dataUrl}" alt="" />` : '<span class="opt-image-empty">未选择图片</span>'}<button type="button" class="mini-action" data-opt-image-pick="${option.key}">选择图片…</button>${dataUrl ? `<button type="button" class="mini-action" data-opt-image-clear="${option.key}">清除</button>` : ''}<input type="file" accept="image/png,image/jpeg,image/webp" data-opt-image-file="${option.key}" hidden /></div></div>`;
      }
      if (option.type === 'button') {
        return `<div class="module-option-field module-option-button"><span>${this._esc(option.label)}</span><button type="button" class="mini-action" data-opt-action="${option.key}">${this._esc(option.text || option.label || '执行')}</button></div>`;
      }
      const output = option.key === 'midiOffset'
        ? `${Number(value) > 0 ? '+' : ''}${Math.round(Number(value))} ms`
        : `${this._formatStepValue(value, option.step)}${option.unit || ''}`;
      return `<div class="field-row module-option-range"><label class="field-label">${this._esc(option.label)} <output data-opt-output="${option.key}">${output}</output></label><input type="range" data-opt-key="${option.key}" min="${option.min}" max="${option.max}" step="${option.step}" value="${value}" /></div>`;
    }).join('') + (mod.type === 'pianoRoll' ? this._midiTrackOptions(mod) : '');
    if (this.subpanelState.midiBus && !this.subpanelState.midiBus.hidden) this._renderMidiBus();
  }

  _midiTrackOptions(mod) {
    const midi = (this.state.midiLayers || []).find((layer) => layer.id === mod.options?.midiId) || this.state.midi;
    const trackNames = Array.isArray(midi?.trackNames) ? midi.trackNames : [];
    const trackCount = Math.max(0, Number(midi?.trackCount) || trackNames.length);
    const tracks = Array.from({ length: trackCount }, (_, index) => ({
      name: trackNames[index] || `Track ${index + 1}`,
    }));
    if (!tracks.length) {
      return '<div class="midi-track-empty">导入 MIDI 后，可在这里设置每条轨道的颜色、深度和 M / S。</div>';
    }
    const fallback = [this.state.settings.accent || '#ff4f8b', SCHEME_COLORS[1], SCHEME_COLORS[3], SCHEME_COLORS[2], '#b9ff8a', '#ff8a6b'];
    const colors = Array.isArray(mod.options?.trackColors) ? mod.options.trackColors : [];
    const depths = Array.isArray(mod.options?.trackDepths) ? mod.options.trackDepths : [];
    const mutes = Array.isArray(mod.options?.trackMutes) ? mod.options.trackMutes : [];
    const solos = Array.isArray(mod.options?.trackSolos) ? mod.options.trackSolos : [];
    const defaultDepth = Number(this._moduleOptionValue(mod, { key: 'trackDepth', default: 275 })) || 0;
    const order = this._midiTrackOrder(midi);
    return `<div class="midi-track-options"><div class="midi-track-head"><span>轨道 / TRACKS</span><em>顺序控制纵深 · 上远下近</em></div>
      <div class="midi-track-list">${order.slice(0, 16).map((trackIndex, orderIndex) => {
        const track = tracks[trackIndex] || { name: `Track ${trackIndex + 1}` };
        const color = isHexColor(colors[trackIndex]) ? colors[trackIndex] : fallback[trackIndex % fallback.length];
        const depth = clamp(Number(depths[trackIndex] ?? defaultDepth) || 0, 0, 500);
        const name = String(track.name || `Track ${trackIndex + 1}`).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
        return `<div class="midi-track-row" data-midi-track="${trackIndex}">
          <span class="midi-track-no">${String(orderIndex + 1).padStart(2, '0')}</span>
          <span class="midi-track-name" title="${name}">${name}</span>
          <button type="button" class="midi-track-ms midi-track-move" data-midi-up="${trackIndex}" title="上移（更远）">↑</button>
          <button type="button" class="midi-track-ms midi-track-move" data-midi-down="${trackIndex}" title="下移（更近）">↓</button>
          <button type="button" class="midi-track-ms ${mutes[trackIndex] ? 'active mute' : ''}" data-midi-mute="${trackIndex}" title="静音">M</button>
          <button type="button" class="midi-track-ms ${solos[trackIndex] ? 'active solo' : ''}" data-midi-solo="${trackIndex}" title="独奏">S</button>
          <input type="color" data-midi-color="${trackIndex}" ${this._colorInputAttrs(color, '#FF4F8B', '轨道颜色')} />
          <input type="range" data-midi-depth="${trackIndex}" min="0" max="500" step="5" value="${depth}" title="轨道深度" />
          <output data-midi-depth-out="${trackIndex}">${Math.round(depth)}</output>
          <button type="button" class="midi-track-ms midi-track-delete" data-midi-delete="${trackIndex}" title="删除轨道（也可 Ctrl+Shift+左键）">×</button>
        </div>`;
      }).join('')}</div></div>`;
  }

  _midiMasterModule() {
    return this.state.modules.find((m) => m.type === 'pianoRoll' && m.options?.midiMaster)
      || this.state.modules.find((m) => m.type === 'pianoRoll')
      || null;
  }

  /**
   * 总线设置的读写入口。舞台上有 MIDI 3D 主模块时以模块参数为准，
   * 没有时退回工程级总线（state.midiBus），这样删掉卷帘模块后轨道配色、
   * M/S、深度与统一颜色都不会丢。
   */
  _midiBusOptions() {
    const mod = this._midiMasterModule();
    if (mod) {
      if (!mod.options || typeof mod.options !== 'object') mod.options = {};
      return mod.options;
    }
    if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
    return this.state.midiBus;
  }

  _midiBusId() {
    return this._midiMasterModule()?.id || 'midi-bus';
  }

  /** 写一个总线参数，同时同步到工程级总线，保证拆掉模块也不丢。 */
  _setBusOption(key, value) {
    const options = this._midiBusOptions();
    options[key] = value;
    if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
    this.state.midiBus[key] = value;
    this._persist();
    return options;
  }

  /** 把舞台主模块上的总线参数镜像到工程级总线。 */
  _mirrorBusToProject() {
    const mod = this._midiMasterModule();
    if (!mod?.options) return;
    if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
    for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder',
      'allTrackColor', 'globalTrackColor', 'midiOffset']) {
      if (mod.options[key] !== undefined) this.state.midiBus[key] = mod.options[key];
    }
  }

  /** 新建 MIDI 3D 模块时把工程级总线设置带过去。 */
  _seedMidiBusFromProject() {
    const mod = this._midiMasterModule();
    if (!mod) return;
    const bus = this.state.midiBus;
    if (!bus || typeof bus !== 'object') return;
    mod.options = { ...(mod.options || {}) };
    for (const [key, value] of Object.entries(bus)) {
      if (mod.options[key] === undefined) mod.options[key] = value;
    }
  }

  _rebuildMidiMerged() {
    this._pruneMidiLayers();
    const layers = this.state.midiLayers || [];
    const tracks = [];
    const notes = [];
    let duration = 0;
    let bpm = 0;
    let totalBeats = 0;
    for (const layer of layers) {
      const count = Math.max(0, Number(layer.trackCount) || layer.trackNames?.length || 0);
      const names = Array.isArray(layer.trackNames) ? layer.trackNames : [];
      const offsets = [];
      for (let local = 0; local < count; local++) {
        const globalIndex = tracks.length;
        offsets[local] = globalIndex;
        tracks.push({
          index: globalIndex,
          layerId: layer.id,
          localTrack: local,
          name: `${layer.title || 'MIDI'} · ${names[local] || `Track ${local + 1}`}`,
          trackName: names[local] || `Track ${local + 1}`,
        });
      }
      for (const note of layer.notes || []) {
        const globalIndex = offsets[note.track];
        if (globalIndex === undefined) continue;
        notes.push({ ...note, track: globalIndex, layerId: layer.id });
      }
      duration = Math.max(duration, Number(layer.duration) || 0);
      bpm = Math.max(bpm, Number(layer.bpm) || 0);
      totalBeats = Math.max(totalBeats, Number(layer.totalBeats) || 0);
    }
    notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    this.state.midiMerged = {
      id: 'merged',
      title: 'ALL MIDI',
      tracks,
      notes,
      trackNames: tracks.map((track) => track.name),
      trackCount: tracks.length,
      noteCount: notes.length,
      duration,
      bpm,
      totalBeats,
      timeSignature: layers.find((layer) => layer.timeSignature)?.timeSignature || { numerator: 4, denominator: 4 },
    };
    this.state.midi = this.state.midiMerged;
    for (const mod of this.state.modules || []) {
      if (mod.type === 'harmony' && mod.options?.track && mod.options.track !== 'auto'
        && resolveMidiTrackIndex(this.state.midiMerged, mod.options.track) < 0) {
        mod.options = { ...mod.options, track: 'auto' };
      }
    }
    this._applyTimeSignature();
    return this.state.midiMerged;
  }

  _pruneMidiLayers() {
    const layers = this.state.midiLayers || [];
    const kept = layers.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
    if (kept.length !== layers.length) this.state.midiLayers = kept;
    return layers.length - kept.length;
  }

  _deleteMidiLayer(layerId) {
    const layers = this.state.midiLayers || [];
    const layer = layers.find((item) => item.id === layerId);
    if (!layer) return;
    const midi = this.state.midiMerged || this._rebuildMidiMerged();
    const removed = (midi.tracks || []).filter((track) => track.layerId === layerId).map((track) => track.index);
    const busOptions = this._midiBusOptions();
    if (busOptions && removed.length) {
      // 条目 10：删掉 MIDI 卷帘不该连带清空总线配色 / 深度 / M/S ——
      // 这些是用户调出来的资产，重新导入 MIDI 后还要能复用。
      if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
      for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder']) {
        if (busOptions[key] !== undefined) this.state.midiBus[key] = busOptions[key];
      }
    }
    this.state.midiLayers = layers.filter((item) => item !== layer);
    const layerModules = this.state.modules.filter((item) => item.options?.midiId === layerId);
    if (layerModules.length) {
      this.state.modules = this.state.modules.filter((item) => !layerModules.includes(item));
      this.visualizer.states.clear();
    }
    this._rebuildMidiMerged();
    this._renderMidiBus();
    this._renderLibrary();
    this.visualizer.syncOverlay();
    this._syncCanvasMeta();
    if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
    this._persist();
    this._toast(`已移除 MIDI 文件 · ${layer.title || layer.fileName || ''}`, 'info', 2800);
  }

  async _clearMidiFiles() {
    const layers = this.state.midiLayers || [];
    if (!layers.length) return;
    const ok = await this._showConfirm(
      `清空当前工程已导入的 ${layers.length} 个 MIDI 文件？MIDI 轨道、FL 播放流、和弦与鼓组步进都会随之清空，音频与模块排版不受影响。`,
      { title: '清空 MIDI', confirmText: '清空', cancelText: '取消' }
    );
    if (!ok) return;
    this.state.midiLayers = [];
    this.state.midiMerged = null;
    this.state.midi = null;
    this.state.drumBoard = { tracks: [], initialized: false };
    this._renderMidiBus();
    this._renderDrumBoard();
    this._renderLibrary();
    this.visualizer.syncOverlay();
    this._syncCanvasMeta();
    if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
    this._persist();
    this._toast('已清空 MIDI，可重新导入', 'info', 2600);
  }

  _ensureMidiMaster() {
    const modules = this.state.modules.filter((m) => m.type === 'pianoRoll');
    let master = modules.find((m) => m.options?.midiMaster);
    const primary = master || modules[0];
    const baseOptions = { ...(primary?.options || {}) };
    if (!master) {
      master = primary || createModule('pianoRoll', this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h));
      if (!primary) this.state.modules.push(master);
    }
    master.options = { ...baseOptions, midiMaster: true, depthVersion: 2 };
    delete master.options.midiId;
    if (modules.length > 1) {
      const colors = [], depths = [], mutes = [], solos = [];
      for (const layer of this.state.midiLayers || []) {
        const source = modules.find((m) => m.options?.midiId === layer.id) || modules[0];
        const count = Math.max(0, Number(layer.trackCount) || 0);
        for (let index = 0; index < count; index++) {
          colors.push(source?.options?.trackColors?.[index] ?? null);
          const depth = source?.options?.trackDepths?.[index];
          depths.push(depth === undefined || depth === null || depth === '' ? null : Number(depth));
          mutes.push(!!source?.options?.trackMutes?.[index]);
          solos.push(!!source?.options?.trackSolos?.[index]);
        }
      }
      master.options.trackColors = colors;
      master.options.trackDepths = depths;
      master.options.trackMutes = mutes;
      master.options.trackSolos = solos;
      master.options.trackOrder = [];
    }
    master.hidden = false;
    master.title = master.title && master.title !== 'MIDI / PIANO ROLL' ? master.title : 'MIDI 3D';
    if (!this.state.modules.includes(master)) this.state.modules.push(master);
    const removed = modules.filter((m) => m !== master);
    if (removed.length) {
      this.state.modules = this.state.modules.filter((m) => !removed.includes(m));
      for (const mod of removed) this.visualizer?.states.delete(mod.id);
    }
    this.state.selectedId = master.id;
    this.visualizer?.syncOverlay();
    this._seedMidiBusFromProject();
    return master;
  }

  _midiLayerModule(layer) {
    return this.state.modules.find((m) => m.type === 'pianoRoll'
      && (m.options?.midiId === layer.id || m.id === layer.moduleId)) || null;
  }

  _midiTrackOrder(midi) {
    const options = this._midiBusOptions();
    const count = Math.max(0, Number(midi?.trackCount) || 0);
    const order = [];
    const seen = new Set();
    for (const value of (Array.isArray(options?.trackOrder) ? options.trackOrder : [])) {
      const index = Number(value);
      if (Number.isInteger(index) && index >= 0 && index < count && !seen.has(index)) {
        seen.add(index);
        order.push(index);
      }
    }
    for (let index = 0; index < count; index++) {
      if (!seen.has(index)) order.push(index);
    }
    return order;
  }

  _moveMidiTrack(midi, trackIndex, delta) {
    const order = this._midiTrackOrder(midi);
    const position = order.indexOf(trackIndex);
    const target = clamp(position + delta, 0, order.length - 1);
    if (position < 0 || target === position) return;
    order.splice(position, 1);
    order.splice(target, 0, trackIndex);
    this._setBusOption('trackOrder', order);
  }

  _deleteMidiTrack(midi, trackIndex) {
    const info = midi?.tracks?.[trackIndex];
    if (!info) return;
    const layer = (this.state.midiLayers || []).find((item) => item.id === info.layerId);
    if (!layer) return;
    const local = info.localTrack;
    layer.notes = (layer.notes || [])
      .filter((note) => note.track !== local)
      .map((note) => ({ ...note, track: note.track > local ? note.track - 1 : note.track }));
    if (Array.isArray(layer.trackNames)) layer.trackNames.splice(local, 1);
    if (Array.isArray(layer.tracks)) {
      layer.tracks = layer.tracks.filter((track) => Number(track.index) !== local);
      layer.tracks.forEach((track, index) => { track.index = index; });
    }
    layer.trackCount = Math.max(0, (layer.trackCount || 0) - 1);
    layer.noteCount = layer.notes.length;
    const emptyLayer = !layer.notes.length;
    if (emptyLayer) this.state.midiLayers = this.state.midiLayers.filter((item) => item !== layer);
    const drop = (array) => {
      if (!Array.isArray(array)) return array;
      if (trackIndex < array.length) array.splice(trackIndex, 1);
      return array;
    };
    const busOptions = this._midiBusOptions();
    if (busOptions) {
      drop(busOptions.trackColors);
      drop(busOptions.trackDepths);
      drop(busOptions.trackMutes);
      drop(busOptions.trackSolos);
      if (Array.isArray(busOptions.trackOrder)) {
        busOptions.trackOrder = busOptions.trackOrder
          .filter((value) => value !== trackIndex)
          .map((value) => value > trackIndex ? value - 1 : value);
      }
      if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
      for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder']) {
        if (busOptions[key] !== undefined) this.state.midiBus[key] = busOptions[key];
      }
    }
    this._rebuildMidiMerged();
    const selected = this._midiMasterModule();
    if (selected && this.state.selectedId === selected.id) this._syncSelectionUI(selected.id);
    this._renderMidiBus();
    this._persist();
    this._toast(`已删除 MIDI 轨道 · ${info.trackName || info.name || trackIndex + 1}${emptyLayer ? '（该 MIDI 已没有轨道，已从列表移除）' : ''}`, 'info', 2600);
  }

  _renderMidiBus() {
    if (!this.dom.midiBusList) return;
    const layers = this.state.midiLayers || [];
    const midi = this.state.midiMerged || this._rebuildMidiMerged();
    const escape = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    if (this.dom.midiBusCount) this.dom.midiBusCount.textContent = midi?.trackCount || 0;
    if (!layers.length || !midi?.trackCount) {
      this.dom.midiBusList.innerHTML = '<div class="midi-bus-empty">还没有 MIDI。一次可以选择多个 .mid / .midi 文件，所有轨道会强制合并进同一个 3D 钢琴卷帘模块。</div>';
      return;
    }
    const mod = this._midiMasterModule();
    if (mod && !mod.options?.midiMaster) mod.options = { ...(mod.options || {}), midiMaster: true };
    const busId = mod?.id || 'midi-bus';
    const options = this._midiBusOptions();
    // 舞台没有 MIDI 3D 模块时总线依然完整可用，只是顶部多一行提示与建模块入口。
    const notice = mod ? '' : (() => {
      const files = layers.map((layer, index) => {
        const names = (layer.trackNames || []).map((name) => escape(name)).join(' / ');
        return `<div class="midi-bus-file">
          <span class="midi-bus-file-no">${String(index + 1).padStart(2, '0')}</span>
          <span class="midi-bus-file-main"><strong>${escape(layer.title || layer.fileName || 'MIDI')}</strong><em>${names || '—'}</em></span>
          <span class="midi-bus-file-meta">${Number(layer.trackCount) || 0} TRACKS<br/>${(layer.notes || []).length} NOTES · ${Math.round(Number(layer.bpm) || 0)} BPM</span>
          <button type="button" class="midi-bus-file-remove" data-bus-file-remove="${escape(layer.id)}" title="移除此 MIDI 文件（只影响工程，不删除磁盘文件）">×</button>
        </div>`;
      }).join('');
      return `<div class="midi-bus-empty">舞台还没有 MIDI 3D 模块，但轨道配色与总线设置照常保留。当前工程实际载入：<strong>${layers.length} 个文件 · ${midi.trackCount} 条轨道 · ${midi.noteCount || 0} 个音符</strong>。
        <div class="midi-bus-actions"><button type="button" class="mini-action" data-bus-create>在舞台创建 MIDI 3D 模块</button><button type="button" class="mini-action" data-bus-clear>清空全部 MIDI</button></div></div>
        <div class="midi-bus-files">${files}</div>`;
    })();
    const value = (key, fallback) => options[key] === undefined || options[key] === null || options[key] === '' ? fallback : options[key];
    const palette = [this.state.settings.accent || '#ff4f8b', SCHEME_COLORS[1], SCHEME_COLORS[3], SCHEME_COLORS[2], '#b9ff8a', '#ff8a6b'];
    const fonts = [['Bahnschrift', 'Bahnschrift'], ['Segoe UI', 'Segoe UI'], ['Microsoft YaHei UI', '微软雅黑'], ['Georgia', 'Georgia'], ['Cascadia Code', 'Cascadia Code']];
    const colors = Array.isArray(options.trackColors) ? options.trackColors : [];
    const depths = Array.isArray(options.trackDepths) ? options.trackDepths : [];
    const mutes = Array.isArray(options.trackMutes) ? options.trackMutes : [];
    const solos = Array.isArray(options.trackSolos) ? options.trackSolos : [];
    const depthValue = Number(value('trackDepth', 275));
    const defaultDepth = Number.isFinite(depthValue) ? depthValue : 275;
    const checkbox = (key, label) => `<label class="check-row compact"><input type="checkbox" data-bus-layer="${busId}" data-bus-key="${key}" ${value(key, true) ? 'checked' : ''}/><span>${label}</span></label>`;
    const colorControl = (key, label) => `<label class="module-option-field module-option-color"><span>${label}</span><input type="color" data-bus-layer="${busId}" data-bus-key="${key}" ${this._colorInputAttrs(value(key, '#C7F8FF'))} /></label>`;
    const selectControl = (key, label, opts, fallback = opts[0]?.[0]) => `<label class="module-option-field"><span>${label}</span><select data-bus-layer="${busId}" data-bus-key="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(value(key, fallback)) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const rangeControl = (key, label, min, max, step, fallback, unit = '') => `<div class="field-row module-option-range"><label class="field-label">${label} <output data-bus-output="${busId}:${key}">${Math.round(Number(value(key, fallback)))}${unit}</output></label><input type="range" data-bus-layer="${busId}" data-bus-key="${key}" min="${min}" max="${max}" step="${step}" value="${value(key, fallback)}" /></div>`;
    const order = this._midiTrackOrder(midi);
    const trackRows = order.map((trackIndex, orderIndex) => {
      const track = midi.tracks[trackIndex] || { name: `Track ${trackIndex + 1}` };
      const color = isHexColor(colors[trackIndex]) ? colors[trackIndex] : palette[trackIndex % palette.length];
      const depth = clamp(Number(depths[trackIndex] ?? defaultDepth) || 0, 0, 500);
      const name = escape(track.name || `Track ${trackIndex + 1}`);
      return `<div class="midi-track-row" data-bus-track="${trackIndex}" data-bus-layer="${busId}">
        <span class="midi-track-no">${String(orderIndex + 1).padStart(2, '0')}</span>
        <span class="midi-track-name" title="${name}">${name}</span>
        <button type="button" class="midi-track-ms midi-track-move" data-bus-up="${trackIndex}" data-bus-layer="${busId}" title="上移（更远）">↑</button>
        <button type="button" class="midi-track-ms midi-track-move" data-bus-down="${trackIndex}" data-bus-layer="${busId}" title="下移（更近）">↓</button>
        <button type="button" class="midi-track-ms ${mutes[trackIndex] ? 'active mute' : ''}" data-bus-mute="${trackIndex}" data-bus-layer="${busId}" title="静音">M</button>
        <button type="button" class="midi-track-ms ${solos[trackIndex] ? 'active solo' : ''}" data-bus-solo="${trackIndex}" data-bus-layer="${busId}" title="独奏">S</button>
        <input type="color" data-bus-color="${trackIndex}" data-bus-layer="${busId}" ${this._colorInputAttrs(color, '#FF4F8B', '轨道颜色')} />
        <input type="range" data-bus-depth="${trackIndex}" data-bus-layer="${busId}" min="0" max="500" step="5" value="${depth}" title="轨道深度" />
        <output data-bus-depth-out="${busId}:${trackIndex}">${Math.round(depth)}</output>
        <button type="button" class="midi-track-ms midi-track-delete" data-bus-delete="${trackIndex}" data-bus-layer="${busId}" title="删除轨道（也可 Ctrl+Shift+左键）">×</button>
      </div>`;
    }).join('');
    const offset = Number(value('midiOffset', 0)) || 0;
    const offsetLabel = `${offset > 0 ? '+' : ''}${Math.round(offset)} ms`;
    this.dom.midiBusList.innerHTML = `${notice}<div class="midi-bus-offset">
      <span>MIDI 偏移</span>
      <input type="range" data-bus-layer="${busId}" data-bus-key="midiOffset" min="-2000" max="2000" step="10" value="${offset}" />
      <output data-bus-output="${busId}:midiOffset">${offsetLabel}</output>
    </div><details class="midi-bus-layer" data-bus-card="${busId}" open>
      <summary><span class="midi-bus-layer-name">MIDI 3D 合并层</span><em>${midi.noteCount || 0} NOTES · ${midi.trackCount} TRACKS · ${layers.length} FILES</em><button type="button" class="mini-action" data-bus-clear title="清空全部已导入的 MIDI">清空</button>${mod ? `<button type="button" class="mini-action" data-bus-select="${busId}">定位</button>` : ''}</summary>
      <div class="midi-bus-grid">
        ${selectControl('noteStyle', '音符样式', [['rect', '长方形'], ['rounded', '圆角长方形']], 'rect')}
        ${checkbox('autoSpeed', '跟随 MIDI BPM')}
        ${checkbox('syncAudioLength', '按音频长度校准')}
        ${selectControl('barsVisible', '显示小节', [['2', '2 小节'], ['4', '4 小节'], ['8', '8 小节'], ['16', '16 小节'], ['32', '32 小节']], '16')}
        ${rangeControl('midiZoom', 'MIDI 缩放', 50, 200, 5, 100, '%')}
        ${rangeControl('speed', '滚动速度', 25, 200, 5, 100, '%')}
        ${selectControl('window', '手动时间窗口', [['4', '4 秒'], ['6', '6 秒'], ['10', '10 秒'], ['16', '16 秒'], ['20', '20 秒']], '10')}
        ${rangeControl('trackDepth', '默认深度', 0, 500, 5, 275, '')}
        ${rangeControl('noteThickness', '音符厚度', 50, 200, 5, 100, '%')}
        ${rangeControl('centerY', '垂直中心', 0, 100, 5, 50, '%')}
        ${rangeControl('vibrato', 'Vibrato', 0, 100, 5, 0, '%')}
        ${checkbox('allTrackColor', '统一轨道颜色')}
        ${colorControl('globalTrackColor', '统一颜色')}
        ${checkbox('grid', '节拍网格')}${checkbox('labels', '音名标签')}
        ${checkbox('showTitle', '显示标题')}${checkbox('showChords', '显示和弦')}
        <label class="module-option-field"><span>标题文字</span><input type="text" data-bus-layer="${busId}" data-bus-key="title" value="${escape(value('title', ''))}" maxlength="80" placeholder="ALL MIDI" /></label>
        ${selectControl('titlePosition', '标题位置', [['topLeft', '左上'], ['topCenter', '顶部居中'], ['topRight', '右上']], 'topLeft')}
        ${colorControl('titleColor', '标题颜色')}${colorControl('chordColor', '和弦颜色')}
        ${rangeControl('titleSize', '标题字号', 12, 64, 1, 40, 'px')}
        ${selectControl('titleFont', '标题字体', fonts, 'Bahnschrift')}
        ${selectControl('titleAnimation', '标题动画', [['none', '无'], ['slide', '滑入'], ['fade', '淡入']], 'slide')}
      </div>
      <div class="midi-bus-tracks">${trackRows}</div>
    </details>`;
  }

  _busMidiModule(layerId) {
    return this.state.modules.find((m) => m.type === 'pianoRoll'
      && (m.id === layerId || m.options?.midiMaster)) || this._midiMasterModule();
  }

  _bindMidiBus() {
    const list = this.dom.midiBusList;
    if (!list) return;
    list.addEventListener('input', (e) => {
      const options = this._midiBusOptions();
      if (!options) return;
      const busId = this._midiBusId();
      const colorIndex = e.target.closest('[data-bus-color]');
      if (colorIndex) {
        const index = Number(colorIndex.dataset.busColor);
        const colors = Array.isArray(options.trackColors) ? options.trackColors.slice() : [];
        colors[index] = colorIndex.dataset.color8 || colorIndex.value;
        this._setBusOption('trackColors', colors);
        return;
      }
      const depthIndex = e.target.closest('[data-bus-depth]');
      if (depthIndex) {
        const index = Number(depthIndex.dataset.busDepth);
        const depths = Array.isArray(options.trackDepths) ? options.trackDepths.slice() : [];
        depths[index] = Number(depthIndex.value);
        this._setBusOption('trackDepths', depths);
        const output = list.querySelector(`[data-bus-depth-out="${busId}:${index}"]`);
        if (output) output.textContent = `${Math.round(depths[index])}`;
        return;
      }
      const key = e.target.closest('[data-bus-key]')?.dataset.busKey;
      if (!key) return;
      let value;
      if (e.target.type === 'checkbox') value = !!e.target.checked;
      else if (e.target.type === 'range') value = Number(e.target.value);
      else if (e.target.type === 'color') value = normalizeHexInput(e.target.dataset.color8 || e.target.value, '#C7F8FF');
      else value = e.target.value;
      this._setBusOption(key, value);
      if (e.target.type === 'range') {
        const output = list.querySelector(`[data-bus-output="${busId}:${key}"]`);
        if (output) {
          if (key === 'midiOffset') output.textContent = `${value > 0 ? '+' : ''}${Math.round(value)} ms`;
          else output.textContent = `${Math.round(value)}${key === 'titleSize' ? 'px' : key === 'speed' || key === 'trackDepth' ? '%' : ''}`;
        }
      }
    });
    list.addEventListener('click', (e) => {
      if (e.target.closest('[data-bus-create]')) {
        const master = this._ensureMidiMaster();
        this._seedMidiBusFromProject();
        this._renderMidiBus();
        this._renderLibrary();
        this._syncSelectionUI(master.id);
        this._persist();
        this._toast('MIDI 3D 模块已创建，可继续管理轨道', 'success', 2600);
        return;
      }
      if (e.target.closest('[data-bus-clear]')) {
        this._clearMidiFiles();
        return;
      }
      const removeFile = e.target.closest('[data-bus-file-remove]');
      if (removeFile) {
        this._deleteMidiLayer(removeFile.dataset.busFileRemove);
        return;
      }
      const deleteTrack = e.target.closest('[data-bus-delete]');
      if (deleteTrack) {
        this._deleteMidiTrack(this.state.midiMerged, Number(deleteTrack.dataset.busDelete));
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.target.closest('input, button, select')) {
        const row = e.target.closest('[data-bus-track]');
        if (row) {
          this._deleteMidiTrack(this.state.midiMerged, Number(row.dataset.busTrack));
          return;
        }
      }
      const select = e.target.closest('[data-bus-select]');
      if (select) {
        const mod = this._busMidiModule(select.dataset.busSelect);
        if (mod) this._syncSelectionUI(mod.id);
        return;
      }
      const addModule = e.target.closest('[data-bus-add-module]');
      if (addModule) {
        const layer = (this.state.midiLayers || []).find((item) => item.id === addModule.dataset.busAddModule);
        if (!layer) return;
        const placement = this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h);
        const mod = createModule('pianoRoll', placement);
        mod.title = String(layer.title || 'MIDI').slice(0, 44);
        mod.options = { ...(mod.options || {}), midiId: layer.id };
        this.state.modules.push(mod);
        layer.moduleId = mod.id;
        this.visualizer.syncOverlay();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        this._renderMidiBus();
        this._syncSelectionUI(mod.id);
        return;
      }
      const up = e.target.closest('[data-bus-up]');
      if (up) {
        this._moveMidiTrack(this.state.midiMerged, Number(up.dataset.busUp), -1);
        this._renderMidiBus();
        return;
      }
      const down = e.target.closest('[data-bus-down]');
      if (down) {
        this._moveMidiTrack(this.state.midiMerged, Number(down.dataset.busDown), 1);
        this._renderMidiBus();
        return;
      }
      const mute = e.target.closest('[data-bus-mute]');
      if (mute) {
        const options = this._midiBusOptions();
        const index = Number(mute.dataset.busMute);
        const mutes = Array.isArray(options.trackMutes) ? options.trackMutes.slice() : [];
        mutes[index] = !mutes[index];
        this._setBusOption('trackMutes', mutes);
        mute.classList.toggle('active', mutes[index]);
        mute.classList.toggle('mute', mutes[index]);
        return;
      }
      const solo = e.target.closest('[data-bus-solo]');
      if (solo) {
        const options = this._midiBusOptions();
        const index = Number(solo.dataset.busSolo);
        const solos = Array.isArray(options.trackSolos) ? options.trackSolos.slice() : [];
        solos[index] = !solos[index];
        this._setBusOption('trackSolos', solos);
        solo.classList.toggle('active', solos[index]);
        solo.classList.toggle('solo', solos[index]);
      }
    });
  }

  // ── Drum step board ───────────────────────────────────────────────────────

  _sanitizeDrumTracks(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list.slice(0, DRUM_TRACK_LIMIT)) {
      if (!raw || typeof raw !== 'object') continue;
      const pitches = Array.isArray(raw.pitches)
        ? [...new Set(raw.pitches.map((value) => Math.round(Number(value)))
          .filter((value) => Number.isInteger(value) && value >= 0 && value <= 127))].slice(0, 16)
        : [];
      const channelRaw = Number(raw.channel);
      const channel = raw.channel === null || raw.channel === undefined || raw.channel === ''
        || !Number.isInteger(channelRaw) || channelRaw < 0 || channelRaw > 15 ? null : channelRaw;
      const pattern = Array.isArray(raw.pattern)
        ? raw.pattern.slice(0, 64).map((value) => clamp(Number(value) || 0, 0, 1))
        : [];
      out.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : uid('drum'),
        name: String(raw.name || `DRUM ${out.length + 1}`).slice(0, 24),
        color: isHexColor(raw.color) ? normalizeHexInput(raw.color, '#FF4F8B') : GM_DRUMS[out.length % GM_DRUMS.length].color,
        pitches,
        channel,
        pattern,
      });
    }
    return out;
  }

  _ensureDrumBoard() {
    if (!this.state.drumBoard) this.state.drumBoard = { tracks: [], initialized: false };
    const board = this.state.drumBoard;
    if (board.initialized) return false;
    if (board.tracks.length) {
      board.initialized = true;
      return false;
    }
    const suggested = suggestDrumTracks(this.state.midiMerged || this.state.midi, DRUM_TRACK_LIMIT);
    if (!suggested.length) return false;
    const steps = this._drumSteps();
    board.initialized = true;
    board.tracks = suggested.map((track) => ({ id: uid('drum'), channel: null, pattern: emptyPattern(steps), ...track }));
    return true;
  }

  _drumSteps() {
    return stepCountFor(resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi));
  }

  _drumTempo() {
    const manual = Number(this.state.info?.bpm);
    if (Number.isFinite(manual) && manual > 0) return manual;
    return this.audio?.manualBpm || this.audio?.track?.bpm || this.state.midiMerged?.bpm || 120;
  }

  /** Fill board rows from the MIDI bar under the playhead (sequencer "record"). */
  _sampleDrumPattern(indexes = null, { quiet = false } = {}) {
    const board = this.state.drumBoard;
    if (!board?.tracks.length) return 0;
    const midi = this.state.midiMerged || this.state.midi;
    const sig = resolveTimeSignature(this.state.info, midi);
    const steps = stepCountFor(sig);
    const time = Number(this.audio?.getTime?.()) || 0;
    const source = board.tracks.map((track) => ({ pitches: track.pitches, channel: track.channel }));
    const { rows } = drumStepRows(source, midi, { time, bpm: this._drumTempo(), sig });
    let hits = 0;
    rows.forEach((row, index) => {
      if (indexes && !indexes.includes(index)) return;
      const track = board.tracks[index];
      if (!track) return;
      track.pattern = row.values.map((value) => (value > 0 ? value : 0));
      hits += track.pattern.filter((value) => value > 0).length;
    });
    this._renderDrumBoard();
    this._persist();
    if (!quiet) {
      this._toast(hits ? `已按当前小节填充 ${hits} 个步进` : '当前小节没有可采样的鼓点', hits ? 'success' : 'info', 2600);
    }
    return hits;
  }

  _applyTimeSignature() {
    const sig = resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi);
    this.audio?.setTimeSignature(sig);
    const d = this.dom || {};
    if (d.infoTimeSig) {
      d.infoTimeSig.placeholder = sig.source === 'midi' ? `${formatTimeSignature(sig)} · MIDI` : '4/4';
      d.infoTimeSig.classList.toggle('invalid', !!this.state.info.timeSignature && !parseTimeSignature(this.state.info.timeSignature));
    }
    if (d.infoKey) {
      d.infoKey.classList.toggle('invalid', !!this.state.info.key && !parseKey(this.state.info.key));
    }
    return sig;
  }

  _renderDrumBoard() {
    const list = this.dom.drumBoardList;
    if (!list) return;
    const tracks = this.state.drumBoard?.tracks || [];
    const sig = resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi);
    const steps = stepCountFor(sig);
    const beats = Math.max(1, Number(sig.beats) || 4);
    if (this.dom.drumBoardCount) this.dom.drumBoardCount.textContent = `${tracks.length} / ${DRUM_TRACK_LIMIT}`;
    if (this.dom.drumBoardAddBtn) this.dom.drumBoardAddBtn.disabled = tracks.length >= DRUM_TRACK_LIMIT;
    if (!tracks.length) {
      list.innerHTML = '<div class="midi-bus-empty">还没有鼓轨。点「＋ 添加鼓轨」或用「从 MIDI 识别」抓取打击乐通道（Channel 10），然后在网格上点击 / 拖动编排步进。上限 7 条。</div>';
      return;
    }
    const escape = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const beatHeader = Array.from({ length: beats }, (_, beat) => `<span class="drum-board-beat">${beat + 1}</span>`).join('');
    const rows = tracks.map((track, index) => {
      const color = isHexColor(track.color) ? track.color : '#FF4F8B';
      const pattern = Array.isArray(track.pattern) ? track.pattern : [];
      const cells = Array.from({ length: steps }, (_, step) => {
        const value = clamp(Number(pattern[step]) || 0, 0, 1);
        const style = value > 0
          ? `background:${withAlpha(color, 0.35 + value * 0.6)};border-color:${withAlpha(color, 0.75)}`
          : '';
        return `<button type="button" class="drum-step${value > 0 ? ' on' : ''}${step % STEPS_PER_BEAT === 0 ? ' beat' : ''}" data-drum-step="${index}" data-step-index="${step}" style="${style}" title="第 ${step + 1} 步"></button>`;
      }).join('');
      const pitches = (track.pitches || []).join(', ');
      return `<div class="drum-board-row" data-drum-row="${index}">
        <div class="drum-board-meta">
          <input type="color" data-drum-color="${index}" ${this._colorInputAttrs(color, '#FF4F8B', '鼓轨颜色')} />
          <input type="text" class="drum-board-name" data-drum-name="${index}" value="${escape(track.name)}" maxlength="24" title="鼓轨名称（采样音高：${escape(pitches) || '跟随通道'}）" />
        </div>
        <div class="drum-board-steps" style="--steps:${steps}">${cells}</div>
        <span class="drum-board-end">
          <button type="button" class="drum-board-act" data-drum-sample="${index}" title="采样本轨当前小节">⟳</button>
          <button type="button" class="drum-board-act drum-board-del" data-drum-delete="${index}" title="删除鼓轨">×</button>
        </span>
      </div>`;
    }).join('');
    list.innerHTML = `<div class="drum-board">
      <div class="drum-board-head">
        <span class="drum-board-corner">TRACK</span>
        <div class="drum-board-steps drum-board-ruler" style="--steps:${steps}">${beatHeader}</div>
        <span class="drum-board-end"></span>
      </div>
      ${rows}
    </div>`;
  }

  _bindDrumBoard() {
    const d = this.dom;
    const list = d.drumBoardList;
    if (!list) return;
    let paint = null;
    const paintCell = (cell) => {
      if (!paint) return false;
      const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
      const step = Number(cell.dataset.stepIndex);
      if (!track || !Number.isInteger(step)) return false;
      if (!Array.isArray(track.pattern)) track.pattern = emptyPattern(this._drumSteps());
      if ((Number(track.pattern[step]) || 0) === paint.value) return false;
      track.pattern[step] = paint.value;
      const color = isHexColor(track.color) ? track.color : '#FF4F8B';
      cell.classList.toggle('on', paint.value > 0);
      cell.style.background = paint.value > 0 ? withAlpha(color, 0.95) : '';
      cell.style.borderColor = paint.value > 0 ? withAlpha(color, 0.75) : '';
      paint.dirty = true;
      return true;
    };
    const endPaint = () => {
      if (!paint) return;
      const dirty = paint.dirty;
      paint = null;
      if (dirty) this._persist();
    };
    list.addEventListener('pointerdown', (e) => {
      const cell = e.target.closest('[data-drum-step]');
      if (!cell || e.button !== 0) return;
      e.preventDefault();
      const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
      if (!track) return;
      if (!Array.isArray(track.pattern)) track.pattern = emptyPattern(this._drumSteps());
      const step = Number(cell.dataset.stepIndex);
      paint = { value: (Number(track.pattern[step]) || 0) > 0 ? 0 : 1, dirty: false };
      paintCell(cell);
      try { list.setPointerCapture(e.pointerId); } catch { /* optional */ }
    });
    list.addEventListener('pointermove', (e) => {
      if (!paint) return;
      const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-drum-step]');
      if (cell) paintCell(cell);
    });
    list.addEventListener('pointerup', endPaint);
    list.addEventListener('pointercancel', endPaint);
    window.addEventListener('pointerup', endPaint);
    list.addEventListener('contextmenu', (e) => {
      const cell = e.target.closest('[data-drum-step]');
      if (!cell) return;
      e.preventDefault();
      const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
      const step = Number(cell.dataset.stepIndex);
      if (!track || !Array.isArray(track.pattern)) return;
      track.pattern[step] = 0;
      cell.classList.remove('on');
      cell.style.background = '';
      cell.style.borderColor = '';
      this._persist();
    });
    list.addEventListener('input', (e) => {
      const tracks = this.state.drumBoard.tracks;
      const nameEl = e.target.closest('[data-drum-name]');
      if (nameEl) {
        const track = tracks[Number(nameEl.dataset.drumName)];
        if (track) track.name = nameEl.value.slice(0, 24);
        this._persist();
        return;
      }
      const colorEl = e.target.closest('[data-drum-color]');
      if (colorEl) {
        const track = tracks[Number(colorEl.dataset.drumColor)];
        if (track) {
          track.color = colorEl.dataset.color8 || colorEl.value;
          this._renderDrumBoard();
        }
        this._persist();
      }
    });
    list.addEventListener('click', (e) => {
      const sample = e.target.closest('[data-drum-sample]');
      if (sample) {
        this._sampleDrumPattern([Number(sample.dataset.drumSample)]);
        return;
      }
      const del = e.target.closest('[data-drum-delete]');
      if (!del) return;
      const index = Number(del.dataset.drumDelete);
      const [removed] = this.state.drumBoard.tracks.splice(index, 1);
      this._renderDrumBoard();
      this._persist();
      if (removed) this._toast(`已删除鼓轨 · ${removed.name}`, 'info', 2200);
    });
    d.drumBoardAddBtn?.addEventListener('click', () => {
      const tracks = this.state.drumBoard.tracks;
      if (tracks.length >= DRUM_TRACK_LIMIT) {
        this._toast(`鼓轨上限为 ${DRUM_TRACK_LIMIT} 条`, 'error');
        return;
      }
      const preset = GM_DRUMS[tracks.length % GM_DRUMS.length];
      tracks.push({
        id: uid('drum'), name: preset.name, color: preset.color,
        pitches: preset.pitches.slice(0, 2), channel: null, pattern: emptyPattern(this._drumSteps()),
      });
      this.state.drumBoard.initialized = true;
      this._renderDrumBoard();
      this._persist();
      this.sfx?.play('module');
    });
    d.drumBoardAutoBtn?.addEventListener('click', () => {
      const midi = this.state.midiMerged || this.state.midi;
      const suggested = suggestDrumTracks(midi, DRUM_TRACK_LIMIT);
      if (!suggested.length) {
        this._toast('MIDI 中没有打击乐通道（Channel 10）的音符', 'error');
        return;
      }
      const steps = this._drumSteps();
      this.state.drumBoard.tracks = suggested.map((track) => ({ id: uid('drum'), channel: null, pattern: emptyPattern(steps), ...track }));
      this.state.drumBoard.initialized = true;
      this._sampleDrumPattern(null, { quiet: true });
      this._toast(`已识别 ${suggested.length} 条鼓轨，并按当前小节填入步进`, 'success', 3200);
    });
    d.drumBoardSampleBtn?.addEventListener('click', () => this._sampleDrumPattern());
    d.drumBoardClearBtn?.addEventListener('click', () => {
      if (!this.state.drumBoard.tracks.length) return;
      this.state.drumBoard.tracks = [];
      this.state.drumBoard.initialized = true;
      this._renderDrumBoard();
      this._persist();
    });
  }

  _deleteSelected() {
    const mod = this._selected();
    if (!mod) return;
    const index = this.state.modules.indexOf(mod);
    this.state.modules = this.state.modules.filter((m) => m.id !== mod.id);
    this.visualizer.states.delete(mod.id);
    this.state.selectedId = null;
    this.visualizer.syncOverlay();
    this._syncSelectionUI(null);
    this._renderLibrary();
    this._syncCanvasMeta();
    this._persist();
    this._renderMidiBus();
    this._toast(`已移除 ${MODULE_DEFS[mod.type].name}`);
    void index;
  }

  _duplicateSelected() {
    const mod = this._selected();
    if (!mod) return;
    const dupPos = clampModulePosition(mod, mod.x + 28, mod.y + 28);
    const copy = {
      ...mod,
      id: uid(mod.type),
      x: dupPos.x,
      y: dupPos.y,
      title: `${mod.title || MODULE_DEFS[mod.type].code} · COPY`,
    };
    this.state.modules.push(copy);
    this.state.selectedId = copy.id;
    this.visualizer.syncOverlay();
    this._syncSelectionUI(copy.id);
    this._renderLibrary();
    this._syncCanvasMeta();
    this._persist();
  }

  _layerSelected(direction) {
    const mod = this._selected();
    if (!mod) return;
    const from = this.state.modules.indexOf(mod);
    if (from < 0) return;
    const list = this.state.modules;
    list.splice(from, 1);
    const to = clamp(from + direction, 0, list.length);
    list.splice(to, 0, mod);
    this.visualizer.syncOverlay();
    this._persist();
  }

  _centerSelected(axis) {
    const mod = this._selected();
    if (!mod) return;
    if (axis === 'h') mod.x = Math.round((STAGE_W - mod.w) / 2);
    else mod.y = Math.round((STAGE_H - mod.h) / 2);
    this.visualizer.syncOverlay();
    this._syncGeometryFields(mod);
    this._persist();
  }

  _alignSelectedLeft() {
    const mod = this._selected();
    if (!mod) return;
    mod.x = 24;
    this.visualizer.syncOverlay();
    this._syncGeometryFields(mod);
    this._persist();
  }

  _applyPreset(name, silent = false) {
    const preset = LAYOUT_PRESETS[name];
    if (!preset) return;
    this.state.modules = preset.make();
    this.state.preset = name;
    this.state.selectedId = null;
    this.visualizer.states.clear();
    this.visualizer.select(null);
    this.visualizer.syncOverlay();
    this.visualizer._resize();
    this._renderLibrary();
    this._syncCanvasMeta();
    this._syncSelectionUI(null);
    $$('#settingsModal .preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === name);
    });
    this._persist();
    if (this._standaloneSettings) {
      try {
        const payload = { version: 1, settings: this.state.settings, keybinds: this.keybinds, layoutPreset: name };
        safeStore(SETTINGS_SYNC_KEY, JSON.stringify(payload));
        if (this._isNative) {
          window.chrome.webview.postMessage({
            action: 'settings-updated',
            settings: this.state.settings,
            keybinds: this.keybinds,
            layoutPreset: name,
          });
        }
      } catch { /* settings bridge is optional */ }
    }
    if (!silent) this._toast(`布局已切换 · ${preset.label}`);
  }

  _syncRangeTrackColor(bgHex = null) {
    const style = getComputedStyle(document.body);
    const raw = style.backgroundColor || '';
    const match = raw.match(/rgba?\(([^)]+)\)/i);
    let rgb = /^#[0-9a-fA-F]{6}$/.test(bgHex || '') ? [1, 3, 5].map((i) => parseInt(bgHex.slice(i, i + 2), 16)) : null;
    if (!rgb && match) {
      const parts = match[1].split(',').map((part) => Number(part.trim()));
      if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) rgb = parts.slice(0, 3);
    }
    let light = true;
    if (rgb) {
      const [r, g, b] = rgb;
      const luminanceValue = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      light = luminanceValue > 0.55;
    } else {
      light = document.body.dataset.uiShape === 'paper' || document.body.dataset.uiMode === 'light';
    }
    const root = document.documentElement;
    root.style.setProperty('--range-track', light ? 'rgba(24,18,40,.22)' : 'rgba(255,255,255,.16)');
    root.style.setProperty('--range-track-hover', light ? 'rgba(24,18,40,.30)' : 'rgba(255,255,255,.24)');
  }

  _applyUiMode(mode, { silent = false, noPersist = false } = {}) {
    const value = ['auto', 'dark', 'light'].includes(mode) ? mode : 'auto';
    this.state.settings.uiMode = value;
    // 实际生效的明暗由四色亮度决定，auto 时交给 _applyThemePalette
    this._syncRangeTrackColor();
    $$('#settingsModal [data-ui-mode-btn]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.uiModeBtn === value);
    });
    if (!noPersist) this._persist();
    if (!silent) {
      const label = value === 'dark' ? '深色模式' : value === 'light' ? '浅色模式' : '跟随主题';
      this._toast(`界面模式已切换 · ${label}`, 'info', 1300);
    }
  }

  _applyUiFont(font, { silent = false, noPersist = false } = {}) {
    const value = ['default', 'Bahnschrift', 'Segoe UI', 'Microsoft YaHei UI', 'Georgia', 'Arial', 'Times New Roman', 'Cascadia Code', 'Consolas'].includes(font)
      ? font : 'default';
    this.state.settings.uiFont = value;
    const root = document.documentElement;
    if (value === 'default') {
      root.style.removeProperty('--ui-font');
      document.body.classList.remove('ui-font-custom');
    } else {
      const stacks = {
        'Bahnschrift': '"Bahnschrift", "Microsoft YaHei UI", sans-serif',
        'Segoe UI': '"Segoe UI", "Microsoft YaHei UI", sans-serif',
        'Microsoft YaHei UI': '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
        'Georgia': 'Georgia, "Microsoft YaHei UI", serif',
        'Arial': 'Arial, "Microsoft YaHei UI", sans-serif',
        'Times New Roman': '"Times New Roman", "Microsoft YaHei UI", serif',
        'Cascadia Code': '"Cascadia Code", Consolas, monospace',
        'Consolas': 'Consolas, "Cascadia Code", monospace',
      };
      root.style.setProperty('--ui-font', stacks[value] || stacks.Bahnschrift);
      document.body.classList.add('ui-font-custom');
    }
    if (this.dom.uiFont) this.dom.uiFont.value = value;
    if (!noPersist) this._persist();
    if (!silent) this._toast(value === 'default' ? '已恢复默认字体' : `界面字体已切换 · ${value}`, 'info', 1800);
  }

  _applyUiTheme(theme, { silent = false, noPersist = false } = {}) {
    // 界面风格只负责「形状」，配色完全由四色方案决定
    const raw = String(theme || '');
    const value = ['catbot', 'aura', 'paper'].includes(raw) ? 'paper' : 'default';
    this.state.settings.uiTheme = value;
    document.body.dataset.uiShape = value;
    // 旧主题类（neon / vidi / catbot）的配色规则不再参与，避免盖掉四色
    document.body.dataset.uiTheme = 'base';
    this._syncRangeTrackColor();
    $$('#settingsModal .theme-card[data-ui-shape]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.uiShape === value);
    });
    if (!noPersist) this._persist();
    if (!silent) this._toast(`界面风格已切换 · ${value === 'paper' ? 'Paper' : 'Default'}`);
  }

  _applyUserPalette() {
    const s = this.state.settings;
    const bg = isHexColor(s.bgColor) ? s.bgColor : '#1a0b22';
    const accent = isHexColor(s.accent) ? s.accent : '#ff4f8b';
    const root = document.documentElement;
    const set = (name, value) => root.style.setProperty(name, value);
    set('--paper-bg', mixHex(bg, '#ffffff', 0.91));
    set('--paper-bg-2', mixHex(bg, '#ffffff', 0.86));
    set('--paper-head', mixHex(bg, '#ffffff', 0.83));
    set('--paper-panel', mixHex(bg, '#ffffff', 0.95));
    set('--paper-card', mixHex(bg, '#ffffff', 0.975));
    set('--paper-line', mixHex(bg, '#ffffff', 0.66));
    set('--paper-line-strong', mixHex(bg, '#ffffff', 0.5));
    set('--paper-accent-soft', mixHex(accent, '#ffffff', 0.8));
    set('--paper-accent-line', mixHex(accent, '#ffffff', 0.45));
    set('--paper-accent-contrast', luminance(mixHex(accent, '#ffffff', 0.45)) > 0.55 ? '#1d1630' : '#fff8fd');
    set('--ui-dark-bg', mixHex(bg, '#05030a', 0.74));
    set('--ui-dark-bg-2', mixHex(bg, '#08050d', 0.68));
    set('--ui-dark-head', mixHex(bg, '#0c0812', 0.64));
    set('--ui-dark-panel', mixHex(bg, '#0d0913', 0.62));
    set('--ui-dark-line', mixHex(bg, '#8d7a94', 0.24));
  }

  _resolveThemeColors(settings = this.state.settings) {
    return resolveThemeColors(settings);
  }

  _applyThemePalette({ silent = false, noPersist = false } = {}) {
    const colors = this._resolveThemeColors();
    const s = this.state.settings;
    s.themeChart = s.themeChartFollow === 'custom' ? colors.chart : s.themeChart;
    s.accent = colors.chart;
    this._applyAccent(colors.chart, s.accentAlpha, { silent: true, noPersist: true });
    // 自动明暗：由「窗口色」的亮度决定，浅底自动走浅色模式，深底走深色模式。
    // 手动在 界面 → 明暗模式 里指定 dark / light 时以手动为准。
    // WCAG 相对亮度：必须先把 sRGB 通道线性化，不能直接用加权平均
    const relLum = (hex) => {
      const { r, g, b } = hexToRgb(hex);
      const lin = (v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const ratioTo = (a, b) => {
      const la = relLum(a);
      const lb = relLum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    // 明暗与可读性以「底色」为准
    const bgLum = relLum(colors.bg);
    const autoMode = bgLum > 0.5 ? 'light' : 'dark';
    const mode = s.uiMode === 'light' || s.uiMode === 'dark' ? s.uiMode : autoMode;
    document.body.dataset.uiMode = mode;
    // 用户选的字符色对底色不足时换黑/白
    let textColor = colors.text;
    if (ratioTo(textColor, colors.bg) < 4.5) {
      textColor = bgLum > 0.5 ? '#141018' : '#f7eef3';
    }
    // 底色与面板色明暗相反时，把页面底色向面板靠拢到可读为止
    let bgColor = colors.bg;
    let guard = 0;
    while (ratioTo(textColor, bgColor) < 4.5 && guard < 20) {
      bgColor = mixHex(bgColor, colors.window, 0.12);
      guard += 1;
    }
    const root = document.documentElement;
    const set = (name, value) => root.style.setProperty(name, value);
    set('--bg', bgColor);
    set('--bg-2', mixHex(bgColor, colors.window, 0.25));
    set('--panel', colors.window);
    set('--panel-2', mixHex(colors.window, colors.bg, 0.18));
    set('--panel-3', mixHex(colors.window, colors.bg, 0.32));
    set('--text', textColor);
    // 二三级文字设最小对比度：暗底上小字不会糊成一片
    const contrastRatio = (a, b) => ratioTo(a, b);
    const readable = (base, bg, target, start) => {
      let mix = start;
      let color = mixHex(base, bg, mix);
      while (mix > 0.02 && contrastRatio(color, bg) < target) {
        mix -= 0.06;
        color = mixHex(base, bg, mix);
      }
      return color;
    };
    set('--muted', readable(textColor, colors.bg, 5.0, 0.46));
    set('--dim', readable(textColor, colors.bg, 3.4, 0.68));
    const textRgb = hexToRgb(textColor);
    set('--line', mode === 'light'
      ? `rgba(0, 0, 0, 0.14)`
      : `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.12)`);
    if (this.dom.themeBg) this._setColorInputValue(this.dom.themeBg, colors.bg);
    if (this.dom.themeWindow) this._setColorInputValue(this.dom.themeWindow, colors.window);
    if (this.dom.themeText) this._setColorInputValue(this.dom.themeText, colors.text);
    if (this.dom.themeChart) this._setColorInputValue(this.dom.themeChart, s.themeChart);
    if (this.dom.themeChartFollow) this.dom.themeChartFollow.value = s.themeChartFollow;
    this._syncRangeTrackColor(colors.bg);
    this.visualizer?.applyBackgroundSettings();
    this._emitPluginEvent('theme', {
      accent: s.accent,
      palette: { bg: colors.bg, window: colors.window, text: colors.text, chart: colors.chart },
    });
    if (!noPersist) this._persist();
    if (!silent) this._toast('界面四色已更新', 'info', 1600);
  }

  _setThemeColor(key, value) {
    if (!isHexColor(value)) return;
    if (key === 'themeChart') this.state.settings.themeChartFollow = 'custom';
    this.state.settings[key] = normalizeHexInput(value, this.state.settings[key]);
    this._applyThemePalette({ silent: true });
  }

  _setColorInputValue(input, color) {
    if (!input) return;
    const value = normalizeHexInput(color, '#FF4F8B');
    input.value = value.slice(0, 7);
    input.dataset.color8 = value;
    const alpha = hexAlpha(value);
    input.title = `${value.slice(0, 7).toUpperCase()} · ${Math.round(alpha * 100)}%`;
  }

  _applyAccent(hex, alpha = this.state.settings.accentAlpha ?? 1, { silent = false, noPersist = false } = {}) {
    const value = normalizeHexInput(hex);
    const a = clamp(Number(alpha), 0, 1) * hexAlpha(value);
    this.state.settings.accent = value;
    this.state.settings.accentAlpha = Number.isFinite(a) ? a : 1;
    // The palette derives accent from themeChart on every launch, so a user
    // pick must also become the custom chart color or it resets on restart.
    if (!silent && !noPersist) {
      this.state.settings.themeChartFollow = 'custom';
      this.state.settings.themeChart = value;
      if (this.dom.themeChartFollow) this.dom.themeChartFollow.value = 'custom';
      if (this.dom.themeChart) this._setColorInputValue(this.dom.themeChart, value);
    }
    const rgb = hexToRgb(value);
    const rgbaValue = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${this.state.settings.accentAlpha})`;
    const root = document.documentElement;
    root.style.setProperty('--accent', rgbaValue);
    root.style.setProperty('--accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    root.style.setProperty('--accent-solid', value);
    root.style.setProperty('--accent-contrast', luminance(value) > 0.4 ? '#160a12' : '#fff7fa');
    this._applyUserPalette();
    if (this.dom.footerAccentHex) {
      this.dom.footerAccentHex.textContent = `${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`;
    }
    if (this.dom.footerAccentDot) {
      this.dom.footerAccentDot.style.background = rgbaValue;
    }
    if (this.dom.accentSwatch) {
      this.dom.accentSwatch.style.setProperty('--swatch', rgbaValue);
    }
    if (this.dom.accentValue) {
      this.dom.accentValue.textContent = `${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`;
    }
    this.visualizer.applyBackgroundSettings();
    this._refreshBgPreview(true);
    if (this._selected()) this._syncSelectionUI();
    if (!noPersist) this._persist();
    if (!silent) {
      this._toast(`主题色已更新 · ${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`);
    }
  }

  _syncAccentInputs() {
    const value = this.state.settings.accent;
    const alpha = this.state.settings.accentAlpha ?? 1;
    const rgb = hexToRgb(value);
    const rgbaValue = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    if (this.dom.accentSwatch) this.dom.accentSwatch.style.setProperty('--swatch', rgbaValue);
    if (this.dom.accentValue) this.dom.accentValue.textContent = `${value.toUpperCase()} · ${Math.round(alpha * 100)}%`;
    if (this.dom.footerAccentHex) this.dom.footerAccentHex.textContent = `${value.toUpperCase()} · ${Math.round(alpha * 100)}%`;
    if (this.dom.footerAccentDot) this.dom.footerAccentDot.style.background = rgbaValue;
  }

  _setUiScale(value, { silent = false, noPersist = false } = {}) {
    const scale = clamp(Math.round(Number(value) || 100), 70, 150);
    this.state.settings.uiScale = scale;
    const root = document.getElementById('ui-root');
    if (root) {
      root.style.width = `${10000 / scale}%`;
      root.style.height = `${10000 / scale}%`;
      root.style.transform = `scale(${scale / 100})`;
    }
    // vw/vh 不受 transform 影响：弹窗等按视口计算的尺寸要除以缩放系数，否则会被裁掉
    document.documentElement.style.setProperty('--ui-inv', String(100 / scale));
    if (this.dom.uiScale) this.dom.uiScale.value = String(scale);
    if (this.dom.uiScaleOut) this.dom.uiScaleOut.textContent = `${scale}%`;
    if (this.dom.footerUiScale) this.dom.footerUiScale.textContent = `${scale}%`;
    if (this.dom.settingsZoom) this.dom.settingsZoom.textContent = `UI ${scale}%`;
    this._applyResponsiveUI();
    setTimeout(() => {
      this.visualizer?._resize();
      this._syncSubpanelResizers?.();
    }, 30);
    if (!noPersist) this._persist();
    if (!silent) this._toast(`界面缩放 · ${scale}%`);
  }

  _applyResponsiveUI() {
    const root = document.getElementById('ui-root');
    if (!root) return;
    const scale = (this.state.settings.uiScale || 100) / 100;
    const effectiveWidth = window.innerWidth / scale;
    const effectiveHeight = window.innerHeight / scale;
    root.classList.toggle('ui-compact', effectiveWidth < 1280);
    root.classList.toggle('ui-tight', effectiveWidth < 1120);
    root.classList.toggle('ui-ultra', effectiveWidth < 960);
    root.classList.toggle('ui-short', effectiveHeight < 720);
    root.dataset.effectiveWidth = String(Math.round(effectiveWidth));
  }

  _pickerTargetIs(target) {
    return this._colorTarget === target;
  }

  _openColorPicker(target, options = {}) {
    const mod = this._selected();
    if (target === 'module' && !mod) return;
    let color = this.state.settings.accent;
    let alpha = this.state.settings.accentAlpha ?? 1;
    if (options.color) {
      color = options.color;
      alpha = options.alpha ?? hexAlpha(color);
    } else if (target === 'module') {
      color = mod.color || this.state.settings.accent;
      alpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
    } else if (target === 'background') {
      color = this.state.settings.bgColor;
      alpha = this.state.settings.bgColorAlpha ?? 1;
    }
    this._colorTarget = target;
    this._colorApply = typeof options.apply === 'function' ? options.apply : null;
    this._loadPickerFromColor(color, alpha);
    this._openModal('color');
    this._renderColorField();
    this._syncColorPickerUI();
  }

  _loadPickerFromColor(hex, alpha = 1) {
    const value = normalizeHexInput(hex);
    const rgb = hexToRgb(value);
    const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    this._picker = {
      h: hsv.h,
      s: hsv.s,
      v: hsv.v,
      a: clamp(Number(alpha), 0, 1),
      hex: value,
    };
  }

  _pickerRgb() {
    return hsvToRgb(this._picker.h, this._picker.s, this._picker.v);
  }

  _syncColorPickerUI() {
    const d = this.dom;
    if (!d.colorField) return;
    const rgb = this._pickerRgb();
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    this._picker.hex = hex;
    const a = this._picker.a;
    const rgbaValue = `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
    d.hueSlider.value = String(Math.round(this._picker.h));
    d.hueOut.textContent = `${Math.round(this._picker.h)}°`;
    d.alphaSlider.value = String(Math.round(a * 100));
    d.alphaOut.textContent = `${Math.round(a * 100)}%`;
    d.alphaSlider.style.background = `linear-gradient(90deg, rgba(${rgb.r},${rgb.g},${rgb.b},0), ${hex})`;
    d.colorR.value = rgb.r;
    d.colorG.value = rgb.g;
    d.colorB.value = rgb.b;
    d.colorA.value = Math.round(a * 100);
    d.colorHexLabel.textContent = hex;
    d.colorRgbaLabel.textContent = rgbaValue;
    d.colorPreview.style.setProperty('--swatch', rgbaValue);
    d.colorFieldCursor.style.left = `${this._picker.s * 100}%`;
    d.colorFieldCursor.style.top = `${(1 - this._picker.v) * 100}%`;
  }

  _renderColorField() {
    const canvas = this.dom.colorField;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const pure = hsvToRgb(this._picker.h, 1, 1);
    ctx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`;
    ctx.fillRect(0, 0, w, h);
    const white = ctx.createLinearGradient(0, 0, w, 0);
    white.addColorStop(0, 'rgba(255,255,255,1)');
    white.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = white;
    ctx.fillRect(0, 0, w, h);
    const black = ctx.createLinearGradient(0, 0, 0, h);
    black.addColorStop(0, 'rgba(0,0,0,0)');
    black.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = black;
    ctx.fillRect(0, 0, w, h);
  }

  _bindColorPickerUI() {
    const d = this.dom;
    const setFromField = (e) => {
      const rect = d.colorFieldWrap.getBoundingClientRect();
      this._picker.s = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      this._picker.v = 1 - clamp((e.clientY - rect.top) / rect.height, 0, 1);
      this._syncColorPickerUI();
    };
    let dragging = false;
    d.colorFieldWrap.addEventListener('pointerdown', (e) => {
      dragging = true;
      d.colorFieldWrap.setPointerCapture?.(e.pointerId);
      setFromField(e);
      e.preventDefault();
    });
    d.colorFieldWrap.addEventListener('pointermove', (e) => {
      if (dragging) setFromField(e);
    });
    const stop = (e) => {
      dragging = false;
      try { d.colorFieldWrap.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    };
    d.colorFieldWrap.addEventListener('pointerup', stop);
    d.colorFieldWrap.addEventListener('pointercancel', stop);
    d.hueSlider.addEventListener('input', () => {
      this._picker.h = Number(d.hueSlider.value);
      this._renderColorField();
      this._syncColorPickerUI();
    });
    d.alphaSlider.addEventListener('input', () => {
      this._picker.a = clamp(Number(d.alphaSlider.value) / 100, 0, 1);
      this._syncColorPickerUI();
    });
    const readRgb = () => {
      this._picker.h = this._picker.h;
      const rgb = {
        r: clampByte(d.colorR.value),
        g: clampByte(d.colorG.value),
        b: clampByte(d.colorB.value),
      };
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      this._picker.s = hsv.s;
      this._picker.v = hsv.v;
      this._picker.h = hsv.h;
      this._renderColorField();
      this._syncColorPickerUI();
    };
    for (const input of [d.colorR, d.colorG, d.colorB]) input.addEventListener('change', readRgb);
    d.colorA.addEventListener('change', () => {
      this._picker.a = clamp(Number(d.colorA.value) / 100, 0, 1);
      this._syncColorPickerUI();
    });
    d.colorApplyBtn.addEventListener('click', () => {
      const rgb = this._pickerRgb();
      const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
      const alpha = clamp(this._picker.a, 0, 1);
      const apply = this._colorApply;
      this._colorApply = null;
      if (apply) {
        apply(hex, alpha);
      } else if (this._colorTarget === 'accent') {
        this._applyAccent(hex, alpha);
      } else if (this._colorTarget === 'module') {
        const mod = this._selected();
        if (mod) {
          mod.color = hex;
          mod.colorAlpha = alpha;
          this._syncSelectionUI();
          this._persist();
        }
      } else if (this._colorTarget === 'background') {
        this.state.settings.bgColor = hex;
        this.state.settings.bgColorAlpha = alpha;
        this.state.settings.bgMode = 'color';
        this._applyUserPalette();
        this._syncBgModeUI();
        this._syncBgColorUI();
        this.visualizer.applyBackgroundSettings();
        this._refreshBgPreview(true);
        this._persist();
      }
      this._closeModal('color');
    });
  }

  _bindAlphaColorInputs() {
    const pick = (target) => {
      if (!target?.closest) return null;
      const direct = target.closest('input[type="color"]');
      if (direct) return direct;
      const label = target.closest('label');
      return label?.querySelector('input[type="color"]') || null;
    };
    document.addEventListener('click', (e) => {
      const input = pick(e.target);
      if (!input || this.state.exporting) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    document.addEventListener('pointerdown', (e) => {
      const input = pick(e.target);
      if (!input || this.state.exporting) return;
      e.preventDefault();
      e.stopPropagation();
      const current = input.dataset.color8 || input.value || '#FF4F8B';
      this._openColorPicker('custom', {
        color: current,
        alpha: hexAlpha(current),
        apply: (hex, alpha) => {
          const value = withAlpha(hex, alpha);
          this._setColorInputValue(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
    }, true);
  }

  _colorInputAttrs(value, fallback = '#FF4F8B', label = '') {
    const full = isHexColor(value) ? normalizeHexInput(value, fallback) : normalizeHexInput(fallback, '#FF4F8B');
    const alpha = hexAlpha(full);
    const alphaText = `${full.slice(0, 7)} · ${Math.round(alpha * 100)}%`;
    const title = label ? `${label} · ${alphaText}` : alphaText;
    return `value="${full.slice(0, 7)}" data-color8="${full}" title="${title}"`;
  }

  _bindModuleMenuUI() {
    const menu = this.dom.moduleMenu;
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-menu-action]');
      if (!btn) return;
      this._runModuleMenuAction(btn.dataset.menuAction);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this._moduleMenuId) return;
      if (!e.target.closest('#moduleMenu')) this._closeModuleMenu();
    }, true);
    window.addEventListener('blur', () => this._closeModuleMenu());
    window.addEventListener('scroll', () => this._closeModuleMenu(), true);
  }

  _openModuleMenu(id, x, y) {
    if (!this.state.modules.some((m) => m.id === id)) return;
    this._moduleMenuId = id;
    const menu = this.dom.moduleMenu;
    menu.classList.remove('hidden');
    const scale = (this.state.settings.uiScale || 100) / 100;
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const left = clamp(x / scale, 8, window.innerWidth / scale - menuWidth - 8);
    const top = clamp(y / scale, 8, window.innerHeight / scale - menuHeight - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    this._refreshKeybindLabels?.();
  }

  _closeModuleMenu() {
    this._moduleMenuId = null;
    this.dom.moduleMenu?.classList.add('hidden');
  }

  _runModuleMenuAction(action) {
    const mod = this.state.modules.find((m) => m.id === this._moduleMenuId);
    this._closeModuleMenu();
    if (!mod) return;
    this.state.selectedId = mod.id;
    this.visualizer.select(mod.id);
    switch (action) {
      case 'duplicate': this._duplicateSelected(); break;
      case 'hide':
        mod.hidden = true;
        this.state.selectedId = null;
        this.visualizer.syncOverlay();
        this._syncSelectionUI(null);
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        break;
      case 'solo':
        this.state.modules.forEach((m) => { m.hidden = m.id !== mod.id; });
        this.visualizer.syncOverlay();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        break;
      case 'show_all':
        this.state.modules.forEach((m) => { m.hidden = false; });
        this.visualizer.syncOverlay();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        break;
      case 'center_h': this._centerSelected('h'); break;
      case 'center_v': this._centerSelected('v'); break;
      case 'reset_size': {
        const def = MODULE_DEFS[mod.type];
        mod.w = Math.min(MAX_MODULE_W, def.w);
        mod.h = Math.min(MAX_MODULE_H, def.h);
        const rp = clampModulePosition({ ...mod, w: mod.w, h: mod.h }, mod.x, mod.y);
        mod.x = Math.round(rp.x);
        mod.y = Math.round(rp.y);
        this.visualizer.syncOverlay();
        this._syncGeometryFields(mod);
        this._persist();
        break;
      }
      case 'layer_up': this._layerSelected(1); break;
      case 'layer_down': this._layerSelected(-1); break;
      case 'delete': this._deleteSelected(); break;
      default: break;
    }
  }

  _broadcastHardwareStats(fps) {
    if (this._standaloneSettings) return;
    const canvas = this.visualizer?.canvas;
    const width = canvas?.width || 0;
    const height = canvas?.height || 0;
    const heap = performance.memory?.usedJSHeapSize || 0;
    const heapLimit = performance.memory?.jsHeapSizeLimit || 0;
    const target = Math.max(10, Number(this.state.settings.previewFps) || 60);
    const cpu = clamp((Number(this.visualizer?.frameMs) || 0) / (1000 / target) * 100, 0, 100);
    const gpu = clamp((width * height * Math.max(1, fps)) / (1280 * 720 * 60) * 100, 0, 100);
    const vram = (width * height * 4 * 2.2) / 1048576;
    const vramLimit = 4096;
    safeStore(HW_STATS_KEY, JSON.stringify({
      fps, frame: Number(this.visualizer?.frameMs) || 0, heap, heapLimit,
      ram: heapLimit ? heap / heapLimit * 100 : 0,
      cpu, gpu, vram, vramPercent: vram / vramLimit * 100,
      width, height, at: Date.now(),
    }));
  }

  _hardwareStats() {
    if (this._standaloneSettings) {
      try { return JSON.parse(safeRead(HW_STATS_KEY) || 'null'); } catch { return null; }
    }
    return null;
  }

  _hardwareProfile() {
    const cores = Math.max(1, Number(navigator.hardwareConcurrency) || 4);
    const memory = Math.max(1, Number(navigator.deviceMemory) || 8);
    let gpu = 'Unknown GPU';
    try {
      const gl = this.visualizer?.background?.gl;
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl.getParameter(gl.RENDERER) || 'WebGL');
      }
    } catch { /* optional */ }
    return { cores, memory, gpu: String(gpu).replace(/^ANGLE \(/, '').replace(/\)$/, '').slice(0, 60) };
  }

  _applyHardwareAuto({ persist = false } = {}) {
    const profile = this._hardwareProfile();
    const auto = this.state.settings.hardwareAuto !== false;
    if (auto) {
      let fft = 2048;
      if (profile.cores >= 12 && profile.memory >= 16) fft = 8192;
      else if (profile.cores >= 8 && profile.memory >= 8) fft = 4096;
      const cpuBudget = clamp(Number(this.state.settings.cpuBudget) || 100, 25, 100);
      if (cpuBudget <= 40) fft = Math.min(fft, 2048);
      else if (cpuBudget <= 60) fft = Math.min(fft, 4096);
      this.state.settings.fftSize = fft;
      this.state.settings.computeArchitecture = 'deferred';
      this.state.settings.renderArchitecture = profile.cores <= 6 ? 'performance' : 'adaptive';
      this.audio.setFftSize(fft);
      this.visualizer?._applyPreviewResolution?.();
    }
    if (this.dom.hardwareInfo) {
      const remote = this._hardwareStats();
      const size = remote ? { width: remote.width, height: remote.height } : this.visualizer?.canvas;
      this.dom.hardwareInfo.textContent = `CPU ${profile.cores} 线程 · RAM ${profile.memory} GB · ${profile.gpu}${size ? ` · ${size.width}×${size.height}` : ''}${auto ? ' · 自动分配' : ' · 手动配置'}`;
    }
    this._syncQualityInputs();
    if (persist) this._persist();
    return auto;
  }

  _syncQualityInputs() {
    const s = this.state.settings;
    if (this.dom.fftSize) this.dom.fftSize.value = String(s.fftSize ?? 8192);
    if (this.dom.computeArchitecture) this.dom.computeArchitecture.value = s.computeArchitecture || 'deferred';
    if (this.dom.renderArchitecture) this.dom.renderArchitecture.value = s.renderArchitecture || 'adaptive';
  }

  _startHardwareMonitor() {
    if (this._hwTimer) return;
    this._hwData = { fps: [], frame: [], heap: [], res: [], cpu: [], gpu: [], vram: [] };
    const tick = () => {
      const visualizer = this.visualizer;
      const canvas = visualizer?.canvas;
      const remote = this._hardwareStats();
      const fps = Math.max(0, Number(remote?.fps ?? visualizer?.fps) || 0);
      const frame = Math.max(0, Number(remote?.frame ?? visualizer?.frameMs) || 0);
      const memory = remote?.heap ? remote.heap / 1048576 : (performance.memory?.usedJSHeapSize ? performance.memory.usedJSHeapSize / 1048576 : null);
      const width = Number(remote?.width ?? canvas?.width) || 0;
      const height = Number(remote?.height ?? canvas?.height) || 0;
      const targetFps = Math.max(10, Number(this.state.settings.previewFps) || 60);
      const cpu = remote ? clamp(Number(remote.cpu) || 0, 0, 100) : clamp(frame / (1000 / targetFps) * 100, 0, 100);
      const gpu = remote ? clamp(Number(remote.gpu) || 0, 0, 100) : clamp((width * height * Math.max(1, fps)) / (1280 * 720 * 60) * 100, 0, 100);
      const vram = Number(remote?.vram) || (width * height * 4 * 2.2) / 1048576;
      this._hwData.fps.push(fps);
      this._hwData.frame.push(frame);
      this._hwData.heap.push(memory == null ? 0 : memory);
      this._hwData.res.push(width);
      this._hwData.cpu.push(cpu);
      this._hwData.gpu.push(gpu);
      this._hwData.vram.push(vram);
      for (const key of Object.keys(this._hwData)) {
        if (this._hwData[key].length > 80) this._hwData[key].shift();
      }
      if (this.dom.hwFpsValue) this.dom.hwFpsValue.textContent = `${Math.round(fps)}`;
      if (this.dom.hwFrameValue) this.dom.hwFrameValue.textContent = `${frame.toFixed(1)} ms`;
      if (this.dom.hwHeapValue) this.dom.hwHeapValue.textContent = memory == null ? '—' : `${memory.toFixed(0)} MB`;
      if (this.dom.hwCpuValue) this.dom.hwCpuValue.textContent = `${Math.round(cpu)}%`;
      if (this.dom.hwGpuValue) this.dom.hwGpuValue.textContent = `${Math.round(gpu)}%`;
      if (this.dom.hwVramValue) this.dom.hwVramValue.textContent = `${Math.round(vram)} MB`;
      if (this.dom.hwResValue) this.dom.hwResValue.textContent = width ? `${width} × ${height}` : '—';
      this._drawHwChart(this.dom.hwFpsChart, this._hwData.fps, 0, Math.max(60, fps * 1.2 || 60), '#68e8ff');
      this._drawHwChart(this.dom.hwFrameChart, this._hwData.frame, 0, Math.max(20, frame * 1.5 || 20), '#ffc46b');
      this._drawHwChart(this.dom.hwCpuChart, this._hwData.cpu, 0, 100, '#ff7dba');
      this._drawHwChart(this.dom.hwGpuChart, this._hwData.gpu, 0, 100, '#a98bff');
      this._drawHwChart(this.dom.hwHeapChart, this._hwData.heap, 0, Math.max(64, ...this._hwData.heap) * 1.15, '#b9ff8a');
      this._drawHwChart(this.dom.hwVramChart, this._hwData.vram, 0, Math.max(64, ...this._hwData.vram) * 1.15, '#ffc46b');
      this._drawHwChart(this.dom.hwResChart, this._hwData.res, 0, 1920, '#68e8ff');
    };
    tick();
    this._hwTimer = setInterval(tick, 250);
  }

  _stopHardwareMonitor() {
    if (this._hwTimer) clearInterval(this._hwTimer);
    this._hwTimer = 0;
  }

  _drawHwChart(canvas, data, min, max, color) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.055)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = Math.round((h / 3) * i) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    if (!data?.length) return;
    const span = Math.max(1, max - min);
    ctx.beginPath();
    data.forEach((value, index) => {
      const x = (index / Math.max(1, data.length - 1)) * w;
      const y = h - clamp((value - min) / span, 0, 1) * (h - 3) - 1;
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    ctx.fillStyle = color.startsWith('#') ? `${color}22` : 'rgba(255,255,255,.08)';
    ctx.fill();
  }

  _optimizeHardware() {
    const s = this.state.settings;
    s.hardwareAuto = false;
    if (this.dom.hardwareAuto) this.dom.hardwareAuto.checked = false;
    s.computeArchitecture = 'deferred';
    s.renderArchitecture = 'performance';
    const tiers = [1024, 2048, 4096, 8192, 16384];
    const index = tiers.indexOf(Number(s.fftSize));
    s.fftSize = tiers[Math.max(0, index - 1)];
    this.audio.setFftSize(s.fftSize);
    this.visualizer.states.clear();
    if (this.visualizer.background) {
      this.visualizer.background.imageCache = null;
      this.visualizer.background.imageCacheKey = '';
    }
    this.visualizer._applyPreviewResolution();
    this._hwData = { fps: [], frame: [], heap: [], res: [], cpu: [], gpu: [], vram: [] };
    try { window.gc?.(); } catch { /* optional */ }
    this._syncSettingsUI();
    this._persist();
    this._toast('已降低解算精度并释放模块 / 背景缓存', 'success', 3200);
  }

  async _resetHardwareSettings() {
    const confirmed = await this._showConfirm('恢复默认硬件设置？当前 FFT、资源配额与背景模式会重置。', {
      title: '恢复硬件默认', confirmText: '恢复', cancelText: '取消',
    });
    if (!confirmed) return;
    const s = this.state.settings;
    s.hardwareAuto = true;
    s.fftSize = 8192;
    s.sensitivity = 100;
    s.smoothing = 78;
    s.rendererMode = 'gpu';
    s.computeArchitecture = 'deferred';
    s.renderArchitecture = 'adaptive';
    s.cpuBudget = 100;
    s.gpuBudget = 100;
    s.memBudget = 80;
    s.vramBudget = 80;
    this.audio.setFftSize(8192);
    this.audio.setSensitivity(100);
    this.audio.setSmoothing(78);
    this._applyHardwareAuto({ persist: false });
    this._syncSettingsUI();
    this.visualizer.applyBackgroundSettings();
    this.visualizer._applyPreviewResolution();
    this._persist();
    this._toast('硬件设置已恢复默认', 'success', 2600);
  }

  _syncSettingsUI() {
    const s = this.state.settings;
    const d = this.dom;
    this.dom.stageOverlay.classList.toggle('editing-off', !s.editing);
    d.snapBtn.classList.toggle('active', s.snap);
    d.editBtn.classList.toggle('active', s.editing);
    d.loopBtn.classList.toggle('active', s.loop);
    d.loopBtn.style.color = s.loop ? 'var(--accent)' : '';
    d.volume.value = s.volume;
    d.glow.value = s.glow;
    d.glowOut.textContent = `${s.glow}%`;

    d.bgDim.value = s.bgDim;
    d.dimOut.textContent = `${s.bgDim}%`;
    d.bgBlur.value = s.bgBlur;
    d.blurOut.textContent = `${s.bgBlur}px`;
    d.bgContain.checked = s.bgContain;
    d.bgEnergy.value = s.bgEnergy;
    d.bgEnergyOut.textContent = `${s.bgEnergy}%`;
    d.sensitivity.value = s.sensitivity;
    d.sensitivityOut.textContent = `${s.sensitivity}%`;
    d.smoothing.value = s.smoothing;
    d.smoothingOut.textContent = `${s.smoothing}%`;
    if (d.hardwareAuto) d.hardwareAuto.checked = s.hardwareAuto !== false;
    if (d.computeArchitecture) d.computeArchitecture.value = s.computeArchitecture || 'deferred';
    if (d.renderArchitecture) d.renderArchitecture.value = s.renderArchitecture || 'adaptive';
    for (const [key, input, output] of [
      ['cpuBudget', d.cpuBudget, d.cpuBudgetOut],
      ['gpuBudget', d.gpuBudget, d.gpuBudgetOut],
      ['memBudget', d.memBudget, d.memBudgetOut],
      ['vramBudget', d.vramBudget, d.vramBudgetOut],
    ]) {
      if (input) input.value = String(s[key] ?? (key === 'cpuBudget' || key === 'gpuBudget' ? 100 : 80));
      if (output) output.textContent = `${s[key] ?? (key === 'cpuBudget' || key === 'gpuBudget' ? 100 : 80)}%`;
    }
    if (d.fftSize) d.fftSize.value = String(s.fftSize ?? 8192);
    d.watermarkToggle.checked = s.watermark;
    d.scanlineToggle.checked = s.scanlines;
    if (d.sfxToggle) d.sfxToggle.checked = s.sfx !== false;
    if (d.sfxVolume) d.sfxVolume.value = String(s.sfxVolume ?? 55);
    if (d.sfxVolumeOut) d.sfxVolumeOut.textContent = `${s.sfxVolume ?? 55}%`;
    if (d.chromaShakeToggle) d.chromaShakeToggle.checked = s.chromaShake === true;
    if (d.chromaShakeAmount) d.chromaShakeAmount.value = String(s.chromaShakeAmount ?? 40);
    if (d.chromaShakeAmountOut) d.chromaShakeAmountOut.textContent = String(s.chromaShakeAmount ?? 40);
    if (d.chromaShakeDirection) d.chromaShakeDirection.value = String(s.chromaShakeDirection ?? 0);
    if (d.chromaShakeDirectionOut) d.chromaShakeDirectionOut.textContent = `${s.chromaShakeDirection ?? 0}°`;
    if (d.chromaShakeThreshold) d.chromaShakeThreshold.value = String(s.chromaShakeThreshold ?? 22);
    if (d.chromaShakeThresholdOut) d.chromaShakeThresholdOut.textContent = `${s.chromaShakeThreshold ?? 22}%`;
    if (d.chromaShakeSpread) d.chromaShakeSpread.value = String(s.chromaShakeSpread ?? 0);
    if (d.chromaShakeSpreadOut) d.chromaShakeSpreadOut.textContent = (s.chromaShakeSpread ?? 0) + '°';
    if (d.chromaShakeSplit) d.chromaShakeSplit.value = ['rg', 'rb', 'gb'].includes(String(s.chromaShakeSplit)) ? String(s.chromaShakeSplit) : 'rg';
    for (const key of ['chromaShakeJitterOn', 'chromaShakeTearOn', 'chromaShakeNoiseOn', 'chromaShakeScanOn', 'chromaShakeBorderOn']) {
      if (d[key]) d[key].checked = s[key] !== false;
    }
    d.autoSave.checked = s.autoSave;
    if (d.autoSaveIntervalInput) d.autoSaveIntervalInput.value = String(s.autoSaveInterval ?? 360);
    if (d.restoreAutosaveToggle) d.restoreAutosaveToggle.checked = s.restoreAutosave === true;
    d.uiScale.value = s.uiScale;
    d.uiScaleOut.textContent = `${s.uiScale}%`;
    d.bgMotion.value = s.bgMotion;
    d.bgMotionDirection.value = s.bgMotionDirection;
    d.bgMotionAmount.value = s.bgMotionAmount;
    d.bgMotionAmountOut.textContent = `${s.bgMotionAmount}%`;
    d.bgMotionSpeed.value = s.bgMotionSpeed;
    d.bgMotionSpeedOut.textContent = `${s.bgMotionSpeed}%`;
    if (d.previewFps) d.previewFps.value = String(s.previewFps ?? 60);
    if (d.previewVsync) d.previewVsync.checked = s.previewVsync !== false;
    if (d.profilerToggle) d.profilerToggle.checked = s.profiler === true;
    d.exportFadeIn.value = s.exportFadeIn;
    d.exportFadeInOut.textContent = `${Number(s.exportFadeIn).toFixed(1)}s`;
    d.exportFadeOut.value = s.exportFadeOut;
    d.exportFadeOutOut.textContent = `${Number(s.exportFadeOut).toFixed(1)}s`;
    d.exportPulse.value = s.exportPulse;
    d.exportPulseOut.textContent = `${s.exportPulse}%`;
    this._applyUiTheme(s.uiTheme, { silent: true, noPersist: true });
    this._applyUiMode(s.uiMode, { silent: true, noPersist: true });
    this._applyUiFont(s.uiFont, { silent: true, noPersist: true });
    this._syncBgModeUI();
    this._syncRendererUI();
    this._syncWatermark();
    this._syncCanvasMeta();
    this.audio.setSensitivity(s.sensitivity);
    this.audio.setSmoothing(s.smoothing);
    this.audio.setLoop(s.loop);
    d.footerEngine.textContent = s.rendererMode === 'gpu' ? 'WEBGL + CANVAS2D' : 'CANVAS2D / CPU';
    this._syncAccentInputs();
    this._syncBgColorUI();
    this._refreshKeybindLabels?.();
    $$('#settingsModal .preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === this.state.preset);
    });
    this.dom.exportPresetLabel.textContent = this._exportPresetLabel();
    if (this.dom.savePathInput) this.dom.savePathInput.value = s.savePath || '';
    if (this.dom.exportPathInput) this.dom.exportPathInput.value = s.exportPath || '';
    this._applyTimelineOpen(s.timelineOpen !== false, { silent: true });
    this._syncUpdateUI();
  }

  _syncBgColorUI() {
    const s = this.state.settings;
    this._applyUserPalette();
    const rgb = hexToRgb(s.bgColor || s.accent);
    const alpha = s.bgColorAlpha ?? 1;
    if (this.dom.bgColorSwatch) {
      this.dom.bgColorSwatch.style.setProperty('--swatch', `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`);
    }
    if (this.dom.bgColorValue) {
      this.dom.bgColorValue.textContent = `${(s.bgColor || s.accent).toUpperCase()} · ${Math.round(alpha * 100)}%`;
    }
  }

  _syncBgModeUI() {
    const s = this.state.settings;
    for (const btn of this.dom.bgMode.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.mode === s.bgMode);
    }
    this.dom.bgImageControls.classList.toggle('hidden', s.bgMode !== 'image');
    this.dom.bgColorControls.classList.toggle('hidden', s.bgMode !== 'color');
    this.dom.bgPreviewLabel.textContent = s.bgMode === 'image'
      ? 'IMAGE BACKGROUND'
      : s.bgMode === 'color'
        ? 'SOLID COLOR'
        : (s.rendererMode === 'gpu' ? 'GPU SHADER · PLASMA' : 'CPU PLASMA FALLBACK');
  }

  _syncRendererUI() {
    const s = this.state.settings;
    for (const btn of this.dom.rendererMode.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.renderer === s.rendererMode);
    }
  }

  _setBgMode(mode) {
    this.state.settings.bgMode = mode;
    this.visualizer?.applyBackgroundSettings();
    this._syncBgModeUI();
    this._refreshBgPreview(true);
    this._persist();
  }

  async _loadBackgroundFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      this._toast('请选择图片文件', 'error');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (this.bgImageUrl) URL.revokeObjectURL(this.bgImageUrl);
      this.bgImageUrl = url;
      this.bgImage = img;
      this.visualizer.setBackgroundImage(img, { name: file.name });
      this.state.settings.bgMode = 'image';
      this.visualizer.applyBackgroundSettings();
      this._syncBgModeUI();
      this._refreshBgPreview(true);
      this._persist();
      this._storeBackgroundImage(img);
      this._storeBackgroundThumbnail(img);
      if (this._standaloneSettings && this._isNative) {
        try {
          const max = 2560;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const scale = Math.min(1, max / Math.max(iw, ih));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(2, Math.round(iw * scale));
          canvas.height = Math.max(2, Math.round(ih * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
          window.chrome.webview.postMessage({ action: 'background-image', dataUrl, name: file.name });
        } catch (err) {
          console.warn('[NEON//SCOPE] Background bridge failed:', err);
        }
      }
      this._toast(`背景图片已载入 · ${file.name}`, 'success');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      this._toast('无法读取该图片', 'error');
    };
    img.src = url;
  }

  _removeBackground() {
    if (this.bgImageUrl) URL.revokeObjectURL(this.bgImageUrl);
    this.bgImageUrl = null;
    this.bgImage = null;
    this.visualizer.setBackgroundImage(null);
    this.state.settings.bgMode = 'plasma';
    this.visualizer.applyBackgroundSettings();
    this._syncBgModeUI();
    this._refreshBgPreview(true);
    this._persist();
    try {
      localStorage.removeItem(BG_PREVIEW_KEY);
      localStorage.removeItem(BG_IMAGE_KEY);
    } catch { /* noop */ }
    this._toast('已移除背景图片');
  }

  _refreshBgPreview(force = false) {
    if (!force && (this.dom.settingsModal.classList.contains('hidden') || this._settingsTab !== 'background')) return;
    const canvas = this.dom.bgPreviewCanvas;
    if (!canvas || !canvas.clientWidth) return;
    try {
      this.visualizer.applyBackgroundSettings();
      const t = this._frame?.time || performance.now() / 1000;
      this.visualizer.background.drawPreview(
        canvas,
        canvas.clientWidth,
        canvas.clientHeight,
        performance.now() / 1000,
        this._frame?.energy || 0,
        this._frame?.beatPulse || 0,
      );
      void t;
    } catch (e) { /* preview is optional */ }
  }

  _openExport() {
    if (!this.audio.hasAudio) {
      this._toast('请先载入音频再导出视频', 'error');
      return;
    }
    if (this.state.exporting) return;
    this.dom.exportSetup.classList.remove('hidden');
    this.dom.exportProgress.classList.add('hidden');
    this.dom.startExportBtn.classList.remove('hidden');
    void this._checkHealth();
    this._syncExportUI();
    this._openModal('export');
  }

  _exportPresetLabel() {
    const q = EXPORT_QUALITIES[this.exportSettings.quality] || EXPORT_QUALITIES[1080];
    return `${q.label} · ${this.exportSettings.fps}FPS`;
  }

  _containerCodecs(format) {
    return EXPORT_CONTAINER_CODECS[format] || EXPORT_CONTAINER_CODECS.mp4;
  }

  _containerAudio(format) {
    return EXPORT_CONTAINER_AUDIO[format] || EXPORT_CONTAINER_AUDIO.mp4;
  }

  _defaultCodec(format) {
    return format === 'webm' ? 'vp9' : 'h264';
  }

  _codecAvailable(codec) {
    if ((this.state.ffmpegCodecs || []).includes(codec)) return true;
    if (codec === 'h264') return !!pickMime('mp4');
    if (codec === 'vp9' || codec === 'vp8') return !!pickMime('webm', codec);
    return false;
  }

  _directExportAvailable(es = this.exportSettings) {
    return es.crf === 'auto' && es.encoder === 'auto' && !!pickDirectMime(es.format, es.codec);
  }

  _hwEncoderMap() {
    return {
      nvidia: { h264: 'h264_nvenc', h265: 'hevc_nvenc', av1: 'av1_nvenc' },
      amd: { h264: 'h264_amf', h265: 'hevc_amf', av1: 'av1_amf' },
      intel: { h264: 'h264_qsv', h265: 'hevc_qsv', av1: 'av1_qsv' },
    };
  }

  _resolveEncoderName(codec, vendor) {
    const list = this.state.ffmpegEncoders || [];
    const has = (name) => list.includes(name);
    if (vendor !== 'software' && list.length) {
      const map = this._hwEncoderMap();
      const detected = this.state.ffmpegHwVendors || [];
      const order = vendor === 'auto'
        ? ['nvidia', 'amd', 'intel'].filter((v) => detected.includes(v))
        : [vendor];
      for (const v of order) {
        const name = map[v]?.[codec];
        if (name && has(name)) return name;
      }
    }
    if (codec === 'av1') {
      if (has('libsvtav1')) return 'libsvtav1';
      if (has('libaom-av1')) return 'libaom-av1';
      return null;
    }
    const software = { h264: 'libx264', h265: 'libx265', vp9: 'libvpx-vp9', vp8: 'libvpx' }[codec];
    return software && has(software) ? software : null;
  }

  _availableHwVendors() {
    const list = this.state.ffmpegEncoders || [];
    const detected = this.state.ffmpegHwVendors || [];
    return Object.entries(this._hwEncoderMap())
      .filter(([vendor, map]) => detected.includes(vendor)
        && (!list.length || Object.values(map).some((name) => list.includes(name))))
      .map(([vendor]) => vendor);
  }

  _normalizeExportSettings() {
    const es = this.exportSettings;
    const qualities = Object.keys(EXPORT_QUALITIES).map(Number);
    es.quality = qualities.includes(Number(es.quality)) ? Number(es.quality) : 1080;
    es.fps = clamp(Math.round(Number(es.fps) || 60), 1, 240);
    es.bitrate = clamp(Math.round(Number(es.bitrate) || 24), 1, 200);
    es.format = EXPORT_CONTAINER_CODECS[es.format] ? es.format : 'mp4';
    es.range = ['full', '10', '30'].includes(String(es.range)) ? String(es.range) : 'full';
    if (!this._containerCodecs(es.format).includes(es.codec)) es.codec = this._defaultCodec(es.format);
    const crfOptions = ['auto', '16', '18', '20', '23', '26', '30'];
    if (!crfOptions.includes(String(es.crf))) {
      const value = clamp(Math.round(Number(es.crf) || 23), 0, 63);
      es.crf = crfOptions.slice(1).reduce((best, item) =>
        Math.abs(Number(item) - value) < Math.abs(Number(best) - value) ? item : best, '23');
    } else {
      es.crf = String(es.crf);
    }
    es.preset = ['ultrafast', 'fast', 'medium', 'slow', 'veryslow'].includes(es.preset) ? es.preset : 'medium';
    if (!['auto', 'software', 'nvidia', 'amd', 'intel'].includes(es.encoder)) es.encoder = 'auto';
    if (!this._containerAudio(es.format).includes(es.audioCodec)) {
      es.audioCodec = this._containerAudio(es.format)[0];
    }
    const audioRates = [96, 128, 160, 192, 256, 320];
    if (!audioRates.includes(Number(es.audioBitrate))) {
      const value = clamp(Math.round(Number(es.audioBitrate) || 192), 64, 512);
      es.audioBitrate = audioRates.reduce((best, item) =>
        Math.abs(item - value) < Math.abs(best - value) ? item : best, 192);
    } else {
      es.audioBitrate = Number(es.audioBitrate);
    }
    es.sampleRate = EXPORT_SAMPLE_RATES.includes(Number(es.sampleRate)) ? Number(es.sampleRate) : 48000;
    es.gop = clamp(Number(es.gop) || 2, 0.5, 10);
    es.advancedOpen = !!es.advancedOpen;
    es.advPage = Number(es.advPage) === 2 ? 2 : 1;
    es.fakeHires = !!es.fakeHires;
    es.fakeDolby = !!es.fakeDolby;
    es.bitDepth = ['16', '24', '32f'].includes(String(es.bitDepth)) ? String(es.bitDepth) : '24';
    es.hdr = es.hdr === true;
    return es;
  }

  /** 高级设置分页：视频参数在第 1 页，音频参数在第 2 页。 */
  _setExportAdvPage(page) {
    this.exportSettings.advPage = Number(page) === 2 ? 2 : 1;
    this._syncExportUI();
    this._persist();
  }

  /** 纯音频导出：按当前采样率 / 位深 / 声道设置生成 WAV，不录视频。 */
  async _exportAudioOnlyWav() {
    const buffer = this.audio.buffer;
    if (!buffer) {
      this._toast('还没有载入音频，无法导出纯音频', 'error', 4200);
      return;
    }
    const es = this.exportSettings;
    const sampleRate = es.fakeHires ? Math.max(96000, es.sampleRate) : es.sampleRate;
    const channels = es.fakeDolby ? 6 : 2;
    const rateNote = sampleRate > 48000 ? ` · ${Math.round(sampleRate / 1000)} kHz 升采样模拟` : '';
    const base = sanitizeFilename(this.audio.track?.name || 'neon-scope') + '-neon-scope';
    // 优先交给本机 FFmpeg 做 96 kHz 重采样与 5.1 上混：
    // 在页面里为 4 分钟音频生成 96k×6ch 的 Float32 数组会占约 1.8 GB，渲染进程会假死。
    if (this._isNative || this.state.ffmpegAvailable) {
      this._toast(`正在用本机 FFmpeg 生成 WAV${rateNote}…`, 'info', 4200);
      try {
        const blob = await this._convertAudioOnly('wav', {
          sampleRate, channels, bitDepth: es.bitDepth, base,
        });
        downloadBlob(blob, `${base}.wav`);
        this._toast(`音频导出完成 · ${base}.wav · ${humanBytes(blob.size)}`, 'success', 5200);
        return;
      } catch (err) {
        this._toast(`FFmpeg 导出失败（${err.message}），回退页面生成…`, 'info', 4200);
      }
    }
    this._toast(`正在生成 WAV · ${es.bitDepth === '32f' ? '32 bit 浮点' : `${es.bitDepth} bit`}${es.fakeDolby ? ' · 5.1 上混模拟' : ''}${rateNote}`, 'info', 4200);
    const resampled = await resampleBuffer(buffer, sampleRate);
    const blob = encodeWav(resampled, { bitDepth: es.bitDepth, channels });
    const name = `${base}.wav`;
    downloadBlob(blob, name);
    this._toast(`音频导出完成 · ${name} · ${humanBytes(blob.size)}`, 'success', 5200);
  }

  /** 仅音频（WAV/FLAC）统一走本机 FFmpeg：原始音频直接交过去，重采样与上混都在服务端做 */
  async _convertAudioOnly(container, { sampleRate, channels, bitDepth, base }) {
    const asset = this.audioAsset;
    let body;
    let ext;
    if (asset?.bytes?.byteLength > 1024) {
      body = asset.bytes;
      const fromName = String(asset.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
      const fromType = String(asset.type || '').split('/')[1]?.replace(/[^a-z0-9]/gi, '').toLowerCase() || '';
      ext = fromName || fromType || 'bin';
    } else {
      body = encodeWav(this.audio.buffer, { bitDepth: '24', channels: 2 });
      ext = 'wav';
    }
    const response = await fetch('/api/convert', {
      method: 'POST',
      headers: {
        'Content-Type': asset?.type || 'audio/wav',
        'X-Container': container,
        'X-Audio-Codec': container,
        'X-Sample-Rate': String(sampleRate),
        'X-Audio-Channels': String(channels),
        'X-Bit-Depth': bitDepth,
        'X-Output-Name': base,
        'X-Audio-Ext': ext,
      },
      body,
    }).catch(() => {
      throw new Error('本机 FFmpeg 服务不可用，可先导出 WAV');
    });
    if (!response.ok) {
      let message = '';
      try { message = (await response.json()).error || ''; } catch { /* non-json error body */ }
      throw new Error(message || `HTTP ${response.status}`);
    }
    return response.blob();
  }

  /** 纯音频 FLAC 导出：生成 WAV 后交给本机 FFmpeg 编码，需要原生宿主。 */
  async _exportAudioOnlyFlac() {
    const buffer = this.audio.buffer;
    if (!buffer) {
      this._toast('还没有载入音频，无法导出纯音频', 'error', 4200);
      return;
    }
    if (!this._isNative && !this.state.ffmpegAvailable) {
      this._toast('FLAC 需要本机 FFmpeg 服务；浏览器直接打开时不可用，可先导出 WAV', 'error', 5200);
      return;
    }
    const es = this.exportSettings;
    const sampleRate = es.fakeHires ? Math.max(96000, es.sampleRate) : es.sampleRate;
    const channels = es.fakeDolby ? 6 : 2;
    const base = sanitizeFilename(this.audio.track?.name || 'neon-scope') + '-neon-scope';
    this._toast('正在用本机 FFmpeg 编码 FLAC…', 'info', 4600);
    const blob = await this._convertAudioOnly('flac', {
      sampleRate, channels, bitDepth: es.bitDepth, base,
    });
    downloadBlob(blob, `${base}.flac`);
    this._toast(`FLAC 导出完成 · ${base}.flac · ${humanBytes(blob.size)}`, 'success', 5200);
  }

  _toggleExportAdvanced(open) {
    this.exportSettings.advancedOpen = !!open;
    this._syncExportUI();
    this._persist();
  }

  _syncExportUI() {
    const es = this._normalizeExportSettings();
    const q = EXPORT_QUALITIES[es.quality] || EXPORT_QUALITIES[1080];
    const d = this.dom;
    for (const btn of d.qualityGrid.querySelectorAll('button[data-quality]')) {
      btn.classList.toggle('active', Number(btn.dataset.quality) === es.quality);
    }
    for (const btn of d.fpsSeg.querySelectorAll('button[data-fps]')) {
      btn.classList.toggle('active', Number(btn.dataset.fps) === es.fps);
    }
    for (const btn of d.formatSeg.querySelectorAll('button[data-format]')) {
      btn.classList.toggle('active', btn.dataset.format === es.format);
    }
    d.bitrateSelect.value = [8, 16, 24, 40].includes(es.bitrate) ? String(es.bitrate) : 'custom';
    d.rangeSelect.value = es.range;
    d.exportAdvanced.classList.toggle('hidden', !es.advancedOpen);
    d.exportAdvancedBtn.classList.toggle('active', es.advancedOpen);
    d.exportAdvancedBtn.setAttribute('aria-expanded', es.advancedOpen ? 'true' : 'false');
    // 高级设置分页：视频 / 音频各一页，避免最高缩放下底部按钮被挤掉。
    for (const page of d.exportAdvanced.querySelectorAll('[data-export-page-index]')) {
      page.classList.toggle('hidden', Number(page.dataset.exportPageIndex) !== es.advPage);
    }
    for (const btn of d.exportAdvanced.querySelectorAll('[data-export-page]')) {
      btn.classList.toggle('active', Number(btn.dataset.exportPage) === es.advPage);
    }
    if (d.fakeHiresToggle) d.fakeHiresToggle.checked = es.fakeHires === true;
    if (d.fakeDolbyToggle) d.fakeDolbyToggle.checked = es.fakeDolby === true;
    if (d.bitDepthSelect) d.bitDepthSelect.value = es.bitDepth;
    if (d.hdrToggle) d.hdrToggle.checked = es.hdr === true;
    d.fpsInput.value = String(es.fps);
    d.bitrateInput.value = String(es.bitrate);
    d.gopInput.value = String(es.gop);

    const allowedCodecs = this._containerCodecs(es.format);
    const usableCodecs = allowedCodecs.filter((codec) => this._codecAvailable(codec));
    if (usableCodecs.length && !usableCodecs.includes(es.codec)) {
      es.codec = usableCodecs.includes(this._defaultCodec(es.format)) ? this._defaultCodec(es.format) : usableCodecs[0];
    }
    for (const option of d.codecSelect.options) {
      const allowed = allowedCodecs.includes(option.value);
      option.disabled = !allowed || !this._codecAvailable(option.value);
      option.title = allowed ? (option.disabled ? '当前环境不支持该编码' : '') : '该封装格式不支持此编码';
    }
    d.codecSelect.value = es.codec;
    const hwVendors = this._availableHwVendors();
    const hwLabels = { nvidia: 'NVIDIA NVENC', amd: 'AMD AMF', intel: 'Intel QSV' };
    const encoderUsable = (vendor) => vendor === 'auto' || vendor === 'software'
      || (hwVendors.includes(vendor) && !!this._resolveEncoderName(es.codec, vendor));
    if (!encoderUsable(es.encoder)) es.encoder = 'auto';
    for (const option of d.encoderSelect.options) {
      const vendor = option.value;
      option.disabled = vendor === 'auto' || vendor === 'software'
        ? false
        : !hwVendors.includes(vendor) || !this._resolveEncoderName(es.codec, vendor);
      option.title = option.disabled && vendor !== 'auto' && vendor !== 'software'
        ? `当前 FFmpeg 或显卡不支持 ${es.codec.toUpperCase()} 的该硬件编码`
        : '';
    }
    d.encoderSelect.value = es.encoder;
    if (d.encoderHint) {
      let hint;
      if (!this.state.ffmpegAvailable) {
        hint = '未检测到 FFmpeg，硬件编码不可用；将使用浏览器直录或回退 WebM。';
      } else if (!hwVendors.length) {
        hint = '未检测到可用的硬件编码器，将使用软件编码（CPU）。';
      } else if (es.codec === 'vp8' || es.codec === 'vp9') {
        hint = 'VP8 / VP9 仅提供软件编码，硬件选项已禁用。';
      } else {
        hint = `已检测到 ${hwVendors.map((v) => hwLabels[v]).join(' · ')}；硬件编码失败时会自动回退软件编码。`;
      }
      d.encoderHint.textContent = hint;
    }
    d.crfSelect.value = String(es.crf);
    d.presetSelect.value = es.preset;
    const allowedAudio = this._containerAudio(es.format);
    for (const option of d.audioCodecSelect.options) {
      option.disabled = !allowedAudio.includes(option.value);
    }
    d.audioCodecSelect.value = es.audioCodec;
    d.audioBitrateSelect.value = String(es.audioBitrate);
    d.sampleRateSelect.value = String(es.sampleRate);

    d.exportSummaryQuality.textContent = `${q.w} × ${q.h} · ${es.fps} FPS`;
    const duration = this._exportDuration();
    d.exportSummaryDuration.textContent = formatShortTime(duration);
    const bytes = (es.bitrate * 1_000_000 / 8 + es.audioBitrate * 1000 / 8) * duration;
    d.exportSummarySize.textContent = humanBytes(bytes);
    const direct = this._directExportAvailable(es);
    const encoderName = direct ? '' : this._resolveEncoderName(es.codec, es.encoder);
    const mode = direct
      ? 'DIRECT'
      : encoderName?.endsWith('_nvenc') ? 'FFMPEG · NVENC'
        : encoderName?.endsWith('_amf') ? 'FFMPEG · AMF'
          : encoderName?.endsWith('_qsv') ? 'FFMPEG · QSV'
            : encoderName ? 'FFMPEG · CPU' : 'FFMPEG';
    d.exportSummaryEncoder.textContent = `${EXPORT_CODEC_LABELS[es.codec]} / ${es.audioCodec.toUpperCase()} · ${es.format.toUpperCase()} · ${mode}`;
    d.exportPresetLabel.textContent = this._exportPresetLabel();

    const warning = [];
    if (!direct && !this.state.ffmpegAvailable) {
      warning.push('当前组合需要 FFmpeg 转码，但未检测到 FFmpeg；导出会自动回退为 WebM 直录。');
    }
    if (es.encoder !== 'auto' && es.encoder !== 'software'
      && this.state.ffmpegAvailable && !this._resolveEncoderName(es.codec, es.encoder)) {
      warning.push('所选硬件编码器不支持当前视频编码，将自动改用软件编码。');
    }
    if (es.format === 'mkv' || es.format === 'mov') {
      warning.push(`${es.format.toUpperCase()} 需要通过本机 FFmpeg 封装，转码时间会明显长于直录。`);
    }
    if (es.format !== 'webm' && this.state.ffmpegAvailable && this.state.ffmpegFreeBytes >= 0 && duration > 0) {
      const need = convertTempEstimate(es.bitrate, duration, es.audioBitrate);
      if (need > this.state.ffmpegFreeBytes) {
        warning.push(`FFmpeg 转码预计需要约 ${humanBytes(need)} 临时空间，当前临时盘仅剩 ${humanBytes(this.state.ffmpegFreeBytes)}；直录不可用时会直接失败，请先清理磁盘。`);
      }
    }
    if (es.quality === 2160) warning.push('4K 实时录制对 GPU/CPU 压力较大，建议保持页面在前台。');
    if (es.fps > 120) warning.push('高帧率录制需要显示器与编码器同时支持，可能触发自动降帧。');
    d.exportWarning.textContent = warning.join(' ');
    d.exportWarning.classList.toggle('hidden', warning.length === 0);
  }

  _exportDuration() {
    let duration = this.audio.duration || 0;
    if (this.exportSettings.range !== 'full') {
      duration = Math.min(duration, Number(this.exportSettings.range) || duration);
    }
    return Math.max(0, duration);
  }

  async _startExport() {
    // 导出日志窗口改为手动打开：导出过程不弹任何窗口
    if (this.state.exporting) return;
    if (!this.audio.hasAudio) { this._toast('没有可导出的音频', 'error'); return; }
    this._normalizeExportSettings();
    const q = EXPORT_QUALITIES[this.exportSettings.quality] || EXPORT_QUALITIES[1080];
    const duration = this._exportDuration();
    if (duration < 0.5) { this._toast('音频过短，无法导出', 'error'); return; }
    this.state.exporting = true;
    document.body.classList.add('exporting');
    this.dom.startOverlay.classList.add('dismissed');
      this.dom.startOverlay.inert = true;
    this.dom.exportSetup.classList.add('hidden');
    this.dom.exportProgress.classList.remove('hidden');
    this.dom.startExportBtn.classList.add('hidden');
    this.dom.exportVeil.classList.remove('hidden');
    this.dom.exportVeilTime.textContent = '00:00';
    this.dom.progressFill.style.width = '0%';
    this.dom.progressPercent.textContent = '0%';
    this.dom.progressTime.textContent = `00:00 / ${formatShortTime(duration)}`;
    this.dom.progressTitle.textContent = '正在初始化渲染管线…';
    this.dom.progressHint.textContent = '请保持此标签页处于前台，录制期间请勿切换窗口。';
    if (this.dom.exportLog) this.dom.exportLog.textContent = '等待录制开始…';
    if (this.dom.exportLogState) this.dom.exportLogState.textContent = '初始化…';
    this.dom.cancelExportBtn.disabled = false;
    this.audio.stop();

    this._logMirrorCount = 0;
    const trackName = this.audio.track?.name || 'neon-scope';
    const filename = `${sanitizeFilename(trackName)}-neon-scope`;
    this._exporter = new VideoExporter({
      visualizer: this.visualizer,
      engine: this.audio,
      onProgress: (p) => {
        const percent = clamp(p.percent || 0, 0, 1);
        this.dom.progressFill.style.width = `${(percent * 100).toFixed(1)}%`;
        this.dom.progressPercent.textContent = `${Math.round(percent * 100)}%`;
        this.dom.progressTime.textContent = `${formatShortTime(p.time || 0)} / ${formatShortTime(p.duration || duration)}`;
        this.dom.progressTitle.textContent = p.phase === 'converting' ? '正在封装视频…' : p.phase === 'finalizing' ? '正在完成视频编码…' : '正在录制画布与音频…';
        this.dom.progressHint.textContent = p.message || '';
        this.dom.exportVeilTime.textContent = formatShortTime(p.time || 0);
      },
      onLog: ({ lines, done, error }) => {
        // 把新增的（含 FFmpeg 输出）批量镜像到原生日志窗口
        if (Array.isArray(lines) && lines.length) {
          const from = this._logMirrorCount || 0;
          if (lines.length > from) {
            this._logMirrorCount = lines.length;
            const fresh = lines.slice(from).join('\n');
            fetch('/api/log', { method: 'POST', body: fresh, headers: { 'X-Log-Level': 'info' } }).catch(() => {});
          }
        }
        const pre = this.dom.exportLog;
        if (pre) {
          pre.textContent = lines?.length ? lines.join('\n') : '等待 FFmpeg 输出…';
          pre.scrollTop = pre.scrollHeight;
        }
        if (this.dom.exportLogState) {
          this.dom.exportLogState.textContent = error ? 'FAILED' : done ? 'DONE' : 'RUNNING';
        }
      },
      onNotice: ({ level = 'info', message = '' } = {}) => {
        if (!message) return;
        this._toast(message, level === 'warn' ? 'error' : 'info', level === 'warn' ? 6500 : 4200);
      },
    });

    let result = null;
    try {
      // AAC / Opus 有采样率上限，超出时明确告知而不是让 FFmpeg 报错。
      // 伪 Hi-Res 勾选时强制 96 kHz 升采样。
      let exportSampleRate = this.exportSettings.fakeHires
        ? Math.max(96000, this.exportSettings.sampleRate)
        : this.exportSettings.sampleRate;
      const rateCap = this.exportSettings.audioCodec === 'opus' ? 48000 : 96000;
      if (exportSampleRate > rateCap) {
        this._toast(`${this.exportSettings.audioCodec === 'opus' ? 'Opus' : 'AAC'} 最高支持 ${Math.round(rateCap / 1000)} kHz，本次按 ${Math.round(rateCap / 1000)} kHz 导出`, 'info', 5200);
        exportSampleRate = rateCap;
      }
      result = await this._exporter.start({
        width: q.w,
        height: q.h,
        fps: this.exportSettings.fps,
        bitrateMbps: this.exportSettings.bitrate,
        format: this.exportSettings.format,
        range: this.exportSettings.range,
        filename,
        codec: this.exportSettings.codec,
        encoder: this.exportSettings.encoder,
        crf: this.exportSettings.crf,
        preset: this.exportSettings.preset,
        audioCodec: this.exportSettings.audioCodec,
        audioBitrate: this.exportSettings.audioBitrate,
        sampleRate: exportSampleRate,
        channels: this.exportSettings.fakeDolby ? 6 : 2,
        hdr: this.exportSettings.hdr === true,
        exposure: 1.85,
        gop: this.exportSettings.gop,
        ffmpegAvailable: !!this.state.ffmpegAvailable,
        audioSource: this.audioAsset?.bytes?.byteLength
          ? { bytes: this.audioAsset.bytes, type: this.audioAsset.type || 'audio/mpeg' }
          : null,
      });
      if (result?.cancelled) {
        this._toast('已取消导出');
      } else if (result?.blob) {
        downloadBlob(result.blob, result.filename);
        const note = result.note ? ` · ${result.note}` : '';
        this._toast(`导出完成 · ${result.filename}${note}`, 'success', result.note ? 9000 : 5200);
      }
    } catch (err) {
      console.error(err);
      this._toast(`导出失败：${err.message}`, 'error', 6000);
    } finally {
      this.state.exporting = false;
      document.body.classList.remove('exporting');
      this.dom.exportVeil.classList.add('hidden');
      this.visualizer.setExportMode(false);
      this.audio.stop();
      this._exporter = null;
      this.dom.cancelExportBtn.disabled = false;
      this.dom.exportSetup.classList.remove('hidden');
      this.dom.exportProgress.classList.add('hidden');
      this.dom.startExportBtn.classList.remove('hidden');
      this._closeModal('export');
      this._updateTransport(0);
      this._setEngineStatus(this.audio.hasAudio ? '引擎就绪' : '等待信号', this.audio.hasAudio ? 'ready' : '');
      this._syncExportUI();
    }
  }

  _toggleFocus() {
    document.body.classList.toggle('focus-mode');
    const focus = document.body.classList.contains('focus-mode');
    this.dom.theaterBtn.textContent = focus ? 'EXIT' : 'FOCUS';
    setTimeout(() => this.visualizer._resize(), 30);
    if (focus) this._toast('专注预览 · 按 F 或 ESC 退出');
  }

  _modalElement(name) {
    if (name === 'export') return this.dom.exportModal;
    if (name === 'help') return this.dom.helpModal;
    if (name === 'settings') return this.dom.settingsModal;
    if (name === 'shortcuts') return this.dom.shortcutsModal;
    if (name === 'color') return this.dom.colorModal;
    if (name === 'action') return this.dom.actionBuilderModal;
    if (name === 'keyframeEditor') return this.dom.keyframeEditorModal;
    if (name === 'licenses') return this.dom.licenseModal;
    if (name === 'developer') return this.dom.developerModal;
    if (name === 'channelSwitch') return this.dom.channelSwitchModal;
    return null;
  }

  _openModal(name) {
    const modal = this._modalElement(name);
    if (!modal) return;
    this._closeTimelineMenu?.();
    this._closeModuleMenu?.();
    this._closeKeyframeMenu?.();
    this._closePanelMenu?.();
    if (!this._modalStack.includes(name)) this._modalStack.push(name);
    this._activeModal = name;
    modal.classList.remove('hidden');
    modal.style.zIndex = String(100 + this._modalStack.length * 10);
    if (name === 'export') this._syncExportUI();
    if (name === 'settings') {
      this._syncSettingsUI();
      this._switchSettingsTab(this._settingsTab);
    }
  }

  _closeModal(name) {
    if (!name) return;
    if (name === 'settings') this._stopHardwareMonitor();
    if (name === 'keyframeEditor') {
      clearTimeout(this._kfPersistTimer);
      this._closeKeyframeMenu();
      this._persist();
    }
    if (name === 'export' && this.state.exporting) return;
    if (name === 'shortcuts' && this._keyCapture) this._cancelKeyCapture();
    if (name === 'settings' && this._standaloneSettings) {
      if (this.state.settings.autoSave) this._saveNow();
      if (this._isNative) window.chrome.webview.postMessage({ action: 'close-settings' });
      return;
    }
    const modal = this._modalElement(name);
    if (!modal) return;
    modal.classList.add('hidden');
    this._modalStack = this._modalStack.filter((item) => item !== name);
    this._activeModal = this._modalStack[this._modalStack.length - 1] || null;
  }

  _openSettings() {
    if (this._isNative && !this._standaloneSettings) {
      window.chrome.webview.postMessage({ action: 'open-settings' });
      return;
    }
    this._openModal('settings');
    this._syncSettingsUI();
  }

  async _listSaveNames() {
    if (!this._isNative) return [];
    try {
      const params = new URLSearchParams({ folder: this.state.settings.savePath || '' });
      const response = await fetch(`/api/saves?${params.toString()}`, { cache: 'no-store' });
      if (!response.ok) return [];
      const data = await response.json().catch(() => ({}));
      return Array.isArray(data.files) ? data.files : [];
    } catch { return []; }
  }

  async _nextArchiveName(base) {
    const now = new Date();
    const mmdd = `${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    let stem = sanitizeFilename(String(base || '').trim() || 'Untitled')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 60) || 'Untitled';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) stem = `${stem}_`;
    const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${escaped}-${mmdd}-(\\d+)\\.NEON$`, 'i');
    let max = 0;
    for (const name of await this._listSaveNames()) {
      const match = String(name).match(pattern);
      if (match) max = Math.max(max, Number(match[1]) || 0);
    }
    return `${stem}-${mmdd}-${max + 1}.NEON`;
  }

  async _newArchiveFlow() {
    if (this.state.exporting) {
      this._toast('正在导出视频，完成后再新建存档', '', 3200);
      return;
    }
    const confirmed = await this._showConfirm(
      '新建存档会先把当前工程保存为 .NEON 文件，然后清空舞台并开始新工程。继续吗？',
      { title: '新建存档', confirmText: '保存并新建', cancelText: '取消' }
    );
    if (!confirmed) return;
    const base = this.state.info.title || this.audio.track?.name || 'Untitled';
    try {
      const filename = await this._nextArchiveName(base);
      const saved = await this._saveArchive({ filename });
      if (!saved) {
        this._toast('当前工程未保存成功，已取消新建', 'error', 4200);
        return;
      }
      await this._beginFreshProject(filename);
    } catch (err) {
      this._toast(`新建存档失败：${err.message || '未知错误'}`, 'error', 5200);
    }
  }

  async _beginFreshProject(filename) {
    this._skipUnloadSave = true;
    try {
      if (this._isNative) {
        await fetch(`/api/autosave${this._autosaveQuery()}`, { method: 'DELETE' });
      } else {
        await clearAutosaveArchive();
      }
    } catch { /* stale autosave is non-fatal */ }
    try { await this._clearSessionResidue(); } catch { /* non-fatal */ }
    try { sessionStorage.setItem(NEW_PROJECT_KEY, '1'); } catch { /* optional */ }
    this._toast(`已保存 ${filename}，正在新建工程…`, 'success', 2200);
    setTimeout(() => location.reload(), 320);
  }

  async _checkHealth() {
    if (location.protocol === 'file:') {
      this.dom.footerFfmpeg.textContent = 'NEEDS SERVER';
      return;
    }
    const info = await checkFfmpeg();
    this.state.ffmpegAvailable = info.ok;
    this.state.ffmpegCodecs = info.codecs || [];
    this.state.ffmpegEncoders = info.encoders || [];
    this.state.ffmpegHwVendors = info.hwVendors || [];
    this.state.ffmpegFreeBytes = Number(info.freeBytes) >= 0 ? Number(info.freeBytes) : -1;
    this.dom.footerFfmpeg.textContent = info.ok ? 'READY · MP4' : 'WEBM ONLY';
    this.dom.footerFfmpeg.style.color = info.ok ? 'var(--lime)' : 'var(--muted)';
    this._syncExportUI();
  }

  _persist() {
    // 任何设置 / 工程改动都要让舞台重画一次，否则暂停时的整帧跳过会让画面停住。
    if (this.visualizer) this.visualizer._needsRedraw = true;
    this._markDirty();
    this._saveDebounced();
  }

  _saveDebounced() {
    if (!this._saveLater) {
      this._saveLater = debounce(() => this._saveNow(), 260);
    }
    this._saveLater();
  }

  _saveNow() {
    if (this._skipUnloadSave) return;
    if (this._standaloneSettings) {
      const syncPayload = {
        version: 1,
        settings: this.state.settings,
        keybinds: this.keybinds,
      };
      safeStore(SETTINGS_SYNC_KEY, JSON.stringify(syncPayload));
      // 同时合并回项目设置：不依赖主窗口一定收到消息/存储事件
      try {
        const stored = JSON.parse(safeRead(STORAGE_KEY) || 'null');
        if (stored && stored.settings) {
          stored.settings = { ...stored.settings, ...syncPayload.settings };
          safeStore(STORAGE_KEY, JSON.stringify(stored));
        }
      } catch { /* optional */ }
      if (this._isNative) {
        window.chrome.webview.postMessage({
          action: 'settings-updated',
          settings: this.state.settings,
          keybinds: this.keybinds,
        });
      }
      return;
    }
    const payload = {
      version: 1,
      settings: this.state.settings,
      keybinds: this.keybinds,
      exportSettings: this.exportSettings,
    };
    if (this.state.settings.autoSave) {
      this._mirrorBusToProject();
      Object.assign(payload, {
        modules: this.state.modules,
        preset: this.state.preset,
        panelState: this.panelState,
        subpanelState: this.subpanelState,
        timelineState: this.timelineState,
        info: this.state.info,
        midi: this.state.midi,
        midiLayers: (this.state.midiLayers || []).map(({ bytes, ...rest }) => rest),
        midiBus: this.state.midiBus,
        drumBoard: this.state.drumBoard,
        animationCues: this.state.animationCues,
      });
    }
    safeStore(STORAGE_KEY, JSON.stringify(payload));
  }

  _toast(message, type = '', timeout = 3200) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    this.dom.toastStack.appendChild(el);
    while (this.dom.toastStack.children.length > 4) this.dom.toastStack.firstElementChild.remove();
    this.sfx?.play('toast');
    if (type === 'success' || type === 'error') {
      setTimeout(() => {
        this.sfx?.play(type === 'success' ? 'success' : 'fail');
      }, 80);
    }
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 220);
    }, timeout);
  }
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
