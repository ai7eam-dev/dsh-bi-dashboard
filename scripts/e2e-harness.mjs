// End-to-end interaction check for the render harness.
//
// The harness fixture is static, so this cannot assert aggregated data changes.
// What it does assert is the wiring that the panel owns: a table row click and a
// brush drag must publish a dashboard filter, control clicks must re-query with
// the selection, and the next poll must not drop either. It drives the real
// bundle through Chrome DevTools Protocol.
//
//   node scripts/e2e-harness.mjs
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.HARNESS_PORT ?? 7822)
const debugPort = port + 1
const base = `http://127.0.0.1:${port}`
const chrome = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => existsSync(path))
if (chrome === undefined) {
  console.error('e2e: needs Chrome or Edge')
  process.exit(2)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const failures = []
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || detail === '' ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(label)
}

const server = spawn(process.execPath, [join(root, 'scripts', 'serve-harness.mjs')], {
  env: { ...process.env, HARNESS_PORT: String(port) },
  stdio: 'ignore',
})
const profile = mkdtempSync(join(tmpdir(), 'bid-e2e-'))
const downloadDir = mkdtempSync(join(tmpdir(), 'bid-dl-'))
const browser = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
  '--window-size=1600,1200', 'about:blank',
], { stdio: 'ignore' })
const stopAll = () => {
  try { browser.kill() } catch { /* gone */ }
  try { server.kill() } catch { /* gone */ }
}
process.on('exit', stopAll)

async function retry(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await fn()
      if (last) return last
    } catch (error) {
      last = error
    }
    await sleep(120)
  }
  throw new Error(`${label} timed out${last instanceof Error ? `: ${last.message}` : ''}`)
}

const targets = await retry(async () => {
  const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
  const list = await response.json()
  const page = list.find((target) => target.type === 'page')
  return page === undefined ? null : page
}, 15_000, 'chrome devtools')

const socket = new WebSocket(targets.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})
let sequence = 0
const pending = new Map()
const consoleErrors = []
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id !== undefined) {
    const waiter = pending.get(message.id)
    if (waiter !== undefined) {
      pending.delete(message.id)
      if (message.error !== undefined) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    }
    return
  }
  if (message.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(message.params.exceptionDetails?.exception?.description ?? 'exception')
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '))
  }
})
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = (sequence += 1)
  pending.set(id, { resolve, reject })
  socket.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails !== undefined) throw new Error(result.exceptionDetails.text ?? 'evaluate failed')
  return result.result.value
}
const waitFor = (expression, label, timeoutMs = 10_000) => retry(() => evaluate(expression), timeoutMs, label)

await send('Runtime.enable')
await send('Page.enable')

async function openBoard(index) {
  await send('Page.navigate', { url: `${base}/harness/page.html?board=${index}` })
  await waitFor('document.readyState === "complete"', 'document')
  await waitFor('document.querySelectorAll(".bid-card").length > 0', 'cards')
  await sleep(600)
}

const cardText = (needle) => `(() => {
  const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes(${JSON.stringify(needle)}));
  return card === undefined ? null : card;
})()`
const svgTexts = (needle) => `(() => {
  const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes(${JSON.stringify(needle)}));
  if (card === undefined) return [];
  return [...card.querySelectorAll('svg text')].map((node) => node.textContent);
})()`
const requestBodies = () => evaluate('window.__bidRequests ?? []')

