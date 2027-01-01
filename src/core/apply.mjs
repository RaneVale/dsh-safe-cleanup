import { loadPlan, fingerprint } from './plan.mjs';
import { moveToTrash } from './trash.mjs';
import { makePaths } from './paths.mjs';
import { discover } from './discover.mjs';
import { auditSessions } from './sessions.mjs';
import { buildProtectedSet, loadSettings } from './protect.mjs';

/**
 * Rebuild the protected set P and the allowed derivable roots at EXECUTION
 * time. A frozen plan may be stale (new session writes, newly installed
 * plugins) or tampered with on disk, so the two-phase design must not rely on
 * the plan alone for safety. This mirrors enumerateCandidates() exactly.
 */
function freshGuardContext(caps, paths) {
  const discoverResult = discover(caps);
  const audit = auditSessions(caps);
  const protection = buildProtectedSet({
    caps, discoverResult, audit, settings: loadSettings(caps), paths
  });
  const derivableRoots = [
    ...caps.derivableRoots,
    ...(discoverResult.pluginCacheDirs || []).map((d) => ({ abs: d.abs })),
    ...(discoverResult.uninstalled || []).map((u) => ({ abs: u.dir }))
  ];
  return { protection, derivableRoots };
}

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
  // P is checked BEFORE any candidate judgement, using freshly collected
  // evidence rather than the (possibly stale) frozen plan.
  const { protection, derivableRoots } = freshGuardContext(caps, paths);
  for (const it of plan.items) {
    if (!wanted.has(it.id)) continue;
    if (!it.selectable || it.protectedHit || protection.match(it.path)) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: i18n.t('reasons.protectedSkip') });
      continue;
    }
    const guard = paths.assertCandidateSafe(it.path, { derivableRoots });
    if (!guard.ok) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: guard.reason });
      continue;
    }
    const cur = fingerprint(caps, it.path, withSha256 || Boolean(it.sha256));
    // sha256 must match whenever the plan recorded one; a missing current hash
    // (target turned into a directory / unreadable) is NOT a pass.
    if (!cur || cur.size !== it.size || Math.round(cur.mtimeMs) !== Math.round(it.mtimeMs)
        || (it.sha256 && cur.sha256 !== it.sha256)) {
      results.push({ id: it.id, path: it.path, status: 'skipped', reason: i18n.t('messages.fingerprintChanged') });
      continue;
    }
    toMove.push(it);
  }

  const batch = toMove.length ? moveToTrash({ caps, items: toMove, i18n, paths, derivableRoots }) : null;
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
