// Copyright (C) 2026 Tatsukini
export const APP_VERSION = '0.1.4';
export const APP_CHANNEL = 'Alpha_Canary';
export const APP_BUILD = '1222_04';
// 自用 / dev 构建自带插件管理器；发布给用户的包由 build-native.ps1 -ForDistribution
// 把它改成 false，程序本体不再带管理器，改由设置页下载。
export const APP_ADDON_MANAGER_BUNDLED = true;
export const APP_CHANNEL_KIND = 'canary';
export const APP_VERSION_TAG = `V${APP_VERSION}_${APP_CHANNEL}_${APP_BUILD}`;
export const APP_RELEASE_REPO = 'Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

export const MODULE_DEFS = {
  levels: {
    name: 'VU 电平表',
    code: 'VU METERS',
    glyph: '▥',
    about: '双通道 RMS 电平与峰值保持，带经典 VU 刻度和削波指示。',
    w: 160, h: 165, category: 'METERING',
  },
  loudness: {
    name: '响度监视器',
    code: 'LOUDNESS LAB',
    glyph: 'LU',
    about: '短时响度、综合响度、采样真峰值与历史曲线，适合整体混音观察。',
    w: 330, h: 165, category: 'METERING',
  },
  dial: {
    name: '模拟 VU 表',
    code: 'VU / DIAL',
    glyph: '◔',
    about: '带阻尼与峰值记忆的模拟式 VU 指针，响应整体节目电平。',
    w: 170, h: 165, category: 'METERING',
  },
  scope: {
    name: '示波器',
    code: 'OSCILLOSCOPE',
    glyph: '∿',
    about: '带零交叉触发的时域波形，可显示 L/R 双轨迹与荧光余晖。',
    w: 390, h: 210, category: 'TIME DOMAIN',
  },
  lissajous: {
    name: 'X-Y 李萨如图',
    code: 'LISSAJOUS X-Y',
    glyph: '✦',
    about: '把左右声道分别作为 X/Y 轴的相图，用于观察立体声宽度与相位关系。',
    w: 350, h: 210, category: 'STEREO',
  },
  spectrum: {
    name: '频谱分析仪',
    code: 'SPECTRUM ANALYZER',
    glyph: '▤',
    about: '对数频率坐标的实时 FFT 频谱、峰值保持和频段标注。',
    w: 430, h: 210, category: 'FREQUENCY',
  },
  phase: {
    name: '相位相关表',
    code: 'PHASE CORRELATION',
    glyph: '◑',
    about: '左右声道相关系数与相位宽度仪表，检测单声道兼容性。',
    w: 240, h: 210, category: 'STEREO',
  },
  rhythm: {
    name: '节奏引擎',
    code: 'RHYTHM ENGINE',
    glyph: '◉',
    about: '瞬态检测、节拍脉冲、BPM 估计和低中高频能量分布。',
    w: 414, h: 210, category: 'TEMPO',
  },
  dynamics: {
    name: '动态分析',
    code: 'DYNAMICS',
    glyph: '▮',
    about: 'Peak / RMS / Crest / 动态范围四组横向动态条。',
    w: 200, h: 240, category: 'METERING',
  },
  spectrogram: {
    name: '声谱图',
    code: 'SPECTROGRAM',
    glyph: '≋',
    about: '滚动的频率-时间热力图，低频在下方，颜色亮度表示能量。',
    w: 400, h: 240, category: 'FREQUENCY',
  },
  stereometer: {
    name: '立体声场',
    code: 'STEREO FIELD',
    glyph: '◒',
    about: '旋转的声场散点图，展示左右声像分布与中央能量。',
    w: 350, h: 240, category: 'STEREO',
  },
  waveform: {
    name: '全局波形',
    code: 'WAVEFORM',
    glyph: '≈',
    about: '整首音频的峰值概览、播放位置和区域标记，可点击跳转。',
    w: 440, h: 240, category: 'OVERVIEW',
  },
  pianoRoll: {
    name: 'MIDI 钢琴卷帘',
    code: 'MIDI / PIANO ROLL',
    glyph: '▦',
    about: '所有导入 MIDI 的轨道都强制合并进同一个 3D 纵深场景；轨道列表顺序决定前后，音符近大远小、近快远慢。',
    w: 760, h: 420, category: 'MIDI',
  },
  midiOC: {
    name: 'MIDI 增减',
    code: 'MIDI O/C',
    glyph: '±',
    about: '以字符逐轨显示 MIDI 的出现与消失：音符出现时显示增加 (+)，识别范围内仍有后续音符时显示保持，音符结束且范围内无后续音符时显示减少 (−)；文字随模块移动，默认只有字符、无面板背景。',
    w: 640, h: 260, category: 'MIDI',
  },
  flPlaylist: {
    name: 'FL 播放流',
    code: 'FL PLAYLIST',
    glyph: '≣',
    about: '按 MIDI 推算每条轨道在哪些小节有音符，用色块铺出整首编排；不画具体音符。轨道颜色沿用 MIDI 总线的设置，纵向放不下时自动收缩并显示剩余轨道数。',
    w: 900, h: 300, category: 'MIDI',
  },
  harmony: {
    name: '和弦显示',
    code: 'HARMONY',
    glyph: '♪',
    about: '从指定 MIDI 轨道推算当前和弦与下一个和弦，配键盘高亮与和弦进行；调性可在基础信息或本模块设置中填写，留空时自动推断。',
    w: 480, h: 360, category: 'MIDI',
  },
  drumStep: {
    name: '鼓组步进',
    code: 'DRUM STEP',
    glyph: '▩',
    about: '按「鼓组步进」板块里定义的鼓轨显示当前小节的步进点阵与播放头；默认隐藏，轨道可在板块中增删，上限 7 条。',
    w: 560, h: 300, category: 'RHYTHM',
  },
  peakSlope: {
    name: '峰值倾斜',
    code: 'PEAK SLOPE SHARP',
    glyph: '◢',
    about: '频谱峰值包络的历史轨迹，表现音乐的明亮度与能量起伏。',
    w: 600, h: 190, category: 'FREQUENCY',
  },
  stereoField: {
    name: '声场分布',
    code: 'STEREO FIELD',
    glyph: '◓',
    about: '宽屏声场散点与中央密度，适合铺在画面底部作为仪表。',
    w: 600, h: 179, category: 'STEREO',
  },
  basicInfo: {
    name: '基础信息',
    code: 'BASIC INFORMATION',
    glyph: '▣',
    about: '曲绘、歌曲名、作曲、风格、BPM、曲序、采样率与时长的一体化信息卡。',
    w: 900, h: 300, category: 'OVERVIEW',
  },
  bandRings: {
    name: '三段能量环',
    code: 'BAND ENERGY',
    glyph: '◉',
    about: '低 / 中 / 高频三层同心能量环，适合放在舞台中央或作为背景强调。',
    w: 360, h: 260, category: 'FREQUENCY',
  },
peakSpectrum: {
name: '峰值频谱',
code: 'PEAK SPECTRUM',
glyph: '▥',
about: '带峰值保持和衰减的频谱柱，突出瞬态与持续能量。',
w: 600, h: 220, category: 'FREQUENCY',
},
proSpectrum: {
name: '高级频谱',
code: 'PRO SPECTRUM',
glyph: '▦',
about: 'ANSI 1/3、1/6 倍频程或对数 / Mel / Bark 刻度的专业频谱，支持柱形、LED、Lumi、轮廓与峰值保持。',
w: 560, h: 240, category: 'FREQUENCY',
},
radialSpectrum: {
name: '环形频谱',
code: 'RADIAL SPECTRUM',
glyph: '◉',
about: '360° 径向频谱柱、Lumi 发光或闭合环形波形，带低频脉冲环与峰值帽。',
w: 340, h: 340, category: 'FREQUENCY',
},
beatPulse: {
    name: '节拍脉冲',
    code: 'BEAT PULSE',
    glyph: '◎',
    about: '跟随节拍检测扩散的脉冲环，带 BPM 与拍内相位显示。',
    w: 320, h: 260, category: 'RHYTHM',
  },
  circularScope: {
    name: '环形示波器',
    code: 'CIRCULAR SCOPE',
    glyph: '◯',
    about: '把左右声道波形卷成圆形声场，适合做中心视觉。',
    w: 340, h: 340, category: 'TIME DOMAIN',
  },
  chladni: {
    name: '克拉尼图形',
    code: 'CHLADNI FIGURE',
    glyph: '◈',
    about: '用近似克拉尼方程模拟方形板上的沙粒驻波图形，随振幅与节拍扰动。',
    w: 420, h: 420, category: 'PHYSICS',
  },
};

