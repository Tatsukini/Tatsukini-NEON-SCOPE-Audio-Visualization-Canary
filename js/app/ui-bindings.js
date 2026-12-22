// Copyright (C) 2026 Tatsukini
// js/app/ui-bindings.js — _bindUI：所有 DOM 控件的事件绑定（启动时执行一次）
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, uiBindingsMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function uiBindingsMixin(ctx) {
  const { STAGE_W, STAGE_H, MODULE_DEFS, normalizeHexInput, clamp, debounce, clampModulePosition, moduleVisibleEnough, MAX_MODULE_W, MAX_MODULE_H, t, $, $$, EXPORT_SAMPLE_RATES, MODULE_OPTIONS } = ctx;
  return {
    _bindUI() {
        const d = this.dom;
        window.addEventListener('resize', () => this._syncSubpanelResizers());
        window.addEventListener('wheel', (e) => {
          if (!e.ctrlKey || e.altKey || e.metaKey) return;
          if (e.target.closest?.('#timelinePanel')) return;
          e.preventDefault();
          // WebView2 自带 Ctrl+滚轮 页面缩放，界面缩放改用 Ctrl+Shift+滚轮
          if (!e.shiftKey) return;
          const step = e.deltaY < 0 ? 5 : -5;
          this._setUiScale((this.state.settings.uiScale || 100) + step, { silent: true });
        }, { passive: false });
        d.playBtn.addEventListener('click', () => this._togglePlay());
        d.startPlayBtn.addEventListener('click', () => {
          // 已淡出的开始遮罩不能再触发播放/暂停（ToDo 15）
          if (this.dom.startOverlay.classList.contains('dismissed')) return;
          this._togglePlay();
        });
        d.stopBtn.addEventListener('click', () => {
          if (this.state.exporting) return;
          this.audio.stop();
          this.dom.seek.value = 0;
          this._updateTransport(this.audio.currentTime);
        });
        d.seek.addEventListener('pointerdown', () => { this._seeking = true; });
        d.seek.addEventListener('pointerup', () => { this._seeking = false; });
        d.seek.addEventListener('input', () => {
          if (this.state.exporting || !this.audio.hasAudio) return;
          const t = (Number(d.seek.value) / 1000) * this.audio.duration;
          this.audio.seek(t);
          this._emitPluginEvent('transport', this._transportSnapshot());
          this._updateTransport(t);
        });
        d.volume.addEventListener('input', () => {
          const value = clamp(Number(d.volume.value), 0, 100);
          this.state.settings.volume = value;
          this.audio.setVolume(value / 100);
          this._persist();
        });
        d.loopBtn.addEventListener('click', () => this._toggleLoop());
        d.snapBtn.addEventListener('click', () => this._setSnap(!this.state.settings.snap));
        d.editBtn.addEventListener('click', () => this._setEditing(!this.state.settings.editing));
        d.exportBtn.addEventListener('click', () => this._openExport());
        d.helpBtn.addEventListener('click', () => this._openModal('help'));
        d.shortcutsBtn.addEventListener('click', () => this._openShortcuts());
        d.settingsFab.addEventListener('click', () => this._openSettings());
        $('#marketFab')?.addEventListener('click', () => this._openMarket());
        $('#marketRefresh')?.addEventListener('click', () => this._renderMarket());
        $$('#marketModal [data-market-close]').forEach((el) => el.addEventListener('click', () => this._closeMarket()));
        d.openExportBtn.addEventListener('click', () => this._openExport());
        d.fitBtn.addEventListener('click', () => { this.visualizer._resize(); this._toast('画布已适配窗口'); });
        d.theaterBtn.addEventListener('click', () => this._toggleFocus());
        d.theaterBtn.textContent = 'FOCUS';
    
        d.importAudioBtn.addEventListener('click', () => this._openFilePicker(d.audioFile, 'audio'));
        d.importMidiBtn.addEventListener('click', () => this._openFilePicker(d.midiFile, 'midi', { multiple: true }));
        d.dropzone.addEventListener('click', () => this._openFilePicker(d.audioFile, 'audio'));
        d.demoBtn.addEventListener('click', () => this._loadDemo(true));
        d.audioFile.addEventListener('change', () => {
          const file = d.audioFile.files?.[0];
          d.audioFile.value = '';
          if (file) this._loadAudioFile(file);
        });
        d.midiFile.addEventListener('change', () => {
          const files = Array.from(d.midiFile.files || []);
          d.midiFile.value = '';
          if (files.length) this._loadMidiFiles(files);
        });
        d.midiBusImportBtn?.addEventListener('click', () => this._openFilePicker(d.midiFile, 'midi', { multiple: true }));
        this._bindMidiBus();
        this._bindDrumBoard();
        d.bgFile.addEventListener('change', () => {
          const file = d.bgFile.files?.[0];
          d.bgFile.value = '';
          if (file) this._loadBackgroundFile(file);
        });
    
        d.moduleLibrary.addEventListener('click', (e) => this._handleLibraryClick(e));
        d.moduleLibrary.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          if (e.target.closest('button')) return;
          const item = e.target.closest('.lib-item');
          if (!item) return;
          e.preventDefault();
          this._handleLibraryRow(item.dataset.type);
        });
        d.resetLayoutBtn.addEventListener('click', () => this._applyPreset('studio', true));
    
        // Settings tabs, accent picker and layout presets.
        d.settingsModal.addEventListener('click', (e) => {
          const tab = e.target.closest('[data-settings-tab]');
          if (tab) this._switchSettingsTab(tab.dataset.settingsTab);
          const preset = e.target.closest('.preset-btn');
          if (preset) this._applyPreset(preset.dataset.preset);
          const scale = e.target.closest('[data-ui-scale]');
          if (scale) this._setUiScale(Number(scale.dataset.uiScale));
          const theme = e.target.closest('[data-theme-color]');
          if (theme) this._applyAccent(theme.dataset.themeColor, this.state.settings.accentAlpha);
          const uiTheme = e.target.closest('.theme-card[data-ui-shape]');
          if (uiTheme) this._applyUiTheme(uiTheme.dataset.uiShape);
          const uiMode = e.target.closest('[data-ui-mode-btn]');
          if (uiMode) this._applyUiMode(uiMode.dataset.uiModeBtn);
        });
        d.accentPickBtn.addEventListener('click', () => this._openColorPicker('accent'));
        for (const [key, input] of [['themeBg', d.themeBg], ['themeWindow', d.themeWindow], ['themeText', d.themeText], ['themeChart', d.themeChart]]) {
          input?.addEventListener('input', () => this._setThemeColor(key, input.dataset.color8 || input.value));
        }
        d.themeChartFollow?.addEventListener('change', () => {
          this.state.settings.themeChartFollow = d.themeChartFollow.value;
          this._applyThemePalette({ silent: true });
        });
        d.coverPaletteBtn?.addEventListener('click', () => {
          this._applyCoverPalette().catch((err) => this._toast(`封面取色失败：${err?.message || err}`, 'error', 5200));
        });
        d.coverPalettePreview?.addEventListener('click', (e) => {
          const sw = e.target.closest('[data-cover-color]');
          if (sw) this._setThemeColor('themeChart', sw.dataset.coverColor);
        });
        d.bgColorPickBtn.addEventListener('click', () => this._openColorPicker('background'));
        d.openShortcutsBtn.addEventListener('click', () => this._openShortcuts());
        d.openShortcutsBtn2.addEventListener('click', () => this._openShortcuts());
        d.glow.addEventListener('input', () => {
          this.state.settings.glow = Number(d.glow.value);
          d.glowOut.textContent = `${d.glow.value}%`;
          this._persist();
        });
    
    
        // Background.
        d.bgMode.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-mode]');
          if (!btn) return;
          const mode = btn.dataset.mode;
          if (mode === 'image' && !this.bgImage) {
          this._pickBackgroundImage();
            return;
          }
          this._setBgMode(mode);
        });
        d.bgUploadBtn.addEventListener('click', () => this._pickBackgroundImage());
        d.removeBgBtn.addEventListener('click', () => this._removeBackground());
        d.bgDim.addEventListener('input', () => {
          this.state.settings.bgDim = Number(d.bgDim.value);
          d.dimOut.textContent = `${d.bgDim.value}%`;
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgBlur.addEventListener('input', () => {
          this.state.settings.bgBlur = Number(d.bgBlur.value);
          d.blurOut.textContent = `${d.bgBlur.value}px`;
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgContain.addEventListener('change', () => {
          this.state.settings.bgContain = d.bgContain.checked;
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgEnergy.addEventListener('input', () => {
          this.state.settings.bgEnergy = Number(d.bgEnergy.value);
          d.bgEnergyOut.textContent = `${d.bgEnergy.value}%`;
          this._persist();
        });
        d.previewFps.addEventListener('change', () => {
          this.state.settings.previewFps = Number(d.previewFps.value);
          this._persist();
          this._toast(`预览帧率 · ${this.state.settings.previewFps ? `${this.state.settings.previewFps} FPS` : '无限制'}`, 'info', 1600);
        });
        d.previewVsync.addEventListener('change', () => {
          this.state.settings.previewVsync = d.previewVsync.checked;
          this._persist();
          this._toast(`垂直同步 · ${d.previewVsync.checked ? '开启' : '关闭'}`, 'info', 1600);
        });
        d.languageSelect?.addEventListener('change', () => {
          this._applyLanguage(d.languageSelect.value);
          this._persist();
        });
        d.profilerToggle?.addEventListener('change', () => {      this.state.settings.profiler = d.profilerToggle.checked;
          if (this.visualizer) {
            this.visualizer._needsRedraw = true;
            if (!d.profilerToggle.checked) this.visualizer.moduleCosts.clear();
          }
          this._persist();
          this._toast(`性能分析模式 · ${d.profilerToggle.checked ? '开启' : '关闭'}`, 'info', 1600);
        });
        d.bgMotion.addEventListener('change', () => {
          this.state.settings.bgMotion = d.bgMotion.value;
          this.visualizer.applyBackgroundSettings();
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgMotionDirection.addEventListener('change', () => {
          this.state.settings.bgMotionDirection = d.bgMotionDirection.value;
          this.visualizer.applyBackgroundSettings();
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgMotionAmount.addEventListener('input', () => {
          this.state.settings.bgMotionAmount = Number(d.bgMotionAmount.value);
          d.bgMotionAmountOut.textContent = `${d.bgMotionAmount.value}%`;
          this.visualizer.applyBackgroundSettings();
          this._refreshBgPreview(true);
          this._persist();
        });
        d.bgMotionSpeed.addEventListener('input', () => {
          this.state.settings.bgMotionSpeed = Number(d.bgMotionSpeed.value);
          d.bgMotionSpeedOut.textContent = `${d.bgMotionSpeed.value}%`;
          this.visualizer.applyBackgroundSettings();
          this._refreshBgPreview(true);
          this._persist();
        });
        d.exportFadeIn.addEventListener('input', () => {
          this.state.settings.exportFadeIn = Number(d.exportFadeIn.value);
          d.exportFadeInOut.textContent = `${Number(d.exportFadeIn.value).toFixed(1)}s`;
          this._persist();
        });
        d.exportFadeOut.addEventListener('input', () => {
          this.state.settings.exportFadeOut = Number(d.exportFadeOut.value);
          d.exportFadeOutOut.textContent = `${Number(d.exportFadeOut.value).toFixed(1)}s`;
          this._persist();
        });
        d.exportPulse.addEventListener('input', () => {
          this.state.settings.exportPulse = Number(d.exportPulse.value);
          d.exportPulseOut.textContent = `${d.exportPulse.value}%`;
          this._persist();
        });
        d.rendererMode.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-renderer]');
          if (!btn) return;
          this.state.settings.rendererMode = btn.dataset.renderer;
          this._syncSettingsUI();
          this._refreshBgPreview(true);
          this._persist();
        });
        d.sensitivity.addEventListener('input', () => {
          this.state.settings.sensitivity = Number(d.sensitivity.value);
          d.sensitivityOut.textContent = `${d.sensitivity.value}%`;
          this.audio.setSensitivity(this.state.settings.sensitivity);
          this._persist();
        });
        d.smoothing.addEventListener('input', () => {
          this.state.settings.smoothing = Number(d.smoothing.value);
          d.smoothingOut.textContent = `${d.smoothing.value}%`;
          this.audio.setSmoothing(this.state.settings.smoothing);
          this._persist();
        });
        d.hardwareAuto.addEventListener('change', () => {
          this.state.settings.hardwareAuto = d.hardwareAuto.checked;
          this._applyHardwareAuto({ persist: true });
          this._toast(`硬件资源分配 · ${d.hardwareAuto.checked ? '自动' : '手动'}`, 'info', 1800);
        });
        d.hardwareOptimizeBtn.addEventListener('click', () => this._optimizeHardware());
        d.hardwareResetBtn.addEventListener('click', () => this._resetHardwareSettings());
        for (const [key, select] of [['computeArchitecture', d.computeArchitecture], ['renderArchitecture', d.renderArchitecture]]) {
          select.addEventListener('change', () => {
            this.state.settings[key] = select.value;
            if (this.state.settings.hardwareAuto) {
              this.state.settings.hardwareAuto = false;
              d.hardwareAuto.checked = false;
              this._applyHardwareAuto({ persist: false });
            }
            if (key === 'renderArchitecture') this.visualizer._applyPreviewResolution();
            this._persist();
            this._toast(`${key === 'computeArchitecture' ? '计算架构' : '渲染架构'} · ${select.options[select.selectedIndex].textContent}`, 'info', 2200);
          });
        }
        for (const [key, input, output] of [
          ['cpuBudget', d.cpuBudget, d.cpuBudgetOut],
          ['gpuBudget', d.gpuBudget, d.gpuBudgetOut],
          ['memBudget', d.memBudget, d.memBudgetOut],
          ['vramBudget', d.vramBudget, d.vramBudgetOut],
        ]) {
          input.addEventListener('input', () => {
            this.state.settings[key] = Number(input.value);
            output.textContent = `${input.value}%`;
            if (this.state.settings.hardwareAuto) this._applyHardwareAuto({ persist: false });
            this._persist();
          });
        }
        d.fftSize.addEventListener('change', () => {
          const next = Number(d.fftSize.value);
          if (this.state.settings.hardwareAuto) {
            this.state.settings.hardwareAuto = false;
            d.hardwareAuto.checked = false;
            this._applyHardwareAuto({ persist: false });
          }
          this.state.settings.fftSize = next;
          d.fftSize.value = String(next);
          this.audio.setFftSize(next);
          this._persist();
          this._toast(`FFT 解算精度 · ${next}`, 'info', 1800);
        });
        d.watermarkToggle.addEventListener('change', () => {
          this.state.settings.watermark = d.watermarkToggle.checked;
          this._syncWatermark();
          this._persist();
        });
        d.scanlineToggle.addEventListener('change', () => {
          this.state.settings.scanlines = d.scanlineToggle.checked;
          this._persist();
        });
        d.sfxToggle?.addEventListener('change', () => {
          this.state.settings.sfx = d.sfxToggle.checked;
          this._applySfxSettings();
          this._persist();
          if (d.sfxToggle.checked) this.sfx.play('confirm');
        });
        d.sfxVolume?.addEventListener('input', () => {
          this.state.settings.sfxVolume = clamp(Number(d.sfxVolume.value) || 0, 0, 100);
          d.sfxVolumeOut.textContent = `${this.state.settings.sfxVolume}%`;
          this._applySfxSettings();
          this._persist();
        });
        d.sfxVolume?.addEventListener('change', () => this.sfx.play('success'));
        d.chromaShakeToggle?.addEventListener('change', () => {
          this.state.settings.chromaShake = d.chromaShakeToggle.checked;
          this.visualizer?.syncOverlay?.();
          this._persist();
        });
        d.chromaShakeAmount?.addEventListener('input', () => {
          this.state.settings.chromaShakeAmount = clamp(Number(d.chromaShakeAmount.value) || 0, 0, 100);
          d.chromaShakeAmountOut.textContent = String(this.state.settings.chromaShakeAmount);
          this._persist();
        });
        d.chromaShakeThreshold?.addEventListener('input', () => {
          this.state.settings.chromaShakeThreshold = clamp(Number(d.chromaShakeThreshold.value) || 0, 0, 90);
          d.chromaShakeThresholdOut.textContent = `${this.state.settings.chromaShakeThreshold}%`;
          this._persist();
        });
        for (const key of ['chromaShakeJitterOn', 'chromaShakeTearOn', 'chromaShakeNoiseOn', 'chromaShakeScanOn', 'chromaShakeBorderOn']) {
          d[key]?.addEventListener('change', () => {
            this.state.settings[key] = d[key].checked;
            this._persist();
          });
        }
        d.chromaShakeSpread?.addEventListener('input', () => {
          this.state.settings.chromaShakeSpread = clamp(Number(d.chromaShakeSpread.value) || 0, 0, 180);
          d.chromaShakeSpreadOut.textContent = this.state.settings.chromaShakeSpread + '°';
          this._persist();
        });
        d.chromaShakeSplit?.addEventListener('change', () => {
          const value = d.chromaShakeSplit.value;
          this.state.settings.chromaShakeSplit = ['rg', 'rb', 'gb'].includes(value) ? value : 'rg';
          this._persist();
        });
        d.chromaShakeDirection?.addEventListener('input', () => {
          this.state.settings.chromaShakeDirection = clamp(Number(d.chromaShakeDirection.value) || 0, -180, 180);
          d.chromaShakeDirectionOut.textContent = `${this.state.settings.chromaShakeDirection}°`;
          this._persist();
        });
        d.autoSave.addEventListener('change', () => {
          this.state.settings.autoSave = d.autoSave.checked;
          if (d.autoSave.checked) {
            this._scheduleAutoSave();
          } else if (this._autoSaveTimer) {
            clearInterval(this._autoSaveTimer);
            this._autoSaveTimer = null;
          }
          this._persist();
          if (d.autoSave.checked) {
            // Turning autosave on mid-session writes one snapshot immediately;
            // waiting a full interval would lose short sessions entirely.
            this._autoSaveDirty = true;
            this._autoSaveTick();
          }
        });
        d.uiScale.addEventListener('input', () => {
          this._setUiScale(Number(d.uiScale.value), { silent: true });
        });
    
        // Inspector.
        d.deleteModuleBtn.addEventListener('click', () => this._deleteSelected());
        d.duplicateBtn.addEventListener('click', () => this._duplicateSelected());
        d.layerUpBtn.addEventListener('click', () => this._layerSelected(1));
        d.layerDownBtn.addEventListener('click', () => this._layerSelected(-1));
        d.centerHBtn.addEventListener('click', () => this._centerSelected('h'));
        d.centerVBtn.addEventListener('click', () => this._centerSelected('v'));
        d.matchBtn.addEventListener('click', () => this._alignSelectedLeft());
        d.useGlobalColor.addEventListener('change', () => {
          const mod = this._selected();
          if (!mod) return;
          if (d.useGlobalColor.checked) {
            mod.color = null;
            mod.colorAlpha = 1;
            this._syncSelectionUI();
            this._persist();
          } else {
            mod.color = this.state.settings.accent;
            mod.colorAlpha = this.state.settings.accentAlpha ?? 1;
            this._syncSelectionUI();
            this._openColorPicker('module');
          }
        });
        d.moduleColorPickBtn.addEventListener('click', () => this._openColorPicker('module'));
        d.moduleOptions.addEventListener('input', (e) => {
          const mod = this._selected();
          if (!mod) return;
          const midiColor = e.target.closest('[data-midi-color]');
          if (midiColor) {
            const index = Number(midiColor.dataset.midiColor);
            const colors = Array.isArray(mod.options?.trackColors) ? mod.options.trackColors.slice() : [];
            colors[index] = midiColor.dataset.color8 || midiColor.value;
            mod.options = { ...(mod.options || {}), trackColors: colors };
            this._persist();
            return;
          }
          const midiDepth = e.target.closest('[data-midi-depth]');
          if (midiDepth) {
            const index = Number(midiDepth.dataset.midiDepth);
            const depths = Array.isArray(mod.options?.trackDepths) ? mod.options.trackDepths.slice() : [];
            depths[index] = Number(midiDepth.value);
            mod.options = { ...(mod.options || {}), trackDepths: depths };
            const output = d.moduleOptions.querySelector(`[data-midi-depth-out="${index}"]`);
            if (output) output.textContent = `${Math.round(depths[index])}`;
            this._persist();
            return;
          }
          const control = e.target.closest('[data-opt-key]');
          if (!control) return;
          const key = control.dataset.optKey;
          const schema = (MODULE_OPTIONS[mod.type] || []).find((option) => option.key === key);
          if (!schema) return;
          let value;
          if (schema.type === 'toggle') value = !!control.checked;
          else if (schema.type === 'range') value = Number(control.value);
          else if (schema.type === 'number') value = clamp(Number(control.value), schema.min ?? -99999, schema.max ?? 99999);
          else if (schema.type === 'color') value = normalizeHexInput(control.dataset.color8 || control.value, schema.default);
          else {
            const maxLength = Number(schema.maxLength) || (schema.type === 'textarea' ? 2000 : (schema.type === 'password' ? 200 : 80));
            value = String(control.value).slice(0, maxLength);
          }
          mod.options = { ...(mod.options || {}), [key]: value };
          if (key === 'channel' && mod.type === 'scope' && (value === 'L' || value === 'R' || value === 'BOTH')) {
            const base = String(mod.title || MODULE_DEFS[mod.type].code).toUpperCase().replace(/\s*·\s*(L|R|BOTH)\s*$/, '');
            mod.title = `${base} · ${value}`;
            d.selectedName.textContent = mod.title;
          }
          if (schema.type === 'range') {
            const output = d.moduleOptions.querySelector(`[data-opt-output="${key}"]`);
            if (output) output.textContent = key === 'midiOffset'
              ? `${value > 0 ? '+' : ''}${Math.round(value)} ms`
              : `${this._formatStepValue(value, schema.step)}${schema.unit || ''}`;
          }
          this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value, options: { ...(mod.options || {}) } });
          this._persist();
        });
        d.moduleOptions.addEventListener('change', async (e) => {
          const fileInput = e.target.closest('[data-opt-image-file]');
          if (!fileInput) return;
          const mod = this._selected();
          const file = fileInput.files?.[0];
          if (!mod || !file) return;
          const key = fileInput.dataset.optImageFile;
          const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
          try {
            const dataUrl = await this._imageFileToDataUrl(file);
            const previous = mod.options?.[key];
            if (previous) this._pluginAssetsApi(pluginId).remove(previous);
            const ref = this._pluginAssetPut(pluginId, dataUrl);
            mod.options = { ...(mod.options || {}), [key]: ref };
            this._syncModuleOptions(mod);
            this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value: ref, options: { ...mod.options } });
            this._persist();
            this._toast('图片已更新');
          } catch (err) {
            this._toast(`图片读取失败：${err.message}`, 'error', 4200);
          } finally {
            fileInput.value = '';
          }
        });
        d.moduleOptions.addEventListener('click', (e) => {
          const mod = this._selected();
          if (!mod) return;
          const reveal = e.target.closest('[data-opt-reveal]');
          if (reveal) {
            const input = d.moduleOptions.querySelector(`[data-opt-key="${CSS.escape(reveal.dataset.optReveal)}"]`);
            if (input) {
              const show = input.type === 'password';
              input.type = show ? 'text' : 'password';
              reveal.textContent = show ? '隐藏' : '显示';
            }
            return;
          }
          const pick = e.target.closest('[data-opt-image-pick]');
          if (pick) {
            this._openFilePicker(d.moduleOptions.querySelector(`[data-opt-image-file="${CSS.escape(pick.dataset.optImagePick)}"]`), 'image');
            return;
          }
          const clear = e.target.closest('[data-opt-image-clear]');
          if (clear) {
            const key = clear.dataset.optImageClear;
            const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
            const ref = mod.options?.[key];
            if (ref) this._pluginAssetsApi(pluginId).remove(ref);
            const next = { ...(mod.options || {}) };
            delete next[key];
            mod.options = next;
            this._syncModuleOptions(mod);
            this._emitPluginEvent('options', { type: mod.type, id: mod.id, key, value: '', options: { ...mod.options } });
            this._persist();
            return;
          }
          const action = e.target.closest('[data-opt-action]');
          if (action) {
            const key = action.dataset.optAction;
            const schema = (MODULE_OPTIONS[mod.type] || []).find((option) => option.key === key);
            if (typeof schema?.onPress !== 'function') {
              this._toast('该按钮没有绑定动作', 'error', 3200);
              return;
            }
            const setOption = (optionKey, value) => {
              mod.options = { ...(mod.options || {}), [optionKey]: value };
              this._syncModuleOptions(mod);
              this._emitPluginEvent('options', { type: mod.type, id: mod.id, key: optionKey, value, options: { ...mod.options } });
              this._persist();
            };
            Promise.resolve()
              .then(() => schema.onPress({ mod, options: { ...(mod.options || {}) }, setOption, toast: (message, tone) => this._toast(String(message), tone || 'info', 3200), app: this }))
              .catch((err) => this._toast(String(err?.message || err), 'error', 4200));
            return;
          }
          const midi = (this.state.midiLayers || []).find((layer) => layer.id === mod.options?.midiId) || this.state.midi;
          const deleteTrack = e.target.closest('[data-midi-delete]');
          if (deleteTrack) {
            this._deleteMidiTrack(midi, Number(deleteTrack.dataset.midiDelete));
            return;
          }
          if (e.ctrlKey && e.shiftKey && !e.target.closest('input, button, select')) {
            const row = e.target.closest('[data-midi-track]');
            if (row) {
              this._deleteMidiTrack(midi, Number(row.dataset.midiTrack));
              return;
            }
          }
          const up = e.target.closest('[data-midi-up]');
          if (up) {
            this._moveMidiTrack(midi, Number(up.dataset.midiUp), -1);
            this._syncModuleOptions(mod);
            return;
          }
          const down = e.target.closest('[data-midi-down]');
          if (down) {
            this._moveMidiTrack(midi, Number(down.dataset.midiDown), 1);
            this._syncModuleOptions(mod);
            return;
          }
          const mute = e.target.closest('[data-midi-mute]');
          if (mute) {
            const index = Number(mute.dataset.midiMute);
            const mutes = Array.isArray(mod.options?.trackMutes) ? mod.options.trackMutes.slice() : [];
            mutes[index] = !mutes[index];
            mod.options = { ...(mod.options || {}), trackMutes: mutes };
            this._mirrorBusToProject();
            mute.classList.toggle('active', mutes[index]);
            mute.classList.toggle('mute', mutes[index]);
            this._persist();
            return;
          }
          const solo = e.target.closest('[data-midi-solo]');
          if (solo) {
            const index = Number(solo.dataset.midiSolo);
            const solos = Array.isArray(mod.options?.trackSolos) ? mod.options.trackSolos.slice() : [];
            solos[index] = !solos[index];
            mod.options = { ...(mod.options || {}), trackSolos: solos };
            solo.classList.toggle('active', solos[index]);
            solo.classList.toggle('solo', solos[index]);
            this._persist();
          }
        });
        d.resetModuleOptionsBtn.addEventListener('click', () => {
          const mod = this._selected();
          if (!mod) return;
          const midiId = mod.options?.midiId;
          mod.options = midiId ? { midiId } : {};
          this._syncModuleOptions(mod);
          this._persist();
          this._toast('模块专属参数已恢复默认');
        });
        d.opacity.addEventListener('input', () => {
          const mod = this._selected();
          if (!mod) return;
          mod.opacity = clamp(Number(d.opacity.value) / 100, 0, 1);
          d.opacityOut.textContent = `${d.opacity.value}%`;
          this._persist();
        });
        for (const [input, out, key, scale] of [
          [d.bgOpacity, d.bgOpacityOut, 'bgOpacity', true],
          [d.chartOpacity, d.chartOpacityOut, 'chartOpacity', true],
          [d.rotation, d.rotationOut, 'rotation', false],
        ]) {
          if (!input) continue;
          input.addEventListener('input', () => {
            const mod = this._selected();
            if (!mod) return;
            const raw = Number(input.value);
            const value = Number.isFinite(raw) ? raw : 0;
            mod[key] = scale ? clamp(value / 100, 0, 1) : clamp(value, -180, 180);
            if (out) out.textContent = scale ? `${Math.round(value)}%` : `${Math.round(value)}°`;
            this._persist();
          });
        }
        d.moduleVisible.addEventListener('change', () => {
          const mod = this._selected();
          if (!mod) return;
          mod.hidden = !d.moduleVisible.checked;
          this.visualizer.syncOverlay();
          this._renderLibrary();
          this._persist();
        });
        for (const [input, key, min, max] of [
          [d.propX, 'x', 0, STAGE_W], [d.propY, 'y', 0, STAGE_H],
          [d.propW, 'w', 150, STAGE_W], [d.propH, 'h', 100, STAGE_H],
        ]) {
          input.addEventListener('change', () => {
            const mod = this._selected();
            if (!mod) return;
            let value = Number(input.value);
            if (!Number.isFinite(value)) { this._syncGeometryFields(mod); return; }
            if (key === 'w' || key === 'h') {
              const cap = key === 'w' ? MAX_MODULE_W : MAX_MODULE_H;
              value = clamp(value, min, Math.max(min, cap));
              mod[key] = Math.round(value);
              if (!moduleVisibleEnough(mod)) {
                const pos = clampModulePosition(mod, mod.x, mod.y);
                mod.x = Math.round(pos.x);
                mod.y = Math.round(pos.y);
              }
            } else {
              const pos = clampModulePosition(mod, key === 'x' ? value : mod.x, key === 'y' ? value : mod.y);
              mod.x = Math.round(pos.x);
              mod.y = Math.round(pos.y);
            }
            this.visualizer.syncOverlay();
            this._syncGeometryFields(mod);
            this._persist();
          });
        }
    
        // Export dialog.
        d.qualityGrid.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-quality]');
          if (!btn) return;
          this.exportSettings.quality = Number(btn.dataset.quality);
          this._syncExportUI();
        });
        d.fpsSeg.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-fps]');
          if (!btn) return;
          this.exportSettings.fps = Number(btn.dataset.fps);
          this._syncExportUI();
        });
        d.formatSeg.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-format]');
          if (!btn) return;
          this.exportSettings.format = btn.dataset.format;
          this._syncExportUI();
        });
        d.bitrateSelect.addEventListener('change', () => {
          if (d.bitrateSelect.value === 'custom') {
            this._toggleExportAdvanced(true);
            d.bitrateInput.focus();
            d.bitrateInput.select();
            return;
          }
          this.exportSettings.bitrate = Number(d.bitrateSelect.value);
          this._syncExportUI();
          this._persist();
        });
        d.rangeSelect.addEventListener('change', () => {
          this.exportSettings.range = d.rangeSelect.value;
          if (d.rangeSelect.value === 'custom') {
            this.exportSettings.advancedOpen = true;
            this.exportSettings.advPage = 1;
          }
          this._syncExportUI();
          this._persist();
        });
        d.exportRangeStart?.addEventListener('change', () => {
          this.exportSettings.rangeStart = clamp(Number(d.exportRangeStart.value) || 0, 0, 86400);
          this.exportSettings.range = 'custom';
          this._syncExportUI();
          this._persist();
        });
        d.exportRangeEnd?.addEventListener('change', () => {
          this.exportSettings.rangeEnd = clamp(Number(d.exportRangeEnd.value) || 0, 0, 86400);
          this.exportSettings.range = 'custom';
          this._syncExportUI();
          this._persist();
        });
        d.exportBatchSegments?.addEventListener('change', () => {
          this.exportSettings.batchSegments = d.exportBatchSegments.value || '';
          this._syncExportUI();
          this._persist();
        });
        d.exportRangeStartHere?.addEventListener('click', () => {
          this.exportSettings.rangeStart = Math.round((Number(this.audio.currentTime) || 0) * 100) / 100;
          this.exportSettings.range = 'custom';
          this.exportSettings.advPage = 1;
          this._syncExportUI();
          this._persist();
        });
        d.exportRangeEndHere?.addEventListener('click', () => {
          this.exportSettings.rangeEnd = Math.round((Number(this.audio.currentTime) || 0) * 100) / 100;
          this.exportSettings.range = 'custom';
          this.exportSettings.advPage = 1;
          this._syncExportUI();
          this._persist();
        });
        d.exportRangeFromCue?.addEventListener('click', () => {
          const cue = this._selectedTimelineCue();
          if (!cue) { this._toast('请先在时间轴选中一个动画动作', 'error', 3600); return; }
          const start = Number(cue.time) || 0;
          const end = start + (Number(cue.duration) || 0);
          this.exportSettings.rangeStart = Math.round(start * 100) / 100;
          this.exportSettings.rangeEnd = Math.round(end * 100) / 100;
          this.exportSettings.range = 'custom';
          this.exportSettings.advPage = 1;
          this._syncExportUI();
          this._persist();
          this._toast(`已带入所选动画时段 ${formatShortTime(start)} – ${formatShortTime(end)}`, 'success', 3200);
        });
        d.exportAspectSelect?.addEventListener('change', () => {
          this.exportSettings.aspect = d.exportAspectSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.exportAdvancedBtn.addEventListener('click', () => {
          this._toggleExportAdvanced(!this.exportSettings.advancedOpen);
        });
        d.exportAdvPager?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-export-page]');
          if (btn) this._setExportAdvPage(Number(btn.dataset.exportPage));
        });
        d.fakeHiresToggle?.addEventListener('change', () => {
          this.exportSettings.fakeHires = d.fakeHiresToggle.checked;
          if (this.exportSettings.fakeHires) this.exportSettings.sampleRate = 96000;
          this._syncExportUI();
          this._persist();
        });
        d.fakeDolbyToggle?.addEventListener('change', () => {
          this.exportSettings.fakeDolby = d.fakeDolbyToggle.checked;
          this._syncExportUI();
          this._persist();
        });
        d.hdrToggle?.addEventListener('change', () => {
          this.exportSettings.hdr = d.hdrToggle.checked;
          if (d.hdrToggle.checked && this.exportSettings.format !== 'mkv') {
            this.exportSettings.format = 'mkv';
            this._toast('HDR10 只输出 MKV，容器已切过去', 'info', 3600);
          }
          this._syncExportUI();
          this._persist();
        });
        d.bitDepthSelect?.addEventListener('change', () => {
          this.exportSettings.bitDepth = d.bitDepthSelect.value;
          this._persist();
        });
        d.exportWavBtn?.addEventListener('click', () => {
          this._exportAudioOnlyWav().catch((err) => this._toast(`音频导出失败：${err.message}`, 'error', 6000));
        });
        d.exportFlacBtn?.addEventListener('click', () => {
          this._exportAudioOnlyFlac().catch((err) => this._toast(`FLAC 导出失败：${err.message}`, 'error', 6000));
        });
        d.exportAdvancedReset.addEventListener('click', () => {
          const es = this.exportSettings;
          Object.assign(es, {
            fps: 60, bitrate: 24, encoder: 'auto', crf: 'auto', preset: 'medium', gop: 2,
            aspect: '16:9', rangeStart: 0, rangeEnd: 0, batchSegments: '',
            codec: this._defaultCodec(es.format),
            audioCodec: this._containerAudio(es.format)[0],
            audioBitrate: 192, sampleRate: 48000, fakeHires: false, fakeDolby: false, advPage: 1,
          });
          this._syncExportUI();
          this._persist();
        });
        d.fpsInput.addEventListener('change', () => {
          this.exportSettings.fps = clamp(Math.round(Number(d.fpsInput.value) || 60), 1, 240);
          this._syncExportUI();
          this._persist();
        });
        d.bitrateInput.addEventListener('change', () => {
          this.exportSettings.bitrate = clamp(Math.round(Number(d.bitrateInput.value) || 24), 1, 200);
          this._syncExportUI();
          this._persist();
        });
        d.codecSelect.addEventListener('change', () => {
          this.exportSettings.codec = d.codecSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.encoderSelect.addEventListener('change', () => {
          this.exportSettings.encoder = d.encoderSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.crfSelect.addEventListener('change', () => {
          this.exportSettings.crf = d.crfSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.presetSelect.addEventListener('change', () => {
          this.exportSettings.preset = d.presetSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.gopInput.addEventListener('change', () => {
          this.exportSettings.gop = clamp(Number(d.gopInput.value) || 2, 0.5, 10);
          this._syncExportUI();
          this._persist();
        });
        d.audioCodecSelect.addEventListener('change', () => {
          this.exportSettings.audioCodec = d.audioCodecSelect.value;
          this._syncExportUI();
          this._persist();
        });
        d.audioBitrateSelect.addEventListener('change', () => {
          this.exportSettings.audioBitrate = Number(d.audioBitrateSelect.value) || 192;
          this._syncExportUI();
          this._persist();
        });
        d.sampleRateSelect.addEventListener('change', () => {
          const value = Number(d.sampleRateSelect.value);
          this.exportSettings.sampleRate = EXPORT_SAMPLE_RATES.includes(value) ? value : 48000;
          this._syncExportUI();
          this._persist();
        });
        d.startExportBtn.addEventListener('click', () => this._startExport());
        d.cancelExportBtn.addEventListener('click', () => {
          if (this._exporter) {
            this._exporter.cancel();
            d.progressHint.textContent = '正在取消导出…';
            d.cancelExportBtn.disabled = true;
          }
        });
        document.getElementById('exportLogWindowBtn')?.addEventListener('click', () => {
          fetch('/api/log-open', { method: 'POST' }).catch(() => {});
        });
        $$('[data-close]').forEach((el) => {
          el.addEventListener('click', () => {
            const name = el.dataset.close;
            if (name === 'export' && this.state.exporting) return;
            this._closeModal(name);
          });
        });
        d.helpModal.addEventListener('click', (e) => {
          if (e.target === d.helpModal) this._closeModal('help');
        });
        d.exportModal.addEventListener('click', (e) => {
          if (e.target === d.exportModal && !this.state.exporting) this._closeModal('export');
        });
    
        window.addEventListener('resize', debounce(() => {
          this._applyResponsiveUI();
          this._drawSeekWave(this.audio.getTime());
          this._refreshBgPreview(true);
          this.visualizer?._resize();
        }, 120));
        document.getElementById('stageViewport').addEventListener('dblclick', (e) => {
          if (this.state.exporting) return;
          const box = e.target.closest('.module-box');
          if (box) return;
          this.visualizer.select(null);
        });
    
        this._bindColorPickerUI();
        this._bindAlphaColorInputs();
        this._bindShortcutUI();
        this._bindModuleMenuUI();
        this._bindWindowDrag();
        this._bindSettingsKeybindLabels();
        this._bindPanels();
        this._bindInfoAnimationUI();
        this._bindArchiveUI();
        this._bindTimeline();
      },

  };
}
