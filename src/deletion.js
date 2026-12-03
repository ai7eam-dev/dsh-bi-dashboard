// Dashboard deletion is a decision, not a blind cascade.
//
// A board may own a data source that keeps refreshing on its own timer and
// holds rows on disk. Deleting the board without saying what to do with those
// leaves either a collector that runs for nobody or an orphan snapshot — the
// exact redundancy users complain about. This module therefore describes a
// deletion, turns it into the two questions the user must answer, maps the
// answer back to booleans, and only then removes what the answer allows.
import { KIND_LABELS } from './datasource/index.js'

const STOP_YES = ['停掉', '停止', '不要更新', '关掉']
const STOP_NO = ['继续', '不停', '不用停', '别停', '保留', '不要停', '不想停', '不能停']
const DATA_NO = ['保留', '留着', '别删', '不删', '不要删', '不用删', '不想删', '不愿删']
const DATA_YES = ['删', '清空', '清掉']

/** 12345 -> "12,345". */
export function formatRows(rows) {
  const n = Number(rows)
  if (!Number.isFinite(n) || n < 0) return '0'
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 3.2 MB, 812 KB, 0 B. */
export function formatBytes(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = n
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const rounded = unit === 0 ? String(Math.round(value)) : value >= 10 ? String(Math.round(value)) : value.toFixed(1)
  return `${rounded} ${units[unit]}`
}

/** "每 30 分钟" / "每天 08:00"; null when the source only refreshes by hand. */
export function scheduleText(source) {
  const mode = source?.refresh?.mode
  if (mode === 'daily') return `每天 ${String(source.refresh.at ?? '')}`.trim()
  if (mode === 'interval') {
    const match = /^(\d+)([mhd])$/.exec(String(source.refresh.every ?? ''))
    if (match === null) return `每 ${String(source.refresh.every ?? '')}`
    const units = { m: '分钟', h: '小时', d: '天' }
    return `每 ${match[1]} ${units[match[2]]}`
  }
  return null
}

function truncate(value, max = 300) {
  const text = typeof value === 'string' ? value : ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * Everything the user needs in order to decide what happens to the data source
 * behind a dashboard that is about to be deleted.
 * @param {object} store
 * @param {object} dashboard
 */
export async function deletionPlan(store, dashboard) {
  const dataSourceId = dashboard.dataSourceId
  const source = store.dataSource(dataSourceId)
  const sharedWith = store.dashboardsOf(dataSourceId)
    .filter((other) => other.id !== dashboard.id)
    .map((other) => ({ id: other.id, title: other.title }))
  const info = await store.snapshotInfo(dataSourceId)
  const schedule = scheduleText(source)
  return {
    dashboardId: dashboard.id,
    title: dashboard.title,
    dataSourceId,
    dataSource: source === undefined ? null : {
      id: source.id,
      kind: source.kind,
      label: KIND_LABELS[source.kind] ?? source.kind,
      schedule,
      scriptPath: source.kind === 'script' ? truncate(source.config?.scriptPath, 260) : null,
      detail: truncate(source.detail, 260),
      rows: info.rows,
      bytes: info.bytes,
      lastOkAt: source.status?.lastOkAt ?? null,
      lastError: source.status?.lastError ?? null,
    },
    sharedWith,
    shared: sharedWith.length > 0,
    canStopRefresh: schedule !== null && source?.paused !== true,
    canDeleteData: info.rows > 0 || info.bytes > 0,
  }
}

/**
 * The questions the deletion prompt must ask, as user-questions items.
 * Only the decisions that actually exist are included: a manual source has no
 * schedule to stop, and an empty source has no history to delete.
 */
export function deletionQuestions(plan) {
  const source = plan.dataSource
  const facts = []
  if (source !== null) {
    facts.push(`数据源：${source.label} · ${source.schedule ?? '只在手动刷新时取数'}`)
    if (source.scriptPath) facts.push(`采集脚本：${source.scriptPath}`)
    else if (source.detail) facts.push(`取数位置：${source.detail}`)
    facts.push(`已存：${formatRows(source.rows)} 行（${formatBytes(source.bytes)}）`)
  }
  const detail = facts.join('\n')
  const questions = []
  if (plan.canStopRefresh) {
    questions.push({
      id: 'stopRefresh',
      header: '自动更新',
      question: `看板「${plan.title}」删掉后，还要继续自动更新这份数据吗？`,
      detail,
      options: [
        { label: '停掉自动更新（推荐）', description: '不再定时执行采集；数据源和历史数据留在本机，之后可以让 agent 清理。' },
        { label: '继续更新', description: '定时任务照常运行，没有看板也会继续采集；只有确实还想让它跑时才选。' },
      ],
    })
  }
  if (plan.canDeleteData) {
    questions.push({
      id: 'deleteData',
      header: '历史数据',
      question: `${source.rows > 0 ? `已保存的 ${formatRows(source.rows)} 行历史数据` : '已保存的历史数据'}要一起删掉吗？`,
      ...(plan.canStopRefresh ? {} : { detail }),
      options: [
        { label: '删掉历史数据（推荐）', description: '只删看板的快照，不会动原始文件、数据库或采集脚本。' },
        { label: '保留历史数据', description: `快照留在本机（${formatBytes(source.bytes)}），之后可以再清理。` },
      ],
    })
  }
  return { detail, questions }
}

/** A ready-to-relay prompt for a model that has to ask in chat instead of in the UI. */
export function deletionPrompt(plan) {
  const { questions, detail } = deletionQuestions(plan)
  if (questions.length === 0) return { questions, text: '' }
  const asks = questions.map((question, index) => {
    const options = (question.options ?? [])
      .map((option) => `   - ${option.label}${option.description ? `：${option.description}` : ''}`)
      .join('\n')
    return `${index + 1}) ${question.question}\n${options}`
  }).join('\n')
  const text = `删除看板「${plan.title}」前先确认：\n${detail}\n${asks}`
  return { questions, text }
}

/**
 * Pick one of the two options of a question. Selection wins; typed text is only
 * a fallback, and a phrase that matches neither direction stays ambiguous
 * instead of guessing on a destructive action.
 */
function pick(item, negative, positive) {
  const selected = Array.isArray(item?.selected) ? item.selected.map((label) => String(label)) : []
  const custom = typeof item?.custom === 'string' ? item.custom.trim() : ''
  for (const label of selected) {
    if (negative.some((token) => label.includes(token))) return false
    if (positive.some((token) => label.includes(token))) return true
  }
  if (custom !== '') {
    if (negative.some((token) => custom.includes(token))) return false
    if (positive.some((token) => custom.includes(token))) return true
  }
  return undefined
}

/**
 * Map an answer batch back to the two decisions.
 * @returns {{ ok: true, stopRefresh: boolean, deleteData: boolean } | { ok: false, reason: string }}
 */
export function resolveDecisions(plan, answer) {
  const items = new Map()
  for (const item of Array.isArray(answer?.answers) ? answer.answers : []) {
    if (item !== null && typeof item === 'object' && item.id !== undefined) items.set(String(item.id), item)
  }
  const stopRefresh = plan.canStopRefresh ? pick(items.get('stopRefresh'), STOP_NO, STOP_YES) : true
  const deleteData = plan.canDeleteData ? pick(items.get('deleteData'), DATA_NO, DATA_YES) : true
  if (stopRefresh === undefined || deleteData === undefined) {
    return { ok: false, reason: 'the answer did not pick one of the offered choices' }
  }
  return { ok: true, stopRefresh, deleteData }
}

async function removeBoard(store, dashboard) {
  await store.mutate((state) => {
    state.dashboards = state.dashboards.filter((entry) => entry.id !== dashboard.id)
    if (state.focus?.dashboardId === dashboard.id) state.focus = null
  })
}

/**
 * Apply a deletion.
 *
 * - Dashboard deleted; data source shared with another board: nothing else is
 *   touched (the other boards keep updating).
 * - Exclusive source, stopRefresh && deleteData: the whole source goes away.
 * - Exclusive source, anything else: the board goes away and the source is kept
 *   as a detached source — paused when stopRefresh, with its rows deleted when
 *   deleteData. A refresh already in flight finishes, then the files are reaped.
 *
 * @param {object} options
 * @param {object} options.store
 * @param {object} [options.refresher]
 * @param {object} options.dashboard
 * @param {boolean} options.stopRefresh
 * @param {boolean} options.deleteData
 * @param {number} [options.now]
 */
export async function deleteDashboard({ store, refresher, dashboard, stopRefresh, deleteData, now = Date.now() }) {
  const dataSourceId = dashboard.dataSourceId
  const source = store.dataSource(dataSourceId)
  const sharedWith = store.dashboardsOf(dataSourceId)
    .filter((other) => other.id !== dashboard.id)
    .map((other) => ({ id: other.id, title: other.title }))

  // Shared, or a source that vanished under us: the board is all we may remove.
  if (source === undefined || sharedWith.length > 0) {
    await removeBoard(store, dashboard)
    return {
      ok: true,
      deleted: dashboard.id,
      title: dashboard.title,
      dataSourceId,
      dataSourceRemoved: false,
      dataSourceKept: source !== undefined,
      refreshStopped: false,
      dataRemoved: false,
      ...(sharedWith.length === 0 ? {} : {
        sharedWith,
        note: `数据源还被 ${sharedWith.length} 块看板共用（${sharedWith.map((other) => other.title).join('、')}），已原样保留，自动更新继续。`,
      }),
    }
  }

  const inFlight = typeof refresher?.running?.includes === 'function' && refresher.running.includes(dataSourceId)

  if (stopRefresh === true && deleteData === true) {
    await store.mutate((state) => {
      state.dashboards = state.dashboards.filter((entry) => entry.id !== dashboard.id)
      if (state.focus?.dashboardId === dashboard.id) state.focus = null
      delete state.dataSources[dataSourceId]
    })
    // Drop the state entry first so no tick can pick the source up again, then
    // tombstone the files: a refresh already collecting must not write the
    // snapshot back after the directory is gone.
    await store.retireSource(dataSourceId)
    if (inFlight) {
      void refresher.settled(dataSourceId).then(() => store.retireSource(dataSourceId)).catch(() => {})
    }
    return {
      ok: true,
      deleted: dashboard.id,
      title: dashboard.title,
      dataSourceId,
      dataSourceRemoved: true,
      dataSourceKept: false,
      refreshStopped: true,
      dataRemoved: true,
      note: '看板、自动更新和历史数据都已删除。',
    }
  }

  const before = await store.snapshotInfo(dataSourceId)
  await store.mutate((state) => {
    state.dashboards = state.dashboards.filter((entry) => entry.id !== dashboard.id)
    if (state.focus?.dashboardId === dashboard.id) state.focus = null
    const target = state.dataSources[dataSourceId]
    if (target === undefined) return
    target.detachedAt = now
    if (stopRefresh === true) {
      // Keep the schedule in the definition so resume/reattach can use it; the
      // ticker skips a paused source instead of rewriting its config.
      target.paused = true
      target.status = { ...(target.status ?? {}), nextRunAt: null }
    }
  })
  if (deleteData === true) {
    await store.removeSnapshot(dataSourceId)
    // A run that was already collecting may write one last snapshot after the
    // delete. With the schedule stopped, reap it again once that run settles.
    if (stopRefresh === true && inFlight) {
      void refresher.settled(dataSourceId).then(() => store.removeSnapshot(dataSourceId)).catch(() => {})
    }
  }

  const note = stopRefresh === true
    ? deleteData === true
      ? '看板已删除；数据源保留但自动更新已停，历史数据已清空。dashboard_list 的 detachedSources 里能找到它，彻底清理用 dashboard_delete({ dataSourceId })。'
      : `看板已删除；数据源保留但自动更新已停，${formatRows(before.rows)} 行历史数据仍在。dashboard_list 的 detachedSources 里能找到它，彻底清理用 dashboard_delete({ dataSourceId })。`
    : deleteData === true
      ? '看板已删除，历史快照已清空；数据源仍在自动更新，下次刷新会重新写入。'
      : '看板已删除；数据源保留并继续自动更新。dashboard_list 的 detachedSources 里能找到它。'
  return {
    ok: true,
    deleted: dashboard.id,
    title: dashboard.title,
    dataSourceId,
    dataSourceRemoved: false,
    dataSourceKept: true,
    refreshStopped: stopRefresh === true,
    dataRemoved: deleteData === true,
    detached: true,
    note,
  }
}

/**
 * Purge a data source that no dashboard uses any more (a detached source left
 * behind by an earlier "keep" answer). Refuses to touch an attached source.
 */
export async function purgeDataSource({ store, refresher, dataSourceId }) {
  const source = store.dataSource(dataSourceId)
  if (source === undefined) return { ok: false, error: `unknown dataSourceId "${dataSourceId}"; call dashboard_list` }
  const attached = store.dashboardsOf(dataSourceId)
  if (attached.length > 0) {
    return {
      ok: false,
      error: `data source "${dataSourceId}" is still used by ${attached.map((dashboard) => `"${dashboard.title}"`).join(', ')}; delete those dashboards instead`,
    }
  }
  const inFlight = typeof refresher?.running?.includes === 'function' && refresher.running.includes(dataSourceId)
  await store.mutate((state) => { delete state.dataSources[dataSourceId] })
  await store.retireSource(dataSourceId)
  if (inFlight) {
    void refresher.settled(dataSourceId).then(() => store.retireSource(dataSourceId)).catch(() => {})
  }
  return { ok: true, deleted: dataSourceId, dataSourceId, dataSourceRemoved: true, title: KIND_LABELS[source.kind] ?? source.kind }
}
