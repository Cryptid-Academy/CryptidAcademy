// The Sanctuary (13 Nov): befriended creatures become residents. A refuge, not an income (30 Nov): they earn nothing
// and gain new looks instead. Numbers from shared/data/sanctuary.json.
import { describe, expect, it } from '@jest/globals'
import { addResident, capacityOf, fullLine, releaseResident, sanctuary } from '../shared/sanctuary'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'
import { Spawn } from '../shared/types'
import { goalDefs, ONBOARDING_LAST, residentToShow } from '../shared/goals'
import { forSale } from '../shared/upgrades'
import { normaliseRecord as normaliseAgain } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 13, 12)
let n = 0
const creature = (rarity: Spawn['rarity'] = 'normal'): Spawn => ({ id: `s${++n}`, creature: 'bigfoot', rarity, weightKg: 150, position: { x: 0, y: 0, z: 0 }, pathId: 'p', spawnedAt: NOW, expiresAt: NOW, takenBy: '0xaaa', tamedAt: NOW })

describe('the Sanctuary', () => {
  it('takes in befriended creatures up to its capacity', () => {
    const rec = newRecord('0xaaa', NOW)
    for (let i = 0; i < capacityOf(rec); i++) expect(addResident(rec, creature(), NOW)).not.toBeNull()
    expect(addResident(rec, creature(), NOW)).toBeNull()
    expect(rec.residents?.length).toBe(sanctuary.capacity)
  })

  it('a Farewell releases the creature it was, and only that one', () => {
    const rec = newRecord('0xaaa', NOW)
    const a = creature()
    const b = creature()
    addResident(rec, a, NOW)
    addResident(rec, b, NOW)
    expect(releaseResident(rec, a)).toBe(true)
    expect(rec.residents?.map((r) => r.spawnId)).toEqual([b.id])
    expect(releaseResident(rec, a)).toBe(false)
  })
})

