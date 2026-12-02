// Standalone render harness: mount the real Panel component against fixture data
// so the visual result can be inspected without the DSH shell.
//
//   page.html                 live data exported from <DSH_HOME>/bi-dashboard
//   page.html?fixture=empty   first-run state
//   page.html?fixture=multi   six dashboards, tab overflow
//   page.html?fixture=error   the host route fails
//   page.html?theme=dark      dark tokens
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Panel } from '../src/client/Panel.jsx'
import { zh, en, format } from '../src/client/locales.js'
import live from './fixture.js'

const params = new URLSearchParams(location.search)
const variant = params.get('fixture') ?? 'live'
const dictionary = /^zh/i.test(navigator.language) ? zh : en
const t = (key, options) => format(dictionary[key] ?? key, options)

function viewFor(name) {
  if (name === 'empty') return { version: 1, focus: null, dashboards: [], generatedAt: Date.now() }
  // `?board=2` brings the nth dashboard (feature showcases) to the front.
  const board = Number(params.get('board'))
  if (Number.isInteger(board) && board > 0 && live.dashboards[board] !== undefined) {
    return { ...live, dashboards: [live.dashboards[board], ...live.dashboards.filter((_, index) => index !== board)] }
  }
  if (name === 'board2' && live.dashboards[1] !== undefined) {
    return { ...live, dashboards: [live.dashboards[1], ...live.dashboards.filter((_, index) => index !== 1)] }
  }
  if (name === 'multi') {
    const base = live.dashboards[0]
    const extra = ['内存合约价', '现货成交量', '厂商份额', '交期指数', '渠道库存'].map((title, index) => ({
      ...base,
      id: `demo-${index}`,
      title,
    }))
    return { ...live, dashboards: [...live.dashboards, ...extra] }
  }
  return live
}

const themed = params.get('theme')
if (themed !== null) document.documentElement.dataset.theme = themed

// Record every request so the e2e harness can assert what a click actually sent
// (the mock ignores the body: it always returns the same fixture).
const requests = []
window.__bidRequests = requests

window.fetch = async (url, options = {}) => {
  let body = null
  try {
    body = typeof options.body === 'string' ? JSON.parse(options.body) : null
  } catch { /* not JSON */ }
  requests.push({ url: String(url), body })
  return {
    ok: true,
    status: 200,
    json: async () => (variant === 'error'
      ? { ok: false, error: 'connect ECONNREFUSED 127.0.0.1:50349' }
      : { ok: true, view: viewFor(variant) }),
  }
}

// `?fixture=pending` keeps the request open so the first-paint skeleton stays up.
if (variant === 'pending') window.fetch = () => new Promise(() => {})

createRoot(document.getElementById('shell')).render(React.createElement(Panel, { t }))
