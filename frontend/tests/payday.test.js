import assert from 'node:assert/strict'
import test from 'node:test'
import { nextExpectedPayday } from '../src/payday.js'

test('payday uses the last calendar day in short months', () => {
  assert.equal(nextExpectedPayday(31, new Date('2026-02-01T12:00Z')), '2026-02-28')
  assert.equal(nextExpectedPayday(31, new Date('2028-02-29T12:00Z')), '2028-02-29')
  assert.equal(nextExpectedPayday(31, new Date('2026-04-15T12:00Z')), '2026-04-30')
})

test('payday rolls forward using the calendar date in Lagos', () => {
  assert.equal(nextExpectedPayday(28, new Date('2026-02-28T22:59Z')), '2026-02-28')
  assert.equal(nextExpectedPayday(28, new Date('2026-02-28T23:00Z')), '2026-03-28')
  assert.equal(nextExpectedPayday(1, new Date('2026-12-31T23:00Z')), '2027-01-01')
  assert.equal(nextExpectedPayday(null), null)
})
