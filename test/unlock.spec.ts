// Module 1 done test: a new player goes from the starter creature to the gated one through validated intents only.
// Creature ids and numbers come from shared/data, so tuning a placeholder never breaks this file.
import { followEndsAt } from '../shared/companion'
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import itemsJson from '../shared/data/items.json'
import ranksJson from '../shared/data/ranks.json'
import economyJson from '../shared/data/economy.json'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import spawnJson from '../shared/data/spawn.json'
import { CreatureDef, EconomyConfig, Intent, ItemDef, PathDef, PlayerRecord, RankConfig, SpawnConfig } from '../shared/types'
import { rankIndex, scholarPoints } from '../shared/ranks'
import { applyIntent, createWorld, isUnlocked, newRecord, normaliseRecord, PlayerPos, World } from '../src/server/state/rules'
import { bodyRadius, poseAt, spawnMotion } from '../shared/motion'
import { researchConfig } from '../shared/research'

researchConfig.readsAt = 0 // these tests are about the unlock ladder: every creature reads (the research gate has its own spec)
for (const t of [researchConfig.tiers.gilded, researchConfig.tiers.iridescent]) Object.assign(t, { extraSlots: 0, visits: 0, minDays: 0, trust: 0 }) // the rare-tier page and day gates have their own spec
// Since phase 4c the chapter baits are foraged, not sold; these tests are about the buyBait rules themselves, so give the normal baits a test price.
;(itemsJson as unknown as ItemDef[]).forEach((i) => { if (i.kind === 'bait' && !i.forage && i.buyPrice === undefined && !/_(gilded|iridescent)$/.test(i.id)) i.buyPrice = 5 })

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured) // rumours: rumours.spec.ts
const items = itemsJson as unknown as ItemDef[]
const ranks = (ranksJson as unknown as RankConfig).ranks
const titles = ranks.map((r) => r.title)
const economy = economyJson as unknown as EconomyConfig
const paths = pathsJson as unknown as PathDef[]
const path = paths[0]
const cfg = spawnJson as unknown as SpawnConfig

// The ladder (16 Nov): the starter is catalogued from the first rank, the gated creature at a later one.
const starter = creatures.find((c) => c.opensAt === titles[0])!
const gated = creatures.find((c) => c.opensAt !== undefined && titles.indexOf(c.opensAt) > 0)!
const gatedRank = titles.indexOf(gated.opensAt!)
const N = 3
const NOW = Date.UTC(2026, 10, 12, 12)

// A record that has already had today's first-find bonus, so exact Guineas checks see the plain sighting reward.
// The bonus itself is tested in quests.spec.ts. The goal track is finished too, so its rewards stay out of the way.
function fresh(address: string): PlayerRecord {
  const rec = newRecord(address, NOW)
  rec.firstFindDay = new Date(NOW).toISOString().slice(0, 10)
  rec.goals = { done: (goalsJson as { id: string }[]).map((g) => g.id), progress: null } // goal rewards tested in goals.spec.ts
  return rec
}

// Rare specimens stay veiled until a sample of their tier is identified; this lets a record read every tier.
const rareSamples = items.filter((i) => i.kind === 'sample' && (i.rarity ?? 'normal') !== 'normal').map((i) => i.id)
const readsRare = (rec: PlayerRecord) => ((rec.identifiedSamples = [...(rec.identifiedSamples ?? []), ...rareSamples]), rec)

let spawnN = 0
function spawn(world: World, c: CreatureDef, weightKg = c.weightKg.min, now = NOW) {
  const id = `t${++spawnN}`
  const [x, z] = path.points[0]
  world.spawns.set(id, { id, creature: c.id, rarity: 'normal', weightKg, position: { x, y: 0, z }, pathId: path.id, spawnedAt: now, expiresAt: now + 60_000, takenBy: null, tamedAt: null })
  world.sightedBy.set(id, new Set())
  return id
}

