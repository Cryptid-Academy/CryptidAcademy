// "Good heavens, a Mothman!" belongs to the moment it is found.
import { describe, expect, it } from '@jest/globals'
import { goalDefs, ONBOARDING_LAST } from '../shared/goals'
import { NEW_SPECIES_FRESH_MS, newSpeciesWatch } from '../shared/newSpecies'
import { newRecord } from '../src/server/state/rules'

describe('the new creature exclamation', () => {
  const scholar = () => newRecord('0xa', 0)
  const onboarded = (rec: ReturnType<typeof scholar>) => (rec.goals = { done: goalDefs.slice(0, goalDefs.findIndex((g) => g.id === ONBOARDING_LAST) + 1).map((g) => g.id), progress: null })
  const find = (rec: ReturnType<typeof scholar>) => (rec.creatures.mothman = { ...rec.creatures.mothman, sightings: 1, state: 'sighted' })
  it('never speaks of one found during onboarding, even as onboarding ends', () => {
    const watch = newSpeciesWatch()
    const rec = scholar()
    watch(rec, 0)
    find(rec)
    expect(watch(rec, 1000)).toBeUndefined()
    onboarded(rec)
    expect(watch(rec, 2000)).toBeUndefined()
  })
  it('speaks of one just found, only for a while, and not once its sample is in', () => {
    const watch = newSpeciesWatch()
    const rec = scholar()
    onboarded(rec)
    watch(rec, 0)
    find(rec)
    expect(watch(rec, 1000)).toBe('mothman')
    expect(watch(rec, 1001 + NEW_SPECIES_FRESH_MS)).toBeUndefined()
    const filed = newSpeciesWatch()
    const other = scholar()
    onboarded(other)
    filed(other, 0)
    find(other)
    other.identifiedSamples = ['sample_mothman_dust']
    expect(filed(other, 1000)).toBeUndefined()
  })
  it('stays quiet about what was already found when the visit began', () => {
    const rec = scholar()
    onboarded(rec)
    find(rec)
    expect(newSpeciesWatch()(rec, 0)).toBeUndefined()
  })
})
