// Hearts (KJ, 25 Nov demo): a swat from a creature that rejects your bait takes a heart; at none you cannot offer bait; a hot drink restores them.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import { features } from '../shared/features'
import { CreatureDef, GoalDef, PathDef, PlayerRecord, Rarity, Spawn } from '../shared/types'
import hud from '../shared/data/hud.json'
import { DRINK_PRICE, HEART_DAMAGE, heartsOf, MAX_HEARTS, shaken, WINDED_LINE } from '../shared/health'
import { applyIntent, createWorld, newRecord, PlayerPos, World } from '../src/server/state/rules'

features.on.health = true // switched off for the pivot test (features.json); its rules are still checked
const goals = goalsJson as unknown as GoalDef[]
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 24, 12)
const bigfoot = creatures.find((c) => c.id === 'bigfoot')!

function setup(tag: string) {
  const world: World = createWorld()
  const rec: PlayerRecord = newRecord(`0x${tag}`, NOW)
  rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.id === 'g06b_upgrade')).map((g) => g.id), progress: null }
  rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'identified' }
  rec.identifiedSamples = [...bigfoot.sampleIds]
  rec.guineas = 50
  return { world, rec }
}
const spawnFor = (world: World, id: string) => {
  const s = { id, creature: 'bigfoot', rarity: 'normal' as Rarity, weightKg: 100, position: { x: HERE!.x, y: 0, z: HERE!.z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null } as Spawn
  world.spawns.set(id, s)
  world.sightedBy.set(id, new Set())
  return s
}

describe('hearts', () => {
  it('a swat from rejected bait takes a heart, and nothing else does', () => {
    const { world, rec } = setup('h1')
    rec.inventory.bait.forage_toadstool = 200 // fungal: Bigfoot recoils (the wrong-bait table)
    let swats = 0
    for (let i = 0; i < 120 && heartsOf(rec) > 0; i++) {
      const s = spawnFor(world, `s${i}`)
      const before = heartsOf(rec)
      applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId: 'forage_toadstool', quality: '' }, world, NOW + i * 60_000, HERE)
      if (s.reaction?.kind === 'swat') {
        swats++
        expect(heartsOf(rec)).toBe(Math.max(0, before - HEART_DAMAGE))
      } else expect(heartsOf(rec)).toBe(before)
    }
    expect(swats).toBeGreaterThan(0)
  })
  it('cold bait can swat for real: the swat the creature shows costs a heart', () => {
    const { world, rec } = setup('h5')
    rec.inventory.bait.forage_marsh_flower = 200 // damp, flower: cold for Bigfoot
    let swats = 0
    for (let i = 0; i < 60 && heartsOf(rec) > 0; i++) {
      const s = spawnFor(world, `c${i}`)
      const before = heartsOf(rec)
      applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId: 'forage_marsh_flower', quality: '' }, world, NOW + i, HERE)
      if (s.reaction?.kind === 'swat') {
        swats++
        expect(heartsOf(rec)).toBe(Math.max(0, before - HEART_DAMAGE))
      } else {
        expect(s.reaction?.kind).toBe('cold')
        expect(heartsOf(rec)).toBe(before)
      }
    }
    expect(swats).toBeGreaterThan(0)
  })
  it('with no hearts you are too shaken to offer bait, until a hot drink', () => {
    const { world, rec } = setup('h2')
    const s = spawnFor(world, 'sA')
    rec.hearts = 0
    rec.inventory.bait.bait_bigfoot = 1
    const r = applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId: 'bait_bigfoot', quality: '' }, world, NOW, HERE)
    expect(r.ok).toBe(false)
    expect(rec.inventory.bait.bait_bigfoot).toBe(1)
    expect(applyIntent(rec, { type: 'drink' }, world, NOW, HERE).ok).toBe(true)
    expect(heartsOf(rec)).toBe(MAX_HEARTS)
    expect(rec.guineas).toBe(50 - DRINK_PRICE)
    expect(applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId: 'bait_bigfoot', quality: '' }, world, NOW, HERE).ok).toBe(true)
  })
  it('the refusal at no hearts is shown as the big card', () => {
    expect(hud.shouts.some((s) => WINDED_LINE.includes(s.match))).toBe(true)
  })
  it('a drink is free when you cannot pay, and does nothing at full hearts', () => {
    const { world, rec } = setup('h3')
    expect(applyIntent(rec, { type: 'drink' }, world, NOW, HERE).ok).toBe(false) // already full
    rec.hearts = 1
    rec.guineas = 2
    expect(applyIntent(rec, { type: 'drink' }, world, NOW, HERE).ok).toBe(true)
    expect(heartsOf(rec)).toBe(MAX_HEARTS)
    expect(rec.guineas).toBe(2)
  })
  it('one heart or none is badly shaken (the hot drink comes ahead of the keepers); more, or before hearts, is not', () => {
    const { rec } = setup('h6')
    for (const [hearts, is] of [[3, false], [2, false], [1.5, true], [1, true], [0, true]] as const) {
      rec.hearts = hearts
      expect(shaken(rec)).toBe(is)
    }
    rec.goals = { done: [], progress: null }
    expect(shaken(rec)).toBe(false)
  })
  it('guided onboarding never costs a heart', () => {
    const { world, rec } = setup('h4')
    rec.goals = { done: [], progress: null }
    rec.inventory.bait.forage_toadstool = 20
    for (let i = 0; i < 20; i++) {
      const s = spawnFor(world, `g${i}`)
      applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId: 'forage_toadstool', quality: '' }, world, NOW + i * 60_000, HERE)
    }
    expect(heartsOf(rec)).toBe(MAX_HEARTS)
  })
})
