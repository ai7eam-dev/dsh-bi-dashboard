// Browser entry: registers the left-sidebar row and the panel it opens.
import React from 'react'
import { Panel } from './Panel.jsx'
import { createTranslator } from './locales.js'

export const name = 'dsh-bi-dashboard'
export const inject = ['slots']

const PANEL_ID = 'dsh-bi-dashboard'

function SidebarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 20V4" opacity="0.55" />
      <path d="M4 20h16" opacity="0.55" />
      <rect x="7" y="12" width="3" height="5" rx="0.8" fill="currentColor" stroke="none" />
      <rect x="12" y="9" width="3" height="8" rx="0.8" fill="currentColor" stroke="none" opacity="0.75" />
      <rect x="17" y="6" width="3" height="11" rx="0.8" fill="currentColor" stroke="none" opacity="0.5" />
    </svg>
  )
}

export function apply(ctx) {
  const t = createTranslator(ctx)

  // Tell the host this bundle actually executed. Without it, "the row is
  // missing" cannot be told apart from "the page never loaded the module".
  const hello = (phase) => {
    void fetch('api/bi-dashboard/hello', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phase, href: typeof location === 'undefined' ? '' : location.href }),
    }).catch(() => {})
  }
  try { hello('apply') } catch { /* the probe must never break the plugin */ }

  // The panel body. Registered before the sidebar row: the host refuses to select
  // a row whose page is missing.
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    inject: () => ({ t, onMounted: () => hello('panel') }),
  }, Panel))

  // The left-sidebar row, above the host's "More" button.
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 50,
    label: () => t('title'),
  }, SidebarIcon))
}
