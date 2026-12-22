// Copyright (C) 2026 Tatsukini
// js/app/plugins.js — 插件系统：安装 / 权限 / 钩子 / 设置面板 / 插件市场 / 插件包
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, pluginsMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
import { analyzeAudioBuffer } from '../analysis.js';
export function pluginsMixin(ctx) {
  const { STAGE_W, STAGE_H, MODULE_DEFS, MODULE_ORDER, hexToRgb, mixHex, luminance, normalizeHexInput, clamp, isHexColor, withAlpha, roundRect, spacedText, fitCanvasText, rgba, lighten, darken, lerp, safeRead, safeStore, APP_CHANNEL_KIND, APP_VERSION_TAG, APP_ADDON_MANAGER_BUNDLED, clampModulePosition, MAX_MODULE_W, MAX_MODULE_H, createZip, readZip, registerPluginDrawer, unregisterPluginDrawer, createMarketClient, collectMarketSources, collectAuthorSources, aggregateLocalMarket, t, $, STORAGE_KEY, LAYOUT_SLOTS_KEY, PLUGINS_KEY, PLUGIN_PREFIX, PLUGIN_SETTINGS_PREFIX, PLUGIN_DATA_PREFIX, PLUGIN_ASSET_PREFIX, PLUGIN_ALLOWED_PERMISSIONS, PLUGIN_ASSET_MAX_BYTES, PLUGIN_DATA_MAX_CHARS, MODULE_OPTIONS, formatCueTime, parseAnimationScript, boot } = ctx;
  return {
    _pluginRecords() {
        try {
          const parsed = JSON.parse(safeRead(PLUGINS_KEY) || '[]');
          return Array.isArray(parsed) ? parsed.filter((p) => p && p.id) : [];
        } catch {
          return [];
        }
      },

    _savePluginRecords(records) {
        safeStore(PLUGINS_KEY, JSON.stringify(records));
      },

    async _dedupePluginRecords({ persist = true, silent = true } = {}) {
        const records = this._pluginRecords();
        const report = { merged: [], isolated: [], suggested: [], removed: 0 };
        const normName = (value) => String(value || '').toLowerCase().replace(/[-_\s]+/g, '');
        const keep = [];
        const groups = new Map();
    
        const broken = (record) => !record || !record.id || !record.manifest || !record.code;
    
        for (const record of records) {
          if (broken(record)) {
            report.isolated.push({ id: record?.id || '(未知)', reason: '记录缺少代码或清单' });
            continue;
          }
          const key = `${record.id}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(record);
        }
    
        for (const [id, list] of groups) {
          if (list.length === 1) {
            keep.push(list[0]);
            continue;
          }
          // 同来源的合并：保留版本更高的一条，其余记为可回退
          const bySource = new Map();
          for (const record of list) {
            const source = String(record.source || 'local');
            if (!bySource.has(source)) bySource.set(source, []);
            bySource.get(source).push(record);
          }
          const survivors = [];
          for (const [source, sameSource] of bySource) {
            if (sameSource.length === 1) {
              survivors.push(sameSource[0]);
              continue;
            }
            sameSource.sort((a, b) => (this._versionNewer(a.version, b.version) ? -1 : 1));
            const best = sameSource[0];
            survivors.push(best);
            report.merged.push({ id, source, kept: best.version, dropped: sameSource.slice(1).map((item) => item.version) });
            report.removed += sameSource.length - 1;
          }
          if (survivors.length > 1) {
            // 不同来源同 ID：保留可信度最高的，其余进建议列表
            const rank = (record) => {
              const source = String(record.source || '');
              if (source.startsWith('github:')) return 3;
              if (source.startsWith('pnpm:')) return 2;
              if (source.startsWith('local:')) return 1;
              return 0;
            };
            survivors.sort((a, b) => {
              const delta = rank(b) - rank(a);
              if (delta !== 0) return delta;
              return this._versionNewer(a.version, b.version) ? -1 : 1;
            });
            const kept = survivors[0];
            keep.push(kept);
            for (const other of survivors.slice(1)) {
              report.suggested.push({
                id,
                kept: { source: kept.source, version: kept.version },
                other: { source: other.source, version: other.version },
              });
              report.removed += 1;
            }
            continue;
          }
          keep.push(survivors[0]);
        }
    
        // 同名不同 ID：只提示，不动数据
        const byName = new Map();
        for (const record of keep) {
          const key = normName(record.name);
          if (!key) continue;
          if (!byName.has(key)) byName.set(key, []);
          byName.get(key).push(record);
        }
        for (const [, list] of byName) {
          if (list.length > 1) {
            report.suggested.push({
              name: list[0].name,
              ids: list.map((item) => item.id),
              note: '同名不同 ID，未自动合并',
            });
          }
        }
    
        if (persist && report.removed > 0) {
          // 被移除记录的 storage 保留，避免用户配置丢失
          this._savePluginRecords(keep);
          this._renderPluginManager();
          this._notifyPluginsChanged?.();
        }
        if (!silent) {
          const text = report.merged.length || report.removed
            ? `去重完成：合并 ${report.merged.length} 组，移除 ${report.removed} 条，隔离 ${report.isolated.length} 条`
            : '没有发现重复插件';
          this._toast(text, report.isolated.length ? 'info' : 'success', 4200);
        }
        return report;
      },

    _readPluginJson(prefix, id) {
        try {
          const parsed = JSON.parse(safeRead(prefix + id) || 'null');
          return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
          return null;
        }
      },

    _writePluginJson(prefix, id, value) {
        if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) {
          safeStore(prefix + id, '');
          return;
        }
        safeStore(prefix + id, JSON.stringify(value));
      },

    _pluginSettingsSchema(record) {
        return Array.isArray(record?.settingsSchema)
          ? record.settingsSchema.filter((item) => item && item.key)
          : [];
      },

    _pluginSettingsSchemaShape(schema) {
        const allowed = ['toggle', 'select', 'color', 'number', 'range', 'text', 'textarea', 'password', 'image'];
        return (Array.isArray(schema) ? schema : [])
          .filter((item) => item && item.key)
          .slice(0, 32)
          .map((item) => {
            const type = allowed.includes(item.type) ? item.type : 'text';
            const out = {
              key: String(item.key).slice(0, 48),
              label: String(item.label || item.key).slice(0, 64),
              type,
              default: item.default ?? '',
              help: item.help ? String(item.help).slice(0, 200) : '',
              placeholder: item.placeholder ? String(item.placeholder).slice(0, 120) : '',
              maxLength: clamp(Number(item.maxLength) || (type === 'textarea' ? 2000 : (type === 'password' ? 200 : 80)), 1, 4000),
              rows: clamp(Number(item.rows) || 3, 2, 10),
            };
            if (Number.isFinite(Number(item.min))) out.min = Number(item.min);
            if (Number.isFinite(Number(item.max))) out.max = Number(item.max);
            if (Number.isFinite(Number(item.step))) out.step = Number(item.step);
            if (Array.isArray(item.options)) {
              out.options = item.options.slice(0, 64).map(([value, label]) => [String(value), String(label ?? value).slice(0, 80)]);
            }
            return out;
          });
      },

    _dispatchPluginSettings(pluginId, key = '') {
        const handlers = this._pluginEventMap?.get(pluginId)?.get('settings');
        if (!handlers?.size) return;
        const values = this._pluginSettingsValues(pluginId);
        for (const handler of handlers) {
          try { handler({ plugin: pluginId, key, value: key ? values[key] : { ...values } }); }
          catch (err) { console.warn('[NEON//SCOPE] Plugin settings handler failed:', err); }
        }
      },

    _pluginNotifySettingsChanged(pluginId, key) {
        if (!this._isNative) return;
        try {
          window.chrome.webview.postMessage({ action: 'plugin-settings-changed', id: pluginId, key: String(key || '') });
        } catch { /* bridge is optional */ }
      },

    _pluginSettingsValues(id) {
        return this._readPluginJson(PLUGIN_SETTINGS_PREFIX, id) || {};
      },

    _pluginSettingsSet(id, key, value) {
        const values = this._pluginSettingsValues(id);
        if (value === undefined || value === null || value === '') delete values[key];
        else values[key] = value;
        this._writePluginJson(PLUGIN_SETTINGS_PREFIX, id, values);
        return values;
      },

    _pluginDataApi(id) {
        const read = () => this._readPluginJson(PLUGIN_DATA_PREFIX, id) || {};
        const write = (data) => this._writePluginJson(PLUGIN_DATA_PREFIX, id, data);
        return {
          get: (key, fallback = null) => {
            const data = read();
            return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : fallback;
          },
          set: (key, value) => {
            if (typeof key !== 'string' || !key) throw new Error('storage.set 需要字符串 key');
            const text = JSON.stringify(value);
            if (text && text.length > PLUGIN_DATA_MAX_CHARS) throw new Error('storage 值过大（上限 128 KB）');
            const data = read();
            data[key] = value === undefined ? null : value;
            write(data);
          },
          delete: (key) => {
            const data = read();
            delete data[key];
            write(data);
          },
          clear: () => write({}),
          keys: () => Object.keys(read()),
        };
      },

    _pluginAssetStore(id) {
        return this._readPluginJson(PLUGIN_ASSET_PREFIX, id) || {};
      },

    _pluginAssetDataUrl(id, ref) {
        if (typeof ref !== 'string' || !ref) return '';
        const asset = this._pluginAssetStore(id)[ref];
        return typeof asset === 'string' && asset.startsWith('data:') ? asset : '';
      },

    _imageFileToDataUrl(file, { max = 512, quality = 0.84 } = {}) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('无法读取文件'));
          reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('不是有效的图片'));
            img.onload = () => {
              const iw = img.naturalWidth || img.width;
              const ih = img.naturalHeight || img.height;
              const scale = Math.min(1, max / Math.max(iw, ih));
              const w = Math.max(1, Math.round(iw * scale));
              const h = Math.max(1, Math.round(ih * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              const png = /^image\/(png|webp)$/i.test(String(file.type || ''));
              resolve(canvas.toDataURL(png ? 'image/png' : 'image/jpeg', quality));
            };
            img.src = String(reader.result);
          };
          reader.readAsDataURL(file);
        });
      },

    _pluginAssetPut(id, dataUrl, meta = {}) {
        const text = String(dataUrl || '');
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(text)) throw new Error('只支持 PNG / JPEG / WebP 图片');
        if (text.length > PLUGIN_ASSET_MAX_BYTES) throw new Error('图片过大（上限约 2 MB）');
        const assets = this._pluginAssetStore(id);
        const ref = meta.id && /^[a-z0-9_-]{1,48}$/i.test(meta.id)
          ? meta.id
          : `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        assets[ref] = text;
        this._writePluginJson(PLUGIN_ASSET_PREFIX, id, assets);
        this._pluginAssetImages?.delete(`${id}:${ref}`);
        return ref;
      },

    _pluginAssetImage(id, ref) {
        this._pluginAssetImages = this._pluginAssetImages || new Map();
        const cacheKey = `${id}:${ref}`;
        const cached = this._pluginAssetImages.get(cacheKey);
        if (cached) return cached.complete && cached.naturalWidth ? cached : null;
        const dataUrl = this._pluginAssetDataUrl(id, ref);
        if (!dataUrl) return null;
        const img = new Image();
        img.onload = () => this.visualizer?.syncOverlay();
        img.src = dataUrl;
        this._pluginAssetImages.set(cacheKey, img);
        return null;
      },

    _pluginAssetsApi(id) {
        return {
          put: (dataUrl, meta) => this._pluginAssetPut(id, dataUrl, meta || {}),
          get: (ref) => this._pluginAssetDataUrl(id, ref) || null,
          image: (ref) => this._pluginAssetImage(id, ref),
          remove: (ref) => {
            const assets = this._pluginAssetStore(id);
            if (!Object.prototype.hasOwnProperty.call(assets, ref)) return false;
            delete assets[ref];
            this._writePluginJson(PLUGIN_ASSET_PREFIX, id, assets);
            this._pluginAssetImages?.delete(`${id}:${ref}`);
            return true;
          },
        };
      },

    _pluginPermissions(record) {
        const declared = record?.manifest?.permissions;
        return Array.isArray(declared) ? declared.map((item) => String(item)) : null;
      },

    _pluginCan(record, permission) {
        const declared = this._pluginPermissions(record);
        return Array.isArray(declared) && declared.includes(permission);
      },

    _requirePluginPermission(record, permission, apiName) {
        if (this._pluginCan(record, permission)) return;
        throw new Error(`${apiName} 需要在 plugin.json 的 permissions 中声明 "${permission}"`);
      },

    _pluginEvents(pluginId) {
        this._pluginEventMap = this._pluginEventMap || new Map();
        let events = this._pluginEventMap.get(pluginId);
        if (!events) {
          events = new Map();
          this._pluginEventMap.set(pluginId, events);
        }
        return events;
      },

    _pluginOn(pluginId, event, handler) {
        if (typeof handler !== 'function') throw new Error('on() 需要回调函数');
        const events = this._pluginEvents(pluginId);
        if (!events.has(event)) events.set(event, new Set());
        events.get(event).add(handler);
        return () => events.get(event)?.delete(handler);
      },

    _emitPluginEvent(event, payload) {
        if (!this._pluginEventMap) return;
        for (const events of this._pluginEventMap.values()) {
          const handlers = events.get(event);
          if (!handlers?.size) continue;
          for (const handler of handlers) {
            try { handler(payload); } catch (err) { console.warn('[NEON//SCOPE] Plugin event handler failed:', err); }
          }
        }
      },

    _transportSnapshot() {
        return {
          playing: Boolean(this.audio?.playing),
          time: Number(this.audio?.getTime?.()) || 0,
          duration: Number(this.audio?.duration) || 0,
          bpm: Number(this.state?.bpm) || Number(this.state?.basicInfo?.bpm) || 0,
          loop: Boolean(this.state?.settings?.loop),
        };
      },

    _pluginImageFromUrl(src) {
        return new Promise((resolve, reject) => {
          const img = new Image();
          if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('图片加载失败'));
          img.src = src;
        });
      },

    async _pluginLoadImage(record, src, { timeout = 15000 } = {}) {
        const url = String(src || '');
        if (!url) throw new Error('loadImage 需要 url 或 data URL');
        if (/^https?:/i.test(url)) this._requirePluginPermission(record, 'network', 'loadImage');
        this._pluginImageCache = this._pluginImageCache || new Map();
        if (this._pluginImageCache.has(url)) return this._pluginImageCache.get(url);
        try {
          const img = await this._pluginImageFromUrl(url);
          this._pluginImageCache.set(url, img);
          return img;
        } catch (err) {
          if (!/^https?:/i.test(url)) throw err;
          const res = await this._pluginProxyFetch(url, { timeout, binary: true });
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);
          try {
            const img = await this._pluginImageFromUrl(objectUrl);
            this._pluginImageCache.set(url, img);
            return img;
          } finally {
            setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
          }
        }
      },

    _normalizeProxyHeaders(headers) {
        const out = {};
        if (!headers) return out;
        const entries = headers instanceof Headers
          ? Array.from(headers.entries())
          : (Array.isArray(headers) ? headers : Object.entries(headers));
        for (const [key, value] of entries) {
          if (key === undefined || value === undefined) continue;
          out[String(key)] = String(value);
        }
        return out;
      },

    async _pluginProxyFetch(url, { method = 'GET', headers = null, body = null, timeout = 15000, binary = false } = {}) {
        if (typeof body === 'string' || body === undefined || body === null) {
          // plain payloads only
        } else {
          throw new Error('代理回退只支持字符串 body');
        }
        const payload = {
          url: String(url),
          method: String(method || 'GET').toUpperCase(),
          headers: this._normalizeProxyHeaders(headers),
          body: typeof body === 'string' ? body : null,
          timeoutMs: clamp(Number(timeout) || 15000, 1000, 60000),
          binary: Boolean(binary),
        };
        const res = await fetch('/api/net-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`代理请求失败 HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        if (!data || data.error) throw new Error(data?.error || '代理返回无效数据');
        let responseBody = data.text ?? '';
        if (data.base64) {
          const raw = atob(data.base64);
          const bytes = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
          responseBody = bytes;
        }
        const status = clamp(Number(data.status) || 200, 200, 599);
        return new Response(responseBody, {
          status,
          statusText: data.statusText || '',
          headers: data.headers || {},
        });
      },

    async _pluginNetFetch(record, url, options = {}) {
        this._requirePluginPermission(record, 'network', 'net.fetch');
        const timeout = clamp(Number(options.timeout) || 15000, 1000, 60000);
        const { timeout: _ignored, proxy, ...init } = options;
        const target = String(url || '');
        if (!/^https?:\/\//i.test(target) && !target.startsWith('/')) throw new Error('net.fetch 只支持 http(s) 或同源路径');
        if (!proxy) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeout);
          try {
            return await fetch(target, { ...init, cache: 'no-store', signal: controller.signal });
          } catch (err) {
            // fall through to the host proxy
          } finally {
            clearTimeout(timer);
          }
        }
        return this._pluginProxyFetch(target, { ...init, timeout, binary: Boolean(options.binary) });
      },

    _clearPluginScopedData(id) {
        safeStore(PLUGIN_SETTINGS_PREFIX + id, '');
        safeStore(PLUGIN_DATA_PREFIX + id, '');
        safeStore(PLUGIN_ASSET_PREFIX + id, '');
        this._pluginEventMap?.delete(id);
        if (this._pluginAssetImages) {
          for (const key of [...this._pluginAssetImages.keys()]) {
            if (key.startsWith(`${id}:`)) this._pluginAssetImages.delete(key);
          }
        }
      },

    _validPluginName(name) {
        const id = String(name || '').trim().toLowerCase();
        if (id.startsWith(PLUGIN_PREFIX) && id.length > PLUGIN_PREFIX.length) return true;
        // 插件管理器本体是唯一豁免：它的名字叫 Tatsukini_N//S_Addon_Manager，
        // R / C 两个频道各一个仓库。只有它拆出去的 API 插件才必须叫 Tatsukini-Neon-*。
        return /^tatsukini[_-]?n[_\/-]*s[_-]?addon[_-]?manager(-[rc])?$/.test(id);
      },

    _esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      },

    _pluginUpdateModule(id, patch = {}) {
        const mod = (this.state.modules || []).find((m) => m && m.id === id);
        if (!mod) return false;
        const num = (value, min, max, fallback) => {
          const n = Number(value);
          return Number.isFinite(n) ? clamp(n, min, max) : fallback;
        };
        if (patch.x !== undefined || patch.y !== undefined) {
          const px = patch.x !== undefined ? num(patch.x, -STAGE_W, STAGE_W * 2, mod.x) : mod.x;
          const py = patch.y !== undefined ? num(patch.y, -STAGE_H, STAGE_H * 2, mod.y) : mod.y;
          const ppos = clampModulePosition(mod, px, py);
          mod.x = Math.round(ppos.x);
          mod.y = Math.round(ppos.y);
        }
        if (patch.w !== undefined) mod.w = Math.round(num(patch.w, 100, MAX_MODULE_W, mod.w));
        if (patch.h !== undefined) mod.h = Math.round(num(patch.h, 60, MAX_MODULE_H, mod.h));
        if (patch.opacity !== undefined) mod.opacity = clamp(num(patch.opacity, 0, 1, mod.opacity ?? 1), 0, 1);
        if (patch.bgOpacity !== undefined) mod.bgOpacity = clamp(num(patch.bgOpacity, 0, 1, mod.bgOpacity ?? 1), 0, 1);
        if (patch.chartOpacity !== undefined) mod.chartOpacity = clamp(num(patch.chartOpacity, 0, 1, mod.chartOpacity ?? 1), 0, 1);
        if (patch.rotation !== undefined) mod.rotation = clamp(num(patch.rotation, -180, 180, mod.rotation || 0), -180, 180);
        if (typeof patch.color === 'string') {
          mod.color = isHexColor(patch.color) ? normalizeHexInput(patch.color, '#FF4F8B') : null;
        }
        if (patch.hidden !== undefined) {
          mod.hidden = !!patch.hidden;
          this._renderLibrary();
        }
        this.visualizer?.syncOverlay();
        if (this.state.selectedId === mod.id) {
          this._syncGeometryFields(mod);
          this._syncModuleColorFields(mod);
        }
        this._persist();
        return true;
      },

    _renderPluginInspectorSections() {
        const host = this.dom.pluginInspectorSections;
        if (!host) return;
        // 插件设置是「模块外观」的追加项，不另起板块：把它挪进外观面板末尾
        const appearanceHead = document.querySelector('[data-i18n="inspector.appearance"]');
        const appearanceSection = appearanceHead?.closest('.inspector-section');
        if (appearanceSection && host.parentElement !== appearanceSection) {
          appearanceSection.appendChild(host);
        }
        const mod = this._selected();
        if (!mod || !this._pluginSections.size) {
          host.innerHTML = '';
          return;
        }
        host.innerHTML = '';
        for (const [pluginId, sections] of this._pluginSections) {
          if (!this._pluginRuntimes.has(pluginId)) continue;
          for (const section of sections) {
            // placement: 'section'（默认）单独成块；'inline' 追加进「模块外观」面板内部。
            // 头部一律由宿主渲染，插件只提供 label / code 文本，禁止自带样式。
            const inline = section.placement === 'inline';
            const wrap = document.createElement('div');
            wrap.className = inline ? 'plugin-inset-section' : 'inspector-section plugin-inspector-section';
            wrap.dataset.pluginSection = `${pluginId}:${section.id}`;
            if (section.label) {
              const head = document.createElement('div');
              head.className = inline ? 'section-head section-subhead' : 'section-head';
              const title = document.createElement('span');
              title.textContent = section.label;
              head.appendChild(title);
              if (section.code) {
                const code = document.createElement('em');
                code.textContent = section.code;
                head.appendChild(code);
              }
              wrap.appendChild(head);
            }
            const body = document.createElement('div');
            body.className = 'plugin-section-body';
            wrap.appendChild(body);
            host.appendChild(wrap);
            try {
              section.mount({
                pluginId,
                container: body,
                modules: () => (this.state.modules || []).map((item) => ({
                  id: item.id, type: item.type, title: item.title || '',
                  x: item.x, y: item.y, w: item.w, h: item.h,
                  opacity: item.opacity ?? 1, bgOpacity: item.bgOpacity ?? 1,
                  chartOpacity: item.chartOpacity ?? 1, rotation: item.rotation || 0,
                  color: item.color || null, hidden: !!item.hidden,
                })),
                selected: () => mod.id,
                updateModule: (id, patch) => this._pluginUpdateModule(id, patch),
                toast: (message, tone) => this._toast(String(message), tone || 'info', 3200),
                refresh: () => this._renderPluginInspectorSections(),
              });
            } catch (err) {
              body.textContent = `面板渲染失败：${err.message}`;
              console.warn('[NEON//SCOPE] Plugin section failed:', pluginId, section.id, err);
            }
          }
        }
      },

    _addonManagerRepo(channel = this._currentChannel()) {
        return channel === 'release'
          ? 'Tatsukini/Tatsukini_N-S_Addon_Manager-R'
          : 'Tatsukini/Tatsukini_N-S_Addon_Manager-C';
      },

    _pluginManagerAvailable() {
        if (this._forceManagerDownload) return false;
        if (APP_ADDON_MANAGER_BUNDLED) return true;
        const ids = ['tatsukini-n-s-addon-manager', 'tatsukini-n-s-addon-manager-r', 'tatsukini-n-s-addon-manager-c'];
        return this._pluginRecords().some((record) => ids.includes(String(record.id || '').toLowerCase()) && record.enabled !== false);
      },

    async _installAddonManager() {
        const repo = this._addonManagerRepo();
        if (this.dom.pluginSourceInput) this.dom.pluginSourceInput.value = repo;
        if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `正在下载插件管理器 · ${repo}`;
        await this._installPlugin('github');
        this._renderPluginManager();
      },

    _renderPluginSettingsPanels() {
        const host = this.dom.pluginAddonPanels;
        if (!host) return;
        host.innerHTML = '';
        if (!this._pluginSettingsPanels.size) return;
        for (const [pluginId, panels] of this._pluginSettingsPanels) {
          if (!this._pluginRuntimes.has(pluginId)) continue;
          for (const panel of panels) {
            const wrap = document.createElement('div');
            wrap.className = 'plugin-addon-panel';
            wrap.dataset.pluginPanel = `${pluginId}:${panel.id}`;
            const head = document.createElement('div');
            head.className = 'plugin-addon-panel-head';
            head.textContent = panel.label;
            const body = document.createElement('div');
            body.className = 'plugin-addon-panel-body';
            wrap.append(head, body);
            host.appendChild(wrap);
            try {
              panel.mount({
                pluginId,
                container: body,
                addons: this._pluginRuntimes.get(pluginId)?.addons || null,
                toast: (message, tone) => this._toast(String(message), tone || 'info', 3200),
                refresh: () => this._renderPluginSettingsPanels(),
              });
            } catch (err) {
              body.textContent = `面板渲染失败：${err.message}`;
              console.warn('[NEON//SCOPE] Plugin settings panel failed:', pluginId, panel.id, err);
            }
          }
        }
      },

    _renderPluginManager() {
        if (!this.dom.pluginList) return;
        if (!this._pluginManagerAvailable()) {
          const channel = this._currentChannel();
          const repo = this._addonManagerRepo(channel);
          this.dom.pluginList.innerHTML = `
            <div class="plugin-card plugin-card-addon">
              <div class="plugin-card-main">
                <div class="plugin-card-name">Tatsukini_N//S_Addon_Manager <em>未安装</em></div>
                <div class="plugin-card-meta" title="${this._esc(repo)}">${this._esc(repo)}</div>
                <p class="plugin-addon-note">这个版本的 NEON//SCOPE 不再内置插件管理器。装上它才能在这里安装、更新、启用插件。插件管理器的频道会跟着更新通道切换（当前：${channel === 'release' ? '稳定版 R' : 'Canary C'}）。</p>
              </div>
              <button type="button" class="mini-action" data-addon-manager-install>下载插件管理器</button>
            </div>`;
          return;
        }
        const records = this._pluginRecords();
        if (!records.length) {
          this.dom.pluginList.innerHTML = '<div class="plugin-empty">还没有安装插件 · 从 GitHub 或 PNPM 安装</div>';
          return;
        }
        this.dom.pluginList.innerHTML = records.map((plugin) => {
          const settings = this._pluginSettingsSchema(plugin);
          const open = this._pluginSettingsOpenId === plugin.id;
          return `
          <div class="plugin-card">
            <div class="plugin-card-main">
              <div class="plugin-card-head">
                ${plugin.iconData ? `<img class="plugin-card-icon" src="${this._esc(plugin.iconData)}" alt="" loading="lazy" />` : ''}
                <div class="plugin-card-name">${this._esc(plugin.name)} <em>v${this._esc(plugin.version)}</em> <em>${plugin.enabled ? 'ENABLED' : 'DISABLED'}</em></div>
              </div>
              <div class="plugin-card-meta" title="${this._esc(plugin.source)}">${this._esc(plugin.source)}</div>
              <div class="plugin-card-meta">${this._esc(plugin.lastError || `${plugin.moduleCount || 0} 个模块${plugin.codeHash ? ` · CODE ${plugin.codeHash.slice(0, 8)}` : ''}`)}</div>
            </div>
            <div class="plugin-card-actions">
              ${settings.length ? `<button class="mini-action" data-plugin-action="settings" data-plugin-id="${this._esc(plugin.id)}">${open ? '收起' : '设置'}</button>` : ''}
              <button class="mini-action" data-plugin-action="toggle" data-plugin-id="${this._esc(plugin.id)}">${plugin.enabled ? '停用' : '启用'}</button>
              <button class="mini-action" data-plugin-action="reload" data-plugin-id="${this._esc(plugin.id)}">重载</button>
              <button class="mini-action" data-plugin-action="remove" data-plugin-id="${this._esc(plugin.id)}">卸载</button>
            </div>
          </div>${open ? this._renderPluginSettingsPanel(plugin, settings) : ''}`;
        }).join('');
      },

    _renderPluginSettingsPanel(plugin, schema) {
        const values = this._pluginSettingsValues(plugin.id);
        const fields = schema.map((option) => {
          const raw = Object.prototype.hasOwnProperty.call(values, option.key) ? values[option.key] : option.default;
          const help = option.help ? `<small class="plugin-setting-help">${this._esc(option.help)}</small>` : '';
          if (option.type === 'toggle') {
            return `<label class="check-row compact"><input type="checkbox" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" ${raw ? 'checked' : ''}/><span>${this._esc(option.label)}</span></label>${help}`;
          }
          if (option.type === 'select') {
            const opts = (option.options || []).map(([value, label]) => `<option value="${this._esc(value)}" ${String(raw) === String(value) ? 'selected' : ''}>${this._esc(label)}</option>`).join('');
            return `<label class="module-option-field"><span>${this._esc(option.label)}</span><select data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}">${opts}</select></label>${help}`;
          }
          if (option.type === 'color') {
            return `<label class="module-option-field module-option-color"><span>${this._esc(option.label)}</span><input type="color" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" ${this._colorInputAttrs(raw, option.default)} /></label>${help}`;
          }
          if (option.type === 'number' || option.type === 'range') {
            if (option.type === 'range') {
              const output = `${this._formatStepValue(Number(raw) || 0, option.step)}${option.unit || ''}`;
              return `<div class="field-row module-option-range"><label class="field-label">${this._esc(option.label)} <output data-plugin-output="${option.key}" data-plugin-id="${this._esc(plugin.id)}">${output}</output></label><input type="range" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" min="${option.min ?? 0}" max="${option.max ?? 100}" step="${option.step ?? 1}" value="${Number(raw) || 0}" /></div>${help}`;
            }
            return `<label class="module-option-field"><span>${this._esc(option.label)}</span><input type="number" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" min="${option.min ?? ''}" max="${option.max ?? ''}" step="${option.step ?? 'any'}" value="${Number(raw)}" /></label>${help}`;
          }
          if (option.type === 'textarea') {
            return `<label class="module-option-field module-option-textarea"><span>${this._esc(option.label)}</span><textarea data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" rows="${option.rows || 3}" maxlength="${option.maxLength || 2000}" placeholder="${this._esc(option.placeholder || '')}">${this._esc(String(raw ?? ''))}</textarea></label>${help}`;
          }
          if (option.type === 'image') {
            const dataUrl = this._pluginAssetDataUrl(plugin.id, String(raw ?? ''));
            return `<div class="module-option-field module-option-image"><span>${this._esc(option.label)}</span><div class="opt-image-row">${dataUrl ? `<img src="${dataUrl}" alt="" />` : '<span class="opt-image-empty">未选择图片</span>'}<button type="button" class="mini-action" data-plugin-image-pick="${option.key}" data-plugin-id="${this._esc(plugin.id)}">选择图片…</button>${dataUrl ? `<button type="button" class="mini-action" data-plugin-image-clear="${option.key}" data-plugin-id="${this._esc(plugin.id)}">清除</button>` : ''}<input type="file" accept="image/png,image/jpeg,image/webp" data-plugin-image-file="${option.key}" data-plugin-id="${this._esc(plugin.id)}" hidden /></div></div>${help}`;
          }
          const type = option.type === 'password' ? 'password' : 'text';
          return `<label class="module-option-field${type === 'password' ? ' module-option-password' : ''}"><span>${this._esc(option.label)}</span><span class="opt-secret"><input type="${type}" data-plugin-id="${this._esc(plugin.id)}" data-plugin-key="${option.key}" value="${this._esc(String(raw ?? ''))}" maxlength="${option.maxLength || 80}" placeholder="${this._esc(option.placeholder || '')}" autocomplete="off" />${type === 'password' ? `<button type="button" class="mini-action" data-plugin-reveal="${option.key}" data-plugin-id="${this._esc(plugin.id)}">显示</button>` : ''}</span></label>${help}`;
        }).join('');
        return `<div class="plugin-settings-panel">
          <div class="plugin-settings-title">插件设置 · ${this._esc(plugin.name)}</div>
          ${fields}
          <p class="plugin-settings-note">这些值只保存在本机，不写入 .NEON 工程；卸载插件时会一并清除。</p>
        </div>`;
      },

    async _fetchPluginText(url) {
        const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'text/plain, application/json, */*' } });
        if (!response.ok) throw new Error(`下载失败 HTTP ${response.status}`);
        return response.text();
      },

    _validatePluginManifest(manifest, fallbackName) {
        if (!manifest || typeof manifest !== 'object') throw new Error('缺少 plugin.json');
        const apiVersion = Number(manifest.apiVersion);
        if (![1, 2, 3].includes(apiVersion)) throw new Error('仅支持 apiVersion: 1 / 2 / 3');
        const name = manifest.name || fallbackName;
        if (!this._validPluginName(name)) throw new Error(`插件名必须以 ${PLUGIN_PREFIX} 开头`);
        const entry = String(manifest.entry || 'index.js');
        const icon = manifest.icon ? String(manifest.icon) : '';
        if (icon && (icon.includes('..') || icon.startsWith('/') || icon.startsWith('\\'))) throw new Error('icon 必须位于插件根目录');
        if (entry.includes('..') || entry.startsWith('/') || entry.startsWith('\\')) throw new Error('entry 必须位于插件根目录');
        const declared = Array.isArray(manifest.permissions) ? manifest.permissions.map((item) => String(item)) : [];
        const permissions = declared.filter((item) => PLUGIN_ALLOWED_PERMISSIONS.includes(item));
        const unknownPermissions = declared.filter((item) => !PLUGIN_ALLOWED_PERMISSIONS.includes(item));
        const asList = (value) => (Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : []);
        return {
          ...manifest,
          name,
          entry,
          apiVersion,
          permissions,
          unknownPermissions,
          entrypoints: manifest.entrypoints && typeof manifest.entrypoints === 'object' ? manifest.entrypoints : { main: entry },
          depends: manifest.depends && typeof manifest.depends === 'object' ? manifest.depends : {},
          conflicts: asList(manifest.conflicts),
          loadAfter: asList(manifest.loadAfter),
          loadBefore: asList(manifest.loadBefore),
        };
      },

    async _pluginIconDataFromUrl(url) {
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) return '';
          const blob = await res.blob();
          if (!blob.type.startsWith('image/')) return '';
          if (blob.size > 96 * 1024) return '';
          return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        } catch { return ''; }
      },

    async _pluginIconDataFromFile(file) {
        if (!file || !String(file.type).startsWith('image/')) return '';
        if (file.size > 96 * 1024) return '';
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
      },

    async _confirmPluginPermissions(manifest) {
        const perms = (manifest.permissions || []).filter((item) => item !== 'modules');
        if (!perms.length) return true;
        const labels = {
          network: '访问网络（net.fetch / loadImage）',
          storage: '在本机保存插件数据',
          assets: '在本机保存图片资源',
          clipboard: '写入剪贴板',
          openExternal: '打开外部链接',
        };
        const text = `插件「${manifest.name}」请求：${perms.map((item) => labels[item] || item).join('；')}。只安装可信插件，继续吗？`;
        return this._showConfirm(text, { title: '插件权限', confirmText: '安装', cancelText: '取消' });
      },

    async _fetchGithubRef(owner, repo, branch) {
        try {
          const res = await fetch(
            `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}?t=${Date.now()}`,
            { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
          if (!res.ok) return '';
          const data = await res.json().catch(() => null);
          return data?.object?.sha || '';
        } catch {
          return '';
        }
      },

    async _fetchGithubFile(owner, repo, ref, filePath) {
        const clean = String(filePath || '').replace(/^\.?\//, '');
        const encoded = clean.split('/').map((part) => encodeURIComponent(part)).join('/');
        // A commit SHA is immutable and raw serves it without CDN staleness, so
        // pinned reads skip the API entirely (the 60/hr unauthenticated quota is
        // shared by every Contents request).
        if (/^[0-9a-f]{40}$/i.test(String(ref || ''))) {
          const pinned = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encoded}`, { cache: 'force-cache', headers: { Accept: 'text/plain, */*' } });
          if (!pinned.ok) throw new Error(`下载失败 HTTP ${pinned.status}`);
          return pinned.text();
        }
        const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}&t=${Date.now()}`;
        try {
          const res = await fetch(apiUrl, {
            cache: 'no-store',
            headers: { Accept: 'application/vnd.github.raw' },
          });
          if (res.ok) return await res.text();
          // 403 / 429 is the unauthenticated rate limit; fall back to raw.
          if (res.status !== 403 && res.status !== 429) throw new Error(`下载失败 HTTP ${res.status}`);
          this._githubApiLimited = true;
        } catch (err) {
          if (err?.message?.startsWith('下载失败')) throw err;
        }
        // raw.githubusercontent ignores query strings for caching, so only use it
        // as a best-effort fallback when the Contents API is rate limited.
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encoded}?t=${Date.now()}`;
        const res = await fetch(rawUrl, { cache: 'reload', headers: { Accept: 'text/plain, */*' } });
        if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
        return res.text();
      },

    async _fetchGithubPlugin(raw) {
        let text = String(raw || '').trim().replace(/^github:/i, '');
        const match = text.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
        if (match) text = `${match[1]}/${match[2]}`;
        text = text.replace(/\.git$/i, '').replace(/\/+$/, '');
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text)) throw new Error('请输入 owner/repo 或 GitHub 仓库地址');
        const [owner, repo] = text.split('/');
        if (!this._validPluginName(repo)) throw new Error(`仓库名必须以 ${PLUGIN_PREFIX} 开头`);
        let ref = '';
        for (const branch of ['main', 'master']) {
          ref = await this._fetchGithubRef(owner, repo, branch);
          if (ref) break;
        }
        const candidates = ref ? [ref] : ['main', 'master'];
        let manifest = null;
        let code = '';
        let lastError = null;
        for (const candidate of candidates) {
          try {
            manifest = this._validatePluginManifest(
              JSON.parse(await this._fetchGithubFile(owner, repo, candidate, 'plugin.json')), repo);
            code = await this._fetchGithubFile(owner, repo, candidate, manifest.entry);
            lastError = null;
            break;
          } catch (err) {
            manifest = null;
            lastError = err;
          }
        }
        if (!manifest) {
          throw lastError || new Error(`无法读取 ${owner}/${repo} 的插件清单`);
        }
        if (!manifest.repository) manifest.repository = `https://github.com/${owner}/${repo}`;
        return {
          manifest,
          code,
          source: `github:${owner}/${repo}`,
          version: manifest.version || '0.0.0',
          pinned: Boolean(ref),
        };
      },

    async _fetchPnpmPlugin(raw) {
        const pkg = String(raw || '').trim().replace(/^(pnpm|npm):/i, '');
        if (!pkg || pkg.startsWith('@')) throw new Error('暂只支持无 scope 的 PNPM 包名');
        if (!this._validPluginName(pkg)) throw new Error(`包名必须以 ${PLUGIN_PREFIX} 开头`);
        const meta = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`, { cache: 'no-store' }).then(async (res) => {
          if (!res.ok) throw new Error(`PNPM 包不存在或不可访问 HTTP ${res.status}`);
          return res.json();
        });
        if (!this._validPluginName(meta.name)) throw new Error(`包名必须以 ${PLUGIN_PREFIX} 开头`);
        const version = meta.version || '0.0.0';
        const base = `https://unpkg.com/${encodeURIComponent(pkg)}@${encodeURIComponent(version)}/`;
        const manifest = this._validatePluginManifest(JSON.parse(await this._fetchPluginText(`${base}plugin.json`)), meta.name);
        const code = await this._fetchPluginText(`${base}${manifest.entry}`);
        return { manifest, code, source: `pnpm:${pkg}`, version };
      },

    _addonPackName() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `NEON-addonpack-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
      },

    async _exportAddonPack() {
        const records = this._pluginRecords();
        if (!records.length) {
          this._toast('还没有安装插件，没什么可导出的', 'info', 2600);
          return;
        }
        const encoder = new TextEncoder();
        const entries = [];
        const remote = [];
        const locals = [];
        for (const record of records) {
          const source = String(record.source || '');
          if (source.startsWith('local:')) locals.push(record);
          else remote.push({ id: record.id, name: record.name, source, version: record.version || '0.0.0', enabled: record.enabled !== false });
        }
        const name = this._addonPackName();
        const info = {
          format: 'neonaddpk',
          formatVersion: 1,
          name,
          version: '1.0.0',
          author: 'NEON//SCOPE',
          createdAt: new Date().toISOString(),
          app: APP_VERSION_TAG,
          description: `整合包，包含 ${remote.length} 个远程插件与 ${locals.length} 个本地插件`,
        };
        entries.push({ name: 'info.json', data: encoder.encode(JSON.stringify(info, null, 2)) });
        const addonList = {
          format: 'neonaddpk',
          formatVersion: 1,
          pinned: true,
          autoUpgrade: false,
          createdAt: info.createdAt,
          plugins: remote,
          local: locals.map((record) => ({ id: record.id, name: record.name, version: record.version || '0.0.0', path: `local_pack/${record.id}` })),
        };
        entries.push({ name: 'addon_list.json', data: encoder.encode(JSON.stringify(addonList, null, 2)) });
        for (const record of locals) {
          const entry = String(record.entry || 'index.js').replace(/^\.\//, '');
          const manifest = {
            ...(record.manifest || {}),
            name: record.name,
            id: record.id,
            version: record.version || '0.0.0',
            entry,
            apiVersion: Number(record.manifest?.apiVersion) || 3,
            permissions: record.manifest?.permissions || ['modules'],
          };
          entries.push({ name: `local_pack/${record.id}/plugin.json`, data: encoder.encode(JSON.stringify(manifest, null, 2)) });
          entries.push({ name: `local_pack/${record.id}/${entry}`, data: encoder.encode(String(record.code || '')) });
          if (typeof record.iconData === 'string' && record.iconData.startsWith('data:image/')) {
            const base64 = record.iconData.split(',')[1] || '';
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            entries.push({ name: `local_pack/${record.id}/icon.png`, data: bytes });
          }
        }
        entries.push({
          name: 'README.txt',
          data: encoder.encode([
            'NEON//SCOPE 整合包（.neonaddpk）',
            '',
            'zip 结构：',
            '  info.json        整合包基本信息（名称 / 版本 / 创建时间 / 宿主版本）',
            '  addon_list.json  所需插件清单，含版本号；合并时不会自动升级已安装插件',
            '  local_pack/      本地插件源码，导入时自动放入插件目录',
            '',
            '这个压缩包就是一个普通 zip，扩展名只是约定。',
          ].join('\n')),
        });
        const zip = await createZip(entries);
        const blob = new Blob([zip], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}.neonaddpk`;
        a.click();
        URL.revokeObjectURL(url);
        this._toast(`已导出整合包：${remote.length} 个远程插件 · ${locals.length} 个本地插件`, 'success', 4200);
        return addonList;
      },

    async _importAddonPackFile(file) {
        if (!file) return;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const files = await readZip(bytes);
          const decoder = new TextDecoder();
          const readJson = (path) => {
            const data = files.get(path);
            return data ? JSON.parse(decoder.decode(data)) : null;
          };
          const list = readJson('addon_list.json');
          if (!list) throw new Error('整合包里缺少 addon_list.json');
          const info = readJson('info.json') || {};
          const installed = new Map(this._pluginRecords().map((item) => [item.id, item]));
    
          // 本地插件：把 local_pack 下的文件还原成 File 列表，走本地安装流程
          const groups = new Map();
          for (const [path, data] of files) {
            if (!path.startsWith('local_pack/')) continue;
            const relative = path.slice('local_pack/'.length);
            const [dir, ...rest] = relative.split('/');
            if (!dir || !rest.length) continue;
            if (!groups.has(dir)) groups.set(dir, []);
            const fileName = rest.join('/');
            const fake = new File([data], fileName.split('/').pop(), { type: 'text/plain' });
            Object.defineProperty(fake, 'webkitRelativePath', { value: `${dir}/${fileName}` });
            groups.get(dir).push(fake);
          }
          let localInstalled = 0;
          const skipped = [];
          for (const [dir, group] of groups) {
            try {
              // 已安装且版本不同则跳过：整合包不自动升级本地插件
              const manifestFile = group.find((file) => String(file.webkitRelativePath || '').endsWith('/plugin.json'));
              let packManifest = null;
              if (manifestFile) {
                try { packManifest = JSON.parse(await manifestFile.text()); } catch { packManifest = null; }
              }
              const packId = String(packManifest?.id || dir);
              const existing = this._pluginRecords().find((record) => record.id === packId);
              if (existing && packManifest && String(existing.version) !== String(packManifest.version)) {
                skipped.push(`${existing.name}（已装 ${existing.version}，包内 ${packManifest.version}，不自动升级）`);
                continue;
              }
              await this._installLocalPluginFiles(group);
              localInstalled += 1;
            } catch (err) {
              this._toast(`本地插件导入失败：${err.message}`, 'error', 4200);
            }
          }
    
          // 远程插件：已装的一律跳过，不自动升级；只补缺
          let remoteInstalled = 0;
          for (const item of list.plugins || []) {
            const source = String(item.source || '');
            const existing = installed.get(item.id);
            if (existing) {
              if (String(existing.version) !== String(item.version)) skipped.push(`${item.name}（已装 ${existing.version}，包内 ${item.version}，不自动升级）`);
              continue;
            }
            try {
              const kind = source.startsWith('pnpm:') ? 'pnpm' : 'github';
              const target = source.includes(':') ? source.slice(source.indexOf(':') + 1) : source;
              await this._installPluginSource(kind, target);
              remoteInstalled += 1;
            } catch (err) {
              this._toast(`安装 ${item.name} 失败：${err.message}`, 'error', 5000);
            }
          }
          const parts = [`本地 ${localInstalled} 个`, `远程 ${remoteInstalled} 个`];
          if (skipped.length) parts.push(`跳过 ${skipped.length} 个（版本不同，未升级）`);
          this._toast(`整合包「${info.name || file.name}」导入完成：${parts.join(' · ')}`, 'success', 5200);
          this._renderPluginManager();
        } catch (err) {
          this._toast(`整合包导入失败：${err.message}`, 'error', 6000);
        }
      },

    _openMarket() {
        const modal = $('#marketModal');
        if (!modal) return;
        modal.classList.remove('hidden');
        const host = $('#marketHost');
        if (host && !host.value) host.value = safeRead('neon.market.host') || '';
        this._renderMarket();
      },

    _closeMarket() {
        $('#marketModal')?.classList.add('hidden');
      },

    async _renderMarket() {
        const host = String($('#marketHost')?.value || '').trim();
        try { safeStore('neon.market.host', host); } catch { /* 存储不可用 */ }
        const list = $('#marketResults');
        const status = $('#marketStatus');
        if (!list) return;
        list.innerHTML = '';
        if (status) status.textContent = '正在加载…';
        try {
          if (host) {
            const client = createMarketClient();
            const data = await client.list(host, { limit: 40 });
            if (status) status.textContent = `远程市场 · ${data.total || data.items.length} 个插件`;
            for (const item of data.items) {
              list.appendChild(this._marketCard({
                name: item.name || item.id,
                version: item.latestVersion || '',
                subtitle: `${item.author || '未知作者'} · ${(item.tags || []).join(' / ')}`,
                sources: item.sources || [],
              }));
            }
            if (!data.items.length) list.innerHTML = '<p class="section-help">市场里没有插件</p>';
          } else {
            const records = this._pluginRecords();
            const history = this._pluginHistory();
            const sources = collectMarketSources(records, history);
            // 作者仓库：把 Tatsukini 名下的插件仓库也纳入本地聚合
            const authorSources = await collectAuthorSources('Tatsukini');
            const knownSources = new Set(sources.map((item) => item.source));
            for (const item of authorSources) {
              if (!knownSources.has(item.source)) sources.push(item);
            }
            if (!sources.length) {
              if (status) status.textContent = '本地聚合：没有可查询的来源';
              list.innerHTML = '<p class="section-help">还没有安装过插件，安装后会在这里列出可下载版本。</p>';
              return;
            }
            const entries = await aggregateLocalMarket(sources, {
              onError: (source, err) => console.warn('[market] 聚合失败', source, err),
            });
            if (status) status.textContent = `本地聚合 · ${entries.length} 个插件 · ${sources.length} 个来源`;
            for (const entry of entries) {
              list.appendChild(this._marketCard({
                name: entry.name,
                version: entry.latestVersion || '',
                subtitle: entry.source,
                versions: entry.versions.map((v) => v.version),
                sources: [{ type: entry.source.split(':')[0], source: entry.source }],
              }));
            }
          }
        } catch (err) {
          if (status) status.textContent = `市场不可用：${err.message}`;
          list.innerHTML = `<p class="section-help">${this._esc(err.message)}</p>`;
        }
      },

    _marketCard({ name, version, subtitle = '', versions = [], sources = [] }) {
        const card = document.createElement('div');
        card.className = 'market-item';
        const source = sources[0]?.source || sources[0]?.repo || '';
        const options = (versions.length ? versions : [version]).filter(Boolean)
          .map((v) => `<option value="${this._esc(v)}">${this._esc(v)}</option>`).join('');
        card.innerHTML = `
          <div class="market-item-main">
            <div class="market-item-name">${this._esc(name)} <em style="color:var(--muted);font-style:normal">${this._esc(version || '')}</em></div>
            <div class="market-item-meta">${this._esc(subtitle || source)}</div>
          </div>
          ${options ? `<select class="select">${options}</select>` : ''}
          <button class="btn ghost" data-market-install ${source ? '' : 'disabled'}>安装</button>`;
        const select = card.querySelector('select');
        const button = card.querySelector('[data-market-install]');
        button?.addEventListener('click', async () => {
          const target = source || (sources[0]?.repo ? `github:${sources[0].repo}` : '');
          if (!target) return;
          button.disabled = true;
          button.textContent = '安装中…';
          try {
            const kind = target.startsWith('pnpm:') ? 'pnpm' : 'github';
            const value = target.replace(/^(github|pnpm):/, '');
            await this._installPluginSource(kind, value);
            await this._dedupePluginRecords({ silent: true });
            button.textContent = '已安装';
          } catch (err) {
            button.disabled = false;
            button.textContent = '安装';
            this._toast(`安装失败：${err.message}`, 'error', 5000);
          }
        });
        if (select && version) select.value = version;
        return card;
      },

    _pluginHistory() {
        try {
          const parsed = JSON.parse(safeRead('neon.plugin.history') || '[]');
          return Array.isArray(parsed) ? parsed : [];
        } catch { return []; }
      },

    async _installPlugin(kind) {
        const raw = this.dom.pluginSourceInput?.value || '';
        try {
          await this._installPluginSource(kind, raw);
        } catch (err) {
          this.dom.pluginStatus.textContent = `插件安装失败：${err.message}`;
          this._toast(`插件安装失败：${err.message}`, 'error', 5200);
        }
      },

    async _installPluginSource(kind, raw) {
        this.dom.pluginStatus.textContent = '正在下载并校验插件…';
        const data = kind === 'github' ? await this._fetchGithubPlugin(raw) : await this._fetchPnpmPlugin(raw);
        if (!(await this._confirmPluginPermissions(data.manifest))) {
          this.dom.pluginStatus.textContent = '已取消安装';
          return null;
        }
        if (data.manifest.unknownPermissions?.length) {
          this._toast(`已忽略未知权限：${data.manifest.unknownPermissions.join('、')}`, 'info', 4200);
        }
        const records = this._pluginRecords().filter((p) => p.id !== (data.manifest.id || data.manifest.name.toLowerCase()));
        const record = {
          id: String(data.manifest.id || data.manifest.name.toLowerCase()),
          name: data.manifest.name,
          version: data.version,
          source: data.source,
          entry: data.manifest.entry,
          manifest: data.manifest,
          code: data.code,
          enabled: true,
          installedAt: new Date().toISOString(),
          lastError: '',
        };
        // 包里若有 1:1 图标就一起存下来，插件列表里当图标用
        if (data.manifest.icon) {
          const iconName = String(data.manifest.icon);
          const src = String(data.source || '');
          let iconUrl = '';
          if (src.startsWith('github:')) iconUrl = `https://raw.githubusercontent.com/${src.slice(7)}/HEAD/${iconName}`;
          else if (src.startsWith('pnpm:')) iconUrl = `https://unpkg.com/${src.slice(5)}/${iconName}`;
          if (iconUrl) record.iconData = await this._pluginIconDataFromUrl(iconUrl);
        }
        records.push(record);
        this._savePluginRecords(records);
        if (this._standaloneSettings) {
          this._renderPluginManager();
          this._notifyPluginsChanged();
          this.dom.pluginStatus.textContent = `已安装 ${record.name}，主窗口正在启用`;
          this._toast(`插件已安装 · ${record.name}`, 'success', 2800);
          return record;
        }
        const loaded = await this._activatePlugin(record);
        this._renderPluginManager();
        this.dom.pluginStatus.textContent = loaded ? `已安装并启用 ${record.name}` : `已安装 ${record.name}，但激活失败`;
        if (loaded) this._toast(`插件已安装 · ${record.name}`, 'success', 2800);
        return record;
      },

    async _installLocalPluginFiles(fileList) {
        try {
          const files = Array.from(fileList || []);
          if (!files.length) return;
          const normalized = (file) => String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
          const manifests = files.filter((file) => normalized(file).toLowerCase().endsWith('/plugin.json') || normalized(file).toLowerCase() === 'plugin.json');
          manifests.sort((a, b) => normalized(a).split('/').length - normalized(b).split('/').length);
          if (!manifests.length) throw new Error('文件夹根目录缺少 plugin.json');
          const manifestFile = manifests[0];
          const manifestPath = normalized(manifestFile);
          const root = manifestPath.split('/').slice(0, -1).join('/');
          const folderName = root.split('/').filter(Boolean).pop() || '';
          const manifest = this._validatePluginManifest(JSON.parse(await manifestFile.text()), folderName);
          if (!(await this._confirmPluginPermissions(manifest))) {
            this.dom.pluginStatus.textContent = '已取消安装';
            return;
          }
          if (manifest.unknownPermissions?.length) {
            this._toast(`已忽略未知权限：${manifest.unknownPermissions.join('、')}`, 'info', 4200);
          }
          const entryPath = (root ? `${root}/` : '') + manifest.entry.replace(/^\.\//, '');
          const entryFile = files.find((file) => normalized(file) === entryPath);
          if (!entryFile) throw new Error(`文件夹中缺少入口文件：${manifest.entry}`);
          const code = await entryFile.text();
          const id = String(manifest.id || manifest.name.toLowerCase());
          const records = this._pluginRecords().filter((p) => p.id !== id);
          const record = {
            id,
            name: manifest.name,
            version: manifest.version || '0.0.0',
            source: `local:${folderName || manifest.name}`,
            entry: manifest.entry,
            manifest,
            code,
            enabled: true,
            installedAt: new Date().toISOString(),
            lastError: '',
          };
          records.push(record);
          this._savePluginRecords(records);
          if (this._standaloneSettings) {
            this._renderPluginManager();
            this._notifyPluginsChanged();
            this.dom.pluginStatus.textContent = `已导入本地插件 ${record.name}，主窗口正在启用`;
            this._toast(`本地插件已导入 · ${record.name}`, 'success', 2800);
            return;
          }
          const loaded = await this._activatePlugin(record);
          this._renderPluginManager();
          this.dom.pluginStatus.textContent = loaded ? `已导入本地插件 ${record.name}` : `已导入 ${record.name}，但激活失败`;
          if (loaded) this._toast(`本地插件已导入 · ${record.name}`, 'success', 2800);
        } catch (err) {
          this.dom.pluginStatus.textContent = `本地插件导入失败：${err.message}`;
          this._toast(`本地插件导入失败：${err.message}`, 'error', 5200);
        }
      },

    async _checkPluginUpdates() {
        const records = this._pluginRecords();
        if (!records.length) {
          this.dom.pluginStatus.textContent = '还没有安装插件';
          return;
        }
        const remote = records.filter((record) => !String(record.source || '').startsWith('local:'));
        if (!remote.length) {
          this.dom.pluginStatus.textContent = '本地插件没有更新源，请重新导入文件夹';
          return;
        }
        this.dom.pluginStatus.textContent = '正在检查插件更新…';
        this._githubApiLimited = false;
        const updates = [];
        const failures = [];
        let checked = 0;
        for (const record of remote) {
          try {
            const data = await this._fetchPluginUpdate(record);
            checked += 1;
            if (!data) continue;
            const newer = this._versionNewer(data.version, record.version);
            const remoteHash = await this._pluginCodeHash(data.code);
            const drifted = record.codeHash
              ? Boolean(remoteHash) && remoteHash !== record.codeHash
              : typeof record.code === 'string' && record.code !== data.code;
            if (newer || drifted) {
              updates.push({
                id: record.id,
                name: record.name,
                currentVersion: record.version || '0.0.0',
                latestVersion: data.version,
                note: !newer && drifted ? '代码已变化' : '',
                source: record.source,
              });
            }
          } catch (err) {
            failures.push(`${record.name}: ${err.message}`);
            console.warn(`[NEON//SCOPE] Update check failed for ${record.id}:`, err);
          }
        }
        const fallbackNote = this._githubApiLimited ? '（GitHub API 限流，已用 CDN 回退）' : '';
        if (!updates.length) {
          this.dom.pluginStatus.textContent = checked
            ? `已检查 ${checked} 个插件，均为最新版本${fallbackNote}`
            : `更新检查失败：${failures[0] || '请检查网络后重试'}`;
          if (checked) this._toast('所有插件均为最新版本', 'success', 2600);
          return;
        }
        this.dom.pluginStatus.textContent = `发现 ${updates.length} 个可用更新`;
        if (this._isNative) {
          try { window.chrome.webview.postMessage({ action: 'plugin-update-prompt', updates }); } catch { /* bridge is optional */ }
          return;
        }
        const confirmed = await this._showConfirm(
          `发现 ${updates.length} 个插件更新，全部更新吗？`,
          { title: '插件更新', confirmText: '全部更新', cancelText: '取消' }
        );
        if (confirmed) await this._applyPluginUpdates(updates.map((item) => item.id));
      },

    _versionNewer(latest, current) {
        const parse = (value) => String(value || '0').split(/[.-]/).map((part) => {
          const match = String(part).match(/^\d+/);
          return match ? Number(match[0]) : 0;
        });
        const a = parse(latest);
        const b = parse(current);
        const length = Math.max(a.length, b.length);
        for (let i = 0; i < length; i += 1) {
          const left = a[i] || 0;
          const right = b[i] || 0;
          if (left !== right) return left > right;
        }
        return false;
      },

    async _fetchPluginUpdate(record) {
        const source = String(record.source || '');
        if (source.startsWith('github:')) return this._fetchGithubPlugin(source.slice(7));
        if (source.startsWith('pnpm:')) return this._fetchPnpmPlugin(source.slice(5));
        throw new Error('本地插件没有更新源');
      },

    async _applyPluginUpdates(ids) {
        const wanted = new Set((Array.isArray(ids) ? ids : []).map((item) => String(item)));
        if (!wanted.size) return;
        if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `正在更新 ${wanted.size} 个插件…`;
        let updated = 0;
        const failures = [];
        for (const id of wanted) {
          const record = this._pluginRecords().find((item) => item.id === id);
          if (!record) continue;
          try {
            const data = await this._fetchPluginUpdate(record);
            if (!data) throw new Error('更新源没有返回数据');
            const next = {
              ...record,
              name: data.manifest.name,
              version: data.version,
              entry: data.manifest.entry,
              manifest: data.manifest,
              code: data.code,
              enabled: true,
              installedAt: new Date().toISOString(),
              lastError: '',
            };
            const records = this._pluginRecords().filter((item) => item.id !== id);
            records.push(this._pluginPersistRecord(next));
            this._savePluginRecords(records);
            const ok = await this._activatePlugin(next);
            if (ok) updated += 1;
            else failures.push(`${record.name}: ${next.lastError || '激活失败'}`);
          } catch (err) {
            failures.push(`${record.name}: ${err.message}`);
          }
        }
        this._renderPluginManager();
        this._renderLibrary();
        this.visualizer?.syncOverlay();
        if (this.dom.pluginStatus) {
          this.dom.pluginStatus.textContent = failures.length
            ? `已更新 ${updated} 个，${failures.length} 个失败：${failures.join('；')}`
            : `已更新 ${updated} 个插件`;
        }
        this._toast(failures.length ? `插件更新完成，${failures.length} 个失败` : `插件已更新 · ${updated} 个`,
          failures.length ? 'error' : 'success', 4200);
        if (this._isNative) this._notifyPluginsChanged();
      },

    async _reloadPlugin(id) {
        const record = this._pluginRecords().find((item) => item.id === id);
        if (!record) return;
        const remote = String(record.source || '').startsWith('github:') || String(record.source || '').startsWith('pnpm:');
        if (!remote) {
          await this._activatePlugin(record);
          return;
        }
        try {
          const data = await this._fetchPluginUpdate(record);
          if (!data) throw new Error('更新源没有返回数据');
          const next = {
            ...record,
            name: data.manifest.name,
            version: data.version,
            entry: data.manifest.entry,
            manifest: data.manifest,
            code: data.code,
            enabled: true,
            installedAt: new Date().toISOString(),
            lastError: '',
          };
          // 更新时同样拉一次图标，避免只有全新安装才带图标
          if (data.manifest.icon) {
            const iconName = String(data.manifest.icon);
            const src = String(data.source || record.source || '');
            let iconUrl = '';
            if (src.startsWith('github:')) iconUrl = `https://raw.githubusercontent.com/${src.slice(7)}/HEAD/${iconName}`;
            else if (src.startsWith('pnpm:')) iconUrl = `https://unpkg.com/${src.slice(5)}/${iconName}`;
            if (iconUrl) next.iconData = await this._pluginIconDataFromUrl(iconUrl);
          }
          const records = this._pluginRecords().filter((item) => item.id !== id);
          records.push(this._pluginPersistRecord(next));
          this._savePluginRecords(records);
          const ok = await this._activatePlugin(next);
          if (this.dom.pluginStatus) {
            this.dom.pluginStatus.textContent = ok
              ? `已重新下载并加载 ${record.name}`
              : `重载 ${record.name} 失败：${next.lastError || '激活失败'}`;
          }
        } catch (err) {
          if (this.dom.pluginStatus) this.dom.pluginStatus.textContent = `重载 ${record.name} 失败：${err.message}`;
          this._toast(`插件重载失败：${err.message}`, 'error', 4200);
        }
      },

    _pluginPersistRecord(record) {
        const { _deactivate, _modules, ...rest } = record;
        return rest;
      },

    async _pluginCodeHash(code) {
        try {
          const bytes = new TextEncoder().encode(String(code || ''));
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        } catch {
          return '';
        }
      },

    _notifyPluginsChanged() {
        // 让另一个窗口（设置窗口）装完插件后，主窗口立刻热加载，不用重启程序。
        try { localStorage.setItem('neon.plugins.rev', String(Date.now())); } catch { /* storage may be unavailable */ }
        if (!this._isNative) return;
        try { window.chrome.webview.postMessage({ action: 'plugins-changed' }); } catch { /* bridge is optional */ }
      },

    _watchPluginChangesAcrossWindows() {
        if (this._pluginWatchBound) return;
        this._pluginWatchBound = true;
        window.addEventListener('storage', (event) => {
          if (event.key !== 'neon.plugins.rev') return;
          if (this._standaloneSettings) return;
          this._reloadPluginsFromStorage?.().catch(() => {});
        });
      },

  // ── 插件 API 3 扩展（2026-12-22）：离线音频分析 / 时间轴写入 ──────────────
  // 主要能力放在 API 层：插件拿到的是只读分析结果与受控的 cue 写入入口，
  // 不直接改宿主状态，也不需要改动插件管理器。
  _pluginCachedAnalysis() {
    const cache = this._pluginAnalysis;
    const buffer = this.audio?.buffer || null;
    if (!cache || !buffer || cache.buffer !== buffer || !cache.result) return null;
    return cache.result;
  },

  async _pluginAnalyzeAudio({ force = false } = {}) {
    const buffer = this.audio?.buffer;
    if (!buffer) throw new Error('当前没有已加载的音频');
    if (!this._pluginAnalysis) this._pluginAnalysis = { buffer: null, result: null, promise: null };
    const cache = this._pluginAnalysis;
    if (!force && cache.buffer === buffer) {
      if (cache.result) return cache.result;
      if (cache.promise) return cache.promise;
    }
    // 让出一帧，避免在插件激活 / 点击事件里同步阻塞 UI
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!force && cache.buffer === buffer && cache.result) return cache.result;
    const bpmHint = Number(this.state.midiMerged?.bpm || this.state.midi?.bpm || this.state.basicInfo?.bpm) || 0;
    const promise = Promise.resolve().then(() => analyzeAudioBuffer(buffer, { bpmHint }));
    cache.promise = promise;
    try {
      const result = await promise;
      cache.buffer = buffer;
      cache.result = result;
      this._emitPluginEvent('analysis', { duration: result.duration, bpm: result.bpm, drops: result.drops.length });
      return result;
    } finally {
      if (cache.promise === promise) cache.promise = null;
    }
  },

  _pluginTimelineCommit(cues, removed = 0) {
    if (!cues.length && !removed) return;
    if (cues.length) {
      this.state.animationCues = this.state.animationCues || [];
      this.state.animationCues.push(...cues);
      this.state.animationCues.sort((a, b) => a.time - b.time);
      this._tlSelectedId = cues[0].id;
    }
    this._renderAnimationCues?.();
    this._persist?.();
  },

  _pluginTimelineAddEffects(pluginId, effects = []) {
    const list = Array.isArray(effects) ? effects : [];
    const total = Number(this.audio?.duration) || 0;
    const allowed = ['chroma-shake', 'glow', 'exposure', 'blur', 'motion-blur'];
    const cues = [];
    for (const raw of list.slice(0, 128)) {
      if (!raw || typeof raw !== 'object') continue;
      const time = Math.max(0, Number(raw.time) || 0);
      if (total > 0 && time > total) continue;
      const duration = clamp(Number(raw.duration) || 0.9, 0.15, 30);
      const effect = allowed.includes(raw.effect) ? raw.effect : 'glow';
      const amount = clamp(Math.round(Number(raw.amount) || 45), 1, 100);
      const parts = [`${formatCueTime(time)} effect ${effect}`, `duration=${duration.toFixed(2)}`, `amount=${amount}`];
      if (effect === 'chroma-shake') {
        parts.push(`split=${['rg', 'rb', 'gb'].includes(raw.split) ? raw.split : 'rg'}`);
        parts.push(`direction=${clamp(Math.round(Number(raw.direction) || 0), -360, 360)}`);
        parts.push(`jitter=${clamp(Math.round(Number(raw.jitter) || 45), 0, 100)}`);
        parts.push(`tear=${clamp(Math.round(Number(raw.tear) || 25), 0, 100)}`);
        parts.push(`noise=${clamp(Math.round(Number(raw.noise) || 18), 0, 100)}`);
        parts.push(`scan=${clamp(Math.round(Number(raw.scan) || 30), 0, 100)}`);
        parts.push(`border=${clamp(Math.round(Number(raw.border) || 20), 0, 100)}`);
        parts.push(`sensitivity=${clamp(Math.round(Number(raw.sensitivity) || 100), 0, 300)}`);
      }
      for (const cue of parseAnimationScript(parts.join(' '))) {
        cue.generatedBy = pluginId;
        cue.track = Number.isInteger(raw.track) ? raw.track : 0;
        cues.push(cue);
      }
    }
    if (cues.length) this._pushAnimationHistory?.();
    this._pluginTimelineCommit(cues);
    return cues.map((cue) => ({ id: cue.id, type: cue.type, time: cue.time, duration: cue.duration, effect: cue.params?.effect || '' }));
  },

  _pluginTimelineAddCues(pluginId, lines = []) {
    const list = Array.isArray(lines) ? lines : [lines];
    const cues = [];
    for (const line of list.slice(0, 128)) {
      for (const cue of parseAnimationScript(String(line || ''))) {
        cue.generatedBy = pluginId;
        cues.push(cue);
      }
    }
    if (cues.length) this._pushAnimationHistory?.();
    this._pluginTimelineCommit(cues);
    return cues.map((cue) => ({ id: cue.id, type: cue.type, time: cue.time, duration: cue.duration }));
  },

  _pluginTimelineGenerated(pluginId) {
    return (this.state.animationCues || [])
      .filter((cue) => cue.generatedBy === pluginId)
      .map((cue) => ({ id: cue.id, type: cue.type, time: cue.time, duration: cue.duration, effect: cue.params?.effect || '' }));
  },

  _pluginTimelineRemoveGenerated(pluginId) {
    const cues = this.state.animationCues || [];
    const kept = cues.filter((cue) => cue.generatedBy !== pluginId);
    const removed = cues.length - kept.length;
    if (!removed) return 0;
    this._pushAnimationHistory?.();
    this.state.animationCues = kept;
    if (this._tlSelectedId && !kept.some((cue) => cue.id === this._tlSelectedId)) this._tlSelectedId = null;
    this._renderAnimationCues?.();
    this._persist?.();
    return removed;
  },

  async _activatePlugin(record) {
        const previous = this._pluginRuntimes.get(record.id);
        try {
          if (previous?.deactivate) { try { await previous.deactivate(); } catch { /* ignore */ } }
          const blob = new Blob([record.code], { type: 'text/javascript' });
          const url = URL.createObjectURL(blob);
          let module;
          try { module = await import(url); } finally { URL.revokeObjectURL(url); }
          if (typeof module.activate !== 'function') throw new Error('插件必须导出 activate(context)');
          const pending = [];
          const pendingSections = [];
          const pendingPanels = [];
          const pluginId = record.id;
          const runtime = { deactivate: null, types: [], settingsSchema: [] };
  const emitSettings = (key, value) => {
            const handlers = this._pluginEventMap?.get(pluginId)?.get('settings');
            if (!handlers?.size) return;
            for (const handler of handlers) {
      try { handler({ plugin: pluginId, key, value }); } catch (err) { console.warn('[NEON//SCOPE] Plugin settings handler failed:', err); }
    }
  };
  // 注意：context 里的 getter 的 this 指向 context 子对象（audio/stage/theme），
  // 不是 NeonScopeApp；必须用闭包捕获的 self 访问宿主实例，否则 hasAudio/time 等会 undefined。
  const self = this;
  const context = {
            apiVersion: 3,
            app: 'NEON//SCOPE',
            version: { app: APP_VERSION_TAG, channel: APP_CHANNEL_KIND, api: 3 },
            plugin: { id: pluginId, name: record.name, version: record.version },
            // 宿主声明的命名钩子：插件只能在这里挂载，不直接改宿主代码
            hooks: {
              on: (name, fn, options = {}) => this._addPluginHook(pluginId, 'listener', name, fn, options.priority),
              wrap: (name, fn, options = {}) => this._addPluginHook(pluginId, 'wrap', name, fn, options.priority),
              emit: (name, payload) => this._emitPluginHook(`plugin:${name}`, payload),
              list: () => this._hookNames(),
            },
            registerModule: (spec) => pending.push(spec),
            /** 在设置 → 插件 页里注入一块面板（给插件管理器这类插件用）。 */
            registerSettingsPanel: (spec) => {
              if (!spec || typeof spec.mount !== 'function') return;
              pendingPanels.push({
                id: String(spec.id || `panel-${pendingPanels.length + 1}`).slice(0, 48),
                label: String(spec.label || '插件面板').slice(0, 32),
                mount: spec.mount,
              });
            },
            /** 插件管理能力：给「插件管理器」插件用的特权接口。 */
            addons: {
              list: () => this._pluginRecords().map((p) => ({
                id: p.id, name: p.name, version: p.version,
                enabled: p.enabled !== false, source: p.source || '',
                // 让管理器能看到每个插件声明的 API 版本，便于判断是否需要升级
                apiVersion: Number(p.manifest?.apiVersion) || 2,
                modules: Array.isArray(p._modules) ? p._modules.length : (Number(p.moduleCount) || 0),
              })),
              install: async (source, kind = 'github') => {
                const record = await this._installPluginSource(kind, String(source || ''));
                return record ? { id: record.id, name: record.name, version: record.version } : null;
              },
              remove: async (id) => {
                const record = this._pluginRecords().find((p) => p.id === id);
                if (!record) return false;
                const runtime = this._pluginRuntimes.get(id);
                if (runtime?.deactivate) { try { await runtime.deactivate(); } catch { /* ignore */ } }
                this._pluginRuntimes.delete(id);
                this._pluginSections.delete(id);
                this._pluginSettingsPanels?.delete(id);
                this._removePluginModules(record);
                this._clearPluginScopedData?.(id);
                this._savePluginRecords(this._pluginRecords().filter((p) => p.id !== id));
                this._renderPluginManager();
                this._renderPluginInspectorSections();
                this._renderLibrary();
                this._notifyPluginsChanged?.();
                this._persist();
                return true;
              },
              enable: async (id) => {
                const record = this._pluginRecords().find((p) => p.id === id);
                if (!record || record.enabled !== false) return false;
                const records = this._pluginRecords().map((p) => (p.id === id ? { ...p, enabled: true } : p));
                this._savePluginRecords(records);
                await this._activatePlugin(this._pluginRecords().find((p) => p.id === id));
                this._renderPluginManager();
                return true;
              },
              disable: async (id) => {
                const record = this._pluginRecords().find((p) => p.id === id);
                if (!record || record.enabled === false) return false;
                const runtime = this._pluginRuntimes.get(id);
                if (runtime?.deactivate) { try { await runtime.deactivate(); } catch { /* ignore */ } }
                this._pluginRuntimes.delete(id);
                this._pluginSections.delete(id);
                this._pluginSettingsPanels?.delete(id);
                this._removePluginModules(record);
                const records = this._pluginRecords().map((p) => (p.id === id ? { ...p, enabled: false } : p));
                this._savePluginRecords(records);
                this._renderPluginManager();
                this._renderPluginInspectorSections();
                this._renderLibrary();
                this._persist();
                return true;
              },
            },
            registerInspectorSection: (spec) => {
              if (!spec || typeof spec.mount !== 'function') return;
              pendingSections.push({
                id: String(spec.id || `section-${pendingSections.length + 1}`).slice(0, 48),
                label: String(spec.label || '插件面板').slice(0, 32),
                code: String(spec.code || 'PLUGIN').slice(0, 24),
                mount: spec.mount,
              });
            },
            log: (...args) => console.log(`[plugin:${pluginId}]`, ...args),
            toast: (message, tone = 'info') => this._toast(String(message), tone, 3000),
            settings: {
              define: (schema) => { runtime.settingsSchema = this._pluginSettingsSchemaShape(schema); },
              get: (key, fallback = null) => {
                const values = this._pluginSettingsValues(pluginId);
                return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : fallback;
              },
              all: () => ({ ...this._pluginSettingsValues(pluginId) }),
              set: (key, value) => {
                if (typeof key !== 'string' || !key) throw new Error('settings.set 需要字符串 key');
                this._pluginSettingsSet(pluginId, key, value);
                emitSettings(key, value);
                this._pluginNotifySettingsChanged(pluginId, key);
              },
              onChange: (handler) => this._pluginOn(pluginId, 'settings', handler),
            },
            storage: this._pluginDataApi(pluginId),
            assets: this._pluginAssetsApi(pluginId),
            net: { fetch: (url, options) => this._pluginNetFetch(record, url, options) },
            loadImage: (src, options) => this._pluginLoadImage(record, src, options),
            on: (event, handler) => this._pluginOn(pluginId, String(event), handler),
            openExternal: (url) => {
              this._requirePluginPermission(record, 'openExternal', 'openExternal');
              this._openExternal(String(url));
            },
            clipboard: {
              writeText: async (text) => {
                this._requirePluginPermission(record, 'clipboard', 'clipboard.writeText');
                await navigator.clipboard.writeText(String(text ?? ''));
              },
            },
    
            // ── 音频分析（只读，无需权限）──────────────────────────────────
            audio: {
              frame: () => this.audio._lastFrame || null,
      get time() { return self.audio.getTime() || 0; },
      get duration() { return Number(self.audio.duration) || 0; },
      get playing() { return !!self.audio.playing; },
      get hasAudio() { return !!self.audio.hasAudio; },
      get bpm() { return Number(self.audio._lastFrame?.bpm) || 0; },
      get beatPhase() { return Number(self.audio._lastFrame?.beatPhase) || 0; },
              level: () => {
                const f = this.audio._lastFrame;
                return f ? {
                  rmsL: f.rmsL, rmsR: f.rmsR, peakL: f.peakL, peakR: f.peakR,
                  low: f.low, mid: f.mid, high: f.high, energy: f.energy, centroid: f.centroid,
                } : null;
              },
              spectrum: (bars = 64) => {
                const size = clamp(Math.round(Number(bars) || 64), 4, 512);
                const out = new Float32Array(size);
                try { this.audio.getMiniSpectrum(out, size); } catch { /* silent */ }
                return out;
              },
      waveform: () => this.audio._lastFrame?.tdL || new Float32Array(0),
      /** 离线分析整首音频（能量 / 频段 / onset / BPM / beats / drops / buildUps）。结果按当前音频缓存。 */
      analyze: (options = {}) => this._pluginAnalyzeAudio(options),
      /** 读取已缓存的离线分析；没有分析过时返回 null。 */
      getAnalysis: () => this._pluginCachedAnalysis(),
    },
    
            // ── 舞台与工程（只读）──────────────────────────────────────────
            stage: {
              get width() { return STAGE_W; },
              get height() { return STAGE_H; },
      get fps() { return Number(self.visualizer?.fps) || 0; },
      get exporting() { return !!self.state.exporting; },
      get editing() { return !!self.state.settings.editing; },
            },
            project: {
              modules: () => (this.state.modules || []).map((mod) => ({
                id: mod.id, type: mod.type, title: mod.title || '',
                x: mod.x, y: mod.y, w: mod.w, h: mod.h,
                hidden: !!mod.hidden, opacity: mod.opacity ?? 1,
                rotation: mod.rotation || 0,
              })),
              selected: () => {
                const mod = this._selected();
                return mod ? { id: mod.id, type: mod.type, title: mod.title || '', x: mod.x, y: mod.y, w: mod.w, h: mod.h } : null;
              },
              info: () => ({ ...(this.state.info || {}) }),
              midi: () => {
                const midi = this.state.midiMerged || this.state.midi;
                return midi ? {
                  files: (this.state.midiLayers || []).length,
                  tracks: Number(midi.trackCount) || 0,
                  notes: Number(midi.noteCount) || 0,
                  duration: Number(midi.duration) || 0,
                  bpm: Number(midi.bpm) || 0,
                } : null;
              },
      animation: () => (this.state.animationCues || []).map((cue) => ({
        id: cue.id, type: cue.type, time: cue.time, duration: cue.duration,
      })),
    },
    // ── 时间轴写入（受控）：插件自动生成的动画动作 ─────────────────────────
    timeline: {
      cues: () => (this.state.animationCues || []).map((cue) => ({
        id: cue.id, type: cue.type, time: cue.time, duration: cue.duration,
        effect: cue.params?.effect || '', value: cue.value || '',
        generatedBy: cue.generatedBy || '',
      })),
      addCue: (script) => this._pluginTimelineAddCues(pluginId, script),
      addEffects: (effects) => this._pluginTimelineAddEffects(pluginId, effects),
      generated: () => this._pluginTimelineGenerated(pluginId),
      removeGenerated: () => this._pluginTimelineRemoveGenerated(pluginId),
    },
    theme: {
              get: () => this._resolveThemeColors(),
      get accent() { return self.state.settings.accent; },
            },
            ui: {
              confirm: (message, options = {}) => this._showConfirm(String(message), {
                title: options.title || '确认操作',
                confirmText: options.confirmText || '确认',
                cancelText: options.cancelText || '取消',
              }),
              setEditing: (value) => this._setEditing(!!value),
              seek: (seconds) => this.audio.seek(clamp(Number(seconds) || 0, 0, Number(this.audio.duration) || 0)),
            },
            draw: {
              roundRect, spacedText, fitCanvasText, withAlpha, rgba, mixHex, lighten, darken,
              clamp, lerp, hexToRgb, luminance,
            },
            files: {
              pick: ({ accept = '', multiple = false } = {}) => new Promise((resolve) => {
                const input = document.createElement('input');
                input.type = 'file';
                if (accept) input.accept = String(accept);
                input.multiple = !!multiple;
                input.style.display = 'none';
                document.body.appendChild(input);
                const done = (result) => { input.remove(); resolve(result); };
                input.addEventListener('change', () => done(Array.from(input.files || [])), { once: true });
                input.addEventListener('cancel', () => done([]), { once: true });
                input.click();
              }),
              readText: (file) => (typeof file?.text === 'function' ? file.text() : Promise.reject(new Error('readText 需要 File 对象'))),
              readBytes: (file) => (typeof file?.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.reject(new Error('readBytes 需要 File 对象'))),
            },
          };
          await module.activate(context);
    
          // Validate everything before touching the live registry so a broken
          // update leaves the previously working version in place.
          const prepared = pending.map((spec) => this._buildPluginModule(record, spec));
    
          if (previous?.types?.length) {
            for (const type of previous.types) {
              delete MODULE_DEFS[type];
              delete MODULE_OPTIONS[type];
              unregisterPluginDrawer(type);
              const index = MODULE_ORDER.indexOf(type);
              if (index >= 0) MODULE_ORDER.splice(index, 1);
            }
          }
    
          const registered = [];
          for (const item of prepared) {
            MODULE_DEFS[item.type] = item.def;
            if (!MODULE_ORDER.includes(item.type)) MODULE_ORDER.push(item.type);
            MODULE_OPTIONS[item.type] = item.options;
            registerPluginDrawer(item.type, item.draw);
            registered.push(item.type);
          }
    
          runtime.deactivate = typeof module.deactivate === 'function' ? module.deactivate : null;
          runtime.types = registered;
          runtime.sections = pendingSections;
          runtime.panels = pendingPanels;
          runtime.addons = context.addons;
          this._pluginRuntimes.set(record.id, runtime);
          if (pendingSections.length) this._pluginSections.set(record.id, pendingSections);
          else this._pluginSections.delete(record.id);
          if (pendingPanels.length) this._pluginSettingsPanels.set(record.id, pendingPanels);
          else this._pluginSettingsPanels.delete(record.id);
          this._renderPluginInspectorSections();
          this._renderPluginSettingsPanels();
          record._deactivate = runtime.deactivate;
          record._modules = registered;
          record.moduleCount = registered.length;
          record.settingsSchema = runtime.settingsSchema;
          record.codeHash = await this._pluginCodeHash(record.code);
          record.lastError = '';
          record.enabled = true;
          const records = this._pluginRecords();
          const index = records.findIndex((p) => p.id === record.id);
          const persistable = this._pluginPersistRecord(record);
          if (index >= 0) {
            records[index] = {
              ...records[index],
              enabled: true,
              moduleCount: registered.length,
              settingsSchema: runtime.settingsSchema,
              codeHash: record.codeHash,
              lastError: '',
            };
          } else records.push(persistable);
          this._savePluginRecords(records);
          this._renderLibrary();
          this.visualizer?.syncOverlay();
          return true;
        } catch (err) {
          record.lastError = err.message;
          record.enabled = Boolean(previous);
          this._pluginEventMap?.delete(record.id);
          const records = this._pluginRecords();
          const index = records.findIndex((p) => p.id === record.id);
          if (index >= 0) records[index] = { ...records[index], enabled: record.enabled, lastError: err.message };
          this._savePluginRecords(records);
          console.error(`[NEON//SCOPE] Plugin "${record.id}" failed:`, err);
          return false;
        }
      },

    _buildPluginModule(plugin, spec) {
        if (!spec || typeof spec !== 'object') throw new Error('registerModule 需要模块描述对象');
        if (typeof spec.draw !== 'function') throw new Error('模块缺少 draw 函数');
        const localId = String(spec.id || '').replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
        if (!localId) throw new Error('模块缺少 id');
        const type = `${plugin.id}:${localId}`;
        const def = {
          name: String(spec.name || localId),
          code: String(spec.code || 'PLUGIN MODULE'),
          glyph: String(spec.glyph || '◆').slice(0, 2),
          about: String(spec.about || `Plugin module from ${plugin.name}`),
          w: clamp(Number(spec.w) || 360, 100, 1200),
          h: clamp(Number(spec.h) || 220, 80, 800),
          category: String(spec.category || 'PLUGIN'),
          plugin: plugin.id,
        };
        if (spec.hiddenByDefault) def.defaultHidden = true;
        for (const [key, limit] of [['minW', 1200], ['maxW', 1200], ['minH', 800], ['maxH', 800]]) {
          const value = Number(spec[key]);
          if (Number.isFinite(value) && value > 0) def[key] = Math.min(value, limit);
        }
        if (def.minW && def.maxW && def.minW > def.maxW) [def.minW, def.maxW] = [def.maxW, def.minW];
        if (def.minH && def.maxH && def.minH > def.maxH) [def.minH, def.maxH] = [def.maxH, def.minH];
        if (typeof spec.onPointer === 'function') def.onPointer = spec.onPointer;
        if (typeof spec.icon === 'string' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(spec.icon) && spec.icon.length < 96 * 1024) {
          def.icon = spec.icon;
        }
        return {
          type,
          def,
          options: Array.isArray(spec.options) ? spec.options.filter((o) => o && o.key).slice(0, 40) : [],
          draw: spec.draw,
        };
      },

    _hookState() {
        if (!this._hooks) this._hooks = { listeners: new Map(), wrappers: new Map() };
        return this._hooks;
      },

    _hookPriority(priority) {
        const table = { highest: 400, high: 200, normal: 0, low: -200, lowest: -400 };
        if (typeof priority === 'number' && Number.isFinite(priority)) return priority;
        return table[String(priority || 'normal')] ?? 0;
      },

    _addPluginHook(pluginId, kind, name, fn, priority) {
        if (typeof name !== 'string' || !name || typeof fn !== 'function') return () => {};
        const state = this._hookState();
        const map = kind === 'wrap' ? state.wrappers : state.listeners;
        if (!map.has(name)) map.set(name, []);
        const entry = { pluginId, fn, priority: this._hookPriority(priority) };
        map.get(name).push(entry);
        map.get(name).sort((a, b) => b.priority - a.priority);
        return () => {
          const list = map.get(name);
          if (!list) return;
          const index = list.indexOf(entry);
          if (index >= 0) list.splice(index, 1);
          if (!list.length) map.delete(name);
        };
      },

    _clearPluginHooks(pluginId) {
        const state = this._hookState();
        for (const map of [state.listeners, state.wrappers]) {
          for (const [name, list] of map) {
            const kept = list.filter((entry) => entry.pluginId !== pluginId);
            if (kept.length) map.set(name, kept);
            else map.delete(name);
          }
        }
      },

    _emitPluginHook(name, payload) {
        const list = this._hookState().listeners.get(name);
        if (!list || !list.length) return payload;
        for (const entry of [...list]) {
          try { entry.fn(payload); } catch (err) { console.warn('[NEON//SCOPE] hook failed:', name, entry.pluginId, err); }
        }
        return payload;
      },

    _applyPluginHook(name, value, ...extra) {
        const list = this._hookState().wrappers.get(name);
        if (!list || !list.length) return value;
        let current = value;
        for (const entry of [...list]) {
          try {
            const next = entry.fn(current, ...extra);
            if (next !== undefined) current = next;
          } catch (err) { console.warn('[NEON//SCOPE] wrap failed:', name, entry.pluginId, err); }
        }
        return current;
      },

    _hookNames() {
        const state = this._hookState();
        return {
          listeners: [...state.listeners.keys()].sort(),
          wrappers: [...state.wrappers.keys()].sort(),
        };
      },

    async _loadEnabledPlugins() {
        // 每次加载插件前先核对 API 模组（插件管理器）在不在，缺了就按当前频道自动下载
        await this._ensureAddonApi();
        const records = this._orderedPluginRecords(this._pluginRecords());
        for (const record of records) {
          if (!record.enabled) continue;
          await this._activatePlugin(record);
        }
        this._restorePluginModulesFromStorage();
        this._renderPluginManager();
        this._emitPluginHook('app:plugins-ready', { count: records.length });
      },

    async _ensureAddonApi() {
        try {
          if (this._pluginManagerAvailable()) return true;
          await this._installAddonManager();
          if (this._pluginManagerAvailable()) {
            this._toast('已自动安装 API 模组（插件管理器）', 'success', 3200);
            return true;
          }
          return false;
        } catch (err) {
          console.warn('[NEON//SCOPE] API 模组自动安装失败：', err);
          return false;
        }
      },

    _orderedPluginRecords(records) {
        const list = (records || []).filter((record) => record && record.enabled !== false);
        const byId = new Map(list.map((record) => [record.id, record]));
        const manifestOf = (record) => record.manifest || {};
        const result = [];
        const state = new Map(); // id -> 'visiting' | 'done'
    
        const conflictsWith = (record) => {
          const meta = manifestOf(record);
          const declared = Array.isArray(meta.conflicts) ? meta.conflicts : [];
          return declared
            .map((item) => String(item).replace(/@.*/, ''))
            .filter((id) => byId.has(id));
        };
    
        const visit = (record, stack) => {
          const mark = state.get(record.id);
          if (mark === 'done') return;
          if (mark === 'visiting') {
            this._pluginLoadWarning(record.id, `循环依赖：${[...stack, record.id].join(' → ')}`);
            return;
          }
          state.set(record.id, 'visiting');
          const meta = manifestOf(record);
          // loadAfter 先加载，loadBefore 后加载（这里只保证 after 的顺序）
          const after = Array.isArray(meta.loadAfter) ? meta.loadAfter.map(String) : [];
          for (const dep of after) {
            const target = byId.get(dep);
            if (target) visit(target, [...stack, record.id]);
          }
          const depends = meta.depends && typeof meta.depends === 'object' ? meta.depends : {};
          for (const [depId, range] of Object.entries(depends)) {
            if (depId === 'neon-scope' || depId === 'api') continue;
            if (!byId.has(depId)) this._pluginLoadWarning(record.id, `缺少依赖 ${depId}${range ? `（${range}）` : ''}`);
          }
          for (const other of conflictsWith(record)) {
            this._pluginLoadWarning(record.id, `与已安装插件 ${other} 声明冲突`);
          }
          state.set(record.id, 'done');
          result.push(record);
        };
    
        for (const record of list) visit(record, []);
        // 关闭的插件保持原顺序排在后面，不参与排序但也不丢
        for (const record of records || []) {
          if (!list.includes(record)) result.push(record);
        }
        return result;
      },

    _pluginLoadWarning(pluginId, message) {
        const record = this._pluginRecords().find((item) => item.id === pluginId);
        const text = `插件 ${record?.name || pluginId}：${message}`;
        console.warn('[NEON//SCOPE]', text);
        this._pluginLoadWarnings = this._pluginLoadWarnings || [];
        this._pluginLoadWarnings.push(text);
        if (this._pluginLoadWarnings.length > 40) this._pluginLoadWarnings.shift();
      },

    async _reloadPluginsFromStorage() {
        const records = this._pluginRecords();
        const enabled = new Set(records.filter((record) => record.enabled).map((record) => record.id));
        for (const id of [...this._pluginRuntimes.keys()]) {
          if (enabled.has(id)) continue;
          this._removePluginModules({ id, _modules: [] });
          this._clearPluginHooks(id);
        }
        for (const record of this._orderedPluginRecords(records)) {
          if (!record.enabled) continue;
          await this._activatePlugin(record);
        }
        this._restorePluginModulesFromStorage({ allowWithoutRestore: true });
        this._renderPluginManager();
        this._renderLibrary();
        this.visualizer?.syncOverlay();
        this._persist();
      },

    _restorePluginModulesFromStorage({ allowWithoutRestore = false } = {}) {
        try {
          // The persisted project is only authoritative when the user asked for it.
          // Running this on a fresh boot re-appended the previous session's whole
          // module list (with fresh timestamp IDs) on top of the default project,
          // which duplicated modules on every launch.
          if (!allowWithoutRestore && !this._forceRestore && !this.state.settings.restoreAutosave) return;
          const pluginTypes = new Set();
          for (const runtime of this._pluginRuntimes.values()) {
            for (const type of runtime.types || []) pluginTypes.add(type);
          }
          if (!pluginTypes.size) return;
          const raw = JSON.parse(safeRead(STORAGE_KEY) || '{}');
          if (!Array.isArray(raw.modules)) return;
          const existing = new Set((this.state.modules || []).map((m) => m.id));
          const missing = [];
          for (const mod of raw.modules) {
            if (!mod || !pluginTypes.has(mod.type) || existing.has(mod.id)) continue;
            existing.add(mod.id);
            missing.push(mod);
          }
          if (!missing.length) return;
          const restored = this._sanitizeModules(missing);
          this.state.modules = [...(this.state.modules || []), ...restored];
          this.visualizer?.syncOverlay();
          this._renderLibrary();
          this._persist();
        } catch { /* ignore corrupt legacy state */ }
      },

  _removePluginModules(record) {
    const runtime = this._pluginRuntimes.get(record.id);
    this._pluginTimelineRemoveGenerated(record.id);
    const types = runtime?.types?.length ? runtime.types : (record._modules || []);
        for (const type of types) {
          delete MODULE_DEFS[type];
          delete MODULE_OPTIONS[type];
          unregisterPluginDrawer(type);
          const index = MODULE_ORDER.indexOf(type);
          if (index >= 0) MODULE_ORDER.splice(index, 1);
        }
        this._pluginRuntimes.delete(record.id);
        this._pluginEventMap?.delete(record.id);
        const removed = (this.state.modules || []).filter((m) => String(m.type).startsWith(`${record.id}:`));
        for (const mod of removed) {
          this.visualizer?.states?.delete(mod.id);
          if (this._moduleMenuId === mod.id) this._moduleMenuId = null;
        }
        if (removed.length) {
          const removedIds = new Set(removed.map((mod) => mod.id));
          this.state.modules = (this.state.modules || []).filter((m) => !removedIds.has(m.id));
          if (this.state.selectedId && removedIds.has(this.state.selectedId)) {
            this.state.selectedId = null;
            this._syncSelectionUI(null);
          }
        }
        const slots = this._layoutSlots();
        let slotsChanged = false;
        for (const slot of slots) {
          const modules = slot?.layout?.modules;
          if (!Array.isArray(modules)) continue;
          const kept = modules.filter((m) => !String(m?.type).startsWith(`${record.id}:`));
          if (kept.length !== modules.length) {
            slot.layout.modules = kept;
            slotsChanged = true;
          }
        }
        if (slotsChanged) safeStore(LAYOUT_SLOTS_KEY, JSON.stringify(slots));
        record._modules = [];
      },

    async _removePlugin(id) {
        const records = this._pluginRecords();
        const record = records.find((p) => p.id === id);
        if (!record) return;
        if (this._standaloneSettings) {
          this._savePluginRecords(records.filter((p) => p.id !== id));
          this._clearPluginScopedData(id);
          this._renderPluginManager();
          this._notifyPluginsChanged();
          this._toast(`插件已卸载 · ${record.name}`, 'info', 2400);
          return;
        }
        if (record._deactivate) { try { await record._deactivate(); } catch { /* ignore */ } }
        this._removePluginModules(record);
        this._clearPluginScopedData(id);
        this._savePluginRecords(records.filter((p) => p.id !== id));
        this._renderPluginManager();
        this._renderLibrary();
        this.visualizer?.syncOverlay();
        this._persist();
        this._toast(`插件已卸载 · ${record.name}`, 'info', 2400);
      },

    async _togglePlugin(id) {
        const records = this._pluginRecords();
        const record = records.find((p) => p.id === id);
        if (!record) return;
        if (this._standaloneSettings) {
          record.enabled = !record.enabled;
          this._savePluginRecords(records);
          this._renderPluginManager();
          this._notifyPluginsChanged();
          return;
        }
        if (record.enabled) {
          if (record._deactivate) { try { await record._deactivate(); } catch { /* ignore */ } }
          this._removePluginModules(record);
          record.enabled = false;
          this._savePluginRecords(records);
        } else {
          await this._activatePlugin(record);
        }
        this._renderPluginManager();
        this._renderLibrary();
        this.visualizer?.syncOverlay();
        this._persist();
      },

  };
}
