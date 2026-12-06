// The agent-facing tool surface. Plain definitions (no `@deepseek-ai/*` value
// imports): the registry only validates `output.schema` on this path, so every
// argument is checked here and every failure returns a structured error the
// model can act on.
import {
  CHART_IDS, AGGREGATIONS, FILTER_OPS, TIME_BUCKETS, CELL_STYLE_KEYS,
  CONDITION_OPS, CONTROL_TYPES, ACTION_EVENTS, DOWNSAMPLE_MODES,
  TABLE_COLUMN_TYPES, ECHARTS_OPTION_KEYS, ECHARTS_SERIES_KEYS, HELP,
} from './chart-types.js'
import { normalizeDefinition, collect } from './datasource/index.js'
import { deletionPlan, deletionPrompt, deletionQuestions, resolveDecisions, deleteDashboard, purgeDataSource } from './deletion.js'
import { diagnose } from './diagnose.js'
import { profile } from './query.js'
import { newId, clamp, text } from './ids.js'
import { invalidate } from './view.js'

const DEFAULT_W = 6
const DEFAULT_H = 4
const MAX_CARDS = 8
const MAX_CARD_LIMIT = 2000
const MAX_OPTION_CHARS = 20_000
const COMPOSITE_VIZ = ['line', 'area', 'bar', 'hbar']

// The model reads `render`, not the canonical value: a summary here means the
// agent never sees the contract, the column names or the card ids. Every tool
// therefore renders its complete result as JSON.
const OUT = {
  schema: { type: 'object' },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

function fail(message, hint) {
  return { ok: false, error: { message, ...(hint === undefined ? {} : { hint }) } }
}

/**
 * Drop everything JSON cannot carry losslessly (undefined, NaN, Infinity, -0,
 * functions). The tool executor refuses a result that is not plain JSON.
 */
function plain(value) {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return fail('the tool result could not be serialised')
  }
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function currentWorkspace(ctx) {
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
  // No workspace service in this composition: callers must use absolute paths.
  return undefined
}

/** A finite number, or undefined. Kubernetes-style "300m" is not a number. */
function num(value, min, max) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return undefined
  return Math.min(max, Math.max(min, n))
}

/** Keep only plain JSON (no functions, no undefined) and cap the encoded size. */
function jsonClone(value) {
  try {
    const serialised = JSON.stringify(value)
    if (serialised === undefined || serialised.length > MAX_OPTION_CHARS) return undefined
    return JSON.parse(serialised)
  } catch {
    return undefined
  }
}

function str(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : undefined
}

function colorMapOf(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out = {}
  for (const [key, value] of Object.entries(raw).slice(0, 32)) {
    const name = String(key).slice(0, 80)
    if (typeof value === 'string') out[name] = value.slice(0, 40)
  }
  return Object.keys(out).length === 0 ? undefined : out
}

