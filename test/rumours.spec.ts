// Rumours: KJ's top-10 creatures that are not on the grounds yet. They never spawn; their samples turn up once a
// player is past onboarding and are filed on the Rumours shelf into a dossier. Numbers come from shared/data.
import { describe, expect, it } from '@jest/globals'
import economyJson from '../shared/data/economy.json'
import goalsJson from '../shared/data/goals.json'
import itemsJson from '../shared/data/items.json'
import { catalogue, filedFor, isRumourSample, rumoured, rumoursOpen } from '../shared/rumours'
import { EconomyConfig, ItemDef, PlayerRecord } from '../shared/types'
import { applyIntent, createWorld, newRecord, World } from '../src/server/state/rules'
import { createSpawn, newWorldRecord, rollPickup } from '../src/server/spawns/spawns'

const economy = economyJson as unknown as EconomyConfig
const items = itemsJson as unknown as ItemDef[]
const goals = (goalsJson as { id: string }[]).map((g) => g.id)
const NOW = Date.UTC(2026, 10, 12, 12)
const rumour = rumoured[0]
const sample = items.find((i) => i.id === rumour.sampleIds[0])!

function scholar(goalsDone: number): PlayerRecord {
  const rec = newRecord('0xaaa', NOW)
  rec.goals = { done: goals.slice(0, goalsDone), progress: null }
  return rec
}
// On the lawn: (0, 0) is in the Deep woods, which a new player has not opened (16 Nov).
function pickup(world: World, sampleId: string): string {
  const id = `k${world.pickups.size + 1}`
  world.pickups.set(id, { id, sampleId, position: { x: 96, y: 0, z: 100 }, expiresAt: NOW + 60_000, collectedBy: new Set() })
  return id
}
const collect = (rec: PlayerRecord, world: World, sampleId: string) =>
  applyIntent(rec, { type: 'collectSample', pickupId: pickup(world, sampleId), sampleId }, world, NOW, null)
const file = (rec: PlayerRecord, creature: string) => applyIntent(rec, { type: 'identify', sampleId: sample.id, creature }, createWorld(), NOW, null)

describe('rumour data', () => {
  it('every rumour has a card and its own samples, and never spawns or gets a podium', () => {
    expect(rumoured.length).toBeGreaterThan(0)
    for (const c of rumoured) {
      expect(c.rumour?.region).toBeTruthy()
      expect(c.rumour?.hint).toBeTruthy()
      expect(c.sampleIds.length).toBeGreaterThan(0)
      for (const s of c.sampleIds) expect(items.find((i) => i.id === s)).toMatchObject({ kind: 'sample', creature: c.id })
    }
    const podiums = newWorldRecord().podiums
    for (const c of rumoured) expect(c.id in podiums).toBe(false)
    let seed = 1
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 300; i++) expect(catalogue.map((c) => c.id)).toContain(createSpawn(`s${i}`, NOW, [], rand)!.creature)
  })

  // The ladder (16 Nov): rumour samples are no longer rolled; only studied creatures' samples are.
  it('never rolls a rumour sample, and only rolls the creatures studied here', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const sampleOf = (id: string) => items.find((i) => i.id === id)?.creature
    for (let i = 0; i < 200; i++) expect(isRumourSample(rollPickup(`k${i}`, NOW, [], rand).sampleId)).toBe(false)
    const only = catalogue[0].id
    for (let i = 0; i < 100; i++) expect(sampleOf(rollPickup(`s${i}`, NOW, [], rand, [only]).sampleId)).toBe(only)
  })
})

describe('rumour samples', () => {
  it('cannot be collected until onboarding is done', () => {
    const early = scholar(economy.rumours.afterGoals - 1)
    expect(rumoursOpen(early)).toBe(false)
    expect(collect(early, createWorld(), sample.id).ok).toBe(false)
    const ready = scholar(economy.rumours.afterGoals)
    expect(collect(ready, createWorld(), sample.id).ok).toBe(true)
    expect(ready.inventory.samples[sample.id]).toBe(1)
  })

  it('files only on its own rumour card, and fills a dossier that pays once', () => {
    const rec = scholar(goals.length) // goal rewards out of the way
    const other = rumoured.find((c) => c.id !== rumour.id)!
    const guineas = () => rec.guineas
    rec.inventory.samples[sample.id] = economy.rumours.dossierSize + 1
    expect(file(rec, other.id).ok).toBe(false) // wrong card: nothing changes
    expect(file(rec, catalogue[0].id).ok).toBe(false) // a catalogued creature is not it either
    expect(filedFor(rec, rumour.id)).toBe(0)

    let before = guineas()
    expect(file(rec, rumour.id).ok).toBe(true)
    expect(guineas() - before).toBe((sample.sellPrice ?? 0) + economy.rewards.identify) // first of its kind
    for (let i = 2; i < economy.rumours.dossierSize; i++) file(rec, rumour.id)
    before = guineas()
    const done = file(rec, rumour.id)
    expect(done.notices[0]).toMatch(/File complete/)
    expect(guineas() - before).toBe((sample.sellPrice ?? 0) + economy.rumours.dossierReward)
    before = guineas()
    file(rec, rumour.id) // past the dossier: just the grant
    expect(guineas() - before).toBe(sample.sellPrice ?? 0)
    expect(filedFor(rec, rumour.id)).toBe(economy.rumours.dossierSize + 1)
    expect(rec.creatures[rumour.id]).toBeUndefined() // no taming state, no unlock
  })
})
