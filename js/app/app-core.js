// Copyright (C) 2026 Tatsukini
// js/app/app-core.js — 专注模式 / 弹窗 / 新工程流程 / 健康检查 / 持久化保存 / toast
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, appCoreMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function appCoreMixin(ctx) {
  const { safeRead, safeStore, debounce, clearAutosaveArchive, checkFfmpeg, sanitizeFilename, $, STORAGE_KEY, SETTINGS_SYNC_KEY, NEW_PROJECT_KEY } = ctx;
  return {
    _toggleFocus() {
        document.body.classList.toggle('focus-mode');
        const focus = document.body.classList.contains('focus-mode');
        this.dom.theaterBtn.textContent = focus ? 'EXIT' : 'FOCUS';
        setTimeout(() => this.visualizer._resize(), 30);
        if (focus) this._toast('专注预览 · 按 F 或 ESC 退出');
      },

    _modalElement(name) {
        if (name === 'export') return this.dom.exportModal;
        if (name === 'help') return this.dom.helpModal;
        if (name === 'settings') return this.dom.settingsModal;
        if (name === 'shortcuts') return this.dom.shortcutsModal;
        if (name === 'color') return this.dom.colorModal;
        if (name === 'action') return this.dom.actionBuilderModal;
        if (name === 'keyframeEditor') return this.dom.keyframeEditorModal;
        if (name === 'licenses') return this.dom.licenseModal;
        if (name === 'developer') return this.dom.developerModal;
        if (name === 'channelSwitch') return this.dom.channelSwitchModal;
        return null;
      },

    _openModal(name) {
        const modal = this._modalElement(name);
        if (!modal) return;
        this._closeTimelineMenu?.();
        this._closeModuleMenu?.();
        this._closeKeyframeMenu?.();
        this._closePanelMenu?.();
        if (!this._modalStack.includes(name)) this._modalStack.push(name);
        this._activeModal = name;
        modal.classList.remove('hidden');
        modal.style.zIndex = String(100 + this._modalStack.length * 10);
        if (name === 'export') this._syncExportUI();
        if (name === 'settings') {
          this._syncSettingsUI();
          this._switchSettingsTab(this._settingsTab);
        }
      },

    _closeModal(name) {
        if (!name) return;
        if (name === 'settings') this._stopHardwareMonitor();
        if (name === 'keyframeEditor') {
          clearTimeout(this._kfPersistTimer);
          this._closeKeyframeMenu();
          this._persist();
        }
        if (name === 'export' && this.state.exporting) return;
        if (name === 'shortcuts' && this._keyCapture) this._cancelKeyCapture();
        if (name === 'settings' && this._standaloneSettings) {
          if (this.state.settings.autoSave) this._saveNow();
          if (this._isNative) window.chrome.webview.postMessage({ action: 'close-settings' });
          return;
        }
        const modal = this._modalElement(name);
        if (!modal) return;
        modal.classList.add('hidden');
        this._modalStack = this._modalStack.filter((item) => item !== name);
        this._activeModal = this._modalStack[this._modalStack.length - 1] || null;
      },

    _openSettings() {
        if (this._isNative && !this._standaloneSettings) {
          window.chrome.webview.postMessage({ action: 'open-settings' });
          return;
        }
        this._openModal('settings');
        this._syncSettingsUI();
      },

    async _listSaveNames() {
        if (!this._isNative) return [];
        try {
          const params = new URLSearchParams({ folder: this.state.settings.savePath || '' });
          const response = await fetch(`/api/saves?${params.toString()}`, { cache: 'no-store' });
          if (!response.ok) return [];
          const data = await response.json().catch(() => ({}));
          return Array.isArray(data.files) ? data.files : [];
        } catch { return []; }
      },

    async _nextArchiveName(base) {
        const now = new Date();
        const mmdd = `${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        let stem = sanitizeFilename(String(base || '').trim() || 'Untitled')
          .replace(/-{2,}/g, '-')
          .replace(/^[-.]+|[-.]+$/g, '')
          .slice(0, 60) || 'Untitled';
        if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) stem = `${stem}_`;
        const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`^${escaped}-${mmdd}-(\\d+)\\.NEON$`, 'i');
        let max = 0;
        for (const name of await this._listSaveNames()) {
          const match = String(name).match(pattern);
          if (match) max = Math.max(max, Number(match[1]) || 0);
        }
        return `${stem}-${mmdd}-${max + 1}.NEON`;
      },

    async _newArchiveFlow() {
        if (this.state.exporting) {
          this._toast('正在导出视频，完成后再新建存档', '', 3200);
          return;
        }
        const confirmed = await this._showConfirm(
          '新建存档会先把当前工程保存为 .NEON 文件，然后清空舞台并开始新工程。继续吗？',
          { title: '新建存档', confirmText: '保存并新建', cancelText: '取消' }
        );
        if (!confirmed) return;
        const base = this.state.info.title || this.audio.track?.name || 'Untitled';
        try {
          const filename = await this._nextArchiveName(base);
          const saved = await this._saveArchive({ filename });
          if (!saved) {
            this._toast('当前工程未保存成功，已取消新建', 'error', 4200);
            return;
          }
          await this._beginFreshProject(filename);
        } catch (err) {
          this._toast(`新建存档失败：${err.message || '未知错误'}`, 'error', 5200);
        }
      },

    async _beginFreshProject(filename) {
        this._skipUnloadSave = true;
        try {
          if (this._isNative) {
            await fetch(`/api/autosave${this._autosaveQuery()}`, { method: 'DELETE' });
          } else {
            await clearAutosaveArchive();
          }
        } catch { /* stale autosave is non-fatal */ }
        try { await this._clearSessionResidue(); } catch { /* non-fatal */ }
        try { sessionStorage.setItem(NEW_PROJECT_KEY, '1'); } catch { /* optional */ }
        this._toast(`已保存 ${filename}，正在新建工程…`, 'success', 2200);
        setTimeout(() => location.reload(), 320);
      },

    async _checkHealth() {
        if (location.protocol === 'file:') {
          this.dom.footerFfmpeg.textContent = 'NEEDS SERVER';
          return;
        }
        const info = await checkFfmpeg();
        this.state.ffmpegAvailable = info.ok;
        this.state.ffmpegCodecs = info.codecs || [];
        this.state.ffmpegEncoders = info.encoders || [];
        this.state.ffmpegHwVendors = info.hwVendors || [];
        this.state.ffmpegFreeBytes = Number(info.freeBytes) >= 0 ? Number(info.freeBytes) : -1;
        this.dom.footerFfmpeg.textContent = info.ok ? 'READY · MP4' : 'WEBM ONLY';
        this.dom.footerFfmpeg.style.color = info.ok ? 'var(--lime)' : 'var(--muted)';
        this._syncExportUI();
      },

    _persist() {
        // 任何设置 / 工程改动都要让舞台重画一次，否则暂停时的整帧跳过会让画面停住。
        if (this.visualizer) this.visualizer._needsRedraw = true;
        this._markDirty();
        this._saveDebounced();
      },

    _saveDebounced() {
        if (!this._saveLater) {
          this._saveLater = debounce(() => this._saveNow(), 260);
        }
        this._saveLater();
      },

    _saveNow() {
        if (this._skipUnloadSave) return;
        if (this._standaloneSettings) {
          const syncPayload = {
            version: 1,
            settings: this.state.settings,
            keybinds: this.keybinds,
          };
          safeStore(SETTINGS_SYNC_KEY, JSON.stringify(syncPayload));
          // 同时合并回项目设置：不依赖主窗口一定收到消息/存储事件
          try {
            const stored = JSON.parse(safeRead(STORAGE_KEY) || 'null');
            if (stored && stored.settings) {
              stored.settings = { ...stored.settings, ...syncPayload.settings };
              safeStore(STORAGE_KEY, JSON.stringify(stored));
            }
          } catch { /* optional */ }
          if (this._isNative) {
            window.chrome.webview.postMessage({
              action: 'settings-updated',
              settings: this.state.settings,
              keybinds: this.keybinds,
            });
          }
          return;
        }
        const payload = {
          version: 1,
          settings: this.state.settings,
          keybinds: this.keybinds,
          exportSettings: this.exportSettings,
        };
        if (this.state.settings.autoSave) {
          this._mirrorBusToProject();
          Object.assign(payload, {
            modules: this.state.modules,
            preset: this.state.preset,
            panelState: this.panelState,
            subpanelState: this.subpanelState,
            timelineState: this.timelineState,
            info: this.state.info,
            midi: this.state.midi,
            midiLayers: (this.state.midiLayers || []).map(({ bytes, ...rest }) => rest),
            midiBus: this.state.midiBus,
            drumBoard: this.state.drumBoard,
            animationCues: this.state.animationCues,
          });
        }
        safeStore(STORAGE_KEY, JSON.stringify(payload));
      },

    _toast(message, type = '', timeout = 3200) {
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.textContent = message;
        this.dom.toastStack.appendChild(el);
        while (this.dom.toastStack.children.length > 4) this.dom.toastStack.firstElementChild.remove();
        this.sfx?.play('toast');
        if (type === 'success' || type === 'error') {
          setTimeout(() => {
            this.sfx?.play(type === 'success' ? 'success' : 'fail');
          }, 80);
        }
        setTimeout(() => {
          el.classList.add('leaving');
          setTimeout(() => el.remove(), 220);
        }, timeout);
      },

  };
}