function normalizeQuery(raw, { viz, notes = [] } = {}) {
  const query = raw && typeof raw === 'object' ? raw : {}
  const rawDimensions = asArray(query.dimensions)
  if (rawDimensions.length > 2) notes.push(`query.dimensions: only the first 2 are used (got ${rawDimensions.length}); split the card or use viz "table"`)
  const dimensions = rawDimensions.map((d) => String(d)).slice(0, 2)
  const rawMetrics = asArray(query.metrics)
  if (rawMetrics.length > 6) notes.push(`query.metrics: only the first 6 are used (got ${rawMetrics.length}); split the card`)
  const metrics = rawMetrics.slice(0, 6).map((metric) => {
    const requested = typeof metric?.agg === 'string' ? metric.agg : 'sum'
    const agg = AGGREGATIONS.includes(requested) ? requested : 'sum'
    if (agg !== requested) notes.push(`metric agg "${requested}" is not supported; using "sum" (allowed: ${AGGREGATIONS.join(', ')})`)
    return {
      agg,
      ...(metric?.field === undefined || metric?.field === null ? {} : { field: String(metric.field).slice(0, 120) }),
      // Presentation lives on the metric so a card can mix units ("price" vs
      // "chg %") without one global valueFormat forcing both to the same scale.
      ...(typeof metric?.label === 'string' && metric.label.trim() !== '' ? { label: metric.label.trim().slice(0, 40) } : {}),
      ...(typeof metric?.format === 'string' && metric.format.trim() !== '' ? { format: metric.format.trim().slice(0, 24) } : {}),
      ...(typeof metric?.unit === 'string' && metric.unit.trim() !== '' ? { unit: metric.unit.trim().slice(0, 16) } : {}),
    }
  })
  const rawFilters = asArray(query.filter)
  if (rawFilters.length > 10) notes.push(`query.filter: only the first 10 are used (got ${rawFilters.length})`)
  const filter = rawFilters.slice(0, 10).map((entry) => {
    const requested = typeof entry?.op === 'string' ? entry.op : (Array.isArray(entry?.value) ? 'in' : 'eq')
    const op = FILTER_OPS.includes(requested) ? requested : (Array.isArray(entry?.value) ? 'in' : 'eq')
    if (op !== requested) notes.push(`filter op "${requested}" is not supported; using "${op}" (allowed: ${FILTER_OPS.join(', ')})`)
    return {
      field: String(entry?.field ?? '').slice(0, 120),
      op,
      value: jsonClone(entry?.value) ?? null,
    }
  })
  const requestedLimit = Number(query.limit)
  if (Number.isFinite(requestedLimit) && requestedLimit > MAX_CARD_LIMIT) {
    notes.push(`query.limit ${requestedLimit} is capped at ${MAX_CARD_LIMIT}; add query.downsample for a dense time series`)
  }
  const out = {
    dimensions,
    metrics,
    filter,
    ...(typeof query.timeBucket === 'string' && TIME_BUCKETS.includes(query.timeBucket) ? { timeBucket: query.timeBucket } : {}),
    ...(typeof query.timeField === 'string' ? { timeField: query.timeField.slice(0, 120) } : {}),
    // A detail table is read top-down, so it keeps the dimension order; a chart
    // reads best sorted by its measure.
    ...(query.sort === undefined
      ? (viz === 'table' ? { sort: { by: 'dimension', direction: 'asc' } } : {})
      : { sort: jsonClone(query.sort) }),
    limit: clamp(query.limit, 1, MAX_CARD_LIMIT, 200),
  }
  if (query.stack === true || query.stack === 'percent') out.stack = query.stack
  if (query.hideTruncated === true) out.hideTruncated = true
  if (query.totals === true) out.totals = true
  else if (query.totals === false && viz === 'pivot') out.totals = false
  if (query.rowNumbers === true) out.rowNumbers = true
  if (typeof query.valueFormat === 'string') out.valueFormat = query.valueFormat.slice(0, 24)
  if (query.min !== undefined) { const min = num(query.min, -1e15, 1e15); if (min !== undefined) out.min = min }
  if (query.max !== undefined) { const max = num(query.max, -1e15, 1e15); if (max !== undefined) out.max = max }
  // gauge: the value the dial is measured against, so the card can print the gap
  if (query.target !== undefined) { const target = num(query.target, -1e15, 1e15); if (target !== undefined) out.target = target }
  if (Array.isArray(query.thresholds)) {
    const thresholds = []
    for (const entry of query.thresholds.slice(0, 8)) {
      if (entry === null || typeof entry !== 'object') continue
      const value = num(entry.value, -1e15, 1e15)
      if (value === undefined) continue
      const item = { value }
      if (typeof entry.color === 'string') item.color = entry.color.slice(0, 40)
      thresholds.push(item)
    }
    if (thresholds.length > 0) out.thresholds = thresholds
  }
  if (query.trend === true) out.trend = {}
  else if (query.trend !== null && typeof query.trend === 'object' && !Array.isArray(query.trend)) {
    const trend = {}
    if (typeof query.trend.field === 'string') trend.field = query.trend.field.slice(0, 120)
    if (typeof query.trend.bucket === 'string' && TIME_BUCKETS.includes(query.trend.bucket)) trend.bucket = query.trend.bucket
    else if (query.trend.bucket !== undefined) notes.push(`trend.bucket "${query.trend.bucket}" must be one of ${TIME_BUCKETS.join(', ')}`)
    if (query.trend.points !== undefined) trend.points = clamp(query.trend.points, 3, 400, 30)
    out.trend = trend
  } else if (query.trend !== undefined) {
    notes.push('query.trend must be true or { field?, bucket?, points? }')
  }
  if (query.stack !== undefined && query.stack !== true && query.stack !== 'percent') {
    notes.push(`query.stack "${query.stack}" is ignored; use true (stacked) or "percent" (100% stacked)`)
  }
  if (typeof query.downsample === 'string') {
    if (DOWNSAMPLE_MODES.includes(query.downsample) && query.downsample !== 'none') {
      out.downsample = query.downsample
      if (query.points !== undefined) out.points = clamp(query.points, 40, MAX_CARD_LIMIT, 400)
    } else if (!DOWNSAMPLE_MODES.includes(query.downsample)) {
      notes.push(`query.downsample "${query.downsample}" is not supported (allowed: ${DOWNSAMPLE_MODES.join(', ')})`)
    }
  }
  const colorMap = colorMapOf(query.colorMap)
  if (colorMap !== undefined) out.colorMap = colorMap
  // Scatter / RRG extras.
  for (const key of ['labelField', 'trailField', 'sizeField']) {
    if (typeof query[key] === 'string') out[key] = query[key].slice(0, 120)
  }
  if (query.quadrants !== null && typeof query.quadrants === 'object') {
    const quadrants = query.quadrants
    const labels = quadrants.labels !== null && typeof quadrants.labels === 'object'
      ? Object.fromEntries(Object.entries(quadrants.labels).filter(([key, value]) => ['tr', 'tl', 'bl', 'br'].includes(key) && typeof value === 'string').map(([key, value]) => [key, value.slice(0, 20)]))
      : {}
    out.quadrants = {
      ...(num(quadrants.x, -1e12, 1e12) === undefined ? {} : { x: num(quadrants.x, -1e12, 1e12) }),
      ...(num(quadrants.y, -1e12, 1e12) === undefined ? {} : { y: num(quadrants.y, -1e12, 1e12) }),
      ...(Object.keys(labels).length === 0 ? {} : { labels }),
    }
  }
  for (const key of ['xRange', 'yRange']) {
    if (Array.isArray(query[key]) && query[key].length === 2) {
      const range = query[key].map((n) => num(n, -1e12, 1e12))
      if (range.every((n) => n !== undefined)) out[key] = range
    } else if (query[key] !== undefined) {
      notes.push(`query.${key} must be [min, max] with two numbers`)
    }
  }
  if (viz === 'heatmap') {
    if (Array.isArray(query.colorScale)) {
      const scale = query.colorScale.filter((value) => typeof value === 'string').slice(0, 8)
      if (scale.length >= 2) out.colorScale = scale
      else notes.push('query.colorScale needs at least two colour strings')
    }
    if (query.showLabel === true) out.showLabel = true
  }
  const wantsTableExtras = query.cellStyle !== undefined || query.rowStyle !== undefined || query.columns !== undefined
    || query.rowGroupField !== undefined || query.columnWidth !== undefined || query.editableColumns !== undefined
    || query.totals !== undefined || query.rowNumbers !== undefined
  const tableViz = viz === 'table' || viz === 'pivot'
  if (wantsTableExtras && !tableViz) {
    notes.push(`cellStyle/rowStyle/columns/rowGroupField/totals only apply to viz "table" or "pivot"; got viz "${viz}"`)
  }
  if (query.trend !== undefined && viz !== 'kpi') notes.push('query.trend only applies to viz "kpi"')
  if (query.thresholds !== undefined && viz !== 'gauge') notes.push('query.thresholds only applies to viz "gauge"')
  if (tableViz || wantsTableExtras) {
    const cellStyle = normalizeCellStyle(query.cellStyle, notes)
    if (cellStyle !== undefined) out.cellStyle = cellStyle
    const rowStyle = normalizeRowStyle(query.rowStyle, notes)
    if (rowStyle !== undefined) out.rowStyle = rowStyle
    if (typeof query.rowGroupField === 'string') out.rowGroupField = query.rowGroupField.slice(0, 120)
    const columns = normalizeColumns(query.columns, notes)
    if (columns !== undefined) out.columns = columns
    if (query.columnWidth !== null && typeof query.columnWidth === 'object' && !Array.isArray(query.columnWidth)) {
      const widths = {}
      for (const [key, value] of Object.entries(query.columnWidth).slice(0, 20)) {
        if (typeof value === 'number' && Number.isFinite(value)) widths[key] = `${Math.round(value)}px`
        else if (typeof value === 'string') widths[key] = value.slice(0, 20)
      }
      if (Object.keys(widths).length > 0) out.columnWidth = widths
    }
    if (Array.isArray(query.editableColumns)) {
      const editable = query.editableColumns.filter((value) => typeof value === 'string').slice(0, 12)
      if (editable.length > 0) out.editableColumns = editable
    }
  }
  return out
}

