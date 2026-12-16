// The satchel stays full while the server is still answering earlier pickups.
import { describe, expect, it } from '@jest/globals'
import { notePending, PENDING_MS, settlePending, withPending } from '../shared/pending'
import { carryLimitOf } from '../shared/upgrades'
import { newRecord } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 30)
const holding = (n: number) => {
  const rec = newRecord('0xpend', NOW)
  rec.inventory.bait = { forage_clover: n }
  return rec
}
const count = (rec: ReturnType<typeof holding>) => Object.values(rec.inventory.bait).concat(Object.values(rec.inventory.samples)).reduce((a, b) => a + b, 0)

describe('unanswered pickups', () => {
  it('an older server record does not make room in a full satchel', () => {
    const limit = carryLimitOf(holding(0))
    notePending('a', 'bait', 'forage_clover', NOW)
    notePending('b', 'bait', 'forage_clover', NOW)
    settlePending('a') // the server answered the first: its record holds that one, not yet the second
    expect(count(withPending(holding(limit - 1), NOW))).toBe(limit)
    settlePending('b')
    expect(count(withPending(holding(limit), NOW))).toBe(limit)
  })
  it('an answer that never comes stops counting', () => {
    notePending('lost', 'samples', 'sample_x', NOW)
    expect(count(withPending(holding(2), NOW + PENDING_MS + 1))).toBe(2)
  })
})
