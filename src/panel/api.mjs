/**
 * The ONLY bridge between the panel and core. Deliberately does NOT register
 * any tool that lets a model delete arbitrary files: the model may at most
 * obtain suggestions / risk tiers. Every destructive action is gated behind
 * a pre-computed plan and explicit user confirmation.
 */
export function createPanelApi(engine) {
  let current = null;

  function scan() {
    current = engine.scan();
    current.view = null;
    return { report: current.report, planId: current.plan.planId };
  }

  function getReport() { return current ? current.report : null; }

  /** confirm:true is mandatory; planId ties execution to a frozen scan manifest. */
  function apply({ planId, confirm, selectedIds } = {}) {
    if (!current || current.plan.planId !== planId) {
      return { ok: false, reason: engine.i18n.t('messages.noPlan') };
    }
    return engine.apply({ planId, confirm, selectedIds });
  }

  function restore(batchId) { return engine.restore(batchId); }
  function batches() { return engine.batches(); }
  function settings() { return engine.settings(); }
  function setIncludeLedger(value) { return engine.setIncludeLedger(value); }
  function addProtectedPath(p, prefix = true) { return engine.addProtectedPath(p, prefix); }
  function assignOwner(id, owner) { return engine.assignOwner(id, owner); }
  function releaseUnclassified(id) { return engine.releaseUnclassified(id); }

  /** Second confirmation, never callable from a model tool. */
  function emptyTrash({ confirm, secondConfirm } = {}) {
    if (confirm !== true || secondConfirm !== true) {
      return { ok: false, reason: engine.i18n.t('messages.purgeForbidden') };
    }
    return engine.emptyTrash({ confirm: true, source: 'panel-user' });
  }

  return {
    capabilities: { scan: true, report: true, apply: true, restore: true, settings: true, modelTools: [] },
    scan, getReport, apply, restore, batches, settings, setIncludeLedger,
    addProtectedPath, assignOwner, releaseUnclassified, emptyTrash
  };
}