function normalizeCellStyle(raw, notes) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    if (raw !== undefined) notes.push('query.cellStyle must be an object keyed by field name')
    return undefined
  }
  const allowed = new Set(['sign', 'format', 'chip', 'dot', 'icon', 'bar', 'color', 'align', 'bold'])
  const out = {}
  for (const [name, rule] of Object.entries(raw).slice(0, 20)) {
    if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
      notes.push(`cellStyle["${name}"] must be an object`)
      continue
    }
    const clean = {}
    for (const key of Object.keys(rule)) {
      if (!allowed.has(key)) notes.push(`cellStyle["${name}"].${key} is not supported and was dropped (allowed: ${[...allowed].join(', ')})`)
    }
    if (rule.format !== undefined) {
      if (typeof rule.format === 'string') clean.format = rule.format.slice(0, 24)
      else notes.push(`cellStyle["${name}"].format must be a string like "+0.00%"`)
    }
    if (rule.color !== undefined) {
      if (typeof rule.color === 'string') clean.color = rule.color.slice(0, 40)
      else notes.push(`cellStyle["${name}"].color must be a colour string`)
    }
    if (rule.align !== undefined) {
      if (['left', 'right', 'center'].includes(rule.align)) clean.align = rule.align
      else notes.push(`cellStyle["${name}"].align must be left/right/center`)
    }
    if (rule.bold === true) clean.bold = true
    if (rule.sign !== undefined) {
      if (rule.sign === null || typeof rule.sign !== 'object' || Array.isArray(rule.sign)) {
        notes.push(`cellStyle["${name}"].sign must be { pos, neg }`)
      } else {
        const sign = {}
        for (const key of ['pos', 'neg', 'zero']) {
          if (rule.sign[key] === undefined) continue
          if (typeof rule.sign[key] === 'string') sign[key] = rule.sign[key].slice(0, 40)
          else notes.push(`cellStyle["${name}"].sign.${key} must be a colour string`)
        }
        if (Object.keys(sign).length > 0) clean.sign = sign
      }
    }
    for (const key of ['chip', 'dot', 'icon', 'bar']) {
      const value = rule[key]
      if (value === undefined) continue
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        notes.push(`cellStyle["${name}"].${key} must be an object like { gte: 90, bg: 'warning' }`)
        continue
      }
      const ruleOut = {}
      for (const threshold of CONDITION_OPS) {
        if (value[threshold] === undefined) continue
        if (threshold === 'between') {
          if (Array.isArray(value.between) && value.between.length === 2) {
            const range = value.between.map((n) => num(n, -1e15, 1e15))
            if (range.every((n) => n !== undefined)) ruleOut.between = range
            else notes.push(`cellStyle["${name}"].${key}.between must be [low, high]`)
          } else notes.push(`cellStyle["${name}"].${key}.between must be [low, high]`)
        } else {
          const n = num(value[threshold], -1e15, 1e15)
          if (n !== undefined) ruleOut[threshold] = n
          else notes.push(`cellStyle["${name}"].${key}.${threshold} must be a number`)
        }
      }
      for (const key2 of ['bg', 'color', 'text', 'radius', 'min', 'max']) {
        if (value[key2] === undefined) continue
        if (key2 === 'radius' || key2 === 'min' || key2 === 'max') {
          const n = num(value[key2], key2 === 'radius' ? 0 : -1e15, key2 === 'radius' ? 40 : 1e15)
          if (n !== undefined) ruleOut[key2] = n
          else notes.push(`cellStyle["${name}"].${key}.${key2} must be a number`)
        } else if (typeof value[key2] === 'string') ruleOut[key2] = value[key2].slice(0, 40)
        else notes.push(`cellStyle["${name}"].${key}.${key2} must be a string`)
      }
      if (Object.keys(ruleOut).length > 0) clean[key] = ruleOut
      else notes.push(`cellStyle["${name}"].${key} has no valid threshold; add gte/lte/gt/lt/eq/between`)
    }
    if (Object.keys(clean).length > 0) out[String(name).slice(0, 120)] = clean
    else notes.push(`cellStyle["${name}"] had no usable rule and was dropped`)
  }
  return Object.keys(out).length === 0 ? undefined : out
}

function normalizeRowStyle(raw, notes) {
  if (raw === undefined) return undefined
  const rules = Array.isArray(raw) ? raw.slice(0, 8) : [raw]
  const out = []
  for (const rule of rules) {
    if (rule === null || typeof rule !== 'object') { notes.push('query.rowStyle must be { when, bg } or an array of them'); continue }
    const when = rule.when
    if (when === null || typeof when !== 'object') { notes.push('rowStyle.when must be { field, gte }'); continue }
    const condition = { field: String(when.field ?? '').slice(0, 120) }
    if (condition.field === '') notes.push('rowStyle.when.field is required')
    if (typeof when.op === 'string' && CONDITION_OPS.includes(when.op)) condition.op = when.op
    else if (when.op !== undefined) notes.push(`rowStyle.when.op "${when.op}" is not supported (allowed: ${CONDITION_OPS.join(', ')})`)
    for (const key of ['gte', 'gt', 'lte', 'lt', 'eq', 'neq']) {
      if (when[key] === undefined) continue
      if (key === 'eq' || key === 'neq') condition[key] = jsonClone(when[key])
      else {
        const n = num(when[key], -1e15, 1e15)
        if (n !== undefined) condition[key] = n
        else notes.push(`rowStyle.when.${key} must be a number`)
      }
    }
    if (Array.isArray(when.between) && when.between.length === 2) condition.between = when.between.map((n) => num(n, -1e15, 1e15))
    const clean = { when: condition }
    if (typeof rule.bg === 'string') clean.bg = rule.bg.slice(0, 40)
    else if (rule.bg !== undefined) notes.push('rowStyle.bg must be a colour string')
    if (typeof rule.color === 'string') clean.color = rule.color.slice(0, 40)
    out.push(clean)
  }
  if (out.length === 0) return undefined
  return Array.isArray(raw) ? out : out[0]
}

function normalizeColumns(raw, notes) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) { notes.push('query.columns must be an array'); return undefined }
  if (raw.length > 16) notes.push(`query.columns: only the first 16 are used (got ${raw.length})`)
  const out = []
  for (const entry of raw.slice(0, 16)) {
    if (entry === null || typeof entry !== 'object') { notes.push('each query.columns entry must be an object'); continue }
    const column = { field: String(entry.field ?? '').slice(0, 120) }
    if (column.field === '') notes.push('query.columns entry is missing field')
    if (typeof entry.label === 'string') column.label = entry.label.slice(0, 40)
    if (entry.type !== undefined) {
      if (typeof entry.type === 'string' && TABLE_COLUMN_TYPES.includes(entry.type)) column.type = entry.type
      else notes.push(`columns field "${column.field}".type "${entry.type}" is not supported (allowed: ${TABLE_COLUMN_TYPES.join(', ')})`)
    }
    if (typeof entry.width === 'number' && Number.isFinite(entry.width)) column.width = `${Math.round(entry.width)}px`
    else if (typeof entry.width === 'string') column.width = entry.width.slice(0, 20)
    else if (entry.width !== undefined) notes.push(`columns field "${column.field}".width must be a number or CSS length`)
    if (typeof entry.format === 'string') column.format = entry.format.slice(0, 24)
    if (typeof entry.template === 'string') column.template = entry.template.slice(0, 500)
    if (entry.align !== undefined && ['left', 'right', 'center'].includes(entry.align)) column.align = entry.align
    if (entry.editable === true) column.editable = true
    out.push(column)
  }
  return out.length === 0 ? undefined : out
}

function normalizeControls(raw, notes) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) { notes.push('controls must be an array'); return undefined }
  if (raw.length > 6) notes.push(`controls: only the first 6 are used (got ${raw.length})`)
  const out = []
  for (const entry of raw.slice(0, 6)) {
    if (entry === null || typeof entry !== 'object') { notes.push('each control must be an object'); continue }
    const requestedType = typeof entry.type === 'string' ? entry.type : 'tabs'
    if (!CONTROL_TYPES.includes(requestedType)) notes.push(`control type "${requestedType}" is not supported (allowed: ${CONTROL_TYPES.join(', ')})`)
    const control = {
      id: String(entry.id ?? entry.field ?? `control_${out.length}`).slice(0, 80),
      type: CONTROL_TYPES.includes(requestedType) ? requestedType : 'tabs',
      field: String(entry.field ?? '').slice(0, 120),
    }
    if (control.field === '') notes.push('control.field is required')
    if (typeof entry.label === 'string') control.label = entry.label.slice(0, 40)
    if (Array.isArray(entry.values)) {
      const values = entry.values.filter((value) => ['string', 'number'].includes(typeof value)).slice(0, 40).map(String)
      if (values.length > 0) control.values = values
    }
    if (entry.optionsFrom === 'distinct') control.optionsFrom = 'distinct'
    else if (entry.optionsFrom !== undefined) notes.push("control.optionsFrom only supports 'distinct'")
    if (['eq', 'in', 'contains'].includes(entry.op)) control.op = entry.op
    else if (entry.op !== undefined) notes.push("control.op must be 'eq', 'in' or 'contains'")
    if (entry.multiple === true) control.multiple = true
    if (entry.defaultValue !== undefined) control.defaultValue = jsonClone(entry.defaultValue)
    out.push(control)
  }
  return out.length === 0 ? undefined : out
}