function pickup(world: World, sampleId: string) {
  const id = `p${++spawnN}`
  world.pickups.set(id, { id, sampleId, position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
  return id
}

// Standing where the creature appears: at its path start, which is where it is at its spawn time.
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }

// A rejected intent must leave the record exactly as it was.
function expectRejected(rec: PlayerRecord, intent: Intent, world: World, now = NOW, pos: PlayerPos = HERE) {
  const before = JSON.stringify(rec)
  const r = applyIntent(rec, intent, world, now, pos)
  expect(r.ok).toBe(false)
  expect(r.changed).toBe(false)
  expect(r.events).toEqual([])
  expect(JSON.stringify(rec)).toBe(before)
  return r
}

describe('data tables', () => {
  it('every creature opens at a real rank, and has its own bait and its own samples', () => {
    for (const c of creatures) {
      expect(titles).toContain(c.opensAt)
      expect(items.find((i) => i.id === c.baitId)).toMatchObject({ kind: 'bait', creature: c.id })
      for (const s of c.sampleIds) expect(items.find((i) => i.id === s)).toMatchObject({ kind: 'sample', creature: c.id })
    }
  })
})

describe('the ladder', () => {
  it(`catalogues ${gated.id} the moment the rank reaches ${gated.opensAt}, not a point before`, () => {
    const world = createWorld()
    const rec = newRecord('0xbbb', NOW)
    rec.goals = { done: [], progress: null }
    expect(isUnlocked(rec, gated.id)).toBe(false)
    for (let i = 0; i < 200 && !isUnlocked(rec, gated.id); i++) {
      const wasBelow = rankIndex(rec) < gatedRank
      const r = applyIntent(rec, { type: 'sight', spawnId: spawn(world, starter, starter.weightKg.min + (i % 10)) }, world, NOW, HERE)
      expect(r.ok).toBe(true)
      const reached = rankIndex(rec) >= gatedRank
      expect(isUnlocked(rec, gated.id)).toBe(reached)
      if (reached) expect(wasBelow && r.unlocked.includes(gated.id)).toBe(true)
    }
    expect(isUnlocked(rec, gated.id)).toBe(true)
    expect(scholarPoints(rec)).toBeGreaterThanOrEqual(ranks[gatedRank].from)
  })
})

describe(`${starter.id} to ${gated.id} unlock`, () => {
  it('runs the full loop through validated intents', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    expect(isUnlocked(rec, starter.id)).toBe(true)
    expect(isUnlocked(rec, gated.id)).toBe(false)

    // Locked: sighting, buying bait and collecting samples of the gated creature all do nothing.
    const lockedSpawn = spawn(world, gated)
    expect(expectRejected(rec, { type: 'sight', spawnId: lockedSpawn }, world).notices[0]).toMatch(/do not know this creature/i)
    expectRejected(rec, { type: 'collectSample', pickupId: pickup(world, gated.sampleIds[0]), sampleId: gated.sampleIds[0] }, world)
    expectRejected(rec, { type: 'buyBait', baitId: gated.baitId, count: 1 }, world)

    // This record's rank already reaches the gated creature's (every goal done), so the first accepted intent
    // catalogues it. The exact threshold is tested below.
    expect(rankIndex(rec)).toBeGreaterThanOrEqual(gatedRank)
    for (let i = 1; i <= N; i++) {
      const id = spawn(world, starter, starter.weightKg.min + i)
      const r = applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE)
      expect(r.ok).toBe(true)
      expect(r.events).toEqual([{ verb: 'sight', creature: starter.id, count: 1, weightKg: starter.weightKg.min + i, rarity: 'normal' }])
      expect(r.unlocked).toEqual(i === 1 ? [gated.id] : [])
      expectRejected(rec, { type: 'sight', spawnId: id }, world) // second tap on the same spawn
    }
    expect(rec.creatures[starter.id]).toMatchObject({ state: 'sighted', sightings: N, bestWeightKg: starter.weightKg.min + N })
    expect(isUnlocked(rec, gated.id)).toBe(true)
    expect(rec.guineas).toBe(N * economy.rewards.sighting)

    // Gated creature: sight, collect, bait refused until identified, file at the library (wrong then right), buy bait, tame.
    const g = spawn(world, gated)
    expect(applyIntent(rec, { type: 'sight', spawnId: g }, world, NOW, HERE).ok).toBe(true)
    const sampleId = gated.sampleIds[0]
    const sample = items.find((i) => i.id === sampleId)!
    const pk = pickup(world, sampleId)
    expect(applyIntent(rec, { type: 'collectSample', pickupId: pk, sampleId }, world, NOW, HERE).events).toEqual([
      { verb: 'sample', creature: gated.id, count: 1, weightKg: null, rarity: 'normal' }
    ])
    expectRejected(rec, { type: 'collectSample', pickupId: pk, sampleId }, world) // once per player per pickup
    expectRejected(rec, { type: 'sellSample', sampleId, count: 1 }, world) // not identified yet
    rec.guineas += 1000 // plenty of money: the gate is knowledge, not funds
    expect(expectRejected(rec, { type: 'buyBait', baitId: gated.baitId, count: 1 }, world).notices[0]).toMatch(/sample first/)
    rec.guineas -= 1000
    expectRejected(rec, { type: 'identify', sampleId, creature: starter.id }, world) // wrong entry: sample stays
    const before = rec.guineas
    const filed = applyIntent(rec, { type: 'identify', sampleId, creature: gated.id }, world, NOW, HERE)
    expect(filed.events.map((e) => e.verb)).toEqual(['identify', 'sell'])
    expect(rec.guineas).toBe(before + sample.sellPrice! + economy.rewards.identify) // grant plus first-of-type bonus
    expect(rec.creatures[gated.id].state).toBe('identified')
    expect(rec.inventory.samples[sampleId]).toBeUndefined() // filed: out of the satchel
    expectRejected(rec, { type: 'identify', sampleId, creature: gated.id }, world) // nothing left to file

    // A second sample of a known type pays only its grant.
    const pk2 = pickup(world, sampleId)
    expect(applyIntent(rec, { type: 'collectSample', pickupId: pk2, sampleId }, world, NOW, HERE).ok).toBe(true)
    const again = rec.guineas
    expect(applyIntent(rec, { type: 'identify', sampleId, creature: gated.id }, world, NOW, HERE).ok).toBe(true)
    expect(rec.guineas).toBe(again + sample.sellPrice!)

    const bait = items.find((i) => i.id === gated.baitId)!
    expect(rec.guineas).toBeGreaterThanOrEqual(bait.buyPrice!) // the loop must fund its own bait
    expect(applyIntent(rec, { type: 'buyBait', baitId: gated.baitId, count: 1 }, world, NOW, HERE).ok).toBe(true)

    const t = spawn(world, gated, gated.weightKg.max)
    const r = applyIntent(rec, { type: 'offerBait', spawnId: t, baitId: gated.baitId }, world, NOW, HERE)
    expect(r.ok).toBe(true)
    expect(r.events.map((e) => e.verb)).toEqual(['sight', 'tame']) // the tamer also logs the sighting
    expect(world.spawns.get(t)!.takenBy).toBe('0xaaa')
    expect(rec.creatures[gated.id]).toMatchObject({ state: 'tamed', sightings: 2, bestWeightKg: gated.weightKg.max })
    expect(rec.guineas).toBeGreaterThan(0)
    expect(rec.inventory.bait[gated.baitId]).toBeUndefined()
  })
})

