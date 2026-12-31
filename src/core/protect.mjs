import fs from 'node:fs';
import path from 'node:path';
import { makePaths } from './paths.mjs';

export const RULE_PRIORITY = ['dshModified', 'pluginLock', 'user', 'static', 'liveRef'];
export const RULE_LABELS = {
  dshModified: 'protection.dshModified',
  pluginLock: 'protection.pluginLock',
  user: 'protection.user',
  static: 'protection.static',
  liveRef: 'protection.liveRef'
};

export const DEFAULT_SETTINGS = {
  protectedPaths: [],
  includeLedger: false,
  ownership: {},
  releases: []
};

export function loadSettings(caps) {
  const base = { ...DEFAULT_SETTINGS, protectedPaths: [], ownership: {}, releases: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(caps.settingsPath, 'utf8'));
    return {
      ...base,
      ...raw,
      protectedPaths: Array.isArray(raw.protectedPaths) ? raw.protectedPaths : [],
      ownership: raw.ownership && typeof raw.ownership === 'object' ? raw.ownership : {},
      releases: Array.isArray(raw.releases) ? raw.releases : []
    };
  } catch { return base; }
}

export function saveSettings(caps, settings) {
  fs.mkdirSync(caps.stateRoot, { recursive: true });
  fs.writeFileSync(caps.settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  return settings;
}

/**
 * Merge five evidence streams into the protected set P.
 * Rule order is fixed: P is always consulted BEFORE any candidate judgement.
 */
export function buildProtectedSet({ caps, discoverResult, audit, settings, paths = makePaths(caps) }) {
  const P = caps.pathImpl;
  const entries = [];
  const add = (p, rule, extra = {}) => {
    if (!p || typeof p !== 'string') return;
    const abs = P.isAbsolute(p) || (caps.isWindows && /^[A-Za-z]:/.test(p)) ? P.resolve(p) : P.resolve(p);
    entries.push({ path: abs, rule, ...extra });
  };

  // 1) dynamic tool-flow audit: every target path DSH ever wrote/edited
  for (const r of audit.records) {
    const outsideHome = !paths.isUnder(r.path, caps.home);
    add(r.path, 'dshModified', {
      outsideHome,
      reason: 'protection.dshModified',
      sourceSession: r.sessionId,
      time: r.time,
      op: r.op
    });
  }
  // fail-closed: an undecodable session-log frame makes its session active
  for (const src of audit.undecodableSources) {
    add(src, 'liveRef', { reason: 'protection.liveRef', note: 'undecodable-frame' });
  }

  // 2) dynamic plugin reference lock
  // Lock the *contents* of active plugin data, but NOT its renewable cache
  // subdirs (discovered dynamically). This keeps the hard rule "P is checked
  // first, hit means skip" intact while still allowing plugin-owned renewable
  // caches to be enumerated as candidates (requirement 3.1).
  const derivableCacheRoots = new Set(
    (discoverResult.pluginCacheDirs || []).map((d) => P.resolve(d.abs))
  );
  const isDerivableCache = (p) => [...derivableCacheRoots].some((r) => paths.isUnder(p, r));
  const hasDerivableDescendant = (p) => [...derivableCacheRoots].some((r) => paths.isUnder(r, p));
  for (const p of discoverResult.referencedPaths) {
    if (P.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)) {
      add(p, 'pluginLock', {
        reason: 'protection.pluginLock',
        ...(hasDerivableDescendant(p) ? { scope: 'exact', dataRoot: true } : {})
      });
    }
  }
  for (const a of discoverResult.activeData) {
    add(a.dir, 'pluginLock', { reason: 'protection.pluginLock', plugin: a.plugin, scope: 'exact', dataRoot: true });
    let ents = [];
    try { ents = fs.readdirSync(a.dir, { withFileTypes: true }); } catch { /* empty */ }
    for (const e of ents) {
      const child = P.join(a.dir, e.name);
      if (isDerivableCache(child)) continue;
      add(child, 'pluginLock', { reason: 'protection.pluginLock', plugin: a.plugin });
    }
  }
  for (const t of discoverResult.referencedTgz) {
    add(t, 'pluginLock', { reason: 'protection.pluginLock' });
  }

  // 3) user explicitly registered paths (exact or directory prefix)
  for (const item of settings.protectedPaths || []) {
    add(item.path || item, 'user', { reason: 'protection.user', scope: item.prefix ? 'prefix' : 'exact', note: item.note });
  }

  // 4) static protection directories + DSH core config + workspaces + credentials
  for (const r of caps.staticRoots) add(r, 'static', { reason: 'protection.static' });
  for (const r of caps.coreRoots) add(r, 'static', { reason: 'protection.static', note: 'dsh-core' });
  for (const r of caps.workspaceRoots) add(r, 'static', { reason: 'protection.static', note: 'workspace' });
  for (const name of caps.credentialNames) {
    for (const root of [caps.home, ...caps.coreRoots]) {
      const c = P.join(root, name);
      if (fs.existsSync(c)) add(c, 'static', { reason: 'protection.static', note: 'credential' });
    }
  }

  // 5) live references: live sessions, their attachments, spill dirs
  const attachmentRefs = new Set(audit.referencedAttachments);
  const attachmentsRoot = P.join(caps.home, 'attachments', 'v1', 'objects');
  for (const sha of attachmentRefs) {
    add(P.join(attachmentsRoot, sha.slice(0, 2), sha), 'liveRef', { reason: 'protection.liveRef' });
  }
  for (const sid of audit.liveSessions) {
    for (const root of caps.sessionRoots) add(P.join(root, sid), 'liveRef', { reason: 'protection.liveRef', sourceSession: sid });
    add(P.join(caps.home, 'spill', sid), 'liveRef', { reason: 'protection.liveRef', sourceSession: sid });
  }
  for (const s of audit.activeSpills) add(s, 'liveRef', { reason: 'protection.liveRef' });

  const sorted = entries.sort((a, b) => RULE_PRIORITY.indexOf(a.rule) - RULE_PRIORITY.indexOf(b.rule));

  /** bidirectional parent/child prefix overlap check after realpath normalization */
  function match(abs) {
    const target = paths.normalize(abs);
    for (const e of sorted) {
      if (e.scope === 'exact' || e.dataRoot) {
        if (paths.canonical(target) === paths.canonical(e.path)) return e;
        continue;
      }
      if (paths.overlaps(target, e.path)) return e;
    }
    return null;
  }

  function describe(entry, i18n) {
    if (!entry) return '';
    const parts = [i18n.t(entry.reason || RULE_LABELS[entry.rule])];
    if (entry.sourceSession) parts.push(i18n.t('protection.fromSession', { id: entry.sourceSession, time: entry.time || '-' }));
    if (entry.plugin) parts.push(i18n.t('protection.fromPlugin', { name: entry.plugin }));
    return parts.join(' · ');
  }

  return {
    entries: sorted,
    match,
    describe,
    attachmentRefs,
    liveSessions: new Set(audit.liveSessions),
    deletedSessions: new Set(audit.deletedSessions),
    activeSpills: new Set(audit.activeSpills),
    undecodableFrames: audit.undecodableFrames
  };
}
