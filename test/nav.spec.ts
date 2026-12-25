// Goal arrows (shared/nav.ts): the shortest walk round the Academy's walls and the Sanctuary pens.
import { describe, expect, it } from '@jest/globals'
import { crosses, nextWaypoint, roomAt, route, underRoof } from '../shared/nav'
import { site } from '../shared/layout'
import { outOfPens, penRects, within } from '../shared/pens'

const counter = { x: 87.42, z: 121.46 }
const lawn = { x: 96, z: 60 }
const spawn = { x: 96, z: 94 }

describe('arrow routes', () => {
  it('knows the rooms', () => {
    expect(roomAt(spawn)).toBe('corridor')
    expect(roomAt(counter)).toBe('north')
    expect(roomAt({ x: 96, z: 80 })).toBe('corridor')
    expect(roomAt(lawn)).toBe('outside')
  })

  it('heads straight for the target when nothing is in the way', () => {
    expect(nextWaypoint({ x: 90, z: 116 }, counter)).toEqual(counter)
    expect(nextWaypoint(lawn, { x: 96, z: 30 })).toEqual({ x: 96, z: 30 }) // down the main path, between the front pens (4 Dec)
    expect(route(spawn, lawn)).toEqual([spawn, lawn])
  })

  it('goes in through the front door, between the porch walls', () => {
    for (const from of [lawn, spawn, { x: 86, z: 101 }, { x: 106, z: 101 }]) {
      const r = route(from, counter)
      const i = r.findIndex((p) => p.z > 105.7)
      const [a, b] = [r[i - 1], r[i]]
      const x = a.x + ((b.x - a.x) * (105.2 - a.z)) / (b.z - a.z)
      expect(x).toBeGreaterThan(92.4)
      expect(x).toBeLessThan(100.1)
    }
  })

  it('has a roof over the north hall only: rain falls in the courtyard', () => {
    expect(underRoof(counter)).toBe(true)
    expect(underRoof(spawn)).toBe(false)
    expect(underRoof(lawn)).toBe(false)
  })

  it('treats the whole north room as indoors', () => {
    expect(roomAt({ x: 96, z: 107.1 })).not.toBe('outside')
    expect(roomAt({ x: 75, z: 118 })).toBe('north')
    expect(roomAt({ x: 60, z: 107.1 })).toBe('outside') // beyond the building
  })
})

describe('sanctuary pens', () => {
  const pens = penRects(1)
  const spots: { x: number; z: number }[] = []
  const [x0, z0, x1, z1] = site.grounds
  for (let x = x0 + 3; x < x1; x += 11) for (let z = z0 + 3; z < z1; z += 11) if (!pens.some((r) => within({ x, z }, r)) && !(x >= site.building![0] && x <= site.building![2] && z >= site.building![1] && z <= site.building![3])) spots.push({ x, z })

  it('are never walked through by the arrows, from anywhere on the lawn to anywhere else', () => {
    const bad: string[] = []
    for (const a of [...spots, spawn, counter]) {
      for (const b of [...spots, spawn, counter]) {
        const path = route(a, b)
        if (path.some((p, i) => i > 0 && penRects(0).some((r) => crosses(path[i - 1], p, r)))) bad.push(`${a.x},${a.z} -> ${b.x},${b.z}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('still lead into a pen that is the target', () => {
    const pen = site.sanctuaries![0]
    expect(route(spawn, { x: pen.x, z: pen.z }).pop()).toEqual({ x: pen.x, z: pen.z })
  })

  it('push anything put down inside one back out', () => {
    for (const p of site.sanctuaries!) {
      const out = outOfPens({ x: p.x + 1, z: p.z })
      expect(penRects(0).some((r) => within(out, r))).toBe(false)
    }
  })
})

describe('the arrows and the props', () => {
  const { drawnRoute, pathClear } = require('../shared/nav') as typeof import('../shared/nav')
  const { site } = require('../shared/layout') as typeof import('../shared/layout')
  it('go round the feedback box', () => {
    const { x, z } = site.lectern
    for (const [a, b] of [[{ x: x - 5, z }, { x: x + 5, z }], [{ x, z: z - 5 }, { x, z: z + 5 }]]) {
      const path = drawnRoute(a, b)
      expect(path.length).toBeGreaterThan(2)
      expect(pathClear(path, [a, b])).toBe(true)
    }
  })
  it('go round every courtyard podium and stand', () => {
    for (const [x, z] of [...site.podiums, [site.topScholar!.x, site.topScholar!.z], ...site.presents!.filter((p) => p.y !== undefined).map((p) => [p.x, p.z])]) {
      const a = { x, z: z - 3.6 }
      const b = { x, z: z + 3.6 }
      const path = drawnRoute(a, b)
      expect(path.length).toBeGreaterThan(2)
      expect(pathClear(path, [a, b])).toBe(true)
    }
  })
})