describe('one animal, one tamer', () => {
  it('only the first valid offer tames; the other player keeps their sighting', () => {
    const world = createWorld()
    const a = fresh('0xaaa')
    const b = fresh('0xbbb')
    for (const rec of [a, b]) {
      rec.guineas = 100
      rec.creatures[starter.id].state = 'identified' // bait is sold once its creature is identified
      expect(applyIntent(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world, NOW, HERE).ok).toBe(true)
    }
    const id = spawn(world, starter)
    expect(applyIntent(b, { type: 'sight', spawnId: id }, world, NOW, HERE).ok).toBe(true)
    expect(applyIntent(a, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, HERE).ok).toBe(true)
    expectRejected(b, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world)
    expect(b.creatures[starter.id]).toMatchObject({ state: 'identified', sightings: 1 }) // sighting kept, not tamed
    expect(b.inventory.bait[starter.baitId]).toBe(1) // a lost race costs no bait
  })
})

describe('the offer (timing tap)', () => {
  it('a perfect or good tap pays its bonus on top of the befriend; none without one', () => {
    for (const quality of ['perfect', 'good', ''] as const) {
      const world = createWorld()
      const rec = fresh('0xaaa')
      rec.goals = { done: (goalsJson as { id: string }[]).map((g) => g.id), progress: null } // goal rewards stay out of the way
      rec.guineas = 100
      rec.creatures[starter.id].state = 'identified'
      expect(applyIntent(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world, NOW, HERE).ok).toBe(true)
      const id = spawn(world, starter)
      applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE) // its sighting reward first, so only the tame is measured
      const before = rec.guineas
      expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId, quality }, world, NOW, HERE).ok).toBe(true)
      const bonus = quality === '' ? 0 : economy.offer![quality]
      expect(rec.guineas - before).toBe(economy.rewards.tame + bonus)
      expect(rec.residents ?? []).toEqual([]) // kept only when led into the Sanctuary (settle), the player's choice
    }
  })
})

