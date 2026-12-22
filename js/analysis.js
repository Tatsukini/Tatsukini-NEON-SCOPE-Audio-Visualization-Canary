// Copyright (C) 2026 Tatsukini
// js/analysis.js — 离线音频分析（给插件 API / 节拍与 Drop 插件用）
//
// 不依赖 DOM / WebAudio 节点，只要传入 AudioBuffer 或 { duration, sampleRate, numberOfChannels, getChannelData } 即可。
// 返回：
//   bpm / beatOffset / beats[]      — 自动 BPM 与拍点网格
//   onsets[] / onsetTimes          — 瞬态/起音时间（秒）
//   energy / rms                   — 归一化整体能量包络（按 hop 采样）
//   bands { low, mid, high }       — 低/中/高频能量包络（归一化）
//   drops[] { time, strength }     — 能量骤升点（drop / 高潮进入）
//   buildUps[] { start, end, strength } — drop 前的能量爬升段（build-up）
// 所有数组长度与 energy 一致；hop 秒数在 hopSeconds 中。

const clampNum = (v, a, b) => (v < a ? a : v > b ? b : v);

function percentile(values, p) {
  if (!values.length) return 1;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const idx = clampNum(Math.round((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[idx] || 1e-9;
}

function smoothSeries(values, radius) {
  const n = values.length;
  const out = new Float32Array(n);
  if (radius <= 0) { out.set(values); return out; }
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) {
      sum += values[j]; count += 1;
    }
    out[i] = sum / Math.max(1, count);
  }
  return out;
}

function estimateBpm(onsetEnv, fps) {
  const n = onsetEnv.length;
  if (n < 16) return { bpm: 0, lagFrames: 0 };
  const minLag = Math.max(4, Math.round((60 / 200) * fps));
  const maxLag = Math.min(Math.floor(n / 2), Math.round((60 / 60) * fps));
  let best = { lag: 0, score: -Infinity };
  const lagScores = new Map();
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0, count = 0;
    for (let i = 0; i + lag < n; i += 1) {
      sum += onsetEnv[i] * onsetEnv[i + lag];
      count += 1;
    }
    if (!count) continue;
    const norm = sum / count;
    const bpm = (60 * fps) / lag;
    // 轻微先验：常见歌曲集中在 90–150；避免把半拍/双拍选走
    const prior = 0.72 + 0.5 * Math.exp(-Math.pow((bpm - 120) / 46, 2));
    const score = norm * prior;
    lagScores.set(lag, score);
    if (score > best.score) best = { lag, score };
  }
  if (!best.lag || !(best.score > 1e-6)) return { bpm: 0, lagFrames: 0 };
  // 抛物线插值：整数帧 lag 的量化误差（46.9fps 下约 ±2 BPM）用邻域得分修正
  const sPrev = lagScores.get(best.lag - 1);
  const sCur = lagScores.get(best.lag);
  const sNext = lagScores.get(best.lag + 1);
  let refinedLag = best.lag;
  if (Number.isFinite(sPrev) && Number.isFinite(sNext) && Number.isFinite(sCur)) {
    const denom = sPrev - 2 * sCur + sNext;
    if (Math.abs(denom) > 1e-9) refinedLag = best.lag + clampNum(0.5 * (sPrev - sNext) / denom, -0.5, 0.5);
  }
  let bpm = (60 * fps) / refinedLag;
  let lag = refinedLag;
  while (bpm < 76 && lag * 2 <= maxLag * 2) { lag *= 2; bpm *= 2; }
  while (bpm > 180) { lag /= 2; bpm /= 2; }
  return { bpm: Math.round(bpm * 10) / 10, lagFrames: Math.max(1, Math.round(lag)) };
}

function pickBeatPhase(onsetEnv, lagFrames) {
  if (!lagFrames) return 0;
  const n = onsetEnv.length;
  let bestPhase = 0, bestScore = -Infinity;
  for (let phase = 0; phase < lagFrames; phase += 1) {
    let score = 0;
    for (let k = phase; k < n; k += lagFrames) {
      const a = onsetEnv[k] || 0;
      const b = k > 0 ? onsetEnv[k - 1] || 0 : 0;
      const c = k + 1 < n ? onsetEnv[k + 1] || 0 : 0;
      score += a + b * 0.4 + c * 0.4;
    }
    if (score > bestScore) { bestScore = score; bestPhase = phase; }
  }
  return bestPhase;
}

/**
 * 分析一个 AudioBuffer（或同形对象）。
 * @param {AudioBuffer|{duration:number,sampleRate:number,numberOfChannels:number,getChannelData:(i:number)=>Float32Array}} buffer
 * @param {{ hop?: number }} [options]
 */
