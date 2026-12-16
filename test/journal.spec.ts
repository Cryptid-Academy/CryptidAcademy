// The field guide's one "Next" line (KJ, 30 Nov): the three ticks first, then the rest of the page, then the rarer kinds.
import { describe, expect, it } from '@jest/globals'
import { nextStep } from '../shared/journal'
import { newRecord } from '../src/server/state/rules'

describe('the next step on a creature page', () => {
  it('walks sample, photograph, food, then the rest', () => {
    const rec = newRecord('0xa', Date.UTC(2026, 10, 30))
    expect(nextStep(rec, 'bigfoot')).toBe('Next: hand in a sample')
    rec.identifiedSamples = ['sample_bigfoot_hair']
    expect(nextStep(rec, 'bigfoot')).toBe('Next: photograph it')
    rec.research = { bigfoot: { sketches: 1 } }
    expect(nextStep(rec, 'bigfoot')).toBe('Next: offer it a new food')
    rec.research = { bigfoot: { sketches: 1, favourite: 'bait_bigfoot' } }
    expect(nextStep(rec, 'bigfoot')).toBe('Next: hand in its other sample')
    rec.identifiedSamples = ['sample_bigfoot_hair', 'sample_bigfoot_footprint']
    expect(nextStep(rec, 'bigfoot')).toBe('Next: photograph it again')
    rec.research = { bigfoot: { sketches: 2, favourite: 'bait_bigfoot' } }
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true }
    expect(nextStep(rec, 'bigfoot')).toContain('golden')
  })
})
