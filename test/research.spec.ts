import { existsSync } from 'fs'
import { PHOTO_SIDES, nextPose, photoSrc, poseFor, posesOf, printsOf, sideSeen, withPrint } from '../shared/photos'
// V1 phase 3a: the research page. Slots, the half-full reading rule, the migration backfill and the sketch intent.
// The shipped gate is off (readsAt 0); tests switch it on for themselves, as sanctuary.spec does with grants.
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import { CreatureDef, PathDef } from '../shared/types'
import { pageFill, readsCreature, researchConfig } from '../shared/research'
import { applyIntent, createWorld, newRecord, normaliseRecord, PlayerPos, World } from '../src/server/state/rules'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const bigfoot = creatures.find((c) => c.id === 'bigfoot')!
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 24, 12)
const shipped = researchConfig.readsAt

beforeEach(() => {
  researchConfig.readsAt = 0.5
})
afterEach(() => {
  researchConfig.readsAt = shipped
})

let n = 0
function spawn(world: World, creature = bigfoot.id) {
  const id = `r${++n}`
  const [x, z] = path.points[0]
  world.spawns.set(id, { id, creature, rarity: 'normal', weightKg: 100, position: { x, y: 0, z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 60_000, takenBy: null, tamedAt: null })
  return id
}
const file = (rec: ReturnType<typeof newRecord>, world: World, sampleId: string) => {
  rec.inventory.samples[sampleId] = 1
  return applyIntent(rec, { type: 'identify', sampleId, creature: bigfoot.id }, world, NOW, HERE)
}

describe('the page', () => {
  it('has the samples + sketches + bait slots, and reads at half rounded up', () => {
    const rec = newRecord('0xaaa', NOW)
    const f = pageFill(rec, bigfoot.id)
    expect(f.total).toBe(bigfoot.sampleIds.length + researchConfig.slots.sketches + researchConfig.slots.bait)
    expect(f.need).toBe(Math.ceil(f.total / 2))
    expect(f.filled).toBe(0)
    expect(readsCreature(rec, bigfoot.id)).toBe(false)
  })

  it('fills from filed samples and sketches; two samples and one sketch make it read', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    file(rec, world, bigfoot.sampleIds[0])
    file(rec, world, bigfoot.sampleIds[1])
    expect(pageFill(rec, bigfoot.id).samples).toBe(2)
    expect(readsCreature(rec, bigfoot.id)).toBe(false) // 2 of 5, needs 3
    expect(applyIntent(rec, { type: 'sketch', spawnId: spawn(world) }, world, NOW, HERE).ok).toBe(true)
    expect(pageFill(rec, bigfoot.id).filled).toBe(3)
    expect(readsCreature(rec, bigfoot.id)).toBe(true)
  })

  it('is off as shipped (readsAt 0): everything reads', () => {
    researchConfig.readsAt = 0
    expect(readsCreature(newRecord('0xaaa', NOW), bigfoot.id)).toBe(true)
  })

  it('never veils a creature the player has befriended', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.creatures[bigfoot.id].state = 'tamed'
    expect(readsCreature(rec, bigfoot.id)).toBe(true)
  })
})

describe('migration', () => {
  it('lets a creature already met keep reading, once, and never lowers anything', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.creatures[bigfoot.id].state = 'identified' // filed a sample, never sighted
    rec.identifiedSamples = [bigfoot.sampleIds[0]]
    normaliseRecord(rec, NOW)
    expect(rec.research?.[bigfoot.id]?.sketches).toBe(researchConfig.slots.sketches)
    expect(readsCreature(rec, bigfoot.id)).toBe(true)
    const met = newRecord('0xbbb', NOW)
    met.creatures[bigfoot.id].state = 'sighted'
    expect(readsCreature(met, bigfoot.id)).toBe(true) // even before normalise
    expect(rec.research?.mothman).toBeUndefined() // unseen: untouched
    const before = JSON.stringify(rec.research)
    normaliseRecord(rec, NOW)
    expect(JSON.stringify(rec.research)).toBe(before) // idempotent
  })

  it('fills the favourite bait of a creature already befriended', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.creatures[bigfoot.id].state = 'tamed'
    normaliseRecord(rec, NOW)
    expect(rec.research?.[bigfoot.id]?.favourite).toBe(bigfoot.baitId)
    expect(pageFill(rec, bigfoot.id).filled).toBe(pageFill(rec, bigfoot.id).total - (bigfoot.sampleIds.length - pageFill(rec, bigfoot.id).samples))
  })
})

