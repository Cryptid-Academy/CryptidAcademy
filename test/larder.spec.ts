// The Sanctuary larder: bait only, capacity from the larder upgrades, the satchel limit applies on the way out.
import { describe, expect, it } from '@jest/globals'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'
import { larderCapacity, larderCount } from '../shared/sanctuary'
import { carryLimitOf } from '../shared/upgrades'

const NOW = Date.UTC(2026, 10, 24, 12)
const run = (rec: ReturnType<typeof newRecord>, intent: Parameters<typeof applyIntent>[1]) => applyIntent(rec, intent, createWorld(), NOW, null)
const withCrate = () => {
  const rec = newRecord('0xabc', NOW)
  rec.upgrades = ['sanctuary', 'larder_1']
  return rec
}

describe('larder', () => {
  it('needs a crate first', () => {
    const rec = newRecord('0xabc', NOW)
    rec.inventory.bait.bait_bigfoot = 2
    expect(run(rec, { type: 'stash', itemId: 'bait_bigfoot', count: 1 }).ok).toBe(false)
  })
  it('stores and takes back bait, and keeps the totals straight', () => {
    const rec = withCrate()
    rec.inventory.bait.bait_bigfoot = 4
    expect(larderCapacity(rec)).toBe(6)
    expect(run(rec, { type: 'stash', itemId: 'bait_bigfoot', count: 3 }).ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBe(1)
    expect(larderCount(rec)).toBe(3)
    expect(run(rec, { type: 'fetch', itemId: 'bait_bigfoot', count: 2 }).ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBe(3)
    expect(rec.larder?.bait_bigfoot).toBe(1)
    expect(run(rec, { type: 'fetch', itemId: 'bait_bigfoot', count: 1 }).ok).toBe(true)
    expect(rec.larder?.bait_bigfoot).toBeUndefined()
  })
  it('refuses a full larder, samples, more than you hold, and a full satchel', () => {
    const rec = withCrate()
    rec.inventory.bait.bait_bigfoot = 7
    expect(run(rec, { type: 'stash', itemId: 'bait_bigfoot', count: 7 }).ok).toBe(false) // capacity 6
    expect(run(rec, { type: 'stash', itemId: 'sample_bigfoot_footprint', count: 1 }).ok).toBe(false)
    expect(run(rec, { type: 'stash', itemId: 'bait_bigfoot', count: 8 }).ok).toBe(false)
    expect(run(rec, { type: 'stash', itemId: 'bait_bigfoot', count: 6 }).ok).toBe(true)
    rec.inventory.bait.bait_mothman = carryLimitOf(rec) // satchel now full of something else
    expect(run(rec, { type: 'fetch', itemId: 'bait_bigfoot', count: 1 }).ok).toBe(false)
  })
})

describe('feeding residents', () => {
  const withResident = () => {
    const rec = newRecord('0xabc', NOW)
    rec.upgrades = ['sanctuary']
    rec.residents = [{ id: 'r1', spawnId: 's1', creature: 'bigfoot', rarity: 'normal', weightKg: 100, keptAt: NOW }]
    return rec
  }
  it('spends spare bait, favourite counting double, and refuses food it dislikes without using it', () => {
    const rec = withResident()
    rec.inventory.bait.bait_bigfoot = 1
    rec.inventory.bait.forage_toadstool = 1
    expect(run(rec, { type: 'feed', residentId: 'r1', itemId: 'forage_toadstool' }).ok).toBe(false)
    expect(rec.inventory.bait.forage_toadstool).toBe(1) // kept
    expect(run(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }).ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBeUndefined()
    expect(rec.residents![0].fed).toBe(2 + 4) // favourite x2, plus its first meal of the day (care.firstMealFed)
  })
  it('takes from the larder when the satchel has none, and feeds a changed resident too', () => {
    const rec = withResident()
    rec.larder = { bait_bigfoot: 1 }
    expect(run(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }).ok).toBe(true)
    expect(rec.larder?.bait_bigfoot).toBeUndefined()
    rec.residents![0].mutation = 'moonlit'
    rec.larder = { bait_bigfoot: 1 }
    expect(run(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }).ok).toBe(true) // since 10 Dec a changed resident still eats: it grows (care)
  })
  it('raises the overnight roll and is spent by it', async () => {
    const { mutateResidents } = await import('../shared/sanctuary')
    const rec = withResident()
    rec.residents![0].rolledDay = '2026-11-23'
    rec.residents![0].fed = 10 // capped bonus 0.5
    const next = Date.UTC(2026, 10, 25, 1)
    expect(mutateResidents(rec, next, () => 0.7)).toHaveLength(1) // 0.3 + 0.5 = 0.8 > 0.7
    const plain = withResident()
    plain.firstLook = true // past the promised first look
    plain.residents![0].rolledDay = '2026-11-23'
    expect(mutateResidents(plain, next, () => 0.7)).toHaveLength(0)
    expect(rec.residents![0].fed).toBe(0)
  })
})

describe('dropping bait to make room', () => {
  it('drops bait you hold, never samples, never more than you have', () => {
    const rec = newRecord('0xabc', NOW)
    rec.inventory.bait.bait_bigfoot = 3
    rec.inventory.samples.sample_bigfoot_footprint = 1
    expect(run(rec, { type: 'drop', itemId: 'bait_bigfoot', count: 4 }).ok).toBe(false)
    expect(run(rec, { type: 'drop', itemId: 'bait_bigfoot', count: 2 }).ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBe(1)
    expect(run(rec, { type: 'drop', itemId: 'bait_bigfoot', count: 1 }).ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBeUndefined()
    expect(run(rec, { type: 'drop', itemId: 'sample_bigfoot_footprint', count: 1 }).ok).toBe(false)
    expect(rec.inventory.samples.sample_bigfoot_footprint).toBe(1)
  })
})
