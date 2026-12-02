// Turn a card definition plus the column profile into warnings the agent can act
// on. This is the whole feedback loop: the model never sees the chart, only
// these sentences, so each one names the field and what to do about it.
import {
  CHART_IDS, CONDITION_OPS, CONTROL_TYPES, DOWNSAMPLE_MODES, TABLE_COLUMN_TYPES,
  ECHARTS_OPTION_KEYS, ECHARTS_SERIES_KEYS, FILTER_OPS, AGGREGATIONS, TIME_BUCKETS,
} from './chart-types.js'
import { metricKey } from './query.js'

const MAX_WARNINGS = 14
const COMPOSITE_VIZ = ['line', 'area', 'bar', 'hbar']
const COLORS = new Set([
  'green', 'red', 'warning', 'amber', 'blue', 'purple', 'gray', 'grey',
  'highlight', 'danger', 'muted', 'white', 'black',
])

function columnOf(columns, name) {
  return columns.find((column) => column.name === name)
}

/**
 * Resolve a name the agent used against the card's own query: an output metric
 * key (`avg_price`), a raw field name (`price`), a dimension, or a source column.
 * @returns {{ kind: 'dimension'|'metric'|'column', name: string, field?: string, agg?: string } | undefined}
 */
export function resolveCardField(card, columns, name) {
  const query = card?.query ?? {}
  const dimensions = Array.isArray(query.dimensions) ? query.dimensions : []
  const metrics = Array.isArray(query.metrics) ? query.metrics : []
  if (dimensions.includes(name)) return { kind: 'dimension', name }
  for (const metric of metrics) {
    const key = metricKey(metric)
    if (key === name) return { kind: 'metric', name: key, field: metric.field, agg: metric.agg }
  }
  for (const metric of metrics) {
    if (metric.field !== undefined && metric.field === name) {
      return { kind: 'metric', name: metricKey(metric), field: metric.field, agg: metric.agg }
    }
  }
  if (columnOf(columns, name) !== undefined) return { kind: 'column', name }
  return undefined
}

