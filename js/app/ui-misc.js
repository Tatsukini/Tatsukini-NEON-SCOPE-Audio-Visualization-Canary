// Copyright (C) 2026 Tatsukini
// js/app/ui-misc.js — 存档栏 UI、确认框、关于页、应用命令
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, uiMiscMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function uiMiscMixin(ctx) {
  const { uid, normalizeHexInput, clamp, APP_CHANNEL, APP_BUILD, APP_VERSION_TAG, $, serializeAnimationCues } = ctx;
  return {
    _bindArchiveUI() {
        if (!this.dom.archiveSaveBtn) return;
        this.dom.archiveSaveBtn.addEventListener('click', () => this._saveArchive());
        this.dom.archiveExportBtn.addEventListener('click', () => this._saveArchive({ as: true }));
        this.dom.archiveImportBtn.addEventListener('click', () => this._pickArchive());
        this.dom.archiveFile.addEventListener('change', () => {
          const file = this.dom.archiveFile.files?.[0];
          this.dom.archiveFile.value = '';
          if (file) this._importArchive(file);
        });
        this.dom.layoutSlotSelect?.addEventListener('change', () => this._renderLayoutSlotInfo());
        this.dom.layoutSaveBtn?.addEventListener('click', () => this._saveLayoutSlot());
        this.dom.layoutLoadBtn?.addEventListener('click', () => this._loadLayoutSlot());
        this.dom.layoutExportBtn?.addEventListener('click', () => this._exportLayoutSlot());
        this.dom.layoutImportBtn?.addEventListener('click', () => this._openFilePicker(this.dom.layoutFile, 'layout'));
        this.dom.layoutFile?.addEventListener('change', () => {
          const file = this.dom.layoutFile.files?.[0];
          this.dom.layoutFile.value = '';
          if (file) this._importLayoutFile(file);
        });
        this._renderLayoutSlotInfo();
        this.dom.pluginInstallGithub?.addEventListener('click', () => this._installPlugin('github'));
        this.dom.pluginInstallPnpm?.addEventListener('click', () => this._installPlugin('pnpm'));
        this.dom.pluginList?.addEventListener('click', (e) => {
          if (e.target.closest('[data-addon-manager-install]')) {
            this._installAddonManager().catch(() => {});
          }
        });
        this.dom.pluginCheckUpdates?.addEventListener('click', () => this._checkPluginUpdates());
        this.dom.pluginImportLocal?.addEventListener('click', () => this._openFilePicker(this.dom.pluginFolder, 'plugin-folder', { directory: true }));
        $('#pluginDedupe')?.addEventListener('click', () => this._dedupePluginRecords({ silent: false }));
        $('#addonPackExport')?.addEventListener('click', () => this._exportAddonPack());
        $('#addonPackImport')?.addEventListener('click', () => this._openFilePicker($('#addonPackFile'), 'addonpack'));
        $('#addonPackFile')?.addEventListener('change', () => {
          const input = $('#addonPackFile');
          const file = input?.files?.[0];
          if (input) input.value = '';
          if (file) this._importAddonPackFile(file);
        });
        this.dom.pluginFolder?.addEventListener('change', () => {
          const files = Array.from(this.dom.pluginFolder.files || []);
          this.dom.pluginFolder.value = '';
          if (files.length) this._installLocalPluginFiles(files);
        });
        this.dom.pluginReloadAll?.addEventListener('click', async () => {
          this.dom.pluginStatus.textContent = '正在重新加载已启用插件…';
          await this._loadEnabledPlugins();
          this.dom.pluginStatus.textContent = '插件已重新加载';
        });
        this.dom.pluginList?.addEventListener('click', (e) => {
          const reveal = e.target.closest('[data-plugin-reveal]');
          if (reveal) {
            const input = this.dom.pluginList.querySelector(`[data-plugin-key="${CSS.escape(reveal.dataset.pluginReveal)}"][data-plugin-id="${CSS.escape(reveal.dataset.pluginId || '')}"]`);
            if (input) {
              const show = input.type === 'password';
              input.type = show ? 'text' : 'password';
              reveal.textContent = show ? '隐藏' : '显示';
            }
            return;
          }
          const pick = e.target.closest('[data-plugin-image-pick]');
          if (pick) {
            this._openFilePicker(this.dom.pluginList.querySelector(`[data-plugin-image-file="${CSS.escape(pick.dataset.pluginImagePick)}"][data-plugin-id="${CSS.escape(pick.dataset.pluginId || '')}"]`), 'image');
            return;
          }
          const clear = e.target.closest('[data-plugin-image-clear]');
          if (clear) {
            const id = clear.dataset.pluginId;
            const key = clear.dataset.pluginImageClear;
            const values = this._pluginSettingsValues(id);
            if (values[key]) this._pluginAssetsApi(id).remove(values[key]);
            this._pluginSettingsSet(id, key, '');
            this._pluginNotifySettingsChanged(id, key);
            this._renderPluginManager();
            return;
          }
          const button = e.target.closest('[data-plugin-action]');
          if (!button) return;
          const id = button.dataset.pluginId;
          if (button.dataset.pluginAction === 'settings') {
            this._pluginSettingsOpenId = this._pluginSettingsOpenId === id ? null : id;
            this._renderPluginManager();
            return;
          }
          if (button.dataset.pluginAction === 'remove') this._removePlugin(id);
          else if (button.dataset.pluginAction === 'toggle') this._togglePlugin(id);
          else if (button.dataset.pluginAction === 'reload') {
            if (this._standaloneSettings) {
              this._notifyPluginsChanged();
              this.dom.pluginStatus.textContent = '已通知主窗口重载插件';
              return;
            }
            this._reloadPlugin(id).then(() => this._renderPluginManager());
          }
        });
        const savePluginSetting = (input) => {
          const id = input.dataset.pluginId;
          const key = input.dataset.pluginKey;
          const record = this._pluginRecords().find((item) => item.id === id);
          const schema = this._pluginSettingsSchema(record).find((item) => item.key === key);
          if (!schema) return;
          let value;
          if (schema.type === 'toggle') value = !!input.checked;
          else if (schema.type === 'number' || schema.type === 'range') value = clamp(Number(input.value), schema.min ?? -99999, schema.max ?? 99999);
          else if (schema.type === 'color') value = normalizeHexInput(input.dataset.color8 || input.value, schema.default);
          else value = String(input.value).slice(0, Number(schema.maxLength) || (schema.type === 'textarea' ? 2000 : 200));
          this._pluginSettingsSet(id, key, value);
          this._pluginNotifySettingsChanged(id, key);
          if (schema.type === 'range') {
            const output = this.dom.pluginList.querySelector(`[data-plugin-output="${CSS.escape(key)}"][data-plugin-id="${CSS.escape(id)}"]`);
            if (output) output.textContent = `${this._formatStepValue(value, schema.step)}${schema.unit || ''}`;
          }
        };
        this.dom.pluginList?.addEventListener('input', (e) => {
          const input = e.target.closest('[data-plugin-key]');
          if (input) savePluginSetting(input);
        });
        this.dom.pluginList?.addEventListener('change', async (e) => {
          const fileInput = e.target.closest('[data-plugin-image-file]');
          if (fileInput) {
            const file = fileInput.files?.[0];
            const id = fileInput.dataset.pluginId;
            const key = fileInput.dataset.pluginImageFile;
            if (file) {
              try {
                const dataUrl = await this._imageFileToDataUrl(file);
                const values = this._pluginSettingsValues(id);
                if (values[key]) this._pluginAssetsApi(id).remove(values[key]);
                const ref = this._pluginAssetPut(id, dataUrl);
                this._pluginSettingsSet(id, key, ref);
                this._pluginNotifySettingsChanged(id, key);
                this._renderPluginManager();
              } catch (err) {
                this._toast(`图片读取失败：${err.message}`, 'error', 4200);
              }
            }
            fileInput.value = '';
            return;
          }
          const input = e.target.closest('[data-plugin-key]');
          if (input) savePluginSetting(input);
        });
        this._renderPluginManager();
        this.dom.savePathInput.addEventListener('change', () => {
          this.state.settings.savePath = this.dom.savePathInput.value.trim();
          this._notifyNativePaths();
          this._persist();
        });
        this.dom.exportPathInput.addEventListener('change', () => {
          this.state.settings.exportPath = this.dom.exportPathInput.value.trim();
          this._notifyNativePaths();
          this._persist();
        });
        this.dom.autoSaveIntervalInput?.addEventListener('change', () => {
          const value = clamp(Number(this.dom.autoSaveIntervalInput.value) || 360, 10, 86400);
          this.state.settings.autoSaveInterval = Math.round(value);
          this.dom.autoSaveIntervalInput.value = String(this.state.settings.autoSaveInterval);
          this._persist();
          this._scheduleAutoSave();
          this._toast(`自动存档间隔 · ${this.state.settings.autoSaveInterval} 秒`, '', 2400);
        });
        this.dom.restoreAutosaveToggle?.addEventListener('change', () => {
          this.state.settings.restoreAutosave = this.dom.restoreAutosaveToggle.checked;
          this._persist();
          this._toast(
            this.state.settings.restoreAutosave ? '下次启动将恢复上一次自动存档' : '下次启动将不再恢复关闭时的状态',
            'success',
            3000,
          );
        });
        this.dom.uiFont?.addEventListener('change', () => this._applyUiFont(this.dom.uiFont.value));
        this.dom.uiFontReset?.addEventListener('click', () => this._applyUiFont('default'));
        this.dom.savePathBrowse.addEventListener('click', () => this._chooseFolder('save'));
        this.dom.exportPathBrowse.addEventListener('click', () => this._chooseFolder('export'));
        this.dom.savePathView.addEventListener('click', () => this._openFolder('save'));
        this.dom.exportPathView.addEventListener('click', () => this._openFolder('export'));
        this.dom.animScriptApply.addEventListener('click', () => this._applyAnimationScript());
        this.dom.animScriptImport.addEventListener('click', () => this._openFilePicker(this.dom.animScriptFile, 'animation'));
        this.dom.animScriptFile.addEventListener('change', async () => {
          const file = this.dom.animScriptFile.files?.[0];
          this.dom.animScriptFile.value = '';
          if (!file) return;
          try {
            const text = await file.text();
            const trimmed = text.trim();
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              let payload;
              try { payload = JSON.parse(trimmed); } catch (err) { throw new Error(`JSON 解析失败：${err.message}`); }
              const cues = Array.isArray(payload) ? payload : payload?.cues;
              if (!Array.isArray(cues) || !cues.length) throw new Error('JSON 中没有动画动作');
              this._pushAnimationHistory();
              this.state.animationCues = cues.map((cue) => ({
                ...cue,
                id: cue?.id || uid('cue'),
                time: Math.max(0, Number(cue?.time) || 0),
                duration: Math.max(0, Number(cue?.duration) || 0),
                params: cue?.params && typeof cue.params === 'object' ? cue.params : {},
              })).sort((a, b) => a.time - b.time);
              this.dom.animScript.value = serializeAnimationCues(this.state.animationCues);
              this._renderAnimationCues();
              this._persist();
              this._toast(`已载入动画 JSON · ${this.state.animationCues.length} 个动作`, 'success');
              return;
            }
            this.dom.animScript.value = text;
            this._applyAnimationScript();
          } catch (err) {
            this._toast(`动画脚本读取失败：${err.message}`, 'error');
          }
        });
        this.dom.animScriptExport.addEventListener('click', () => this._exportAnimationScript());
        this.dom.fileAnimExportBtn.addEventListener('click', () => this._exportAnimationScript());
        this.dom.fileAnimImportBtn.addEventListener('click', () => this._openFilePicker(this.dom.animScriptFile, 'animation'));
        this.dom.animScript.value = serializeAnimationCues(this.state.animationCues || []);
      },

    _bindConfirmUI() {
        this.dom.confirmOk?.addEventListener('click', () => this._closeConfirm(true));
        document.addEventListener('click', (e) => {
          if (e.target.closest('[data-confirm-cancel]')) this._closeConfirm(false);
        });
        document.addEventListener('keydown', (e) => {
          if (!this.dom.confirmModal || this.dom.confirmModal.classList.contains('hidden')) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            this._closeConfirm(false);
          }
        }, true);
      },

    _showConfirm(message, { title = '确认操作', confirmText = '确认恢复', cancelText = '取消' } = {}) {
        if (!this.dom.confirmModal) return Promise.resolve(false);
        // A newer request supersedes a modal that is still waiting for an answer.
        if (this._confirmResolve) {
          const previous = this._confirmResolve;
          this._confirmResolve = null;
          previous(false);
        }
        this.dom.confirmMessage.textContent = message;
        const titleEl = this.dom.confirmModal.querySelector('#confirmTitle');
        if (titleEl) titleEl.textContent = title;
        const ok = this.dom.confirmModal.querySelector('[data-confirm-ok]');
        if (ok) ok.textContent = confirmText;
        for (const btn of this.dom.confirmModal.querySelectorAll('[data-confirm-cancel]')) {
          if (btn.classList.contains('btn')) btn.textContent = cancelText;
        }
        this.dom.confirmModal.classList.remove('hidden');
        return new Promise((resolve) => {
          this._confirmResolve = resolve;
          requestAnimationFrame(() => this.dom.confirmOk?.focus());
        });
      },

    _closeConfirm(value) {
        if (!this.dom.confirmModal || this.dom.confirmModal.classList.contains('hidden')) return;
        this.dom.confirmModal.classList.add('hidden');
        if (value) this.sfx?.play('confirm');
        const resolve = this._confirmResolve;
        this._confirmResolve = null;
        if (resolve) resolve(!!value);
      },

    _bindAboutUI() {
        if (this.dom.appVersionText) this.dom.appVersionText.textContent = APP_VERSION_TAG;
        if (this.dom.appBuildText) this.dom.appBuildText.textContent = `${APP_CHANNEL.replace(/_/g, ' ')} · ${APP_BUILD}`;
        if (this.dom.appRuntimeText) this.dom.appRuntimeText.textContent = this._isNative ? '桌面应用 (WebView2)' : '浏览器预览';
        if (this.dom.autoUpdateToggle) {
          this.dom.autoUpdateToggle.checked = this.state.settings.autoUpdate === true;
          this.dom.autoUpdateToggle.addEventListener('change', () => {
            this.state.settings.autoUpdate = this.dom.autoUpdateToggle.checked;
            this._persist();
            if (this._isNative && this._standaloneSettings) {
              try {
                window.chrome.webview.postMessage({ action: 'settings-updated', settings: this.state.settings, keybinds: this.keybinds });
              } catch { /* bridge is optional */ }
            }
          });
        }
        this.dom.checkUpdateBtn?.addEventListener('click', () => { this._checkAppUpdate().catch(() => {}); });
        this.dom.updateChannelSwitch?.addEventListener('click', (e) => {
          const button = e.target.closest('[data-channel]');
          if (!button) return;
          this._requestChannelSwitch(button.dataset.channel);
        });
        this.dom.channelSwitchConfirm?.addEventListener('click', () => { this._confirmChannelSwitch().catch(() => {}); });
        this._syncUpdateUI();
        this.dom.aboutDeveloperBtn?.addEventListener('click', () => this._openModal('developer'));
        this.dom.aboutRepositoryBtn?.addEventListener('click', () => {
          this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary');
        });
        this.dom.aboutAfdianBtn?.addEventListener('click', () => {
          this._openExternal('https://afdian.com/a/tatsukini2333');
        });
        this.dom.aboutUnifansBtn?.addEventListener('click', () => {
          this._openExternal('https://app.unifans.io/c/tatsukini2333');
        });
        this.dom.developerSiteBtn?.addEventListener('click', () => {
          this._openExternal('https://space.bilibili.com/3546631108561311');
        });
        this.dom.aboutLicensesBtn?.addEventListener('click', () => {
          this._renderLicenses();
          this._openModal('licenses');
        });    this.dom.licenseList?.addEventListener('click', (e) => {
          const link = e.target.closest('a[href]');
          if (!link) return;
          e.preventDefault();
          this._openExternal(link.href);
        });
      },

    _runAppCommand(command) {
        switch (command) {
          case 'new-archive': this._newArchiveFlow(); break;
          case 'open-archive': this._pickArchive(); break;
          case 'save-archive': this._saveArchive(); break;
          case 'import-audio': this._openFilePicker(this.dom.audioFile, 'audio'); break;
          case 'import-midi': this._openFilePicker(this.dom.midiFile, 'midi', { multiple: true }); break;
          case 'import-layout': this.dom.layoutImportBtn?.click(); break;
          case 'export-layout': this.dom.layoutExportBtn?.click(); break;
          case 'export-video': this._openExport(); break;
          case 'export-animation': this._exportAnimationScript(); break;
          case 'import-animation': this._openFilePicker(this.dom.animScriptFile, 'animation'); break;
          case 'editing-toggle': this._setEditing(!this.state.settings.editing); break;
          case 'snap-toggle': this._setSnap(!this.state.settings.snap); break;
          case 'loop-toggle': this._toggleLoop(); break;
          case 'focus-toggle': this._toggleFocus(); break;
          case 'timeline-toggle': this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false)); break;
          case 'keyframes-open': this._showKeyframeRack(); break;
          case 'add-action': this._openActionBuilder('effect'); break;
          case 'animation-undo': this._undoAnimation(); break;
          case 'animation-redo': this._redoAnimation(); break;
          case 'reset-panels': this._resetPanels(); break;
          case 'shortcuts': this._openShortcuts(); break;
          case 'help': this._openModal('help'); break;
          case 'check-update': this._checkAppUpdate().catch(() => {}); break;
          case 'plugins-refresh':
            this._reloadPluginsFromStorage().catch((err) => this._toast(`插件重载失败：${err.message}`, 'error', 4200));
            break;
          case 'open-wiki':
            this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/wiki');
            break;
          case 'open-issues':
            this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/issues');
            break;
          case 'open-repository':
            this._openExternal('https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary');
            break;
          case 'open-afdian': this._openExternal('https://afdian.com/a/tatsukini2333'); break;
          case 'open-bilibili': this._openExternal('https://space.bilibili.com/3546631108561311'); break;
          default: break;
        }
      },

    _openExternal(url) {
        try {
          if (this._isNative && window.chrome?.webview) {
            window.chrome.webview.postMessage({ action: 'open-external', url });
            return;
          }
        } catch { /* fall through */ }
        window.open(url, '_blank', 'noopener');
      },

    _renderLicenses() {
        if (!this.dom.licenseList) return;
        const items = [
          {
            name: 'NEON//SCOPE（本程序）',
            copyright: 'Copyright © 2026 Tatsukini.',
            license: '以 GNU Affero General Public License v3.0 或更高版本发布（AGPL-3.0-or-later）。通过网络提供修改后的版本时，须向使用者提供对应源代码。',
            source: 'https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary',
            doc: 'https://www.gnu.org/licenses/agpl-3.0.html',
          },
          {
            name: '.NET Runtime / Windows Forms / ASP.NET Core',
            copyright: 'Copyright © .NET Foundation and contributors.',
            license: 'Licensed under the MIT License.',
            source: 'https://github.com/dotnet/runtime',
            doc: 'https://github.com/dotnet/runtime/blob/main/LICENSE.TXT',
          },
          {
            name: 'Microsoft.Web.WebView2 SDK',
            copyright: 'Copyright © Microsoft Corporation.',
            license: 'Licensed under the BSD 3-Clause License.',
            source: 'https://learn.microsoft.com/microsoft-edge/webview2/',
            doc: 'https://github.com/MicrosoftEdge/WebView2Samples/blob/main/LICENSE.txt',
          },
          {
            name: 'FFmpeg（可选外部组件）',
            copyright: 'Copyright © FFmpeg developers.',
            license: '通常以 LGPL 2.1+ 分发；具体取决于所使用的构建。本程序不捆绑 FFmpeg。',
            source: 'https://ffmpeg.org/',
            doc: 'https://ffmpeg.org/legal.html',
          },
        ];
        this.dom.licenseList.innerHTML = items.map((item) => `
          <div class="license-item">
            <div class="license-name">${item.name}</div>
            <div>
              <div class="license-copy">${item.copyright}<br>${item.license}</div>
              <div class="license-links">
                <a href="${item.source}" target="_blank" rel="noopener">查看来源网站</a>
                <a href="${item.doc}" target="_blank" rel="noopener">查看许可文档</a>
              </div>
            </div>
          </div>`).join('');
      },

  };
}