function normalizeActions(raw, notes) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) { notes.push('actions must be an array'); return undefined }
  if (raw.length > 6) notes.push(`actions: only the first 6 are used (got ${raw.length})`)
  const out = []
  for (const entry of raw.slice(0, 6)) {
    if (entry === null || typeof entry !== 'object') { notes.push('each action must be an object'); continue }
    if (!ACTION_EVENTS.includes(entry.on)) {
      notes.push(`action.on "${entry.on}" is not supported (allowed: ${ACTION_EVENTS.join(', ')})`)
      continue
    }
    const set = entry.set !== null && typeof entry.set === 'object' ? entry.set : {}
    const filterName = String(set.dashboardFilter ?? '').slice(0, 60)
    const action = {
      on: entry.on,
      ...(typeof entry.field === 'string' ? { field: entry.field.slice(0, 120) } : {}),
    }
    if (filterName !== '') action.set = { dashboardFilter: filterName }
    if (typeof entry.openUrl === 'string' && entry.openUrl !== '') {
      const url = entry.openUrl.trim()
      if (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(url)) action.openUrl = url.slice(0, 500)
      else notes.push(`action ${entry.on}.openUrl must be http(s)://, mailto: or a root-relative path`)
    }
    if (action.set === undefined && action.openUrl === undefined) {
      notes.push(`action ${entry.on} needs set.dashboardFilter or openUrl`)
      continue
    }
    if (filterName === '' && entry.set !== undefined && typeof entry.set === 'object') {
      notes.push(`action ${entry.on} set.dashboardFilter is empty; use openUrl for navigation-only actions`)
    }
    if (typeof entry.valueFrom === 'string' && ['name', 'series', 'x', 'y'].includes(entry.valueFrom)) action.valueFrom = entry.valueFrom
    if (entry.clearOnReselect === false) action.clearOnReselect = false
    out.push(action)
  }
  return out.length === 0 ? undefined : out
}

function normalizeBrush(raw, notes) {
  if (raw === undefined) return undefined
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) { notes.push('brush must be an object'); return undefined }
  const set = raw.set !== null && typeof raw.set === 'object' ? raw.set : {}
  const filterName = String(set.dashboardFilter ?? '').slice(0, 60)
  if (typeof raw.field !== 'string' || raw.field === '') { notes.push('brush.field is required (the time field to brush)'); return undefined }
  if (filterName === '') { notes.push('brush.set.dashboardFilter is required, e.g. { "dashboardFilter": "dateRange" }'); return undefined }
  if (raw.type !== undefined && !['lineX', 'lineY', 'rect'].includes(raw.type)) notes.push("brush.type must be lineX/lineY/rect")
  return {
    field: raw.field.slice(0, 120),
    type: ['lineX', 'lineY', 'rect'].includes(raw.type) ? raw.type : 'lineX',
    set: { dashboardFilter: filterName },
  }
}

const DASHBOARD_FILTER_TYPES = ['select', 'multi', 'date', 'date-range']

/**
 * Declarative dashboard filter widgets (v0.3). The value the user picks is
 * stored under `id` and read by cards through `$dashboardFilter.<id>`.
 */
function normalizeDashboardFilters(raw, notes) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) { notes.push('dashboard filters must be an array'); return undefined }
  if (raw.length > 8) notes.push(`dashboard filters: only the first 8 are used (got ${raw.length})`)
  const out = []
  const seen = new Set()
  for (const entry of raw.slice(0, 8)) {
    if (entry === null || typeof entry !== 'object') { notes.push('each dashboard filter must be an object'); continue }
    const field = String(entry.field ?? '').slice(0, 120)
    if (field === '') { notes.push('dashboard filter needs field'); continue }
    const id = String(entry.id ?? field).trim().slice(0, 60) || field
    if (seen.has(id)) { notes.push(`dashboard filter id "${id}" is duplicated`); continue }
    seen.add(id)
    const requestedType = typeof entry.type === 'string' ? entry.type : 'select'
    const type = DASHBOARD_FILTER_TYPES.includes(requestedType) ? requestedType : 'select'
    if (type !== requestedType) notes.push(`dashboard filter "${id}".type "${requestedType}" is not supported (allowed: ${DASHBOARD_FILTER_TYPES.join(', ')})`)
    const filter = { id, field, type }
    if (typeof entry.label === 'string') filter.label = entry.label.slice(0, 40)
    if (Array.isArray(entry.options)) {
      const options = entry.options.filter((value) => ['string', 'number'].includes(typeof value)).slice(0, 100).map(String)
      if (options.length > 0) filter.options = options
    }
    if (entry.optionsFrom === 'distinct') filter.optionsFrom = 'distinct'
    else if (entry.optionsFrom !== undefined) notes.push(`dashboard filter "${id}".optionsFrom only supports 'distinct'`)
    const requestedOp = typeof entry.op === 'string' ? entry.op : (type === 'multi' ? 'in' : type === 'date-range' ? 'between' : 'eq')
    const op = ['eq', 'in', 'between', 'after', 'before', 'contains'].includes(requestedOp) ? requestedOp : (type === 'multi' ? 'in' : type === 'date-range' ? 'between' : 'eq')
    if (op !== requestedOp) notes.push(`dashboard filter "${id}".op "${requestedOp}" is not supported`)
    filter.op = op
    if (entry.defaultValue !== undefined) filter.defaultValue = jsonClone(entry.defaultValue)
    if (entry.required === true) filter.required = true
    out.push(filter)
  }
  return out.length === 0 ? undefined : out
}

function normalizePanels(raw, notes) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) { notes.push('panels must be an array'); return undefined }
  if (raw.length > 3) notes.push(`panels: only the first 3 are used (got ${raw.length})`)
  const out = []
  for (const entry of raw.slice(0, 3)) {
    if (entry === null || typeof entry !== 'object') { notes.push('each panel must be an object'); continue }
    const requestedViz = typeof entry.viz === 'string' ? entry.viz : 'line'
    const viz = COMPOSITE_VIZ.includes(requestedViz) ? requestedViz : 'line'
    if (viz !== requestedViz) notes.push(`panels[${out.length}].viz "${requestedViz}" is not supported in a composite (allowed: ${COMPOSITE_VIZ.join(', ')}); using "line"`)
    const rawHeight = Number(entry.height)
    const height = num(entry.height, 0.1, 0.9)
    if (entry.height !== undefined && height === undefined) notes.push('panel.height must be a number between 0.1 and 0.9')
    const panel = {
      viz,
      height: height ?? Math.round((1 / Math.max(1, raw.length)) * 100) / 100,
      query: normalizeQuery(entry.query, { viz, notes }),
    }
    if (entry.showXAxisLabel === false) panel.showXAxisLabel = false
    out.push(panel)
    if (!Number.isFinite(rawHeight)) { /* default already applied */ }
  }
  return out.length === 0 ? undefined : out
}