describe('the Sanctuary, phase 2', () => {
  const { applyIntent, createWorld } = require('../src/server/state/rules') as typeof import('../src/server/state/rules')
  const { mutateResidents } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')
  const { site } = require('../shared/layout') as typeof import('../shared/layout')
  const pen = { x: site.sanctuaries![0].x, z: site.sanctuaries![0].z }
  const otherPen = { x: site.sanctuaries![1].x, z: site.sanctuaries![1].z }
  const far = { x: pen.x - 40, z: pen.z }
  function befriended() {
    const world = createWorld()
    world.pens.set('0xaaa', 0) // the server gave this player the first pen
    const rec = newRecord('0xaaa', NOW)
    rec.upgrades = ['sanctuary'] // built at the counter (13 Nov: an upgrade)
    const s = creature()
    world.spawns.set(s.id, s)
    world.sightedBy.set(s.id, new Set())
    return { world, rec, s }
  }

  it('takes in a Grand Hunt beast like any other friend', () => {
    const { world, rec, s } = befriended()
    Object.assign(s, { rarity: 'gilded', weightKg: 900, grand: { need: 3, have: 1, paid: false } })
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW, pen).ok).toBe(true)
    expect(rec.residents?.map((r) => r.spawnId)).toEqual([s.id])
  })

  it('keeping is a choice: led into the pen it moves in; anywhere else it does not', () => {
    const { world, rec, s } = befriended()
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, far).ok).toBe(false)
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, otherPen).ok).toBe(false) // someone else's pen
    expect(rec.residents ?? []).toEqual([])
    const r = applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 2000, pen)
    expect(r.ok).toBe(true)
    expect(rec.residents?.map((x) => x.spawnId)).toEqual([s.id])
    expect(s.fromResident).toBe(rec.residents![0].id)
  })

  it('a resident comes out for a walk as a companion (one at a time), goes back in when led home, and a Farewell releases it', () => {
    const { world, rec, s } = befriended()
    applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, pen)
    world.spawns.delete(s.id) // its first walk is over
    const id = rec.residents![0].id
    expect(applyIntent(rec, { type: 'walkResident', residentId: id }, world, NOW + 5000, null).ok).toBe(true)
    const walk = [...world.spawns.values()].find((x) => x.fromResident === id)!
    expect(walk.takenBy).toBe(rec.address)
    expect(applyIntent(rec, { type: 'walkResident', residentId: id }, world, NOW + 6000, null).ok).toBe(false) // one at a time
    expect(applyIntent(rec, { type: 'settle', spawnId: walk.id }, world, NOW + 7000, pen).ok).toBe(true)
    expect(rec.residents?.length).toBe(1) // home again, not a second resident
    world.spawns.delete(walk.id)
    applyIntent(rec, { type: 'walkResident', residentId: id }, world, NOW + 8000, null)
    const again = [...world.spawns.values()].find((x) => x.fromResident === id)!
    expect(applyIntent(rec, { type: 'farewell', spawnId: again.id }, world, NOW + 9000, null).ok).toBe(true)
    expect(rec.residents ?? []).toEqual([])
  })

  it('a full Sanctuary turns a newcomer away', () => {
    const { world, rec, s } = befriended()
    for (let i = 0; i < sanctuary.capacity; i++) addResident(rec, creature(), NOW)
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, pen).notices[0]).toMatch(/full/)
  })

  it('mutations: a daily chance (days away roll too, capped), once each', () => {
    const rec = newRecord('0xaaa', NOW)
    addResident(rec, creature(), NOW)
    expect(mutateResidents(rec, NOW + 3600_000, () => 0)).toEqual([]) // same day: no roll
    const tomorrow = NOW + 86_400_000
    const got = mutateResidents(rec, tomorrow, () => 0) // the chance always hits
    expect(got.length).toBe(1)
    expect(rec.residents![0].mutation).toBeDefined()
    expect(mutateResidents(rec, tomorrow + 86_400_000, () => 0)).toEqual([]) // one mutation each
    const other = newRecord('0xbbb', NOW)
    other.firstLook = true // past the promised first look
    addResident(other, creature(), NOW)
    let rolls = 0
    mutateResidents(other, NOW + 30 * 86_400_000, () => (rolls++, 0.99)) // a month away: never hits
    expect(rolls).toBe(sanctuary.catchUpDays)
  })

  it('promises one new look on the first return, then leaves it to chance', () => {
    const rec = newRecord('0xaaa', NOW)
    addResident(rec, creature(), NOW)
    expect(mutateResidents(rec, NOW + 3600_000, () => 0.99)).toEqual([]) // the same day is not a return
    expect(mutateResidents(rec, NOW + 86_400_000, () => 0.99)).toHaveLength(1)
    expect(rec.residents![0].mutation).toBeDefined()
    addResident(rec, creature(), NOW + 86_400_000)
    expect(mutateResidents(rec, NOW + 2 * 86_400_000, () => 0.99)).toEqual([])
  })
})

