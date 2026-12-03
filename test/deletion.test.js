// Pure helpers behind the deletion prompt: no store, no host, no IO.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatBytes, formatRows, scheduleText, deletionQuestions, deletionPrompt, resolveDecisions,
} from '../src/deletion.js'

function samplePlan(overrides = {}) {
  return {
    dashboardId: 'db_1',
    title: 'DRAM 现货价',
    dataSourceId: 'ds_1',
    dataSource: {
      id: 'ds_1',
      kind: 'script',
      label: '脚本',
      schedule: '每 30 分钟',
      scriptPath: 'E:/collectors/dram.mjs',
      detail: '',
      rows: 12345,
      bytes: 1536 * 1024,
      lastOkAt: null,
      lastError: null,
    },
    sharedWith: [],
    shared: false,
    canStopRefresh: true,
    canDeleteData: true,
    ...overrides,
  }
}

test('the prompt covers both decisions and names the data source', () => {
  const { questions, detail } = deletionQuestions(samplePlan())
  assert.deepEqual(questions.map((question) => question.id), ['stopRefresh', 'deleteData'])
  assert.equal(questions[0].options[0].label, '停掉自动更新（推荐）')
  assert.equal(questions[1].options[0].label, '删掉历史数据（推荐）')
  assert.match(detail, /每 30 分钟/)
  assert.match(detail, /dram\.mjs/)
  assert.match(detail, /12,345 行/)
  const text = deletionPrompt(samplePlan()).text
  assert.match(text, /停掉自动更新/)
  assert.match(text, /历史数据/)
})

test('a manual, empty source has nothing to ask', () => {
  const source = { ...samplePlan().dataSource, schedule: null, rows: 0, bytes: 0 }
  const plan = samplePlan({ dataSource: source, canStopRefresh: false, canDeleteData: false })
  assert.equal(deletionQuestions(plan).questions.length, 0)
})

test('answers map to the two booleans', () => {
  const answered = (stop, data) => resolveDecisions(samplePlan(), {
    answers: [
      { id: 'stopRefresh', selected: [stop] },
      { id: 'deleteData', selected: [data] },
    ],
  })
  assert.deepEqual(answered('停掉自动更新（推荐）', '删掉历史数据（推荐）'), { ok: true, stopRefresh: true, deleteData: true })
  assert.deepEqual(answered('停掉自动更新（推荐）', '保留历史数据'), { ok: true, stopRefresh: true, deleteData: false })
  assert.deepEqual(answered('继续更新', '保留历史数据'), { ok: true, stopRefresh: false, deleteData: false })

  // Typed answers are a fallback only; they still resolve unambiguous wording.
  assert.deepEqual(resolveDecisions(samplePlan(), {
    answers: [
      { id: 'stopRefresh', selected: [], custom: '别停，继续跑' },
      { id: 'deleteData', selected: [], custom: '数据别删' },
    ],
  }), { ok: true, stopRefresh: false, deleteData: false })

  // A skipped question must not be read as permission for a destructive choice.
  assert.equal(resolveDecisions(samplePlan(), { answers: [] }).ok, false)
  assert.equal(resolveDecisions(samplePlan(), {
    answers: [
      { id: 'stopRefresh', selected: ['继续更新'] },
      { id: 'deleteData', selected: [], custom: '随便' },
    ],
  }).ok, false)
})

test('labels and schedule text stay readable', () => {
  assert.equal(formatRows(12345), '12,345')
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB')
  assert.equal(scheduleText({ refresh: { mode: 'daily', at: '08:00' } }), '每天 08:00')
  assert.equal(scheduleText({ refresh: { mode: 'interval', every: '30m' } }), '每 30 分钟')
  assert.equal(scheduleText({ refresh: { mode: 'interval', every: '2h' } }), '每 2 小时')
  assert.equal(scheduleText({ refresh: { mode: 'manual' } }), null)
})
