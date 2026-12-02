// v0.2 chart presets: stacking, heatmap colourScale, RRG scatter extras,
// whitelisted custom ECharts options, fixed colour maps and composite panels.
// Pure option builders: no React, no DOM.
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOption, metricLabel, metricSuffix } from '../src/client/presets.js'

const theme = {
  text: '#000', muted: '#666', faint: '#999', border: '#ddd', bg: '#fff', hover: '#eee',
  accent: '#39f', palette: ['#1', '#2', '#3', '#4'], locale: 'zh-CN',
  up: '#16a34a', down: '#dc2626', warn: '#d97706', danger: '#dc2626',
}

function card(viz, dimensions, metrics, rows) {
  return { viz, layout: { w: 6, h: 4 }, data: { dimensions, metrics, rows } }
}

test('stack true stacks every series and percent normalises each category to 100', () => {
  const rows = []
  for (const week of ['w1', 'w2']) {
    for (const bucket of ['a', 'b']) {
      rows.push({ week, bucket, sum_weight: bucket === 'a' ? (week === 'w1' ? 1 : 3) : (week === 'w1' ? 3 : 1) })
    }
  }
  const plain = buildOption(card('bar', ['week', 'bucket'], ['sum_weight'], rows), theme)
  assert.ok(plain.series.every((series) => series.stack === undefined), 'a plain bar chart does not stack')

  const stacked = buildOption({ ...card('bar', ['week', 'bucket'], ['sum_weight'], rows), query: { stack: true } }, theme)
  assert.equal(stacked.series.length, 2)
  assert.deepEqual(stacked.series.map((series) => series.stack), ['total', 'total'], 'every split series joins the same stack')

  const percent = buildOption({ ...card('bar', ['week', 'bucket'], ['sum_weight'], rows), query: { stack: 'percent' } }, theme)
  assert.deepEqual(percent.series.map((series) => series.stack), ['total', 'total'])
  assert.deepEqual(percent.series.map((series) => series.data), [[25, 75], [75, 25]], 'each category is normalised across its series')
  for (let index = 0; index < 2; index += 1) {
    const total = percent.series.reduce((sum, series) => sum + series.data[index], 0)
    assert.equal(total, 100, `category ${index} adds up to 100%`)
  }
  assert.equal(percent.yAxis.max, 100, 'the percent axis is pinned to 100')
})

test('hbar percent stack normalises the value axis, not the category axis', () => {
  const rows = [
    { week: 'w1', bucket: 'a', sum_weight: 1 },
    { week: 'w1', bucket: 'b', sum_weight: 3 },
  ]
  const horizontal = buildOption({
    ...card('hbar', ['week', 'bucket'], ['sum_weight'], rows),
    query: { stack: 'percent' },
  }, theme)
  assert.equal(horizontal.series.length, 2)
  assert.deepEqual(horizontal.series.map((series) => series.stack), ['total', 'total'])
  assert.deepEqual(horizontal.series.map((series) => series.data), [[25], [75]])
  assert.equal(horizontal.yAxis.type, 'category', 'the category axis stays untouched')
  assert.equal(horizontal.yAxis.max, undefined)
  assert.deepEqual(horizontal.yAxis.data, ['w1'])
  assert.equal(horizontal.xAxis.type, 'value')
  assert.equal(horizontal.xAxis.max, 100, 'the value axis is pinned to 100%')
  assert.equal(typeof horizontal.xAxis.axisLabel.formatter, 'function')
  assert.equal(horizontal.xAxis.axisLabel.formatter(25), '25%')

  const vertical = buildOption({
    ...card('bar', ['week', 'bucket'], ['sum_weight'], rows),
    query: { stack: 'percent' },
  }, theme)
  assert.equal(vertical.yAxis.max, 100, 'a vertical bar still percent-normalises the y value axis')
  assert.equal(vertical.yAxis.axisLabel.formatter(25), '25%')
  assert.equal(vertical.xAxis.type, 'category')
})

test('a heatmap keeps its configured colour scale on the visual map', () => {
  const rows = [
    { date: 'd1', industry: 'x', avg_rank: 5 },
    { date: 'd1', industry: 'y', avg_rank: 9 },
    { date: 'd2', industry: 'x', avg_rank: 3 },
  ]
  const option = buildOption({
    ...card('heatmap', ['date', 'industry'], ['avg_rank'], rows),
    query: { colorScale: ['#eff6ff', '#93c5fd', '#1d4ed8'], min: 0, max: 10 },
  }, theme)
  assert.equal(option.series.length, 1)
  assert.equal(option.series[0].type, 'heatmap')
  assert.deepEqual(option.series[0].data, [[0, 0, 5], [0, 1, 9], [1, 0, 3]], '[xIndex, yIndex, value] cells')
  assert.equal(option.visualMap.inRange.color.length, 3)
  assert.deepEqual(option.visualMap.inRange.color, ['#eff6ff', '#93c5fd', '#1d4ed8'], 'the card colour scale wins over the default ramp')
  assert.equal(option.visualMap.min, 0)
  assert.equal(option.visualMap.max, 10)
  assert.deepEqual(option.xAxis.data, ['d1', 'd2'])
  assert.deepEqual(option.yAxis.data, ['x', 'y'])
})

