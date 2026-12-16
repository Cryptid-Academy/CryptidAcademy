// The scent trail (KJ, 25 Nov: the sniff-out beat was anticlimactic): pale wisps drift off the companion toward the hiding spot, thicker
// the nearer the player is. One pooled emitter that sweeps along the line from the companion to the spot while a scent is wanted; the
// particles stay where they were emitted (world space), so the sweep leaves a faint trail to follow.
import { engine, Entity, ParticleSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { HIDDEN_Y } from './greybox'

const v = Vector3.create
const WORLD_SPACE = 1 as never // ParticleSystem simulation space: particles stay where they were emitted
const SWEEP_S = 2.2 // one pass from the companion to the spot
const PARK_MS = 3500
let wisp: Entity | null = null
let want: { from: { x: number; z: number }; to: { x: number; z: number }; warm: number } | null = null
let on = false
let parkAt = 0

// Call every frame while a scent is on. warm: 0 (far) to 1 (right at it).
export function scentTrail(from: { x: number; z: number }, to: { x: number; z: number }, warm: number) {
  want = { from, to, warm }
}

function step() {
  if (!wisp) return
  if (want) {
    const f = (Date.now() / 1000 / SWEEP_S) % 1
    Transform.getMutable(wisp).position = v(want.from.x + (want.to.x - want.from.x) * f, 0.5, want.from.z + (want.to.z - want.from.z) * f)
    const ps = ParticleSystem.getMutable(wisp)
    ps.rate = 5 + 14 * want.warm
    if (!on) {
      on = true
      ps.active = true
    }
  } else if (on) {
    on = false
    ParticleSystem.getMutable(wisp).active = false
    parkAt = Date.now() + PARK_MS
  } else if (parkAt > 0 && Date.now() >= parkAt) {
    parkAt = 0
    Transform.getMutable(wisp).position = v(0, HIDDEN_Y, 0)
  }
  want = null
}

export function initScentWisps() {
  wisp = engine.addEntity()
  Transform.create(wisp, { position: v(0, HIDDEN_Y, 0) })
  ParticleSystem.create(wisp, {
    shape: ParticleSystem.Shape.Sphere({ radius: 0.25 }),
    rate: 10,
    maxParticles: 40,
    lifetime: 2.6,
    gravity: -0.15,
    initialSize: { start: 0.35, end: 0.5 },
    sizeOverTime: { start: 0.6, end: 1.2 },
    initialVelocitySpeed: { start: 0.05, end: 0.25 },
    initialColor: { start: Color4.create(0.85, 1, 0.9, 0.5), end: Color4.create(1, 0.95, 0.7, 0.45) },
    colorOverTime: { start: Color4.create(0.9, 1, 0.9, 0.55), end: Color4.create(0.9, 1, 0.9, 0) },
    texture: { src: 'assets/scene/Images/mist.png' },
    simulationSpace: WORLD_SPACE,
    billboard: true,
    loop: true,
    active: false
  })
  engine.addSystem(step)
}
