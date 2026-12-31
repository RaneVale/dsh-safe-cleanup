import { CATEGORY_IDS } from './classify.mjs';

export function buildReport(scanResult, i18n) {
  const { discoverResult, items, protectedItems, elapsedMs, caps } = scanResult;
  const categories = CATEGORY_IDS.map((id) => {
    const group = id === 'protected' ? protectedItems : items.filter((x) => x.category === id);
    const size = group.reduce((s, x) => s + x.size, 0);
    const risk = group.some((x) => x.risk === 'risk') ? 'risk'
      : group.some((x) => x.risk === 'caution') ? 'caution' : 'safe';
    return { id, label: i18n.t(`categories.${id}`), count: group.length, size, risk,
      readOnly: id === 'protected', itemIds: group.map((x) => x.id) };
  });
  const safeItems = items.filter((x) => x.risk === 'safe');
  const risky = items.filter((x) => x.risk === 'risk');
  const caution = items.filter((x) => x.risk === 'caution');

  return {
    schema: 'dsh-safe-cleanup/report/1',
    generatedAt: new Date().toISOString(),
    home: caps.home,
    locale: i18n.locale,
    plugin: caps.pluginName,
    summary: {
      pluginsFound: discoverResult.counts.plugins,
      activeData: discoverResult.counts.activeData,
      uninstalledResidue: discoverResult.counts.uninstalled,
      totalItems: items.length,
      protectedCount: protectedItems.length,
      reclaimableBytes: items.reduce((s, x) => s + x.size, 0),
      selectedBytes: safeItems.reduce((s, x) => s + x.size, 0),
      safeCount: safeItems.length,
      cautionCount: caution.length,
      riskCount: risky.length,
      riskyUnchecked: risky.length,
      safeDefaultChecked: safeItems.every((x) => x.defaultChecked),
      elapsedMs,
      undecodableFrames: scanResult.protection.undecodableFrames
    },
    categories,
    items,
    protectedItems,
    notes: [i18n.t('report.dryRun'), i18n.t('report.noModel')],
    i18n: {
      meta: i18n.meta(),
      riskLabels: { safe: i18n.t('risk.safe'), caution: i18n.t('risk.caution'), risk: i18n.t('risk.risk') }
    }
  };
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function renderTextReport(report, i18n, opts = {}) {
  const s = report.summary;
  const lines = [];
  lines.push(`=== ${i18n.t('report.title')} (${i18n.meta().title}) ===`);
  lines.push(i18n.t('report.summary', { plugins: s.pluginsFound, active: s.activeData, residue: s.uninstalledResidue }));
  lines.push(`${i18n.t('status.elapsed', { ms: s.elapsedMs })} | ${i18n.t('status.reclaimable')}: ${formatSize(s.reclaimableBytes)} | ${i18n.t('status.protectedCount')}: ${s.protectedCount}`);
  lines.push(i18n.t('report.dryRun'));
  lines.push('');
  for (const c of report.categories) {
    if (!c.count) continue;
    lines.push(`[${c.label}] ${i18n.t('table.count')} ${c.count} · ${i18n.t('table.volume')} ${formatSize(c.size)} · ${i18n.t(`risk.${c.risk}`)}${c.readOnly ? ` · ${i18n.t('protection.readOnly')}` : ''}`);
    const group = c.readOnly ? report.protectedItems : report.items.filter((x) => x.category === c.id);
    for (const x of group.slice(0, opts.maxPerCategory || 50)) {
      const mark = c.readOnly ? '   ' : (x.defaultChecked ? '[x]' : '[ ]');
      lines.push(`  ${mark} ${x.path}  ${formatSize(x.size)}  ${i18n.t(`risk.${x.risk}`)}`);
      lines.push(`       ${i18n.t('table.reason')}: ${x.reason}`);
      if (x.protectionReason) lines.push(`       ${i18n.t('table.protectionReason')}: ${x.protectionReason}`);
    }
  }
  if (s.riskyUnchecked > 0) lines.push('', i18n.t('risk.riskBanner', { n: s.riskyUnchecked }));
  return lines.join('\n');
}