export const MODULE_ORDER = [
  'levels', 'loudness', 'dial', 'scope', 'lissajous', 'spectrum',
  'phase', 'rhythm', 'dynamics', 'spectrogram', 'stereometer',
  'waveform', 'pianoRoll', 'midiOC', 'flPlaylist', 'harmony', 'drumStep',
'peakSlope', 'stereoField',
'bandRings', 'peakSpectrum', 'proSpectrum', 'radialSpectrum', 'beatPulse', 'circularScope', 'chladni', 'basicInfo',
];

let _id = 0;
export function uid(prefix = 'm') {
  _id += 1;
  return `${prefix}_${Date.now().toString(36)}_${_id.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// ── 模块位置 / 尺寸规则（ToDo 16 / 18）──────────────────
// 模块最多一半面积移出舞台；旋转后的模块按「旋转外接框」计算可见面积。
// 模块可以放大到 1.5× 舞台（ToDo 18）：这时「一半面积」改成「舞台面积的一半」，
// 否则 150%×150% 的模块在舞台上最多只能露出 44.4%，永远无法满足原规则。
export const MODULE_MIN_VISIBLE = 0.5;
export const MAX_MODULE_W = STAGE_W * 1.5;
export const MAX_MODULE_H = STAGE_H * 1.5;

function moduleFootprint(mod) {
  const rot = (Number(mod.rotation) || 0) * Math.PI / 180;
  const cos = Math.abs(Math.cos(rot));
  const sin = Math.abs(Math.sin(rot));
  const bw = mod.w * cos + mod.h * sin;
  const bh = mod.w * sin + mod.h * cos;
  return { bw, bh, cx: mod.x + mod.w / 2, cy: mod.y + mod.h / 2 };
}

function moduleVisibleArea(mod) {
  const { bw, bh, cx, cy } = moduleFootprint(mod);
  const ox = Math.max(0, Math.min(cx + bw / 2, STAGE_W) - Math.max(cx - bw / 2, 0));
  const oy = Math.max(0, Math.min(cy + bh / 2, STAGE_H) - Math.max(cy - bh / 2, 0));
  return ox * oy;
}

/** 可见面积的目标：外接框面积的 50%，但外接框比舞台大时改为舞台面积的 50% */
export function moduleVisibleTarget(mod) {
  const { bw, bh } = moduleFootprint(mod);
  return MODULE_MIN_VISIBLE * Math.min(bw * bh, STAGE_W * STAGE_H);
}

/** 模块（含旋转外接框）落在舞台内的面积比例，0..1 */
export function moduleVisibleFraction(mod) {
  const { bw, bh } = moduleFootprint(mod);
  return moduleVisibleArea(mod) / Math.max(1, bw * bh);
}

/** 是否满足可见面积要求（ToDo 16 + 18 的合并规则） */
export function moduleVisibleEnough(mod) {
  return moduleVisibleArea(mod) >= moduleVisibleTarget(mod) - 1e-6;
}

/** 只夹 x 或 y：另一轴不变，让可见面积达到目标 */
export function clampModuleAxis(mod, axis, value) {
  const { bw, bh, cx, cy } = moduleFootprint(mod);
  const isX = axis === 'x';
  const size = isX ? bw : bh;
  const stage = isX ? STAGE_W : STAGE_H;
  const otherSize = isX ? bh : bw;
  const otherStage = isX ? STAGE_H : STAGE_W;
  const otherCenter = isX ? cy : cx;
  const otherOverlap = Math.max(0, Math.min(otherCenter + otherSize / 2, otherStage) - Math.max(otherCenter - otherSize / 2, 0));
  const target = moduleVisibleTarget(mod);
  const needPx = otherOverlap <= 0.0001 ? size : Math.min(size, target / otherOverlap);
  // 这一轴至少要露出 needPx 像素（转成占外接框的比例 f）
  const f = Math.max(0, Math.min(1, needPx / Math.max(1, size)));
  const dim = isX ? mod.w : mod.h;
  const center = value + dim / 2;
  const minCenter = (f - 0.5) * size;
  const maxCenter = stage + (0.5 - f) * size;
  const clamped = Math.min(Math.max(center, minCenter), maxCenter);
  return clamped - dim / 2;
}

/** 同时夹 x/y：把位置约束在「舞台内可见面积达标」的范围内 */
export function clampModulePosition(mod, x, y) {
  const probe = { ...mod, x, y };
  probe.x = clampModuleAxis(probe, 'x', probe.x);
  probe.y = clampModuleAxis(probe, 'y', probe.y);
  probe.x = clampModuleAxis(probe, 'x', probe.x);
  return { x: probe.x, y: probe.y };
}

export function lerp(a, b, t) { return a + (b - a) * t; }
export function invLerp(a, b, v) { return (v - a) / (b - a); }
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
export function deg(rad) { return rad * 180 / Math.PI; }

export const SCHEME_COLORS = ['#FF4F8B', '#37D8FF', '#FFB454', '#A67CFF'];

export function isHexColor(value) {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(String(value || '').trim());
}

export function hexToRgb(hex) {
  const s = String(hex || '').replace('#', '').trim();
  if (s.length === 3) {
    return {
      r: parseInt(s[0] + s[0], 16),
      g: parseInt(s[1] + s[1], 16),
      b: parseInt(s[2] + s[2], 16),
    };
  }
  const n = parseInt(s.padEnd(6, '0').slice(0, 6), 16);
  if (!Number.isFinite(n)) return { r: 255, g: 79, b: 139 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const h = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

/** Alpha stored in the optional 4th byte of #RRGGBBAA; 1 for plain hex. */
export function hexAlpha(hex) {
  const s = String(hex || '').replace('#', '').trim();
  if (s.length !== 8) return 1;
  const a = parseInt(s.slice(6, 8), 16);
  return Number.isFinite(a) ? a / 255 : 1;
}

export function withAlpha(hex, alpha = 1) {
  const a = clamp(Number(alpha), 0, 1);
  const base = String(hex || '').replace('#', '').trim();
  const rgb = base.length === 3 ? base.split('').map((c) => c + c).join('') : base.slice(0, 6);
  if (a >= 0.9995) return `#${rgb.toUpperCase()}`;
  return `#${rgb.toUpperCase()}${Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase()}`;
}

