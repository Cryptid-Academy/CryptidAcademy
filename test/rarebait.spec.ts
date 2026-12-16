import { describe, expect, it } from '@jest/globals'
import { growingNow, whenGrows } from '../shared/forage'
import { nextStep } from '../shared/journal'
import { addTierSketch, noteTierFiled, researchConfig, tierBait, tierStep } from '../shared/research'
import { newRecord } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 11, 1)

describe('the rare bait step', () => {
  it('comes only once the samples are handed in and photographed, and goes once the bait is carried', () => {
    const rec = newRecord('0xabc', NOW)
    rec.creatures.bigfoot.unlocked = true
    expect(tierBait(rec, 'gilded', 'bigfoot')).toBeNull() // samples first
    for (let i = 0; i < researchConfig.tiers.gilded.trust; i++) noteTierFiled(rec, 'bigfoot', 'gilded')
    expect(tierBait(rec, 'gilded', 'bigfoot')).toBeNull() // then the photograph
    for (let i = 0; i < 4; i++) addTierSketch(rec, 'bigfoot', 'gilded')
    expect(tierStep(rec, 'gilded', 'bigfoot')).toBeNull()
    expect(tierBait(rec, 'gilded', 'any')).toEqual([{ creature: 'bigfoot', name: 'Bigfoot', item: 'bait_bigfoot_gilded' }])
    rec.research!.bigfoot = { ...rec.research!.bigfoot, sketches: 2, favourite: 'bait_bigfoot' }
    rec.identifiedSamples = ['sample_bigfoot_hair', 'sample_bigfoot_footprint']
    expect(nextStep(rec, 'bigfoot')).toMatch(/find its golden food|hand in/)
    rec.inventory.bait.bait_bigfoot_gilded = 1
    expect(tierBait(rec, 'gilded', 'any')).toBeNull()
  })

  it('offers a bait that grows now, by day ahead of by night', () => {
    const both = ['bait_mothman_gilded', 'bait_bigfoot_gilded']
    expect(growingNow(both, { night: true, fog: false })).toBe('bait_bigfoot_gilded')
    expect(growingNow(['bait_mothman_gilded'], { night: false, fog: false })).toBeUndefined()
    expect(whenGrows('bait_mothman_gilded')).toBe('at night or in fog')
    expect(whenGrows('bait_bigfoot_gilded')).toBe('')
  })
})
