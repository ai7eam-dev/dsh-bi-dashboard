// The panel: dashboard tabs, the card grid, and the polling loop that keeps both
// in sync with the host.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChartCard } from './ChartCard.jsx'
import { CSS, STYLE_ID } from './styles.js'
import { readTheme, watchTheme } from './theme.js'

const POLL_MS = 4000

async function postJSON(path, body = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

function useStyles() {
  useEffect(() => {
    let element = document.getElementById(STYLE_ID)
    const owned = element === null
    if (element === null) {
      element = document.createElement('style')
      element.id = STYLE_ID
      element.textContent = CSS
      document.head.appendChild(element)
    }
    return () => {
      if (owned) element?.remove()
    }
  }, [])
}

function useTheme() {
  const [theme, setTheme] = useState(() => readTheme())
  useEffect(() => watchTheme(setTheme), [])
  return theme
}

function freshness(status, t) {
  if (typeof status.lastOkAt !== 'number') return t('freshness.never')
  const age = Date.now() - status.lastOkAt
  if (age < 60_000) return t('freshness.justNow')
  if (age < 3_600_000) return t('freshness.minutes', { count: Math.floor(age / 60_000) })
  if (age < 86_400_000) return t('freshness.hours', { count: Math.floor(age / 3_600_000) })
  return t('freshness.days', { count: Math.floor(age / 86_400_000) })
}

function nextRun(status, t) {
  if (typeof status.nextRunAt !== 'number') return ''
  const when = new Date(status.nextRunAt)
  const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
  return t('freshness.next', { time })
}

function EmptyState({ t }) {
  const [copied, setCopied] = useState(false)
  const prompt = t('empty.body')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* clipboard blocked: the text is on screen anyway */ }
  }
  return (
    <div className="bid-empty-state">
      <svg className="bid-empty-art" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
        <rect x="8" y="34" width="8" height="18" rx="2" fill="currentColor" opacity=".25" />
        <rect x="20" y="24" width="8" height="28" rx="2" fill="currentColor" opacity=".45" />
        <rect x="32" y="14" width="8" height="38" rx="2" fill="currentColor" opacity=".7" />
        <path d="M44 40V18h8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M44 32h8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
      </svg>
      <div className="bid-empty-title">{t('empty.title')}</div>
      <div className="bid-empty-body">{prompt}</div>
      <button type="button" className="bid-btn" onClick={() => void copy()}>
        {copied ? t('empty.copied') : t('empty.copy')}
      </button>
      <div className="bid-empty-hint">{t('empty.hint')}</div>
    </div>
  )
}

