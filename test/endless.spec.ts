import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import goalsJson from '../shared/data/goals.json'
import endlessJson from '../shared/data/endless.json'
import { albumKey, looksOf } from '../shared/album'
import { endlessGoal, goalPhoto } from '../shared/endless'
import { currentGoal, goalCounts, inOnboarding } from '../shared/goals'
import { posesOf } from '../shared/photos'
import { isoWeekKey } from '../shared/quests'
import { CreatureDef, GoalDef, PlayerRecord, Resident } from '../shared/types'
import { applyIntent, createWorld, newRecord, settleGoals } from '../src/server/state/rules'

const NOW = Date.now()
const goals = goalsJson as unknown as GoalDef[]
const creatures = creaturesJson as unknown as CreatureDef[]
const resident = { id: 'r1', creature: 'bigfoot', rarity: 'gilded', weightKg: 200 } as unknown as Resident

function veteran(): PlayerRecord {
  const rec = newRecord('0xaaa', NOW)
  for (const id of ['bigfoot', 'mothman']) rec.creatures[id] = { state: 'tamed', sightings: 30, bestWeightKg: 100, unlocked: true }
  rec.goals = { done: goals.map((g) => g.id), progress: null }
  rec.residents = [resident]
  return rec
}

// What the player does to fill the gap a goal names.
function fill(rec: PlayerRecord, g: GoalDef) {
  if (g.pose) {
    const page = rec.research?.[g.creature] ?? { sketches: 2 }
    rec.research = { ...(rec.research ?? {}), [g.creature]: { ...page, prints: [...(page.prints ?? []), { pose: g.pose, stars: 1 }] } }
  } else if (g.look) rec.album = { ...(rec.album ?? {}), [albumKey(g.creature, g.look)]: 1 }
  else if (g.rarity) rec.creatures[g.creature].raritiesTamed = [...(rec.creatures[g.creature].raritiesTamed ?? []), g.rarity]
  else rec.goals = { ...rec.goals!, progress: { id: g.id, count: g.count } }
}

describe('endless goals', () => {
  it('names only poses each model can play', () => {
    for (const c of creatures.filter((x) => x.model.glb)) {
      for (const p of posesOf(c.id).filter((x) => endlessJson.poses.some((e) => e.pose === x.id))) {
        expect(Object.values(c.model.glb!.anim)).toContain(p.clip)
      }
    }
  })

  it('every goal can be finished, one after another, down to the weekly study', () => {
    const rec = veteran()
    const seen: string[] = []
    for (let i = 0; i < 60; i++) {
      const g = currentGoal(rec)
      if (!g) break
      expect(seen).not.toContain(g.id)
      expect(inOnboarding(g)).toBe(false)
      expect(g.text).not.toMatch(/[{}]/)
      seen.push(g.id)
      expect(settleGoals(rec)).toBe(0) // a gap is never already filled
      fill(rec, g)
      if (g.id.startsWith('e:study:')) rec.goals!.done.push(g.id)
      else expect(settleGoals(rec)).toBeGreaterThan(0)
      expect(rec.goals!.done).toContain(g.id)
    }
    expect(seen.slice(0, 3).map((id) => id.split(':')[1])).toEqual(['pose', 'look', 'rare']) // the kinds take turns
    expect(seen[seen.length - 1]).toBe(`e:study:${isoWeekKey(NOW)}`)
    expect(currentGoal(rec)).toBeUndefined()
    expect(endlessGoal(rec, NOW + 7 * 86_400_000)?.id.startsWith('e:study:')).toBe(true) // a new one next week
    expect(looksOf(resident)).toContain('gilded')
  })

  it('asks nothing about creatures the player has not met', () => {
    const rec = veteran()
    rec.creatures.mothman = { state: 'unseen', sightings: 0, bestWeightKg: null, unlocked: true }
    for (let i = 0; i < 40; i++) {
      const g = currentGoal(rec)
      if (!g || g.id.startsWith('e:study:')) break
      expect(g.creature).not.toBe('mothman')
      fill(rec, g)
      settleGoals(rec)
    }
  })

  it('keeps the noted goal while it can be done, and drops a look whose resident has gone', () => {
    const rec = veteran()
    rec.goals!.pinned = 'e:look:bigfoot:gilded'
    expect(currentGoal(rec)?.id).toBe('e:look:bigfoot:gilded')
    rec.residents = []
    expect(currentGoal(rec)?.id).not.toBe('e:look:bigfoot:gilded')
  })

  it('finishes a look goal with the polaroid, and pays', () => {
    const rec = veteran()
    rec.goals!.pinned = 'e:look:bigfoot:gilded'
    const before = rec.guineas
    expect(applyIntent(rec, { type: 'snap', residentId: 'r1', stars: 2 } as never, createWorld(), NOW, { x: 0, z: 0 }).ok).toBe(true)
    expect(rec.goals!.done).toContain('e:look:bigfoot:gilded')
    expect(rec.guineas).toBe(before + endlessJson.reward.look)
  })

  it('lets the asked-for pose be photographed with the page full, and tried again after a miss', () => {
    const rec = veteran()
    rec.goals!.pinned = 'e:pose:bigfoot:wave'
    rec.research = { bigfoot: { sketches: 2 } }
    const world = createWorld()
    world.spawns.set('s1', { id: 's1', creature: 'bigfoot', rarity: 'normal', weightKg: 200, spawnedAt: NOW, expiresAt: NOW + 60_000, takenBy: null, tamedAt: null, pathId: 'x', offsetS: 0, den: undefined } as never)
    const here = null as never // a phone: the server has no position
    const miss = applyIntent(rec, { type: 'sketch', spawnId: 's1', pose: 'idle' }, world, NOW, here)
    expect(miss.ok).toBe(true)
    expect(rec.goals!.done).not.toContain('e:pose:bigfoot:wave')
    expect(applyIntent(rec, { type: 'sketch', spawnId: 's1', pose: 'wave' }, world, NOW, here).ok).toBe(true)
    expect(rec.goals!.done).toContain('e:pose:bigfoot:wave')
    expect(rec.research.bigfoot.sketches).toBe(2) // the page does not overfill
  })

  it('a pose is judged by the print, not by any photograph', () => {
    const rec = veteran()
    const g = currentGoal(rec)!
    expect(g.pose).toBeDefined()
    expect(goalCounts(g, { verb: 'sketch', creature: g.creature, count: 1, weightKg: null, rarity: 'normal' })).toBe(false)
    expect(goalPhoto(g, g.creature)).toBe(true)
  })
})
