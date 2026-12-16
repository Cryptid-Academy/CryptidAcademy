// Round 40: bait patches never land on one another.
import { describe, expect, it } from '@jest/globals'
import forageJson from '../shared/data/forage.json'
import { rollForage } from '../src/server/spawns/spawns'

describe('the guided bait patches', () => {
  it('three laid around one player always stand apart', () => {
    for (let seed = 0; seed < 300; seed++) {
      let n = seed + 1
      const rand = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646
      const out: { x: number; z: number }[] = []
      const around = { x: 30 + (seed % 14) * 10, z: 25 + (seed % 11) * 15, lo: 10, hi: 18 }
      for (const item of ['forage_clover', 'forage_toadstool', 'forage_thistle']) {
        const p = rollForage(item, 0, [], rand, { night: false, fog: false }, out, item, around).position
        for (const o of out) expect(Math.hypot(p.x - o.x, p.z - o.z)).toBeGreaterThanOrEqual(forageJson.apartM)
        out.push({ x: p.x, z: p.z })
      }
    }
  })
})
