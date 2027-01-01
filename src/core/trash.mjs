import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureStateDirs } from './env.mjs';
import { fingerprint } from './plan.mjs';
import { makePaths } from './paths.mjs';
import { sizeOf } from './classify.mjs';

function journal(batchDir, event) {
  try { fs.appendFileSync(path.join(batchDir, 'journal.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), ...event })}\n`, 'utf8'); }
  catch { /* noop */ }
}

function moveFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try { fs.renameSync(src, dst); return true; }
  catch (e) {
    if (e && (e.code === 'EXDEV' || e.code === 'EPERM' || e.code === 'EACCES')) {
      fs.copyFileSync(src, dst);
      fs.unlinkSync(src);
      return true;
    }
    throw e;
  }
}

function safeRel(caps, abs) {
  const rel = path.relative(caps.home, path.resolve(abs));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel;
}

/**
 * Deletion == move into DSH_HOME/trash/<plugin>/<timestamp>/, preserving the
 * relative path. Writes manifest + journal. Never uses an OS recycle bin.
 */
export function moveToTrash({ caps, items, i18n, paths = makePaths(caps), derivableRoots = null }) {
  ensureStateDirs(caps);
  const batchId = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const batchDir = path.join(caps.trashRoot, batchId);
  const payloadDir = path.join(batchDir, 'payload');
  fs.mkdirSync(payloadDir, { recursive: true });

  const manifest = {
    schema: 'dsh-safe-cleanup/batch/1',
    batchId,
    plugin: caps.pluginName,
    createdAt: new Date().toISOString(),
    home: caps.home,
    items: [],
    totalBytes: 0
  };
  const results = [];

  for (const it of items) {
    const abs = path.resolve(it.path);
    const rel = safeRel(caps, abs);
    const entry = { path: abs, rel, size: it.size || 0, mtimeMs: it.mtimeMs || 0,
      sha256: it.sha256 || null, category: it.category, risk: it.risk,
      reason: it.reason || '', status: 'moved' };
    if (!rel) {
      entry.status = 'failed'; entry.failure = '路径不在 DSH_HOME 内';
      results.push(entry); journal(batchDir, { event: 'move', path: abs, status: 'failed', reason: entry.failure });
      continue;
    }
    const guard = paths.assertCandidateSafe(abs, derivableRoots ? { derivableRoots } : {});
    if (!guard.ok) {
      entry.status = 'failed'; entry.failure = guard.reason;
      results.push(entry); journal(batchDir, { event: 'move', path: abs, status: 'failed', reason: guard.reason });
      continue;
    }
    const dst = path.join(payloadDir, rel);
    try {
      if (!fs.existsSync(abs)) throw new Error('源已不存在');
      const fp = fingerprint(caps, abs, true);
      entry.size = fp?.size ?? entry.size;
      entry.mtimeMs = fp?.mtimeMs ?? entry.mtimeMs;
      entry.sha256 = fp?.sha256 ?? entry.sha256;
      moveFile(abs, dst);
      manifest.items.push(entry);
      manifest.totalBytes += entry.size;
      journal(batchDir, { event: 'move', path: abs, rel, size: entry.size, sha256: entry.sha256, status: 'moved' });
    } catch (e) {
      entry.status = 'failed'; entry.failure = String(e?.message || e);
      journal(batchDir, { event: 'move', path: abs, status: 'failed', reason: entry.failure });
    }
    results.push(entry);
  }

  fs.writeFileSync(path.join(batchDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { batchId, batchDir, manifest, results,
    freedBytes: manifest.totalBytes,
    ok: results.filter((r) => r.status === 'moved').length,
    fail: results.filter((r) => r.status === 'failed').length };
}

export function listBatches(caps) {
  ensureStateDirs(caps);
  const out = [];
  for (const name of fs.readdirSync(caps.trashRoot)) {
    const dir = path.join(caps.trashRoot, name);
    const mf = path.join(dir, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
      out.push({ batchId: m.batchId, createdAt: m.createdAt, count: m.items.length,
        totalBytes: m.totalBytes, restoredAt: m.restoredAt || null, dir });
    } catch { /* skip broken batch */ }
  }
  return out.sort((a, b) => String(b.batchId).localeCompare(String(a.batchId)));
}

export function readManifest(caps, batchId) {
  if (!/^[a-zA-Z0-9._-]+$/.test(String(batchId))) return null;
  const p = path.join(caps.trashRoot, String(batchId), 'manifest.json');
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

/** Restore a whole batch: files go back to their original location with identical content. */
export function restoreBatch({ caps, batchId, i18n, paths = makePaths(caps) }) {
  const manifest = readManifest(caps, batchId);
  if (!manifest) return { ok: false, reason: i18n ? i18n.t('messages.notFound') : 'not found', results: [] };
  // The manifest is on-disk state: never trust its batchId as a path component.
  const safeId = String(manifest.batchId || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(safeId) || safeId.includes('..') || path.basename(safeId) !== safeId) {
    return { ok: false, reason: i18n ? i18n.t('messages.notFound') : 'invalid batch', results: [] };
  }
  const batchDir = path.join(caps.trashRoot, safeId);
  const payloadDir = path.join(batchDir, 'payload');
  const results = [];
  for (const it of manifest.items) {
    const rel = String(it.rel || '');
    const src = path.join(payloadDir, rel);
    const dst = path.join(caps.home, rel);
    const r = { path: dst, rel, status: 'restored', size: it.size };
    try {
      // Both endpoints must stay inside their own roots; reject traversal,
      // absolute rel, symlinked destinations and writes into the quarantine.
      const relSafe = rel && !rel.startsWith('..') && !path.isAbsolute(rel) && safeRel(caps, dst) === rel;
      const srcSafe = path.relative(payloadDir, path.resolve(src));
      if (!relSafe || srcSafe.startsWith('..') || path.isAbsolute(srcSafe)) throw new Error('路径穿越或越界');
      if (paths.isUnder(dst, caps.trashRoot)) throw new Error('目标位于隔离区内');
      if (paths.isSymlinkOrJunction(dst) || paths.isSymlinkOrJunction(path.dirname(dst))) {
        throw new Error('符号链接或联接');
      }
      if (!fs.existsSync(src)) throw new Error('隔离区文件缺失');
      if (it.sha256) {
        const cur = crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex');
        if (cur !== it.sha256) throw new Error('内容校验不一致');
      }
      moveFile(src, dst);
      journal(batchDir, { event: 'restore', path: dst, rel, status: 'restored' });
    } catch (e) {
      r.status = 'failed'; r.failure = String(e?.message || e);
      journal(batchDir, { event: 'restore', path: dst, status: 'failed', reason: r.failure });
    }
    results.push(r);
  }
  manifest.restoredAt = new Date().toISOString();
  fs.writeFileSync(path.join(batchDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { ok: results.every((r) => r.status === 'restored'), batchId: manifest.batchId,
    results, restoredCount: results.filter((r) => r.status === 'restored').length,
    message: i18n ? i18n.t('messages.batchRestored', { id: manifest.batchId }) : `batch ${manifest.batchId} restored` };
}

/** Empty quarantine: second confirmation required, never model-triggered. */
export function purge({ caps, confirm, source = 'user', i18n }) {
  if (confirm !== true || source === 'model') {
    return { ok: false, reason: i18n ? i18n.t('messages.purgeForbidden') : 'forbidden' };
  }
  ensureStateDirs(caps);
  const batches = listBatches(caps);
  for (const b of batches) fs.rmSync(b.dir, { recursive: true, force: true });
  return { ok: true, removed: batches.length,
    message: i18n ? i18n.t('messages.purged', { n: batches.length }) : 'quarantine emptied' };
}

export { sizeOf };
