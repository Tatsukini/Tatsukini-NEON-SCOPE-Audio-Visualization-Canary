// Copyright (C) 2026 Tatsukini
import http from 'node:http';
import dns from 'node:dns/promises';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat, statfs, readdir, rename, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, exec } from 'node:child_process';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8642;
const HOST = process.env.HOST || '127.0.0.1';
const OPEN_BROWSER = !process.argv.includes('--no-open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.neon': 'application/zip',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wma': 'audio/x-ms-wma',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
};

const EMPTY_FFMPEG = { ok: false, version: '', encoders: [], hwVendors: [], codecs: [], audioCodecs: [] };
let ffmpegCache = null;

async function freeSpaceBytes(target = ROOT) {
  try {
    const info = await statfs(target);
    return Math.max(0, Number(info.bavail) * Number(info.bsize));
  } catch {
    return -1;
  }
}

function listEncoders() {
  return new Promise((resolve) => {
    let out = '';
    let proc;
    try {
      proc = spawn('ffmpeg', ['-hide_banner', '-encoders'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      resolve([]);
      return;
    }
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.on('error', () => resolve([]));
    proc.on('close', () => {
      const names = [];
      for (const line of out.split(/\r?\n/)) {
        const match = line.match(/^\s*[VAS][A-Z.]{5}\s+(\S+)/);
        if (match && /^[A-Za-z0-9_.-]{2,}$/.test(match[1])) names.push(match[1]);
      }
      resolve(names);
    });
  });
}

function probeEncoder(name) {
  // FFmpeg builds list every encoder they support, including GPUs that are not
  // installed. Encode one tiny frame to find out what this machine can really use.
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    let proc;
    try {
      proc = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        '-f', 'lavfi', '-i', 'nullsrc=s=320x240:d=0.1',
        '-frames:v', '2', '-pix_fmt', 'yuv420p', '-c:v', name, '-f', 'null', '-',
      ], { windowsHide: true, stdio: 'ignore' });
    } catch {
      finish(false);
      return;
    }
    const timer = setTimeout(() => { try { proc.kill(); } catch { /* gone */ } finish(false); }, 6000);
    proc.on('error', () => { clearTimeout(timer); finish(false); });
    proc.on('close', (code) => { clearTimeout(timer); finish(code === 0); });
  });
}

async function detectHwVendors(encoders) {
  const vendors = [];
  await Promise.all(Object.entries(HW_ENCODERS).map(async ([vendor, map]) => {
    const name = map.h264;
    if (!name) return;
    if (encoders.length && !encoders.includes(name)) return;
    if (await probeEncoder(name)) vendors.push(vendor);
  }));
  return ['nvidia', 'amd', 'intel'].filter((v) => vendors.includes(v));
}

