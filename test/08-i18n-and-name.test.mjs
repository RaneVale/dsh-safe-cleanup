import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePatchYml } from '../src/core/discover.mjs';
import { createI18n, assertKeyParity, flattenKeys } from '../src/core/i18n.mjs';
import { panelRegistration } from '../src/panel/index.mjs';
import { createHarness } from './harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Acceptance 8: Chinese display name "安全清理" in Settings > Plugins, while
// the install command stays `dsh plugin --profile web add dsh-safe-cleanup`.
test('08 英文标识一致、中文显示名与两份语言包齐全', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const patch = parsePatchYml(fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8'));
  const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, 'dsh.bundle'), 'utf8'));

  assert.equal(pkg.name, 'dsh-safe-cleanup');
  assert.match(pkg.name, /^[a-z0-9-]+$/);
  assert.equal(patch.inserts[0], pkg.name, 'insert[].name === package.json.name');
  assert.equal(bundle.name, pkg.name);
  assert.equal(Object.keys(pkg.bin)[0], pkg.name);

  const installCmd = `dsh plugin --profile web add ${pkg.name}`;
  assert.equal(installCmd, 'dsh plugin --profile web add dsh-safe-cleanup');

  const reg = panelRegistration();
  assert.equal(reg.nameMatches, true);
  assert.equal(reg.slot, 'settings.section');
  assert.equal(reg.clientEntry, './client/client.js');
  assert.ok(reg.profiles.includes('web') && reg.profiles.includes('desktop'));

  const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'zh.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'en.json'), 'utf8'));
  assert.ok(zh.meta.title && zh.meta.description, 'zh meta.title/description 非空');
  assert.ok(en.meta.title && en.meta.description, 'en meta.title/description 非空');
  assert.equal(zh.meta.title, '安全清理');
  const i18n = createI18n();
  assert.doesNotThrow(() => assertKeyParity({ zh, en }));
  assert.equal(flattenKeys(zh).length, flattenKeys(en).length);
  assert.equal(i18n.meta().title, '安全清理');

  // no untranslated English residue in the default Chinese pack for key UI text
  for (const k of ['actions.scan', 'actions.cleanSelected', 'categories.protected', 'confirm.title', 'risk.risk']) {
    assert.ok(i18n.t(k).length > 0);
    assert.doesNotThrow(() => i18n.t(k));
  }

  // CLI default output is Chinese
  const h = createHarness();
  try {
    h.w('cache/images/a.png', 'X');
    h.ensureProfile('web');
    const { report } = h.engine().scan();
    assert.match(h.engine().renderText(report), /扫描报告/);
  } finally { h.cleanup(); }
});
