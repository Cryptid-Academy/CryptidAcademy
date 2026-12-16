// Several friends following one scholar never share a spot (KJ, 1 Dec).
import { describe, expect, it } from '@jest/globals'
import { heelSpot } from '../shared/companion'

const me = { x: 50, z: 50 }
const lead = { x: 50, z: 46 }

describe('followers take places behind their friend', () => {
  it('the first stays on its own side, at the gap', () => {
    expect(heelSpot(me, lead, 0, 4, 2).x).toBeCloseTo(50)
    expect(heelSpot(me, lead, 0, 4, 2).z).toBeCloseTo(46)
  })
  it('each has its own place, a full spacing from its neighbours', () => {
    const at = [0, 1, 2, 3].map((p) => heelSpot(me, lead, p, 4, 2))
    for (let i = 0; i < at.length; i++) {
      expect(Math.hypot(at[i].x - me.x, at[i].z - me.z)).toBeCloseTo(4)
      for (let j = i + 1; j < at.length; j++) expect(Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z)).toBeGreaterThanOrEqual(1.99)
    }
  })
})
