// Chart compilation: semantic spec + tidy rows -> ECharts option.
//
// This is where "视觉优秀" comes from. The agent never writes an ECharts option;
// it names a visualisation and the fields, and this module applies one curated
// preset per type so spacing, type sizes, legends, tooltips and number formats
// stay consistent across every card.
import { formatNumber } from './theme.js'
import { resolveColor, withAlpha, asNumber, aliasMap, resolveName, formatCellValue, readableOn } from './dynamic.js'

const FONT = 12
const ECHARTS_TOP_KEYS = [
  'title', 'legend', 'grid', 'xAxis', 'yAxis', 'tooltip', 'series', 'visualMap',
  'dataZoom', 'brush', 'toolbox', 'graphic', 'polar', 'radiusAxis', 'angleAxis',
  'radar', 'color', 'backgroundColor', 'textStyle', 'animation',
  'animationDuration', 'animationEasing', 'axisPointer',
]
const ECHARTS_SERIES_KEYS = [
  'type', 'name', 'data', 'dataFrom', 'label', 'labelLine', 'labelLayout',
  'itemStyle', 'lineStyle', 'areaStyle', 'markArea', 'markLine', 'markPoint',
  'symbol', 'symbolSize', 'symbolRotate', 'symbolOffset', 'encode', 'stack',
  'smooth', 'step', 'connectNulls', 'clip', 'barWidth', 'barMaxWidth', 'barGap',
  'barCategoryGap', 'showSymbol', 'showBackground', 'backgroundStyle', 'radius',
  'center', 'roseType', 'sort', 'startAngle', 'clockwise', 'minAngle', 'itemGap',
  'emphasis', 'blur', 'select', 'yAxisIndex', 'xAxisIndex', 'visualMapIndex',
  'universalTransition', 'trailLength', 'trailOpacity', 'coordinateSystem',
  'dimensions', 'seriesLayoutBy', 'roam', 'scale', 'aspectScale', 'layout',
  'edgeShape', 'nodeScaleRatio', 'progressive', 'progressiveThreshold', 'large',
  'largeThreshold', 'z', 'zlevel', 'silent',
]

/** `sum_revenue` -> `revenue`; `avg_price` -> `price`; `count` -> a localised word. */
export function metricLabel(metric, locale = 'zh-CN') {
  if (metric === 'count') return /^zh/i.test(locale) ? '数量' : 'count'
  const match = /^(count|sum|avg|min|max|distinct|first|last|collect)_(.+)$/.exec(metric)
  return match === null ? metric : match[2]
}

export function metricSuffix(metric) {
  const match = /^(count|sum|avg|min|max|distinct|first|last|collect)_/.exec(metric)
  if (match === null) return ''
  return {
    count: ' 条数', sum: ' 合计', avg: ' 均值', min: ' 最小', max: ' 最大',
    distinct: ' 去重', first: ' 首值', last: ' 末值', collect: ' 序列',
  }[match[1]] ?? ''
}

function axisCommon(theme) {
  // Ant Design / AntV charts carry hierarchy with a single hairline grid and no
  // axis rule; dashed split lines read as "engineering drawing", solid as product.
  return {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: 11, margin: 8 },
    splitLine: { lineStyle: { color: theme.divider ?? theme.border, width: 1 } },
  }
}

function valueText(value, format, theme) {
  return format === undefined ? formatNumber(value, theme.locale) : formatCellValue(value, format, theme.locale)
}

function baseOption(theme, format) {
  return {
    animationDuration: 320,
    color: theme.palette,
    textStyle: { fontFamily: theme.fontFamily ?? 'inherit', color: theme.text, fontSize: FONT },
    grid: { left: 4, right: 8, top: 24, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: theme.bg,
      borderColor: theme.border,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: theme.text, fontSize: FONT },
      extraCssText: `border-radius:8px;box-shadow:${theme.dark ? '0 8px 24px rgba(0,0,0,.45)' : '0 6px 16px rgba(15,17,21,.10), 0 2px 6px rgba(15,17,21,.06)'};`,
      axisPointer: { lineStyle: { color: theme.border } },
      valueFormatter: (value) => valueText(value, format, theme),
    },
    legend: {
      show: false,
      type: 'scroll',
      top: 0,
      left: 0,
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 14,
      icon: 'circle',
      padding: [0, 0, 2, 0],
      textStyle: { color: theme.muted, fontSize: 11 },
    },
  }
}

/** Fixed colour mapping (dashboard/card colorMap) beats the rotating palette. */
export function seriesColor(name, index, card, theme) {
  const value = card?.colorMap?.[name] ?? card?.data?.colorMap?.[name]
  const resolved = resolveColor(value, theme)
  if (resolved !== undefined) return resolved
  return theme.palette[index % theme.palette.length]
}

/**
 * Optional per-metric presentation declared as { label?, format?, unit? }.
 * The host carries it on data.columns, in the same order as data.metrics.
 */
export function metricMeta(data, index) {
  const columns = Array.isArray(data?.columns) ? data.columns : []
  const metricColumns = columns.filter((column) => column !== null && typeof column === 'object' && column.kind === 'metric')
  const column = metricColumns[index]
  if (column === null || column === undefined) return {}
  return {
    ...(typeof column.label === 'string' && column.label !== '' ? { label: column.label } : {}),
    ...(typeof column.format === 'string' && column.format !== '' ? { format: column.format } : {}),
    ...(typeof column.unit === 'string' && column.unit !== '' ? { unit: column.unit } : {}),
  }
}

