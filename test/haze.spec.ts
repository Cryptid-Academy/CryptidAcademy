// Gate haze: the scene fog thickens near a wild the player has not opened, and is gone once it opens.
import { describe, expect, it } from '@jest/globals'
import { gateHaze, wildsConfig } from '../shared/wilds'
import { newRecord } from '../src/server/state/rules'

describe('gate haze', () => {
  const w = wildsConfig.wilds[0]
  const rec = newRecord('0xhaze', Date.now())
  it('is full at a closed wild\'s edge and fades to nothing by rangeM', () => {
    const { rangeM } = wildsConfig.gates.haze
    const x = (w.rect[0] + w.rect[2]) / 2
    expect(gateHaze(rec, x, w.rect[3] + rangeM + 1)).toBe(0)
    const near = gateHaze(rec, x, w.rect[3] + rangeM / 2)
    expect(near).toBeGreaterThan(0)
    expect(near).toBeLessThan(1)
  })
})
