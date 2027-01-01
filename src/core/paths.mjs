import fs from 'node:fs';
import npath from 'node:path';

/**
 * All path logic is bound to a path implementation so the very same core can
 * be exercised with Windows semantics on Linux (cross-platform test path).
 */
export function makePaths(caps) {
  const P = caps?.pathImpl || npath;
  const isWin = Boolean(caps?.isWindows);

  function normalize(p) {
    const abs = P.resolve(String(p));
    try { return fs.realpathSync.native ? fs.realpathSync.native(abs) : abs; }
    catch { return abs; }
  }

  function canonical(p) {
    let s = P.resolve(String(p));
    if (isWin) s = s.replace(/\//g, '\\');
    return s.replace(/[\\/]+$/, '') || P.parse(s).root || s;
  }

  /** true when child is parent itself or lives under parent (segment-aware). */
  function isUnder(child, parent) {
    const c = canonical(child);
    const p = canonical(parent);
    if (c === p) return true;
    const rel = P.relative(p, c);
    if (!rel || rel === '') return true;
    if (rel.split(/[\\/]/)[0] === '..') return false;
    if (P.isAbsolute(rel)) return false;
    return true;
  }

  /** bidirectional parent/child prefix overlap check. */
  function overlaps(a, b) {
    return isUnder(a, b) || isUnder(b, a);
  }

  function lstatSafe(p) {
    try { return fs.lstatSync(p); } catch { return null; }
  }

  function isSymlinkOrJunction(p) {
    const st = lstatSafe(p);
    if (!st) return false;
    return st.isSymbolicLink() || (typeof st.isJunction === 'function' && st.isJunction());
  }

  function hasTraversal(p) {
    const s = String(p);
    return /(\.\.[\\/])|([\\/]\.\.)|(^\.\.[\\/])|([\\/]\.\.$)/.test(s);
  }

  function isDriveOrSystemRoot(p, extraRoots = []) {
    const c = canonical(p);
    const root = isWin ? npath.win32.parse(c).root : P.parse(c).root;
    if (c === root.toLowerCase?.() || c === root) return true;
    if (isWin && /^[A-Za-z]:\\?$/.test(c)) return true;
    if (!isWin && c === '/') return true;
    return extraRoots.some((r) => c === canonical(r));
  }

  /**
   * Hard guard for any deletion target. Returns {ok, reason}.
   * Rejects: symlinks/junctions, traversal, drive/root, workspace files,
   * paths outside DSH_HOME, static roots, and DSH core config roots.
   */
  function assertCandidateSafe(target, ctx = {}) {
    const abs = P.resolve(String(target));
    if (hasTraversal(String(target))) return { ok: false, reason: '路径穿越' };
    if (isSymlinkOrJunction(abs)) return { ok: false, reason: '符号链接或联接' };
    // realpath normalization: any ancestor symlink/junction (including one
    // pointing outside DSH_HOME) must be rejected, not just the leaf.
    let real = abs;
    try { real = fs.realpathSync.native ? fs.realpathSync.native(abs) : abs; } catch { /* keep abs */ }
    const a = canonical(abs);
    const r = canonical(real);
    const differs = isWin ? r.toLowerCase() !== a.toLowerCase() : r !== a;
    if (differs) return { ok: false, reason: '符号链接或联接' };
    if (isDriveOrSystemRoot(abs, caps?.staticRoots || [])) return { ok: false, reason: '盘符根或系统根' };

    const home = caps?.home;
    if (home && !isUnder(abs, home)) return { ok: false, reason: '位于 DSH_HOME 之外' };
    if (home && canonical(abs) === canonical(home)) return { ok: false, reason: 'DSH_HOME 根本身' };

    for (const r of caps?.coreRoots || []) {
      if (isUnder(abs, r)) return { ok: false, reason: 'DSH 核心配置/运行时' };
    }
    for (const r of caps?.workspaceRoots || []) {
      if (isUnder(abs, r)) return { ok: false, reason: '工作区项目文件' };
    }
    for (const r of caps?.staticRoots || []) {
      if (isUnder(abs, r)) return { ok: false, reason: '静态保护目录' };
    }
    for (const name of caps?.credentialNames || []) {
      if (P.basename(abs).toLowerCase() === name.toLowerCase()) return { ok: false, reason: '凭据或密钥' };
    }
    if (caps?.trashRoot && isUnder(abs, caps.trashRoot)) return { ok: false, reason: '隔离区自身' };
    if (ctx.derivableRoots && ctx.derivableRoots.length) {
      const allowed = ctx.derivableRoots.some((r) => isUnder(abs, r.abs ?? r));
      if (!allowed) return { ok: false, reason: '不在可再生派生数据根内' };
    }
    return { ok: true, reason: '' };
  }

  /** relative path from home, used to preserve layout inside the quarantine. */
  function relativeToHome(p) {
    return P.relative(caps.home, P.resolve(String(p)));
  }

  return { normalize, canonical, isUnder, overlaps, lstatSafe, isSymlinkOrJunction,
    hasTraversal, isDriveOrSystemRoot, assertCandidateSafe, relativeToHome, P };
}

const def = makePaths(null);
export const normalize = def.normalize;
export const canonical = def.canonical;
export const isUnder = def.isUnder;
export const overlaps = def.overlaps;
export const assertCandidateSafe = def.assertCandidateSafe;
