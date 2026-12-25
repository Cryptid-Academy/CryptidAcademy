// Guidance and the longer onboarding (KJ, 23 Dec: "consider better guidance and more onboarding tasks").
import { describe, expect, it } from '@jest/globals'
import goalsJson from '../shared/data/goals.json'
import prefectJson from '../shared/data/prefect.json'
import { currentGoal, goalDefs, inOnboarding } from '../shared/goals'
import { goalPhoto } from '../shared/endless'
import { creatureMissing } from '../shared/needs'
import { GoalDef, PlayerRecord, Resident, Spawn } from '../shared/types'
import { newRecord, settleGoals as settle } from '../src/server/state/rules'
import { catalogue } from '../shared/rumours'

const goals = goalsJson as unknown as GoalDef[]
const NOW = Date.UTC(2026, 11, 23, 12)
const at = (id: string): PlayerRecord => {
  const rec = newRecord('0xg', NOW)
  rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.id === id)).map((g) => g.id), progress: null }
  for (const c of catalogue) rec.creatures[c.id].unlocked = true
  return rec
}
const home = { id: 'r1', creature: 'bigfoot', rarity: 'normal', weightKg: 90, keptAt: NOW } as unknown as Resident

describe('the steps added to the track', () => {
  it('stand between the first friend and the Sanctuary, and pay what "Find 3 Bigfoot" paid alone', () => {
    const ids = goals.map((g) => g.id)
    const from = ids.indexOf('g05p_present') + 1
    expect(ids.slice(from, from + 5)).toEqual(['g06s_second', 'g06t_pose', 'g06u_food', 'g06_three', 'g06c_build'])
    expect(goals.slice(from, from + 4).reduce((n, g) => n + g.reward.guineas, 0)).toBe(165)
  })
  it('are never asked of a player already past them', () => {
    const rec = at('g06s_second')
    expect(currentGoal(rec)?.id).toBe('g06s_second')
    rec.goals!.done.push('g06_three') // an older save, which never saw the new steps
    expect(currentGoal(rec)?.id).toBe('g06c_build')
    const later = at('g05f_feed')
    later.residents = [home]
    expect(currentGoal(later)?.id).toBe('g05f_feed')
    later.goals!.done.push('g08_mothman')
    expect(['g05f_feed', 'g05h_home']).not.toContain(currentGoal(later)?.id)
  })
  it('the waving photograph is judged by its pose, allowed on a full page, and finds a Bigfoot out', () => {
    const rec = at('g06t_pose')
    const g = currentGoal(rec)!
    expect([g.id, inOnboarding(g), goalPhoto(g, 'bigfoot'), goalPhoto(g, 'mothman')]).toEqual(['g06t_pose', true, true, false])
    expect(creatureMissing(rec, [], () => false, false)).toEqual(['bigfoot'])
    expect(creatureMissing(rec, [{ id: 's', creature: 'bigfoot', rarity: 'normal', takenBy: null } as unknown as Spawn], () => true, false)).toBeNull()
    rec.research = { bigfoot: { sketches: 2, prints: [{ pose: 'walk', stars: 1 }] } }
    expect(settle(rec)).toBe(0)
    rec.research.bigfoot.prints!.push({ pose: 'wave', stars: 1 })
    expect(settle(rec)).toBe(1)
  })
  it('feeding and the home photograph wait for a friend at home, and any look will do', () => {
    const rec = at('g05f_feed')
    expect(['g05f_feed', 'g05h_home']).not.toContain(currentGoal(rec)?.id)
    rec.residents = [home]
    expect(currentGoal(rec)?.id).toBe('g05f_feed')
    rec.goals!.done.push('g05f_feed')
    expect(currentGoal(rec)?.id).toBe('g05h_home')
    rec.album = { 'bigfoot:mossy': 2 }
    expect(settle(rec)).toBeGreaterThan(0)
    expect(rec.goals!.done).toContain('g05h_home')
  })
})

describe('guidance', () => {
  it('arrows lead to every step that needs a creature', () => {
    for (const g of goalDefs.filter((x) => x.requires)) expect([g.id, g.arrows]).toEqual([g.id, true])
  })
  it('the Prefect has a tip for every kind of step', () => {
    const tips = prefectJson.tips as Record<string, string>
    for (const v of [...goals.map((g) => g.verb), 'pose', 'home', 'noBait', 'saving', 'away']) expect([v, typeof tips[v]]).toEqual([v, 'string'])
  })
})
