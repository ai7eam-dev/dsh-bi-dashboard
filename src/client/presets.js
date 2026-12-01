// Chart compilation: semantic spec + tidy rows -> ECharts option.
//
// This is where "视觉优秀" comes from. The agent never writes an ECharts option;
// it names a visualisation and the fields, and this module applies one curated
// preset per type so spacing, type sizes, legends, tooltips and number formats
// stay consistent across every card.
import { formatNumber } from './theme.js'

const FONT = 12

/** `sum_revenue` -> `revenue`; `avg_price` -> `price`; `count` -> a localised word. */
export function metricLabel(metric, locale = 'zh-CN') {
  if (metric === 'count') return /^zh/i.test(locale) ? '数量' : 'count'
  const match = /^(count|sum|avg|min|max|distinct)_(.+)$/.exec(metric)
  return match === null ? metric : match[2]
}

export function metricSuffix(metric) {
  const match = /^(count|sum|avg|min|max|distinct)_/.exec(metric)
  if (match === null) return ''
  return { count: ' 条数', sum: ' 合计', avg: ' 均值', min: ' 最小', max: ' 最大', distinct: ' 去重' }[match[1]] ?? ''
}

function axisCommon(theme) {
  return {
    axisLine: { lineStyle: { color: theme.border } },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: FONT },
    splitLine: { lineStyle: { color: theme.border, type: 'dashed' } },
  }
}

function baseOption(theme) {
  return {
    animationDuration: 320,
    color: theme.palette,
    textStyle: { fontFamily: 'inherit', color: theme.text, fontSize: FONT },
    grid: { left: 8, right: 12, top: 28, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: theme.bg,
      borderColor: theme.border,
      textStyle: { color: theme.text, fontSize: FONT },
      axisPointer: { lineStyle: { color: theme.border } },
      valueFormatter: (value) => formatNumber(value, theme.locale),
    },
    legend: {
      show: false,
      type: 'scroll',
      top: 0,
      left: 0,
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: theme.muted, fontSize: FONT },
    },
  }
}

function seriesFrom(rows, dimension, metric, type, theme) {
  return {
    name: metricLabel(metric, theme.locale),
    type,
    data: rows.map((row) => row[metric]),
    smooth: type === 'line',
    showSymbol: rows.length <= 40,
    symbolSize: 5,
    lineStyle: { width: 2 },
    areaStyle: type === 'line' || type === 'area' ? { opacity: 0.12 } : undefined,
    barMaxWidth: 26,
    emphasis: { focus: 'series' },
  }
}

/**
 * Split rows into one series per value of the second dimension.
 *
 * `dimensions: ['date', 'vendor']` is how the agent naturally asks for "price
 * over time by vendor"; without this the chart would silently collapse three
 * vendors into one averaged line.
 */
function pivot(rows, xDimension, seriesDimension, metric) {
  const xs = []
  const seenX = new Set()
  const seriesNames = []
  const seenSeries = new Set()
  const cells = new Map()
  for (const row of rows) {
    const x = String(row[xDimension] ?? '')
    const name = String(row[seriesDimension] ?? '')
    if (!seenX.has(x)) { seenX.add(x); xs.push(x) }
    if (!seenSeries.has(name)) { seenSeries.add(name); seriesNames.push(name) }
    cells.set(`${x}\u0001${name}`, row[metric])
  }
  return {
    xs,
    series: seriesNames.map((name) => ({
      name,
      data: xs.map((x) => cells.get(`${x}\u0001${name}`) ?? null),
    })),
  }
}

function multiSeries(rows, dimensions, metrics, type, theme, horizontal = false) {
  const option = baseOption(theme)
  const [xDimension, seriesDimension] = dimensions
  const split = seriesDimension !== undefined && metrics.length === 1
  const categories = split
    ? pivot(rows, xDimension, seriesDimension, metrics[0]).xs
    : rows.map((row) => String(row[xDimension] ?? ''))
  const axis = axisCommon(theme)
  const valueLabel = { ...axis.axisLabel, formatter: (v) => formatNumber(v, theme.locale) }
  // Time series must not be forced to a zero baseline: a 3.2–3.9 price band
  // flattened onto 0–5 reads as "no change at all".
  const startAtZero = type === 'bar' || type === 'hbar'

  if (horizontal) {
    option.yAxis = { type: 'category', data: categories, inverse: true, ...axis, splitLine: { show: false } }
    option.xAxis = { type: 'value', ...axis, scale: false, axisLabel: valueLabel }
  } else {
    option.xAxis = {
      type: 'category',
      data: categories,
      ...axis,
      splitLine: { show: false },
      // 30 daily labels in a 400px card overlap into mush; let ECharts thin them.
      axisLabel: { ...axis.axisLabel, hideOverlap: true, interval: 'auto', margin: 8 },
    }
    option.yAxis = { type: 'value', ...axis, scale: !startAtZero, axisLabel: valueLabel }
  }

  if (split) {
    const { series } = pivot(rows, xDimension, seriesDimension, metrics[0])
    option.legend = { ...option.legend, show: series.length > 1 }
    option.series = series.map((entry) => ({
      name: entry.name,
      type: type === 'area' ? 'line' : type,
      data: entry.data,
      smooth: type === 'line' || type === 'area',
      showSymbol: categories.length <= 40,
      symbolSize: 5,
      lineStyle: { width: 2 },
      areaStyle: type === 'area' ? { opacity: 0.12 } : undefined,
      barMaxWidth: 26,
      emphasis: { focus: 'series' },
    }))
  } else {
    option.legend = { ...option.legend, show: metrics.length > 1 }
    option.series = metrics.map((metric) => seriesFrom(rows, xDimension, metric, type === 'area' ? 'line' : type, theme))
  }
  if (option.legend.show) option.grid = { ...option.grid, top: 40 }
  if (type === 'bar' || type === 'hbar') {
    const labelBars = categories.length <= 12 && option.series.length <= 2
    for (const series of option.series) {
      series.areaStyle = undefined
      series.smooth = false
      // A bar near the top of a 0-based axis looks the same as its neighbour;
      // the printed value is what makes the comparison exact.
      if (labelBars) {
        series.label = {
          show: true,
          position: horizontal ? 'right' : 'top',
          color: theme.muted,
          fontSize: 11,
          formatter: (params) => formatNumber(params.value, theme.locale),
        }
      }
    }
  }
  return option
}

