// 插件市场客户端（协议见 docs/MARKET_API.md / To Do 01）
// 远程模式：标准 /v1/market/* 接口
// 本地聚合：已安装与曾安装插件的 GitHub / npm 来源

const DEFAULT_TIMEOUT = 15000;

function normalizeBase(base) {
  return String(base || '').trim().replace(/\/+$/, '');
}

async function getJson(url, { timeout = DEFAULT_TIMEOUT } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      let message = '';
      try { message = (await res.json())?.error?.message || ''; } catch { /* 非 JSON 错误体 */ }
      throw new Error(message || `HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function createMarketClient() {
  return {
    async info(base) {
      return getJson(`${normalizeBase(base)}/v1/market/info`);
    },
    async list(base, { q = '', page = 1, limit = 30, sort = 'updated' } = {}) {
      const params = new URLSearchParams({ page: String(page), limit: String(limit), sort });
      if (q) params.set('q', q);
      const data = await getJson(`${normalizeBase(base)}/v1/market/addons?${params}`);
      return { items: Array.isArray(data.items) ? data.items : [], total: Number(data.total) || 0 };
    },
    async detail(base, id) {
      return getJson(`${normalizeBase(base)}/v1/market/addons/${encodeURIComponent(id)}`);
    },
    async versions(base, id) {
      const data = await getJson(`${normalizeBase(base)}/v1/market/addons/${encodeURIComponent(id)}/versions`);
      return Array.isArray(data.versions) ? data.versions : [];
    },
    async download(url, { timeout = 60000 } = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** 从已安装 / 曾安装插件记录中提取可聚合的来源 */
export function collectMarketSources(records, history = []) {
  const map = new Map();
  for (const record of [...(records || []), ...(history || [])]) {
    const source = String(record?.source || '');
    if (!source || source.startsWith('local:')) continue;
    if (map.has(source)) continue;
    map.set(source, {
      id: record.id || source,
      name: record.name || source,
      source,
      version: record.version || '',
    });
  }
  return [...map.values()];
}

/**
 * 本地聚合：GitHub 取 releases/tags，npm 取 registry 版本列表。
 * 返回与远程市场一致的结构：{ id, name, versions: [{ version, source }] }
 */
export async function aggregateLocalMarket(sources, { onError } = {}) {
  const out = [];
  for (const item of sources) {
    const entry = { id: item.id, name: item.name, source: item.source, versions: [], origin: 'local' };
    try {
      if (item.source.startsWith('github:')) {
        const repo = item.source.slice('github:'.length);
        const [releases, tags] = await Promise.all([
          getJson(`https://api.github.com/repos/${repo}/releases?per_page=20`).catch(() => []),
          getJson(`https://api.github.com/repos/${repo}/tags?per_page=20`).catch(() => []),
        ]);
        const seen = new Set();
        for (const release of releases || []) {
          const version = String(release.tag_name || '').replace(/^v/i, '');
          if (!version || seen.has(version)) continue;
          seen.add(version);
          entry.versions.push({ version, source: item.source, publishedAt: release.published_at || '' });
        }
        for (const tag of tags || []) {
          const version = String(tag.name || '').replace(/^v/i, '');
          if (!version || seen.has(version)) continue;
          seen.add(version);
          entry.versions.push({ version, source: item.source });
        }
      } else if (item.source.startsWith('pnpm:')) {
        const pkg = item.source.slice('pnpm:'.length);
        const meta = await getJson(`https://registry.npmjs.org/${encodeURIComponent(pkg)}`);
        for (const [version, value] of Object.entries(meta?.versions || {})) {
          entry.versions.push({ version, source: `${item.source}`, publishedAt: value?.dist?.tarball ? '' : '' });
        }
      }
    } catch (err) {
      onError?.(item.source, err);
    }
    if (entry.versions.length) {
      entry.versions.sort((a, b) => compareVersion(b.version, a.version));
      entry.latestVersion = entry.versions[0].version;
      out.push(entry);
    }
  }
  return out;
}

export function compareVersion(a, b) {
  const parse = (value) => String(value || '0').split(/[.-]/).map((part) => {
    const match = String(part).match(/^\d+/);
    return match ? Number(match[0]) : 0;
  });
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

/** 开发者全量：该用户名下所有插件仓库 + 其 npm 包 */
export async function collectAuthorSources(author) {
  const out = [];
  const seen = new Set();
  const push = (item) => {
    if (!item?.source || seen.has(item.source)) return;
    seen.add(item.source);
    out.push(item);
  };
  try {
    const repos = await getJson(`https://api.github.com/users/${encodeURIComponent(author)}/repos?per_page=100&sort=updated`);
    for (const repo of Array.isArray(repos) ? repos : []) {
      if (repo.archived || repo.fork) continue;
      const name = String(repo.name || '');
      const desc = String(repo.description || '').toLowerCase();
      // 排除应用本体仓库（NEON//SCOPE 主程序与其 Canary 分支）
      const isApplication = /neon[\\s_-]?scope|audio[-\\s]?visualization/i.test(name) || desc.includes('audio visualizer');
      if (isApplication) continue;
      // 插件仓库：名称以 Tatsukini-Neon- 开头，或描述里写明插件
      const looksPlugin = /^tatsukini-neon-/i.test(name) || desc.includes('neon//scope 插件') || desc.includes('neon//scope plugin');
      if (!looksPlugin) continue;
      push({ id: name, name, source: `github:${repo.full_name}`, version: '' });
    }
  } catch { /* 网络不可用时静默 */ }
  try {
    const search = await getJson(`https://registry.npmjs.org/-/v1/search?text=maintainer:${encodeURIComponent(author)}&size=100`);
    for (const item of search?.objects || []) {
      const pkg = item?.package;
      if (!pkg?.name) continue;
      push({ id: pkg.name, name: pkg.name, source: `pnpm:${pkg.name}`, version: pkg.version || '' });
    }
  } catch { /* 忽略 npm 失败 */ }
  return out;
}