describe('the camera: stars on a photograph', () => {
  it('stores the best star rating and pays a small bonus only for three stars', () => {
    const world = createWorld()
    const rec = newRecord('0xstars', NOW)
    rec.goals = { done: goalIds(), progress: null } // past onboarding: only the photograph's own bonus pays here
    const g0 = rec.guineas
    expect(applyIntent(rec, { type: 'sketch', spawnId: spawn(world), stars: 1 }, world, NOW, HERE).ok).toBe(true)
    expect(rec.guineas).toBe(g0)
    expect(rec.research?.[bigfoot.id]?.photoStars).toBe(1)
    expect(applyIntent(rec, { type: 'sketch', spawnId: spawn(world), stars: 3 }, world, NOW, HERE).ok).toBe(true)
    expect(rec.guineas).toBe(g0 + (researchConfig.photoBonusGuineas ?? 0))
    expect(rec.research?.[bigfoot.id]?.photoStars).toBe(3)
  })
  it('clamps a bad rating and treats a missing one as a single star', () => {
    const world = createWorld()
    const rec = newRecord('0xstars2', NOW)
    const g0 = rec.guineas
    applyIntent(rec, { type: 'sketch', spawnId: spawn(world), stars: 99 }, world, NOW, HERE)
    expect(rec.research?.[bigfoot.id]?.photoStars).toBe(3)
    const rec2 = newRecord('0xstars3', NOW)
    rec2.goals = { done: goalIds(), progress: null } // so only the photograph's own bonus could pay
    applyIntent(rec2, { type: 'sketch', spawnId: spawn(world) }, world, NOW, HERE)
    expect(rec2.research?.[bigfoot.id]?.photoStars).toBe(1)
    void g0
  })
})

const goalIds = () => (require('../shared/data/goals.json') as { id: string }[]).map((g) => g.id)

describe('sketch and the gate', () => {
  it('refuses to sight a creature that is only a shape, with a hint, until the page reads', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const id = spawn(world)
    const refused = applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE)
    expect(refused.ok).toBe(false)
    expect(refused.notices[0]).toMatch(/only a shadow/)
    file(rec, world, bigfoot.sampleIds[0])
    file(rec, world, bigfoot.sampleIds[1])
    rec.goals = { done: goalIds(), progress: null } // past onboarding: the photograph and the note are separate
    applyIntent(rec, { type: 'sketch', spawnId: id }, world, NOW, HERE)
    expect(applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE).ok).toBe(true)
  })

  it('allows one sketch per spawn per player, caps the page, and needs you close', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const id = spawn(world)
    expect(applyIntent(rec, { type: 'sketch', spawnId: id }, world, NOW, { x: HERE.x + 200, z: HERE.z }).ok).toBe(false) // too far
    expect(applyIntent(rec, { type: 'sketch', spawnId: id }, world, NOW, HERE).ok).toBe(true)
    expect(applyIntent(rec, { type: 'sketch', spawnId: id }, world, NOW, HERE).notices[0]).toMatch(/Already photographed/)
    for (let i = 0; i < researchConfig.slots.sketches; i++) applyIntent(rec, { type: 'sketch', spawnId: spawn(world) }, world, NOW, HERE)
    expect(rec.research?.[bigfoot.id]?.sketches).toBe(researchConfig.slots.sketches)
    expect(applyIntent(rec, { type: 'sketch', spawnId: spawn(world) }, world, NOW, HERE).ok).toBe(false) // page full
  })
})

describe('shipped onboarding chain (V1 3d)', () => {
  it('one filed sample + one sketch makes the first creature readable, at the shipped readsAt', () => {
    researchConfig.readsAt = shipped
    expect(shipped).toBeGreaterThan(0) // the gate ships ON
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const id = spawn(world)
    expect(applyIntent(rec, { type: 'sight', spawnId: id }, world, NOW, HERE).ok).toBe(false) // a shape
    expect(file(rec, world, bigfoot.sampleIds[0]).ok).toBe(true) // g02: file one
    expect(pageFill(rec, bigfoot.id).filled).toBeLessThan(pageFill(rec, bigfoot.id).need)
    const sk = applyIntent(rec, { type: 'sketch', spawnId: id }, world, NOW, HERE) // g03a: sketch it
    expect(sk.ok).toBe(true)
    expect(rec.creatures[bigfoot.id].sightings).toBe(1) // while guided the photograph notes it too: no second tap
  })

  it('has a sketch goal before the first sighting and before the Mothman sighting, each after its samples', async () => {
    const goals = (await import('../shared/data/goals.json')).default as { id: string; verb: string }[]
    const ids = goals.map((g) => g.id)
    expect(ids).not.toContain('g03_sight') // the guided photograph counts as the sighting
    expect(ids.indexOf('g03a_sketch')).toBe(ids.indexOf('g04_bait') - 1)
    expect(ids.indexOf('g02_file')).toBeLessThan(ids.indexOf('g03a_sketch'))
    expect(ids.indexOf('g08a_mothman_sample')).toBeLessThan(ids.indexOf('g08s_mothman_sketch'))
    expect(ids.indexOf('g08s_mothman_sketch')).toBeLessThan(ids.indexOf('g08_mothman'))
  })
})

