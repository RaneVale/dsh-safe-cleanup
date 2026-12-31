import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from './harness.mjs';

// Acceptance 4: orphan attachments, projcache and cost-meter shards of
// deleted sessions are detected and moved into the quarantine.
test('04 孤儿附件 / projcache / cost-meter 分片被识别并移入隔离区', () => {
  const h = createHarness();
  try {
    h.ensureProfile('web');
    h.appendSession('dead.jsonl.zst', [
      { type: 'session_start', sessionId: 'dead' },
      { type: 'session_deleted', sessionId: 'dead' }
    ]);

    const att = h.w('attachments/v1/objects/ab/abcdef0123456789', 'ORPHAN-ATTACHMENT');
    const proj = h.w('projcache/dead/proj.bin', 'ORPHAN-PROJCACHE');
    const ledger = h.w('cost-meter/dead/shard-001.json', '{"cost":1}');

    const e = h.engine();
    e.setIncludeLedger(true);   // --include-ledger 显式开启可选清理对象
    const { report } = e.scan();

    const found = (p) => report.items.find((x) => x.path === p);
    assert.ok(found(att), '孤儿附件被识别');
    assert.equal(found(att).category, 'orphans');
    assert.ok(found(proj), '孤儿 projcache 被识别');
    assert.equal(found(proj).category, 'orphans');
    assert.ok(found(ledger), 'cost-meter 分片被识别');
    assert.equal(found(ledger).category, 'orphans');

    const ids = [found(att).id, found(proj).id, found(ledger).id];
    const res = e.apply({ planId: report.planId, confirm: true, selectedIds: ids });
    assert.equal(res.okCount, 3);
    assert.ok(res.batchId);

    for (const p of [att, proj, ledger]) assert.equal(fs.existsSync(p), false, '原位已移走');

    const batchDir = path.join(h.home, 'trash', 'dsh-safe-cleanup', res.batchId);
    assert.ok(fs.existsSync(path.join(batchDir, 'manifest.json')), '写入 manifest');
    assert.ok(fs.existsSync(path.join(batchDir, 'journal.jsonl')), '写入 journal');
    for (const p of [att, proj, ledger]) {
      const rel = path.relative(h.home, p);
      assert.ok(fs.existsSync(path.join(batchDir, 'payload', rel)), '隔离区保留相对路径');
    }
  } finally { h.cleanup(); }
});