/** Label with its unit folded in once: 收入（亿元）. */
export function metricDisplayLabel(metric, data, index, locale) {
  const meta = metricMeta(data, index)
  const base = meta.label ?? metricLabel(metric, locale)
  return meta.unit === undefined ? base : `${base}（${meta.unit}）`
}

/**
 * One number, one format: a metric's own format wins over the card fallback,
 * and the unit is appended only at the place it is shown.
 */
export function formatMetricValue(value, meta, fallback, locale, options = {}) {
  const format = meta?.format ?? fallback
  const text = format === undefined ? formatNumber(value, locale) : formatCellValue(value, format, locale)
  if (meta?.unit === undefined || options.unit === false) return text
  // "75%" not "75 %"; every other unit gets a thin space-ish separator.
  const joiner = meta.unit === '%' || meta.unit === '％' ? '' : ' '
  return `${text}${joiner}${meta.unit}`
}

function seriesFrom(rows, metric, type, theme) {
  return {
    name: metricLabel(metric, theme.locale),
    // "area" is a line series with a fill, not an ECharts series type.
    type: type === 'area' ? 'line' : type,
    data: rows.map((row) => row[metric]),
    smooth: type === 'line' || type === 'area',
    showSymbol: rows.length <= 24,
    symbolSize: 4,
    lineStyle: { width: 2 },
    // Only an "area" chart fills under the line. Filling every line chart stacks
    // overlapping translucent bands until a multi-metric card turns muddy.
    areaStyle: type === 'area' ? { opacity: 0.14 } : undefined,
    barMaxWidth: 24,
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

/** Stacked bar with an optional 100% normalisation per category. */
function applyStacking(option, rows, dimensions, metrics, type, query, horizontal) {
  const stack = query?.stack
  if (type !== 'bar' || (stack !== true && stack !== 'percent')) return option
  const percent = stack === 'percent'
  if (option.series.length === 0) return option
  if (percent) {
    const lengths = option.series[0].data.length
    const totals = new Array(lengths).fill(0)
    for (const series of option.series) {
      series.data.forEach((value, index) => { totals[index] += Number(value) || 0 })
    }
    for (const series of option.series) {
      series.data = series.data.map((value, index) => {
        const total = totals[index]
        return total === 0 ? 0 : Math.round((((Number(value) || 0) / total) * 100) * 100) / 100
      })
      series.stack = 'total'
      series.areaStyle = undefined
    }
    if (horizontal) {
      option.xAxis = { ...option.xAxis, max: 100, axisLabel: { ...(option.xAxis?.axisLabel ?? {}), formatter: (value) => `${value}%` } }
    } else {
      option.yAxis = { ...option.yAxis, max: 100, axisLabel: { ...(option.yAxis?.axisLabel ?? {}), formatter: (value) => `${value}%` } }
    }
  } else {
    for (const series of option.series) series.stack = 'total'
  }
  return option
}

function multiSeries(rows, dimensions, metrics, type, theme, options = {}) {
  const option = baseOption(theme, options.query?.valueFormat)
  const [xDimension, seriesDimension] = dimensions
  const split = seriesDimension !== undefined && metrics.length === 1
  const categories = split
    ? pivot(rows, xDimension, seriesDimension, metrics[0]).xs
    : rows.map((row) => String(row[xDimension] ?? ''))
  const axis = axisCommon(theme)
  const data = options.data ?? {}
  const metas = metrics.map((_, index) => metricMeta(data, index))
  const queryFormat = options.query?.valueFormat
  const valueLabel = {
    ...axis.axisLabel,
    formatter: (value) => formatMetricValue(value, metas[0], queryFormat, theme.locale),
  }
  // Time series must not be forced to a zero baseline: a 3.2–3.9 price band
  // flattened onto 0–5 reads as "no change at all".
  const startAtZero = type === 'bar' || type === 'hbar'
  const horizontal = options.horizontal === true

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
  // Bars grow from a baseline, so they keep one hairline axis rule; lines read
  // better floating on the grid alone.
  // Vertical bars stand on the category axis at the bottom; horizontal bars
  // stand on the category axis at the left. Lines keep no axis rule at all.
  const baseline = { show: true, lineStyle: { color: theme.divider ?? theme.border } }
  if (type === 'bar' || type === 'hbar') {
    if (horizontal) option.yAxis = { ...option.yAxis, axisLine: baseline }
    else option.xAxis = { ...option.xAxis, axisLine: baseline }
  }

  const card = { colorMap: options.colorMap }
  if (split) {
    const { series } = pivot(rows, xDimension, seriesDimension, metrics[0])
    option.legend = { ...option.legend, show: series.length > 1 }
    option.series = series.map((entry, index) => {
      const color = seriesColor(entry.name, index, card, theme)
      return {
        name: entry.name,
        type: type === 'area' ? 'line' : type,
        data: entry.data,
        smooth: type === 'line' || type === 'area',
        showSymbol: categories.length <= 24,
        symbolSize: 4,
        itemStyle: { color, ...(type === 'bar' ? { borderRadius: [3, 3, 0, 0] } : {}) },
        lineStyle: { width: 2, color },
        areaStyle: type === 'area' ? { opacity: 0.14, color } : undefined,
        barMaxWidth: 24,
        emphasis: { focus: 'series' },
        tooltip: { valueFormatter: (value) => formatMetricValue(value, metas[0], queryFormat, theme.locale) },
      }
    })
  } else {
    option.legend = { ...option.legend, show: metrics.length > 1 }
    option.series = metrics.map((metric, index) => {
      const series = seriesFrom(rows, metric, type, theme)
      const color = seriesColor(metricLabel(metric, theme.locale), index, card, theme)
      // Legend/label carries the unit; the colour lookup keeps the base label so
      // a dashboard colorMap keyed by "收入" still matches "收入（亿元）".
      series.name = metricDisplayLabel(metric, data, index, theme.locale)
      series.itemStyle = { ...(series.itemStyle ?? {}), color }
      if (series.lineStyle !== undefined) series.lineStyle = { ...series.lineStyle, color }
      if (series.areaStyle !== undefined) series.areaStyle = { ...series.areaStyle, color }
      series.tooltip = { valueFormatter: (value) => formatMetricValue(value, metas[index], queryFormat, theme.locale) }
      return series
    })
  }
  if (option.legend.show) option.grid = { ...option.grid, top: 40 }
  if (type === 'bar' || type === 'hbar') {
    const labelBars = categories.length <= 12 && option.series.length <= 2
    for (const series of option.series) {
      series.areaStyle = undefined
      series.smooth = false
      series.itemStyle = {
        ...(series.itemStyle ?? {}),
        borderRadius: horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0],
      }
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
  applyStacking(option, rows, dimensions, metrics, type, options.query, horizontal)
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

function pieOption(rows, dimension, metric, theme, donut, wide, colorMap, format, cardData) {
  const option = baseOption(theme, format)
  const meta = metricMeta(cardData, 0)
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => `${params.marker}${params.name}  ${formatMetricValue(params.value, meta, format, theme.locale)} (${params.percent}%)`,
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
  const data = rows.map((row, index) => {
    const name = String(row[dimension] ?? '')
    return {
      name,
      value: row[metric],
      itemStyle: { color: seriesColor(name, index, { colorMap }, theme), borderColor: theme.bg, borderWidth: 2, borderRadius: 3 },
    }
  })
  option.series = [{
    type: 'pie',
    radius,
    center,
    data,
    label: { show: false },
    labelLine: { show: false },
    emphasis: { scaleSize: 4 },
    itemStyle: { borderColor: theme.bg, borderWidth: 2 },
  }]
  return option
}

function parseTrail(value) {
  let list
  if (Array.isArray(value)) list = value
  else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed.startsWith('[')) return []
    try {
      list = JSON.parse(trimmed)
    } catch {
      return []
    }
  } else return []
  if (!Array.isArray(list)) return []
  const points = []
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const x = asNumber(entry[0])
    const y = asNumber(entry[1])
    if (x === undefined || y === undefined) continue
    points.push([x, y])
  }
  return points
}

/** Scatter preset, including the RRG extensions (labels, trails, quadrants). */
function scatterOption(rows, metrics, dimensions, query, theme, data) {
  const alias = aliasMap(data)
  const option = baseOption(theme, query?.valueFormat)
  const [xMetric, yMetric] = metrics
  // In a four-column card there is no room for rotated axis names: the title
  // already says what is plotted, and the tooltip repeats it on hover.
  option.grid = { left: 8, right: 16, top: 24, bottom: 8, containLabel: true }
  const xRange = Array.isArray(query?.xRange) ? query.xRange : undefined
  const yRange = Array.isArray(query?.yRange) ? query.yRange : undefined
  option.xAxis = {
    type: 'value',
    ...axisCommon(theme),
    ...(xRange === undefined ? {} : { min: xRange[0], max: xRange[1] }),
    axisLabel: { ...axisCommon(theme).axisLabel, formatter: (value) => formatNumber(value, theme.locale) },
  }
  option.yAxis = {
    type: 'value',
    ...axisCommon(theme),
    ...(yRange === undefined ? {} : { min: yRange[0], max: yRange[1] }),
    axisLabel: { ...axisCommon(theme).axisLabel, formatter: (value) => formatNumber(value, theme.locale) },
  }
  const labelField = query?.labelField ?? dimensions?.[0]
  const labelKey = resolveName(labelField, alias)
  const sizeField = query?.sizeField
  const sizeKey = resolveName(sizeField, alias)
  const trailField = query?.trailField
  const trailKey = resolveName(trailField, alias)

  const sizeValues = sizeKey === undefined ? [] : rows.map((row) => asNumber(row[sizeKey])).filter((n) => n !== undefined)
  const sizeMin = sizeValues.length > 0 ? Math.min(...sizeValues) : 0
  const sizeMax = sizeValues.length > 0 ? Math.max(...sizeValues) : 1
  const sizeSpan = sizeMax - sizeMin || 1

  const dataItems = rows.map((row) => {
    const item = {
      value: [asNumber(row[xMetric]), asNumber(row[yMetric])],
      ...(labelKey === undefined ? {} : { name: String(row[labelKey] ?? '') }),
    }
    if (sizeKey !== undefined) {
      const n = asNumber(row[sizeKey])
      item.symbolSize = n === undefined ? 8 : 7 + ((n - sizeMin) / sizeSpan) * 15
    }
    // Points only get individual colours when the card declares a mapping; a
    // bare scatter keeps one coherent series colour.
    const mapped = resolveColor(query?.colorMap?.[String(item.name ?? '')], theme)
    if (mapped !== undefined) item.itemStyle = { color: mapped }
    return item
  })

  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => {
      const name = params?.data?.name ?? params?.name
      const values = Array.isArray(params?.value) ? params.value : []
      const lines = [
        name === undefined || name === '' ? undefined : `<b>${name}</b>`,
        `${metricLabel(xMetric, theme.locale)} ${formatNumber(values[0], theme.locale)}`,
        `${metricLabel(yMetric, theme.locale)} ${formatNumber(values[1], theme.locale)}`,
      ]
      return lines.filter(Boolean).join('<br/>')
    },
  }
  option.series = [{
    type: 'scatter',
    symbolSize: 8,
    data: dataItems,
    itemStyle: { opacity: 0.8 },
    // RRG needs the industry name next to the point; the label is what turns a
    // cloud of dots into a readable quadrant map.
    label: labelKey === undefined
      ? { show: false }
      : {
          show: true,
          position: 'right',
          distance: 3,
          formatter: (params) => params.data?.name ?? params.name ?? '',
          color: theme.muted,
          fontSize: 11,
        },
    labelLayout: { hideOverlap: true },
    emphasis: { scale: 1.2, focus: 'self' },
  }]

  if (query?.quadrants !== undefined) {
    const quadrants = query.quadrants ?? {}
    const labels = quadrants.labels ?? {}
    const fallback = /^zh/i.test(theme.locale)
      ? { tr: '领涨', tl: '转弱', bl: '落后', br: '转强' }
      : { tr: 'Leading', tl: 'Weakening', bl: 'Lagging', br: 'Improving' }
    const text = { ...fallback, ...labels }
    const visible = Object.entries(text).filter(([, value]) => typeof value === 'string' && value !== '')
    const xNumbers = rows.map((row) => asNumber(row[xMetric])).filter((n) => n !== undefined)
    const yNumbers = rows.map((row) => asNumber(row[yMetric])).filter((n) => n !== undefined)
    const xPad = (Math.max(...(xNumbers.length ? xNumbers : [1])) - Math.min(...(xNumbers.length ? xNumbers : [0]))) * 0.12 || 1
    const yPad = (Math.max(...(yNumbers.length ? yNumbers : [1])) - Math.min(...(yNumbers.length ? yNumbers : [0]))) * 0.12 || 1
    const xMin = xRange?.[0] ?? Math.min(...(xNumbers.length ? xNumbers : [0])) - xPad
    const xMax = xRange?.[1] ?? Math.max(...(xNumbers.length ? xNumbers : [1])) + xPad
    const yMin = yRange?.[0] ?? Math.min(...(yNumbers.length ? yNumbers : [0])) - yPad
    const yMax = yRange?.[1] ?? Math.max(...(yNumbers.length ? yNumbers : [1])) + yPad
    option.xAxis = { ...option.xAxis, min: xMin, max: xMax }
    option.yAxis = { ...option.yAxis, min: yMin, max: yMax }
    const qx = typeof quadrants.x === 'number' ? quadrants.x : (xMin + xMax) / 2
    const qy = typeof quadrants.y === 'number' ? quadrants.y : (yMin + yMax) / 2
    const corner = (name, color, from, to) => [
      { name, xAxis: from[0], yAxis: from[1], itemStyle: { color: withAlpha(color, 0.07) } },
      { xAxis: to[0], yAxis: to[1] },
    ]
    option.series[0].markArea = {
      silent: true,
      label: { show: true, position: 'inside', color: theme.faint, fontSize: 11 },
      data: [
        corner(text.tr, theme.up, [qx, qy], [xMax, yMax]),
        corner(text.tl, theme.warn, [xMin, qy], [qx, yMax]),
        corner(text.bl, theme.faint, [xMin, yMin], [qx, qy]),
        corner(text.br, theme.accent, [qx, yMin], [xMax, qy]),
      ].filter((_, index) => visible[index] !== undefined),
    }
  }

  if (trailKey !== undefined) {
    const points = []
    for (const row of rows) {
      const trail = parseTrail(row[trailKey])
      for (const point of trail) points.push(point)
      points.push([null, null])
    }
    option.series.push({
      type: 'line',
      data: points,
      symbol: 'none',
      silent: true,
      z: 1,
      tooltip: { show: false },
      lineStyle: { width: 1.2, color: theme.faint, opacity: 0.45 },
    })
  }
  return option
}

