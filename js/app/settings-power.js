// Copyright (C) 2026 Tatsukini
// js/app/settings-power.js — 模块右键菜单 / 硬件监控与配额 / 设置同步 / 背景图片设置
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, settingsPowerMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function settingsPowerMixin(ctx) {
  const { MODULE_DEFS, hexToRgb, clamp, rgba, safeRead, safeStore, clampModulePosition, MAX_MODULE_W, MAX_MODULE_H, t, $, $$, HW_STATS_KEY, BG_PREVIEW_KEY, BG_IMAGE_KEY } = ctx;
  return {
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
      },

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
      },

    _closeModuleMenu() {
        this._moduleMenuId = null;
        this.dom.moduleMenu?.classList.add('hidden');
      },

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
      },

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
      },

    _hardwareStats() {
        if (this._standaloneSettings) {
          try { return JSON.parse(safeRead(HW_STATS_KEY) || 'null'); } catch { return null; }
        }
        return null;
      },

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
      },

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
      },

    _syncQualityInputs() {
        const s = this.state.settings;
        if (this.dom.fftSize) this.dom.fftSize.value = String(s.fftSize ?? 8192);
        if (this.dom.computeArchitecture) this.dom.computeArchitecture.value = s.computeArchitecture || 'deferred';
        if (this.dom.renderArchitecture) this.dom.renderArchitecture.value = s.renderArchitecture || 'adaptive';
      },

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
      },

    _stopHardwareMonitor() {
        if (this._hwTimer) clearInterval(this._hwTimer);
        this._hwTimer = 0;
      },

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
      },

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
      },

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
      },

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
      },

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
      },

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
      },

    _syncRendererUI() {
        const s = this.state.settings;
        for (const btn of this.dom.rendererMode.querySelectorAll('button')) {
          btn.classList.toggle('active', btn.dataset.renderer === s.rendererMode);
        }
      },

    _setBgMode(mode) {
        this.state.settings.bgMode = mode;
        this.visualizer?.applyBackgroundSettings();
        this._syncBgModeUI();
        this._refreshBgPreview(true);
        this._persist();
      },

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
      },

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
      },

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
      },

  };
}
