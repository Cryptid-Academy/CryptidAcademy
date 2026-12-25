// A scripted first session (KJ, 25 Nov: "could you playtest?"): a bot plays the guided onboarding through the real server rules, as a
// new scholar would, and must never be left without a current goal or stuck. It cannot judge feel; it catches progression blockers.
import { describe, expect, it } from '@jest/globals'
import pathsJson from '../shared/data/paths.json'
import creaturesJson from '../shared/data/creatures.json'
import itemsJson from '../shared/data/items.json'
import { currentGoal } from '../shared/goals'
import { upgrades } from '../shared/upgrades'
import { CreatureDef, ItemDef, PathDef, Rarity } from '../shared/types'
import { applyIntent, createWorld, newRecord, PlayerPos } from '../src/server/state/rules'
import { researchConfig } from '../shared/research'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const items = itemsJson as unknown as ItemDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 25, 12)
const bigfoot = creatures[0]
const sanctuaryPrice = upgrades.find((u) => u.kind === 'sanctuary')!.price
const baitOf = (c: string) => items.find((i) => i.kind === 'bait' && i.creature === c && (i.rarity ?? 'normal') === 'normal')!.id

describe('scripted first session', () => {
  it('walks a new scholar to their first friend at home without a dead end', () => {
    researchConfig.readsAt = 0
    const world = createWorld()
    world.pens.set('0xbot', 0) // the server gives each player a pen
    const rec = newRecord('0xbot', NOW)
    let t = NOW
    let made = 0
    const seen: string[] = []
    const mk = () => {
      const id = `s${++made}`
      const s = { id, creature: bigfoot.id, rarity: 'normal' as Rarity, weightKg: 100, position: { x: HERE!.x, y: 0, z: HERE!.z }, pathId: path.id, spawnedAt: t, expiresAt: t + 600_000, takenBy: null, tamedAt: null }
      world.spawns.set(id, s)
      world.sightedBy.set(id, new Set())
      return s
    }
    const run = (i: Parameters<typeof applyIntent>[1], at: PlayerPos = HERE) => {
      t += 1000
      const r = applyIntent(rec, i, world, t, at)
      expect({ intent: i.type, ok: r.ok, why: r.ok ? [] : r.notices }).toEqual({ intent: i.type, ok: true, why: [] })
      return r
    }
    const befriend = () => {
      const s = mk()
      run({ type: 'sight', spawnId: s.id })
      rec.inventory.bait[baitOf(bigfoot.id)] = 1
      run({ type: 'offerBait', spawnId: s.id, baitId: baitOf(bigfoot.id), quality: 'perfect' })
      return s
    }
    const first = mk()
    let friend = first.id
    let earnedAtBuild = 0 // the Guineas a scholar has when told to build, with no spare earning at all
    for (let guard = 0; guard < 40; guard++) {
      const g = currentGoal(rec)
      if (!g || rec.goals?.done.includes('g05c_settle')) break
      seen.push(g.id)
      if (g.verb === 'sample') {
        world.pickups.set('p1', { id: 'p1', sampleId: bigfoot.sampleIds[0], position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: t + 600_000, collectedBy: new Set() })
        run({ type: 'collectSample', pickupId: 'p1', sampleId: bigfoot.sampleIds[0] })
      } else if (g.verb === 'identify') run({ type: 'identify', sampleId: bigfoot.sampleIds[0], creature: bigfoot.id })
      else if (g.verb === 'sketch') run({ type: 'sketch', spawnId: g.pose ? mk().id : first.id, ...(g.pose ? { pose: g.pose, stars: 1 } : {}) } as never)
      else if (g.verb === 'forage') {
        world.forage.set('f1', { id: 'f1', sampleId: baitOf(bigfoot.id), position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: t + 600_000, collectedBy: new Set() })
        run({ type: 'collectForage', pickupId: 'f1', itemId: baitOf(bigfoot.id) })
      }
      else if (g.verb === 'bait') {
        rec.inventory.bait[baitOf(bigfoot.id)] = 1 // (foraged: the forage spec covers the pickup)
        run({ type: 'saveSettings', settings: {} } as never) // any accepted intent lets the record settle
      } else if (g.verb === 'tame') run({ type: 'offerBait', spawnId: first.id, baitId: baitOf(bigfoot.id), quality: 'perfect' })
      else if (g.verb === 'companion') {
        run({ type: 'forage', spawnId: friend, x: HERE!.x, z: HERE!.z }) // its moment: the friend is still there after presenting
      } else if (g.verb === 'present') run({ type: 'present', spawnId: friend })
      else if (g.verb === 'sight') run({ type: 'sight', spawnId: mk().id })
      else if (g.verb === 'build') {
        earnedAtBuild = rec.guineas
        run({ type: 'buyUpgrade', upgradeId: 'sanctuary' })
      } else if (g.verb === 'settle') {
        friend = befriend().id
        run({ type: 'settle', spawnId: friend }, null)
      } else throw new Error(`the bot has no move for goal ${g.id} (${g.verb})`)
    }
    expect(seen.slice(0, 3)).toEqual(['g01_sample', 'g02_file', 'g03a_sketch'])
    expect(rec.goals!.done).toEqual(expect.arrayContaining(['g05p_present', 'g06s_second', 'g06t_pose', 'g06u_food', 'g06_three', 'g06c_build', 'g05c_settle']))
    expect(currentGoal(rec)).toBeDefined() // never left with nothing to do
    expect(earnedAtBuild).toBeGreaterThanOrEqual(sanctuaryPrice) // no saving-up wall: the guided path alone pays for the first home
  })
})
