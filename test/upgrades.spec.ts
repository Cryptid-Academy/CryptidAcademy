// Upgrades at the counter: bought once each, in order, for Guineas; satchels raise the carry limit on the server.
// Ids and prices come from shared/data/upgrades.json, so tuning a placeholder never breaks this file.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import economyJson from '../shared/data/economy.json'
import encounterJson from '../shared/data/encounter.json'
import goalsJson from '../shared/data/goals.json'
import { carryLimitOf, compassOf, forSale, lanternLit, lanternOf, shopOffers, shopPick, speedsOf, upgradeFactor, upgradeLevel, upgrades } from '../shared/upgrades'
import { currentGoal } from '../shared/goals'
import { DEFAULT_SETTINGS, settingsOf } from '../shared/settings'
import { CreatureDef, EconomyConfig, GoalDef, PlayerRecord } from '../shared/types'
import { applyIntent, createWorld, newRecord, normaliseRecord, startOver } from '../src/server/state/rules'
import itemsJson from '../shared/data/items.json'
import { ItemDef } from '../shared/types'

// Since phase 4c the chapter baits are foraged, not sold; these tests are about the buyBait rules themselves, so give the normal baits a test price.
;(itemsJson as unknown as ItemDef[]).forEach((i) => { if (i.kind === 'bait' && !i.forage && i.buyPrice === undefined && !/_(gilded|iridescent)$/.test(i.id)) i.buyPrice = 5 })

const economy = economyJson as unknown as EconomyConfig
const starter = (creaturesJson as unknown as CreatureDef[])[0]
const NOW = Date.UTC(2026, 10, 12, 12)
const satchels = upgrades.filter((u) => u.kind === 'satchel')
const compass = upgrades.find((u) => u.kind === 'compass')!

function fresh(guineas: number): PlayerRecord {
  const rec = newRecord('0xaaa', NOW)
  rec.goals = { done: (goalsJson as { id: string }[]).map((g) => g.id), progress: null } // goal rewards stay out of the way
  rec.guineas = guineas
  return rec
}
const buy = (rec: PlayerRecord, upgradeId: string) => applyIntent(rec, { type: 'buyUpgrade', upgradeId }, createWorld(), NOW, null)

describe('upgrades', () => {
  it('sells satchels one size at a time, each adding its slots', () => {
    const rec = fresh(1_000_000)
    expect(carryLimitOf(rec)).toBe(economy.carryLimit)
    let limit = economy.carryLimit
    for (const [i, s] of satchels.entries()) {
      expect(forSale(rec).filter((u) => u.kind === 'satchel')).toEqual([s]) // only the next size is on the ledger
      if (satchels[i + 1]) expect(buy(rec, satchels[i + 1].id).ok).toBe(false) // cannot skip a size
      const before = rec.guineas
      expect(buy(rec, s.id).ok).toBe(true)
      limit += s.slots ?? 0
      expect(carryLimitOf(rec)).toBe(limit)
      expect(rec.guineas).toBe(before - s.price)
    }
    expect(buy(rec, satchels[0].id).ok).toBe(false) // owned already
  })

  it('numbers the sizes of an upgrade', () => {
    expect(satchels.map((s) => upgradeLevel(s))).toEqual(satchels.map((_, i) => ({ n: i + 1, of: satchels.length })))
    expect(upgradeLevel(upgrades.find((u) => u.kind === 'lantern')!)).toBeNull()
  })

  it('refuses without enough Guineas and changes nothing', () => {
    const rec = fresh(compass.price - 1)
    const r = buy(rec, compass.id)
    expect(r.ok).toBe(false)
    expect(r.notices[0]).toMatch(/Not enough/)
    expect(rec.guineas).toBe(compass.price - 1)
    expect(compassOf(rec)).toBeUndefined()
    expect(buy(rec, 'nope').ok).toBe(false)
  })

  it('a bigger satchel lets the server accept more bait', () => {
    const rec = fresh(1_000_000)
    rec.creatures[starter.id].state = 'identified'
    const intent = { type: 'buyBait' as const, baitId: starter.baitId, count: economy.carryLimit + 1 }
    expect(applyIntent(rec, intent, createWorld(), NOW, null).ok).toBe(false)
    expect(buy(rec, satchels[0].id).ok).toBe(true)
    expect(applyIntent(rec, intent, createWorld(), NOW, null).ok).toBe(true)
  })

  it('records saved before upgrades existed keep the starting satchel', () => {
    const rec = fresh(0)
    delete rec.upgrades
    expect(carryLimitOf(rec)).toBe(economy.carryLimit)
    expect(forSale(rec).length).toBeGreaterThan(0)
  })
})

