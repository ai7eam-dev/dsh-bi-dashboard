// Dynamic markdown: `{{field}}` bindings come from the card's own query, and a
// tiny inline formatter (**bold**, *italic*, `code`, {green:text}, line breaks)
// turns the result into React nodes — never raw HTML, because the values come
// from external data sources.
import React from 'react'

const TOKEN = /\{\{\s*([A-Za-z0-9_\u4e00-\u9fa5.%:-]+)\s*\}\}/g
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\{[a-z#][a-z0-9#]*:[^{}]+\})/gi

function formatBinding(value, locale) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—'
    try {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
    } catch {
      return String(value)
    }
  }
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

/** Replace `{{field}}` with the binding the host computed for this card. */
export function resolveTemplate(template, data, locale = 'zh-CN') {
  if (typeof template !== 'string') return ''
  const bindings = data?.bindings ?? {}
  return template.replace(TOKEN, (match, token) => {
    const value = bindings[token]
    if (value === undefined) return match
    return formatBinding(value, locale)
  })
}

function colorOf(token, theme) {
  const named = {
    green: theme.up, up: theme.up, red: theme.down, down: theme.down,
    warning: theme.warn, amber: theme.warn, blue: theme.accent, accent: theme.accent,
    purple: '#a855f7', gray: theme.faint, grey: theme.faint, muted: theme.muted,
    danger: theme.danger,
  }
  return named[token.toLowerCase()] ?? (/^#(?:[0-9a-f]{3,8})$/i.test(token) ? token : undefined)
}

function parseInline(text, theme, keyPrefix) {
  const nodes = []
  let last = 0
  let index = 0
  INLINE.lastIndex = 0
  let match
  while ((match = INLINE.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${index}`
    index += 1
    if (token.startsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    else if (token.startsWith('`')) nodes.push(<code key={key} className="bid-md-code">{token.slice(1, -1)}</code>)
    else if (token.startsWith('*')) nodes.push(<em key={key}>{token.slice(1, -1)}</em>)
    else {
      const colon = token.indexOf(':')
      const name = token.slice(1, colon)
      const color = colorOf(name, theme)
      const inner = token.slice(colon + 1, -1)
      nodes.push(<span key={key} style={color === undefined ? undefined : { color }}>{inner}</span>)
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/** Markdown card body. Multi-line text keeps its line breaks. */
export function MarkdownBody({ card, data, theme }) {
  const template = card.template
  const text = typeof template === 'string' ? resolveTemplate(template, data, theme.locale) : (card.text ?? '')
  if (text === '') return null
  const lines = text.split('\n')
  return (
    <div className="bid-note bid-md">
      {lines.map((line, index) => (
        <React.Fragment key={index}>
          {index > 0 && <br />}
          {parseInline(line, theme, `line-${index}`)}
        </React.Fragment>
      ))}
    </div>
  )
}