function normalizeOption(raw, notes) {
  if (raw === undefined) return undefined
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) { notes.push('option must be an object (an ECharts option fragment)'); return undefined }
  const option = jsonClone(raw)
  if (option === undefined) { notes.push(`option is too large or not plain JSON (limit ${MAX_OPTION_CHARS} chars)`); return undefined }
  const out = {}
  for (const key of Object.keys(option)) {
    if (ECHARTS_OPTION_KEYS.includes(key)) out[key] = option[key]
    else notes.push(`option.${key} is not in the passthrough whitelist and was dropped`)
  }
  if (Array.isArray(out.series)) {
    out.series = out.series.map((entry, index) => {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
      const series = {}
      for (const key of Object.keys(entry)) {
        if (ECHARTS_SERIES_KEYS.includes(key)) series[key] = entry[key]
        else notes.push(`option.series[${index}].${key} is not in the whitelist and was dropped`)
      }
      return series
    })
  }
  return out
}

function normalizeCard(input, fallbackTitle) {
  const raw = input && typeof input === 'object' ? input : {}
  const notes = []
  const requestedViz = typeof raw.viz === 'string' ? raw.viz : String(raw.viz ?? '')
  if (raw.viz !== undefined && !CHART_IDS.includes(requestedViz)) notes.push(`viz "${requestedViz}" is not one of ${CHART_IDS.join(', ')}; using "bar"`)
  const viz = CHART_IDS.includes(requestedViz) ? requestedViz : 'bar'
  const composite = viz === 'composite'
  if (composite && raw.query !== undefined) notes.push('a composite card ignores its own query; put query on each panel')
  if (!composite && raw.panels !== undefined) notes.push(`panels only apply to viz "composite"; got viz "${viz}"`)
  const query = composite ? {} : normalizeQuery(raw.query, { viz, notes })
  const card = {
    id: newId('card'),
    title: text(raw.title, 80) || fallbackTitle,
    viz,
    query,
    layout: {
      w: clamp(raw.layout?.w ?? raw.w, 3, 12, DEFAULT_W),
      h: clamp(raw.layout?.h ?? raw.h, 2, 12, DEFAULT_H),
      x: 0,
      y: 0,
    },
  }
  if (typeof raw.text === 'string') card.text = raw.text.slice(0, 4000)
  if (typeof raw.template === 'string') {
    if (viz !== 'markdown') notes.push('template only applies to viz "markdown"')
    card.template = raw.template.slice(0, 4000)
  }
  if (typeof raw.group === 'string') card.group = raw.group.slice(0, 60)
  let option
  if (raw.option !== undefined) {
    if (viz !== 'echarts') notes.push(`option is only used by viz "echarts"; got viz "${viz}"`)
    else option = normalizeOption(raw.option, notes)
  }
  if (option !== undefined) card.option = option
  const panels = composite ? normalizePanels(raw.panels, notes) : undefined
  if (composite && panels === undefined) notes.push('composite cards need panels: [{ height, viz, query }, …]')
  if (panels !== undefined) card.panels = panels
  const controls = normalizeControls(raw.controls, notes)
  if (controls !== undefined) card.controls = controls
  const actions = normalizeActions(raw.actions, notes)
  if (actions !== undefined) card.actions = actions
  const brush = normalizeBrush(raw.brush, notes)
  if (brush !== undefined) card.brush = brush
  const colorMap = colorMapOf(raw.colorMap)
  if (colorMap !== undefined) card.colorMap = colorMap
  card.warnings = [...new Set(notes)]
  return card
}

/** Fill in x/y so cards land in reading order on a 12-column grid. */
function packLayout(cards) {
  let x = 0
  let y = 0
  let rowHeight = 0
  for (const card of cards) {
    if (x + card.layout.w > 12) {
      x = 0
      y += rowHeight
      rowHeight = 0
    }
    card.layout.x = x
    card.layout.y = y
    x += card.layout.w
    rowHeight = Math.max(rowHeight, card.layout.h)
  }
  return cards
}

/** Dashboard filter fields must exist in the collected data (checked after preview). */
function validateDashboardFilterFields(filters, columns, notes) {
  if (!Array.isArray(filters)) return
  const names = new Set(columns.map((column) => column.name))
  for (const filter of filters) {
    if (filter === null || typeof filter !== 'object') continue
    if (!names.has(filter.field)) {
      notes.push(`dashboard filter "${filter.id}" field "${filter.field}" does not exist in the data source`)
    }
    if (filter.optionsFrom !== 'distinct' && filter.options === undefined && (filter.type === 'select' || filter.type === 'multi')) {
      notes.push(`dashboard filter "${filter.id}" has no candidates: add options[] or optionsFrom:"distinct"`)
    }
  }
}

function summarizeColumns(columns, sample = 20) {
  return columns.slice(0, sample).map((c) => ({ name: c.name, type: c.type, nullRate: c.nullRate, cardinality: c.cardinality }))
}

/**
 * Ask the two deletion questions through the host's user-question seam. The
 * seam is optional: without a human answerer (headless run, subagent) the tool
 * falls back to returning the prompt for the model to relay in chat.
 */
async function askDeletionQuestions(ctx, exec, plan) {
  const service = ctx.get('userQuestions')
  if (service === undefined || typeof service?.ask !== 'function') return { status: 'unavailable' }
  const agent = exec?.agent
  if (agent === undefined) return { status: 'unavailable' }
  const { questions } = deletionQuestions(plan)
  if (questions.length === 0) return { status: 'unavailable' }
  try {
    const answer = await service.ask({ questions, agent, signal: exec?.signal })
    return { status: 'answered', ...resolveDecisions(plan, answer) }
  } catch (error) {
    const code = error?.code
    if (code === 'ASK_CANCELLED' || code === 'ASK_ABORTED') return { status: 'cancelled' }
    if (code === 'NO_PROVIDER' || code === 'DELEGATED_CALLER' || code === 'CALLER_NOT_LIVE') return { status: 'unavailable' }
    return { status: 'failed', message: String(error?.message ?? error) }
  }
}

/**
 * Register every tool on the calling context.
 * @param {object} options
 */
