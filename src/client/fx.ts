// Magic for things appearing, leaving and being won (KJ, 24 Nov): soft puffs when a creature appears or slips away, a pulse of gold
// motes and a ground ring when one is befriended, a small puff when a sample or bait is picked, and slow ambient glints (patches, rare
// creatures, hiding places). KJ's FX rules apply: few BIG soft glints with free motion, never many tiny additive sparks. The scene's
// emitter budget is about 8, so everything is pooled: BURST_POOL one-shot emitters (world space, parked when idle) and AMBIENT_POOL
// emitters handed each half second to the nearest sources to the player, like mutationFx. Rings are flat alpha-tested planes, never
// per-frame material rewrites (that flickered).
import { engine, Entity, Material, MeshRenderer, ParticleSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { HIDDEN_Y, hue } from './greybox'
import { playerXZ } from './state'

const v = Vector3.create
const BURST_POOL = 3
const AMBIENT_POOL = 2
const RING_POOL = 2
const AMBIENT_RANGE_M = 30
const SOFT = { src: 'assets/scene/Images/mist.png' }
const WORLD_SPACE = 1 as never // ParticleSystem simulation space: particles stay where they were emitted

export type BurstKind = 'appear' | 'vanish' | 'befriend' | 'pick' | 'like' | 'dislike'
const BURSTS: Record<BurstKind, { rate: number; secs: number; life: number; size: [number, number]; speed: [number, number]; gravity: number; radius: number; end: number }> = {
  appear: { rate: 26, secs: 0.35, life: 1.4, size: [0.35, 0.7], speed: [0.2, 0.6], gravity: -0.15, radius: 0.5, end: 0.4 },
  vanish: { rate: 22, secs: 0.4, life: 1.8, size: [0.5, 0.95], speed: [0.1, 0.4], gravity: -0.05, radius: 0.6, end: 0.2 },
  befriend: { rate: 34, secs: 0.9, life: 2.2, size: [0.22, 0.45], speed: [0.5, 1.2], gravity: -0.55, radius: 0.9, end: 0.2 },
  like: { rate: 26, secs: 0.5, life: 1.8, size: [0.3, 0.55], speed: [0.3, 0.8], gravity: -0.35, radius: 0.4, end: 0.3 }, // a warm answer: a rising pink glow
  dislike: { rate: 20, secs: 0.5, life: 1.6, size: [0.35, 0.6], speed: [0.1, 0.4], gravity: 0.25, radius: 0.5, end: 0.5 }, // a cold one: a blue puff that sinks
  pick: { rate: 16, secs: 0.2, life: 1, size: [0.18, 0.34], speed: [0.2, 0.5], gravity: -0.2, radius: 0.25, end: 0.3 }
}

const bursts: { e: Entity; busyUntil: number; stopAt: number }[] = []
export function fxBurst(kind: BurstKind, x: number, y: number, z: number, color: Color4 = Color4.White()) {
  const now = Date.now()
  const slot = bursts.find((b) => now >= b.busyUntil) ?? bursts.reduce((a, b) => (a.busyUntil < b.busyUntil ? a : b)) // all busy: take the oldest
  const k = BURSTS[kind]
  Transform.getMutable(slot.e).position = v(x, y, z)
  const ps = ParticleSystem.getMutable(slot.e)
  ps.shape = ParticleSystem.Shape.Sphere({ radius: k.radius })
  ps.rate = k.rate
  ps.lifetime = k.life
  ps.gravity = k.gravity
  ps.initialSize = { start: k.size[0], end: k.size[1] }
  ps.sizeOverTime = { start: 1, end: k.end }
  ps.initialVelocitySpeed = { start: k.speed[0], end: k.speed[1] }
  ps.initialColor = { start: Color4.create(color.r, color.g, color.b, 0.85), end: Color4.create(color.r, color.g, color.b, 0.55) }
  ps.active = true
  slot.stopAt = now + k.secs * 1000
  slot.busyUntil = slot.stopAt + k.life * 1000
}

// A ring that opens on the ground and shrinks away (befriending).
const rings: { e: Entity; at: number; x: number; z: number; r: number }[] = []
export function fxRing(x: number, z: number, radius = 3.2) {
  const slot = rings.find((r) => r.at === 0) ?? rings[0]
  slot.at = Date.now()
  slot.x = x
  slot.z = z
  slot.r = radius
}

// Ambient sources: each module offers what is near; the closest few get an emitter.
export type Ambient = { x: number; y: number; z: number; kind: 'forage' | 'den' | 'gilded' | 'iridescent' | 'soaked'; color: Color4; radius: number }
const sources: (() => Ambient[])[] = []
export const addAmbientSource = (fn: () => Ambient[]) => sources.push(fn)
const PRIORITY = { iridescent: 0, gilded: 0, soaked: 1, den: 1, forage: 2 }
const ambient: { e: Entity; kind: string }[] = []
let since = 1
let tick = 0

function assignAmbient() {
  const me = playerXZ()
  const near = sources
    .flatMap((s) => s())
    .filter((a) => !me || Math.hypot(a.x - me.x, a.z - me.z) <= AMBIENT_RANGE_M)
    .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || (me ? Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z) : 0))
  tick++
  ambient.forEach((p, i) => {
    const a = near[i]
    const ps = ParticleSystem.getMutable(p.e)
    if (!a) {
      ps.active = false
      Transform.getMutable(p.e).position = v(0, HIDDEN_Y, 0)
      p.kind = ''
      return
    }
    Transform.getMutable(p.e).position = v(a.x, a.y, a.z)
    const col = a.kind === 'iridescent' ? hue(Date.now() + tick * 700) : a.color // the iridescent ones shift colour as they are re-aimed
    ps.shape = ParticleSystem.Shape.Sphere({ radius: a.radius })
    if (p.kind !== a.kind || a.kind === 'iridescent') {
      const gl = a.kind === 'forage' || a.kind === 'gilded' || a.kind === 'iridescent'
      ps.rate = a.kind === 'den' ? 2 : a.kind === 'soaked' ? 6 : gl ? 4 : 3
      ps.lifetime = a.kind === 'den' ? 4 : 3
      ps.gravity = a.kind === 'den' ? -0.01 : a.kind === 'soaked' ? 0.7 : -0.06 // drips fall
      ps.initialSize = a.kind === 'den' ? { start: 0.12, end: 0.2 } : { start: 0.1, end: 0.22 }
      ps.initialVelocitySpeed = a.kind === 'den' ? { start: 0.08, end: 0.3 } : { start: 0.04, end: 0.16 }
      ps.initialColor = { start: Color4.create(col.r, col.g, col.b, 0.8), end: Color4.create(col.r, col.g, col.b, 0.6) }
      p.kind = a.kind
    }
    ps.active = true
  })
}

