import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';

// Acceptance 5: attachments referenced by a live session and active plugin
// .tgz must never be deleted.
test('05 存活会话引用的附件与活跃插件 .tgz 不被删除', () => {
  const h = createHarness();
  try {
    const liveSha = 'a1b2c3d4e5f6';
    h.installCleanupPlugin();
    h.installPlugin('active-plugin');
    h.appendSession('live.jsonl.zst', [
      { type: 'session_start', sessionId: 'live' },
      { type: 'attachment', sessionId: 'live', sha256: liveSha }
    ]);

    const liveAtt = h.w(`attachments/v1/objects/${liveSha.slice(0, 2)}/${liveSha}`, 'LIVE-ATT');
    const orphanAtt = h.w('attachments/v1/objects/ff/ff00deadbeef', 'ORPHAN-ATT');
    const oldTgz = h.w('plugin-cache/ancient-0.0.1.tgz', 'OLD-PKG');
    const activeTgz = h.w('plugin-cache/active-plugin-1.0.0.tgz', 'ACTIVE-PKG');

    const e = h.engine();
    const { report } = e.scan();

    const prot = (p) => report.protectedItems.find((x) => x.path === p);
    assert.ok(prot(liveAtt), '存活引用的附件进入「已保护」');
    assert.equal(prot(liveAtt).protectedHit.rule, 'liveRef');
    assert.ok(prot(activeTgz), '活跃插件 .tgz 被引用锁定');
    assert.equal(prot(activeTgz).protectedHit.rule, 'pluginLock');
    assert.equal(report.items.some((x) => x.path === liveAtt || x.path === activeTgz), false);

    const res = e.apply({ planId: report.planId, confirm: true, selectedIds: report.items.map((x) => x.id) });
    assert.ok(res.okCount > 0);
    assert.ok(fs.existsSync(liveAtt), '存活附件仍在');
    assert.ok(fs.existsSync(activeTgz), '活跃插件包仍在');
    assert.equal(fs.existsSync(orphanAtt), false, '孤儿附件被清理');
    assert.equal(fs.existsSync(oldTgz), false, '未被引用的旧包被清理');
  } finally { h.cleanup(); }
});
