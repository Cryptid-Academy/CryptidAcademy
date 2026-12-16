// V1 phase 6a: the night spook's pure parts. The event itself runs on the server tick.
import { describe, expect, it } from '@jest/globals'
import { metresToForest, nearForest, pickSpookItem, spookConfig } from '../shared/spook'
import { wildsConfig } from '../shared/wilds'
import { newRecord } from '../src/server/state/rules'

describe('night spook', () => {
  it('measures distance to the forest: zero inside a wild, growing out on the lawn', () => {
    const [x0, z0, x1, z1] = wildsConfig.wilds[0].rect
    expect(metresToForest((x0 + x1) / 2, (z0 + z1) / 2)).toBe(0)
    expect(nearForest((x0 + x1) / 2, (z0 + z1) / 2)).toBe(true)
    expect(metresToForest(96, 102)).toBeGreaterThan(spookConfig.edgeM) // the middle of the lawn
    expect(nearForest(96, 102)).toBe(false)
  })

  it('drops one carried item chosen by count; an empty satchel drops nothing', () => {
    const rec = newRecord('0xs', 0)
    expect(pickSpookItem(rec, () => 0.5)).toBeNull()
    rec.inventory.samples.sample_bigfoot_hair = 3
    rec.inventory.bait.bait_bigfoot = 1
    expect(pickSpookItem(rec, () => 0)).toEqual({ id: 'sample_bigfoot_hair', kind: 'sample', n: 3 })
    expect(pickSpookItem(rec, () => 0.99)?.kind).toBe('bait')
  })

  it('is data-tunable and never lossy: a pickup outlasts the cooldown\'s first minute', () => {
    expect(spookConfig.pickupSeconds).toBeGreaterThanOrEqual(60)
    expect(spookConfig.chance).toBeGreaterThan(0)
    expect(spookConfig.chance).toBeLessThan(1)
  })
})
