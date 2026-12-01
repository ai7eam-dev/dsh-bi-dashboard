// Host entry: wires the store, the refresh engine, the HTTP routes, the agent
// tools and the embedded skill onto the Cordis context.
import { dataDir } from './paths.js'
import { createStore } from './store.js'
import { createRefresher } from './refresh.js'
import { registerRoutes } from './routes.js'
import { registerTools } from './tools.js'
import { registerSkill } from './skill.js'

export const name = 'bi-dashboard'
export const inject = ['tools']

const DEFAULTS = {
  allowRoots: [],
  allowScriptSources: true,
  maxRows: 200_000,
  maxBytes: 50 * 1024 * 1024,
  refreshTimeoutMs: 60_000,
  maxConcurrentRefreshes: 2,
  staleAfterMissedRuns: 2,
}

export async function apply(ctx, rawConfig = {}) {
  const config = { ...DEFAULTS, ...(rawConfig ?? {}) }
  if (!Array.isArray(config.allowRoots)) config.allowRoots = []

  const dir = dataDir(ctx)
  const store = createStore({ dir, logger: ctx.logger, limits: { maxRows: config.maxRows, maxBytes: config.maxBytes } })
  await store.load()

  // Returns undefined when this build exposes no working-directory service: a
  // relative data-source path must then fail loudly instead of resolving against
  // the Electron process directory.
  const workspace = () => {
    const service = ctx.get('workingDirectory')
    if (service !== null && typeof service === 'object') {
      for (const method of ['get', 'current', 'resolve', 'value']) {
        const fn = service[method]
        if (typeof fn !== 'function') continue
        try {
          const value = fn.call(service)
          if (typeof value === 'string' && value !== '') return value
        } catch { /* keep looking */ }
      }
      const direct = service.cwd ?? service.directory
      if (typeof direct === 'string' && direct !== '') return direct
    }
    return undefined
  }

  const refresher = createRefresher({ store, config, logger: ctx.logger, workspace })

  const disposeTools = registerTools({ ctx, store, refresher, config })
  ctx.effect(() => disposeTools, 'bi-dashboard: tools')

  ctx.inject(['webServer'], (scope) => {
    ctx.effect(() => registerRoutes({ ctx: scope, store, refresher, config }), 'bi-dashboard: routes')
  })

  ctx.inject(['skills'], (scope) => {
    ctx.effect(() => registerSkill({ ctx: scope }), 'bi-dashboard: skill')
  })

  // The panel polls; the ticker is what makes a source refresh on its own.
  refresher.start()
  ctx.effect(() => () => refresher.stop(), 'bi-dashboard: scheduler')

  ctx.logger?.info?.(`bi-dashboard: ready (${dir})`)
}

export { DEFAULTS }