export function registerTools({ ctx, store, refresher, config }) {
  const tools = ctx.get('tools')
  if (tools === undefined || typeof tools.register !== 'function') {
    ctx.logger?.warn?.('bi-dashboard: no tools service; the agent cannot create dashboards')
    return () => {}
  }

  const disposers = []
  const register = (definition) => {
    // The executor rejects a result that is not lossless JSON, and a definition
    // built here can carry explicit `undefined` (an unused `refresh.every`, for
    // instance). One normalisation point keeps every tool honest.
    const execute = definition.execute
    const dispose = tools.register({
      ...definition,
      async execute(args, exec) {
        return plain(await execute(args, exec))
      },
    })
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  register({
    name: 'dashboard_help',
    description: 'Read the BI dashboard contract before creating anything: supported chart types (including heatmap, composite, custom echarts, RRG scatter), table conditional formatting, card controls and cross-card filters, the query fields, the four data-source kinds, retention modes and limits. Call this once per task instead of guessing.',
    parameters: { type: 'object', properties: {} },
    output: OUT,
    async execute() {
      return { ...HELP, projectRoot: currentWorkspace(ctx) }
    },
  })

  register({
    name: 'dashboard_list',
    description: 'List existing dashboards. Returns, per dashboard: id, title, data-source kind, row count, refresh schedule, last error, colorMap/groups, the current card ids/titles/viz, and the column names available for new cards. When a deletion kept a data source, detachedSources lists those sources too (paused means it no longer refreshes; a live one keeps its schedule). Call it before creating (to avoid duplicates) and before card_add/card_edit (to get the ids and field names).',
    parameters: { type: 'object', properties: {} },
    output: OUT,
    async execute() {
      const dashboards = []
      for (const dashboard of store.state.dashboards) {
        const source = store.dataSource(dashboard.dataSourceId)
        const meta = await store.readMeta(dashboard.dataSourceId)
        // Columns and card ids travel with the list so a follow-up card_add or
        // card_edit does not have to guess field names or card ids first.
        const snapshot = await store.readRows(dashboard.dataSourceId)
        dashboards.push({
          id: dashboard.id,
          title: dashboard.title,
          ...(dashboard.colorMap === undefined ? {} : { colorMap: dashboard.colorMap }),
          ...(dashboard.groups === undefined ? {} : { groups: dashboard.groups }),
          ...(dashboard.filters === undefined ? {} : { filters: dashboard.filters }),
          cardCount: dashboard.cards.length,
          cards: dashboard.cards.map((card) => ({ id: card.id, title: card.title, viz: card.viz })),
          columns: profile(snapshot?.rows ?? []).map((column) => column.name),
          kind: source?.kind ?? null,
          rows: meta?.rows ?? 0,
          refresh: source?.refresh ?? null,
          lastOkAt: source?.status?.lastOkAt ?? null,
          lastError: source?.status?.lastError ?? null,
        })
      }
      // A board deleted with "keep the source" leaves a data source nobody reads.
      // Surface it here so the redundancy is visible and purgeable instead of
      // silently refreshing forever.
      const attached = new Set(store.state.dashboards.map((dashboard) => dashboard.dataSourceId))
      const detachedSources = []
      for (const source of Object.values(store.state.dataSources)) {
        if (attached.has(source.id)) continue
        const info = await store.snapshotInfo(source.id)
        detachedSources.push({
          dataSourceId: source.id,
          kind: source.kind,
          detail: source.detail ?? '',
          refresh: source.refresh ?? null,
          paused: source.paused === true,
          rows: info.rows,
          bytes: info.bytes,
          detachedAt: source.detachedAt ?? null,
          lastOkAt: source.status?.lastOkAt ?? null,
          lastError: source.status?.lastError ?? null,
        })
      }
      return {
        ok: true,
        dashboards,
        ...(detachedSources.length === 0 ? {} : {
          detachedSources,
          hint: 'detachedSources have no dashboard left. A live one still runs its schedule; purge one with dashboard_delete({ dataSourceId }).',
        }),
      }
    },
  })

  register({
    name: 'datasource_preview',
    description: 'Run a data-source definition once without saving anything, and return the row count, the inferred column profile (type, null rate, cardinality) and a few sample rows. Use it to check a path, URL, SQL or collector script before committing a dashboard to it.',
    parameters: {
      type: 'object',
      properties: {
        dataSource: {
          type: 'object',
          description: "The same shape as dashboard_create's dataSource: { kind: 'file'|'sqlite'|'http'|'script', config, limits? }.",
        },
      },
      required: ['dataSource'],
    },
    output: OUT,
    async execute(args) {
      const normalized = normalizeDefinition(args?.dataSource, { defaults: config })
      if (normalized.ok === false) return fail(normalized.reason, 'Call dashboard_help to see the dataSource shape.')
      try {
        const result = await collect({ ...normalized.source, id: 'preview' }, {
          workspace: currentWorkspace(ctx),
          allowRoots: config.allowRoots ?? [],
          defaults: config,
          logger: ctx.logger,
        })
        const columns = profile(result.rows)
        return {
          ok: true,
          preview: {
            rows: result.rows.length,
            truncated: result.truncated,
            format: result.format,
            detail: result.detail,
            columns: summarizeColumns(columns),
            sample: result.rows.slice(0, 5),
          },
          hint: 'If the columns look right, call dashboard_create with this dataSource and your cards.',
        }
      } catch (error) {
        return fail(String(error?.message ?? error), 'Fix the config and call datasource_preview again.')
      }
    },
  })

  register({
    name: 'dashboard_create',
    description: 'Create a dashboard in one call: a title, exactly one data source (which is collected immediately), and optionally its cards. Accepts dashboard-level colorMap and groups. Returns the dashboard id, the column profile and warnings per card so you can correct chart types, fields, table rules or interaction wiring without seeing the chart. The dashboard appears in the left sidebar right away.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short, human title shown on the tab, e.g. "DRAM 现货价".' },
        description: { type: 'string', description: 'One line describing the source and the question it answers.' },
        dataSource: { type: 'object', description: 'Exactly one: { kind, config, retention?, refresh?, limits? }. See dashboard_help.' },
        colorMap: { type: 'object', description: 'Fixed colours by value (e.g. {"沪深300":"#3b82f6"}) shared by every card on the dashboard.' },
        groups: { type: 'array', description: 'Group headings in render order, e.g. ["① 市场环境", "② 动量榜"]. Cards name one via `group`.' },
        filters: { type: 'array', description: 'Dashboard-level filter widgets: [{ id, label?, field, type: select|multi|date|date-range, optionsFrom?: "distinct", op?, defaultValue?, required? }]. Cards read them with filter value "$dashboardFilter.<id>".' },
        cards: { type: 'array', description: 'Up to 8 cards: { title, viz, query, layout?, text?, template?, panels?, controls?, actions?, brush?, option?, group?, colorMap? }. Omit to add them later with card_add.' },
      },
      required: ['title', 'dataSource'],
    },
    output: OUT,
    async execute(args) {
      const title = text(args?.title, 80)
      if (title === '') return fail('title is required')
      const normalized = normalizeDefinition(args?.dataSource, { defaults: config })
      if (normalized.ok === false) return fail(normalized.reason, 'Call dashboard_help for the dataSource shape.')

      const sourceId = newId('ds')
      const dashboardId = newId('db')
      const now = Date.now()
      const source = {
        id: sourceId,
        ...normalized.source,
        status: { consecutiveFailures: 0, nextRunAt: null },
        detail: '',
        createdAt: now,
      }
      const filterNotes = []
      const dashboardFilters = normalizeDashboardFilters(args?.filters, filterNotes)
      const colorMap = colorMapOf(args?.colorMap)
      const groups = Array.isArray(args?.groups)
        ? args.groups.filter((group) => typeof group === 'string' && group.trim() !== '').map((group) => group.slice(0, 60)).slice(0, 12)
        : undefined
      const dashboard = {
        id: dashboardId,
        title,
        description: text(args?.description, 300),
        dataSourceId: sourceId,
        cards: [],
        order: store.state.dashboards.length,
        createdAt: now,
        updatedAt: now,
        ...(colorMap === undefined ? {} : { colorMap }),
        ...(groups === undefined || groups.length === 0 ? {} : { groups }),
        ...(dashboardFilters === undefined ? {} : { filters: dashboardFilters }),
      }

      await store.mutate((state) => {
        state.dataSources[sourceId] = source
        state.dashboards.push(dashboard)
      })

      const refreshed = await refresher.refresh(sourceId, 'create')
      const snapshot = await store.readRows(sourceId)
      const columns = profile(snapshot?.rows ?? [])
      validateDashboardFilterFields(dashboardFilters, columns, filterNotes)
      const cards = []

      if (refreshed.ok !== true) {
        return {
          ok: false,
          dashboardId,
          title,
          error: { message: `数据源首次采集失败：${refreshed.error}`, hint: 'Fix the dataSource config, then call datasource_refresh. The dashboard already exists and stays empty until it succeeds.' },
        }
      }

      let warnings = []
      for (const [index, input] of asArray(args?.cards).slice(0, MAX_CARDS).entries()) {
        const card = normalizeCard(input, `卡片 ${index + 1}`)
        card.warnings = [...new Set([...(card.warnings ?? []), ...diagnose(card, columns, { truncated: refreshed.truncated })])]
        warnings = warnings.concat(card.warnings)
        cards.push(card)
      }
      packLayout(cards)

      if (cards.length > 0) {
        await store.mutate((state) => {
          const target = state.dashboards.find((d) => d.id === dashboardId)
          if (target !== undefined) Object.assign(target, { cards, updatedAt: Date.now() })
        })
      }
      invalidate(sourceId)

      return {
        ok: true,
        dashboardId,
        title,
        dataSource: { id: sourceId, kind: source.kind, refresh: source.refresh, retention: source.retention },
        ...(dashboardFilters === undefined ? {} : { filters: dashboardFilters }),
        filterWarnings: filterNotes,
        rows: snapshot?.rows.length ?? 0,
        truncated: refreshed.truncated === true,
        columns: summarizeColumns(columns),
        cards: cards.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings })),
        warnings: [...new Set([...filterNotes, ...warnings])],
        hint: 'If warnings are non-empty, fix them with card_add/card_edit, or recreate the dashboard. Then call dashboard_open.',
      }
    },
  })

  register({
    name: 'dashboard_update',
    description: 'Update dashboard-level settings: title, description, colorMap (fixed colours shared by all cards) and groups (section headings in render order). Cards refer to a group by putting its title in `group`.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        colorMap: { type: 'object', description: 'Set to {} to clear.' },
        groups: { type: 'array', description: 'Set to [] to clear.' },
        filters: { type: 'array', description: 'Replace the dashboard filter widgets; [] clears.' },
      },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const patch = {}
      if (args?.title !== undefined) {
        const title = text(args.title, 80)
        if (title === '') return fail('title cannot be empty')
        patch.title = title
      }
      if (args?.description !== undefined) patch.description = text(args.description, 300)
      if (args?.colorMap !== undefined) {
        const colorMap = colorMapOf(args.colorMap)
        patch.colorMap = colorMap ?? null
      }
      if (args?.groups !== undefined) {
        const groups = Array.isArray(args.groups)
          ? args.groups.filter((group) => typeof group === 'string' && group.trim() !== '').map((group) => group.slice(0, 60)).slice(0, 12)
          : []
        patch.groups = groups.length === 0 ? null : groups
      }
      const filterNotes = []
      if (args?.filters !== undefined) {
        if (!Array.isArray(args.filters)) {
          filterNotes.push('dashboard filters must be an array; existing filters kept')
        } else if (args.filters.length === 0) {
          patch.filters = null
        } else {
          const filters = normalizeDashboardFilters(args.filters, filterNotes)
          if (filters === undefined) {
            filterNotes.push('no valid dashboard filters; existing filters kept')
          } else {
            const snapshot = await store.readRows(dashboard.dataSourceId)
            validateDashboardFilterFields(filters, profile(snapshot?.rows ?? []), filterNotes)
            patch.filters = filters
          }
        }
      }
      await store.mutate((state) => {
        const target = state.dashboards.find((d) => d.id === dashboard.id)
        if (target === undefined) return
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) delete target[key]
          else target[key] = value
        }
        target.updatedAt = Date.now()
      })
      invalidate(dashboard.dataSourceId)
      const updated = store.dashboard(dashboard.id)
      return {
        ok: true,
        dashboardId: dashboard.id,
        title: updated?.title ?? dashboard.title,
        ...(updated?.colorMap === undefined ? {} : { colorMap: updated.colorMap }),
        ...(updated?.groups === undefined ? {} : { groups: updated.groups }),
        ...(updated?.filters === undefined ? {} : { filters: updated.filters }),
        filterWarnings: filterNotes,
      }
    },
  })

  register({
    name: 'card_add',
    description: 'Append cards to an existing dashboard (up to 8 per call). Returns the same per-card warnings as dashboard_create, checked against the current columns. Supports every card feature: table cellStyle/rowStyle/rowGroupField/columns, scatter RRG extras, markdown template, composite panels, controls, actions and brush.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string' },
        cards: { type: 'array', description: '[{ title, viz, query, layout?, text?, template?, panels?, controls?, actions?, brush?, option?, group?, colorMap? }]' },
      },
      required: ['dashboardId', 'cards'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const incoming = asArray(args?.cards).slice(0, MAX_CARDS)
      if (incoming.length === 0) return fail('cards must contain at least one card')
      if (dashboard.cards.length + incoming.length > 40) return fail('a dashboard holds at most 40 cards; split into another dashboard')

      const snapshot = await store.readRows(dashboard.dataSourceId)
      const columns = profile(snapshot?.rows ?? [])
      const meta = await store.readMeta(dashboard.dataSourceId)
      const cards = incoming.map((input, index) => {
        const card = normalizeCard(input, `卡片 ${dashboard.cards.length + index + 1}`)
        card.warnings = [...new Set([...(card.warnings ?? []), ...diagnose(card, columns, { truncated: meta?.truncated === true })])]
        return card
      })
      packLayout([...dashboard.cards, ...cards])

      await store.mutate((state) => {
        const target = state.dashboards.find((d) => d.id === dashboard.id)
        if (target === undefined) return
        target.cards = [...target.cards, ...cards]
        target.updatedAt = Date.now()
      })
      invalidate(dashboard.dataSourceId)

      return {
        ok: true,
        dashboardId: dashboard.id,
        cards: cards.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings })),
        warnings: [...new Set(cards.flatMap((c) => c.warnings))],
      }
    },
  })

  register({
    name: 'card_edit',
    description: 'Change or remove cards on a dashboard: pass cards to merge (matched by id, `query` is replaced wholesale) or omit to only delete. Editing kept cards re-runs the warning check.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string' },
        cards: { type: 'array', description: 'Partial cards, each must carry its id; only provided fields change.' },
        remove: { type: 'array', description: 'Card ids to delete.' },
      },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const remove = new Set(asArray(args?.remove).map(String))
      const patches = asArray(args?.cards)
      if (remove.size === 0 && patches.length === 0) return fail('pass cards to merge or remove to delete')

      const snapshot = await store.readRows(dashboard.dataSourceId)
      const columns = profile(snapshot?.rows ?? [])
      const touching = patches.length > 0 || remove.size > 0
      const next = []
      for (const card of dashboard.cards) {
        if (remove.has(card.id)) continue
        const patch = patches.find((p) => p?.id === card.id)
        if (patch === undefined) { next.push(card); continue }
        const merged = normalizeCard({ ...card, ...patch, id: card.id, layout: { ...card.layout, ...(patch.layout ?? {}) } }, card.title)
        merged.id = card.id
        merged.warnings = [...new Set([...(merged.warnings ?? []), ...diagnose(merged, columns)])]
        next.push(merged)
      }
      for (const patch of patches) {
        if (patch?.id === undefined) continue
        if (!dashboard.cards.some((c) => c.id === patch.id)) return fail(`unknown card id ${patch.id}`)
      }

      await store.mutate((state) => {
        const target = state.dashboards.find((d) => d.id === dashboard.id)
        if (target === undefined) return
        target.cards = next
        target.updatedAt = Date.now()
      })
      if (touching) invalidate(dashboard.dataSourceId)

      return { ok: true, dashboardId: dashboard.id, cards: next.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings ?? [] })) }
    },
  })

  register({
    name: 'datasource_refresh',
    description: 'Refresh a dashboard\'s data source now and return the outcome (row count, or the error to fix). Also useful after editing a collector script.',
    parameters: {
      type: 'object',
      properties: { dashboardId: { type: 'string' } },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const result = await refresher.refresh(dashboard.dataSourceId, 'tool')
      invalidate(dashboard.dataSourceId)
      return result.ok === true
        ? { ok: true, rows: result.rows, revision: result.revision, truncated: result.truncated === true }
        : { ok: false, error: { message: result.error, hint: 'Fix the data source (config or collector script), then call datasource_refresh again.' } }
    },
  })

  register({
    name: 'dashboard_open',
    description: 'Open the dashboard in the left sidebar and switch to its tab, so the user sees what you just built.',
    parameters: {
      type: 'object',
      properties: { dashboardId: { type: 'string' } },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      await store.mutate((state) => { state.focus = { dashboardId: dashboard.id, at: Date.now() } })
      return { ok: true, dashboardId: dashboard.id, title: dashboard.title }
    },
  })

  register({
    name: 'dashboard_delete',
    description: 'Delete a dashboard. When its data source is exclusive and still has an automatic refresh schedule or stored rows, the user is first asked (through the UI) whether to stop the refresh and whether to delete the stored rows; pass stopRefresh and deleteData (both booleans) only when the user already decided. A data source shared with another dashboard is never touched. Pass dataSourceId instead to purge a detached source listed in dashboard_list.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string', description: 'Dashboard to delete. Omit when purging a detached data source.' },
        dataSourceId: { type: 'string', description: 'Purge a data source that no dashboard uses (dashboard_list.detachedSources).' },
        stopRefresh: { type: 'boolean', description: 'true stops the automatic refresh of an exclusive source; false keeps it running.' },
        deleteData: { type: 'boolean', description: 'true deletes the stored rows (snapshot); false keeps them.' },
      },
    },
    output: OUT,
    async execute(args, exec) {
      const dashboardId = typeof args?.dashboardId === 'string' ? args.dashboardId : ''
      const dataSourceId = typeof args?.dataSourceId === 'string' ? args.dataSourceId : ''
      const wantsStop = args?.stopRefresh
      const wantsData = args?.deleteData
      const explicit = wantsStop !== undefined || wantsData !== undefined
      if (explicit && (typeof wantsStop !== 'boolean' || typeof wantsData !== 'boolean')) {
        return fail(
          'pass stopRefresh and deleteData together as booleans, or pass neither to ask the user',
          'Both decisions belong to the user; guessing one of them is how data sources get orphaned.',
        )
      }
      if (dashboardId === '' && dataSourceId === '') {
        return fail('dashboardId is required (or dataSourceId to purge a detached source)', 'Call dashboard_list to get the ids.')
      }
      if (dashboardId !== '' && dataSourceId !== '') return fail('pass dashboardId or dataSourceId, not both')

      if (dataSourceId !== '') {
        if (explicit) {
          return fail('dataSourceId purges the whole source; stopRefresh and deleteData do not apply', 'Pass only dataSourceId, or pass dashboardId with the two decisions.')
        }
        const purged = await purgeDataSource({ store, refresher, dataSourceId })
        if (purged.ok !== true) return fail(purged.error, 'Call dashboard_list to see detachedSources.')
        invalidate(dataSourceId)
        return purged
      }

      const dashboard = store.dashboard(dashboardId)
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const plan = await deletionPlan(store, dashboard)

      if (plan.shared) {
        if (explicit && (wantsStop === true || wantsData === true)) {
          return fail(
            `数据源还被其他看板共用（${plan.sharedWith.map((other) => other.title).join('、')}），不能停自动更新或删历史数据；要整份清理，先删掉那些看板`,
            'Delete the other dashboards first, or pass stopRefresh:false and deleteData:false to remove only this board.',
          )
        }
        const removed = await deleteDashboard({ store, refresher, dashboard, stopRefresh: false, deleteData: false })
        invalidate(dashboard.dataSourceId)
        return removed
      }

      // No schedule and no stored rows: a full cleanup removes nothing the user
      // could miss, so there is nothing to ask.
      if (!plan.canStopRefresh && !plan.canDeleteData) {
        const removed = await deleteDashboard({ store, refresher, dashboard, stopRefresh: true, deleteData: true })
        invalidate(dashboard.dataSourceId)
        return removed
      }

      let stopRefresh = true
      let deleteData = true
      if (explicit) {
        stopRefresh = wantsStop
        deleteData = wantsData
      } else {
        const asked = await askDeletionQuestions(ctx, exec, plan)
        if (asked.status === 'cancelled') {
          return fail('the user cancelled; nothing was deleted', 'The dashboard, its data source and its snapshot are unchanged.')
        }
        if (asked.status === 'failed') {
          return fail(`could not read the user's answer (${asked.message}); nothing was deleted`, 'Ask the user in chat, then call dashboard_delete again with stopRefresh and deleteData.')
        }
        if (asked.status !== 'answered') {
          // No human UI in this composition (or the caller is a subagent):
          // hand the model the exact prompt so it can ask in chat instead.
          const { questions, text } = deletionPrompt(plan)
          return {
            ok: false,
            error: {
              message: 'the deletion needs the user\'s decision; nothing was deleted',
              hint: 'Ask the user, then call dashboard_delete again with stopRefresh and deleteData (both booleans).',
            },
            needsDecision: true,
            deleted: false,
            dashboardId: plan.dashboardId,
            dataSourceId: plan.dataSourceId,
            title: plan.title,
            dataSource: plan.dataSource,
            sharedWith: plan.sharedWith,
            canStopRefresh: plan.canStopRefresh,
            canDeleteData: plan.canDeleteData,
            question: text,
            askUserQuestion: { questions },
          }
        }
        if (asked.ok !== true) {
          return fail(`could not read the user's answer (${asked.reason}); nothing was deleted`, 'Ask the user to pick one of the offered options, then call dashboard_delete again with stopRefresh and deleteData.')
        }
        stopRefresh = asked.stopRefresh
        deleteData = asked.deleteData
      }

      const removed = await deleteDashboard({ store, refresher, dashboard, stopRefresh, deleteData })
      invalidate(dashboard.dataSourceId)
      return removed
    },
  })

  return () => { for (const dispose of disposers) dispose() }
}
