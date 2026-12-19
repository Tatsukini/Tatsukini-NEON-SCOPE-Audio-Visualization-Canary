// Copyright (C) 2026 Tatsukini
// js/app/info-keyframes.js — 歌曲信息、封面、关键帧编辑器、自动化曲线
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, infoKeyframesMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function infoKeyframesMixin(ctx) {
  const { normalizeHexInput, clamp, isHexColor, hexAlpha, rgba, AUTOMATION_PROPERTIES, automationValueAt, t, $, formatCueTime } = ctx;
  return {
    _bindInfoAnimationUI() {
        const fields = [
          ['title', this.dom.infoTitle], ['artist', this.dom.infoArtist],
          ['composer', this.dom.infoComposer], ['album', this.dom.infoAlbum],
          ['genre', this.dom.infoGenre], ['bpm', this.dom.infoBpm], ['trackNo', this.dom.infoTrackNo],
          ['timeSignature', this.dom.infoTimeSig], ['key', this.dom.infoKey],
        ];
        for (const [key, el] of fields) {
          el.addEventListener('input', () => {
            this.state.info[key] = el.value;
            if (key === 'bpm') this.audio.setManualBpm(el.value);
            if (key === 'timeSignature' || key === 'key') this._applyTimeSignature();
            this._persist();
          });
        }
        this.dom.infoOverlay.addEventListener('change', () => {
          this.state.info.show = this.dom.infoOverlay.checked;
          this._persist();
        });
        this.dom.infoCoverBtn.addEventListener('click', () => this._pickInfoCover());
        this.dom.infoCoverFile.addEventListener('change', () => {
          const file = this.dom.infoCoverFile.files?.[0];
          this.dom.infoCoverFile.value = '';
          if (file) this._loadInfoCover(file);
        });
        this.dom.animOpenBuilder.addEventListener('click', () => this._openActionBuilder('effect'));
        this.dom.animClearBtn.addEventListener('click', () => {
          if (!this.state.animationCues.length) return;
          this._pushAnimationHistory();
          this.state.animationCues = [];
          this._tlSelectedId = null;
          this._renderAnimationCues();
          this._persist();
        });
        this.dom.animCueList.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-cue-delete]');
          if (!btn) return;
          this._pushAnimationHistory();
          this.state.animationCues = this.state.animationCues.filter((cue) => cue.id !== btn.dataset.cueDelete);
          if (this._tlSelectedId === btn.dataset.cueDelete) this._tlSelectedId = null;
          this._renderAnimationCues();
          this._persist();
        });
        this.dom.actionBuilderType.addEventListener('change', () => {
          this._renderActionBuilderFields();
          this._captureActionBuilderSnapshot();
        });
        this.dom.actionBuilderTime.addEventListener('input', () => this._updateActionBuilderPreview());
        this.dom.actionBuilderFields.addEventListener('input', () => this._updateActionBuilderPreview());
        this.dom.actionBuilderFields.addEventListener('change', (e) => {
          // 切换「模块动作」的目标模块时，把该模块当前的坐标 / 旋转 / 透明度
          // 带进表单，省得手填一遍再改。
          if (e.target?.dataset?.actionField === 'target' && this.dom.actionBuilderType.value === 'modfx') {
            const mod = (this.state.modules || []).find((m) => m.id === e.target.value);
            if (mod) {
              const put = (name, value) => {
                const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`);
                if (el) el.value = String(value);
              };
              put('x', mod.x); put('y', mod.y);
              put('rotation', mod.rotation ?? 0);
              put('opacity', mod.opacity ?? 1);
              put('bgOpacity', mod.bgOpacity ?? 1);
              put('chartOpacity', mod.chartOpacity ?? 1);
            }
          }
          this._updateActionBuilderPreview();
        });
        this.dom.actionBuilderFields.addEventListener('click', (e) => {
          const pageBtn = e.target.closest('[data-action-page-btn]');
          if (pageBtn) {
            this._setActionBuilderPage(pageBtn.dataset.actionPageBtn);
            return;
          }
          if (e.target.closest('[data-action-reset]')) {
            this._resetActionBuilderFields();
            return;
          }
          if (!e.target.closest('[data-action-use-colors]')) return;
          const palette = this._resolveThemeColors();
          const colors = {
            bg: palette.bg,
            primary: palette.window,
            accent: palette.text,
            ink: palette.chart,
            chartFollow: this.state.settings.themeChartFollow || 'custom',
          };
          for (const [slot, value] of Object.entries(colors)) {
            const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${slot}"]`);
            if (el) el.value = value;
          }
          this._updateActionBuilderPreview();
        });
        this.dom.actionBuilderInsert.addEventListener('click', () => this._insertActionFromBuilder());
        this.dom.actionBuilderModal.addEventListener('keydown', (e) => {
          // Never let a keystroke typed into the builder reach global shortcuts.
          if (e.isComposing || e.keyCode === 229) return;
          if (!this._isTypingTarget(e.target)) return;
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            e.target.blur();
          }
        });
        this.dom.actionBuilderModal.addEventListener('click', (e) => {
          if (e.target === this.dom.actionBuilderModal || e.target.closest('[data-action-builder-cancel]')) {
            this._closeActionBuilder();
          }
        });
        this.dom.keyframeAddBtn.addEventListener('click', () => this._openActionBuilder('effect'));
        this.dom.keyframeList.addEventListener('click', (e) => {
          const action = e.target.closest('[data-kf-action]');
          const row = e.target.closest('[data-kf-id]');
          if (!row) return;
          const cue = this.state.animationCues.find((item) => item.id === row.dataset.kfId);
          if (!cue) return;
          this._selectTimelineCue(cue.id);
          if (!action) return;
          const kind = action.dataset.kfAction;
          if (kind === 'locate') {
            this.audio.seek(cue.time);
            this._updateTransport(cue.time);
            this._syncTimelinePlayhead(cue.time);
          } else if (kind === 'keys') {
            this._openKeyframeEditor(cue);
          } else if (kind === 'edit') {
            this._openActionBuilder(cue.type, cue);
          } else if (kind === 'delete') {
            this._pushAnimationHistory();
            this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
            if (this._tlSelectedId === cue.id) this._tlSelectedId = null;
            this._renderAnimationCues();
            this._persist();
          }
        });
        this.dom.keyframeList.addEventListener('dblclick', (e) => {
          const row = e.target.closest('[data-kf-id]');
          if (!row) return;
          const cue = this.state.animationCues.find((item) => item.id === row.dataset.kfId);
          if (cue) this._openActionBuilder(cue.type, cue);
        });
        this._bindKeyframeEditor();
        this._bindConfirmUI();
        this._bindAboutUI();
        this._syncInfoPanel();
        this._renderAnimationCues();
      },

    _bindKeyframeEditor() {
        this.dom.keyframePropSelect.addEventListener('change', () => {
          this._kfProp = this.dom.keyframePropSelect.value;
          this._kfSelectedKey = 0;
          this._ensureAutomation();
          this._renderKeyframeEditor();
        });
        this.dom.keyframeEditorAdd.addEventListener('click', () => this._addAutomationKey());
        this.dom.keyframeEditorDelete.addEventListener('click', () => this._deleteAutomationKey());
        this.dom.keyframeKeyList.addEventListener('change', (e) => this._onAutomationListChange(e));
        this.dom.keyframeKeyList.addEventListener('input', (e) => this._onAutomationFieldInput(e));
        this.dom.keyframeKeyList.addEventListener('click', (e) => {
          const del = e.target.closest('[data-kf-delete]');
          if (del) {
            e.preventDefault();
            e.stopPropagation();
            this._kfSelectedKey = Number(del.dataset.kfDelete);
            this._deleteAutomationKey();
            return;
          }
          const row = e.target.closest('[data-kf-row]');
          if (!row) return;
          // Never rebuild the list while a native picker or text caret is active:
          // replacing the focused input cancels color picking and loses edits.
          if (e.target.closest('input, select, label')) {
            const index = Number(row.dataset.kfRow);
            if (this._kfSelectedKey !== index) {
              this._kfSelectedKey = index;
              this._syncKeyframeSelection();
            }
            return;
          }
          const index = Number(row.dataset.kfRow);
          if (this._kfSelectedKey !== index) {
            this._kfSelectedKey = index;
            this._renderKeyframeEditor();
          }
        });
        this.dom.keyframeKeyList.addEventListener('focusin', (e) => {
          const row = e.target.closest('[data-kf-row]');
          if (!row) return;
          const index = Number(row.dataset.kfRow);
          if (this._kfSelectedKey !== index) {
            this._kfSelectedKey = index;
            this._syncKeyframeSelection();
          }
        });
        this.dom.keyframeEditorModal.addEventListener('click', (e) => {
          if (e.target === this.dom.keyframeEditorModal || e.target.closest('[data-keyframe-editor-close]')) {
            this._closeModal('keyframeEditor');
          }
        });
        this.dom.keyframeGraph.addEventListener('pointerdown', (e) => this._onAutomationGraphPointer(e));
        this.dom.keyframeGraph.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const point = e.target.closest('[data-kf-point]');
          if (!point) return;
          this._kfSelectedKey = Number(point.dataset.kfPoint);
          this._renderKeyframeEditor();
          this._openKeyframeMenu(e);
        });
        this.dom.keyframeMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.dom.keyframeMenu.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-keyframe-menu]');
          if (!btn) return;
          const action = btn.dataset.keyframeMenu;
          this._closeKeyframeMenu();
          if (action === 'delete') this._deleteAutomationKey();
        });
        document.addEventListener('pointerdown', (e) => {
          if (!e.target.closest('#keyframeMenu')) this._closeKeyframeMenu();
        });
        document.addEventListener('keydown', (e) => {
          if (this._activeModal !== 'keyframeEditor') return;
          if (this._isTypingTarget(e.target)) return;
          if (e.key === 'Delete' || e.code === 'NumpadDecimal' || e.code === 'Delete') {
            e.preventDefault();
            e.stopPropagation();
            this._deleteAutomationKey();
          }
        });
      },

    _openKeyframeMenu(e) {
        const vp = this._panelViewport();
        this.dom.keyframeMenu.classList.remove('hidden');
        const mw = this.dom.keyframeMenu.offsetWidth || 180;
        const mh = this.dom.keyframeMenu.offsetHeight || 64;
        this.dom.keyframeMenu.style.left = `${clamp(e.clientX / vp.scale, 8, vp.w - mw - 8)}px`;
        this.dom.keyframeMenu.style.top = `${clamp(e.clientY / vp.scale, 8, vp.h - mh - 8)}px`;
      },

    _closeKeyframeMenu() {
        this.dom.keyframeMenu?.classList.add('hidden');
      },

    _automationCue() {
        return this.state.animationCues.find((cue) => cue.id === this._kfCueId) || null;
      },

    _automationSpan(cue) {
        const maxKey = Object.values(cue.keys || {}).flat().reduce((max, key) => Math.max(max, Number(key.t) || 0), 0);
        return Math.max(0.1, cue.duration > 0 ? cue.duration : Math.max(5, this.audio.duration || 36, maxKey + 1));
      },

    _automationSpec(cue, prop) {
        return (AUTOMATION_PROPERTIES[cue.type] || { opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' } })[prop];
      },

    _automationBase(cue, prop, spec) {
        const p = cue.params || {};
        if (prop === 'opacity') return p.opacity ?? 1;
        if (prop === 'bgOpacity') return p.bgOpacity ?? 1;
        if (prop === 'chartOpacity') return p.chartOpacity ?? 1;
        if (prop === 'rotation') return p.rotation ?? 0;
        if (prop === 'x') return p.x ?? 0;
        if (prop === 'y') return p.y ?? (cue.type === 'subtitle' ? 360 : 0);
        if (prop === 'size') return p.size ?? (cue.type === 'subtitle' ? 26 : 86);
        if (prop === 'sizeTitle') return p.sizeTitle ?? 38;
        if (prop === 'sizeAuthor') return p.sizeAuthor ?? 15;
        if (prop === 'sizeOrigin') return p.sizeOrigin ?? 10;
        if (prop === 'fadeIn') return p.fadeIn ?? 0.35;
        if (prop === 'fadeOut') return p.fadeOut ?? 0.35;
        if (prop === 'lineGap') return p.lineGap ?? 8;
        if (prop === 'scaleX') return p.scaleX ?? 100;
        if (prop === 'scaleY') return p.scaleY ?? 100;
        if (prop === 'amount') return p.amount ?? 35;
        if (prop === 'blur') return p.blur ?? 35;
        if (prop === 'bpm') return p.bpm ?? (Number(cue.value) || 120);
        if (spec.kind === 'color') {
          return p[prop] || (prop === 'accent' ? this.state.settings.accent : prop === 'bg' ? this.state.settings.bgColor : '#0F1C4A');
        }
        return p[prop] ?? 0;
      },

    _ensureAutomation() {
        const cue = this._automationCue();
        const prop = this._kfProp;
        if (!cue || !prop) return null;
        cue.keys = cue.keys && typeof cue.keys === 'object' ? cue.keys : {};
        const spec = this._automationSpec(cue, prop);
        if (!spec) return null;
        if (!Array.isArray(cue.keys[prop])) {
          const base = this._automationBase(cue, prop, spec);
          const span = this._automationSpan(cue);
          cue.keys[prop] = [{ t: 0, v: base }, { t: span, v: base }];
        }
        cue.keys[prop].sort((a, b) => a.t - b.t);
        return cue.keys[prop];
      },

    _openKeyframeEditor(cue, prop = null) {
        if (!cue) return;
        this._kfCueId = cue.id;
        const props = AUTOMATION_PROPERTIES[cue.type] || { opacity: { label: '不透明度', min: 0, max: 1, step: 0.01, kind: 'number' } };
        this.dom.keyframePropSelect.innerHTML = Object.entries(props)
          .map(([key, spec]) => `<option value="${key}">${spec.label}</option>`).join('');
        this._kfProp = prop && props[prop] ? prop : Object.keys(props)[0];
        this.dom.keyframePropSelect.value = this._kfProp;
        this._kfSelectedKey = 0;
        this._ensureAutomation();
        this._openModal('keyframeEditor');
        this._renderKeyframeEditor();
      },

    _renderKeyframeEditor() {
        const cue = this._automationCue();
        if (!cue) return;
        const keys = this._ensureAutomation();
        const spec = this._automationSpec(cue, this._kfProp);
        if (!keys || !spec) return;
        const span = this._automationSpan(cue);
        const cueLabel = this._timelineLabel(cue).replace(/\s+/g, ' ').slice(0, 54);
        this.dom.keyframeEditorTitle.textContent = `关键帧编辑器 · ${cueLabel}`;
        this.dom.keyframeEditorCue.textContent = `${cue.type.toUpperCase()} · ${formatCueTime(cue.time)}`;
        this.dom.keyframeEditorRange.textContent = `${spec.label} · 0–${formatCueTime(span).slice(0, 6)}`;
        this.dom.keyframeEditorHint.textContent = spec.kind === 'color'
          ? '颜色关键帧会按时间自动插值。单击曲线轨道添加关键帧，拖动圆点调整时间。'
          : '单击曲线添加关键帧，拖动圆点调整时间和数值；数值会在关键帧之间自动插值。';
        this._renderAutomationGraph(cue, keys, spec, span);
        const selected = clamp(Number(this._kfSelectedKey) || 0, 0, Math.max(0, keys.length - 1));
        this._kfSelectedKey = selected;
        this.dom.keyframeKeyList.innerHTML = keys.map((key, index) => `
          <div class="kf-key-row ${index === selected ? 'selected' : ''}" data-kf-row="${index}">
            <span class="kf-key-no">${index + 1}</span>
            <input data-kf-field="time" type="number" min="0" step="0.01" value="${Number(key.t).toFixed(2)}" title="时间 s" />
            ${spec.kind === 'color'
              ? `<input data-kf-field="value" type="color" ${this._colorInputAttrs(key.v, '#ff4f8b')} />`
              : `<input data-kf-field="value" type="number" min="${spec.min ?? ''}" max="${spec.max ?? ''}" step="${spec.step ?? 'any'}" value="${Number(key.v).toFixed(3)}" />`}
            <button data-kf-delete="${index}" title="删除关键帧">×</button>
          </div>`).join('');
      },

    _syncKeyframeSelection() {
        for (const row of this.dom.keyframeKeyList?.querySelectorAll('[data-kf-row]') || []) {
          row.classList.toggle('selected', Number(row.dataset.kfRow) === this._kfSelectedKey);
        }
        for (const point of this.dom.keyframeGraph?.querySelectorAll('[data-kf-point]') || []) {
          point.classList.toggle('selected', Number(point.dataset.kfPoint) === this._kfSelectedKey);
        }
      },

    _syncKeyframeRows() {
        const keys = this._ensureAutomation();
        const cue = this._automationCue();
        const spec = cue ? this._automationSpec(cue, this._kfProp) : null;
        if (!keys || !spec) return;
        const rows = [...this.dom.keyframeKeyList.querySelectorAll('[data-kf-row]')];
        if (rows.length !== keys.length) {
          this._renderKeyframeEditor();
          return;
        }
        keys.forEach((key, index) => {
          const row = rows[index];
          row.classList.toggle('selected', index === this._kfSelectedKey);
          const timeInput = row.querySelector('[data-kf-field="time"]');
          if (timeInput && document.activeElement !== timeInput) timeInput.value = Number(key.t).toFixed(2);
          const valueInput = row.querySelector('[data-kf-field="value"]');
          if (valueInput && document.activeElement !== valueInput) {
            if (spec.kind === 'color') this._setColorInputValue(valueInput, key.v);
            else valueInput.value = Number(key.v).toFixed(3);
          }
        });
        for (const point of this.dom.keyframeGraph.querySelectorAll('[data-kf-point]')) {
          point.classList.toggle('selected', Number(point.dataset.kfPoint) === this._kfSelectedKey);
        }
      },

    _renderAutomationGraph(cue, keys, spec, span) {
        const W = 720, H = 300, L = 44, R = 12, T = 16, B = 26;
        const plotW = W - L - R;
        const plotH = H - T - B;
        const kind = spec.kind;
        const min = kind === 'color' ? 0 : spec.min ?? 0;
        const max = kind === 'color' ? 1 : spec.max ?? 1;
        const xFor = (t) => L + clamp(t / span, 0, 1) * plotW;
        const yFor = (v) => kind === 'color' ? T + plotH / 2 : T + (1 - clamp((v - min) / Math.max(0.0001, max - min), 0, 1)) * plotH;
        const grid = [];
        for (let i = 0; i <= 4; i += 1) {
          const y = T + (plotH / 4) * i;
          grid.push(`<line class="kf-grid-line ${i === 0 || i === 4 ? 'major' : ''}" x1="${L}" y1="${y}" x2="${W - R}" y2="${y}"/>`);
          if (kind !== 'color') {
            const value = max - ((max - min) / 4) * i;
            grid.push(`<text class="kf-axis-label" x="4" y="${y + 3}">${Number(value).toFixed(value < 10 ? 2 : 0)}</text>`);
          }
        }
        for (let i = 0; i <= 6; i += 1) {
          const x = L + (plotW / 6) * i;
          grid.push(`<line class="kf-grid-line" x1="${x}" y1="${T}" x2="${x}" y2="${H - B}"/>`);
          const tickTime = span * i / 6;
          const tickLabel = span <= 10 ? `${tickTime.toFixed(1)}s` : formatCueTime(tickTime).slice(0, 6);
          grid.push(`<text class="kf-axis-label" x="${x}" y="${H - 8}" text-anchor="middle">${tickLabel}</text>`);
        }
        let curve = '';
        if (kind === 'color') {
          const stops = keys.map((key) => {
            const full = isHexColor(key.v) ? normalizeHexInput(key.v, '#ff4f8b') : '#ff4f8b';
            return `<stop offset="${clamp(key.t / span, 0, 1) * 100}%" stop-color="${full.slice(0, 7)}" stop-opacity="${hexAlpha(full)}"/>`;
          }).join('');
          curve = `<defs><linearGradient id="kfColorGradient">${stops}</linearGradient></defs>
            <rect class="kf-color-track" x="${L}" y="${T + plotH / 2 - 10}" width="${plotW}" height="20" fill="url(#kfColorGradient)" stroke="rgba(255,255,255,.2)"/>`;
        } else {
          const points = keys.map((key) => `${xFor(key.t).toFixed(1)},${yFor(Number(key.v) || 0).toFixed(1)}`).join(' ');
          curve = `<polyline class="kf-curve" points="${points}"/>`;
        }
        const circles = keys.map((key, index) => `<circle class="kf-curve-point ${index === this._kfSelectedKey ? 'selected' : ''}" data-kf-point="${index}" cx="${xFor(key.t)}" cy="${yFor(Number(key.v) || 0)}" r="6"/>`).join('');
        const rel = clamp(this.audio.getTime() - cue.time, 0, span);
        const playhead = cue.duration > 0 ? `<line class="kf-playhead" x1="${xFor(rel)}" y1="${T}" x2="${xFor(rel)}" y2="${H - B}"/>` : '';
        this.dom.keyframeGraph.innerHTML = `${grid.join('')}${curve}${playhead}${circles}`;
      },

    _automationPointFromEvent(e) {
        const cue = this._automationCue();
        const keys = this._ensureAutomation();
        const spec = this._automationSpec(cue, this._kfProp);
        if (!cue || !keys || !spec) return null;
        const W = 720, H = 300, L = 44, R = 12, T = 16, B = 26;
        const plotW = W - L - R, plotH = H - T - B;
        const rect = this.dom.keyframeGraph.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width * W;
        const y = (e.clientY - rect.top) / rect.height * H;
        const span = this._automationSpan(cue);
        const t = clamp((x - L) / plotW, 0, 1) * span;
        const min = spec.kind === 'color' ? 0 : spec.min ?? 0;
        const max = spec.kind === 'color' ? 1 : spec.max ?? 1;
        const value = spec.kind === 'color' ? null : clamp(min + (1 - (y - T) / plotH) * (max - min), min, max);
        return { t, value, keys, spec, span };
      },

    _onAutomationGraphPointer(e) {
        if (e.button !== 0) return;
        const cue = this._automationCue();
        const data = this._automationPointFromEvent(e);
        if (!cue || !data) return;
        e.preventDefault();
        const point = e.target.closest('[data-kf-point]');
        let historyPushed = false;
        let key = null;
        if (point) {
          key = data.keys[clamp(Number(point.dataset.kfPoint), 0, data.keys.length - 1)] || null;
        } else {
          this._pushAnimationHistory();
          historyPushed = true;
          const value = data.spec.kind === 'color'
            ? automationValueAt(data.keys, data.t, this._automationBase(cue, this._kfProp, data.spec), 'color')
            : data.value;
          const existing = data.keys.findIndex((item) => Math.abs(item.t - data.t) < 0.02);
          if (existing >= 0) {
            key = data.keys[existing];
            key.v = value;
          } else {
            key = { t: Math.round(data.t * 100) / 100, v: value };
            data.keys.push(key);
          }
          data.keys.sort((a, b) => a.t - b.t);
          this._renderKeyframeEditor();
        }
        if (!key) return;
        this._kfSelectedKey = data.keys.indexOf(key);
        const snap = (v) => Math.round(v * 100) / 100;
        const move = (ev) => {
          ev.preventDefault();
          if (!historyPushed) {
            historyPushed = true;
            this._pushAnimationHistory();
          }
          const next = this._automationPointFromEvent(ev);
          if (!next || !data.keys.includes(key)) return;
          key.t = snap(clamp(next.t, 0, next.span));
          if (next.spec.kind !== 'color') key.v = next.value;
          data.keys.sort((a, b) => a.t - b.t);
          this._kfSelectedKey = data.keys.indexOf(key);
          this._renderAutomationGraph(cue, data.keys, next.spec, next.span);
          this._syncKeyframeRows();
          this._renderTimeline();
        };
        const up = () => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', up);
          this._renderKeyframeEditor();
          this._renderTimeline();
          this._persist();
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', up);
        this._syncKeyframeSelection();
      },

    _onAutomationFieldInput(e) {
        const row = e.target.closest('[data-kf-row]');
        if (!row) return;
        const field = e.target.dataset.kfField;
        if (field !== 'time' && field !== 'value') return;
        const cue = this._automationCue();
        const keys = this._ensureAutomation();
        const spec = cue ? this._automationSpec(cue, this._kfProp) : null;
        if (!cue || !keys || !spec) return;
        const index = clamp(Number(row.dataset.kfRow), 0, keys.length - 1);
        const key = keys[index];
        if (!key) return;
        if (field === 'value') {
          key.v = spec.kind === 'color' ? normalizeHexInput(e.target.dataset.color8 || e.target.value, '#FF4F8B') : (Number(e.target.value) || 0);
        } else {
          key.t = clamp(Number(e.target.value) || 0, 0, this._automationSpan(cue));
        }
        const span = this._automationSpan(cue);
        this._renderAutomationGraph(cue, keys, spec, span);
        this._kfSelectedKey = index;
        this._syncKeyframeSelection();
        this._renderTimeline();
        clearTimeout(this._kfPersistTimer);
        this._kfPersistTimer = setTimeout(() => this._persist(), 220);
      },

    _addAutomationKey() {
        const cue = this._automationCue();
        const keys = this._ensureAutomation();
        if (!cue || !keys) return;
        this._pushAnimationHistory();
        const spec = this._automationSpec(cue, this._kfProp);
        const span = this._automationSpan(cue);
        const t = Math.round(clamp(this.audio.getTime() - cue.time, 0, span) * 100) / 100;
        const value = automationValueAt(keys, t, this._automationBase(cue, this._kfProp, spec), spec.kind);
        const existing = keys.findIndex((key) => Math.abs(key.t - t) < 0.02);
        if (existing >= 0) keys[existing].v = value;
        else keys.push({ t, v: value });
        keys.sort((a, b) => a.t - b.t);
        this._kfSelectedKey = keys.findIndex((key) => Math.abs(key.t - t) < 0.02);
        this._renderKeyframeEditor();
        this._renderTimeline();
        this._persist();
      },

    _deleteAutomationKey() {
        const keys = this._ensureAutomation();
        if (!keys || !keys.length) return;
        this._pushAnimationHistory();
        keys.splice(clamp(Number(this._kfSelectedKey) || 0, 0, keys.length - 1), 1);
        this._kfSelectedKey = Math.max(0, Math.min(this._kfSelectedKey, keys.length - 1));
        this._renderKeyframeEditor();
        this._renderTimeline();
        this._persist();
      },

    _onAutomationListChange(e) {
        const row = e.target.closest('[data-kf-row]');
        if (!row) return;
        const keys = this._ensureAutomation();
        if (!keys) return;
        const cue = this._automationCue();
        const spec = this._automationSpec(cue, this._kfProp);
        const index = clamp(Number(row.dataset.kfRow), 0, keys.length - 1);
        const field = e.target.dataset.kfField;
        this._pushAnimationHistory();
        if (field === 'time') keys[index].t = clamp(Number(e.target.value) || 0, 0, this._automationSpan(cue));
        if (field === 'value') keys[index].v = spec.kind === 'color' ? normalizeHexInput(e.target.dataset.color8 || e.target.value, '#FF4F8B') : (Number(e.target.value) || 0);
        keys.sort((a, b) => a.t - b.t);
        this._kfSelectedKey = Math.min(index, keys.length - 1);
        this._renderKeyframeEditor();
        this._renderTimeline();
        this._persist();
      },

    _pickInfoCover() {
        if (this._isNative && window.chrome?.webview) {
          try { window.chrome.webview.postMessage({ action: 'choose-image', kind: 'cover' }); return; } catch { /* 回退 */ }
        }
        this.dom.infoCoverFile?.click();
      },

    _applyIncomingCoverImage(dataUrl, name = 'cover.jpg') {
        fetch(dataUrl).then((r) => r.blob()).then((blob) => {
          const file = new File([blob], name || 'cover.jpg', { type: blob.type || 'image/jpeg' });
          this._loadInfoCover(file);
        }).catch(() => {});
      },

    _loadInfoCover(file) {
        if (!file || !file.type.startsWith('image/')) return;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          try {
            const max = 640;
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(2, Math.round(img.width * scale));
            canvas.height = Math.max(2, Math.round(img.height * scale));
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            this.state.info.cover = canvas.toDataURL('image/jpeg', 0.86);
            this._syncInfoPanel();
            this._persist();
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = () => URL.revokeObjectURL(url);
        img.src = url;
      },

    _syncInfoPanel() {
        const info = this.state.info;
        this.dom.infoTitle.value = info.title || '';
        this.dom.infoArtist.value = info.artist || '';
        this.dom.infoComposer.value = info.composer || '';
        this.dom.infoAlbum.value = info.album || '';
        this.dom.infoGenre.value = info.genre || '';
        this.dom.infoBpm.value = info.bpm || '';
        this.audio?.setManualBpm(info.bpm);
        this.dom.infoTrackNo.value = info.trackNo || '';
        if (this.dom.infoTimeSig) this.dom.infoTimeSig.value = info.timeSignature || '';
        if (this.dom.infoKey) this.dom.infoKey.value = info.key || '';
        this._applyTimeSignature();
        this.dom.infoOverlay.checked = !!info.show;
        if (info.cover) {
          this.dom.infoCoverPreview.innerHTML = `<img alt="cover" src="${info.cover}">`;
        } else {
          this.dom.infoCoverPreview.innerHTML = '<span>COVER</span>';
        }
      },

  };
}
