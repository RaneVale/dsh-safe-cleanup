import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureStateDirs } from './env.mjs';

export function fingerprint(caps, abs, withSha = false) {
  let st;
  try { st = fs.lstatSync(abs); } catch { return null; }
  const fp = { size: st.size, mtimeMs: Math.round(st.mtimeMs) };
  if (withSha && st.isFile()) {
    try { fp.sha256 = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'); } catch { /* noop */ }
  }
  return fp;
}

export function planPath(caps, planId) {
  if (!/^[a-zA-Z0-9._-]+$/.test(String(planId))) return null;
  return path.join(caps.plansDir, `${planId}.json`);
}

/** Scan output is frozen into a plan; execution requires planId + confirm:true. */
export function createPlan(caps, report, opts = {}) {
  ensureStateDirs(caps);
  const planId = `p-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const withSha = opts.withSha256 !== false;
  const items = report.items.map((x) => {
    const fp = fingerprint(caps, x.path, withSha) || { size: x.size, mtimeMs: x.mtimeMs };
    return {
      id: x.id,
      path: x.path,
      rel: x.rel,
      size: fp.size,
      mtimeMs: fp.mtimeMs,
      sha256: fp.sha256 || null,
      category: x.category,
      risk: x.risk,
      reason: x.reason,
      defaultChecked: x.defaultChecked,
      selectable: x.selectable,
      protectedHit: x.protectedHit || null
    };
  });
  const plan = {
    schema: 'dsh-safe-cleanup/plan/1',
    planId,
    createdAt: new Date().toISOString(),
    home: caps.home,
    plugin: caps.pluginName,
    dryRun: true,
    confirmRequired: true,
    items,
    protectedCount: report.protectedItems.length,
    summary: report.summary
  };
  fs.writeFileSync(planPath(caps, planId), `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  return plan;
}

export function loadPlan(caps, planId) {
  const p = planPath(caps, planId);
  if (!p || !fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

export function listPlans(caps) {
  try {
    return fs.readdirSync(caps.plansDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  } catch { return []; }
}
