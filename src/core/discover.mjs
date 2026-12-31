import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN_NAME } from './env.mjs';

/** Normalize a package name for directory matching (kebab/scope tolerant). */
export function normalizeName(name) {
  return String(name || '').trim().toLowerCase().replace(/^@[^/]+\//, '').replace(/[^a-z0-9._-]/g, '-');
}

export function classifySpec(name, spec, profileDir, P) {
  const s = String(spec || '').trim();
  if (s.startsWith('file:')) {
    const rel = s.slice(5);
    return { name, spec: s, kind: 'file', resolved: P.resolve(profileDir, rel), profileDir };
  }
  if (s.startsWith('github:') || s.startsWith('git+') || s.startsWith('gitlab:') || s.startsWith('bitbucket:')) {
    return { name, spec: s, kind: 'github', profileDir };
  }
  if (/^https?:\/\//.test(s) || s.endsWith('.tgz') || s.endsWith('.tar.gz') || s.endsWith('.tar')) {
    return { name, spec: s, kind: s.startsWith('http') ? 'url' : 'tarball', profileDir };
  }
  return { name, spec: s, kind: 'npm', profileDir };
}

/** Minimal YAML reader: enough to obtain insert[].name and data locations. */
export function parsePatchYml(text) {
  const out = { names: [], inserts: [], data: [] };
  // A real Cordis patch is a top-level array of operations (`- insert: ...`)
  // whose entries may carry `name` on a continuation line instead of as the
  // list marker. Track the indent of the active `insert:` block so both the
  // `- name: x` and the `name: x` forms count as insert names. This keeps
  // insert[].name === package.json.name true for real DSH bundle patches.
  let insertIndent = -1;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '');
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^\s*/)[0].length;
    if (/^\s*(?:-\s*)?insert\s*:/.test(line)) { insertIndent = indent; continue; }
    if (insertIndent >= 0 && indent <= insertIndent && !/^\s*-/.test(line)) insertIndent = -1;
    let m = line.match(/^\s*-\s*name\s*:\s*["']?([^"'\s]+)["']?\s*$/);
    if (m) { out.inserts.push(m[1]); out.names.push(m[1]); continue; }
    m = line.match(/^\s*name\s*:\s*["']?([^"'\s]+)["']?\s*$/);
    if (m) { out.names.push(m[1]); if (insertIndent >= 0) out.inserts.push(m[1]); continue; }
    m = line.match(/^\s*(?:data|dataLocation|data_location)\s*:\s*["']?([^"'\s]+)["']?\s*$/);
    if (m) out.data.push(m[1]);
  }
  return out;
}

export function readJsonSafe(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.isSymbolicLink())
      .map((e) => ({ name: e.name, abs: path.join(dir, e.name) }));
  } catch { return []; }
}

/**
 * Re-enumerate every plugin source at scan time. No cached result, no
 * hardcoded plugin list. Handles plugins/profiles/data dirs created AFTER
 * this plugin was installed.
 */