/** 日期 × 行业 的热力条。 */
function heatmapOption(rows, dimensions, metrics, query, theme) {
  const option = baseOption(theme, query?.valueFormat)
  const [xDimension, yDimension] = dimensions
  const metric = metrics[0]
  const xs = []
  const ys = []
  const xIndex = new Map()
  const yIndex = new Map()
  for (const row of rows) {
    const x = String(row[xDimension] ?? '')
    const y = String(row[yDimension] ?? '')
    if (!xIndex.has(x)) { xIndex.set(x, xs.length); xs.push(x) }
    if (!yIndex.has(y)) { yIndex.set(y, ys.length); ys.push(y) }
  }
  const cells = rows.map((row) => [
    xIndex.get(String(row[xDimension] ?? '')),
    yIndex.get(String(row[yDimension] ?? '')),
    asNumber(row[metric]) ?? null,
  ])
  const numbers = cells.map((cell) => cell[2]).filter((value) => typeof value === 'number')
  const min = typeof query?.min === 'number' ? query.min : (numbers.length > 0 ? Math.min(...numbers) : 0)
  const max = typeof query?.max === 'number' ? query.max : (numbers.length > 0 ? Math.max(...numbers) : 1)
  // A five-stop ramp instead of three: the jump from mid blue to #1d4ed8 made
  // most cells look equally saturated. Modelled on the AntV blue ramp.
  const palette = Array.isArray(query?.colorScale) && query.colorScale.length >= 2
    ? query.colorScale
    : (theme.dark
        ? ['#1b2a44', '#1f4a7a', '#2b6cb0', '#4d94ff', '#b7c8fe']
        : ['#f0f7ff', '#cfe5ff', '#8fc3ff', '#4d94ff', '#1d6fe0'])
  const axis = axisCommon(theme)
  option.grid = { left: 8, right: 58, top: 20, bottom: 8, containLabel: true }
  option.xAxis = {
    type: 'category',
    data: xs,
    ...axis,
    splitLine: { show: false },
    axisLabel: { ...axis.axisLabel, hideOverlap: true },
  }
  option.yAxis = {
    type: 'category',
    data: ys,
    inverse: true,
    ...axis,
    splitLine: { show: false },
    axisLabel: { ...axis.axisLabel, width: 90, overflow: 'truncate' },
  }
  const dense = xs.length * ys.length > 90
  option.visualMap = {
    min,
    max: max === min ? min + 1 : max,
    calculable: true,
    orient: 'vertical',
    right: 2,
    top: 'middle',
    itemWidth: 10,
    itemHeight: Math.max(50, Math.min(140, ys.length * 12)),
    textStyle: { color: theme.faint, fontSize: 10 },
    inRange: { color: palette },
  }
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => {
      const [x, y, value] = params.value ?? []
      return `${xs[x] ?? ''} · ${ys[y] ?? ''}<br/>${metricLabel(metric, theme.locale)} ${formatNumber(value, theme.locale)}`
    },
  }
  option.series = [{
    type: 'heatmap',
    data: cells,
    label: { show: query?.showLabel === true || (!dense && xs.length * ys.length <= 60), fontSize: 10, color: theme.text },
    // Borderless cells that share edges. Rounded corners leave a diamond of
    // background at every four-cell junction, and a white 1px grid reads like a
    // spreadsheet; a continuous surface is what a heatmap wants.
    itemStyle: { borderRadius: 0 },
    emphasis: { itemStyle: { shadowBlur: 6, shadowColor: theme.dark ? 'rgba(0,0,0,.5)' : 'rgba(15,17,21,.18)' } },
  }]
  return option
}

