import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from './harness.mjs';

// Acceptance 2: install the cleanup plugin FIRST, then a simulated new plugin.
test('02 后装的插件能被动态发现，活跃数据不被删，卸载后残留成为候选', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin();          // cleanup plugin installed first
    const e = h.engine();
    const before = e.scan().report;
    assert.equal(before.summary.pluginsFound, 0, '此刻还没有其它插件');

    // a plugin installed AFTER this cleanup plugin
    const p = h.installPlugin('simulated-new-plugin');
    e.invalidate('plugin-event');       // DSH install event
    const mid = e.scan().report;
    assert.ok(mid.summary.pluginsFound >= 1, '新插件被自动发现');
    assert.ok(mid.summary.activeData >= 1, '新插件的 plugin-data 被识别为活跃数据');
    const cacheItem = mid.items.find((x) => x.path === path.join(p.dataDir, 'cache', 'derived.bin'));
    assert.ok(cacheItem, '新插件各自产生的可再生缓存由动态发现结果驱动成为候选');

    // full cleanup must not delete active data / active package
    const res = e.apply({ planId: mid.planId, confirm: true, selectedIds: mid.items.map((x) => x.id) });
    assert.ok(res.okCount > 0);
    assert.ok(fs.existsSync(path.join(p.dataDir, 'state.json')), '活跃数据不被删除');
    assert.ok(fs.existsSync(p.tgz), '活跃插件 .tgz 不被删除');
    assert.ok(fs.existsSync(p.dir), '已装插件目录不被删除');

    // uninstall -> residue recognized as candidate
    h.uninstallPlugin('simulated-new-plugin');
    e.invalidate('plugin-event');
    const after = e.scan().report;
    assert.ok(after.summary.uninstalledResidue >= 1, '卸载残留被统计');
    const residue = after.items.find((x) => x.category === 'uninstalled' && x.path === p.dataDir);
    assert.ok(residue, '卸载后的 plugin-data 残留被识别为候选');
    assert.equal(residue.selectable, true);
  } finally { h.cleanup(); }
});
