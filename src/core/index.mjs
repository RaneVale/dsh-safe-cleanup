import { probe, ensureStateDirs } from './env.mjs';
import { createI18n } from './i18n.mjs';
import { discover } from './discover.mjs';
import { auditSessions } from './sessions.mjs';
import { buildProtectedSet, loadSettings, saveSettings } from './protect.mjs';
import { scan as runScan, enumerateCandidates } from './classify.mjs';
import { buildReport, renderTextReport, formatSize } from './report.mjs';
import { createPlan, loadPlan } from './plan.mjs';
import { apply as runApply } from './apply.mjs';
import { restoreBatch, listBatches, purge } from './trash.mjs';
import { createWatcher } from './watch.mjs';
import { makePaths } from './paths.mjs';

export * from './env.mjs';
export * from './i18n.mjs';
export * from './discover.mjs';
export * from './sessions.mjs';
export * from './protect.mjs';
export * from './classify.mjs';
export * from './report.mjs';
export * from './plan.mjs';
export * from './apply.mjs';
export * from './trash.mjs';
export * from './watch.mjs';
export * from './paths.mjs';
export * from './zstd.mjs';

/** High-level engine shared by the DSH panel and the standalone CLI. */
export function createEngine(opts = {}) {
  const caps = probe(opts);
  ensureStateDirs(caps);
  const i18n = createI18n({ localeDir: caps.localeDir || undefined, locale: opts.locale || 'zh' });
  const paths = makePaths(caps);
  let watcher = null;

  function settings() { return loadSettings(caps); }
  function save(s) { return saveSettings(caps, s); }

  /** Every scan re-enumerates: no cached plugin index, no cached decisions. */
  function scan() {
    const s = settings();
    const scanResult = runScan({
      caps, i18n, settings: s,
      discoverFn: discover,
      auditFn: auditSessions,
      buildProtectFn: buildProtectedSet
    });
    const report = buildReport(scanResult, i18n);
    const plan = createPlan(caps, report);
    report.planId = plan.planId;
    return { report, plan, scanResult };
  }

  function apply(args = {}) { return runApply({ caps, i18n, paths, ...args }); }
  function restore(batchId) { return restoreBatch({ caps, batchId, i18n, paths }); }
  function batches() { return listBatches(caps); }
  function emptyTrash(args = {}) { return purge({ caps, i18n, ...args }); }

  function setIncludeLedger(value) { const s = settings(); s.includeLedger = Boolean(value); save(s); return s; }
  function addProtectedPath(p, prefix = true, note = '') {
    const s = settings();
    if (!s.protectedPaths.some((x) => (x.path || x) === p)) s.protectedPaths.push({ path: p, prefix, note });
    save(s); return s;
  }
  function assignOwner(id, owner) { const s = settings(); s.ownership[id] = owner; save(s); return s; }
  function releaseUnclassified(id) { const s = settings(); if (!s.releases.includes(id)) s.releases.push(id); save(s); return s; }

  function startWatch(onChange) {
    if (!watcher) watcher = createWatcher(caps, onChange);
    watcher.start();
    return watcher;
  }
  function invalidate(reason) { return watcher ? watcher.invalidate(reason) : { dirty: true, reason }; }
  function stopWatch() { if (watcher) watcher.stop(); }

  return { caps, i18n, paths, settings, save, scan, apply, restore, batches, emptyTrash,
    setIncludeLedger, addProtectedPath, assignOwner, releaseUnclassified,
    startWatch, invalidate, stopWatch,
    renderText: (report, o) => renderTextReport(report, i18n, o), formatSize,
    loadPlan: (id) => loadPlan(caps, id), enumerateCandidates };
}
