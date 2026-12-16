// V1 phase 5a: Grand Hunt helpers are kept on the podium; data sanity for the countdown.
import { describe, expect, it } from '@jest/globals'
import { grandHunt, helperScholars, huntedWith } from '../shared/grandHunt'
import { newWorldRecord, recordTame } from '../src/server/spawns/spawns'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'
import { Spawn } from '../shared/types'

const beast = { id: 'g', creature: 'bigfoot', rarity: 'gilded', weightKg: 300, position: { x: 0, y: 0, z: 0 }, pathId: 'p', spawnedAt: 0, expiresAt: 1, takenBy: null, tamedAt: null } as unknown as Spawn

describe('grand hunt 5a', () => {
  it('names the helpers on the podium, and none for an ordinary tame', () => {
    const rec = newWorldRecord()
    recordTame(rec, beast, '0xa', 'Ada', 1, ['Bo', 'Cy'])
    expect(rec.podiums.bigfoot?.helpers).toEqual(['Bo', 'Cy'])
    recordTame(rec, beast, '0xb', 'Bo', 2)
    expect(rec.podiums.bigfoot?.helpers).toBeUndefined()
  })
  it('has a countdown shorter than the gap between hunts', () => {
    expect(grandHunt.warnSeconds).toBeGreaterThan(0)
    expect(grandHunt.warnSeconds / 60).toBeLessThan(grandHunt.everyMinutes[0])
    expect(grandHunt.gatherCount).toBeGreaterThanOrEqual(grandHunt.minPlayers)
  })
})

describe('offering to the Grand Hunt beast', () => {
  const offer = (grand: boolean, baitId: string) => {
    const rec = newRecord('0xa', 1)
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true } as (typeof rec.creatures)[string]
    rec.inventory.bait[baitId] = 1
    const world = createWorld()
    const s = { ...beast, expiresAt: 1000, grand: grand ? { need: 3, have: 0, paid: false } : undefined } as Spawn
    world.spawns.set(s.id, s)
    return { result: applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId, quality: '' }, world, 2, null), s }
  }
  it('takes its bait from a scholar who has filed no gilded sample', () => {
    const { result, s } = offer(true, 'bait_bigfoot_gilded')
    expect(result.ok).toBe(true)
    expect(s.takenBy).toBe('0xa')
  })
  it('still ignores bait of the wrong tier, and other gilded creatures stay veiled', () => {
    const wrongTier = offer(true, 'bait_bigfoot') // it answers, and is not befriended
    expect(wrongTier.s.takenBy).toBeNull()
    expect(wrongTier.s.reaction?.wants).toBe('gilded')
    expect(offer(false, 'bait_bigfoot_gilded').result.ok).toBe(false)
  })
})

describe('who you hunted with', () => {
  const [npc] = helperScholars
  it('names real scholars first, then the helpers', () => {
    expect(huntedWith(['Ada'], 1)).toBe(`Ada and ${npc}`)
    expect(huntedWith(['Ada', 'Bo'], 0)).toBe('Ada and Bo')
    expect(huntedWith([], 1)).toBe(npc)
  })
  it('counts those without a name, and keeps a crowd short', () => {
    expect(huntedWith([null], 0)).toBe('another scholar')
    expect(huntedWith([null, null], 0)).toBe('2 other scholars')
    expect(huntedWith(['Ada', null], 0)).toBe('Ada and 1 more')
    expect(huntedWith(['A', 'B', 'C', 'D', 'E', 'F'], 0)).toBe('A, B, C, D and 2 more')
    expect(huntedWith([], 0)).toBe('')
  })
})
