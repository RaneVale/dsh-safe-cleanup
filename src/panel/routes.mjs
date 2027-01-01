/**
 * Local HTTP endpoints behind the web client settings panel.
 *
 * Every route is exact, anonymous at the web-server layer, and gated by a
 * same-origin check plus a custom request header that a cross-site page
 * cannot set without a CORS preflight. Destructive calls still go through the
 * engine's two-phase protocol: scan creates a frozen plan, apply requires that
 * planId plus explicit confirmation, and every item is re-fingerprinted and
 * re-checked against the protected set at execution time.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { version: PKG_VERSION } = require('../../package.json');

export const API_PREFIX = '/dsh-safe-cleanup/api';

const MAX_BODY = 128 * 1024;

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function allowed(req, res) {
  if (req.headers['x-dsh-safe-cleanup'] !== '1') {
    sendJson(res, 403, { error: '缺少插件请求头' });
    return false;
  }
  const origin = req.headers.origin;
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host; } catch { originHost = ''; }
    if (!originHost || originHost !== req.headers.host) {
      sendJson(res, 403, { error: '已拒绝跨站请求' });
      return false;
    }
  }
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') {
    sendJson(res, 403, { error: '已拒绝跨站请求' });
    return false;
  }
  return true;
}

function methodNotAllowed(res, allow) {
  sendJson(res, 405, { error: `仅支持 ${allow} 请求` }, { allow });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        try { req.destroy(); } catch { /* noop */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(value && typeof value === 'object' && !Array.isArray(value) ? value : {});
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
    req.on('error', reject);
  });
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function publicBatches(engine) {
  return engine.batches().map((b) => ({
    batchId: b.batchId,
    createdAt: b.createdAt,
    count: b.count,
    totalBytes: b.totalBytes,
    restoredAt: b.restoredAt || null,
  }));
}

function snapshot({ engine, panel, version }) {
  return {
    version,
    scanned: Boolean(panel.getReport()),
    report: panel.getReport(),
    view: panel.getView(),
    locale: engine.i18n.locale,
    locales: engine.i18n.locales,
    batches: publicBatches(engine),
  };
}

function stringList(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > 2048) return null;
    out.push(item);
  }
  return out;
}

export function registerRoutes({ webServer, engine, panel, version = PKG_VERSION }) {
  const state = () => snapshot({ engine, panel, version });

  const routes = [
    {
      path: `${API_PREFIX}/state`,
      method: 'GET',
      handle: async () => ({ status: 200, body: state() }),
    },
    {
      path: `${API_PREFIX}/scan`,
      method: 'POST',
      handle: async () => {
        const result = panel.scan();
        return { status: 200, body: { ...state(), planId: result.planId } };
      },
    },
    {
      path: `${API_PREFIX}/apply`,
      method: 'POST',
      handle: async (req) => {
        const body = await readJson(req);
        const selectedIds = stringList(body.selectedIds);
        if (typeof body.planId !== 'string' || !body.planId) {
          return { status: 400, body: { error: '缺少 planId，请先扫描' } };
        }
        if (!selectedIds) {
          return { status: 400, body: { error: 'selectedIds 必须是字符串数组' } };
        }
        const result = panel.api.apply({
          planId: body.planId,
          confirm: true,
          selectedIds,
        });
        // Refresh the frozen plan after a successful move so the panel never
        // shows stale candidates; the result itself is returned separately.
        if (result?.okCount > 0) panel.scan();
        return { status: 200, body: { result, state: state() } };
      },
    },
    {
      path: `${API_PREFIX}/restore`,
      method: 'POST',
      handle: async (req) => {
        const body = await readJson(req);
        if (typeof body.batchId !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(body.batchId) || body.batchId.includes('..')) {
          return { status: 400, body: { error: '无效的批次号' } };
        }
        const result = panel.api.restore(body.batchId);
        return { status: 200, body: { result, state: state() } };
      },
    },
    {
      path: `${API_PREFIX}/batches`,
      method: 'GET',
      handle: async () => ({ status: 200, body: { batches: publicBatches(engine) } }),
    },
    {
      path: `${API_PREFIX}/purge`,
      method: 'POST',
      handle: async (req) => {
        const body = await readJson(req);
        if (body.confirm !== true || body.secondConfirm !== true) {
          return { status: 400, body: { error: '清空隔离区需要两次确认' } };
        }
        const result = panel.api.emptyTrash({ confirm: true, secondConfirm: true });
        return { status: 200, body: { result, state: state() } };
      },
    },
  ];

  const disposers = [];
  for (const route of routes) {
    const dispose = webServer.register({
      kind: 'exact',
      path: route.path,
      auth: 'anonymous',
      handler: async (req, res) => {
        try {
          if (!allowed(req, res)) return;
          if (String(req.method).toUpperCase() !== route.method) {
            methodNotAllowed(res, route.method);
            return;
          }
          const result = await route.handle(req);
          sendJson(res, result.status, result.body);
        } catch (error) {
          sendJson(res, 500, { error: errorMessage(error) });
        }
      },
    });
    if (typeof dispose === 'function') disposers.push(dispose);
  }
  return disposers;
}