/** One hue, lightening toward the card background: for ordered stages. */
function ordinalRamp(count, theme) {
  const base = hexToRgb(theme.accent) ?? [65, 118, 230]
  const backdrop = hexToRgb(theme.bg) ?? [255, 255, 255]
  const colors = []
  for (let index = 0; index < count; index += 1) {
    const t = count <= 1 ? 0 : (index / (count - 1)) * 0.66
    const mixed = base.map((channel, i) => Math.round(channel + (backdrop[i] - channel) * t))
    colors.push(`rgb(${mixed.join(',')})`)
  }
  return colors
}

/** One hue darkened by value: sequential encoding for area-sized marks. */
function sequentialColor(value, min, max, theme) {
  const base = hexToRgb(theme.accent) ?? [65, 118, 230]
  const backdrop = hexToRgb(theme.bg) ?? [255, 255, 255]
  const span = max - min
  const t = span <= 0 ? 0.6 : 0.18 + 0.72 * ((value - min) / span)
  const mixed = backdrop.map((channel, i) => Math.round(channel + (base[i] - channel) * t))
  return `rgb(${mixed.join(',')})`
}

function hexToRgb(color) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(color ?? '').trim())
  if (match === null) return undefined
  const body = match[1]
  return [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)]
}

/** 漏斗：按阶段值从大到小，逐级标注转化率。 */
function funnelOption(rows, dimensions, metrics, query, theme, cardData) {
  const [dimension] = dimensions
  const metric = metrics[0]
  const base = baseOption(theme, query?.valueFormat)
  const data = rows
    .map((row) => ({ name: String(row[dimension] ?? ''), value: asNumber(row[metric]) ?? 0 }))
    .sort((a, b) => b.value - a.value)
  const meta = metricMeta(cardData, 0)
  const label = (entry) => formatMetricValue(entry.value, meta, query?.valueFormat, theme.locale)
  base.grid = undefined
  base.legend = { ...base.legend, show: false }
  base.tooltip = {
    ...base.tooltip,
    trigger: 'item',
    formatter: (params) => `${params.marker}${params.name}  ${label(params.data ?? { value: params.value })}`,
  }
  const ramp = ordinalRamp(data.length, theme)
  // A funnel that only shows stage names is decoration: the number and the
  // step-over-step conversion are the information.
  const conversion = (index) => {
    if (index === 0) return '100.0%'
    const previous = data[index - 1].value
    if (!previous) return ''
    return formatCellValue(data[index].value / previous, '0.0%', theme.locale)
  }
  base.series = [{
    type: 'funnel',
    left: '6%',
    right: '6%',
    top: 22,
    bottom: 10,
    sort: 'descending',
    gap: 2,
    minSize: '16%',
    label: { show: true, position: 'inside', fontSize: 11, lineHeight: 14 },
    labelLine: { show: false },
    itemStyle: { borderColor: theme.bg, borderWidth: 1, borderRadius: 3 },
    emphasis: { label: { fontSize: 12 } },
    // Stages are ordered, so one hue lightening to the end reads better than
    // four unrelated palette colours — and avoids borrowing green/amber that
    // mean "up"/"warning" everywhere else on the dashboard.
    data: data.map((entry, index) => {
      const rate = conversion(index)
      return {
        ...entry,
        itemStyle: { color: ramp[index] },
        label: {
          color: readableOn(ramp[index], theme),
          formatter: () => (rate === '' ? `${entry.name}  ${label(entry)}` : `${entry.name}  ${label(entry)}\n转化 ${rate}`),
        },
      }
    }),
  }]
  return base
}

