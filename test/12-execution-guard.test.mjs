import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from './harness.mjs';

// Acceptance 12: the two-phase design must not rely on the frozen plan alone.
// Execution re-checks P and the derivable roots; restore validates its manifest;
// symlinked roots never leak outside DSH_HOME; freed bytes match the UI.

test('12 执行阶段复核：被篡改的冻结计划仍不能删非派生根路径', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin(); h.ensureProfile('web');
    const victim = h.w('sessions/s-live/state.jsonl', 'LIVE');
    const e = h.engine();
    const { report } = e.scan();
    const plan = e.loadPlan(report.planId);
    const st = fs.lstatSync(victim);
    plan.items.push({ id: 'sessions/s-live/state.jsonl', path: victim, rel: 'sessions/s-live/state.jsonl',
      size: st.size, mtimeMs: st.mtimeMs, sha256: null, category: 'convCache', risk: 'safe',
      selectable: true, defaultChecked: true, protectedHit: null });
    fs.writeFileSync(path.join(h.home, 'plugin-data', 'dsh-safe-cleanup', 'plans', `${report.planId}.json`), JSON.stringify(plan));
    const r = e.apply({ planId: report.planId, confirm: true, selectedIds: ['sessions/s-live/state.jsonl'] });
    assert.equal(r.results[0].status, 'skipped');
    assert.ok(fs.existsSync(victim), '执行阶段必须重新核对可再生派生数据根');
  } finally { h.cleanup(); }
});

test('12 执行阶段复核：扫描之后新出现的保护证据生效', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin(); h.ensureProfile('web');
    const target = h.w('cache/images/a.png', 'IMG');
    const e = h.engine();
    const { report } = e.scan();
    const item = report.items.find((x) => x.path === target);
    assert.ok(item, '扫描时是普通候选');
    h.appendSession('s-new.jsonl.zst', [
      { type: 'tool_use', name: 'write', sessionId: 's-new', input: { path: target } }
    ]);
    const r = e.apply({ planId: report.planId, confirm: true, selectedIds: [item.id] });
    assert.equal(r.results[0].status, 'skipped');
    assert.ok(fs.existsSync(target), 'DSH 新写入的文件进入 P 后必须 fail-closed 跳过');
  } finally { h.cleanup(); }
});

test('12 恢复流程拒绝越界的 manifest', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin(); h.ensureProfile('web');
    const f = h.w('cache/images/a.png', 'IMG');
    const e = h.engine();
    const { report } = e.scan();
    const r = e.apply({ planId: report.planId, confirm: true, selectedIds: [report.items.find((x) => x.path === f).id] });
    const mf = path.join(h.home, 'trash', 'dsh-safe-cleanup', r.batchId, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    m.batchId = '../../pwned';
    m.items[0].rel = '../../outside/pwned.txt';
    fs.mkdirSync(path.join(h.home, 'pwned'), { recursive: true });
    fs.writeFileSync(mf, JSON.stringify(m));
    const rr = e.restore(r.batchId);
    assert.equal(rr.ok, false);
    assert.equal(fs.existsSync(path.join(h.home, 'pwned', 'manifest.json')), false, '不得在隔离区之外写 manifest');
    assert.equal(fs.existsSync(path.join(h.outside, 'pwned.txt')), false, '不得恢复到 DSH_HOME 之外');
  } finally { h.cleanup(); }
});

test('12 符号链接根不得让 DSH_HOME 之外的文件成为候选', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin(); h.ensureProfile('web');
    const ext = path.join(h.outside, 'linked-root');
    fs.mkdirSync(ext, { recursive: true });
    const victim = path.join(ext, 'victim.bin');
    fs.writeFileSync(victim, 'OUTSIDE-DATA');
    fs.mkdirSync(path.join(h.home, 'cache'), { recursive: true });
    try { fs.symlinkSync(ext, path.join(h.home, 'cache', 'images'), process.platform === 'win32' ? 'junction' : 'dir'); }
    catch { return; } // platform cannot create links: nothing to assert
    const e = h.engine();
    const { report } = e.scan();
    assert.equal(report.items.some((x) => x.path.endsWith('victim.bin')), false);
    assert.equal(report.protectedItems.some((x) => x.path.endsWith('victim.bin')), false);
    assert.ok(fs.existsSync(victim), '外部文件既不能成为候选，也不能被列入清理清单');
  } finally { h.cleanup(); }
});

test('12 目录项释放空间与界面显示一致', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin(); h.ensureProfile('web');
    h.w('cache/images/nested/a.bin', 'X'.repeat(1000));
    h.w('cache/images/nested/b.bin', 'Y'.repeat(2000));
    const e = h.engine();
    const { report } = e.scan();
    const dir = report.items.find((x) => x.isDir && x.path.endsWith('nested'));
    assert.ok(dir, '目录作为整体候选');
    assert.equal(dir.size, 3000, '界面按递归大小显示');
    const r = e.apply({ planId: report.planId, confirm: true, selectedIds: [dir.id] });
    assert.equal(r.results[0].status, 'moved');
    assert.equal(r.freedBytes, 3000, '释放空间回报必须与界面一致');
  } finally { h.cleanup(); }
});
