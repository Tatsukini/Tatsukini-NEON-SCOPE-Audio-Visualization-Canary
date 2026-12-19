// Copyright (C) 2026 Tatsukini
// js/app/playback.js — 播放/暂停/跳转、音频状态、tick、开始遮罩、启动引导（_boot）
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, playbackMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function playbackMixin(ctx) {
  const { hexToRgb, clamp, formatTime, formatTC, rgba, formatShortTime, t, $ } = ctx;
  return {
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
      },

    _setEngineStatus(text, kind = '') {
        this.dom.engineStatus.textContent = text;
        this.dom.engineDot.className = `status-dot ${kind}`;
      },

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
      },

    _onTrackEnded() {
        this._emitPluginEvent('transport', this._transportSnapshot());
        this.dom.playBtn.classList.remove('playing');
        const use = this.dom.playBtn.querySelector('use');
        if (use) use.setAttribute('href', '#i-play');
        this._updateTransport(this.audio.duration);
        this._setEngineStatus('播放结束', 'ready');
      },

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
      },

    _toggleLoop() {
        const loop = !this.state.settings.loop;
        this.state.settings.loop = loop;
        this.audio.setLoop(loop);
        this.dom.loopBtn.classList.toggle('active', loop);
        this.dom.loopBtn.style.color = loop ? 'var(--accent)' : '';
        this._persist();
      },

    _setSnap(v) {
        this.state.settings.snap = !!v;
        this._timelineSnap = this.state.settings.snap;
        if (this.dom.timelineSnap) this.dom.timelineSnap.checked = this._timelineSnap;
        this.dom.snapBtn.classList.toggle('active', this.state.settings.snap);
        this.dom.snapMeta.textContent = this.state.settings.snap ? 'SNAP ON' : 'SNAP OFF';
        this._syncCanvasMeta();
        this._persist();
      },

    _setEditing(v) {
        this.state.settings.editing = !!v;
        document.body.classList.toggle('editing', this.state.settings.editing);
        this.dom.editBtn.classList.toggle('active', this.state.settings.editing);
        this.dom.stageOverlay.classList.toggle('editing-off', !this.state.settings.editing);
        this.visualizer.overlay.style.pointerEvents = this.state.settings.editing ? '' : 'none';
        this._syncCanvasMeta();
        this._persist();
      },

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
      },

    _syncWatermark() {
        this.dom.stageWatermark.classList.toggle('hidden', !this.state.settings.watermark);
      },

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
      },

    _updateTransport(t) {
        const dur = this.audio.duration || 0;
        this.dom.curTime.textContent = formatTime(t, true);
        this.dom.durTime.textContent = formatTime(dur, true);
        if (!this._seeking && dur > 0) {
          this.dom.seek.value = String(clamp(t / dur, 0, 1) * 1000);
        }
        if (this.state.exporting) this.dom.exportVeilTime.textContent = formatShortTime(t);
        this._syncTimelinePlayhead(t);
      },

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
      },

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
      },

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
      },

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
      },

  };
}