describe('together (phase 3)', () => {
  const { admireSanctuary, partyShare } = require('../src/server/state/rules') as typeof import('../src/server/state/rules')
  const { choosePen, freePen, pens } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')

  it('pens in front of the Academy go first, and run out', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) expect(freePen([], () => r)).toBeLessThan(4)
    expect(freePen([0, 2, 3], () => 0.99)).toBe(1)
    expect(freePen([0, 1, 2, 3], () => 0)).toBe(4)
    expect(freePen(pens.map((_, i) => i))).toBeUndefined()
  })

  it('a returning scholar has the pen they had; another only if it is taken, and then they are told (a player, 25 Dec)', () => {
    const rec = newRecord('0xaaa', NOW)
    expect(choosePen(rec, [], () => 0)).toEqual({ pen: 0, moved: false }) // nobody at home yet: nothing to tell
    addResident(rec, creature(), NOW)
    expect(choosePen(rec, [], () => 0)?.moved).toBe(true) // from before pens were written down
    rec.pen = 5
    expect(choosePen(rec, [0, 1])).toEqual({ pen: 5, moved: false })
    expect(choosePen(rec, [5], () => 0)).toEqual({ pen: 0, moved: true })
    rec.pen = 99 // a layout with fewer pens
    expect(choosePen(rec, [], () => 0)).toEqual({ pen: 0, moved: true })
    expect(choosePen(rec, pens.map((_, i) => i))).toBeNull()
  })

  it('every resident has a place of its own inside the pen, clear of the pantry crate, at every size (player report, 25 Dec: 15 rooms, 6 shown)', () => {
    const { standAt } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')
    for (let count = 1; count <= 24; count++) {
      pens.forEach((pen, i) => {
        const at = Array.from({ length: count }, (_, k) => standAt(i, k, count))
        at.forEach((a, k) => {
          expect(Math.abs(a.x - pen.x) < pen.w / 2 && Math.abs(a.z - pen.z) < pen.d / 2).toBe(true)
          if (count > sanctuary.capacity) expect(a.x > pen.x + pen.w / 2 - 3.4 && a.z > pen.z + pen.d / 2 - 1.65).toBe(false) // the crate's corner
          at.slice(k + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.2))
        })
      })
    }
  })

  it('admiring a Sanctuary pays both, once per Sanctuary per day, never your own', () => {
    const a = newRecord('0xaaa', NOW)
    const b = newRecord('0xbbb', NOW)
    addResident(b, creature(), NOW)
    const pay = sanctuary.admireGuineas!
    expect(admireSanctuary(a, a, NOW).ok).toBe(false)
    expect(admireSanctuary(a, b, NOW).ok).toBe(true)
    expect([a.guineas, b.guineas]).toEqual([pay, pay])
    expect(admireSanctuary(a, b, NOW + 1000).ok).toBe(false)
    expect(admireSanctuary(a, b, NOW + 86_400_000).ok).toBe(true) // the next day
  })

  it('the hunting party pays a share of a find and of a befriend', () => {
    const a = newRecord('0xaaa', NOW)
    const before = a.guineas
    partyShare(a, 'find', 'bigfoot')
    partyShare(a, 'befriend', 'bigfoot')
    expect(a.guineas).toBeGreaterThan(before)
  })
})

