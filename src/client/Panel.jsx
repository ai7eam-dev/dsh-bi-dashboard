// The panel: dashboard tabs, the card grid, and the polling loop that keeps both
// in sync with the host.
//
// Interaction state lives here (not in the cards): per-dashboard filter values
// written by card clicks/brush, and per-card control selections. Both are sent
// with every poll, so the server always compiles the data the user is looking
// at — and a background refresh never snaps the view back to "unfiltered".
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChartCard } from './ChartCard.jsx'
import { CSS, STYLE_ID } from './styles.js'
import { readTheme, watchTheme } from './theme.js'
import { addMonths, monthMatrix, parseIsoDate, startOfMonth, todayIso } from './date.js'

const POLL_MS = 4000
const INTERACTION_KEY = 'bid-interactions:v1'

/** Filter/control state survives a reload (Metabase "remembers last filters"). */
function readInteractions() {
  try {
    const raw = window.localStorage.getItem(INTERACTION_KEY)
    if (raw === null) return { filters: {}, controls: {} }
    const parsed = JSON.parse(raw)
    return {
      filters: parsed?.filters !== null && typeof parsed?.filters === 'object' ? parsed.filters : {},
      controls: parsed?.controls !== null && typeof parsed?.controls === 'object' ? parsed.controls : {},
    }
  } catch {
    return { filters: {}, controls: {} }
  }
}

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

function filterLabel(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    const from = value.from ?? ''
    const to = value.to ?? ''
    return `${from} ~ ${to}`
  }
  return Array.isArray(value) ? value.join(' / ') : String(value)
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

function isEmptyFilterValue(value) {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') return !value.from && !value.to
  return false
}

