// Smoke test for the browser bundle: run it the way the host module loader does
// (a factory that receives `require`) and check the plugin shape it exports.
// This catches syntax errors, bad externals and top-level DOM access before a
// reload can blank the panel.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'

function fakeReact() {
  const createElement = (type, props, ...children) => ({ type, props, children })
  return { createElement, Fragment: 'fragment', useState: () => [undefined, () => {}], useEffect: () => {}, useRef: () => ({ current: null }), useMemo: (fn) => fn(), useCallback: (fn) => fn }
}

test('client bundle exports a slot-registering plugin', async () => {
  const code = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  let captured
  const window = {
    __ModuleLoader__: {
      load: (entry) => { captured = entry },
    },
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {}, matches: false }),
    devicePixelRatio: 1,
    screen: { deviceXDPI: 1, logicalXDPI: 1, width: 1280, height: 800 },
    addEventListener() {},
    removeEventListener() {},
  }
  const element = () => ({
    style: {},
    setAttribute() {},
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  })
  const document = {
    documentElement: { style: {}, clientWidth: 1280, clientHeight: 800 },
    createElement: element,
    createElementNS: element,
    getElementById: () => null,
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
    visibilityState: 'visible',
  }
  const navigator = { language: 'zh-CN', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0' }
  const getComputedStyle = () => ({ getPropertyValue: () => '' })
  const fetch = async () => ({ ok: true, json: async () => ({ ok: true, view: { dashboards: [] } }) })
  const setInterval = () => 0
  const clearInterval = () => {}
  const setTimeout = () => 0

  const factory = new Function('window', 'document', 'navigator', 'getComputedStyle', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'MutationObserver', 'ResizeObserver', code)
  factory(window, document, navigator, getComputedStyle, fetch, setInterval, clearInterval, setTimeout, class { observe() {} disconnect() {} }, class { observe() {} disconnect() {} })

  assert.ok(captured, 'the bundle must call window.__ModuleLoader__.load')
  assert.equal(captured.id, 'dsh-bi-dashboard')

  const plugin = captured.factory((name) => {
    if (name === 'react') return fakeReact()
    throw new Error(`unexpected external require: ${name}`)
  })
  assert.equal(plugin.name, 'dsh-bi-dashboard')
  assert.deepEqual(plugin.inject, ['slots'])
  assert.equal(typeof plugin.apply, 'function')

  const registrations = []
  const injected = []
  const ctx = {
    get: () => undefined,
    effect: () => () => {},
    slots: {
      inject: (name, fn) => { injected.push(name); fn() },
      register: (options, component) => { registrations.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)

  assert.deepEqual(injected.sort(), ['main', 'sidebar.panellist'])
  const main = registrations.find((r) => r.options.name === 'main')
  const row = registrations.find((r) => r.options.name === 'sidebar.panellist')
  assert.ok(main, 'registers the panel body')
  assert.ok(row, 'registers the sidebar row')
  assert.equal(main.options.key, row.options.id, 'the row id must address the panel key')
  assert.equal(row.options.id, 'dsh-bi-dashboard')
  assert.equal(typeof row.options.label, 'function', 'the label must be lazy so it follows the locale')
  assert.equal(row.options.label(), '数据看板')
  assert.equal(typeof main.options.inject, 'function')
  assert.equal(typeof main.options.inject().t, 'function')
})
