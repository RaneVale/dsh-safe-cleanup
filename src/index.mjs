/**
 * DSH / Cordis host entry.
 *
 * DSH loads plugins through Cordis: the module must export `name` and a
 * callable `apply(ctx, config)` (a default export without `apply` is rejected
 * by registry.plugin with "invalid plugin, expect function or object with an
 * apply method"). All resources are tied to ctx / ctx.effect so unloading or
 * hot-reloading the plugin releases them cleanly.
 *
 * The browser half lives in client/client.js and is delivered by the official
 * dsh.client module system; host endpoints live under /dsh-safe-cleanup/api.
 */
import os from 'node:os';
import path from 'node:path';
import { createEngine } from './core/index.mjs';
import { createPanel } from './panel/index.mjs';
import { registerRoutes } from './panel/routes.mjs';

export const name = 'dsh-safe-cleanup';

/**
 * DSH plugins are not given a home directory on ctx. Resolve it the same way
 * official plugins do: explicit config / ctx value, then $DSH_HOME, then the
 * conventional ~/.dsh location used by the container and desktop bundles.
 */
function resolvePluginHome(ctx, config) {
  return config?.home || ctx?.home || ctx?.dshHome || process.env.DSH_HOME
    || path.join(os.homedir(), '.dsh');
}

export function apply(ctx = {}, config = {}) {
  const engine = createEngine({
    home: resolvePluginHome(ctx, config),
    locale: config?.locale || 'zh',
  });
  const panel = createPanel(engine);
  const watcher = engine.startWatch(() => engine.invalidate('fs-change'));
  const onPluginEvent = () => engine.invalidate('plugin-event');

  if (typeof ctx.on === 'function') {
    ctx.on('plugin:installed', onPluginEvent);
    ctx.on('plugin:uninstalled', onPluginEvent);
  }

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try { watcher?.stop?.(); } catch { /* already stopped */ }
    try { engine.stopWatch?.(); } catch { /* already stopped */ }
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => dispose, 'dsh-safe-cleanup.cleanup');
  }

  // webServer is optional: cli / acp / headless profiles activate without it.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (wctx) => {
      const disposers = registerRoutes({
        webServer: wctx.webServer,
        engine,
        panel,
      });
      const release = () => {
        for (const d of disposers) {
          try { d?.(); } catch { /* already released */ }
        }
      };
      if (typeof wctx.effect === 'function') {
        wctx.effect(() => release, 'dsh-safe-cleanup.routes');
      }
    });
  } else if (typeof ctx.webServer?.register === 'function') {
    registerRoutes({ webServer: ctx.webServer, engine, panel });
  }
}
