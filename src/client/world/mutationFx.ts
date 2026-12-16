// Low-budget particles for mutated Sanctuary residents (KJ, 17 Nov: "low budget particle effects"). Mutations carry an `fx`
// block (shared/data/sanctuary.json). The scene's emitter budget is small (about 8 for phones), so only FX_POOL emitters
// exist: each half second they are handed to the mutated residents nearest the player within FX_RANGE_M, and the rest go dark.
import { engine, Entity, ParticleSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { mutationById } from '../../../shared/sanctuary'
import { HIDDEN_Y } from '../greybox'
import { playerXZ } from '../state'

const FX_POOL = 3
const FX_RANGE_M = 28
export type FxTarget = { x: number; y: number; z: number; mutation: string }

const pool: { e: Entity; mutation: string }[] = []
let targets: FxTarget[] = []
let since = 1

export const setFxTargets = (t: FxTarget[]) => (targets = t)

function assign() {
  const me = playerXZ()
  const ranked = targets
    .filter((t) => mutationById(t.mutation)?.fx && (!me || Math.hypot(t.x - me.x, t.z - me.z) <= FX_RANGE_M))
    .sort((a, b) => (me ? Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z) : 0))
  pool.forEach((p, i) => {
    const t = ranked[i]
    const ps = ParticleSystem.getMutable(p.e)
    if (!t) {
      ps.active = false
      Transform.getMutable(p.e).position = Vector3.create(0, HIDDEN_Y, 0)
      p.mutation = ''
      return
    }
    Transform.getMutable(p.e).position = Vector3.create(t.x, t.y, t.z)
    if (p.mutation !== t.mutation) {
      const fx = mutationById(t.mutation)!.fx!
      const [r, g, b] = fx.color
      ps.rate = fx.rate
      ps.lifetime = fx.life
      ps.gravity = fx.gravity
      ps.initialSize = { start: fx.size * 1.2, end: fx.size * 1.8 } // the glint fades out well inside its square
      ps.initialColor = { start: Color4.create(r, g, b, 0.85), end: Color4.create(r, g, b, 0.6) }
      p.mutation = t.mutation
    }
    ps.active = true
  })
}

export function initMutationFx() {
  for (let i = 0; i < FX_POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, HIDDEN_Y, 0) })
    ParticleSystem.create(e, {
      shape: ParticleSystem.Shape.Sphere({ radius: 0.7 }),
      rate: 3,
      maxParticles: 10,
      lifetime: 3,
      gravity: -0.05,
      initialVelocitySpeed: { start: 0.03, end: 0.12 },
      initialSize: { start: 0.12, end: 0.22 },
      texture: { src: 'assets/scene/Images/glint.png' },
      sizeOverTime: { start: 1, end: 0.4 },
      initialColor: { start: Color4.create(1, 1, 1, 0.8), end: Color4.create(1, 1, 1, 0.6) },
      colorOverTime: { start: Color4.create(1, 1, 1, 0.9), end: Color4.create(1, 1, 1, 0) },
      billboard: true,
      loop: true,
      active: false
    })
    pool.push({ e, mutation: '' })
  }
  engine.addSystem((dt: number) => {
    since += dt
    if (since < 0.5) return
    since = 0
    assign()
  })
}