/** First paint before the host answers: keep the layout, drop the content. */
function Skeleton({ t }) {
  return (
    <div className="bid-root" aria-busy="true" aria-label={t('title')}>
      <div className="bid-header">
        <div className="bid-tabs">
          <span className="bid-skel bid-skel-tab" />
          <span className="bid-skel bid-skel-tab" style={{ width: 84 }} />
        </div>
        <span className="bid-skel bid-skel-btn" />
      </div>
      <div className="bid-body">
        <div className="bid-grid">
          {[8, 4, 6, 6].map((span, index) => (
            <div key={index} className="bid-cell" style={{ '--bid-span': span }}>
              <div className="bid-card">
                <span className="bid-skel bid-skel-title" />
                <span className="bid-skel bid-skel-chart" style={{ height: index === 0 ? 168 : 128 }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Panel({ t, onMounted }) {
  useStyles()
  const theme = useTheme()
  const [view, setView] = useState(null)
  const [error, setError] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  const reported = useRef(false)

  // Liveness probe: tell the host the panel really mounted (see src/client/index.jsx).
  useEffect(() => {
    if (reported.current || typeof onMounted !== 'function') return
    reported.current = true
    try { onMounted() } catch { /* never break the panel for a probe */ }
  })

  const tick = useCallback(async () => {
    try {
      const result = await postJSON('api/bi-dashboard/state')
      if (!mounted.current) return
      if (result.ok !== true) {
        setError(result.error ?? 'unknown error')
        return
      }
      setError(null)
      setView(result.view)
    } catch (cause) {
      if (mounted.current) setError(String(cause?.message ?? cause))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void tick()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void tick()
    }, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      mounted.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tick])

  const dashboards = view?.dashboards ?? []

  // Follow the agent's "open this board" request, then acknowledge it.
  useEffect(() => {
    const focus = view?.focus
    if (focus === null || focus === undefined) return
    if (dashboards.some((d) => d.id === focus.dashboardId)) setActiveId(focus.dashboardId)
    void postJSON('api/bi-dashboard/focus', { dashboardId: null }).catch(() => {})
  }, [view?.focus, dashboards])

  useEffect(() => {
    if (dashboards.length === 0) { setActiveId(null); return }
    if (activeId === null || !dashboards.some((d) => d.id === activeId)) setActiveId(dashboards[0].id)
  }, [dashboards, activeId])

  const active = useMemo(
    () => dashboards.find((d) => d.id === activeId) ?? dashboards[0] ?? null,
    [dashboards, activeId],
  )

  const refresh = async () => {
    if (active === null) return
    setBusy(true)
    try {
      await postJSON('api/bi-dashboard/refresh', { dashboardId: active.id })
      await tick()
    } catch (cause) {
      setError(String(cause?.message ?? cause))
    } finally {
      setBusy(false)
    }
  }

  if (view === null) {
    return error === null
      ? <Skeleton t={t} />
      : <div className="bid-root"><div className="bid-error">{t('error.load', { message: error })}</div></div>
  }

  const onTabKeyDown = (event) => {
    if (dashboards.length === 0) return
    const index = dashboards.findIndex((d) => d.id === activeId)
    const last = dashboards.length - 1
    let next = null
    if (event.key === 'ArrowRight') next = index < 0 ? 0 : (index + 1) % dashboards.length
    else if (event.key === 'ArrowLeft') next = index <= 0 ? last : index - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === null) return
    event.preventDefault()
    setActiveId(dashboards[next].id)
  }

  return (
    <div className="bid-root">
      <div className="bid-header">
        <div className="bid-tabs" role="tablist" aria-label={t('title')} onKeyDown={onTabKeyDown}>
          {dashboards.map((dashboard) => (
            <button
              key={dashboard.id}
              type="button"
              role="tab"
              className="bid-tab"
              aria-selected={active !== null && dashboard.id === active.id}
              tabIndex={active !== null && dashboard.id === active.id ? 0 : -1}
              title={dashboard.title}
              onClick={() => setActiveId(dashboard.id)}
            >
              {dashboard.title}
            </button>
          ))}
        </div>
        {dashboards.length > 0 && (
          <div className="bid-actions">
            <button type="button" className="bid-btn" onClick={() => void refresh()} disabled={busy || active === null}>
              {busy ? t('actions.refreshing') : t('actions.refresh')}
            </button>
          </div>
        )}
      </div>

      {active !== null && (
        <div className="bid-meta">
          <span className="bid-badge">{t(`source.${active.source?.kind ?? 'file'}`)}</span>
          <span className={active.status.stale ? 'bid-warn' : ''}>{freshness(active.status, t)}</span>
          {active.status.rows > 0 && <span>{t('card.rows', { count: active.status.rows })}</span>}
          {nextRun(active.status, t) !== '' && <span>{nextRun(active.status, t)}</span>}
          {active.status.lastError !== null && (
            <span className="bid-danger" title={active.status.lastError}>{t('status.error')}</span>
          )}
        </div>
      )}

      {error !== null && <div className="bid-error">{t('error.load', { message: error })}</div>}

      <div className="bid-body" role="tabpanel" aria-label={active?.title ?? t('title')}>
        {dashboards.length === 0 ? <EmptyState t={t} /> : (
          <div className="bid-grid">
            {(active?.cards ?? []).map((card) => (
              <div key={card.id} className="bid-cell" style={{ '--bid-span': card.layout?.w ?? 6 }}>
                <ChartCard card={card} theme={theme} t={t} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
