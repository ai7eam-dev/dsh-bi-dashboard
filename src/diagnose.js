// Turn a card definition plus the column profile into warnings the agent can act
// on. This is the whole feedback loop: the model never sees the chart, only
// these sentences, so each one names the field and what to do about it.
import { CHART_IDS } from './chart-types.js'

const MAX_WARNINGS = 8

function columnOf(columns, name) {
  return columns.find((column) => column.name === name)
}

/**
 * @param {object} card Normalised card.
 * @param {object[]} columns Output of profile().
 * @param {{ truncated?: boolean }} [meta]
 * @returns {string[]}
 */
export function diagnose(card, columns, meta = {}) {
  const warnings = []
  const query = card.query ?? {}
  const dimensions = Array.isArray(query.dimensions) ? query.dimensions : []
  const metrics = Array.isArray(query.metrics) ? query.metrics : []

  if (!CHART_IDS.includes(card.viz)) {
    warnings.push(`viz "${card.viz}" is not one of ${CHART_IDS.join(', ')}`)
  }

  for (const field of dimensions) {
    const column = columnOf(columns, field)
    if (column === undefined) {
      warnings.push(`dimension "${field}" does not exist. Available: ${columns.map((c) => c.name).slice(0, 20).join(', ')}`)
      continue
    }
    if (column.cardinality > 50 && card.viz !== 'table') {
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
    if (metric.agg !== 'count' && metric.agg !== 'distinct' && column.type !== 'number') {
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
  if (card.viz === 'scatter' && metrics.length < 2) {
    warnings.push('scatter needs two metrics (x and y); add a second metric')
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
  if (dimensions.length === 2 && metrics.length > 1) {
    warnings.push('two dimensions split the series, so only the first metric is drawn; drop a dimension or a metric')
  }
  const seriesField = dimensions[1]
  if (seriesField !== undefined && (card.viz === 'line' || card.viz === 'area' || card.viz === 'bar')) {
    const column = columnOf(columns, seriesField)
    if (column !== undefined && column.cardinality > 8) {
      warnings.push(`"${seriesField}" splits the chart into ${column.cardinality} series; above 8 the legend and colours stop working — filter it down or use "table"`)
    }
  }
  if (meta.truncated) warnings.push('the data source is truncated at the row cap; aggregates cover a subset of the data')

  return warnings.slice(0, MAX_WARNINGS)
}
