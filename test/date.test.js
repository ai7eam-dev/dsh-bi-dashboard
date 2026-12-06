import test from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, isoDate, monthMatrix, parseIsoDate, startOfMonth, todayIso, weekdayIndex } from '../src/client/date.js'

test('isoDate / parseIsoDate round-trip local calendar days', () => {
  const date = new Date(2026, 10, 20)
  assert.equal(isoDate(date), '2026-11-20')
  const parsed = parseIsoDate('2026-11-20')
  assert.equal(isoDate(parsed), '2026-11-20')
  assert.deepEqual([parsed.getFullYear(), parsed.getMonth(), parsed.getDate()], [2026, 10, 20])
  assert.equal(parseIsoDate('2026-02-30'), null, 'an impossible date is rejected')
  assert.equal(parseIsoDate('20/11/2026'), null)
  assert.equal(parseIsoDate(undefined), null)
})

test('monthMatrix returns six Monday-first weeks covering the month', () => {
  const cells = monthMatrix(2026, 11) // December 2026 starts on a Tuesday
  assert.equal(cells.length, 42)
  assert.equal(cells[0].iso, '2026-11-30', 'the grid starts on the Monday before the 1st')
  assert.equal(cells[0].outside, true)
  assert.equal(cells[1].iso, '2026-12-01')
  assert.equal(cells[1].outside, false)
  assert.equal(cells[1].day, 1)
  assert.equal(cells.filter((cell) => !cell.outside).length, 31, 'every day of December appears once')
  assert.equal(cells[41].iso, '2027-01-10', 'six full weeks end on a Sunday')
  // February 2026 starts on a Sunday, so the grid has to cover a full 42 cells.
  assert.equal(monthMatrix(2026, 1).length, 42)
})

test('weekdayIndex is Monday = 0 and Sunday = 6', () => {
  assert.equal(weekdayIndex(new Date(2026, 11, 6)), 6) // Sunday
  assert.equal(weekdayIndex(new Date(2026, 11, 7)), 0) // Monday
})

test('addMonths clamps the day instead of overflowing', () => {
  assert.equal(isoDate(addMonths(new Date(2026, 0, 31), 1)), '2026-02-28')
  assert.equal(isoDate(addMonths(new Date(2026, 11, 15), 1)), '2027-01-15')
  assert.equal(isoDate(addMonths(startOfMonth(new Date(2026, 11, 6)), -1)), '2026-11-01')
})

test('todayIso formats the injected clock as a local day', () => {
  assert.equal(todayIso(new Date(2026, 0, 5, 23, 30)), '2026-01-05')
})
