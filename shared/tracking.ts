// Tracking v2 (KJ, 13 Nov: "make finding the creature the game"; v1, a trail of signs that revealed a creature when
// walked near, "didn't feel much different"). A new creature hides at a den: a few hiding spots around a waypoint of
// its trail, in one of which it hides. A trail of footprints leads to the den; which spot hides it cannot be told
// from the spots or the prints (KJ, 13 Nov), only a hunting companion sniffs it out. The server keeps the den and
// judges searches (src/server/state/rules.ts search); these pure helpers are shared.
import trackingJson from './data/tracking.json'
import { site } from './layout'
import { outOfPens } from './pens'
import { Den, PathDef, Spawn, Spot, TrackingConfig } from './types'

export const tracking = trackingJson as unknown as TrackingConfig

export type Sign = { x: number; z: number; yawDeg: number; age: number; drop: number } // age 0 = freshest (nearest the den)

// How wide a hiding spot is, from the width of the creature behind it. The screen draws it this wide and the server
// measures reach to its edge, so both read it here.
export const spotWidth = (bodyW: number, spot: number): number => Math.max(tracking.spotMinWidthM, bodyW * tracking.spotWidths[spot % tracking.spotWidths.length])

export const hiding = (s: Spawn | null | undefined): boolean => !!s?.den
// A trail whose time is up but which this screen still holds. Nothing of it is drawn or pointed at: its spots had shrunk to nothing while
// its prints could stay, a trail leading to no hiding place (KJ, 1 Dec).
export const ranOut = (s: Spawn | null | undefined, now: number): boolean => !!s?.den && s.hiddenUntil !== undefined && now >= s.hiddenUntil
const yawTo = (a: Spot, b: Spot) => (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI

export const denCentres = (spawns: Iterable<Spawn>): Spot[] => [...spawns].flatMap((s) => (s.den ? [denCentre(s.den)] : []))

// The waypoint a new den goes to: `wanted`, or else the next one along the path (wrapping) that stands tracking.denApartM from every
// other den in `taken`, so two creatures' hiding places never crowd each other (KJ, 29 Nov: they overlapped; paths share waypoints).
// If the path has no clear one, the one farthest from its nearest neighbour. Never the exit point.
export function denWaypoint(path: PathDef, wanted: number, taken: Spot[]): number {
  const n = path.points.length - 1
  const first = Math.min(wanted, n - 1)
  const order = Array.from({ length: n }, (_, i) => (first + i) % n)
  const room = (w: number) => taken.reduce((m, t) => Math.min(m, Math.hypot(t.x - path.points[w][0], t.z - path.points[w][1])), Infinity)
  return order.find((w) => room(w) >= tracking.denApartM) ?? order.reduce((best, w) => (room(w) > room(best) ? w : best))
}

// A den at (or near along the path, see denWaypoint) waypoint `waypoint`. The trail starts at `from`, or, for a creature that
// has just arrived, trailLengthM from the den toward the lawn's centre: out on the open lawn where players walk and
// can see it (playtest 13 Nov: started on the forest side, the signs were lost among the trees and in the fog).
export function makeDen(path: PathDef, waypoint: number, from: Spot | null, rand: () => number, lawnCentre: Spot, world: [number, number, number, number], taken: Spot[] = []): Den {
  const w = denWaypoint(path, waypoint, taken)
  const centre = { x: path.points[w][0], z: path.points[w][1] }
  const turn = rand() * Math.PI * 2
  const spots: Spot[] = []
  for (let i = 0; i < tracking.spots; i++) {
    const a = turn + (i / tracking.spots) * Math.PI * 2
    spots.push(outOfPens({ x: centre.x + Math.cos(a) * tracking.spotRadiusM, z: centre.z + Math.sin(a) * tracking.spotRadiusM }))
  }
  let start: Spot = from ?? centre
  if (!from) {
    const dx = centre.x - lawnCentre.x
    const dz = centre.z - lawnCentre.z
    const base = Math.atan2(dz, dx)
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi - 2, Math.max(lo + 2, v))
    // Toward the lawn's centre, but the Academy stands there (playtest 17 Nov: tracks ran through its walls): try that
    // line first, then turn it either way until the whole trail and its den clear the building.
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, Math.PI]) {
      const a = base + turn
      const cand = { x: clamp(centre.x - Math.cos(a) * tracking.trailLengthM, world[0], world[2]), z: clamp(centre.z - Math.sin(a) * tracking.trailLengthM, world[1], world[3]) }
      start = cand
      if (clearOfBuilding(cand, centre)) break
    }
  }
  return { spots, right: Math.floor(rand() * tracking.spots) % tracking.spots, from: start, waypoint: w, bolts: 0 }
}

// Whether the line a -> b stays tracking.buildingClearM outside the Academy's footprint, and out of every Sanctuary pen.
export function clearOfBuilding(a: Spot, b: Spot): boolean {
  const r = site.building
  if (!r) return true
  const m = tracking.buildingClearM
  for (let i = 0; i <= 40; i++) {
    const x = a.x + ((b.x - a.x) * i) / 40
    const z = a.z + ((b.z - a.z) * i) / 40
    if (x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m) return false
    if (site.sanctuaries?.some((p) => Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2)) return false
  }
  return true
}

export const denCentre = (d: Den): Spot => ({
  x: d.spots.reduce((n, s) => n + s.x, 0) / d.spots.length,
  z: d.spots.reduce((n, s) => n + s.z, 0) / d.spots.length
})

// The trail into a den, freshest first: evenly from its start to just short of the spots, every print facing on along
// the trail into the den (no print points at the right spot: that would give it away).
export function denSigns(d: Den): Sign[] {
  const c = denCentre(d)
  const len = Math.hypot(c.x - d.from.x, c.z - d.from.z) || 1
  const stop = Math.max(0, len - tracking.spotRadiusM - 1.5)
  const out: Sign[] = []
  for (let k = tracking.signs - 1, age = 0; k >= 0; k--, age++) {
    const t = tracking.signs === 1 ? stop / len : ((k / (tracking.signs - 1)) * stop) / len
    const p = { x: d.from.x + (c.x - d.from.x) * t, z: d.from.z + (c.z - d.from.z) * t }
    out.push({ ...p, yawDeg: yawTo(d.from, c), age, drop: k })
  }
  return out
}

// Whether hiding spot `spot` is rustling now. Every spot rustles in turn, so the rustle is atmosphere, not a clue: which
// spot hides the creature cannot be read from it (KJ, 13 Nov: "make it so we can't tell which hiding spot is the right
// one"). On server time, so every player sees the same rustles. foggy: less often.
export function twitching(now: number, foggy: boolean, spot: number): boolean {
  const every = (foggy ? tracking.fogTwitchEverySeconds : tracking.twitchEverySeconds) * 1000
  return (now + (spot * every) / tracking.spots) % every < 450
}
