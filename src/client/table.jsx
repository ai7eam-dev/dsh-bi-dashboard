// Table renderer: conditional cell formats, row highlights, row groups, column
// configuration, inline sparklines and local notes.
//
// Everything here is declarative JSON from the card spec: no callbacks travel in
// the data, so a table stays a data structure the agent can reason about.
import React, { useMemo, useState } from 'react'
import { formatNumber } from './theme.js'
import {
  aliasMap, asNumber, fillTemplate, formatCellValue, matchCondition,
  matchRowStyle, parseArrayCell, resolveColor, resolveName, signOf, sparklinePoints, withAlpha,
} from './dynamic.js'
import { metricDisplayLabel, metricMeta } from './presets.js'

const MAX_ROWS = 200
const SPARK_WIDTH = 76
const SPARK_HEIGHT = 20

function defaultColumns(data, query, locale) {
  const dimensions = data.dimensions ?? []
  const metrics = data.metrics ?? []
  const columnWidth = query.columnWidth ?? {}
  const editable = new Set(Array.isArray(query.editableColumns) ? query.editableColumns : [])
  return [
    ...dimensions.map((name) => ({
      key: name,
      label: name,
      align: 'left',
      type: 'text',
      width: columnWidth[name],
      editable: editable.has(name),
    })),
    ...metrics.map((key, index) => {
      const meta = metricMeta(data, index)
      return {
        key,
        // Per-metric label/unit first, then the aggregated field name.
        label: metricDisplayLabel(key, data, index, locale),
        align: 'right',
        type: 'number',
        // Per-metric format, then the card-level fallback.
        format: meta.format ?? query.valueFormat,
        width: columnWidth[key],
        editable: editable.has(key),
      }
    }),
  ]
}

function configuredColumns(data, query, locale, aliases) {
  const dimensions = data.dimensions ?? []
  const metrics = data.metrics ?? []
  const columnWidth = query.columnWidth ?? {}
  const editable = new Set(Array.isArray(query.editableColumns) ? query.editableColumns : [])
  return query.columns.map((entry) => {
    const field = String(entry.field ?? '')
    const key = aliases.get(field) ?? field
    const synthetic = entry.template !== undefined && !aliases.has(field)
    const isMetric = metrics.includes(key)
    const metricIndex = isMetric ? metrics.indexOf(key) : -1
    const meta = metricIndex === -1 ? {} : metricMeta(data, metricIndex)
    return {
      key,
      field,
      label: entry.label ?? (synthetic ? field : isMetric ? metricDisplayLabel(key, data, metricIndex, locale) : key),
      align: entry.align ?? (isMetric ? 'right' : 'left'),
      type: entry.type ?? (isMetric ? 'number' : 'text'),
      width: entry.width ?? columnWidth[field] ?? columnWidth[key],
      // cfg.format > metric.format > card valueFormat; the old code stopped at
      // the column config, so configured tables ignored valueFormat entirely.
      format: entry.format ?? meta.format ?? (isMetric ? query.valueFormat : undefined),
      template: entry.template,
      editable: entry.editable === true || editable.has(field) || editable.has(key),
      synthetic,
    }
  })
}

function widthStyle(width) {
  if (width === undefined || width === null) return undefined
  if (typeof width === 'number') return { width: `${width}px` }
  return { width: String(width) }
}

function Sparkline({ value, theme }) {
  const sparkline = sparklinePoints(value, SPARK_WIDTH, SPARK_HEIGHT)
  if (sparkline === null) return null
  const first = sparkline.numbers[0]
  const last = sparkline.numbers[sparkline.numbers.length - 1]
  const color = last >= first ? theme.up : theme.down
  return (
    <svg className="bid-spark" width={SPARK_WIDTH} height={SPARK_HEIGHT} viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} aria-hidden="true">
      <polyline points={sparkline.points} fill="none" stroke={color} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={SPARK_WIDTH - 1.5} cy={Number(sparkline.points.split(' ').pop().split(',')[1])} r={1.8} fill={color} />
    </svg>
  )
}

/** localStorage-backed inline notes, keyed per dashboard/card/row/column. */
function useNotes(dashboardId, card) {
  const storageKey = `bid-notes:${dashboardId ?? 'local'}:${card.id}`
  const [notes, setNotes] = useState(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      const parsed = raw === null ? {} : JSON.parse(raw)
      return parsed !== null && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  })
  const save = (rowKey, columnKey, value) => {
    setNotes((current) => {
      const next = { ...current, [rowKey]: { ...(current[rowKey] ?? {}), [columnKey]: value } }
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch { /* private mode: the edit still shows until reload */ }
      return next
    })
  }
  return [notes, save]
}

