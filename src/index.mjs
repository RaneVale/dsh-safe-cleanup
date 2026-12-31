import { createEngine } from './core/index.mjs';
import { createPanel, panelRegistration } from './panel/index.mjs';

export const name = 'dsh-safe-cleanup';

let engine = null;
let panel = null;
let watcher = null;

/** DSH / Cordis lifecycle entry. */
export function activate(ctx = {}) {
  engine = createEngine({ home: ctx.home || ctx.dshHome, locale: ctx.locale || 'zh' });
  panel = createPanel(engine);
  watcher = engine.startWatch(() => engine.invalidate('fs-change'));
  const onPluginEvent = () => engine.invalidate('plugin-event');
  if (ctx.on) {
    ctx.on('plugin:installed', onPluginEvent);
    ctx.on('plugin:uninstalled', onPluginEvent);
  }
  return { name, registration: panel.registration, panel, engine };
}

export function deactivate() {
  if (watcher) watcher.stop();
  watcher = null; panel = null; engine = null;
  return { name, uninstalled: true };
}

export { panelRegistration };
export default { name, activate, deactivate };
