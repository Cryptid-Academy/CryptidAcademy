// Round 35: the magnifying glass labels have their pictures, and the gilded befriending is never left without samples to find.
import { describe, expect, it } from '@jest/globals'
import { existsSync } from 'fs'
import itemsJson from '../shared/data/items.json'
import { currentGoal } from '../shared/goals'
import { rarityOf } from '../shared/rarity'
import { ItemDef } from '../shared/types'
import { gildedFileWanted, rollPickup } from '../src/server/spawns/spawns'
import { newRecord } from '../src/server/state/rules'

const items = itemsJson as unknown as ItemDef[]

describe('magnifying glass labels', () => {
  it('every item has its plate (run tools/lens_art.py after adding one)', () => {
    expect(items.filter((i) => !existsSync(`assets/scene/Images/lens/${i.id}.png`)).map((i) => i.id)).toEqual([])
  })
})

describe('the gilded befriending', () => {
  const at = () => {
    const rec = newRecord('0xaaa', 0)
    rec.goals = { ...rec.goals!, done: [] }
    for (let i = 0; i < 60 && currentGoal(rec) && currentGoal(rec)!.id !== 'g10b_gilded_tame'; i++) rec.goals!.done.push(currentGoal(rec)!.id)
    return rec
  }
  it('asks for a gilded sample of the creature while filings are short', () => {
    const rec = at()
    expect(currentGoal(rec)?.id).toBe('g10b_gilded_tame')
    expect(gildedFileWanted(rec)).toBe('bigfoot')
    const p = rollPickup('k1', 0, [], Math.random, ['bigfoot'], 'gilded')
    const item = items.find((i) => i.id === p.sampleId)!
    expect([item.kind, item.creature, rarityOf(item)]).toEqual(['sample', 'bigfoot', 'gilded'])
  })
  it('asks for none once enough are filed', () => {
    const rec = at()
    rec.research = { bigfoot: { sketches: 0, tiers: { gilded: { sketches: 0, visits: [], filed: 99 } } } }
    expect(gildedFileWanted(rec)).toBeNull()
  })
  it('asks for none at other goals', () => {
    expect(gildedFileWanted(newRecord('0xaaa', 0))).toBeNull()
  })
})
