// HTTP routes for the panel. Everything is POST + JSON on localhost; the body is
// bounded, and every failure comes back as `{ ok: false, error }` rather than a
// thrown handler (a throwing handler answers 400 with no detail).
import { deletionPlan, deleteDashboard, purgeDataSource } from './deletion.js'
import { buildView, invalidate } from './view.js'

const MAX_BODY = 1 << 20
const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i

/**
 * Refuse requests that arrive under a non-loopback authority.
 *
 * DSH's own /api fence is a prefix route; these are exact registrations, so they
 * never pass through it. The desktop client reaches the host through an IPC
 * bridge that carries no Host header, so a missing header is allowed; a Host
 * that names a tunnel or a LAN address is not. Cross-origin writes are blocked
 * separately by the JSON content type, which forces a CORS preflight that this
 * route never answers.
 */
function admitted(request) {
  const host = request.headers?.host
  if (typeof host !== 'string' || host === '') return true
  return LOOPBACK_HOST.test(host)
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    let data = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('request body too large'))
        request.destroy()
        return
      }
      data += chunk
    })
    request.on('end', () => resolve(data))
    request.on('error', reject)
  })
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(body)
}

/**
 * @param {object} options
 * @param {object} options.ctx
 * @param {object} options.store
 * @param {{ refresh: Function }} options.refresher
 * @param {object} options.config
 */
export function registerRoutes({ ctx, store, refresher, config }) {
  const web = ctx.get('webServer')
  if (web === undefined || typeof web.register !== 'function') {
    ctx.logger?.warn?.('bi-dashboard: no webServer service; the panel has no data route')
    return () => {}
  }

  const post = (path, handler) => web.register({
    kind: 'exact',
    path,
    handler: async (request, response) => {
      if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' })
        response.end()
        return
      }
      if (!admitted(request)) {
        sendJson(response, 403, { ok: false, error: 'request came from an untrusted authority' })
        return
      }
      try {
        const raw = await readBody(request)
        const body = raw.trim() === '' ? {} : JSON.parse(raw)
        sendJson(response, 200, { ok: true, ...(await handler(body)) })
      } catch (error) {
        sendJson(response, 200, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  const disposers = [
    // The body carries the panel's local interaction state: per-dashboard
    // filter values (from card actions / brush) and per-card control
    // selections. Both are compiled into the effective query server-side, so a
    // polling tick never drops what the user clicked.
    post('/api/bi-dashboard/state', async (body) => ({
      view: await buildView(store, {
        staleAfterMissedRuns: config.staleAfterMissedRuns,
        filters: plainObject(body?.filters),
        controls: plainObject(body?.controls),
      }),
    })),

    post('/api/bi-dashboard/refresh', async (body) => {
      const dashboard = store.dashboard(String(body.dashboardId ?? ''))
      if (dashboard === undefined) throw new Error('unknown dashboard')
      invalidate(dashboard.dataSourceId)
      const result = await refresher.refresh(dashboard.dataSourceId, 'manual')
      return { result }
    }),

    // The panel has no delete affordance; this route serves host callers and
    // scripts. It cannot ask a human, so it answers with the plan when a
    // decision is required and expects an explicit stopRefresh + deleteData.
    post('/api/bi-dashboard/delete', async (body) => {
      const purging = typeof body?.dataSourceId === 'string' && body.dataSourceId !== ''
      if (purging) {
        const purged = await purgeDataSource({ store, refresher, dataSourceId: body.dataSourceId })
        if (purged.ok !== true) throw new Error(purged.error)
        invalidate(body.dataSourceId)
        return purged
      }
      const id = String(body?.dashboardId ?? '')
      const dashboard = store.dashboard(id)
      if (dashboard === undefined) throw new Error('unknown dashboard')
      const explicit = typeof body?.stopRefresh === 'boolean' && typeof body?.deleteData === 'boolean'
      const plan = await deletionPlan(store, dashboard)
      if (!explicit && !plan.shared && (plan.canStopRefresh || plan.canDeleteData)) {
        return {
          ok: false,
          needsDecision: true,
          dashboardId: plan.dashboardId,
          title: plan.title,
          canStopRefresh: plan.canStopRefresh,
          canDeleteData: plan.canDeleteData,
          hint: 'POST again with stopRefresh and deleteData (booleans); this route has no UI to ask the human.',
        }
      }
      if (plan.shared && explicit && (body.stopRefresh === true || body.deleteData === true)) {
        throw new Error(`data source is shared with ${plan.sharedWith.map((other) => other.title).join(', ')}; only this dashboard can be removed`)
      }
      const result = await deleteDashboard({
        store,
        refresher,
        dashboard,
        stopRefresh: explicit ? body.stopRefresh : true,
        deleteData: explicit ? body.deleteData : true,
      })
      invalidate(dashboard.dataSourceId)
      return result
    }),

    // Acknowledge the agent's "open this board" request so it does not fight the user.
    post('/api/bi-dashboard/focus', async (body) => {
      const id = body.dashboardId === null ? null : String(body.dashboardId ?? '')
      await store.mutate((state) => { state.focus = id === null ? null : { dashboardId: id, at: Date.now() } })
      return { focus: state_focus(store) }
    }),

    // Self-check: is this package's browser bundle part of the composed boot graph?
    // The desktop surface renders index.html outside the HTTP server, so there is no
    // other way to tell a rejected `dsh.client` entry from an unloaded module.
    post('/api/bi-dashboard/diag', async () => {
      const registry = ctx.get('clientModules')
      const probe = store.state.client ?? null
      if (registry === undefined || typeof registry.graph !== 'function') {
        return { graph: null, probe, reason: 'clientModules service is unavailable in this composition' }
      }
      const graph = registry.graph()
      const entries = (graph?.entries ?? []).map((entry) => entry.id)
      return {
        bundle: entries.includes('dsh-bi-dashboard'),
        entries,
        rev: graph?.rev ?? null,
        probe,
      }
    }),

    // Browser liveness probe: records that the bundle executed and whether the
    // panel actually mounted. Filled in by src/client/index.jsx.
    post('/api/bi-dashboard/hello', async (body) => {
      const phase = body?.phase === 'panel' ? 'panel' : 'apply'
      await store.mutate((state) => {
        const now = Date.now()
        const client = state.client ?? {}
        state.client = {
          ...client,
          href: typeof body?.href === 'string' ? body.href.slice(0, 300) : client.href,
          ...(phase === 'apply' ? { applyAt: now } : { panelAt: now }),
        }
      })
      return { recorded: phase }
    }),
  ]

  return () => { for (const dispose of disposers) dispose() }
}

function state_focus(store) {
  return store.state.focus ?? null
}

/** The panel only sends flat id -> object maps; anything else is ignored. */
function plainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value
}
