// Copyright (C) 2026 Tatsukini
// js/app/updates.js — 版本比较 / 更新通道 / 更新下载 / 独立舞台窗口
// 由 app.js 的 NeonScopeApp 类方法拆出；通过 Object.assign(NeonScopeApp.prototype, updatesMixin(ctx)) 安装。
// 依赖的顶层常量/工具由 app.js 以 ctx 注入（见 app.js 末尾 __APP_CTX）。
export function updatesMixin(ctx) {
  const { clamp, safeRead, safeStore, APP_CHANNEL_KIND, APP_VERSION_TAG, $, STORAGE_KEY, CHANNEL_SWITCH_KEY, APP_CHANNELS } = ctx;
  return {
    _appVersionTuple(tag) {
        const text = String(tag || '').trim();
        const base = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(text);
        if (!base) return null;
        const date = /_(\d{3,4})(?=_|$)/.exec(text.slice(base[0].length));
        const num = /_num\.(\d+)/i.exec(text);
        const hotfix = /_hotfix(\d+)/i.exec(text);
        const tail = /_(\d+)$/.exec(text);
        return [
          Number(base[1]), Number(base[2]), Number(base[3]),
          Number(date?.[1] || 0),
          Number(num?.[1] || 0),
          Number(hotfix?.[1] || 0),
          Number(tail?.[1] || 0),
        ];
      },

    _compareAppVersions(a, b) {
        const left = this._appVersionTuple(a);
        const right = this._appVersionTuple(b);
        if (left && right) {
          for (let i = 0; i < left.length; i += 1) {
            if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
          }
          return 0;
        }
        return String(a || '').localeCompare(String(b || ''), 'en', { numeric: true, sensitivity: 'base' });
      },

    _currentChannel() {
        return APP_CHANNELS[this.state.settings.updateChannel] || APP_CHANNELS.canary;
      },

    _channelRisks(target) {
        const items = [];
        if (target === 'stable') {
          items.push({ tone: 'fatal', text: '正式版可能无法识别 Canary 新增的模块类型、选项和设置项；未备份的工程内容会在打开或保存时被丢弃。' });
          items.push({ tone: 'fatal', text: '依赖 Canary 新 API 的插件在正式版中会加载失败并被停用。' });
          items.push({ tone: 'fatal', text: '切换会替换当前 EXE 并重启应用；请先保存正在编辑的工程。' });
          items.push({ tone: 'warn', text: '正式版更新频率更低，你正在使用的 Canary 新功能可能暂时缺失。' });
        } else {
          items.push({ tone: 'fatal', text: 'Canary 可能随时调整存档结构，在 Canary 保存的工程可能无法再被正式版正确打开。' });
          items.push({ tone: 'fatal', text: 'Canary 包含测试中的功能，可能崩溃或影响正在进行的导出。' });
          items.push({ tone: 'warn', text: '插件可能依赖即将变化的 API，升级前建议确认插件兼容性。' });
        }
        items.push({ tone: 'warn', text: '切换会下载约 90 MB 的安装包并重启应用；自动更新、插件与其它本机设置会保留。' });
        items.push({ tone: 'warn', text: 'GitHub 下载可能受网络或接口限流影响；失败时可用发布页手动下载。' });
        return items;
      },

    async _githubJson(url) {
        const headers = { Accept: 'application/vnd.github+json' };
        let response = null;
        try { response = await fetch(url, { cache: 'no-store', headers }); } catch { response = null; }
        if (!response || !response.ok) {
          response = await this._pluginProxyFetch(url, { headers, timeout: 20000 });
        }
        if (!response.ok) {
          if (response.status === 404) throw new Error('目标通道还没有发布版本');
          throw new Error(response.status === 403 || response.status === 429
            ? `GitHub API 限流 (HTTP ${response.status})，请稍后再试`
            : `GitHub API 请求失败 (HTTP ${response.status})`);
        }
        const data = await response.json().catch(() => null);
        if (!data || typeof data !== 'object') throw new Error('GitHub 返回了无法识别的数据');
        return data;
      },

    async _channelLatestRelease(channelId) {
        const channel = APP_CHANNELS[channelId] || APP_CHANNELS.canary;
        const release = await this._githubJson(`https://api.github.com/repos/${channel.repo}/releases/latest`);
        if (typeof release.tag_name !== 'string') throw new Error('目标通道还没有发布版本');
        return release;
      },

    _syncUpdateUI() {
        const channel = this._currentChannel();
        if (this.dom.autoUpdateToggle) this.dom.autoUpdateToggle.checked = this.state.settings.autoUpdate === true;
        if (this.dom.updateChannelSwitch) {
          for (const button of this.dom.updateChannelSwitch.querySelectorAll('[data-channel]')) {
            button.classList.toggle('active', button.dataset.channel === channel.id);
            button.setAttribute('aria-pressed', button.dataset.channel === channel.id ? 'true' : 'false');
          }
        }
        if (this.dom.updateChannelHint) {
          this.dom.updateChannelHint.textContent = `${channel.label}：${channel.summary}`;
        }
      },

    _requestChannelSwitch(target) {
        const next = APP_CHANNELS[target];
        const current = this._currentChannel();
        if (!next || next.id === current.id) return;
        this._pendingChannelTarget = next.id;
        if (this.dom.channelSwitchTitle) this.dom.channelSwitchTitle.textContent = `切换到${next.label}通道`;
        if (this.dom.channelSwitchIntro) {
          this.dom.channelSwitchIntro.textContent = `当前通道：${current.label}。${next.summary}切换前会自动把当前工程与设置备份为 JSON。`;
        }
        if (this.dom.channelRiskList) {
          this.dom.channelRiskList.innerHTML = this._channelRisks(next.id).map((item) => (
            `<li class="${item.tone === 'fatal' ? 'risk-fatal' : 'risk-warn'}"><b>${item.tone === 'fatal' ? '致命风险' : '注意'}</b><span>${item.text}</span></li>`
          )).join('');
        }
        this._openModal('channelSwitch');
      },

    async _confirmChannelSwitch() {
        const target = this._pendingChannelTarget;
        const next = APP_CHANNELS[target];
        if (!next) return;
        this._closeModal('channelSwitch');
        this._pendingChannelTarget = null;
        const from = this._currentChannel();
        const status = (text) => {
          if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = text;
        };
        status(`正在准备切换到${next.label}…`);
        const backupPath = await this._backupProjectForChannelSwitch(from.id, next.id);
        this.state.settings.updateChannel = next.id;
        this._persist();
        this._syncUpdateUI();
        if (this._isNative) {
          try {
            window.chrome.webview.postMessage({ action: 'settings-updated', settings: this.state.settings, keybinds: this.keybinds });
          } catch { /* bridge is optional */ }
        }
        try {
          const release = await this._channelLatestRelease(next.id);
          const latestTag = release.tag_name;
          const asset = (release.assets || []).find((item) => /\.exe$/i.test(String(item.name || '')));
          const pageUrl = release.html_url ||
            `https://github.com/${next.repo}/releases/tag/${encodeURIComponent(latestTag)}`;
          this._pendingAppUpdate = {
            tag: latestTag,
            name: asset?.name || '',
            url: asset?.browser_download_url || '',
            size: Number(asset?.size) || 0,
            pageUrl,
            channel: next.id,
          };
          safeStore(CHANNEL_SWITCH_KEY, JSON.stringify({
            from: from.id,
            to: next.id,
            at: Date.now(),
            version: APP_VERSION_TAG,
            targetTag: latestTag,
            backupPath,
            notified: false,
          }));
          status(`正在下载${next.label} ${latestTag}…`);
          await this._downloadAppUpdate();
        } catch (err) {
          status(`切换失败：${err.message}`);
          this._toast(`切换通道失败：${err.message}`, 'error', 5200);
        }
      },

    async _backupProjectForChannelSwitch(from, to) {
        let project = {};
        try { project = JSON.parse(safeRead(STORAGE_KEY) || '{}'); } catch { project = {}; }
        const snapshot = {
          app: 'NEON//SCOPE',
          createdAt: new Date().toISOString(),
          from,
          to,
          version: APP_VERSION_TAG,
          settings: this.state.settings,
          keybinds: this.keybinds,
          exportSettings: this.exportSettings,
          project,
        };
        const json = JSON.stringify(snapshot);
        if (this._isNative) {
          try {
            const reply = await this._nativeRequest(
              { action: 'app-channel-backup', from, to, payload: json },
              'channel-backup-done',
              'channel-backup-error',
              8000,
            );
            if (reply?.path) return reply.path;
          } catch (err) {
            this._toast(`工程备份失败：${err.message}`, 'error', 5200);
          }
          return '';
        }
        try {
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `neon-scope-${from}-to-${to}-${Date.now()}.json`;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          return anchor.download;
        } catch {
          return '';
        }
      },

    _nativeRequest(payload, okAction, errorAction, timeout = 6000) {
        if (!this._isNative || !window.chrome?.webview) return Promise.reject(new Error('桌面桥不可用'));
        this._nativeReplies = this._nativeReplies || new Map();
        return new Promise((resolve, reject) => {
          const entry = { resolve, reject };
          entry.timer = setTimeout(() => {
            this._nativeReplies.delete(okAction);
            if (errorAction) this._nativeReplies.delete(errorAction);
            reject(new Error('等待桌面响应超时'));
          }, timeout);
          this._nativeReplies.set(okAction, { ...entry, ok: true });
          if (errorAction) this._nativeReplies.set(errorAction, { ...entry, ok: false });
          try {
            window.chrome.webview.postMessage(payload);
          } catch (err) {
            clearTimeout(entry.timer);
            this._nativeReplies.delete(okAction);
            if (errorAction) this._nativeReplies.delete(errorAction);
            reject(err);
          }
        });
      },

    _resolveNativeRequest(data) {
        const waiter = this._nativeReplies?.get(data?.action);
        if (!waiter) return false;
        clearTimeout(waiter.timer);
        this._nativeReplies.delete(data.action);
        const other = data.action === 'channel-backup-done' ? 'channel-backup-error' : 'channel-backup-done';
        this._nativeReplies.delete(other);
        if (waiter.ok) waiter.resolve(data);
        else waiter.reject(new Error(data?.message || '桌面操作失败'));
        return true;
      },

    async _checkAppUpdate({ auto = false } = {}) {
        if (this._appUpdateBusy) return;
        this._appUpdateBusy = true;
        const status = (text) => {
          if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = text;
        };
        if (this.dom.checkUpdateBtn) this.dom.checkUpdateBtn.disabled = true;
        const channel = this._currentChannel();
        status(`正在检查${channel.label}更新…`);
        try {
          const latest = await this._channelLatestRelease(channel.id);
          const latestTag = latest.tag_name;
          const sameBuildChannel = channel.id === APP_CHANNEL_KIND;
          const newer = this._compareAppVersions(latestTag, APP_VERSION_TAG) > 0;
          if (latestTag === APP_VERSION_TAG || (sameBuildChannel && !newer)) {
            status(`已是最新版本 · ${APP_VERSION_TAG}`);
            this._pendingAppUpdate = null;
            this._appUpdateNotifiedTag = null;
            if (!auto) this._toast('当前已是最新版本', 'success', 2600);
            return;
          }
          if (auto && !sameBuildChannel) {
            // The channel preference changed but the switch has not been installed yet;
            // never auto-replace the running channel in the background.
            status(`已选择${channel.label}通道，请手动检查更新完成切换`);
            return;
          }
          const asset = (latest.assets || []).find((item) => /\.exe$/i.test(String(item.name || '')));
          const pageUrl = latest.html_url ||
            `https://github.com/${channel.repo}/releases/tag/${encodeURIComponent(latestTag)}`;
          this._pendingAppUpdate = {
            tag: latestTag,
            name: asset?.name || '',
            url: asset?.browser_download_url || '',
            size: Number(asset?.size) || 0,
            pageUrl,
            channel: channel.id,
          };
          status(`发现${channel.label}新版本 ${latestTag}`);
          if (auto) {
            if (this._appUpdateNotifiedTag === latestTag) return;
            this._appUpdateNotifiedTag = latestTag;
            this._toast(`发现${channel.label}新版本 ${latestTag}，正在后台下载…`, 'info', 4200);
            await this._downloadAppUpdate();
            return;
          }
          const accepted = await this._showConfirm(
            `发现${channel.label}新版本 ${latestTag}（当前 ${APP_VERSION_TAG}）。现在下载并安装吗？`,
            { title: '软件更新', confirmText: '下载更新', cancelText: '稍后' },
          );
          if (accepted) await this._downloadAppUpdate();
          else status('已取消更新');
        } catch (err) {
          status(`检查失败：${err.message}`);
          if (!auto) this._toast(`检查更新失败：${err.message}`, 'error', 5200);
        } finally {
          this._appUpdateBusy = false;
          if (this.dom.checkUpdateBtn) this.dom.checkUpdateBtn.disabled = false;
        }
      },

    async _downloadAppUpdate() {
        const pending = this._pendingAppUpdate;
        if (!pending) return;
        if (!this._isNative || !pending.url) {
          this._openExternal(pending.pageUrl);
          if (this.dom.updateStatusText) {
            this.dom.updateStatusText.textContent = pending.url ? '请在发布页下载新版本' : '该版本没有可下载的 EXE，已打开发布页';
          }
          return;
        }
        this._appUpdateDownloadingTag = pending.tag;
        if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `正在下载 ${pending.tag}…`;
        try {
          window.chrome.webview.postMessage({
            action: 'app-update-download',
            url: pending.url,
            tag: pending.tag,
            name: pending.name,
            size: pending.size,
          });
        } catch { /* bridge is optional */ }
      },

    _onAppUpdateProgress(data) {
        if (!this.dom.updateStatusText) return;
        const percent = Number(data?.percent);
        const tag = data?.tag || this._appUpdateDownloadingTag || '';
        this.dom.updateStatusText.textContent = Number.isFinite(percent)
          ? `正在下载 ${tag} ${Math.round(clamp(percent, 0, 100))}%`
          : `正在下载 ${tag}…`;
      },

    async _onAppUpdateDownloaded(data) {
        const tag = data?.tag || this._pendingAppUpdate?.tag || '';
        this._appUpdateDownloadingTag = '';
        if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `更新已下载 · ${tag}`;
        this._toast(`更新已下载 · ${tag}`, 'success', 4200);
        const restart = await this._showConfirm(
          `新版本 ${tag} 已下载完成。立即重启并安装吗？应用会关闭，替换为新版本后自动重新启动。`,
          { title: '安装更新', confirmText: '立即重启安装', cancelText: '稍后手动重启' },
        );
        if (!restart) {
          if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = '更新已下载，再次检查更新即可安装';
          return;
        }
        try { window.chrome.webview.postMessage({ action: 'app-update-apply', tag }); } catch { /* bridge is optional */ }
      },

    _onAppUpdateError(data) {
        const message = data?.message || '下载更新失败';
        this._appUpdateDownloadingTag = '';
        if (this.dom.updateStatusText) this.dom.updateStatusText.textContent = `更新失败：${message}`;
        this._toast(`更新失败：${message}`, 'error', 5200);
      },

    _openStageWindow() {
        if (this._isNative) {
          try { window.chrome.webview.postMessage({ action: 'open-stage-window' }); } catch { /* noop */ }
        } else {
          const win = window.open(`${location.origin}/?stage=1`, 'neon-stage', 'width=1280,height=720');
          if (!win) this._toast('舞台窗口被浏览器拦截，请允许弹出窗口', 'error');
        }
        this._initStageBroadcast();
      },

    _initStageBroadcast() {
        if (this._stageChannel) return;
        try {
          this._stageChannel = new BroadcastChannel('neon-scope-stage-v1');
          this._stageLastSeen = 0;
          this._stageChannel.onmessage = (event) => {
            const data = event.data;
            if (data?.type === 'stage-ready' || data?.type === 'stage-heartbeat') {
              this._stageLastSeen = performance.now();
              this._startStageFrames();
            }
          };
          this._stageWatch = setInterval(() => {
            if (!this._stageLastSeen) return;
            if (performance.now() - this._stageLastSeen > 3200) this._stopStageFrames();
          }, 900);
        } catch { /* BroadcastChannel is optional */ }
      },

    _startStageFrames() {
        if (this._stageTimer || !this._stageChannel) return;
        const off = document.createElement('canvas');
        off.width = 960;
        off.height = 540;
        const offCtx = off.getContext('2d');
        let busy = false;
        this._stageTimer = setInterval(() => {
          if (busy || !this.visualizer?.canvas) return;
          busy = true;
          try {
            offCtx.drawImage(this.visualizer.canvas, 0, 0, off.width, off.height);
            off.toBlob((blob) => {
              busy = false;
              if (!blob || !this._stageChannel) return;
              this._stageChannel.postMessage({ type: 'frame', blob, time: this.audio.getTime() });
            }, 'image/jpeg', 0.78);
          } catch {
            busy = false;
          }
        }, 105);
      },

    _stopStageFrames() {
        if (this._stageTimer) clearInterval(this._stageTimer);
        this._stageTimer = null;
        this._stageLastSeen = 0;
      },

  };
}