export function rgba(hex, a = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a * hexAlpha(hex)})`;
}

export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  const mixed = rgbToHex(lerp(A.r, B.r, t), lerp(A.g, B.g, t), lerp(A.b, B.b, t));
  return withAlpha(mixed, lerp(hexAlpha(a), hexAlpha(b), t));
}

export function resolveThemeColors(settings = {}) {
  const bg = isHexColor(settings.themeBg) ? settings.themeBg : '#07050a';
  const windowColor = isHexColor(settings.themeWindow) ? settings.themeWindow : '#171020';
  const text = isHexColor(settings.themeText) ? settings.themeText : '#f7eef3';
  const chartBase = isHexColor(settings.themeChart) ? settings.themeChart : '#ff4f8b';
  const follow = settings.themeChartFollow || 'custom';
  const chart = follow === 'bg' ? bg : follow === 'primary' ? windowColor : follow === 'accent' ? text : chartBase;
  return { bg, window: windowColor, text, chart };
}

export const AUTOMATION_PROPERTIES = {
  text: {
    x: { label: 'X 偏移', min: -960, max: 960, step: 1, kind: 'number' },
    y: { label: 'Y 偏移', min: -540, max: 540, step: 1, kind: 'number' },
    size: { label: '字号', min: 8, max: 200, step: 1, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    fadeIn: { label: '淡入', min: 0, max: 10, step: 0.05, kind: 'number' },
    fadeOut: { label: '淡出', min: 0, max: 10, step: 0.05, kind: 'number' },
  },
  subtitle: {
    x: { label: 'X 偏移', min: -960, max: 960, step: 1, kind: 'number' },
    y: { label: 'Y 偏移', min: -540, max: 540, step: 1, kind: 'number' },
    size: { label: '字号', min: 8, max: 200, step: 1, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    fadeIn: { label: '淡入', min: 0, max: 10, step: 0.05, kind: 'number' },
    fadeOut: { label: '淡出', min: 0, max: 10, step: 0.05, kind: 'number' },
    lineGap: { label: '行间距', min: 0, max: 80, step: 1, kind: 'number' },
    scaleX: { label: '横向延展', min: 20, max: 400, step: 1, kind: 'number' },
    scaleY: { label: '纵向延展', min: 20, max: 400, step: 1, kind: 'number' },
  },
  effect: {
    amount: { label: '强度', min: 0, max: 100, step: 1, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    direction: { label: '色差方向（度）', min: -360, max: 360, step: 1, kind: 'number' },
    jitter: { label: '抖动频率', min: 0, max: 100, step: 1, kind: 'number' },
    tear: { label: '撕裂强度', min: 0, max: 100, step: 1, kind: 'number' },
    noise: { label: '噪点密度', min: 0, max: 100, step: 1, kind: 'number' },
    sensitivity: { label: '随音频敏感度', min: 0, max: 300, step: 1, kind: 'number' },
    scan: { label: '扫描线', min: 0, max: 100, step: 1, kind: 'number' },
    border: { label: '边框抖动', min: 0, max: 100, step: 1, kind: 'number' },
  },
  intro: {
    blur: { label: 'Blur', min: 0, max: 100, step: 1, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  color: {
    bg: { label: '背景色', min: 0, max: 1, kind: 'color' },
    primary: { label: '窗口颜色', min: 0, max: 1, kind: 'color' },
    accent: { label: '字符颜色', min: 0, max: 1, kind: 'color' },
    ink: { label: '图表颜色', min: 0, max: 1, kind: 'color' },
    fadeIn: { label: '颜色淡入', min: 0, max: 10, step: 0.05, kind: 'number' },
    fadeOut: { label: '颜色淡出', min: 0, max: 10, step: 0.05, kind: 'number' },
  },
  bpm: {
    bpm: { label: 'BPM', min: 1, max: 300, step: 0.01, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  genre: {
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  mash: {
    x: { label: 'X 偏移', min: -960, max: 960, step: 1, kind: 'number' },
    y: { label: 'Y 偏移', min: -540, max: 540, step: 1, kind: 'number' },
    sizeTitle: { label: '标题字号', min: 6, max: 240, step: 1, kind: 'number' },
    sizeAuthor: { label: '作者字号', min: 6, max: 240, step: 1, kind: 'number' },
    sizeOrigin: { label: '来源字号', min: 6, max: 240, step: 1, kind: 'number' },
    scaleX: { label: '横向延展', min: 20, max: 400, step: 1, kind: 'number' },
    scaleY: { label: '纵向延展', min: 20, max: 400, step: 1, kind: 'number' },
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  flash: {
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  tint: {
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  fade: {
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  batch: {
    opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
  },
  modfx: {
    opacity: { label: '全局透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    bgOpacity: { label: '窗口透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    chartOpacity: { label: '图表透明度', min: 0, max: 1, step: 0.01, kind: 'number' },
    x: { label: 'X 坐标', min: 0, max: 1920, step: 1, kind: 'number' },
    y: { label: 'Y 坐标', min: 0, max: 1080, step: 1, kind: 'number' },
    rotation: { label: '旋转（度）', min: -180, max: 180, step: 1, kind: 'number' },
  },
};

export function automationValueAt(keys, relativeTime, fallback, kind = 'number') {
  if (!Array.isArray(keys) || !keys.length) return fallback;
  const sorted = keys.slice().sort((a, b) => a.t - b.t);
  const t = Math.max(0, Number(relativeTime) || 0);
  if (t <= sorted[0].t) return sorted[0].v;
  if (t >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1].v;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t < a.t || t > b.t) continue;
    const span = Math.max(0.0001, b.t - a.t);
    const mix = (t - a.t) / span;
    if (kind === 'color') return mixHex(a.v, b.v, mix);
    return Number(a.v) + (Number(b.v) - Number(a.v)) * mix;
  }
  return fallback;
}

export function lighten(hex, amount = 0.2) {
  return withAlpha(mixHex(hex, '#ffffff', amount), hexAlpha(hex));
}

export function darken(hex, amount = 0.2) {
  return withAlpha(mixHex(hex, '#000000', amount), hexAlpha(hex));
}

export function rgbString(rgb, a = 1) {
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
}

export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function formatTime(sec, withMs = true) {
  sec = Math.max(0, Number(sec) || 0);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${withMs ? '.' + String(ms).padStart(3, '0') : ''}`;
}

