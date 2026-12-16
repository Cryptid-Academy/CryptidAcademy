// The Academy's ambient scholars (shared/data/scholars.json): where one is at a time. Pure, so every client agrees.
import scholarsJson from './data/scholars.json'

export type Def = { id: string; name: string; body: 'female' | 'male'; wearables: string[]; skin: number[]; hair: number[]; mps: number; pauseS: number; offsetS: number; route: number[][] }
export const scholars = (scholarsJson as unknown as { scholars: Def[] }).scholars

// Where a scholar is at `t` seconds: stand pauseS at a waypoint, walk to the next, loop. Walked a lane's width beside the route (KJ, 25 Nov: a scholar and a
// creature overlapped, and two scholars shared a spot): the creatures walk the same lines, and each scholar keeps to its own side of them.
const LANE_M = 2.4
export function scholarAt(d: Def, t: number): { x: number; z: number; yawDeg: number; walking: boolean } {
  const p = scholarOnRoute(d, t)
  const lane = ([...d.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 2 === 0 ? 1 : -1) * LANE_M
  const a = (p.yawDeg * Math.PI) / 180
  return { ...p, x: p.x + Math.cos(a) * lane, z: p.z - Math.sin(a) * lane }
}
function scholarOnRoute(d: Def, t: number): { x: number; z: number; yawDeg: number; walking: boolean } {
  const r = d.route
  const legs = r.map((p, i) => Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]) / d.mps)
  const cycle = legs.reduce((a, b) => a + b + d.pauseS, 0)
  let u = (((t + d.offsetS) % cycle) + cycle) % cycle
  for (let i = 0; i < r.length; i++) {
    const a = r[i]
    const b = r[(i + 1) % r.length]
    const yawDeg = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI
    if (u < d.pauseS) return { x: a[0], z: a[1], yawDeg, walking: false }
    u -= d.pauseS
    if (u < legs[i]) {
      const f = u / legs[i]
      return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, yawDeg, walking: true }
    }
    u -= legs[i]
  }
  return { x: r[0][0], z: r[0][1], yawDeg: 0, walking: false }
}

