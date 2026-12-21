// Copyright (C) 2026 Tatsukini
import { EXPORT_QUALITIES } from './core.js';

/**
 * 把 AudioBuffer 重采样到目标采样率。采样率一致时直接返回原 buffer。
 * 升采样只是插值模拟，不会凭空多出高频细节。
 */
export async function resampleBuffer(buffer, sampleRate) {
  const target = Math.max(8000, Math.round(Number(sampleRate) || buffer.sampleRate));
  if (target === buffer.sampleRate) return buffer;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return buffer;
  const length = Math.max(1, Math.ceil(buffer.duration * target));
  const offline = new Offline(Math.min(8, Math.max(2, buffer.numberOfChannels)), length, target);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start(0);
  return offline.startRendering();
}

/** 伪杜比：把立体声矩阵铺到 6 声道（模拟，不是真 Dolby 编码）。 */
function upmixToSix(source) {
  const length = source.length;
  const out = new Float32Array(length * 6);
  const l = source.getChannelData(0);
  const r = source.numberOfChannels > 1 ? source.getChannelData(1) : l;
  for (let i = 0; i < length; i += 1) {
    const a = l[i];
    const b = r[i];
    const base = i * 6;
    out[base] = a;                 // L
    out[base + 1] = b;             // R
    out[base + 2] = (a + b) * 0.5; // C
    out[base + 3] = (a + b) * 0.25; // LFE
    out[base + 4] = a;             // SL
    out[base + 5] = b;             // SR
  }
  return out;
}

/** 把 AudioBuffer 编成 WAV（16 / 24 bit 整数或 32 bit 浮点）。 */
export function encodeWav(buffer, { bitDepth = '24', channels = 2 } = {}) {
  const wantSix = Number(channels) === 6;
  const ch = wantSix ? 6 : Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const depth = bitDepth === '32f' ? 32 : bitDepth === '16' ? 16 : 24;
  const bytesPerSample = depth === 16 ? 2 : depth === 24 ? 3 : 4;
  const blockAlign = ch * bytesPerSample;
  const dataSize = frames * blockAlign;
  const out = new DataView(new ArrayBuffer(44 + dataSize));
  const writeStr = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) out.setUint8(offset + i, text.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  out.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, depth === 32 ? 3 : 1, true); // 3 = IEEE float
  out.setUint16(22, ch, true);
  out.setUint32(24, buffer.sampleRate, true);
  out.setUint32(28, buffer.sampleRate * blockAlign, true);
  out.setUint16(32, blockAlign, true);
  out.setUint16(34, depth, true);
  writeStr(36, 'data');
  out.setUint32(40, dataSize, true);

  // 逐样本直接取通道值，不再预先展开 6 声道中间数组：
  // 96 kHz × 6 声道 × 4 分钟的中间数组各占 600 MB 以上，会把渲染进程拖死。
  const srcL = buffer.getChannelData(0);
  const srcR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : srcL;
  const srcCh = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
  const sampleAt = (c, i) => {
    if (wantSix) {
      switch (c) {
        case 0: return srcL[i] || 0;
        case 1: return srcR[i] || 0;
        case 2: return ((srcL[i] || 0) + (srcR[i] || 0)) * 0.5;
        case 3: return ((srcL[i] || 0) + (srcR[i] || 0)) * 0.25;
        case 4: return srcL[i] || 0;
        default: return srcR[i] || 0;
      }
    }
    const data = srcCh[Math.min(c, srcCh.length - 1)];
    return data ? data[i] || 0 : 0;
  };

  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < ch; c += 1) {
      const raw = Math.max(-1, Math.min(1, sampleAt(c, i)));
      if (depth === 16) {
        out.setInt16(offset, raw < 0 ? raw * 0x8000 : raw * 0x7fff, true);
      } else if (depth === 24) {
        const v = Math.round(raw < 0 ? raw * 0x800000 : raw * 0x7fffff);
        out.setUint8(offset, v & 0xff);
        out.setUint8(offset + 1, (v >> 8) & 0xff);
        out.setUint8(offset + 2, (v >> 16) & 0xff);
      } else {
        out.setFloat32(offset, raw, true);
      }
      offset += bytesPerSample;
    }
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function nextFrame(timeout = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, timeout);
  });
}

export function supportedMimeCandidates(format = 'webm', codec = '') {
  if (format === 'mp4') {
    return [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
    ];
  }
  if (codec === 'vp8') {
    return [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
  }
  if (codec === 'av1') {
    return [
      'video/webm;codecs=av01,opus',
      'video/webm;codecs=av01',
      'video/webm',
    ];
  }
  return [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
}

export function pickMime(format = 'webm', codec = '') {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of supportedMimeCandidates(format, codec)) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch { /* noop */ }
  }
  return '';
}

export function pickDirectMime(container = 'mp4', codec = 'h264') {
  if (container === 'webm') return pickMime('webm', codec);
  if (container === 'mp4' && codec === 'h264') return pickMime('mp4');
  return '';
}

const CONVERT_HEADROOM_BYTES = 512 * 1024 * 1024;