describe('a creature heading home', () => {
  it('can still be befriended until it reaches the forest; once gone, an offer costs no bait', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    rec.guineas = 100
    rec.creatures[starter.id].state = 'identified'
    expect(applyIntent(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world, NOW, HERE).ok).toBe(true)
    const id = spawn(world, starter)
    const leaving = world.spawns.get(id)!.expiresAt + 1000
    expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId, quality: 'perfect' }, world, leaving, null).ok).toBe(true)
    expect(world.spawns.get(id)!.takenBy).toBe('0xaaa')
    world.spawns.delete(id) // walked out of the forest
    rec.inventory.bait[starter.baitId] = 1
    const r = applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, leaving, null)
    expect(r.ok).toBe(false)
    expect(r.notices.join(' ')).toMatch(/wandered off/)
    expect(rec.inventory.bait[starter.baitId]).toBe(1)
  })
})

describe('rejections', () => {
  it('refuses expired spawns, wrong bait, bad counts, the carry limit and empty purses', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    const id = spawn(world, starter)
    expectRejected(rec, { type: 'sight', spawnId: id }, world, NOW + 10 * 60_000) // walked out long ago
    expectRejected(rec, { type: 'sight', spawnId: 'nope' }, world)
    expectRejected(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world) // carrying none
    expectRejected(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world) // no Guineas
    rec.guineas = 10_000
    rec.creatures[starter.id].state = 'identified'
    for (const count of [0, -1, 1.5, 1000]) expectRejected(rec, { type: 'buyBait', baitId: starter.baitId, count }, world)
    expectRejected(rec, { type: 'buyBait', baitId: starter.baitId, count: economy.carryLimit + 1 }, world)
    expect(applyIntent(rec, { type: 'buyBait', baitId: starter.baitId, count: economy.carryLimit }, world, NOW, HERE).ok).toBe(true)
    expectRejected(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world) // full
    expectRejected(rec, { type: 'claimQuest', questId: 'x' }, world) // module 4
  })

  it('another creature\'s bait is used up (the creature reacts, see wrongbait.spec)', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    for (const c of creatures) rec.creatures[c.id].unlocked = true
    rec.inventory.bait[gated.baitId] = 1
    const id = spawn(world, starter)
    const r = applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: gated.baitId }, world, NOW, HERE)
    expect(r.ok).toBe(true)
    expect(rec.inventory.bait[gated.baitId] ?? 0).toBe(0)
    expect(world.spawns.get(id)!.takenBy).toBeNull()
  })
})

describe('range (server checked, creature walks its path)', () => {
  function ready() {
    const world = createWorld()
    const rec = fresh('0xaaa')
    rec.inventory.bait[starter.baitId] = 1
    return { world, rec, id: spawn(world, starter) }
  }
  const away = (m: number): PlayerPos => ({ x: HERE!.x + m, z: HERE!.z })

  it('refuses a sighting from beyond sight range, and skips the check with no known position (phones)', () => {
    const { world, rec, id } = ready()
    expect(expectRejected(rec, { type: 'sight', spawnId: id }, world, NOW, away(cfg.sightRangeM + (cfg.positionSlackM ?? 0) + bodyRadius(starter, world.spawns.get(id)!.weightKg) + 1)).notices[0]).toMatch(/Too far/)
    expect(applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, null).ok).toBe(true)
  })

  it('also measures to where the player saw it, when that is near its path (it backs away on their screen)', () => {
    const { world, rec, id } = ready()
    const edge = cfg.sightRangeM + (cfg.positionSlackM ?? 0) + bodyRadius(starter, world.spawns.get(id)!.weightKg)
    const me = away(edge + 8) // too far from the path, but it is drawn 8 m nearer to me
    const made_up = { x: me!.x, z: me!.z } // nowhere near its path: not believed
    expect(expectRejected(rec, { type: 'sight', spawnId: id, seen: { x: HERE!.x - 40, z: HERE!.z } }, world, NOW, me).notices[0]).toMatch(/Too far/)
    expect(expectRejected(rec, { type: 'sight', spawnId: id, seen: made_up }, world, NOW, away(edge + 40)).notices[0]).toMatch(/Too far/)
    expect(applyIntent(rec, { type: 'sight', spawnId: id, seen: { x: HERE!.x + 9, z: HERE!.z } }, world, NOW, me).ok).toBe(true)
  })

  it('refuses an offer from beyond offer range, and uses where the creature is now, not where it appeared', () => {
    const { world, rec, id } = ready()
    expect(expectRejected(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, away(cfg.offerRangeM + (cfg.positionSlackM ?? 0) + 1)).notices[0]).toMatch(/Get closer/)
    const later = NOW + 60_000 // it has walked on along its first leg by now, and the 14 s grace window no longer reaches back to where it was near you
    expect(expectRejected(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, later, HERE).notices[0]).toMatch(/Get closer/)
    expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, away(cfg.offerRangeM - 1)).ok).toBe(true)
  })

  it('accepts an offer when the server has no position for the player (phones)', () => {
    const { world, rec, id } = ready()
    expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, null).ok).toBe(true)
  })
})

