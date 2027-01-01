import fs from 'node:fs';
import path from 'node:path';
import { makePaths } from './paths.mjs';

export const CATEGORY_IDS = ['convCache', 'orphans', 'pluginCache', 'uninstalled',
  'workspaceScratch', 'systemCache', 'unclassified', 'protected'];
export const RISK_TIERS = ['safe', 'caution', 'risk'];

const RENEWABLE_CACHE_DIRS = new Set(['cache', 'tmp', 'logs', 'spill', 'snapshots', '__pycache__']);
const LARGE_ITEM = 256 * 1024 * 1024;

function exists(p) { try { fs.statSync(p); return true; } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

export function sizeOf(p) {
  const st = (() => { try { return fs.lstatSync(p); } catch { return null; } })();
  if (!st) return 0;
  if (!st.isDirectory()) return st.size;
  let total = 0;
  let ents = [];
  try { ents = fs.readdirSync(p, { withFileTypes: true }); } catch { return 0; }
  for (const e of ents) {
    if (e.isSymbolicLink()) continue;
    total += sizeOf(fsPath(p, e.name));
  }
  return total;
}
function fsPath(dir, name) { return path.join(dir, name); }

function listEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.isSymbolicLink())
      .map((e) => fsPath(dir, e.name));
  } catch { return []; }
}

function statOf(p) {
  try {
    const st = fs.lstatSync(p);
    return { size: st.isDirectory() ? sizeOf(p) : st.size, mtimeMs: st.mtimeMs, isDir: st.isDirectory() };
  } catch { return { size: 0, mtimeMs: 0, isDir: false }; }
}

/**
 * Judge one candidate: category, risk tier, decision reason.
 * Only renewable derived data can reach here (structural guarantee).
 */
function judge(abs, hint, caps, ctx) {
  const P = caps.pathImpl;
  const rel = P.relative(caps.home, abs).split(P.sep).join('/');
  const base = P.basename(abs).toLowerCase();
  const r = { category: 'unclassified', risk: 'risk', reasonKey: 'reasons.unclassified', riskReasonKey: null, owner: hint.plugin || null };

  const set = (category, risk, reasonKey, riskReasonKey = null) => {
    r.category = category; r.risk = risk; r.reasonKey = reasonKey; r.riskReasonKey = riskReasonKey;
  };

  if (hint.kind === 'uninstalled') { set('uninstalled', 'caution', 'reasons.uninstalledResidue'); return r; }
  if (hint.kind === 'pluginCacheDir') { set('pluginCache', 'safe', 'reasons.renewableCache'); return r; }

  if (rel.startsWith('attachments/v1/objects/')) {
    set('orphans', 'safe', 'reasons.orphanAttachment');
    return r;
  }
  if (rel.startsWith('projcache/')) { set('orphans', 'caution', 'reasons.orphanProjcache'); return r; }
  if (rel.startsWith('cost-meter/')) { set('orphans', 'caution', 'reasons.ledgerShard'); return r; }
  if (rel.startsWith('spill/') || base.startsWith('dsh-spill-')) { set('orphans', 'caution', 'reasons.spill'); return r; }
  if (rel.startsWith('drafts/')) { set('workspaceScratch', 'caution', 'reasons.draft'); return r; }
  if (rel.startsWith('scratch/') || rel.startsWith('tmp/') || base === '__pycache__' || base === '.scratch' || base.startsWith('dsh-spill-')) {
    set('workspaceScratch', 'safe', 'reasons.scratch'); return r;
  }
  if (rel.startsWith('plugin-cache/')) {
    if (/\.tgz$|\.tar\.gz$/.test(base)) set('pluginCache', 'safe', 'reasons.oldTgz');
    else set('pluginCache', 'safe', 'reasons.renewableCache');
    return r;
  }
  if (/^cache\/(system|browser|toolchain)(\/|$)/.test(rel)) {
    set('systemCache', 'risk', 'reasons.systemCache', 'reasons.nearConfig');
    return r;
  }
  if (rel.startsWith('cache/') || rel.startsWith('logs/') || rel.startsWith('snapshots/')) {
    set('convCache', 'safe', 'reasons.renewableCache');
    return r;
  }
  if (hint.plugin) { set('pluginCache', 'safe', 'reasons.renewableCache'); return r; }
  set('unclassified', 'risk', 'reasons.unclassified', 'reasons.unclassified');
  return r;
}

