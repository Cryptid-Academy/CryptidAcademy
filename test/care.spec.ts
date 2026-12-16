// Sanctuary care (KJ, 10 Dec): feeding (through the offer ring) grows a resident through its stages; the first meal of a day counts more.
import { describe, expect, it } from '@jest/globals'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'
import { fedToday, grownWeight, mealsToNext, stageOf } from '../shared/sanctuary'
import { scholarPoints } from '../shared/ranks'
import { Resident } from '../shared/types'

const DAY = 86_400_000
const T = Date.parse('2026-12-10T12:00:00Z')
function setup(kg = 40) {
  const rec = newRecord('0xc', 0)
  const r: Resident = { id: 'r1', spawnId: 's', creature: 'bigfoot', rarity: 'normal', weightKg: kg, keptAt: 0 }
  rec.residents = [r]
  rec.inventory.bait = { bait_bigfoot: 30 }
  return { rec, r: () => rec.residents![0] }
}

describe('Sanctuary care', () => {
  it('stages follow the weight, so older residents keep theirs', () => {
    expect(stageOf('bigfoot', 30).name).toBe('Cub')
    expect(stageOf('bigfoot', 250).name).toBe('Elder')
    expect(stageOf('bigfoot', 160).name).toBe('Grown')
    expect(mealsToNext('bigfoot', 250)).toBeNull()
  })
  it('a meal grows it, never past its heaviest ordinary weight, and never shrinks a heavier one', () => {
    expect(grownWeight('bigfoot', 30, 2)).toBeCloseTo(30 + 2 * 0.02 * 220)
    expect(grownWeight('bigfoot', 249, 2)).toBe(250)
    expect(grownWeight('bigfoot', 400, 2)).toBe(400)
  })
  it('feeding grows it even once it has a new look', () => {
    const { rec, r } = setup()
    r().mutation = 'mossy'
    const out = applyIntent(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }, createWorld(), T, null)
    expect(out.ok).toBe(true)
    expect(r().weightKg).toBeGreaterThan(40)
    expect(fedToday(r(), T)).toBe(true)
  })
  it('a perfect meal grows it half as much again', () => {
    const a = setup()
    const b = setup()
    applyIntent(a.rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot', quality: 'good' }, createWorld(), T, null)
    applyIntent(b.rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot', quality: 'perfect' }, createWorld(), T, null)
    expect(b.r().weightKg - 40).toBeCloseTo((a.r().weightKg - 40) * 1.5)
  })
  it('the first meal of a day counts more, and one care day a day for the scholar', () => {
    const { rec, r } = setup()
    const world = createWorld()
    const before = scholarPoints(rec)
    applyIntent(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }, world, T, null)
    const fedOnce = r().fed ?? 0
    applyIntent(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }, world, T, null)
    expect((r().fed ?? 0) - fedOnce).toBe(2) // just the food: no second daily bonus
    expect(rec.careDays).toBe(1)
    expect(scholarPoints(rec)).toBeGreaterThanOrEqual(before + 2)
    applyIntent(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }, world, T + DAY, null)
    expect(rec.careDays).toBe(2)
  })
})