/** 仪表盘：单值对标 min/max/target，可选 thresholds 分段。 */
function gaugeOption(rows, metrics, query, theme, cardData) {
  const metric = metrics[0]
  const value = asNumber(rows[0]?.[metric]) ?? 0
  const meta = metricMeta(cardData, 0)
  const formatted = (number) => formatMetricValue(number, meta, query?.valueFormat, theme.locale)
  const target = typeof query?.target === 'number' ? query.target : undefined
  const numbers = rows.map((row) => asNumber(row[metric])).filter((n) => n !== undefined)
  const min = typeof query?.min === 'number' ? query.min : 0
  const max = typeof query?.max === 'number' ? query.max : Math.max(...numbers, value * 1.2, 1)
  const thresholds = Array.isArray(query?.thresholds)
    ? query.thresholds.filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.value === 'number').slice().sort((a, b) => a.value - b.value)
    : []
  const span = max - min || 1
  const stops = thresholds
    .map((entry) => {
      const ratio = Math.max(0, Math.min(1, (entry.value - min) / span))
      return [ratio, resolveColor(entry.color ?? 'warning', theme) ?? theme.warn]
    })
    .filter((entry) => Number.isFinite(entry[0]) && typeof entry[1] === 'string')
  const axisColors = stops.length === 0 ? [[1, theme.border]] : [...stops, [1, theme.accent]]
  const option = baseOption(theme, query?.valueFormat)
  option.grid = undefined
  option.legend = { ...option.legend, show: false }
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => `${params.marker}${params.name}  ${formatted(params.value)}`,
  }
  // Target and gap are the reason a gauge exists next to a KPI tile; print them
  // under the big number instead of asking the reader to subtract.
  if (target !== undefined) {
    const gap = target - value
    option.graphic = [{
      type: 'text',
      left: 'center',
      top: '86%',
      silent: true,
      style: {
        text: `目标 ${formatted(target)} · 差距 ${formatted(Math.abs(gap))}`,
        fill: theme.faint,
        fontSize: 11,
        textAlign: 'center',
      },
    }]
  }
  option.series = [{
    type: 'gauge',
    min,
    max,
    startAngle: 210,
    endAngle: -30,
    progress: { show: true, width: 12, itemStyle: { color: theme.accent } },
    axisLine: { lineStyle: { width: 12, color: axisColors } },
    axisTick: { show: false },
    splitLine: { show: false },
    splitNumber: 4,
    // Four splits instead of five: six tick labels collide at card widths.
    axisLabel: { color: theme.faint, fontSize: 9, distance: 6, formatter: (v) => valueText(v, query?.valueFormat, theme) },
    pointer: { width: 4, length: '58%', itemStyle: { color: theme.muted } },
    anchor: { show: false },
    detail: {
      valueAnimation: true,
      fontSize: 24,
      fontWeight: 600,
      color: theme.text,
      offsetCenter: [0, '58%'],
      formatter: (v) => formatted(v),
    },
    title: { color: theme.faint, fontSize: 11, offsetCenter: [0, '82%'] },
    data: [{ value, name: metricLabel(metric, theme.locale) }],
  }]
  return option
}

