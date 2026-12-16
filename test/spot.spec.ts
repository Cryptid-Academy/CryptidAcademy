// "Find a gilded creature" (KJ, 25 Nov): a gilded creature in view completes the goal without being logged (logging needs the tier's page half
// full), pays no sighting, and a normal creature or one far away does nothing.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import goalsJson from '../shared/data/goals.json'
import pathsJson from '../shared/data/paths.json'
import { CreatureDef, GoalDef, PathDef, Rarity, Spawn } from '../shared/types'
import { applyIntent, createWorld, newRecord, PlayerPos } from '../src/server/state/rules'

const goals = goalsJson as unknown as GoalDef[]
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const path = (pathsJson as unknown as PathDef[])[0]
const HERE = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 24, 12)
const g10 = goals.findIndex((g) => g.id === 'g10_gilded')

function setup(rarity: Rarity) {
  const world = createWorld()
  const rec = newRecord('0xspot', NOW)
  rec.goals = { done: goals.slice(0, g10).map((g) => g.id), progress: null }
  rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'identified', sightings: 3 }
  const s = { id: 'sp1', creature: creatures.find((c) => c.id === 'bigfoot')!.id, rarity, weightKg: 100, position: { x: HERE.x, y: 0, z: HERE.z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null } as Spawn
  world.spawns.set(s.id, s)
  world.sightedBy.set(s.id, new Set())
  return { world, rec, s }
}
const spot = (rec: ReturnType<typeof setup>['rec'], world: ReturnType<typeof setup>['world'], id: string, at: PlayerPos = HERE) => applyIntent(rec, { type: 'spot', spawnId: id }, world, NOW, at)

describe('spotting a rare creature', () => {
  it('completes "Find a gilded creature" without logging it', () => {
    const { world, rec, s } = setup('gilded')
    const guineas = rec.guineas
    expect(spot(rec, world, s.id).ok).toBe(true)
    expect(rec.goals?.done).toContain('g10_gilded')
    expect(rec.creatures.bigfoot.sightings).toBe(3) // no sighting tally, no log
    expect(rec.creatures.bigfoot.raritiesSeen).toContain('gilded')
    expect(rec.guineas).toBe(guineas + goals[g10].reward.guineas) // the goal's reward only
  })
  it('a normal creature does nothing', () => {
    const { world, rec, s } = setup('normal')
    expect(spot(rec, world, s.id).ok).toBe(false)
    expect(rec.goals?.done).not.toContain('g10_gilded')
  })
  it('one far away does nothing', () => {
    const { world, rec, s } = setup('gilded')
    expect(spot(rec, world, s.id, { x: HERE.x + 200, z: HERE.z }).ok).toBe(false)
    expect(rec.goals?.done).not.toContain('g10_gilded')
  })
})
