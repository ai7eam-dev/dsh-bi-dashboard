// Chart presets: the compiler between a semantic card spec and a rendered option.
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOption, donutGeometry } from '../src/client/presets.js'

const theme = {
  text: '#000', muted: '#666', faint: '#999', border: '#ddd', bg: '#fff', hover: '#eee',
  accent: '#39f', palette: ['#1', '#2', '#3', '#4'], locale: 'zh-CN',
}

function card(viz, dimensions, metrics, rows) {
  return { viz, layout: { w: 6, h: 4 }, data: { dimensions, metrics, rows } }
}

test('a second dimension splits the chart into one series per value', () => {
  const rows = []
  for (const date of ['2026-11-01', '2026-11-02']) {
    for (const vendor of ['华邦', '南亚', '长鑫']) {
      rows.push({ date, vendor, avg_price: date.endsWith('01') ? 1 : 2 })
    }
  }
  const option = buildOption(card('line', ['date', 'vendor'], ['avg_price'], rows), theme)
  assert.equal(option.series.length, 3)
  assert.deepEqual(option.series.map((s) => s.name), ['华邦', '南亚', '长鑫'])
  assert.deepEqual(option.xAxis.data, ['2026-11-01', '2026-11-02'])
  assert.deepEqual(option.series[0].data, [1, 2])
  assert.equal(option.legend.show, true)
})

test('a single dimension plus several metrics plots one series per metric', () => {
  const rows = [{ date: '2026-11-01', sum_a: 1, sum_b: 2 }, { date: '2026-11-02', sum_a: 3, sum_b: 4 }]
  const option = buildOption(card('bar', ['date'], ['sum_a', 'sum_b'], rows), theme)
  assert.equal(option.series.length, 2)
  assert.deepEqual(option.series.map((s) => s.name), ['a', 'b'])
})

test('bars with two dimensions group the series instead of stacking them', () => {
  const rows = [
    { vendor: 'a', channel: 'x', sum_v: 1 },
    { vendor: 'a', channel: 'y', sum_v: 2 },
    { vendor: 'b', channel: 'x', sum_v: 3 },
    { vendor: 'b', channel: 'y', sum_v: 4 },
  ]
  const option = buildOption(card('bar', ['vendor', 'channel'], ['sum_v'], rows), theme)
  assert.equal(option.series.length, 2)
  assert.deepEqual(option.xAxis.data, ['a', 'b'])
  assert.deepEqual(option.series[0].data, [1, 3])
})

test('pie and donut place their legend by card width', () => {
  const rows = [{ k: 'a', sum_v: 1 }, { k: 'b', sum_v: 2 }]
  const narrow = buildOption(card('donut', ['k'], ['sum_v'], rows), theme)
  assert.equal(narrow.series[0].type, 'pie')
  assert.deepEqual(narrow.series[0].radius, ['32%', '52%'])
  assert.equal(narrow.legend.orient, 'horizontal', 'a four-column card gets a bottom legend')
  assert.deepEqual(narrow.series[0].center, ['50%', '42%'], 'narrow donut is centred over its bottom legend')

  const wide = buildOption({ ...card('donut', ['k'], ['sum_v'], rows), layout: { w: 8, h: 5 } }, theme)
  assert.deepEqual(wide.series[0].radius, ['40%', '64%'])
  assert.equal(wide.legend.orient, 'vertical', 'a wide card keeps the legend on the right')
})

test('donut geometry drives both the ring and the centre overlay', () => {
  assert.deepEqual(donutGeometry({ w: 4 }).radius, ['32%', '52%'])
  assert.deepEqual(donutGeometry({ w: 12 }).radius, ['40%', '64%'])
  assert.deepEqual(donutGeometry({ w: 12 }).center, ['34%', '52%'])
})

test('scatter drops axis names and names the metrics in the tooltip instead', () => {
  const rows = [{ avg_orders: 10, avg_aov: 250 }]
  const scatter = buildOption(card('scatter', [], ['avg_orders', 'avg_aov'], rows), theme)
  assert.equal(scatter.series[0].type, 'scatter')
  assert.equal(scatter.xAxis.name, undefined, 'a narrow card has no room for rotated axis names')
  assert.match(scatter.tooltip.formatter({ value: [10, 250] }), /orders.*10/)
  assert.match(scatter.tooltip.formatter({ value: [10, 250] }), /aov.*250/)
})

test('empty data and table/kpi cards do not produce an ECharts option', () => {
  assert.equal(buildOption(card('line', ['d'], ['m'], []), theme), null)
  assert.equal(buildOption(card('table', ['d'], ['m'], [{ d: 'x', m: 1 }]), theme), null)
  assert.equal(buildOption(card('kpi', [], ['count'], [{ count: 1 }]), theme), null)
  assert.equal(buildOption(card('markdown', [], [], [{}]), theme), null)
})
