// The bestiary's habitat (KJ, 25 Nov): conditions shift spawn weight, never forbid, and each spawn is stamped with what held when it appeared.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import { CreatureDef } from '../shared/types'
import { conditionsAt, habitatOf, habitatWeight } from '../shared/habitat'
import { createSpawn } from '../src/server/spawns/spawns'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const mothman = creatures.find((c) => c.id === 'mothman')!
const bigfoot = creatures.find((c) => c.id === 'bigfoot')!

describe('habitat', () => {
  it('weights follow the conditions but never reach zero', () => {
    expect(habitatWeight(mothman, ['night'])).toBeGreaterThan(habitatWeight(mothman, ['day']))
    expect(habitatWeight(mothman, ['day'])).toBeGreaterThan(0)
    expect(habitatWeight(bigfoot, ['day', 'fog'])).toBeGreaterThan(habitatWeight(bigfoot, ['day']))
    expect(habitatWeight(bigfoot, [])).toBe(bigfoot.baseSpawnWeight)
  })
  it('lists the conditions a creature has a say about', () => {
    expect(habitatOf(mothman)).toEqual(['day', 'night'])
    expect(habitatOf(bigfoot)).toEqual(['fog'])
  })
  it('a night creature turns up more at night over many rolls', () => {
    const count = (cond: ('day' | 'night')[]) => {
      let n = 0
      let seed = 7
      const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
      for (let i = 0; i < 400; i++) if (createSpawn(`s${i}`, 1000, [], rand, new Set(), undefined, undefined, cond)?.creature === 'mothman') n++
      return n
    }
    expect(count(['night'])).toBeGreaterThan(count(['day']) * 2)
  })
  it('stamps the conditions on the spawn', () => {
    const s = createSpawn('s1', 1000, [], Math.random, new Set(), undefined, undefined, ['night', 'fog'])
    expect(s?.cond).toEqual(['night', 'fog'])
  })
  it('conditionsAt reports day or night and no fog or rain by default', () => {
    const c = conditionsAt(0, { from: 0, until: 0 }, { from: 0, until: 0 })
    expect(c.includes('day') || c.includes('night')).toBe(true)
    expect(c.includes('fog')).toBe(false)
  })
})

describe('weather marks', () => {
  it('only rain spawns can be soaked, and about 4 in 10 are', () => {
    let rainy = 0
    let dry = 0
    for (let i = 0; i < 400; i++) {
      const w = createSpawn(`w${i}`, 0, [{ x: 0, z: 0 }], Math.random, new Set(), undefined, undefined, ['day', 'rain'])
      const d = createSpawn(`d${i}`, 0, [{ x: 0, z: 0 }], Math.random, new Set(), undefined, undefined, ['day'])
      if (w?.mark === 'soaked') rainy++
      if (d?.mark) dry++
    }
    expect(dry).toBe(0)
    expect(rainy).toBeGreaterThan(100)
    expect(rainy).toBeLessThan(220)
  })
})