function getFfmpegInfo() {
  if (ffmpegCache) return ffmpegCache;
  ffmpegCache = new Promise((resolve) => {
    let proc;
    try {
      proc = spawn('ffmpeg', ['-version'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      resolve(EMPTY_FFMPEG);
      return;
    }
    let out = '';
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.on('error', () => resolve(EMPTY_FFMPEG));
    proc.on('close', async (code) => {
      if (code !== 0) {
        resolve(EMPTY_FFMPEG);
        return;
      }
      const first = out.split(/\r?\n/)[0] || '';
      const encoders = await listEncoders();
      const has = (...names) => names.some((name) => encoders.includes(name));
      const codecs = [];
      if (has('libx264', 'h264_nvenc', 'h264_amf', 'h264_qsv')) codecs.push('h264');
      if (has('libx265', 'hevc_nvenc', 'hevc_amf', 'hevc_qsv')) codecs.push('h265');
      if (has('libvpx-vp9')) codecs.push('vp9');
      if (has('libvpx')) codecs.push('vp8');
      if (has('libsvtav1', 'libaom-av1', 'av1_nvenc', 'av1_amf', 'av1_qsv')) codecs.push('av1');
      const audioCodecs = [];
      if (has('aac')) audioCodecs.push('aac');
      if (has('libopus', 'opus')) audioCodecs.push('opus');
      const hwVendors = await detectHwVendors(encoders);
      resolve({
        ok: true,
        version: first.replace(/^ffmpeg version\s*/i, '').slice(0, 80),
        encoders,
        hwVendors,
        codecs,
        audioCodecs,
      });
    });
  });
  return ffmpegCache;
}

const CONTAINER_TYPES = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
const VIDEO_CODECS = ['h264', 'h265', 'av1', 'vp9', 'vp8'];
const AUDIO_CODECS = ['aac', 'opus'];
const X264_PRESETS = new Set(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow']);
const VPX_SPEED = { ultrafast: 8, fast: 6, medium: 4, slow: 2, veryslow: 1 };
const SVT_PRESET = { ultrafast: 12, fast: 8, medium: 6, slow: 4, veryslow: 3 };
const CRF_DEFAULT = { h264: 20, h265: 24, vp9: 32, vp8: 28, av1: 30 };
const CRF_MAX = { h264: 51, h265: 51, vp9: 63, vp8: 63, av1: 63 };

const HW_ENCODERS = {
  nvidia: { h264: 'h264_nvenc', h265: 'hevc_nvenc', av1: 'av1_nvenc' },
  amd: { h264: 'h264_amf', h265: 'hevc_amf', av1: 'av1_amf' },
  intel: { h264: 'h264_qsv', h265: 'hevc_qsv', av1: 'av1_qsv' },
};
const SOFTWARE_ENCODERS = { h264: 'libx264', h265: 'libx265', vp9: 'libvpx-vp9', vp8: 'libvpx' };
const NVENC_PRESET = { ultrafast: 1, superfast: 2, veryfast: 3, faster: 4, fast: 4, medium: 5, slow: 6, slower: 7, veryslow: 7 };
const AMF_QUALITY = { ultrafast: 'speed', superfast: 'speed', veryfast: 'speed', faster: 'balanced', fast: 'balanced', medium: 'balanced', slow: 'quality', slower: 'quality', veryslow: 'quality' };
const QSV_PRESET = { ultrafast: 'veryfast', superfast: 'veryfast', veryfast: 'veryfast', faster: 'faster', fast: 'fast', medium: 'medium', slow: 'slow', slower: 'slower', veryslow: 'veryslow' };
const ENCODER_VENDORS = ['auto', 'software', 'nvidia', 'amd', 'intel'];

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function encoderKind(name) {
  if (!name) return '';
  if (name.endsWith('_nvenc')) return 'nvidia';
  if (name.endsWith('_amf')) return 'amd';
  if (name.endsWith('_qsv')) return 'intel';
  return 'software';
}

function softwareEncoder(codec, encoders) {
  const hasList = Array.isArray(encoders) && encoders.length > 0;
  const has = (name) => !hasList || encoders.includes(name);
  if (codec === 'av1') {
    if (has('libsvtav1')) return 'libsvtav1';
    if (has('libaom-av1')) return 'libaom-av1';
    return hasList ? null : 'libsvtav1';
  }
  const name = SOFTWARE_ENCODERS[codec];
  return name && has(name) ? name : null;
}

function resolveEncoder(codec, vendor, encoders, hwVendors = []) {
  const hasList = Array.isArray(encoders) && encoders.length > 0;
  const has = (name) => !hasList || encoders.includes(name);
  if (vendor !== 'software' && (vendor !== 'auto' || hasList)) {
    const detected = new Set(hwVendors);
    const order = vendor === 'auto'
      ? ['nvidia', 'amd', 'intel'].filter((v) => detected.has(v))
      : [vendor];
    for (const v of order) {
      const name = HW_ENCODERS[v]?.[codec];
      if (name && has(name)) return name;
    }
  }
  return softwareEncoder(codec, encoders);
}

function videoEncoderArgs(name, preset, crf, codec) {
  const kind = encoderKind(name);
  if (kind === 'nvidia') {
    return ['-c:v', name, '-preset', `p${NVENC_PRESET[preset] || 5}`, '-rc', 'vbr', '-cq', String(crf), '-b:v', '0'];
  }
  if (kind === 'amd') {
    return ['-c:v', name, '-quality', AMF_QUALITY[preset] || 'balanced', '-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf), '-qp_b', String(crf)];
  }
  if (kind === 'intel') {
    return ['-c:v', name, '-preset', QSV_PRESET[preset] || 'medium', '-global_quality', String(crf)];
  }
  if (name === 'libx264' || name === 'libx265') {
    return ['-c:v', name, '-preset', preset, '-crf', String(crf)];
  }
  if (name === 'libsvtav1') {
    return ['-c:v', 'libsvtav1', '-preset', String(SVT_PRESET[preset] || 6), '-crf', String(crf)];
  }
  if (name === 'libaom-av1') {
    return ['-c:v', 'libaom-av1', '-cpu-used', '6', '-row-mt', '1', '-crf', String(crf), '-b:v', '0'];
  }
  // vp8 / vp9
  return ['-c:v', name, '-crf', String(crf), '-b:v', '0', '-cpu-used', String(VPX_SPEED[preset] || 4), '-row-mt', '1'];
}

function needsHvc1Tag(name) {
  return name.startsWith('hevc_') || name === 'libx265';
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* already gone */ }
}

const convertJobs = new Map();
const convertProcs = new Map();
const CONVERT_LOG_TTL = 10 * 60 * 1000;

function pruneConvertJobs() {
  const now = Date.now();
  for (const [id, job] of convertJobs) {
    if (now - job.updatedAt > CONVERT_LOG_TTL) convertJobs.delete(id);
  }
}

function convertLogJob(id) {
  if (!id) return null;
  pruneConvertJobs();
  let job = convertJobs.get(id);
  if (!job) {
    job = { lines: [], done: false, error: null, updatedAt: Date.now() };
    convertJobs.set(id, job);
  }
  job.updatedAt = Date.now();
  return job;
}

function pushConvertLog(job, text) {
  if (!job) return;
  for (const part of String(text).split(/[\r\n]+/)) {
    const line = part.trim();
    if (!line) continue;
    job.lines.push(line);
  }
  if (job.lines.length > 220) job.lines.splice(0, job.lines.length - 220);
  job.updatedAt = Date.now();
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function safeName(value, fallback = 'neon-scope') {
  const decoded = (() => { try { return decodeURIComponent(value || ''); } catch { return value || ''; } })();
  return String(decoded || fallback)
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || fallback;
}

const ARCHIVE_EXTS = new Set(['.neon']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.wma', '.aif', '.aiff']);
const AUTOSAVE_DIR = path.join(ROOT, 'Autosave');
const AUTOSAVE_FILE = path.join(AUTOSAVE_DIR, 'autosave.NEON');

/**
 * 自动存档位置跟随设置里的「存档位置」：带 ?folder= 时写进那个目录，
 * 不带时退回应用根目录下的 Autosave。
 */
function resolveAutosaveFile(req) {
  let folder = '';
  try {
    folder = (new URL(req.url, 'http://localhost').searchParams.get('folder') || '').trim();
  } catch { /* ignore malformed url */ }
  if (!folder || !path.isAbsolute(folder)) return AUTOSAVE_FILE;
  try {
    if (!statSync(folder).isDirectory()) return AUTOSAVE_FILE;
  } catch {
    return AUTOSAVE_FILE;
  }
  return path.join(folder, 'autosave.NEON');
}

async function handleAutosave(req, res) {
  const target = resolveAutosaveFile(req);
  if (req.method === 'GET') {
    try {
      const info = await stat(target);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': info.size,
        'X-File-Name': 'autosave.NEON',
        'Cache-Control': 'no-store',
      });
      createReadStream(target).pipe(res);
    } catch {
      sendJson(res, 404, { error: 'not found' });
    }
    return;
  }
  if (req.method === 'DELETE') {
    await rm(target, { force: true });
    sendJson(res, 200, { ok: true });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  await pipeline(req, createWriteStream(temp));
  await rm(target, { force: true });
  await rename(temp, target);
  sendJson(res, 200, { ok: true, path: target });
}

async function handleListSaves(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const folder = (params.get('folder') || '').trim() || path.join(ROOT, 'Saves');
  let files = [];
  try {
    files = (await readdir(folder)).filter((name) => /\.neon$/i.test(name));
  } catch { /* folder may not exist yet */ }
  sendJson(res, 200, { ok: true, files });
}

async function handleSaveArchive(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const folder = (params.get('folder') || '').trim() || path.join(ROOT, 'Saves');
  const filename = safeName(path.basename(params.get('filename') || 'neon-scope.NEON'));
  await mkdir(folder, { recursive: true });
  const target = path.join(folder, filename);
  const temp = `${target}.tmp`;
  await pipeline(req, createWriteStream(temp));
  await rm(target, { force: true });
  await rename(temp, target);
  sendJson(res, 200, { ok: true, path: target });
}

function recentSourceFolders(folder) {
  const list = [];
  if (typeof folder === 'string' && folder.trim()) list.push(folder.trim());
  list.push(path.join(ROOT, 'Saves'));
  const home = os.homedir();
  if (home) {
    list.push(path.join(home, 'Desktop'));
    list.push(path.join(home, 'Music'));
    list.push(path.join(home, 'Downloads'));
  }
  const seen = new Set();
  return list.filter((dir) => {
    const key = path.resolve(dir).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function findNewestFile(dirs, exts, depth = 1) {
  let best = null;
  const visit = async (dir, remaining) => {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (remaining > 0 && !entry.name.startsWith('.')) await visit(full, remaining - 1);
        continue;
      }
      if (!exts.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const info = await stat(full);
        if (!info.isFile() || info.size < 1024) continue;
        if (!best || info.mtimeMs > best.mtimeMs) best = { path: full, size: info.size, mtimeMs: info.mtimeMs };
      } catch { /* unreadable, skip */ }
    }
  };
  for (const dir of dirs) await visit(dir, depth);
  return best;
}

async function handleRecentFile(req, res, kind) {
  const folder = new URL(req.url, 'http://localhost').searchParams.get('folder') || '';
  const exts = kind === 'archive' ? ARCHIVE_EXTS : AUDIO_EXTS;
  const found = await findNewestFile(recentSourceFolders(folder), exts);
  if (!found) return sendJson(res, 404, { error: 'not found' });
  const ext = path.extname(found.path).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': found.size,
    'X-File-Name': encodeURIComponent(path.basename(found.path)),
    'Cache-Control': 'no-store',
  });
  createReadStream(found.path).pipe(res);
}

const audioSources = new Map();
const AUDIO_SOURCE_TTL = 30 * 60 * 1000;

function pruneAudioSources() {
  const now = Date.now();
  for (const [id, entry] of audioSources) {
    if (now - entry.at <= AUDIO_SOURCE_TTL) continue;
    audioSources.delete(id);
    rm(entry.path, { force: true }).catch(() => {});
  }
}

async function handleAudioSource(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const id = String(new URL(req.url, 'http://localhost').searchParams.get('id') || '')
    .replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
  if (!id) return sendJson(res, 400, { error: '缺少任务 id' });
  const ext = String(req.headers['x-audio-ext'] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin';
  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(tmpRoot, { recursive: true });
  pruneAudioSources();
  const target = path.join(tmpRoot, `audio-${id}.${ext}`);
  if ((Number(req.headers['content-length']) || 0) > 2 * 1024 * 1024 * 1024) {
    return sendJson(res, 413, { error: '音频文件超过 2GB 限制' });
  }
  let bytes = 0;
  const counter = new Transform({
    transform(chunk, _enc, done) { bytes += chunk.length; done(null, chunk); },
  });
  try {
    await pipeline(req, counter, createWriteStream(target));
    if (bytes < 1024) {
      await rm(target, { force: true }).catch(() => {});
      return sendJson(res, 400, { error: '音频数据为空' });
    }
    audioSources.set(id, { path: target, at: Date.now() });
    sendJson(res, 200, { ok: true, bytes });
  } catch (err) {
    await rm(target, { force: true }).catch(() => {});
    if (!res.headersSent) sendJson(res, 500, { error: err?.message || '音频上传失败' });
  }
}

// HDR10 导出时先把源音频传上来，编码完再 mux 进 mkv。
const hdrAudioFiles = new Map();
async function handleHdrAudio(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(path.join(tmpRoot, 'hdr-audio'), { recursive: true });
  const id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const target = path.join(tmpRoot, 'hdr-audio', `${id}.bin`);
  await pipeline(req, createWriteStream(target));
  hdrAudioFiles.set(id, { path: target, at: Date.now() });
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [key, value] of hdrAudioFiles) {
    if (value.at < cutoff) { hdrAudioFiles.delete(key); rm(value.path, { force: true }).catch(() => {}); }
  }
  sendJson(res, 200, { id, bytes: (await stat(target)).size });
}
/** HDR10：请求体是一路 RGBA16F 裸帧（rgba64le），直接灌进 FFmpeg 的 stdin。 */
// 浏览器不支持流式 fetch 请求体（实测 ReadableStream 直接 Failed to fetch），
// 所以 HDR 改成「开一个会话 → 分块灌帧 → 收尾」三段式，每块都是普通 Blob。
const hdrJobs = new Map();

function hdrArgsFor(width, height, fps, outputPath, crf, present, maxCll, maxFall, base) {
  const masterDisplay = `G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(${present},1)`;
  return [
    '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba',
    '-s', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0',
    '-an',
    // 色调映射交给 zimg：SDR(bt709) → 线性 → BT.2020 / PQ，npl 决定 SDR 白映射到多少 nit。
    '-vf', 'zscale=pin=bt709:tin=bt709:min=bt709:rin=tv:p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=1000,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc:range=tv',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', String(crf),
    '-x265-params',
    `hdr10=1:hdr10-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display=${masterDisplay}:max-cll=${maxCll},${maxFall}`,
    '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc',
    outputPath,
  ];
}

/** HDR10 转码：吃一段普通录制的视频，转成 HEVC 10bit + PQ + BT.2020 + HDR10 元数据。 */
async function handleHdrTranscode(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const ffmpeg = await getFfmpegInfo();
  if (!ffmpeg.ok) return sendJson(res, 503, { error: '未检测到 FFmpeg，无法做 HDR10 转码' });
  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(tmpRoot, { recursive: true });
  const tmpDir = await mkdtemp(path.join(tmpRoot, 'hdrx-'));
  const input = path.join(tmpDir, 'source.bin');
  try {
    await pipeline(req, createWriteStream(input));
  } catch (err) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return sendJson(res, 400, { error: err?.message || '接收源文件失败' });
  }
  const base = safeName(req.headers['x-output-name'], 'neon-scope-hdr');
  const output = path.join(tmpDir, `${base.replace(/[^\w.-]/g, '_') || 'hdr'}.mkv`);
  const crf = Math.max(0, Math.min(51, Math.round(Number(req.headers['x-hdr-crf']) || 18)));
  const present = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-master-nits']) || 1000));
  const maxCll = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-max-cll']) || 1000));
  const maxFall = Math.max(50, Math.min(4000, Number(req.headers['x-hdr-max-fall']) || 400));
  const masterDisplay = `G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(${present},1)`;
  const args = [
    '-y', '-i', input,
    '-vf', 'zscale=pin=bt709:tin=bt709:min=bt709:rin=tv:p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=1000,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc:range=tv',
    '-c:v', 'libx265', '-preset', 'medium', '-crf', String(crf),
    '-x265-params',
    `hdr10=1:hdr10-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display=${masterDisplay}:max-cll=${maxCll},${maxFall}`,
    '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc',
    '-c:a', 'copy',
    output,
  ];
  const job = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let errText = '';
  job.stderr.on('data', (d) => { errText += d.toString(); if (errText.length > 8000) errText = errText.slice(-8000); });
  const code = await new Promise((resolve) => {
    job.on('error', (err) => resolve({ code: -1, errText: `${errText}\n${err.message}` }));
    job.on('close', (c) => resolve({ code: c, errText }));
  }).then((r) => r.code);
  if (code !== 0 || !existsSync(output)) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return sendJson(res, 500, { error: `HDR10 转码失败：${errText.slice(-800)}` });
  }
  const info = await stat(output);
  const asciiName = `${base.replace(/[^\x20-\x7E]/g, '_')}-hdr10.mkv`;
  res.writeHead(200, {
    'Content-Type': 'video/x-matroska',
    'Content-Length': info.size,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(`${base}-hdr10.mkv`)}`,
    'Cache-Control': 'no-store',
  });
  const stream = createReadStream(output);
  stream.pipe(res);
  stream.on('close', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
  stream.on('error', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
}
async function handleHdrStart(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const ffmpeg = await getFfmpegInfo();
  if (!ffmpeg.ok) return sendJson(res, 503, { error: '未检测到 FFmpeg，无法做 HDR10 编码' });
  const width = Math.max(2, Math.min(7680, Number(req.headers['x-hdr-width']) || 1920));
  const height = Math.max(2, Math.min(4320, Number(req.headers['x-hdr-height']) || 1080));
  const fps = Math.max(1, Math.min(240, Number(req.headers['x-hdr-fps']) || 60));
  const crf = Math.max(0, Math.min(51, Math.round(Number(req.headers['x-hdr-crf']) || 18)));
  const present = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-master-nits']) || 1000));
  const maxCll = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-max-cll']) || 1000));
  const maxFall = Math.max(50, Math.min(4000, Number(req.headers['x-hdr-max-fall']) || 400));
  const base = safeName(req.headers['x-output-name'], 'neon-scope-hdr');
  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(tmpRoot, { recursive: true });
  const tmpDir = await mkdtemp(path.join(tmpRoot, 'hdr-'));
  const output = path.join(tmpDir, `${base.replace(/[^\w.-]/g, '_') || 'hdr'}.mkv`);
  const args = hdrArgsFor(width, height, fps, output, crf, present, maxCll, maxFall, base);
  const proc = spawn('ffmpeg', args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let errText = '';
  proc.stderr.on('data', (d) => { errText += d.toString(); if (errText.length > 8000) errText = errText.slice(-8000); });
  const closed = new Promise((resolve) => {
    proc.on('error', (err) => resolve({ code: -1, errText: `${errText}\n${err.message}` }));
    proc.on('close', (code) => resolve({ code, errText }));
  });
  proc.stdin.on('error', () => { /* 客户端断开时 ignore */ });
  const id = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  hdrJobs.set(id, { proc, closed, output, tmpDir, base, errText: () => errText, width, height, fps });
  const cutoff = Date.now() - 3 * 60 * 60 * 1000;
  for (const [key, job] of hdrJobs) {
    if (job.at && job.at < cutoff) { hdrJobs.delete(key); try { job.proc.kill(); } catch { /* noop */ } rm(job.tmpDir, { recursive: true, force: true }).catch(() => {}); }
  }
  sendJson(res, 200, { id, args: args.slice(-2)[0] });
}

async function handleHdrChunk(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
  const job = hdrJobs.get(id);
  if (!job) return sendJson(res, 404, { error: 'HDR 会话不存在或已超时' });
  const chunks = [];
  try {
    for await (const chunk of req) chunks.push(chunk);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || '读取分块失败' });
  }
  const buffer = Buffer.concat(chunks);
  if (!buffer.length) return sendJson(res, 400, { error: '空分块' });
  const ok = await new Promise((resolve) => {
    if (!job.proc.stdin.writable) { resolve(false); return; }
    job.proc.stdin.write(buffer, (err) => resolve(!err));
  });
  if (!ok) {
    const result = await job.closed.catch(() => ({ code: -1, errText: '' }));
    hdrJobs.delete(id);
    return sendJson(res, 500, { error: `FFmpeg 已退出：${(result.errText || job.errText()).slice(-400)}` });
  }
  sendJson(res, 200, { bytes: buffer.length });
}

async function handleHdrFinish(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
  const job = hdrJobs.get(id);
  if (!job) return sendJson(res, 404, { error: 'HDR 会话不存在或已超时' });
  hdrJobs.delete(id);
  try { job.proc.stdin.end(); } catch { /* already closed */ }
  const result = await job.closed;
  if (result.code !== 0 || !existsSync(job.output)) {
    await rm(job.tmpDir, { recursive: true, force: true }).catch(() => {});
    return sendJson(res, 500, { error: `HDR10 编码失败：${(result.errText || '').slice(-800)}` });
  }
  let finalOutput = job.output;
  const audioId = String(req.headers['x-hdr-audio-id'] || '');
  const audioEntry = audioId ? hdrAudioFiles.get(audioId) : null;
  if (audioEntry && existsSync(audioEntry.path)) {
    const muxed = path.join(job.tmpDir, 'muxed.mkv');
    const muxArgs = ['-y', '-i', job.output, '-i', audioEntry.path, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-shortest', muxed];
    const muxCode = await new Promise((resolve) => {
      const mux = spawn('ffmpeg', muxArgs, { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
      mux.on('error', () => resolve(-1));
      mux.on('close', (code) => resolve(code));
    });
    if (muxCode === 0 && existsSync(muxed)) {
      finalOutput = muxed;
      hdrAudioFiles.delete(audioId);
      rm(audioEntry.path, { force: true }).catch(() => {});
    }
  }
  const keep = req.headers['x-hdr-keep'] === '1';
  if (keep) {
    const keepDir = path.join(ROOT, '.neon-scope-tmp', 'hdr-keep');
    await mkdir(keepDir, { recursive: true });
    await copyFile(finalOutput, path.join(keepDir, `${job.base}.mkv`)).catch(() => {});
  }
  const info = await stat(finalOutput);
  const asciiName = `${job.base.replace(/[^\x20-\x7E]/g, '_')}.mkv`;
  res.writeHead(200, {
    'Content-Type': 'video/x-matroska',
    'Content-Length': info.size,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(`${job.base}.mkv`)}`,
    'Cache-Control': 'no-store',
  });
  const stream = createReadStream(finalOutput);
  stream.pipe(res);
  stream.on('close', () => rm(job.tmpDir, { recursive: true, force: true }).catch(() => {}));
  stream.on('error', () => rm(job.tmpDir, { recursive: true, force: true }).catch(() => {}));
}
async function handleHdrEncode(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const ffmpeg = await getFfmpegInfo();
  if (!ffmpeg.ok) return sendJson(res, 503, { error: '未检测到 FFmpeg，无法做 HDR10 编码' });

  const width = Math.max(2, Math.min(7680, Number(req.headers['x-hdr-width']) || 1920));
  const height = Math.max(2, Math.min(4320, Number(req.headers['x-hdr-height']) || 1080));
  const fps = Math.max(1, Math.min(240, Number(req.headers['x-hdr-fps']) || 60));
  const base = safeName(req.headers['x-output-name'], 'neon-scope-hdr');
  const present = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-master-nits']) || 1000));
  const maxCll = Math.max(100, Math.min(4000, Number(req.headers['x-hdr-max-cll']) || 1000));
  const maxFall = Math.max(50, Math.min(4000, Number(req.headers['x-hdr-max-fall']) || 400));
  const crf = Math.max(0, Math.min(51, Math.round(Number(req.headers['x-hdr-crf']) || 18)));

  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(tmpRoot, { recursive: true });
  const tmpDir = await mkdtemp(path.join(tmpRoot, 'hdr-'));
  const output = path.join(tmpDir, `${base.replace(/[^\w.-]/g, '_') || 'hdr'}.mkv`);
  const masterDisplay = `G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(${present},1)`;

  const args = [
    '-y',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba64le',
    '-s', `${width}x${height}`,
    '-framerate', String(fps),
    '-i', 'pipe:0',
    '-an',
    // 色调映射交给 zimg：SDR(bt709) → 线性 → BT.2020 / PQ，npl 决定 SDR 白映射到多少 nit。
    '-vf', 'zscale=pin=bt709:tin=bt709:min=bt709:rin=tv:p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=1000,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc:range=tv',
    '-c:v', 'libx265',
    '-preset', 'medium',
    '-crf', String(crf),
    '-x265-params',
    `hdr10=1:hdr10-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display=${masterDisplay}:max-cll=${maxCll},${maxFall}`,
    '-color_primaries', 'bt2020',
    '-color_trc', 'smpte2084',
    '-colorspace', 'bt2020nc',
    output,
  ];

  const job = spawn('ffmpeg', args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let errText = '';
  job.stderr.on('data', (d) => {
    errText += d.toString();
    if (errText.length > 8000) errText = errText.slice(-8000);
  });
  const done = new Promise((resolve) => {
    job.on('error', (err) => resolve({ code: -1, errText: `${errText}\n${err.message}` }));
    job.on('close', (code) => resolve({ code, errText }));
  });
  req.on('aborted', () => { try { job.stdin.end(); } catch { /* already closed */ } });
  try {
    await pipeline(req, job.stdin);
  } catch (err) {
    try { job.stdin.destroy(); } catch { /* ignore */ }
  }
  const result = await done;
  // 有源音频就 mux 进来（视频流直接 copy，不重编码）。
  const audioId = String(req.headers['x-hdr-audio-id'] || '');
  const audioEntry = audioId ? hdrAudioFiles.get(audioId) : null;
  let muxed = output;
  if (result.code === 0 && audioEntry && existsSync(audioEntry.path)) {
    muxed = path.join(tmpDir, 'muxed.mkv');
    const muxArgs = ['-y', '-i', output, '-i', audioEntry.path,
      '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-shortest', muxed];
    const mux = spawn('ffmpeg', muxArgs, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let muxErr = '';
    mux.stderr.on('data', (d) => { muxErr += d.toString(); if (muxErr.length > 4000) muxErr = muxErr.slice(-4000); });
    const muxCode = await new Promise((resolve) => {
      mux.on('error', (err) => resolve(-1));
      mux.on('close', (code) => resolve(code));
    });
    if (muxCode === 0 && existsSync(muxed)) {
      hdrAudioFiles.delete(audioId);
      rm(audioEntry.path, { force: true }).catch(() => {});
    } else {
      muxed = output;
      console.warn('[hdr] mux failed:', muxErr.slice(-400));
    }
  }
  const finalOutput = muxed;
  if (result.code !== 0 || !existsSync(finalOutput)) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return sendJson(res, 500, { error: `HDR10 编码失败：${result.errText.slice(-800)}` });
  }
  const info = await stat(finalOutput);
  // 调试用：带 X-HDR-Keep 时把产物留在磁盘上，方便本地验证。
  if (req.headers['x-hdr-keep'] === '1') {
    const keepDir = path.join(tmpRoot, 'hdr-keep');
    await mkdir(keepDir, { recursive: true });
    const keepPath = path.join(keepDir, path.basename(finalOutput));
    await copyFile(finalOutput, keepPath);
    console.log(`[hdr] kept ${keepPath}`);
  }
  const asciiName = `${base.replace(/[^\x20-\x7E]/g, '_')}.mkv`;
  res.writeHead(200, {
    'Content-Type': 'video/x-matroska',
    'Content-Length': info.size,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(`${base}.mkv`)}`,
    'Cache-Control': 'no-store',
  });
  const stream = createReadStream(finalOutput);
  stream.pipe(res);
  stream.on('close', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
  stream.on('error', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
}

async function handleConvert(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const ffmpeg = await getFfmpegInfo();
  if (!ffmpeg.ok) return sendJson(res, 503, { error: '未检测到 FFmpeg。请安装 FFmpeg 并加入 PATH，或改用 WebM 导出。' });
  const contentLength = Number(req.headers['content-length']) || 0;
  if (contentLength > 3 * 1024 * 1024 * 1024) {
    return sendJson(res, 413, { error: '文件超过 3GB 限制' });
  }

  const base = safeName(req.headers['x-output-name'], 'neon-scope');
  const rawContainer = String(req.headers['x-container'] || '').toLowerCase();
  const container = oneOf(rawContainer, Object.keys(CONTAINER_TYPES), 'mp4');
  const codec = oneOf(req.headers['x-codec'], VIDEO_CODECS, 'h264');
  const encoders = ffmpeg.encoders || [];
  const requestedVendor = oneOf(String(req.headers['x-encoder'] || 'auto').toLowerCase(), ENCODER_VENDORS, 'auto');
  const hwVendors = ffmpeg.hwVendors || [];
  const encoder = resolveEncoder(codec, requestedVendor, encoders, hwVendors);
  if (!encoder) {
    return sendJson(res, 400, { error: `当前 FFmpeg 不支持 ${codec.toUpperCase()} 编码，请改用其他编码或更新 FFmpeg。` });
  }
  const crfRaw = Number(req.headers['x-video-crf']);
  const crf = Number.isFinite(crfRaw)
    ? Math.max(0, Math.min(CRF_MAX[codec], Math.round(crfRaw)))
    : CRF_DEFAULT[codec];
  const preset = X264_PRESETS.has(req.headers['x-preset']) ? req.headers['x-preset'] : 'medium';
  const fps = Math.max(1, Math.min(240, Number(req.headers['x-fps']) || 60));
  const gopSeconds = Math.max(0.5, Math.min(10, Number(req.headers['x-gop']) || 2));
  const gopFrames = Math.max(1, Math.round(gopSeconds * fps));
  // 采样率白名单：88.2 kHz 以上是升采样模拟，由 FFmpeg 重采样写出。
  const allowedRates = [44100, 48000, 88200, 96000, 192000];
  const requestedRate = Number(req.headers['x-sample-rate']);
  const sampleRate = allowedRates.includes(requestedRate) ? requestedRate : 48000;
  const audioChannels = Number(req.headers['x-audio-channels']) === 6 ? 6 : 2;

  // ── 纯音频导出（FLAC / WAV）：不涉及视频流，直接编码音频 ──────────
  if (rawContainer === 'flac' || rawContainer === 'wav') {
    const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
    await mkdir(tmpRoot, { recursive: true });
    const tmpDir = await mkdtemp(path.join(tmpRoot, 'audio-'));
    const input = path.join(tmpDir, 'input.wav');
    const output = path.join(tmpDir, `output.${rawContainer}`);
    const depth = String(req.headers['x-bit-depth'] || '24');
    const sampleFmt = depth === '16' ? 's16' : depth === '32f' ? 'flt' : 's32';
    const audioCodecName = rawContainer === 'flac'
      ? 'flac'
      : depth === '16' ? 'pcm_s16le' : depth === '32f' ? 'pcm_f32le' : 'pcm_s24le';
    const args = ['-y', '-i', input, '-vn', '-ar', String(sampleRate), '-ac', String(audioChannels), '-c:a', audioCodecName];
    // FLAC 只支持整数样本，32 bit 浮点会落到 s32。
    args.push('-sample_fmt', rawContainer === 'flac' && sampleFmt === 'flt' ? 's32' : sampleFmt, output);
    try {
      await pipeline(req, createWriteStream(input));
      const result = await new Promise((resolve) => {
        let errText = '';
        let ff;
        try {
          ff = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        } catch (err) {
          resolve({ code: -1, errText: err.message });
          return;
        }
        ff.stderr.on('data', (d) => {
          errText += d.toString();
          if (errText.length > 6000) errText = errText.slice(-6000);
        });
        ff.on('error', (err) => resolve({ code: -1, errText: `${errText}\n${err.message}` }));
        ff.on('close', (code) => resolve({ code, errText }));
      });
      if (result.code !== 0) {
        await rm(tmpDir, { recursive: true, force: true });
        return sendJson(res, 500, { error: `FFmpeg 音频编码失败：${result.errText.slice(-800)}` });
      }
      const info = await stat(output);
      const asciiName = `${base.replace(/[^\x20-\x7E]/g, '_')}.${rawContainer}`;
      res.writeHead(200, {
        'Content-Type': rawContainer === 'flac' ? 'audio/flac' : 'audio/wav',
        'Content-Length': info.size,
        'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(`${base}.${rawContainer}`)}`,
        'Cache-Control': 'no-store',
      });
      const out = createReadStream(output);
      out.pipe(res);
      out.on('close', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
      out.on('error', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
    } catch (err) {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || '音频编码失败' });
    }
    return;
  }

  const audioBitrate = Math.max(64, Math.min(512, Math.round(Number(req.headers['x-audio-bitrate']) || 192)));
  let audioCodec = oneOf(req.headers['x-audio-codec'], AUDIO_CODECS, container === 'webm' ? 'opus' : 'aac');
  if (container === 'webm') audioCodec = 'opus';
  if (container === 'mp4' || container === 'mov') audioCodec = 'aac';
  const audioEncoder = audioCodec === 'opus'
    ? (encoders.length === 0 || encoders.includes('libopus') ? 'libopus'
      : encoders.includes('opus') ? 'opus' : null)
    : 'aac';
  if (!audioEncoder) {
    return sendJson(res, 400, { error: '当前 FFmpeg 不支持 OPUS 编码，无法封装 WebM。' });
  }
  const logId = String(req.headers['x-log-id'] || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
  const logJob = convertLogJob(logId);
  const playbackRate = Math.max(0.05, Math.min(1, Number(req.headers['x-playback-rate']) || 1));
  const retime = playbackRate < 0.995;
  if (logJob) {
    logJob.lines.length = 0;
    pushConvertLog(logJob, `retime ${playbackRate.toFixed(4)}x  fps ${fps}  codec ${codec}`);
    pushConvertLog(logJob, `encoder ${encoder}  vendor ${requestedVendor}  hardware ${encoderKind(encoder) !== 'software' ? 'yes' : 'no'}`);
  }
  const tmpRoot = path.join(ROOT, '.neon-scope-tmp');
  await mkdir(tmpRoot, { recursive: true });
  const tmpDir = await mkdtemp(path.join(tmpRoot, 'job-'));
  const input = path.join(tmpDir, 'input.webm');
  const output = path.join(tmpDir, `output.${container}`);
  const audioEntry = req.headers['x-audio-original'] === '1' ? audioSources.get(logId) : null;
  const originalAudio = audioEntry && existsSync(audioEntry.path) ? audioEntry.path : null;
  audioSources.delete(logId);
  if (logJob) {
    pushConvertLog(logJob, originalAudio ? 'audio source: original file' : 'audio source: recorded stream');
  }

  let bytes = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > 3 * 1024 * 1024 * 1024) tooLarge = true;
  });

  try {
    await pipeline(req, createWriteStream(input));
    if (tooLarge) {
      await rm(tmpDir, { recursive: true, force: true });
      return sendJson(res, 413, { error: '文件超过 3GB 限制' });
    }
    if (!existsSync(input) || bytes < 1024) {
      await rm(tmpDir, { recursive: true, force: true });
      return sendJson(res, 400, { error: '上传的视频流为空或损坏' });
    }

    const buildArgs = (videoEncoder) => {
      const args = [
        '-hide_banner', '-loglevel', 'info', '-stats', '-stats_period', '1', '-y',
        '-i', input,
      ];
      if (originalAudio) args.push('-i', originalAudio);
      args.push(
        '-map', '0:v:0', '-map', originalAudio ? '1:a:0' : '0:a:0?',
        '-vf', `${retime ? `setpts=${playbackRate.toFixed(4)}*PTS,` : ''}scale=trunc(iw/2)*2:trunc(ih/2)*2`,
      );
      if (retime) args.push('-r', String(fps));
      args.push(...videoEncoderArgs(videoEncoder, preset, crf, codec));
      if (needsHvc1Tag(videoEncoder)) args.push('-tag:v', 'hvc1');
      args.push('-pix_fmt', 'yuv420p', '-g', String(gopFrames));
      if (retime && !originalAudio) args.push('-af', `atempo=${(1 / playbackRate).toFixed(4)}`);
      if (container === 'mp4' || container === 'mov') args.push('-movflags', '+faststart');
      args.push('-c:a', audioEncoder, '-b:a', `${audioBitrate}k`);
      args.push('-ar', audioCodec === 'opus' ? '48000' : String(sampleRate));
      // 伪杜比：矩阵上混到 6 声道（模拟，不是真正的 Dolby 编码）。
      if (audioChannels === 6) args.push('-ac', '6');
      args.push('-shortest', output);
      return args;
    };

    const fallback = encoderKind(encoder) === 'software' ? null : resolveEncoder(codec, 'software', encoders);
    const attempts = fallback && fallback !== encoder ? [encoder, fallback] : [encoder];
    let code = -1;
    let errText = '';
    for (let attempt = 0; attempt < attempts.length; attempt++) {
      if (logJob?.cancelled) break;
      const current = attempts[attempt];
      if (attempt > 0) pushConvertLog(logJob, `硬件编码失败，回退软件编码 ${current}`);
      let ff;
      try {
        ff = spawn('ffmpeg', buildArgs(current), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      } catch (err) {
        errText = err.message;
        code = -1;
        break;
      }
      if (logId) convertProcs.set(logId, ff);
      let logBuffer = '';
      const onClose = () => {
        if (ff.exitCode === null && !ff.killed) {
          killProcessTree(ff);
          if (logJob) { logJob.done = true; logJob.error = '客户端已取消'; logJob.cancelled = true; }
        }
      };
      res.once('close', onClose);
      ff.stderr.on('data', (d) => {
        const text = d.toString();
        errText += text;
        if (errText.length > 8000) errText = errText.slice(-8000);
        if (logJob) {
          logBuffer += text;
          if (logBuffer.length > 64 * 1024) logBuffer = logBuffer.slice(-8192);
          const cut = Math.max(logBuffer.lastIndexOf('\n'), logBuffer.lastIndexOf('\r'));
          if (cut >= 0) {
            pushConvertLog(logJob, logBuffer.slice(0, cut));
            logBuffer = logBuffer.slice(cut + 1);
          }
        }
      });
      code = await new Promise((resolve) => {
        ff.on('error', (err) => { errText = `${errText}\n${err.message}`; resolve(-1); });
        ff.on('close', resolve);
      });
      res.off('close', onClose);
      if (logId) convertProcs.delete(logId);
      if (logJob && logBuffer.trim()) pushConvertLog(logJob, logBuffer);
      if (code === 0) {
        if (attempt > 0) pushConvertLog(logJob, `已回退到 ${current} 完成编码`);
        break;
      }
      if (logJob?.cancelled) break;
      if (attempt + 1 < attempts.length) pushConvertLog(logJob, `${current} 失败（exit ${code}），尝试软件编码…`);
    }
    if (logJob) {
      logJob.done = true;
      logJob.error = logJob.cancelled ? '已取消' : code === 0 ? null : `FFmpeg exit ${code}`;
      if (code === 0) pushConvertLog(logJob, '封装完成');
    }
    if (logJob?.cancelled) {
      await rm(tmpDir, { recursive: true, force: true });
      if (!res.headersSent && !res.destroyed) sendJson(res, 499, { error: '已取消' });
      return;
    }
    if (code !== 0) {
      await rm(tmpDir, { recursive: true, force: true });
      return sendJson(res, 500, { error: `FFmpeg 转码失败：${errText.slice(-1000) || `exit ${code}`}` });
    }
    const info = await stat(output);
    const asciiName = `${base.replace(/[^\x20-\x7E]/g, '_')}.${container}`;
    res.writeHead(200, {
      'Content-Type': CONTAINER_TYPES[container],
      'Content-Length': info.size,
      'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(`${base}.${container}`)}`,
      'Cache-Control': 'no-store',
    });
    const stream = createReadStream(output);
    stream.pipe(res);
    stream.on('close', () => rm(tmpDir, { recursive: true, force: true }).catch(() => {}));
    stream.on('error', () => {
      if (!res.headersSent) sendJson(res, 500, { error: '读取转码文件失败' });
      rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    });
  } catch (err) {
    if (logJob && !logJob.cancelled) {
      logJob.done = true;
      logJob.error = err?.message || '转码服务异常';
      pushConvertLog(logJob, `error: ${logJob.error}`);
    }
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (!res.headersSent) sendJson(res, 500, { error: err?.message || '转码服务异常' });
  } finally {
    if (originalAudio) rm(originalAudio, { force: true }).catch(() => {});
  }
}

