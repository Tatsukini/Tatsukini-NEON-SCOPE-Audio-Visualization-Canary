// Copyright (C) 2026 Tatsukini
// js/app/action-builder.js — 动画动作构建器（字段表单 / 生成动作文本 / 插入）
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, actionBuilderMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function actionBuilderMixin(ctx) {
  const { MODULE_DEFS, clamp, t, $, formatCueTime, parseAnimationScript, serializeAnimationCues } = ctx;
  return {
    _actionArg(value) {
        const raw = String(value ?? '').trim().replace(/\r\n?/g, '\n');
        if (!raw) return '""';
        if (/^[^\s"']+$/.test(raw)) return raw;
        return `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
      },

    _openActionBuilder(type = 'effect', cue = null, atTime = null) {
        if (!this.dom.actionBuilderModal) return;
        if (cue && !['bpm', 'color', 'genre', 'effect', 'intro', 'text', 'subtitle', 'mash', 'batch', 'modfx'].includes(cue.type)) {
          this._toast('该旧动作请在动画脚本区直接编辑', 'info');
          return;
        }
        this._editingCueId = cue?.id || null;
        if (this.dom.actionBuilderTitle) this.dom.actionBuilderTitle.textContent = cue ? '编辑动作' : '添加动作';
        if (this.dom.actionBuilderInsert) this.dom.actionBuilderInsert.textContent = cue ? '更新动作' : '插入动作';
        this.dom.actionBuilderType.value = type;
        const time = cue ? cue.time : (Number.isFinite(atTime) ? atTime : this.audio.getTime() || 0);
        this.dom.actionBuilderTime.value = formatCueTime(time);
        this._renderActionBuilderFields();
        if (cue) this._fillActionBuilderFromCue(cue);
        this._captureActionBuilderSnapshot();
        this._openModal('action');
        requestAnimationFrame(() => {
          this.dom.actionBuilderTime.focus();
          this.dom.actionBuilderTime.select();
        });
      },

    _fillActionBuilderFromCue(cue) {
        const p = cue.params || {};
        const set = (name, value) => {
          const el = this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`);
          if (el && value !== undefined && value !== null) el.value = String(value);
        };
        if (cue.type === 'bpm') set('bpm', p.bpm ?? cue.value);
        if (cue.type === 'color') {
          for (const slot of ['bg', 'primary', 'accent', 'ink']) set(slot, p[slot]);
          set('chartFollow', p.chartFollow || 'custom');
          set('duration', cue.duration);
          set('fadeIn', p.fadeIn ?? 0.35);
          set('fadeOut', p.fadeOut ?? 0.35);
        }
        if (cue.type === 'genre') set('genre', p.name || cue.value);
        if (cue.type === 'effect') {
          set('effect', p.effect || 'blur');
          set('duration', cue.duration);
          set('amount', p.amount ?? 35);
          set('split', p.split || 'rg');
          set('direction', p.direction ?? 0);
          set('jitter', p.jitter ?? 45);
          set('tear', p.tear ?? 25);
          set('noise', p.noise ?? 18);
          set('scan', p.scan ?? 30);
          set('border', p.border ?? 20);
          set('sensitivity', p.sensitivity ?? 100);
        }
        if (cue.type === 'intro') {
          set('duration', cue.duration);
          set('blur', p.blur ?? 35);
        }
        if (cue.type === 'text' || cue.type === 'subtitle') {
          set('text', p.text || cue.value);
          set('duration', cue.duration);
          set('x', p.x ?? 0);
          set('y', p.y ?? (cue.type === 'subtitle' ? 360 : 0));
          set('size', p.size ?? (cue.type === 'subtitle' ? 26 : 86));
          set('fadeIn', p.fadeIn ?? 0.35);
          set('fadeOut', p.fadeOut ?? 0.35);
          set('lineGap', p.lineGap ?? 8);
          set('scaleX', p.scaleX ?? 100);
          set('scaleY', p.scaleY ?? 100);
          set('role', p.role || 'main');
        }
        if (cue.type === 'mash') {
          set('title', p.title || cue.value);
          set('author', p.author || 'Artist');
          set('origin', p.origin || 'Origin');
          set('hold', cue.duration);
          set('x', p.x ?? 0);
          set('y', p.y ?? 0);
          set('sizeTitle', p.sizeTitle ?? 38);
          set('sizeAuthor', p.sizeAuthor ?? 15);
          set('sizeOrigin', p.sizeOrigin ?? 10);
          set('scaleX', p.scaleX ?? 100);
          set('scaleY', p.scaleY ?? 100);
        }
        if (cue.type === 'batch') {
          set('batch', p.batch || cue.value);
          set('split', p.split ? 'true' : 'false');
          set('role', p.role || 'main');
          set('x', p.x ?? 0.5);
          set('y', p.y ?? 0.95);
        }
        if (cue.type === 'modfx') {
          set('target', p.target || '');
          set('x', p.x ?? 0);
          set('y', p.y ?? 0);
          set('rotation', p.rotation ?? 0);
          set('opacity', p.opacity ?? 1);
          set('bgOpacity', p.bgOpacity ?? 1);
          set('chartOpacity', p.chartOpacity ?? 1);
          set('duration', cue.duration);
        }
        this._updateActionBuilderPreview();
      },

    _closeActionBuilder() {
        this._editingCueId = null;
        this._closeModal('action');
      },

    _actionField(name, label, { type = 'text', value = '', placeholder = '', wide = false, min = '', max = '', step = '' } = {}) {
        return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
          <input data-action-field="${name}" type="${type}" value="${String(value).replace(/"/g, '&quot;')}" placeholder="${placeholder}" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''} ${step !== '' ? `step="${step}"` : ''} />
        </label>`;
      },

    _actionPager() {
        return `<div class="action-builder-pager">
          <button type="button" data-action-page-btn="prev" title="上一页">&lt;</button>
          <button type="button" data-action-page-btn="1" class="active">1</button>
          <button type="button" data-action-page-btn="2">2</button>
          <button type="button" data-action-page-btn="next" title="下一页">&gt;</button>
        </div>`;
      },

    _actionTextarea(name, label, value, { rows = 3, wide = true } = {}) {
        const text = String(value ?? '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
        return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
          <textarea data-action-field="${name}" rows="${rows}" spellcheck="false">${text}</textarea>
        </label>`;
      },

    _actionSelect(name, label, options, value, { wide = false } = {}) {
        const html = options.map((opt) => {
          const [val, text] = Array.isArray(opt) ? opt : [opt, opt];
          return `<option value="${val}" ${String(val) === String(value) ? 'selected' : ''}>${text}</option>`;
        }).join('');
        return `<label class="action-builder-field ${wide ? 'action-builder-wide' : ''}"><span>${label}</span>
          <select data-action-field="${name}">${html}</select>
        </label>`;
      },

    _captureActionBuilderSnapshot() {
        this._actionBuilderSnapshot = {};
        for (const el of this.dom.actionBuilderFields.querySelectorAll('[data-action-field]')) {
          this._actionBuilderSnapshot[el.dataset.actionField] = el.value;
        }
      },

    _setActionBuilderPage(page) {
        const pages = [...this.dom.actionBuilderFields.querySelectorAll('[data-action-page-index]')];
        if (!pages.length) return;
        const max = pages.length;
        const next = page === 'prev' ? Math.max(1, (this._actionBuilderPage || 1) - 1)
          : page === 'next' ? Math.min(max, (this._actionBuilderPage || 1) + 1)
            : clamp(Number(page) || 1, 1, max);
        this._actionBuilderPage = next;
        for (const el of pages) {
          el.classList.toggle('hidden', Number(el.dataset.actionPageIndex) !== next);
        }
        for (const btn of this.dom.actionBuilderFields.querySelectorAll('[data-action-page-btn]')) {
          const value = btn.dataset.actionPageBtn;
          btn.classList.toggle('active', value === String(next));
        }
      },

    async _resetActionBuilderFields() {
        if (!this._actionBuilderSnapshot) return;
        const confirmed = await this._showConfirm('是否将所有参数恢复为设置前的状态');
        if (!confirmed) return;
        for (const el of this.dom.actionBuilderFields.querySelectorAll('[data-action-field]')) {
          const value = this._actionBuilderSnapshot[el.dataset.actionField];
          if (value !== undefined) el.value = value;
        }
        this._setActionBuilderPage(1);
        this._updateActionBuilderPreview();
      },

    _renderActionBuilderFields() {
        const type = this.dom.actionBuilderType.value || 'effect';
        const d = this.dom.actionBuilderFields;
        const palette = this._resolveThemeColors();
        const colors = {
          bg: palette.bg,
          primary: palette.window,
          accent: palette.text,
          ink: palette.chart,
          chartFollow: this.state.settings.themeChartFollow || 'custom',
        };
        let body = '';
        if (type === 'bpm') {
          body = this._actionField('bpm', 'BPM', { type: 'number', value: '180', min: 1, max: 999, step: '0.01', wide: true });
        } else if (type === 'color') {
          body = [
            this._actionField('bg', '背景色', { value: colors.bg }),
            this._actionField('primary', '窗口颜色', { value: colors.primary }),
            this._actionField('accent', '字符颜色', { value: colors.accent }),
            this._actionField('ink', '图表颜色', { value: colors.ink }),
            this._actionSelect('chartFollow', '跟随颜色', [
              ['custom', '自定义图表颜色'],
              ['bg', '跟随背景色'],
              ['primary', '跟随窗口颜色'],
              ['accent', '跟随字符颜色'],
            ], colors.chartFollow),
            this._actionField('duration', '持续', { type: 'number', value: '0', min: 0, step: '0.1' }),
            this._actionField('fadeIn', '颜色淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            this._actionField('fadeOut', '颜色淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            `<button class="mini-action action-builder-use-colors" data-action-use-colors type="button">使用当前 UI 配色</button>`,
          ].join('');
        } else if (type === 'genre') {
          body = this._actionField('genre', 'Genre', { value: this.state.info.genre || 'Drum & Bass', wide: true });
        } else if (type === 'effect') {
          body = [
            this._actionSelect('effect', '特效', ['blur', 'motion-blur', 'exposure', 'glow', 'chroma-shake', 'shake-x', 'shake-y', 'shake-zoom'], 'blur'),
            this._actionField('duration', '持续', { type: 'number', value: '1', min: 0.01, step: 'any' }),
            this._actionField('amount', '强度', { type: 'number', value: '35', min: 0, max: 100, step: 1 }),
            `<p class="action-builder-note">0–100；shake-* 的 duration 是单次摆动长度。</p>`,
            `<div class="action-builder-page-group" data-action-chroma>
              <p class="action-builder-note">色差震动参数：</p>
              ${this._actionSelect('split', '分离通道', [['rg', '红 / 青'], ['rb', '红 / 蓝'], ['gb', '绿 / 蓝']], 'rg')}
              ${this._actionField('direction', '色差方向（度）', { type: 'number', value: '0', min: -360, max: 360, step: 1 })}
              ${this._actionField('jitter', '抖动频率', { type: 'number', value: '45', min: 0, max: 100, step: 1 })}
              ${this._actionField('tear', '撕裂强度', { type: 'number', value: '25', min: 0, max: 100, step: 1 })}
              ${this._actionField('noise', '噪点密度', { type: 'number', value: '18', min: 0, max: 100, step: 1 })}
              ${this._actionField('scan', '扫描线', { type: 'number', value: '30', min: 0, max: 100, step: 1 })}
              ${this._actionField('border', '边框抖动', { type: 'number', value: '20', min: 0, max: 100, step: 1 })}
              ${this._actionField('sensitivity', '随音频敏感度', { type: 'number', value: '100', min: 0, max: 300, step: 1 })}
            </div>`,
          ].join('');
        } else if (type === 'intro') {
          body = [
            this._actionField('duration', '持续', { type: 'number', value: '5', min: 0.1, step: 0.1 }),
            this._actionField('blur', 'Blur', { type: 'number', value: '35', min: 0, max: 100, step: 1 }),
          ].join('');
        } else if (type === 'text') {
          body = [
            this._actionField('text', '文字', { value: 'Text overlay', wide: true }),
            this._actionField('duration', '持续', { type: 'number', value: '3', min: 0.1, step: 0.1 }),
            this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
            this._actionField('y', 'Y（绝对）', { type: 'number', value: '0', step: 1 }),
            this._actionField('size', '大小', { type: 'number', value: '86', min: 12, step: 1 }),
            this._actionField('fadeIn', '淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            this._actionField('fadeOut', '淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            `<p class="action-builder-note">X / Y 为绝对像素偏移，0 / 0 是画面正中心。</p>`,
          ].join('');
        } else if (type === 'subtitle') {
          const page1 = [
            this._actionTextarea('text', '字幕文字（可换行）', 'Subtitle line', { rows: 3 }),
            this._actionField('duration', '持续', { type: 'number', value: '4', min: 0.1, step: 0.1 }),
            this._actionField('size', '字号', { type: 'number', value: '26', min: 8, max: 200, step: 1 }),
            this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
            this._actionField('y', 'Y（绝对）', { type: 'number', value: '360', step: 1 }),
            this._actionField('fadeIn', '淡入', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            this._actionField('fadeOut', '淡出', { type: 'number', value: '0.35', min: 0, step: 0.05 }),
            this._actionField('lineGap', '行间距', { type: 'number', value: '8', min: 0, step: 1 }),
          ].join('');
          const page2 = [
            this._actionField('scaleX', '横向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
            this._actionField('scaleY', '纵向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
            this._actionSelect('role', '字幕角色', ['main', 'sub'], 'main'),
            `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
          ].join('');
          body = `
            <div class="action-builder-page" data-action-page-index="1">${page1}</div>
            <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
            ${this._actionPager()}`;
        } else if (type === 'mash') {
          const page1 = [
            this._actionField('title', '标题', { value: 'Title', wide: true }),
            this._actionField('author', '作者', { value: 'Artist' }),
            this._actionField('origin', '来源', { value: 'Origin' }),
            this._actionField('hold', '保留', { type: 'number', value: '3', min: 0.1, step: 0.1 }),
            this._actionField('x', 'X（绝对）', { type: 'number', value: '0', step: 1 }),
            this._actionField('y', 'Y（绝对）', { type: 'number', value: '0', step: 1 }),
          ].join('');
          const page2 = [
            this._actionField('sizeTitle', '标题字号', { type: 'number', value: '38', min: 6, max: 240, step: 1 }),
            this._actionField('sizeAuthor', '作者字号', { type: 'number', value: '15', min: 6, max: 240, step: 1 }),
            this._actionField('sizeOrigin', '来源字号', { type: 'number', value: '10', min: 6, max: 240, step: 1 }),
            this._actionField('scaleX', '横向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
            this._actionField('scaleY', '纵向延展（%）', { type: 'number', value: '100', min: 20, max: 400, step: 1 }),
            `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
          ].join('');
          body = `
            <div class="action-builder-page" data-action-page-index="1">${page1}</div>
            <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
            ${this._actionPager()}`;
        } else if (type === 'batch') {
          body = [
            this._actionField('batch', '动作组名称', { value: 'batch-name', wide: true }),
            this._actionSelect('split', '拆分子幕', ['false', 'true'], 'false'),
            this._actionSelect('role', '字幕角色', ['main', 'sub'], 'main'),
            this._actionField('x', 'X', { type: 'number', value: '0.5', step: 0.01 }),
            this._actionField('y', 'Y', { type: 'number', value: '0.95', step: 0.01 }),
            `<p class="action-builder-note">动作组需先在动画脚本中定义；这里生成 call 调用。</p>`,
          ].join('');
        } else if (type === 'modfx') {
          const mods = (this.state.modules || []).filter((m) => MODULE_DEFS[m.type]);
          const options = mods.map((m) => [m.id, `${MODULE_DEFS[m.type].name}${m.title ? ` · ${m.title}` : ''}`]);
          const selected = mods.some((m) => m.id === this.state.selectedId) ? this.state.selectedId : (options[0]?.[0] || '');
          const target = mods.find((m) => m.id === selected) || null;
          const page1 = [
            this._actionSelect('target', '目标模块', options.length ? options : [['none', '（当前没有模块）']], selected, { wide: true }),
            this._actionField('x', 'X 坐标', { type: 'number', value: String(target?.x ?? 0), min: 0, max: 1920, step: 1 }),
            this._actionField('y', 'Y 坐标', { type: 'number', value: String(target?.y ?? 0), min: 0, max: 1080, step: 1 }),
            this._actionField('rotation', '旋转（度）', { type: 'number', value: String(target?.rotation ?? 0), min: -180, max: 180, step: 1 }),
            `<p class="action-builder-note">坐标是舞台绝对坐标（1920 × 1080）。关键帧管理器里可以对坐标、旋转、三种透明度分别打点。</p>`,
          ].join('');
          const page2 = [
            this._actionField('opacity', '全局透明度（0–1）', { type: 'number', value: String(target?.opacity ?? 1), min: 0, max: 1, step: 0.01 }),
            this._actionField('bgOpacity', '窗口透明度（0–1）', { type: 'number', value: String(target?.bgOpacity ?? 1), min: 0, max: 1, step: 0.01 }),
            this._actionField('chartOpacity', '图表透明度（0–1）', { type: 'number', value: String(target?.chartOpacity ?? 1), min: 0, max: 1, step: 0.01 }),
            this._actionField('duration', '持续（0 = 常驻）', { type: 'number', value: '0', min: 0, step: 0.1 }),
            `<button class="mini-action action-builder-reset" data-action-reset type="button">恢复为原本设置</button>`,
          ].join('');
          body = `
            <div class="action-builder-page" data-action-page-index="1">${page1}</div>
            <div class="action-builder-page hidden" data-action-page-index="2">${page2}</div>
            ${this._actionPager()}`;
        }
        d.innerHTML = body;
        this._setActionBuilderPage(1);
        this._updateActionBuilderPreview();
      },

    _actionFieldValue(name) {
        return this.dom.actionBuilderFields.querySelector(`[data-action-field="${name}"]`)?.value.trim() || '';
      },

    _generateActionLine() {
        const type = this.dom.actionBuilderType.value;
        const time = this.dom.actionBuilderTime.value.trim() || formatCueTime(this.audio.getTime() || 0);
        if (type === 'bpm') return `${time} bpm ${this._actionFieldValue('bpm') || '180'}`;
        if (type === 'color') {
          const slots = ['bg', 'primary', 'accent', 'ink']
            .map((slot) => `${slot}=${this._actionFieldValue(slot)}`)
            .filter((part) => !part.endsWith('='));
          const follow = this._actionFieldValue('chartFollow') || 'custom';
          return `${time} color ${slots.join(' ')} chartFollow=${follow} duration=${this._actionFieldValue('duration') || '0'} fadeIn=${this._actionFieldValue('fadeIn') || '0'} fadeOut=${this._actionFieldValue('fadeOut') || '0'}`.trim();
        }
        if (type === 'genre') return `${time} genre name=${this._actionArg(this._actionFieldValue('genre') || 'Genre')}`;
        if (type === 'effect') {
          const effect = this._actionFieldValue('effect') || 'blur';
          const parts = [
            `${time} effect ${effect}`,
            `duration=${this._actionFieldValue('duration') || '1'}`,
            `amount=${this._actionFieldValue('amount') || '35'}`,
          ];
          if (effect === 'glow') parts.push('colors=2,3');
          if (effect === 'chroma-shake') {
            parts.push(`split=${this._actionFieldValue('split') || 'rg'}`);
            parts.push(`direction=${this._actionFieldValue('direction') || '0'}`);
            parts.push(`jitter=${this._actionFieldValue('jitter') || '45'}`);
            parts.push(`tear=${this._actionFieldValue('tear') || '25'}`);
            parts.push(`noise=${this._actionFieldValue('noise') || '18'}`);
            parts.push(`scan=${this._actionFieldValue('scan') || '30'}`);
            parts.push(`border=${this._actionFieldValue('border') || '20'}`);
            parts.push(`sensitivity=${this._actionFieldValue('sensitivity') || '100'}`);
          }
          return parts.join(' ');
        }
        if (type === 'intro') return `${time} intro duration=${this._actionFieldValue('duration') || '5'} blur=${this._actionFieldValue('blur') || '35'}`;
        if (type === 'text') {
          return `${time} text text=${this._actionArg(this._actionFieldValue('text') || 'Text overlay')} duration=${this._actionFieldValue('duration') || '3'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '0'} size=${this._actionFieldValue('size') || '86'} fadeIn=${this._actionFieldValue('fadeIn') || '0.35'} fadeOut=${this._actionFieldValue('fadeOut') || '0.35'}`;
        }
        if (type === 'subtitle') {
          return `${time} subtitle text=${this._actionArg(this._actionFieldValue('text') || 'Subtitle')} duration=${this._actionFieldValue('duration') || '4'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '360'} size=${this._actionFieldValue('size') || '26'} fadeIn=${this._actionFieldValue('fadeIn') || '0.35'} fadeOut=${this._actionFieldValue('fadeOut') || '0.35'} lineGap=${this._actionFieldValue('lineGap') || '8'} scaleX=${this._actionFieldValue('scaleX') || '100'} scaleY=${this._actionFieldValue('scaleY') || '100'} role=${this._actionFieldValue('role') || 'main'}`;
        }
        if (type === 'mash') {
          return `${time} mash title=${this._actionArg(this._actionFieldValue('title') || 'Title')} author=${this._actionArg(this._actionFieldValue('author') || 'Artist')} origin=${this._actionArg(this._actionFieldValue('origin') || 'Origin')} hold=${this._actionFieldValue('hold') || '3'} x=${this._actionFieldValue('x') || '0'} y=${this._actionFieldValue('y') || '0'} sizeTitle=${this._actionFieldValue('sizeTitle') || '38'} sizeAuthor=${this._actionFieldValue('sizeAuthor') || '15'} sizeOrigin=${this._actionFieldValue('sizeOrigin') || '10'} scaleX=${this._actionFieldValue('scaleX') || '100'} scaleY=${this._actionFieldValue('scaleY') || '100'}`;
        }
        if (type === 'batch') {
          const split = this._actionFieldValue('split') || 'false';
          const role = split === 'true' ? ` role=${this._actionFieldValue('role') || 'main'}` : '';
          return `${time} call ${this._actionFieldValue('batch') || 'batch-name'} split=${split}${role} x=${this._actionFieldValue('x') || '0.5'} y=${this._actionFieldValue('y') || '0.95'}`;
        }
        if (type === 'modfx') {
          return [
            `${time} modfx`,
            `target=${this._actionFieldValue('target') || 'none'}`,
            `x=${this._actionFieldValue('x') || '0'}`,
            `y=${this._actionFieldValue('y') || '0'}`,
            `rotation=${this._actionFieldValue('rotation') || '0'}`,
            `opacity=${this._actionFieldValue('opacity') || '1'}`,
            `bgOpacity=${this._actionFieldValue('bgOpacity') || '1'}`,
            `chartOpacity=${this._actionFieldValue('chartOpacity') || '1'}`,
            `duration=${this._actionFieldValue('duration') || '0'}`,
          ].join(' ');
        }
        return `${time} bpm 180`;
      },

    _updateActionBuilderPreview() {
        // 色差震动的细分参数只在选中该特效时出现。
        if (this.dom.actionBuilderType?.value === 'effect') {
          const group = this.dom.actionBuilderFields.querySelector('[data-action-chroma]');
          if (group) {
            const effect = this.dom.actionBuilderFields.querySelector('[data-action-field="effect"]')?.value;
            group.classList.toggle('hidden', effect !== 'chroma-shake');
          }
        }
        if (this.dom.actionBuilderPreview) this.dom.actionBuilderPreview.textContent = this._generateActionLine();
      },

    _autoSeedModfxKeys(cue, existing = {}) {
        if (!cue || cue.type !== 'modfx') return cue;
        const target = (this.state.modules || []).find((m) => m.id === cue.params?.target);
        if (!target) return cue;
        const span = Number(cue.duration) > 0 ? Number(cue.duration) : 4;
        const pairs = [
          ['x', 'x'], ['y', 'y'], ['rotation', 'rotation'],
          ['opacity', 'opacity'], ['bgOpacity', 'bgOpacity'], ['chartOpacity', 'chartOpacity'],
        ];
        const seeded = { ...(existing || {}) };
        let touched = false;
        for (const [prop, modKey] of pairs) {
          if (Array.isArray(seeded[prop]) && seeded[prop].length) continue;
          const end = Number(cue.params?.[prop]);
          const start = Number(target[modKey] ?? (prop.endsWith('Opacity') ? 1 : 0));
          if (!Number.isFinite(end) || !Number.isFinite(start)) continue;
          if (Math.abs(end - start) < 1e-6) continue;
          seeded[prop] = [{ t: 0, v: start }, { t: span, v: end }];
          touched = true;
        }
        if (touched) {
          cue.keys = seeded;
          if (!(Number(cue.duration) > 0)) cue.duration = span;
        }
        return cue;
      },

    _recordModuleToCue() {
        const cue = (this.state.animationCues || []).find((item) => item.id === this._tlSelectedId);
        if (!cue || cue.type !== 'modfx') return;
        const mod = (this.state.modules || []).find((item) => item.id === cue.params?.target);
        if (!mod) return;
        const t = Math.max(0, (this.audio?.getTime?.() || 0) - Number(cue.time || 0));
        cue.keys = cue.keys && typeof cue.keys === 'object' ? cue.keys : {};
        const setKey = (prop, value) => {
          const list = Array.isArray(cue.keys[prop]) ? cue.keys[prop].slice() : [];
          const index = list.findIndex((key) => Math.abs(Number(key.t) - t) < 0.05);
          if (index >= 0) list[index] = { t, v: value };
          else list.push({ t, v: value });
          list.sort((a, b) => a.t - b.t);
          cue.keys[prop] = list;
        };
        setKey('x', Number(mod.x) || 0);
        setKey('y', Number(mod.y) || 0);
        setKey('rotation', Number(mod.rotation) || 0);
        if (!(Number(cue.duration) > 0)) cue.duration = Math.max(1, t + 0.5);
        this._renderTimeline?.();
        this._renderAnimationCues?.();
      },

    _insertActionFromBuilder() {
        const line = this._generateActionLine();
        const cues = parseAnimationScript(line);
        if (!cues.length) {
          this._toast('动作参数不完整，无法生成', 'error');
          return;
        }
        this._pushAnimationHistory();
        const editing = this._editingCueId ? this.state.animationCues.find((cue) => cue.id === this._editingCueId) : null;
        if (editing) {
          const replacement = cues[0];
          replacement.id = editing.id;
          replacement.keys = editing.keys || {};
          replacement.track = Number.isInteger(editing.track) ? editing.track : 0;
          this._autoSeedModfxKeys(replacement, replacement.keys);
          const index = this.state.animationCues.indexOf(editing);
          this.state.animationCues[index] = replacement;
          this._tlSelectedId = replacement.id;
          this._toast('动作已更新', 'success');
        } else {
          const active = this._selectedTimelineCue();
          const track = Number.isInteger(active?.track) ? active.track : 0;
          for (const cue of cues) {
            cue.track = track;
            this._autoSeedModfxKeys(cue, cue.keys);
          }
          this.state.animationCues.push(...cues);
          this._tlSelectedId = cues[0].id;
          this._toast('动作已插入', 'success');
        }
        this.state.animationCues.sort((a, b) => a.time - b.time);
        this._renderAnimationCues();
        this._persist();
        this._closeActionBuilder();
      },

    _renderAnimationCues() {
        if (!this.dom.animCueList) return;
        this._normalizeCueTracks();
        const labels = { flash: '闪白', text: '文字', subtitle: '字幕', tint: '染色', fade: '淡出', effect: '效果', mash: '标题卡', color: '调色', bpm: 'BPM', genre: '流派', intro: '开场', batch: '动作组', modfx: '模块动作' };
        const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
        const cues = this.state.animationCues || [];
        if (!cues.length) {
          this.dom.animCueList.innerHTML = '<div class="anim-empty">还没有动作。点击「添加动作」或右键时间轴创建。</div>';
          this._renderTimeline();
          this._renderKeyframeManager();
          return;
        }
        this.dom.animCueList.innerHTML = cues.map((cue) => {
          const p = cue.params || {};
          const detail = cue.type === 'mash' ? (p.title || cue.value)
            : cue.type === 'color' ? `${p.ink || p.accent || ''}`
            : cue.type === 'effect' ? `${p.effect || 'blur'} ${p.amount ?? ''}`
            : cue.type === 'bpm' ? `${p.bpm ?? cue.value} BPM`
            : cue.type === 'genre' ? (p.name || cue.value)
            : cue.type === 'intro' ? `blur ${p.blur ?? 0}`
            : cue.type === 'batch' ? (p.batch || cue.value)
            : cue.type === 'modfx' ? this._timelineLabel(cue)
            : (p.text || cue.value || '');
          return `
          <div class="anim-cue">
            <span class="time">${Number(cue.time).toFixed(1)}s</span>
            <span class="kind">${labels[cue.type] || esc(cue.type)}</span>
            <span class="value">${esc(detail || `${Number(cue.duration).toFixed(1)}s`)} · ${Number(cue.duration).toFixed(1)}s</span>
            <button data-cue-delete="${esc(cue.id)}" title="删除">×</button>
          </div>`;
        }).join('');
        if (this.dom.animScript && document.activeElement !== this.dom.animScript) {
          this.dom.animScript.value = serializeAnimationCues(cues);
        }
        this._renderTimeline();
        this._renderKeyframeManager();
      },

  };
}