describe('walking gear', () => {
  const gear = upgrades.filter((u) => u.kind === 'stride')

  it('makes each size faster, and walking never startles a creature', () => {
    const rec = fresh(1_000_000)
    let last = speedsOf(rec)
    expect(last).toEqual(speedsOf(null))
    for (const g of gear) {
      expect(buy(rec, g.id).ok).toBe(true)
      const now = speedsOf(rec)
      for (const k of ['walkSpeed', 'jogSpeed', 'runSpeed'] as const) expect(now[k]).toBeGreaterThan(last[k])
      last = now
    }
    expect(gear.length).toBeGreaterThan(0)
    expect(last.walkSpeed).toBeLessThan(encounterJson.creepMaxSpeed)
  })
})

describe('lantern', () => {
  const lantern = upgrades.find((u) => u.kind === 'lantern')!
  const toggle = (rec: PlayerRecord, on: boolean) => applyIntent(rec, { type: 'toggleLantern', on }, createWorld(), NOW, null)

  it('is lit once bought, and only its owner can hide or light it again', () => {
    const rec = fresh(lantern.price)
    expect(toggle(rec, true).ok).toBe(false) // none yet
    expect(buy(rec, lantern.id).ok).toBe(true)
    expect(lanternOf(rec)).toBe(lantern)
    expect(lanternLit(rec)).toBe(true)
    expect(toggle(rec, false).ok).toBe(true)
    expect(lanternLit(rec)).toBe(false)
    expect(toggle(rec, false).changed).toBe(false) // already hidden: nothing to save
    expect(toggle(rec, true).ok).toBe(true)
    expect(lanternLit(rec)).toBe(true)
  })
})

describe('upgrade goal (onboarding)', () => {
  const goals = goalsJson as unknown as GoalDef[]
  const at = goals.findIndex((g) => g.verb === 'upgrade')
  const cheapest = Math.min(...forSale(newRecord('0xaaa', NOW)).map((u) => u.price))
  function reached(guineas: number): PlayerRecord {
    const rec = newRecord('0xaaa', NOW)
    rec.goals = { done: goals.slice(0, at).map((g) => g.id), progress: null }
    rec.guineas = guineas
    return rec
  }

  it('waits until an upgrade is affordable, then any purchase completes it', () => {
    expect(currentGoal(reached(cheapest - 1))?.id).not.toBe(goals[at].id) // skipped while too poor: the next goal shows
    const rec = reached(cheapest)
    expect(currentGoal(rec)?.id).toBe(goals[at].id)
    const u = forSale(rec).find((x) => x.price === cheapest)!
    const r = buy(rec, u.id)
    expect(r.ok).toBe(true)
    expect(rec.goals?.done).toContain(goals[at].id)
  })
})

describe('settings', () => {
  it('saves the Settings panel on the record, cleaned, with defaults for old records', () => {
    const rec = fresh(0)
    expect(settingsOf(rec)).toEqual(DEFAULT_SETTINGS)
    const r = applyIntent(rec, { type: 'saveSettings', settings: { arrows: false, music: 0.35, sfx: 7, ambience: Number.NaN } }, createWorld(), NOW, null)
    expect(r.ok).toBe(true)
    expect(settingsOf(rec)).toEqual({ arrows: false, music: 0.35, sfx: 1, ambience: DEFAULT_SETTINGS.ambience })
  })
})

