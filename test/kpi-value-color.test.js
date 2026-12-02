// KPI value colour rules: sign colouring (跌红涨绿) and literal colour tokens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { valueColorFor } from '../src/client/dynamic.js'

const theme = { up: '#4ade80', down: '#f87171', warn: '#fbbf24', danger: '#ef4444', accent: '#3b82f6', faint: '#94a3b8', muted: '#64748b' }

test('sign rule colours positive values with the up token', () => {
  assert.equal(valueColorFor('sign', 5.24, theme), theme.up)
  assert.equal(valueColorFor('sign', '0.01', theme), theme.up)
})

test('sign rule colours negative values with the down token', () => {
  assert.equal(valueColorFor('sign', -37.56, theme), theme.down)
  assert.equal(valueColorFor('sign', '-69.48', theme), theme.down)
})

test('sign rule leaves zero / non-numeric values uncoloured', () => {
  assert.equal(valueColorFor('sign', 0, theme), undefined)
  assert.equal(valueColorFor('sign', null, theme), undefined)
  assert.equal(valueColorFor('sign', '', theme), undefined)
})

test('auto is an alias for sign', () => {
  assert.equal(valueColorFor('auto', 1, theme), theme.up)
  assert.equal(valueColorFor('auto', -1, theme), theme.down)
})

test('named tokens and literal colours resolve through the theme', () => {
  assert.equal(valueColorFor('green', 1, theme), theme.up)
  assert.equal(valueColorFor('red', 1, theme), theme.down)
  assert.equal(valueColorFor('#ff6600', 1, theme), '#ff6600')
})

test('unknown tokens and missing rules leave the value uncoloured', () => {
  assert.equal(valueColorFor('chartreuse', 1, theme), undefined)
  assert.equal(valueColorFor(undefined, 1, theme), undefined)
  assert.equal(valueColorFor('', 1, theme), undefined)
})
