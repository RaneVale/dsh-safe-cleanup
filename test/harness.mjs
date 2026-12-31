import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createEngine } from '../src/core/index.mjs';
import { encodeRawFrame } from '../src/core/zstd.mjs';

/**
 * Builds a fully ISOLATED throwaway DSH_HOME (plus simulated system dirs).
 * Nothing here touches the real DSH/Rhino environment. cleanup() removes every
 * test install and verifies no residue is left behind.
 */
export function createHarness(opts = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-cleanup-test-'));
  const home = path.join(base, 'home');
  const outside = path.join(base, 'outside');
  const workspace = path.join(base, 'workspace');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.mkdirSync(workspace, { recursive: true });

  // Simulated system config files (never touch real /etc or NAS paths)
  const sysEtc = path.join(outside, 'etc', 'dsh-test.conf');
  const composeFile = path.join(outside, 'volume1', 'docker', 'deepseek-harness', 'compose.yaml');
  const staticRoots = [path.join(outside, 'etc'), path.join(outside, 'volume1'), workspace];

  const w = (rel, content) => {
    const p = path.resolve(home, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return p;
  };
  const outsideWrite = (abs, content) => {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };

  const profilePkg = (name = 'web') => path.join(home, 'profiles', name, 'package.json');
  const ensureProfile = (name = 'web') => {
    const p = profilePkg(name);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify({ name, dependencies: {}, devDependencies: {} }, null, 2));
    }
    return p;
  };

  const installPlugin = (name, o = {}) => {
    const pkgPath = ensureProfile(o.profile || 'web');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.dependencies[name] = o.spec || '1.0.0';
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    const dir = path.join(home, 'plugins', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
    fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), `patch:\n  target: settings.sidebar\n  insert:\n    - name: ${name}\n`);
    const dataDir = path.join(home, 'plugin-data', name);
    fs.mkdirSync(path.join(dataDir, 'cache'), { recursive: true });
    w(`plugin-data/${name}/state.json`, JSON.stringify({ plugin: name, active: true }));
    w(`plugin-data/${name}/cache/derived.bin`, `cache-of-${name}`);
    w(`plugin-cache/${name}-1.0.0.tgz`, `package-${name}`);
    return { dir, dataDir, tgz: path.join(home, 'plugin-cache', `${name}-1.0.0.tgz`) };
  };

  const uninstallPlugin = (name, o = {}) => {
    const pkgPath = ensureProfile(o.profile || 'web');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    delete pkg.dependencies[name];
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    fs.rmSync(path.join(home, 'plugins', name), { recursive: true, force: true });
    fs.rmSync(path.join(home, 'plugin-cache', `${name}-1.0.0.tgz`), { force: true });
  };

  /** Append one zstd frame per call -> simulated append-only multi-frame log. */
  const appendSession = (filename, events) => {
    const p = path.join(home, 'sessions', filename);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const text = events.map((e) => `${JSON.stringify(e)}\n`).join('');
    fs.appendFileSync(p, encodeRawFrame(text));
    return p;
  };

  const engine = (extra = {}) => createEngine({
    home,
    isWindows: extra.isWindows ?? false,
    extraStaticRoots: staticRoots,
    workspaceRoots: [workspace],
    ...extra
  });

  const bytes = (p) => fs.readFileSync(p);
  const assertUnchanged = (p, expected) => assert.deepEqual(bytes(p), Buffer.from(expected));

  const cleanup = () => {
    fs.rmSync(base, { recursive: true, force: true });
    assert.equal(fs.existsSync(base), false, '测试环境必须彻底清理，不得留下残留');
    return { uninstalled: true };
  };

  // "install the cleanup plugin first" marker, so test 2 can add plugins AFTER.
  const installCleanupPlugin = () => {
    w('plugins/dsh-safe-cleanup/package.json', JSON.stringify({ name: 'dsh-safe-cleanup' }));
    ensureProfile('web');
  };

  return {
    base, home, outside, workspace, sysEtc, composeFile, staticRoots,
    w, outsideWrite, ensureProfile, profilePkg,
    installPlugin, uninstallPlugin, appendSession, engine,
    bytes, assertUnchanged, cleanup, installCleanupPlugin,
    path: (...parts) => path.join(home, ...parts)
  };
}

/** Select ids by predicate and run the two-stage apply. */
export function applySelection(e, report, predicate = (x) => x.defaultChecked) {
  const selectedIds = report.items.filter(predicate).map((x) => x.id);
  return e.apply({ planId: report.planId, confirm: true, selectedIds });
}