export function formatShortTime(sec) {
  sec = Math.max(0, Number(sec) || 0);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatTC(sec, fps = 60) {
  sec = Math.max(0, Number(sec) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const f = Math.min(fps - 1, Math.floor((sec % 1) * fps));
  return [h, m, s, f].map((v) => String(v).padStart(2, '0')).join(':');
}

export function humanBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 100 ? 0 : 1)} ${units[i]}`;
}

export function roundRect(ctx, x, y, w, h, r = 0) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * measureText 结果按 (ctx, font, text) 缓存：同一字符串在同一字号下
 * 不要反复测量，长列表与谱线标签的量很大。
 */
const _measureWidthCache = new WeakMap();
export function measureTextCached(ctx, text) {
  let map = _measureWidthCache.get(ctx);
  if (!map) {
    map = new Map();
    _measureWidthCache.set(ctx, map);
  }
  const key = `${ctx.font}|${text}`;
  let width = map.get(key);
  if (width === undefined) {
    width = ctx.measureText(text).width;
    if (map.size > 900) map.clear();
    map.set(key, width);
  }
  return width;
}

export function spacedText(ctx, text, x, y, spacing = 1, align = 'left') {
  const chars = Array.from(text);
  let total = 0;
  const widths = chars.map((c) => {
    const w = measureTextCached(ctx, c);
    total += w + spacing;
    return w;
  });
  total -= spacing;
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, y);
    cx += widths[i] + spacing;
  }
  return total;
}

export function fitCanvasText(ctx, text, maxWidth, startSize = 20, minSize = 8, font = '') {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${font} ${size}px "Bahnschrift", "Segoe UI", sans-serif`;
    if (measureTextCached(ctx, text) <= maxWidth) break;
    size -= 1;
  }
  return size;
}

