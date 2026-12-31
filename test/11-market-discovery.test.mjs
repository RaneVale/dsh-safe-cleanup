import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePatchYml } from '../src/core/discover.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJson = (p) => JSON.parse(read(p));

// Extra acceptance: the package must be discoverable/installable by the real
// DSH plugin markets (dsh.fish / cordis.run / official Discover), not just by name.
test('11 市场可收录契约：bundle 声明 / topic 关键词 / format 1 索引', () => {
  const pkg = readJson('package.json');
  const patchText = read('cordis.patch.yml');
  const patch = parsePatchYml(patchText);

  // (1) The manifest contract that defines a bundle. Without dsh.bundle.patch,
  // Harness activates no layer and the directory never lists the plugin.
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.files.includes('cordis.patch.yml'));
  assert.ok(pkg.files.includes('market'));
  assert.ok(pkg.engines?.dsh, 'engines.dsh required by the market index');

  // (2) Real Cordis patch shape + the hard rule from the spec.
  assert.match(patchText, /^\s*-\s*insert\s*:/m, 'cordis.patch.yml must be a real Cordis patch array');
  assert.equal(patch.inserts[0], pkg.name, 'insert[].name === package.json.name');
  assert.equal(patch.inserts.length, 1);

  // (3) Discovery signals: GitHub topics are set on the repo; keywords mirror them.
  for (const k of ['dsh', 'dsh-plugin', 'dsh-bundle', 'deepseek-harness']) {
    assert.ok(pkg.keywords.includes(k), `keywords must include ${k}`);
  }
  assert.match(pkg.repository.url, /RaneVale\/dsh-safe-cleanup/);
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'zero runtime dependencies');

  // (4) Official format 1 market index, pinned to an exact git commit.
  const idx = readJson('market/index.json');
  assert.equal(idx.format, 1);
  assert.ok(idx.title.zh && idx.title.en);
  const plugin = idx.plugins.find((p) => p.name === pkg.name);
  assert.ok(plugin, 'index must list this plugin');
  assert.equal(plugin.title.zh, '安全清理');
  assert.match(plugin.icon, /^data:image\/svg\+xml;base64,/);
  assert.ok(Buffer.from(plugin.icon.split(',')[1], 'base64').length <= 32768);
  assert.ok(plugin.metadata.keywords.includes('dsh-plugin'));
  assert.equal(plugin.versions[0].version, pkg.version);
  assert.equal(plugin.versions[0].source.type, 'git');
  assert.match(plugin.versions[0].source.commit, /^[0-9a-f]{40}$/);
  assert.equal(plugin.versions[0].engines.dsh, pkg.engines.dsh);

  // (5) The official validator accepts the served index shape.
  return import('@deepseek-ai/dsh-plugin-market-index').then((mod) => {
    const parsed = mod.parseMarketIndex(idx, 'https://cdn.jsdelivr.net/gh/RaneVale/dsh-safe-cleanup@main/market/index.json');
    assert.equal(parsed.format, 1);
    assert.ok(parsed.plugins.some((p) => p.name === pkg.name));
  }).catch((error) => {
    if (error?.code === 'ERR_MODULE_NOT_FOUND') return; // devDependency optional
    throw error;
  });
});
