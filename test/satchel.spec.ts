// A full satchel has one answer (KJ, 30 Nov): sell the spare bait to Mrs Thistle, one of each kind kept, and there is always room afterwards.
import { describe, expect, it } from '@jest/globals'
import { carriedBy, fullAdvice, spareBait } from '../shared/satchel'
import { carryLimitOf } from '../shared/upgrades'
import { PlayerRecord } from '../shared/types'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 30, 12)
// A new record is on the first guided step.
const holding = (bait: Record<string, number>, samples: Record<string, number> = {}): PlayerRecord => {
  const rec = newRecord('0xa', NOW)
  rec.inventory.bait = bait
  rec.inventory.samples = samples
  return rec
}
const sell = (rec: PlayerRecord, baitId: string, count = 1) => applyIntent(rec, { type: 'sellBait', baitId, count }, createWorld(), NOW, null)
const sellAll = (rec: PlayerRecord) => {
  for (const s of spareBait(rec)) sell(rec, s.id, s.count)
  return rec
}

describe('spare bait', () => {
  it('sells the doubles and keeps one of each kind', () => {
    const rec = holding({ bait_bigfoot: 3, forage_clover: 3 })
    expect(fullAdvice(rec)).toBe('bait')
    expect(sellAll(rec).inventory.bait).toEqual({ bait_bigfoot: 1, forage_clover: 1 })
  })

  it('with no doubles, a full satchel gives up one plain forage, never a creature food', () => {
    const rec = holding({ bait_bigfoot: 1, bait_mothman: 1, forage_clover: 1, forage_toadstool: 1, forage_thistle: 1, forage_marsh_flower: 1 })
    expect(carriedBy(rec)).toBe(carryLimitOf(rec))
    const [one, ...rest] = spareBait(rec)
    expect(rest).toEqual([])
    expect(one.id.startsWith('forage_')).toBe(true)
    expect(carriedBy(sellAll(rec))).toBe(carryLimitOf(rec) - 1)
  })

  it('offers nothing from singles while there is room', () => {
    expect(spareBait(holding({ bait_bigfoot: 1, forage_clover: 1 }))).toEqual([])
  })

  it('sends a satchel of samples to the library, and says nothing while there is room', () => {
    expect(fullAdvice(holding({ bait_bigfoot: 1 }, { bigfoot_hair: 5 }))).toBe('samples')
    expect(fullAdvice(holding({ bait_bigfoot: 2 }))).toBeNull()
  })

  it('sells spares during the guided steps, but never the last creature food or the last bait', () => {
    const rec = holding({ bait_bigfoot: 1, forage_clover: 5 })
    expect(sellAll(rec).inventory.bait).toEqual({ bait_bigfoot: 1, forage_clover: 1 })
    expect(sell(rec, 'bait_bigfoot').ok).toBe(false)
    expect(sell(holding({ forage_clover: 1 }, { bigfoot_hair: 5 }), 'forage_clover').ok).toBe(false)
  })
})
