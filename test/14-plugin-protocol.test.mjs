import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import vm from 'node:vm';
import { createHarness } from './harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Acceptance 14: the package must satisfy the real Cordis plugin contract of
// DSH 0.4.0-rc.2 (callable apply(ctx, config)) and expose its UI through the
// official web-client module system instead of the unsupported dsh.panel keys.

function mockResponse() {
  const res = {
    status: 0, headers: null, body: null, writableEnded: false,
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body) { this.body = body === undefined ? '' : String(body); this.writableEnded = true; },
  };
  return res;
}

async function invoke(handler, { method = 'GET', body } = {}) {
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')];
  const req = Readable.from(payload);
  req.method = method;
  req.headers = { 'x-dsh-safe-cleanup': '1', host: '127.0.0.1:3080' };
  const res = mockResponse();
  await handler(req, res);
  let json = null;
  try { json = JSON.parse(res.body); } catch { json = null; }
  return { status: res.status, json, raw: res.body };
}

function activate(h) {
  return import('../src/index.mjs').then((mod) => {
    const handlers = new Map();
    const disposers = [];
    const webServer = {
      register(route) {
        handlers.set(route.path, route);
        return () => handlers.delete(route.path);
      },
    };
    const ctx = {
      on() {},
      effect(fn) { disposers.push(fn()); },
      inject(names, cb) {
        assert.ok(names.includes('webServer'));
        cb({ webServer, effect(fn) { disposers.push(fn()); } });
      },
    };
    mod.apply(ctx, { home: h.home, locale: 'zh' });
    return { mod, handlers, dispose: () => disposers.splice(0).forEach((fn) => { if (typeof fn === 'function') fn(); }) };
  });
}

test('14 宿主入口符合 Cordis 协议：导出 apply(ctx, config) 而非 activate/deactivate', async () => {
  const mod = await import('../src/index.mjs');
  assert.equal(mod.name, 'dsh-safe-cleanup');
  assert.equal(typeof mod.apply, 'function', 'registry.plugin 需要可调用的 apply');
  assert.equal(mod.activate, undefined, '非标准 lifecycle 已移除');
  assert.equal(mod.deactivate, undefined);
  assert.equal(mod.default, undefined);

  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dsh?.bundle?.patch, '保留 dsh.bundle.patch');
  assert.equal(pkg.dsh?.panel, undefined, '不存在的 dsh.panel 字段已移除');
  assert.equal(pkg.dsh?.entry, undefined, '不存在的 dsh.entry 字段已移除');
  assert.equal(pkg.dsh?.displayNameKey, undefined);
  assert.deepEqual(pkg.dsh?.client, { platform: 'web', inject: ['@deepseek-ai/dsh-client-ui-settings'] });
  assert.equal(pkg.exports['./client'], './client/client.js');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.ok(pkg.files.includes('client'));
  assert.ok(pkg.files.includes('locale'));
});

test('14 浏览器半侧通过官方模块系统注册 settings.section', () => {
  const source = read('client/client.js');
  let registered = null;
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { registered = def; } } },
    document: { baseURI: 'http://127.0.0.1:3080/' },
    console, URL, Date, Math, JSON, Number, String, Array, Object, Error, Set,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'client/client.js' });
  assert.ok(registered, '必须调用 window.__ModuleLoader__.load');
  assert.equal(registered.id, 'dsh-safe-cleanup');

  const react = {
    createElement: () => ({}), useState: (v) => [v, () => {}], useEffect: () => {},
    useCallback: (fn) => fn, Fragment: Symbol('Fragment'),
  };
  const exported = registered.factory((id) => {
    if (id === 'react') return react;
    throw new Error(`unexpected require(${id})`);
  });
  assert.equal(exported.name, 'dsh-safe-cleanup');
  assert.ok(exported.inject.includes('slots'));
  const slots = [];
  exported.apply({
    slots: {
      inject(_name, fn) { fn(); },
      register(meta, component) { slots.push({ meta, component }); return () => {}; },
    },
  });
  assert.ok(slots.some((s) => s.meta.name === 'settings.section' && s.meta.id === 'dsh-safe-cleanup'));
  assert.ok(slots.some((s) => s.meta.name === 'settings.section.icon' && s.meta.id === 'dsh-safe-cleanup'));
});