/** 矩形树图：单维度 + 单指标。 */
function treemapOption(rows, dimensions, metrics, query, theme, cardData) {
  const [dimension] = dimensions
  const metric = metrics[0]
  const meta = metricMeta(cardData, 0)
  const data = rows
    .map((row) => ({ name: String(row[dimension] ?? ''), value: asNumber(row[metric]) ?? 0 }))
    .filter((entry) => entry.value > 0)
  const values = data.map((entry) => entry.value)
  const low = values.length > 0 ? Math.min(...values) : 0
  const high = values.length > 0 ? Math.max(...values) : 1
  const option = baseOption(theme, query?.valueFormat)
  option.grid = undefined
  option.legend = { ...option.legend, show: false }
  option.tooltip = {
    ...option.tooltip,
    trigger: 'item',
    formatter: (params) => `${params.marker}${params.name}  ${formatMetricValue(params.value, meta, query?.valueFormat, theme.locale)}`,
  }
  option.series = [{
    type: 'treemap',
    roam: false,
    nodeClick: false,
    breadcrumb: { show: false },
    top: 4,
    left: 0,
    right: 0,
    bottom: 0,
    label: {
      show: true,
      fontSize: 11,
      overflow: 'truncate',
      formatter: (params) => `${params.name}
${formatMetricValue(params.value, meta, query?.valueFormat, theme.locale, { unit: false })}`,
    },
    upperLabel: { show: false },
    itemStyle: { borderColor: theme.bg, borderWidth: 2, gapWidth: 2, borderRadius: 3 },
    // Area already encodes size; colour encodes it a second time along one hue,
    // so a treemap does not have to borrow green/amber that mean "up"/"warning".
    data: data.map((entry) => {
      const fill = sequentialColor(entry.value, low, high, theme)
      return {
        ...entry,
        itemStyle: { color: fill, borderColor: theme.bg, borderWidth: 2, gapWidth: 2, borderRadius: 3 },
        label: { color: readableOn(fill, theme) },
      }
    }),
  }]
  return option
}

/** 雷达：维度是轴，1–3 个指标是系列。 */
function radarOption(rows, dimensions, metrics, query, theme) {
  const [dimension] = dimensions
  const categories = rows.map((row) => String(row[dimension] ?? ''))
  const indicatorMax = categories.map((_, index) => {
    const values = metrics.map((key) => asNumber(rows[index]?.[key]) ?? 0)
    return Math.max(...values, 1) * 1.1
  })
  const option = baseOption(theme, query?.valueFormat)
  option.grid = undefined
  option.legend = { ...option.legend, show: metrics.length > 1, top: 0, left: 0 }
  option.tooltip = { ...option.tooltip, trigger: 'item' }
  option.radar = {
    indicator: categories.map((name, index) => ({ name, max: indicatorMax[index], min: 0 })),
    radius: '62%',
    center: ['50%', '55%'],
    axisName: { color: theme.muted, fontSize: 11 },
    splitLine: { lineStyle: { color: theme.divider ?? theme.border } },
    splitArea: { show: false },
    axisLine: { lineStyle: { color: theme.divider ?? theme.border } },
  }
  option.series = metrics.map((key, index) => ({
    type: 'radar',
    name: metricLabel(key, theme.locale),
    symbolSize: 3,
    lineStyle: { width: 2, color: seriesColor(metricLabel(key, theme.locale), index, {}, theme) },
    itemStyle: { color: seriesColor(metricLabel(key, theme.locale), index, {}, theme) },
    areaStyle: { opacity: 0.08 },
    data: [{
      value: rows.map((row) => asNumber(row[key]) ?? 0),
      name: metricLabel(key, theme.locale),
    }],
  }))
  return option
}