function isColor(value) {
  return typeof value === 'string' && (COLORS.has(value.toLowerCase()) || /^#(?:[0-9a-f]{3,8})$/i.test(value) || /^rgba?\(/i.test(value))
}

function isThreshold(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function ruleHasCondition(rule) {
  if (rule === null || typeof rule !== 'object') return false
  return ['gte', 'gt', 'lte', 'lt', 'eq', 'neq', 'between'].some((key) => rule[key] !== undefined)
}

function checkThresholdRule(warnings, where, rule) {
  if (rule === undefined) return
  if (rule === null || typeof rule !== 'object') {
    warnings.push(`${where} must be an object like { gte: 90, bg: 'warning' }`)
    return
  }
  if (!ruleHasCondition(rule)) warnings.push(`${where} has no threshold; add gte/lte/gt/lt/eq/between`)
  for (const key of ['gte', 'gt', 'lte', 'lt']) {
    if (rule[key] !== undefined && !isThreshold(rule[key])) warnings.push(`${where}.${key} must be a number`)
  }
  if (rule.between !== undefined && (!Array.isArray(rule.between) || rule.between.length !== 2)) {
    warnings.push(`${where}.between must be [low, high]`)
  }
  if (rule.bg !== undefined && !isColor(rule.bg)) warnings.push(`${where}.bg "${rule.bg}" is not a colour token or hex value`)
  if (rule.color !== undefined && !isColor(rule.color)) warnings.push(`${where}.color "${rule.color}" is not a colour token or hex value`)
  if (rule.radius !== undefined && !isThreshold(rule.radius)) warnings.push(`${where}.radius must be a number`)
}

function checkCellStyle(warnings, card, columns) {
  const style = card.query?.cellStyle
  if (style === undefined) return
  if (style === null || typeof style !== 'object' || Array.isArray(style)) {
    warnings.push('query.cellStyle must be an object keyed by field name')
    return
  }
  const allowed = new Set(['sign', 'format', 'chip', 'dot', 'icon', 'bar', 'color', 'align', 'bold'])
  for (const [name, rule] of Object.entries(style)) {
    if (resolveCardField(card, columns, name) === undefined) {
      warnings.push(`cellStyle field "${name}" is not a dimension, metric or column of this card`)
      continue
    }
    if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
      warnings.push(`cellStyle["${name}"] must be an object`)
      continue
    }
    for (const key of Object.keys(rule)) {
      if (!allowed.has(key)) warnings.push(`cellStyle["${name}"].${key} is not supported (allowed: ${[...allowed].join(', ')})`)
    }
    if (rule.sign !== undefined) {
      const sign = rule.sign
      if (sign === null || typeof sign !== 'object') warnings.push(`cellStyle["${name}"].sign must be { pos, neg }`)
      else {
        if (sign.pos !== undefined && !isColor(sign.pos)) warnings.push(`cellStyle["${name}"].sign.pos is not a colour`)
        if (sign.neg !== undefined && !isColor(sign.neg)) warnings.push(`cellStyle["${name}"].sign.neg is not a colour`)
        if (sign.pos === undefined && sign.neg === undefined) warnings.push(`cellStyle["${name}"].sign needs pos and/or neg`)
      }
    }
    if (rule.format !== undefined && typeof rule.format !== 'string') warnings.push(`cellStyle["${name}"].format must be a string like "+0.00%"`)
    if (rule.chip !== undefined) checkThresholdRule(warnings, `cellStyle["${name}"].chip`, rule.chip)
    if (rule.dot !== undefined) checkThresholdRule(warnings, `cellStyle["${name}"].dot`, rule.dot)
    if (rule.icon !== undefined) {
      if (rule.icon === null || typeof rule.icon !== 'object') warnings.push(`cellStyle["${name}"].icon must be { gte, text }`)
      else {
        if (!ruleHasCondition(rule.icon)) warnings.push(`cellStyle["${name}"].icon has no threshold`)
        if (typeof rule.icon.text !== 'string') warnings.push(`cellStyle["${name}"].icon.text must be a string like "▲"`)
      }
    }
    if (rule.bar !== undefined) {
      if (rule.bar === null || typeof rule.bar !== 'object') warnings.push(`cellStyle["${name}"].bar must be { min, max, color }`)
      else {
        if (rule.bar.min !== undefined && !isThreshold(rule.bar.min)) warnings.push(`cellStyle["${name}"].bar.min must be a number`)
        if (rule.bar.max !== undefined && !isThreshold(rule.bar.max)) warnings.push(`cellStyle["${name}"].bar.max must be a number`)
      }
    }
    if (rule.color !== undefined && !isColor(rule.color)) warnings.push(`cellStyle["${name}"].color is not a colour`)
    if (rule.align !== undefined && !['left', 'right', 'center'].includes(rule.align)) warnings.push(`cellStyle["${name}"].align must be left/right/center`)
  }
}

function checkRowStyle(warnings, card, columns) {
  const style = card.query?.rowStyle
  if (style === undefined) return
  const rules = Array.isArray(style) ? style : [style]
  for (const rule of rules) {
    if (rule === null || typeof rule !== 'object') {
      warnings.push('query.rowStyle must be { when, bg } or an array of them')
      continue
    }
    const when = rule.when
    if (when === null || typeof when !== 'object') {
      warnings.push('rowStyle.when must be { field, gte }')
      continue
    }
    if (resolveCardField(card, columns, String(when.field)) === undefined) {
      warnings.push(`rowStyle.when.field "${when.field}" is not a dimension, metric or column of this card`)
    }
    if (when.op !== undefined && !CONDITION_OPS.includes(when.op)) warnings.push(`rowStyle.when.op must be one of ${CONDITION_OPS.join(', ')}`)
    if (!ruleHasCondition(when)) warnings.push('rowStyle.when has no threshold; add gte/lte/eq/between')
    if (rule.bg !== undefined && !isColor(rule.bg)) warnings.push(`rowStyle.bg "${rule.bg}" is not a colour token or hex value`)
    if (rule.color !== undefined && !isColor(rule.color)) warnings.push(`rowStyle.color "${rule.color}" is not a colour token or hex value`)
  }
}

function checkTable(warnings, card, columns) {
  const query = card.query ?? {}
  if (query.rowGroupField !== undefined) {
    const resolved = resolveCardField(card, columns, String(query.rowGroupField))
    if (resolved === undefined) warnings.push(`rowGroupField "${query.rowGroupField}" is not a dimension or metric of this card`)
    else if (resolved.kind !== 'dimension') warnings.push(`rowGroupField "${query.rowGroupField}" should be a dimension so rows can be grouped`)
  }
  if (query.columns !== undefined) {
    if (!Array.isArray(query.columns)) warnings.push('query.columns must be an array')
    else {
      if (query.columns.length > 16) warnings.push('query.columns has more than 16 entries; the table will be unreadable')
      for (const column of query.columns) {
        if (column === null || typeof column !== 'object') { warnings.push('each query.columns entry must be an object'); continue }
        const field = String(column.field ?? '')
        const resolved = resolveCardField(card, columns, field)
        if (resolved === undefined && typeof column.template !== 'string') {
          warnings.push(`columns field "${field}" is not a dimension, metric or column of this card (synthetic columns need a template)`)
        }
        if (column.type !== undefined && !TABLE_COLUMN_TYPES.includes(column.type)) {
          warnings.push(`columns field "${field}".type must be one of ${TABLE_COLUMN_TYPES.join(', ')}`)
        }
        if (column.type === 'sparkline' && resolved?.kind === 'metric' && resolved.agg !== 'collect') {
          warnings.push(`columns field "${field}" is type sparkline but the metric agg is "${resolved.agg}"; use agg "collect" so each row carries an array`)
        }
        if (column.width !== undefined && !isThreshold(column.width) && typeof column.width !== 'string') {
          warnings.push(`columns field "${field}".width must be a number (px) or a CSS length`)
        }
      }
    }
  }
  if (query.columnWidth !== undefined) {
    if (query.columnWidth === null || typeof query.columnWidth !== 'object') warnings.push('query.columnWidth must be an object keyed by field')
    else {
      for (const name of Object.keys(query.columnWidth)) {
        if (resolveCardField(card, columns, name) === undefined) warnings.push(`columnWidth field "${name}" is not a dimension, metric or column of this card`)
      }
    }
  }
  if (query.editableColumns !== undefined && !Array.isArray(query.editableColumns)) warnings.push('query.editableColumns must be an array of field names')
  if (Array.isArray(query.editableColumns)) {
    const synthetic = new Set((Array.isArray(query.columns) ? query.columns : []).map((column) => String(column?.field ?? '')))
    for (const name of query.editableColumns) {
      if (resolveCardField(card, columns, String(name)) === undefined && !synthetic.has(String(name))) {
        warnings.push(`editableColumns field "${name}" is not a dimension, metric or column of this card`)
      }
    }
  }
}

function checkFilters(warnings, card, columns) {
  const filters = Array.isArray(card.query?.filter) ? card.query.filter : []
  for (const filter of filters) {
    if (filter === null || typeof filter !== 'object') continue
    const field = String(filter.field ?? '')
    if (columnOf(columns, field) === undefined) {
      warnings.push(`filter field "${field}" does not exist in the data source`)
    }
    if (filter.op !== undefined && !FILTER_OPS.includes(filter.op)) {
      warnings.push(`filter op "${filter.op}" is not one of ${FILTER_OPS.join(', ')}`)
    }
  }
}

function checkScatterExtras(warnings, card, columns) {
  const query = card.query ?? {}
  for (const key of ['labelField', 'trailField', 'sizeField']) {
    if (query[key] === undefined) continue
    const name = String(query[key])
    if (resolveCardField(card, columns, name) === undefined && columnOf(columns, name) === undefined) {
      warnings.push(`${key} "${name}" is not a dimension, metric or column of this card`)
    }
  }
  if (query.quadrants !== undefined) {
    const quadrants = query.quadrants
    if (quadrants === null || typeof quadrants !== 'object') warnings.push('query.quadrants must be { x, y, labels }')
    else {
      if (quadrants.x !== undefined && !isThreshold(quadrants.x)) warnings.push('quadrants.x must be a number')
      if (quadrants.y !== undefined && !isThreshold(quadrants.y)) warnings.push('quadrants.y must be a number')
      if (quadrants.labels !== undefined && (quadrants.labels === null || typeof quadrants.labels !== 'object')) {
        warnings.push('quadrants.labels must be { tr, tl, bl, br }')
      }
    }
  }
  for (const key of ['xRange', 'yRange']) {
    if (query[key] === undefined) continue
    const range = query[key]
    if (!Array.isArray(range) || range.length !== 2 || !range.every((n) => isThreshold(n))) {
      warnings.push(`query.${key} must be [min, max] with two numbers`)
    }
  }
}

function checkOption(warnings, option) {
  if (option === null || typeof option !== 'object' || Array.isArray(option)) {
    warnings.push('option must be an object (an ECharts option fragment)')
    return
  }
  for (const key of Object.keys(option)) {
    if (!ECHARTS_OPTION_KEYS.includes(key)) warnings.push(`option.${key} is not in the passthrough whitelist; it will be dropped`)
  }
  const series = option.series
  if (series === undefined) warnings.push('option.series is required: it is where query rows get bound')
  else if (!Array.isArray(series)) warnings.push('option.series must be an array')
  else {
    if (series.length > 8) warnings.push('option.series has more than 8 series; split the card')
    for (const [index, entry] of series.entries()) {
      if (entry === null || typeof entry !== 'object') { warnings.push(`option.series[${index}] must be an object`); continue }
      for (const key of Object.keys(entry)) {
        if (!ECHARTS_SERIES_KEYS.includes(key)) warnings.push(`option.series[${index}].${key} is not in the whitelist; it will be dropped`)
      }
      if (typeof entry.type !== 'string') warnings.push(`option.series[${index}].type is required (line/bar/scatter/heatmap/…)`)
    }
  }
}

function checkEcharts(warnings, card, columns) {
  checkOption(warnings, card.option)
  const series = Array.isArray(card.option?.series) ? card.option.series : []
  for (const [index, entry] of series.entries()) {
    const from = entry?.dataFrom
    if (from === undefined) continue
    const fields = typeof from === 'string' ? [from] : Array.isArray(from) ? from : from !== null && typeof from === 'object' ? Object.values(from) : []
    for (const field of fields) {
      if (typeof field !== 'string') continue
      if (resolveCardField(card, columns, field) === undefined) {
        warnings.push(`option.series[${index}].dataFrom references "${field}", which is not a dimension or metric of this card`)
      }
    }
  }
}

function checkMarkdown(warnings, card) {
  const template = card.template
  if (template === undefined) return
  if (typeof template !== 'string') { warnings.push('template must be a string'); return }
  const metrics = Array.isArray(card.query?.metrics) ? card.query.metrics : []
  const dimensions = Array.isArray(card.query?.dimensions) ? card.query.dimensions : []
  const aliases = new Set()
  for (const dimension of dimensions) aliases.add(dimension)
  for (const metric of metrics) {
    aliases.add(metricKey(metric))
    if (metric.field !== undefined) aliases.add(metric.field)
  }
  const tokens = [...template.matchAll(/\{\{\s*([A-Za-z0-9_\u4e00-\u9fa5.%-]+)\s*\}\}/g)].map((match) => match[1])
  for (const token of tokens) {
    if (!aliases.has(token)) warnings.push(`template token "{{${token}}}" does not match a dimension or metric field; add it to query.metrics or fix the spelling`)
  }
  if (metrics.length === 0 && dimensions.length === 0 && tokens.length > 0) {
    warnings.push('template uses {{tokens}} but the card has no query; add query.metrics with agg "first"/"last"')
  }
}

function checkControls(warnings, card, columns) {
  const controls = card.controls
  if (controls === undefined) return
  if (!Array.isArray(controls)) { warnings.push('controls must be an array'); return }
  if (controls.length > 6) warnings.push('more than 6 controls in one card is too much; split the card')
  for (const control of controls) {
    if (control === null || typeof control !== 'object') { warnings.push('each control must be an object'); continue }
    if (!CONTROL_TYPES.includes(control.type)) warnings.push(`control type "${control.type}" must be one of ${CONTROL_TYPES.join(', ')}`)
    if (columnOf(columns, String(control.field ?? '')) === undefined) warnings.push(`control field "${control.field}" does not exist in the data source`)
    if (control.optionsFrom !== undefined && control.optionsFrom !== 'distinct') warnings.push("control.optionsFrom only supports 'distinct'")
    if (control.op !== undefined && !['eq', 'in', 'contains'].includes(control.op)) warnings.push("control.op must be 'eq' or 'in'")
  }
}

function checkActions(warnings, card, columns) {
  const actions = card.actions
  if (actions === undefined) return
  if (!Array.isArray(actions)) { warnings.push('actions must be an array'); return }
  for (const action of actions) {
    if (action === null || typeof action !== 'object') { warnings.push('each action must be an object'); continue }
    if (!['rowClick', 'seriesClick', 'pointClick', 'barClick', 'brush'].includes(action.on)) {
      warnings.push(`action.on "${action.on}" must be rowClick/seriesClick/pointClick/barClick/brush`)
    }
    if (action.field !== undefined && columnOf(columns, String(action.field)) === undefined) {
      warnings.push(`action field "${action.field}" does not exist in the data source`)
    }
    const hasFilter = action.set !== null && typeof action.set === 'object'
      && typeof action.set.dashboardFilter === 'string' && action.set.dashboardFilter !== ''
    const hasUrl = typeof action.openUrl === 'string' && /^(https?:\/\/|mailto:|\/(?!\/))/i.test(action.openUrl)
    if (!hasFilter && !hasUrl) {
      warnings.push('action.set.dashboardFilter is required unless the action uses openUrl (cross-filter or drill-through URL)')
    }
    if (action.openUrl !== undefined && !hasUrl) {
      warnings.push(`action.openUrl "${action.openUrl}" must be http(s)://, mailto: or a root-relative path`)
    }
  }
}

function checkBrush(warnings, card, columns) {
  const brush = card.brush
  if (brush === undefined) return
  if (brush === null || typeof brush !== 'object') { warnings.push('brush must be an object'); return }
  if (columnOf(columns, String(brush.field ?? '')) === undefined) warnings.push(`brush field "${brush.field}" does not exist in the data source`)
  if (brush.type !== undefined && !['lineX', 'lineY', 'rect'].includes(brush.type)) warnings.push("brush.type must be lineX/lineY/rect")
  if (brush.set === null || typeof brush.set !== 'object' || typeof brush.set.dashboardFilter !== 'string') {
    warnings.push('brush.set.dashboardFilter is required, e.g. { "dashboardFilter": "dateRange" }')
  }
}

function checkColorMap(warnings, colorMap, where, allowSign = false) {
  if (colorMap === undefined) return
  if (colorMap === null || typeof colorMap !== 'object' || Array.isArray(colorMap)) { warnings.push(`${where}.colorMap must be an object`); return }
  for (const [key, value] of Object.entries(colorMap)) {
    // A KPI card may use the "sign"/"auto" pseudo-token to colour the big number
    // by the value's sign (跌红涨绿); charts have no such rule, so only KPI allows it.
    if (allowSign && (value === 'sign' || value === 'auto')) continue
    if (!isColor(value)) warnings.push(`${where}.colorMap["${key}"] "${value}" is not a colour token or hex value`)
  }
}

/**
 * Warnings for one card-like object. Composite panels reuse this so a bad panel
 * gets the same sentences a bad card gets.
 */
function diagnoseOne(card, columns, meta) {
  const warnings = []
  const query = card.query ?? {}
  const dimensions = Array.isArray(query.dimensions) ? query.dimensions : []
  const metrics = Array.isArray(query.metrics) ? query.metrics : []

  if (!CHART_IDS.includes(card.viz)) {
    warnings.push(`viz "${card.viz}" is not one of ${CHART_IDS.join(', ')}`)
  }
  if (query.timeBucket !== undefined && !TIME_BUCKETS.includes(query.timeBucket)) {
    warnings.push(`timeBucket "${query.timeBucket}" is not one of ${TIME_BUCKETS.join(', ')}`)
  }
  if (query.downsample !== undefined && !DOWNSAMPLE_MODES.includes(query.downsample)) {
    warnings.push(`downsample "${query.downsample}" must be one of ${DOWNSAMPLE_MODES.join(', ')}`)
  }
  for (const metric of metrics) {
    if (metric?.agg !== undefined && !AGGREGATIONS.includes(metric.agg)) {
      warnings.push(`metric agg "${metric.agg}" is not one of ${AGGREGATIONS.join(', ')}`)
    }
  }

  for (const field of dimensions) {
    const column = columnOf(columns, field)
    if (column === undefined) {
      warnings.push(`dimension "${field}" does not exist. Available: ${columns.map((c) => c.name).slice(0, 20).join(', ')}`)
      continue
    }
    if (column.cardinality > 50 && card.viz !== 'table' && card.viz !== 'echarts' && column.type !== 'time') {
      // A time axis legitimately has hundreds of points; the bucket cap and
      // downsample handle that. Category axes above ~50 are what become mush.
      warnings.push(`dimension "${field}" has ${column.cardinality} values; charts stop being readable above ~50 — use viz "table" or add a filter`)
    }
    if (column.nullRate > 0.2) warnings.push(`dimension "${field}" is empty in ${Math.round(column.nullRate * 100)}% of rows`)
    if (column.type === 'string' && /date|time|日期|时间/.test(field) && query.timeBucket === undefined) {
      warnings.push(`"${field}" looks like a date but timeBucket is unset; add timeBucket (day/week/month) so points merge correctly`)
    }
  }

  for (const metric of metrics) {
    if (metric.field === undefined || metric.field === '*') {
      if (metric.agg !== 'count') warnings.push(`metric ${JSON.stringify(metric)} needs a field unless agg is "count"`)
      continue
    }
    const column = columnOf(columns, metric.field)
    if (column === undefined) {
      warnings.push(`metric field "${metric.field}" does not exist. Available: ${columns.map((c) => c.name).slice(0, 20).join(', ')}`)
      continue
    }
    if (!['count', 'distinct', 'first', 'last', 'collect'].includes(metric.agg) && column.type !== 'number') {
      warnings.push(`metric "${metric.field}" is type ${column.type}; ${metric.agg} needs a numeric column — convert it in the collector or use agg "count"`)
    }
    if (column.nullRate > 0.3) {
      warnings.push(`metric "${metric.field}" is empty in ${Math.round(column.nullRate * 100)}% of rows; those rows are skipped`)
    }
  }

  if (card.viz === 'pie' || card.viz === 'donut') {
    const dimension = dimensions[0]
    const column = dimension === undefined ? undefined : columnOf(columns, dimension)
    if (column !== undefined && column.cardinality > 8) {
      warnings.push(`${card.viz} with ${column.cardinality} categories is unreadable; switch to "hbar" (top 20) or add a filter`)
    }
    if (dimensions.length > 1) warnings.push(`${card.viz} uses only the first dimension; drop the second or switch to "bar"`)
  }
  if (card.viz === 'scatter') {
    if (metrics.length < 2) warnings.push('scatter needs two metrics (x and y); add a second metric')
    checkScatterExtras(warnings, card, columns)
  }
  if (card.viz === 'line' || card.viz === 'area') {
    if (dimensions.length === 0) warnings.push(`${card.viz} needs a dimension on the x axis`)
    const column = dimensions[0] === undefined ? undefined : columnOf(columns, dimensions[0])
    if (column !== undefined && column.type !== 'time' && query.timeBucket === undefined) {
      warnings.push(`x axis "${column.name}" is type ${column.type}, not time; a line chart implies a time axis — use "bar" unless it really is ordered time`)
    }
  }
  if ((card.viz === 'bar' || card.viz === 'hbar') && metrics.length > 3) {
    warnings.push(`${metrics.length} metrics on one bar chart will be cramped; split into several cards`)
  }
  if (card.viz === 'bar' && query.stack === true && dimensions.length < 2 && metrics.length < 2) {
    warnings.push("stack needs a second dimension or several metrics; otherwise there is nothing to stack")
  }
  if ((card.viz === 'bar' || card.viz === 'line' || card.viz === 'area') && dimensions.length === 2 && metrics.length > 1) {
    warnings.push('two dimensions split the series, so only the first metric is drawn; drop a dimension or a metric')
  }
  if (dimensions.length === 2 && card.viz !== 'table' && card.viz !== 'heatmap' && card.viz !== 'echarts' && metrics.length > 1) {
    warnings.push('two dimensions split the series; use one metric, or viz "table"/"heatmap"')
  }
  if (card.viz === 'heatmap') {
    if (dimensions.length !== 2) warnings.push('heatmap needs exactly two dimensions: [xField, yField]')
    if (metrics.length !== 1) warnings.push('heatmap uses one metric as the cell value')
    const xColumn = dimensions[0] === undefined ? undefined : columnOf(columns, dimensions[0])
    const yColumn = dimensions[1] === undefined ? undefined : columnOf(columns, dimensions[1])
    if (xColumn !== undefined && xColumn.cardinality > 120) warnings.push(`heatmap x dimension "${xColumn.name}" has ${xColumn.cardinality} values; bucket it (timeBucket) or filter it below ~120`)
    if (yColumn !== undefined && yColumn.cardinality > 60) warnings.push(`heatmap y dimension "${yColumn.name}" has ${yColumn.cardinality} values; keep it below ~60`)
    if (xColumn !== undefined && yColumn !== undefined && xColumn.cardinality * yColumn.cardinality > 6000) {
      warnings.push('heatmap would draw more than 6000 cells; add a filter or bucket the x axis')
    }
  }
  if (card.viz === 'pivot') {
    if (dimensions.length !== 2) warnings.push('pivot needs exactly two dimensions: [rowField, columnField]')
    if (metrics.length !== 1) warnings.push('pivot uses exactly one metric as the cell value; got ' + metrics.length)
    const rowColumn = dimensions[0] === undefined ? undefined : columnOf(columns, dimensions[0])
    const columnColumn = dimensions[1] === undefined ? undefined : columnOf(columns, dimensions[1])
    if (rowColumn !== undefined && rowColumn.cardinality > 200) warnings.push(`pivot row dimension "${rowColumn.name}" has ${rowColumn.cardinality} values; filter it below ~200`)
    if (columnColumn !== undefined && columnColumn.cardinality > 60) warnings.push(`pivot column dimension "${columnColumn.name}" has ${columnColumn.cardinality} values; filter it below ~60`)
    if (rowColumn !== undefined && columnColumn !== undefined && rowColumn.cardinality * columnColumn.cardinality > 6000) {
      warnings.push('pivot would render more than 6000 cells; filter one dimension or use viz "table"')
    }
  }
  if (card.viz === 'funnel') {
    if (dimensions.length === 0) warnings.push('funnel needs a dimension for the stages')
    if (metrics.length !== 1) warnings.push('funnel uses one metric (the stage size)')
  }
  if (card.viz === 'gauge') {
    if (dimensions.length > 0) warnings.push('gauge shows a single value; drop dimensions')
    if (metrics.length !== 1) warnings.push('gauge uses exactly one metric')
    if (query.min !== undefined && query.max !== undefined && query.min >= query.max) warnings.push('gauge min must be smaller than max')
    if (query.thresholds !== undefined) {
      const list = Array.isArray(query.thresholds) ? query.thresholds : []
      for (const entry of list) {
        if (entry === null || typeof entry !== 'object' || typeof entry.value !== 'number') warnings.push('gauge thresholds must be [{ value: 60, color: "red" }]')
      }
    }
  }
  if (card.viz === 'treemap') {
    if (dimensions.length === 0) warnings.push('treemap needs a dimension for the tiles')
    if (metrics.length !== 1) warnings.push('treemap uses one metric (the tile size)')
  }
  if (card.viz === 'radar') {
    if (dimensions.length !== 1) warnings.push('radar needs one dimension (the axes/categories)')
    if (metrics.length === 0 || metrics.length > 3) warnings.push('radar uses 1–3 metrics')
  }
  if (card.viz === 'kpi' && query.trend !== undefined) {
    const trend = query.trend !== null && typeof query.trend === 'object' ? query.trend : {}
    if (trend.field !== undefined && columnOf(columns, String(trend.field)) === undefined) {
      warnings.push(`trend.field "${trend.field}" does not exist in the data source`)
    } else if (trend.field === undefined && !columns.some((column) => column.type === 'time')) {
      warnings.push('kpi trend needs a time column: add trend.field or include a date column in the data source')
    }
    if (trend.bucket !== undefined && !['hour', 'day', 'week', 'month', 'year'].includes(trend.bucket)) {
      warnings.push(`trend.bucket "${trend.bucket}" must be hour/day/week/month/year`)
    }
  }
  if (query.valueFormat !== undefined && typeof query.valueFormat !== 'string') {
    warnings.push('query.valueFormat must be a format string like "+0.00%"')
  }

  const seriesField = dimensions[1]
  if (seriesField !== undefined && (card.viz === 'line' || card.viz === 'area' || card.viz === 'bar')) {
    const column = columnOf(columns, seriesField)
    if (column !== undefined && column.cardinality > 8) {
      warnings.push(`"${seriesField}" splits the chart into ${column.cardinality} series; above 8 the legend and colours stop working — filter it down or use "table"`)
    }
  }

  if (card.viz === 'table') {
    checkCellStyle(warnings, card, columns)
    checkRowStyle(warnings, card, columns)
    checkTable(warnings, card, columns)
  }
  checkFilters(warnings, card, columns)
  if (card.viz === 'echarts' || card.option !== undefined) checkEcharts(warnings, card, columns)
  if (card.viz === 'markdown') {
    if (card.template === undefined && (card.text === undefined || card.text === '')) warnings.push('markdown card needs text or template')
    checkMarkdown(warnings, card)
  }
  checkControls(warnings, card, columns)
  checkActions(warnings, card, columns)
  checkBrush(warnings, card, columns)
  checkColorMap(warnings, card.query?.colorMap, 'query', card.viz === 'kpi')

  if (meta.truncated) warnings.push('the data source is truncated at the row cap; aggregates cover a subset of the data')
  return warnings
}

function checkComposite(card, columns, meta) {
  const warnings = []
  const panels = card.panels
  if (!Array.isArray(panels) || panels.length === 0) {
    return ['composite needs panels: [{ height, viz, query }, …]']
  }
  if (panels.length > 3) warnings.push('a composite card holds at most 3 panels')
  const heights = []
  for (const [index, panel] of panels.entries()) {
    if (panel === null || typeof panel !== 'object') { warnings.push(`panels[${index}] must be an object`); continue }
    const viz = panel.viz
    if (!COMPOSITE_VIZ.includes(viz)) warnings.push(`panels[${index}].viz "${viz}" is not supported in a composite (allowed: ${COMPOSITE_VIZ.join(', ')})`)
    heights.push(Number(panel.height))
    const nested = diagnoseOne({ ...panel, viz: COMPOSITE_VIZ.includes(viz) ? viz : 'line', query: panel.query ?? {} }, columns, {})
    warnings.push(...nested.map((warning) => `panels[${index}]: ${warning}`))
  }
  const valid = heights.filter((height) => Number.isFinite(height) && height > 0)
  if (valid.length === panels.length) {
    const sum = valid.reduce((a, b) => a + b, 0)
    if (Math.abs(sum - 1) > 0.2) warnings.push(`panel heights should add up to about 1 (got ${sum.toFixed(2)})`)
  }
  return warnings
}

/**
 * @param {object} card Normalised card.
 * @param {object[]} columns Output of profile().
 * @param {{ truncated?: boolean }} [meta]
 * @returns {string[]}
 */
export function diagnose(card, columns, meta = {}) {
  let warnings
  if (card.viz === 'composite') warnings = checkComposite(card, columns, meta)
  else warnings = diagnoseOne(card, columns, meta)
  checkColorMap(warnings, card.colorMap, 'card', card.viz === 'kpi')
  return [...new Set(warnings)].slice(0, MAX_WARNINGS)
}