let clientConnected = false;
async function handleStatic(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/index.html' && !clientConnected) {
    clientConnected = true;
    console.log('  Browser connected. NEON//SCOPE is ready.');
  }
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, 'index.html')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not a file');
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 / Not found');
  }
}

const NET_PROXY_MAX_BODY = 256 * 1024;
const NET_PROXY_MAX_RESPONSE = 5 * 1024 * 1024;

function readRequestJson(req, limit = NET_PROXY_MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(new Error('请求体必须是 JSON')); }
    });
    req.on('error', reject);
  });
}

function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateAddress(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!ip) return true;
  if (ip.includes(':')) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('fe80') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return false;
  }
  return isPrivateIPv4(ip);
}

async function assertPublicUrl(raw) {
  let url;
  try { url = new URL(String(raw)); } catch { throw new Error('URL 无效'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('只允许 http(s) URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new Error('URL 缺少主机名');
  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local') || lower.endsWith('.internal')) {
    throw new Error('不允许访问本机或内网地址');
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (isPrivateIPv4(host)) throw new Error('不允许访问内网地址');
    return url;
  }
  if (host.includes(':')) {
    if (isPrivateAddress(host)) throw new Error('不允许访问内网地址');
    return url;
  }
  const addresses = await dns.lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new Error('域名解析失败');
  if (addresses.some((item) => isPrivateAddress(item.address))) throw new Error('不允许访问内网地址');
  return url;
}

const HOP_HEADERS = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'proxy-connection', 'accept-encoding']);

