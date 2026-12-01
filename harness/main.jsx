// Standalone render harness: mount the real Panel component against fixture data
// so the visual result can be inspected without the DSH shell.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Panel } from '../src/client/Panel.jsx'
import { zh, en, format } from '../src/client/locales.js'
import fixture from './fixture.js'

const dictionary = /^zh/i.test(navigator.language) ? zh : en
const t = (key, params) => format(dictionary[key] ?? key, params)

window.fetch = async (url) => ({
  ok: true,
  status: 200,
  json: async () => ({ ok: true, view: fixture }),
})

const themed = new URLSearchParams(location.search).get('theme')
if (themed !== null) document.documentElement.dataset.theme = themed

createRoot(document.getElementById('shell')).render(React.createElement(Panel, { t }))
