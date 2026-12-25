import { creatureMissing } from '../shared/needs'
import { newRecord } from '../src/server/state/rules'
import { goalDefs } from '../shared/goals'
// Module 2 phase A: creature motion, spawn placement, pickups and podiums. Numbers come from shared/data.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import pathsJson from '../shared/data/paths.json'
import spawnJson from '../shared/data/spawn.json'
import itemsJson from '../shared/data/items.json'
import { baitFor, rarityOf, rollRarity } from '../shared/rarity'
import sceneJson from '../scene.json'
import { site, worldRect } from '../shared/layout'
import { catalogue } from '../shared/rumours'
import { leavesAt, MotionInput, poseAt, spawnMotion } from '../shared/motion'
import goalsJson from '../shared/data/goals.json'
import { CreatureDef, GoalDef, ItemDef, PathDef, Rarity, Spawn, SpawnConfig } from '../shared/types'
import {
  createSpawn,
  lacksGuidedCreature,
  newWorldRecord,
  normaliseWorldRecord,
  pickPath,
  recordTame,
  rollPickup,
  spawnDelayMs,
  spawnEndsAt,
  targetPickupCount,
  targetSpawnCount
} from '../src/server/spawns/spawns'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured) // rumours: rumours.spec.ts
const paths = pathsJson as unknown as PathDef[]
const cfg = spawnJson as unknown as SpawnConfig
const items = itemsJson as unknown as ItemDef[]
const TIERS = Object.keys(cfg.rarityWeights) as Rarity[]
const NOW = Date.UTC(2026, 10, 12, 12)

// Deterministic random for repeatable tests.
function seeded(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

const hyp = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
function distToSegment(p: number[], a: number[], b: number[]) {
  const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2))
  return hyp(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
}