async function handleNetProxy(req, res) {
  if (req.method !== 'POST') { sendJson(res, 405, { error: 'Method not allowed' }); return; }
  let payload;
  try { payload = await readRequestJson(req); }
  catch (err) { sendJson(res, 400, { error: err.message }); return; }
  const timeoutMs = Math.min(60000, Math.max(1000, Number(payload.timeoutMs) || 15000));
  const method = String(payload.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    sendJson(res, 400, { error: '不支持的请求方法' });
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let target = await assertPublicUrl(payload.url);
    let response = null;
    for (let hop = 0; hop <= 3; hop += 1) {
      const headers = {};
      for (const [key, value] of Object.entries(payload.headers || {})) {
        if (!key || HOP_HEADERS.has(String(key).toLowerCase())) continue;
        headers[String(key)] = String(value);
      }
      const init = { method, headers, redirect: 'manual', signal: controller.signal };
      if (!['GET', 'HEAD'].includes(method) && typeof payload.body === 'string') init.body = payload.body;
      response = await fetch(target, init);
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('location');
      if (!location || !['GET', 'HEAD'].includes(method)) break;
      target = await assertPublicUrl(new URL(location, target).href);
    }
    const lengthHeader = Number(response.headers.get('content-length') || 0);
    if (lengthHeader > NET_PROXY_MAX_RESPONSE) throw new Error('响应过大');
    const reader = response.body?.getReader();
    let total = 0;
    const chunks = [];
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > NET_PROXY_MAX_RESPONSE) {
          controller.abort();
          throw new Error('响应过大');
        }
        chunks.push(Buffer.from(value));
      }
    }
    const buffer = Buffer.concat(chunks);
    const contentType = response.headers.get('content-type') || '';
    const isText = /^(text\/|application\/(json|xml|javascript|x-www-form-urlencoded)|image\/svg)/i.test(contentType);
    const outHeaders = {};
    for (const name of ['content-type', 'cache-control', 'etag', 'last-modified']) {
      const value = response.headers.get(name);
      if (value) outHeaders[name] = value;
    }
    sendJson(res, 200, {
      status: response.status,
      statusText: response.statusText || '',
      headers: outHeaders,
      ...(payload.binary || !isText
        ? { base64: buffer.toString('base64') }
        : { text: buffer.toString('utf8') }),
    });
  } catch (err) {
    sendJson(res, 502, { error: `代理请求失败：${err?.message || err}` });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer((req, res) => {
  if (req.url?.startsWith('/api/net-proxy')) {
    handleNetProxy(req, res).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || '代理异常' });
    });
    return;
  }
  if (req.url?.startsWith('/api/health')) {
    getFfmpegInfo().then(async (info) => sendJson(res, 200, {
      ffmpeg: info.ok,
      version: info.version,
      platform: process.platform,
      codecs: info.codecs || [],
      audioCodecs: info.audioCodecs || [],
      encoders: info.encoders || [],
      hwVendors: info.hwVendors || [],
      tempFreeBytes: await freeSpaceBytes(ROOT),
    }));
    return;
  }
  if (req.url?.startsWith('/api/hdr-audio')) {
    handleHdrAudio(req, res).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || '音频上传失败' });
    });
    return;
  }  if (req.url?.startsWith('/api/hdr-transcode')) {
    handleHdrTranscode(req, res).catch((err) => { if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'HDR 转码失败' }); });
    return;
  }
  if (req.url?.startsWith('/api/hdr-start')) {
    handleHdrStart(req, res).catch((err) => { if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'HDR 会话创建失败' }); });
    return;
  }
  if (req.url?.startsWith('/api/hdr-chunk')) {
    handleHdrChunk(req, res).catch((err) => { if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'HDR 分块失败' }); });
    return;
  }
  if (req.url?.startsWith('/api/hdr-finish')) {
    handleHdrFinish(req, res).catch((err) => { if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'HDR 收尾失败' }); });
    return;
  }  if (req.url?.startsWith('/api/hdr-encode')) {
    handleHdrEncode(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'HDR10 编码失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/autosave')) {
    handleAutosave(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { ok: false, message: err?.message || '自动存档失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/saves')) {
    handleListSaves(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { ok: false, files: [], message: err?.message || '读取存档目录失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/save-archive')) {
    handleSaveArchive(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { ok: false, message: err?.message || '存档保存失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/last-archive') || req.url?.startsWith('/api/recent-audio')) {
    const kind = req.url.startsWith('/api/last-archive') ? 'archive' : 'audio';
    handleRecentFile(req, res, kind).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || '读取最近文件失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/convert/cancel')) {
    if (req.method !== 'POST') { sendJson(res, 405, { error: 'Method not allowed' }); return; }
    const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
    const key = String(id).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
    const job = key ? convertJobs.get(key) : null;
    const child = key ? convertProcs.get(key) : null;
    let killed = false;
    if (child) {
      killProcessTree(child);
      killed = true;
      convertProcs.delete(key);
    }
    if (job) {
      job.cancelled = true;
      job.done = true;
      job.error = '已取消';
      job.updatedAt = Date.now();
      pushConvertLog(job, '已取消（客户端请求）');
    }
    sendJson(res, 200, { ok: true, killed });
    return;
  }
  if (req.url?.startsWith('/api/audio-source')) {
    handleAudioSource(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || '音频上传失败' });
    });
    return;
  }
  if (req.url?.startsWith('/api/convert/log')) {
    const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
    const job = convertJobs.get(String(id).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64));
    sendJson(res, 200, {
      lines: job ? job.lines : [],
      done: job ? job.done : false,
      error: job ? job.error : null,
    });
    return;
  }
  if (req.url?.startsWith('/api/convert')) {
    handleConvert(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || 'internal error' });
    });
    return;
  }
  handleStatic(req, res);
});

server.listen(PORT, HOST, async () => {
  const ff = await getFfmpegInfo();
  const url = `http://${HOST}:${PORT}`;
  console.log('');
  console.log('  NEON//SCOPE  /  realtime audio visualizer');
  console.log('  -------------------------------------------');
  console.log(`  Workbench  ${url}`);
  console.log(`  FFmpeg     ${ff.ok ? ff.version : 'not found - WebM export only'}`);
  console.log('  (Ctrl+C to stop the server)');
  console.log('');
  if (OPEN_BROWSER) console.log('  Opening the workbench in your default browser...');
  else console.log('  Open http://127.0.0.1:8642 if the app window did not open.');
  if (OPEN_BROWSER) {
    setTimeout(() => {
      const cmd = process.platform === 'win32'
        ? `start "" "${url}"`
        : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
      exec(cmd, () => {});
    }, 450);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。设置 PORT 环境变量或关闭占用该端口的程序。`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