export function discover(caps) {
  const P = caps.pathImpl;
  const installed = new Map();
  const declaredDeps = [];
  const referencedPaths = new Set();
  const referencedTgz = new Set();
  const manifests = [];
  const pluginCacheDirs = [];

  const register = (name, source, extra = {}) => {
    const key = normalizeName(name);
    if (!key || key === PLUGIN_NAME) return;
    if (!installed.has(key)) installed.set(key, { name: key, rawName: name, sources: [], ...extra });
    const rec = installed.get(key);
    if (!rec.sources.includes(source)) rec.sources.push(source);
    if (extra.dataPath && !rec.dataPath) rec.dataPath = extra.dataPath;
  };

  // (1) profiles/*/package.json dependencies / devDependencies
  for (const prof of caps.profiles) {
    const pkg = readJsonSafe(prof.pkgPath);
    if (!pkg) continue;
    for (const field of ['dependencies', 'devDependencies']) {
      for (const [name, spec] of Object.entries(pkg[field] || {})) {
        const d = classifySpec(name, spec, prof.dir, P);
        d.profile = prof.name;
        d.field = field;
        declaredDeps.push(d);
        register(name, `package.json:${prof.name}`, { spec });
        if (d.kind === 'file' && d.resolved) {
          referencedPaths.add(d.resolved);
          if (/\.tgz$|\.tar\.gz$/.test(d.resolved)) referencedTgz.add(d.resolved);
        }
        if (d.kind === 'tarball' || (d.kind === 'url' && /\.tgz|\.tar\.gz/.test(d.spec))) {
          referencedPaths.add(d.spec);
        }
      }
    }
  }

  // (2) profiles/*/node_modules/ and plugins/ real directories
  for (const prof of caps.profiles) {
    const nm = P.join(prof.dir, 'node_modules');
    for (const e of listDirs(nm)) {
      if (e.name.startsWith('@')) {
        for (const sub of listDirs(e.abs)) register(`${e.name}/${sub.name}`, `node_modules:${prof.name}`);
      } else register(e.name, `node_modules:${prof.name}`);
    }
  }
  const pluginsDir = P.join(caps.home, 'plugins');
  for (const e of listDirs(pluginsDir)) {
    register(e.name, 'plugins/');
    const pkg = readJsonSafe(P.join(e.abs, 'package.json'));
    if (pkg?.name) register(pkg.name, `plugins/${e.name}/package.json`);
  }

  // (3) cordis.patch.yml / dsh.bundle manifests
  const manifestFiles = [];
  for (const e of listDirs(pluginsDir)) {
    for (const f of ['cordis.patch.yml', 'cordis.patch.yaml', 'dsh.bundle']) {
      const p = P.join(e.abs, f);
      if (fs.existsSync(p)) manifestFiles.push(p);
    }
  }
  for (const p of [P.join(caps.home, 'cordis.patch.yml'), P.join(caps.home, 'dsh.bundle')]) {
    if (fs.existsSync(p)) manifestFiles.push(p);
  }
  for (const p of manifestFiles) {
    let names = [];
    let dataLocations = [];
    if (/ya?ml$/i.test(p)) {
      const parsed = parsePatchYml(fs.readFileSync(p, 'utf8'));
      names = parsed.names;
      dataLocations = parsed.data;
    } else {
      const b = readJsonSafe(p);
      if (b?.name) names = [b.name];
      if (b?.data) dataLocations = [b.data];
    }
    for (const n of names) {
      if (n === PLUGIN_NAME) continue;
      register(n, `manifest:${P.basename(p)}`);
      manifests.push({ name: normalizeName(n), path: p, dataLocations });
    }
  }

  // (4) plugin-data/ vs installed set => active data / uninstall residue
  const activeData = [];
  const uninstalled = [];
  const pluginDataDir = P.join(caps.home, 'plugin-data');
  for (const e of listDirs(pluginDataDir)) {
    if (normalizeName(e.name) === PLUGIN_NAME) continue; // our own state
    const rec = installed.get(normalizeName(e.name));
    if (rec) {
      rec.dataPath = e.abs;
      activeData.push({ name: rec.name, dir: e.abs, plugin: rec.name });
      referencedPaths.add(e.abs);
      // dynamically discovered plugin-owned renewable caches
      for (const sub of ['cache', 'tmp', 'logs', 'spill', 'snapshots', '__pycache__']) {
        const c = P.join(e.abs, sub);
        if (fs.existsSync(c)) pluginCacheDirs.push({ plugin: rec.name, abs: c, category: 'pluginCache' });
      }
    } else {
      uninstalled.push({ name: normalizeName(e.name), dir: e.abs });
    }
  }

  // plugin-cache .tgz referenced by an installed plugin stays locked
  const cacheDir = P.join(caps.home, 'plugin-cache');
  try {
    for (const e of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!e.isFile()) continue;
      const abs = P.join(cacheDir, e.name);
      const base = e.name.replace(/\.tgz$|\.tar\.gz$/, '');
      for (const key of installed.keys()) {
        if (base === key || base.startsWith(`${key}-`) || base.startsWith(`${key}@`)) {
          referencedTgz.add(abs);
          referencedPaths.add(abs);
          break;
        }
      }
    }
  } catch { /* no cache dir */ }

  // installed plugin directories are locked (never treated as old packages)
  for (const [key, rec] of installed) {
    if (rec.dataPath) referencedPaths.add(rec.dataPath);
    for (const p of [P.join(pluginsDir, key), P.join(pluginsDir, rec.rawName)]) {
      if (fs.existsSync(p)) referencedPaths.add(p);
    }
  }

  const plugins = [...installed.values()];
  return {
    plugins,
    installedNames: new Set(installed.keys()),
    declaredDeps,
    referencedPaths,
    referencedTgz,
    manifests,
    activeData,
    uninstalled,
    pluginCacheDirs,
    counts: {
      plugins: plugins.length,
      activeData: activeData.length,
      uninstalled: uninstalled.length
    }
  };
}
