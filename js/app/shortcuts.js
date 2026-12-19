// Copyright (C) 2026 Tatsukini
// js/app/shortcuts.js — 快捷键：全局按键、动作分发、键位录制与映射表
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, shortcutsMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function shortcutsMixin(ctx) {
  const { clamp, $, $$, SHORTCUT_ACTIONS, DEFAULT_KEYBINDS, FIXED_SHORTCUTS, MODIFIER_CODES, bindingLabel, eventToBinding } = ctx;
  return {
    _switchSettingsTab(name) {
        this._settingsTab = name || 'appearance';
        $$('#settingsModal [data-settings-tab]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.settingsTab === this._settingsTab);
        });
        $$('#settingsModal [data-settings-panel]').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.settingsPanel !== this._settingsTab);
        });
        if (this._settingsTab === 'background') this._refreshBgPreview(true);
        if (this._settingsTab === 'plugins') this._renderPluginManager();
        if (this._settingsTab === 'engine') {
          this._applyHardwareAuto({ persist: false });
          this._startHardwareMonitor();
        } else {
          this._stopHardwareMonitor();
        }
      },

    _bindSettingsKeybindLabels() {
        const update = () => {
          const snapKbd = this.dom.snapBtn.querySelector('kbd');
          const editKbd = this.dom.editBtn.querySelector('kbd');
          if (snapKbd) snapKbd.textContent = bindingLabel(this.keybinds.snap);
          if (editKbd) editKbd.textContent = bindingLabel(this.keybinds.edit_mode);
          $$('#moduleMenu [data-menu-key]').forEach((el) => {
            const action = SHORTCUT_ACTIONS.find((a) => a.id === el.dataset.menuKey);
            if (action) el.textContent = bindingLabel(this.keybinds[action.id]).toUpperCase();
          });
        };
        this._refreshKeybindLabels = update;
        update();
      },

    _bindWindowDrag() {
        for (const head of $$('[data-window-drag]')) {
          const card = head.closest('.window-card');
          if (!card) continue;
          let drag = null;
          head.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button') || e.button !== 0) return;
            const current = card.style.translate ? card.style.translate.match(/-?[\d.]+/g)?.map(Number) || [0, 0] : [0, 0];
            drag = { x: e.clientX, y: e.clientY, baseX: current[0] || 0, baseY: current[1] || 0 };
            head.setPointerCapture?.(e.pointerId);
            e.preventDefault();
          });
          head.addEventListener('pointermove', (e) => {
            if (!drag) return;
            const scale = (this.state.settings.uiScale || 100) / 100;
            const dx = (e.clientX - drag.x) / scale;
            const dy = (e.clientY - drag.y) / scale;
            card.style.translate = `${drag.baseX + dx}px ${drag.baseY + dy}px`;
          });
          const end = (e) => {
            if (!drag) return;
            drag = null;
            try { head.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
          };
          head.addEventListener('pointerup', end);
          head.addEventListener('pointercancel', end);
        }
      },

    _setupKeyboard() {
        window.addEventListener('keydown', (e) => this._handleGlobalKeydown(e));
        window.addEventListener('keyup', (e) => {
          if (this._seekHold && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this._stopSeekHold();
        });
        window.addEventListener('blur', () => this._stopSeekHold());
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) this._stopSeekHold();
        });
      },

    _startSeekHold(direction) {
        this._stopSeekHold();
        this._seekHold = {
          direction,
          timer: setInterval(() => this._seekBy(direction), 200),
        };
      },

    _stopSeekHold() {
        if (this._seekHold?.timer) clearInterval(this._seekHold.timer);
        this._seekHold = null;
      },

    _seekBy(step) {
        if (this.state.exporting || !this.audio.hasAudio) return;
        const duration = this.audio.duration || 0;
        if (duration <= 0) return;
        const target = clamp(this.audio.currentTime + step, 0, duration);
        this.audio.seek(target);
        this._updateTransport(target);
      },

    _isTypingTarget(target) {
        const tag = (target?.tagName || '').toLowerCase();
        return tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      },

    _handleGlobalKeydown(e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (this.dom.alphaNotice && !this.dom.alphaNotice.classList.contains('hidden')) return;
        if (e.key === 'Escape' && !this.dom.panelMenu.classList.contains('hidden')) {
          this._closePanelMenu();
          e.preventDefault();
          return;
        }
        if (this._moduleMenuId && e.key === 'Escape') {
          this._closeModuleMenu();
          e.preventDefault();
          return;
        }
        if (e.key === 'Escape' && !this._keyCapture) {
          if (this._activeModal === 'export' && this.state.exporting) return;
          if (this._activeModal) {
            this._closeModal(this._activeModal);
            e.preventDefault();
            return;
          }
          if (document.body.classList.contains('focus-mode')) {
            this._toggleFocus();
            return;
          }
          this.visualizer.select(null);
          return;
        }
        if (this._keyCapture || this.state.exporting) return;
        if (this._isTypingTarget(e.target)) return;
        if (this._activeModal) return;
        let binding = eventToBinding(e);
        if (!binding) return;
        let action = SHORTCUT_ACTIONS.find((a) => this.keybinds[a.id] === binding);
        let fastNudge = false;
        if (!action && e.shiftKey) {
          const base = eventToBinding(e, true);
          const baseAction = SHORTCUT_ACTIONS.find((a) => this.keybinds[a.id] === base);
          if (baseAction && baseAction.id.startsWith('nudge_')) {
            action = baseAction;
            fastNudge = true;
          }
        }
        if (!action && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyY') {
          action = { id: 'anim_redo' };
        }
        // Ctrl + + / Ctrl + _ 在带上 Shift 后是同一个物理键，按缩放处理。
        if (!action && e.ctrlKey && !e.altKey && !e.metaKey && e.shiftKey) {
          if (e.code === 'Equal') action = { id: 'ui_scale_up' };
          else if (e.code === 'Minus') action = { id: 'ui_scale_down' };
        }
        if (!action) return;
        if (e.repeat && !action.id.startsWith('nudge_')) return;
        e.preventDefault();
        e.stopPropagation();
        this._runShortcut(action.id, { shiftKey: e.shiftKey, fastNudge });
      },

    _runShortcut(id, { shiftKey = false, fastNudge = false } = {}) {
        const editing = this.state.settings.editing;
        const selected = this._selected();
        switch (id) {
          case 'play_pause': this._togglePlay(); break;
          case 'stop':
            if (this.state.exporting) return;
            this.audio.stop();
            this.dom.seek.value = 0;
            this._updateTransport(this.audio.currentTime);
            break;
          case 'loop': this._toggleLoop(); break;
          case 'seek_back':
          case 'seek_forward': {
            if (this.state.exporting) return;
            const direction = id === 'seek_back' ? -1 : 1;
            this._seekBy(direction);
            this._startSeekHold(direction);
            break;
          }
          case 'open_export': this._openExport(); break;
          case 'save_archive': this._saveArchive(); break;
          case 'snap': this._setSnap(!this.state.settings.snap); break;
          case 'timeline_align': this._setTimelineAlign(!this._timelineAlign); break;
          case 'anim_undo': this._undoAnimation(); break;
          case 'anim_redo': this._redoAnimation(); break;
          case 'edit_mode': this._setEditing(!this.state.settings.editing); break;
          case 'delete_module': {
            const cue = this._selectedTimelineCue();
            const mod = this._selected();
            const cueFirst = cue && (this._lastSelectionKind === 'cue' || !mod);
            if (cueFirst) this._deleteSelectedTimelineCue();
            else if (mod) this._deleteSelected();
            else if (cue) this._deleteSelectedTimelineCue();
            break;
          }
          case 'duplicate_module':
            if (editing && selected) this._duplicateSelected();
            break;
          case 'center_h':
            if (editing && selected) this._centerSelected('h');
            break;
          case 'center_v':
            if (editing && selected) this._centerSelected('v');
            break;
          case 'nudge_left':
          case 'nudge_right':
          case 'nudge_left_fine':
          case 'nudge_right_fine':
          case 'nudge_up':
          case 'nudge_down': {
            if (!editing || !selected) return;
            const fine = id.endsWith('_fine');
            const step = fine ? 1 : (shiftKey || fastNudge ? 10 : 1);
            const left = id === 'nudge_left' || id === 'nudge_left_fine';
            const right = id === 'nudge_right' || id === 'nudge_right_fine';
            const dx = left ? -step : right ? step : 0;
            const dy = id === 'nudge_up' ? -step : id === 'nudge_down' ? step : 0;
            this.visualizer.nudgeSelected(dx, dy);
            this._persist();
            break;
          }
          case 'focus': this._toggleFocus(); break;
          case 'open_settings': this._openSettings(); break;
          case 'ui_scale_up': this._setUiScale((this.state.settings.uiScale || 100) + 5, { silent: true }); break;
          case 'ui_scale_down': this._setUiScale((this.state.settings.uiScale || 100) - 5, { silent: true }); break;
          case 'ui_scale_reset': this._setUiScale(100, { silent: true }); break;
          case 'open_shortcuts': this._openShortcuts(); break;
          case 'open_help': this._openModal('help'); break;
          case 'toggle_timeline': this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false)); break;
          case 'toggle_keyframes': this._showKeyframeRack(); break;
          case 'add_action': this._openActionBuilder('effect'); break;
          case 'open_stage_window': this._openStageWindow(); break;
          case 'reset_panels': this._resetPanels(); break;
      case 'seek_back_5':
      case 'seek_forward_5': {
        if (this.state.exporting) return;
        this._seekBy(id === 'seek_forward_5' ? 5 : -5);
        break;
      }
      case 'volume_down':
      case 'volume_up': {
        const value = clamp((Number(this.state.settings.volume) || 0) + (id === 'volume_up' ? 5 : -5), 0, 100);
        this.state.settings.volume = value;
        this.audio.setVolume(value / 100);
        if (this.dom.volume) this.dom.volume.value = String(value);
        this._toast(`音量 · ${value}%`, '', 1600);
        this._persist();
        break;
      }
      case 'mute_toggle': {
        const current = Number(this.state.settings.volume) || 0;
        if (current > 0) { this._muteVolume = current; this.state.settings.volume = 0; }
        else { this.state.settings.volume = clamp(Number(this._muteVolume) || 50, 5, 100); }
        this.audio.setVolume(this.state.settings.volume / 100);
        if (this.dom.volume) this.dom.volume.value = String(this.state.settings.volume);
        this._toast(this.state.settings.volume > 0 ? `音量 · ${this.state.settings.volume}%` : '已静音', '', 1600);
        this._persist();
        break;
      }
      case 'import_audio': this._openFilePicker(this.dom.audioFile, 'audio'); break;
      case 'import_midi': this._openFilePicker(this.dom.midiFile, 'midi', { multiple: true }); break;
      case 'save_archive_as': this._saveArchive({ as: true }); break;
      case 'fit_stage': this.visualizer._resize(); this._toast('画布已适配窗口'); break;
      case 'layer_forward':
      case 'layer_backward':
        if (editing && selected) this._layerSelected(id === 'layer_forward' ? 1 : -1);
        break;
      case 'timeline_zoom_in':
      case 'timeline_zoom_out': {
        const delta = id === 'timeline_zoom_in' ? 0.25 : -0.25;
        this._timelineZoom = clamp((this._timelineZoom || 1) + delta, 0.5, 4);
        this._renderTimeline();
        break;
      }
      default: break;
    }
      },

    _bindShortcutUI() {
        const d = this.dom;
        d.shortcutSearch.addEventListener('input', () => this._renderShortcutList());
        d.shortcutList.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-shortcut-action]');
          if (!btn) return;
          this._beginKeyCapture(btn.dataset.shortcutAction);
        });
        d.resetShortcutsBtn.addEventListener('click', () => this._resetKeybinds());
        d.shortcutsModal.addEventListener('mousedown', (e) => {
          if (!this._keyCapture) return;
          if (!e.target.closest('.shortcut-key-btn')) {
            this._cancelKeyCapture();
          }
        });
      },

    _openShortcuts() {
        this._openModal('shortcuts');
        this._renderShortcutList();
        setTimeout(() => this.dom.shortcutSearch.focus(), 80);
      },

    _renderShortcutList() {
        if (!this.dom.shortcutList) return;
        const query = (this.dom.shortcutSearch.value || '').trim().toLowerCase();
        const rows = SHORTCUT_ACTIONS.filter((action) => {
          if (!query) return true;
          return `${action.label} ${action.code} ${action.group} ${bindingLabel(this.keybinds[action.id])}`.toLowerCase().includes(query);
        });
        if (this.dom.shortcutCount) this.dom.shortcutCount.textContent = `${rows.length} / ${SHORTCUT_ACTIONS.length}`;
        if (!rows.length) {
          this.dom.shortcutList.innerHTML = '<div class="shortcut-empty">没有匹配的功能</div>';
          return;
        }
        const fixed = query
          ? FIXED_SHORTCUTS.filter((item) => `${item.keys} ${item.label}`.toLowerCase().includes(query))
          : FIXED_SHORTCUTS;
        const fixedHtml = fixed.length ? `<div class="shortcut-fixed-head">固定快捷键 · 不可重绑定</div>
          ${fixed.map((item) => `<div class="shortcut-row shortcut-row-fixed">
            <div class="shortcut-row-main"><strong>${item.label}</strong><span>FIXED</span></div>
            <span class="shortcut-key-static">${item.keys}</span>
          </div>`).join('')}` : '';
        this.dom.shortcutList.innerHTML = rows.map((action) => {
          const listening = this._keyCapture === action.id;
          return `
            <div class="shortcut-row">
              <div class="shortcut-row-main"><strong>${action.label}</strong><span>${action.group.toUpperCase()} / ${action.code}</span></div>
              <button class="shortcut-key-btn ${listening ? 'listening' : ''}" data-shortcut-action="${action.id}">
                ${listening ? '按下新键位…' : bindingLabel(this.keybinds[action.id])}
              </button>
            </div>`;
        }).join('') + fixedHtml;
      },

    _beginKeyCapture(actionId) {
        if (this._keyCapture) document.removeEventListener('keydown', this._captureKeyHandler, true);
        this._keyCapture = actionId;
        this._renderShortcutList();
        document.addEventListener('keydown', this._captureKeyHandler, true);
        setTimeout(() => this.dom.shortcutList.querySelector(`[data-shortcut-action="${actionId}"]`)?.focus(), 20);
      },

    _cancelKeyCapture() {
        if (!this._keyCapture) return;
        this._keyCapture = null;
        document.removeEventListener('keydown', this._captureKeyHandler, true);
        this._renderShortcutList();
      },

    _handleCaptureKey(e) {
        const actionId = this._keyCapture;
        if (!actionId) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape' || e.code === 'Tab') {
          this._toast('Tab 和 Esc 不能绑定为快捷键', 'error');
          this._cancelKeyCapture();
          return;
        }
        if (MODIFIER_CODES.has(e.code)) return;
        const binding = eventToBinding(e);
        if (!binding) return;
        const conflict = SHORTCUT_ACTIONS.find((action) => action.id !== actionId && this.keybinds[action.id] === binding);
        if (conflict) {
          this._toast(`该键位已用于「${conflict.label}」`, 'error');
          return;
        }
        this.keybinds[actionId] = binding;
        this._keyCapture = null;
        document.removeEventListener('keydown', this._captureKeyHandler, true);
        this._renderShortcutList();
        this._refreshKeybindLabels?.();
        this._persist();
        const action = SHORTCUT_ACTIONS.find((a) => a.id === actionId);
        this._toast(`「${action?.label || actionId}」已映射为 ${bindingLabel(binding)}`, 'success');
      },

    _resetKeybinds() {
        this.keybinds = { ...DEFAULT_KEYBINDS };
        this._cancelKeyCapture();
        this._renderShortcutList();
        this._refreshKeybindLabels?.();
        this._persist();
        this._toast('快捷键已恢复默认');
      },

  };
}
