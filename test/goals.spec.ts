import { followEndsAt } from '../shared/companion'
// The goal track: one current goal, progress from real play, rewards paid on completion, locks skip goals.
import { describe, expect, it } from '@jest/globals'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import creaturesJson from '../shared/data/creatures.json'
import { achieved, currentGoal, goalCount, goalDefs, hushed, pickFocus } from '../shared/goals'
import { CreatureDef, GoalDef, PathDef, PlayerRecord, Rarity } from '../shared/types'
import { applyIntent, createWorld, newRecord, PlayerPos, World } from '../src/server/state/rules'
import { researchConfig } from '../shared/research'

researchConfig.readsAt = 0 // these tests are about the goal track: every creature reads (the research gate has its own spec)

const goals = goalsJson as unknown as GoalDef[]
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured) // rumours: rumours.spec.ts
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 12, 12)
const bigfoot = creatures[0]

let n = 0
function spawn(world: World, creature: string, rarity: Rarity = 'normal', weightKg = 100) {
  const id = `g${++n}`
  const [x, z] = path.points[0]
  world.spawns.set(id, { id, creature, rarity, weightKg, position: { x, y: 0, z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 60_000, takenBy: null, tamedAt: null })
  return id
}
const sight = (rec: PlayerRecord, world: World, creature = bigfoot.id, rarity: Rarity = 'normal', kg = 100) =>
  applyIntent(rec, { type: 'sight', spawnId: spawn(world, creature, rarity, kg) }, world, NOW, HERE)
// Mark every goal before `id` done, as if the player had reached it.
function at(rec: PlayerRecord, id: string) {
  rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.id === id)).map((g) => g.id), progress: null }
}

describe('goal track', () => {
  it('starts every new player on the first goal and has a target for the arrows on the onboarding goals', () => {
    expect(currentGoal(newRecord('0xaaa', NOW))?.id).toBe(goals[0].id)
    for (const g of goals.slice(0, 5)) expect(g.target).not.toBeNull()
  })

  it('pays a goal on completion, names the next one, and moves on', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const sample = bigfoot.sampleIds[0]
    world.pickups.set('p1', { id: 'p1', sampleId: sample, position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
    const before = rec.guineas
    applyIntent(rec, { type: 'collectSample', pickupId: 'p1', sampleId: sample }, world, NOW, HERE)
    expect(rec.guineas).toBe(before + goals[0].reward.guineas)
    expect(currentGoal(rec)?.id).toBe(goals[1].id)
  })

  it('counts multi-step goals across intents', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    at(rec, 'g06_three')
    sight(rec, world)
    sight(rec, world)
    expect(goalCount(rec, currentGoal(rec)!)).toBe(2)
    sight(rec, world)
    expect(rec.goals!.done).toContain('g06_three')
  })

  it('"Log 3 Bigfoot" counts Bigfoot logged before it became the current goal (17 Nov: the counter sat at 0/3)', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    at(rec, 'g05b_companion')
    sight(rec, world) // logged while the companion goal is current
    sight(rec, world)
    rec.goals!.done.push('g05b_companion', 'g05p_present', 'g10a_gilded_sample', 'g10_gilded', 'g10b_gilded_tame', 'g10c_present_gilded')
    expect(currentGoal(rec)?.id).toBe('g06_three')
    expect(goalCount(rec, currentGoal(rec)!)).toBe(2)
    sight(rec, world)
    expect(rec.goals!.done).toContain('g06_three')
  })

  it('skips goals for creatures the player has not unlocked, and comes back to them once unlocked', () => {
    const rec = newRecord('0xaaa', NOW)
    at(rec, 'g08_mothman')
    expect(currentGoal(rec)?.id).toBe('g09_file5') // Mothman still locked
    rec.creatures.mothman.unlocked = true
    expect(currentGoal(rec)?.id).toBe('g08_mothman')
  })

  it('only counts the right tier and weight', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    at(rec, 'g10_gilded')
    rec.identifiedSamples = ['sample_bigfoot_hair_gilded'] // gilded specimens read clearly (else veiled: unlock.spec.ts)
    sight(rec, world, bigfoot.id, 'normal')
    expect(currentGoal(rec)?.id).toBe('g10_gilded')
    sight(rec, world, bigfoot.id, 'gilded')
    expect(rec.goals!.done).toContain('g10_gilded')
    at(rec, 'g11_heavy')
    sight(rec, world, bigfoot.id, 'normal', 150)
    expect(currentGoal(rec)?.id).toBe('g11_heavy')
    sight(rec, world, bigfoot.id, 'normal', 230)
    expect(rec.goals!.done).toContain('g11_heavy')
  })

  it('only offers the claim goal while a quest reward is actually waiting', () => {
    const rec = newRecord('0xaaa', NOW)
    at(rec, 'g07_claim')
    expect(currentGoal(rec)?.id).not.toBe('g07_claim') // nothing to claim yet
    rec.quests.push({ questId: 'befriend_bigfoot_1', weekKey: '2026-W46', count: 3, completedAt: NOW, claimedAt: null })
    expect(currentGoal(rec)?.id).toBe('g07_claim')
    // Claiming completes it, even though the claim removes the waiting reward the goal depended on.
    expect(applyIntent(rec, { type: 'claimQuest', questId: 'befriend_bigfoot_1' }, createWorld(), NOW, HERE).ok).toBe(true)
    expect(rec.goals!.done).toContain('g07_claim')
  })

  it('moves on to an endless goal when every listed goal is done', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    rec.creatures.mothman.unlocked = true
    at(rec, goals[goals.length - 1].id)
    rec.goals!.progress = { id: goals[goals.length - 1].id, count: goals[goals.length - 1].count - 1 }
    sight(rec, world)
    expect(currentGoal(rec)?.id.startsWith('e:')).toBe(true)
  })
})