describe('sample pickup range (server checked)', () => {
  it('collects within reach plus the lag bound (pickupSlackM), refuses beyond it, and skips the check with no known position (phones)', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    const sampleId = starter.sampleIds[0]
    const pk = pickup(world, sampleId)
    const at = (m: number): PlayerPos => ({ x: HERE!.x + m, z: HERE!.z })
    expect(expectRejected(rec, { type: 'collectSample', pickupId: pk, sampleId }, world, NOW, at(cfg.pickupRangeM + Math.max(cfg.positionSlackM ?? 0, cfg.pickupSlackM ?? 0) + 0.5)).notices[0]).toMatch(/Get closer/)
    expect(applyIntent(rec, { type: 'collectSample', pickupId: pk, sampleId }, world, NOW, at(cfg.pickupRangeM + 5)).ok).toBe(true) // a lagging server copy 5 m behind
    const other = fresh('0xbbb')
    expect(applyIntent(other, { type: 'collectSample', pickupId: pk, sampleId }, world, NOW, null).ok).toBe(true)
  })
})

describe('after a tame: reward, following, sightings by others', () => {
  const follow = cfg.followSeconds * 1000
  function tamed() {
    const world = createWorld()
    const a = fresh('0xaaa')
    const b = fresh('0xbbb')
    a.loopsCompleted = 1 // not the first friend (which stays much longer)
    a.inventory.bait[starter.baitId] = 1
    const id = spawn(world, starter)
    const before = a.guineas
    expect(applyIntent(a, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, HERE).ok).toBe(true)
    expect(a.guineas).toBe(before + economy.rewards.sighting + economy.rewards.tame)
    world.followers.set(id, HERE!) // the server tracks the tamer; the creature walks at their heels
    return { world, a, b, id }
  }

  it('records when it was tamed and pays the tame reward', () => {
    const { world, id } = tamed()
    expect(world.spawns.get(id)).toMatchObject({ takenBy: '0xaaa', tamedAt: NOW })
  })

  it('lets other players sight it while it follows, but not offer to it, and not once it has gone', () => {
    const { world, b, id } = tamed()
    b.inventory.bait[starter.baitId] = 1
    expectRejected(b, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW + 1000)
    expect(applyIntent(b, { type: 'sight', spawnId: id }, world, NOW + 1000, HERE).ok).toBe(true)
    const c = fresh('0xccc')
    expect(expectRejected(c, { type: 'sight', spawnId: id }, world, NOW + follow + 1).notices[0]).toMatch(/wandered off/)
  })
})

describe('satchel (bait and samples share one limit)', () => {
  it('refuses a sample when full, and refuses bait when samples fill it', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    rec.guineas = 10_000
    rec.creatures[starter.id].state = 'identified'
    rec.inventory.samples[starter.sampleIds[0]] = economy.carryLimit
    const pk = pickup(world, starter.sampleIds[1])
    expect(expectRejected(rec, { type: 'collectSample', pickupId: pk, sampleId: starter.sampleIds[1] }, world).notices[0]).toMatch(/Satchel full/)
    expect(expectRejected(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world).notices[0]).toMatch(/Satchel full/)
    rec.inventory.samples[starter.sampleIds[0]] = economy.carryLimit - 1
    expect(applyIntent(rec, { type: 'buyBait', baitId: starter.baitId, count: 1 }, world, NOW, HERE).ok).toBe(true)
  })
})

