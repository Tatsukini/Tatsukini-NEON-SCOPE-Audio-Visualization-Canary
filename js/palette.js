// Copyright (C) 2026 Tatsukini
// js/palette.js — 专辑封面取色（A4）
// 纯函数式颜色提取：把封面缩到 64×64，统计 4bit/通道的颜色桶，
// 按「面积 × 饱和度 × 亮度」评分选出主色，再用最小色距挑出 3–5 个分散颜色。
// 不依赖应用状态；返回十六进制数组，第 1 个通常是最有辨识度的强调色。

function toHex(r, g, b) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

function colorStats(c) {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const sat = max > 0 ? (max - min) / max : 0;
  const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  return { ...c, sat, lum };
}

function colorDistance(a, b) {
  // 感知加权（redmean）近似，比纯 RGB 欧氏距离更接近人眼
  const rm = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

/**
 * 从已绘制的 canvas 提取主色。
 * @param {HTMLCanvasElement} canvas
 * @param {number} count 想要的颜色数（3–5）
 * @returns {string[]} 十六进制颜色，第 1 个为强调色候选
 */
export function extractPaletteFromCanvas(canvas, count = 5) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !canvas.width || !canvas.height) return [];
  let data;
  try { data = ctx.getImageData(0, 0, canvas.width, canvas.height).data; }
  catch { return []; }
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 120) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max < 20 || min > 242) continue; // 纯黑 / 纯白不是有用的主题色
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let e = buckets.get(key);
    if (!e) { e = { r: 0, g: 0, b: 0, n: 0 }; buckets.set(key, e); }
    e.r += r; e.g += g; e.b += b; e.n += 1;
  }
  let candidates = [];
  for (const e of buckets.values()) {
    const c = colorStats({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n });
    if (c.n < 2) continue;
    // 面积是基础，但很灰/很暗/过曝的桶降权，避免整张图只挑出背景色
    const chroma = 0.32 + c.sat * 1.28;
    const lumWeight = 0.5 + (1 - Math.abs(c.lum - 0.52)) * 0.85;
    c.score = Math.pow(c.n, 0.55) * chroma * lumWeight;
    candidates.push(c);
  }
  if (!candidates.length) return [];
  candidates.sort((a, b) => b.score - a.score);

  const target = Math.max(1, Math.min(8, count));
  // 第 1 个颜色要当强调色：单独按「饱和度 × 面积^0.18 × 亮度适中性」挑，
  // 避免面积最大的暗背景块 / 灰块抢到 accent。
  const vividPool = candidates.filter((c) => c.sat >= 0.28 && c.lum >= 0.2 && c.lum <= 0.9);
  const accent = (vividPool.length ? vividPool : candidates).reduce((best, c) => {
    const v = c.sat * Math.pow(c.n, 0.18) * (1 - Math.abs(c.lum - 0.54) * 0.9);
    return v > best.v ? { c, v } : best;
  }, { c: candidates[0], v: -1 }).c;
  // 再优先拿与已选颜色距离足够大的桶
  const picked = [accent];
  const minDistance = 78;
  for (const c of candidates) {
    if (picked.every((p) => colorDistance(p, c) >= minDistance)) picked.push(c);
    if (picked.length >= target) break;
  }
  // 颜色种类不足时放宽距离补齐
  if (picked.length < target) {
    for (const c of candidates) {
      if (picked.includes(c)) continue;
      picked.push(c);
      if (picked.length >= target) break;
    }
  }
  // 最后再放一个最暗色，方便调用方推导背景色（只有需要时才用到）
  const darkest = candidates.reduce((best, c) => (c.lum < best.lum && c.lum > 0.02 ? c : best), candidates[0]);
  if (darkest && picked.every((p) => colorDistance(p, darkest) > 24) && picked.length < target + 1) picked.push(darkest);
  return picked.map((c) => toHex(c.r, c.g, c.b));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('封面图片加载失败'));
    img.src = src;
  });
}

/**
 * 从图片 URL / dataURL 提取主色。
 * @param {string} src
 * @param {number} count
 */
export async function extractCoverPalette(src, count = 5) {
  if (!src) throw new Error('没有可用的封面');
  const img = await loadImage(src);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) throw new Error('封面尺寸无效');
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('浏览器不支持取色');
  const side = Math.min(iw, ih);
  ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, size, size);
  const colors = extractPaletteFromCanvas(canvas, count);
  if (!colors.length) throw new Error('封面里没有提取到可用颜色');
  return colors;
}
