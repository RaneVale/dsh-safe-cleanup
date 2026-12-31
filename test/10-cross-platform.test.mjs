import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Acceptance 10: Docker (Linux) and desktop (Windows) behave identically on
// scan / quarantine / restore, without any OS recycle bin dependency.
test('10 Linux(Docker) 与 Windows(桌面版) 三条主路径行为一致', () => {
  const h = createHarness();
  try {
    h.ensureProfile('web');
    const a = h.w('cache/images/a.png', 'AAA');
    const b = h.w('plugin-cache/old-1.0.0.tgz', 'BBB');
    const targets = new Map([[a, 'AAA'], [b, 'BBB']]);

    const results = [];
    for (const isWindows of [false, true]) {
      const e = h.engine({ isWindows });
      const { report } = e.scan();
      const ids = report.items.filter((x) => targets.has(x.path)).map((x) => x.id);
      const applied = e.apply({ planId: report.planId, confirm: true, selectedIds: ids });
      assert.equal(applied.okCount, 2);
      const batchDir = path.join(h.home, 'trash', 'dsh-safe-cleanup', applied.batchId);
      assert.ok(fs.existsSync(path.join(batchDir, 'manifest.json')));
      for (const p of targets.keys()) {
        const rel = path.relative(h.home, p);
        assert.ok(fs.existsSync(path.join(batchDir, 'payload', rel)));
      }
      const restored = e.restore(applied.batchId);
      assert.equal(restored.restoredCount, 2);
      for (const [p, c] of targets) h.assertUnchanged(p, c);
      results.push({ candidates: report.summary.totalItems, freed: applied.freedBytes, restored: restored.restoredCount });
    }
    assert.equal(results[0].candidates, results[1].candidates);
    assert.equal(results[0].freed, results[1].freed);
    assert.deepEqual(results[0], results[1]);

    // no recycle-bin / trash-CLI capability is used anywhere in core
    const src = fs.readFileSync(path.join(ROOT, 'src', 'core', 'trash.mjs'), 'utf8');
    assert.doesNotMatch(src, /osascript|trash-put|gio trash|Shell\.Application|\.RecycleBin|SHFileOperation/i);
    assert.match(src, /trashRoot/);
  } finally { h.cleanup(); }
});
