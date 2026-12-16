// The Academy's ambient scholars walk the lawn as a pure function of the shared clock (KJ, 25 Nov).
import { describe, expect, it } from '@jest/globals'
import scholarsJson from '../shared/data/scholars.json'
import { grandHunt, helperScholars } from '../shared/grandHunt'
import { scholarAt } from '../shared/scholars'

const defs = (scholarsJson as any).scholars

describe('scholars', () => {
  it('stand still at the start of their loop, then walk', () => {
    const d = { ...defs[0], offsetS: 0 }
    expect(scholarAt(d, 0).walking).toBe(false)
    expect(scholarAt(d, d.pauseS + 1).walking).toBe(true)
  })
  it('are the same place for everyone at the same time, and loop', () => {
    const d = defs[1]
    expect(scholarAt(d, 123.4)).toEqual(scholarAt(d, 123.4))
    const legs = d.route.map((p: number[], i: number) => Math.hypot(d.route[(i + 1) % d.route.length][0] - p[0], d.route[(i + 1) % d.route.length][1] - p[1]) / d.mps)
    const cycle = legs.reduce((a: number, b: number) => a + b + d.pauseS, 0)
    const a = scholarAt(d, 50)
    const b = scholarAt(d, 50 + cycle)
    expect(b.x).toBeCloseTo(a.x, 5)
    expect(b.z).toBeCloseTo(a.z, 5)
  })
  it('supply enough helper names to fill a hunt', () => {
    expect(helperScholars.length).toBeGreaterThanOrEqual(grandHunt.need - 1)
  })
})