describe('playtest fixes (13 Nov, round 28)', () => {
  it('a pickup out of range on the server is refused as tooFar (the server retries it while its position catches up)', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const sample = bigfoot.sampleIds[0]
    world.pickups.set('p1', { id: 'p1', sampleId: sample, position: { x: HERE!.x + 30, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
    const before = JSON.stringify(rec)
    const r = applyIntent(rec, { type: 'collectSample', pickupId: 'p1', sampleId: sample }, world, NOW, HERE)
    expect(r.ok).toBe(false)
    expect(r.tooFar).toBe(true)
    expect(JSON.stringify(rec)).toBe(before) // nothing changed, so a retry is safe
    expect(world.pickups.get('p1')?.collectedBy.size).toBe(0)
  })

  it('without a Sanctuary, befriending does not tell the player to lead it home', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const s = { id: 's9', creature: bigfoot.id, rarity: 'normal' as Rarity, weightKg: 100, position: { x: HERE!.x, y: 0, z: HERE!.z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 60_000, takenBy: null, tamedAt: null }
    world.spawns.set(s.id, s)
    world.sightedBy.set(s.id, new Set())
    rec.creatures[bigfoot.id] = { ...rec.creatures[bigfoot.id], unlocked: true, state: 'identified' }
    rec.identifiedSamples = [...bigfoot.sampleIds]
    const baitId = (require('../shared/data/items.json') as { id: string; kind: string; creature?: string; rarity?: string }[]).find((i) => i.kind === 'bait' && i.creature === bigfoot.id && (i.rarity ?? 'normal') === 'normal')!.id
    rec.inventory.bait[baitId] = 1
    const r = applyIntent(rec, { type: 'offerBait', spawnId: s.id, baitId, quality: '' }, world, NOW + 1000, HERE)
    expect(r.ok).toBe(true)
    expect(r.notices.join(' ')).not.toMatch(/Sanctuary/)
  })
})

describe('onboarding follows what the player has done', () => {
  it('skips the bait step (and pays it) when they bought bait early and already befriended the creature', () => {
    const rec = newRecord('0xskip', NOW)
    rec.goals = { done: ['g01_sample', 'g02_file'], progress: null }
    rec.identifiedSamples = [...bigfoot.sampleIds]
    rec.creatures[bigfoot.id] = { ...rec.creatures[bigfoot.id], unlocked: true, state: 'tamed', sightings: 1 }
    expect(currentGoal(rec)?.id).toBe('g03a_sketch')
    const g = rec.guineas
    const world = createWorld()
    const r = applyIntent(rec, { type: 'buyBait', baitId: 'nope', count: 1 }, world, NOW, HERE) // any accepted intent settles; this one is refused
    expect(r.ok).toBe(false)
    const ok = applyIntent(rec, { type: 'saveSettings', settings: {} } as never, world, NOW, HERE)
    expect(ok.ok).toBe(true)
    expect(rec.goals!.done).toEqual(expect.arrayContaining(['g03a_sketch', 'g04_bait', 'g05_tame']))
    expect(currentGoal(rec)?.id).toBe('g05b_companion')
    expect(rec.guineas).toBeGreaterThan(g)
  })
})

describe('presenting a friend to the Librarian', () => {
  it('pays once per species, scores a keepsake point, and completes the present goal', () => {
    const world = createWorld()
    const rec = newRecord('0xpres', NOW)
    at(rec, 'g05p_present')
    const id = spawn(world, bigfoot.id, 'normal', 100)
    const s = world.spawns.get(id)!
    s.takenBy = rec.address
    s.tamedAt = NOW
    const g = rec.guineas
    const r = applyIntent(rec, { type: 'present', spawnId: id }, world, NOW + 1000, HERE)
    expect(r.ok).toBe(true)
    expect(rec.guineas).toBeGreaterThan(g)
    expect(rec.goals!.done).toContain('g05p_present')
    expect(applyIntent(rec, { type: 'present', spawnId: id }, world, NOW + 2000, HERE).ok).toBe(false)
  })

  it('a named-creature goal is done as it comes up if the record already shows it (18 Nov: Sight a Mothman stayed the goal)', () => {
    const rec = newRecord('0xabc', NOW)
    const world = createWorld()
    at(rec, 'g08_mothman')
    rec.creatures.mothman = { state: 'befriended', sightings: 2 } as PlayerRecord['creatures'][string]
    const r = applyIntent(rec, { type: 'sight', spawnId: spawn(world, bigfoot.id) }, world, NOW, HERE)
    expect(r.ok).toBe(true)
    expect(rec.goals?.done).toContain('g08_mothman')
  })
})

describe('the first friend does something before it is shown (30 Nov: it did nothing until after Mr Quill)', () => {
  it('asks the player to watch it first, then to show it, and it goes home once shown', () => {
    const world = createWorld()
    const rec = newRecord('0xtry', NOW)
    at(rec, 'g05b_companion')
    const id = spawn(world, bigfoot.id, 'normal', 100)
    const s = world.spawns.get(id)!
    s.takenBy = rec.address
    s.tamedAt = NOW
    s.followUntil = NOW + 600_000
    expect(applyIntent(rec, { type: 'forage', spawnId: id, x: HERE!.x, z: HERE!.z }, world, NOW + 1000, HERE).ok).toBe(true)
    expect(currentGoal(rec)?.id).toBe('g05p_present')
    applyIntent(rec, { type: 'present', spawnId: id }, world, NOW + 2000, HERE)
    expect(rec.goals!.done).toContain('g05p_present')
    expect(followEndsAt(s)).toBe(NOW + 2000)
  })
})

describe('guided onboarding script', () => {
  const guidedGoals = (goalsJson as unknown as GoalDef[]).filter((g) => g.guided)
  it('never teaches buying bait or the jar stand', () => {
    for (const g of guidedGoals) expect([g.text, ...(g.scene?.lines ?? [])].join(' ')).not.toMatch(/\b(buy|bought|jar|stock)\b/i)
  })
  it('has no cutscene on any guided step: nothing takes the camera while a new scholar is learning (27 Nov)', () => {
    for (const g of guidedGoals) expect(g.scene).toBeUndefined()
  })
})

describe('the guided creature', () => {
  const c = (id: string, away: number, takes = false) => ({ id, away, takes })
  it('stays in view while it fits, whatever bait is carried', () => {
    expect(pickFocus('a', [c('a', 20), c('b', 2, true)])).toBe('a')
    expect(pickFocus('a', [c('a', 20)])).toBe('a')
  })
  it('chooses one that takes the bait, then the nearest, when there is none yet', () => {
    expect(pickFocus('', [c('a', 2), c('b', 20, true)])).toBe('b')
    expect(pickFocus('gone', [c('a', 9), c('b', 3)])).toBe('b')
    expect(pickFocus('a', [])).toBe('')
  })
})

describe('the first friendship stays quiet', () => {
  const at = (id: string) => ({ creatures: {}, quests: [], goals: { done: goalsJson.slice(0, goalsJson.findIndex((g) => g.id === id)).map((g) => g.id), progress: null } }) as unknown as Parameters<typeof currentGoal>[0]
  it('holds side voices through guided steps and while the new friend waits to be shown', () => {
    expect(hushed(at('g05_tame'), false)).toBe(true)
    expect(currentGoal(at('g05p_present'))?.id).toBe('g05p_present')
    expect(hushed(at('g05p_present'), true)).toBe(true)
  })
  it('lets them speak once the friend has gone, or the step is done', () => {
    expect(hushed(at('g05p_present'), false)).toBe(false)
    expect(hushed(at('g06_three'), true)).toBe(false)
  })
})

describe('goals already met in play (KJ, 30 Nov)', () => {
  const goal = (id: string) => goalDefs.find((g) => g.id === id)!
  it('a photograph taken before the goal came up counts, in the wild or in the Sanctuary', () => {
    const rec = newRecord('0xa', 0)
    const g = goal('g08s_mothman_sketch')
    rec.research = { mothman: { sketches: 2 } } // filled in for older records without a photograph
    expect(achieved(g, rec)).toBe(false)
    rec.research = { mothman: { sketches: 1, prints: [{ pose: 'idle', stars: 1 }] } }
    expect(achieved(g, rec)).toBe(true)
    rec.research = {}
    rec.album = { 'mothman:normal': 2 }
    expect(achieved(g, rec)).toBe(true)
  })
  it('so do a heavy find and an upgrade bought', () => {
    const rec = newRecord('0xa', 0)
    expect([achieved(goal('g11_heavy'), rec), achieved(goal('g06b_upgrade'), rec), achieved(goal('g10a_gilded_sample'), rec)]).toEqual([false, false, false])
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, bestWeightKg: 180 }
    rec.upgrades = ['sanctuary', 'compass']
    expect([achieved(goal('g11_heavy'), rec), achieved(goal('g06b_upgrade'), rec)]).toEqual([true, true])
  })
})