describe('bait must match the specimen\'s tier', () => {
  it('a gilded one takes only gilded bait; a wrong tier gets the creature\'s answer and the bait is used up', () => {
    const world = createWorld()
    const rec = readsRare(fresh('0xaaa'))
    const plain = items.find((i) => i.kind === 'bait' && i.creature === starter.id && (i.rarity ?? 'normal') === 'normal')!
    const gilded = items.find((i) => i.kind === 'bait' && i.creature === starter.id && i.rarity === 'gilded')!
    rec.inventory.bait[plain.id] = 1
    rec.inventory.bait[gilded.id] = 1
    const g = spawn(world, starter)
    world.spawns.get(g)!.rarity = 'gilded'
    expect(applyIntent(rec, { type: 'offerBait', spawnId: g, baitId: plain.id }, world, NOW, HERE).ok).toBe(true)
    expect(world.spawns.get(g)!.reaction).toMatchObject({ kind: 'shrug', wants: 'gilded', bait: plain.id })
    expect(world.spawns.get(g)!.takenBy).toBeNull()
    expect(rec.inventory.bait[plain.id] ?? 0).toBe(0) // used up (KJ, 15 Dec)
    const n = spawn(world, starter)
    expect(applyIntent(rec, { type: 'offerBait', spawnId: n, baitId: gilded.id }, world, NOW, HERE).ok).toBe(true)
    expect(world.spawns.get(n)!.reaction?.wants).toBe('normal')
    expect(world.spawns.get(n)!.takenBy).toBeNull()
    expect(rec.inventory.bait[gilded.id] ?? 0).toBe(0)
    rec.inventory.bait[gilded.id] = 1
    expect(applyIntent(rec, { type: 'offerBait', spawnId: g, baitId: gilded.id }, world, NOW, HERE).ok).toBe(true)
  })
})

describe('field guide records', () => {
  it('remembers each tier a player has sighted, once', () => {
    const world = createWorld()
    const rec = readsRare(fresh('0xaaa'))
    const a = spawn(world, starter)
    expect(applyIntent(rec, { type: 'sight', spawnId: a }, world, NOW, HERE).ok).toBe(true)
    const g = spawn(world, starter)
    world.spawns.get(g)!.rarity = 'gilded'
    const r = applyIntent(rec, { type: 'sight', spawnId: g }, world, NOW, HERE)
    expect(r.ok).toBe(true) // the first-of-tier moment is shown over the creature now (client juice.ts findMoment)
    const g2 = spawn(world, starter)
    world.spawns.get(g2)!.rarity = 'gilded'
    expect(applyIntent(rec, { type: 'sight', spawnId: g2 }, world, NOW, HERE).ok).toBe(true)
    expect(rec.creatures[starter.id].raritiesSeen).toEqual(['normal', 'gilded'])
  })
})

describe('rare specimens are veiled until their tier is identified', () => {
  it('cannot be sighted or befriended until a sample of that tier is filed, from any creature', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    const gildedBait = items.find((i) => i.kind === 'bait' && i.creature === starter.id && i.rarity === 'gilded')!
    rec.inventory.bait[gildedBait.id] = 1
    const g = spawn(world, starter)
    world.spawns.get(g)!.rarity = 'gilded'
    expect(expectRejected(rec, { type: 'sight', spawnId: g }, world).notices[0]).toMatch(/Find a golden sample/)
    expect(expectRejected(rec, { type: 'offerBait', spawnId: g, baitId: gildedBait.id }, world).notices[0]).toMatch(/Find a golden sample/)
    expect(applyIntent(rec, { type: 'sight', spawnId: spawn(world, starter) }, world, NOW, HERE).ok).toBe(true) // normal always reads
    // An iridescent sample does not read gilded ones; a gilded sample of another creature does.
    const otherGilded = items.find((i) => i.kind === 'sample' && i.rarity === 'gilded' && i.creature !== starter.id)
    const iridescent = items.find((i) => i.kind === 'sample' && i.rarity === 'iridescent')!
    rec.identifiedSamples = [iridescent.id]
    expect(applyIntent(rec, { type: 'sight', spawnId: g }, world, NOW, HERE).ok).toBe(false)
    rec.identifiedSamples = [(otherGilded ?? items.find((i) => i.kind === 'sample' && i.rarity === 'gilded')!).id]
    expect(applyIntent(rec, { type: 'sight', spawnId: g }, world, NOW, HERE).ok).toBe(true)
    expect(applyIntent(rec, { type: 'offerBait', spawnId: g, baitId: gildedBait.id }, world, NOW, HERE).ok).toBe(true)
  })
})

