// Pivot table: row dimension × column dimension × one metric, with row/column
// totals. The server already returns tidy rows (two dimensions + one metric);
// this module only lays them out as a cross-tab.
import React, { useMemo } from 'react'
import { formatNumber } from './theme.js'
import { asNumber, formatCellValue } from './dynamic.js'
import { metricDisplayLabel, metricMeta } from './presets.js'

export function PivotView({ data, card, theme, t }) {
  const query = card.query ?? {}
  const dimensions = data.dimensions ?? []
  const metrics = data.metrics ?? []
  const metric = metrics[0]
  const [rowDimension, columnDimension] = dimensions

  const layout = useMemo(() => {
    if (rowDimension === undefined || columnDimension === undefined || metric === undefined) return null
    const rows = []
    const columns = []
    const rowSeen = new Set()
    const columnSeen = new Set()
    const cells = new Map()
    const rowTotals = new Map()
    const columnTotals = new Map()
    let grand = 0
    for (const record of data.rows ?? []) {
      const rowKey = String(record[rowDimension] ?? '')
      const columnKey = String(record[columnDimension] ?? '')
      const value = asNumber(record[metric])
      if (!rowSeen.has(rowKey)) { rowSeen.add(rowKey); rows.push(rowKey); rowTotals.set(rowKey, 0) }
      if (!columnSeen.has(columnKey)) { columnSeen.add(columnKey); columns.push(columnKey); columnTotals.set(columnKey, 0) }
      if (value !== undefined) {
        cells.set(`${rowKey}\u0001${columnKey}`, value)
        rowTotals.set(rowKey, (rowTotals.get(rowKey) ?? 0) + value)
        columnTotals.set(columnKey, (columnTotals.get(columnKey) ?? 0) + value)
        grand += value
      }
    }
    // Rows read best by total; date-like column labels read best chronologically,
    // other dimensions keep the query's own order.
    rows.sort((a, b) => (rowTotals.get(b) ?? 0) - (rowTotals.get(a) ?? 0))
    if (columns.length > 1 && columns.every((value) => /^\d{4}(?:[-/.]\d{1,2}){0,2}/.test(value))) {
      columns.sort((a, b) => a.localeCompare(b, 'en'))
    }
    return { rows, columns, cells, rowTotals, columnTotals, grand }
  }, [data.rows, rowDimension, columnDimension, metric])

  if (layout === null) {
    return <div className="bid-empty">{t('card.empty')}</div>
  }
  const meta = metricMeta(data, 0)
  const format = meta.format ?? query.valueFormat
  const metricName = metricDisplayLabel(metric, data, 0, theme.locale)
  const showTotals = query.totals !== false
  const formatValue = (value) => {
    if (value === null || value === undefined) return '—'
    return formatCellValue(value, format, theme.locale)
  }
  const rowLabel = rowDimension
  const columnLabel = columnDimension

  return (
    <div className="bid-pivot-wrap" style={{ '--bid-h': card.layout?.h ?? 4 }}>
      <table className="bid-table bid-pivot">
        <thead>
          <tr>
            <th className="bid-pivot-sticky">{rowLabel} \ {columnLabel}</th>
            {layout.columns.map((column) => <th key={column} className="bid-num">{column}</th>)}
            {showTotals && <th className="bid-num bid-pivot-total">合计</th>}
          </tr>
        </thead>
        <tbody>
          {layout.rows.map((row) => (
            <tr key={row}>
              <td className="bid-pivot-sticky">{row}</td>
              {layout.columns.map((column) => {
                const value = layout.cells.get(`${row}\u0001${column}`)
                return (
                  <td key={column} className={`bid-num${value === undefined ? ' bid-pivot-empty' : ''}`}>
                    {formatValue(value)}
                  </td>
                )
              })}
              {showTotals && <td className="bid-num bid-pivot-total">{formatValue(layout.rowTotals.get(row))}</td>}
            </tr>
          ))}
        </tbody>
        {showTotals && (
          <tfoot>
            <tr>
              <td className="bid-pivot-sticky">合计</td>
              {layout.columns.map((column) => (
                <td key={column} className="bid-num bid-pivot-total">{formatValue(layout.columnTotals.get(column))}</td>
              ))}
              <td className="bid-num bid-pivot-total">{formatValue(layout.grand)}</td>
            </tr>
          </tfoot>
        )}
      </table>
      <div className="bid-table-note">
        {metricName} · {layout.rows.length} 行 × {layout.columns.length} 列
      </div>
    </div>
  )
}
