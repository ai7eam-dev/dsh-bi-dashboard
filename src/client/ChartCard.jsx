// One card: the chart canvas, or a table / KPI / note renderer.
import React, { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { buildOption, canvasHeight, metricLabel } from './presets.js'
import { formatNumber } from './theme.js'

echarts.use([
  BarChart, LineChart, PieChart, ScatterChart,
  GridComponent, LegendComponent, TooltipComponent, SVGRenderer,
])

function EChart({ option, height }) {
  const element = useRef(null)
  const chart = useRef(null)

  useEffect(() => {
    if (element.current === null) return undefined
    const instance = echarts.init(element.current, null, { renderer: 'svg' })
    chart.current = instance
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => instance.resize())
      : null
    observer?.observe(element.current)
    return () => {
      observer?.disconnect()
      instance.dispose()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    const instance = chart.current
    if (instance === null || instance === undefined) return
    if (option === null) instance.clear()
    else instance.setOption(option, { notMerge: true })
  }, [option])

  return <div className="bid-canvas" ref={element} style={{ height: `${height}px` }} role="img" />
}

function TableView({ data, theme, height }) {
  const dimensions = data.dimensions ?? []
  const metrics = data.metrics ?? []
  const rows = (data.rows ?? []).slice(0, 100)
  const header = [...dimensions, ...metrics]
  return (
    <div className="bid-table-wrap" style={{ maxHeight: `${height}px` }}>
      <table className="bid-table">
        <thead>
          <tr>
            {header.map((name) => (
              <th key={name} className={metrics.includes(name) ? 'bid-num' : ''}>{metricLabel(name, theme.locale)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {header.map((name) => (
                <td key={name} className={metrics.includes(name) ? 'bid-num' : ''}>
                  {metrics.includes(name) ? formatNumber(row[name], theme.locale) : String(row[name] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function KpiView({ data, theme }) {
  const metrics = data.metrics ?? []
  const row = (data.rows ?? [])[0] ?? {}
  return (
    <div className="bid-kpi">
      {metrics.map((metric) => (
        <div className="bid-kpi-item" key={metric}>
          <div className="bid-kpi-value">{formatNumber(row[metric], theme.locale)}</div>
          <div className="bid-kpi-label">{metricLabel(metric, theme.locale)}</div>
        </div>
      ))}
    </div>
  )
}

function NoteView({ card }) {
  return <div className="bid-note">{card.text ?? ''}</div>
}

export function ChartCard({ card, theme, t }) {
  const data = card.data ?? {}
  const rows = data.rows ?? []
  const height = canvasHeight(card.layout)
  const option = buildOption(card, theme)
  const empty = rows.length === 0 || data.error !== undefined

  let body
  if (data.error !== undefined) body = <div className="bid-empty">{data.error}</div>
  else if (card.viz === 'markdown') body = <NoteView card={card} />
  else if (card.viz === 'table') body = rows.length === 0 ? <div className="bid-empty">{t('card.empty')}</div> : <TableView data={data} theme={theme} height={Math.max(180, (card.layout?.h ?? 4) * 44)} />
  else if (card.viz === 'kpi') body = rows.length === 0 ? <div className="bid-empty">{t('card.empty')}</div> : <KpiView data={data} theme={theme} />
  else body = empty || option === null
    ? <div className="bid-empty">{t('card.empty')}</div>
    : <EChart option={option} height={height} />

  return (
    <section className="bid-card" aria-label={card.title}>
      <header className="bid-card-head">
        <h3 className="bid-card-title" title={card.title}>{card.title}</h3>
        {data.error !== undefined && <span className="bid-dot" data-state="error" title={t('status.error')} />}
      </header>
      {body}
    </section>
  )
}
