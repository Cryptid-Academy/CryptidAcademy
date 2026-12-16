// V1 phase 4c: foraged ingredients. Patches roll on the paths, night-only kinds follow the shared day/night cycle, a favourite
// can be gathered once per player and only by someone who has identified its creature, the satchel limit applies, and the
// favourite goes straight into the bait inventory that offerBait reads.
import { describe, expect, it } from '@jest/globals'
import pathsJson from '../shared/data/paths.json'
import { PathDef, PlayerRecord } from '../shared/types'
import { foodGrows, foodShows, forageConfig, forageWanted, growsNow, isNightAt, targetForageCount } from '../shared/forage'
import { cycleMs } from '../shared/weather'
import { lawnCentre, rollForage } from '../src/server/spawns/spawns'
import { lockedWildAt } from '../shared/wilds'
import { applyIntent, createWorld, newRecord, PlayerPos, World } from '../src/server/state/rules'

const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 24, 12)
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

function node(world: World, id: string, item: string, owned?: string) {
  const f = rollForage(id, NOW, [], seeded(7), { night: true, fog: false }, [], item)
  f.position = { x: HERE!.x, y: 0, z: HERE!.z }
  world.forage.set(id, { ...f, ownedBy: owned, collectedBy: new Set() })
}
const gather = (rec: PlayerRecord, world: World, id: string, item: string) => applyIntent(rec, { type: 'collectForage', pickupId: id, itemId: item }, world, NOW, HERE)

describe('forage rolls', () => {
  it('night-only kinds appear only in the dark hours or fog', () => {
    expect(growsNow({ item: 'x', weight: 1, when: ['night', 'fog'] }, { night: false, fog: false })).toBe(false)
    expect(growsNow({ item: 'x', weight: 1, when: ['night', 'fog'] }, { night: true, fog: false })).toBe(true)
    expect(growsNow({ item: 'x', weight: 1, when: ['night', 'fog'] }, { night: false, fog: true })).toBe(true)
    const rand = seeded(3)
    for (let i = 0; i < 200; i++) expect(rollForage(`d${i}`, NOW, [], rand, { night: false, fog: false }).sampleId).not.toBe('bait_mothman')
  })

  it('night follows the shared cycle (same answer for everyone at one server time)', () => {
    const noon = Math.floor(cycleMs() * 0.2)
    const dark = Math.floor(cycleMs() * 0.7)
    expect(isNightAt(noon)).toBe(false)
    expect(isNightAt(dark)).toBe(true)
  })

  it('the live count grows with players, capped', () => {
    expect(targetForageCount(1)).toBe(forageConfig.live)
    expect(targetForageCount(2)).toBe(forageConfig.live + forageConfig.perExtraPlayer)
    expect(targetForageCount(999)).toBe(forageConfig.max)
  })
})

describe('gathering', () => {
  it('a favourite needs its creature identified; then it lands in the bait inventory once per player', () => {
    const world = createWorld()
    const rec = newRecord('0xf1', NOW)
    node(world, 'f1', 'bait_bigfoot')
    expect(gather(rec, world, 'f1', 'bait_bigfoot').ok).toBe(false)
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'identified' }
    expect(gather(rec, world, 'f1', 'bait_bigfoot').ok).toBe(true)
    expect(rec.inventory.bait.bait_bigfoot).toBe(1)
    expect(gather(rec, world, 'f1', 'bait_bigfoot').ok).toBe(false) // once per player
    const other = newRecord('0xf2', NOW)
    other.creatures.bigfoot = { ...other.creatures.bigfoot, unlocked: true, state: 'identified' }
    expect(gather(other, world, 'f1', 'bait_bigfoot').ok).toBe(true) // the patch is not used up for anyone else
  })

  it('a decoy needs no creature; the wrong item id and someone else\'s owned patch are refused', () => {
    const world = createWorld()
    const rec = newRecord('0xf3', NOW)
    node(world, 'c1', 'forage_clover')
    node(world, 'm1', 'forage_clover', '0xother')
    expect(gather(rec, world, 'c1', 'forage_clover').ok).toBe(true)
    expect(gather(rec, world, 'c1', 'forage_thistle').ok).toBe(false)
    expect(gather(rec, world, 'm1', 'forage_clover').ok).toBe(false)
  })

  it('is refused out of reach and when the satchel is full', () => {
    const world = createWorld()
    const rec = newRecord('0xf4', NOW)
    node(world, 'c2', 'forage_clover')
    expect(applyIntent(rec, { type: 'collectForage', pickupId: 'c2', itemId: 'forage_clover' }, world, NOW, { x: HERE!.x + 60, z: HERE!.z }).ok).toBe(false)
    rec.inventory.bait.forage_thistle = 99
    expect(gather(rec, world, 'c2', 'forage_clover').ok).toBe(false)
  })
})

