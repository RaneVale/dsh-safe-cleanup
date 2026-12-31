#!/usr/bin/env node
import { createEngine } from '../src/core/index.mjs';
import { formatSize } from '../src/core/report.mjs';

export function parseArgs(argv) {
  const out = { _: [], select: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2);
    if (['dry-run', 'apply', 'include-ledger', 'json', 'confirm', 'list-batches', 'purge', 'help'].includes(key)) {
      out[key.replace(/-/g, '_')] = true;
    } else {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) { out[key.replace(/-/g, '_')] = true; continue; }
      i += 1;
      if (key === 'select') out.select.push(v);
      else out[key.replace(/-/g, '_')] = v;
    }
  }
  return out;
}

export function run(argv, io = { log: console.log, err: console.error, exit: process.exit }) {
  const args = parseArgs(argv);
  let engine;
  try {
    engine = createEngine({ home: args.home, locale: args.locale });
  } catch (e) {
    io.err(String(e?.message || e));
    io.exit(1);
    return { ok: false };
  }
  const t = (k, v) => engine.i18n.t(k, v);

  if (args.help) { io.log(t('cli.usage')); return { ok: true }; }
  if (args.include_ledger) engine.setIncludeLedger(true);

  if (args.list_batches) {
    const b = engine.batches();
    if (args.json) io.log(JSON.stringify(b, null, 2));
    else io.log(b.length ? b.map((x) => `${x.batchId}  ${x.count} 项  ${formatSize(x.totalBytes)}`).join('\n') : t('messages.notFound'));
    return { ok: true, batches: b };
  }

  if (args.restore) {
    const r = engine.restore(args.restore);
    if (args.json) io.log(JSON.stringify(r, null, 2));
    else io.log(r.message || r.reason);
    return r;
  }

  if (args.purge) {
    const r = engine.emptyTrash({ confirm: args.confirm === true, source: 'cli-user' });
    if (args.json) io.log(JSON.stringify(r, null, 2));
    else io.log(r.ok ? (r.message || t('confirm.purgeTitle')) : r.reason);
    return r;
  }

  if (args.apply) {
    const r = engine.apply({ planId: args.plan_id, confirm: args.confirm === true,
      selectedIds: args.select.length ? args.select : undefined });
    if (args.json) io.log(JSON.stringify(r, null, 2));
    else {
      io.log(r.reason || r.message);
      if (r.batchId) io.log(`${t('actions.restoreBatch')}: ${r.batchId}`);
      for (const x of r.results || []) io.log(`  ${x.status}  ${x.path}  ${x.reason}`);
      if (r.freedBytes) io.log(t('messages.freed', { size: formatSize(r.freedBytes) }));
    }
    return r;
  }

  // default: dry-run scan, never deletes anything
  const { report, plan } = engine.scan();
  if (args.json) {
    io.log(JSON.stringify({ ...report, planId: plan.planId }, null, 2));
  } else {
    io.log(engine.renderText(report));
    io.log(t('messages.planCreated', { id: plan.planId }));
  }
  return { ok: true, planId: plan.planId, report };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('cli.mjs')) run(process.argv.slice(2));