// ---------- V1 phase 5b: rare-tier pages ----------
import { addTierSketch, befriendsTier, dayNumber, noteTierFiled, noteTierVisit, readsTierPage, researchConfig as rc, tierStep } from '../shared/research'

describe('rare-tier pages', () => {
  const fresh = () => {
    const r = newRecord('0xtier', Date.UTC(2026, 10, 24))
    return r
  }
  it('a gilded specimen reads once its tier page is half full, and befriends once enough of its kind are logged (actions, not days)', () => {
    const rec = fresh()
    const gilded = rc.tiers.gilded
    const need = Math.ceil(gilded.extraSlots * rc.readsAt)
    expect(readsTierPage(rec, 'bigfoot', 'gilded')).toBe(false)
    for (let i = 0; i < need; i++) addTierSketch(rec, 'bigfoot', 'gilded')
    expect(readsTierPage(rec, 'bigfoot', 'gilded')).toBe(true)
    expect(befriendsTier(rec, 'bigfoot', 'gilded')).toBe(false)
    rec.creatures.bigfoot.sightings = 99
    expect(befriendsTier(rec, 'bigfoot', 'gilded')).toBe(false) // sightings no longer count: filings do
    for (let i = 0; i < gilded.trust - 1; i++) noteTierFiled(rec, 'bigfoot', 'gilded')
    expect(befriendsTier(rec, 'bigfoot', 'gilded')).toBe(false)
    noteTierFiled(rec, 'bigfoot', 'gilded') // the last one filed, the same minute: no waiting
    expect(befriendsTier(rec, 'bigfoot', 'gilded')).toBe(true)
    const day = rc.tiers.dayHours * 3_600_000
    const t0 = Date.UTC(2026, 10, 24)
    expect(noteTierVisit(rec, 'bigfoot', 'gilded', t0)).toBe(true)
    expect(dayNumber(t0 + day)).toBe(dayNumber(t0) + 1)
  })
  it('iridescent needs more trust but no span of days; normal and already-befriended tiers always read', () => {
    const rec = fresh()
    const ir = rc.tiers.iridescent
    for (let i = 0; i < ir.trust - 1; i++) noteTierFiled(rec, 'bigfoot', 'iridescent')
    expect(befriendsTier(rec, 'bigfoot', 'iridescent')).toBe(false)
    noteTierFiled(rec, 'bigfoot', 'iridescent')
    expect(ir.trust).toBeGreaterThan(rc.tiers.gilded.trust)
    expect(befriendsTier(rec, 'bigfoot', 'iridescent')).toBe(true)
    expect(readsTierPage(rec, 'bigfoot', 'normal')).toBe(true)
    rec.creatures.bigfoot.raritiesTamed = ['gilded']
    expect(readsTierPage(rec, 'bigfoot', 'gilded')).toBe(true)
    expect(befriendsTier(rec, 'bigfoot', 'gilded')).toBe(true)
  })
})

describe('guided onboarding never dead-ends on the page', () => {
  it('one sketch makes the guided creature real even if the filed sample was another creature\'s', () => {
    const rec = newRecord('0xabc', NOW)
    rec.goals = { ...(rec.goals ?? { done: [] }), done: ['g01_sample', 'g02_file'] } as typeof rec.goals
    rec.research = { bigfoot: { sketches: 1 } }
    expect(readsCreature(rec, 'bigfoot')).toBe(true)
    const free = newRecord('0xdef', NOW)
    free.goals = { ...(free.goals ?? { done: [] }), done: (goalsJson as unknown as { id: string }[]).map((g) => g.id) } as typeof free.goals
    free.research = { bigfoot: { sketches: 1 } }
    expect(readsCreature(free, 'bigfoot')).toBe(false) // outside onboarding the page still has to fill
  })
})