export function analyzeAudioBuffer(buffer, options = {}) {
  if (!buffer || typeof buffer.getChannelData !== 'function') throw new Error('需要 AudioBuffer 才能分析');
  const sampleRate = Number(buffer.sampleRate) || 48000;
  const channels = Math.max(1, Number(buffer.numberOfChannels) || 1);
  const left = buffer.getChannelData(0);
  const right = channels > 1 ? buffer.getChannelData(1) : left;
  const length = Math.min(left.length, right.length);
  if (!length) throw new Error('音频为空，无法分析');
  const hop = Math.max(256, Math.round(Number(options.hop) || 1024));
  const frames = Math.max(1, Math.floor(length / hop));
  const fps = sampleRate / hop;
  const duration = Number(buffer.duration) || length / sampleRate;

  const energyRaw = new Float32Array(frames);
  const lowRaw = new Float32Array(frames);
  const midRaw = new Float32Array(frames);
  const highRaw = new Float32Array(frames);
  const rmsRaw = new Float32Array(frames);
  const aLow = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
  const aMid = 1 - Math.exp((-2 * Math.PI * 2000) / sampleRate);
  let lp150 = 0, lp2000 = 0;

  for (let f = 0; f < frames; f += 1) {
    const from = f * hop;
    const to = from + hop;
    let sumMono = 0, sumLow = 0, sumMid = 0, sumHigh = 0, sumSq = 0;
    for (let i = from; i < to; i += 1) {
      const m = (left[i] + right[i]) * 0.5;
      lp150 += aLow * (m - lp150);
      lp2000 += aMid * (m - lp2000);
      const low = lp150;
      const mid = lp2000 - lp150;
      const high = m - lp2000;
      sumMono += Math.abs(m);
      sumLow += low * low;
      sumMid += mid * mid;
      sumHigh += high * high;
      sumSq += m * m;
    }
    rmsRaw[f] = Math.sqrt(sumSq / hop);
    energyRaw[f] = sumMono / hop;
    lowRaw[f] = Math.sqrt(sumLow / hop);
    midRaw[f] = Math.sqrt(sumMid / hop);
    highRaw[f] = Math.sqrt(sumHigh / hop);
  }

  const norm = (arr, p = 0.97) => {
    const ref = percentile(arr, p) || 1;
    const out = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i += 1) out[i] = clampNum(arr[i] / ref, 0, 1.4);
    return out;
  };
  const rms = norm(rmsRaw, 0.97);
  const energy = norm(energyRaw, 0.97);
  const low = norm(lowRaw, 0.97);
  const mid = norm(midRaw, 0.97);
  const high = norm(highRaw, 0.97);

  // 起音强度：整体能量 + 低频的上升沿（drop / kick 更容易体现在低频）
  const flux = new Float32Array(frames);
  for (let i = 1; i < frames; i += 1) {
    const e = energy[i] * 0.55 + low[i] * 0.45;
    const prev = energy[i - 1] * 0.55 + low[i - 1] * 0.45;
    flux[i] = Math.max(0, e - prev);
  }
  const fluxSmooth = smoothSeries(flux, 1);
  const fluxRef = percentile(fluxSmooth, 0.98) || 1;
  const onsetEnv = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) onsetEnv[i] = clampNum(fluxSmooth[i] / fluxRef, 0, 1.6);

  // 瞬态点（onsets）
  const onsetTimes = [];
  const onsetMean = (() => { let s = 0; for (let i = 0; i < frames; i += 1) s += onsetEnv[i]; return s / Math.max(1, frames); })();
  const onsetMinGap = Math.max(2, Math.round(0.08 * fps));
  let lastOnset = -999;
  for (let i = 1; i < frames - 1; i += 1) {
    if (onsetEnv[i] > onsetMean * 1.8 + 0.08 && onsetEnv[i] >= onsetEnv[i - 1] && onsetEnv[i] >= onsetEnv[i + 1] && i - lastOnset >= onsetMinGap) {
      onsetTimes.push(Math.round((i / fps) * 1000) / 1000);
      lastOnset = i;
    }
  }

  // 自动 BPM 与拍点；如果工程里有 MIDI 的已知 BPM（bpmHint），优先采用它，拍点相位仍由音频瞬态决定
  const hint = Number(options.bpmHint);
  const hasHint = Number.isFinite(hint) && hint >= 40 && hint <= 240;
  const bpmInfo = hasHint
    ? { bpm: Math.round(hint * 10) / 10, lagFrames: Math.max(1, Math.round((60 / hint) * fps)) }
    : estimateBpm(onsetEnv, fps);
  let bpm = bpmInfo.bpm;
  const lagFrames = bpmInfo.lagFrames;
  const bpmSource = hasHint ? 'midi' : (bpm > 0 ? 'auto' : 'none');
  let beatOffset = 0;
  const beats = [];
  if (bpm > 0 && lagFrames > 0) {
    const phase = pickBeatPhase(onsetEnv, lagFrames);
    beatOffset = Math.round((phase / fps) * 1000) / 1000;
    const beatLen = 60 / bpm;
    // 用拍长推进，避免帧取整误差累积
    for (let t = beatOffset; t <= duration + 0.001; t += beatLen) beats.push(Math.round(t * 1000) / 1000);
  }

  // Drop：0.5s 平滑后的能量，相对前 3 秒均值明显抬升，且是 ±1.5 秒内的局部峰值。
  // 实测（demo 4:42）能落在段落进入处（35/108/157/193/204/249/258/266/275s…），而不是每一拍都报。
  const smoothEnergy = smoothSeries(energy, Math.max(1, Math.round(0.25 * fps)));
  const findDrops = ({ minEnergy, minRise, localRadius, gap, prior }) => {
    const dropWin = Math.max(8, Math.round(prior * fps));
    const local = Math.max(2, Math.round(localRadius * fps));
    const out = [];
    let last = -999;
    for (let i = dropWin; i < frames - 1; i += 1) {
      if (smoothEnergy[i] < minEnergy) continue;
      let isMax = true;
      for (let j = Math.max(0, i - local); j <= Math.min(frames - 1, i + local); j += 1) {
        if (smoothEnergy[j] > smoothEnergy[i] + 1e-9) { isMax = false; break; }
      }
      if (!isMax) continue;
      let prev = 0;
      for (let j = i - dropWin; j < i; j += 1) prev += smoothEnergy[j];
      prev /= dropWin;
      const rise = smoothEnergy[i] - prev;
      // 峰值常滞后于真正的落点（drop 后能量维持高位）；回退到能量越过
      // 「基线 + 35% 抬升」的起点作为触发时间，避免动作晚 1 秒以上。
      let triggerI = i;
      for (let j = Math.max(dropWin, i - local); j < i; j += 1) {
        if (smoothEnergy[j] >= prev + rise * 0.35) { triggerI = j; break; }
      }
      const dropTime = triggerI / fps;
      if (rise > minRise && dropTime - last > gap) {
        out.push({
          time: Math.round(dropTime * 100) / 100,
          strength: Math.round(clampNum(rise / 0.3, 0.15, 1) * 100) / 100,
          rise: Math.round(rise * 1000) / 1000,
          energy: Math.round(smoothEnergy[i] * 100) / 100,
        });
        last = dropTime;
      }
    }
    return out;
  };
  let drops = findDrops({ minEnergy: 0.6, minRise: 0.18, localRadius: 1.5, gap: 6, prior: 3 });
  if (!drops.length) drops = findDrops({ minEnergy: 0.45, minRise: 0.1, localRadius: 2, gap: 5, prior: 3 });
  if (!drops.length) drops = findDrops({ minEnergy: 0.35, minRise: 0.06, localRadius: 2, gap: 4, prior: 3 });
  if (!drops.length) drops = findDrops({ minEnergy: 0.28, minRise: 0.025, localRadius: 0.9, gap: 4, prior: 2.5 });

  // Build-up：每个 drop 之前 6 秒内能量最低点 → drop 的爬升段
  const buildUps = [];
  for (const drop of drops) {
    const endI = Math.min(frames - 1, Math.round(drop.time * fps));
    const back = Math.max(0, endI - Math.round(6 * fps));
    let minI = endI;
    for (let i = endI - 1; i >= back; i -= 1) {
      if (smoothEnergy[i] < smoothEnergy[minI]) minI = i;
    }
    const rise = smoothEnergy[endI] - smoothEnergy[minI];
    if (endI - minI >= Math.max(4, Math.round(0.7 * fps)) && rise > 0.1) {
      buildUps.push({
        start: Math.round((minI / fps) * 100) / 100,
        end: drop.time,
        strength: Math.round(clampNum(rise / 0.28, 0.15, 1) * 100) / 100,
      });
    }
  }

  return {
    version: 1,
    duration,
    sampleRate,
    hop,
    hopSeconds: hop / sampleRate,
    fps,
    bpm,
    bpmSource,
    beatOffset,
    beats,
    onsets: onsetTimes,
    onsetEnv,
    energy,
    rms,
    bands: { low, mid, high },
    drops,
    buildUps,
  };
}