/** Donut geometry, shared by the chart option and the centre overlay. */
export function donutGeometry(layout) {
  const wide = (layout?.w ?? 6) >= 8
  return {
    wide,
    center: wide ? ['34%', '52%'] : ['50%', '42%'],
    radius: wide ? ['40%', '64%'] : ['32%', '52%'],
  }
}

function pieOption(rows, dimension, metric, theme, donut, wide) {
  const option = baseOption(theme)
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => `${params.marker}${params.name}  ${formatNumber(params.value, theme.locale)} (${params.percent}%)`,
  }
  // A four-column card is too narrow for a right-hand legend: it lands on the
  // ring. Narrow cards get a bottom legend and a smaller radius instead.
  option.legend = wide
    ? {
        ...option.legend,
        show: true,
        orient: 'vertical',
        right: 4,
        top: 'middle',
        itemGap: 10,
        formatter: (name) => (name.length > 12 ? `${name.slice(0, 11)}…` : name),
      }
    : {
        ...option.legend,
        show: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemGap: 12,
        formatter: (name) => (name.length > 8 ? `${name.slice(0, 7)}…` : name),
      }
  option.grid = undefined
  const geometry = donutGeometry({ w: wide ? 8 : 4 })
  const center = geometry.center
  const radius = donut ? geometry.radius : (wide ? ['0%', '62%'] : ['0%', '52%'])
  option.series = [{
    type: 'pie',
    radius,
    center,
    data: rows.map((row) => ({ name: String(row[dimension] ?? ''), value: row[metric] })),
    label: { show: false },
    labelLine: { show: false },
    emphasis: { scaleSize: 4 },
    itemStyle: { borderColor: theme.bg, borderWidth: 2 },
  }]
  if (donut) {
    // The hole is the natural place for the total; the React overlay draws it so
    // the number uses the same font stack as the rest of the card.
  }
  return option
}

function scatterOption(rows, metrics, theme) {
  const option = baseOption(theme)
  const [xMetric, yMetric] = metrics
  // In a four-column card there is no room for rotated axis names: the title
  // already says what is plotted, and the tooltip repeats it on hover.
  option.grid = { left: 8, right: 16, top: 24, bottom: 8, containLabel: true }
  option.xAxis = {
    type: 'value',
    ...axisCommon(theme),
    axisLabel: { ...axisCommon(theme).axisLabel, formatter: (v) => formatNumber(v, theme.locale) },
  }
  option.yAxis = {
    type: 'value',
    ...axisCommon(theme),
    axisLabel: { ...axisCommon(theme).axisLabel, formatter: (v) => formatNumber(v, theme.locale) },
  }
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => `${metricLabel(xMetric, theme.locale)} ${formatNumber(params.value[0], theme.locale)}<br/>${metricLabel(yMetric, theme.locale)} ${formatNumber(params.value[1], theme.locale)}`,
  }
  option.series = [{
    type: 'scatter',
    symbolSize: 8,
    data: rows.map((row) => [row[xMetric], row[yMetric]]),
    itemStyle: { opacity: 0.75 },
  }]
  return option
}

/**
 * Build the ECharts option for a card, or null when the card is not an ECharts
 * visualisation (table, kpi, markdown) or has no data.
 * @param {object} card
 * @param {object} theme
 */
export function buildOption(card, theme) {
  const data = card.data ?? {}
  const rows = Array.isArray(data.rows) ? data.rows : []
  if (rows.length === 0) return null
  const dimensions = Array.isArray(data.dimensions) ? data.dimensions : []
  const metrics = Array.isArray(data.metrics) ? data.metrics : []
  const dimension = dimensions[0]
  const wide = (card.layout?.w ?? 6) >= 8

  switch (card.viz) {
    case 'line':
    case 'area':
      return metrics.length === 0 || dimension === undefined ? null : multiSeries(rows, dimensions, metrics, card.viz, theme)
    case 'bar':
      return metrics.length === 0 || dimension === undefined ? null : multiSeries(rows, dimensions, metrics, 'bar', theme)
    case 'hbar':
      return metrics.length === 0 || dimension === undefined ? null : multiSeries(rows, dimensions, metrics.slice(0, 1), 'bar', theme, true)
    case 'pie':
      return metrics.length === 0 || dimension === undefined ? null : pieOption(rows, dimension, metrics[0], theme, false, wide)
    case 'donut':
      return metrics.length === 0 || dimension === undefined ? null : pieOption(rows, dimension, metrics[0], theme, true, wide)
    case 'scatter':
      return metrics.length < 2 ? null : scatterOption(rows, metrics, theme)
    default:
      return null
  }
}

/** Total width/height the card should give the canvas: 12-col grid, 4 rows minimum. */
export function canvasHeight(layout) {
  const rows = Math.max(3, layout?.h ?? 4)
  return Math.max(140, rows * 44 - 24)
}
