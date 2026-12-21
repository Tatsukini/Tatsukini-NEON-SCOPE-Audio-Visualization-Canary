// Copyright (C) 2026 Tatsukini
// js/app/export-ui.js — 导出面板 UI / 导出设置 / 纯音频导出 / 开始录制导出
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, exportUiMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function exportUiMixin(ctx) {
  const { EXPORT_QUALITIES, clamp, formatShortTime, humanBytes, VideoExporter, downloadBlob, sanitizeFilename, pickMime, pickDirectMime, convertTempEstimate, resampleBuffer, encodeWav, $, EXPORT_CONTAINER_CODECS, EXPORT_CONTAINER_AUDIO, EXPORT_CODEC_LABELS, EXPORT_SAMPLE_RATES } = ctx;
  return {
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
      },

    _exportPresetLabel() {
        const q = EXPORT_QUALITIES[this.exportSettings.quality] || EXPORT_QUALITIES[1080];
        return `${q.label} · ${this.exportSettings.fps}FPS`;
      },

    _containerCodecs(format) {
        return EXPORT_CONTAINER_CODECS[format] || EXPORT_CONTAINER_CODECS.mp4;
      },

    _containerAudio(format) {
        return EXPORT_CONTAINER_AUDIO[format] || EXPORT_CONTAINER_AUDIO.mp4;
      },

    _defaultCodec(format) {
        return format === 'webm' ? 'vp9' : 'h264';
      },

    _codecAvailable(codec) {
        if ((this.state.ffmpegCodecs || []).includes(codec)) return true;
        if (codec === 'h264') return !!pickMime('mp4');
        if (codec === 'vp9' || codec === 'vp8') return !!pickMime('webm', codec);
        return false;
      },

    _directExportAvailable(es = this.exportSettings) {
        return es.crf === 'auto' && es.encoder === 'auto' && !!pickDirectMime(es.format, es.codec);
      },

    _hwEncoderMap() {
        return {
          nvidia: { h264: 'h264_nvenc', h265: 'hevc_nvenc', av1: 'av1_nvenc' },
          amd: { h264: 'h264_amf', h265: 'hevc_amf', av1: 'av1_amf' },
          intel: { h264: 'h264_qsv', h265: 'hevc_qsv', av1: 'av1_qsv' },
        };
      },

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
      },

    _availableHwVendors() {
        const list = this.state.ffmpegEncoders || [];
        const detected = this.state.ffmpegHwVendors || [];
        return Object.entries(this._hwEncoderMap())
          .filter(([vendor, map]) => detected.includes(vendor)
            && (!list.length || Object.values(map).some((name) => list.includes(name))))
          .map(([vendor]) => vendor);
      },

    _normalizeExportSettings() {
        const es = this.exportSettings;
        const qualities = Object.keys(EXPORT_QUALITIES).map(Number);
        es.quality = qualities.includes(Number(es.quality)) ? Number(es.quality) : 1080;
        es.fps = clamp(Math.round(Number(es.fps) || 60), 1, 240);
        es.bitrate = clamp(Math.round(Number(es.bitrate) || 24), 1, 200);
        es.format = EXPORT_CONTAINER_CODECS[es.format] ? es.format : 'mp4';
        es.range = ['full', '10', '30', 'custom'].includes(String(es.range)) ? String(es.range) : 'full';
        es.aspect = ['16:9', '9:16', '1:1', '4:5'].includes(String(es.aspect)) ? String(es.aspect) : '16:9';
        es.rangeStart = clamp(Number(es.rangeStart) || 0, 0, 86400);
        es.rangeEnd = clamp(Number(es.rangeEnd) || 0, 0, 86400);
        es.batchSegments = typeof es.batchSegments === 'string' ? es.batchSegments.slice(0, 4000) : '';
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
      },

    _setExportAdvPage(page) {
        this.exportSettings.advPage = Number(page) === 2 ? 2 : 1;
        this._syncExportUI();
        this._persist();
      },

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
      },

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
      },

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
      },

    _toggleExportAdvanced(open) {
        this.exportSettings.advancedOpen = !!open;
        this._syncExportUI();
        this._persist();
      },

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
        if (d.exportAspectSelect) d.exportAspectSelect.value = es.aspect;
        if (d.exportRangeStart) d.exportRangeStart.value = String(es.rangeStart || 0);
        if (d.exportRangeEnd) d.exportRangeEnd.value = es.rangeEnd ? String(es.rangeEnd) : '';
        if (d.exportBatchSegments) d.exportBatchSegments.value = es.batchSegments || '';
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
    
        const dims = this._exportDimensions();
        d.exportSummaryQuality.textContent = `${dims.w} × ${dims.h} · ${es.fps} FPS`;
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
        if (es.aspect !== '16:9') warning.push('竖屏 / 方屏模板是居中裁切：舞台仍按 16:9 布局，靠边的模块会被裁掉，请把内容放在中央安全区。');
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
      },

    _exportDimensions() {
        const es = this._normalizeExportSettings();
        const q = EXPORT_QUALITIES[es.quality] || EXPORT_QUALITIES[1080];
        switch (es.aspect) {
            case '9:16': return { w: q.h, h: q.w };
            case '1:1': return { w: q.h, h: q.h };
            case '4:5': return { w: Math.round(q.h * 0.8), h: q.h };
            default: return { w: q.w, h: q.h };
        }
    },

    _exportSegments() {
        const es = this.exportSettings;
        const total = Math.max(0, Number(this.audio.duration) || 0);
        if (!total) return [];
        const makeSeg = (a, b) => {
            const start = clamp(Number(a) || 0, 0, total);
            const end = clamp(Number(b) || 0, 0, total);
            if (!(end - start > 0.05)) return null;
            return { start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, duration: Math.round((end - start) * 100) / 100 };
        };
        const batch = String(es.batchSegments || '').split(/[;；\n]+/).map((x) => x.trim()).filter(Boolean);
        if (batch.length) {
            const out = [];
            for (const line of batch.slice(0, 40)) {
                const m = line.match(/^(\d+(?:\.\d+)?)\s*(?:-|~|～|至|到|,|，)\s*(\d+(?:\.\d+)?)$/);
                if (!m) continue;
                const seg = makeSeg(m[1], m[2]);
                if (seg) out.push(seg);
            }
            return out;
        }
        if (es.range === 'custom') {
            const seg = makeSeg(es.rangeStart, es.rangeEnd || total);
            return seg ? [seg] : [];
        }
        if (es.range === 'full') {
            const seg = makeSeg(0, total);
            return seg ? [seg] : [];
        }
        const seg = makeSeg(0, Math.min(total, Number(es.range) || total));
        return seg ? [seg] : [];
    },

    _exportDuration() {
        const segs = this._exportSegments();
        if (segs.length) return segs.reduce((sum, seg) => sum + seg.duration, 0);
        if (this.exportSettings.range === 'custom') return 0;
        let duration = this.audio.duration || 0;
        if (this.exportSettings.range !== 'full') {
            duration = Math.min(duration, Number(this.exportSettings.range) || duration);
        }
        return Math.max(0, duration);
    },

    async _startExport() {
        // 导出日志窗口改为手动打开：导出过程不弹任何窗口
        if (this.state.exporting) return;
        if (!this.audio.hasAudio) { this._toast('没有可导出的音频', 'error'); return; }
        this._normalizeExportSettings();
        const dims = this._exportDimensions();
        const segments = this._exportSegments();
        const duration = segments.reduce((sum, seg) => sum + seg.duration, 0);
        if (!segments.length || duration < 0.5) {
            this._toast('没有有效的导出片段：请检查开始 / 结束时间（结束需大于开始）', 'error', 5200);
            return;
        }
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
        let completed = 0;
        let cancelled = false;
        try {
            // AAC / Opus 有采样率上限，超出时明确告知而不是让 FFmpeg 报错。
            // 伪 Hi-Res 勾选时强制 96 kHz 升采样。
            let exportSampleRate = this.exportSettings.fakeHires
                ? Math.max(96000, this.exportSettings.sampleRate)
                : this.exportSettings.sampleRate;
            const rateCap = this.exportSettings.audioCodec === 'opus' ? 48000 : 96000;
            if (exportSampleRate > rateCap) {
                this._toast(`${this.exportSettings.audioCodec === 'opus' ? 'Opus' : 'AAC'} 最高支持 ${Math.round(rateCap / 1000)} kHz，本次按 ${Math.round(rateCap / 1000)} kHz 导出`, 'error', 5200);
                exportSampleRate = rateCap;
            }
            const multi = segments.length > 1;
            for (let segIndex = 0; segIndex < segments.length; segIndex += 1) {
                const seg = segments[segIndex];
                const segFilename = multi ? `${filename}-p${String(segIndex + 1).padStart(2, '0')}` : filename;
                this.dom.progressTitle.textContent = multi ? `正在导出片段 ${segIndex + 1} / ${segments.length}…` : '正在初始化渲染管线…';
                this.dom.progressHint.textContent = multi
                    ? `片段 ${formatShortTime(seg.start)} – ${formatShortTime(seg.end)} · 结束后继续下一段`
                    : '请保持此标签页处于前台，录制期间请勿切换窗口。';
                this._logMirrorCount = 0;
                result = await this._exporter.start({
                    width: dims.w,
                    height: dims.h,
                    fps: this.exportSettings.fps,
                    bitrateMbps: this.exportSettings.bitrate,
                    format: this.exportSettings.format,
                    range: seg.duration,
                    startAt: seg.start,
                    filename: segFilename,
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
                if (result?.cancelled) { cancelled = true; break; }
                if (result?.blob) {
                    downloadBlob(result.blob, result.filename);
                    completed += 1;
                    if (multi) this._toast(`片段 ${segIndex + 1}/${segments.length} 已完成 · ${result.filename}`, 'success', 3600);
                }
            }
            if (cancelled) {
                this._toast('已取消导出');
            } else if (completed > 0) {
                if (multi) {
                    this._toast(`导出完成 · ${completed} 个片段`, 'success', 6500);
                } else {
                    const note = result?.note ? ` · ${result.note}` : '';
                    this._toast(`导出完成 · ${result.filename}${note}`, 'success', result?.note ? 9000 : 5200);
                }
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
      },

  };
}
