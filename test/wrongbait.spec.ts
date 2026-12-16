// The wrong bait (17 Nov, KJ: "offer the wrong bait and things get messy"): another creature's bait is used up and the
// creature bolts or swats the purse; never during guided onboarding; the right bait still befriends.
import { describe, expect, it } from '@jest/globals'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import creaturesJson from '../shared/data/creatures.json'
import itemsJson from '../shared/data/items.json'
import { CreatureDef, GoalDef, ItemDef, PathDef, PlayerRecord, Rarity } from '../shared/types'
import { features } from '../shared/features'
import { HEART_DAMAGE, heartsOf, MAX_HEARTS } from '../shared/health'
import { applyIntent, createWorld, newRecord, PlayerPos, World } from '../src/server/state/rules'

const goals = goalsJson as unknown as GoalDef[]
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const items = itemsJson as unknown as ItemDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 17, 12)
const [bigfoot, mothman] = creatures
const baitOf = (c: string) => items.find((i) => i.kind === 'bait' && i.creature === c && (i.rarity ?? 'normal') === 'normal')!.id

function setup(id: string, guidedStep: boolean) {
  const world: World = createWorld()
  const rec: PlayerRecord = newRecord(`0x${id}`, NOW)
  if (!guidedStep) rec.goals = { done: goals.map((g) => g.id), progress: null }
  for (const c of [bigfoot, mothman]) rec.creatures[c.id] = { ...rec.creatures[c.id], unlocked: true, state: 'identified' }
  rec.identifiedSamples = [...bigfoot.sampleIds, ...mothman.sampleIds]
  rec.guineas = 50
  const s = { id: `s${id}`, creature: bigfoot.id, rarity: 'normal' as Rarity, weightKg: 100, position: { x: HERE!.x, y: 0, z: HERE!.z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null }
  world.spawns.set(s.id, s)
  world.sightedBy.set(s.id, new Set())
  return { world, rec, s }
}
const offer = (rec: PlayerRecord, world: World, spawnId: string, baitId: string) => applyIntent(rec, { type: 'offerBait', spawnId, baitId, quality: '' }, world, NOW + 1000, HERE)

describe('wrong bait', () => {
  it('with hearts on, every bait it hates is answered with a swat that costs a heart', () => {
    for (let i = 0; i < 40; i++) {
      const { world, rec, s } = setup(`h${i}`, false)
      rec.inventory.bait[baitOf(mothman.id)] = 1
      offer(rec, world, s.id, baitOf(mothman.id))
      expect((s as { reaction?: { kind: string } }).reaction?.kind).toBe('swat')
      expect(heartsOf(rec)).toBe(MAX_HEARTS - HEART_DAMAGE)
    }
  })

  it('before hearts arrive, no wrong bait is ever answered with a swat', () => {
    for (let i = 0; i < 80; i++) {
      const { world, rec, s } = setup(`e${i}`, false)
      rec.goals = { done: [], progress: null }
      rec.goals.done = goals.slice(0, goals.findIndex((g) => g.id === 'g05p_present')).map((g) => g.id)
      rec.inventory.bait[baitOf(mothman.id)] = 1
      offer(rec, world, s.id, baitOf(mothman.id))
      expect((s as { reaction?: { kind: string } }).reaction?.kind).not.toBe('swat')
    }
  })

  it('with hearts off, it is used up, and the creature bolts, swats the purse, shrugs it off or gives a gift', () => {
    features.on.health = false
    const outcomes = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const { world, rec, s } = setup(`a${i}`, false)
      rec.inventory.bait[baitOf(mothman.id)] = 1
      const r = offer(rec, world, s.id, baitOf(mothman.id))
      expect(r.ok).toBe(true)
      expect(rec.inventory.bait[baitOf(mothman.id)] ?? 0).toBe(0)
      expect(s.takenBy).toBeNull() // never befriended
      const kind = (s as { reaction?: { kind: string } }).reaction?.kind ?? ''
      outcomes.add(kind)
      if (kind === 'flee' || kind === 'swat') {
        expect((s as { fled?: boolean }).fled).toBe(true) // it recoils and runs off (KJ, 25 Nov)
        expect(s.expiresAt).toBeLessThanOrEqual(NOW + 1000)
      } else expect((s as { fled?: boolean }).fled).toBeUndefined()
      expect(rec.guineas).toBe(kind === 'swat' ? 46 : kind === 'gift' ? 53 : 50)
      expect(r.notices).toEqual([]) // shown, not told
    }
    expect([...outcomes].sort()).toEqual(['flee', 'gift', 'shrug', 'swat'])
    features.on.health = true
  })

  it('is eaten for free during guided onboarding: no loss, no bolting', () => {
    const { world, rec, s } = setup('g', true)
    rec.inventory.bait[baitOf(mothman.id)] = 1
    const r = offer(rec, world, s.id, baitOf(mothman.id))
    const g = rec.guineas
    expect(r.ok).toBe(true)
    expect(rec.inventory.bait[baitOf(mothman.id)] ?? 0).toBe(0)
    expect(rec.guineas).toBe(g)
    expect((s as { reaction?: { kind: string } }).reaction?.kind).toBe('shrug')
  })

  it('does not stop the right bait befriending', () => {
    const { world, rec, s } = setup('r', false)
    rec.inventory.bait[baitOf(bigfoot.id)] = 1
    expect(offer(rec, world, s.id, baitOf(bigfoot.id)).ok).toBe(true)
    expect(s.takenBy).toBe(rec.address)
  })
})
