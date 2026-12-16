// Commissions: always a full board of distinct ones, progress from play, claim pays and draws a replacement in place.
import { describe, expect, it } from '@jest/globals'
import economyJson from '../shared/data/economy.json'
import pathsJson from '../shared/data/paths.json'
import commissionsJson from '../shared/data/commissions.json'
import { commissionById } from '../shared/commissions'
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
