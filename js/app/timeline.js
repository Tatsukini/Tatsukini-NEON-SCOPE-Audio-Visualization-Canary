// Copyright (C) 2026 Tatsukini
// js/app/timeline.js — 时间轴 / 关键帧动画 / 动画脚本 / 动作时间线
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, timelineMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function timelineMixin(ctx) {
  const { MODULE_DEFS, uid, clamp, downloadBlob, sanitizeFilename, t, $, formatCueTime, parseAnimationScript } = ctx;
  return {
    _bindTimeline() {
        if (!this.dom.timelinePanel) return;
        this._timelineZoom = 1;
        this._timelineYScale = this.timelineState.yScale || 1;
        this._timelineHome = { parent: this.dom.timelinePanel.parentNode, next: this.dom.timelinePanel.nextSibling };
        this._tlSelectedId = null;
        this._timelineScrubbing = false;
        this._animUndoStack = [];
        this._animRedoStack = [];
        this._pendingCueDelete = null;
        this._timelineSnap = this.state.settings.snap !== false;
        this.dom.timelineSnap.checked = this._timelineSnap;
        this._timelineAlign = this.timelineState.align !== false;
        if (this.dom.timelineAlign) this.dom.timelineAlign.checked = this._timelineAlign;
        this._tlPps = 1;
        this._tlDuration = 1;
        this.dom.timelineToggle.addEventListener('click', () => {
          this._applyTimelineOpen(!(this.state.settings.timelineOpen !== false));
        });
        this.dom.timelineZoomOut.addEventListener('click', () => {
          this._timelineZoom = clamp(this._timelineZoom - 0.25, 0.5, 4);
          this._renderTimeline();
        });
        this.dom.timelineZoomIn.addEventListener('click', () => {
          this._timelineZoom = clamp(this._timelineZoom + 0.25, 0.5, 4);
          this._renderTimeline();
        });
        this.dom.timelineAddCue.addEventListener('click', () => this._openActionBuilder('effect'));
        this.dom.timelinePanel.addEventListener('wheel', (e) => {
          const scroll = this.dom.timelineScroll;
          const zoomMod = e.ctrlKey && e.shiftKey;
          if (!zoomMod && !e.altKey) {
            // Plain wheel pans the visible time range instead of scrolling vertically.
            const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroll.clientWidth : 1;
            const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
            if (!delta) return;
            e.preventDefault();
            const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
            scroll.scrollLeft = clamp(scroll.scrollLeft + delta, 0, max);
            return;
          }
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          if (zoomMod) {
            const scroll = this.dom.timelineScroll;
            const rect = scroll.getBoundingClientRect();
            const localX = clamp(e.clientX - rect.left, 0, rect.width);
            const anchorTime = (scroll.scrollLeft + localX) / (this._tlPps || 1);
            this._timelineZoom = clamp((this._timelineZoom || 1) * factor, 0.5, 4);
            this._renderTimeline();
            requestAnimationFrame(() => {
              scroll.scrollLeft = Math.max(0, anchorTime * (this._tlPps || 1) - localX);
            });
          } else {
            this._timelineYScale = clamp((this._timelineYScale || 1) * factor, 0.6, 3);
            this.timelineState.yScale = this._timelineYScale;
            this._persist();
            this._renderTimeline();
            requestAnimationFrame(() => { this.dom.timelineScroll.scrollTop = 0; });
          }
        }, { passive: false });
        this.dom.timelineScroll.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || e.target.closest('.tl-bar')) return;
          this._timelineScrubbing = true;
          this._seekFromTimeline(e.clientX);
        });
        document.addEventListener('pointermove', (e) => {
          if (this._timelineScrubbing) this._seekFromTimeline(e.clientX);
        });
        document.addEventListener('pointerup', () => { this._timelineScrubbing = false; });
        this.dom.stageDetachBtn.addEventListener('click', () => this._openStageWindow());
        this._initStageBroadcast();
        this.dom.timelineContent.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this._openTimelineMenu(e);
        });
        this.dom.timelineMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.dom.timelineMenu.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-timeline-menu]');
          if (!btn) return;
          this._runTimelineMenuAction(btn.dataset.timelineMenu);
        });
        document.addEventListener('pointerdown', (e) => {
          if (!e.target.closest('#timelineMenu')) this._closeTimelineMenu();
        });
        this.dom.timelineContent.addEventListener('click', (e) => {
          const del = e.target.closest('.tl-del');
          if (!del) return;
          e.preventDefault();
          e.stopPropagation();
          const guard = this._delPointer;
          this._delPointer = null;
          if (guard && Math.hypot(e.clientX - guard.x, e.clientY - guard.y) > 4) return;
          // Defer so a double-click (edit gesture) cancels the delete instead of
          // silently removing the cue from under the second click.
          if (e.detail > 1) return;
          this._cancelPendingCueDelete();
          const cueId = del.dataset.cueId;
          const timer = setTimeout(() => {
            if (this._pendingCueDelete?.timer !== timer) return;
            this._pendingCueDelete = null;
            if (!this.state.animationCues.some((cue) => cue.id === cueId)) return;
            this._pushAnimationHistory();
            this.state.animationCues = this.state.animationCues.filter((cue) => cue.id !== cueId);
            if (this._tlSelectedId === cueId) this._tlSelectedId = null;
            this._renderAnimationCues();
            this._persist();
          }, 280);
          this._pendingCueDelete = { timer, cueId };
        });
        this.dom.timelineContent.addEventListener('dblclick', (e) => {
          this._cancelPendingCueDelete();
          const bar = e.target.closest('.tl-bar');
          if (bar) {
            const cue = this.state.animationCues.find((item) => item.id === bar.dataset.cueId);
            if (cue) {
              this._selectTimelineCue(cue.id);
              this._openActionBuilder(cue.type, cue);
            }
            return;
          }
          const rect = this.dom.timelineContent.getBoundingClientRect();
          const time = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * (this._tlDuration || 0);
          this._openActionBuilder('effect', null, time);
        });
        this.dom.timelineSelStart.addEventListener('change', () => {
          const cue = this._selectedTimelineCue();
          if (!cue) return;
          this._pushAnimationHistory();
          const start = clamp(Number(this.dom.timelineSelStart.value) || 0, 0, 36000);
          const end = start + cue.duration;
          cue.time = start;
          this.state.animationCues.sort((a, b) => a.time - b.time);
          this._renderTimeline();
          this._syncTimelineSelection();
          this.dom.timelineSelEnd.value = end.toFixed(2);
          this._persist();
        });
        this.dom.timelineSelEnd.addEventListener('change', () => {
          const cue = this._selectedTimelineCue();
          if (!cue) return;
          this._pushAnimationHistory();
          const end = clamp(Number(this.dom.timelineSelEnd.value) || 0, cue.time + 0.1, 36000);
          cue.duration = clamp(end - cue.time, 0.1, 60);
          this._renderTimeline();
          this._syncTimelineSelection();
          this._persist();
        });
        this.dom.timelineSelectionEdit.addEventListener('click', () => {
          const cue = this._selectedTimelineCue();
          if (cue) this._openActionBuilder(cue.type, cue);
        });
        this.dom.timelineSelectionDelete.addEventListener('click', () => this._deleteSelectedTimelineCue());
        this.dom.timelineSnap.addEventListener('change', () => {
          this._setSnap(this.dom.timelineSnap.checked);
        });
        this.dom.timelineAlign?.addEventListener('change', () => {
          this._setTimelineAlign(this.dom.timelineAlign.checked, { silent: true });
        });
        this.dom.timelineScroll.addEventListener('scroll', () => this._syncTimelineLabelScroll());
        this.dom.timelineContent.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          const keyMarker = e.target.closest('.tl-key-marker');
          const del = e.target.closest('.tl-del');
          const bar = e.target.closest('.tl-bar');
          if (keyMarker) {
            e.preventDefault();
            e.stopPropagation();
            const cue = this.state.animationCues.find((item) => item.id === keyMarker.dataset.keyCue);
            if (cue) {
              this._selectTimelineCue(cue.id);
              this.audio.seek(cue.time);
              this._updateTransport(cue.time);
              this._syncTimelinePlayhead(cue.time);
            }
            return;
          }
          if (del) {
            e.preventDefault();
            e.stopPropagation();
            // Delete only on click, never as a side effect of starting a drag.
            this._delPointer = { x: e.clientX, y: e.clientY };
            return;
          }
          if (!bar) return;
          const cue = this.state.animationCues.find((item) => item.id === bar.dataset.cueId);
          if (!cue) return;
          e.preventDefault();
          e.stopPropagation();
          this._selectTimelineCue(cue.id);
          const leftTrim = !!e.target.closest('.tl-trim-left');
          const rightTrim = !!e.target.closest('.tl-resize');
          const canMoveTrack = !leftTrim && !rightTrim;
          const startX = e.clientX;
          const startY = e.clientY;
          const startTime = cue.time;
          const startDuration = cue.duration;
          const startTrack = Number.isInteger(cue.track) ? cue.track : 0;
          const screenPps = this.dom.timelineContent.getBoundingClientRect().width / Math.max(0.1, this._tlDuration);
          const snap = (value) => this._timelineSnap ? Math.round(value * 10) / 10 : value;
          const alignTargets = this._timelineAlignTargets(cue);
          const alignThreshold = Math.min(1, 8 / Math.max(1, screenPps));
          const nearestTarget = (value) => {
            if (!this._timelineAlign) return null;
            let best = null;
            for (const target of alignTargets) {
              const distance = Math.abs(target - value);
              if (distance > alignThreshold) continue;
              if (!best || distance < best.distance) best = { target, distance };
            }
            return best;
          };
          let dropTrack = startTrack;
          let dropNew = false;
          let historyPushed = false;
          let changed = false;
          const markHistory = (ev) => {
            if (ev.clientX === startX && ev.clientY === startY) return;
            changed = true;
            if (historyPushed) return;
            historyPushed = true;
            this._pushAnimationHistory();
          };
          const paintDrop = () => {
            const rows = [...this.dom.timelineLanes.querySelectorAll('.tl-row[data-track]')];
            for (const row of rows) {
              row.classList.toggle('tl-drop-target', !dropNew && Number(row.dataset.track) === dropTrack && dropTrack !== startTrack);
            }
            for (const el of this.dom.timelinePanel.querySelectorAll('.tl-drop-row')) {
              el.classList.toggle('tl-drop-target', dropNew);
            }
          };
          const trackAtY = (clientY) => {
            const rows = [...this.dom.timelineLanes.querySelectorAll('.tl-row[data-track]')];
            if (!rows.length) return { track: 0, fresh: true };
            for (const row of rows) {
              const r = row.getBoundingClientRect();
              if (clientY >= r.top && clientY <= r.bottom) return { track: Number(row.dataset.track), fresh: false };
            }
            const last = rows[rows.length - 1].getBoundingClientRect();
            if (clientY > last.bottom) {
              return { track: Math.max(...rows.map((row) => Number(row.dataset.track))) + 1, fresh: true };
            }
            return { track: Number(rows[0].dataset.track), fresh: false };
          };
          if (canMoveTrack) this.dom.timelinePanel.classList.add('tl-dragging');
          const move = (ev) => {
            markHistory(ev);
            const delta = (ev.clientX - startX) / Math.max(0.001, screenPps);
            if (rightTrim) {
              let end = snap(startTime + startDuration + delta);
              const hit = nearestTarget(end);
              if (hit) { end = hit.target; this._showTimelineGuide(end); } else { this._hideTimelineGuide(); }
              cue.duration = clamp(end - cue.time, 0.1, 60);
            } else if (leftTrim) {
              let nextTime = snap(startTime + delta);
              const hit = nearestTarget(nextTime);
              if (hit) { nextTime = hit.target; this._showTimelineGuide(nextTime); } else { this._hideTimelineGuide(); }
              nextTime = clamp(nextTime, 0, startTime + startDuration - 0.1);
              cue.duration = clamp(startTime + startDuration - nextTime, 0.1, 60);
              cue.time = nextTime;
            } else {
              let nextTime = clamp(snap(startTime + delta), 0, Math.max(0.1, this._tlDuration));
              if (this._timelineAlign) {
                let best = null;
                for (const target of alignTargets) {
                  const fromStart = Math.abs(target - nextTime);
                  const fromEnd = Math.abs(target - (nextTime + cue.duration));
                  if (fromStart <= alignThreshold && (!best || fromStart < best.distance)) best = { target, distance: fromStart, edge: 0 };
                  if (fromEnd <= alignThreshold && (!best || fromEnd < best.distance)) best = { target, distance: fromEnd, edge: 1 };
                }
                if (best) {
                  nextTime = clamp(best.target - (best.edge ? cue.duration : 0), 0, Math.max(0.1, this._tlDuration));
                  this._showTimelineGuide(best.target);
                } else {
                  this._hideTimelineGuide();
                }
              } else {
                this._hideTimelineGuide();
              }
              cue.time = nextTime;
              const spot = trackAtY(ev.clientY);
              dropTrack = spot.track;
              dropNew = spot.fresh;
            }
            this.state.animationCues.sort((a, b) => a.time - b.time);
            this._renderTimeline();
            paintDrop();
            this._syncTimelineSelection();
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            if (canMoveTrack) {
              this.dom.timelinePanel.classList.remove('tl-dragging');
              if (dropTrack !== startTrack) {
                cue.track = dropTrack;
                this._normalizeCueTracks();
              }
            }
            this._hideTimelineGuide();
            if (changed || dropTrack !== startTrack) {
              this._renderAnimationCues();
              this._persist();
            } else {
              this._syncTimelineSelection();
            }
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
        this._bindTimelineFloat();
        this._applyTimelineOpen(this.state.settings.timelineOpen !== false, { silent: true });
        this._applyTimelineLayout();
        this._renderTimeline();
      },

    _openTimelineMenu(e) {
        const marker = e.target.closest('.tl-key-marker');
        const bar = e.target.closest('.tl-bar');
        const barCue = bar ? this.state.animationCues.find((cue) => cue.id === bar.dataset.cueId) : null;
        const markerCue = marker ? this.state.animationCues.find((cue) => cue.id === marker.dataset.keyCue) : null;
        const cue = barCue || markerCue || null;
        if (cue) this._selectTimelineCue(cue.id);
        const rect = this.dom.timelineContent.getBoundingClientRect();
        const time = cue ? cue.time : clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * (this._tlDuration || 0);
        this._timelineMenuCueId = cue?.id || null;
        this._timelineMenuTime = time;
        const edit = this.dom.timelineMenu.querySelector('[data-timeline-menu="edit"]');
        const keys = this.dom.timelineMenu.querySelector('[data-timeline-menu="keys"]');
        const duplicate = this.dom.timelineMenu.querySelector('[data-timeline-menu="duplicate"]');
        const del = this.dom.timelineMenu.querySelector('[data-timeline-menu="delete"]');
        if (edit) edit.disabled = !cue;
        if (keys) keys.disabled = !cue;
        if (duplicate) duplicate.disabled = !cue;
        if (del) del.disabled = !cue;
        const snap = this.dom.timelineMenu.querySelector('[data-timeline-menu="snap"] .menu-state');
        if (snap) snap.textContent = this.state.settings.snap !== false ? 'ON' : 'OFF';
        const align = this.dom.timelineMenu.querySelector('[data-timeline-menu="align"] .menu-state');
        if (align) align.textContent = this._timelineAlign ? 'ON' : 'OFF';
        this.dom.timelineMenu.classList.remove('hidden');
        const vp = this._panelViewport();
        const localX = e.clientX / vp.scale;
        const localY = e.clientY / vp.scale;
        const mw = this.dom.timelineMenu.offsetWidth || 218;
        const mh = this.dom.timelineMenu.offsetHeight || 240;
        this.dom.timelineMenu.style.left = `${clamp(localX, 8, vp.w - mw - 8)}px`;
        this.dom.timelineMenu.style.top = `${clamp(localY, 8, vp.h - mh - 8)}px`;
      },

    _closeTimelineMenu() {
        this.dom.timelineMenu?.classList.add('hidden');
        this._timelineMenuCueId = null;
      },

    _runTimelineMenuAction(action) {
        const cue = this.state.animationCues.find((item) => item.id === this._timelineMenuCueId) || null;
        const time = Number(this._timelineMenuTime) || 0;
        this._closeTimelineMenu();
        if (action === 'add') { this._openActionBuilder('effect', null, time); return; }
        if (!cue && ['edit', 'duplicate', 'delete'].includes(action)) return;
        if (action === 'edit') { this._openActionBuilder(cue.type, cue); return; }
        if (action === 'keys') { this._openKeyframeEditor(cue); return; }
        if (action === 'duplicate') {
          this._pushAnimationHistory();
          const copy = JSON.parse(JSON.stringify(cue));
          copy.id = uid('cue');
          copy.time = clamp(cue.time + 0.5, 0, 36000);
          this.state.animationCues.push(copy);
          this.state.animationCues.sort((a, b) => a.time - b.time);
          this._tlSelectedId = copy.id;
          this._renderAnimationCues();
          this._persist();
          return;
        }
        if (action === 'delete') {
          this._pushAnimationHistory();
          this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
          this._tlSelectedId = null;
          this._renderAnimationCues();
          this._persist();
          return;
        }
        if (action === 'locate') {
          const t = cue ? cue.time : time;
          this.audio.seek(t);
          this._updateTransport(t);
          this._syncTimelinePlayhead(t);
          return;
        }
        if (action === 'keyframes') {
          this._showKeyframeRack();
          return;
        }
        if (action === 'float') { this._toggleTimelineFloat(); return; }
        if (action === 'snap') {
          this._setSnap(this.state.settings.snap === false);
          return;
        }
        if (action === 'align') {
          this._setTimelineAlign(!this._timelineAlign);
        }
      },

    _showKeyframeRack() {
        const st = this.subpanelState.keyframes;
        if (!st) return;
        if (st.hidden || !st.floating) {
          st.hidden = false;
          st.floating = true;
          this._applySubpanelState();
        }
      },

    _applyTimelineLabelWidth() {
        const width = clamp(Number(this.timelineState.labelWidth) || 148, 110, 420);
        this.timelineState.labelWidth = width;
        if (this.dom.timelineLabels) {
          this.dom.timelineLabels.style.width = `${width}px`;
          this.dom.timelineLabels.style.flexBasis = `${width}px`;
          this.dom.timelineLabels.style.flexGrow = '0';
          this.dom.timelineLabels.style.flexShrink = '0';
        }
      },

    _applyTimelineLayout() {
        const panel = this.dom.timelinePanel;
        if (!panel) return;
        const st = this.timelineState;
        const layer = this.dom.subpanelLayer;
        st.height = clamp(Number(st.height) || 220, 80, 620);
        panel.style.setProperty('--timeline-height', `${st.height}px`);
        if (this.dom.stageTimelineSplitter) this.dom.stageTimelineSplitter.style.display = st.floating ? 'none' : '';
        this._applyTimelineLabelWidth();
        if (st.floating) {
          if (layer && panel.parentNode !== layer) layer.appendChild(panel);
          panel.classList.add('timeline-floating');
          const vp = this._panelViewport();
          if (!Number.isFinite(st.w)) st.w = clamp(840, 500, vp.w - 24);
          if (!Number.isFinite(st.h)) st.h = clamp(300, 210, vp.h - 60);
          st.w = Math.round(clamp(st.w, 500, vp.w - 24));
          st.h = Math.round(clamp(st.h, 210, vp.h - 60));
          if (!Number.isFinite(st.x)) st.x = Math.round((vp.w - st.w) / 2);
          if (!Number.isFinite(st.y)) st.y = Math.round(vp.h - st.h - 64);
          st.x = Math.round(clamp(st.x, 4, vp.w - st.w - 4));
          st.y = Math.round(clamp(st.y, 4, vp.h - st.h - 4));
          panel.style.left = `${st.x}px`;
          panel.style.top = `${st.y}px`;
          panel.style.width = `${st.w}px`;
          panel.style.height = `${st.h}px`;
          if (this.dom.timelineFloatBtn) {
            const use = this.dom.timelineFloatBtn.querySelector('use');
            if (use) use.setAttribute('href', '#i-dock');
            this.dom.timelineFloatBtn.classList.add('active');
            this.dom.timelineFloatBtn.title = '停靠时间轴';
          }
        } else {
          panel.classList.remove('timeline-floating');
          panel.style.left = '';
          panel.style.top = '';
          panel.style.width = '';
          panel.style.height = '';
          if (this._timelineHome && this._timelineHome.parent && panel.parentNode !== this._timelineHome.parent) {
            this._timelineHome.parent.insertBefore(panel, this._timelineHome.next);
          }
          if (this.dom.timelineFloatBtn) {
            const use = this.dom.timelineFloatBtn.querySelector('use');
            if (use) use.setAttribute('href', '#i-window');
            this.dom.timelineFloatBtn.classList.remove('active');
            this.dom.timelineFloatBtn.title = '浮动时间轴';
          }
        }
        requestAnimationFrame(() => this._renderTimeline());
      },

    _toggleTimelineFloat() {
        this.timelineState.floating = !this.timelineState.floating;
        this._applyTimelineLayout();
        this._persist();
      },

    _bindTimelineFloat() {
        const panel = this.dom.timelinePanel;
        if (!panel) return;
        this.dom.timelineFloatBtn.addEventListener('click', () => this._toggleTimelineFloat());
    
        this.dom.timelineSplitter.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const startX = e.clientX;
          const startWidth = Number(this.timelineState.labelWidth) || 148;
          const scale = this._panelViewport().scale || 1;
          const maxWidth = Math.max(180, panel.clientWidth - 220);
          const move = (ev) => {
            this.timelineState.labelWidth = clamp(startWidth + (ev.clientX - startX) / scale, 110, Math.min(420, maxWidth));
            this._applyTimelineLabelWidth();
            this._renderTimeline();
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            this.dom.timelineSplitter.classList.remove('dragging');
            this._persist();
          };
          this.dom.timelineSplitter.classList.add('dragging');
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
    
        const head = panel.querySelector('.timeline-head');
        head.addEventListener('pointerdown', (e) => {
          if (!this.timelineState.floating || e.target.closest('button, input, select, .mini-action')) return;
          e.preventDefault();
          const startX = e.clientX;
          const startY = e.clientY;
          const startLeft = Number(panel.style.left.replace('px', '')) || 0;
          const startTop = Number(panel.style.top.replace('px', '')) || 0;
          const scale = this._panelViewport().scale || 1;
          const move = (ev) => {
            const vp = this._panelViewport();
            const left = clamp(startLeft + (ev.clientX - startX) / scale, 4, vp.w - panel.offsetWidth - 4);
            const top = clamp(startTop + (ev.clientY - startY) / scale, 4, vp.h - panel.offsetHeight - 4);
            this.timelineState.x = Math.round(left);
            this.timelineState.y = Math.round(top);
            panel.style.left = `${left}px`;
            panel.style.top = `${top}px`;
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            this._persist();
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
    
        this.dom.stageTimelineSplitter?.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || this.timelineState.floating) return;
          e.preventDefault();
          const startY = e.clientY;
          const startHeight = this.timelineState.height;
          const scale = this._panelViewport().scale || 1;
          const maxHeight = Math.max(90, (this.dom.timelinePanel.parentElement?.clientHeight || 900) - 150);
          const move = (ev) => {
            const h = clamp(startHeight - (ev.clientY - startY) / scale, 80, maxHeight);
            this.timelineState.height = Math.round(h);
            this.dom.timelinePanel.style.setProperty('--timeline-height', `${this.timelineState.height}px`);
            this._renderTimeline();
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            this.dom.stageTimelineSplitter.classList.remove('dragging');
            this._persist();
          };
          this.dom.stageTimelineSplitter.classList.add('dragging');
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
    
        this.dom.timelineResizer.addEventListener('pointerdown', (e) => {
          if (!this.timelineState.floating) return;
          e.preventDefault();
          e.stopPropagation();
          const startX = e.clientX;
          const startY = e.clientY;
          const startW = panel.offsetWidth;
          const startH = panel.offsetHeight;
          const scale = this._panelViewport().scale || 1;
          const move = (ev) => {
            const vp = this._panelViewport();
            const w = clamp(startW + (ev.clientX - startX) / scale, 500, vp.w - this.timelineState.x - 4);
            const h = clamp(startH + (ev.clientY - startY) / scale, 210, vp.h - this.timelineState.y - 4);
            this.timelineState.w = Math.round(w);
            this.timelineState.h = Math.round(h);
            panel.style.width = `${w}px`;
            panel.style.height = `${h}px`;
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            this._renderTimeline();
            this._persist();
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
      },

    _applyTimelineOpen(open, { silent = false } = {}) {
        this.state.settings.timelineOpen = !!open;
        this.dom.timelinePanel?.classList.toggle('collapsed', !open);
        this.dom.timelineToggle?.classList.toggle('active', !!open);
        if (open) requestAnimationFrame(() => this._renderTimeline());
        if (!silent) this._persist();
      },

    _timelineLabel(cue) {
        const p = cue.params || {};
        if (cue.type === 'text' || cue.type === 'subtitle') {
          return String(p.text || cue.value || cue.type).replace(/\s+/g, ' ').slice(0, 80);
        }
        if (cue.type === 'mash') return String(p.title || cue.value || 'mash').replace(/\s+/g, ' ').slice(0, 80);
        if (cue.type === 'color') return p.ink || p.accent || 'color';
        if (cue.type === 'effect') return p.effect || 'effect';
        if (cue.type === 'bpm') return `${p.bpm ?? cue.value ?? ''} BPM`;
        if (cue.type === 'genre') return p.name || cue.value || 'genre';
        if (cue.type === 'intro') return `blur ${p.blur ?? 0}`;
        if (cue.type === 'batch') return p.batch || cue.value || 'call';
        if (cue.type === 'modfx') {
          const target = (this.state.modules || []).find((m) => m.id === p.target);
          const name = target ? (target.title || MODULE_DEFS[target.type]?.name || target.type) : '模块动作';
          return `模块动作 · ${name}`;
        }
        return cue.value || cue.type;
      },

    _addTimelineCue() {
        this._openActionBuilder('text');
      },

    _seekFromTimeline(clientX) {
        const rect = this.dom.timelineContent.getBoundingClientRect();
        // getBoundingClientRect is in screen pixels (UI scale included); _tlPps is
        // in local CSS pixels. Use the rendered width so a click at 20s is 20s at
        // every UI scale.
        const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        const raw = ratio * (this._tlDuration || 0);
        const t = this._timelineSnap ? Math.round(raw * 10) / 10 : raw;
        this.audio.seek(t);
        this._emitPluginEvent('transport', this._transportSnapshot());
        this._updateTransport(t);
        this._syncTimelinePlayhead(t);
      },

    _selectedTimelineCue() {
        return (this.state.animationCues || []).find((cue) => cue.id === this._tlSelectedId) || null;
      },

    _selectTimelineCue(id) {
        this._tlSelectedId = id;
        this._lastSelectionKind = 'cue';
        this._syncTimelineSelection();
        for (const bar of this.dom.timelineLanes?.querySelectorAll('.tl-bar') || []) {
          bar.classList.toggle('selected', bar.dataset.cueId === id);
        }
        for (const marker of this.dom.timelineLanes?.querySelectorAll('.tl-key-marker') || []) {
          marker.classList.toggle('selected', marker.dataset.keyCue === id);
        }
        this._renderKeyframeManager();
      },

    _deleteSelectedTimelineCue() {
        const cue = this._selectedTimelineCue();
        if (!cue) return;
        this._pushAnimationHistory();
        this.state.animationCues = this.state.animationCues.filter((item) => item.id !== cue.id);
        this._tlSelectedId = null;
        this._renderAnimationCues();
        this._persist();
      },

    _animationSnapshot() {
        return JSON.stringify({ cues: this.state.animationCues || [], selected: this._tlSelectedId || null });
      },

    _restoreAnimationSnapshot(snapshot) {
        let data;
        try {
          data = JSON.parse(snapshot);
        } catch {
          return;
        }
        this.state.animationCues = Array.isArray(data.cues) ? data.cues : [];
        this._tlSelectedId = data.selected || null;
        this._normalizeCueTracks();
        this._renderAnimationCues();
        this._persist();
      },

    _pushAnimationHistory() {
        if (!this._animUndoStack) {
          this._animUndoStack = [];
          this._animRedoStack = [];
        }
        const snapshot = this._animationSnapshot();
        if (this._animUndoStack[this._animUndoStack.length - 1] === snapshot) return null;
        this._animUndoStack.push(snapshot);
        if (this._animUndoStack.length > 80) this._animUndoStack.shift();
        this._animRedoStack.length = 0;
        return snapshot;
      },

    _undoAnimation() {
        this._cancelPendingCueDelete();
        if (!this._animUndoStack?.length) {
          this._toast('没有可撤销的动画编辑', 'info', 1600);
          return;
        }
        const current = this._animationSnapshot();
        const snapshot = this._animUndoStack.pop();
        this._animRedoStack.push(current);
        this._restoreAnimationSnapshot(snapshot);
        this._toast('已撤销动画编辑', 'info', 1400);
      },

    _redoAnimation() {
        this._cancelPendingCueDelete();
        if (!this._animRedoStack?.length) {
          this._toast('没有可重做的动画编辑', 'info', 1600);
          return;
        }
        const current = this._animationSnapshot();
        const snapshot = this._animRedoStack.pop();
        this._animUndoStack.push(current);
        this._restoreAnimationSnapshot(snapshot);
        this._toast('已重做动画编辑', 'info', 1400);
      },

    _cancelPendingCueDelete() {
        if (!this._pendingCueDelete) return;
        clearTimeout(this._pendingCueDelete.timer);
        this._pendingCueDelete = null;
      },

    _syncTimelineSelection() {
        if (!this.dom.timelineSelectionLabel) return;
        const cue = this._selectedTimelineCue();
        const has = !!cue;
        for (const el of [this.dom.timelineSelStart, this.dom.timelineSelEnd, this.dom.timelineSelectionEdit, this.dom.timelineSelectionDelete]) {
          if (el) el.disabled = !has;
        }
        if (!has) {
          this.dom.timelineSelectionLabel.textContent = '未选择动作';
          this.dom.timelineSelStart.value = '';
          this.dom.timelineSelEnd.value = '';
          return;
        }
        this.dom.timelineSelectionLabel.textContent = `${this._timelineLabel(cue)} · ${cue.type}`;
        this.dom.timelineSelStart.value = Number(cue.time).toFixed(2);
        this.dom.timelineSelEnd.value = Number(cue.time + cue.duration).toFixed(2);
      },

    _renderTimeline() {
        if (!this.dom.timelinePanel || !this.dom.timelineContent) return;
        if (!this.dom.timelineScroll.clientWidth) return;
        const duration = Math.max(1, this.audio.duration || 36, ...this.state.animationCues.map((c) => c.time + c.duration));
        this._tlDuration = duration;
        this.dom.timelinePanel.style.setProperty('--tl-y-scale', this._timelineYScale || 1);
        const viewport = Math.max(120, this.dom.timelineScroll.clientWidth);
        const width = Math.round(viewport * (this._timelineZoom || 1));
        this.dom.timelineContent.style.width = `${width}px`;
        this._tlPps = width / duration;
        this.dom.timelineZoomLabel.textContent = `${Math.round((this._timelineZoom || 1) * 100)}%`;
        const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
        const cues = this.state.animationCues.slice().sort((a, b) => a.time - b.time);
        const labelsMap = { text: 'TEXT', subtitle: 'SUB', mash: 'MASH', color: 'COLOR', effect: 'FX', bpm: 'BPM', genre: 'GENRE', intro: 'INTRO', batch: 'CALL', modfx: 'MODFX', flash: 'FLASH', tint: 'TINT', fade: 'FADE' };
        const trackIds = [];
        for (const cue of cues) {
          const track = Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0;
          cue.track = track;
          if (!trackIds.includes(track)) trackIds.push(track);
        }
        trackIds.sort((a, b) => a - b);
        const labels = [];
        const lanes = [];
        const keyMarkers = [];
        for (const cue of cues) {
          const kfStart = cue.time * this._tlPps;
          const kfEnd = (cue.time + cue.duration) * this._tlPps;
          const kfSel = this._tlSelectedId === cue.id ? ' selected' : '';
          keyMarkers.push(`<span class="tl-key-marker ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${kfStart}px" title="${formatCueTime(cue.time)} · start"></span>`);
          keyMarkers.push(`<span class="tl-key-marker tl-key-marker-end ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${kfEnd}px" title="${formatCueTime(cue.time + cue.duration)} · end"></span>`);
          for (const [prop, keys] of Object.entries(cue.keys || {})) {
            if (!Array.isArray(keys)) continue;
            for (const key of keys) {
              if (key.t <= 0.01 || (cue.duration > 0 && key.t >= cue.duration - 0.01)) continue;
              const x = (cue.time + key.t) * this._tlPps;
              keyMarkers.push(`<span class="tl-key-marker tl-key-marker-auto ${cue.type}${kfSel}" data-key-cue="${cue.id}" style="left:${x}px" title="${formatCueTime(cue.time + key.t)} · ${prop}"></span>`);
            }
          }
        }
        for (const track of trackIds) {
          const trackCues = cues.filter((cue) => cue.track === track);
          const kinds = [...new Set(trackCues.map((cue) => labelsMap[cue.type] || cue.type.toUpperCase()))].slice(0, 3).join(' · ');
          labels.push(`<div class="tl-row-label tl-track-label" data-track-label="${track}"><span class="tl-track-no">TRACK ${String(track + 1).padStart(2, '0')}</span><span class="tl-track-meta">${trackCues.length} · ${kinds}</span></div>`);
          const bars = trackCues.map((cue) => {
            const left = cue.time * this._tlPps;
            const bw = Math.max(10, cue.duration * this._tlPps);
            const tight = bw < 44 ? ' tl-bar-tight' : '';
            return `<div class="tl-bar ${cue.type} ${this._tlSelectedId === cue.id ? 'selected' : ''}${tight}" data-cue-id="${cue.id}" style="left:${left}px;width:${bw}px" title="${formatCueTime(cue.time)} · ${cue.type}">
              <span class="tl-keyframe" title="起始关键帧"></span>
              <span class="tl-keyframe tl-keyframe-end" title="结束关键帧"></span>
              <span class="tl-trim-left" title="拖动改变开始时间"></span>
              <span class="tl-label">${esc(this._timelineLabel(cue))}</span>
              <span class="tl-del" data-cue-id="${cue.id}" title="删除动作">×</span>
              <span class="tl-resize" title="拖动改变结束时间"></span>
            </div>`;
          }).join('');
          lanes.push(`<div class="tl-row" data-track="${track}">${bars}</div>`);
        }
        if (!cues.length) {
          labels.push('<div class="tl-row-label"><span class="tl-type">EMPTY</span></div>');
          lanes.push('<div class="tl-row"><div class="timeline-empty">还没有动画动作 · 点击「+ 动作」或导入动画脚本 · 拖动动作到下方可新建轨道</div></div>');
        }
        labels.push('<div class="tl-row-label tl-drop-row"><span class="tl-track-no">+</span><span class="tl-track-meta">拖到此处新建轨道</span></div>');
        lanes.push('<div class="tl-row tl-drop-row"><span>松开以新建轨道</span></div>');
        this.dom.timelineLabels.innerHTML = `<div class="tl-label-spacer"></div><div class="tl-label-rows"><div class="tl-row-label tl-key-label"><span class="tl-type">KEYS</span><span class="tl-value">${cues.length * 2} keyframes</span></div>${labels.join('')}</div>`;
        this.dom.timelineLanes.innerHTML = `<div class="tl-key-row">${keyMarkers.join('')}</div>${lanes.join('')}`;
        const ruler = [];
        const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
        const step = steps.find((s) => s * this._tlPps >= 54) || 600;
        for (let t = 0; t <= duration + 0.001; t += step) {
          const x = t * this._tlPps;
          ruler.push(`<div class="tl-tick" style="left:${x}px"><span>${formatCueTime(t).slice(0, 6)}</span></div>`);
        }
        this.dom.timelineRuler.innerHTML = ruler.join('');
        if (this._tlSelectedId && !this.state.animationCues.some((cue) => cue.id === this._tlSelectedId)) {
          this._tlSelectedId = null;
        }
        this._syncTimelineSelection();
        this._syncTimelineLabelScroll();
        this._syncTimelinePlayhead(this.audio.getTime() || 0);
        this._renderKeyframeManager();
      },

    _syncTimelineLabelScroll() {
        const rows = this.dom.timelineLabels?.querySelector('.tl-label-rows');
        if (rows) rows.style.transform = `translateY(${-this.dom.timelineScroll.scrollTop}px)`;
      },

    _timelineAlignTargets(exclude) {
        const targets = [0, this.audio.duration || 0, this.audio.getTime() || 0];
        for (const cue of this.state.animationCues || []) {
          if (cue === exclude) continue;
          targets.push(cue.time, cue.time + cue.duration);
        }
        return targets;
      },

    _showTimelineGuide(time) {
        if (!this.dom.timelineAlignGuide) return;
        this.dom.timelineAlignGuide.style.left = `${Math.max(0, time) * (this._tlPps || 1)}px`;
        this.dom.timelineAlignGuide.classList.remove('hidden');
      },

    _hideTimelineGuide() {
        this.dom.timelineAlignGuide?.classList.add('hidden');
      },

    _normalizeCueTracks() {
        const cues = this.state.animationCues || [];
        const used = [...new Set(cues.map((cue) => (Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0)))].sort((a, b) => a - b);
        const map = new Map(used.map((track, index) => [track, index]));
        for (const cue of cues) cue.track = map.get(Number.isInteger(cue.track) && cue.track >= 0 ? cue.track : 0) ?? 0;
      },

    _setTimelineAlign(value, { silent = false } = {}) {
        this._timelineAlign = !!value;
        this.timelineState.align = this._timelineAlign;
        if (this.dom.timelineAlign) this.dom.timelineAlign.checked = this._timelineAlign;
        this._persist();
        if (!silent) this._toast(this._timelineAlign ? '时间轴对齐参考已开启' : '时间轴对齐参考已关闭');
      },

    _renderKeyframeManager() {
        if (!this.dom.keyframeList) return;
        const cues = (this.state.animationCues || []).slice().sort((a, b) => a.time - b.time);
        const total = Math.max(1, this.audio.duration || 36, ...cues.map((cue) => cue.time + cue.duration));
        const totalKeys = cues.reduce((sum, cue) => {
          const tracks = Object.values(cue.keys || {}).filter(Array.isArray);
          return sum + (tracks.length ? tracks.reduce((n, keys) => n + keys.length, 0) : 2);
        }, 0);
        this.dom.keyframeCount.textContent = `${cues.length} 个动画 · ${totalKeys} 关键帧`;
        if (!cues.length) {
          this.dom.keyframeList.innerHTML = '<div class="kf-empty">总线为空。点击「新建动作」或在时间轴右键添加动画。</div>';
          return;
        }
        const labels = { bpm: 'BPM', color: 'COLOR', genre: 'GENRE', effect: 'FX', intro: 'INTRO', text: 'TEXT', subtitle: 'SUB', mash: 'MASH', batch: 'CALL', modfx: 'MODFX', flash: 'FLASH', tint: 'TINT', fade: 'FADE' };
        this.dom.keyframeList.innerHTML = cues.map((cue, index) => {
          const start = clamp(cue.time / total, 0, 1) * 100;
          const width = Math.max(1, cue.duration / total * 100);
          const extraKeys = [];
          for (const keys of Object.values(cue.keys || {})) {
            if (!Array.isArray(keys)) continue;
            for (const key of keys) {
              if (key.t <= 0.01 || (cue.duration > 0 && key.t >= cue.duration - 0.01)) continue;
              extraKeys.push(`<span class="kf-key kf-key-auto" style="left:${clamp((cue.time + key.t) / total, 0, 1) * 100}%"></span>`);
            }
          }
          return `<div class="kf-item ${this._tlSelectedId === cue.id ? 'selected' : ''}" data-kf-id="${cue.id}">
            <span class="kf-no">${String(index + 1).padStart(2, '0')}</span>
            <span class="kf-kind ${cue.type}">${labels[cue.type] || cue.type}</span>
            <div class="kf-main">
              <div class="kf-title">${String(this._timelineLabel(cue)).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]))}</div>
              <div class="kf-track" title="${formatCueTime(cue.time)} → ${formatCueTime(cue.time + cue.duration)}">
                <span class="kf-fill" style="left:${start}%;width:${width}%"></span>
                <span class="kf-key" style="left:${start}%"></span>
                <span class="kf-key kf-key-end" style="left:${clamp(start + width, 0, 100)}%"></span>
                ${extraKeys.join('')}
              </div>
            </div>
            <span class="kf-time">${formatCueTime(cue.time).slice(0, 6)}</span>
            <div class="kf-actions">
              <button data-kf-action="locate" title="定位">◎</button>
              <button data-kf-action="keys" title="关键帧曲线">∿</button>
              <button data-kf-action="edit" title="编辑动作">✎</button>
              <button data-kf-action="delete" title="删除">×</button>
            </div>
          </div>`;
        }).join('');
      },

    _syncTimelinePlayhead(t) {
        if (!this.dom.timelinePlayhead) return;
        const time = clamp(Number(t) || 0, 0, this._tlDuration || 1);
        this.dom.timelinePlayhead.style.left = `${time * (this._tlPps || 1)}px`;
        if (this.dom.timelineTime) this.dom.timelineTime.textContent = formatCueTime(time);
      },

    _notifyNativePaths() {
        if (!this._isNative || this._standaloneSettings) return;
        try {
          window.chrome.webview.postMessage({
            action: 'paths-updated',
            savePath: this.state.settings.savePath || '',
            exportPath: this.state.settings.exportPath || '',
          });
        } catch { /* noop */ }
      },

    _chooseFolder(kind) {
        if (this._isNative) {
          try {
            window.chrome.webview.postMessage({ action: 'choose-folder', kind });
            return;
          } catch { /* fall through */ }
        }
        this._toast('网页版请直接输入路径；EXE 中可用原生文件夹选择器', 'info', 3200);
      },

    _openFolder(kind) {
        const path = kind === 'save' ? this.state.settings.savePath : this.state.settings.exportPath;
        if (this._isNative) {
          try {
            window.chrome.webview.postMessage({ action: 'open-folder', kind, path: String(path || '') });
            return;
          } catch { /* fall through */ }
        }
        this._toast('网页版无法打开系统文件夹；EXE 中可用「查看文件」', 'info', 3200);
      },

    _pathName(kind) {
        return kind === 'save' ? 'savePath' : 'exportPath';
      },

    _applyAnimationScript() {
        const text = this.dom.animScript.value;
        const cues = parseAnimationScript(text);
        if (!cues.length) {
          this._toast('没有解析到动画动作，请检查时间码与格式', 'error', 4200);
          return;
        }
        this._pushAnimationHistory();
        this.state.animationCues = cues;
        this._renderAnimationCues();
        this._persist();
        this._toast(`已应用动画脚本 · ${cues.length} 个动作`, 'success');
      },

    _animationScriptJSON() {
        return JSON.stringify({
          format: 'neon-scope-animation',
          version: 1,
          savedAt: new Date().toISOString(),
          title: this.audio.track?.name || 'NEON//SCOPE',
          cues: this.state.animationCues || [],
        }, null, 2);
      },

    _exportAnimationScript() {
        const text = this._animationScriptJSON();
        if (!text.trim()) {
          this._toast('还没有动画动作可以导出', 'error');
          return;
        }
        const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
        downloadBlob(blob, `${sanitizeFilename(this.audio.track?.name || 'neon-scope')}-animation.json`);
        this._toast(`已导出动画脚本 · ${this.state.animationCues.length} 个动作`, 'success');
      },

  };
}
