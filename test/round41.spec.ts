// Round 41: onboarding brings one new thing at a time, and the gilded beat is left undisturbed.
import { describe, expect, it } from '@jest/globals'
import goalsJson from '../shared/data/goals.json'
import { currentGoal, held } from '../shared/goals'
import { features } from '../shared/features'
import { HEART_DAMAGE, heartsLive, heartsOf, loseHeart, MAX_HEARTS } from '../shared/health'
import { isRevealed } from '../shared/reveal'
import { GoalDef, PlayerRecord } from '../shared/types'
import { newRecord } from '../src/server/state/rules'

features.on.health = true
const goals = goalsJson as unknown as GoalDef[]
const before = (id: string): PlayerRecord => {
  const rec = newRecord('0xr41', Date.UTC(2026, 10, 30))
  rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.id === id)).map((g) => g.id), progress: null }
  return rec
}

describe('one new thing at a time', () => {
  it('quests wait until the friend has been watched and shown', () => {
    expect(isRevealed(before('g05p_present'), 'quests')).toBe(false)
    expect(isRevealed(before('g06_three'), 'quests')).toBe(true)
  })
  it('hearts arrive once the first friend has been shown: none before, and they count while leading one home', () => {
    const early = before('g05p_present')
    loseHeart(early)
    expect(heartsLive(early)).toBe(false)
    expect(heartsOf(early)).toBe(MAX_HEARTS)
    const after = before('g05c_settle')
    loseHeart(after)
    expect(heartsOf(after)).toBe(MAX_HEARTS - HEART_DAMAGE)
  })
  it('leading the first friend home is left undisturbed', () => {
    expect(goals.filter((g) => g.hold).map((g) => g.id)).toEqual(['g05c_settle'])
    expect(currentGoal(before('g05c_settle'))?.id).toBe('g05c_settle')
    expect(held(before('g05c_settle'))).toBe(true)
    expect(held(before('g06_three'))).toBe(false)
  })
})

describe('the golden steps', () => {
  it('come long after the Sanctuary, not straight after the first friend', () => {
    const ids = goals.map((g) => g.id)
    expect(ids.indexOf('g10a_gilded_sample')).toBeGreaterThan(ids.indexOf('g12_tame_mothman'))
    expect(ids[ids.indexOf('g05p_present') + 1]).toBe('g06s_second')
  })
})