describe('guided onboarding (13 Nov)', () => {
  const goals = (require('../shared/data/goals.json') as import('../shared/types').GoalDef[])
  const { applyIntent, createWorld } = require('../src/server/state/rules') as typeof import('../src/server/state/rules')
  const { site } = require('../shared/layout') as typeof import('../shared/layout')

  it('the first goals are the guided steps, in order, ending with the first befriend (the Sanctuary comes later)', () => {
    const steps = goals.filter((g) => g.guided).map((g) => g.verb)
    expect(steps).toEqual(['sample', 'identify', 'sketch', 'bait', 'tame'])
    expect(goals.slice(0, steps.length).every((g) => g.guided)).toBe(true) // nothing else in between
  })

  it('the Sanctuary is built at the counter for 300 Guineas; without it nothing can be settled', () => {
    const { hasSanctuary } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')
    const ups = require('../shared/data/upgrades.json') as import('../shared/types').UpgradeDef[]
    expect(ups.find((u) => u.kind === 'sanctuary')?.price).toBeGreaterThanOrEqual(300)
    expect(goals.findIndex((g) => g.verb === 'build')).toBeLessThan(goals.findIndex((g) => g.verb === 'settle'))
    const world = createWorld()
    world.pens.set('0xaaa', 0)
    const rec = newRecord('0xaaa', NOW)
    const s = creature()
    world.spawns.set(s.id, s)
    const at = { x: site.sanctuaries![0].x, z: site.sanctuaries![0].z }
    expect(hasSanctuary(rec)).toBe(false)
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, at).ok).toBe(false)
    rec.guineas = 400
    rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.verb === 'build')).map((g) => g.id), progress: null }
    const bought = applyIntent(rec, { type: 'buyUpgrade', upgradeId: 'sanctuary' }, world, NOW + 1500, null)
    expect(bought.ok).toBe(true)
    expect(hasSanctuary(rec)).toBe(true)
    expect(rec.goals.done).toContain('g06c_build')
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 2000, at).ok).toBe(true)
  })

  it('the first resident brings a welcome gift, paid at once and only once, and ends onboarding', () => {
    const world = createWorld()
    world.pens.set('0xaaa', 0)
    const rec = newRecord('0xaaa', NOW)
    rec.upgrades = ['sanctuary']
    const at = goals.findIndex((g) => g.verb === 'settle')
    rec.goals = { done: goals.slice(0, at).map((g) => g.id), progress: null }
    const s = creature()
    world.spawns.set(s.id, s)
    const before = rec.guineas
    expect(applyIntent(rec, { type: 'settle', spawnId: s.id }, world, NOW + 1000, { x: site.sanctuaries![0].x, z: site.sanctuaries![0].z }).ok).toBe(true)
    expect(rec.guineas - before).toBe(sanctuary.welcomeGrant! + goals[at].reward.guineas)
    expect(rec.goals.done).toContain(ONBOARDING_LAST)
    const second = creature()
    world.spawns.set(second.id, second)
    const then = rec.guineas
    applyIntent(rec, { type: 'settle', spawnId: second.id }, world, NOW + 3000, null)
    expect(rec.guineas - then).toBeLessThan(sanctuary.welcomeGrant!)
  })

  it('pays out anything banked from when the Sanctuary earned, once', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.grantsBanked = 40
    const before = rec.guineas
    normaliseAgain(rec, NOW)
    normaliseAgain(rec, NOW)
    expect(rec.guineas - before).toBe(40)
  })

  it('no longer sells the daily payment, and owners keep it', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.guineas = 100_000
    expect(forSale(rec).map((u) => u.id)).not.toContain('research_grant')
    rec.upgrades = ['research_grant']
    const before = rec.guineas
    normaliseAgain(rec, NOW + 86_400_000)
    expect(rec.guineas).toBeGreaterThan(before)
  })
})

describe('the Sanctuary upgrade, grandfathering (13 Nov)', () => {
  const { normaliseRecord } = require('../src/server/state/rules') as typeof import('../src/server/state/rules')
  it('a player who kept residents before it was an upgrade has one, and its goal is done', () => {
    const { hasSanctuary } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')
    const rec = newRecord('0xaaa', NOW)
    addResident(rec, creature(), NOW)
    rec.goals = { done: [], progress: null }
    normaliseRecord(rec, NOW)
    expect(hasSanctuary(rec)).toBe(true)
    expect(rec.goals.done).toContain('g06c_build')
  })
})

describe('mutations and the first fog bank (13 Nov)', () => {
  it('a creature already mutated (a resident out for a walk) keeps its mutation when it moves back in', () => {
    const rec = newRecord('0xaaa', NOW)
    const s = { ...creature(), mutation: sanctuary.mutations[0].id }
    expect(addResident(rec, s, NOW)?.mutation).toBe(sanctuary.mutations[0].id)
  })
  it('the weather data brings a first fog bank within the first five minutes', () => {
    const w = (require('../shared/data/weather.json') as import('../shared/types').WeatherConfig).fogBank
    expect(w.firstAfterMinutes).toBeLessThanOrEqual(5)
  })
})

