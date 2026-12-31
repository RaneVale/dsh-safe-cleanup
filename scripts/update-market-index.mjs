#!/usr/bin/env node
/**
 * Regenerate market/index.json (DSH plugin market index, format 1).
 *
 * Usage:
 *   node scripts/update-market-index.mjs --commit <40-hex-sha> [--timestamp <unix-seconds>]
 *
 * The index pins a Git source to an exact commit, so run this AFTER the release
 * commit exists, then commit the regenerated index (see README "发布新版本").
 * Existing versions are preserved; the current package.json version is appended
 * or replaced in place.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const commit = arg('commit');
if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
  console.error('error: --commit <40-hex lowercase sha> is required');
  process.exit(1);
}
const timestamp = arg('timestamp') ? Number(arg('timestamp')) : Math.floor(Date.now() / 1000);
if (!Number.isInteger(timestamp) || timestamp <= 0) {
  console.error('error: --timestamp must be a positive integer (unix seconds)');
  process.exit(1);
}

const iconSvg = readFileSync(join(ROOT, 'market', 'icon.svg'), 'utf8').trim();
const icon = `data:image/svg+xml;base64,${Buffer.from(iconSvg, 'utf8').toString('base64')}`;

const indexPath = join(ROOT, 'market', 'index.json');
const existing = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { format: 1 };
const priorPlugins = Array.isArray(existing.plugins) ? existing.plugins : [];
const prior = priorPlugins.find((plugin) => plugin.name === pkg.name) ?? { name: pkg.name };
const priorVersions = Array.isArray(prior.versions) ? prior.versions : [];

const versions = [
  ...priorVersions.filter((entry) => entry.version !== pkg.version),
  {
    version: pkg.version,
    publishTimestamp: timestamp,
    source: { type: 'git', url: 'https://github.com/RaneVale/dsh-safe-cleanup', commit },
    engines: { dsh: pkg.engines.dsh },
  },
].sort((left, right) => (left.version < right.version ? 1 : left.version > right.version ? -1 : 0));

const index = {
  format: 1,
  title: { en: 'dsh Safe Cleanup', zh: '安全清理' },
  description: {
    en: 'Official plugin index for dsh Safe Cleanup — safe cache and orphan-file cleanup for DeepSeek Harness.',
    zh: 'dsh-safe-cleanup 官方插件索引 —— 面向 DeepSeek Harness 的安全清理插件，自动保护 DSH 修改过的系统/配置文件及所有已装插件数据。',
  },
  metadata: {
    categories: {
      cleanup: { title: { en: 'Cleanup', zh: '清理' } },
    },
    labels: {
      featured: { title: { en: 'Featured', zh: '精选' } },
    },
    sortKeys: {
      stars: { title: { en: 'Stars', zh: 'Star 数' }, order: 'desc' },
    },
  },
  plugins: [
    ...priorPlugins.filter((plugin) => plugin.name !== pkg.name),
    {
      name: pkg.name,
      title: { en: 'dsh Safe Cleanup', zh: '安全清理' },
      description: {
        en: 'Safe cleanup for DeepSeek Harness: classified scan of caches and orphan files, risk tiers, two-phase confirmation and a restorable quarantine — while structurally protecting DSH-modified system/config files and all installed plugin data. Zero runtime dependencies, Docker and desktop.',
        zh: '面向 DeepSeek Harness 的安全清理插件：分类扫描缓存与孤儿文件、风险分档、两段式确认与可恢复隔离区；结构性保护 DSH 修改过的系统/配置文件及所有已装插件数据。零运行时依赖，Docker 与桌面版通用。',
      },
      icon,
      author: typeof pkg.author === 'string' ? pkg.author : pkg.author?.name ?? 'RaneVale',
      homepage: pkg.homepage,
      repository: { url: 'https://github.com/RaneVale/dsh-safe-cleanup' },
      metadata: {
        category: 'cleanup',
        keywords: pkg.keywords ?? [],
        labels: ['featured'],
        sortKeys: { stars: 0 },
      },
      versions,
    },
  ],
};

writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
console.log(`updated market/index.json: ${pkg.name}@${pkg.version} -> ${commit.slice(0, 12)} (${versions.length} version(s))`);
