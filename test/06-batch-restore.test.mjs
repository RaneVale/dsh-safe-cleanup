import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';

// Acceptance 6: batch restore puts files back at the original path with identical content.
test('06 按批次恢复后文件回到原位且内容一致', () => {
  const h = createHarness();
  try {
    h.ensureProfile('web');
    const a = h.w('cache/images/one.png', 'CONTENT-ONE');
    const b = h.w('plugin-cache/old-1.0.0.tgz', 'CONTENT-TWO');
    const c = h.w('attachments/v1/objects/cd/cd1234567890', 'CONTENT-THREE');
    const originals = new Map([[a, 'CONTENT-ONE'], [b, 'CONTENT-TWO'], [c, 'CONTENT-THREE']]);

    const e = h.engine();
    const { report } = e.scan();
    const ids = report.items.filter((x) => originals.has(x.path)).map((x) => x.id);
    const res = e.apply({ planId: report.planId, confirm: true, selectedIds: ids });
    assert.equal(res.okCount, 3);
    for (const p of originals.keys()) assert.equal(fs.existsSync(p), false);

    assert.ok(e.batches().some((x) => x.batchId === res.batchId), '批次出现在隔离区列表');
    const restored = e.restore(res.batchId);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredCount, 3);
    for (const [p, content] of originals) h.assertUnchanged(p, content);
  } finally { h.cleanup(); }
});
