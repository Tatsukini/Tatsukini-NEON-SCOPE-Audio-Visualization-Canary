// Copyright (C) 2026 Tatsukini
// js/app/modules.js — 模块库 / 添加 / 选中 / 几何属性 / MIDI 总线 / 鼓机步进板
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, modulesMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function modulesMixin(ctx) {
  const { STAGE_W, STAGE_H, MODULE_DEFS, MODULE_ORDER, createModule, uid, hexToRgb, normalizeHexInput, clamp, isHexColor, withAlpha, SCHEME_COLORS, rgba, clampModulePosition, parseMidi, resolveTimeSignature, formatTimeSignature, parseTimeSignature, parseKey, suggestDrumTracks, resolveMidiTrackIndex, midiTrackKey, drumStepRows, stepCountFor, emptyPattern, STEPS_PER_BEAT, DRUM_TRACK_LIMIT, GM_DRUMS, t, $, MODULE_OPTIONS } = ctx;
  return {
    _setBusyTrack(text, meta = 'DECODING AUDIO', badge = 'LOAD') {
        this.dom.trackName.textContent = text;
        this.dom.trackMeta.textContent = meta;
        this.dom.trackBadge.textContent = badge;
      },

    async _loadAudioFile(file) {
        if (!file) return;
        const token = ++this.loadToken;
        this._setEngineStatus('解码音频…', 'busy');
        this._setBusyTrack(file.name);
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const buffer = await this.audio.decodeFile(new File([bytes], file.name, { type: file.type || 'audio/wav' }));
          if (token !== this.loadToken) return;
          const name = file.name.replace(/\.[^.]+$/, '');
          this.audio.setBuffer(buffer, { name, kind: 'audio', file: file.name });
          this.audioAsset = { name: file.name, type: file.type || 'audio/wav', bytes };
          this._markDirty();
          this._refreshTrackUI();
          this._updateStartOverlay('custom');
          this._setEngineStatus('音频就绪', 'ready');
          this.visualizer.states.clear();
          await this.audio.play(0);
          this.dom.startOverlay.classList.add('dismissed');
          this.dom.startOverlay.inert = true;
          this._toast(`已载入 ${file.name}`, 'success');
        } catch (err) {
          console.error(err);
          if (token !== this.loadToken) return;
          this._setEngineStatus('解码失败', 'error');
          this._updateStartOverlay('empty');
          this._toast(`无法解码音频：${err.message}`, 'error', 5000);
        }
      },

    async _loadMidiFile(file) {
        if (!file) return this._loadMidiFiles([]);
        return this._loadMidiFiles([file]);
      },

    async _loadMidiFiles(files, { openBus = true } = {}) {
        if (!files?.length) return;
        const token = (this._midiLoadToken = (this._midiLoadToken || 0) + 1);
        this._setEngineStatus('解析 MIDI…', 'busy');
        this._toast(`正在解析 ${files.length} 个 MIDI 可视化数据…`, '', 1800);
        const loaded = [];
        const failed = [];
        for (const file of files) {
          try {
            const buf = await file.arrayBuffer();
            if (token !== this._midiLoadToken) return;
            const midi = parseMidi(buf);
            midi.title = file.name.replace(/\.[^.]+$/, '');
            midi.fileName = file.name;
            midi.mimeType = file.type || 'audio/midi';
            midi.bytes = new Uint8Array(buf);
            loaded.push(midi);
          } catch (err) {
            failed.push(`${file.name}: ${err.message || '解析失败'}`);
          }
        }
        if (token !== this._midiLoadToken) return;
        this._pruneMidiLayers();
        if (loaded.length && (this.state.midiLayers || []).length) {
          // The bundled demo MIDI is a placeholder: importing real stems replaces it
          // without asking, so the bus never shows demo tracks mixed with the user's.
          const isDemo = (layer) => /^When Rain In My Mind/i.test(layer.title || layer.fileName || '');
          const realLayers = this.state.midiLayers.filter((layer) => !isDemo(layer));
          if (!realLayers.length) {
            this.state.midiLayers = [];
            this.state.drumBoard = { tracks: [], initialized: false };
          } else {
            // Mixing stems from two different songs silently is what makes the bus
            // look "wrong"; ask only when the tempo actually differs.
            const base = realLayers.find((layer) => Number(layer.bpm) > 0);
            const oldBpm = Number(base?.bpm) || 0;
            const newBpm = Number(loaded[0].bpm) || 0;
            if (oldBpm && newBpm && Math.abs(oldBpm - newBpm) > 0.5) {
              const replace = await this._showConfirm(
                `当前工程已有 ${realLayers.length} 个 MIDI 文件（${Math.round(oldBpm)} BPM），本次导入 ${loaded.length} 个文件为 ${Math.round(newBpm)} BPM。`
                + '选择「替换现有 MIDI」只保留本次导入；选择「追加导入」会把两批轨道合并。',
                { title: '导入 MIDI', confirmText: '替换现有 MIDI', cancelText: '追加导入' }
              );
              if (token !== this._midiLoadToken) return;
              if (replace) {
                this.state.midiLayers = [];
                this.state.drumBoard = { tracks: [], initialized: false };
              }
            }
          }
        }
        for (const midi of loaded) {
          const id = uid('midi');
          this.state.midiLayers.push({ ...midi, id });
        }
        if (loaded.length) {
          this._rebuildMidiMerged();
          const mod = this._ensureMidiMaster();
          this._syncSelectionUI(mod.id);
          this.visualizer.syncOverlay();
          this._renderLibrary();
          this._syncCanvasMeta();
          this._persist();
          this._renderMidiBus();
          this._applyTimeSignature();
          if (this._ensureDrumBoard()) this._sampleDrumPattern(null, { quiet: true });
          this._renderDrumBoard();
          if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
          const bus = this.subpanelState.midiBus;
          if (openBus && bus?.hidden) {
            bus.hidden = false;
            bus.floating = true;
            this._applySubpanelState();
          }
        }
        this._setEngineStatus(loaded.length ? 'MIDI 可视化已载入' : 'MIDI 解析失败', loaded.length ? 'ready' : 'error');
        if (!this.audio.hasAudio) {
          this._toast(`${loaded.length} 个 MIDI 已载入 · 请导入音频或播放 DEMO 作为时间轴`, 'info', 5200);
        } else if (loaded.length) {
          this._toast(`${loaded.length} 个 MIDI 可视化已载入${failed.length ? ` · ${failed.length} 个失败` : ''}`, 'success', 3800);
        }
        if (failed.length) this._toast(failed[0], 'error', 5200);
      },

    _ensurePianoRoll(layer = null) {
        let mod = this.state.modules.find((m) => m.type === 'pianoRoll' && (!layer || m.options?.midiId === layer.id));
        if (mod) {
          if (mod.hidden) {
            mod.hidden = false;
            this.visualizer.syncOverlay();
          }
          if (layer && !mod.options?.midiId) mod.options = { ...(mod.options || {}), midiId: layer.id };
          return mod;
        }
        const placement = this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h);
        mod = createModule('pianoRoll', placement);
        if (layer) {
          mod.title = String(layer.title || 'MIDI').slice(0, 44);
          mod.options = { ...(mod.options || {}), midiId: layer.id };
        }
        this.state.modules.push(mod);
        this.visualizer.syncOverlay();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        return mod;
      },

    _handleLibraryClick(e) {
        const add = e.target.closest('.lib-add');
        const eye = e.target.closest('.lib-eye');
        const item = e.target.closest('.lib-item');
        if (!item) return;
        const type = item.dataset.type;
        if (add) {
          e.stopPropagation();
          this._addModule(type);
          return;
        }
        if (eye) {
          e.stopPropagation();
          this._toggleTypeVisibility(type);
          return;
        }
        this._handleLibraryRow(type);
      },

    _handleLibraryRow(type) {
        const matches = this.state.modules.filter((m) => m.type === type);
        if (!matches.length) { this._addModule(type); return; }
        const visible = matches.find((m) => !m.hidden);
        if (!visible) {
          matches.forEach((m) => { m.hidden = false; });
          this.visualizer.syncOverlay();
          this._renderLibrary();
          this._syncCanvasMeta();
        }
        const target = visible || matches[0];
        this.visualizer.select(target.id);
        this.state.settings.editing = true;
        this._setEditing(true);
      },

    _toggleTypeVisibility(type) {
        const matches = this.state.modules.filter((m) => m.type === type);
        if (!matches.length) { this._addModule(type); return; }
        const anyVisible = matches.some((m) => !m.hidden);
        matches.forEach((m) => { m.hidden = anyVisible; });
        if (this.state.selectedId && matches.some((m) => m.id === this.state.selectedId) && anyVisible) {
          this.visualizer.select(null);
        }
        this.visualizer.syncOverlay();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        this._toast(`${MODULE_DEFS[type].name} 已${anyVisible ? '隐藏' : '显示'}`);
      },

    _renderLibrary() {
        const parts = [];
        for (const type of MODULE_ORDER) {
          const def = MODULE_DEFS[type];
          const matches = this.state.modules.filter((m) => m.type === type);
          const visible = matches.some((m) => !m.hidden);
          const count = matches.length;
          const glyph = def.icon
            ? `<img class="lib-glyph-img" src="${def.icon}" alt="" />`
            : this._esc(def.glyph);
          parts.push(`
            <div class="lib-item ${count ? 'active' : ''} ${count && !visible ? 'hidden-type' : ''}" data-type="${type}" role="button" tabindex="0" aria-label="添加 ${def.name}">
              <span class="lib-glyph">${glyph}</span>
              <span class="lib-text"><strong>${def.name}</strong><small>${def.category}</small></span>
              <span class="lib-count">${count ? `×${count}` : ''}</span>
              ${count ? `<button class="lib-eye" title="${visible ? '隐藏该类模块' : '显示该类模块'}" aria-label="显隐"><svg class="icon"><use href="#${visible ? 'i-eye' : 'i-eye-off'}"/></svg></button>` : '<span class="lib-eye-spacer" aria-hidden="true"></span>'}
              <button class="lib-add" title="添加模块" aria-label="添加"><svg class="icon"><use href="#i-plus"/></svg></button>
            </div>`);
        }
        this.dom.moduleLibrary.innerHTML = parts.join('');
        this.dom.moduleCount.textContent = `${this.state.modules.length}`;
        this.dom.moduleMeta.textContent = `${this.state.modules.filter((m) => !m.hidden).length} MODULES`;
      },

    _findPlacement(w, h) {
        const margin = 24;
        const step = 32;
        const collides = (x, y) => this.state.modules.some((m) => !m.hidden &&
          !(x + w + 12 <= m.x || x >= m.x + m.w + 12 || y + h + 12 <= m.y || y >= m.y + m.h + 12));
        for (let y = margin; y <= STAGE_H - h - margin; y += step) {
          for (let x = margin; x <= STAGE_W - w - margin; x += step) {
            if (!collides(x, y)) return { x, y, w, h };
          }
        }
        const n = this.state.modules.length;
        return {
          x: clamp(80 + (n % 6) * 40, margin, STAGE_W - w - margin),
          y: clamp(80 + (n % 4) * 40, margin, STAGE_H - h - margin),
          w, h,
        };
      },

    _addModule(type, preset = null) {
        const def = MODULE_DEFS[type];
        if (!def) return null;
        const placement = preset || this._findPlacement(def.w, def.h);
        const mod = createModule(type, {
          ...placement,
          title: def.code,
        });
        if (this.state.modules.some((m) => m.type === type && m.title === def.code)) {
          mod.title = `${def.code} ${this.state.modules.filter((m) => m.type === type).length + 1}`;
        }
        if (def.defaultHidden && !preset) mod.hidden = true;
        if (type === 'drumStep') {
          mod.hidden = true;
          const detected = this._ensureDrumBoard();
          if (detected) this._sampleDrumPattern(null, { quiet: true });
          const boardState = this.subpanelState.drumBoard;
          if (boardState?.hidden) {
            boardState.hidden = false;
            boardState.floating = true;
            this._applySubpanelState();
          }
          this._renderDrumBoard();
          this._toast(detected
            ? '已从 MIDI 识别鼓轨 · 鼓组步进模块默认隐藏，用模块库眼睛图标显示'
            : '鼓组步进模块已添加（默认隐藏）· 在「鼓组步进」板块定义鼓轨', 'info', 4200);
        }
        this.state.modules.push(mod);
        this.state.selectedId = mod.id;
        this.visualizer.states.delete(mod.id);
        this.visualizer.syncOverlay();
        this._syncSelectionUI(mod.id);
        this.sfx?.play('module');
        if (!this.state.settings.editing) this._setEditing(true);
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        return mod;
      },

    _selected() {
        return this.state.modules.find((m) => m.id === this.state.selectedId) || null;
      },

    _syncSelectionUI(id = this.state.selectedId) {
        this.state.selectedId = id;
        const mod = this._selected();
        const d = this.dom;
        if (!mod) {
          d.inspectorEmpty.classList.remove('hidden');
          d.inspectorModule.classList.add('hidden');
          d.selectionBadge.textContent = 'NO SELECTION';
          d.selectionBadge.title = '';
          d.selectionBadge.classList.remove('active');
          this._renderPluginInspectorSections();
          this.visualizer.updateSelectionClasses();
          return;
        }
        d.inspectorEmpty.classList.add('hidden');
        d.inspectorModule.classList.remove('hidden');
        const shortType = String(mod.type).includes(':') ? String(mod.type).split(':').pop() : String(mod.type);
        d.selectionBadge.textContent = `${shortType.toUpperCase()} SELECTED`;
        d.selectionBadge.title = mod.type;
        d.selectionBadge.classList.add('active');
        this._lastSelectionKind = 'module';
        const def = MODULE_DEFS[mod.type];
        d.selectedName.textContent = (mod.title || def.code).toUpperCase();
        d.selectedType.textContent = `${mod.type} · ${mod.w} × ${mod.h}`;
        const swatchColor = mod.color || this.state.settings.accent;
        const swatchAlpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
        const swatchRgb = hexToRgb(swatchColor);
        d.selectedSwatch.style.background = `linear-gradient(rgba(${swatchRgb.r},${swatchRgb.g},${swatchRgb.b},${swatchAlpha}), rgba(${swatchRgb.r},${swatchRgb.g},${swatchRgb.b},${swatchAlpha})), repeating-conic-gradient(#24202a 0% 25%, #141118 0% 50%) 50% / 10px 10px`;
        d.selectedSwatch.style.borderColor = swatchColor;
        d.propX.value = mod.x;
        d.propY.value = mod.y;
        d.propW.value = mod.w;
        d.propH.value = mod.h;
        d.opacity.value = Math.round((mod.opacity ?? 1) * 100);
        d.opacityOut.textContent = `${Math.round((mod.opacity ?? 1) * 100)}%`;
        d.bgOpacity.value = Math.round((mod.bgOpacity ?? 1) * 100);
        d.bgOpacityOut.textContent = `${Math.round((mod.bgOpacity ?? 1) * 100)}%`;
        d.chartOpacity.value = Math.round((mod.chartOpacity ?? 1) * 100);
        d.chartOpacityOut.textContent = `${Math.round((mod.chartOpacity ?? 1) * 100)}%`;
        d.rotation.value = Math.round(mod.rotation || 0);
        d.rotationOut.textContent = `${Math.round(mod.rotation || 0)}°`;
        d.moduleVisible.checked = !mod.hidden;
        d.useGlobalColor.checked = !mod.color;
        this._syncModuleColorFields(mod);
        this._syncModuleOptions(mod);
        d.moduleAbout.textContent = def.about;
        this._renderPluginInspectorSections();
        this.visualizer.updateSelectionClasses();
      },

    _syncGeometryFields(mod) {
        if (!mod || mod.id !== this.state.selectedId) return;
        const d = this.dom;
        d.propX.value = mod.x; d.propY.value = mod.y;
        d.propW.value = mod.w; d.propH.value = mod.h;
        d.selectedType.textContent = `${mod.type} · ${mod.w} × ${mod.h}`;
      },

    _syncModuleColorFields(mod) {
        const d = this.dom;
        const color = mod.color || this.state.settings.accent;
        const alpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
        const rgb = hexToRgb(color);
        d.moduleColorSwatch?.style.setProperty('--swatch', `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`);
        if (d.moduleColorValue) d.moduleColorValue.textContent = `${color.toUpperCase()} · ${Math.round(alpha * 100)}%`;
        if (this._pickerTargetIs('module')) this._loadPickerFromColor(color, alpha);
      },

    _moduleOptionValue(mod, option) {
        const raw = mod.options?.[option.key];
        if (raw === undefined || raw === null || raw === '') return option.default;
        return raw;
      },

    _formatStepValue(value, step) {
        const text = String(step ?? '');
        const dot = text.indexOf('.');
        const decimals = dot >= 0 ? text.length - dot - 1 : 0;
        return decimals > 0 ? Number(value).toFixed(decimals) : String(Math.round(Number(value)));
      },

    _moduleSchema(mod) {
        const schema = MODULE_OPTIONS[mod.type] || [];
        if (mod.type !== 'harmony') return schema;
        const midi = this.state.midiMerged || this.state.midi;
        const options = [['auto', '自动 · 全部轨道（排除鼓）']];
        const tracks = midi?.tracks || [];
        // Legacy projects stored a positional index; convert it once to a stable
        // layer+track key so later imports or deletions cannot re-point it.
        const legacy = /^\d{1,2}$/.test(String(mod.options?.track ?? '')) ? Number(mod.options.track) : -1;
        if (legacy >= 0) {
          const track = tracks.find((item) => item.index === legacy);
          if (track) mod.options = { ...(mod.options || {}), track: midiTrackKey(track) };
          else mod.options = { ...(mod.options || {}), track: 'auto' };
        }
        for (const track of tracks.slice(0, 64)) {
          const label = track.name || track.trackName || `Track ${track.index + 1}`;
          options.push([midiTrackKey(track), `${String(track.index + 1).padStart(2, '0')} · ${label}`]);
        }
        return schema.map((option) => option.key === 'track' ? { ...option, options } : option);
      },

    _syncModuleOptions(mod) {
        const d = this.dom;
        if (!d.moduleOptions) return;
        const schema = this._moduleSchema(mod);
        const def = MODULE_DEFS[mod.type];
        d.moduleOptionsType.textContent = (def?.code || mod.type).toUpperCase();
        d.moduleOptionsHelp.textContent = mod.type === 'pianoRoll'
          ? '所有导入 MIDI 的轨道强制合并进同一 3D 场景；列表顺序决定纵深（上远下近），近大远小、近快远慢。'
          : mod.type === 'harmony'
            ? '「自动」用全部轨道（排除鼓）合并推算；也可以指定单条轨道，调性留空时依次使用基础信息里的调性与自动推断。'
            : mod.type === 'drumStep'
              ? '鼓轨在「鼓组步进」板块里增删（上限 7 条），这里只控制步进显示。'
              : mod.type === 'flPlaylist'
                ? '色块只表示该小节有没有音符；轨道颜色沿用 MIDI 总线设置，纵向放不下时自动收缩。'
                : schema.length
                  ? '这类模块的独立参数；与布局一起自动保存。'
                  : '这个模块暂时没有额外参数。';
        const pluginId = String(mod.type).includes(':') ? String(mod.type).split(':')[0] : '';
        d.moduleOptions.innerHTML = schema.map((option) => {
          const value = this._moduleOptionValue(mod, option);
          if (option.type === 'toggle') {
            return `<label class="check-row compact"><input type="checkbox" data-opt-key="${option.key}" ${value ? 'checked' : ''}/><span>${this._esc(option.label)}</span></label>`;
          }
          if (option.type === 'select') {
            const list = typeof option.options === 'function' ? (option.options(mod, this) || []) : (option.options || []);
            const opts = list.map(([val, label]) => `<option value="${this._esc(val)}" ${String(value) === String(val) ? 'selected' : ''}>${this._esc(label)}</option>`).join('');
            return `<label class="module-option-field"><span>${this._esc(option.label)}</span><select data-opt-key="${option.key}">${opts}</select></label>`;
          }
          if (option.type === 'color') {
            return `<label class="module-option-field module-option-color"><span>${this._esc(option.label)}</span><input type="color" data-opt-key="${option.key}" ${this._colorInputAttrs(value, option.default)} /></label>`;
          }
          if (option.type === 'number') {
            return `<label class="module-option-field"><span>${this._esc(option.label)}</span><input type="number" data-opt-key="${option.key}" min="${option.min ?? ''}" max="${option.max ?? ''}" step="${option.step ?? 'any'}" value="${Number(value)}" /></label>`;
          }
          if (option.type === 'text' || option.type === 'password') {
            const maxLength = clamp(Number(option.maxLength) || 80, 1, 4000);
            const type = option.type === 'password' ? 'password' : 'text';
            return `<label class="module-option-field${option.type === 'password' ? ' module-option-password' : ''}"><span>${this._esc(option.label)}</span><span class="opt-secret"><input type="${type}" data-opt-key="${option.key}" value="${this._esc(String(value ?? ''))}" maxlength="${maxLength}" placeholder="${this._esc(option.placeholder || '')}" autocomplete="off" />${option.type === 'password' ? `<button type="button" class="mini-action" data-opt-reveal="${option.key}">显示</button>` : ''}</span></label>`;
          }
          if (option.type === 'textarea') {
            const maxLength = clamp(Number(option.maxLength) || 2000, 1, 20000);
            return `<label class="module-option-field module-option-textarea"><span>${this._esc(option.label)}</span><textarea data-opt-key="${option.key}" rows="${clamp(Number(option.rows) || 3, 2, 10)}" maxlength="${maxLength}" placeholder="${this._esc(option.placeholder || '')}">${this._esc(String(value ?? ''))}</textarea></label>`;
          }
          if (option.type === 'image') {
            const dataUrl = this._pluginAssetDataUrl(pluginId, String(value ?? ''));
            return `<div class="module-option-field module-option-image"><span>${this._esc(option.label)}</span><div class="opt-image-row">${dataUrl ? `<img data-opt-preview="${option.key}" src="${dataUrl}" alt="" />` : '<span class="opt-image-empty">未选择图片</span>'}<button type="button" class="mini-action" data-opt-image-pick="${option.key}">选择图片…</button>${dataUrl ? `<button type="button" class="mini-action" data-opt-image-clear="${option.key}">清除</button>` : ''}<input type="file" accept="image/png,image/jpeg,image/webp" data-opt-image-file="${option.key}" hidden /></div></div>`;
          }
          if (option.type === 'button') {
            return `<div class="module-option-field module-option-button"><span>${this._esc(option.label)}</span><button type="button" class="mini-action" data-opt-action="${option.key}">${this._esc(option.text || option.label || '执行')}</button></div>`;
          }
          const output = option.key === 'midiOffset'
            ? `${Number(value) > 0 ? '+' : ''}${Math.round(Number(value))} ms`
            : `${this._formatStepValue(value, option.step)}${option.unit || ''}`;
          return `<div class="field-row module-option-range"><label class="field-label">${this._esc(option.label)} <output data-opt-output="${option.key}">${output}</output></label><input type="range" data-opt-key="${option.key}" min="${option.min}" max="${option.max}" step="${option.step}" value="${value}" /></div>`;
        }).join('') + (mod.type === 'pianoRoll' ? this._midiTrackOptions(mod) : '');
        if (this.subpanelState.midiBus && !this.subpanelState.midiBus.hidden) this._renderMidiBus();
      },

    _midiTrackOptions(mod) {
        const midi = (this.state.midiLayers || []).find((layer) => layer.id === mod.options?.midiId) || this.state.midi;
        const trackNames = Array.isArray(midi?.trackNames) ? midi.trackNames : [];
        const trackCount = Math.max(0, Number(midi?.trackCount) || trackNames.length);
        const tracks = Array.from({ length: trackCount }, (_, index) => ({
          name: trackNames[index] || `Track ${index + 1}`,
        }));
        if (!tracks.length) {
          return '<div class="midi-track-empty">导入 MIDI 后，可在这里设置每条轨道的颜色、深度和 M / S。</div>';
        }
        const fallback = [this.state.settings.accent || '#ff4f8b', SCHEME_COLORS[1], SCHEME_COLORS[3], SCHEME_COLORS[2], '#b9ff8a', '#ff8a6b'];
        const colors = Array.isArray(mod.options?.trackColors) ? mod.options.trackColors : [];
        const depths = Array.isArray(mod.options?.trackDepths) ? mod.options.trackDepths : [];
        const mutes = Array.isArray(mod.options?.trackMutes) ? mod.options.trackMutes : [];
        const solos = Array.isArray(mod.options?.trackSolos) ? mod.options.trackSolos : [];
        const defaultDepth = Number(this._moduleOptionValue(mod, { key: 'trackDepth', default: 275 })) || 0;
        const order = this._midiTrackOrder(midi);
        return `<div class="midi-track-options"><div class="midi-track-head"><span>轨道 / TRACKS</span><em>顺序控制纵深 · 上远下近</em></div>
          <div class="midi-track-list">${order.slice(0, 16).map((trackIndex, orderIndex) => {
            const track = tracks[trackIndex] || { name: `Track ${trackIndex + 1}` };
            const color = isHexColor(colors[trackIndex]) ? colors[trackIndex] : fallback[trackIndex % fallback.length];
            const depth = clamp(Number(depths[trackIndex] ?? defaultDepth) || 0, 0, 500);
            const name = String(track.name || `Track ${trackIndex + 1}`).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
            return `<div class="midi-track-row" data-midi-track="${trackIndex}">
              <span class="midi-track-no">${String(orderIndex + 1).padStart(2, '0')}</span>
              <span class="midi-track-name" title="${name}">${name}</span>
              <button type="button" class="midi-track-ms midi-track-move" data-midi-up="${trackIndex}" title="上移（更远）">↑</button>
              <button type="button" class="midi-track-ms midi-track-move" data-midi-down="${trackIndex}" title="下移（更近）">↓</button>
              <button type="button" class="midi-track-ms ${mutes[trackIndex] ? 'active mute' : ''}" data-midi-mute="${trackIndex}" title="静音">M</button>
              <button type="button" class="midi-track-ms ${solos[trackIndex] ? 'active solo' : ''}" data-midi-solo="${trackIndex}" title="独奏">S</button>
              <input type="color" data-midi-color="${trackIndex}" ${this._colorInputAttrs(color, '#FF4F8B', '轨道颜色')} />
              <input type="range" data-midi-depth="${trackIndex}" min="0" max="500" step="5" value="${depth}" title="轨道深度" />
              <output data-midi-depth-out="${trackIndex}">${Math.round(depth)}</output>
              <button type="button" class="midi-track-ms midi-track-delete" data-midi-delete="${trackIndex}" title="删除轨道（也可 Ctrl+Shift+左键）">×</button>
            </div>`;
          }).join('')}</div></div>`;
      },

    _midiMasterModule() {
        return this.state.modules.find((m) => m.type === 'pianoRoll' && m.options?.midiMaster)
          || this.state.modules.find((m) => m.type === 'pianoRoll')
          || null;
      },

    _midiBusOptions() {
        const mod = this._midiMasterModule();
        if (mod) {
          if (!mod.options || typeof mod.options !== 'object') mod.options = {};
          return mod.options;
        }
        if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
        return this.state.midiBus;
      },

    _midiBusId() {
        return this._midiMasterModule()?.id || 'midi-bus';
      },

    _setBusOption(key, value) {
        const options = this._midiBusOptions();
        options[key] = value;
        if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
        this.state.midiBus[key] = value;
        this._persist();
        return options;
      },

    _mirrorBusToProject() {
        const mod = this._midiMasterModule();
        if (!mod?.options) return;
        if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
        for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder',
          'allTrackColor', 'globalTrackColor', 'midiOffset']) {
          if (mod.options[key] !== undefined) this.state.midiBus[key] = mod.options[key];
        }
      },

    _seedMidiBusFromProject() {
        const mod = this._midiMasterModule();
        if (!mod) return;
        const bus = this.state.midiBus;
        if (!bus || typeof bus !== 'object') return;
        mod.options = { ...(mod.options || {}) };
        for (const [key, value] of Object.entries(bus)) {
          if (mod.options[key] === undefined) mod.options[key] = value;
        }
      },

    _rebuildMidiMerged() {
        this._pruneMidiLayers();
        const layers = this.state.midiLayers || [];
        const tracks = [];
        const notes = [];
        let duration = 0;
        let bpm = 0;
        let totalBeats = 0;
        for (const layer of layers) {
          const count = Math.max(0, Number(layer.trackCount) || layer.trackNames?.length || 0);
          const names = Array.isArray(layer.trackNames) ? layer.trackNames : [];
          const offsets = [];
          for (let local = 0; local < count; local++) {
            const globalIndex = tracks.length;
            offsets[local] = globalIndex;
            tracks.push({
              index: globalIndex,
              layerId: layer.id,
              localTrack: local,
              name: `${layer.title || 'MIDI'} · ${names[local] || `Track ${local + 1}`}`,
              trackName: names[local] || `Track ${local + 1}`,
            });
          }
          for (const note of layer.notes || []) {
            const globalIndex = offsets[note.track];
            if (globalIndex === undefined) continue;
            notes.push({ ...note, track: globalIndex, layerId: layer.id });
          }
          duration = Math.max(duration, Number(layer.duration) || 0);
          bpm = Math.max(bpm, Number(layer.bpm) || 0);
          totalBeats = Math.max(totalBeats, Number(layer.totalBeats) || 0);
        }
        notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
        this.state.midiMerged = {
          id: 'merged',
          title: 'ALL MIDI',
          tracks,
          notes,
          trackNames: tracks.map((track) => track.name),
          trackCount: tracks.length,
          noteCount: notes.length,
          duration,
          bpm,
          totalBeats,
          timeSignature: layers.find((layer) => layer.timeSignature)?.timeSignature || { numerator: 4, denominator: 4 },
        };
        this.state.midi = this.state.midiMerged;
        for (const mod of this.state.modules || []) {
          if (mod.type === 'harmony' && mod.options?.track && mod.options.track !== 'auto'
            && resolveMidiTrackIndex(this.state.midiMerged, mod.options.track) < 0) {
            mod.options = { ...mod.options, track: 'auto' };
          }
        }
        this._applyTimeSignature();
        return this.state.midiMerged;
      },

    _pruneMidiLayers() {
        const layers = this.state.midiLayers || [];
        const kept = layers.filter((layer) => layer && Array.isArray(layer.notes) && layer.notes.length);
        if (kept.length !== layers.length) this.state.midiLayers = kept;
        return layers.length - kept.length;
      },

    _deleteMidiLayer(layerId) {
        const layers = this.state.midiLayers || [];
        const layer = layers.find((item) => item.id === layerId);
        if (!layer) return;
        const midi = this.state.midiMerged || this._rebuildMidiMerged();
        const removed = (midi.tracks || []).filter((track) => track.layerId === layerId).map((track) => track.index);
        const busOptions = this._midiBusOptions();
        if (busOptions && removed.length) {
          // 条目 10：删掉 MIDI 卷帘不该连带清空总线配色 / 深度 / M/S ——
          // 这些是用户调出来的资产，重新导入 MIDI 后还要能复用。
          if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
          for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder']) {
            if (busOptions[key] !== undefined) this.state.midiBus[key] = busOptions[key];
          }
        }
        this.state.midiLayers = layers.filter((item) => item !== layer);
        const layerModules = this.state.modules.filter((item) => item.options?.midiId === layerId);
        if (layerModules.length) {
          this.state.modules = this.state.modules.filter((item) => !layerModules.includes(item));
          this.visualizer.states.clear();
        }
        this._rebuildMidiMerged();
        this._renderMidiBus();
        this._renderLibrary();
        this.visualizer.syncOverlay();
        this._syncCanvasMeta();
        if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
        this._persist();
        this._toast(`已移除 MIDI 文件 · ${layer.title || layer.fileName || ''}`, 'info', 2800);
      },

    async _clearMidiFiles() {
        const layers = this.state.midiLayers || [];
        if (!layers.length) return;
        const ok = await this._showConfirm(
          `清空当前工程已导入的 ${layers.length} 个 MIDI 文件？MIDI 轨道、FL 播放流、和弦与鼓组步进都会随之清空，音频与模块排版不受影响。`,
          { title: '清空 MIDI', confirmText: '清空', cancelText: '取消' }
        );
        if (!ok) return;
        this.state.midiLayers = [];
        this.state.midiMerged = null;
        this.state.midi = null;
        this.state.drumBoard = { tracks: [], initialized: false };
        this._renderMidiBus();
        this._renderDrumBoard();
        this._renderLibrary();
        this.visualizer.syncOverlay();
        this._syncCanvasMeta();
        if (this._selected()?.type === 'harmony') this._syncModuleOptions(this._selected());
        this._persist();
        this._toast('已清空 MIDI，可重新导入', 'info', 2600);
      },

    _ensureMidiMaster() {
        const modules = this.state.modules.filter((m) => m.type === 'pianoRoll');
        let master = modules.find((m) => m.options?.midiMaster);
        const primary = master || modules[0];
        const baseOptions = { ...(primary?.options || {}) };
        if (!master) {
          master = primary || createModule('pianoRoll', this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h));
          if (!primary) this.state.modules.push(master);
        }
        master.options = { ...baseOptions, midiMaster: true, depthVersion: 2 };
        delete master.options.midiId;
        if (modules.length > 1) {
          const colors = [], depths = [], mutes = [], solos = [];
          for (const layer of this.state.midiLayers || []) {
            const source = modules.find((m) => m.options?.midiId === layer.id) || modules[0];
            const count = Math.max(0, Number(layer.trackCount) || 0);
            for (let index = 0; index < count; index++) {
              colors.push(source?.options?.trackColors?.[index] ?? null);
              const depth = source?.options?.trackDepths?.[index];
              depths.push(depth === undefined || depth === null || depth === '' ? null : Number(depth));
              mutes.push(!!source?.options?.trackMutes?.[index]);
              solos.push(!!source?.options?.trackSolos?.[index]);
            }
          }
          master.options.trackColors = colors;
          master.options.trackDepths = depths;
          master.options.trackMutes = mutes;
          master.options.trackSolos = solos;
          master.options.trackOrder = [];
        }
        master.hidden = false;
        master.title = master.title && master.title !== 'MIDI / PIANO ROLL' ? master.title : 'MIDI 3D';
        if (!this.state.modules.includes(master)) this.state.modules.push(master);
        const removed = modules.filter((m) => m !== master);
        if (removed.length) {
          this.state.modules = this.state.modules.filter((m) => !removed.includes(m));
          for (const mod of removed) this.visualizer?.states.delete(mod.id);
        }
        this.state.selectedId = master.id;
        this.visualizer?.syncOverlay();
        this._seedMidiBusFromProject();
        return master;
      },

    _midiLayerModule(layer) {
        return this.state.modules.find((m) => m.type === 'pianoRoll'
          && (m.options?.midiId === layer.id || m.id === layer.moduleId)) || null;
      },

    _midiTrackOrder(midi) {
        const options = this._midiBusOptions();
        const count = Math.max(0, Number(midi?.trackCount) || 0);
        const order = [];
        const seen = new Set();
        for (const value of (Array.isArray(options?.trackOrder) ? options.trackOrder : [])) {
          const index = Number(value);
          if (Number.isInteger(index) && index >= 0 && index < count && !seen.has(index)) {
            seen.add(index);
            order.push(index);
          }
        }
        for (let index = 0; index < count; index++) {
          if (!seen.has(index)) order.push(index);
        }
        return order;
      },

    _moveMidiTrack(midi, trackIndex, delta) {
        const order = this._midiTrackOrder(midi);
        const position = order.indexOf(trackIndex);
        const target = clamp(position + delta, 0, order.length - 1);
        if (position < 0 || target === position) return;
        order.splice(position, 1);
        order.splice(target, 0, trackIndex);
        this._setBusOption('trackOrder', order);
      },

    _deleteMidiTrack(midi, trackIndex) {
        const info = midi?.tracks?.[trackIndex];
        if (!info) return;
        const layer = (this.state.midiLayers || []).find((item) => item.id === info.layerId);
        if (!layer) return;
        const local = info.localTrack;
        layer.notes = (layer.notes || [])
          .filter((note) => note.track !== local)
          .map((note) => ({ ...note, track: note.track > local ? note.track - 1 : note.track }));
        if (Array.isArray(layer.trackNames)) layer.trackNames.splice(local, 1);
        if (Array.isArray(layer.tracks)) {
          layer.tracks = layer.tracks.filter((track) => Number(track.index) !== local);
          layer.tracks.forEach((track, index) => { track.index = index; });
        }
        layer.trackCount = Math.max(0, (layer.trackCount || 0) - 1);
        layer.noteCount = layer.notes.length;
        const emptyLayer = !layer.notes.length;
        if (emptyLayer) this.state.midiLayers = this.state.midiLayers.filter((item) => item !== layer);
        const drop = (array) => {
          if (!Array.isArray(array)) return array;
          if (trackIndex < array.length) array.splice(trackIndex, 1);
          return array;
        };
        const busOptions = this._midiBusOptions();
        if (busOptions) {
          drop(busOptions.trackColors);
          drop(busOptions.trackDepths);
          drop(busOptions.trackMutes);
          drop(busOptions.trackSolos);
          if (Array.isArray(busOptions.trackOrder)) {
            busOptions.trackOrder = busOptions.trackOrder
              .filter((value) => value !== trackIndex)
              .map((value) => value > trackIndex ? value - 1 : value);
          }
          if (!this.state.midiBus || typeof this.state.midiBus !== 'object') this.state.midiBus = {};
          for (const key of ['trackColors', 'trackDepths', 'trackMutes', 'trackSolos', 'trackOrder']) {
            if (busOptions[key] !== undefined) this.state.midiBus[key] = busOptions[key];
          }
        }
        this._rebuildMidiMerged();
        const selected = this._midiMasterModule();
        if (selected && this.state.selectedId === selected.id) this._syncSelectionUI(selected.id);
        this._renderMidiBus();
        this._persist();
        this._toast(`已删除 MIDI 轨道 · ${info.trackName || info.name || trackIndex + 1}${emptyLayer ? '（该 MIDI 已没有轨道，已从列表移除）' : ''}`, 'info', 2600);
      },

    _renderMidiBus() {
        if (!this.dom.midiBusList) return;
        const layers = this.state.midiLayers || [];
        const midi = this.state.midiMerged || this._rebuildMidiMerged();
        const escape = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
        if (this.dom.midiBusCount) this.dom.midiBusCount.textContent = midi?.trackCount || 0;
        if (!layers.length || !midi?.trackCount) {
          this.dom.midiBusList.innerHTML = '<div class="midi-bus-empty">还没有 MIDI。一次可以选择多个 .mid / .midi 文件，所有轨道会强制合并进同一个 3D 钢琴卷帘模块。</div>';
          return;
        }
        const mod = this._midiMasterModule();
        if (mod && !mod.options?.midiMaster) mod.options = { ...(mod.options || {}), midiMaster: true };
        const busId = mod?.id || 'midi-bus';
        const options = this._midiBusOptions();
        // 舞台没有 MIDI 3D 模块时总线依然完整可用，只是顶部多一行提示与建模块入口。
        const notice = mod ? '' : (() => {
          const files = layers.map((layer, index) => {
            const names = (layer.trackNames || []).map((name) => escape(name)).join(' / ');
            return `<div class="midi-bus-file">
              <span class="midi-bus-file-no">${String(index + 1).padStart(2, '0')}</span>
              <span class="midi-bus-file-main"><strong>${escape(layer.title || layer.fileName || 'MIDI')}</strong><em>${names || '—'}</em></span>
              <span class="midi-bus-file-meta">${Number(layer.trackCount) || 0} TRACKS<br/>${(layer.notes || []).length} NOTES · ${Math.round(Number(layer.bpm) || 0)} BPM</span>
              <button type="button" class="midi-bus-file-remove" data-bus-file-remove="${escape(layer.id)}" title="移除此 MIDI 文件（只影响工程，不删除磁盘文件）">×</button>
            </div>`;
          }).join('');
          return `<div class="midi-bus-empty">舞台还没有 MIDI 3D 模块，但轨道配色与总线设置照常保留。当前工程实际载入：<strong>${layers.length} 个文件 · ${midi.trackCount} 条轨道 · ${midi.noteCount || 0} 个音符</strong>。
            <div class="midi-bus-actions"><button type="button" class="mini-action" data-bus-create>在舞台创建 MIDI 3D 模块</button><button type="button" class="mini-action" data-bus-clear>清空全部 MIDI</button></div></div>
            <div class="midi-bus-files">${files}</div>`;
        })();
        const value = (key, fallback) => options[key] === undefined || options[key] === null || options[key] === '' ? fallback : options[key];
        const palette = [this.state.settings.accent || '#ff4f8b', SCHEME_COLORS[1], SCHEME_COLORS[3], SCHEME_COLORS[2], '#b9ff8a', '#ff8a6b'];
        const fonts = [['Bahnschrift', 'Bahnschrift'], ['Segoe UI', 'Segoe UI'], ['Microsoft YaHei UI', '微软雅黑'], ['Georgia', 'Georgia'], ['Cascadia Code', 'Cascadia Code']];
        const colors = Array.isArray(options.trackColors) ? options.trackColors : [];
        const depths = Array.isArray(options.trackDepths) ? options.trackDepths : [];
        const mutes = Array.isArray(options.trackMutes) ? options.trackMutes : [];
        const solos = Array.isArray(options.trackSolos) ? options.trackSolos : [];
        const depthValue = Number(value('trackDepth', 275));
        const defaultDepth = Number.isFinite(depthValue) ? depthValue : 275;
        const checkbox = (key, label) => `<label class="check-row compact"><input type="checkbox" data-bus-layer="${busId}" data-bus-key="${key}" ${value(key, true) ? 'checked' : ''}/><span>${label}</span></label>`;
        const colorControl = (key, label) => `<label class="module-option-field module-option-color"><span>${label}</span><input type="color" data-bus-layer="${busId}" data-bus-key="${key}" ${this._colorInputAttrs(value(key, '#C7F8FF'))} /></label>`;
        const selectControl = (key, label, opts, fallback = opts[0]?.[0]) => `<label class="module-option-field"><span>${label}</span><select data-bus-layer="${busId}" data-bus-key="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(value(key, fallback)) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
        const rangeControl = (key, label, min, max, step, fallback, unit = '') => `<div class="field-row module-option-range"><label class="field-label">${label} <output data-bus-output="${busId}:${key}">${Math.round(Number(value(key, fallback)))}${unit}</output></label><input type="range" data-bus-layer="${busId}" data-bus-key="${key}" min="${min}" max="${max}" step="${step}" value="${value(key, fallback)}" /></div>`;
        const order = this._midiTrackOrder(midi);
        const trackRows = order.map((trackIndex, orderIndex) => {
          const track = midi.tracks[trackIndex] || { name: `Track ${trackIndex + 1}` };
          const color = isHexColor(colors[trackIndex]) ? colors[trackIndex] : palette[trackIndex % palette.length];
          const depth = clamp(Number(depths[trackIndex] ?? defaultDepth) || 0, 0, 500);
          const name = escape(track.name || `Track ${trackIndex + 1}`);
          return `<div class="midi-track-row" data-bus-track="${trackIndex}" data-bus-layer="${busId}">
            <span class="midi-track-no">${String(orderIndex + 1).padStart(2, '0')}</span>
            <span class="midi-track-name" title="${name}">${name}</span>
            <button type="button" class="midi-track-ms midi-track-move" data-bus-up="${trackIndex}" data-bus-layer="${busId}" title="上移（更远）">↑</button>
            <button type="button" class="midi-track-ms midi-track-move" data-bus-down="${trackIndex}" data-bus-layer="${busId}" title="下移（更近）">↓</button>
            <button type="button" class="midi-track-ms ${mutes[trackIndex] ? 'active mute' : ''}" data-bus-mute="${trackIndex}" data-bus-layer="${busId}" title="静音">M</button>
            <button type="button" class="midi-track-ms ${solos[trackIndex] ? 'active solo' : ''}" data-bus-solo="${trackIndex}" data-bus-layer="${busId}" title="独奏">S</button>
            <input type="color" data-bus-color="${trackIndex}" data-bus-layer="${busId}" ${this._colorInputAttrs(color, '#FF4F8B', '轨道颜色')} />
            <input type="range" data-bus-depth="${trackIndex}" data-bus-layer="${busId}" min="0" max="500" step="5" value="${depth}" title="轨道深度" />
            <output data-bus-depth-out="${busId}:${trackIndex}">${Math.round(depth)}</output>
            <button type="button" class="midi-track-ms midi-track-delete" data-bus-delete="${trackIndex}" data-bus-layer="${busId}" title="删除轨道（也可 Ctrl+Shift+左键）">×</button>
          </div>`;
        }).join('');
        const offset = Number(value('midiOffset', 0)) || 0;
        const offsetLabel = `${offset > 0 ? '+' : ''}${Math.round(offset)} ms`;
        this.dom.midiBusList.innerHTML = `${notice}<div class="midi-bus-offset">
          <span>MIDI 偏移</span>
          <input type="range" data-bus-layer="${busId}" data-bus-key="midiOffset" min="-2000" max="2000" step="10" value="${offset}" />
          <output data-bus-output="${busId}:midiOffset">${offsetLabel}</output>
        </div><details class="midi-bus-layer" data-bus-card="${busId}" open>
          <summary><span class="midi-bus-layer-name">MIDI 3D 合并层</span><em>${midi.noteCount || 0} NOTES · ${midi.trackCount} TRACKS · ${layers.length} FILES</em><button type="button" class="mini-action" data-bus-clear title="清空全部已导入的 MIDI">清空</button>${mod ? `<button type="button" class="mini-action" data-bus-select="${busId}">定位</button>` : ''}</summary>
          <div class="midi-bus-grid">
            ${selectControl('noteStyle', '音符样式', [['rect', '长方形'], ['rounded', '圆角长方形']], 'rect')}
            ${checkbox('autoSpeed', '跟随 MIDI BPM')}
            ${checkbox('syncAudioLength', '按音频长度校准')}
            ${selectControl('barsVisible', '显示小节', [['2', '2 小节'], ['4', '4 小节'], ['8', '8 小节'], ['16', '16 小节'], ['32', '32 小节']], '16')}
            ${rangeControl('midiZoom', 'MIDI 缩放', 50, 200, 5, 100, '%')}
            ${rangeControl('speed', '滚动速度', 25, 200, 5, 100, '%')}
            ${selectControl('window', '手动时间窗口', [['4', '4 秒'], ['6', '6 秒'], ['10', '10 秒'], ['16', '16 秒'], ['20', '20 秒']], '10')}
            ${rangeControl('trackDepth', '默认深度', 0, 500, 5, 275, '')}
            ${rangeControl('noteThickness', '音符厚度', 50, 200, 5, 100, '%')}
            ${rangeControl('centerY', '垂直中心', 0, 100, 5, 50, '%')}
            ${rangeControl('vibrato', 'Vibrato', 0, 100, 5, 0, '%')}
            ${checkbox('allTrackColor', '统一轨道颜色')}
            ${colorControl('globalTrackColor', '统一颜色')}
            ${checkbox('grid', '节拍网格')}${checkbox('labels', '音名标签')}
            ${checkbox('showTitle', '显示标题')}${checkbox('showChords', '显示和弦')}
            <label class="module-option-field"><span>标题文字</span><input type="text" data-bus-layer="${busId}" data-bus-key="title" value="${escape(value('title', ''))}" maxlength="80" placeholder="ALL MIDI" /></label>
            ${selectControl('titlePosition', '标题位置', [['topLeft', '左上'], ['topCenter', '顶部居中'], ['topRight', '右上']], 'topLeft')}
            ${colorControl('titleColor', '标题颜色')}${colorControl('chordColor', '和弦颜色')}
            ${rangeControl('titleSize', '标题字号', 12, 64, 1, 40, 'px')}
            ${selectControl('titleFont', '标题字体', fonts, 'Bahnschrift')}
            ${selectControl('titleAnimation', '标题动画', [['none', '无'], ['slide', '滑入'], ['fade', '淡入']], 'slide')}
          </div>
          <div class="midi-bus-tracks">${trackRows}</div>
        </details>`;
      },

    _busMidiModule(layerId) {
        return this.state.modules.find((m) => m.type === 'pianoRoll'
          && (m.id === layerId || m.options?.midiMaster)) || this._midiMasterModule();
      },

    _bindMidiBus() {
        const list = this.dom.midiBusList;
        if (!list) return;
        list.addEventListener('input', (e) => {
          const options = this._midiBusOptions();
          if (!options) return;
          const busId = this._midiBusId();
          const colorIndex = e.target.closest('[data-bus-color]');
          if (colorIndex) {
            const index = Number(colorIndex.dataset.busColor);
            const colors = Array.isArray(options.trackColors) ? options.trackColors.slice() : [];
            colors[index] = colorIndex.dataset.color8 || colorIndex.value;
            this._setBusOption('trackColors', colors);
            return;
          }
          const depthIndex = e.target.closest('[data-bus-depth]');
          if (depthIndex) {
            const index = Number(depthIndex.dataset.busDepth);
            const depths = Array.isArray(options.trackDepths) ? options.trackDepths.slice() : [];
            depths[index] = Number(depthIndex.value);
            this._setBusOption('trackDepths', depths);
            const output = list.querySelector(`[data-bus-depth-out="${busId}:${index}"]`);
            if (output) output.textContent = `${Math.round(depths[index])}`;
            return;
          }
          const key = e.target.closest('[data-bus-key]')?.dataset.busKey;
          if (!key) return;
          let value;
          if (e.target.type === 'checkbox') value = !!e.target.checked;
          else if (e.target.type === 'range') value = Number(e.target.value);
          else if (e.target.type === 'color') value = normalizeHexInput(e.target.dataset.color8 || e.target.value, '#C7F8FF');
          else value = e.target.value;
          this._setBusOption(key, value);
          if (e.target.type === 'range') {
            const output = list.querySelector(`[data-bus-output="${busId}:${key}"]`);
            if (output) {
              if (key === 'midiOffset') output.textContent = `${value > 0 ? '+' : ''}${Math.round(value)} ms`;
              else output.textContent = `${Math.round(value)}${key === 'titleSize' ? 'px' : key === 'speed' || key === 'trackDepth' ? '%' : ''}`;
            }
          }
        });
        list.addEventListener('click', (e) => {
          if (e.target.closest('[data-bus-create]')) {
            const master = this._ensureMidiMaster();
            this._seedMidiBusFromProject();
            this._renderMidiBus();
            this._renderLibrary();
            this._syncSelectionUI(master.id);
            this._persist();
            this._toast('MIDI 3D 模块已创建，可继续管理轨道', 'success', 2600);
            return;
          }
          if (e.target.closest('[data-bus-clear]')) {
            this._clearMidiFiles();
            return;
          }
          const removeFile = e.target.closest('[data-bus-file-remove]');
          if (removeFile) {
            this._deleteMidiLayer(removeFile.dataset.busFileRemove);
            return;
          }
          const deleteTrack = e.target.closest('[data-bus-delete]');
          if (deleteTrack) {
            this._deleteMidiTrack(this.state.midiMerged, Number(deleteTrack.dataset.busDelete));
            return;
          }
          if (e.ctrlKey && e.shiftKey && !e.target.closest('input, button, select')) {
            const row = e.target.closest('[data-bus-track]');
            if (row) {
              this._deleteMidiTrack(this.state.midiMerged, Number(row.dataset.busTrack));
              return;
            }
          }
          const select = e.target.closest('[data-bus-select]');
          if (select) {
            const mod = this._busMidiModule(select.dataset.busSelect);
            if (mod) this._syncSelectionUI(mod.id);
            return;
          }
          const addModule = e.target.closest('[data-bus-add-module]');
          if (addModule) {
            const layer = (this.state.midiLayers || []).find((item) => item.id === addModule.dataset.busAddModule);
            if (!layer) return;
            const placement = this._findPlacement(MODULE_DEFS.pianoRoll.w, MODULE_DEFS.pianoRoll.h);
            const mod = createModule('pianoRoll', placement);
            mod.title = String(layer.title || 'MIDI').slice(0, 44);
            mod.options = { ...(mod.options || {}), midiId: layer.id };
            this.state.modules.push(mod);
            layer.moduleId = mod.id;
            this.visualizer.syncOverlay();
            this._renderLibrary();
            this._syncCanvasMeta();
            this._persist();
            this._renderMidiBus();
            this._syncSelectionUI(mod.id);
            return;
          }
          const up = e.target.closest('[data-bus-up]');
          if (up) {
            this._moveMidiTrack(this.state.midiMerged, Number(up.dataset.busUp), -1);
            this._renderMidiBus();
            return;
          }
          const down = e.target.closest('[data-bus-down]');
          if (down) {
            this._moveMidiTrack(this.state.midiMerged, Number(down.dataset.busDown), 1);
            this._renderMidiBus();
            return;
          }
          const mute = e.target.closest('[data-bus-mute]');
          if (mute) {
            const options = this._midiBusOptions();
            const index = Number(mute.dataset.busMute);
            const mutes = Array.isArray(options.trackMutes) ? options.trackMutes.slice() : [];
            mutes[index] = !mutes[index];
            this._setBusOption('trackMutes', mutes);
            mute.classList.toggle('active', mutes[index]);
            mute.classList.toggle('mute', mutes[index]);
            return;
          }
          const solo = e.target.closest('[data-bus-solo]');
          if (solo) {
            const options = this._midiBusOptions();
            const index = Number(solo.dataset.busSolo);
            const solos = Array.isArray(options.trackSolos) ? options.trackSolos.slice() : [];
            solos[index] = !solos[index];
            this._setBusOption('trackSolos', solos);
            solo.classList.toggle('active', solos[index]);
            solo.classList.toggle('solo', solos[index]);
          }
        });
      },

    _sanitizeDrumTracks(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        for (const raw of list.slice(0, DRUM_TRACK_LIMIT)) {
          if (!raw || typeof raw !== 'object') continue;
          const pitches = Array.isArray(raw.pitches)
            ? [...new Set(raw.pitches.map((value) => Math.round(Number(value)))
              .filter((value) => Number.isInteger(value) && value >= 0 && value <= 127))].slice(0, 16)
            : [];
          const channelRaw = Number(raw.channel);
          const channel = raw.channel === null || raw.channel === undefined || raw.channel === ''
            || !Number.isInteger(channelRaw) || channelRaw < 0 || channelRaw > 15 ? null : channelRaw;
          const pattern = Array.isArray(raw.pattern)
            ? raw.pattern.slice(0, 64).map((value) => clamp(Number(value) || 0, 0, 1))
            : [];
          out.push({
            id: typeof raw.id === 'string' && raw.id ? raw.id : uid('drum'),
            name: String(raw.name || `DRUM ${out.length + 1}`).slice(0, 24),
            color: isHexColor(raw.color) ? normalizeHexInput(raw.color, '#FF4F8B') : GM_DRUMS[out.length % GM_DRUMS.length].color,
            pitches,
            channel,
            pattern,
          });
        }
        return out;
      },

    _ensureDrumBoard() {
        if (!this.state.drumBoard) this.state.drumBoard = { tracks: [], initialized: false };
        const board = this.state.drumBoard;
        if (board.initialized) return false;
        if (board.tracks.length) {
          board.initialized = true;
          return false;
        }
        const suggested = suggestDrumTracks(this.state.midiMerged || this.state.midi, DRUM_TRACK_LIMIT);
        if (!suggested.length) return false;
        const steps = this._drumSteps();
        board.initialized = true;
        board.tracks = suggested.map((track) => ({ id: uid('drum'), channel: null, pattern: emptyPattern(steps), ...track }));
        return true;
      },

    _drumSteps() {
        return stepCountFor(resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi));
      },

    _drumTempo() {
        const manual = Number(this.state.info?.bpm);
        if (Number.isFinite(manual) && manual > 0) return manual;
        return this.audio?.manualBpm || this.audio?.track?.bpm || this.state.midiMerged?.bpm || 120;
      },

    _sampleDrumPattern(indexes = null, { quiet = false } = {}) {
        const board = this.state.drumBoard;
        if (!board?.tracks.length) return 0;
        const midi = this.state.midiMerged || this.state.midi;
        const sig = resolveTimeSignature(this.state.info, midi);
        const steps = stepCountFor(sig);
        const time = Number(this.audio?.getTime?.()) || 0;
        const source = board.tracks.map((track) => ({ pitches: track.pitches, channel: track.channel }));
        const { rows } = drumStepRows(source, midi, { time, bpm: this._drumTempo(), sig });
        let hits = 0;
        rows.forEach((row, index) => {
          if (indexes && !indexes.includes(index)) return;
          const track = board.tracks[index];
          if (!track) return;
          track.pattern = row.values.map((value) => (value > 0 ? value : 0));
          hits += track.pattern.filter((value) => value > 0).length;
        });
        this._renderDrumBoard();
        this._persist();
        if (!quiet) {
          this._toast(hits ? `已按当前小节填充 ${hits} 个步进` : '当前小节没有可采样的鼓点', hits ? 'success' : 'info', 2600);
        }
        return hits;
      },

    _applyTimeSignature() {
        const sig = resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi);
        this.audio?.setTimeSignature(sig);
        const d = this.dom || {};
        if (d.infoTimeSig) {
          d.infoTimeSig.placeholder = sig.source === 'midi' ? `${formatTimeSignature(sig)} · MIDI` : '4/4';
          d.infoTimeSig.classList.toggle('invalid', !!this.state.info.timeSignature && !parseTimeSignature(this.state.info.timeSignature));
        }
        if (d.infoKey) {
          d.infoKey.classList.toggle('invalid', !!this.state.info.key && !parseKey(this.state.info.key));
        }
        return sig;
      },

    _renderDrumBoard() {
        const list = this.dom.drumBoardList;
        if (!list) return;
        const tracks = this.state.drumBoard?.tracks || [];
        const sig = resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi);
        const steps = stepCountFor(sig);
        const beats = Math.max(1, Number(sig.beats) || 4);
        if (this.dom.drumBoardCount) this.dom.drumBoardCount.textContent = `${tracks.length} / ${DRUM_TRACK_LIMIT}`;
        if (this.dom.drumBoardAddBtn) this.dom.drumBoardAddBtn.disabled = tracks.length >= DRUM_TRACK_LIMIT;
        if (!tracks.length) {
          list.innerHTML = '<div class="midi-bus-empty">还没有鼓轨。点「＋ 添加鼓轨」或用「从 MIDI 识别」抓取打击乐通道（Channel 10），然后在网格上点击 / 拖动编排步进。上限 7 条。</div>';
          return;
        }
        const escape = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
        const beatHeader = Array.from({ length: beats }, (_, beat) => `<span class="drum-board-beat">${beat + 1}</span>`).join('');
        const rows = tracks.map((track, index) => {
          const color = isHexColor(track.color) ? track.color : '#FF4F8B';
          const pattern = Array.isArray(track.pattern) ? track.pattern : [];
          const cells = Array.from({ length: steps }, (_, step) => {
            const value = clamp(Number(pattern[step]) || 0, 0, 1);
            const style = value > 0
              ? `background:${withAlpha(color, 0.35 + value * 0.6)};border-color:${withAlpha(color, 0.75)}`
              : '';
            return `<button type="button" class="drum-step${value > 0 ? ' on' : ''}${step % STEPS_PER_BEAT === 0 ? ' beat' : ''}" data-drum-step="${index}" data-step-index="${step}" style="${style}" title="第 ${step + 1} 步"></button>`;
          }).join('');
          const pitches = (track.pitches || []).join(', ');
          return `<div class="drum-board-row" data-drum-row="${index}">
            <div class="drum-board-meta">
              <input type="color" data-drum-color="${index}" ${this._colorInputAttrs(color, '#FF4F8B', '鼓轨颜色')} />
              <input type="text" class="drum-board-name" data-drum-name="${index}" value="${escape(track.name)}" maxlength="24" title="鼓轨名称（采样音高：${escape(pitches) || '跟随通道'}）" />
            </div>
            <div class="drum-board-steps" style="--steps:${steps}">${cells}</div>
            <span class="drum-board-end">
              <button type="button" class="drum-board-act" data-drum-sample="${index}" title="采样本轨当前小节">⟳</button>
              <button type="button" class="drum-board-act drum-board-del" data-drum-delete="${index}" title="删除鼓轨">×</button>
            </span>
          </div>`;
        }).join('');
        list.innerHTML = `<div class="drum-board">
          <div class="drum-board-head">
            <span class="drum-board-corner">TRACK</span>
            <div class="drum-board-steps drum-board-ruler" style="--steps:${steps}">${beatHeader}</div>
            <span class="drum-board-end"></span>
          </div>
          ${rows}
        </div>`;
      },

    _bindDrumBoard() {
        const d = this.dom;
        const list = d.drumBoardList;
        if (!list) return;
        let paint = null;
        const paintCell = (cell) => {
          if (!paint) return false;
          const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
          const step = Number(cell.dataset.stepIndex);
          if (!track || !Number.isInteger(step)) return false;
          if (!Array.isArray(track.pattern)) track.pattern = emptyPattern(this._drumSteps());
          if ((Number(track.pattern[step]) || 0) === paint.value) return false;
          track.pattern[step] = paint.value;
          const color = isHexColor(track.color) ? track.color : '#FF4F8B';
          cell.classList.toggle('on', paint.value > 0);
          cell.style.background = paint.value > 0 ? withAlpha(color, 0.95) : '';
          cell.style.borderColor = paint.value > 0 ? withAlpha(color, 0.75) : '';
          paint.dirty = true;
          return true;
        };
        const endPaint = () => {
          if (!paint) return;
          const dirty = paint.dirty;
          paint = null;
          if (dirty) this._persist();
        };
        list.addEventListener('pointerdown', (e) => {
          const cell = e.target.closest('[data-drum-step]');
          if (!cell || e.button !== 0) return;
          e.preventDefault();
          const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
          if (!track) return;
          if (!Array.isArray(track.pattern)) track.pattern = emptyPattern(this._drumSteps());
          const step = Number(cell.dataset.stepIndex);
          paint = { value: (Number(track.pattern[step]) || 0) > 0 ? 0 : 1, dirty: false };
          paintCell(cell);
          try { list.setPointerCapture(e.pointerId); } catch { /* optional */ }
        });
        list.addEventListener('pointermove', (e) => {
          if (!paint) return;
          const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-drum-step]');
          if (cell) paintCell(cell);
        });
        list.addEventListener('pointerup', endPaint);
        list.addEventListener('pointercancel', endPaint);
        window.addEventListener('pointerup', endPaint);
        list.addEventListener('contextmenu', (e) => {
          const cell = e.target.closest('[data-drum-step]');
          if (!cell) return;
          e.preventDefault();
          const track = this.state.drumBoard.tracks[Number(cell.dataset.drumStep)];
          const step = Number(cell.dataset.stepIndex);
          if (!track || !Array.isArray(track.pattern)) return;
          track.pattern[step] = 0;
          cell.classList.remove('on');
          cell.style.background = '';
          cell.style.borderColor = '';
          this._persist();
        });
        list.addEventListener('input', (e) => {
          const tracks = this.state.drumBoard.tracks;
          const nameEl = e.target.closest('[data-drum-name]');
          if (nameEl) {
            const track = tracks[Number(nameEl.dataset.drumName)];
            if (track) track.name = nameEl.value.slice(0, 24);
            this._persist();
            return;
          }
          const colorEl = e.target.closest('[data-drum-color]');
          if (colorEl) {
            const track = tracks[Number(colorEl.dataset.drumColor)];
            if (track) {
              track.color = colorEl.dataset.color8 || colorEl.value;
              this._renderDrumBoard();
            }
            this._persist();
          }
        });
        list.addEventListener('click', (e) => {
          const sample = e.target.closest('[data-drum-sample]');
          if (sample) {
            this._sampleDrumPattern([Number(sample.dataset.drumSample)]);
            return;
          }
          const del = e.target.closest('[data-drum-delete]');
          if (!del) return;
          const index = Number(del.dataset.drumDelete);
          const [removed] = this.state.drumBoard.tracks.splice(index, 1);
          this._renderDrumBoard();
          this._persist();
          if (removed) this._toast(`已删除鼓轨 · ${removed.name}`, 'info', 2200);
        });
        d.drumBoardAddBtn?.addEventListener('click', () => {
          const tracks = this.state.drumBoard.tracks;
          if (tracks.length >= DRUM_TRACK_LIMIT) {
            this._toast(`鼓轨上限为 ${DRUM_TRACK_LIMIT} 条`, 'error');
            return;
          }
          const preset = GM_DRUMS[tracks.length % GM_DRUMS.length];
          tracks.push({
            id: uid('drum'), name: preset.name, color: preset.color,
            pitches: preset.pitches.slice(0, 2), channel: null, pattern: emptyPattern(this._drumSteps()),
          });
          this.state.drumBoard.initialized = true;
          this._renderDrumBoard();
          this._persist();
          this.sfx?.play('module');
        });
        d.drumBoardAutoBtn?.addEventListener('click', () => {
          const midi = this.state.midiMerged || this.state.midi;
          const suggested = suggestDrumTracks(midi, DRUM_TRACK_LIMIT);
          if (!suggested.length) {
            this._toast('MIDI 中没有打击乐通道（Channel 10）的音符', 'error');
            return;
          }
          const steps = this._drumSteps();
          this.state.drumBoard.tracks = suggested.map((track) => ({ id: uid('drum'), channel: null, pattern: emptyPattern(steps), ...track }));
          this.state.drumBoard.initialized = true;
          this._sampleDrumPattern(null, { quiet: true });
          this._toast(`已识别 ${suggested.length} 条鼓轨，并按当前小节填入步进`, 'success', 3200);
        });
        d.drumBoardSampleBtn?.addEventListener('click', () => this._sampleDrumPattern());
        d.drumBoardClearBtn?.addEventListener('click', () => {
          if (!this.state.drumBoard.tracks.length) return;
          this.state.drumBoard.tracks = [];
          this.state.drumBoard.initialized = true;
          this._renderDrumBoard();
          this._persist();
        });
      },

    _deleteSelected() {
        const mod = this._selected();
        if (!mod) return;
        const index = this.state.modules.indexOf(mod);
        this.state.modules = this.state.modules.filter((m) => m.id !== mod.id);
        this.visualizer.states.delete(mod.id);
        this.state.selectedId = null;
        this.visualizer.syncOverlay();
        this._syncSelectionUI(null);
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
        this._renderMidiBus();
        this._toast(`已移除 ${MODULE_DEFS[mod.type].name}`);
        void index;
      },

    _duplicateSelected() {
        const mod = this._selected();
        if (!mod) return;
        const dupPos = clampModulePosition(mod, mod.x + 28, mod.y + 28);
        const copy = {
          ...mod,
          id: uid(mod.type),
          x: dupPos.x,
          y: dupPos.y,
          title: `${mod.title || MODULE_DEFS[mod.type].code} · COPY`,
        };
        this.state.modules.push(copy);
        this.state.selectedId = copy.id;
        this.visualizer.syncOverlay();
        this._syncSelectionUI(copy.id);
        this._renderLibrary();
        this._syncCanvasMeta();
        this._persist();
      },

    _layerSelected(direction) {
        const mod = this._selected();
        if (!mod) return;
        const from = this.state.modules.indexOf(mod);
        if (from < 0) return;
        const list = this.state.modules;
        list.splice(from, 1);
        const to = clamp(from + direction, 0, list.length);
        list.splice(to, 0, mod);
        this.visualizer.syncOverlay();
        this._persist();
      },

    _centerSelected(axis) {
        const mod = this._selected();
        if (!mod) return;
        if (axis === 'h') mod.x = Math.round((STAGE_W - mod.w) / 2);
        else mod.y = Math.round((STAGE_H - mod.h) / 2);
        this.visualizer.syncOverlay();
        this._syncGeometryFields(mod);
        this._persist();
      },

  };
}
