import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';
import { createPanel } from '../src/panel/index.mjs';
import { computeViewState, renderConfirmDialog, applyQuickAction } from '../src/panel/ui.mjs';

// Acceptance 9: safe items checked, caution/risk unchecked with risk hints,
// protected section not selectable, confirmation + fingerprint recheck before cleaning.
test('09 默认勾选规则、风险提示、确认框与指纹复核', () => {
  const h = createHarness();
  try {
    h.installCleanupPlugin();
    h.ensureProfile('web');
    h.outsideWrite(h.composeFile, 'keep');
    h.appendSession('s1.jsonl.zst', [
      { type: 'tool_use', name: 'write', sessionId: 's1', input: { path: h.composeFile } }
    ]);
    const safePath = h.w('cache/images/a.png', 'X');
    h.w('drafts/ownerless/note.txt', 'DRAFT');
    h.w('cache/system/browser-cache.bin', 'SYS');

    const e = h.engine();
    e.setIncludeLedger(true);
    const panel = createPanel(e);
    const { report } = panel.scan();

    const safe = report.items.find((x) => x.path === safePath);
    const caution = report.items.find((x) => x.risk === 'caution');
    const risk = report.items.find((x) => x.risk === 'risk');
    assert.ok(safe && caution && risk, '三档风险项都存在');
    assert.equal(safe.defaultChecked, true, 'safe 默认勾选');
    assert.equal(caution.defaultChecked, false, '需确认项默认不勾选');
    assert.equal(risk.defaultChecked, false, '有风险项默认不勾选');

    const view = computeViewState(report);
    assert.deepEqual(view.selections, [safe.id]);
    assert.equal(view.riskBanner, true, '顶部有风险提示条');
    assert.equal(view.protectedReadonly, true, '已保护分区不可勾选');
    assert.equal(view.confirmRequired, true);
    assert.equal(view.fingerprintRecheckRequired, true);
    assert.equal(view.riskySelected.length, 0, '严禁静默勾选有风险项');

    const html = panel.render();
    assert.match(html, /项有风险未勾选，点击查看/);
    assert.match(html, /dsh-risk-risk/);
    assert.match(html, /为什么有风险/);
    assert.match(html, /readonly/);

    // quick actions never select risky items
    const allSafe = applyQuickAction(report, view, 'selectAllSafe');
    assert.equal(allSafe.riskySelected.length, 0);
    assert.equal(allSafe.selections.includes(caution.id), false);

    // confirmation dialog required before cleaning
    assert.equal(panel.clean({ confirm: false }).ok, false);
    const noConfirm = panel.api.apply({ planId: report.planId, confirm: false, selectedIds: [safe.id] });
    assert.equal(noConfirm.ok, false);
    assert.match(noConfirm.reason, /confirm:true/);
    const dialog = renderConfirmDialog(computeViewState(report), e.i18n);
    assert.match(dialog, /二次确认/);
    assert.match(dialog, /移入隔离区、可恢复/);
    // manually checked risky items are listed separately in the dialog
    const withRisk = computeViewState(report, { selections: [safe.id, risk.id] });
    assert.deepEqual(withRisk.riskySelected, [risk.id]);
    assert.match(renderConfirmDialog(withRisk, e.i18n), /逐一确认/);

    // fingerprint recheck: mutate a candidate after the scan
    fs.writeFileSync(safePath, 'CHANGED-CONTENT-AFTER-SCAN');
    const res = panel.clean({ confirm: true, selectedIds: [safe.id] });
    const r = res.results.find((x) => x.path === safePath);
    assert.equal(r.status, 'skipped');
    assert.match(r.reason, /指纹变化/);
    assert.ok(fs.existsSync(safePath), '指纹变化即跳过并如实回报');
  } finally { h.cleanup(); }
});