export function safeParse(json, fallback) {
  try { return JSON.parse(json) ?? fallback; } catch { return fallback; }
}

export function safeStore(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function safeRead(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function debounce(fn, ms = 200) {
  let handle = 0;
  const wrapped = (...args) => {
    clearTimeout(handle);
    handle = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => { clearTimeout(handle); fn(...args); };
  return wrapped;
}

export function createModule(type, overrides = {}) {
  const def = MODULE_DEFS[type];
  if (!def) throw new Error(`Unknown module type: ${type}`);
  return {
    id: uid(type),
    type,
    x: 40, y: 40,
    w: def.w, h: def.h,
    color: null,
    opacity: 1,
    bgOpacity: 1,
    chartOpacity: 1,
    rotation: 0,
    hidden: false,
    title: null,
    ...overrides,
  };
}

function m(type, x, y, w, h, extra = {}) {
  return createModule(type, { x, y, w, h, ...extra });
}

export function makeStudioLayout() {
  return [
    m('levels', 24, 24, 160, 165, { title: 'VU METERS' }),
    m('loudness', 196, 24, 330, 165, { title: 'LOUDNESS · LUFS-S' }),
    m('dial', 538, 24, 170, 165, { title: 'VU / DIAL' }),
    m('scope', 720, 24, 390, 165, { title: 'OSCILLOSCOPE · BOTH' }),
    m('lissajous', 1122, 24, 350, 165, { title: 'LISSAJOUS · X-Y' }),
    m('lissajous', 1484, 24, 412, 165, { title: 'LISSAJOUS · WIDE' }),

    m('scope', 24, 201, 370, 210, { title: 'OSCILLOSCOPE · L' }),
    m('scope', 406, 201, 370, 210, { title: 'OSCILLOSCOPE · R' }),
    m('spectrum', 788, 201, 430, 210),
    m('phase', 1230, 201, 240, 210),
    m('rhythm', 1482, 201, 414, 210),

    m('dynamics', 24, 423, 200, 240),
    m('spectrogram', 236, 423, 400, 240),
    m('stereometer', 648, 423, 350, 240),
    m('waveform', 1010, 423, 440, 240),
    m('pianoRoll', 1462, 423, 434, 240),

    m('peakSlope', 24, 675, 600, 190),
    m('stereoField', 24, 877, 600, 179),
  ];
}

export function makeScopeLayout() {
  return [
    m('levels', 24, 24, 164, 1032),
    m('scope', 200, 24, 820, 520, { title: 'MAIN OSCILLOSCOPE' }),
    m('lissajous', 1032, 24, 864, 520, { title: 'VECTOR SCOPE' }),
    m('spectrum', 200, 556, 1100, 500),
    m('waveform', 1312, 556, 584, 240),
    m('stereometer', 1312, 808, 584, 248),
  ];
}

export function makeMinimalLayout() {
  return [
    m('loudness', 24, 24, 380, 160),
    m('levels', 416, 24, 170, 160),
    m('waveform', 24, 900, 1872, 156),
    m('scope', 24, 420, 1872, 468, { title: 'OSCILLOSCOPE · CINEMATIC' }),
  ];
}

export const LAYOUT_PRESETS = {
  studio: { label: 'STUDIO', make: makeStudioLayout },
  scope: { label: 'SCOPE', make: makeScopeLayout },
  minimal: { label: 'MINIMAL', make: makeMinimalLayout },
};

export const DEFAULT_SETTINGS = {
  accent: '#ff4f8b',
  accentAlpha: 1,
  glow: 45,
  bgMode: 'plasma',
  bgColor: '#1a0b22',
  bgColorAlpha: 1,
  bgMotion: 'kenburns',
  bgMotionAmount: 35,
  bgMotionSpeed: 100,
  bgMotionDirection: 'auto',
  uiScale: 100,
  previewFps: 60,
  previewVsync: true,
  fftSize: 8192,
  hardwareAuto: true,
  renderArchitecture: 'adaptive',
  computeArchitecture: 'deferred',
  cpuBudget: 100,
  gpuBudget: 100,
  memBudget: 80,
  vramBudget: 80,
  exportFadeIn: 0,
  exportFadeOut: 0,
  exportPulse: 0,
  uiTheme: 'neon',
  uiMode: 'auto',
  uiFont: 'default',
  language: 'zh-CN',
  themeBg: '#07050a',
  themeWindow: '#171020',
  themeText: '#f7eef3',
  themeChart: '#ff4f8b',
  themeChartFollow: 'custom',
  savePath: '',
  exportPath: '',
  timelineOpen: true,
  bgDim: 35,
  bgBlur: 6,
  bgContain: false,
  bgEnergy: 70,
  rendererMode: 'gpu',
  sensitivity: 100,
  smoothing: 78,
  watermark: true,
  scanlines: true,
  sfx: true,
  sfxVolume: 55,
  // 常驻特效：设置里开一次，整段画面持续带这个效果，不必挂动画动作。
  chromaShake: false,
  chromaShakeAmount: 40,
  chromaShakeDirection: 0,
  chromaShakeThreshold: 22,
  chromaShakeJitter: 45,
  chromaShakeTear: 25,
  chromaShakeNoise: 18,
  chromaShakeScan: 30,
  chromaShakeBorder: 20,
  // 每个子效果都能单独关掉，不只是调烈度
  chromaShakeJitterOn: true,
  chromaShakeTearOn: true,
  chromaShakeNoiseOn: true,
  chromaShakeScanOn: true,
  chromaShakeBorderOn: true,
  chromaShakeSplit: 'rg',
  chromaShakeSpread: 0,
  snap: true,
  editing: true,
  autoSave: true,
  autoSaveInterval: 360,
  profiler: false,
  restoreAutosave: false,
  autoUpdate: false,
  updateChannel: 'canary',
  volume: 78,
  loop: false,
  preset: 'studio',
};

export const EXPORT_QUALITIES = {
  720: { label: '720P', w: 1280, h: 720 },
  1080: { label: '1080P', w: 1920, h: 1080 },
  1440: { label: '2K', w: 2560, h: 1440 },
  2160: { label: '4K', w: 3840, h: 2160 },
};

export function deepClone(v) {
  return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v));
}

export function normalizeHexInput(value, fallback = '#FF4F8B') {
  let s = String(value || '').trim();
  if (!s.startsWith('#')) s = '#' + s;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) s = '#' + s.slice(1).split('').map((c) => c + c).join('');
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{8}$/.test(s)) {
    const base = s.slice(0, 7).toUpperCase();
    const alpha = s.slice(7).toUpperCase();
    return alpha === 'FF' ? base : `${base}${alpha}`;
  }
  return fallback;
}

export function getTypeActive(modules, type) {
  return modules.some((mod) => mod.type === type && !mod.hidden);
}

export function getTypeCount(modules, type) {
  return modules.reduce((acc, mod) => acc + (mod.type === type ? 1 : 0), 0);
}

export function computeDataURLSize(dataUrl) {
  return Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
}