function cellContent(column, row, aliases, theme, locale) {
  if (column.synthetic || column.template !== undefined) {
    const text = fillTemplate(column.template ?? '', row, aliases, column.format, locale)
    return { kind: 'text', value: text, numeric: undefined }
  }
  const value = row[column.key]
  if (column.type === 'sparkline') return { kind: 'sparkline', value }
  if (column.type === 'number' || (value !== null && typeof value === 'number')) {
    return { kind: 'number', value, numeric: asNumber(value) }
  }
  return { kind: 'text', value, numeric: asNumber(value) }
}

function ruleStyle(rule, raw, numeric, column, theme, stats) {
  const style = {}
  const prefix = []
  let wrapper = null
  const format = rule?.format ?? column.format
  // Thresholds are written in the column's display unit: a "-15%" drawdown rule
  // means -15, not -0.15, because that is what the cell prints.
  const percent = typeof format === 'string' && format.includes('%')
  const displayValue = percent && numeric !== undefined ? numeric * 100 : numeric
  const conditionValue = displayValue !== undefined ? displayValue : raw
  let text
  if (column.type === 'sparkline') text = undefined
  else if (format !== undefined) text = formatCellValue(raw, format, theme.locale)
  else if (numeric !== undefined) text = formatCellValue(raw, undefined, theme.locale)
  else text = raw === null || raw === undefined ? '' : String(raw)
  if (rule === null || typeof rule !== 'object') return { style, prefix, wrapper, text }
  if (rule.sign !== null && typeof rule.sign === 'object' && numeric !== undefined) {
    const sign = signOf(numeric)
    const token = sign > 0 ? rule.sign.pos : sign < 0 ? rule.sign.neg : rule.sign.zero
    const color = resolveColor(token, theme)
    if (color !== undefined) style.color = color
  }
  if (rule.color !== undefined) {
    const color = resolveColor(rule.color, theme)
    if (color !== undefined) style.color = color
  }
  if (rule.bold === true) style.fontWeight = 600
  if (rule.icon !== undefined && matchCondition(rule.icon, conditionValue)) {
    const color = resolveColor(rule.icon.color, theme)
    prefix.push({ text: rule.icon.text ?? '', color })
  }
  if (rule.dot !== undefined && matchCondition(rule.dot, conditionValue)) {
    const color = resolveColor(rule.dot.color ?? 'warning', theme)
    prefix.push({ text: '', color, dot: true })
  }
  if (rule.bar !== undefined && displayValue !== undefined) {
    const min = rule.bar.min ?? stats.min
    const max = rule.bar.max ?? stats.max
    const span = max - min || 1
    const ratio = Math.max(0, Math.min(1, (displayValue - min) / span))
    const color = resolveColor(rule.bar.color ?? 'blue', theme) ?? theme.accent
    style.backgroundImage = `linear-gradient(to right, ${withAlpha(color, 0.16)} ${Math.round(ratio * 100)}%, transparent ${Math.round(ratio * 100)}%)`
  }
  if (rule.chip !== undefined && matchCondition(rule.chip, conditionValue)) {
    const color = resolveColor(rule.chip.bg ?? 'blue', theme) ?? theme.accent
    const textColor = resolveColor(rule.chip.color, theme) ?? color
    wrapper = {
      background: withAlpha(color, theme.dark ? 0.28 : 0.14),
      color: textColor,
      borderRadius: `${rule.chip.radius ?? 4}px`,
    }
  }
  return { style, prefix, wrapper, text }
}

/** Multi-line template cells keep their line breaks. */
function withBreaks(text) {
  if (text === undefined || text === null || text === '') return null
  const value = String(text)
  if (!value.includes('\n')) return value
  const parts = value.split('\n')
  const nodes = []
  parts.forEach((part, index) => {
    if (index > 0) nodes.push(<br key={`br-${index}`} />)
    nodes.push(part)
  })
  return nodes
}

function renderPrefix(prefix) {
  return prefix.map((entry, index) => (entry.dot
    ? <i key={index} className="bid-dot-mark" style={{ background: entry.color }} />
    : <span key={index} className="bid-cell-icon" style={{ color: entry.color }}>{entry.text}</span>))
}

