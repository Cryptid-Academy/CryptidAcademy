// Module 4: weekly board, quest progress from real sightings, claims, the paid-quest guard and first find of the day.
import { describe, expect, it } from '@jest/globals'
import questsJson from '../shared/data/quests.json'
import pathsJson from '../shared/data/paths.json'
import economyJson from '../shared/data/economy.json'
import creaturesJson from '../shared/data/creatures.json'
import { boardFor, counts, isoWeekKey, weeksIn } from '../shared/quests'
import { CreatureDef, EconomyConfig, PathDef, QuestDef } from '../shared/types'
import { applyIntent, createWorld, newRecord, PlayerPos, progressQuests, World } from '../src/server/state/rules'
import { Completion, fromCsv, placeOf, placesLeft, toCsv } from '../src/server/quests/credits'
import { researchConfig } from '../shared/research'

researchConfig.readsAt = 0 // these tests are about other rules: every creature reads (the research gate has its own spec)

const quests = questsJson as unknown as QuestDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const economy = economyJson as unknown as EconomyConfig
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured) // rumours: rumours.spec.ts
const anchor = quests.find((q) => q.slot === 'anchor')!
const target = creatures.find((c) => c.id === anchor.creature)!
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 11, 24, 12) // Thursday, ISO week 52, the rotation's first (a rotating week)
const ODD_WEEK = NOW + 7 * 86_400_000

let n = 0
const anchorEvent = () => ({ verb: anchor.verb, creature: target.id, count: 1, weightKg: 100 })
function spawn(world: World, creature: string, now: number, weightKg = 100) {
  const id = `q${++n}`
  const [x, z] = path.points[0]
  world.spawns.set(id, { id, creature, rarity: 'normal', weightKg, position: { x, y: 0, z }, pathId: path.id, spawnedAt: now, expiresAt: now + 60_000, takenBy: null, tamedAt: null })
  return id
}

describe('iso weeks', () => {
  it('names weeks the ISO way and resets on Monday 00:00 UTC', () => {
    expect(isoWeekKey(NOW)).toBe('2026-W52')
    expect(isoWeekKey(Date.UTC(2026, 10, 12, 12))).toBe('2026-W46')
    expect(isoWeekKey(Date.UTC(2026, 10, 15, 23, 59))).toBe('2026-W46') // Sunday night
    expect(isoWeekKey(Date.UTC(2026, 10, 16, 0, 0))).toBe('2026-W47') // Monday
    expect(isoWeekKey(Date.UTC(2027, 0, 1))).toBe('2026-W53') // a Friday 1 January belongs to the old year
  })
})

describe('weekly board', () => {
  it('is the anchor plus one other, the same for everyone in a week, and alternates rotating and group', () => {
    const rec = newRecord('0xaaa', NOW)
    const even = boardFor(isoWeekKey(NOW), rec)
    expect(even.map((q) => q.id)).toEqual(boardFor(isoWeekKey(NOW), newRecord('0xbbb', NOW)).map((q) => q.id))
    expect(even[0].id).toBe(anchor.id)
    expect(even[1].slot).toBe('rotating')
    expect(boardFor(isoWeekKey(ODD_WEEK), rec)[1].slot).toBe('group')
  })

  it('changes by itself every Monday, through every quest, over the 53-week year end', () => {
    const rec = newRecord('0xaaa', NOW)
    rec.creatures.mothman.unlocked = true
    const boards = Array.from({ length: 60 }, (_, w) => boardFor(isoWeekKey(NOW + w * 7 * 86_400_000), rec))
    expect(boards[0].map((q) => q.id)).toEqual(['befriend_bigfoot_1', 'collect_samples_2']) // the week already running stays as it was
    boards.forEach((b, w) => {
      expect(weeksIn(isoWeekKey(NOW + w * 7 * 86_400_000))).toBe(w)
      expect(b.map((q) => q.paid)).toEqual([true, false]) // always exactly one paid quest
      expect(b[1].slot).toBe(w % 2 === 0 ? 'rotating' : 'group')
      if (w > 0) for (const q of b) expect(boards[w - 1].some((x) => x.id === q.id)).toBe(false)
    })
    expect(new Set(boards.flat().map((q) => q.id)).size).toBe(quests.length)
  })

  it('has only paid quests every scholar can finish: nothing locked, no company needed, no tame to win', () => {
    for (const q of quests.filter((x) => x.paid)) expect([q.slot, q.requires, q.group, q.verb === 'tame']).toEqual(['anchor', null, false, false])
  })

  it('never offers a quest whose creature the player has not unlocked', () => {
    const rec = newRecord('0xaaa', NOW)
    const locked = quests.filter((q) => q.requires && !rec.creatures[q.requires.creature]?.unlocked)
    expect(locked.length).toBeGreaterThan(0)
    for (let w = 0; w < 104; w++) {
      const board = boardFor(isoWeekKey(NOW + w * 7 * 86_400_000), rec)
      for (const q of locked) expect(board.some((b) => b.id === q.id)).toBe(false)
    }
  })
})