describe('no bait is sold any more', () => {
  it('every bait item is unpriced, and every rare bait grows in the grounds', async () => {
    const items = (await import('../shared/data/items.json')).default as unknown as { id: string; kind: string; buyPrice?: number; rarity?: string }[]
    const baits = items.filter((i) => i.kind === 'bait')
    expect(baits.filter((b) => b.buyPrice !== undefined)).toEqual([])
    for (const b of baits.filter((x) => x.rarity && x.rarity !== 'normal' && x.id.startsWith('bait_'))) expect(forageConfig.kinds.some((k) => k.item === b.id)).toBe(true)
  })
})

describe('the night crop', () => {
  const day = Array<string>(targetForageCount(1)).fill('forage_clover')
  const night = { night: true, fog: false }
  it('arrives at once though the grounds are full, in the dark or in fog, and not by day', () => {
    expect(forageWanted(day, night, day.length)).toEqual(['bait_mothman', 'bait_mothman', 'bait_mothman'])
    expect(forageWanted(day, { night: false, fog: true }, day.length)).toHaveLength(3)
    expect(forageWanted(day, { night: false, fog: false }, day.length)).toEqual([])
  })
  it('is not rolled twice, leaves the count for the rest, and a lost one is replaced', () => {
    const crop = ['bait_mothman', 'bait_mothman', 'bait_mothman']
    expect(forageWanted([...day, ...crop], night, day.length)).toEqual([])
    expect(forageWanted([...day, ...crop.slice(1)], night, day.length)).toEqual(['bait_mothman'])
    expect(forageWanted([...day.slice(1), ...crop], night, day.length)).toEqual([undefined])
    expect(forageWanted([], night, 6)).toHaveLength(9)
  })
  it('lies on the routes nearest the Academy, never in a wild', () => {
    const [lo, hi] = forageConfig.cropAroundM
    const rand = seeded(11)
    for (let n = 0; n < 300; n++) {
      const p = rollForage('c', NOW, [], rand, { night: true, fog: false }, [], 'bait_mothman', { ...lawnCentre, lo, hi }).position
      const d = Math.hypot(p.x - lawnCentre.x, p.z - lawnCentre.z)
      expect(d >= lo - 2 && d <= hi + 2).toBe(true)
      expect(lockedWildAt(newRecord('0xa', NOW), p.x, p.z)).toBeNull()
    }
  })
})

describe('what the player is told about a food', () => {
  it('shows after a hand-in, and the first hand-in of a night food says when it grows', () => {
    const rec = newRecord('0xa', NOW)
    rec.creatures.mothman = { ...rec.creatures.mothman, unlocked: true }
    expect([foodShows(rec, 'mothman'), foodGrows('mothman'), foodGrows('bigfoot'), foodGrows('nobody')]).toEqual([false, 'at night or in fog', '', null])
    rec.inventory.samples = { sample_mothman_dust: 2 }
    const file = () => applyIntent(rec, { type: 'identify', sampleId: 'sample_mothman_dust', creature: 'mothman' }, createWorld(), NOW, HERE)
    expect(file().notices.join(' ')).toContain('Mothman food now grows at night or in fog.')
    expect(foodShows(rec, 'mothman')).toBe(true)
    expect(file().notices.join(' ')).not.toContain('food now grows')
  })
})
