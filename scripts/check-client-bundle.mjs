// Smoke test for the browser-side bundle without a browser: it must register
// itself with window.__ModuleLoader__ under the package name, and its factory
// must return the cordis plugin shape the DSH web client expects.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const source = await readFile(path.join(root, 'client', 'client.js'), 'utf8')

let registered = null
const sandbox = {
  window: { __ModuleLoader__: { load(def) { registered = def } } },
  document: { baseURI: 'http://127.0.0.1:3080/' },
  console,
  URL,
  Date,
  Math,
  JSON,
  Number,
  String,
  Array,
  Object,
  Error,
  Set,
}
sandbox.globalThis = sandbox
vm.runInNewContext(source, sandbox, { filename: 'client/client.js' })

if (!registered) throw new Error('bundle did not call window.__ModuleLoader__.load')
if (registered.id !== pkg.name) throw new Error(`bundle id ${registered.id} does not match package name ${pkg.name}`)
if (typeof registered.factory !== 'function') throw new Error('bundle factory is not a function')

const react = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (value) => [value, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useRef: (value) => ({ current: value }),
  Fragment: Symbol('Fragment'),
}
const exported = registered.factory((id) => {
  if (id === 'react') return react
  throw new Error(`unexpected require("${id}")`)
})
const plugin = exported?.default ?? exported
if (!plugin || typeof plugin.apply !== 'function') throw new Error('client entry does not export apply()')
if (plugin.name !== 'dsh-safe-cleanup') throw new Error(`unexpected client plugin name: ${plugin.name}`)
if (!Array.isArray(plugin.inject) || !plugin.inject.includes('slots')) throw new Error('client plugin must inject slots')

if (typeof exported.__apiUrl !== 'function') throw new Error('client entry does not expose __apiUrl for checks')
if (exported.__apiUrl('state') !== '/dsh-safe-cleanup/api/state') throw new Error('apiUrl(state) mismatch')
if (exported.__apiUrl('/scan') !== '/dsh-safe-cleanup/api/scan') throw new Error('apiUrl(/scan) mismatch')
sandbox.document.baseURI = 'http://example.test/subpath/'
if (exported.__apiUrl('state') !== '/subpath/dsh-safe-cleanup/api/state') throw new Error('apiUrl must keep base path')

const registeredSlots = []
const fakeCtx = {
  slots: {
    inject(name, fn) { fn() },
    register(meta, component) { registeredSlots.push({ meta, component }); return () => {} },
  },
}
plugin.apply(fakeCtx)
const names = registeredSlots.map((s) => s.meta.name)
if (!names.includes('settings.section')) throw new Error('missing settings.section slot registration')
if (!names.includes('settings.section.icon')) throw new Error('missing settings.section.icon slot registration')
for (const s of registeredSlots) {
  if (s.meta.id !== pkg.name) throw new Error(`slot id ${s.meta.id} must equal package name`)
  if (typeof s.component !== 'function') throw new Error('slot component must be a function')
}
console.log(`client bundle OK: ${pkg.name} registers ${names.join(', ')}`)
