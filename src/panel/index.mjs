import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePatchYml, readJsonSafe } from '../core/discover.mjs';
import { createPanelApi } from './api.mjs';
import { computeViewState, renderPanel, renderConfirmDialog } from './ui.mjs';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Metadata of the settings page contributed by the browser half. DSH renders
 * `settings.section` entries registered by the client plugin bundle; the host
 * only supplies locale metadata (locale/*.json) and API routes.
 */
export function panelRegistration() {
  const pkg = readJsonSafe(path.join(PKG_ROOT, 'package.json')) || {};
  const patch = parsePatchYml(fs.readFileSync(path.join(PKG_ROOT, 'cordis.patch.yml'), 'utf8'));
  const insertName = patch.inserts[0] || patch.names[0] || null;
  return {
    name: pkg.name,
    insertName,
    nameMatches: insertName === pkg.name,
    slot: 'settings.section',
    clientEntry: './client/client.js',
    labelKey: 'meta.title',
    descriptionKey: 'meta.description',
    profiles: ['web', 'desktop']
  };
}

export function createPanel(engine) {
  const api = createPanelApi(engine);
  const registration = panelRegistration();
  let report = null;
  let view = null;
  let phase = 'idle';

  function doScan() {
    const res = api.scan();
    report = res.report;
    view = computeViewState(report);
    phase = 'scanned';
    return { report, view, planId: res.planId };
  }

  return {
    registration,
    api,
    scan: doScan,
    getReport: () => report,
    getView: () => view,
    getPhase: () => phase,
    render() {
      if (!report) return renderPanel(emptyReport(engine), computeViewState(emptyReport(engine)), engine.i18n, 'idle');
      return renderPanel(report, view, engine.i18n, phase);
    },
    renderConfirm() { return view ? renderConfirmDialog(view, engine.i18n) : ''; },
    /** User confirmation is required before any application. */
    clean({ confirm, selectedIds } = {}) {
      if (!report || confirm !== true) return { ok: false, reason: engine.i18n.t('messages.confirmRequired') };
      return api.apply({ planId: report.planId, confirm, selectedIds: selectedIds || view.selections });
    }
  };
}

function emptyReport(engine) {
  const cats = ['convCache', 'orphans', 'pluginCache', 'uninstalled', 'workspaceScratch', 'systemCache', 'protected'];
  return {
    summary: { pluginsFound: 0, activeData: 0, uninstalledResidue: 0, totalItems: 0,
      reclaimableBytes: 0, protectedCount: 0, elapsedMs: 0 },
    categories: cats.map((id) => ({ id, label: engine.i18n.t(`categories.${id}`), count: 0, size: 0, risk: 'safe', readOnly: id === 'protected', itemIds: [] })),
    items: [], protectedItems: []
  };
}