export function TableView({ data, card, theme, dashboardId, onAction, t }) {
  const query = card.query ?? {}
  const aliases = useMemo(() => aliasMap(data), [data])
  const rows = useMemo(() => (data.rows ?? []).slice(0, MAX_ROWS), [data.rows])
  const locale = theme.locale
  const [notes, saveNote] = useNotes(dashboardId, card)
  const columns = useMemo(
    () => (Array.isArray(query.columns) && query.columns.length > 0
      ? configuredColumns(data, query, locale, aliases)
      : defaultColumns(data, query, locale)),
    [data, query, locale, aliases],
  )
  const styleRules = useMemo(() => {
    const map = new Map()
    for (const [name, rule] of Object.entries(query.cellStyle ?? {})) {
      const key = resolveName(name, aliases)
      if (!map.has(key)) map.set(key, rule)
    }
    return map
  }, [query.cellStyle, aliases])
  const rowRules = useMemo(() => {
    const raw = query.rowStyle
    if (raw === undefined) return []
    return Array.isArray(raw) ? raw : [raw]
  }, [query.rowStyle])
  const stats = useMemo(() => {
    const map = new Map()
    for (const column of columns) {
      const percent = typeof column.format === 'string' && column.format.includes('%')
      const numbers = rows.map((row) => asNumber(row[column.key])).filter((n) => n !== undefined)
        .map((n) => (percent ? n * 100 : n))
      map.set(column.key, { min: numbers.length ? Math.min(...numbers) : 0, max: numbers.length ? Math.max(...numbers) : 1 })
    }
    return map
  }, [columns, rows])

  const groupKey = query.rowGroupField === undefined ? undefined : resolveName(String(query.rowGroupField), aliases)
  const ordered = useMemo(() => {
    if (groupKey === undefined) return rows.map((row) => ({ row, group: undefined }))
    const firstDimension = data.dimensions?.[0] ?? groupKey
    const list = rows.map((row) => ({ row, group: String(row[groupKey] ?? '') }))
    list.sort((a, b) => {
      const byGroup = a.group.localeCompare(b.group, 'zh-CN')
      if (byGroup !== 0) return byGroup
      return String(a.row[firstDimension] ?? '').localeCompare(String(b.row[firstDimension] ?? ''), 'zh-CN')
    })
    return list
  }, [rows, groupKey, data.dimensions])

  const rowAction = useMemo(() => (Array.isArray(card.actions) ? card.actions.find((action) => action.on === 'rowClick') : undefined), [card.actions])
  const showRowNumbers = query.rowNumbers === true
  const showTotals = query.totals === true && data.totals !== undefined && Object.keys(data.totals).length > 0
  const columnCount = columns.length + (showRowNumbers ? 1 : 0)

  const onRowClick = (row) => {
    if (rowAction === undefined || typeof onAction !== 'function') return
    const key = resolveName(rowAction.field ?? data.dimensions?.[0], aliases)
    onAction(rowAction, row?.[key] ?? '')
  }

  const rowKey = (row, index) => {
    const dimensions = data.dimensions ?? []
    if (dimensions.length === 0) return `row-${index}`
    return dimensions.map((name) => String(row[name] ?? '')).join('\u0001')
  }

  return (
    <div className="bid-table-wrap" style={{ '--bid-h': card.layout?.h ?? 4 }}>
      <table className="bid-table">
        <colgroup>
          {showRowNumbers && <col style={{ width: '40px' }} />}
          {columns.map((column, index) => <col key={index} style={widthStyle(column.width)} />)}
        </colgroup>
        <thead>
          <tr>
            {showRowNumbers && <th className="bid-num bid-row-number">#</th>}
            {columns.map((column) => (
              <th key={column.key} className={column.align === 'right' ? 'bid-num' : ''}>{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map(({ row, group }, index) => {
            const previousGroup = index > 0 ? ordered[index - 1].group : undefined
            const showGroup = groupKey !== undefined && (index === 0 || group !== previousGroup)
            const rowRule = rowRules.find((rule) => matchRowStyle(rule, row, aliases))
            const rowStyle = {}
            if (rowRule !== undefined) {
              const background = resolveColor(rowRule.bg, theme)
              if (background !== undefined) rowStyle.background = background
              const color = resolveColor(rowRule.color, theme)
              if (color !== undefined) rowStyle.color = color
            }
            const key = rowKey(row, index)
            return (
              <React.Fragment key={key}>
                {showGroup && (
                  <tr className="bid-table-group">
                    <td colSpan={columnCount}>
                      <span className="bid-table-group-name">{group === '' ? (t?.('table.groupEmpty') ?? '(ungrouped)') : group}</span>
                      <span className="bid-table-group-count">{ordered.filter((entry) => entry.group === group).length}</span>
                    </td>
                  </tr>
                )}
                <tr
                  className={rowAction === undefined ? undefined : 'bid-row-clickable'}
                  style={Object.keys(rowStyle).length === 0 ? undefined : rowStyle}
                  onClick={() => onRowClick(row)}
                >
                  {showRowNumbers && <td className="bid-num bid-row-number">{index + 1}</td>}
                  {columns.map((column) => {
                    const content = cellContent(column, row, aliases, theme, locale)
                    const rule = styleRules.get(column.key) ?? styleRules.get(column.field)
                    const statsForColumn = stats.get(column.key) ?? { min: 0, max: 1 }
                    const painted = ruleStyle(rule, content.value, content.numeric, column, theme, statsForColumn)
                    const cellStyle = { ...painted.style }
                    if (column.align !== undefined) cellStyle.textAlign = column.align
                    // Columns can ask for a visual shape directly; cellStyle
                    // rules still win when both are present.
                    let wrapper = painted.wrapper
                    let prefix = painted.prefix
                    if (wrapper === null && column.type === 'chip') {
                      wrapper = {
                        background: withAlpha(theme.accent, theme.dark ? 0.26 : 0.12),
                        color: theme.accent,
                        borderRadius: '4px',
                      }
                    }
                    if (column.type === 'dot' && prefix.length === 0) {
                      const color = content.numeric !== undefined && content.numeric < 0 ? theme.down : theme.up
                      prefix = [{ text: '', color, dot: true }]
                    }
                    if (column.type === 'progress' && content.numeric !== undefined) {
                      const display = column.format?.includes('%') ? content.numeric * 100 : content.numeric
                      const span = statsForColumn.max - statsForColumn.min || 1
                      const ratio = Math.max(0, Math.min(1, (display - statsForColumn.min) / span))
                      cellStyle.backgroundImage = `linear-gradient(to right, ${withAlpha(theme.accent, 0.16)} ${Math.round(ratio * 100)}%, transparent ${Math.round(ratio * 100)}%)`
                    }
                    const editable = column.editable === true
                    return (
                      <td key={column.key} className={column.align === 'right' ? 'bid-num' : ''} style={Object.keys(cellStyle).length === 0 ? undefined : cellStyle}>
                        {editable ? (
                          <input
                            className="bid-cell-input"
                            value={notes[key]?.[column.key] ?? ''}
                            placeholder="…"
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => saveNote(key, column.key, event.target.value)}
                          />
                        ) : content.kind === 'sparkline' ? (
                          <Sparkline value={content.value} theme={theme} />
                        ) : wrapper !== null && wrapper !== undefined ? (
                          <span className="bid-chip" style={wrapper}>
                            {renderPrefix(prefix)}
                            {withBreaks(painted.text)}
                          </span>
                        ) : (
                          <>
                            {renderPrefix(prefix)}
                            {withBreaks(painted.text) ?? (content.value === null || content.value === undefined ? '' : String(content.value))}
                          </>
                        )}
                      </td>
                    )
                  })}
                </tr>
              </React.Fragment>
            )
          })}
        </tbody>
        {showTotals && (
          <tfoot>
            <tr>
              <td className="bid-total-label">{t?.('table.total') ?? '合计'}</td>
              {showRowNumbers && <td className="bid-num bid-row-number" />}
              {columns.map((column) => {
                const total = data.totals?.[column.key]
                if (total === null || total === undefined) return <td key={column.key} className="bid-num" />
                const rule = styleRules.get(column.key) ?? styleRules.get(column.field)
                const format = rule?.format ?? column.format ?? query.valueFormat
                return (
                  <td key={column.key} className={column.align === 'right' ? 'bid-num' : ''} style={{ fontWeight: 600 }}>
                    {formatCellValue(total, format, theme.locale)}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        )}
      </table>
      {rows.length === 0 && <div className="bid-empty">—</div>}
      {data.truncated === true && query.hideTruncated !== true && rows.length >= MAX_ROWS && (
        <div className="bid-table-note">{t?.('table.more', { count: MAX_ROWS }) ?? `rows ${MAX_ROWS}`}</div>
      )}
    </div>
  )
}
