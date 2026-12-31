import fs from 'node:fs';
import path from 'node:path';
import { decodeConcat } from './zstd.mjs';

export const WRITE_OPS = new Set(['write', 'edit', 'patch', 'replace', 'mkdir', 'move']);
const PATH_FIELDS = ['path', 'file_path', 'filePath', 'target', 'target_path', 'targetPath',
  'destination', 'dest', 'to', 'output', 'filename', 'file'];
const SESSION_FIELDS = ['sessionId', 'session_id', 'conversationId', 'conversation_id', 'sid'];
const TIME_FIELDS = ['time', 'timestamp', 'ts', 'at', 'createdAt'];

function pick(obj, fields) {
  for (const f of fields) if (obj?.[f] !== undefined && obj[f] !== null) return obj[f];
  return undefined;
}

function walk(dir, out = [], depth = 0) {
  if (depth > 8) return out;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) walk(p, out, depth + 1);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

function isLogFile(p) {
  const n = path.basename(p).toLowerCase();
  return /\.(zst|zstd|jsonl|log|ndjson)$/.test(n) || /(session|conversation|tool|history|audit)/.test(n);
}

function collectPaths(value, out) {
  if (typeof value === 'string') { out.push(value); return; }
  if (Array.isArray(value)) { for (const v of value) collectPaths(v, out); return; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (PATH_FIELDS.includes(k)) collectPaths(v, out);
    }
  }
}

/**
 * Re-traverse ALL historical session logs on every scan, including sessions
 * added after this plugin was installed. Supports append-only multi-frame zstd.
 * Undecodable frames are reported so the caller can fail closed.
 */
export function auditSessions(caps, extraRoots = []) {
  const records = [];
  const liveSessions = new Set();
  const deletedSessions = new Set();
  const referencedAttachments = new Set();
  const activeSpills = new Set();
  const undecodableSources = [];
  let undecodableFrames = 0;
  const sessionDirs = new Set();

  const roots = [...caps.sessionRoots, ...extraRoots].filter((r) => fs.existsSync(r));
  const files = new Set();
  for (const r of roots) {
    for (const f of walk(r)) if (isLogFile(f)) files.add(f);
    sessionDirs.add(r);
  }

  for (const file of files) {
    let buf;
    try { buf = fs.readFileSync(file); } catch { continue; }
    const dec = decodeConcat(buf, caps);
    if (dec.undecodable) {
      undecodableFrames += dec.undecodable;
      undecodableSources.push(file);
    }
    const sessionId = path.basename(file).replace(/\.(zst|zstd|jsonl|log|ndjson)$/i, '').split('.')[0];
    for (const raw of dec.text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      let ev = null;
      try { ev = JSON.parse(line); } catch { ev = null; }
      if (!ev) continue;
      const sid = String(pick(ev, SESSION_FIELDS) ?? sessionId);
      const time = pick(ev, TIME_FIELDS) ?? '';

      if (ev.type === 'session_start' || ev.status === 'active' || ev.active === true) liveSessions.add(sid);
      if (ev.type === 'session_end' || ev.type === 'session_deleted' || ev.deleted === true) {
        deletedSessions.add(sid);
        liveSessions.delete(sid);
      }
      const att = ev.sha256 || ev.hash || ev.attachment || ev.object;
      if (typeof att === 'string' && /^[a-f0-9]{8,}$/i.test(att)) referencedAttachments.add(att.toLowerCase());
      if (ev.spill || ev.spillDir || ev.spill_dir) activeSpills.add(String(ev.spill || ev.spillDir || ev.spill_dir));

      const op = String(ev.name || ev.tool || ev.type || '').toLowerCase();
      if (WRITE_OPS.has(op)) {
        const targets = [];
        collectPaths(ev.input ?? ev.args ?? ev.arguments ?? ev, targets);
        for (const tp of targets) {
          if (typeof tp === 'string' && tp.length) records.push({ path: tp, op, sessionId: sid, time, source: file });
        }
      }
    }
  }

  return { records, liveSessions, deletedSessions, referencedAttachments, activeSpills,
    undecodableFrames, undecodableSources, sessionDirs: [...sessionDirs], files: [...files] };
}