/** Deep-merge an ECharts fragment over the theme base; arrays replace. */
function mergeOption(base, patch) {
  const out = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) out[key] = value
    else if (out[key] !== null && typeof out[key] === 'object' && !Array.isArray(out[key])) out[key] = mergeOption(out[key], value)
    else out[key] = value
  }
  return out
}

function sanitizeOption(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!ECHARTS_TOP_KEYS.includes(key)) continue
    out[key] = value
  }
  if (Array.isArray(out.series)) {
    out.series = out.series.map((entry) => {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
      const series = {}
      for (const [key, value] of Object.entries(entry)) if (ECHARTS_SERIES_KEYS.includes(key)) series[key] = value
      return series
    })
  }
  return out
}

function bindFrom(rows, from, alias) {
  if (typeof from === 'string') {
    const key = resolveName(from, alias)
    return rows.map((row) => row[key])
  }
  if (Array.isArray(from)) {
    const keys = from.map((name) => resolveName(name, alias))
    return rows.map((row) => keys.map((key) => row[key]))
  }
  if (from !== null && typeof from === 'object') {
    const keys = Object.fromEntries(Object.entries(from).map(([slot, name]) => [slot, resolveName(name, alias)]))
    return rows.map((row) => {
      const item = {}
      for (const [slot, key] of Object.entries(keys)) item[slot] = row[key]
      return item
    })
  }
  return []
}

function autoBind(entry, index, rows, data) {
  const dimensions = data.dimensions ?? []
  const metrics = data.metrics ?? []
  const type = entry.type
  if (type === 'pie' || type === 'funnel' || type === 'treemap') {
    const nameKey = dimensions[0]
    const valueKey = metrics[0]
    return rows.map((row) => ({ name: String(row[nameKey] ?? ''), value: row[valueKey] }))
  }
  if (type === 'scatter' || type === 'effectScatter') {
    return rows.map((row) => metrics.slice(0, 2).map((key) => row[key]))
  }
  const metric = metrics[index] ?? metrics[0]
  return rows.map((row) => row[metric])
}

/** Inject query rows into the "conventional" data slots of a custom option. */
function echartsOption(card, theme) {
  const data = card.data ?? {}
  const rows = Array.isArray(data.rows) ? data.rows : []
  const alias = aliasMap(data)
  const base = {
    animationDuration: 320,
    color: theme.palette,
    textStyle: { fontFamily: 'inherit', color: theme.text, fontSize: FONT },
    tooltip: {
      trigger: 'axis',
      backgroundColor: theme.bg,
      borderColor: theme.border,
      textStyle: { color: theme.text, fontSize: FONT },
      valueFormatter: (value) => valueText(value, card.query?.valueFormat, theme),
    },
    legend: { show: false, top: 0, left: 0, itemWidth: 8, itemHeight: 8, textStyle: { color: theme.muted, fontSize: FONT } },
  }
  const option = mergeOption(base, sanitizeOption(card.option ?? {}))
  const dimensions = data.dimensions ?? []
  const series = Array.isArray(option.series) ? option.series : []

  // X axis: a category axis without data gets the first dimension; a value axis
  // is left exactly as the card wrote it (RRG needs a fixed value range).
  const injectCategories = (axis) => {
    if (axis === null || typeof axis !== 'object' || Array.isArray(axis)) return axis
    if (axis.type === 'category' && axis.data === undefined && dimensions[0] !== undefined) {
      return { ...axis, data: rows.map((row) => String(row[dimensions[0]] ?? '')) }
    }
    return axis
  }
  if (Array.isArray(option.xAxis)) option.xAxis = option.xAxis.map(injectCategories)
  else if (option.xAxis !== undefined) option.xAxis = injectCategories(option.xAxis)
  else if (dimensions[0] !== undefined) option.xAxis = { type: 'category', data: rows.map((row) => String(row[dimensions[0]] ?? '')) }
  if (option.yAxis === undefined) option.yAxis = { type: 'value' }

  option.series = series.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
    const next = { ...entry }
    const from = next.dataFrom
    delete next.dataFrom
    let inferred = false
    if (from !== undefined) next.data = bindFrom(rows, from, alias)
    else if (next.data === '$rows') next.data = rows
    else if (next.data === undefined || next.data === '$auto') {
      next.data = autoBind(next, index, rows, data)
      inferred = true
    }
    const mapped = resolveColor(card.colorMap?.[String(next.name ?? '')], theme)
    if (mapped !== undefined) next.itemStyle = { ...(next.itemStyle ?? {}), color: mapped }
    // Only colour pie slices the plugin generated itself; explicit data items
    // keep the styles the card wrote.
    if (inferred && (next.type === 'pie' || next.type === 'funnel') && Array.isArray(next.data)) {
      next.data = next.data.map((item, itemIndex) => ({
        ...item,
        itemStyle: { color: seriesColor(String(item?.name ?? ''), itemIndex, card, theme), ...(item?.itemStyle ?? {}) },
      }))
    }
    return next
  })
  if (option.series.length > 1 && option.legend?.show === false) option.legend = { ...option.legend, show: true }
  return option
}

