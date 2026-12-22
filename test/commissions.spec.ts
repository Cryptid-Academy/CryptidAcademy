// Commissions: always a full board of distinct ones, progress from play, claim pays and draws a replacement in place.
import { describe, expect, it } from '@jest/globals'
import economyJson from '../shared/data/economy.json'
import pathsJson from '../shared/data/paths.json'
import commissionsJson from '../shared/data/commissions.json'
import { commissionById, photoWanted, plantsWanted, refillCommissions } from '../shared/commissions'
import { forageConfig } from '../shared/forage'
import { goalDefs } from '../shared/goals'
import { CommissionDef, EconomyConfig, PathDef, PlayerRecord } from '../shared/types'
import { applyIntent, createWorld, newRecord, normaliseRecord, PlayerPos, World } from '../src/server/state/rules'

const economy = economyJson as unknown as EconomyConfig
const pool = commissionsJson as unknown as CommissionDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 12, 12)

const ids = (rec: PlayerRecord) => rec.commissions!.open.map((o) => o.id)

// Finish the open commission at slot i by setting its count, as the server would after enough play.
function finish(rec: PlayerRecord, i: number) {
  const o = rec.commissions!.open[i]
  o.count = commissionById(o.id)!.count
  o.completedAt = NOW
}

describe('commissions', () => {
  it('gives every player a full board of distinct, unlocked commissions', () => {
    for (const a of ['0xaaa', '0xbbb', '0xccc']) {
      const rec = newRecord(a, NOW)
      expect(rec.commissions!.open).toHaveLength(economy.commissionSlots)
      expect(new Set(ids(rec)).size).toBe(economy.commissionSlots)
      for (const id of ids(rec)) expect(commissionById(id)!.requires).toBeNull() // Mothman starts locked
    }
  })

  it('fills the board for records saved before commissions existed', () => {
    const rec = newRecord('0xaaa', NOW)
    delete rec.commissions
    normaliseRecord(rec, NOW)
    expect(rec.commissions!.open).toHaveLength(economy.commissionSlots)
  })

  it('counts play toward an open commission and marks it done', () => {
    const world: World = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const sampleJob = pool.find((c) => c.verb === 'sample' && c.creature === 'any' && c.rarity === null)!
    rec.commissions!.open[0] = { id: sampleJob.id, count: 0, completedAt: null }
    const sample = 'sample_bigfoot_footprint'
    for (let k = 0; k < sampleJob.count; k++) {
      world.pickups.set(`p${k}`, { id: `p${k}`, sampleId: sample, position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
      rec.inventory = { bait: {}, samples: {} } // keep the satchel from filling
      applyIntent(rec, { type: 'collectSample', pickupId: `p${k}`, sampleId: sample }, world, NOW, HERE)
    }
    expect(rec.commissions!.open[0].completedAt).toBe(NOW)
  })

  it('only counts the right tier: a normal sample does not finish a gilded-sample commission', () => {
    const world: World = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const gilded = pool.find((c) => c.rarity === 'gilded' && c.verb === 'sample')!
    rec.commissions!.open[0] = { id: gilded.id, count: 0, completedAt: null }
    world.pickups.set('n', { id: 'n', sampleId: 'sample_bigfoot_footprint', position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
    world.pickups.set('g', { id: 'g', sampleId: 'sample_bigfoot_footprint_gilded', position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
    applyIntent(rec, { type: 'collectSample', pickupId: 'n', sampleId: 'sample_bigfoot_footprint' }, world, NOW, HERE)
    expect(rec.commissions!.open[0].count).toBe(0)
    applyIntent(rec, { type: 'collectSample', pickupId: 'g', sampleId: 'sample_bigfoot_footprint_gilded' }, world, NOW, HERE)
    expect(rec.commissions!.open[0].completedAt).toBe(NOW)
  })

  it('counts only the plant a commission names', () => {
    const world: World = createWorld()
    const rec = newRecord('0xaaa', NOW)
    rec.commissions!.open = ['c_thistle_2', 'c_clover_3'].map((id) => ({ id, count: 0, completedAt: null }))
    const pick = (id: string, item: string) => {
      world.forage.set(id, { id, sampleId: item, position: { x: HERE!.x, y: 0, z: HERE!.z }, expiresAt: NOW + 60_000, collectedBy: new Set() })
      return applyIntent(rec, { type: 'collectForage', pickupId: id, itemId: item }, world, NOW, HERE)
    }
    const counts = () => rec.commissions!.open.map((o) => o.count)
    expect(pick('a', 'forage_thistle').ok).toBe(true)
    expect(counts()).toEqual([1, 0])
    expect(pick('b', 'forage_clover').ok).toBe(true)
    expect(counts()).toEqual([1, 1])
    expect(pick('b', 'forage_clover').ok).toBe(true) // the same id laid out afresh is a new patch
    expect(pick('c', 'forage_clover').ok).toBe(true)
    expect(rec.commissions!.open.map((o) => o.completedAt)).toEqual([null, NOW])
  })

  it('names the plants still wanted, once commissions are open and onboarding is over', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.commissions!.open = [{ id: 'c_clover_3', count: 0, completedAt: null }, { id: 'c_marsh_3', count: 3, completedAt: NOW }]
    expect(plantsWanted(rec)).toEqual([])
    rec.visitDays.push('2026-11-13')
    expect(plantsWanted(rec)).toEqual([]) // still guided
    rec.goals = { done: goalDefs.map((g) => g.id), progress: null }
    expect(plantsWanted(rec)).toEqual(['forage_clover'])
  })

  it('asks for every plant that has no other use, and only those (KJ, 22 Dec)', () => {
    const unused = forageConfig.kinds.map((k) => k.item).filter((i) => i.startsWith('forage_')).sort()
    expect([...new Set(pool.filter((c) => c.verb === 'forage').map((c) => c.item))].sort()).toEqual(unused)
    for (let k = 0; k < 150; k++) {
      const rec = newRecord('0xaaa', NOW)
      rec.commissions = { open: [], drawn: k * 3 }
      refillCommissions(rec)
      const plants = ids(rec).map((id) => commissionById(id)!.item).filter((i) => i)
      expect(new Set(plants).size).toBe(plants.length)
    }
  })

  it('asks for meals only of a scholar with a resident', () => {
    const drawn = (rec: PlayerRecord) => {
      const seen = new Set<string>()
      for (let k = 0; k < 150; k++) {
        rec.commissions = { open: [], drawn: k * 3 }
        refillCommissions(rec)
        ids(rec).forEach((id) => seen.add(id))
      }
      return seen.has('c_feed_3')
    }
    const rec = newRecord('0xaaa', NOW)
    expect(drawn(rec)).toBe(false)
    rec.residents = [{ id: 'r1', spawnId: 'r1', creature: 'bigfoot', rarity: 'normal', weightKg: 40, keptAt: NOW }]
    expect(drawn(rec)).toBe(true)
  })

  it('counts a meal, and lets a photograph be taken with the page full while a commission wants it', () => {
    const world: World = createWorld()
    const rec = newRecord('0xaaa', NOW)
    rec.visitDays.push('2026-11-13')
    rec.goals = { done: goalDefs.map((g) => g.id), progress: null }
    rec.residents = [{ id: 'r1', spawnId: 'r1', creature: 'bigfoot', rarity: 'normal', weightKg: 40, keptAt: NOW }]
    rec.inventory.bait.bait_bigfoot = 1
    rec.commissions!.open = [{ id: 'c_feed_3', count: 0, completedAt: null }]
    expect(applyIntent(rec, { type: 'feed', residentId: 'r1', itemId: 'bait_bigfoot' }, world, NOW, null).ok).toBe(true)
    expect(rec.commissions!.open[0].count).toBe(1)

    rec.goals.done.push('e:pose:bigfoot:wave')
    rec.research = { bigfoot: { sketches: 9 } }
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'unseen', sightings: 0 } // no long-term goal asks for a photograph
    const spawn = (id: string) => world.spawns.set(id, { id, creature: 'bigfoot', rarity: 'normal', weightKg: 200, spawnedAt: NOW, expiresAt: NOW + 60_000, takenBy: null, tamedAt: null, pathId: 'x', offsetS: 0 } as never)
    const shoot = (id: string) => applyIntent(rec, { type: 'sketch', spawnId: id, pose: 'idle' }, world, NOW, null).ok
    spawn('s1')
    expect(photoWanted(rec, 'bigfoot')).toBe(false)
    expect(shoot('s1')).toBe(false)
    rec.commissions!.open = [{ id: 'c_photo_3', count: 0, completedAt: null }]
    expect(shoot('s1')).toBe(true)
    expect(shoot('s1')).toBe(false) // one photograph a creature
    expect(rec.commissions!.open[0].count).toBe(1)
    expect(rec.research.bigfoot.sketches).toBe(9)
  })

  it('refuses to claim an unfinished commission', () => {
    const rec = newRecord('0xaaa', NOW)
    const before = rec.guineas
    const r = applyIntent(rec, { type: 'claimCommission', commissionId: ids(rec)[1] }, createWorld(), NOW, HERE)
    expect(r.ok).toBe(false)
    expect(rec.guineas).toBe(before)
  })

  it('pays on claim and draws a different one into the same slot', () => {
    const rec = newRecord('0xaaa', NOW)
    finish(rec, 1)
    const [first, claimed, third] = ids(rec)
    const before = rec.guineas
    const r = applyIntent(rec, { type: 'claimCommission', commissionId: claimed }, createWorld(), NOW, HERE)
    expect(r.ok).toBe(true)
    expect(rec.guineas).toBe(before + commissionById(claimed)!.reward.guineas)
    const after = ids(rec)
    expect(after).toHaveLength(economy.commissionSlots)
    expect([after[0], after[2]]).toEqual([first, third])
    expect(after[1]).not.toBe(claimed)
    expect(new Set(after).size).toBe(after.length)
    expect(r.notices.join(' ')).toContain('New commission:')
    // A second claim of the same commission pays nothing.
    expect(applyIntent(rec, { type: 'claimCommission', commissionId: claimed }, createWorld(), NOW, HERE).ok).toBe(false)
  })

  it('draws Mothman commissions only once Mothman is unlocked', () => {
    const rec = newRecord('0xaaa', NOW)
    for (let k = 0; k < 40; k++) {
      finish(rec, 0)
      applyIntent(rec, { type: 'claimCommission', commissionId: ids(rec)[0] }, createWorld(), NOW, HERE)
      for (const id of ids(rec)) expect(commissionById(id)!.requires).toBeNull()
    }
    rec.creatures.mothman.unlocked = true
    const seen = new Set<string>()
    for (let k = 0; k < 60; k++) {
      finish(rec, 0)
      applyIntent(rec, { type: 'claimCommission', commissionId: ids(rec)[0] }, createWorld(), NOW, HERE)
      ids(rec).forEach((id) => seen.add(id))
    }
    expect([...seen].some((id) => commissionById(id)!.requires?.creature === 'mothman')).toBe(true)
  })

  it('always keeps one shared (together) commission on the board', () => {
    const rec = newRecord('0xaaa', NOW)
    for (let k = 0; k < 20; k++) {
      expect(rec.commissions!.open.some((o) => commissionById(o.id)!.together)).toBe(true)
      finish(rec, k % economy.commissionSlots)
      applyIntent(rec, { type: 'claimCommission', commissionId: ids(rec)[k % economy.commissionSlots] }, createWorld(), NOW, HERE)
    }
  })
})
