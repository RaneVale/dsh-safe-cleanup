import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness.mjs';

// Acceptance 3: a session created AFTER the cleanup plugin was installed
// modifies a system file -> protection set picks it up with no config change.
test('03 安装之后新增会话改过的系统文件自动纳入保护，无需任何配置', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin();
    const sysFile = h.outsideWrite(h.path('..', 'outside', 'etc', 'new-later.conf'), '');
    const content = 'LATER_SESSION_MODIFIED=protect-me\n';
    h.outsideWrite(sysFile, content);
    const e = h.engine();

    const first = e.scan().report;
    assert.equal(first.protectedItems.some((x) => x.path === sysFile), false, '最初不在保护集合');

    // NEW session added after installation, appended as another zstd frame
    h.appendSession('s1.jsonl.zst', [{ type: 'session_start', sessionId: 's1' }]);
    h.appendSession('s1.jsonl.zst', [
      { type: 'tool_use', name: 'write', sessionId: 's1', time: '2026-06-01T09:00:00Z', input: { path: sysFile } }
    ]);

    const second = e.scan().report;
    const hit = second.protectedItems.find((x) => x.path === sysFile && x.protectedHit?.rule === 'dshModified');
    assert.ok(hit, '新会话的目标路径自动纳入 P');
    assert.equal(hit.protectedHit.sourceSession, 's1');
    assert.match(hit.protectionReason, /来源会话 s1/);

    // no settings were changed at all
    assert.deepEqual(e.settings().protectedPaths, []);

    h.w('cache/images/a.png', 'JUNK');
    const r = e.scan().report;
    e.apply({ planId: r.planId, confirm: true, selectedIds: r.items.map((x) => x.id) });
    h.assertUnchanged(sysFile, content);
  } finally { h.cleanup(); }
});
