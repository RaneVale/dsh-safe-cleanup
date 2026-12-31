import { loadPlan, fingerprint } from './plan.mjs';
import { moveToTrash } from './trash.mjs';
import { makePaths } from './paths.mjs';

/**
 * Two-stage execution. Scan only produces a manifest; applying REQUIRES
 * planId + confirm:true. Every selected item is fingerprint-rechecked
 * (size + mtime, optional sha256); a changed fingerprint is skipped and
 * reported truthfully.
 */
export function apply({ caps, planId, confirm, selectedIds, i18n, paths = makePaths(caps), withSha256 = false }) {
  const plan = loadPlan(caps, planId);
  if (!plan) return { ok: false, reason: i18n.t('messages.noPlan'), results: [] };
  if (confirm !== true) return { ok: false, reason: i18n.t('messages.confirmRequired'), results: [] };

  const wanted = selectedIds == null
    ? new Set(plan.items.filter((x) => x.defaultChecked).map((x) => x.id))
    : new Set(Array.isArray(selectedIds) ? selectedIds : [selectedIds]);

  if (!wanted.size) return { ok: false, reason: i18n.t('messages.nothingSelected'), results: [] };

  const results = [];
  const toMove = [];
  for (const it of plan.items) {
    if (!wanted.has(it.id)) continue;
    if (!it.selectable || it.protectedHit) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: i18n.t('reasons.protectedSkip') });
      continue;
    }
    const guard = paths.assertCandidateSafe(it.path);
    if (!guard.ok) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: guard.reason });
      continue;
    }
    const cur = fingerprint(caps, it.path, withSha256 || Boolean(it.sha256));
    if (!cur || cur.size !== it.size || Math.round(cur.mtimeMs) !== Math.round(it.mtimeMs)
        || (it.sha256 && cur.sha256 && cur.sha256 !== it.sha256)) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: i18n.t('messages.fingerprintChanged') });
      continue;
    }
    toMove.push(it);
  }

  const batch = toMove.length ? moveToTrash({ caps, items: toMove, i18n, paths }) : null;
  for (const it of toMove) {
    const moved = batch?.results.find((r) => r.path === it.path);
    results.push({
      id: it.id,
      path: it.path,
      status: moved?.status === 'moved' ? 'moved' : 'failed',
      reason: moved?.status === 'moved' ? i18n.t('messages.moved') : (moved?.failure || i18n.t('messages.failed')),
      size: it.size
    });
  }

  const ok = results.filter((r) => r.status === 'moved').length;
  const skip = results.filter((r) => r.status === 'skipped').length;
  const fail = results.filter((r) => r.status === 'failed').length;
  return {
    ok: fail === 0,
    planId,
    batchId: batch?.batchId || null,
    freedBytes: batch?.freedBytes || 0,
    okCount: ok, skipCount: skip, failCount: fail,
    results,
    message: i18n.t('messages.applyDone', { ok, skip, fail })
  };
}
