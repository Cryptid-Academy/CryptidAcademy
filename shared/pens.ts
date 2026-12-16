// The Sanctuary pens (layout.json sanctuaries) are the residents' ground: nothing wild is put down in one, and the goal arrows
// walk round them (KJ, 27 Nov). Pure: tested.
import { site } from './layout'

type Pt = { x: number; z: number }
export type Rect = [number, number, number, number] // x0, z0, x1, z1

export const penRects = (marginM = 0): Rect[] => (site.sanctuaries ?? []).map((p) => [p.x - p.w / 2 - marginM, p.z - p.d / 2 - marginM, p.x + p.w / 2 + marginM, p.z + p.d / 2 + marginM])

export const within = (p: Pt, r: Rect) => p.x > r[0] && p.x < r[2] && p.z > r[1] && p.z < r[3]

// The point itself, or the nearest one marginM clear of the pen it was in.
export function outOfPens(p: Pt, marginM = 1): Pt {
  const r = penRects(marginM).find((rect) => within(p, rect))
  if (!r) return p
  const exits: [number, Pt][] = [[p.x - r[0], { x: r[0], z: p.z }], [r[2] - p.x, { x: r[2], z: p.z }], [p.z - r[1], { x: p.x, z: r[1] }], [r[3] - p.z, { x: p.x, z: r[3] }]]
  return exits.reduce((best, e) => (e[0] < best[0] ? e : best))[1]
}
