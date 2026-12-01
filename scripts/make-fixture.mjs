// Export the live dashboard state as a module the render harness can import.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createStore } from '../src/store.js'
import { buildView } from '../src/view.js'

const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh')
const dir = join(home, 'bi-dashboard')
const logger = { info() {}, warn() {}, error() {}, debug() {} }
const store = createStore({ dir, logger, limits: { maxRows: 200_000, maxBytes: 50 * 1024 * 1024 } })
await store.load()
const view = await buildView(store, { staleAfterMissedRuns: 2 })
const out = `export default ${JSON.stringify(view, null, 2)}\n`
await writeFile(new URL('../harness/fixture.js', import.meta.url), out)
console.log(`fixture: ${view.dashboards.length} dashboard(s), ${view.dashboards.reduce((n, d) => n + d.cards.length, 0)} card(s)`)
