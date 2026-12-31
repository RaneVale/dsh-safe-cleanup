import { formatSize } from '../core/report.mjs';

/**
 * Pure view-state computation (no DOM, no model call) so default-check rules
 * are testable: safe items checked by default, caution/risk unchecked with a
 * prominent banner, protected section never selectable.
 */
export function computeViewState(report, opts = {}) {
  const selectable = report.items.filter((x) => x.selectable);
  const selections = new Set(
    opts.selections ? opts.selections : selectable.filter((x) => x.defaultChecked && x.risk === 'safe').map((x) => x.id)
  );
  // hard rule: protected / non-selectable items can never be selected
  for (const p of report.protectedItems) selections.delete(p.id);

  const byId = new Map(report.items.map((x) => [x.id, x]));
  const selectedItems = [...selections].map((id) => byId.get(id)).filter(Boolean);
  const riskyUnchecked = selectable.filter((x) => x.risk === 'risk' && !selections.has(x.id));
  const cautionUnchecked = selectable.filter((x) => x.risk === 'caution' && !selections.has(x.id));
  const riskySelected = selectedItems.filter((x) => x.risk === 'risk');

  return {
    selections: [...selections],
    selectedCount: selectedItems.length,
    estimatedBytes: selectedItems.reduce((s, x) => s + x.size, 0),
    riskyUnchecked: riskyUnchecked.length,
    cautionUnchecked: cautionUnchecked.length,
    riskBanner: riskyUnchecked.length > 0,
    protectedReadonly: report.protectedItems.every((p) => p.selectable === false),
    riskySelected: riskySelected.map((x) => x.id),
    confirmRequired: true,
    fingerprintRecheckRequired: true,
    categories: report.categories.map((c) => ({ ...c,
      selectedCount: (c.itemIds || []).filter((id) => selections.has(id)).length }))
  };
}

export function applyQuickAction(report, view, action, categoryId = null) {
  const next = new Set(view.selections);
  const pool = report.items.filter((x) => x.selectable && x.risk === 'safe'
    && (!categoryId || x.category === categoryId));
  if (action === 'selectAllSafe') for (const x of pool) next.add(x.id);
  else if (action === 'selectSafeInCategory') {
    for (const x of report.items) if (x.category === categoryId && x.risk !== 'safe') next.delete(x.id);
    for (const x of pool) next.add(x.id);
  } else if (action === 'clear') next.clear();
  return computeViewState(report, { selections: [...next] });
}

