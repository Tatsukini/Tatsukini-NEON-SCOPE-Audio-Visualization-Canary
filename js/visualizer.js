// Copyright (C) 2026 Tatsukini
import { STAGE_W, STAGE_H, clamp, formatTC, formatShortTime, mixHex, withAlpha, automationValueAt, resolveThemeColors, hexAlpha, isHexColor, MODULE_DEFS, clampModulePosition, moduleVisibleEnough, MAX_MODULE_W, MAX_MODULE_H } from './core.js';
import { BackgroundRenderer } from './background.js';
import { drawVisualModule } from './modules.js';
import { resolveTimeSignature } from './music.js';

const GUIDE_THRESHOLD = 10;
const GRID = 8;
const MIN_W = 150;
const MIN_H = 100;
const STATIC_MODULE_TYPES = new Set(['basicInfo']);
const SLOW_MODULE_TYPES = new Set(['spectrogram', 'pianoRoll', 'peakSlope', 'stereoField', 'waveform', 'chladni']);

export class Visualizer {
  constructor({ canvas, stage, overlay, guideV, guideH, engine, state, callbacks = {}, hookEmit = null, hookApply = null }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.stage = stage;
    this.overlay = overlay;
    this.guideV = guideV;
    this.guideH = guideH;
    this.engine = engine;
    this.state = state;
    this.callbacks = callbacks;
    // 插件钩子：渲染层的命名时机（renderer:frame:before / renderer:frame:after 等）
    this.hookEmit = typeof hookEmit === 'function' ? hookEmit : null;
    // 值变换钩子：plugins 可改写绘制矩形等参数
    this.hookApply = typeof hookApply === 'function' ? hookApply : null;
    this.states = new Map();
    this.moduleLayers = new Map();
    this.nodeLayers = new Map();
    this.moduleKeys = new Map();
    this.layerFrame = 0;
    this.moduleCosts = new Map();
    this._needsRedraw = true;
    this.background = new BackgroundRenderer();
    this.running = false;
    this.exportMode = false;
    this._exportFps = 60;
    this._captureFps = 60;
    this.animClock = 0;
    this.lastTs = 0;
    this.fps = 0;
    this.frameMs = 0;
    this._fpsAccum = 0;
    this._fpsFrames = 0;
    this._fpsTimer = 0;
    this._previewW = 1280;
    this._previewH = 720;
    this._previewTimer = 0;
    this._lastDrawTs = 0;
    this.drag = null;
    this._guideTimer = 0;
    this._particles = Array.from({ length: 46 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.4 + Math.random() * 1.4,
      vx: (Math.random() - 0.5) * 0.004,
      vy: -0.003 - Math.random() * 0.010,
      phase: Math.random() * Math.PI * 2,
      hue: i % 5,
    }));
    this._boundLoop = this._loop.bind(this);
    this._onResize = this._resize.bind(this);
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(stage.parentElement || stage);
    window.addEventListener('resize', this._onResize);
    this._bindStageEvents();
    this._resize();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = 0;
    this._lastDrawTs = 0;
    this._scheduleNext();
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._previewTimer) clearTimeout(this._previewTimer);
    this._previewTimer = 0;
  }

  destroy() {
    this.stop();
    this._ro.disconnect();
    window.removeEventListener('resize', this._onResize);
  }

  setExportMode(on, width = 1920, height = 1080, fps = 60, captureFps = fps) {
    this.exportMode = !!on;
    this._exportFps = fps;
    this._captureFps = Math.max(1, Number(captureFps) || fps);
    this.overlay.style.display = on ? 'none' : '';
    if (on) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.ctx.imageSmoothingEnabled = true;
      this.background.resize(width, height);
      // 导出画幅模板：非 16:9 时把 16:9 舞台居中裁切到目标比例（导出专用，不影响预览）
      const stageRatio = STAGE_W / STAGE_H;
      const outRatio = width / height;
      if (Math.abs(outRatio - stageRatio) > 0.0005) {
        if (outRatio < stageRatio) {
          const cw = STAGE_H * outRatio;
          this.exportCrop = { x: (STAGE_W - cw) / 2, y: 0, w: cw, h: STAGE_H };
        } else {
          const ch = STAGE_W / outRatio;
          this.exportCrop = { x: 0, y: (STAGE_H - ch) / 2, w: STAGE_W, h: ch };
        }
      } else {
        this.exportCrop = null;
      }
      this._hideGuides();
    } else {
      this.exportCrop = null;
      this._resize();
    }
  }

  _applyPreviewResolution() {
    // 导出期间画布尺寸由 setExportMode 决定，这里绝不能把它改回预览尺寸，
    // 否则 HDR 抓帧会拿到一张被放大的模糊图。
    if (this.exportMode) return;
    const rect = this.stage.getBoundingClientRect();
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const width = clamp(Math.round(rect.width * dpr), 640, 1920);
    const height = Math.round(width * 9 / 16);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.ctx.imageSmoothingEnabled = true;
    }
    this._previewW = width;
    this._previewH = height;
    const backgroundScale = this.exportMode ? 1 : (this.state.settings.renderArchitecture === 'performance' ? 0.62 : 1);
    this.background.resize(Math.round(width * backgroundScale), Math.round(height * backgroundScale));
    this.callbacks.onPreviewResize?.({ width, height, cssWidth: Math.round(rect.width) });
  }

  _resize() {
    const viewport = this.stage.parentElement;
    if (!viewport) return;
    const vw = Math.max(120, viewport.clientWidth - 2);
    const vh = Math.max(80, viewport.clientHeight - 2);
    const scale = Math.min(vw / 16, vh / 9);
    const w = Math.max(160, Math.floor(scale * 16));
    const h = Math.max(90, Math.floor(scale * 9));
    this.stage.style.width = `${w}px`;
    this.stage.style.height = `${h}px`;
    if (!this.exportMode) this._applyPreviewResolution();
    this.callbacks.onStageResize?.({ width: w, height: h });
  }

  _bindStageEvents() {
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.module-box')) return;
      if (this.exportMode) return;
      this.select(null);
    });
    this.overlay.addEventListener('pointerdown', (e) => {
      if (e.target === this.overlay) this.select(null);
    });
    this.overlay.addEventListener('contextmenu', (e) => {
      const box = e.target.closest('.module-box');
      if (!box || this.exportMode) return;
      e.preventDefault();
      e.stopPropagation();
      this.select(box.dataset.id);
      this.callbacks.onModuleMenu?.(box.dataset.id, e.clientX, e.clientY);
    });
    this.engine.onEnded = () => {
      this.callbacks.onEnded?.();
    };
  }

  select(id) {
    this._needsRedraw = true;
    if (this.state.selectedId === id) return;
    this.state.selectedId = id;
    this.callbacks.onSelect?.(id);
    this.updateSelectionClasses();
  }

  updateSelectionClasses() {
    this._needsRedraw = true;
    const boxes = this.overlay.querySelectorAll('.module-box');
    for (const box of boxes) {
      const selected = box.dataset.id === this.state.selectedId;
      box.classList.toggle('selected', selected);
      box.style.zIndex = selected ? '12' : '1';
    }
  }

  syncOverlay() {
    this._needsRedraw = true;
    if (this.exportMode) return;
    const existing = new Map();
    for (const el of this.overlay.querySelectorAll('.module-box')) existing.set(el.dataset.id, el);
    const seen = new Set();
    for (const mod of this.state.modules) {
      seen.add(mod.id);
      let el = existing.get(mod.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'module-box';
        el.dataset.id = mod.id;
        el.innerHTML = `
          <span class="handle nw"></span><span class="handle ne"></span>
          <span class="handle sw"></span><span class="handle se"></span>
          <span class="rotate-handle" title="拖动旋转"></span>
          <div class="resize-hint"></div>`;
        el.addEventListener('pointerdown', (e) => this._beginDrag(e, mod.id, el));
        el.addEventListener('pointerenter', (e) => this._emitModulePointer(mod.id, 'enter', e));
        el.addEventListener('pointerleave', (e) => this._emitModulePointer(mod.id, 'leave', e));
        this.overlay.appendChild(el);
      }
      el.dataset.label = (mod.title || mod.type).toUpperCase();
      el.style.left = `${mod.x / STAGE_W * 100}%`;
      el.style.top = `${mod.y / STAGE_H * 100}%`;
      el.style.width = `${mod.w / STAGE_W * 100}%`;
      el.style.height = `${mod.h / STAGE_H * 100}%`;
      el.style.display = mod.hidden ? 'none' : '';
    el.style.transform = Number(mod.rotation) ? `rotate(${Number(mod.rotation)}deg)` : '';
      const selected = mod.id === this.state.selectedId;
      el.classList.toggle('selected', selected);
      el.style.zIndex = selected ? '12' : '1';
    }
    for (const [id, el] of existing) {
      if (!seen.has(id)) el.remove();
    }
    for (const id of this.moduleLayers.keys()) {
      if (!seen.has(id)) {
        this.moduleLayers.delete(id);
        this.moduleKeys.delete(id);
      }
    }
    this.overlay.style.pointerEvents = this.state.settings.editing && !this.exportMode ? '' : 'none';
  }

  updateModuleElement(mod) {
    const el = this.overlay.querySelector(`.module-box[data-id="${mod.id}"]`);
    if (!el) return;
    el.style.left = `${mod.x / STAGE_W * 100}%`;
    el.style.top = `${mod.y / STAGE_H * 100}%`;
    el.style.width = `${mod.w / STAGE_W * 100}%`;
    el.style.height = `${mod.h / STAGE_H * 100}%`;
  }

  _beginDrag(e, id, el) {
    if (e.button !== 0 || this.exportMode || !this.state.settings.editing) return;
    const mod = this.state.modules.find((m) => m.id === id);
    if (!mod) return;
    e.preventDefault();
    e.stopPropagation();
    this.select(id);
    this._emitModulePointer(id, 'down', e);
    const handle = e.target.closest('.handle');
    if (e.target.closest('.rotate-handle')) {
      const rect0 = this.stage.getBoundingClientRect();
      const cx = rect0.left + ((mod.x + mod.w / 2) / STAGE_W) * rect0.width;
      const cy = rect0.top + ((mod.y + mod.h / 2) / STAGE_H) * rect0.height;
      this.drag = {
        id, mode: 'rotate', el,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        centerX: cx,
        centerY: cy,
        startAngle: Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI,
        startRotation: Number(mod.rotation) || 0,
        scaleX: 1,
        scaleY: 1,
        moved: false,
        point: { x: 0, y: 0 },
      };
      el.setPointerCapture?.(e.pointerId);
      const moveRot = (ev) => this._moveDrag(ev);
      const upRot = (ev) => {
        if (!this.drag) return;
        el.releasePointerCapture?.(ev.pointerId);
        el.removeEventListener('pointermove', moveRot);
        el.removeEventListener('pointerup', upRot);
        el.removeEventListener('pointercancel', upRot);
        const moved = this.drag.moved;
        this.drag = null;
        this._hideGuides();
        this._emitModulePointer(id, 'up', ev);
        if (moved) this.callbacks.onLayoutCommit?.(mod);
      };
      el.addEventListener('pointermove', moveRot);
      el.addEventListener('pointerup', upRot);
      el.addEventListener('pointercancel', upRot);
      return;
    }
    const mode = handle ? Array.from(handle.classList).find((c) => ['nw', 'ne', 'sw', 'se'].includes(c)) || 'move' : 'move';
    const rect = this.stage.getBoundingClientRect();
    this.drag = {
      id, mode, el,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: mod.x, startY: mod.y, startW: mod.w, startH: mod.h,
      scaleX: STAGE_W / rect.width,
      scaleY: STAGE_H / rect.height,
      moved: false,
      point: { x: 0, y: 0 },
    };
    el.setPointerCapture?.(e.pointerId);
    const move = (ev) => this._moveDrag(ev);
    const up = (ev) => {
      if (!this.drag) return;
      el.releasePointerCapture?.(ev.pointerId);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      const moved = this.drag.moved;
      this.drag = null;
      this._hideGuides();
      this._emitModulePointer(id, 'up', ev);
      if (moved) this.callbacks.onLayoutCommit?.(mod);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  _moveDrag(e) {
    const d = this.drag;
    if (!d) return;
    const mod = this.state.modules.find((m) => m.id === d.id);
    if (!mod) return;
    const dx = (e.clientX - d.startClientX) * d.scaleX;
    const dy = (e.clientY - d.startClientY) * d.scaleY;
    if (Math.abs(dx) > 0.6 || Math.abs(dy) > 0.6) d.moved = true;

    const snap = this.state.settings.snap;
    if (d.mode === 'rotate') {
      const angle = Math.atan2(e.clientY - d.centerY, e.clientX - d.centerX) * 180 / Math.PI;
      let next = d.startRotation + (angle - d.startAngle);
      if (snap) next = Math.round(next / 5) * 5;
      while (next > 180) next -= 360;
      while (next < -180) next += 360;
      mod.rotation = Math.round(next);
      d.el.style.transform = `rotate(${mod.rotation}deg)`;
      this.callbacks.onModuleRotate?.({ id: mod.id, rotation: mod.rotation });
      return;
    }
    if (d.mode === 'move') {
      let nx = d.startX + dx;
      let ny = d.startY + dy;
      if (snap) {
        const sx = this._snapMoveAxis(nx, mod.w, 'x');
        const sy = this._snapMoveAxis(ny, mod.h, 'y');
        nx = sx.value;
        ny = sy.value;
        this._showGuides(sx.guide, sy.guide);
      } else {
        this._hideGuides();
      }
      const limited = clampModulePosition(mod, nx, ny);
      nx = limited.x;
      ny = limited.y;
      mod.x = Math.round(nx);
      mod.y = Math.round(ny);
    } else {
      // ToDo 17：旋转后的手柄先把屏幕位移旋回模块局部坐标，再按手柄方向算几何
      const theta = (Number(mod.rotation) || 0) * Math.PI / 180;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const ldx = dx * cosT + dy * sinT;
      const ldy = -dx * sinT + dy * cosT;
      const geom = this._resizeGeometry(d.mode, ldx, ldy, d);
      if (snap) this._snapResize(geom, d.mode);
      if (theta) {
        // 旋转后矩形绕中心旋转：缩放时把「对角」钉在原屏幕位置，被拖的那个手柄才会跟着指针
        const sx = d.mode.includes('e') ? 1 : -1;
        const sy = d.mode.includes('s') ? 1 : -1;
        const oldCx = d.startX + d.startW / 2;
        const oldCy = d.startY + d.startH / 2;
        const newCx = geom.x + geom.w / 2;
        const newCy = geom.y + geom.h / 2;
        const rotX = (x, y) => x * cosT - y * sinT;
        const rotY = (x, y) => x * sinT + y * cosT;
        const ovx = -sx * d.startW / 2;
        const ovy = -sy * d.startH / 2;
        const nvx = -sx * geom.w / 2;
        const nvy = -sy * geom.h / 2;
        const dxFix = (oldCx + rotX(ovx, ovy)) - (newCx + rotX(nvx, nvy));
        const dyFix = (oldCy + rotY(ovx, ovy)) - (newCy + rotY(nvx, nvy));
        geom.x += dxFix;
        geom.y += dyFix;
      }
      this._applyResize(mod, geom);
    }
    this.updateModuleElement(mod);
    this._emitModulePointer(mod.id, 'move', e);
    this.callbacks.onGeometry?.(mod);
  }

  _emitModulePointer(id, type, e) {
    if (this.exportMode || !e) return;
    const mod = this.state.modules.find((m) => m.id === id);
    const def = mod ? MODULE_DEFS[mod.type] : null;
    if (!def?.plugin || typeof def.onPointer !== 'function') return;
    const rect = this.stage.getBoundingClientRect();
    const sx = rect.width > 0 ? (e.clientX - rect.left) / rect.width * STAGE_W : 0;
    const sy = rect.height > 0 ? (e.clientY - rect.top) / rect.height * STAGE_H : 0;
    try {
      def.onPointer(mod, {
        type, x: sx - mod.x, y: sy - mod.y, stageX: sx, stageY: sy,
        button: e.button, buttons: e.buttons,
        shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey,
        originalEvent: e,
      });
    } catch (err) {
      console.warn(`[NEON//SCOPE] Module pointer handler failed (${mod.type}):`, err);
    }
  }

  _resizeGeometry(mode, dx, dy, d) {
    let x = d.startX, y = d.startY, w = d.startW, h = d.startH;
    if (mode.includes('e')) w = d.startW + dx;
    if (mode.includes('s')) h = d.startH + dy;
    if (mode.includes('w')) { x = d.startX + dx; w = d.startW - dx; }
    if (mode.includes('n')) { y = d.startY + dy; h = d.startH - dy; }
    return { x, y, w, h };
  }

  _applyResize(mod, g) {
    let x = g.x, y = g.y, w = g.w, h = g.h;
    const def = MODULE_DEFS[mod.type] || {};
    const minW = Math.max(MIN_W, Number(def.minW) || 0);
    const minH = Math.max(MIN_H, Number(def.minH) || 0);
    // ToDo 18：所有模块宽/高上限提升到舞台的 150%（不再受类型 maxW 限制）
    const maxW = MAX_MODULE_W;
    const maxH = MAX_MODULE_H;
    if (w < minW) {
      if (g.x !== mod.x) x = mod.x + mod.w - minW;
      w = minW;
    }
    if (h < minH) {
      if (g.y !== mod.y) y = mod.y + mod.h - minH;
      h = minH;
    }
    if (w > maxW) {
      if (g.x !== mod.x) x = mod.x + mod.w - maxW;
      w = maxW;
    }
    if (h > maxH) {
      if (g.y !== mod.y) y = mod.y + mod.h - maxH;
      h = maxH;
    }
    // 允许最多一半移出舞台：只要求可见面积 ≥ 50%；超出这一帧就不改几何（不会把模块拉回舞台内）
    const probe = { ...mod, x, y, w, h };
    if (!moduleVisibleEnough(probe)) return;
    mod.x = Math.round(x);
    mod.y = Math.round(y);
    mod.w = Math.round(w);
    mod.h = Math.round(h);
  }

  _snapMoveAxis(value, size, axis) {
    const threshold = GUIDE_THRESHOLD;
    const candidates = [];
    const stageSize = axis === 'x' ? STAGE_W : STAGE_H;
    candidates.push(
      { pos: 24, guide: 24 },
      { pos: (stageSize - size) / 2, guide: stageSize / 2 },
      { pos: stageSize - 24 - size, guide: stageSize - 24 },
    );
    for (const m of this.state.modules) {
      if (m.id === this.state.selectedId || m.hidden) continue;
      if (axis === 'x') {
        const center = m.x + m.w / 2;
        candidates.push(
          { pos: m.x, guide: m.x },
          { pos: m.x + m.w, guide: m.x + m.w },
          { pos: center - size / 2, guide: center },
        );
      } else {
        const center = m.y + m.h / 2;
        candidates.push(
          { pos: m.y, guide: m.y },
          { pos: m.y + m.h, guide: m.y + m.h },
          { pos: center - size / 2, guide: center },
        );
      }
    }
    let best = null;
    for (const candidate of candidates) {
      const diff = Math.abs(value - candidate.pos);
      if (diff <= threshold && (!best || diff < best.diff)) {
        best = { pos: candidate.pos, guide: candidate.guide, diff };
      }
    }
    if (best) return { value: best.pos, guide: best.guide };
    // Fine grid fallback, DAW-style.
    const grid = Math.round(value / GRID) * GRID;
    if (Math.abs(grid - value) <= 4.1) return { value: grid, guide: null };
    return { value, guide: null };
  }

  _snapResize(g, mode) {
    const threshold = GUIDE_THRESHOLD;
    const selected = this.state.modules.find((m) => m.id === this.state.selectedId);
    const candidatesX = [24, STAGE_W - 24, STAGE_W / 2];
    const candidatesY = [24, STAGE_H - 24, STAGE_H / 2];
    for (const m of this.state.modules) {
      if (m.id === selected?.id || m.hidden) continue;
      candidatesX.push(m.x, m.x + m.w, m.x + m.w / 2);
      candidatesY.push(m.y, m.y + m.h, m.y + m.h / 2);
    }
    if (mode.includes('e')) {
      const right = g.x + g.w;
      let best = null;
      for (const c of candidatesX) {
        const diff = Math.abs(right - c);
        if (diff <= threshold && (!best || diff < best.diff)) best = { c, diff };
      }
      if (best) { g.w = best.c - g.x; this._showGuides(best.c, null); }
      else g.w = Math.round(g.w / GRID) * GRID;
    }
    if (mode.includes('s')) {
      const bottom = g.y + g.h;
      let best = null;
      for (const c of candidatesY) {
        const diff = Math.abs(bottom - c);
        if (diff <= threshold && (!best || diff < best.diff)) best = { c, diff };
      }
      if (best) { g.h = best.c - g.y; this._showGuides(null, best.c); }
      else g.h = Math.round(g.h / GRID) * GRID;
    }
    if (mode.includes('w')) g.x = Math.round(g.x / GRID) * GRID;
    if (mode.includes('n')) g.y = Math.round(g.y / GRID) * GRID;
  }

  _showGuides(gx, gy) {
    if (gx != null) {
      this.guideV.style.left = `${(gx / STAGE_W) * 100}%`;
      this.guideV.classList.add('on');
    } else {
      this.guideV.classList.remove('on');
    }
    if (gy != null) {
      this.guideH.style.top = `${(gy / STAGE_H) * 100}%`;
      this.guideH.classList.add('on');
    } else {
      this.guideH.classList.remove('on');
    }
  }

  _hideGuides() {
    this.guideV.classList.remove('on');
    this.guideH.classList.remove('on');
  }

  nudgeSelected(dx, dy) {
    this._needsRedraw = true;
    const mod = this.state.modules.find((m) => m.id === this.state.selectedId);
    if (!mod || !this.state.settings.editing) return false;
    const next = clampModulePosition(mod, mod.x + dx, mod.y + dy);
    mod.x = Math.round(next.x);
    mod.y = Math.round(next.y);
    this.updateModuleElement(mod);
    this.callbacks.onGeometry?.(mod);
    this.callbacks.onLayoutCommit?.(mod);
    return true;
  }

  _canvasAccent() {
    const s = this.state.settings;
    return withAlpha(s.accent, s.accentAlpha == null ? 1 : s.accentAlpha);
  }

  _moduleAccent(mod) {
    if (!mod.color) return this._canvasAccent();
    return withAlpha(mod.color, mod.colorAlpha == null ? 1 : mod.colorAlpha);
  }

  applyBackgroundSettings() {
    const s = this.state.settings;
    this.background.setAccent(this._canvasAccent());
    this.background.setMode(s.bgMode);
    this.background.setRendererMode(s.rendererMode);
    this.background.setAmount(s.bgEnergy);
    this.background.setImageSettings(s.bgDim, s.bgBlur, s.bgContain);
    this.background.setColorSettings(s.bgColor, s.bgColorAlpha);
    this.background.setMotion(s.bgMotion, s.bgMotionAmount, s.bgMotionSpeed, s.bgMotionDirection);
  }

  setBackgroundImage(img, meta = {}) {
    this.background.setImage(img, meta);
    this.background.setImageSettings(this.state.settings.bgDim, this.state.settings.bgBlur, this.state.settings.bgContain);
  }

  _previewTargetFps() {
    // Throttling the export loop to a non-divisor of the refresh rate (e.g. 54)
    // halves the paint rate to 30 and FFmpeg then duplicates half the frames.
    // Run every animation frame instead; captureStream(fps) caps the output rate
    // and the recording rate is matched by the measured playback rate.
    if (this.exportMode) return 0;
    const value = Number(this.state.settings.previewFps);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  _scheduleNext() {
    if (!this.running) return;
    const vsync = this.exportMode || this.state.settings.previewVsync !== false;
    const fps = this._previewTargetFps();
    if (vsync || fps === 0) {
      if (fps === 0 && !vsync) {
        this._previewTimer = setTimeout(() => {
          this._previewTimer = 0;
          this._loop(performance.now());
        }, 0);
      } else {
        this._raf = requestAnimationFrame(this._boundLoop);
      }
      return;
    }
    const elapsed = this._lastDrawTs ? performance.now() - this._lastDrawTs : 0;
    const delay = Math.max(0, 1000 / fps - elapsed);
    this._previewTimer = setTimeout(() => {
      this._previewTimer = 0;
      this._loop(performance.now());
    }, delay);
  }

  _loop(ts) {
    if (!this.running) return;
    const target = this._previewTargetFps();
    const vsync = this.exportMode || this.state.settings.previewVsync !== false;
    const interval = target ? 1000 / target : 0;
    if (interval && this._lastDrawTs && ts - this._lastDrawTs < interval - 1) {
      this._scheduleNext();
      return;
    }
    if (!this.lastTs) this.lastTs = ts;
    let dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    // During slowed export the wall clock runs faster than media time; scale
    // dt so time-driven effects and ballistics stay in sync with the audio.
    if (this.exportMode) dt *= clamp(this.engine?.playbackRate || 1, 0.05, 4);
    if (dt > 0.1) dt = 0.1;
    this._lastDrawTs = ts;
    this.animClock += dt;
    this.frameCount = (this.frameCount || 0) + 1;
    this._fpsAccum += dt;
    this._fpsFrames += 1;
    this._fpsTimer += dt;
    if (this._fpsTimer >= 0.5) {
      this.fps = this._fpsFrames / this._fpsAccum;
      this._fpsAccum = 0;
      this._fpsFrames = 0;
      this._fpsTimer = 0;
      this.callbacks.onFps?.(this.fps);
    }

    const drawStarted = performance.now();
    // 暂停、背景无动效、没有动画推动时整帧跳过：不动就不重画。
    if (this._shouldSkipFrame()) {
      this.frameMs = this.frameMs ? this.frameMs * 0.9 : 0;
      this._scheduleNext();
      return;
    }
    this._needsRedraw = false;
    const frame = this.engine.analyze(dt);
    this.engine.onEnded = this.engine.onEnded || null;
    this._draw(frame, dt);
    this.callbacks.onTick?.(frame, this.fps, dt);
    const drawMs = performance.now() - drawStarted;
    this.frameMs = this.frameMs ? this.frameMs * 0.88 + drawMs * 0.12 : drawMs;
    this._scheduleNext();
  }

  /** 暂停、无背景动效、无动画推进时不需要重画整帧。 */
  _shouldSkipFrame() {
    if (this.exportMode) return false;
    if (this._needsRedraw) return false;
    if (this.drag) return false;
    if (this.engine?.playing) return false;
    const s = this.state.settings;
    if (s.bgMotion && s.bgMotion !== 'static') return false;
    if (this.state.animationCues?.length) return false;
    if (this.state.info?.cover && this.state.info.cover !== this._infoCoverSrc) return false;
    return true;
  }

  _basePalette() {
    return resolveThemeColors(this.state.settings);
  }

  _stagePalette(time) {
    let palette = this._basePalette();
    for (const cue of this.state.animationCues || []) {
      if (cue.type !== 'color' || time < cue.time) continue;
      if (cue.duration > 0 && time > cue.time + cue.duration) continue;
      const p = cue.params || {};
      const relative = time - cue.time;
      const auto = (prop, fallback, kind = 'number') => automationValueAt(cue.keys?.[prop], relative, fallback, kind);
      const fadeIn = Math.max(0, Number(auto('fadeIn', p.fadeIn ?? 0.35)) || 0);
      const fadeOut = Math.max(0, Number(auto('fadeOut', p.fadeOut ?? 0.35)) || 0);
      let weight = 1;
      if (fadeIn > 0) weight = Math.min(weight, relative / fadeIn);
      if (cue.duration > 0 && fadeOut > 0) weight = Math.min(weight, (cue.duration - relative) / fadeOut);
      weight = clamp(weight, 0, 1);
      const colors = {
        bg: auto('bg', p.bg || palette.bg, 'color'),
        window: auto('primary', p.primary || palette.window, 'color'),
        text: auto('accent', p.accent || palette.text, 'color'),
      };
      const follow = p.chartFollow || 'custom';
      colors.chart = follow === 'bg' ? colors.bg
        : follow === 'primary' ? colors.window
          : follow === 'accent' ? colors.text
            : auto('ink', p.ink || palette.chart, 'color');
      palette = {
        bg: mixHex(palette.bg, colors.bg, weight),
        window: mixHex(palette.window, colors.window, weight),
        text: mixHex(palette.text, colors.text, weight),
        chart: mixHex(palette.chart, colors.chart, weight),
      };
    }
    return palette;
  }

  _draw(frame, dt) {
    const ctx = this.ctx;
    const w = STAGE_W, h = STAGE_H;
    const s = this.state.settings;
    // 插件钩子：渲染整帧前 / 后（插件只能在这里介入，不改宿主代码）
    this.hookEmit?.('renderer:frame:before', { ctx, w, h, frame, settings: s });
    const palette = this._stagePalette(frame.time);
    const exportCrop = this.exportMode && this.exportCrop ? this.exportCrop : null;
    if (exportCrop) {
      const k = this.canvas.width / exportCrop.w;
      ctx.setTransform(k, 0, 0, k, -exportCrop.x * k, -exportCrop.y * k);
    } else {
      ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0);
    }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#060309';
    ctx.fillRect(0, 0, w, h);

    this.background.setMode(s.bgMode);
    this.background.setRendererMode(s.rendererMode);
    this.background.setAccent(this._canvasAccent());
    this.background.setAmount(s.bgEnergy);
    this.background.setImageSettings(s.bgDim, s.bgBlur, s.bgContain);
    this.background.setColorSettings(s.bgColor, s.bgColorAlpha);
    this.background.setMotion(s.bgMotion, s.bgMotionAmount, s.bgMotionSpeed, s.bgMotionDirection);
    // 没有背景动效时冻结着色器时间，避免每帧重算同一个画面。
    // 暂停且背景动效为静止时冻结背景时间，配合整帧跳过让画面彻底静止。
    const bgFrozen = s.bgMotion === 'static' || !this.engine?.playing;
    if (bgFrozen && this._bgFrozenAt === undefined) this._bgFrozenAt = this.animClock;
    if (!bgFrozen) this._bgFrozenAt = undefined;
    const bgTime = bgFrozen && this._bgFrozenAt !== undefined ? this._bgFrozenAt : this.animClock;
    this.background.render(ctx, w, h, frame, bgTime, {
      amount: s.bgEnergy, dim: s.bgDim,
    });

    this._drawAtmosphere(ctx, w, h, frame, s);
    const sorted = this.state.modules.filter((m) => !m.hidden);
    const renderArchitecture = s.renderArchitecture || 'adaptive';
    const computeArchitecture = s.computeArchitecture || 'deferred';
    const layered = !this.exportMode && renderArchitecture !== 'direct' && computeArchitecture !== 'main';
    this.layerFrame++;
    const runtime = this._runtimeOverrides(frame.time);
    const occluded = this._occludedModuleIds(sorted, runtime);
    const profiler = s.profiler === true;
    for (const mod of sorted) {
      try {
        const r = this._runtimeModule(mod, runtime);
        // 全局透明度为 0 的模块整帧跳过：不算、不画。
        if (!(r.opacity > 0.002)) continue;
        if (occluded.has(mod.id)) continue;
        // 完全在舞台外的模块直接裁剪掉。
        if (r.x + mod.w < 0 || r.y + mod.h < 0 || r.x > w || r.y > h) continue;
        const accent = this._moduleAccent(mod);
        const t0 = profiler ? performance.now() : 0;
        // 模块级钩子：先让插件改写绘制矩形，再在绘制前后各触发一次
        let body = { x: r.x, y: r.y, w: r.w, h: r.h };
        if (this.hookApply) {
          const next = this.hookApply('renderer:module:transform', body, { mod, frame });
          if (next && typeof next === 'object') body = { ...body, ...next };
        }
        const drawRect = { ...r, ...body };
        this.hookEmit?.('renderer:module:before', { mod, body, frame, settings: s });
        this._drawModuleNode(ctx, mod, accent, frame, palette, drawRect, layered, renderArchitecture, computeArchitecture);
        this.hookEmit?.('renderer:module:after', { mod, body, frame, settings: s });
        if (profiler) this._recordModuleCost(mod.id, performance.now() - t0);
      } catch (err) {
        this._reportModuleError(mod, err);
      }
    }
    if (profiler) this._drawProfilerBadges(ctx, sorted);
    this._drawOverlayEffects(ctx, w, h, frame, s);
    this._drawInfoCard(ctx, w, h);
    this._drawAnimationCues(ctx, w, h, frame);
    // 常驻特效：设置里打开「色差震动」后每帧都作用，不必再挂动画动作。
    if (s.chromaShake) this._drawPersistentChromaShake(ctx, w, h, frame, s);
    this._drawMotionOverlay(ctx, w, h, frame, s);

    if (this.exportMode && s.watermark) this._drawWatermark(ctx, w, h, frame);
    this.hookEmit?.('renderer:frame:after', { ctx, w, h, frame, settings: s });
  }

  _drawInfoCard(ctx, w, h) {
    const info = this.state.info;
    if (!info?.show) return;
    const title = info.title || 'Untitled signal';
    const artist = info.artist || 'Unknown source';
    const album = info.album || '';
    const bpm = info.bpm ? `${info.bpm} BPM` : '';
    const accent = hexToRgbSafe(this.state.settings.accent);
    const x = 46, y = 46, cw = 370, ch = 112;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = 'rgba(5,3,9,.78)';
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = `rgba(${accent.r},${accent.g},${accent.b},.48)`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    const cover = info.cover;
    if (cover) {
      if (this._infoCoverSrc !== cover) {
        this._infoCoverSrc = cover;
        const img = new Image();
        img.onload = () => { this._infoCoverImage = img; };
        img.src = cover;
      }
      if (this._infoCoverImage) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 12, y + 14, 84, 84);
        ctx.clip();
        ctx.drawImage(this._infoCoverImage, x + 12, y + 14, 84, 84);
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(${accent.r},${accent.g},${accent.b},.35)`;
        ctx.fillRect(x + 12, y + 14, 84, 84);
      }
    } else {
      ctx.fillStyle = `rgba(${accent.r},${accent.g},${accent.b},.24)`;
      ctx.fillRect(x + 12, y + 14, 84, 84);
      ctx.strokeStyle = `rgba(${accent.r},${accent.g},${accent.b},.5)`;
      ctx.strokeRect(x + 12.5, y + 14.5, 83, 83);
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.font = '8px "Cascadia Code", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('COVER', x + 54, y + 60);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff4f8';
    ctx.font = '600 20px "Bahnschrift", "Microsoft YaHei UI", sans-serif';
    ctx.fillText(title, x + 110, y + 36, cw - 124);
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.font = '11px "Bahnschrift", "Microsoft YaHei UI", sans-serif';
    ctx.fillText(artist, x + 110, y + 56, cw - 124);
    ctx.fillStyle = `rgba(${accent.r},${accent.g},${accent.b},.82)`;
    ctx.font = '8px "Cascadia Code", monospace';
    const meta = [album, info.genre, bpm].filter(Boolean).join('  ·  ');
    if (meta) ctx.fillText(meta, x + 110, y + 80, cw - 124);
    ctx.fillStyle = 'rgba(255,255,255,.32)';
    ctx.font = '7px "Cascadia Code", monospace';
    ctx.fillText('NOW PLAYING', x + 110, y + 98);
    ctx.restore();
  }

  _drawIntroBand(ctx, w, h, cue, progress, alpha) {
    if (alpha <= 0.005) return;
    const info = this.state.info || {};
    const engine = this.engine || {};
    const basic = (this.state.modules || []).find((mod) => mod.type === 'basicInfo');
    const opt = basic?.options || {};
    const primaryColor = isHexColor(opt.primaryColor) ? opt.primaryColor : '#111a3b';
    const secondaryColor = isHexColor(opt.secondaryColor) ? opt.secondaryColor : 'rgba(25,28,60,.5)';
    const cardBg = isHexColor(opt.cardBg) ? opt.cardBg : '#eeebf4';
    const accent = this.state.settings.accent || '#ff4f8b';
    const title = info.title || engine.track?.name || 'Untitled signal';
    const composer = info.composer || info.artist || engine.track?.artist || 'Unknown source';
    const album = info.album || 'Album';
    const trackNo = info.trackNo || '—';

    const relative = Number(cue.duration) > 0 ? progress * Number(cue.duration) : 0;
    const blurAmount = clamp(Number(automationValueAt(cue.keys?.blur, relative, cue.params?.blur ?? 35)) || 0, 0, 100);
    const blurPx = 6 + blurAmount * 0.45;

    // Keep only the central information band; the world outside it is a
    // defocused copy of the live scene.
    try {
      if (!this._introBlurCanvas) this._introBlurCanvas = document.createElement('canvas');
      if (this._introBlurCanvas.width !== w || this._introBlurCanvas.height !== h) {
        this._introBlurCanvas.width = w;
        this._introBlurCanvas.height = h;
      }
      const blurCtx = this._introBlurCanvas.getContext('2d');
      blurCtx.clearRect(0, 0, w, h);
      blurCtx.drawImage(ctx.canvas, 0, 0, w, h);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      ctx.drawImage(this._introBlurCanvas, -24, -24, w + 48, h + 48);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = alpha * 0.28;
      ctx.fillStyle = '#09050d';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } catch { /* optional */ }

    const ease = Math.min(1, progress * 6) * Math.min(1, (1 - progress) * 6);
    const scale = 0.985 + ease * 0.015;
    const bandTop = h * 0.18;
    const bandH = h * 0.64;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = cardBg;
    ctx.fillRect(0, bandTop, w, bandH);
    ctx.fillStyle = 'rgba(25,28,60,.035)';
    for (let x = 0; x < w; x += Math.max(34, w / 22)) ctx.fillRect(x, bandTop, 1, bandH);
    for (let y = bandTop; y < bandTop + bandH; y += Math.max(30, bandH / 5)) ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = accent;
    ctx.fillRect(0, bandTop, w, 2);
    ctx.fillRect(0, bandTop + bandH - 2, w, 2);

    const pad = w * 0.045;
    const cover = Math.min(bandH - pad * 1.2, w * 0.235);
    const coverX = pad;
    const coverY = bandTop + (bandH - cover) / 2;
    ctx.fillStyle = 'rgba(25,28,60,.06)';
    ctx.fillRect(coverX, coverY, cover, cover);
    const coverSrc = info.cover || '';
    if (coverSrc && this._introCoverSrc !== coverSrc) {
      this._introCoverSrc = coverSrc;
      const img = new Image();
      img.onload = () => { this._introCoverImage = img; };
      img.src = coverSrc;
    }
    if (this._introCoverImage) {
      const img = this._introCoverImage;
      const sc = Math.max(cover / img.width, cover / img.height);
      const dw = img.width * sc;
      const dh = img.height * sc;
      ctx.save();
      ctx.beginPath(); ctx.rect(coverX, coverY, cover, cover); ctx.clip();
      ctx.drawImage(img, coverX + (cover - dw) / 2, coverY + (cover - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(25,28,60,.2)';
      ctx.setLineDash([5, 6]);
      ctx.strokeRect(coverX + 10, coverY + 10, cover - 20, cover - 20);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(25,28,60,.35)';
      ctx.font = `600 ${Math.max(8, cover * 0.06)}px "Cascadia Code", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('COVER ART', coverX + cover / 2, coverY + cover / 2);
      ctx.textAlign = 'left';
    }
    ctx.strokeStyle = 'rgba(25,28,60,.34)';
    ctx.lineWidth = 1;
    ctx.strokeRect(coverX + 0.5, coverY + 0.5, cover - 1, cover - 1);

    const tx = coverX + cover + w * 0.045;
    const tw = w - tx - pad;
    const tiny = w * 0.0072;
    const titleSize = Math.min(w * 0.068, bandH * 0.24);
    ctx.fillStyle = primaryColor;
    ctx.font = `700 ${titleSize}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
    ctx.fillText(title, tx, bandTop + bandH * 0.34, tw);
    ctx.fillStyle = accent;
    ctx.fillRect(tx, bandTop + bandH * 0.4, Math.min(tw * 0.45, w * 0.22), 2);

    const rowY = bandTop + bandH * 0.62;
    const colW = tw / 3;
    const labels = ['ARTIST', 'ALBUM', 'TRACK'];
    const values = [composer, album, trackNo];
    for (let i = 0; i < 3; i += 1) {
      const cx = tx + i * colW;
      ctx.fillStyle = secondaryColor;
      ctx.font = `500 ${tiny}px "Cascadia Code", monospace`;
      ctx.fillText(labels[i], cx, rowY);
      ctx.fillStyle = primaryColor;
      ctx.font = `600 ${w * 0.011}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
      ctx.fillText(String(values[i]), cx, rowY + bandH * 0.115, colW - 14);
    }
    ctx.fillStyle = secondaryColor;
    ctx.font = `500 ${tiny}px "Cascadia Code", monospace`;
    ctx.fillText(`GENRE ${info.genre || 'Genre'}    BPM ${info.bpm || '—'}    SAMPLE ${engine.sampleRate ? (engine.sampleRate / 1000).toFixed(1) + ' kHz' : '—'}    DURATION ${engine.duration ? formatShortTime(engine.duration) : '—'}`, tx, bandTop + bandH * 0.86, tw);
    ctx.restore();
  }

  _drawAnimationCues(ctx, w, h, frame) {
    const cues = this.state.animationCues || [];
    if (!cues.length) return;
    const t = Number(frame?.time) || 0;
    const activeSubtitles = [];
    for (const cue of cues) {
      const persistent = Number(cue.duration) <= 0;
      if (persistent ? t < cue.time : (t < cue.time || t > cue.time + cue.duration)) continue;
      const p = cue.params || {};
      const relative = Math.max(0, t - cue.time);
      const auto = (prop, fallback, kind = 'number') => automationValueAt(cue.keys?.[prop], relative, fallback, kind);
      const progress = persistent ? 0.5 : clamp((t - cue.time) / Math.max(0.1, cue.duration), 0, 1);
      const alpha = (persistent ? 0.62 : Math.sin(Math.min(1, progress) * Math.PI) * 0.8 + 0.2) * clamp(auto('opacity', 1), 0, 1);
      if (cue.type === 'subtitle') {
        activeSubtitles.push(cue);
        continue;
      }
      if (cue.type === 'flash') {
        const color = isHexColor(cue.value) ? cue.value : '#ffffff';
        const rgb = hexToRgbSafe(color);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha * 0.38 * hexAlpha(color)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      } else if (cue.type === 'color') {
        // Palette is resolved before modules are drawn; a color cue must not
        // tint the application UI or the stage background.
      } else if (cue.type === 'tint') {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const color = isHexColor(cue.value) ? cue.value : this.state.settings.accent;
        const rgb = hexToRgbSafe(color);
        ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha * 0.20 * hexAlpha(color)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      } else if (cue.type === 'fade') {
        const a = Math.min(1, progress < 0.35 ? progress / 0.35 : (1 - progress) / 0.35);
        ctx.fillStyle = `rgba(0,0,0,${clamp(a, 0, 1) * 0.92})`;
        ctx.fillRect(0, 0, w, h);
      } else if (cue.type === 'genre') {
        const genre = p.name || cue.value || 'Genre';
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(5,3,9,.55)';
        ctx.fillRect(36, h - 74, 260, 32);
        ctx.strokeStyle = rgbaSafe(this.state.settings.accent, .45);
        ctx.strokeRect(36.5, h - 73.5, 259, 31);
        ctx.fillStyle = 'rgba(255,255,255,.78)';
        ctx.font = '11px "Cascadia Code", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(genre, 50, h - 53);
        ctx.restore();
      } else if (cue.type === 'intro') {
        const fade = Math.min(1, progress * 5, (1 - progress) * 5);
        this._drawIntroBand(ctx, w, h, cue, progress, Math.max(0, fade));
      } else if (cue.type === 'effect') {
        const effect = p.effect || 'blur';
        if (effect === 'chroma-shake') {
          this._drawChromaShake(ctx, w, h, cue, frame, auto, alpha);
        } else if (effect === 'blur' || effect === 'motion-blur') {
          try {
            const amount = clamp(Number(auto('amount', p.amount ?? 35)) || 35, 1, 100);
            if (!this._fxCanvas) this._fxCanvas = document.createElement('canvas');
            if (this._fxCanvas.width !== w || this._fxCanvas.height !== h) {
              this._fxCanvas.width = w;
              this._fxCanvas.height = h;
            }
            const fx = this._fxCanvas.getContext('2d');
            fx.clearRect(0, 0, w, h);
            fx.drawImage(ctx.canvas, 0, 0, w, h);
            ctx.save();
            ctx.globalAlpha = Math.min(0.72, alpha * 0.7);
            ctx.filter = `blur(${Math.round(amount / 7)}px)`;
            ctx.drawImage(this._fxCanvas, 0, 0, w, h);
            ctx.restore();
          } catch { /* optional */ }
        } else if (effect === 'exposure') {
          const exposure = clamp(Number(auto('amount', p.amount ?? 28)) || 28, 0, 100) / 100;
          ctx.save();
          ctx.fillStyle = `rgba(255,255,255,${alpha * exposure * 0.55})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        } else if (effect === 'glow') {
          const rgb = hexToRgbSafe(this.state.settings.accent);
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha * 0.28})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      } else if (cue.type === 'bpm') {
        const label = `${auto('bpm', p.bpm ?? cue.value ?? 120)} BPM`;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(5,3,9,.55)';
        ctx.fillRect(w - 176, 36, 140, 40);
        ctx.fillStyle = '#fff4f8';
        ctx.font = '600 16px "Cascadia Code", monospace';
        ctx.fillText(label, w - 48, 61);
        ctx.restore();
      } else if (cue.type === 'mash') {
        const title = p.title || cue.value || 'Title';
        const author = p.author || 'Artist';
        const origin = p.origin || 'Origin';
        const st = clamp(Number(auto('sizeTitle', p.sizeTitle ?? 38)) || 38, 6, 240);
        const sa = clamp(Number(auto('sizeAuthor', p.sizeAuthor ?? 15)) || 15, 6, 240);
        const so = clamp(Number(auto('sizeOrigin', p.sizeOrigin ?? 10)) || 10, 6, 240);
        ctx.save();
        ctx.globalAlpha = alpha;
        // Gaps scale with the three font sizes so defaults (38/15/10) keep the
        // original 54/88/112 baselines while larger type stays separated.
        const titleBase = 54 * (st / 38);
        const gap1 = 34 * ((st / 38 + sa / 15) / 2);
        const gap2 = 24 * ((sa / 15 + so / 10) / 2);
        const originBase = titleBase + gap1 + gap2;
        const bw = Math.min(w * 0.62, 760);
        const bh = Math.max(Math.min(h * 0.42, 300), Math.min(h * 0.9, originBase + so * 1.5 + 16));
        const ox = Number(auto('x', p.x ?? 0));
        const oy = Number(auto('y', p.y ?? 0));
        const sx = clamp((Number(auto('scaleX', p.scaleX ?? 100)) || 100) / 100, 0.2, 4);
        const sy = clamp((Number(auto('scaleY', p.scaleY ?? 100)) || 100) / 100, 0.2, 4);
        ctx.translate(w / 2 + ox, h / 2 + oy);
        ctx.scale(sx, sy);
        const x = -bw / 2;
        const y = -bh / 2;
        ctx.fillStyle = 'rgba(5, 8, 20, .72)';
        ctx.fillRect(x, y, bw, bh);
        ctx.strokeStyle = rgbaSafe(p.accent || this.state.settings.accent, .65);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + .5, y + .5, bw - 1, bh - 1);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${st}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
        ctx.fillText(title, 0, y + titleBase, bw - 40);
        ctx.fillStyle = rgbaSafe(p.accent || this.state.settings.accent, .92);
        ctx.font = `600 ${sa}px "Cascadia Code", monospace`;
        ctx.fillText(author, 0, y + titleBase + gap1, bw - 40);
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        ctx.font = `${so}px "Cascadia Code", monospace`;
        ctx.fillText(origin, 0, y + originBase, bw - 40);
        ctx.restore();
      } else if (cue.type === 'batch') {
        // Action groups are expanded by the editor; the call marker itself is silent.
      } else if (cue.type === 'modfx') {
        // 模块动作直接作用在模块渲染上（见 _runtimeOverrides），不产生叠加层。
      } else {
        const text = p.text || cue.value || 'NEON//SCOPE';
        const size = clamp(Number(auto('size', p.size ?? 26)) || 26, 8, 200) * (h / 1080);
        const x = w / 2 + Number(auto('x', p.x ?? 0));
        const y = h / 2 + Number(auto('y', p.y ?? 0));
        const fadeIn = Math.max(0, Number(auto('fadeIn', p.fadeIn ?? 0.35)) || 0);
        const fadeOut = Math.max(0, Number(auto('fadeOut', p.fadeOut ?? 0.35)) || 0);
        let textFade = 1;
        if (!persistent) {
          if (fadeIn > 0) textFade = Math.min(textFade, clamp(relative / fadeIn, 0, 1));
          if (fadeOut > 0) textFade = Math.min(textFade, clamp((cue.duration - relative) / fadeOut, 0, 1));
        }
        ctx.save();
        ctx.globalAlpha = clamp(auto('opacity', 1), 0, 1) * textFade;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.font = `600 ${size}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
        ctx.fillText(text, x, y, w * 0.84);
        ctx.restore();
      }
    }
    if (activeSubtitles.length) this._drawSubtitles(ctx, w, h, t, activeSubtitles);
  }

  /**
   * 色差震动：红 / 青通道分离位移 + 撕裂 + 噪点 + 扫描线 + 边框抖动。
   * 所有参数都能通过关键帧动画驱动。
   */
  /** 设置里的常驻「色差震动」：复用动画动作那套绘制，参数来自设置。 */
  _drawPersistentChromaShake(ctx, w, h, frame, s) {
    // 只吃低频（鼓点）：低于阈值完全不画，过阈值后按 0.45 次幂拉起来。
    const bass = clamp(Number(frame?.low) || 0, 0, 1);
    const gate = clamp(Number(s.chromaShakeThreshold ?? 22), 0, 90) / 100;
    const raw = clamp((bass - gate) / Math.max(0.05, 1 - gate), 0, 1);
    if (raw <= 0) return;
    const drive = Math.pow(raw, 0.45);
    if (drive <= 0.01) return;
    const amount = clamp((Number(s.chromaShakeAmount ?? 40) || 0) * drive, 0, 100);
    if (amount <= 0.5) return;
    const cue = {
      params: {
        amount,
        direction: s.chromaShakeDirection ?? 0,
        split: ['rg', 'rb', 'gb'].includes(String(s.chromaShakeSplit)) ? String(s.chromaShakeSplit) : 'rg',
        spread: clamp(Number(s.chromaShakeSpread ?? 0), 0, 180),
        // 子效果开关：关掉就直接给 0，完全不参与计算
        jitter: s.chromaShakeJitterOn === false ? 0 : (Number(s.chromaShakeJitter ?? 45) || 0) * drive,
        tear: s.chromaShakeTearOn === false ? 0 : (Number(s.chromaShakeTear ?? 25) || 0) * drive,
        noise: s.chromaShakeNoiseOn === false ? 0 : (Number(s.chromaShakeNoise ?? 18) || 0) * drive,
        scan: s.chromaShakeScanOn === false ? 0 : (Number(s.chromaShakeScan ?? 30) || 0) * drive,
        border: s.chromaShakeBorderOn === false ? 0 : (Number(s.chromaShakeBorder ?? 20) || 0) * drive,
        sensitivity: 100,
      },
    };
    this._drawChromaShake(ctx, w, h, cue, frame, (prop, fallback) => fallback, Math.min(1, 0.35 + drive * 0.65));
  }

  _drawChromaShake(ctx, w, h, cue, frame, auto, alpha) {
    const p = cue.params || {};
    const num = (prop, fallback, min, max) => clamp(Number(auto(prop, p[prop] ?? fallback)) || 0, min, max);
    const amount = num('amount', 40, 0, 100);
    const direction = num('direction', 0, -360, 360);
    const jitter = num('jitter', 45, 0, 100);
    const tear = num('tear', 25, 0, 100);
    const noise = num('noise', 18, 0, 100);
    const sensitivity = num('sensitivity', 100, 0, 300);
    const scan = num('scan', 30, 0, 100);
    const border = num('border', 20, 0, 100);
    const split = ['rg', 'rb', 'gb'].includes(p.split) ? p.split : 'rg';

    const channels = {
      rg: ['#ff2020', '#00e0ff'],
      rb: ['#ff2020', '#2040ff'],
      gb: ['#20ff80', '#4060ff'],
    }[split];

    const energy = clamp(Number(frame?.energy) || 0, 0, 2);
    const beat = clamp(Number(frame?.beatPulse) || 0, 0, 2);
    const low = clamp(Number(frame?.low) || 0, 0, 2);
    const drive = 1 + (sensitivity / 100) * (beat * 1.5 + low * 0.8 + energy * 0.45);
    const shake = (amount * drive) / 100;
    const rad = (direction * Math.PI) / 180;
    const jitterPx = (jitter / 100) * shake * 6;
    const tick = Math.floor(this.animClock * (6 + (jitter / 100) * 26));
    const rnd = (i) => {
      const x = Math.sin((tick * 1.7 + i * 31.13) * 12.9898) * 43758.5453;
      return x - Math.floor(x);
    };
    const dx = Math.cos(rad) * shake * 14 + (rnd(1) - 0.5) * jitterPx;
    const dy = Math.sin(rad) * shake * 14 + (rnd(2) - 0.5) * jitterPx;

    const src = this._fxSourceLayer(w, h, ctx);
    if (!src) return;
    const tint = this._fxTintLayer(w, h);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clamp(alpha, 0, 1);
    for (let i = 0; i < 2; i += 1) {
      const tctx = tint.getContext('2d');
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.globalCompositeOperation = 'source-over';
      tctx.clearRect(0, 0, w, h);
      tctx.drawImage(src, 0, 0, w, h);
      tctx.globalCompositeOperation = 'multiply';
      tctx.fillStyle = channels[i];
      tctx.fillRect(0, 0, w, h);
      tctx.globalCompositeOperation = 'source-over';
      const sign = i === 0 ? 1 : -1;
      // 色差角度：两个色通道各偏转 spread/2，偏移方向就此张开成一个角度
      const spreadRad = ((Number(p.spread) || 0) * Math.PI) / 360;
      const cosS = Math.cos(spreadRad);
      const sinS = Math.sin(spreadRad);
      ctx.drawImage(tint, sign * (dx * cosS - dy * sinS), sign * (dx * sinS + dy * cosS), w, h);
    }
    ctx.restore();

    // 画面撕裂：随机横向切片整块位移。
    if (tear > 0.5) {
      const bands = Math.max(1, Math.round((tear / 100) * 7));
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      for (let i = 0; i < bands; i += 1) {
        const bh = Math.max(3, Math.round(rnd(10 + i) * h * 0.11) + 3);
        const by = Math.floor(rnd(20 + i) * (h - bh));
        const shift = (rnd(30 + i) - 0.5) * (tear / 100) * 140;
        ctx.drawImage(src, 0, by, w, bh, shift, by, w, bh);
      }
      ctx.restore();
    }

    // 像素块噪点。
    if (noise > 0.5) {
      const count = Math.round((noise / 100) * 90);
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      for (let i = 0; i < count; i += 1) {
        const bw = 2 + rnd(100 + i) * 26;
        const bh2 = 1 + rnd(200 + i) * 7;
        const bx = rnd(300 + i) * w;
        const by2 = rnd(400 + i) * h;
        ctx.fillStyle = rnd(500 + i) > 0.5
          ? `rgba(255,255,255,${0.05 + rnd(600 + i) * 0.2})`
          : `rgba(0,0,0,${0.05 + rnd(700 + i) * 0.22})`;
        ctx.fillRect(bx, by2, bw, bh2);
      }
      ctx.restore();
    }

    // 扫描线。
    if (scan > 0.5) {
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1) * (scan / 100) * 0.5;
      ctx.fillStyle = '#000';
      for (let sy = 0; sy < h; sy += 3) ctx.fillRect(0, sy, w, 1);
      ctx.restore();
    }

    // 四周溢出 / 边框抖动。
    if (border > 0.5) {
      const edge = Math.round((border / 100) * 26) + 1;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1) * 0.85;
      for (let i = 0; i < 4; i += 1) {
        const off = (rnd(800 + i) - 0.5) * edge;
        if (i === 0) ctx.drawImage(src, 0, 0, w, edge, off, 0, w, edge);
        else if (i === 1) ctx.drawImage(src, 0, h - edge, w, edge, -off, h - edge, w, edge);
        else if (i === 2) ctx.drawImage(src, 0, 0, edge, h, 0, off, edge, h);
        else ctx.drawImage(src, w - edge, 0, edge, h, w - edge, -off, edge, h);
      }
      ctx.restore();
    }
  }

  _fxSourceLayer(w, h, ctx) {
    if (!this._fxCanvas) this._fxCanvas = document.createElement('canvas');
    if (this._fxCanvas.width !== w || this._fxCanvas.height !== h) {
      this._fxCanvas.width = w;
      this._fxCanvas.height = h;
    }
    const sctx = this._fxCanvas.getContext('2d');
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'source-over';
    sctx.globalAlpha = 1;
    sctx.clearRect(0, 0, w, h);
    sctx.drawImage(ctx.canvas, 0, 0, w, h);
    return this._fxCanvas;
  }

  _fxTintLayer(w, h) {
    if (!this._fxTint) this._fxTint = document.createElement('canvas');
    if (this._fxTint.width !== w || this._fxTint.height !== h) {
      this._fxTint.width = w;
      this._fxTint.height = h;
    }
    return this._fxTint;
  }

  _drawSubtitles(ctx, w, h, time, cues) {
    const sorted = cues.slice().sort((a, b) => a.time - b.time);
    const layouts = [];
    for (const cue of sorted) {
      const p = cue.params || {};
      const persistent = Number(cue.duration) <= 0;
      const relative = Math.max(0, time - cue.time);
      const auto = (prop, fallback, kind = 'number') => automationValueAt(cue.keys?.[prop], relative, fallback, kind);
      const size = clamp(Number(auto('size', p.size ?? 26)) || 26, 8, 200) * (h / 1080);
      const lineGap = Math.max(0, Number(auto('lineGap', p.lineGap ?? 8)) || 0) * (h / 1080);
      const lineH = size * 1.24 + lineGap;
      const x = w / 2 + Number(auto('x', p.x ?? 0));
      const y = h / 2 + Number(auto('y', p.y ?? 360));
      const fadeIn = Math.max(0, Number(auto('fadeIn', p.fadeIn ?? 0.35)) || 0);
      const fadeOut = Math.max(0, Number(auto('fadeOut', p.fadeOut ?? 0.35)) || 0);
      let fade = 1;
      if (!persistent) {
        if (fadeIn > 0) fade = Math.min(fade, clamp(relative / fadeIn, 0, 1));
        if (fadeOut > 0) fade = Math.min(fade, clamp((cue.duration - relative) / fadeOut, 0, 1));
      }
      const alpha = clamp(auto('opacity', 1), 0, 1) * fade;
      const scaleX = clamp((Number(auto('scaleX', p.scaleX ?? 100)) || 100) / 100, 0.2, 4);
      const scaleY = clamp((Number(auto('scaleY', p.scaleY ?? 100)) || 100) / 100, 0.2, 4);
      ctx.font = `500 ${size}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
      const maxWidth = w * 0.82;
      const text = String(p.text || cue.value || '').replace(/\r\n?/g, '\n');
      const lines = [];
      for (const paragraph of text.split('\n')) {
        if (!paragraph) { lines.push(''); continue; }
        let line = '';
        for (const ch of Array.from(paragraph)) {
          if (line && ctx.measureText(line + ch).width > maxWidth) {
            lines.push(line);
            line = ch;
          } else {
            line += ch;
          }
        }
        if (line) lines.push(line);
      }
      if (!lines.length) lines.push('');
      const maxLine = Math.max(...lines.map((line) => ctx.measureText(line).width));
      layouts.push({ cue, p, x, y, size, lineH, lines, maxLine, alpha, scaleX, scaleY });
    }
    if (!layouts.length) return;
    const baseBottom = Math.max(...layouts.map((item) => item.y));
    let bottom = baseBottom;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const item of layouts) {
      const boxW = Math.max(180, Math.min(w * 0.88, item.maxLine + 44));
      const boxH = Math.max(item.lineH + 22, item.lines.length * item.lineH + 20);
      const scaledH = boxH * item.scaleY;
      const top = bottom - scaledH;
      const centerY = top + scaledH / 2;
      ctx.save();
      ctx.translate(item.x, centerY);
      ctx.scale(item.scaleX, item.scaleY);
      ctx.globalAlpha = item.alpha;
      ctx.shadowColor = 'rgba(20,15,35,.35)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = 'rgba(246,243,249,.94)';
      ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = 'rgba(45,38,68,.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-boxW / 2 + 0.5, -boxH / 2 + 0.5, boxW - 1, boxH - 1);
      ctx.fillStyle = 'rgba(255,79,139,.8)';
      ctx.fillRect(-boxW / 2, -boxH / 2, 3, boxH);
      ctx.fillStyle = '#29243a';
      ctx.font = `500 ${item.size}px "Bahnschrift", "Microsoft YaHei UI", sans-serif`;
      const startY = -((item.lines.length - 1) * item.lineH) / 2;
      item.lines.forEach((line, i) => ctx.fillText(line, 0, startY + i * item.lineH));
      ctx.restore();
      bottom = top - 10;
    }
    ctx.restore();
  }

  _drawMotionOverlay(ctx, w, h, frame, s) {
    const duration = Number(frame?.duration) || 0;
    const time = Number(frame?.time) || 0;
    const fadeIn = clamp(Number(s.exportFadeIn) || 0, 0, 3);
    const fadeOut = clamp(Number(s.exportFadeOut) || 0, 0, 3);
    let fade = 0;
    if (fadeIn > 0 && time < fadeIn) fade = Math.max(fade, 1 - time / fadeIn);
    if (fadeOut > 0 && duration > 0) {
      const remain = duration - time;
      if (remain < fadeOut) fade = Math.max(fade, 1 - remain / fadeOut);
    }
    if (fade > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${clamp(fade, 0, 1)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    const pulse = clamp(Number(s.exportPulse) || 0, 0, 100) / 100;
    const beat = clamp(frame?.beatPulse || 0, 0, 1);
    if (pulse > 0 && beat > 0) {
      const rgb = hexToRgbSafe(s.accent);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.04 + beat * 0.16) * pulse})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  invalidateModule(id) {
    this.moduleKeys.delete(id);
    this._needsRedraw = true;
  }

  /**
   * 被后绘制的完全不透明模块整块盖住的模块不必绘制。
   * 只处理"后方模块矩形完全包含自身且全不透明、无旋转"这种能证明的情况。
   */
  _occludedModuleIds(sorted, runtime) {
    const out = new Set();
    if (sorted.length < 2) return out;
    const rects = sorted.map((mod) => {
      const r = this._runtimeModule(mod, runtime);
      return {
        id: mod.id,
        x: r.x, y: r.y, w: Math.round(mod.w), h: Math.round(mod.h),
        solid: !(Math.abs(Number(r.rotation) || 0) > 0.001)
          && clamp(r.opacity, 0, 1) >= 0.999
          && clamp(r.bgOpacity, 0, 1) >= 0.999,
      };
    });
    for (let i = 0; i < rects.length; i += 1) {
      const a = rects[i];
      for (let j = i + 1; j < rects.length; j += 1) {
        const b = rects[j];
        if (!b.solid) continue;
        if (b.x <= a.x && b.y <= a.y && b.x + b.w >= a.x + a.w && b.y + b.h >= a.y + a.h) {
          out.add(a.id);
          break;
        }
      }
    }
    return out;
  }

  _recordModuleCost(id, ms) {
    const prev = this.moduleCosts.get(id);
    this.moduleCosts.set(id, prev ? prev * 0.85 + ms * 0.15 : ms);
  }

  _drawProfilerBadges(ctx, sorted) {
    if (!this.moduleCosts.size) return;
    // 画布可能只有 640 宽，角标要按画布缩放反算，保证屏幕上是可读尺寸。
    const k = Math.max(0.2, this.canvas.width / STAGE_W);
    const fontPx = Math.round(13 / k);
    const pad = 4 / k;
    const gap = 2 / k;
    let total = 0;
    for (const ms of this.moduleCosts.values()) total += ms;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${fontPx}px "Cascadia Code", "Consolas", monospace`;
    for (const mod of sorted) {
      const ms = this.moduleCosts.get(mod.id);
      if (!ms) continue;
      const label = `${mod.type} ${ms.toFixed(2)}ms`;
      const tw = ctx.measureText(label).width;
      const boxH = fontPx + gap * 2;
      ctx.fillStyle = 'rgba(4,2,8,.86)';
      ctx.fillRect(mod.x + 2, mod.y + 2, tw + pad * 2, boxH);
      ctx.fillStyle = ms > 4 ? '#ff8793' : ms > 1.5 ? '#ffd27a' : '#8dffc5';
      ctx.fillText(label, mod.x + 2 + pad, mod.y + 2 + gap);
    }
    const summary = `MODULES ${total.toFixed(1)}ms · FRAME ${this.frameMs.toFixed(1)}ms · FPS ${this.fps.toFixed(0)}`;
    const sw = ctx.measureText(summary).width;
    const boxH = fontPx + gap * 2;
    ctx.fillStyle = 'rgba(4,2,8,.88)';
    ctx.fillRect(STAGE_W - sw - pad * 3, STAGE_H - boxH - pad * 2, sw + pad * 2, boxH);
    ctx.fillStyle = '#9fe9ff';
    ctx.fillText(summary, STAGE_W - sw - pad * 2, STAGE_H - boxH - pad * 2 + gap);
    ctx.restore();
  }

  _moduleCacheKey(mod, color, palette) {
    return [
      mod.type, mod.x, mod.y, mod.w, mod.h, mod.title || '', mod.color || '', mod.colorAlpha ?? 1,
      mod.opacity ?? 1, mod.bgOpacity ?? 1, mod.chartOpacity ?? 1, mod.rotation ?? 0,
      palette.bg, palette.window, palette.text, palette.chart,
    ].join('|');
  }

  _drawModuleLayered(ctx, mod, color, frame, palette, renderArchitecture, computeArchitecture) {
    const isStatic = STATIC_MODULE_TYPES.has(mod.type);
    const isSlow = SLOW_MODULE_TYPES.has(mod.type);
    if (!isStatic && !isSlow) {
      this._drawModuleSafe(ctx, mod, color, frame, palette);
      return;
    }
    const key = [
      this._moduleCacheKey(mod, color, palette),
      JSON.stringify(mod.options || {}), JSON.stringify(this.state.info || {}),
      this.engine.track?.name || '', this.engine.duration || 0,
    ].join('|');
    const width = Math.max(1, Math.round(mod.w));
    const height = Math.max(1, Math.round(mod.h));
    let layer = this.moduleLayers.get(mod.id);
    if (!layer || layer.width !== width || layer.height !== height) {
      layer = document.createElement('canvas');
      layer.width = width;
      layer.height = height;
      this.moduleLayers.set(mod.id, layer);
      this.moduleKeys.delete(mod.id);
    }
    const cadence = isStatic ? Infinity
      : (renderArchitecture === 'performance' ? 3 : (computeArchitecture === 'quality' ? 1 : 2));
    const due = this.moduleKeys.get(mod.id) !== key || (Number.isFinite(cadence) && this.layerFrame % cadence === 0);
    if (due) {
      const lctx = layer.getContext('2d', { alpha: true });
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, width, height);
      lctx.save();
      lctx.translate(-mod.x, -mod.y);
      this._drawModuleSafe(lctx, mod, color, frame, palette);
      lctx.restore();
      this.moduleKeys.set(mod.id, key);
    }
    ctx.drawImage(layer, mod.x, mod.y, mod.w, mod.h);
  }

  _reportModuleError(mod, err) {
    if (!this.moduleErrorLog) this.moduleErrorLog = new Set();
    const key = `${mod.id}:${mod.type}`;
    if (this.moduleErrorLog.has(key)) return;
    this.moduleErrorLog.add(key);
    console.error('[NEON//SCOPE] Module render failure:', mod.type, err);
  }

  _drawModuleSafe(ctx, mod, color, frame, palette, cardBody = null, extra = null) {
    try {
      return drawVisualModule(ctx, mod, color, {
        frame,
        settings: this.state.settings,
        states: this.states,
        engine: this.engine,
        midi: this.state.midi,
        midiMerged: this.state.midiMerged,
        midiLayers: this.state.midiLayers,
        midiBus: this.state.midiBus,
        modules: this.state.modules,
        drumBoard: this.state.drumBoard,
        timeSignature: resolveTimeSignature(this.state.info, this.state.midiMerged || this.state.midi),
        info: this.state.info,
        palette,
        cardBody,
        invalidate: () => this.invalidateModule(mod.id),
        ...(extra || {}),
      });
    } catch (err) {
      this._reportModuleError(mod, err);
      return null;
    }
  }

  /**
   * 汇总「模块动作」动画在 time 时刻的参数覆盖值。未定义的属性保持 NaN，
   * 由 _runtimeModule 回落到模块自身的静态值。
   */
  _runtimeOverrides(time) {
    const cues = this.state.animationCues;
    if (!Array.isArray(cues) || !cues.length) return null;
    let map = null;
    for (const cue of cues) {
      if (cue.type !== 'modfx') continue;
      const target = cue.params?.target;
      if (!target) continue;
      const duration = Number(cue.duration) || 0;
      const rel = Number(time) - Number(cue.time);
      if (!Number.isFinite(rel) || rel < -0.0001) continue;
      if (duration > 0 && rel > duration + 0.0001) continue;
      const p = cue.params || {};
      const num = (key) => (Number.isFinite(Number(p[key])) ? Number(p[key]) : NaN);
      const at = (prop) => automationValueAt(cue.keys?.[prop], Math.max(0, rel), num(prop));
      if (!map) map = new Map();
      map.set(target, {
        x: at('x'),
        y: at('y'),
        rotation: at('rotation'),
        opacity: at('opacity'),
        bgOpacity: at('bgOpacity'),
        chartOpacity: at('chartOpacity'),
      });
    }
    return map;
  }

  _runtimeModule(mod, overrides) {
    const r = {
      x: Number(mod.x) || 0,
      y: Number(mod.y) || 0,
      rotation: Number(mod.rotation) || 0,
      opacity: clamp(Number(mod.opacity ?? 1), 0, 1),
      bgOpacity: clamp(Number(mod.bgOpacity ?? 1), 0, 1),
      chartOpacity: clamp(Number(mod.chartOpacity ?? 1), 0, 1),
    };
    const ov = overrides?.get(mod.id);
    if (ov) {
      for (const key of Object.keys(ov)) {
        if (Number.isFinite(ov[key])) r[key] = ov[key];
      }
    }
    return r;
  }

  _nodeLayer(key, w, h) {
    let canvas = this.nodeLayers.get(key);
    if (!canvas) {
      canvas = document.createElement('canvas');
      this.nodeLayers.set(key, canvas);
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return canvas;
  }

  _compositeNodeLayer(ctx, layer, base, alpha, rotation, size) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    if (Math.abs(rotation) > 0.001) {
      ctx.translate(base.x + base.w / 2, base.y + base.h / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(layer, -size / 2, -size / 2, size, size);
    } else {
      ctx.drawImage(layer, base.x, base.y, base.w, base.h);
    }
    ctx.restore();
  }

  _drawModuleNode(ctx, mod, color, frame, palette, r, layered, renderArchitecture, computeArchitecture) {
    const gOp = clamp(r.opacity, 0, 1);
    const bgA = clamp(r.bgOpacity, 0, 1) * gOp;
    const chA = clamp(r.chartOpacity, 0, 1) * gOp;
    const rotation = Number(r.rotation) || 0;
    const rotated = Math.abs(rotation) > 0.001;
    const bx = Math.round(r.x);
    const by = Math.round(r.y);
    const moved = bx !== Math.round(mod.x) || by !== Math.round(mod.y);
    const base = moved ? { ...mod, x: bx, y: by } : mod;

    if (!rotated && bgA >= 0.999 && chA >= 0.999) {
      if (layered) this._drawModuleLayered(ctx, base, color, frame, palette, renderArchitecture, computeArchitecture);
      else this._drawModuleSafe(ctx, base, color, frame, palette);
      return;
    }

    const w = Math.max(1, Math.round(mod.w));
    const h = Math.max(1, Math.round(mod.h));
    const size = rotated ? Math.ceil(Math.hypot(w, h)) : 0;
    const layerW = rotated ? size : w;
    const layerH = rotated ? size : h;
    const ox = rotated ? Math.round((size - w) / 2) : 0;
    const oy = rotated ? Math.round((size - h) / 2) : 0;

    let body = null;
    const opaqueCard = base.bgOpacity === 1 ? base : { ...base, bgOpacity: 1 };
    if (bgA >= 0.999 && !rotated) {
      body = this._drawModuleSafe(ctx, opaqueCard, color, frame, palette, null, { pass: 'card' });
    } else if (bgA > 0.002) {
      // 卡片先画进独立图层（自身按完全不透明绘制），再由合成阶段套用
      // 「窗口透明度 × 全局透明度」。
      const layer = this._nodeLayer(`${mod.id}:card`, layerW, layerH);
      const lctx = layer.getContext('2d');
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, layerW, layerH);
      lctx.save();
      lctx.translate(ox - bx, oy - by);
      body = this._drawModuleSafe(lctx, opaqueCard, color, frame, palette, null, { pass: 'card' });
      lctx.restore();
      this._compositeNodeLayer(ctx, layer, base, bgA, rotation, size);
    } else {
      body = this._drawModuleSafe(ctx, { ...base, bgOpacity: 0 }, color, frame, palette, null, { pass: 'card' });
    }

    if (chA > 0.002) {
      if (!rotated && chA >= 0.999) {
        this._drawModuleSafe(ctx, base, color, frame, palette, body, { pass: 'content' });
      } else {
        const layer = this._nodeLayer(`${mod.id}:chart`, layerW, layerH);
        const lctx = layer.getContext('2d');
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.clearRect(0, 0, layerW, layerH);
        lctx.save();
        lctx.translate(ox - bx, oy - by);
        this._drawModuleSafe(lctx, base, color, frame, palette, body, { pass: 'content' });
        lctx.restore();
        this._compositeNodeLayer(ctx, layer, base, chA, rotation, size);
      }
    }
  }

  _drawAtmosphere(ctx, w, h, frame, s) {
    const energy = clamp(frame.energy, 0, 1.6);
    const accentRgb = hexToRgbSafe(s.accent);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this._particles) {
      p.x += p.vx * (0.3 + energy) * 0.6;
      p.y += p.vy * (0.3 + energy) * 0.6;
      if (p.y < -0.03) { p.y = 1.03; p.x = Math.random(); }
      if (p.x < -0.03) p.x = 1.03;
      if (p.x > 1.03) p.x = -0.03;
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(this.animClock * 0.8 + p.phase));
      const alpha = (0.06 + energy * 0.16) * twinkle;
      ctx.fillStyle = p.hue === 0
        ? `rgba(${accentRgb.r},${accentRgb.g},${accentRgb.b},${alpha})`
        : p.hue === 1
          ? `rgba(120,230,255,${alpha * 0.7})`
          : `rgba(255,235,245,${alpha * 0.6})`;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, p.r * (0.75 + energy * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawOverlayEffects(ctx, w, h, frame, s) {
    // Soft vignette.
    const v = ctx.createRadialGradient(w * 0.5, h * 0.46, h * 0.25, w * 0.5, h * 0.5, w * 0.72);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);

    if (s.scanlines) {
      ctx.save();
      ctx.globalAlpha = 0.035;
      ctx.fillStyle = '#000';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
      ctx.restore();
    }

    // Subtle edge frame.
    ctx.strokeStyle = rgbaSafe(s.accent, 0.14);
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  }

  _drawWatermark(ctx, w, h, frame) {
    const s = this.state.settings;
    ctx.save();
    ctx.font = '10px "Cascadia Code", "Consolas", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillText('NEON//SCOPE', w - 22, h - 24);
    ctx.font = '9px "Cascadia Code", "Consolas", monospace';
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    const tc = formatTC(frame.time, this._exportFps || 60);
    const label = `REC  ${tc}`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(7,3,10,.48)';
    ctx.fillRect(w - 22 - tw - 10, h - 48, tw + 10, 17);
    ctx.fillStyle = rgbaSafe(s.accent, 0.95);
    ctx.beginPath();
    ctx.arc(w - 22 - tw - 3, h - 39.5, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.fillText(label, w - 24, h - 36);
    ctx.restore();
  }

  screenshot() {
    return this.canvas.toDataURL('image/png');
  }
}

function hexToRgbSafe(hex) {
  const s = String(hex || '#ff4f8b').replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbaSafe(hex, a) {
  const c = hexToRgbSafe(hex);
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}
