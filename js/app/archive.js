// Copyright (C) 2026 Tatsukini
// js/app/archive.js — 工程存档（.NEON）读写 / 布局槽 / 文件选择与读取
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, archiveMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function archiveMixin(ctx) {
  const { MODULE_DEFS, safeRead, safeStore, createZip, readZip, putPendingArchive, downloadBlob, sanitizeFilename, $, STORAGE_KEY, LAYOUT_SLOTS_KEY, BG_IMAGE_KEY, dataUrlToBytes, bytesToBase64, APP_VERSION } = ctx;
  return {
    _archiveSettingsForSave() {
        const keys = ['uiTheme', 'uiMode', 'uiFont', 'uiScale', 'language', 'themeBg', 'themeWindow', 'themeText', 'themeChart', 'themeChartFollow', 'accent', 'accentAlpha', 'sfx', 'sfxVolume', 'savePath', 'exportPath', 'restoreAutosave'];
        const settings = { ...(this.state.settings || {}) };
        for (const key of keys) delete settings[key];
        return settings;
      },

    _archiveSettingsForImport(incoming) {
        const keys = ['uiTheme', 'uiMode', 'uiFont', 'uiScale', 'language', 'themeBg', 'themeWindow', 'themeText', 'themeChart', 'themeChartFollow', 'accent', 'accentAlpha', 'sfx', 'sfxVolume', 'savePath', 'exportPath', 'restoreAutosave'];
        const merged = { ...(incoming || {}) };
        for (const key of keys) {
          if (key in this.state.settings) merged[key] = this.state.settings[key];
        }
        return merged;
      },

    _buildArchive() {
        return {
          format: 'neon-scope-project',
          version: 1,
      app: APP_VERSION,
          savedAt: new Date().toISOString(),
          title: this.audio.track?.name || 'Untitled signal',
          backgroundImage: safeRead(BG_IMAGE_KEY) || '',
          project: {
            version: 1,
            settings: this._archiveSettingsForSave(),
            modules: this.state.modules,
            preset: this.state.preset,
            keybinds: this.keybinds,
            panelState: this.panelState,
            subpanelState: this.subpanelState,
            timelineState: this.timelineState,
            info: this.state.info,
            midi: this.state.midi,
            midiLayers: this.state.midiLayers,
            midiBus: this.state.midiBus,
            drumBoard: this.state.drumBoard,
            animationCues: this.state.animationCues,
            exportSettings: this.exportSettings,
            // Track identity only: byte payloads live in the zip entries, and the
            // MIDI layers are written to midi/layers.json.
            track: {
              name: this.audio.track?.name || '',
              artist: this.audio.track?.artist || '',
              bpm: this.audio.track?.bpm || 0,
              duration: this.audio.duration || 0,
            },
            audioAsset: this.audioAsset
              ? { name: this.audioAsset.name, type: this.audioAsset.type || 'audio/wav' }
              : null,
          },
        };
      },

    async _buildArchivePackage({ filename = null } = {}) {
        const archive = this._buildArchive();
        const files = [];
        const encoder = new TextEncoder();
        const audio = this.audioAsset;
        if (audio?.bytes) {
          const ext = (audio.name.match(/\.[^.]+$/) || ['.wav'])[0];
          const path = `assets/audio${ext}`;
          files.push({ name: path, data: audio.bytes });
          archive.files = { ...(archive.files || {}), audio: { path, name: audio.name, type: audio.type || 'audio/wav' } };
        }
        const rawMidi = [];
        (this.state.midiLayers || []).forEach((layer, index) => {
          const bytes = layer.bytes instanceof Uint8Array ? layer.bytes : (layer.bytes ? new Uint8Array(Object.values(layer.bytes)) : null);
          if (!bytes?.length) return;
          const ext = (layer.fileName?.match(/\.[^.]+$/) || ['.mid'])[0];
          const path = `assets/midi/${String(index + 1).padStart(2, '0')}${ext}`;
          files.push({ name: path, data: bytes });
          rawMidi.push({ path, name: layer.fileName || `MIDI ${index + 1}`, type: layer.mimeType || 'audio/midi', index });
        });
        const layers = (this.state.midiLayers || []).map(({ bytes, tickToSec, ...rest }) => rest);
        files.push({ name: 'midi/layers.json', data: encoder.encode(JSON.stringify({ layers })) });
        archive.files = { ...(archive.files || {}), midi: rawMidi };
        const background = safeRead(BG_IMAGE_KEY);
        if (background) {
          const parsed = dataUrlToBytes(background);
          if (parsed) {
            const path = `assets/background.${parsed.ext}`;
            files.push({ name: path, data: parsed.bytes });
            archive.files.background = { path, type: parsed.type };
            archive.backgroundImage = '';
          }
        }
        archive.project.midi = null;
        archive.project.midiLayers = [];
        files.push({ name: 'project.json', data: encoder.encode(JSON.stringify(archive, null, 2)) });
        const bytes = await createZip(files);
        return {
          bytes,
          filename: filename || `${sanitizeFilename(this.audio.track?.name || 'neon-scope')}-${new Date().toISOString().slice(0, 10)}.NEON`,
        };
      },

    async _saveArchive({ as = false, filename = null } = {}) {
        try {
          if (this._standaloneSettings) {
            if (this._isNative) {
              window.chrome.webview.postMessage({ action: 'save-archive-request' });
              this._toast('已请求主窗口保存存档…', 'success', 2600);
            } else {
              this._toast('请在主窗口保存工程存档', '', 3000);
            }
            return false;
          }
          if (!this.audioAsset?.bytes?.byteLength) {
            this._toast('当前没有载入音频，本次存档不会包含音频轨道', '', 4200);
          }
          this._toast('正在打包 .NEON 工程…', 'info', 2200);
          const pack = await this._buildArchivePackage({ filename });
          const bytes = pack.bytes;
          const targetName = pack.filename;
          if (this._isNative) {
            try {
              const params = new URLSearchParams({ filename: targetName, folder: this.state.settings.savePath || '' });
              const response = await fetch(`/api/save-archive?${params.toString()}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/zip' },
                body: bytes,
              });
              const result = await response.json().catch(() => ({}));
              if (!response.ok || !result.ok) throw new Error(result.message || `HTTP ${response.status}`);
              this._toast(`存档已保存 · ${result.path || targetName}`, 'success', 4200);
              return true;
            } catch (err) {
              console.warn('Native archive save failed:', err);
              // A named archive is part of a destructive flow: never fall back to a
              // download that the caller cannot verify.
              if (filename) throw err;
            }
          }
          try {
            if (window.showSaveFilePicker) {
              const handle = await window.showSaveFilePicker({
                suggestedName: targetName,
                types: [{ description: 'NEON//SCOPE 工程存档', accept: { 'application/zip': ['.NEON'] } }],
              });
              const writable = await handle.createWritable();
              await writable.write(bytes);
              await writable.close();
              this._toast(`存档已保存 · ${handle.name}`, 'success', 3600);
              return true;
            }
          } catch (err) {
            if (err?.name !== 'AbortError') console.warn('Archive save failed:', err);
            if (err?.name === 'AbortError') return false;
          }
          downloadBlob(new Blob([bytes], { type: 'application/zip' }), targetName);
          this._toast('存档已下载', 'success');
          return true;
        } catch (err) {
          console.error(err);
          this._toast(`存档保存失败：${err.message}`, 'error', 5200);
          return false;
        }
      },

    _hostPickFiles(kind, opts = {}) {
        return new Promise((resolve) => {
          if (!this._pendingHostPick) this._pendingHostPick = new Map();
          const requestId = 'p' + Math.random().toString(36).slice(2);
          this._pendingHostPick.set(requestId, resolve);
          window.chrome.webview.postMessage({ action: 'choose-file', requestId, kind, multiple: !!opts.multiple, directory: !!opts.directory });
        });
      },

    async _pickIntoInput(input, kind, opts = {}) {
        if (!input) return;
        const items = await this._hostPickFiles(kind, opts);
        if (!items.length) return;
        const dt = new DataTransfer();
        for (const item of items) {
          try {
            const res = await fetch('/api/local-file?path=' + encodeURIComponent(item.path));
            if (!res.ok) continue;
            const blob = await res.blob();
            const file = new File([blob], item.name || 'file', { type: blob.type || '' });
            if (item.relativePath) Object.defineProperty(file, 'webkitRelativePath', { value: item.relativePath });
            dt.items.add(file);
          } catch { /* 单个文件失败不影响其他 */ }
        }
        if (!dt.files.length) { this._toast('没有读到所选文件', 'error', 3600); return; }
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      },

    _openFilePicker(input, kind, opts = {}) {
        if (!input) return;
        if (this._isNative && window.chrome?.webview) {
          this._pickIntoInput(input, kind, opts).catch((err) => this._toast('导入失败：' + (err?.message || err), 'error', 4600));
          return;
        }
        input.click();
      },

    _pickArchive() {
        if (this._isNative && window.chrome?.webview) {
          try { window.chrome.webview.postMessage({ action: 'choose-archive' }); return; } catch { /* 回退 */ }
        }
        this.dom.archiveFile?.click();
      },

    async _importArchive(file) {
        try {
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
            await this._importZipArchive(file.name, buffer);
            return;
          }
          const text = new TextDecoder().decode(bytes);
          const data = JSON.parse(text);
          const archive = data?.format === 'neon-scope-project' ? data : { project: data };
          if (!archive.project || typeof archive.project !== 'object') throw new Error('不是有效的 NEON//SCOPE 存档');
          const confirmed = await this._showConfirm('导入旧版 JSON 存档会覆盖当前工程，继续吗？', {
            title: '导入工程', confirmText: '导入', cancelText: '取消',
          });
          if (!confirmed) return;
          this._applyArchive(archive);
        } catch (err) {
          this._toast(`存档导入失败：${err.message}`, 'error', 5200);
        }
      },

    _layoutSlots() {
        try {
          const parsed = JSON.parse(safeRead(LAYOUT_SLOTS_KEY) || '[]');
          return Array.from({ length: 5 }, (_, index) => parsed[index] || null);
        } catch {
          return Array.from({ length: 5 }, () => null);
        }
      },

    _layoutPayload() {
        return {
          format: 'neon-scope-layout',
          version: 1,
          savedAt: new Date().toISOString(),
          title: this.audio.track?.name || 'NEON//SCOPE',
          preset: this.state.preset || 'custom',
          modules: JSON.parse(JSON.stringify(this.state.modules || [])),
        };
      },

    _renderLayoutSlotInfo() {
        if (!this.dom.layoutSlotInfo || !this.dom.layoutSlotSelect) return;
        const index = Number(this.dom.layoutSlotSelect.value) - 1;
        const slot = this._layoutSlots()[index];
        this.dom.layoutSlotInfo.textContent = slot
          ? `SLOT ${index + 1} · ${slot.layout?.modules?.length || 0} 个模块 · ${new Date(slot.savedAt).toLocaleString()}`
          : `SLOT ${index + 1} 为空 · 仅保存舞台排版，不影响 .NEON 工程与音频`;
      },

    _saveLayoutSlot() {
        const index = Number(this.dom.layoutSlotSelect.value) - 1;
        const slots = this._layoutSlots();
        const layout = this._layoutPayload();
        slots[index] = { savedAt: layout.savedAt, layout };
        safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
        this._renderLayoutSlotInfo();
        this._toast(`舞台排版已保存到 SLOT ${index + 1}`, 'success', 2200);
      },

    _applyLayout(layout) {
        if (!layout || !Array.isArray(layout.modules)) throw new Error('不是有效的 .NEONMDUL 排版');
        const modules = layout.modules
          .filter((mod) => mod && MODULE_DEFS[mod.type])
          .map((mod) => this._sanitizeModules([mod])[0])
          .filter(Boolean);
        if (layout.modules.length && !modules.length) {
          throw new Error('排版中的模块类型当前不可用（可能缺少对应插件）');
        }
        this.state.modules = modules;
        this.state.selectedId = null;
        this.state.preset = layout.preset || 'custom';
        this._autoSaveSignature = '';
        this._markDirty();
        this.visualizer.states.clear();
        this.visualizer.syncOverlay();
        this._syncSelectionUI(null);
        this._renderLibrary();
        this._syncCanvasMeta();
        this._renderMidiBus();
        this._persist();
        this._toast(`排版已应用 · ${modules.length} 个模块`, 'success', 2200);
      },

    async _loadLayoutSlot() {
        const index = Number(this.dom.layoutSlotSelect.value) - 1;
        const slot = this._layoutSlots()[index];
        if (!slot?.layout) {
          this._toast(`SLOT ${index + 1} 还没有保存排版`, 'info', 2200);
          return;
        }
        const confirmed = await this._showConfirm(`读取 SLOT ${index + 1} 会替换当前舞台排版，继续吗？`, {
          title: '读取舞台排版', confirmText: '读取', cancelText: '取消',
        });
        if (!confirmed) return;
        this._applyLayout(slot.layout);
        this._toast(`已读取 SLOT ${index + 1} 舞台排版`, 'success', 2400);
      },

    async _exportLayoutSlot() {
        const index = Number(this.dom.layoutSlotSelect.value) - 1;
        const slot = this._layoutSlots()[index];
        if (!slot?.layout) {
          this._toast(`SLOT ${index + 1} 还没有保存排版`, 'info', 2200);
          return;
        }
        const filename = `${sanitizeFilename(slot.layout.title || 'neon-scope')}-layout-${index + 1}.NEONMDUL`;
        const content = JSON.stringify(slot.layout, null, 2);
        try {
          if (window.showSaveFilePicker) {
            const handle = await window.showSaveFilePicker({
              suggestedName: filename,
              types: [{ description: 'NEON//SCOPE 舞台排版', accept: { 'application/json': ['.NEONMDUL'] } }],
            });
            const writable = await handle.createWritable();
            await writable.write(content);
            await writable.close();
            this._toast(`排版已导出 · ${handle.name}`, 'success', 3000);
            return;
          }
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
        downloadBlob(new Blob([content], { type: 'application/json' }), filename);
        this._toast('舞台排版已导出', 'success');
      },

    async _importLayoutFile(file) {
        try {
          const layout = JSON.parse(await file.text());
          const data = layout?.layout && Array.isArray(layout.layout.modules) ? layout.layout : layout;
          if (!Array.isArray(data.modules)) throw new Error('不是有效的 .NEONMDUL 排版');
          const index = Number(this.dom.layoutSlotSelect.value) - 1;
          const confirmed = await this._showConfirm(`导入并应用到 SLOT ${index + 1}？当前舞台排版会被替换。`, {
            title: '导入舞台排版', confirmText: '导入', cancelText: '取消',
          });
          if (!confirmed) return;
          const slots = this._layoutSlots();
          slots[index] = { savedAt: new Date().toISOString(), layout: data };
          safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
          this._applyLayout(data);
          this._renderLayoutSlotInfo();
          this._toast(`排版已导入 SLOT ${index + 1}`, 'success', 2600);
        } catch (err) {
          this._toast(`排版导入失败：${err.message}`, 'error', 5200);
        }
      },

    async _importZipArchive(fileName, buffer, { confirm = true } = {}) {
        const files = await readZip(buffer);
        const decoder = new TextDecoder();
        const projectBytes = files.get('project.json');
        if (!projectBytes) throw new Error('.NEON 中缺少 project.json');
        const archive = JSON.parse(decoder.decode(projectBytes));
        if (archive.project && archive.project.settings) archive.project.settings = this._archiveSettingsForImport(archive.project.settings);
        if (!archive.project || typeof archive.project !== 'object') throw new Error('不是有效的 NEON//SCOPE 存档');
        if (confirm) {
          const confirmed = await this._showConfirm(`导入 ${fileName} 会覆盖当前工程，继续吗？`, {
            title: '导入工程', confirmText: '导入', cancelText: '取消',
          });
          if (!confirmed) return;
        }
        const layersFile = files.get('midi/layers.json');
        let layers = layersFile ? (JSON.parse(decoder.decode(layersFile)).layers || []) : [];
        if (!layers.length) {
          // Older archives only carry the parsed layers inside project.json.
          const stored = Array.isArray(archive.project?.midiLayers) ? archive.project.midiLayers
            : (archive.project?.midi?.notes?.length ? [archive.project.midi] : []);
          layers = stored.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
        }
        const midiFiles = archive.files?.midi || [];
        layers.forEach((layer, index) => {
          const descriptor = midiFiles.find((item) => item.index === index) || midiFiles[index];
          if (descriptor && files.has(descriptor.path)) layer.bytes = files.get(descriptor.path);
        });
        const audioDescriptor = archive.files?.audio;
        let audioBytes = audioDescriptor ? files.get(audioDescriptor.path) : null;
        if (!audioBytes?.byteLength) {
          // Older archives may not describe the audio entry; fall back to any bundled audio file.
          const fallback = [...files.keys()].find((name) => /^assets\/audio\.[a-z0-9]+$/i.test(name));
          if (fallback) audioBytes = files.get(fallback);
          if (audioBytes?.byteLength && !audioDescriptor) {
            const ext = (fallback.match(/\.[^.]+$/) || ['.wav'])[0].toLowerCase();
            const type = ext === '.mp3' ? 'audio/mpeg' : ext === '.flac' ? 'audio/flac' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';
            archive.files = {
              ...(archive.files || {}),
              audio: { path: fallback, name: fileName.replace(/\.NEON$/i, '') + ext, type },
            };
          }
        }
        const backgroundDescriptor = archive.files?.background;
        const backgroundBytes = backgroundDescriptor ? files.get(backgroundDescriptor.path) : null;
        if (backgroundBytes) {
          const dataUrl = `data:${backgroundDescriptor.type || 'image/png'};base64,${bytesToBase64(backgroundBytes)}`;
          safeStore(BG_IMAGE_KEY, dataUrl);
        } else {
          localStorage.removeItem(BG_IMAGE_KEY);
        }
        const pending = {
          audio: audioBytes ? {
            name: audioDescriptor?.name || archive.files?.audio?.name || 'audio.wav',
            type: audioDescriptor?.type || archive.files?.audio?.type || 'audio/wav',
            bytes: audioBytes,
          } : null,
          layers,
          // The archive already carries the full project; hand it to the next page
          // load so autosave restore and archive import cannot drop module/MIDI state.
          project: archive.project,
        };
        await putPendingArchive(pending);
        this._skipUnloadSave = true;
        this._flagForceRestore();
        safeStore(STORAGE_KEY, JSON.stringify(archive.project));
        if (this._standaloneSettings) {
          if (this._isNative) window.chrome.webview.postMessage({ action: 'archive-restore-request' });
          this._toast(audioBytes ? '存档已导入，主窗口正在恢复音频与 MIDI…' : '存档已导入（其中没有音频轨道）', 'success', 3200);
          return;
        }
        this._toast(
          audioBytes ? '存档已导入，正在恢复音频与 MIDI…' : '存档已导入，但没有找到音频轨道',
          audioBytes ? 'success' : '',
          2200,
        );
        setTimeout(() => location.reload(), 450);
      },

    _applyArchive(archive) {
        const project = archive.project || archive;
        if (project.settings) project.settings = this._archiveSettingsForImport(project.settings);
        this._skipUnloadSave = true;
        this._flagForceRestore();
        safeStore(STORAGE_KEY, JSON.stringify(project));
        try {
          if (archive.backgroundImage) safeStore(BG_IMAGE_KEY, archive.backgroundImage);
          else localStorage.removeItem(BG_IMAGE_KEY);
        } catch { /* optional */ }
        this._emitPluginEvent('project', { action: 'load' });
        this._toast('存档已恢复，正在重新载入…', 'success', 1200);
        setTimeout(() => location.reload(), 420);
      },

  };
}