function step(dt: number) {
  const now = Date.now()
  for (const b of bursts) {
    if (b.stopAt > 0 && now >= b.stopAt) {
      ParticleSystem.getMutable(b.e).active = false
      b.stopAt = 0
    }
    if (b.busyUntil > 0 && now >= b.busyUntil && Transform.get(b.e).position.y !== HIDDEN_Y) Transform.getMutable(b.e).position = v(0, HIDDEN_Y, 0)
  }
  for (const r of rings) {
    if (r.at === 0) continue
    const k = (now - r.at) / 1100
    const t = Transform.getMutable(r.e)
    if (k >= 1) {
      r.at = 0
      t.position = v(0, HIDDEN_Y, 0)
      continue
    }
    const open = k < 0.55 ? k / 0.55 : 1 // opens quickly, then thins away
    const size = r.r * (0.2 + 0.8 * (1 - (1 - open) * (1 - open))) * (k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45)
    t.position = v(r.x, 0.12, r.z)
    t.scale = v(Math.max(0.001, size), 1, Math.max(0.001, size))
  }
  since += dt
  if (since >= 0.5) {
    since = 0
    assignAmbient()
  }
}

export function initFx() {
  for (let i = 0; i < BURST_POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0) })
    ParticleSystem.create(e, {
      shape: ParticleSystem.Shape.Sphere({ radius: 0.5 }),
      rate: 20,
      maxParticles: 40,
      lifetime: 1.4,
      gravity: -0.1,
      initialSize: { start: 0.3, end: 0.6 },
      sizeOverTime: { start: 1, end: 0.3 },
      initialColor: { start: Color4.White(), end: Color4.White() },
      colorOverTime: { start: Color4.create(1, 1, 1, 0.9), end: Color4.create(1, 1, 1, 0) },
      texture: SOFT,
      simulationSpace: WORLD_SPACE,
      billboard: true,
      loop: true,
      active: false
    })
    bursts.push({ e, busyUntil: 0, stopAt: 0 })
  }
  for (let i = 0; i < AMBIENT_POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0) })
    ParticleSystem.create(e, {
      shape: ParticleSystem.Shape.Sphere({ radius: 1 }),
      rate: 3,
      maxParticles: 14,
      lifetime: 3,
      gravity: -0.05,
      initialVelocitySpeed: { start: 0.05, end: 0.15 },
      initialSize: { start: 0.1, end: 0.2 },
      sizeOverTime: { start: 1, end: 0.5 },
      initialColor: { start: Color4.White(), end: Color4.White() },
      colorOverTime: { start: Color4.create(1, 1, 1, 0.9), end: Color4.create(1, 1, 1, 0) },
      texture: SOFT,
      billboard: true,
      loop: true,
      active: false
    })
    ambient.push({ e, kind: '' })
  }
  for (let i = 0; i < RING_POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0), scale: v(0.001, 1, 0.001) })
    for (const flip of [90, -90]) {
      const face = engine.addEntity() // two planes back to back: a plane is only seen from its front
      Transform.create(face, { parent: e, rotation: Quaternion.fromEulerDegrees(flip, 0, 0) })
      MeshRenderer.setPlane(face)
      Material.setBasicMaterial(face, { texture: Material.Texture.Common({ src: 'assets/scene/Images/circleRing.png' }), alphaTexture: Material.Texture.Common({ src: 'assets/scene/Images/circleRing.png' }), alphaTest: 0.5, diffuseColor: Color4.create(1, 0.85, 0.4, 1) })
    }
    rings.push({ e, at: 0, x: 0, z: 0, r: 3 })
  }
  engine.addSystem(step)
}
