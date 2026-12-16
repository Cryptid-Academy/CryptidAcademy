// How fast the player is moving on the ground, in m/s over the last speedWindowS (shared/data/encounter.json), for the creep
// (creatures.ts) and the admin panel's "Your pace" readout, which is how creepMaxSpeed gets set from real walk/jog/run speeds
// on desktop and phones instead of a guess. Horizontal only (a jump is not running); a teleport or respawn is ignored.
import { engine, Transform } from '@dcl/sdk/ecs'
import encounterJson from '../../shared/data/encounter.json'

export const encounter = encounterJson as unknown as {
  alertRadiusM: number
  creepMaxSpeed: number
  speedWindowS: number
  startledRadiusM: number
  tiptoeRadiusM: number // jog off from here, wider than alertRadiusM so the player has slowed before it can notice
  tiptoeWalkMps: number
  startleGraceMs: number
  startledSeconds: number
  guidedStartledSeconds: number // shorter during guided onboarding: the first creature must not become a chore
}
const TELEPORT_MPS = 40
const samples: { t: number; x: number; z: number }[] = []
let speed = 0
let top = 0 // the fastest pace over the last PEAK_S, for reading off a run
let topAt = 0
const PEAK_S = 8

export const paceNow = () => speed
export const paceTop = () => (Date.now() - topAt < PEAK_S * 1000 ? top : speed)

function sample() {
  const p = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!p) return
  const now = Date.now()
  samples.push({ t: now, x: p.x, z: p.z })
  while (samples.length > 2 && now - samples[0].t > encounter.speedWindowS * 1000) samples.shift()
  const a = samples[0]
  const dt = (now - a.t) / 1000
  if (dt < 0.1) return
  const mps = Math.hypot(p.x - a.x, p.z - a.z) / dt
  if (mps > TELEPORT_MPS) {
    samples.length = 0
    speed = 0
    return
  }
  speed = mps
  if (mps >= top || now - topAt >= PEAK_S * 1000) {
    top = mps
    topAt = now
  }
}

export function initPace() {
  engine.addSystem(sample)
}
