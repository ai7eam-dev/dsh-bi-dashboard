// Chart presets: the compiler between a semantic card spec and a rendered option.
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOption } from '../src/client/presets.js'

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

test('pie, donut and scatter build their own shapes', () => {
  const rows = [{ k: 'a', sum_v: 1 }, { k: 'b', sum_v: 2 }]
  const pie = buildOption(card('pie', ['k'], ['sum_v'], rows), theme)
  assert.equal(pie.series[0].type, 'pie')
  assert.equal(pie.series[0].data.length, 2)
  const donut = buildOption(card('donut', ['k'], ['sum_v'], rows), theme)
  assert.deepEqual(donut.series[0].radius, ['42%', '68%'])
  const scatterRows = [{ avg_x: 1, avg_y: 2 }]
  assert.equal(buildOption(card('scatter', [], ['avg_x', 'avg_y'], scatterRows), theme).series[0].type, 'scatter')
})

test('empty data and table/kpi cards do not produce an ECharts option', () => {
  assert.equal(buildOption(card('line', ['d'], ['m'], []), theme), null)
  assert.equal(buildOption(card('table', ['d'], ['m'], [{ d: 'x', m: 1 }]), theme), null)
  assert.equal(buildOption(card('kpi', [], ['count'], [{ count: 1 }]), theme), null)
  assert.equal(buildOption(card('markdown', [], [], [{}]), theme), null)
})