function riskEscalation(item, caps) {
  const base = caps.pathImpl.basename(item.path).toLowerCase();
  const rel = item.rel.toLowerCase();
  if (/config|credential|\.env|cookie|secret|key/.test(base) || /\/config\//.test(rel)) {
    if (item.risk === 'safe') item.risk = 'caution';
    item.riskReasonKey = item.riskReasonKey || 'reasons.nearConfig';
  }
  if (item.size > LARGE_ITEM && item.risk === 'safe') {
    item.risk = 'caution';
    item.riskReasonKey = item.riskReasonKey || 'reasons.largeItem';
  }
  return item;
}

/**
 * Enumerate candidates ONLY from derivable roots + dynamically discovered
 * plugin cache dirs / uninstall residue. P is checked FIRST for every path.
 */
export function enumerateCandidates({ caps, discoverResult, protection, settings, paths = makePaths(caps), i18n }) {
  const P = caps.pathImpl;
  const items = [];
  const protectedItems = [];
  const seen = new Set();

  const roots = [];
  // A root that is itself a symlink/junction must never be enumerated: its
  // contents live outside DSH_HOME even though the path looks internal.
  const usable = (p) => exists(p) && !paths.isSymlinkOrJunction(p);
  for (const r of caps.derivableRoots) {
    if (!usable(r.abs)) continue;
    const nested = ['attachments', 'projcache', 'cost-meter', 'spill'];
    roots.push({ abs: r.abs, kind: r.id, mode: nested.includes(r.id) ? 'objects' : 'entries' });
  }
  for (const d of discoverResult.pluginCacheDirs) {
    if (usable(d.abs)) roots.push({ abs: d.abs, kind: 'pluginCacheDir', mode: 'entries', plugin: d.plugin });
  }
  for (const u of discoverResult.uninstalled) {
    if (usable(u.dir)) roots.push({ abs: u.dir, kind: 'uninstalled', mode: 'whole', plugin: u.name });
  }

  const derivableRootsForGuard = [
    ...caps.derivableRoots,
    ...discoverResult.pluginCacheDirs.map((d) => ({ abs: d.abs })),
    ...discoverResult.uninstalled.map((u) => ({ abs: u.dir }))
  ];

  // Nested roots (e.g. cache/ and cache/images/): let the finer root handle
  // its own entries so a parent dir and its child file are never both queued.
  const rootAbs = new Set(roots.map((r) => paths.canonical(r.abs)));
  const targets = [];
  for (const root of roots) {
    if (root.mode === 'whole') { targets.push({ abs: root.abs, kind: root.kind, plugin: root.plugin }); continue; }
    for (const e of listEntries(root.abs)) {
      if (root.mode === 'objects' && isDir(e)) {
        for (const sub of listEntries(e)) targets.push({ abs: sub, kind: root.kind, plugin: root.plugin });
        continue;
      }
      if (isDir(e) && rootAbs.has(paths.canonical(e)) && paths.canonical(e) !== paths.canonical(root.abs)) continue;
      targets.push({ abs: e, kind: root.kind, plugin: root.plugin });
    }
  }

  for (const t of targets) {
    const abs = P.resolve(t.abs);
    const key = paths.canonical(abs);
    if (seen.has(key)) continue;
    seen.add(key);

    const st = statOf(abs);
    const rel = paths.relativeToHome(abs);
    const judged = judge(abs, t, caps, {});
    const hit = protection.match(abs);
    const guard = paths.assertCandidateSafe(abs, { derivableRoots: derivableRootsForGuard });

    const baseItem = {
      id: rel.split(P.sep).join('/'),
      path: abs,
      rel,
      size: st.size,
      mtimeMs: st.mtimeMs,
      isDir: st.isDir,
      category: judged.category,
      risk: judged.risk,
      reasonKey: judged.reasonKey,
      riskReasonKey: judged.riskReasonKey,
      owner: judged.owner,
      reason: i18n ? i18n.t(judged.reasonKey) : judged.reasonKey,
      riskReason: judged.riskReasonKey && i18n ? i18n.t(judged.riskReasonKey) : null
    };

    if (hit || !guard.ok) {
      protectedItems.push({
        ...baseItem,
        category: 'protected',
        selectable: false,
        defaultChecked: false,
        protectedHit: hit ? { rule: hit.rule, reason: hit.reason, sourceSession: hit.sourceSession || null, time: hit.time || null, plugin: hit.plugin || null } : null,
        protectionReason: hit ? protection.describe(hit, i18n) : guard.reason,
        reason: hit ? (i18n ? i18n.t('reasons.protectedSkip') : 'reasons.protectedSkip') : baseItem.reason
      });
      continue;
    }

    // optional categories are disabled unless explicitly enabled
    if (judged.category === 'systemCache' && !settings.includeLedger) continue;
    if (baseItem.reasonKey === 'reasons.ledgerShard' && !settings.includeLedger) continue;

    // manual ownership assignment for previously unclassified items
    const assignedOwner = settings.ownership?.[baseItem.id];
    if (assignedOwner) { baseItem.owner = assignedOwner; baseItem.category = 'pluginCache'; }
    const released = settings.releases?.includes(baseItem.id) || settings.releases?.includes(baseItem.path);
    if (judged.category === 'unclassified' && !released) {
      protectedItems.push({
        ...baseItem,
        category: 'protected',
        selectable: false,
        defaultChecked: false,
        protectedHit: null,
        protectionReason: i18n ? i18n.t('reasons.unclassified') : 'reasons.unclassified'
      });
      continue;
    }

    riskEscalation(baseItem, caps);
    items.push({ ...baseItem, selectable: true, defaultChecked: baseItem.risk === 'safe', protectedHit: null, protectionReason: null });
  }

  // Surface representative P entries in the read-only "protected" section,
  // especially DSH-modified system/config files and active plugin data.
  const listed = new Set(protectedItems.map((p) => paths.canonical(p.path)));
  for (const e of protection.entries) {
    if (e.rule !== 'dshModified' && e.rule !== 'pluginLock') continue;
    if (e.rule === 'dshModified' && !e.outsideHome && !e.sourceSession) continue;
    const key = paths.canonical(e.path);
    if (listed.has(key)) continue;
    listed.add(key);
    protectedItems.push({
      id: P.relative(caps.home, e.path).split(P.sep).join('/') || e.path,
      path: e.path,
      rel: P.relative(caps.home, e.path),
      size: exists(e.path) ? statOf(e.path).size : 0,
      mtimeMs: exists(e.path) ? statOf(e.path).mtimeMs : 0,
      isDir: isDir(e.path),
      category: 'protected',
      risk: 'risk',
      reasonKey: 'reasons.protectedSkip',
      reason: i18n ? i18n.t('reasons.protectedSkip') : 'reasons.protectedSkip',
      riskReasonKey: null,
      riskReason: null,
      owner: e.plugin || null,
      selectable: false,
      defaultChecked: false,
      protectedHit: { rule: e.rule, reason: e.reason, sourceSession: e.sourceSession || null, time: e.time || null, plugin: e.plugin || null },
      protectionReason: protection.describe(e, i18n)
    });
  }

  return { items, protectedItems, counts: { candidates: items.length, protected: protectedItems.length }, roots: roots.length };
}

/** Top-level scan orchestration: discover -> protect -> enumerate -> classify. */
export function scan({ caps, i18n, discoverFn, auditFn, buildProtectFn, settings }) {
  const started = Date.now();
  const paths = makePaths(caps);
  const discoverResult = discoverFn(caps);
  const audit = auditFn(caps);
  const protection = buildProtectFn({ caps, discoverResult, audit, settings, paths });
  const enumResult = enumerateCandidates({ caps, discoverResult, protection, settings, paths, i18n });
  return {
    startedAt: new Date(started).toISOString(),
    elapsedMs: Date.now() - started,
    caps,
    discoverResult,
    audit,
    protection,
    settings,
    ...enumResult
  };
}