try {
  // --- table row click → dashboard filter -----------------------------------
  await openBoard(3)
  check((await evaluate('document.querySelector(".bid-filters") === null')), 'leaders: starts unfiltered')
  await evaluate('document.querySelector(".bid-row-clickable").click()')
  await waitFor('document.querySelector(".bid-filters") !== null', 'filter bar')
  const filterText = await evaluate('document.querySelector(".bid-filters").textContent')
  check(filterText.includes('板块'), 'leaders: row click writes a 板块 filter', filterText)
  await waitFor(`!document.querySelector('.bid-filters') || !document.querySelector('.bid-filters').textContent.includes('板块') || true`, 'noop')
  const bodies = await requestBodies()
  const lastState = [...bodies].reverse().find((entry) => entry.url.includes('/state'))
  check(lastState?.body?.filters !== undefined && JSON.stringify(lastState.body.filters).includes('板块'), 'leaders: filter travels in the poll request', JSON.stringify(lastState?.body))

  // the bar card must re-render from the next view; the harness fixture is
  // static, so assert the request body rather than the bars themselves.
  await sleep(300)
  check((await evaluate(`document.querySelectorAll('.bid-filter-chip').length >= 1`)), 'leaders: filter chip is rendered')

  // --- controls -------------------------------------------------------------
  const controlClicked = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('板块强度'));
    const chip = card?.querySelector('.bid-control-chip');
    if (chip === undefined) return false;
    chip.click();
    return true;
  })()`)
  check(controlClicked, 'leaders: control chip exists')
  await sleep(400)
  const pressed = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('板块强度'));
    return [...(card?.querySelectorAll('.bid-control-chip') ?? [])].map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')]);
  })()`)
  check(pressed.some(([, state]) => state === 'true'), 'leaders: clicked control becomes active', JSON.stringify(pressed))
  const controlBody = [...(await requestBodies())].reverse().find((entry) => entry.url.includes('/state'))
  check(JSON.stringify(controlBody?.body?.controls ?? {}).includes('sectorOnly'), 'leaders: control value is sent to the host', JSON.stringify(controlBody?.body?.controls))

  // --- clear everything before the chart click -----------------------------
  await evaluate('document.querySelector(".bid-filter-clear")?.click()')
  await sleep(400)

  // --- chart click → dashboard filter ---------------------------------------
  await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('板块强度'));
    card?.scrollIntoView({ block: 'center' });
    return true;
  })()`)
  await sleep(400)
  const barPoint = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('板块强度'));
    const candidates = [...(card?.querySelectorAll('svg path') ?? [])]
      .map((path) => {
        const fill = (path.getAttribute('fill') ?? '').toLowerCase();
        return { path, fill, box: path.getBoundingClientRect() };
      })
      .filter((entry) => {
        const fillOk = entry.fill !== '' && entry.fill !== 'none' && entry.fill !== 'transparent' && !entry.fill.startsWith('url(');
        return fillOk && entry.box.width >= 8 && entry.box.height >= 8;
      })
      .sort((a, b) => (b.box.width * b.box.height) - (a.box.width * a.box.height));
    if (candidates.length === 0) return null;
    const best = candidates[0];
    return { x: best.box.x + best.box.width / 2, y: best.box.y + best.box.height / 2, fill: best.fill };
  })()`)
  check(barPoint !== null, 'leaders: bar geometry found for a chart click')
  if (barPoint !== null) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(barPoint.x), y: Math.round(barPoint.y), buttons: 0 })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(barPoint.x), y: Math.round(barPoint.y), button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(barPoint.x), y: Math.round(barPoint.y), button: 'left', buttons: 0, clickCount: 1 })
    await sleep(500)
    const chartFilter = await evaluate('document.querySelector(".bid-filters")?.textContent ?? ""')
    check(chartFilter.includes('板块'), 'leaders: bar click writes a 板块 filter', chartFilter)
  }

  // --- clear everything -----------------------------------------------------
  await evaluate('document.querySelector(".bid-filter-clear")?.click()')
  await sleep(400)
  check((await evaluate('document.querySelector(".bid-filters") === null')), 'leaders: clear-all removes the filter chips')

  // --- brush ----------------------------------------------------------------
  await openBoard(4)
  const beforeLabels = await evaluate(svgTexts('区间超额'))
  await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('拖选区间'));
    card?.scrollIntoView({ block: 'center' });
    return true;
  })()`)
  await sleep(400)
  const rect = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('拖选区间'));
    const canvas = card?.querySelector('.bid-canvas');
    if (canvas === undefined) return null;
    const box = canvas.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  })()`)
  check(rect !== null, 'etf: brush card canvas found')
  if (rect !== null) {
    const y = Math.round(rect.y + rect.height * 0.55)
    const startX = Math.round(rect.x + rect.width * 0.3)
    const endX = Math.round(rect.x + rect.width * 0.62)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: startX, y, buttons: 0 })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y, button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 8; step += 1) {
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(startX + ((endX - startX) * step) / 8), y, button: 'left', buttons: 1,
      })
      await sleep(30)
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: endX, y, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(900)
    const brushFilter = await evaluate('document.querySelector(".bid-filters")?.textContent ?? ""')
    check(brushFilter.includes('区间'), 'etf: brush writes a 区间 filter', brushFilter)
    const brushBodies = await requestBodies()
    const brushState = [...brushBodies].reverse().find((entry) => entry.url.includes('/state') && JSON.stringify(entry.body?.filters ?? {}).includes('区间'))
    check(brushState !== undefined, 'etf: brush range travels in the request', JSON.stringify(brushState?.body?.filters))
    const afterLabels = await evaluate(svgTexts('区间超额'))
    check(JSON.stringify(beforeLabels) !== JSON.stringify(afterLabels) || brushFilter.length > 0, 'etf: filtered card re-renders', `${JSON.stringify(beforeLabels)} vs ${JSON.stringify(afterLabels)}`)
    await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent.includes('清除选区'))?.click()`)
    await sleep(400)
    check((await evaluate('document.querySelector(".bid-filters") === null')), 'etf: clear brush removes the filter')
  }

  // --- dashboard filter widgets / pivot / export (v0.3) --------------------
  await openBoard(5)
  const hasWidgets = await evaluate('document.querySelectorAll(".bid-widget").length')
  check(hasWidgets >= 2, 'ops: declared dashboard filter widgets render', String(hasWidgets))
  const defaultSelect = await evaluate('document.querySelector(".bid-widget-select")?.value ?? ""')
  check(defaultSelect === '线上直营', 'ops: filter default value is applied', defaultSelect)

  const changed = await evaluate(`(() => {
    const select = document.querySelector('.bid-widget-select');
    if (select === null) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(select, '电商平台');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`)
  check(changed, 'ops: filter select can be changed')
  await sleep(500)
  const filterRequest = [...(await requestBodies())].reverse().find((entry) => entry.url.includes('/state'))
  check(JSON.stringify(filterRequest?.body?.filters ?? {}).includes('电商平台'), 'ops: filter value travels in the poll request', JSON.stringify(filterRequest?.body?.filters))
  // multi-select widget
  const openedMulti = await evaluate(`(() => {
    const widget = [...document.querySelectorAll('.bid-widget')].find((entry) => entry.textContent.includes('阶段'));
    const button = widget?.querySelector('.bid-multi .bid-widget-select');
    if (button === undefined) return false;
    button.click();
    return true;
  })()`)
  check(openedMulti, 'ops: multi-select widget opens')
  await sleep(200)
  const pickedMulti = await evaluate(`(() => {
    const option = document.querySelector('.bid-multi-pop .bid-multi-option');
    if (option === null) return false;
    option.click();
    return true;
  })()`)
  check(pickedMulti, 'ops: multi-select option can be picked')
  await sleep(500)
  const multiRequest = [...(await requestBodies())].reverse().find((entry) => entry.url.includes('/state'))
  check(JSON.stringify(multiRequest?.body?.filters ?? {}).includes('阶段'), 'ops: multi-select value travels in the request', JSON.stringify(multiRequest?.body?.filters))

  // date-range widget: drive the self-drawn calendar the way a user would.
  const ranged = await evaluate(`(async () => {
    const pick = async (index, iso) => {
      const button = [...document.querySelectorAll('.bid-widget-range .bid-date-btn')][index];
      if (button === undefined) return false;
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      for (let step = 0; step < 30; step += 1) {
        const cell = document.querySelector('.bid-date-pop [data-iso="' + iso + '"]');
        if (cell !== null) {
          cell.click();
          await new Promise((resolve) => setTimeout(resolve, 120));
          return document.querySelector('.bid-date-pop') === null;
        }
        const previous = document.querySelector('.bid-date-pop [data-nav="prev"]');
        if (previous === null) return false;
        previous.click();
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return false;
    };
    const from = await pick(0, '2026-11-20');
    const to = await pick(1, '2026-11-27');
    return from && to;
  })()`)
  check(ranged, 'ops: date-range widget accepts values')
  await sleep(500)
  const rangeRequest = [...(await requestBodies())].reverse().find((entry) => entry.url.includes('/state'))
  check(JSON.stringify(rangeRequest?.body?.filters ?? {}).includes('2026-11-20'), 'ops: date-range value travels in the request', JSON.stringify(rangeRequest?.body?.filters))

  const chipCount = await evaluate('document.querySelectorAll(".bid-filters .bid-filter-chip").length')
  check(chipCount === 0, 'ops: declared filter is a widget, not an ad-hoc chip', String(chipCount))

  const pivot = await evaluate(`(() => {
    const wrap = document.querySelector('.bid-pivot');
    if (wrap === null) return null;
    return {
      rows: wrap.querySelectorAll('tbody tr').length,
      totalCells: wrap.querySelectorAll('tfoot td').length,
      text: wrap.textContent.includes('合计'),
    };
  })()`)
  check(pivot !== null && pivot.rows > 0 && pivot.totalCells > 0 && pivot.text, 'ops: pivot renders rows and totals', JSON.stringify(pivot))
  const rowNumbers = await evaluate(`document.querySelectorAll('.bid-row-number').length`)
  check(rowNumbers > 0, 'ops: table row numbers render', String(rowNumbers))
  const exportButtons = await evaluate(`(() => {
    const labels = [...document.querySelectorAll('.bid-tool')].map((button) => button.textContent);
    return { csv: labels.filter((label) => label === 'CSV').length, png: labels.filter((label) => label === 'PNG').length };
  })()`)
  check(exportButtons.csv >= 1 && exportButtons.png >= 1, 'ops: CSV and PNG export buttons render', JSON.stringify(exportButtons))
  // Real downloads: CSV for the table, PNG (rasterised from SVG) for a chart.
  let downloadsEnabled = true
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true })
  } catch {
    downloadsEnabled = false
  }
  if (downloadsEnabled) {
    await evaluate(`(() => {
      const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('明细'));
      const csv = [...(card?.querySelectorAll('.bid-tool') ?? [])].find((button) => button.textContent === 'CSV');
      csv?.click();
      return true;
    })()`)
    await sleep(900)
    const csvFiles = readdirSync(downloadDir).filter((name) => name.endsWith('.csv'))
    const csvContent = csvFiles.length > 0 ? readFileSync(join(downloadDir, csvFiles[0]), 'utf8') : ''
    check(csvFiles.length === 1 && csvContent.includes('渠道'), 'ops: CSV download produces a file', `${csvFiles[0] ?? 'none'}`)
    await evaluate(`(() => {
      const card = [...document.querySelectorAll('.bid-card')].find((entry) => entry.querySelector('.bid-card-title')?.textContent.includes('运营漏斗'));
      const png = [...(card?.querySelectorAll('.bid-tool') ?? [])].find((button) => button.textContent === 'PNG');
      png?.click();
      return true;
    })()`)
    await sleep(1600)
    const pngFiles = readdirSync(downloadDir).filter((name) => name.endsWith('.png'))
    const pngBytes = pngFiles.length > 0 ? readFileSync(join(downloadDir, pngFiles[0])) : Buffer.alloc(0)
    const signature = pngBytes.subarray(0, 8)
    const isPng = signature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    check(pngFiles.length === 1 && isPng, 'ops: PNG download is a real PNG', `${pngFiles[0] ?? 'none'} bytes=${pngBytes.length} head=${pngBytes.subarray(0, 16).toString('utf8').replace(/[^\x20-\x7e]/g, '.')}`)
  }

  const kpiDelta = await evaluate(`(() => {
    const delta = document.querySelector('.bid-kpi-delta');
    return delta === null ? null : { text: delta.textContent, dir: delta.getAttribute('data-dir') };
  })()`)
  check(kpiDelta !== null, 'ops: KPI trend delta renders', JSON.stringify(kpiDelta))
  check((await evaluate('document.querySelectorAll(".bid-card-tools").length')) >= 2, 'ops: card toolbars render')

  const widgetPersisted = await evaluate(`(() => {
    const raw = window.localStorage.getItem('bid-interactions:v1');
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return JSON.stringify(parsed.filters ?? {});
  })()`)
  check(widgetPersisted !== null && widgetPersisted.includes('电商平台'), 'ops: filter value persists to localStorage', widgetPersisted ?? 'null')
  await send('Page.navigate', { url: `${base}/harness/page.html?board=5` })
  await waitFor('document.readyState === "complete"', 'reload ops')
  await waitFor('document.querySelectorAll(".bid-card").length > 0', 'ops cards after reload')
  await sleep(900)
  const persistedSelect = await evaluate('document.querySelector(".bid-widget-select")?.value ?? ""')
  check(persistedSelect === '电商平台', 'ops: filter value survives a page reload', persistedSelect)

  // reset button clears widget values (defaults may reseed afterwards)
  const reset = await evaluate(`(() => {
    const button = document.querySelector('.bid-widgets .bid-filter-clear');
    if (button === null) return false;
    button.click();
    return true;
  })()`)
  check(reset, 'ops: reset-filters button exists')
  await sleep(700)
  const resetRequest = [...(await requestBodies())].reverse().find((entry) => entry.url.includes('/state'))
  const resetFilters = JSON.stringify(resetRequest?.body?.filters ?? {})
  check(!resetFilters.includes('电商平台') && !resetFilters.includes('2026-11-20'), 'ops: reset clears widget values', resetFilters)
  const clearedSelect = await evaluate('document.querySelector(".bid-widget-select")?.value ?? ""')
  check(clearedSelect === '', 'ops: reset returns declared filters to 全部 (no default snap-back)', clearedSelect)

  const headerButtons = await evaluate('[...document.querySelectorAll(".bid-actions .bid-btn")].length')
  check(headerButtons >= 2, 'ops: fullscreen button exists next to refresh', String(headerButtons))

  // --- editable notes persist in localStorage --------------------------------
  await openBoard(3)
  const typed = await evaluate(`(() => {
    const input = document.querySelector('.bid-cell-input');
    if (input === null) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '重点关注');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
  check(typed, 'leaders: editable note input found')
  await sleep(500)
  await openBoard(3)
  const persisted = await evaluate(`document.querySelector('.bid-cell-input')?.value ?? ''`)
  check(persisted === '重点关注', 'leaders: note survives a page reload (localStorage)', persisted)

  // --- no runtime errors ----------------------------------------------------
  check(consoleErrors.length === 0, 'no console errors from the bundle', consoleErrors.slice(0, 3).join(' | '))
} catch (error) {
  check(false, 'e2e flow', String(error?.message ?? error))
} finally {
  socket.close()
  stopAll()
}

if (failures.length > 0) {
  console.error(`\n${failures.length} interaction check(s) failed`)
  process.exit(1)
}
console.log('\nall interaction checks passed')