describe('data tables', () => {
  const xs = sceneJson.scene.parcels.map((p) => Number(p.split(',')[0]))
  const zs = sceneJson.scene.parcels.map((p) => Number(p.split(',')[1]))
  const bounds = { minX: Math.min(...xs) * 16, maxX: (Math.max(...xs) + 1) * 16, minZ: Math.min(...zs) * 16, maxZ: (Math.max(...zs) + 1) * 16 }

  it('groundsM matches the square of parcels in scene.json', () => {
    expect(worldRect).toEqual([bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ])
    expect(bounds.maxZ - bounds.minZ).toBe(bounds.maxX - bounds.minX)
    expect(new Set(sceneJson.scene.parcels).size).toBe(((bounds.maxX - bounds.minX) / 16) ** 2)
    expect(sceneJson.scene.parcels).toContain(sceneJson.scene.base)
  })

  it('no two courtyard stands share a place', () => {
    const stands = [...site.podiums.map(([x, z], i) => ({ id: `podium ${i}`, x, z })), { id: 'top scholar', ...site.topScholar! }, { id: 'feedback', ...site.lectern }, ...site.presents!.map((p) => ({ id: p.piece, x: p.x, z: p.z }))]
    stands.forEach((a, i) => stands.slice(i + 1).forEach((b) => {
      const room = a.id.startsWith('podium') || b.id.startsWith('podium') ? 3 : 1.5
      expect(`${a.id} / ${b.id}: ${Math.hypot(a.x - b.x, a.z - b.z) >= room}`).toBe(`${a.id} / ${b.id}: true`)
    }))
  })

  it('layout.json fits the World: a podium per creature, stations and spawn on the map, scene.json spawn in step', () => {
    const inside = (x: number, z: number, [x0, z0, x1, z1]: number[]) => x >= x0 && x <= x1 && z >= z0 && z <= z1
    expect(site.podiums.length).toBeGreaterThanOrEqual(catalogue.length)
    for (const p of [site.spawn, site.counter, site.library, site.noticeboard, site.lectern, ...site.podiums.map(([x, z]) => ({ x, z }))]) {
      expect(inside(p.x, p.z, site.grounds)).toBe(true)
    }
    const sp = (sceneJson as unknown as { spawnPoints: { position: { x: number[]; z: number[] } }[] }).spawnPoints[0].position
    expect(inside(site.spawn.x, site.spawn.z, [sp.x[0] - 1, sp.z[0] - 1, sp.x[1] + 1, sp.z[1] + 1])).toBe(true)
  })

  it('creatures patrol the lawn, never through the Academy, and leave into the forest', () => {
    const academy = site.zones.map((z) => z.rect)
    for (const p of paths) {
      const patrol = p.points.slice(0, -1)
      for (const [x, z] of patrol) {
        expect(x > site.grounds[0] && x < site.grounds[2] && z > site.grounds[1] && z < site.grounds[3]).toBe(true)
        for (const r of academy) expect(x > r[0] && x < r[2] && z > r[1] && z < r[3]).toBe(false)
      }
      const [ex, ez] = p.points[p.points.length - 1]
      expect(ex < site.grounds[0] || ex > site.grounds[2] || ez < site.grounds[1] || ez > site.grounds[3]).toBe(true)
    }
  })

  it('every path has a patrol and an exit, inside the scene', () => {
    for (const p of paths) {
      expect(p.points.length).toBeGreaterThanOrEqual(3)
      for (const [x, z] of p.points) {
        expect(x).toBeGreaterThan(bounds.minX)
        expect(x).toBeLessThan(bounds.maxX)
        expect(z).toBeGreaterThan(bounds.minZ)
        expect(z).toBeLessThan(bounds.maxZ)
      }
    }
  })

  it('every creature can walk', () => {
    for (const c of creatures) {
      expect(c.walkSpeed).toBeGreaterThan(0)
      expect(c.pauseSeconds).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('motion', () => {
  const path: PathDef = { id: 'square', points: [[0, 0], [10, 0], [10, 10], [20, 20]] } // patrol 0,0 -> 10,0 -> 10,10, exit 20,20
  const m: MotionInput = { path, walkSpeed: 1, pauseSeconds: 2, spawnedAt: NOW, expiresAt: NOW + 1000_000 }
  const at = (s: number) => poseAt(m, NOW + s * 1000)

  it('walks, pauses at waypoints and turns back at the end of the patrol', () => {
    expect(at(0)).toMatchObject({ x: 0, z: 0, yawDeg: 90, leaving: false })
    expect(at(5)).toMatchObject({ x: 5, z: 0 })
    expect(at(11)).toMatchObject({ x: 10, z: 0 }) // pausing at P1
    expect(at(17)).toMatchObject({ x: 10, z: 5, yawDeg: 0 }) // second leg heads +Z
    expect(at(29)).toMatchObject({ x: 10, z: 5, yawDeg: 180 }) // walking back
    expect(at(48)).toMatchObject({ x: 0, z: 0 }) // one full cycle: 4 legs of 10 s plus 4 pauses of 2 s
  })

  it('is the same on every machine for the same timestamp', () => {
    expect(at(123.456)).toEqual(at(123.456))
  })

  it('wanders off to the exit after expiring, then the spawn ends', () => {
    const short: MotionInput = { ...m, expiresAt: NOW + 5000 } // expires mid first leg at 5,0
    const exitIn = hyp([5, 0], [20, 20])
    expect(poseAt(short, NOW + 5000)).toMatchObject({ x: 5, z: 0, leaving: true })
    expect(leavesAt(short)).toBeCloseTo(NOW + 5000 + exitIn * 1000)
    const end = poseAt(short, leavesAt(short) + 10_000)
    expect([end.x, end.z]).toEqual([20, 20])
  })
})

describe('spawn placement', () => {
  it('picks a path whose start is clear of every player', () => {
    const open = paths[paths.length - 1]
    const players = paths.slice(0, -1).map((p) => ({ x: p.points[0][0], z: p.points[0][1] }))
    for (let i = 0; i < 20; i++) expect(pickPath(players, seeded(i))!.id).toBe(open.id)
  })

  it('falls back to the farthest start when every start is crowded', () => {
    const players = paths.map((p) => ({ x: p.points[0][0] + 1, z: p.points[0][1] }))
    const far = paths[0]
    players[0] = { x: far.points[0][0] + cfg.minPlayerDistanceM - 1, z: far.points[0][1] } // still too close, but farthest
    expect(pickPath(players, seeded(1))!.id).toBe(far.id)
  })

  it('creates a spawn at its path start, in its weight range, that ends after it has walked out (or, hiding, slips away)', () => {
    const rand = seeded(7)
    for (let i = 0; i < 50; i++) {
      const s = createSpawn(`s${i}`, NOW, [], rand)!
      const c = creatures.find((d) => d.id === s.creature)!
      const path = paths.find((p) => p.id === s.pathId)!
      expect([s.position.x, s.position.z]).toEqual(path.points[0])
      expect(s.weightKg).toBeGreaterThanOrEqual(c.weightKg.min)
      expect(s.weightKg).toBeLessThanOrEqual(c.weightKg.max)
      expect(spawnMotion(s, creatures, paths)).not.toBeNull()
      if (s.den) {
        // Tracking: it hides first, and slips away if nobody finds it. Found, its walk and lifetime start then.
        expect(spawnEndsAt(s)).toBe(s.hiddenUntil)
        delete s.den
        s.expiresAt = s.spawnedAt + cfg.despawnSeconds * 1000
      }
      expect(s.expiresAt - s.spawnedAt).toBe(cfg.despawnSeconds * 1000)
      expect(spawnEndsAt(s)).toBeGreaterThan(s.expiresAt)
    }
  })
})

describe('scaling with players', () => {
  it('adds creatures as players arrive, up to the cap, and fills faster when busy', () => {
    const { base, playersPerExtra, max } = cfg.concurrency
    expect(targetSpawnCount(0)).toBe(base)
    expect(targetSpawnCount(1)).toBe(base)
    expect(targetSpawnCount(1 + playersPerExtra)).toBe(Math.min(max, base + 1))
    expect(targetSpawnCount(500)).toBe(max)
    expect(spawnDelayMs(500, () => 0.5)).toBeCloseTo(spawnDelayMs(1, () => 0.5) / (max / base))
    expect(targetPickupCount(1)).toBe(cfg.pickups.live)
    expect(targetPickupCount(2)).toBe(Math.min(cfg.pickups.max, cfg.pickups.live + cfg.pickups.perExtraPlayer))
    expect(targetPickupCount(500)).toBe(cfg.pickups.max)
  })

  it('never puts two creatures on one path, and spawns none when every path is taken', () => {
    const rand = seeded(11)
    const busy = new Set<string>()
    for (let i = 0; i < paths.length; i++) {
      const s = createSpawn(`s${i}`, NOW, [], rand, busy)!
      expect(busy.has(s.pathId)).toBe(false)
      busy.add(s.pathId)
    }
    expect(createSpawn('extra', NOW, [], rand, busy)).toBeNull()
    expect(cfg.concurrency.max).toBeLessThanOrEqual(paths.length) // the cap must leave each creature its own path
  })
})

describe('rarity', () => {
  it('gives every creature a bait and at least one sample in every tier', () => {
    for (const c of creatures) {
      for (const t of TIERS) {
        expect(baitFor(items, c.id, t)).toBeDefined()
        expect(items.some((i) => i.kind === 'sample' && i.creature === c.id && rarityOf(i) === t)).toBe(true)
      }
    }
  })

  it('rolls tiers by weight', () => {
    const total = TIERS.reduce((s, t) => s + cfg.rarityWeights[t], 0)
    let edge = 0
    for (const t of TIERS) {
      expect(rollRarity(cfg.rarityWeights, () => (edge + cfg.rarityWeights[t] / 2) / total)).toBe(t) // middle of its band
      edge += cfg.rarityWeights[t]
    }
  })

  it('rolls rare creatures and rare samples, and rare samples are worth more', () => {
    const rand = seeded(21)
    const spawnTiers = new Set(Array.from({ length: 400 }, (_, i) => createSpawn(`s${i}`, NOW, [], rand)!.rarity))
    const sampleTiers = new Set(Array.from({ length: 400 }, (_, i) => rarityOf(items.find((it) => it.id === rollPickup(`k${i}`, NOW, [], rand).sampleId))))
    expect([...spawnTiers].sort()).toEqual([...TIERS].sort())
    expect([...sampleTiers].sort()).toEqual([...TIERS].sort())
    for (const s of items.filter((i) => i.kind === 'sample' && rarityOf(i) !== 'normal')) {
      const base = items.find((i) => i.kind === 'sample' && rarityOf(i) === 'normal' && s.id.startsWith(i.id))!
      expect(s.sellPrice!).toBeGreaterThan(base.sellPrice!)
    }
  })
})

describe('tamed creatures', () => {
  it('stay until they have followed their tamer and had time to walk out', () => {
    const s = createSpawn('s1', NOW, [], seeded(4))!
    s.takenBy = '0xaaa'
    s.tamedAt = NOW + 10_000
    expect(spawnEndsAt(s)).toBe(NOW + 10_000 + (cfg.followSeconds + cfg.followLeaveSeconds) * 1000)
  })
})

describe('pickups', () => {
  it('lie on a patrol route, belong to a creature and expire within the configured lifetime', () => {
    const rand = seeded(3)
    for (let i = 0; i < 100; i++) {
      const p = rollPickup(`k${i}`, NOW, [], rand)
      expect(items.find((i) => i.id === p.sampleId)).toMatchObject({ kind: 'sample' })
      const onRoute = paths.some((path) =>
        path.points.slice(0, -1).some((a, j, patrol) => j < patrol.length - 1 && distToSegment([p.position.x, p.position.z], a, patrol[j + 1]) < 1e-6)
      )
      expect(onRoute).toBe(true)
      expect(p.expiresAt - NOW).toBeGreaterThanOrEqual(cfg.pickups.lifetimeSeconds * 500)
      expect(p.expiresAt - NOW).toBeLessThanOrEqual(cfg.pickups.lifetimeSeconds * 1000)
    }
  })
})

describe('podiums', () => {
  it('start empty for every creature, record the latest tame and survive new creatures being added', () => {
    const rec = newWorldRecord()
    for (const c of creatures) expect(rec.podiums[c.id]).toBeNull()
    const s = createSpawn('s1', NOW, [], seeded(2))!
    recordTame(rec, s, '0xaaa', 'KJ', NOW)
    expect(rec.podiums[s.creature]).toEqual({ creature: s.creature, rarity: 'normal', weightKg: s.weightKg, tamerAddress: '0xaaa', tamerName: 'KJ', at: NOW })

    const old = { ...rec, podiums: { [s.creature]: rec.podiums[s.creature] } } // saved before other creatures existed
    normaliseWorldRecord(old)
    expect(old.podiums[s.creature]?.tamerName).toBe('KJ')
    for (const c of creatures) expect(c.id in old.podiums).toBe(true)
  })
})

describe('nothing fresh to find (13 Nov)', () => {
  const { someoneWaiting } = require('../src/server/spawns/spawns') as typeof import('../src/server/spawns/spawns')
  it('a player who has logged every wild creature is waiting; one with an unlogged creature is not', () => {
    const wild = [{ id: 'a' }, { id: 'b' }]
    const seen = new Map([['a', new Set(['0x1', '0x2'])], ['b', new Set(['0x1'])]])
    expect(someoneWaiting(['0x2'], wild, seen)).toBe(false)
    expect(someoneWaiting(['0x1'], wild, seen)).toBe(true)
    expect(someoneWaiting(['0x2'], [], seen)).toBe(true) // empty grounds
  })
})

describe('environment model (13 Nov)', () => {
  it('the layout points at a model that is in the scene folder', () => {
    const fs = require('fs') as typeof import('fs')
    const env = site.environment
    expect(env).toBeDefined()
    expect(fs.existsSync(env!.src)).toBe(true)
  })
})

describe('props stay out of the closed wings (13 Nov, redone 17 Nov for the bigger Academy)', () => {
  it('every prop and desk stands in the open corridor or the north room, never in a doorless wing (x 72-84.6 and 107.4-120)', () => {
    const rooms = Object.values(site.nav!.rooms)
    for (const p of [site.spawn, site.noticeboard, site.leaderboard!, site.lectern, site.counter, site.library, ...site.podiums.map(([x, z]) => ({ x, z }))]) {
      expect(rooms.some(([x0, z0, x1, z1]) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1)).toBe(true)
    }
  })
})

describe('a guided creature step is never left empty', () => {
  const goal = (id: string) => (goalsJson as unknown as GoalDef[]).find((g) => g.id === id)!
  const out = (creature: string, rarity: 'normal' | 'gilded' = 'normal', takenBy: string | null = null) => ({ creature, rarity, takenBy }) as unknown as Spawn

  it('wants a new creature when every one out is locked, rare or taken', () => {
    const photo = goal('g03a_sketch')
    expect(lacksGuidedCreature(photo, ['bigfoot'], [out('mothman'), out('bigfoot', 'gilded'), out('bigfoot', 'normal', '0xb')])).toBe(true)
    expect(lacksGuidedCreature(photo, ['bigfoot'], [out('mothman'), out('bigfoot')])).toBe(false)
  })

  it('leaves other steps and finished scholars to the ordinary timer', () => {
    expect(lacksGuidedCreature(goal('g02_file'), ['bigfoot'], [])).toBe(false)
    expect(lacksGuidedCreature(goal('g06_three'), ['bigfoot'], [])).toBe(false)
    expect(lacksGuidedCreature(undefined, ['bigfoot'], [])).toBe(false)
  })
})

describe('the onboarding steps after the guided ones', () => {
  const at = (id: string) => {
    const rec = newRecord('0xa', 0)
    rec.goals = { done: goalDefs.slice(0, goalDefs.findIndex((g) => g.id === id)).map((g) => g.id), progress: null }
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'tamed', sightings: 2 }
    rec.creatures.mothman = { ...rec.creatures.mothman, unlocked: true, state: 'tamed' }
    return rec
  }
  const wild = (creature: string, rarity = 'normal', id = `${creature}-${rarity}`) => ({ id, creature, rarity, takenBy: null }) as unknown as Spawn
  const none = () => false
  it('brings out an ordinary creature to befriend when only golden ones and Mothman are about', () => {
    const rec = at('g05c_settle')
    const useless = [wild('bigfoot', 'gilded'), wild('mothman'), wild('mothman', 'gilded')]
    expect(creatureMissing(rec, useless, none, false)).toEqual(['bigfoot'])
    expect(creatureMissing(rec, [...useless, wild('bigfoot')], none, false)).toBeNull()
    expect(creatureMissing(rec, useless, none, true)).toBeNull() // a friend is following
    rec.inventory.bait = { bait_mothman: 1 } // holding its bait, a Mothman will do
    expect(creatureMissing(rec, useless, none, false)).toBeNull()
  })
  it('brings out one they have not found while they are counting finds', () => {
    const rec = at('g06_three')
    const seen = wild('bigfoot')
    expect(creatureMissing(rec, [seen], (id) => id === seen.id, false)).toEqual(['bigfoot'])
    expect(creatureMissing(rec, [wild('bigfoot')], none, false)).toBeNull()
  })
  it('leaves later steps to chance', () => {
    expect(creatureMissing(at('g12_tame_mothman'), [], none, false)).toBeNull()
  })
})
