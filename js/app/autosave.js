// Copyright (C) 2026 Tatsukini
// js/app/autosave.js — 自动存档、退出冲洗、会话恢复、示例音轨与音频/MIDI 装载
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, autosaveMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function autosaveMixin(ctx) {
  const { clamp, safeRead, safeStore, takePendingArchive, clearLastAudio, clearPendingArchive, putAutosaveArchive, getAutosaveArchive, t, $, STORAGE_KEY, CHANNEL_SWITCH_KEY, APP_CHANNELS, FORCE_RESTORE_KEY, NEW_PROJECT_KEY, BG_IMAGE_KEY, DEMO_META, DEMO_ASSET_VERSION, DEMO_VERSION_KEY, DEMO_MIDI_FILES } = ctx;
  return {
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
      },

    _consumeNewProject() {
        try {
          if (sessionStorage.getItem(NEW_PROJECT_KEY) !== '1') return false;
          sessionStorage.removeItem(NEW_PROJECT_KEY);
          return true;
        } catch { return false; }
      },

    _armSessionBaseline() {
        clearTimeout(this._sessionBaselineTimer);
        this._sessionBaselineTimer = setTimeout(() => {
          if (!this._sessionBaseline) this._sessionBaseline = this._projectSignature();
        }, 1200);
      },

    _sessionHasChanges() {
        if (!this._sessionBaseline) return true;
        try { return this._projectSignature() !== this._sessionBaseline; } catch { return true; }
      },

    _consumeForceRestore() {
        if (!this._forceRestore) return false;
        this._forceRestore = false;
        try { localStorage.removeItem(FORCE_RESTORE_KEY); } catch { /* private mode */ }
        return true;
      },

    _flagForceRestore() {
        this._forceRestore = true;
        try { localStorage.setItem(FORCE_RESTORE_KEY, '1'); } catch { /* private mode */ }
      },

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
      },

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
      },

    _markDirty() {
        if (!this.state.settings.autoSave) return;
        this._autoSaveDirty = true;
        this._autoSaveIdleCount = 0;
        if (this._autoSavePaused) {
          this._autoSavePaused = false;
          this._scheduleAutoSave();
        }
      },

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
      },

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
      },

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
      },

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
      },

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
      },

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
      },

    _autosaveQuery() {
        const folder = String(this.state.settings.savePath || '').trim();
        return folder ? `?folder=${encodeURIComponent(folder)}` : '';
      },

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
      },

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
      },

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
      },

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
      },

  };
}
