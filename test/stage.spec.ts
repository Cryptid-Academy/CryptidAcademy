// Walkers keep out of the ground a scene is played on (KJ, 14 Dec).
import { describe, expect, it } from '@jest/globals'
import { outOfCircle } from '../shared/ground'

const c = { x: 10, z: 10, r: 3 }

describe('outOfCircle', () => {
  it('leaves a walker outside where it is', () => {
    expect(outOfCircle(14, 10, c)).toEqual({ x: 14, z: 10 })
  })
  it('puts one inside on the nearest edge, the centre included', () => {
    expect(outOfCircle(11, 10, c)).toEqual({ x: 13, z: 10 })
    expect(outOfCircle(10, 10, c)).toEqual({ x: 13, z: 10 })
  })
})