test('an RRG scatter carries labels, trails, four quadrants and fixed ranges', () => {
  const rows = [
    { sector: '半导体', code: 1, avg_rs: 110, avg_mom: 101, trail: '[[101,99],[105,100]]' },
    { sector: '软件', code: 2, avg_rs: 95, avg_mom: 102, trail: [[96, 101], [95.5, 101.5]] },
  ]
  const option = buildOption({
    ...card('scatter', ['sector'], ['avg_rs', 'avg_mom'], rows),
    query: {
      labelField: 'sector',
      trailField: 'trail',
      quadrants: { x: 100, y: 100, labels: { tr: '领涨', tl: '转弱', bl: '落后', br: '转强' } },
      xRange: [92, 136],
      yRange: [69, 128],
    },
  }, theme)

  assert.equal(option.series.length, 2)
  assert.equal(option.series[0].type, 'scatter')
  assert.deepEqual(option.series[0].data.map((item) => [item.name, item.value]), [
    ['半导体', [110, 101]],
    ['软件', [95, 102]],
  ], 'labelField lands in each data item name')
  assert.equal(option.series[0].data[0].name, '半导体')

  const markArea = option.series[0].markArea
  assert.equal(markArea.data.length, 4, 'four quadrant bands are drawn')
  assert.deepEqual(markArea.data.map((area) => area[0].name), ['领涨', '转弱', '落后', '转强'])
  assert.deepEqual(markArea.data[0][0], { name: '领涨', xAxis: 100, yAxis: 100, itemStyle: { color: 'rgba(22, 163, 74, 0.07)' } })
  assert.deepEqual(markArea.data[0][1], { xAxis: 136, yAxis: 128 })
  for (const area of markArea.data) assert.equal(area.length, 2, 'each band is a corner pair')

  assert.equal(option.xAxis.min, 92, 'xRange fixes the x axis minimum')
  assert.equal(option.xAxis.max, 136)
  assert.equal(option.yAxis.min, 69, 'yRange fixes the y axis minimum')
  assert.equal(option.yAxis.max, 128)

  const trail = option.series[1]
  assert.equal(trail.type, 'line')
  assert.equal(trail.symbol, 'none')
  assert.deepEqual(trail.data, [[101, 99], [105, 100], [null, null], [96, 101], [95.5, 101.5], [null, null]], 'each trail is separated by a null break while JSON text and real arrays both parse')

  const numericLabels = buildOption({
    ...card('scatter', ['sector'], ['avg_rs', 'avg_mom'], rows),
    query: { labelField: 'code' },
  }, theme)
  assert.deepEqual(numericLabels.series[0].data.map((item) => item.name), ['1', '2'], 'a numeric label field is stringified into the item name')
})

test('a custom echarts option is merged, bound through dataFrom and whitelisted', () => {
  const rows = [
    { industry: 'a', avg_x: 1, avg_y: 2 },
    { industry: 'b', avg_x: 3, avg_y: 4 },
  ]
  const markArea = { data: [[{ xAxis: 1, yAxis: 1 }, { xAxis: 2, yAxis: 2 }]] }
  const option = buildOption({
    ...card('echarts', ['industry'], ['avg_x', 'avg_y'], rows),
    option: {
      visualMap: { show: true, min: 0, max: 5, inRange: { color: ['#fff', '#000'] } },
      xAxis: { type: 'value', min: 0, max: 10 },
      yAxis: { type: 'value' },
      series: [{ type: 'scatter', dataFrom: ['avg_x', 'avg_y'], markArea, bogusKey: 1 }],
      bogusKey: { dropped: true },
    },
  }, theme)

  assert.deepEqual(option.visualMap.inRange.color, ['#fff', '#000'], 'an explicit visualMap survives the merge')
  assert.equal(option.visualMap.max, 5)
  assert.deepEqual(option.series[0].markArea, markArea, 'series markArea survives the whitelist')
  assert.deepEqual(option.series[0].data, [[1, 2], [3, 4]], 'dataFrom binds the two metric columns')
  assert.equal(option.series[0].dataFrom, undefined, 'dataFrom is consumed, not forwarded to ECharts')
  assert.equal(option.series[0].bogusKey, undefined, 'unknown series keys are dropped')
  assert.equal(option.bogusKey, undefined, 'unknown top-level keys are dropped')
  assert.equal(option.xAxis.min, 0, 'a value axis keeps the card ranges')
  assert.equal(option.xAxis.max, 10)
  assert.equal(option.tooltip.trigger, 'axis', 'the theme base option is still merged underneath')

  const bound = buildOption({
    ...card('echarts', ['industry'], ['avg_x'], rows),
    option: { yAxis: { type: 'value' }, series: [{ type: 'line', dataFrom: 'avg_x' }] },
  }, theme)
  assert.deepEqual(bound.series[0].data, [1, 3], 'a string dataFrom binds one metric column')
})