describe('old records', () => {
  it('count earlier sightings as normal specimens in the field guide', () => {
    const rec = fresh('0xaaa')
    rec.creatures[starter.id] = { state: 'sighted', sightings: 4, bestWeightKg: 90 } // saved before tiers were tracked
    normaliseRecord(rec, NOW)
    expect(rec.creatures[starter.id].raritiesSeen).toEqual(['normal'])
    expect(rec.creatures[gated.id].raritiesSeen).toBeUndefined() // never sighted: nothing recorded
  })
})

describe('the first friend', () => {
  it('follows long enough for onboarding; later friends for the usual time', () => {
    for (const [loops, seconds] of [[0, cfg.firstFriendFollowSeconds!], [1, cfg.followSeconds]]) {
      const world = createWorld()
      const rec = fresh('0xaaa')
      rec.loopsCompleted = loops
      rec.inventory.bait[starter.baitId] = 1
      const id = spawn(world, starter)
      applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, HERE)
      expect(followEndsAt(world.spawns.get(id)!)).toBe(NOW + seconds * 1000)
    }
  })
})

describe('sighting feedback', () => {
  it('confirms every sighting and says what to do next, including on a repeat click', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    const id = spawn(world, starter)
    const first = applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE)
    expect(first.ok).toBe(true)
    expect(first.notices.join(' ')).not.toContain('logged') // the reveal says it; no confirmation line (KJ, 26 Nov)
    expect(expectRejected(rec, { type: 'sight', spawnId: id }, world).notices[0]).toMatch(/^Already noted\. Hand in a .* sample/)
    rec.creatures[starter.id].state = 'identified'
    expect(expectRejected(rec, { type: 'sight', spawnId: id }, world).notices[0]).toBe('Already noted. Offer it bait.')
  })
})

describe('wandering off', () => {
  it('can still be sighted and befriended while it walks out (KJ, 13 Nov), not once it is gone', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    rec.loopsCompleted = 1
    rec.inventory.bait[starter.baitId] = 1
    rec.creatures[starter.id].state = 'identified'
    const id = spawn(world, starter)
    const leaving = NOW + 60_000 + 500 // just past its time: walking to its exit
    const at = poseAt(spawnMotion(world.spawns.get(id)!, creatures, paths)!, leaving)
    const pose = { x: at.x, z: at.z } // standing beside it as it walks out
    expect(applyIntent(rec, { type: 'sight', spawnId: id }, world, leaving, pose).ok).toBe(true)
    expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, leaving, pose).ok).toBe(true)
    expect(expectRejected(fresh('0xbbb'), { type: 'sight', spawnId: id }, world, NOW + 10 * 60_000).notices[0]).toMatch(/wandered off/) // long gone
  })
})

describe('reach to a big creature', () => {
  it('measures offer range to the creature\'s edge, so a huge one can be fed while touched', () => {
    const world = createWorld()
    const rec = fresh('0xaaa')
    rec.creatures[starter.id].state = 'identified'
    rec.inventory.bait[starter.baitId] = 1
    const id = spawn(world, starter, starter.weightKg.max) // largest size
    const radius = bodyRadius(starter, starter.weightKg.max)
    const beyondCentreLimit: PlayerPos = { x: HERE!.x + cfg.offerRangeM + radius * 0.9, z: HERE!.z }
    expect(applyIntent(rec, { type: 'offerBait', spawnId: id, baitId: starter.baitId }, world, NOW, beyondCentreLimit).ok).toBe(true)
  })
})

describe('library clues', () => {
  it('every creature has a clue to match samples against (traits, or a rumour hint)', () => {
    for (const c of creaturesJson as unknown as CreatureDef[]) expect((c.traits ?? c.rumour?.hint ?? '').length).toBeGreaterThan(10)
  })
})

describe('shouts match the refusals they are for (13 Nov)', () => {
  it('every shout in hud.json matches a refusal the rules actually give', () => {
    const shouts = (require('../shared/data/hud.json') as { shouts: { match: string }[] }).shouts
    const rules = require('fs').readFileSync('src/server/state/rules.ts', 'utf8') as string
    const named = (require('../shared/health') as { WINDED_LINE: string }).WINDED_LINE // a refusal shared with the client, said by name
    expect(rules).toContain('reject(WINDED_LINE)')
    for (const s of shouts) expect(`${rules}\n${named}`).toContain(s.match)
  })
})