// FFmpeg conversion writes the uploaded WebM and the transcoded file side by
// side, so the temp drive needs roughly twice the media size plus headroom.
export function convertTempEstimate(bitrateMbps = 24, duration = 60, outputAudioKbps = 192) {
  const seconds = Math.max(0, Number(duration) || 0);
  const video = Math.max(1, Number(bitrateMbps) || 1) * 1_000_000;
  const audio = (192 + Math.max(64, Number(outputAudioKbps) || 192)) * 1000;
  return Math.ceil(((video * 2 + audio) / 8) * seconds + CONVERT_HEADROOM_BYTES);
}

function bytesLabel(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, Number(bytes) || 0);
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export function sanitizeFilename(name) {
  return String(name || 'neon-scope')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'neon-scope';
}

async function measureRefreshRate() {
  const samples = [];
  let last = performance.now();
  await new Promise((resolve) => {
    let count = 0;
    const step = (ts) => {
      samples.push(ts - last);
      last = ts;
      count += 1;
      if (count >= 14) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(resolve, 400);
  });
  const usable = samples.slice(2).sort((a, b) => a - b);
  const median = usable[Math.floor(usable.length / 2)] || 16.7;
  return Math.max(24, Math.min(240, 1000 / median));
}

function newLogId() {
  try {
    if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  } catch { /* noop */ }
  return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class VideoExporter {
  constructor({ visualizer, engine, onProgress, onLog, onNotice }) {
    this.onNotice = onNotice || (() => {});
    this.visualizer = visualizer;
    this.engine = engine;
    this.onProgress = onProgress || (() => {});
    this.onLog = onLog || (() => {});
    this.recorder = null;
    this.cancelled = false;
    this.active = false;
    this.clientLog = [];
    this.serverLog = [];
    this._convertAbort = null;
    this._convertLogId = '';
  }


  _log(line) {
    const text = String(line ?? '');
    if (!text) return;
    // 同步到原生日志窗口：250ms 批量合并，避免每条日志都发一次请求
    queueRemoteLog(text);
    for (const part of text.split(/\r?\n/)) {
      if (part.trim()) this.clientLog.push(part);
    }
    if (this.clientLog.length > 160) this.clientLog.splice(0, this.clientLog.length - 160);
    this._emitLog();
  }

  /** 分片上传大体积录制流：避免单个 900MB+ POST 在回环上卡死 */
  async _uploadChunks(blob, chunkSize = 8 * 1024 * 1024) {
    const started = await fetch("/api/upload/start", { method: "POST" }).then((r) => r.json());
    const id = started?.id;
    if (!id) throw new Error("无法创建上传会话");
    const total = Math.ceil(blob.size / chunkSize);
    const t0 = performance.now();
    for (let i = 0; i < total; i += 1) {
      const part = blob.slice(i * chunkSize, Math.min(blob.size, (i + 1) * chunkSize));
      const res = await fetch(`/api/upload/chunk?id=${encodeURIComponent(id)}`, { method: "POST", body: part });
      if (!res.ok) throw new Error(`分片上传失败 HTTP ${res.status}`);
      if (i % 4 === 0 || i === total - 1) {
        const sentMb = Math.min(blob.size, (i + 1) * chunkSize) / 1048576;
        this._log(`[ffmpeg] 上传录制流 ${sentMb.toFixed(0)} / ${(blob.size / 1048576).toFixed(0)} MB`);
      }
    }
    this._log(`[ffmpeg] 录制流上传完成 · ${(blob.size / 1048576).toFixed(0)} MB · ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    return id;
  }

  _emitLog(done = false, error = null) {
    this.onLog({ lines: [...this.clientLog, ...this.serverLog], done, error });
  }

  /**
   * HDR10 导出：不走 captureStream / MediaRecorder。
   * 逐帧把画布抓成 PQ 编码的 RGBA16F，经 fetch 流式灌给本机 FFmpeg，
   * 由 FFmpeg 编成 10 bit HEVC 并写入 HDR10 静态元数据。
   */
  async _startHdr({ width, height, fps, duration, filename, audioAsset = null, exposure = 1.85 }) {
    // 不再自己写 PQ/色调映射着色器：直接交 8bit sRGB 给 FFmpeg，
    // 由 zimg（zscale）按标准做 SDR→HDR10 转换，我们只负责出帧。
    const readCtx = this.visualizer.ctx;
    const tap = { ok: true };
    this._log('[hdr] ' + width + 'x' + height + ' · ' + fps + ' FPS · sRGB 出帧 → zscale 转 PQ');

    let audioId = null;
    if (audioAsset?.bytes?.byteLength) {
      try {
        const res = await fetch('/api/hdr-audio', {
          method: 'POST',
          headers: { 'Content-Type': audioAsset.type || 'audio/mpeg' },
          body: audioAsset.bytes,
        });
        if (res.ok) audioId = (await res.json()).id;
      } catch { /* 音频可选 */ }
    }

    // 浏览器不支持流式 fetch 请求体，这里走「开会话 → 分块灌帧 → 收尾」三段式。
    const startRes = await fetch('/api/hdr-start', {
      method: 'POST',
      headers: {
        'X-HDR-Width': String(width),
        'X-HDR-Height': String(height),
        'X-HDR-Fps': String(fps),
        'X-HDR-Crf': '18',
        'X-HDR-Master-Nits': '1000',
        'X-HDR-Max-Cll': '1000',
        'X-HDR-Max-Fall': '400',
        'X-Output-Name': `${sanitizeFilename(filename)}-hdr10`,
      },
    });
    if (!startRes.ok) {
      this.active = false;
      throw new Error(`无法创建 HDR 会话：HTTP ${startRes.status}`);
    }
    const { id: jobId } = await startRes.json();
    this._log(`[hdr] 会话 ${jobId} 已建立`);

    this.visualizer.setExportMode(true, width, height, fps, fps);
    await nextFrame();
    // 保险：确保画布真的在导出分辨率上，不然抓帧会被放大糊掉。
    const canvas = this.visualizer.canvas;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this._log('[hdr] canvas size forced to ' + canvas.width + 'x' + canvas.height);
    }
    await this.engine.resume();
    this.engine.setLoop(false);
    this.engine.stop();
    this.engine.setPlaybackRate(1);

    this.onProgress({ phase: 'recording', percent: 0, time: 0, duration, message: '正在录制 HDR10 帧…' });
    await this.engine.play(0);

    const frameCount = Math.max(1, Math.round(duration * fps));
    const frameBytes = width * height * 4;
    // 单块控制在 8 MB 上下，兼顾往返次数和内存。
    const chunkTarget = 48 * 1024 * 1024;
    const perChunk = Math.max(1, Math.floor(chunkTarget / frameBytes));
    let pending = [];
    let pendingBytes = 0;
    let sent = 0;
    const flush = async () => {
      if (!pending.length) return;
      const blob = new Blob(pending, { type: 'application/octet-stream' });
      pending = [];
      pendingBytes = 0;
      const res = await fetch(`/api/hdr-chunk?id=${encodeURIComponent(jobId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
      });
      if (!res.ok) {
        let message = '';
        try { message = (await res.json()).error || ''; } catch { /* 非 JSON */ }
        throw new Error(message || `HDR 分块失败：HTTP ${res.status}`);
      }
    };

    // 关键：帧的时间轴必须跟着「媒体时间」走，不能跟着我们的抓帧速度走。
    // 以前按墙钟算 due，抓得慢了就等于把音频时间压缩进更少的帧里，
    // 播放出来就是忽快忽慢。这里改成：媒体时间按当前播放速率积分，
    // 抓不过来就把引擎降速，保证第 k 帧永远对应媒体的 k/fps 秒。
    let mediaTime = 0;
    let lastTick = performance.now();
    let currentRate = 1;
    let rateLocked = false;
    let capCount = 0;
    let capStart = lastTick;
    try {
      while (sent < frameCount && !this.cancelled) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = performance.now();
        mediaTime += ((now - lastTick) / 1000) * currentRate;
        lastTick = now;
        const due = Math.min(frameCount, Math.ceil(mediaTime * fps));
        if (sent < due) {
          const image = readCtx.getImageData(0, 0, width, height);
          pending.push(image.data);
          pendingBytes += image.data.byteLength;
          sent += 1;
          if (pending.length >= perChunk || pendingBytes >= chunkTarget) await flush();
        }
        capCount += 1;
        // 只标定一次：反复微调速率本身就会制造变速。
        if (!rateLocked && capCount >= 30) {
          const capFps = capCount / Math.max(0.001, (now - capStart) / 1000);
          const ratio = Math.max(0.2, Math.min(1, (capFps / fps) * 0.92));
          rateLocked = true;
          if (ratio < 0.98) {
            currentRate = ratio;
            this.engine.setPlaybackRate(currentRate);
            this._log('[hdr] 实测抓帧 ' + capFps.toFixed(1) + ' fps，锁定降速 ' + currentRate.toFixed(2) + 'x（一次性，之后不再变）');
          } else {
            this._log('[hdr] 实测抓帧 ' + capFps.toFixed(1) + ' fps，原速录制');
          }
          capCount = 0;
          capStart = now;
        }
        const shown = sent / fps;
        this.onProgress({
          phase: 'recording',
          percent: Math.min(0.9, (shown / duration) * 0.9),
          time: shown,
          duration,
          message: 'HDR10 · ' + formatSeconds(shown) + ' / ' + formatSeconds(duration),
        });
      }      await flush();
    } catch (err) {
      this.engine.stop();
      this.visualizer.setExportMode(false);
      this.active = false;
      throw err;
    }

    this.engine.stop();
    this.visualizer.setExportMode(false);
    if (this.cancelled) {
      this.active = false;
      return { cancelled: true };
    }

    this._log(`[hdr] 已提交 ${sent} 帧，等待 FFmpeg 编码…`);
    this.onProgress({ phase: 'converting', percent: 0.94, time: duration, duration, message: '正在编码 HDR10（HEVC 10 bit）…' });
    const headers = { 'X-HDR-Audio-Id': audioId || '' };
    const response = await fetch(`/api/hdr-finish?id=${encodeURIComponent(jobId)}`, { method: 'POST', headers });
    if (!response.ok) {
      let message = '';
      try { message = (await response.json()).error || ''; } catch { /* 非 JSON */ }
      this.active = false;
      throw new Error(message || `HDR10 编码失败：HTTP ${response.status}`);
    }
    const blob = await response.blob();
    this.active = false;
    this._log(`[hdr] 完成 · ${(blob.size / 1048576).toFixed(1)} MB · ${sent} 帧`);
    this.onProgress({ phase: 'done', percent: 1, time: duration, duration, message: '导出完成' });
    return {
      blob,
      filename: `${sanitizeFilename(filename)}-hdr10.mkv`,
      note: 'HDR10 · HEVC 10 bit · PQ',
      duration,
      width,
      height,
    };
  }
  async start({
    width = 1920, height = 1080, fps = 60,
    bitrateMbps = 24, format = 'webm', range = 'full', startAt = 0,
    filename = 'neon-scope',
    codec = 'h264', crf = 'auto', preset = 'medium',
    audioCodec = 'aac', audioBitrate = 192, sampleRate = 48000, gop = 2, channels = 2,
    encoder = 'auto',
    ffmpegAvailable = true,
    audioSource = null,
    hdr = false,
    exposure = 1.85,
  } = {}) {
    if (this.active) throw new Error('已有导出任务在进行');
    if (!this.engine.hasAudio) throw new Error('没有可导出的音频');
    // HDR10 走「先原速录制，再转码成 HDR10」：前端不再逐帧回读画布，
    // 速度就是普通录制的速度；PQ 与 BT.2020 由 FFmpeg 的 zscale 负责。
    this._hdrMode = hdr === true;
    if (this._hdrMode) format = 'mkv';
    // Hi-Res 无损：B 站要求无损音频编码，强制 MKV 容器承载 FLAC
    if (!this._hdrMode && Number(sampleRate) >= 88200) { format = 'mkv'; this._hiresMode = true; }
    if (typeof MediaRecorder === 'undefined') throw new Error('当前浏览器不支持 MediaRecorder 视频录制');
    if (document.hidden) throw new Error('窗口处于后台，画布不会输出帧。请保持 NEON//SCOPE 在前台后重试。');
    this.active = true;
    this.cancelled = false;
    this.clientLog = [];
    this.serverLog = [];

    const container = ['webm', 'mp4', 'mkv', 'mov'].includes(format) ? format : 'mp4';
    const targetAudio = container === 'webm' ? 'opus'
      : (audioCodec === 'opus' && container !== 'mkv' ? 'aac' : audioCodec);
    const autoCrf = crf === 'auto' || crf === null || crf === undefined || crf === '';
    const crfValue = autoCrf ? null : Math.round(Number(crf));

    const fullDuration = this.engine.duration;
    const startSec = Math.max(0, Math.min(Number(startAt) || 0, Math.max(0, fullDuration - 0.05)));
    let duration = fullDuration;
    if (range !== 'full') duration = Math.min(duration, Number(range) || fullDuration);
    duration = Math.max(1, duration);
    duration = Math.min(duration, Math.max(0.05, fullDuration - startSec));
    if (startSec > 0.001) this._log(`[render] 导出片段：从 ${startSec.toFixed(2)}s 开始，时长 ${duration.toFixed(2)}s`);

    // Real-time capture is limited by the display refresh and by how long a
    // frame takes to render at export resolution. Measure the actual render
    // throughput instead of trusting the preview's frame cost: if we record
    // slower than the renderer can deliver, FFmpeg has to duplicate frames to
    // hit the requested fps, which is what produced the huge dup counts.
    const refresh = await measureRefreshRate();
    let encoderPref = ['auto', 'software', 'nvidia', 'amd', 'intel'].includes(encoder) ? encoder : 'auto';
    if (!ffmpegAvailable && encoderPref !== 'auto') {
      this._log('[warn] 未检测到 FFmpeg，硬件编码选项不可用，本次使用浏览器直录。');
      encoderPref = 'auto';
    }
    this._log('[render] 测量导出分辨率的渲染吞吐…');
    this.visualizer.setExportMode(true, width, height, fps, fps);
    await nextFrame();
    await sleep(450);
    if (this.cancelled) return this._cancelEarly();
    const probeStart = performance.now();
    const probeBase = Number(this.visualizer.frameCount) || 0;
    await sleep(1200);
    const probeFrames = (Number(this.visualizer.frameCount) || 0) - probeBase;
    const probeSeconds = Math.max(0.2, (performance.now() - probeStart) / 1000);
    const measuredFps = probeFrames > 2 ? probeFrames / probeSeconds : 0;
    const previewPixels = Math.max(1, (this.visualizer.canvas.width || 1920) * (this.visualizer.canvas.height || 1080));
    const costScale = Math.max(1, Math.sqrt((width * height) / previewPixels));
    const fallbackFps = 1000 / Math.max(1, (Number(this.visualizer.frameMs) || 8) * costScale * 1.25);
    const achievable = Math.max(1, measuredFps || fallbackFps);
    const byRefresh = Math.min(1, refresh / fps);
    // Measured through rAF, so anything within a few percent of the target is
    // just sampling noise; only slow down when the renderer truly falls short.
    const byCost = achievable >= fps * 0.95 ? 1 : Math.min(1, (achievable * 0.98) / fps);
    let rate = Math.min(byRefresh, byCost);
    rate = rate > 0.97 ? 1 : Math.max(0.05, rate);
    if (rate < 1 && !ffmpegAvailable) {
      this._log(`[warn] 未检测到 FFmpeg，无法在封装时恢复速度；本次按原速 ${fps} FPS 录制，可能自动降帧。`);
      rate = 1;
    }
    const slowed = rate < 0.995;
    const captureFps = fps;
    const wallDuration = duration / rate;
    this._log(`[render] 实测渲染 ${achievable.toFixed(1)} FPS（${width}×${height}）· 刷新率 ${refresh.toFixed(0)} Hz`);
    // 导出前预检：达不到目标帧率时给出可行建议，而不是默默降帧。
    if (achievable < fps * 0.9) {
      const suggestFps = [60, 30, 24].filter((value) => value < fps).find((value) => value <= achievable * 1.1);
      const suggestQuality = Object.entries(EXPORT_QUALITIES)
        .filter(([, q]) => q.w * q.h < width * height)
        .sort((a, b) => b[1].w - a[1].w)[0];
      const hints = [];
      if (suggestFps) hints.push(`${suggestFps} FPS`);
      if (suggestQuality) hints.push(suggestQuality[1].label);
      this.onNotice({
        level: 'warn',
        message: `渲染吞吐 ${achievable.toFixed(0)} FPS 低于目标 ${fps} FPS${hints.length ? `，建议改用 ${hints.join(' 或 ')}` : ''}；本次已按实测速度放慢录制，画面不会丢帧。`,
      });
    } else {
      this.onNotice({
        level: 'info',
        message: `渲染预检通过：实测 ${achievable.toFixed(0)} FPS，目标 ${fps} FPS。`,
      });
    }

    const directMime = pickDirectMime(container, codec);
    const direct = !!directMime && crfValue === null && !slowed && encoderPref === 'auto';
    const mime = direct ? directMime : (pickMime('webm', 'vp9') || pickMime('webm'));
    if (!mime) {
      this.visualizer.setExportMode(false);
      this.active = false;
      throw new Error('当前浏览器不支持 WebM / MP4 视频编码');
    }

    if (!direct) {
      const health = await checkFfmpeg();
      const freeBytes = Number(health?.freeBytes);
      const needBytes = convertTempEstimate(bitrateMbps, duration, audioBitrate);
      if (health?.ok && Number.isFinite(freeBytes) && freeBytes >= 0) {
        this._log(`[ffmpeg] 临时盘可用 ${bytesLabel(freeBytes)} · 转码预计需要 ${bytesLabel(needBytes)}`);
        if (needBytes > freeBytes) {
          this.visualizer.setExportMode(false);
          this.active = false;
          throw new Error(`磁盘空间不足：FFmpeg 封装需要约 ${bytesLabel(needBytes)} 临时空间，当前可用 ${bytesLabel(freeBytes)}。请先清理磁盘重试，或改用 WebM 导出。`);
        }
      }
    }

    this._log(`[render] 目标 ${fps} FPS · 画布 ${width}×${height} · ${container.toUpperCase()} / ${codec.toUpperCase()}`);
    this._log(slowed
      ? `[render] 降速录制 ${rate.toFixed(2)}×（采集不设上限，预计耗时 ${formatSeconds(wallDuration)}），封装时恢复原速。`
      : `[render] 原速录制，采集上限 ${captureFps} FPS。`);
    this._log('[record] 初始化音频上下文与画布…');

    await this.engine.resume();
    this.engine.setLoop(false);
    this.engine.stop();
    this.engine.setPlaybackRate(rate);
    const oldVolume = this.engine.volume;
    this.engine.setVolume(oldVolume);
    this.visualizer.setExportMode(true, width, height, fps, captureFps);
    await nextFrame();

    // 固定帧号主动驱动：captureStream(0) 不自动采样，由下面的泵每跨过一个
    // 帧号才 requestFrame() 一次，帧号连续、不会重复上一帧。
    // 页面在后台时 rAF 不出帧，此时退回自然采样，否则整段会录不到画面。
    const canFixed = !document.hidden;
    const canvasStream = this.visualizer.canvas.captureStream(canFixed ? 0 : captureFps);
    const videoTrack = canvasStream.getVideoTracks()[0];
    const useFixedFrames = canFixed && typeof videoTrack?.requestFrame === 'function';
    if (!useFixedFrames) {
      this._log(canFixed
        ? '[warn] 当前环境不支持 requestFrame，回退到 captureStream 自然采样。'
        : '[warn] 页面处于后台，rAF 不会出帧；本次改用自然采样，导出期间请保持窗口在前台。');
    }
    const audioStream = this.engine.mediaDest.stream;
    const audioTrack = audioStream.getAudioTracks()[0];
    if (audioTrack) canvasStream.addTrack(audioTrack);

    const stream = canvasStream;
    const options = {
      mimeType: mime,
      videoBitsPerSecond: Math.round(bitrateMbps * 1_000_000),
      audioBitsPerSecond: Math.round((direct ? audioBitrate : 192) * 1000),
    };
    let recorder;
    try {
      recorder = new MediaRecorder(stream, options);
    } catch (err) {
      this.visualizer.setExportMode(false);
      canvasStream.getVideoTracks().forEach((t) => t.stop());
      this.engine.setPlaybackRate(1);
      this.active = false;
      throw new Error(`无法创建视频编码器：${err.message}`);
    }

    this.recorder = recorder;
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = (e) => reject(e.error || new Error('视频录制失败'));
    });

    this._log(`[record] MediaRecorder 启动 · ${mime} · ${bitrateMbps} Mbps`);
    this.onProgress({ phase: 'recording', percent: 0, time: 0, duration, message: '正在录制画布与音频…' });
    recorder.start(1000);
    await this.engine.play(startSec);

    const startedWall = performance.now();
    const frameBase = Number(this.visualizer.frameCount) || 0;
    let lastTime = 0;
    let hiddenSince = 0;
    // 固定帧号泵：按「已交付帧数」推排期，而不是按墙钟算帧号。
    // 墙钟算帧号会在页面卡一下时直接跳过帧号（实测 10 秒掉了 9 帧），
    // 按交付数排期则只推迟交付、不跳号；落后太多时才靠降速录制兜底。
    const frameWall = (index) => startedWall + (index / Math.max(1, fps * rate)) * 1000;
    let nextFrameIndex = 0;
    let pumpedFrames = 0;
    if (useFixedFrames) {
      const pump = () => {
        if (this.cancelled || !this.active) return;
        const now = performance.now();
        let guard = 0;
        // 卡顿后最多一次补 4 帧，避免长时间停顿后一次性灌爆编码器。
        while (now >= frameWall(nextFrameIndex) && guard < 4) {
          try {
            videoTrack.requestFrame();
            pumpedFrames += 1;
          } catch { /* track already closed */ }
          nextFrameIndex += 1;
          guard += 1;
        }
        this._pumpRaf = requestAnimationFrame(pump);
      };
      this._pumpRaf = requestAnimationFrame(pump);
    }
    try {
      while (!this.cancelled) {
        await sleep(100);
        if (document.hidden) {
          if (!hiddenSince) hiddenSince = performance.now();
          else if (performance.now() - hiddenSince > 1500) {
            throw new Error('窗口进入后台，画布已停止输出帧；请保持窗口在前台后重试');
          }
        } else {
          hiddenSince = 0;
        }
        const t = Math.min(Math.max(0, this.engine.getTime() - startSec), duration);
        lastTime = t;
        const percent = Math.min(0.92, (t / duration) * 0.92);
        this.onProgress({
          phase: 'recording', percent, time: t, duration,
          message: slowed
            ? `降速录制 ${rate.toFixed(2)}× · ${formatSeconds(t)} / ${formatSeconds(duration)}`
            : `正在录制 · ${formatSeconds(t)} / ${formatSeconds(duration)}`,
        });
        if (t >= duration - 0.04) break;
        if (!this.engine.playing && t > 0.1) break;
        if (performance.now() - startedWall > (wallDuration + 30) * 1000) {
          throw new Error('录制超时，请保持页面在前台后重试');
        }
      }
    } catch (err) {
      this.cancelled = true;
      this._stopRecorder();
      await stopped.catch(() => {});
      this._cleanup(stream);
      this.visualizer.setExportMode(false);
      this.engine.stop();
      this.engine.setPlaybackRate(1);
      this.active = false;
      throw err;
    }

    if (!this.cancelled) {
      this.onProgress({ phase: 'finalizing', percent: 0.93, time: lastTime, duration, message: '正在完成视频编码…' });
      this._stopRecorder();
      try {
        await stopped;
      } catch (err) {
        this._cleanup(stream);
        this.visualizer.setExportMode(false);
        this.engine.stop();
        this.active = false;
        throw err;
      }
    } else {
      this._stopRecorder();
      await stopped.catch(() => {});
    }

    this.engine.stop();
    this._cleanup(stream);
    this.visualizer.setExportMode(false);
    if (this._pumpRaf) {
      cancelAnimationFrame(this._pumpRaf);
      this._pumpRaf = 0;
    }

    const recSeconds = Math.max(0.1, (performance.now() - startedWall) / 1000);
    const recFrames = Math.max(0, (Number(this.visualizer.frameCount) || 0) - frameBase);
    this._log(`[record] 实际绘制 ${(recFrames / recSeconds).toFixed(1)} FPS · ${recFrames} 帧 / ${recSeconds.toFixed(1)}s`);
    // 固定帧号模式下，应有帧数按媒体时长算，丢帧数由帧号跳号直接统计。
    const mediaSeconds = Math.max(0.1, Math.min(duration, lastTime));
    const expectedFrames = Math.max(1, Math.round(fps * mediaSeconds));
    const delivered = useFixedFrames ? pumpedFrames : recFrames;
    const dropped = Math.max(0, expectedFrames - delivered);
    const droppedRate = Math.max(0, Math.min(1, dropped / Math.max(1, delivered + dropped)));
    this.recordStats = { frames: delivered, expectedFrames, droppedRate, dropped, fixedFrames: useFixedFrames };
    this._log(`[record] 丢帧统计 · 交付 ${delivered}/${expectedFrames} 帧 · 丢 ${dropped} 帧 · 丢帧率 ${(droppedRate * 100).toFixed(3)}%${useFixedFrames ? ' · 固定帧号驱动' : ' · 自然采样'}`);
    if (droppedRate > 0.0001) {
      this.onNotice({
        level: 'warn',
        message: `本次导出丢帧 ${(droppedRate * 100).toFixed(2)}%（${expectedFrames - recFrames} 帧），超过 0.01% 的零丢帧目标；建议降低分辨率或帧率后重试。`,
      });
    }

    if (this.cancelled) {
      this.active = false;
      return { cancelled: true };
    }

    const directMp4 = direct && container === 'mp4';
    const raw = new Blob(chunks, { type: directMp4 ? 'video/mp4' : 'video/webm' });
    if (!raw.size) {
      this.active = false;
      throw new Error('录制结果为空，请重试');
    }
    this._log(`[record] 采集完成 · ${(raw.size / 1048576).toFixed(1)} MB`);

    let outBlob = raw;
    let ext = direct ? (directMp4 ? 'mp4' : 'webm') : 'webm';
    let convertedNote = direct
      ? (directMp4 ? 'MP4 / H.264 直接录制（硬件编码）' : `${codec.toUpperCase()} / OPUS 直接录制`)
      : '';
    if (!direct) {
      if (this.cancelled) {
        this.active = false;
        return { cancelled: true };
      }
      this.onProgress({ phase: 'converting', percent: 0.95, time: duration, duration, message: `正在使用本机 FFmpeg 封装 ${container.toUpperCase()}…` });
      const logId = newLogId();
      const headers = {
        'Content-Type': 'video/webm',
        'X-Output-Name': encodeURIComponent(filename),
        'X-Container': container,
        'X-Codec': codec,
        'X-Encoder': encoderPref,
        'X-Preset': preset,
        'X-Audio-Codec': targetAudio,
        'X-Audio-Bitrate': String(audioBitrate),
        'X-Sample-Rate': String(sampleRate),
        'X-Audio-Channels': String(Number(channels) === 6 ? 6 : 2),
        'X-Gop': String(gop),
        'X-Fps': String(fps),
        'X-Log-Id': logId,
      };
      if (crfValue !== null && Number.isFinite(crfValue)) headers['X-Video-CRF'] = String(crfValue);
      if (slowed) headers['X-Playback-Rate'] = rate.toFixed(4);
    if (Number(sampleRate) >= 88200) headers['X-Audio-Lossless'] = '1';
      const encoderLabel = encoderPref === 'auto' ? '自动（优先硬件）' : encoderPref.toUpperCase();
      this._log(`[ffmpeg] 提交转码任务 · ${codec.toUpperCase()} / ${container.toUpperCase()} · 编码器 ${encoderLabel} · CRF ${crfValue ?? 'auto'} · ${slowed ? `恢复 ${rate.toFixed(2)}× 速度` : `输出 ${fps} FPS`}`);
      const controller = new AbortController();
      // 动态超时：伪 Hi-Res（>48k）与伪杜比（6 声道）会显著拉长编码时间
      const audioFactor = (Number(sampleRate) > 48000 ? 2 : 1) * (Number(channels) === 6 ? 2 : 1);
      const convertTimeoutMs = Math.min(120 * 60 * 1000, (duration * 10 + 120) * 1000 * audioFactor);
      const convertTimer = setTimeout(() => {
        this._log('[ffmpeg] 转码超过预期时间，已中止（可关闭伪 Hi-Res / 伪杜比后重试）');
        controller.abort();
      }, convertTimeoutMs);
      this._convertAbort = controller;
      this._convertLogId = logId;
      let useOriginalAudio = false;
      let logPolling = true;
      const pollOnce = async () => {
        try {
          const res = await fetch(`/api/convert/log?id=${encodeURIComponent(logId)}`, { cache: 'no-store' });
          if (!res.ok) return true;
          const data = await res.json();
          if (Array.isArray(data.lines)) {
            this.serverLog = data.lines.slice(-160);
            this._emitLog(!!data.done, data.error || null);
          }
          return !!data.done;
        } catch {
          return true;
        }
      };
      const pollLoop = (async () => {
        while (logPolling) {
          await sleep(450);
          if (await pollOnce()) break;
        }
      })();
      try {
        if (audioSource && audioSource.bytes?.byteLength > 1024) {
          this.onProgress({ phase: 'converting', percent: 0.94, time: duration, duration, message: '正在上传原始音频…' });
          useOriginalAudio = await this._uploadAudioSource(audioSource, logId, controller.signal);
          if (useOriginalAudio) headers['X-Audio-Original'] = '1';
        }
        if (this._hdrMode) {
          headers['X-Hdr'] = '1';
          headers['X-Container'] = 'mkv';
        }
        // 大体积录制流分片上传，避免单个 900MB POST 在回环上卡死
        if (!this._hdrMode && raw.size > 48 * 1024 * 1024) {
          try { headers['X-Input-Id'] = await this._uploadChunks(raw); }
          catch (err) { this._log(`[ffmpeg] 分片上传失败，回退单请求：${err.message}`); }
        }
        const res = await fetch(this._hdrMode ? '/api/hdr-transcode' : '/api/convert', {
          method: 'POST',
          headers,
          body: raw,
          signal: controller.signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `HTTP ${res.status}`);
        }
        // res.blob() 在部分 Chromium/WebView2 上对大响应体会直接抛 Failed to fetch，改走 arrayBuffer。
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength < 1024) throw new Error('转码服务返回了空文件');
        outBlob = new Blob([bytes], { type: res.headers.get('content-type') || 'application/octet-stream' });
        ext = container;
        convertedNote = `${container.toUpperCase()} / ${codec.toUpperCase()} 已由本机 FFmpeg 转码${useOriginalAudio ? '（原始音轨）' : ''}`;
      } catch (err) {
        if (this.cancelled || err?.name === 'AbortError') {
          this._log('[ffmpeg] 已取消转码任务');
        } else {
          console.warn('[NEON//SCOPE] FFmpeg conversion failed, falling back to WebM:', err);
          this._log(`[ffmpeg] 转码失败：${err?.message || err}`);
          const reason = describeConvertError(err);
          convertedNote = `${container.toUpperCase()} 转码不可用（${reason}），已自动回退为 WebM`;
          ext = 'webm';
          outBlob = raw;
        }
      } finally {
        logPolling = false;
        await pollLoop.catch(() => {});
        await pollOnce();
        this._emitLog(true);
      clearTimeout(convertTimer);
      this._convertAbort = null;
        this._convertLogId = '';
      }
      if (this.cancelled) {
        this.active = false;
        return { cancelled: true };
      }
    }

    this.onProgress({ phase: 'done', percent: 1, time: duration, duration, message: '导出完成', stats: this.recordStats || null });
    this.active = false;
    return {
      blob: outBlob,
      filename: `${sanitizeFilename(filename)}.${ext}`,
      note: convertedNote,
      duration,
      width,
      height,
      fps,
      container: ext,
      codec,
    };
  }

  async _uploadAudioSource(source, logId, signal) {
    const ext = (String(source.type || '').split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin';
    this._log(`[ffmpeg] 上传原始音频 · ${(source.bytes.byteLength / 1048576).toFixed(1)} MB · 封装时替换录制音轨`);
    try {
      const res = await fetch(`/api/audio-source?id=${encodeURIComponent(logId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Audio-Ext': ext },
        body: source.bytes,
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json().catch(() => ({}));
      this._log(`[ffmpeg] 原始音频已就绪 · ${(Number(data.bytes || source.bytes.byteLength) / 1048576).toFixed(1)} MB`);
      return true;
    } catch (err) {
      if (err?.name === 'AbortError' || this.cancelled) throw err;
      this._log(`[warn] 原始音频上传失败（${err?.message || err}），回退使用录制音轨`);
      return false;
    }
  }

  _stopRecorder() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch { /* noop */ }
    }
  }

  _cancelEarly() {
    this.visualizer.setExportMode(false);
    this.active = false;
    return { cancelled: true };
  }

  _cleanup(stream) {
    if (this._pumpRaf) {
      cancelAnimationFrame(this._pumpRaf);
      this._pumpRaf = 0;
    }
    try {
      for (const track of stream.getVideoTracks()) track.stop();
      // Keep the audio track alive for subsequent exports; only remove it.
      for (const track of stream.getAudioTracks()) stream.removeTrack(track);
    } catch { /* noop */ }
    try { this.engine.setPlaybackRate(1); } catch { /* noop */ }
    this.recorder = null;
  }

  cancel() {
    this.cancelled = true;
    this._stopRecorder();
    const controller = this._convertAbort;
    if (this._convertLogId) {
      try {
        fetch(`/api/convert/cancel?id=${encodeURIComponent(this._convertLogId)}`, { method: 'POST', keepalive: true }).catch(() => {});
      } catch { /* noop */ }
    }
    if (controller && !controller.signal.aborted) {
      try { controller.abort(); } catch { /* noop */ }
    }
  }
}

function formatSeconds(sec) {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function describeConvertError(err) {
  const text = String(err?.message || err || '').trim();
  if (/磁盘空间|ENOSPC|no space|space left/i.test(text)) return '临时磁盘空间不足';
  if (/\b503\b/.test(text)) return '未检测到 FFmpeg';
  const json = text.match(/"error"\s*:\s*"([^"]{1,140})"/);
  if (json) return json[1];
  return text.replace(/\s+/g, ' ').slice(0, 140) || '转码失败';
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function checkFfmpeg() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return { ok: false, version: '', codecs: [], audioCodecs: [], encoders: [], hwVendors: [], freeBytes: -1 };
    const data = await res.json();
    return {
      ok: !!data.ffmpeg,
      version: data.version || '',
      codecs: Array.isArray(data.codecs) ? data.codecs : [],
      audioCodecs: Array.isArray(data.audioCodecs) ? data.audioCodecs : [],
      encoders: Array.isArray(data.encoders) ? data.encoders : [],
      hwVendors: Array.isArray(data.hwVendors) ? data.hwVendors : [],
      freeBytes: Number.isFinite(Number(data.tempFreeBytes)) ? Number(data.tempFreeBytes) : -1,
    };
  } catch {
    return { ok: false, version: '', codecs: [], audioCodecs: [], encoders: [], hwVendors: [], freeBytes: -1 };
  }
}

// ── 导出日志远程镜像：250ms 批量合并，降低请求频率 ──────
const remoteLogQueue = [];
let remoteLogTimer = 0;
function queueRemoteLog(text) {
  remoteLogQueue.push(text);
  if (remoteLogTimer) return;
  remoteLogTimer = setTimeout(() => {
    remoteLogTimer = 0;
    const body = remoteLogQueue.splice(0).join('\n');
    if (body) fetch('/api/log', { method: 'POST', body, headers: { 'X-Log-Level': 'info' } }).catch(() => {});
  }, 250);
}