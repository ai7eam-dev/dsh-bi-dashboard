// One card: the chart canvas, or a table / KPI / note / custom renderer, plus
// the in-card controls and the click/brush actions that drive dashboard filters.
import React, { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart } from 'echarts/charts'
import {
  AxisPointerComponent, BrushComponent, DataZoomComponent, GraphicComponent, GridComponent,
  LegendComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TitleComponent,
  ToolboxComponent, TooltipComponent, VisualMapComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { buildOption, donutGeometry, metricDisplayLabel, metricLabel, metricMeta } from './presets.js'
import { formatNumber } from './theme.js'
import { TableView } from './table.jsx'
import { PivotView } from './pivot.jsx'
import { MarkdownBody } from './markdown.jsx'
import { formatCellValue, sparklinePoints, valueColorFor } from './dynamic.js'

echarts.use([
  BarChart, LineChart, PieChart, ScatterChart, HeatmapChart,
  FunnelChart, GaugeChart, TreemapChart, RadarChart,
  GridComponent, LegendComponent, TooltipComponent, VisualMapComponent,
  MarkAreaComponent, MarkLineComponent, MarkPointComponent, GraphicComponent,
  DataZoomComponent, BrushComponent, ToolboxComponent, TitleComponent, AxisPointerComponent,
  SVGRenderer,
])

/** The value a click on a chart series should publish as a dashboard filter. */
function clickValue(card, params, data) {
  const action = (card.actions ?? []).find((entry) => ['rowClick', 'seriesClick', 'pointClick', 'barClick'].includes(entry.on))
  if (action === undefined) return undefined
  const dimensions = data?.dimensions ?? []
  const field = action.field
  if (field !== undefined && dimensions.includes(field)) {
    if (dimensions.indexOf(field) === 1 && params.seriesName !== undefined) return params.seriesName
    if (dimensions.indexOf(field) === 0) return params.name
  }
  if (action.valueFrom === 'series') return params.seriesName
  if (action.valueFrom === 'x') return params.name
  if (action.valueFrom === 'y') return Array.isArray(params.value) ? params.value[1] : params.value
  if (params.data !== null && typeof params.data === 'object' && params.data.name !== undefined) return params.data.name
  if (params.name !== undefined && params.name !== '') return params.name
  return Array.isArray(params.value) ? params.value[0] : params.value
}

/** Category labels for a brush event, from the x axis the chart actually drew. */
function brushRange(instance, params) {
  const area = params?.areas?.[0]
  if (area === undefined) return null
  let range = area.coordRange
  if (Array.isArray(range) && Array.isArray(range[0])) range = range[0]
  if (!Array.isArray(range) || range.length < 2) return null
  let [fromIndex, toIndex] = range
  if (!Number.isFinite(fromIndex) || !Number.isFinite(toIndex)) return null
  if (fromIndex > toIndex) [fromIndex, toIndex] = [toIndex, fromIndex]
  let categories = []
  try {
    const option = instance.getOption()
    const axis = Array.isArray(option?.xAxis) ? option.xAxis[0] : option?.xAxis
    categories = Array.isArray(axis?.data) ? axis.data : []
  } catch { /* no axis data: report indices */ }
  if (categories.length === 0) return { from: fromIndex, to: toIndex }
  const start = Math.max(0, Math.floor(fromIndex))
  const end = Math.min(categories.length - 1, Math.ceil(toIndex))
  return { from: categories[start], to: categories[end] }
}

/** Serialise an option for change detection; functions become a marker. */
function optionSignature(value) {
  try {
    return JSON.stringify(value, (_key, entry) => (typeof entry === 'function' ? '[fn]' : entry))
  } catch {
    return String(Math.random())
  }
}

function EChart({ option, card, data, theme, overlay, onAction, onClearBrush, instanceRef }) {
  const element = useRef(null)
  const chart = useRef(null)
  const latest = useRef({ card, data, onAction })
  latest.current = { card, data, onAction }
  const lastSignature = useRef(null)

  useEffect(() => {
    if (element.current === null) return undefined
    const instance = echarts.init(element.current, null, { renderer: 'svg' })
    chart.current = instance
    if (instanceRef !== undefined) instanceRef.current = instance
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => instance.resize())
      : null
    observer?.observe(element.current)

    // Handlers read through `latest`, so a 4s poll that only changes object
    // identity does not detach them (and does not reset an active brush).
    const onClick = (params) => {
      const current = latest.current
      if (typeof current.onAction !== 'function') return
      const action = (current.card.actions ?? []).find((entry) => ['rowClick', 'seriesClick', 'pointClick', 'barClick'].includes(entry.on))
      if (action === undefined) return
      const value = clickValue(current.card, params, current.data)
      if (value !== undefined && value !== null && value !== '') current.onAction(action, value)
    }
    const onBrush = (params) => {
      const current = latest.current
      if (typeof current.onAction !== 'function') return
      const brushAction = (current.card.actions ?? []).find((entry) => entry.on === 'brush')
      const range = brushRange(instance, params)
      if (brushAction !== undefined) current.onAction(brushAction, range)
      else if (current.card.brush !== undefined) current.onAction({ on: 'brush', field: current.card.brush.field, set: current.card.brush.set }, range)
    }
    instance.on('click', onClick)
    instance.on('brushEnd', onBrush)
    return () => {
      observer?.disconnect()
      instance.off('click', onClick)
      instance.off('brushEnd', onBrush)
      instance.dispose()
      chart.current = null
      if (instanceRef !== undefined) instanceRef.current = null
    }
  }, [])

  useEffect(() => {
    const instance = chart.current
    if (instance === null || instance === undefined) return
    if (option === null) {
      instance.clear()
      lastSignature.current = null
      return
    }
    const signature = optionSignature({ option, brush: card.brush ?? null, actions: card.actions ?? null })
    if (signature === lastSignature.current) return
    lastSignature.current = signature
    // Brush is opt-in per card; the global cursor makes dragging start a
    // selection without requiring the toolbox.
    const brushAction = (card.actions ?? []).find((entry) => entry.on === 'brush')
    const brush = card.brush !== undefined ? card.brush : (brushAction === undefined ? undefined : { type: 'lineX' })
    let next = option
    if (brush !== undefined) {
      next = {
        ...option,
        brush: {
          xAxisIndex: 0,
          brushType: brush.type ?? 'lineX',
          brushMode: 'single',
          throttleType: 'debounce',
          throttleDelay: 250,
          ...(option.brush ?? {}),
        },
      }
    }
    instance.setOption(next, { notMerge: true })
    if (brush !== undefined) {
      try {
        instance.dispatchAction({ type: 'takeGlobalCursor', key: 'brush', brushOption: { brushType: brush.type ?? 'lineX' } })
      } catch { /* older echarts: brush stays toolbox-only */ }
    }
  }, [option, card])

  return (
    <div className="bid-canvas-wrap" style={{ '--bid-h': card.layout?.h ?? 4 }}>
      <div className="bid-canvas" ref={element} style={{ height: '100%' }} role="img" />
      {overlay}
      {onClearBrush !== undefined && (
        <button
          type="button"
          className="bid-brush-clear"
          title="清除选区"
          onClick={() => {
            try {
              chart.current?.dispatchAction({ type: 'brush', areas: [] })
            } catch { /* the filter still clears even if the visual does not */ }
            onClearBrush()
          }}
        >
          清除选区
        </button>
      )}
    </div>
  )
}

