// Deterministic creature motion, shared by server and client. Every client computes the same pose from the
// spawn's path and server timestamps, so movement needs no per-frame network traffic.
// Patrol: walk points[0..n-2] forward then back, pausing at each waypoint. After expiresAt: walk straight to
// the exit point (points[n-1]) and leave.
import { CreatureDef, PathDef } from './types'

export interface Pose {
  x: number
  z: number
  yawDeg: number // rotation about Y; 0 faces +Z
  leaving: boolean
}

export interface MotionInput {
  path: PathDef
  walkSpeed: number
  pauseSeconds: number
  spawnedAt: number // ms
  expiresAt: number // ms
  exitSpeed?: number // m/s once it is leaving (a bolting one is faster than its patrol walk; the patrol itself is unchanged)
  startS?: number // seconds into its patrol at spawnedAt: one found at a later waypoint walks on from there
  holds?: [number, number][] // [from, to] ms: it stands still while a scholar interacts with it (KJ, 25 Nov: it walked off mid-offer). Only before expiresAt.
}

type Pt = [number, number]

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1])
const yaw = (a: Pt, b: Pt) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI
const lerp = (a: Pt, b: Pt, f: number): Pt => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]

// Waypoints of one full patrol cycle: P0, P1 .. Pm, Pm-1 .. P1 (and back to P0).
function patrolLegs(path: PathDef): [Pt, Pt][] {
  const patrol = path.points.slice(0, -1)
  const order = [...patrol, ...patrol.slice(1, -1).reverse(), patrol[0]]
  const legs: [Pt, Pt][] = []
  for (let i = 0; i < order.length - 1; i++) legs.push([order[i], order[i + 1]])
  return legs
}

function patrolPose(m: MotionInput, seconds: number): Pose {
  const legs = patrolLegs(m.path)
  const cycle = legs.reduce((s, [a, b]) => s + dist(a, b) / m.walkSpeed + m.pauseSeconds, 0)
  let t = cycle > 0 ? (seconds + (m.startS ?? 0)) % cycle : 0
  for (const [a, b] of legs) {
    const walk = dist(a, b) / m.walkSpeed
    if (t < walk) {
      const [x, z] = lerp(a, b, t / walk)
      return { x, z, yawDeg: yaw(a, b), leaving: false }
    }
    t -= walk
    if (t < m.pauseSeconds) return { x: b[0], z: b[1], yawDeg: yaw(a, b), leaving: false }
    t -= m.pauseSeconds
  }
  const [a, b] = legs[legs.length - 1]
  return { x: b[0], z: b[1], yawDeg: yaw(a, b), leaving: false }
}

// How far into the patrol (seconds) a creature is when it sets off from waypoint `w`.
export const secondsToWaypoint = (path: PathDef, walkSpeed: number, pauseSeconds: number, w: number): number =>
  patrolLegs(path).slice(0, w).reduce((s, [a, b]) => s + dist(a, b) / walkSpeed + pauseSeconds, 0)

// Milliseconds spent standing still before `nowMs`.
export function heldMs(holds: [number, number][] | undefined, nowMs: number): number {
  let h = 0
  for (const [a, b] of holds ?? []) if (nowMs > a) h += Math.min(nowMs, b) - a
  return h
}
export const FLEE_X = 3 // a creature that bolts runs this many times its walking pace
export const isHeld = (holds: [number, number][] | undefined, nowMs: number) => (holds ?? []).some(([a, b]) => nowMs >= a && nowMs < b)

export function poseAt(m: MotionInput, nowMs: number): Pose {
  // Time on the path stops while held; it does not matter after expiry (leaving is by the real clock from where it stood).
  const life = (m.expiresAt - m.spawnedAt - heldMs(m.holds, m.expiresAt)) / 1000
  if (nowMs < m.expiresAt) return patrolPose(m, Math.max(0, (nowMs - m.spawnedAt - heldMs(m.holds, nowMs)) / 1000))
  const t = life + (nowMs - m.expiresAt) / 1000
  const from = patrolPose(m, life)
  const start: Pt = [from.x, from.z]
  const exit = m.path.points[m.path.points.length - 1]
  const walk = dist(start, exit) / (m.exitSpeed ?? m.walkSpeed)
  const [x, z] = walk > 0 ? lerp(start, exit, Math.min(1, (t - life) / walk)) : exit
  return { x, z, yawDeg: walk > 0 ? yaw(start, exit) : from.yawDeg, leaving: true }
}

// When the creature reaches its exit after wandering off, in ms. The server ends the spawn here.
export function leavesAt(m: MotionInput): number {
  const from = patrolPose(m, (m.expiresAt - m.spawnedAt - heldMs(m.holds, m.expiresAt)) / 1000)
  const exit = m.path.points[m.path.points.length - 1]
  return m.expiresAt + (dist([from.x, from.z], exit) / (m.exitSpeed ?? m.walkSpeed)) * 1000
}

// A random point on a random patrol leg: where samples turn up, since creatures leave them along their routes.
export function pointOnPath(path: PathDef, rand: () => number): Pt {
  const legs = patrolLegs(path)
  const [a, b] = legs[Math.floor(rand() * legs.length)]
  return lerp(a, b, rand())
}

// Motion input for a live spawn, looked up from the data tables. Null if the spawn names an unknown path or creature.
export function spawnMotion(
  spawn: { creature: string; pathId: string; spawnedAt: number; expiresAt: number; startS?: number; holds?: [number, number][]; fled?: boolean },
  creatures: { id: string; walkSpeed: number; pauseSeconds: number }[],
  paths: PathDef[]
): MotionInput | null {
  const c = creatures.find((d) => d.id === spawn.creature)
  const path = paths.find((p) => p.id === spawn.pathId)
  if (!c || !path) return null
  return { path, walkSpeed: c.walkSpeed, pauseSeconds: c.pauseSeconds, spawnedAt: spawn.spawnedAt, expiresAt: spawn.expiresAt, startS: spawn.startS, holds: spawn.holds, exitSpeed: spawn.fled ? c.walkSpeed * FLEE_X : undefined }
}

// Size from weight: sizeByWeight.minScale at weightKg.min, maxScale at weightKg.max, linear between.
export function scaleForWeight(def: CreatureDef, kg: number): number {
  const { min, max } = def.weightKg
  const t = max > min ? Math.max(0, (kg - min) / (max - min)) : 0.5 // no upper clamp: a Grand Hunt beast is heavier than any ordinary one, and bigger
  return def.sizeByWeight.minScale + t * (def.sizeByWeight.maxScale - def.sizeByWeight.minScale)
}

// The weight that makes a creature `k` times its biggest ordinary size (the Grand Hunt beast; KJ, 18 Nov: at least 2x).
export function weightForBigness(def: CreatureDef, k: number): number {
  const { min, max } = def.weightKg
  const { minScale, maxScale } = def.sizeByWeight
  const t = maxScale > minScale ? (k * maxScale - minScale) / (maxScale - minScale) : 1
  return Math.round(min + t * (max - min))
}

// Half the creature's width at this weight. Reach to a creature is measured to its edge, not its centre: touching a
// three-man-sized Bigfoot left the player too far from its centre to offer bait (playtest 11 Nov).
export const bodyRadius = (def: CreatureDef, kg: number) => (def.model.greybox.scale[0] * scaleForWeight(def, kg)) / 2
