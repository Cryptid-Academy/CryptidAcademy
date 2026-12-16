// The stakeout (KJ, 25 Nov): bait on a dish stone, a visitor comes by itself, the sample waits afterwards. Pure timing + server rules.
import { beforeAll, describe, expect, it } from '@jest/globals'
import itemsJson from '../shared/data/items.json'
import { ItemDef, PlayerRecord } from '../shared/types'
import { DISH_SPOTS, dishPhase, dishReady, dishSample, READY_S, stakeoutCfg, VISIT_S, visitPose } from '../shared/stakeout'
import { applyIntent, createWorld, newRecord, normaliseRecord, PlayerPos } from '../src/server/state/rules'

const items = itemsJson as unknown as ItemDef[]
const NOW = Date.UTC(2026, 10, 25, 12)
const AT: PlayerPos = { x: DISH_SPOTS[0].x, z: DISH_SPOTS[0].z + 2 }

function rec(tag: string): PlayerRecord {
  const r = newRecord(`0x${tag}`, NOW)
  r.creatures.bigfoot = { ...r.creatures.bigfoot, unlocked: true, state: 'identified' }
  r.inventory.bait.bait_bigfoot = 2
  return r
}

describe('stakeout timing', () => {
  it('runs wait, arrive, sniff, eat, content, leave, gone in order', () => {
    const seen: string[] = []
    for (let t = 0; t <= VISIT_S + 1; t += 0.5) {
      const p = dishPhase(t).phase
      if (seen[seen.length - 1] !== p) seen.push(p)
    }
    expect(seen).toEqual(['wait', 'arrive', 'sniff', 'eat', 'content', 'leave', 'gone'])
  })
  it('the visitor starts far, ends beside the dish, and leaves the other way', () => {
    const spot = DISH_SPOTS[0]
    const d = (p: { x: number; z: number }) => Math.hypot(p.x - spot.x, p.z - spot.z)
    const a = visitPose(spot, NOW, stakeoutCfg.waitS + 0.01)
    const b = visitPose(spot, NOW, stakeoutCfg.waitS + stakeoutCfg.arriveS + 0.5)
    const c = visitPose(spot, NOW, VISIT_S + 2)
    expect(d(a)).toBeGreaterThan(stakeoutCfg.approachM - 0.5)
    expect(d(b)).toBeLessThan(2)
    expect(d(c)).toBeGreaterThan(stakeoutCfg.approachM - 0.5)
    expect(Math.hypot(a.x - c.x, a.z - c.z)).toBeGreaterThan(1)
  })
})

describe('stakeout pulled', () => {
  it('refuses new dishes and gives back bait left on one', () => {
    stakeoutCfg.on = false
    const rec = newRecord('0xaaa', 0)
    rec.dish = { spot: 0, baitId: 'bait_x', at: 0 }
    normaliseRecord(rec, 0)
    expect(rec.dish).toBeUndefined()
    expect(rec.inventory.bait.bait_x).toBe(1)
    stakeoutCfg.on = true
  })
})

describe('stakeout rules', () => {
  beforeAll(() => {
    stakeoutCfg.on = true // pulled from the game for now; the rules stay covered
  })
  it('setting bait uses one, and only one dish at a time', () => {
    const r = rec('s1')
    const w = createWorld()
    expect(applyIntent(r, { type: 'stakeout', baitId: 'bait_bigfoot', spot: 0 }, w, NOW, AT).ok).toBe(true)
    expect(r.inventory.bait.bait_bigfoot).toBe(1)
    expect(applyIntent(r, { type: 'stakeout', baitId: 'bait_bigfoot', spot: 1 }, w, NOW, AT).ok).toBe(false)
    expect(r.inventory.bait.bait_bigfoot).toBe(1)
  })
  it('refuses from far away, a locked creature, a decoy, or a bad spot', () => {
    const w = createWorld()
    expect(applyIntent(rec('s2'), { type: 'stakeout', baitId: 'bait_bigfoot', spot: 0 }, w, NOW, { x: 0, z: 0 }).ok).toBe(false)
    expect(applyIntent(rec('s3'), { type: 'stakeout', baitId: 'bait_bigfoot', spot: 99 }, w, NOW, AT).ok).toBe(false)
    const locked = rec('s4')
    locked.inventory.bait.bait_mothman = 1
    expect(applyIntent(locked, { type: 'stakeout', baitId: 'bait_mothman', spot: 0 }, w, NOW, AT).ok).toBe(false)
    const decoy = rec('s5')
    decoy.inventory.bait.forage_toadstool = 1
    expect(applyIntent(decoy, { type: 'stakeout', baitId: 'forage_toadstool', spot: 0 }, w, NOW, AT).ok).toBe(false)
  })
  it('taking it early gives the bait back; after the eating it gives a sample of that creature and tier', () => {
    const w = createWorld()
    const early = rec('s6')
    applyIntent(early, { type: 'stakeout', baitId: 'bait_bigfoot', spot: 0 }, w, NOW, AT)
    expect(applyIntent(early, { type: 'collectDish' }, w, NOW + 5000, AT).ok).toBe(true)
    expect(early.inventory.bait.bait_bigfoot).toBe(2)
    expect(early.dish).toBeUndefined()

    const late = rec('s7')
    applyIntent(late, { type: 'stakeout', baitId: 'bait_bigfoot', spot: 0 }, w, NOW, AT)
    expect(dishReady(late.dish!, NOW + (READY_S - 1) * 1000)).toBe(false)
    const res = applyIntent(late, { type: 'collectDish' }, w, NOW + (READY_S + 1) * 1000, AT)
    expect(res.ok).toBe(true)
    expect(late.inventory.bait.bait_bigfoot).toBe(1) // eaten
    const got = Object.keys(late.inventory.samples).filter((id) => (late.inventory.samples[id] ?? 0) > 0)
    expect(got).toHaveLength(1)
    expect(items.find((i) => i.id === got[0])?.creature).toBe('bigfoot')
    expect(late.dish).toBeUndefined()
  })
  it('the sample is picked by the dish, so it is the same every time', () => {
    expect(dishSample(items, 'bait_bigfoot', NOW)?.id).toBe(dishSample(items, 'bait_bigfoot', NOW)?.id)
    expect(dishSample(items, 'bait_bigfoot_gilded', NOW)?.rarity).toBe('gilded')
  })
  it('a full satchel keeps the dish for later', () => {
    const w = createWorld()
    const r = rec('s8')
    applyIntent(r, { type: 'stakeout', baitId: 'bait_bigfoot', spot: 0 }, w, NOW, AT)
    r.inventory.samples.sample_bigfoot_hair = 999
    expect(applyIntent(r, { type: 'collectDish' }, w, NOW + (READY_S + 1) * 1000, AT).ok).toBe(false)
    expect(r.dish).toBeDefined()
  })
})
