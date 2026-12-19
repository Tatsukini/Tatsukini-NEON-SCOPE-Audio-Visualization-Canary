// Copyright (C) 2026 Tatsukini
// js/app/panels.js — 面板 / 子面板：浮动、拖拽、显隐、布局记忆
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, panelsMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function panelsMixin(ctx) {
  const { clamp, $, $$ } = ctx;
  return {
    _panelElements() {
        return {
          left: $('.left-sidebar'),
          stage: $('.stage-column'),
          right: $('.right-sidebar'),
        };
      },

    _initPanels() {
        this._panels = this._panelElements();
        this._panelLabels = {
          left: { title: '模块与素材', sub: 'WORKSPACE' },
          stage: { title: '舞台监视器', sub: 'PROGRAM' },
          right: { title: '属性检查器', sub: 'INSPECTOR' },
        };
        this._panelResize = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const id = entry.target.dataset.panelId;
            if (!id || !this.panelState[id]?.floating) continue;
            this.panelState[id].w = Math.round(entry.target.offsetWidth);
            this.panelState[id].h = Math.round(entry.target.offsetHeight);
          }
          this._savePanelState();
        });
        for (const [id, el] of Object.entries(this._panels)) {
          if (!el) continue;
          el.dataset.panelId = id;
          if (!el.querySelector('.panel-resizer')) {
            const grip = document.createElement('div');
            grip.className = 'panel-resizer';
            grip.dataset.resizePanel = id;
            grip.title = '拖动调整面板大小';
            el.appendChild(grip);
          }
          this._panelResize.observe(el);
        }
        this._bindResizeHandles();
        this._applyPanelState();
      },

    _panelViewport() {
        const scale = (this.state.settings.uiScale || 100) / 100;
        return { w: window.innerWidth / scale, h: window.innerHeight / scale, scale };
      },

    _panelDefaults(id) {
        const vp = this._panelViewport();
        const height = Math.max(360, Math.min(690, vp.h - 104));
        if (id === 'left') return { x: 18, y: 82, w: Math.min(312, vp.w - 40), h: height };
        if (id === 'right') return { x: Math.max(18, vp.w - Math.min(320, vp.w - 40) - 18), y: 82, w: Math.min(320, vp.w - 40), h: height };
        return {
          x: Math.round(Math.max(16, Math.min(110, vp.w * 0.08))),
          y: 76,
          w: Math.min(980, Math.max(460, vp.w - 140)),
          h: Math.min(720, Math.max(360, vp.h - 116)),
        };
      },

    _applyPanelState() {
        if (!this._panels) return;
        const vp = this._panelViewport();
        const workspace = $('.workspace');
        for (const [id, el] of Object.entries(this._panels)) {
          if (!el) continue;
          const ps = this.panelState[id];
          el.classList.toggle('panel-hidden', ps.hidden);
          const floating = !!(ps.floating && !ps.hidden);
          el.classList.toggle('panel-floating', floating);
          if (floating) {
            const defaults = this._panelDefaults(id);
            if (!Number.isFinite(ps.w)) ps.w = defaults.w;
            if (!Number.isFinite(ps.h)) ps.h = defaults.h;
            if (!Number.isFinite(ps.x)) ps.x = defaults.x;
            if (!Number.isFinite(ps.y)) ps.y = defaults.y;
            const w = clamp(ps.w, id === 'stage' ? 460 : 250, vp.w - 16);
            const h = clamp(ps.h, id === 'stage' ? 300 : 220, vp.h - 16);
            ps.w = Math.round(w); ps.h = Math.round(h);
            ps.x = Math.round(clamp(ps.x, 4, vp.w - w - 4));
            ps.y = Math.round(clamp(ps.y, 4, vp.h - h - 4));
            el.style.left = `${ps.x}px`;
            el.style.top = `${ps.y}px`;
            el.style.width = `${ps.w}px`;
            el.style.height = `${ps.h}px`;
            el.style.zIndex = String(ps.z || 65);
          } else {
            el.style.left = '';
            el.style.top = '';
            el.style.width = '';
            el.style.height = '';
            el.style.zIndex = '';
          }
          for (const btn of $$(`[data-panel-float="${id}"]`)) {
            btn.title = id === 'stage' ? '在桌面新建独立舞台窗口' : (floating ? '停靠面板' : '浮动面板');
            const use = btn.querySelector('use');
            if (use) use.setAttribute('href', floating ? '#i-dock' : '#i-window');
          }
        }
        if (workspace) {
          workspace.classList.toggle('panel-left-hidden', this.panelState.left.hidden || this.panelState.left.floating);
          workspace.classList.toggle('panel-right-hidden', this.panelState.right.hidden || this.panelState.right.floating);
        }
        const stageDetached = this.panelState.stage.hidden || this.panelState.stage.floating;
        this.dom.stageDockPlaceholder?.classList.toggle('hidden', !stageDetached);
        if (stageDetached) {
          const strong = this.dom.stageDockPlaceholder?.querySelector('strong');
          const p = this.dom.stageDockPlaceholder?.querySelector('p');
          if (strong) strong.textContent = this.panelState.stage.hidden ? '舞台已关闭' : '舞台正在浮动';
          if (p) p.textContent = this.panelState.stage.hidden ? '舞台已从主工作区关闭，可从面板菜单恢复。' : '舞台正在独立浮动窗口中显示，可拖拽标题栏移动。';
        }
        this._renderPanelMenu();
        this._savePanelState();
        setTimeout(() => this.visualizer?._resize(), 60);
      },

    _bindPanels() {
        document.addEventListener('click', (e) => {
          const floatBtn = e.target.closest('[data-panel-float]');
          if (floatBtn) {
            if (floatBtn.dataset.panelFloat === 'stage') this._openStageWindow();
            else this._togglePanelFloat(floatBtn.dataset.panelFloat);
            return;
          }
          const closeBtn = e.target.closest('[data-panel-close]');
          if (closeBtn) {
            this._closePanel(closeBtn.dataset.panelClose);
            return;
          }
          const row = e.target.closest('[data-panel-toggle]');
          if (row) {
            this._togglePanelFromMenu(row.dataset.panelToggle);
          }
        });
        this.dom.panelMenuBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._togglePanelMenu();
        });
        document.addEventListener('pointerdown', (e) => {
          if (!this.dom.panelMenu.classList.contains('hidden') && !e.target.closest('#panelMenu') && !e.target.closest('#panelMenuBtn')) {
            this._closePanelMenu();
          }
        }, true);
        this.dom.resetPanelsBtn.addEventListener('click', () => {
          this._resetPanels();
        });
        this.dom.panelMenuSettingsBtn.addEventListener('click', () => {
          this._closePanelMenu();
          this._openSettings();
        });
        this.dom.restoreStageBtn?.addEventListener('click', () => {
          this.panelState.stage.hidden = false;
          this.panelState.stage.floating = false;
          this._applyPanelState();
        });
        this._bindPanelDrag();
      },

    _bindPanelDrag() {
        for (const handle of $$('[data-panel-drag]')) {
          const id = handle.dataset.panelDrag;
          handle.addEventListener('pointerdown', (e) => {
            if (!this.panelState[id]?.floating || e.button !== 0) return;
            if (e.target.closest('button, input, select')) return;
            const el = this._panels[id];
            if (!el) return;
            const ps = this.panelState[id];
            ps.z = ++this._panelZ;
            el.style.zIndex = String(ps.z);
            const start = { x: e.clientX, y: e.clientY, left: ps.x, top: ps.y };
            const move = (ev) => {
              const vp = this._panelViewport();
              const dx = (ev.clientX - start.x) / vp.scale;
              const dy = (ev.clientY - start.y) / vp.scale;
              ps.x = Math.round(clamp(start.left + dx, 4, vp.w - el.offsetWidth - 4));
              ps.y = Math.round(clamp(start.top + dy, 4, vp.h - el.offsetHeight - 4));
              el.style.left = `${ps.x}px`;
              el.style.top = `${ps.y}px`;
            };
            const up = () => {
              document.removeEventListener('pointermove', move);
              document.removeEventListener('pointerup', up);
              this._savePanelState();
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', up);
            e.preventDefault();
          });
        }
      },

    _togglePanelFloat(id) {
        const ps = this.panelState[id];
        if (!ps) return;
        if (ps.hidden) ps.hidden = false;
        ps.floating = !ps.floating;
        if (ps.floating) {
          const d = this._panelDefaults(id);
          if (!Number.isFinite(ps.x)) ps.x = d.x;
          if (!Number.isFinite(ps.y)) ps.y = d.y;
          if (!Number.isFinite(ps.w)) ps.w = d.w;
          if (!Number.isFinite(ps.h)) ps.h = d.h;
          ps.z = ++this._panelZ;
        }
        this._applyPanelState();
        this._toast(ps.floating ? `${this._panelLabels[id].title} 已浮动` : `${this._panelLabels[id].title} 已停靠`);
      },

    _closePanel(id) {
        const ps = this.panelState[id];
        if (!ps) return;
        ps.hidden = true;
        ps.floating = false;
        this._applyPanelState();
        this._toast(`${this._panelLabels[id].title} 已关闭 · 从顶部面板按钮恢复`);
      },

    _togglePanelFromMenu(id) {
        const ps = this.panelState[id];
        if (!ps) return;
        if (ps.hidden) {
          ps.hidden = false;
          ps.floating = false;
          this._applyPanelState();
        } else if (ps.floating) {
          ps.floating = false;
          this._applyPanelState();
        } else {
          this._closePanel(id);
        }
        this._closePanelMenu();
      },

    _togglePanelMenu() {
        if (this.dom.panelMenu.classList.contains('hidden')) this._openPanelMenu();
        else this._closePanelMenu();
      },

    _openPanelMenu() {
        this._renderPanelMenu();
        const btn = this.dom.panelMenuBtn;
        const r = btn.getBoundingClientRect();
        const vp = this._panelViewport();
        const menu = this.dom.panelMenu;
        menu.classList.remove('hidden');
        requestAnimationFrame(() => {
          const width = menu.offsetWidth || 244;
          menu.style.left = `${clamp(r.right / vp.scale - width, 8, vp.w - width - 8)}px`;
          menu.style.top = `${(r.bottom + 6) / vp.scale}px`;
        });
      },

    _closePanelMenu() {
        this.dom.panelMenu.classList.add('hidden');
      },

    _renderPanelMenu() {
        if (!this.dom.panelMenuList) return;
        const rows = ['left', 'stage', 'right'].map((id) => {
          const ps = this.panelState[id];
          const status = ps.hidden ? '已关闭' : ps.floating ? '浮动' : '停靠';
          const off = ps.hidden || ps.floating;
          return `<button class="panel-menu-row ${off ? 'is-off' : ''}" data-panel-toggle="${id}">
            <svg class="icon"><use href="#i-window"/></svg><span>${this._panelLabels[id].title}</span><em>${status}</em>
          </button>`;
        }).join('');
        this.dom.panelMenuList.innerHTML = rows;
        this._renderSubpanelMenu();
      },

    _resetPanels() {
        this.panelState = {
          left: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
          stage: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
          right: { hidden: false, floating: false, x: null, y: null, w: null, h: null },
        };
        this._applyPanelState();
        this._resetSubpanels();
        this._closePanelMenu();
        this._toast('面板布局已恢复默认');
      },

    _savePanelState() {
        if (this.state.settings.autoSave) this._saveDebounced();
      },

    _initSubpanels() {
        const specs = [];
        const reserve = new Set(['source', 'library', 'info', 'animation', 'keyframes', 'midiBus', 'drumBoard', 'geometry', 'style', 'options', 'layer', 'about', 'output', 'tips']);
        const add = (id, el, title) => {
          if (!el || !reserve.has(id)) return;
          specs.push({ id, el, title: title || el.querySelector('.section-head > span')?.textContent || id });
        };
        const leftSections = $$('#panelModules > .panel-section');
        add('source', leftSections[0], '信号源');
        add('library', leftSections[1], '模块库');
        add('info', leftSections[2], '信息编辑');
        add('animation', leftSections[3], '动画设计');
        add('keyframes', leftSections[4], '关键帧管理总线');
        add('midiBus', leftSections[5], 'MIDI 模块总线');
        add('drumBoard', leftSections[6], '鼓组步进');
        const propSections = $$('#inspectorModule > .inspector-section');
        add('geometry', propSections[0], '位置与尺寸');
        add('style', propSections[1], '模块外观');
        add('options', propSections[2], '模块专属');
        add('layer', propSections[3], '图层');
        add('about', propSections[4], '模块信息');
        add('output', $('.canvas-inspector'), '画布与输出');
        add('tips', $$('.right-sidebar .inspector-section').at(-1), '快速提示');
    
        this._subpanelSpecs = specs;
        this._subpanels = {};
        for (const [index, spec] of specs.entries()) {
          const st = this.subpanelState[spec.id] || {
            hidden: spec.id === 'info' || spec.id === 'animation' || spec.id === 'keyframes' || spec.id === 'midiBus' || spec.id === 'drumBoard',
            floating: false, x: null, y: null, w: null, h: null,
          };
          if (st.hidden && st.floating) st.floating = false;
          this.subpanelState[spec.id] = st;
          const head = spec.el.querySelector('.section-head');
          if (head && !head.querySelector('.subpanel-tools')) {
            const tools = document.createElement('div');
            tools.className = 'panel-tools subpanel-tools';
            tools.innerHTML = `<button data-subpanel-float="${spec.id}" title="浮动此板块"><svg class="icon"><use href="#i-window"/></svg></button><button data-subpanel-close="${spec.id}" title="关闭此板块"><svg class="icon"><use href="#i-close"/></svg></button>`;
            head.appendChild(tools);
            head.dataset.subpanelDrag = spec.id;
          }
          let grip = spec.el.querySelector('.subpanel-resizer');
          if (!grip) {
            grip = document.createElement('div');
            grip.className = 'subpanel-resizer';
            grip.dataset.resizeSubpanel = spec.id;
            grip.title = '拖动调整板块大小';
            spec.el.appendChild(grip);
          }
          this._subpanels[spec.id] = {
            spec, el: spec.el, head, index, grip,
            parent: spec.el.parentNode,
            placeholder: null,
            z: 80,
          };
          if (head) this._bindSubpanelDrag(spec.id, head);
          this._subpanelResize = this._subpanelResize || new ResizeObserver((entries) => {
            for (const entry of entries) {
              const id = entry.target.dataset.subpanelId;
              if (!id || !this.subpanelState[id]?.floating) continue;
              this.subpanelState[id].w = Math.round(entry.target.offsetWidth);
              this.subpanelState[id].h = Math.round(entry.target.offsetHeight);
            }
            this._savePanelState();
          });
          this._subpanelResize.observe(spec.el);
        }
        this._bindSubpanelEvents();
        this._applySubpanelState();
        this._renderMidiBus();
        if (this._ensureDrumBoard()) this._sampleDrumPattern(null, { quiet: true });
        this._renderDrumBoard();
      },

    _subpanelDefaults(index, el = null) {
        const vp = this._panelViewport();
        if (el?.id === 'midiBusPanel') {
          const mw = Math.round(clamp(vp.w * 0.32, 380, 460));
          const mh = Math.round(clamp(vp.h * 0.58, 360, 540));
          return {
            x: Math.round(clamp(vp.w - mw - 36, 8, vp.w - mw - 8)),
            y: Math.round(clamp(vp.h - mh - 72, 8, vp.h - mh - 8)),
            w: mw,
            h: mh,
          };
        }
        if (el?.id === 'drumBoardPanel') {
          const dw = Math.round(clamp(vp.w * 0.3, 360, 440));
          const dh = Math.round(clamp(vp.h * 0.42, 280, 420));
          return {
            x: Math.round(clamp(vp.w - dw - 36, 8, vp.w - dw - 8)),
            y: Math.round(clamp(vp.h - dh - 72, 8, vp.h - dh - 8)),
            w: dw,
            h: dh,
          };
        }
        if (el?.id === 'keyframePanel') {
          const kw = Math.round(clamp(vp.w * 0.30, 340, 430));
          const kh = Math.round(clamp(vp.h * 0.38, 260, 370));
          return {
            x: Math.round(clamp(vp.w - kw - 36, 8, vp.w - kw - 8)),
            y: Math.round(clamp(vp.h - kh - 72, 8, vp.h - kh - 8)),
            w: kw,
            h: kh,
          };
        }
        const w = Math.min(330, Math.max(270, vp.w * 0.24));
        const measured = el ? el.scrollHeight + 18 : 280;
        const h = clamp(measured, 180, Math.min(570, vp.h - 26));
        const col = index % 3;
        const row = Math.floor(index / 3);
        const stepX = Math.min(360, Math.max(275, vp.w * 0.245));
        const stepY = Math.min(285, Math.max(205, vp.h * 0.29));
        return {
          x: Math.round(clamp(44 + col * stepX, 8, vp.w - w - 8)),
          y: Math.round(clamp(80 + row * stepY, 8, vp.h - h - 8)),
          w: Math.round(w),
          h: Math.round(h),
        };
      },

    _applySubpanelState() {
        if (!this._subpanelSpecs) return;
        const layer = this.dom.subpanelLayer;
        if (!layer) return;
        const vp = this._panelViewport();
        for (const spec of this._subpanelSpecs) {
          const rec = this._subpanels[spec.id];
          const st = this.subpanelState[spec.id];
          if (!rec || !st) continue;
          const floating = !!(st.floating && !st.hidden);
          rec.el.dataset.subpanelId = spec.id;
          if (st.hidden && st.floating) st.floating = false;
          rec.el.classList.toggle('subpanel-hidden', !!st.hidden);
          if (floating) {
            if (rec.el.parentNode !== layer) {
              if (!rec.placeholder) {
                const marker = document.createElement('span');
                marker.className = 'subpanel-placeholder';
                marker.hidden = true;
                rec.parent.insertBefore(marker, rec.el);
                rec.placeholder = marker;
              }
              layer.appendChild(rec.el);
            }
            rec.el.classList.add('subpanel-floating');
            const defaults = this._subpanelDefaults(rec.index, rec.el);
            if (!Number.isFinite(st.w)) st.w = defaults.w;
            if (!Number.isFinite(st.h)) st.h = defaults.h;
            if (!Number.isFinite(st.x)) st.x = defaults.x;
            if (!Number.isFinite(st.y)) st.y = defaults.y;
            const w = clamp(st.w, 240, vp.w - 16);
            const h = clamp(st.h, 160, vp.h - 16);
            st.w = Math.round(w); st.h = Math.round(h);
            st.x = Math.round(clamp(st.x, 4, vp.w - w - 4));
            st.y = Math.round(clamp(st.y, 4, vp.h - h - 4));
            rec.el.style.left = `${st.x}px`;
            rec.el.style.top = `${st.y}px`;
            rec.el.style.width = `${st.w}px`;
            rec.el.style.height = `${st.h}px`;
            rec.el.style.zIndex = String(rec.z || 80);
            if (rec.grip && rec.grip.parentNode !== layer) layer.appendChild(rec.grip);
            rec.grip?.classList.add('subpanel-resizer-overlay');
            if (rec.grip) rec.grip.style.display = 'block';
          } else {
            rec.el.classList.remove('subpanel-floating');
            if (rec.placeholder) {
              if (rec.placeholder.parentNode) rec.placeholder.parentNode.insertBefore(rec.el, rec.placeholder);
              rec.placeholder.remove();
              rec.placeholder = null;
            } else if (rec.el.parentNode === layer) {
              rec.parent.appendChild(rec.el);
            }
            rec.el.style.left = '';
            rec.el.style.top = '';
            rec.el.style.width = '';
            rec.el.style.height = '';
            rec.el.style.zIndex = '';
            if (rec.grip && rec.grip.parentNode === layer) rec.el.appendChild(rec.grip);
            rec.grip?.classList.remove('subpanel-resizer-overlay');
            if (rec.grip) rec.grip.style.display = '';
          }
          for (const btn of $$(`[data-subpanel-float="${spec.id}"]`)) {
            btn.title = floating ? '停靠此板块' : '浮动此板块';
            const use = btn.querySelector('use');
            if (use) use.setAttribute('href', floating ? '#i-dock' : '#i-window');
          }
        }
        this._syncSubpanelResizers();
        this._renderSubpanelMenu();
        this._savePanelState();
      },

    _syncSubpanelResizers() {
        if (!this._subpanels) return;
        for (const rec of Object.values(this._subpanels)) {
          const el = rec?.el;
          if (!el?.classList.contains('subpanel-floating')) continue;
          const grip = rec.grip;
          const st = this.subpanelState[rec.spec.id];
          if (!grip || !st) continue;
          grip.style.left = `${Math.round(st.x + st.w - 17)}px`;
          grip.style.top = `${Math.round(st.y + st.h - 17)}px`;
          grip.style.display = 'block';
        }
      },

    _bindResizeHandles() {
        document.addEventListener('pointerdown', (e) => {
          const primary = e.target.closest('[data-resize-panel]');
          const card = e.target.closest('[data-resize-subpanel]');
          if (!primary && !card) return;
          const id = primary ? primary.dataset.resizePanel : card.dataset.resizeSubpanel;
          const el = primary ? this._panels[id] : this._subpanels[id]?.el;
          const st = primary ? this.panelState[id] : this.subpanelState[id];
          if (!el || !st) return;
          if (!el.classList.contains('panel-floating') && !el.classList.contains('subpanel-floating')) return;
          e.preventDefault();
          e.stopPropagation();
          const start = {
            x: e.clientX, y: e.clientY,
            w: el.offsetWidth, h: el.offsetHeight,
          };
          const minW = primary ? (id === 'stage' ? 460 : 250) : 240;
          const minH = primary ? (id === 'stage' ? 300 : 220) : 170;
          try { el.setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
          const move = (ev) => {
            const vp = this._panelViewport();
            const maxW = vp.w - (st.x ?? 0) - 4;
            const maxH = vp.h - (st.y ?? 0) - 4;
            const w = Math.round(clamp(start.w + (ev.clientX - start.x) / vp.scale, minW, maxW));
            const h = Math.round(clamp(start.h + (ev.clientY - start.y) / vp.scale, minH, maxH));
            st.w = w;
            st.h = h;
            el.style.width = `${w}px`;
            el.style.height = `${h}px`;
            if (!primary) this._syncSubpanelResizers();
          };
          const up = (ev) => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            try { el.releasePointerCapture?.(ev.pointerId); } catch { /* noop */ }
            if (primary) this._applyPanelState(); else this._applySubpanelState();
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
      },

    _bindSubpanelEvents() {
        document.addEventListener('click', (e) => {
          const floatBtn = e.target.closest('[data-subpanel-float]');
          if (floatBtn) {
            this._toggleSubpanelFloat(floatBtn.dataset.subpanelFloat);
            return;
          }
          const closeBtn = e.target.closest('[data-subpanel-close]');
          if (closeBtn) {
            this._closeSubpanel(closeBtn.dataset.subpanelClose);
            return;
          }
          const row = e.target.closest('[data-subpanel-toggle]');
          if (row) {
            this._toggleSubpanelFromMenu(row.dataset.subpanelToggle);
          }
        });
      },

    _bindSubpanelDrag(id, head) {
        head.addEventListener('pointerdown', (e) => {
          const st = this.subpanelState[id];
          if (!st?.floating || e.button !== 0) return;
          if (e.target.closest('button, input, select')) return;
          const rec = this._subpanels[id];
          const el = rec?.el;
          if (!el) return;
          rec.z = ++this._panelZ;
          el.style.zIndex = String(rec.z);
          const start = { x: e.clientX, y: e.clientY, left: st.x, top: st.y };
          const move = (ev) => {
            const vp = this._panelViewport();
            st.x = Math.round(clamp(start.left + (ev.clientX - start.x) / vp.scale, 4, vp.w - el.offsetWidth - 4));
            st.y = Math.round(clamp(start.top + (ev.clientY - start.y) / vp.scale, 4, vp.h - el.offsetHeight - 4));
            el.style.left = `${st.x}px`;
            el.style.top = `${st.y}px`;
            this._syncSubpanelResizers();
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            this._savePanelState();
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
          e.preventDefault();
        });
      },

    _toggleSubpanelFloat(id) {
        const st = this.subpanelState[id];
        if (!st) return;
        if (st.hidden) st.hidden = false;
        st.floating = !st.floating;
        if (st.floating) {
          const rec = this._subpanels[id];
          const defaults = this._subpanelDefaults(rec?.index || 0, rec?.el);
          if (!Number.isFinite(st.x)) st.x = defaults.x;
          if (!Number.isFinite(st.y)) st.y = defaults.y;
          if (!Number.isFinite(st.w)) st.w = defaults.w;
          if (!Number.isFinite(st.h)) st.h = defaults.h;
          this._subpanels[id].z = ++this._panelZ;
        }
        this._applySubpanelState();
      },

    _ensureSubpanelParent(id) {
        const side = ['source', 'library'].includes(id) ? 'left' : 'right';
        const ps = this.panelState[side];
        if (ps?.hidden) {
          ps.hidden = false;
          ps.floating = false;
          this._applyPanelState();
        }
      },

    _closeSubpanel(id) {
        const st = this.subpanelState[id];
        if (!st) return;
        st.floating = false;
        st.hidden = true;
        this._applySubpanelState();
        this._toast(`${this._subpanels[id]?.spec.title || '板块'} 已关闭 · 从顶部面板按钮恢复`);
      },

    _toggleSubpanelFromMenu(id) {
        const st = this.subpanelState[id];
        if (!st) return;
        if (st.hidden) {
          this._ensureSubpanelParent(id);
          st.hidden = false;
          st.floating = id === 'keyframes' || id === 'midiBus' || id === 'drumBoard';
          this._applySubpanelState();
          if (id !== 'keyframes' && id !== 'midiBus' && id !== 'drumBoard') {
            setTimeout(() => this._subpanels[id]?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 40);
          }
        } else if (st.floating) {
          st.floating = false;
          this._applySubpanelState();
        } else {
          this._closeSubpanel(id);
        }
        this._closePanelMenu();
      },

    _resetSubpanels() {
        for (const spec of this._subpanelSpecs || []) {
          this.subpanelState[spec.id] = {
            hidden: spec.id === 'keyframes' || spec.id === 'midiBus' || spec.id === 'drumBoard',
            floating: false, x: null, y: null, w: null, h: null,
          };
        }
        this._applySubpanelState();
      },

    _renderSubpanelMenu() {
        if (!this.dom.subpanelMenuList) return;
        const rows = (this._subpanelSpecs || []).map((spec) => {
          const st = this.subpanelState[spec.id] || {};
          const status = st.hidden ? '已关闭' : st.floating ? '浮动' : '停靠';
          const off = st.hidden || st.floating;
          return `<button class="panel-menu-row ${off ? 'is-off' : ''}" data-subpanel-toggle="${spec.id}">
            <svg class="icon"><use href="#i-window"/></svg><span>${spec.title}</span><em>${status}</em>
          </button>`;
        }).join('');
        this.dom.subpanelMenuList.innerHTML = rows || '<div class="shortcut-empty">没有独立板块</div>';
      },

  };
}
