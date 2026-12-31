import fs from 'node:fs';
import npath from 'node:path';
import zlib from 'node:zlib';

export const PLUGIN_NAME = 'dsh-safe-cleanup';

/**
 * DSH_HOME directory layout. These are DSH system layout conventions, NOT a
 * plugin whitelist: no plugin name, package name, path table of plugins or
 * "supported plugins" list is hardcoded here. Plugin identities are always
 * resolved at runtime by discover.mjs.
 *
 * `derivableRoots` is the ONLY place candidates may be enumerated from. This
 * is the structural guarantee that system/config files outside DSH_HOME can
 * never become cleanup candidates.
 */
export const LAYOUT = {
  derivableRoots: [
    { id: 'cache', rel: 'cache', renewable: true },
    { id: 'render-cache', rel: 'cache/render', renewable: true },
    { id: 'image-cache', rel: 'cache/images', renewable: true },
    { id: 'snapshots', rel: 'cache/snapshots', renewable: true },
    { id: 'updates', rel: 'cache/updates', renewable: true },
    { id: 'profiles-cache', rel: 'cache/profiles', renewable: true },
    { id: 'logs', rel: 'logs', renewable: true },
    { id: 'plugin-cache', rel: 'plugin-cache', renewable: true },
    { id: 'attachments', rel: 'attachments/v1/objects', renewable: true },
    { id: 'projcache', rel: 'projcache', renewable: true },
    { id: 'cost-meter', rel: 'cost-meter', renewable: true },
    { id: 'spill', rel: 'spill', renewable: true },
    { id: 'drafts', rel: 'drafts', renewable: true },
    { id: 'scratch', rel: 'scratch', renewable: true },
    { id: 'tmp', rel: 'tmp', renewable: true }
  ],
  // DSH core config roots: never cleaned, always protected.
  coreRoots: ['profiles', 'runtimes', 'skills', 'plugins', 'config'],
  credentialNames: ['.credentials.yaml', '.env', '.cookie', 'cookies.sqlite', 'credentials.json'],
  sessionRoots: ['sessions', 'conversations', 'history']
};

/**
 * Resolve DSH_HOME: explicit --home > $DSH_HOME > runtime detection.
 * No absolute path, username or drive letter is hardcoded.
 */
export function resolveHome(opts = {}) {
  const candidates = [];
  if (opts.home) candidates.push(String(opts.home));
  if (process.env.DSH_HOME) candidates.push(process.env.DSH_HOME);

  let fromProbe = null;
  if (opts.probeFrom) {
    let cur = npath.resolve(String(opts.probeFrom));
    for (let i = 0; i < 8; i += 1) {
      if (fs.existsSync(npath.join(cur, 'profiles')) || fs.existsSync(npath.join(cur, 'dsh.bundle'))) {
        fromProbe = cur;
        break;
      }
      const parent = npath.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  if (fromProbe) candidates.push(fromProbe);

  for (const c of candidates) {
    const abs = npath.resolve(c);
    if (!fs.existsSync(abs)) continue;
    let real = abs;
    try { real = fs.realpathSync(abs); } catch { /* keep abs */ }
    return { abs, real };
  }
  if (candidates.length) {
    const abs = npath.resolve(candidates[0]);
    return { abs, real: abs };
  }
  return null;
}

function listProfiles(home, pathImpl) {
  const dir = pathImpl.join(home, 'profiles');
  const out = [];
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    const pkgPath = pathImpl.join(dir, e.name, 'package.json');
    out.push({ name: e.name, dir: pathImpl.join(dir, e.name), pkgPath });
  }
  return out;
}

/** Static protection roots outside DSH_HOME (OS / NAS / Docker level). */
function staticRoots(caps) {
  if (caps.isWindows) {
    return ['C:\\Windows', 'C:\\Program Files', 'C:\\ProgramData', 'C:\\Users\\Default',
      'C:\\etc', 'C:\\usr', 'C:\\bin', 'C:\\sbin', 'C:\\var', 'C:\\lib', 'C:\\boot'];
  }
  return ['/etc', '/usr', '/bin', '/sbin', '/var', '/lib', '/lib64', '/proc', '/sys',
    '/boot', '/dev', '/run', '/opt', '/volume1/docker', '/volume1/docker/deepseek-harness'];
}

/**
 * Capability probe. This object is the ONLY difference between desktop and
 * Docker: src/core/* consumes it and never branches on process.platform.
 */
export function probe(opts = {}) {
  const resolved = resolveHome(opts);
  if (!resolved) {
    throw new Error('DSH_HOME 未解析成功：请用 --home 指定或设置 $DSH_HOME 环境变量');
  }
  const pathImpl = opts.pathImpl || npath;
  const isWindows = opts.isWindows !== undefined ? Boolean(opts.isWindows) : process.platform === 'win32';
  const home = opts.normalizeHome === false ? resolved.abs : resolved.real;
  const profiles = listProfiles(home, pathImpl);
  const stateRoot = pathImpl.join(home, 'plugin-data', PLUGIN_NAME);
  const trashRoot = pathImpl.join(home, 'trash', PLUGIN_NAME);

  const caps = {
    pluginName: PLUGIN_NAME,
    home,
    homeRaw: resolved.abs,
    platform: isWindows ? 'win32' : (process.platform === 'darwin' ? 'darwin' : 'linux'),
    isWindows,
    sep: isWindows ? '\\' : '/',
    pathImpl,
    hasNativeZstd: typeof zlib.zstdDecompressSync === 'function',
    hasFsWatch: typeof fs.watch === 'function',
    nodeMajor: Number(process.versions.node.split('.')[0]),
    profiles,
    profileNames: profiles.map((p) => p.name),
    stateRoot,
    plansDir: pathImpl.join(stateRoot, 'plans'),
    settingsPath: pathImpl.join(stateRoot, 'settings.json'),
    trashRoot,
    derivableRoots: LAYOUT.derivableRoots.map((r) => ({
      ...r,
      abs: pathImpl.join(home, ...r.rel.split('/'))
    })),
    coreRoots: LAYOUT.coreRoots.map((r) => pathImpl.join(home, r)),
    sessionRoots: LAYOUT.sessionRoots.map((r) => pathImpl.join(home, r)),
    credentialNames: LAYOUT.credentialNames,
    staticRoots: [...staticRoots({ isWindows }), ...(Array.isArray(opts.extraStaticRoots) ? opts.extraStaticRoots.map((p) => pathImpl.resolve(p)) : [])],
    workspaceRoots: Array.isArray(opts.workspaceRoots) ? opts.workspaceRoots.map((p) => pathImpl.resolve(p)) : [],
    localeDir: opts.localeDir || null
  };
  return caps;
}

export function ensureStateDirs(caps) {
  fs.mkdirSync(caps.stateRoot, { recursive: true });
  fs.mkdirSync(caps.plansDir, { recursive: true });
  fs.mkdirSync(caps.trashRoot, { recursive: true });
}
