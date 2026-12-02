// Deterministic demo data for the v0.2 feature showcase.
//
// The files this writes are committed under sample/ (the npm package excludes
// sample/, they are repository fixtures):
//   sample/momentum-board.json  行业动量：30 个交易日 × 8 个行业（RRG/热力/表格/仓位）
//   sample/leaders.json         领导股清单：6 个板块 × 4 只（条件格式/分组/行内 sparkline）
//   sample/etf-dual.json        ETF 双动量：675 个交易日 × 2 只（复合图/降采样/brush）
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Small deterministic PRNG so screenshots are reproducible. */
function rng(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function lastTradingDays(count, end = new Date('2026-11-27T12:00:00')) {
  const days = []
  const cursor = new Date(end)
  while (days.length < count) {
    const weekday = cursor.getDay()
    if (weekday !== 0 && weekday !== 6) days.push(cursor.toISOString().slice(0, 10))
    cursor.setDate(cursor.getDate() - 1)
  }
  return days.reverse()
}

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

const sectors = [
  { name: '半导体', leader: '中芯国际', base: 118, momentum: 112 },
  { name: '软件服务', leader: '金山办公', base: 104, momentum: 96 },
  { name: '新能源', leader: '宁德时代', base: 96, momentum: 88 },
  { name: '医药生物', leader: '恒瑞医药', base: 92, momentum: 79 },
  { name: '消费电子', leader: '立讯精密', base: 108, momentum: 118 },
  { name: '银行', leader: '招商银行', base: 101, momentum: 104 },
  { name: '有色金属', leader: '紫金矿业', base: 113, momentum: 124 },
  { name: '国防军工', leader: '中航沈飞', base: 89, momentum: 94 },
]

async function momentumBoard() {
  const random = rng(11)
  const days = lastTradingDays(30)
  const rows = []
  days.forEach((date, dayIndex) => {
    const regime = dayIndex < 18 ? '深熊 · 从严入场' : '修复 · 观察仓'
    const hs300 = round(4123.5 + dayIndex * 3.1, 1)
    const ma200 = round(3990.2 + dayIndex * 1.4, 1)
    for (const sector of sectors) {
      const drift = Math.sin((dayIndex + sector.base) / 5)
      const rank = Math.max(2, Math.min(99, Math.round(sector.base + drift * 5 + random() * 4 - 2)))
      const ret1d = round((random() - 0.46) * 4.2, 2)
      const drawdown = round(-(6 + random() * 20), 1)
      const rsRatio = round(sector.base + Math.sin(dayIndex / 6 + sector.base) * 5 + random() * 1.5, 2)
      const rsMomentum = round(sector.momentum + Math.cos(dayIndex / 7 + sector.base) * 4 + random() * 1.2, 2)
      const trail = []
      for (let step = 7; step >= 0; step -= 1) {
        trail.push([
          round(rsRatio - Math.sin(step / 2) * 2.4 - random() * 0.5, 2),
          round(rsMomentum - Math.cos(step / 2) * 2.2 - random() * 0.5, 2),
        ])
      }
      rows.push({
        date,
        sector: sector.name,
        leader: sector.leader,
        ret1d: `${ret1d > 0 ? '+' : ''}${ret1d.toFixed(2)}%`,
        rank,
        composite_rank: Math.max(1, Math.min(100, rank + Math.round(random() * 6 - 3))),
        drawdown: `${drawdown.toFixed(1)}%`,
        stop_loss: round(10 + random() * 30, 2),
        distance: `${round(random() * 18 - 4, 1)}%`,
        rs_ratio: rsRatio,
        rs_momentum: rsMomentum,
        trail,
        regime,
        hs300,
        ma200,
        w_core: round(0.34 + Math.sin(dayIndex / 9) * 0.06, 3),
        w_sat: round(0.38 + Math.cos(dayIndex / 11) * 0.05, 3),
        w_cash: round(0.2 + Math.sin(dayIndex / 7 + 1) * 0.04, 3),
      })
    }
  })
  await writeFile(join(root, 'sample', 'momentum-board.json'), `${JSON.stringify(rows, null, 0)}\n`)
  return { rows: rows.length, lastDate: days[days.length - 1] }
}

const stockNames = {
  半导体: ['中芯国际', '北方华创', '韦尔股份', '澜起科技'],
  软件服务: ['金山办公', '科大讯飞', '用友网络', '恒生电子'],
  新能源: ['宁德时代', '阳光电源', '亿纬锂能', '隆基绿能'],
  医药生物: ['恒瑞医药', '药明康德', '迈瑞医疗', '百济神州'],
  消费电子: ['立讯精密', '歌尔股份', '蓝思科技', '工业富联'],
  有色金属: ['紫金矿业', '洛阳钼业', '华友钴业', '北方稀土'],
}

async function leaders() {
  const random = rng(23)
  const rows = []
  let index = 0
  for (const [sector, names] of Object.entries(stockNames)) {
    for (const name of names) {
      index += 1
      const rank = Math.max(3, Math.min(99, Math.round(96 - index * 3 + random() * 8)))
      const drawdown = -round(4 + random() * 24, 1)
      const ret1d = round((random() - 0.45) * 5, 2)
      const spark = []
      let level = 50 + random() * 20
      for (let step = 0; step < 20; step += 1) {
        level = Math.max(5, Math.min(98, level + (random() - 0.45) * 9))
        spark.push(Math.round(level))
      }
      rows.push({
        name,
        sector,
        ret1d: `${ret1d > 0 ? '+' : ''}${ret1d.toFixed(2)}%`,
        rank,
        drawdown: `${drawdown.toFixed(1)}%`,
        stop_loss: round(8 + random() * 40, 2).toFixed(2),
        distance: `${round(random() * 14 - 3, 1)}%`,
        spark,
      })
    }
  }
  await writeFile(join(root, 'sample', 'leaders.json'), `${JSON.stringify(rows, null, 0)}\n`)
  return { rows: rows.length }
}

async function etfDual() {
  const random = rng(37)
  const days = lastTradingDays(675)
  const rows = []
  const etfs = [
    { name: '沪深300', start: 3.42, drift: 0.00042, vol: 0.008 },
    { name: '纳指100', start: 1.86, drift: 0.00074, vol: 0.011 },
  ]
  const state = {}
  for (const etf of etfs) state[etf.name] = { nav: etf.start, peak: etf.start }
  days.forEach((date, dayIndex) => {
    const weightShift = Math.sin(dayIndex / 40)
    for (const etf of etfs) {
      const current = state[etf.name]
      const shock = (random() - 0.5) * 2 * etf.vol
      current.nav = Math.max(0.4, round(current.nav * (1 + etf.drift + shock), 4))
      current.peak = Math.max(current.peak, current.nav)
      const drawdown = round((current.nav / current.peak - 1) * 100, 2)
      rows.push({
        date,
        etf: etf.name,
        nav: round(current.nav, 4),
        drawdown,
        excess: round((current.nav / etf.start - 1) * 100 - dayIndex * 0.012, 2),
        w_core: round(0.48 + weightShift * 0.08, 3),
        w_sat: round(0.34 - weightShift * 0.05, 3),
        w_cash: round(0.18 - weightShift * 0.03, 3),
      })
    }
  })
  await writeFile(join(root, 'sample', 'etf-dual.json'), `${JSON.stringify(rows, null, 0)}\n`)
  return { rows: rows.length, firstDate: days[0], lastDate: days[days.length - 1] }
}

async function opsBoard() {
  const random = rng(41)
  const days = lastTradingDays(30)
  const channels = [
    { name: '线上直营', users: 12000, completion: 96, scores: [86, 78, 62], aov: 168 },
    { name: '经销商', users: 8200, completion: 88, scores: [72, 84, 55], aov: 214 },
    { name: '电商平台', users: 15000, completion: 104, scores: [91, 74, 48], aov: 96 },
    { name: '海外', users: 4300, completion: 78, scores: [64, 88, 70], aov: 268 },
  ]
  const stages = [
    { name: '曝光', factor: 1 },
    { name: '访问', factor: 0.42 },
    { name: '加购', factor: 0.18 },
    { name: '下单', factor: 0.07 },
  ]
  const rows = []
  days.forEach((date, dayIndex) => {
    for (const channel of channels) {
      const season = 0.92 + Math.sin((dayIndex + channel.users / 5000) / 4) * 0.08
      for (const stage of stages) {
        const users = Math.round(channel.users * stage.factor * season * (0.94 + random() * 0.12))
        rows.push({
          日期: date,
          渠道: channel.name,
          阶段: stage.name,
          用户数: users,
          收入: Math.round(users * channel.aov),
          完成度: Math.max(40, Math.min(125, Math.round(channel.completion + Math.sin(dayIndex / 6) * 6 + random() * 4 - 2))),
          增长评分: Math.max(0, Math.min(100, Math.round(channel.scores[0] + Math.sin(dayIndex / 5) * 5 + random() * 4))),
          质量评分: Math.max(0, Math.min(100, Math.round(channel.scores[1] + Math.cos(dayIndex / 7) * 5 + random() * 4))),
          风险评分: Math.max(0, Math.min(100, Math.round(channel.scores[2] + Math.sin(dayIndex / 9) * 6 + random() * 4))),
        })
      }
    }
  })
  await writeFile(join(root, 'sample', 'ops-board.json'), `${JSON.stringify(rows, null, 0)}\n`)
  return { rows: rows.length, lastDate: days[days.length - 1] }
}

const momentum = await momentumBoard()
const leaderBoard = await leaders()
const etf = await etfDual()
const ops = await opsBoard()
console.log(`momentum-board.json: ${momentum.rows} rows (latest ${momentum.lastDate})`)
console.log(`leaders.json: ${leaderBoard.rows} rows`)
console.log(`etf-dual.json: ${etf.rows} rows (${etf.firstDate} → ${etf.lastDate})`)
console.log(`ops-board.json: ${ops.rows} rows (latest ${ops.lastDate})`)
