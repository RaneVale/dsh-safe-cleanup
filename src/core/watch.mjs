import fs from 'node:fs';

/**
 * Watch profile package.json / node_modules changes (and DSH plugin
 * install/uninstall events via invalidate()) so the plugin index refreshes
 * automatically. Note: every scan re-enumerates anyway, so a failed watcher
 * only means less UI freshness, never stale cleanup decisions.
 */
export function createWatcher(caps, onChange = () => {}) {
  const watchers = [];
  let dirty = true;
  let timer = null;
  let started = false;

  const fire = () => {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange({ type: 'index-dirty' });
    }, 40);
  };

  function start() {
    if (started || !caps.hasFsWatch) return false;
    started = true;
    const targets = [];
    for (const prof of caps.profiles) {
      const dir = caps.pathImpl.dirname(prof.pkgPath);
      targets.push({ path: dir, file: prof.pkgPath });
      targets.push({ path: caps.pathImpl.join(dir, 'node_modules') });
    }
    for (const t of targets) {
      try {
        if (!fs.existsSync(t.path)) continue;
        const w = fs.watch(t.path, { persistent: false }, (event, filename) => {
          if (t.file && filename && caps.pathImpl.basename(t.file) !== filename) return;
          fire();
        });
        w.on('error', () => {});
        watchers.push(w);
      } catch { /* capability absent: degrade to scan-time enumeration */ }
    }
    return watchers.length > 0;
  }

  function stop() {
    for (const w of watchers) { try { w.close(); } catch { /* noop */ } }
    watchers.length = 0;
    started = false;
    if (timer) { clearTimeout(timer); timer = null; }
  }

  /** Called on DSH plugin install/uninstall events. */
  function invalidate(reason = 'plugin-event') {
    fire();
    return { dirty: true, reason };
  }

  return { start, stop, invalidate, isDirty: () => dirty, clearDirty: () => { dirty = false; }, watcherCount: () => watchers.length };
}