describe('the step in front of a rare befriend', () => {
  it('asks for filed samples first, then a photograph, then nothing', () => {
    const rec = newRecord('0xabc', NOW)
    rec.creatures.bigfoot = { ...(rec.creatures.bigfoot ?? {}), unlocked: true } as (typeof rec.creatures)[string]
    expect(tierStep(rec, 'gilded', 'bigfoot')).toMatchObject({ kind: 'file', have: 0, need: rc.tiers.gilded.trust })
    for (let i = 0; i < rc.tiers.gilded.trust; i++) noteTierFiled(rec, 'bigfoot', 'gilded')
    expect(tierStep(rec, 'gilded', 'bigfoot')).toMatchObject({ kind: 'photo' })
    for (let i = 0; i < 3; i++) addTierSketch(rec, 'bigfoot', 'gilded')
    expect(tierStep(rec, 'gilded', 'bigfoot')).toBeNull()
  })
})

describe('the camera: prints in the field guide (shared/photos.ts)', () => {
  const take = (rec: ReturnType<typeof newRecord>, world: World, id: string, stars: number) => applyIntent(rec, { type: 'sketch', spawnId: id, stars }, world, NOW, HERE)

  it('has a picture for every pose', () => {
    for (const p of posesOf(bigfoot.id)) expect(existsSync(photoSrc(bigfoot.id, p.id))).toBe(true)
    for (const p of posesOf('mothman')) expect(existsSync(photoSrc('mothman', p.id))).toBe(true)
    for (const side of PHOTO_SIDES) for (const c of [bigfoot.id, 'mothman']) for (const p of posesOf(c)) expect(existsSync(photoSrc(c, p.id, side))).toBe(true)
    expect(existsSync(photoSrc('nobody', '', 'back'))).toBe(true)
    // Heading 0 faces +Z: a camera ahead of it sees the front, behind it the back, and to +X its right.
    expect([sideSeen(10, 0), sideSeen(180, 0), sideSeen(-170, 10), sideSeen(90, 0), sideSeen(-90, 0), sideSeen(350, 0)]).toEqual([undefined, 'back', 'back', 'right', 'left', undefined])
    expect(withPrint([], 'idle', 2, 'back')).toEqual([{ pose: 'idle', stars: 2, side: 'back' }])
    expect(withPrint([{ pose: 'idle', stars: 3, side: 'back' }], 'idle', 1)).toEqual([{ pose: 'idle', stars: 3 }])
  })

  it('prints what the creature was doing when the shutter went', () => {
    expect(poseFor(bigfoot.id, bigfoot.model.glb!.anim.idle)).toBe('idle')
    expect(poseFor(bigfoot.id, bigfoot.model.glb!.anim.walk)).toBe('walk')
    expect(poseFor(bigfoot.id, bigfoot.model.glb!.anim.startle)).toBe('startled')
    expect(poseFor(bigfoot.id, 'LookAround')).toBe('idle')
    const world = createWorld()
    const rec = newRecord('0xcaught', NOW)
    expect(applyIntent(rec, { type: 'sketch', spawnId: spawn(world), stars: 2, pose: 'walk' }, world, NOW, HERE).ok).toBe(true)
    expect(printsOf(rec, bigfoot.id)).toEqual([{ pose: 'walk', stars: 2 }])
  })

  it('picks a pose itself when none is said, a new one while any is left', () => {
    const world = createWorld()
    const rec = newRecord('0xprints', NOW)
    for (let i = 0; i < researchConfig.slots.sketches; i++) {
      const id = spawn(world)
      const shown = nextPose(rec, bigfoot.id, id)
      expect(take(rec, world, id, 2).ok).toBe(true)
      expect(printsOf(rec, bigfoot.id)).toHaveLength(i + 1)
      expect(printsOf(rec, bigfoot.id)[i]).toEqual({ pose: shown, stars: 2 })
    }
  })

  it('shows one print for a page photographed before poses existed, and keeps it', () => {
    const world = createWorld()
    const rec = newRecord('0xold', NOW)
    rec.research = { [bigfoot.id]: { sketches: 1, photoStars: 3 } }
    const first = posesOf(bigfoot.id)[0].id
    expect(printsOf(rec, bigfoot.id)).toEqual([{ pose: first, stars: 3 }])
    expect(take(rec, world, spawn(world), 1).ok).toBe(true)
    expect(printsOf(rec, bigfoot.id).map((p) => p.pose)).toContain(first)
    expect(printsOf(rec, bigfoot.id)).toHaveLength(2)
  })

  it('keeps the best stars when a pose comes round again', () => {
    expect(withPrint([{ pose: 'wave', stars: 3 }, { pose: 'sit', stars: 1 }], 'wave', 1)).toEqual([{ pose: 'sit', stars: 1 }, { pose: 'wave', stars: 3 }])
  })
})