describe('quest progress and claims', () => {
  it('completes the anchor from real sightings, once, and pays its reward once', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    let completedAt = -1
    for (let i = 0; i < anchor.count; i++) {
      if (progressQuests(rec, [anchorEvent()], NOW, false).some((q) => q.id === anchor.id)) completedAt = i
    }
    expect(completedAt).toBe(anchor.count - 1)
    expect(rec.quests.find((p) => p.questId === anchor.id)).toMatchObject({ count: anchor.count, weekKey: isoWeekKey(NOW), completedAt: NOW })
    const extra = progressQuests(rec, [anchorEvent()], NOW, false)
    expect(extra.length).toBe(0) // already complete: never logged twice
    const before = rec.guineas
    expect(applyIntent(rec, { type: 'claimQuest', questId: anchor.id }, world, NOW, HERE).ok).toBe(true)
    expect(rec.guineas).toBe(before + anchor.reward.guineas)
    expect(applyIntent(rec, { type: 'claimQuest', questId: anchor.id }, world, NOW, HERE).notices[0]).toMatch(/Already claimed/)
  })

  it('refuses to claim an unfinished quest, and keeps last week\'s unclaimed reward claimable after the reset', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    expect(applyIntent(rec, { type: 'claimQuest', questId: anchor.id }, world, NOW, HERE).notices[0]).toMatch(/Not finished/)
    for (let i = 0; i < anchor.count; i++) progressQuests(rec, [anchorEvent()], NOW, false)
    const nextWeek = NOW + 7 * 86_400_000
    expect(applyIntent(rec, { type: 'claimQuest', questId: anchor.id }, world, nextWeek, HERE).ok).toBe(true)
  })

  it('counts group quests only with another scholar nearby', () => {
    const group = boardFor(isoWeekKey(ODD_WEEK), null)[1]
    expect(group.group).toBe(true)
    const world = createWorld()
    const rec = newRecord('0xaaa', ODD_WEEK)
    applyIntent(rec, { type: 'sight', spawnId: spawn(world, target.id, ODD_WEEK) }, world, ODD_WEEK, HERE, false)
    expect(rec.quests.find((p) => p.questId === group.id)).toBeUndefined()
    const r = applyIntent(rec, { type: 'sight', spawnId: spawn(world, target.id, ODD_WEEK) }, world, ODD_WEEK, HERE, true)
    expect(r.completed).toContain(group.id)
  })

  it('never lets trap or idle rewards count toward a paid quest', () => {
    expect(anchor.paid).toBe(true)
    const event = { verb: anchor.verb, creature: target.id, count: 1, weightKg: 100 }
    expect(counts(anchor, event, false)).toBe(true)
    expect(counts(anchor, { ...event, source: 'trap' }, false)).toBe(false)
  })

  it('respects minimum weights', () => {
    const heavy = quests.find((q) => q.minWeightKg !== null)!
    const e = { verb: heavy.verb, creature: heavy.creature === 'any' ? target.id : heavy.creature, count: 1, weightKg: heavy.minWeightKg! - 1 }
    expect(counts(heavy, e, false)).toBe(false)
    expect(counts(heavy, { ...e, weightKg: heavy.minWeightKg! }, false)).toBe(true)
  })
})

