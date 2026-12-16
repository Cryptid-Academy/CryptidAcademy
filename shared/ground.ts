// Where the ground is, and keeping walkers out of the furniture (layout.json floors and solids). Pure.
import { site } from './layout'

export const groundY = (x: number, z: number) =>
  (site.floors ?? []).reduce((y, [x0, z0, x1, z1, top]) => (x >= x0 && x <= x1 && z >= z0 && z <= z1 ? Math.max(y, top) : y), 0)

// The nearest point outside every solid, for a walker BODY_M wide: an NPC slides along furniture instead of standing in it.
export const BODY_M = 0.35
export function pushOut(x: number, z: number): { x: number; z: number } {
  for (const [x0, z0, x1, z1] of site.solids ?? []) {
    const [l, r, b, t] = [x0 - BODY_M, x1 + BODY_M, z0 - BODY_M, z1 + BODY_M]
    if (x <= l || x >= r || z <= b || z >= t) continue
    const out = Math.min(x - l, r - x, z - b, t - z)
    if (out === x - l) x = l
    else if (out === r - x) x = r
    else if (out === z - b) z = b
    else z = t
  }
  return { x, z }
}

// The nearest point outside a circle: walkers keep out of a scene being played (client/stage.ts).
export function outOfCircle(x: number, z: number, c: { x: number; z: number; r: number }): { x: number; z: number } {
  const d = Math.hypot(x - c.x, z - c.z)
  if (d >= c.r) return { x, z }
  return d < 0.001 ? { x: c.x + c.r, z: c.z } : { x: c.x + ((x - c.x) / d) * c.r, z: c.z + ((z - c.z) / d) * c.r }
}