test('14 宿主 API：同源头校验、扫描、清理、恢复闭环', async () => {
  const h = createHarness();
  let activated = null;
  try {
    h.ensureProfile('web');
    const target = h.w('cache/images/a.png', 'PAYLOAD');
    activated = await activate(h);

    const paths = [...activated.handlers.keys()];
    for (const suffix of ['state', 'scan', 'apply', 'restore', 'batches', 'purge']) {
      assert.ok(paths.includes(`/dsh-safe-cleanup/api/${suffix}`), `缺少路由 ${suffix}`);
    }
    for (const [p, route] of activated.handlers) {
      assert.equal(route.kind, 'exact');
      assert.equal(route.auth, 'anonymous');
      assert.match(p, /^\/dsh-safe-cleanup\/api\//);
    }

    const state = activated.handlers.get('/dsh-safe-cleanup/api/state');
    const scan = activated.handlers.get('/dsh-safe-cleanup/api/scan');
    const applyRoute = activated.handlers.get('/dsh-safe-cleanup/api/apply');
    const restore = activated.handlers.get('/dsh-safe-cleanup/api/restore');

    // 缺少自定义请求头 -> 403，跨站页面无法触发
    {
      const req = Readable.from([]);
      req.method = 'POST'; req.headers = { host: '127.0.0.1:3080', origin: 'https://evil.example' };
      const res = mockResponse();
      await scan.handler(req, res);
      assert.equal(res.status, 403);
    }
    // 错误方法 -> 405
    assert.equal((await invoke(state.handler, { method: 'POST', body: {} })).status, 405);

    const scanned = await invoke(scan.handler, { method: 'POST', body: {} });
    assert.equal(scanned.status, 200);
    const report = scanned.json.report;
    assert.ok(report && report.planId, '扫描返回 planId');
    const item = report.items.find((x) => x.path === target);
    assert.ok(item, '缓存文件应成为候选');
    assert.ok(Array.isArray(scanned.json.view.selections));

    // 缺 planId 或 confirm 不满足 -> 400，且不删除
    assert.equal((await invoke(applyRoute.handler, { method: 'POST', body: { selectedIds: [item.id] } })).status, 400);
    const applied = await invoke(applyRoute.handler, { method: 'POST', body: { planId: report.planId, selectedIds: [item.id] } });
    assert.equal(applied.status, 200);
    assert.equal(applied.json.result.okCount, 1);
    assert.equal(fs.existsSync(target), false, '已移入隔离区');
    assert.ok(applied.json.result.batchId);

    const restored = await invoke(restore.handler, { method: 'POST', body: { batchId: applied.json.result.batchId } });
    assert.equal(restored.status, 200);
    assert.equal(restored.json.result.ok, true);
    assert.equal(fs.readFileSync(target, 'utf8'), 'PAYLOAD');

    // 清理接口拒绝非法批次号
    assert.equal((await invoke(restore.handler, { method: 'POST', body: { batchId: '../../x' } })).status, 400);
  } finally {
    if (activated) activated.dispose();
    h.cleanup();
  }
});

test('14 ctx.effect 清理会注销路由与 watcher', async () => {
  const h = createHarness();
  try {
    h.ensureProfile('web');
    const mod = await import('../src/index.mjs');
    const handlers = new Map();
    const cleanups = [];
    const ctx = {
      on() {},
      effect(fn) { cleanups.push(fn()); },
      inject(_names, cb) {
        cb({
          webServer: { register(route) { handlers.set(route.path, route); return () => handlers.delete(route.path); } },
          effect(fn) { cleanups.push(fn()); },
        });
      },
    };
    mod.apply(ctx, { home: h.home });
    assert.ok(handlers.size >= 6);
    for (const fn of cleanups) if (typeof fn === 'function') fn();
    assert.equal(handlers.size, 0, '卸载后路由必须释放');
  } finally { h.cleanup(); }
});