describe('first find of the day', () => {
  it('pays the multiplier on the first sighting of each UTC day only', () => {
    const world = createWorld()
    const rec = newRecord('0xaaa', NOW)
    const start = rec.guineas
    const first = applyIntent(rec, { type: 'sight', spawnId: spawn(world, target.id, NOW) }, world, NOW, HERE)
    expect(rec.guineas).toBe(start + economy.rewards.sighting * economy.firstFindMultiplier)
    expect(first.notices).toEqual([]) // pay is shown by the purse, never as words
    applyIntent(rec, { type: 'sight', spawnId: spawn(world, target.id, NOW) }, world, NOW, HERE)
    expect(rec.guineas).toBe(start + economy.rewards.sighting * (economy.firstFindMultiplier + 1))
    const tomorrow = NOW + 86_400_000
    applyIntent(rec, { type: 'sight', spawnId: spawn(world, target.id, tomorrow) }, world, tomorrow, HERE)
    expect(rec.guineas).toBe(start + economy.rewards.sighting * (2 * economy.firstFindMultiplier + 1))
  })
})

describe('Marketplace Credits log', () => {
  const row = (address: string, guest = false, name = 'Scholar'): Completion => ({ week: '2026-W46', at: NOW, questId: anchor.id, address, name, guest })

  it('ranks wallet holders in completion order, marks the first N eligible, and never ranks guests', () => {
    const csv = toCsv([row('0x1'), row('0xguest', true), row('0x2'), row('0x3')], 2)
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('week,completedAtUtc,questId,address,name,isGuest,rank,eligible')
    expect(lines.slice(1).map((l) => l.split(',').slice(3).join(','))).toEqual([
      '0x1,Scholar,false,1,true',
      '0xguest,Scholar,true,,false',
      '0x2,Scholar,false,2,true',
      '0x3,Scholar,false,3,false'
    ])
  })

  it('reads back what it wrote, with names that cannot break the columns', () => {
    const rows = [row('0x1', false, 'Smith, "Bigfoot" fan'), row('0x2', true)]
    const back = fromCsv(toCsv(rows, 20))
    expect(back.map((r) => [r.address, r.guest, r.at, r.week, r.questId])).toEqual(rows.map((r) => [r.address, r.guest, r.at, r.week, r.questId]))
    expect(back[0].name).not.toMatch(/[,"]/)
  })
})

describe('a player\'s place', () => {
  it('matches the CSV: rank among wallets only, eligible within the cap', () => {
    const rows: Completion[] = ['0x1', 'guest', '0x2', '0x3'].map((a) => ({ week: '2026-W46', at: NOW, questId: anchor.id, address: a, name: '', guest: a === 'guest' }))
    expect(rows.map((_, i) => placeOf(rows, i, 2))).toEqual([
      { rank: 1, eligible: true },
      { rank: null, eligible: false },
      { rank: 2, eligible: true },
      { rank: 3, eligible: false }
    ])
  })

  it('counts places left from wallets only, never below zero', () => {
    const rows: Completion[] = ['0x1', 'guest', '0x2'].map((a) => ({ week: '2026-W46', at: NOW, questId: anchor.id, address: a, name: '', guest: a === 'guest' }))
    expect(placesLeft([], 20)).toBe(20)
    expect(placesLeft(rows, 20)).toBe(18)
    expect(placesLeft(rows, 2)).toBe(0)
    expect(placesLeft(rows, 1)).toBe(0)
  })
})
