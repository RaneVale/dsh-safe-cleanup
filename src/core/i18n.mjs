import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_LOCALE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'locale');

export function flattenKeys(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flattenKeys(v, key, out);
    else out.push(key);
  }
  return out;
}

export function loadLocales(dir = DEFAULT_LOCALE_DIR) {
  const locales = {};
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const code = path.basename(name, '.json');
    locales[code] = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  }
  return { locales, dir };
}

/** Throws when the two locale packs do not expose exactly the same keys. */
export function assertKeyParity(locales) {
  const codes = Object.keys(locales);
  if (codes.length < 2) throw new Error('需要同时提供 zh 与 en 两份语言包');
  const base = flattenKeys(locales[codes[0]]).sort();
  for (const code of codes.slice(1)) {
    const keys = flattenKeys(locales[code]).sort();
    const missing = base.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !base.includes(k));
    if (missing.length || extra.length) {
      throw new Error(`语言包键名不一致（${code}）：缺少 ${missing.join(',')} / 多出 ${extra.join(',')}`);
    }
  }
  return base;
}

function get(obj, dotted) {
  let cur = obj;
  for (const seg of dotted.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[seg];
  }
  return cur;
}

export function createI18n(opts = {}) {
  const dir = opts.localeDir || DEFAULT_LOCALE_DIR;
  const { locales } = loadLocales(dir);
  assertKeyParity(locales);
  let locale = opts.locale || 'zh';
  if (!locales[locale]) locale = Object.keys(locales)[0];

  function t(key, vars = {}) {
    let out = get(locales[locale], key);
    if (typeof out !== 'string') out = get(locales.en || locales[Object.keys(locales)[0]], key);
    if (typeof out !== 'string') return key;
    return out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  }

  return {
    t,
    locale,
    locales,
    keys: flattenKeys(locales[locale]),
    setLocale(code) { if (locales[code]) locale = code; return locale; },
    meta() { return { title: t('meta.title'), description: t('meta.description') }; }
  };
}
