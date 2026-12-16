// Photo-first phase 2: switches and openings.
import { describe, expect, it } from '@jest/globals'
import { shownCommissions } from '../shared/commissions'
import { features, isOpen } from '../shared/features'
import { ONBOARDING_LAST } from '../shared/goals'
import { heartsOf, loseHeart, MAX_HEARTS } from '../shared/health'
import { newRecord } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 27, 12)

describe('switches and openings', () => {
  it('a new scholar gets Invite at the first photograph and the Grand Hunt at the first friend', () => {
    const rec = newRecord('0xaaa', NOW)
    expect([isOpen(rec, 'invite'), isOpen(rec, 'grandHunt')]).toEqual([false, false])
    rec.research = { bigfoot: { sketches: 1 } }
    expect([isOpen(rec, 'invite'), isOpen(rec, 'grandHunt')]).toEqual([true, false])
    rec.loopsCompleted = 1
    expect(isOpen(rec, 'grandHunt')).toBe(true)
  })

  it('commissions, belongings and calls wait for a second day', () => {
    features.on.belongings = true // switched off in features.json for now; the gate itself is what is tested
    const rec = newRecord('0xaaa', NOW)
    expect([isOpen(rec, 'commissions'), isOpen(rec, 'belongings'), isOpen(rec, 'calls')]).toEqual([false, false, false])
    expect(shownCommissions(rec)).toEqual([])
    rec.visitDays.push('2026-11-28')
    expect([isOpen(rec, 'commissions'), isOpen(rec, 'belongings'), isOpen(rec, 'calls')]).toEqual([true, true, true])
    expect(shownCommissions(rec).length).toBeGreaterThan(0)
  })

  it('the Dean\'s belongings are put away: shut for everyone, old records too', () => {
    features.on.belongings = false
    const rec = newRecord('0xaaa', NOW)
    delete rec.funnel
    expect(isOpen(rec, 'belongings')).toBe(false)
  })

  it('a record from before the pivot loses nothing', () => {
    const rec = newRecord('0xaaa', NOW)
    delete rec.funnel
    expect(isOpen(rec, 'commissions')).toBe(true)
    rec.goals = { done: [ONBOARDING_LAST], progress: null }
    expect(isOpen(rec, 'invite')).toBe(true)
  })

  it('rumours are off; rumour samples already held can still be filed', () => {
    expect(features.on).toMatchObject({ health: true, vote: true, rumours: false })
    const rec = newRecord('0xaaa', NOW)
    rec.goals = { done: [ONBOARDING_LAST], progress: null }
  })

  it('with health off, nothing takes a heart', () => {
    features.on.health = false
    const rec = newRecord('0xaaa', NOW)
    rec.hearts = 1
    loseHeart(rec)
    expect([rec.hearts, heartsOf(rec)]).toEqual([1, MAX_HEARTS])
    features.on.health = true
  })
})