/** Main + sub panels sharing one x-axis pointer (净值 + 回撤). */
function compositeOption(card, theme) {
  const panels = Array.isArray(card.panels) ? card.panels : []
  const option = baseOption(theme)
  const base = { ...option }
  const grids = []
  const xAxes = []
  const yAxes = []
  const series = []
  const totalHeight = 82
  const gap = panels.length > 1 ? 4 : 0
  const usable = totalHeight - gap * Math.max(0, panels.length - 1)
  const heights = panels.map((panel) => (Number(panel.height) > 0 ? Number(panel.height) : 1 / panels.length))
  const sum = heights.reduce((a, b) => a + b, 0) || 1
  let cursor = 2
  panels.forEach((panel, index) => {
    const data = panel.data ?? {}
    const rows = Array.isArray(data.rows) ? data.rows : []
    const dimensions = data.dimensions ?? []
    const metrics = data.metrics ?? []
    const heightPct = (heights[index] / sum) * usable
    const inner = rows.length === 0 || dimensions.length === 0 || metrics.length === 0
      ? null
      : multiSeries(rows, dimensions, metrics, panel.viz === 'area' ? 'area' : panel.viz, theme, {
          colorMap: card.colorMap,
          query: panel.query,
          data: panel.data ?? {},
        })
    grids.push({ left: 8, right: 16, top: `${cursor}%`, height: `${heightPct}%`, containLabel: true })
    if (inner === null) {
      xAxes.push({ type: 'category', data: [], gridIndex: index })
      yAxes.push({ type: 'value', gridIndex: index })
    } else {
      const last = index === panels.length - 1
      const showLabel = last || panel.showXAxisLabel === true
      xAxes.push({
        ...inner.xAxis,
        gridIndex: index,
        axisLabel: showLabel ? inner.xAxis.axisLabel : { ...(inner.xAxis.axisLabel ?? {}), show: false },
      })
      yAxes.push({ ...inner.yAxis, gridIndex: index })
      for (const entry of inner.series ?? []) {
        series.push({ ...entry, xAxisIndex: index, yAxisIndex: index })
      }
    }
    cursor += heightPct + gap
  })
  base.grid = grids
  base.xAxis = xAxes
  base.yAxis = yAxes
  base.series = series
  base.legend = { ...base.legend, show: false }
  base.tooltip = {
    ...base.tooltip,
    trigger: 'axis',
    axisPointer: { type: 'cross', link: [{ xAxisIndex: 'all' }] },
  }
  base.axisPointer = { link: [{ xAxisIndex: 'all' }] }
  return base
}

/**
 * Build the ECharts option for a card, or null when the card is not an ECharts
 * visualisation (table, kpi, markdown) or has no data.
 * @param {object} card
 * @param {object} theme
 */
export function buildOption(card, theme) {
  if (card === null || typeof card !== 'object') return null
  if (card.viz === 'composite') {
    const panels = Array.isArray(card.panels) ? card.panels : []
    const any = panels.some((panel) => Array.isArray(panel?.data?.rows) && panel.data.rows.length > 0)
    if (!any) return null
    return compositeOption(card, theme)
  }
  const data = card.data ?? {}
  const rows = Array.isArray(data.rows) ? data.rows : []
  if (rows.length === 0) return null
  const dimensions = Array.isArray(data.dimensions) ? data.dimensions : []
  const metrics = Array.isArray(data.metrics) ? data.metrics : []
  const dimension = dimensions[0]
  const wide = (card.layout?.w ?? 6) >= 8
  const query = card.query ?? {}

  switch (card.viz) {
    case 'line':
    case 'area':
      return metrics.length === 0 || dimension === undefined
        ? null
        : multiSeries(rows, dimensions, metrics, card.viz, theme, { colorMap: card.colorMap, query, data })
    case 'bar':
      return metrics.length === 0 || dimension === undefined
        ? null
        : multiSeries(rows, dimensions, metrics, 'bar', theme, { colorMap: card.colorMap, query, data })
    case 'hbar':
      return metrics.length === 0 || dimension === undefined
        ? null
        : multiSeries(rows, dimensions, metrics.slice(0, 1), 'bar', theme, { horizontal: true, colorMap: card.colorMap, query, data })
    case 'pie':
      return metrics.length === 0 || dimension === undefined ? null : pieOption(rows, dimension, metrics[0], theme, false, wide, card.colorMap, query.valueFormat, data)
    case 'donut':
      return metrics.length === 0 || dimension === undefined ? null : pieOption(rows, dimension, metrics[0], theme, true, wide, card.colorMap, query.valueFormat, data)
    case 'funnel':
      return dimension === undefined || metrics.length === 0 ? null : funnelOption(rows, dimensions, metrics, query, theme, data)
    case 'gauge':
      return metrics.length === 0 ? null : gaugeOption(rows, metrics, query, theme, data)
    case 'treemap':
      return dimension === undefined || metrics.length === 0 ? null : treemapOption(rows, dimensions, metrics, query, theme, data)
    case 'radar':
      return dimension === undefined || metrics.length === 0 ? null : radarOption(rows, dimensions, metrics, query, theme)
    case 'pivot':
      return null
    case 'scatter':
      return metrics.length < 2 ? null : scatterOption(rows, metrics, dimensions, query, theme, data)
    case 'heatmap':
      return dimensions.length < 2 || metrics.length === 0 ? null : heatmapOption(rows, dimensions, metrics, query, theme)
    case 'echarts':
      return echartsOption(card, theme)
    default:
      return null
  }
}
