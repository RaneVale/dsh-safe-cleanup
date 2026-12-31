import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness.mjs';
import { createPanel } from '../src/panel/index.mjs';

// Acceptance 7: report and panel "已保护" section list DSH-modified / active
// plugin entries together with their source session or owning plugin.
test('07 「已保护」分区列出 DSH 修改过 / 活跃插件条目及来源', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin();
    h.installPlugin('guard-plugin');
    h.outsideWrite(h.composeFile, 'compose: keep\n');
    h.appendSession('s9.jsonl.zst', [
      { type: 'tool_use', name: 'patch', sessionId: 's9', time: '2026-03-03T08:00:00Z', input: { path: h.composeFile } }
    ]);

    const e = h.engine();
    const panel = createPanel(e);
    const { report } = panel.scan();

    const dsh = report.protectedItems.find((x) => x.protectedHit?.rule === 'dshModified' && x.path === h.composeFile);
    assert.ok(dsh, '列出「已保护（DSH 修改过）」');
    assert.match(dsh.protectionReason, /DSH 修改过/);
    assert.match(dsh.protectionReason, /来源会话 s9/);
    assert.equal(dsh.protectedHit.sourceSession, 's9');

    const plugin = report.protectedItems.find((x) => x.protectedHit?.rule === 'pluginLock' && x.protectedHit.plugin === 'guard-plugin');
    assert.ok(plugin, '列出「已保护（活跃插件）」');
    assert.match(plugin.protectionReason, /活跃插件/);
    assert.match(plugin.protectionReason, /所属插件 guard-plugin/);

    assert.equal(report.categories.find((c) => c.id === 'protected').readOnly, true);
    assert.equal(panel.getView().protectedReadonly, true);
    const html = panel.render();
    assert.match(html, /已保护/);
    assert.match(html, /受保护（DSH 修改过）/);
    assert.match(html, /受保护（活跃插件）/);
  } finally { h.cleanup(); }
});
