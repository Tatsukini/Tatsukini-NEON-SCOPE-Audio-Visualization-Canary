// Copyright (C) 2026 Tatsukini
// js/app/lifecycle.js — 启动 / 设置加载 / 状态归一化 / 原生桥接基础
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, lifecycleMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function lifecycleMixin(ctx) {
  const { STAGE_W, STAGE_H, MODULE_DEFS, DEFAULT_SETTINGS, LAYOUT_PRESETS, uid, normalizeHexInput, clamp, isHexColor, safeRead, safeStore, safeParse, APP_VERSION_TAG, clampModulePosition, MAX_MODULE_W, MAX_MODULE_H, Visualizer, LANGUAGES, normalizeLanguage, setLanguage, t, applyStaticDom, $, STORAGE_KEY, PLUGIN_SETTINGS_PREFIX, SETTINGS_SYNC_KEY, BG_PREVIEW_KEY, BG_IMAGE_KEY, normalizeKeybinds, MODULE_OPTIONS } = ctx;
  return {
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
      },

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
      },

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
      },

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
      },

    _pickBackgroundImage() {
        if (this._isNative && window.chrome?.webview) {
          try { window.chrome.webview.postMessage({ action: 'choose-image' }); return; } catch { /* 回退 */ }
        }
        this.dom.bgFile?.click();
      },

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
      },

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
      },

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
      },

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
      },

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
      },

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
      },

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
          coverPaletteBtn: $('#coverPaletteBtn'), coverPalettePreview: $('#coverPalettePreview'),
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
          fpsSeg: $('#fpsSeg'), formatSeg: $('#formatSeg'), bitrateSelect: $('#bitrateSelect'), rangeSelect: $('#rangeSelect'), exportAspectSelect: $('#exportAspectSelect'),
          exportRangeStart: $('#exportRangeStart'), exportRangeEnd: $('#exportRangeEnd'),
          exportBatchSegments: $('#exportBatchSegments'), exportRangeStartHere: $('#exportRangeStartHere'),
          exportRangeEndHere: $('#exportRangeEndHere'), exportRangeFromCue: $('#exportRangeFromCue'),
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
      },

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
      },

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
      },

    _applySettingsToState() {
        const s = this.state.settings;
        this.state.modules.forEach((m) => { m.color = m.color || null; });
        document.body.classList.toggle('editing', s.editing);
        this.audio.setLoop(s.loop);
        this.audio.setFftSize(s.fftSize);
        this.visualizer?._applyPreviewResolution?.();
        this._applyLanguage(s.language, { silent: true });
      },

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
      },

    _applySfxSettings() {
        if (!this.sfx) return;
        const s = this.state.settings;
        this.sfx.setEnabled(s.sfx !== false);
        this.sfx.setVolume(s.sfxVolume ?? 55);
      },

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
      },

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
      },

  };
}
