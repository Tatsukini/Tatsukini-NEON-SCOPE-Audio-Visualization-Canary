// Copyright (C) 2026 Tatsukini
// js/app/theme-color.js — 预设布局应用 / 主题配色 / 界面缩放 / 颜色选择器
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, themeColorMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
import { extractCoverPalette } from '../palette.js';
export function themeColorMixin(ctx) {
  const { LAYOUT_PRESETS, hexToRgb, rgbToHex, mixHex, resolveThemeColors, luminance, normalizeHexInput, clamp, isHexColor, hexAlpha, withAlpha, rgba, safeStore, $, $$, SETTINGS_SYNC_KEY, clampByte, rgbToHsv, hsvToRgb } = ctx;
  return {
    _alignSelectedLeft() {
        const mod = this._selected();
        if (!mod) return;
        mod.x = 24;
        this.visualizer.syncOverlay();
        this._syncGeometryFields(mod);
        this._persist();
      },

    _applyPreset(name, silent = false) {
        const preset = LAYOUT_PRESETS[name];
        if (!preset) return;
        this.state.modules = preset.make();
        this.state.preset = name;
        this.state.selectedId = null;
        this.visualizer.states.clear();
        this.visualizer.select(null);
        this.visualizer.syncOverlay();
        this.visualizer._resize();
        this._renderLibrary();
        this._syncCanvasMeta();
        this._syncSelectionUI(null);
        $$('#settingsModal .preset-btn').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.preset === name);
        });
        this._persist();
        if (this._standaloneSettings) {
          try {
            const payload = { version: 1, settings: this.state.settings, keybinds: this.keybinds, layoutPreset: name };
            safeStore(SETTINGS_SYNC_KEY, JSON.stringify(payload));
            if (this._isNative) {
              window.chrome.webview.postMessage({
                action: 'settings-updated',
                settings: this.state.settings,
                keybinds: this.keybinds,
                layoutPreset: name,
              });
            }
          } catch { /* settings bridge is optional */ }
        }
        if (!silent) this._toast(`布局已切换 · ${preset.label}`);
      },

    _syncRangeTrackColor(bgHex = null) {
        const style = getComputedStyle(document.body);
        const raw = style.backgroundColor || '';
        const match = raw.match(/rgba?\(([^)]+)\)/i);
        let rgb = /^#[0-9a-fA-F]{6}$/.test(bgHex || '') ? [1, 3, 5].map((i) => parseInt(bgHex.slice(i, i + 2), 16)) : null;
        if (!rgb && match) {
          const parts = match[1].split(',').map((part) => Number(part.trim()));
          if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) rgb = parts.slice(0, 3);
        }
        let light = true;
        if (rgb) {
          const [r, g, b] = rgb;
          const luminanceValue = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          light = luminanceValue > 0.55;
        } else {
          light = document.body.dataset.uiShape === 'paper' || document.body.dataset.uiMode === 'light';
        }
        const root = document.documentElement;
        root.style.setProperty('--range-track', light ? 'rgba(24,18,40,.22)' : 'rgba(255,255,255,.16)');
        root.style.setProperty('--range-track-hover', light ? 'rgba(24,18,40,.30)' : 'rgba(255,255,255,.24)');
      },

    _applyUiMode(mode, { silent = false, noPersist = false } = {}) {
        const value = ['auto', 'dark', 'light'].includes(mode) ? mode : 'auto';
        this.state.settings.uiMode = value;
        // 实际生效的明暗由四色亮度决定，auto 时交给 _applyThemePalette
        this._syncRangeTrackColor();
        $$('#settingsModal [data-ui-mode-btn]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.uiModeBtn === value);
        });
        if (!noPersist) this._persist();
        if (!silent) {
          const label = value === 'dark' ? '深色模式' : value === 'light' ? '浅色模式' : '跟随主题';
          this._toast(`界面模式已切换 · ${label}`, 'info', 1300);
        }
      },

    _applyUiFont(font, { silent = false, noPersist = false } = {}) {
        const value = ['default', 'Bahnschrift', 'Segoe UI', 'Microsoft YaHei UI', 'Georgia', 'Arial', 'Times New Roman', 'Cascadia Code', 'Consolas'].includes(font)
          ? font : 'default';
        this.state.settings.uiFont = value;
        const root = document.documentElement;
        if (value === 'default') {
          root.style.removeProperty('--ui-font');
          document.body.classList.remove('ui-font-custom');
        } else {
          const stacks = {
            'Bahnschrift': '"Bahnschrift", "Microsoft YaHei UI", sans-serif',
            'Segoe UI': '"Segoe UI", "Microsoft YaHei UI", sans-serif',
            'Microsoft YaHei UI': '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
            'Georgia': 'Georgia, "Microsoft YaHei UI", serif',
            'Arial': 'Arial, "Microsoft YaHei UI", sans-serif',
            'Times New Roman': '"Times New Roman", "Microsoft YaHei UI", serif',
            'Cascadia Code': '"Cascadia Code", Consolas, monospace',
            'Consolas': 'Consolas, "Cascadia Code", monospace',
          };
          root.style.setProperty('--ui-font', stacks[value] || stacks.Bahnschrift);
          document.body.classList.add('ui-font-custom');
        }
        if (this.dom.uiFont) this.dom.uiFont.value = value;
        if (!noPersist) this._persist();
        if (!silent) this._toast(value === 'default' ? '已恢复默认字体' : `界面字体已切换 · ${value}`, 'info', 1800);
      },

    _applyUiTheme(theme, { silent = false, noPersist = false } = {}) {
        // 界面风格只负责「形状」，配色完全由四色方案决定
        const raw = String(theme || '');
        const value = ['catbot', 'aura', 'paper'].includes(raw) ? 'paper' : 'default';
        this.state.settings.uiTheme = value;
        document.body.dataset.uiShape = value;
        // 旧主题类（neon / vidi / catbot）的配色规则不再参与，避免盖掉四色
        document.body.dataset.uiTheme = 'base';
        this._syncRangeTrackColor();
        $$('#settingsModal .theme-card[data-ui-shape]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.uiShape === value);
        });
        if (!noPersist) this._persist();
        if (!silent) this._toast(`界面风格已切换 · ${value === 'paper' ? 'Paper' : 'Default'}`);
      },

    _applyUserPalette() {
        const s = this.state.settings;
        const bg = isHexColor(s.bgColor) ? s.bgColor : '#1a0b22';
        const accent = isHexColor(s.accent) ? s.accent : '#ff4f8b';
        const root = document.documentElement;
        const set = (name, value) => root.style.setProperty(name, value);
        set('--paper-bg', mixHex(bg, '#ffffff', 0.91));
        set('--paper-bg-2', mixHex(bg, '#ffffff', 0.86));
        set('--paper-head', mixHex(bg, '#ffffff', 0.83));
        set('--paper-panel', mixHex(bg, '#ffffff', 0.95));
        set('--paper-card', mixHex(bg, '#ffffff', 0.975));
        set('--paper-line', mixHex(bg, '#ffffff', 0.66));
        set('--paper-line-strong', mixHex(bg, '#ffffff', 0.5));
        set('--paper-accent-soft', mixHex(accent, '#ffffff', 0.8));
        set('--paper-accent-line', mixHex(accent, '#ffffff', 0.45));
        set('--paper-accent-contrast', luminance(mixHex(accent, '#ffffff', 0.45)) > 0.55 ? '#1d1630' : '#fff8fd');
        set('--ui-dark-bg', mixHex(bg, '#05030a', 0.74));
        set('--ui-dark-bg-2', mixHex(bg, '#08050d', 0.68));
        set('--ui-dark-head', mixHex(bg, '#0c0812', 0.64));
        set('--ui-dark-panel', mixHex(bg, '#0d0913', 0.62));
        set('--ui-dark-line', mixHex(bg, '#8d7a94', 0.24));
      },

    _resolveThemeColors(settings = this.state.settings) {
        return resolveThemeColors(settings);
      },

    _applyThemePalette({ silent = false, noPersist = false } = {}) {
        const colors = this._resolveThemeColors();
        const s = this.state.settings;
        s.themeChart = s.themeChartFollow === 'custom' ? colors.chart : s.themeChart;
        s.accent = colors.chart;
        this._applyAccent(colors.chart, s.accentAlpha, { silent: true, noPersist: true });
        // 自动明暗：由「窗口色」的亮度决定，浅底自动走浅色模式，深底走深色模式。
        // 手动在 界面 → 明暗模式 里指定 dark / light 时以手动为准。
        // WCAG 相对亮度：必须先把 sRGB 通道线性化，不能直接用加权平均
        const relLum = (hex) => {
          const { r, g, b } = hexToRgb(hex);
          const lin = (v) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const ratioTo = (a, b) => {
          const la = relLum(a);
          const lb = relLum(b);
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        };
        // 明暗与可读性以「底色」为准
        const bgLum = relLum(colors.bg);
        const autoMode = bgLum > 0.5 ? 'light' : 'dark';
        const mode = s.uiMode === 'light' || s.uiMode === 'dark' ? s.uiMode : autoMode;
        document.body.dataset.uiMode = mode;
        // 用户选的字符色对底色不足时换黑/白
        let textColor = colors.text;
        if (ratioTo(textColor, colors.bg) < 4.5) {
          textColor = bgLum > 0.5 ? '#141018' : '#f7eef3';
        }
        // 底色与面板色明暗相反时，把页面底色向面板靠拢到可读为止
        let bgColor = colors.bg;
        let guard = 0;
        while (ratioTo(textColor, bgColor) < 4.5 && guard < 20) {
          bgColor = mixHex(bgColor, colors.window, 0.12);
          guard += 1;
        }
        const root = document.documentElement;
        const set = (name, value) => root.style.setProperty(name, value);
        set('--bg', bgColor);
        set('--bg-2', mixHex(bgColor, colors.window, 0.25));
        set('--panel', colors.window);
        set('--panel-2', mixHex(colors.window, colors.bg, 0.18));
        set('--panel-3', mixHex(colors.window, colors.bg, 0.32));
        set('--text', textColor);
        // 二三级文字设最小对比度：暗底上小字不会糊成一片
        const contrastRatio = (a, b) => ratioTo(a, b);
        const readable = (base, bg, target, start) => {
          let mix = start;
          let color = mixHex(base, bg, mix);
          while (mix > 0.02 && contrastRatio(color, bg) < target) {
            mix -= 0.06;
            color = mixHex(base, bg, mix);
          }
          return color;
        };
        set('--muted', readable(textColor, colors.bg, 5.0, 0.46));
        set('--dim', readable(textColor, colors.bg, 3.4, 0.68));
        const textRgb = hexToRgb(textColor);
        set('--line', mode === 'light'
          ? `rgba(0, 0, 0, 0.14)`
          : `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.12)`);
        if (this.dom.themeBg) this._setColorInputValue(this.dom.themeBg, colors.bg);
        if (this.dom.themeWindow) this._setColorInputValue(this.dom.themeWindow, colors.window);
        if (this.dom.themeText) this._setColorInputValue(this.dom.themeText, colors.text);
        if (this.dom.themeChart) this._setColorInputValue(this.dom.themeChart, s.themeChart);
        if (this.dom.themeChartFollow) this.dom.themeChartFollow.value = s.themeChartFollow;
        this._syncRangeTrackColor(colors.bg);
        this.visualizer?.applyBackgroundSettings();
        this._emitPluginEvent('theme', {
          accent: s.accent,
          palette: { bg: colors.bg, window: colors.window, text: colors.text, chart: colors.chart },
        });
        if (!noPersist) this._persist();
        if (!silent) this._toast('界面四色已更新', 'info', 1600);
      },

    _setThemeColor(key, value) {
        if (!isHexColor(value)) return;
        if (key === 'themeChart') this.state.settings.themeChartFollow = 'custom';
        this.state.settings[key] = normalizeHexInput(value, this.state.settings[key]);
        this._applyThemePalette({ silent: true });
      },

    _setColorInputValue(input, color) {
        if (!input) return;
        const value = normalizeHexInput(color, '#FF4F8B');
        input.value = value.slice(0, 7);
        input.dataset.color8 = value;
        const alpha = hexAlpha(value);
        input.title = `${value.slice(0, 7).toUpperCase()} · ${Math.round(alpha * 100)}%`;
    },

    _renderCoverPalettePreview() {
        const el = this.dom.coverPalettePreview;
        if (!el) return;
        const colors = Array.isArray(this._coverPalette) ? this._coverPalette : [];
        if (!colors.length) {
            el.innerHTML = '<span class="cover-palette-empty">COVER → PALETTE</span>';
            return;
        }
        el.innerHTML = colors.map((c) => `<button type="button" data-cover-color="${c}" title="把 ${c} 设为图表 / 强调色" style="background:${c}"></button>`).join('');
    },

    async _applyCoverPalette() {
        const cover = this.state.info?.cover;
        if (!cover) {
            this._toast('还没有封面：先到「歌曲信息」里选择一张封面图片', 'error', 4200);
            return;
        }
        this._toast('正在从封面提取配色…', 'info', 1400);
        const colors = await extractCoverPalette(cover, 5);
        if (!Array.isArray(colors) || !colors.length) throw new Error('没有提取到可用颜色');
        this._coverPalette = colors;
        const s = this.state.settings;
        const accent = colors[0];
        const dark = colors.reduce((best, c) => (luminance(c) < luminance(best) ? c : best), accent);
        // 背景取主色压暗到近黑；窗口略染强调色；文字近白、轻微染色
        const bg = mixHex(dark, '#060309', 0.82);
        const windowColor = mixHex(bg, accent, 0.16);
        const text = mixHex('#ffffff', accent, 0.12);
        // 强调色太暗或太亮时向可读区间拉一点
        let chart = accent;
        if (luminance(chart) < 0.2) chart = mixHex(chart, '#ffffff', 0.34);
        else if (luminance(chart) > 0.82) chart = mixHex(chart, '#000000', 0.24);
        s.themeChartFollow = 'custom';
        s.themeBg = normalizeHexInput(bg, s.themeBg);
        s.themeWindow = normalizeHexInput(windowColor, s.themeWindow);
        s.themeText = normalizeHexInput(text, s.themeText);
        s.themeChart = normalizeHexInput(chart, s.themeChart);
        this._renderCoverPalettePreview();
        this._applyThemePalette({ silent: true });
        this._persist();
        this._toast(`已从封面提取 ${colors.length} 色并应用到四色主题`, 'success', 3600);
    },

    _applyAccent(hex, alpha = this.state.settings.accentAlpha ?? 1, { silent = false, noPersist = false } = {}) {
        const value = normalizeHexInput(hex);
        const a = clamp(Number(alpha), 0, 1) * hexAlpha(value);
        this.state.settings.accent = value;
        this.state.settings.accentAlpha = Number.isFinite(a) ? a : 1;
        // The palette derives accent from themeChart on every launch, so a user
        // pick must also become the custom chart color or it resets on restart.
        if (!silent && !noPersist) {
          this.state.settings.themeChartFollow = 'custom';
          this.state.settings.themeChart = value;
          if (this.dom.themeChartFollow) this.dom.themeChartFollow.value = 'custom';
          if (this.dom.themeChart) this._setColorInputValue(this.dom.themeChart, value);
        }
        const rgb = hexToRgb(value);
        const rgbaValue = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${this.state.settings.accentAlpha})`;
        const root = document.documentElement;
        root.style.setProperty('--accent', rgbaValue);
        root.style.setProperty('--accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
        root.style.setProperty('--accent-solid', value);
        root.style.setProperty('--accent-contrast', luminance(value) > 0.4 ? '#160a12' : '#fff7fa');
        this._applyUserPalette();
        if (this.dom.footerAccentHex) {
          this.dom.footerAccentHex.textContent = `${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`;
        }
        if (this.dom.footerAccentDot) {
          this.dom.footerAccentDot.style.background = rgbaValue;
        }
        if (this.dom.accentSwatch) {
          this.dom.accentSwatch.style.setProperty('--swatch', rgbaValue);
        }
        if (this.dom.accentValue) {
          this.dom.accentValue.textContent = `${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`;
        }
        this.visualizer.applyBackgroundSettings();
        this._refreshBgPreview(true);
        if (this._selected()) this._syncSelectionUI();
        if (!noPersist) this._persist();
        if (!silent) {
          this._toast(`主题色已更新 · ${value.toUpperCase()} · ${Math.round(this.state.settings.accentAlpha * 100)}%`);
        }
      },

    _syncAccentInputs() {
        const value = this.state.settings.accent;
        const alpha = this.state.settings.accentAlpha ?? 1;
        const rgb = hexToRgb(value);
        const rgbaValue = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
        if (this.dom.accentSwatch) this.dom.accentSwatch.style.setProperty('--swatch', rgbaValue);
        if (this.dom.accentValue) this.dom.accentValue.textContent = `${value.toUpperCase()} · ${Math.round(alpha * 100)}%`;
        if (this.dom.footerAccentHex) this.dom.footerAccentHex.textContent = `${value.toUpperCase()} · ${Math.round(alpha * 100)}%`;
        if (this.dom.footerAccentDot) this.dom.footerAccentDot.style.background = rgbaValue;
      },

    _setUiScale(value, { silent = false, noPersist = false } = {}) {
        const scale = clamp(Math.round(Number(value) || 100), 70, 150);
        this.state.settings.uiScale = scale;
        const root = document.getElementById('ui-root');
        if (root) {
          root.style.width = `${10000 / scale}%`;
          root.style.height = `${10000 / scale}%`;
          root.style.transform = `scale(${scale / 100})`;
        }
        // vw/vh 不受 transform 影响：弹窗等按视口计算的尺寸要除以缩放系数，否则会被裁掉
        document.documentElement.style.setProperty('--ui-inv', String(100 / scale));
        if (this.dom.uiScale) this.dom.uiScale.value = String(scale);
        if (this.dom.uiScaleOut) this.dom.uiScaleOut.textContent = `${scale}%`;
        if (this.dom.footerUiScale) this.dom.footerUiScale.textContent = `${scale}%`;
        if (this.dom.settingsZoom) this.dom.settingsZoom.textContent = `UI ${scale}%`;
        this._applyResponsiveUI();
        setTimeout(() => {
          this.visualizer?._resize();
          this._syncSubpanelResizers?.();
        }, 30);
        if (!noPersist) this._persist();
        if (!silent) this._toast(`界面缩放 · ${scale}%`);
      },

    _applyResponsiveUI() {
        const root = document.getElementById('ui-root');
        if (!root) return;
        const scale = (this.state.settings.uiScale || 100) / 100;
        const effectiveWidth = window.innerWidth / scale;
        const effectiveHeight = window.innerHeight / scale;
        root.classList.toggle('ui-compact', effectiveWidth < 1280);
        root.classList.toggle('ui-tight', effectiveWidth < 1120);
        root.classList.toggle('ui-ultra', effectiveWidth < 960);
        root.classList.toggle('ui-short', effectiveHeight < 720);
        root.dataset.effectiveWidth = String(Math.round(effectiveWidth));
      },

    _pickerTargetIs(target) {
        return this._colorTarget === target;
      },

    _openColorPicker(target, options = {}) {
        const mod = this._selected();
        if (target === 'module' && !mod) return;
        let color = this.state.settings.accent;
        let alpha = this.state.settings.accentAlpha ?? 1;
        if (options.color) {
          color = options.color;
          alpha = options.alpha ?? hexAlpha(color);
        } else if (target === 'module') {
          color = mod.color || this.state.settings.accent;
          alpha = mod.color ? (mod.colorAlpha ?? 1) : (this.state.settings.accentAlpha ?? 1);
        } else if (target === 'background') {
          color = this.state.settings.bgColor;
          alpha = this.state.settings.bgColorAlpha ?? 1;
        }
        this._colorTarget = target;
        this._colorApply = typeof options.apply === 'function' ? options.apply : null;
        this._loadPickerFromColor(color, alpha);
        this._openModal('color');
        this._renderColorField();
        this._syncColorPickerUI();
      },

    _loadPickerFromColor(hex, alpha = 1) {
        const value = normalizeHexInput(hex);
        const rgb = hexToRgb(value);
        const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        this._picker = {
          h: hsv.h,
          s: hsv.s,
          v: hsv.v,
          a: clamp(Number(alpha), 0, 1),
          hex: value,
        };
      },

    _pickerRgb() {
        return hsvToRgb(this._picker.h, this._picker.s, this._picker.v);
      },

    _syncColorPickerUI() {
        const d = this.dom;
        if (!d.colorField) return;
        const rgb = this._pickerRgb();
        const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
        this._picker.hex = hex;
        const a = this._picker.a;
        const rgbaValue = `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
        d.hueSlider.value = String(Math.round(this._picker.h));
        d.hueOut.textContent = `${Math.round(this._picker.h)}°`;
        d.alphaSlider.value = String(Math.round(a * 100));
        d.alphaOut.textContent = `${Math.round(a * 100)}%`;
        d.alphaSlider.style.background = `linear-gradient(90deg, rgba(${rgb.r},${rgb.g},${rgb.b},0), ${hex})`;
        d.colorR.value = rgb.r;
        d.colorG.value = rgb.g;
        d.colorB.value = rgb.b;
        d.colorA.value = Math.round(a * 100);
        d.colorHexLabel.textContent = hex;
        d.colorRgbaLabel.textContent = rgbaValue;
        d.colorPreview.style.setProperty('--swatch', rgbaValue);
        d.colorFieldCursor.style.left = `${this._picker.s * 100}%`;
        d.colorFieldCursor.style.top = `${(1 - this._picker.v) * 100}%`;
      },

    _renderColorField() {
        const canvas = this.dom.colorField;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;
        const pure = hsvToRgb(this._picker.h, 1, 1);
        ctx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`;
        ctx.fillRect(0, 0, w, h);
        const white = ctx.createLinearGradient(0, 0, w, 0);
        white.addColorStop(0, 'rgba(255,255,255,1)');
        white.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = white;
        ctx.fillRect(0, 0, w, h);
        const black = ctx.createLinearGradient(0, 0, 0, h);
        black.addColorStop(0, 'rgba(0,0,0,0)');
        black.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = black;
        ctx.fillRect(0, 0, w, h);
      },

    _bindColorPickerUI() {
        const d = this.dom;
        const setFromField = (e) => {
          const rect = d.colorFieldWrap.getBoundingClientRect();
          this._picker.s = clamp((e.clientX - rect.left) / rect.width, 0, 1);
          this._picker.v = 1 - clamp((e.clientY - rect.top) / rect.height, 0, 1);
          this._syncColorPickerUI();
        };
        let dragging = false;
        d.colorFieldWrap.addEventListener('pointerdown', (e) => {
          dragging = true;
          d.colorFieldWrap.setPointerCapture?.(e.pointerId);
          setFromField(e);
          e.preventDefault();
        });
        d.colorFieldWrap.addEventListener('pointermove', (e) => {
          if (dragging) setFromField(e);
        });
        const stop = (e) => {
          dragging = false;
          try { d.colorFieldWrap.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
        };
        d.colorFieldWrap.addEventListener('pointerup', stop);
        d.colorFieldWrap.addEventListener('pointercancel', stop);
        d.hueSlider.addEventListener('input', () => {
          this._picker.h = Number(d.hueSlider.value);
          this._renderColorField();
          this._syncColorPickerUI();
        });
        d.alphaSlider.addEventListener('input', () => {
          this._picker.a = clamp(Number(d.alphaSlider.value) / 100, 0, 1);
          this._syncColorPickerUI();
        });
        const readRgb = () => {
          this._picker.h = this._picker.h;
          const rgb = {
            r: clampByte(d.colorR.value),
            g: clampByte(d.colorG.value),
            b: clampByte(d.colorB.value),
          };
          const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
          this._picker.s = hsv.s;
          this._picker.v = hsv.v;
          this._picker.h = hsv.h;
          this._renderColorField();
          this._syncColorPickerUI();
        };
        for (const input of [d.colorR, d.colorG, d.colorB]) input.addEventListener('change', readRgb);
        d.colorA.addEventListener('change', () => {
          this._picker.a = clamp(Number(d.colorA.value) / 100, 0, 1);
          this._syncColorPickerUI();
        });
        d.colorApplyBtn.addEventListener('click', () => {
          const rgb = this._pickerRgb();
          const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
          const alpha = clamp(this._picker.a, 0, 1);
          const apply = this._colorApply;
          this._colorApply = null;
          if (apply) {
            apply(hex, alpha);
          } else if (this._colorTarget === 'accent') {
            this._applyAccent(hex, alpha);
          } else if (this._colorTarget === 'module') {
            const mod = this._selected();
            if (mod) {
              mod.color = hex;
              mod.colorAlpha = alpha;
              this._syncSelectionUI();
              this._persist();
            }
          } else if (this._colorTarget === 'background') {
            this.state.settings.bgColor = hex;
            this.state.settings.bgColorAlpha = alpha;
            this.state.settings.bgMode = 'color';
            this._applyUserPalette();
            this._syncBgModeUI();
            this._syncBgColorUI();
            this.visualizer.applyBackgroundSettings();
            this._refreshBgPreview(true);
            this._persist();
          }
          this._closeModal('color');
        });
      },

    _bindAlphaColorInputs() {
        const pick = (target) => {
          if (!target?.closest) return null;
          const direct = target.closest('input[type="color"]');
          if (direct) return direct;
          const label = target.closest('label');
          return label?.querySelector('input[type="color"]') || null;
        };
        document.addEventListener('click', (e) => {
          const input = pick(e.target);
          if (!input || this.state.exporting) return;
          e.preventDefault();
          e.stopPropagation();
        }, true);
        document.addEventListener('pointerdown', (e) => {
          const input = pick(e.target);
          if (!input || this.state.exporting) return;
          e.preventDefault();
          e.stopPropagation();
          const current = input.dataset.color8 || input.value || '#FF4F8B';
          this._openColorPicker('custom', {
            color: current,
            alpha: hexAlpha(current),
            apply: (hex, alpha) => {
              const value = withAlpha(hex, alpha);
              this._setColorInputValue(input, value);
              input.dispatchEvent(new Event('input', { bubbles: true }));
              input.dispatchEvent(new Event('change', { bubbles: true }));
            },
          });
        }, true);
      },

    _colorInputAttrs(value, fallback = '#FF4F8B', label = '') {
        const full = isHexColor(value) ? normalizeHexInput(value, fallback) : normalizeHexInput(fallback, '#FF4F8B');
        const alpha = hexAlpha(full);
        const alphaText = `${full.slice(0, 7)} · ${Math.round(alpha * 100)}%`;
        const title = label ? `${label} · ${alphaText}` : alphaText;
        return `value="${full.slice(0, 7)}" data-color8="${full}" title="${title}"`;
      },

  };
}