/** The number in a donut's hole, positioned with the same geometry as the ring. */
function DonutTotal({ card, data, theme }) {
  const geometry = donutGeometry(card.layout)
  const total = (data.rows ?? []).reduce((sum, row) => sum + (Number(row[data.metrics?.[0]]) || 0), 0)
  if (!Number.isFinite(total) || total === 0) return null
  const meta = metricMeta(data, 0)
  const format = meta.format ?? card?.query?.valueFormat
  const text = format === undefined ? formatNumber(total, theme.locale) : formatCellValue(total, format, theme.locale)
  return (
    <div
      className="bid-donut-total"
      style={{ left: geometry.center[0], top: geometry.center[1] }}
      aria-hidden="true"
    >
      {text}
    </div>
  )
}

function KpiView({ data, card, theme }) {
  const query = card?.query ?? {}
  const metrics = data.metrics ?? []
  const row = (data.rows ?? [])[0] ?? {}
  const trend = data.trend
  // A colour rule keyed by the metric's label (or its aggregated key) colours the
  // big number itself: "sign" = 涨绿跌红, any other string is a colour token.
  const colorMap = { ...(query.colorMap ?? {}), ...(card?.colorMap ?? {}) }
  return (
    <div className="bid-kpi">
      {metrics.map((metric, index) => {
        const meta = metricMeta(data, index)
        const baseLabel = metricLabel(metric, theme.locale)
        // The unit belongs in the label once; the number itself stays raw.
        const label = metricDisplayLabel(metric, data, index, theme.locale)
        const format = meta.format ?? query.valueFormat
        const showNumber = (value) => (format === undefined ? formatNumber(value, theme.locale) : formatCellValue(value, format, theme.locale))
        const valueColor = valueColorFor(colorMap[baseLabel] ?? colorMap[metric], row[metric], theme)
        const series = trend?.series?.find((entry) => entry.key === metric) ?? trend?.series?.[index]
        const values = (series?.values ?? []).filter((value) => typeof value === 'number')
        const last = values.length > 0 ? values[values.length - 1] : undefined
        const previous = values.length > 1 ? values[values.length - 2] : undefined
        const delta = last !== undefined && previous !== undefined ? last - previous : undefined
        const percent = delta !== undefined && previous !== 0 ? delta / Math.abs(previous) : undefined
        const direction = delta === undefined || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down'
        const spark = values.length > 1 ? sparklinePoints(values, 92, 22) : null
        return (
          <div className="bid-kpi-item" key={metric}>
            <div className="bid-kpi-value" style={valueColor === undefined ? undefined : { color: valueColor }}>
              {showNumber(row[metric])}
            </div>
            <div className="bid-kpi-label">
              {label}
              {delta !== undefined && (
                <span className="bid-kpi-delta" data-dir={direction}>
                  {direction === 'up' ? '▲' : direction === 'down' ? '▼' : '・'}
                  {percent !== undefined ? formatCellValue(percent, '+0.0%', theme.locale) : `${delta > 0 ? '+' : ''}${formatNumber(delta, theme.locale)}`}
                </span>
              )}
            </div>
            {spark !== null && (
              <svg className="bid-kpi-spark" width="92" height="22" viewBox="0 0 92 22" aria-hidden="true">
                <polyline
                  points={spark.points}
                  fill="none"
                  stroke={direction === 'down' ? theme.down : theme.up}
                  strokeWidth={1.3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
        )
      })}
    </div>
  )
}

function safeName(name) {
  return String(name ?? 'card').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || 'card'
}

function downloadHref(filename, href) {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

function csvCell(value) {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** Turn the live SVG chart into a real PNG before download. */
async function svgToPng(svg, instance, theme) {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = reject
      image.src = url
    })
    const width = Math.max(1, image.naturalWidth || instance?.getWidth?.() || 640)
    const height = Math.max(1, image.naturalHeight || instance?.getHeight?.() || 360)
    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const context = canvas.getContext('2d')
    if (context === null) return undefined
    context.fillStyle = theme.bg || '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function chartPngHref(instance, theme) {
  if (instance === null || instance === undefined) return undefined
  let svg
  if (typeof instance.renderToSVGString === 'function') {
    svg = instance.renderToSVGString()
  } else {
    // With the SVG renderer getDataURL() hands back an SVG data URL; decode it,
    // because a file called .png must actually be a PNG.
    const href = instance.getDataURL?.()
    if (typeof href === 'string' && href.startsWith('data:image/svg+xml')) {
      const comma = href.indexOf(',')
      const meta = href.slice(0, comma)
      const body = href.slice(comma + 1)
      try {
        svg = meta.includes(';base64') ? atob(body) : decodeURIComponent(body)
      } catch {
        svg = undefined
      }
    } else if (typeof href === 'string' && href.startsWith('data:image/png')) {
      return href
    }
  }
  if (typeof svg !== 'string' || svg === '') return undefined
  return svgToPng(svg, instance, theme)
}

function downloadCSV(card, data, locale) {
  const columns = Array.isArray(data.columns) && data.columns.length > 0
    ? data.columns
    : [
        ...(data.dimensions ?? []).map((name) => ({ name, kind: 'dimension' })),
        ...(data.metrics ?? []).map((name) => ({ name, kind: 'metric' })),
      ]
  // CSV headers carry the same label (and unit) the table shows on screen.
  const header = columns.map((column) => {
    if (column.kind !== 'metric') return column.name
    const base = typeof column.label === 'string' && column.label !== '' ? column.label : metricLabel(column.name, locale)
    return typeof column.unit === 'string' && column.unit !== '' ? `${base}（${column.unit}）` : base
  })
  const lines = [header.map(csvCell).join(',')]
  for (const row of data.rows ?? []) lines.push(columns.map((column) => csvCell(row[column.name])).join(','))
  const blob = new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  downloadHref(`${safeName(card.title)}.csv`, url)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

const CHART_VIZ = new Set(['line', 'area', 'bar', 'hbar', 'pie', 'donut', 'scatter', 'heatmap', 'funnel', 'gauge', 'treemap', 'radar', 'composite', 'echarts'])

/** Per-card export: PNG for charts, CSV for table/pivot. */
function CardTools({ card, data, theme, chartRef }) {
  const canChart = CHART_VIZ.has(card.viz)
  const canCsv = card.viz === 'table' || card.viz === 'pivot'
  if (!canChart && !canCsv) return null
  return (
    <div className="bid-card-tools">
      {canCsv && (
        <button type="button" className="bid-tool" title="下载 CSV" onClick={() => downloadCSV(card, data, theme.locale)}>CSV</button>
      )}
      {canChart && (
        <button
          type="button"
          className="bid-tool"
          title="下载 PNG"
          onClick={() => {
            void (async () => {
              try {
                const href = await chartPngHref(chartRef.current, theme)
                if (typeof href === 'string' && href !== '') downloadHref(`${safeName(card.title)}.png`, href)
              } catch { /* the SVG could not be rasterised */ }
            })()
          }}
        >
          PNG
        </button>
      )}
    </div>
  )
}

/** Tabs / chips / toggle / select rendered above the body. */
function Controls({ controls, values, onChange, t }) {
  if (!Array.isArray(controls) || controls.length === 0) return null
  return (
    <div className="bid-controls">
      {controls.map((control) => {
        const id = control.id ?? control.field
        const current = values?.[id]
        const options = Array.isArray(control.values) ? control.values : (Array.isArray(control.options) ? control.options : [])
        if (control.type === 'select') {
          return (
            <label key={id} className="bid-control">
              {control.label !== undefined && <span className="bid-control-label">{control.label}</span>}
              <select
                className="bid-control-select"
                value={current === undefined || current === null ? '' : String(current)}
                onChange={(event) => onChange(control, event.target.value === '' ? null : event.target.value)}
              >
                <option value="">{t('controls.all')}</option>
                {options.map((option) => <option key={String(option)} value={String(option)}>{String(option)}</option>)}
              </select>
            </label>
          )
        }
        const multiple = control.multiple === true || control.type === 'chips'
        const selectedList = Array.isArray(current) ? current.map(String) : (current === undefined || current === null ? [] : [String(current)])
        return (
          <div key={id} className="bid-control" role="group" aria-label={control.label ?? control.field}>
            {control.label !== undefined && <span className="bid-control-label">{control.label}</span>}
            <div className={`bid-control-group bid-control-${control.type}`}>
              {options.length === 0 && <span className="bid-control-empty">{t('controls.empty')}</span>}
              {options.map((option) => {
                const value = String(option)
                const active = selectedList.includes(value)
                return (
                  <button
                    key={value}
                    type="button"
                    className="bid-control-chip"
                    aria-pressed={active}
                    onClick={() => {
                      if (multiple) {
                        const next = active ? selectedList.filter((entry) => entry !== value) : [...selectedList, value]
                        onChange(control, next.length === 0 ? null : next)
                      } else {
                        onChange(control, active ? null : value)
                      }
                    }}
                  >
                    {value}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ChartCard({ card, theme, t, dashboardId, controlValues, onControlChange, onCardAction }) {
  const chartRef = useRef(null)
  const data = card.data ?? {}
  const rows = data.rows ?? []
  const option = buildOption(card, theme)
  const empty = rows.length === 0 || data.error !== undefined
  const controls = Array.isArray(card.controls) && card.controls.length > 0
    ? <Controls controls={card.controls} values={controlValues} t={t} onChange={(control, value) => onControlChange?.(card, control, value)} />
    : null

  const onAction = onCardAction === undefined ? undefined : (action, value) => onCardAction(card, action, value)
  const brushAction = Array.isArray(card.actions) ? card.actions.find((entry) => entry.on === 'brush') : undefined
  const clearBrush = brushAction !== undefined || card.brush !== undefined
    ? () => onAction?.({ on: 'brush', set: card.brush?.set ?? brushAction?.set, field: card.brush?.field }, null)
    : undefined

  let body
  if (data.error !== undefined) body = <div className="bid-empty">{data.error}</div>
  else if (card.viz === 'markdown') body = <MarkdownBody card={card} data={data} theme={theme} />
  else if (card.viz === 'table') body = rows.length === 0
    ? <div className="bid-empty">{t('card.empty')}</div>
    : <TableView data={data} card={card} theme={theme} dashboardId={dashboardId} onAction={onAction} t={t} />
  else if (card.viz === 'pivot') body = rows.length === 0
    ? <div className="bid-empty">{t('card.empty')}</div>
    : <PivotView data={data} card={card} theme={theme} t={t} />
  else if (card.viz === 'kpi') body = rows.length === 0 ? <div className="bid-empty">{t('card.empty')}</div> : <KpiView data={data} card={card} theme={theme} />
  else if (empty || option === null) body = <div className="bid-empty">{t('card.empty')}</div>
  else {
    body = (
      <EChart
        option={option}
        card={card}
        data={data}
        theme={theme}
        onAction={onAction}
        onClearBrush={clearBrush}
        instanceRef={chartRef}
        overlay={card.viz === 'donut' ? <DonutTotal card={card} data={data} theme={theme} /> : null}
      />
    )
  }

  return (
    <section className="bid-card" aria-label={card.title}>
      <header className="bid-card-head">
        <h3 className="bid-card-title" title={card.title}>{card.title}</h3>
        <CardTools card={card} data={data} theme={theme} chartRef={chartRef} />
        {data.truncated === true && card.query?.hideTruncated !== true && (
          <span className="bid-badge bid-truncated" title={t('card.truncated')}>{t('card.truncated')}</span>
        )}
        {data.error !== undefined && <span className="bid-dot" data-state="error" title={t('status.error')} />}
      </header>
      {controls}
      {body}
    </section>
  )
}
