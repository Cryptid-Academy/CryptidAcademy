import { worldRect } from '../shared/layout'
// V1 phase 6b: the Dean's belongings are gathered once each, in reach, behind the wild's rank gate; all six pay a bonus.
import { describe, expect, it } from '@jest/globals'
import { belongingsConfig } from '../shared/belongings'
import { features } from '../shared/features'
import { wildsConfig, lockedWildAt } from '../shared/wilds'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'
import { PlayerRecord } from '../shared/types'

const NOW = Date.UTC(2026, 10, 24, 12)
const world = createWorld()
const find = (rec: PlayerRecord, id: string, at: [number, number]) => applyIntent(rec, { type: 'findBelonging', id }, world, NOW, { x: at[0], z: at[1] })
const open = () => {
  const rec = newRecord('0xb', NOW)
  rec.creatures.bigfoot.unlocked = true
  rec.visitDays.push('2026-12-01') // they show from a second day's visit (features.json)
  return rec
}

describe('the Dean\'s belongings', () => {
  features.on.belongings = true // switched off in features.json for now (KJ, 14 Dec); the rules stay tested
  const lawn = belongingsConfig.items[0] // the lawn corner: no wild gate

  it('every spot is real: inside the World and its gate (if any) is a known wild', () => {
    for (const b of belongingsConfig.items) {
      expect(b.spot[0]).toBeGreaterThan(worldRect[0])
      expect(b.spot[0]).toBeLessThan(worldRect[2])
      const w = lockedWildAt(newRecord('0xn', NOW), b.spot[0], b.spot[1])
      if (w) expect(wildsConfig.wilds.some((x) => x.id === w.id)).toBe(true)
    }
  })

  it('is gathered once, pays its reward, and needs reach', () => {
    const rec = open()
    const far = find(rec, lawn.id, [lawn.spot[0] + 30, lawn.spot[1]])
    expect(far.ok).toBe(false)
    const g = rec.guineas
    expect(find(rec, lawn.id, lawn.spot).ok).toBe(true)
    expect(rec.guineas).toBe(g + lawn.reward)
    expect(rec.belongings).toEqual([lawn.id])
    expect(find(rec, lawn.id, lawn.spot).ok).toBe(false)
    expect(find(rec, 'nope', lawn.spot).ok).toBe(false)
  })

  it('a gated wild keeps its belongings from a low rank, and finding all pays the bonus once', () => {
    const rec = open()
    const gated = belongingsConfig.items.find((b) => lockedWildAt(rec, b.spot[0], b.spot[1]))!
    expect(find(rec, gated.id, gated.spot).ok).toBe(false)
    rec.goals = { done: Array.from({ length: 5000 }, (_, i) => `test${i}`), progress: null } // top rank: every wild open
    for (const b of belongingsConfig.items) expect(find(rec, b.id, b.spot).ok).toBe(true)
    expect(rec.belongings).toHaveLength(belongingsConfig.items.length)
    const total = belongingsConfig.items.reduce((s, b) => s + b.reward, 0) + belongingsConfig.allBonus
    expect(rec.guineas - newRecord('0xb', NOW).guineas).toBe(total)
  })
})