describe('more upgrades (13 Nov)', () => {
  const kind = (k: string) => upgrades.find((u) => u.kind === k)!
  it('the best compass leads longest; factors multiply only once owned', () => {
    const rec = fresh(1_000_000)
    expect(upgradeFactor(rec, 'spyglass')).toBe(1)
    expect(buy(rec, 'compass').ok).toBe(true)
    const owl = upgrades.find((u) => u.kind === 'compass' && u.requires === 'compass')!
    expect(buy(rec, owl.id).ok).toBe(true)
    expect(compassOf(rec)?.id).toBe(owl.id)
    expect(buy(rec, kind('spyglass').id).ok).toBe(true)
    expect(upgradeFactor(rec, 'spyglass')).toBe(kind('spyglass').factor)
  })

  it('the retired earning upgrades cannot be bought, and still raise what filing pays their owners', () => {
    const sample = (itemsJson as unknown as ItemDef[]).find((i) => i.kind === 'sample' && i.creature === starter.id && (i.rarity ?? 'normal') === 'normal')!
    const file = (rec: PlayerRecord) => {
      rec.creatures[starter.id].unlocked = true
      rec.inventory.samples[sample.id] = 1
      const before = rec.guineas
      expect(applyIntent(rec, { type: 'identify', sampleId: sample.id, creature: starter.id }, createWorld(), NOW, null).ok).toBe(true)
      return rec.guineas - before
    }
    const plain = file(fresh(0))
    const rich = fresh(1_000_000)
    expect(buy(rich, kind('jars').id).ok).toBe(false)
    expect(buy(rich, kind('bursary').id).ok).toBe(false)
    rich.upgrades = [kind('jars').id, kind('bursary').id]
    const first = file(rich) // the first of its kind: the bursary doubles that bonus, the jars add a quarter
    expect(first).toBe(Math.round(((sample.sellPrice ?? 0) + economy.rewards.identify * kind('bursary').factor!) * kind('jars').factor!))
    expect(first).toBeGreaterThan(plain)
  })

  it('the retired Daily payment cannot be bought, and still pays its owners once each new day', () => {
    const g = kind('grant')
    const rec = fresh(g.price)
    expect(buy(rec, g.id).ok).toBe(false)
    rec.upgrades = [g.id]
    rec.guineas = g.guineas!
    rec.grantDay = new Date(NOW).toISOString().slice(0, 10)
    expect(normaliseRecord(rec, NOW)).toEqual([]) // paid today: nothing more
    const tomorrow = NOW + 24 * 3600 * 1000
    expect(normaliseRecord(rec, tomorrow).length).toBe(1)
    expect(rec.guineas).toBe(2 * g.guineas!)
    expect(normaliseRecord(rec, tomorrow)).toEqual([])
  })
})

describe('UI size setting (13 Nov)', () => {
  const { cleanSettings, UI_SIZE_STEPS } = require('../shared/settings') as typeof import('../shared/settings')
  it('keeps a valid size, drops the default and anything out of range', () => {
    const base = { arrows: true, music: 1, sfx: 1, ambience: 1 }
    expect(cleanSettings({ ...base, uiSize: 3 }).uiSize).toBe(3)
    expect(cleanSettings({ ...base, uiSize: 1 }).uiSize).toBeUndefined()
    expect(cleanSettings({ ...base, uiSize: UI_SIZE_STEPS.length }).uiSize).toBeUndefined()
    expect(cleanSettings({ ...base, uiSize: 1.5 }).uiSize).toBeUndefined()
  })
})

describe('admin New player', () => {
  it('leaves no upgrade, nor anything an upgrade gave, and keeps settings', () => {
    const rec = fresh(1_000_000)
    for (let i = 0; i < upgrades.length; i++) for (const u of forSale(rec)) buy(rec, u.id)
    expect(rec.upgrades).toHaveLength(upgrades.filter((u) => !u.retired).length)
    rec.lanternOff = true
    rec.larder = { anything: 2 }
    rec.settings = { ...DEFAULT_SETTINGS, introSeen: true }
    const same = rec
    startOver(rec, NOW + 1000)
    expect(rec).toBe(same)
    expect(rec).toEqual({ ...newRecord('0xaaa', NOW + 1000), settings: { ...DEFAULT_SETTINGS, introSeen: undefined } })
    expect(forSale(rec).map((u) => u.id)).toEqual(forSale(newRecord('0xbbb', NOW)).map((u) => u.id))
    expect([carryLimitOf(rec), compassOf(rec), lanternOf(rec), upgradeFactor(rec, 'spyglass')]).toEqual([economy.carryLimit, undefined, undefined, 1])
  })
})

describe('the shop cards', () => {
  it('show one card for each kind, however much is already owned', () => {
    const rec = fresh(0)
    for (;;) {
      const offers = shopOffers(rec)
      expect(new Set(offers.map((u) => u.kind)).size).toBe(offers.length)
      if (offers.length === 0) break
      rec.upgrades = [...(rec.upgrades ?? []), offers[0].id]
    }
  })

  it('pick what the task asks for, else something affordable, and keep the pick', () => {
    const cheapest = Math.min(...shopOffers(fresh(0)).map((u) => u.price))
    expect(shopPick(fresh(0), 'build', null)!.kind).toBe('sanctuary')
    expect(shopPick(fresh(cheapest), 'upgrade', null)!.price).toBe(cheapest)
    expect(shopPick(fresh(cheapest), 'build', 'compass')!.kind).toBe('compass')
    expect(shopPick(fresh(0), undefined, null)).toBe(shopOffers(fresh(0))[0])
  })

  it('show the next size in the place of the one just bought', () => {
    const rec = fresh(0)
    const before = shopOffers(rec).findIndex((u) => u.kind === 'satchel')
    rec.upgrades = [satchels[0].id]
    expect(shopOffers(rec).findIndex((u) => u.kind === 'satchel')).toBe(before)
    expect(shopPick(rec, undefined, 'satchel')!.id).toBe(satchels[1].id)
  })
})
