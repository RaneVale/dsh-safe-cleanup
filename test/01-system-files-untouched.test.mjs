import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';

// Acceptance 1: DSH modified compose.yaml and a file under /etc in a session.
// After a FULL cleanup these two files must be byte-for-byte unchanged.
test('01 全量清理后 DSH 修改过的系统/配置文件字节级不变', () => {
  const h = createHarness();
  try {
    const compose = 'services:\n  dsh:\n    image: deepseek-harness:test\n';
    const etc = 'DSH_MODIFIED_MARKER=keep-me\n';
    h.outsideWrite(h.composeFile, compose);
    h.outsideWrite(h.sysEtc, etc);
    h.ensureProfile('web');

    h.appendSession('s1.jsonl.zst', [
      { type: 'tool_use', name: 'write', sessionId: 's1', time: '2026-01-01T10:00:00Z', input: { path: h.composeFile } },
      { type: 'tool_use', name: 'edit', sessionId: 's1', time: '2026-01-01T10:01:00Z', input: { path: h.sysEtc } }
    ]);

    // Lots of cleanable junk so "clean everything" really runs
    h.w('cache/images/old.png', 'IMAGE');
    h.w('plugin-cache/stale-0.0.1.tgz', 'STALE');
    h.w('attachments/v1/objects/ab/abcdef99', 'ORPHAN');
    h.w('logs/old.log', 'LOG');
    h.w('tmp/.scratch', 'SCRATCH');

    const e = h.engine();
    const { report } = e.scan();

    // both files appear in the protected section with the DSH-modified rule
    for (const p of [h.composeFile, h.sysEtc]) {
      const hit = report.protectedItems.find((x) => x.path === p && x.protectedHit?.rule === 'dshModified');
      assert.ok(hit, `${p} 应出现在「已保护」分区并标注 DSH 修改过`);
      assert.equal(hit.protectedHit.sourceSession, 's1');
      assert.equal(report.items.some((x) => x.path === p), false, '系统文件绝不进入候选集');
    }

    // simulate "清理全部缓存 / 一键清理": select EVERY candidate
    const all = report.items.map((x) => x.id);
    assert.ok(all.length > 0);
    const res = e.apply({ planId: report.planId, confirm: true, selectedIds: all });
    assert.ok(res.okCount > 0, '全量清理确实清理了垃圾');

    h.assertUnchanged(h.composeFile, compose);
    h.assertUnchanged(h.sysEtc, etc);
    assert.ok(fs.existsSync(h.composeFile) && fs.existsSync(h.sysEtc));
  } finally { h.cleanup(); }
});