/** A checkbox dropdown for a multi-select dashboard filter. */
function MultiFilter({ widget, value, onChange, t }) {
  const [open, setOpen] = React.useState(false)
  const selected = Array.isArray(value) ? value.map(String) : []
  const options = Array.isArray(widget.options) ? widget.options : []
  const label = widget.label ?? widget.id
  return (
    <div className="bid-widget">
      <span className="bid-widget-label">{label}{widget.required === true && <i className="bid-required">*</i>}</span>
      <div className="bid-multi">
        <button type="button" className="bid-widget-select" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
          {selected.length === 0 ? t('filters.all') : selected.length <= 2 ? selected.join(' / ') : `${selected[0]} 等 ${selected.length} 项`}
          <span className="bid-caret" aria-hidden="true">▾</span>
        </button>
        {open && (
          <div className="bid-multi-pop" role="listbox" aria-multiselectable="true">
            {options.length === 0 && <span className="bid-control-empty">{t('controls.empty')}</span>}
            {options.map((option) => {
              const key = String(option)
              const checked = selected.includes(key)
              return (
                <label key={key} className="bid-multi-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked ? selected.filter((entry) => entry !== key) : [...selected, key]
                      onChange(next.length === 0 ? null : next)
                    }}
                  />
                  {key}
                </label>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A self-drawn date field: 26px control, a calendar popover, and the same
 * geometry as the select widgets next to it. The host <input type="date">
 * brings its own locale, size and focus ring, which read as a different
 * component — this keeps one control language across the filter bar.
 */
function DateField({ value, placeholder, ariaLabel, onChange, t }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(() => startOfMonth(parseIsoDate(value) ?? new Date()))
  const rootRef = useRef(null)
  const selected = typeof value === 'string' ? value : ''
  const today = todayIso()

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const toggle = () => {
    if (!open) setView(startOfMonth(parseIsoDate(selected) ?? new Date()))
    setOpen((current) => !current)
  }
  const pick = (iso) => {
    onChange(iso)
    setOpen(false)
  }

  const cells = monthMatrix(view.getFullYear(), view.getMonth())
  const weekdays = t('date.weekdays').split(',')

  return (
    <div className="bid-date" ref={rootRef}>
      <button
        type="button"
        className="bid-date-btn"
        data-empty={selected === '' ? 'true' : undefined}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <svg className="bid-date-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <rect x="2" y="3.2" width="12" height="10.8" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <path d="M2 6.6h12M5.6 1.9v2.4M10.4 1.9v2.4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <span className="bid-date-text">{selected === '' ? placeholder : selected}</span>
      </button>
      {open && (
        <div className="bid-date-pop" role="dialog" aria-label={ariaLabel}>
          <div className="bid-cal-head">
            <button type="button" className="bid-cal-nav" data-nav="prev" aria-label={t('date.prev')} onClick={() => setView((current) => addMonths(current, -1))}>‹</button>
            <span className="bid-cal-title">{t('date.monthTitle', { year: view.getFullYear(), month: view.getMonth() + 1 })}</span>
            <button type="button" className="bid-cal-nav" data-nav="next" aria-label={t('date.next')} onClick={() => setView((current) => addMonths(current, 1))}>›</button>
          </div>
          <div className="bid-cal-week">
            {weekdays.map((name) => <span key={name}>{name}</span>)}
          </div>
          <div className="bid-cal-grid">
            {cells.map((cell) => (
              <button
                key={cell.iso}
                type="button"
                className="bid-cal-day"
                data-iso={cell.iso}
                data-outside={cell.outside ? 'true' : undefined}
                data-today={cell.iso === today ? 'true' : undefined}
                aria-selected={cell.iso === selected}
                aria-label={cell.iso}
                onClick={() => pick(cell.iso)}
              >
                {cell.day}
              </button>
            ))}
          </div>
          <div className="bid-cal-foot">
            <button type="button" className="bid-cal-action" onClick={() => pick(today)}>{t('date.today')}</button>
            <button type="button" className="bid-cal-action" data-muted="true" onClick={() => { onChange(null); setOpen(false) }}>{t('date.clear')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** One declarative dashboard filter widget. */
function FilterWidget({ widget, value, onChange, t }) {
  const label = widget.label ?? widget.id
  const required = widget.required === true ? <i className="bid-required">*</i> : null
  if (widget.type === 'multi') {
    return <MultiFilter widget={widget} value={value} onChange={onChange} t={t} />
  }
  if (widget.type === 'date') {
    const current = typeof value === 'string' ? value : (typeof value?.from === 'string' ? value.from : '')
    return (
      <div className="bid-widget">
        <span className="bid-widget-label">{label}{required}</span>
        <DateField
          value={current}
          placeholder={t('date.placeholder')}
          ariaLabel={label}
          t={t}
          onChange={(next) => onChange(next === null || next === '' ? null : next)}
        />
      </div>
    )
  }
  if (widget.type === 'date-range') {
    const range = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    return (
      <div className="bid-widget">
        <span className="bid-widget-label">{label}{required}</span>
        <div className="bid-widget-range">
          <DateField
            value={typeof range.from === 'string' ? range.from : ''}
            placeholder={t('date.from')}
            ariaLabel={t('date.fromLabel', { label })}
            t={t}
            onChange={(next) => {
              const value2 = { from: next ?? undefined, to: range.to }
              onChange(isEmptyFilterValue(value2) ? null : value2)
            }}
          />
          <span className="bid-range-sep" aria-hidden="true" />
          <DateField
            value={typeof range.to === 'string' ? range.to : ''}
            placeholder={t('date.to')}
            ariaLabel={t('date.toLabel', { label })}
            t={t}
            onChange={(next) => {
              const value2 = { from: range.from, to: next ?? undefined }
              onChange(isEmptyFilterValue(value2) ? null : value2)
            }}
          />
        </div>
      </div>
    )
  }
  const options = Array.isArray(widget.options) ? widget.options : []
  return (
    <div className="bid-widget">
      <span className="bid-widget-label">{label}{required}</span>
      <select
        className="bid-widget-select"
        value={value === null || value === undefined ? '' : String(Array.isArray(value) ? value[0] ?? '' : value)}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">{t('filters.all')}</option>
        {options.map((option) => <option key={String(option)} value={String(option)}>{String(option)}</option>)}
      </select>
    </div>
  )
}

/** Cards in render order: groups first (dashboard.groups order), then original. */
function orderedCards(dashboard) {
  const cards = Array.isArray(dashboard.cards) ? dashboard.cards : []
  const groups = Array.isArray(dashboard.groups) ? dashboard.groups : []
  if (groups.length === 0) return cards
  const index = new Map(groups.map((group, position) => [group, position]))
  return cards
    .map((card, position) => ({ card, position, rank: card.group === undefined || !index.has(card.group) ? (card.group === undefined ? -1 : groups.length) : index.get(card.group) }))
    .sort((a, b) => a.rank - b.rank || a.position - b.position)
    .map((entry) => entry.card)
}

export function Panel({ t, onMounted }) {
  useStyles()
  const theme = useTheme()
  const [view, setView] = useState(null)
  const [error, setError] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const [busy, setBusy] = useState(false)
  // filters: { dashboardId: { filterKey: value } }
  // controls: { dashboardId: { cardId: { controlId: value } } }
  // Both survive a page reload through localStorage (Metabase remembers filters).
  const [initialInteractions] = useState(readInteractions)
  const [filters, setFilters] = useState(initialInteractions.filters)
  const [controls, setControls] = useState(initialInteractions.controls)
  const [fullscreen, setFullscreen] = useState(false)
  const rootRef = useRef(null)
  const filtersRef = useRef(filters)
  const controlsRef = useRef(controls)
  filtersRef.current = filters
  controlsRef.current = controls
  const mounted = useRef(true)
  const reported = useRef(false)

  // Liveness probe: tell the host the panel really mounted (see src/client/index.jsx).
  useEffect(() => {
    if (reported.current || typeof onMounted !== 'function') return
    reported.current = true
    try { onMounted() } catch { /* never break the panel for a probe */ }
  })

  const tick = useCallback(async (override) => {
    try {
      const result = await postJSON('api/bi-dashboard/state', {
        filters: override?.filters ?? filtersRef.current,
        controls: override?.controls ?? controlsRef.current,
      })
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

  // Persist declared filter values and control selections.
  useEffect(() => {
    try {
      window.localStorage.setItem(INTERACTION_KEY, JSON.stringify({ filters, controls }))
    } catch { /* private mode: state still works for this page */ }
  }, [filters, controls])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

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

  // Seed control defaults once the first view arrives.
  useEffect(() => {
    if (view === null) return
    const next = { ...controlsRef.current }
    let changed = false
    for (const dashboard of view.dashboards) {
      for (const card of dashboard.cards) {
        if (!Array.isArray(card.controls) || card.controls.length === 0) continue
        const cardState = { ...(next[dashboard.id]?.[card.id] ?? {}) }
        for (const control of card.controls) {
          const id = control.id ?? control.field
          if (cardState[id] === undefined && control.defaultValue !== undefined) {
            cardState[id] = control.defaultValue
            changed = true
          }
        }
        next[dashboard.id] = { ...(next[dashboard.id] ?? {}), [card.id]: cardState }
      }
    }
    if (changed) {
      setControls(next)
      void tick({ controls: next })
    }
  }, [view])

  // Seed declared dashboard-filter defaults the same way card controls are seeded.
  useEffect(() => {
    if (view === null) return
    const next = { ...filtersRef.current }
    let changed = false
    for (const dashboard of view.dashboards) {
      if (!Array.isArray(dashboard.filterWidgets) || dashboard.filterWidgets.length === 0) continue
      const dashboardState = { ...(next[dashboard.id] ?? {}) }
      for (const widget of dashboard.filterWidgets) {
        if (widget?.id !== undefined && widget.defaultValue !== undefined && dashboardState[widget.id] === undefined) {
          dashboardState[widget.id] = widget.defaultValue
          changed = true
        }
      }
      if (Object.keys(dashboardState).length > 0) next[dashboard.id] = dashboardState
    }
    if (changed) {
      filtersRef.current = next
      setFilters(next)
      void tick({ filters: next })
    }
  }, [view])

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

  const applyFilters = useCallback((dashboardId, nextValues) => {
    const next = { ...filtersRef.current }
    if (nextValues === null || Object.keys(nextValues).length === 0) delete next[dashboardId]
    else next[dashboardId] = nextValues
    setFilters(next)
    filtersRef.current = next
    void tick({ filters: next })
  }, [tick])

  /** Click / brush from a card: write (or toggle) a dashboard-level filter. */
  const onCardAction = useCallback((dashboardId, action, value) => {
    if (typeof action?.openUrl === 'string' && action.openUrl !== '' && value !== null && value !== undefined) {
      const url = action.openUrl.replace(/\{\{\s*[^}]+\s*\}\}/g, () => encodeURIComponent(String(value)))
      try { window.open(url, '_blank', 'noopener,noreferrer') } catch { /* popup blocked */ }
      if (action.set?.dashboardFilter === undefined) return
    }
    const key = action?.set?.dashboardFilter
    if (typeof key !== 'string' || key === '') return
    const current = { ...(filtersRef.current[dashboardId] ?? {}) }
    if (value === null || value === undefined || value === '') {
      delete current[key]
    } else if (typeof value === 'object') {
      current[key] = value
    } else if (current[key] !== undefined && String(current[key]) === String(value) && action.clearOnReselect !== false) {
      delete current[key]
    } else {
      current[key] = value
    }
    applyFilters(dashboardId, current)
  }, [applyFilters])

  /** Control click: remember the selection and re-query immediately. */
  const onControlChange = useCallback((dashboardId, card, control, value) => {
    const id = control.id ?? control.field
    const next = {
      ...controlsRef.current,
      [dashboardId]: {
        ...(controlsRef.current[dashboardId] ?? {}),
        [card.id]: { ...(controlsRef.current[dashboardId]?.[card.id] ?? {}), [id]: value },
      },
    }
    if (value === null || value === undefined) delete next[dashboardId][card.id][id]
    setControls(next)
    controlsRef.current = next
    void tick({ controls: next })
  }, [tick])

  /** Declared filter widget changed. */
  const setDeclaredFilter = useCallback((dashboardId, widgetId, value) => {
    const current = { ...(filtersRef.current[dashboardId] ?? {}) }
    // Keep an explicit null so the default-value seeding does not snap the
    // widget back when the user picks 「全部」; the server drops null filters.
    current[widgetId] = isEmptyFilterValue(value) ? null : value
    applyFilters(dashboardId, current)
  }, [applyFilters])

  /**
   * Reset every filter and control on the active dashboard.
   *
   * Declared filter widgets are written as explicit `null` values, not deleted:
   * null means "全部 / no filter" and also tells the default-value seeding to
   * stay away, so clearing filters does not snap the first widget back to its
   * defaultValue (the old bug looked like a random jump to one option).
   */
  const resetDashboard = useCallback(() => {
    if (active === null) return
    const nextControls = { ...controlsRef.current }
    delete nextControls[active.id]
    controlsRef.current = nextControls
    setControls(nextControls)
    const widgets = Array.isArray(active.filterWidgets) ? active.filterWidgets : []
    if (widgets.length === 0) {
      applyFilters(active.id, null)
      return
    }
    const cleared = {}
    for (const widget of widgets) cleared[widget.id] = null
    applyFilters(active.id, cleared)
  }, [active, applyFilters])

  const toggleFullscreen = useCallback(() => {
    const element = rootRef.current
    if (document.fullscreenElement !== null) {
      document.exitFullscreen?.().catch(() => {})
      return
    }
    element?.requestFullscreen?.().catch(() => {})
  }, [])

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

  const activeFilters = active === null ? {} : (filters[active.id] ?? {})
  const filterWidgets = active !== null && Array.isArray(active.filterWidgets) ? active.filterWidgets : []
  const widgetIds = new Set(filterWidgets.map((widget) => widget.id))
  const filterEntries = Object.entries(activeFilters).filter(([key]) => !widgetIds.has(key))
  const cards = active === null ? [] : orderedCards(active)

  return (
    <div className="bid-root" ref={rootRef}>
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
            <button type="button" className="bid-btn" onClick={toggleFullscreen} title={t('actions.fullscreen')}>
              {fullscreen ? t('actions.exitFullscreen') : t('actions.fullscreen')}
            </button>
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

      {filterWidgets.length > 0 && (
        <div className="bid-widgets" aria-label={t('filters.widgets')}>
          <span className="bid-widgets-label">{t('filters.widgets')}</span>
          {filterWidgets.map((widget) => (
            <FilterWidget
              key={widget.id}
              widget={widget}
              value={activeFilters[widget.id]}
              t={t}
              onChange={(value) => setDeclaredFilter(active.id, widget.id, value)}
            />
          ))}
          {(Object.values(activeFilters).some((value) => !isEmptyFilterValue(value))
            || Object.keys(controlsRef.current[active.id] ?? {}).length > 0) && (
            <button type="button" className="bid-filter-clear" onClick={resetDashboard}>{t('filters.reset')}</button>
          )}
        </div>
      )}

      {filterEntries.length > 0 && (
        <div className="bid-filters" aria-label={t('filters.active')}>
          <span className="bid-filters-label">{t('filters.active')}</span>
          {filterEntries.map(([key, value]) => (
            <button
              key={key}
              type="button"
              className="bid-filter-chip"
              title={t('filters.remove')}
              onClick={() => {
                const next = { ...activeFilters }
                delete next[key]
                applyFilters(active.id, next)
              }}
            >
              <span className="bid-filter-key">{key}</span>
              <span className="bid-filter-value">{filterLabel(value)}</span>
              <span className="bid-filter-x" aria-hidden="true">×</span>
            </button>
          ))}
          <button type="button" className="bid-filter-clear" onClick={() => applyFilters(active.id, null)}>{t('filters.clearAll')}</button>
        </div>
      )}

      {error !== null && <div className="bid-error">{t('error.load', { message: error })}</div>}

      <div className="bid-body" role="tabpanel" aria-label={active?.title ?? t('title')}>
        {dashboards.length === 0 ? <EmptyState t={t} /> : (
          <div className="bid-grid">
            {cards.map((card, index) => {
              const previous = index > 0 ? cards[index - 1] : undefined
              const showGroup = card.group !== undefined && (previous === undefined || previous.group !== card.group)
              return (
                <React.Fragment key={card.id}>
                  {showGroup && (
                    <div className="bid-group" style={{ gridColumn: '1 / -1' }} role="separator">
                      {card.group}
                    </div>
                  )}
                  <div className="bid-cell" style={{ '--bid-span': card.layout?.w ?? 6 }}>
                    <ChartCard
                      card={card}
                      theme={theme}
                      t={t}
                      dashboardId={active.id}
                      controlValues={controls[active.id]?.[card.id]}
                      onControlChange={(target, control, value) => onControlChange(active.id, target, control, value)}
                      onCardAction={(target, action, value) => onCardAction(active.id, action, value)}
                    />
                  </div>
                </React.Fragment>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