// Creatures walk through anything in their way, so no patrol may run through a pen (shared/data/layout.json, paths.json).
describe('pens and creature paths', () => {
  const { pens } = require('../shared/sanctuary') as typeof import('../shared/sanctuary')
  const paths = require('../shared/data/paths.json') as { id: string; points: [number, number][] }[]
  const CLEAR_M = 2
  it('there are eight, none overlapping', () => {
    expect(pens).toHaveLength(8)
    pens.forEach((a, i) => pens.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= a.w || Math.abs(a.z - b.z) >= a.d).toBe(true)))
  })
  it('no walking scholar passes through a pen', () => {
    const { scholars, scholarAt } = require('../shared/scholars') as typeof import('../shared/scholars')
    const hits = new Set<string>()
    for (const d of scholars)
      for (let t = 0; t < 900; t += 0.5) {
        const at = scholarAt(d, t)
        pens.forEach((pen, k) => {
          if (Math.abs(at.x - pen.x) < pen.w / 2 + 0.5 && Math.abs(at.z - pen.z) < pen.d / 2 + 0.5) hits.add(`${d.id} pen ${k}`)
        })
      }
    expect([...hits]).toEqual([])
  })
  it('stand clear of the Academy and inside the lawn', () => {
    const { site } = require('../shared/layout') as typeof import('../shared/layout')
    const [bx0, bz0, bx1, bz1] = site.building!
    const [gx0, gz0, gx1, gz1] = site.grounds
    for (const p of pens) {
      expect(p.x + p.w / 2 <= bx0 || p.x - p.w / 2 >= bx1 || p.z + p.d / 2 <= bz0 || p.z - p.d / 2 >= bz1).toBe(true)
      expect(p.x - p.w / 2 >= gx0 && p.x + p.w / 2 <= gx1 && p.z - p.d / 2 >= gz0 && p.z + p.d / 2 <= gz1).toBe(true)
    }
  })
  it('no patrol leg passes through or beside a pen', () => {
    const hits: string[] = []
    for (const p of paths)
      for (let i = 0; i + 1 < p.points.length; i++)
        for (let t = 0; t <= 1; t += 0.01) {
          const x = p.points[i][0] + (p.points[i + 1][0] - p.points[i][0]) * t
          const z = p.points[i][1] + (p.points[i + 1][1] - p.points[i][1]) * t
          pens.forEach((pen, k) => {
            if (Math.abs(x - pen.x) < pen.w / 2 + CLEAR_M && Math.abs(z - pen.z) < pen.d / 2 + CLEAR_M) hits.push(`${p.id} leg ${i} pen ${k}`)
          })
        }
    expect([...new Set(hits)]).toEqual([])
  })
})

describe('a friend led home before Mr Quill has seen it', () => {
  const at = (rarity: 'normal' | 'gilded') => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    rec.upgrades = ['sanctuary']
    const upTo = goalDefs.findIndex((g) => g.id === 'g10c_present_gilded')
    rec.goals = { done: goalDefs.slice(0, upTo).map((g) => g.id), progress: null }
    addResident(rec, { ...creature(), id: 'home', rarity }, NOW)
    return { world, rec }
  }
  it('can be told of from home, once, and that finishes the golden step', () => {
    const { world, rec } = at('gilded')
    const id = rec.residents![0].id
    expect(residentToShow(rec)?.id).toBe(id)
    expect(applyIntent(rec, { type: 'present', spawnId: id }, world, NOW + 1000, null).ok).toBe(true)
    expect(rec.goals?.done).toContain('g10c_present_gilded')
    expect(rec.residents?.length).toBe(1)
    expect(applyIntent(rec, { type: 'present', spawnId: id }, world, NOW + 2000, null).ok).toBe(false)
  })
  it('a plain resident does not stand in for a golden one', () => {
    const { world, rec } = at('normal')
    expect(residentToShow(rec)).toBeUndefined()
    expect(applyIntent(rec, { type: 'present', spawnId: rec.residents![0].id }, world, NOW + 1000, null).ok).toBe(false)
  })
})

describe('a full Sanctuary says how many must go', () => {
  it('names the count when it holds exactly what there is room for', () => {
    expect(fullLine(6, 6)).toContain('full: 6 of 6')
  })
  it('never says "full: 7 of 6": it says how many to let go, counting down', () => {
    expect(fullLine(8, 6)).toBe('You have 8 creatures but room for only 6. Let 3 go to make room for your new friend.')
    expect(fullLine(7, 6)).toContain('Let 2 go')
  })
})

describe('the reason to return (1 Dec)', () => {
  it('a friend settling in is told a new look may come tomorrow', () => {
    expect(sanctuary.settleHint).toMatch(/tomorrow/)
  })
})