export function renderConfirmDialog(view, i18n) {
  const size = formatSize(view.estimatedBytes);
  const risky = view.riskySelected.length
    ? `<p class="dsh-risky-list">${i18n.t('risk.riskyInConfirm')}: ${view.riskySelected.map(escapeHtml).join(', ')}</p>` : '';
  return `<div class="dsh-confirm" role="dialog" aria-label="${escapeHtml(i18n.t('confirm.title'))}">
  <h2>${escapeHtml(i18n.t('confirm.title'))}</h2>
  <p>${escapeHtml(i18n.t('confirm.body', { count: view.selectedCount, size }))}</p>
  <p>${escapeHtml(i18n.t('confirm.moveToTrash'))}</p>
  ${risky}
  <button data-act="confirm-apply">${escapeHtml(i18n.t('actions.confirm'))}</button>
  <button data-act="cancel">${escapeHtml(i18n.t('actions.cancel'))}</button>
</div>`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** WiseCare365 / 360 style workbench markup. All strings go through i18n. */
export function renderPanel(report, view, i18n, phase = 'scanned') {
  const t = (k, v) => escapeHtml(i18n.t(k, v));
  const s = report.summary;
  const banner = view.riskBanner
    ? `<div class="dsh-risk-banner">${t('risk.riskBanner', { n: view.riskyUnchecked })}</div>` : '';
  const cleanBtn = phase === 'scanned'
    ? `<button data-act="clean">${t('actions.cleanSelected')}</button>` : '';

  const catRows = view.categories.map((c) => `<li data-cat="${c.id}" class="${c.readOnly ? 'readonly' : ''}">
    <span class="dsh-cat-name">${escapeHtml(c.label)}</span>
    <span class="dsh-cat-meta">${t('table.count')} ${c.count} · ${t('table.volume')} ${escapeHtml(formatSize(c.size))} · ${t(`risk.${c.risk}`)}</span>
    ${c.readOnly ? `<span class="dsh-cat-ro">${t('protection.readOnly')}</span>` : `<span class="dsh-cat-check">${c.selectedCount}/${c.count}</span>`}
  </li>`).join('');

  const rows = [...report.items, ...report.protectedItems].map((x) => {
    const ro = !x.selectable;
    const checked = !ro && view.selections.includes(x.id);
    const riskTag = `<span class="dsh-risk dsh-risk-${x.risk}">${t(`risk.${x.risk}`)}</span>`;
    const riskWhy = x.risk !== 'safe' && x.riskReason ? `<span class="dsh-why">${t('risk.whyRisk')}: ${escapeHtml(x.riskReason)} · ${t('risk.suggestion')}</span>` : '';
    return `<tr data-id="${escapeHtml(x.id)}" data-size="${x.size}" data-cat="${x.category}">
      <td><input type="checkbox" ${checked ? 'checked' : ''} ${ro ? 'disabled' : ''}></td>
      <td class="dsh-path">${escapeHtml(x.path)}</td>
      <td>${escapeHtml(formatSize(x.size))}</td>
      <td>${escapeHtml(i18n.t(`categories.${x.category}`))}</td>
      <td>${riskTag}${riskWhy}</td>
      <td>${escapeHtml(x.reason)}</td>
      <td>${escapeHtml(x.protectionReason || '')}</td>
    </tr>`;
  }).join('');

  return `<section class="dsh-cleanup-panel">
  <header class="dsh-head">
    <h1>${t('panel.title')}</h1><p>${t('panel.subtitle')}</p>
    <div class="dsh-actions">
      <button data-act="scan">${t(phase === 'idle' ? 'actions.scan' : 'actions.rescan')}</button>
      <button data-act="select-all-safe">${t('actions.selectAllSafe')}</button>
      <button data-act="select-safe-category">${t('actions.selectSafeInCategory')}</button>
      ${cleanBtn}
      <button data-act="view-trash">${t('actions.viewTrash')}</button>
      <button data-act="restore">${t('actions.restoreBatch')}</button>
    </div>
    <div class="dsh-stats">
      <span>${t('status.progress')}: ${t(phase === 'idle' ? 'status.idle' : 'status.scanned')}</span>
      <span>${t('status.elapsed', { ms: s.elapsedMs })}</span>
      <span>${t('status.reclaimable')}: ${escapeHtml(formatSize(s.reclaimableBytes))}</span>
      <span>${t('status.protectedCount')}: ${s.protectedCount}</span>
      <span>${t('status.discoveredPlugins')}: ${s.pluginsFound}</span>
      <span>${t('status.activeData')}: ${s.activeData}</span>
      <span>${t('status.uninstalledResidue')}: ${s.uninstalledResidue}</span>
    </div>
    <p>${t('report.summary', { plugins: s.pluginsFound, active: s.activeData, residue: s.uninstalledResidue })}</p>
    <p>${t('report.noModel')}</p>
  </header>
  ${banner}
  <div class="dsh-body">
    <ul class="dsh-cats">${catRows}</ul>
    <div class="dsh-detail">
      <div class="dsh-tools"><input type="search" placeholder="${t('table.search')}"><button data-act="sort-size">${t('table.sortBySize')}</button></div>
      <table><thead><tr>
        <th>${t('table.selected')}</th><th>${t('table.path')}</th><th>${t('table.size')}</th>
        <th>${t('table.category')}</th><th>${t('table.risk')}</th><th>${t('table.reason')}</th><th>${t('table.protectionReason')}</th>
      </tr></thead><tbody>${rows}</tbody></table>
    </div>
  </div>
</section>`;
}