test('colorMap paints matching series and pie slices with the same colour', () => {
  const rows = []
  for (const date of ['2026-11-01', '2026-11-02']) {
    for (const vendor of ['acme', 'other']) {
      rows.push({ date, vendor, avg_price: date.endsWith('01') ? 1 : 2 })
    }
  }
  const line = buildOption({
    ...card('line', ['date', 'vendor'], ['avg_price'], rows),
    colorMap: { acme: '#ff0000', other: '#00ff00' },
  }, theme)
  assert.deepEqual(line.series.map((series) => [series.name, series.itemStyle.color, series.lineStyle.color]), [
    ['acme', '#ff0000', '#ff0000'],
    ['other', '#00ff00', '#00ff00'],
  ], 'a fixed colour map wins over the rotating palette for every series')

  const plain = buildOption(card('line', ['date', 'vendor'], ['avg_price'], rows), theme)
  assert.equal(plain.series[0].itemStyle.color, theme.palette[0], 'without a map the theme palette is used')

  const slices = buildOption({
    ...card('donut', ['vendor'], ['sum_price'], [{ vendor: 'acme', sum_price: 1 }, { vendor: 'other', sum_price: 2 }]),
    colorMap: { acme: '#ff0000' },
  }, theme)
  assert.deepEqual(slices.series[0].data.map((slice) => [slice.name, slice.itemStyle.color]), [
    ['acme', '#ff0000'],
    ['other', theme.palette[1]],
  ], 'mapped pie slices keep their colour and unmapped ones stay on the palette')
})

test('a composite option builds one grid per panel and links the axis pointer', () => {
  const option = buildOption({
    viz: 'composite',
    layout: { w: 8, h: 6 },
    panels: [
      {
        viz: 'line',
        height: 0.6,
        query: {},
        data: { dimensions: ['date'], metrics: ['last_nav'], rows: [{ date: 'd1', last_nav: 1 }, { date: 'd2', last_nav: 2 }] },
      },
      {
        viz: 'bar',
        height: 0.4,
        query: {},
        data: { dimensions: ['date'], metrics: ['min_dd'], rows: [{ date: 'd1', min_dd: -1 }, { date: 'd2', min_dd: -2 }] },
      },
    ],
  }, theme)

  assert.equal(option.grid.length, 2, 'one grid per panel')
  assert.equal(option.xAxis.length, 2)
  assert.equal(option.yAxis.length, 2)
  assert.deepEqual(option.xAxis.map((axis) => axis.gridIndex), [0, 1])
  assert.deepEqual(option.yAxis.map((axis) => axis.gridIndex), [0, 1])
  assert.deepEqual(option.series.map((series) => [series.type, series.xAxisIndex, series.yAxisIndex]), [
    ['line', 0, 0],
    ['bar', 1, 1],
  ])
  assert.deepEqual(option.series[0].data, [1, 2])
  assert.deepEqual(option.series[1].data, [-1, -2])
  assert.ok(option.grid[0].top === '2%', 'the first grid starts under the card padding')
  assert.equal(option.grid[1].top, '52.8%', 'the second grid follows the 60/40 split')
  assert.deepEqual(option.axisPointer, { link: [{ xAxisIndex: 'all' }] }, 'grids share one x pointer')
  assert.deepEqual(option.tooltip.axisPointer, { type: 'cross', link: [{ xAxisIndex: 'all' }] })
  assert.equal(option.legend.show, false, 'composite panels carry their own colours, no shared legend')
})

test('first, last and collect metrics get their own labels and suffixes', () => {
  assert.equal(metricLabel('first_market', 'zh-CN'), 'market')
  assert.equal(metricLabel('last_price', 'zh-CN'), 'price')
  assert.equal(metricLabel('collect_spark', 'zh-CN'), 'spark')
  assert.equal(metricLabel('count', 'zh-CN'), '数量')
  assert.equal(metricSuffix('first_market'), ' 首值')
  assert.equal(metricSuffix('last_price'), ' 末值')
  assert.equal(metricSuffix('collect_spark'), ' 序列')
  assert.equal(metricSuffix('avg_price'), ' 均值')
  assert.equal(metricSuffix('count'), '')
})
