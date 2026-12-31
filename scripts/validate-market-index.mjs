#!/usr/bin/env node
/**
 * Validate market/index.json with the official DSH validator
 * (@deepseek-ai/dsh-plugin-market-index) and cross-check it against package.json.
 *
 * Usage: npm run validate:market
 * The validator is a devDependency only; runtime stays zero-dependency.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const raw = JSON.parse(readFileSync(join(ROOT, 'market', 'index.json'), 'utf8'));

// The canonical URL where the index is served (must stay in sync with README).
const INDEX_URL = 'https://cdn.jsdelivr.net/gh/RaneVale/dsh-safe-cleanup@main/market/index.json';

const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

let index = raw;
try {
  const mod = await import('@deepseek-ai/dsh-plugin-market-index');
  index = mod.parseMarketIndex(raw, INDEX_URL);
  console.log(`official validator: format=${index.format} plugins=${index.plugins.length}`);
} catch (error) {
  if (error?.code === 'ERR_MODULE_NOT_FOUND') {
    console.log('official validator unavailable; running built-in structural checks');
    check(raw.format === 1, 'format must be 1');
    check(Array.isArray(raw.plugins), 'plugins must be an array');
    check(Boolean(raw.title?.en && raw.title?.zh), 'title.en/zh required');
  } else {
    console.error(`FAIL ${error?.path ?? '$'}: ${error?.message ?? error}`);
    process.exit(1);
  }
}

const plugin = index.plugins.find((entry) => entry.name === pkg.name);
check(Boolean(plugin), `plugins[] must contain ${pkg.name}`);
if (plugin) {
  const versions = plugin.versions.map((entry) => entry.version);
  check(versions.includes(pkg.version), `versions[] must include package.json version ${pkg.version}`);
  const latest = plugin.versions[0];
  check(latest?.version === pkg.version, `highest listed version ${latest?.version} must equal package.json version ${pkg.version}`);
  check(latest?.engines?.dsh === pkg.engines.dsh, `engines.dsh ${latest?.engines?.dsh} must equal package.json engines.dsh ${pkg.engines.dsh}`);
  check(latest?.source?.type === 'git' && /^[0-9a-f]{40}$/.test(latest.source.commit ?? ''), 'latest version must pin a 40-hex git commit');
  check(Array.isArray(plugin.metadata?.keywords) && plugin.metadata.keywords.length > 0, 'keywords must not be empty');
  check(typeof plugin.icon === 'string' && plugin.icon.startsWith('data:image/svg+xml;base64,'), 'icon must be an inline base64 svg');
  check(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'package.json must declare dsh.bundle.patch for market discovery');
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}

console.log(`PASS ${pkg.name}@${pkg.version} versions=[${plugin.versions.map((e) => e.version).join(', ')}]`);
