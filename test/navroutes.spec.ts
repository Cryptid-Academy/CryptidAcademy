// What the goal arrows are drawn over, held to KJ's model itself (30 Nov: every earlier map of the walls was drawn by hand and left some out).
import { describe, expect, it } from '@jest/globals'
import { drawnRoute, huntArea, pathClear, roomAt } from '../shared/nav'
import { penRects, within } from '../shared/pens'
import { site } from '../shared/layout'
import { modelWalls, Seg } from './modelWalls'

type Pt = { x: number; z: number }
const walls = modelWalls([0.5, 1, 1.8])
const rects = site.nav!.walls
const inWall = (p: Pt, m: number) => rects.some((r) => p.x > r[0] - m && p.x < r[2] + m && p.z > r[1] - m && p.z < r[3] + m)
const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x))
const apart = (a: number, b: number, c: number, d: number) => Math.max(a, b) < Math.min(c, d) || Math.max(c, d) < Math.min(a, b)
const cuts = (a: Pt, b: Pt, [c, d]: Seg) => !apart(a.x, b.x, c.x, d.x) && !apart(a.z, b.z, c.z, d.z) && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
const open = (p: Pt, m: number) => !inWall(p, m) && !penRects(1).some((r) => within(p, r))
// Open ground only: the wings are closed, so nobody stands in them.
const wing = (p: Pt) => p.z > 79.5 && p.z < 108 && ((p.x > 70 && p.x < 81.2) || (p.x > 111 && p.x < 122))
const grid: Pt[] = []
for (let x = 40; x <= 152; x += 5) for (let z = 30; z <= 160; z += 5) if (open({ x, z }, 0.3) && !wing({ x, z })) grid.push({ x, z })
const desks = [...[site.counter, site.library].map((d) => ({ x: d.x, z: d.z - 2.6 })), { x: site.upgrades.x - 2.6, z: site.upgrades.z }]
const places: Pt[] = [...desks, site.noticeboard, site.spawn, site.teaUrn!, ...grid.filter((_, i) => i % 53 === 0)]
// Every start near the Academy, and a thinner scatter of those far off.
const starts = grid.filter((p, i) => (p.x > 55 && p.x < 137 && p.z > 60 && p.z < 145) || i % 4 === 0)

describe('the arrows and the walls', () => {
  it('knows every wall in the model', () => {
    expect(walls.length).toBeGreaterThan(500)
    const missed = walls.filter(([a, b]) => Math.hypot(b.x - a.x, b.z - a.z) > 0.2 && !(inWall(a, 0.4) && inWall(b, 0.4)) && !(wing(a) && wing(b)))
    expect(missed.slice(0, 12)).toEqual([])
  })

  it('never cross one, from anywhere open to any desk or open spot', () => {
    const bad: string[] = []
    for (const me of starts) {
      for (const t of places) {
        const path = drawnRoute(me, t)
        const hit = path.some((p, i) => i > 0 && walls.some((w) => cuts(path[i - 1], p, w)))
        if (hit || !pathClear(path, [me, t])) bad.push(`${me.x},${me.z} -> ${t.x.toFixed(1)},${t.z.toFixed(1)}`)
      }
    }
    expect(bad.slice(0, 12)).toEqual([])
  }, 240_000)

  it('never put a hunt area in a wall or a pen, nor on the far side of one', () => {
    for (const t of grid) {
      for (let k = 0; k < 8; k++) {
        const h = huntArea(t, 7, (k * Math.PI) / 4)
        expect(pathClear([t, h], [t])).toBe(true)
        expect(roomAt(h)).toBe(roomAt(t))
      }
    }
  })
})
