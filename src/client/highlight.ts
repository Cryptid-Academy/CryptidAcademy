// The "this is the thing" marker (KJ, 18 Nov): when something is worth walking to (a hiding spot a companion points at, a forage
// find, a desk) it is lit, so players read at a glance where to go. Out on the grounds it is a slow column of soft golden mist
// (KJ, 25 Nov: a floor disc was "too obvious"); indoors the mist hung in the rooms, so there it is a thin glowing ring on the
// floor (KJ, 27 Nov). Pooled; one spot is lit at a time.
import { engine, Entity, Material, MeshRenderer, ParticleSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { site } from '../../shared/layout'
import { HIDDEN_Y } from './greybox'

const v = Vector3.create
let glow: Entity | null = null
let want: { x: number; z: number; r: number } | null = null

// Light a spot this frame (call every frame while it should show). r: the radius of the thing, in metres.
export function highlightAt(x: number, _y: number, z: number, r: number) {
  want = { x, z, r }
}

const WORLD_SPACE = 1 as never // ParticleSystem simulation space: particles stay where they were emitted
const RING_Y = 0.35 // well clear of the rug under Mr Quill (rug top 0.05, its glow 0.07). Still flickered at 0.12 and 0.22 (KJ, 15 and 23 Dec)
const FACE_GAP = 0.01 // between the ring's two faces: at the same height they can flicker against each other
let ring: Entity | null = null
let misting = false
let lastR = 0
let parkAt = 0

const indoors = (x: number, z: number) => {
  const b = site.building
  return !!b && x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]
}

function step() {
  if (!glow || !ring) return
  const inside = !!want && indoors(want.x, want.z)
  if (want && inside) {
    const width = Math.max(0.9, want.r * 1.8) // steady, not breathing (Dafne, 15 Dec: pulsing and too bright)
    const t = Transform.getMutable(ring)
    t.position = v(want.x, RING_Y, want.z)
    t.scale = v(width, width, width)
  } else Transform.getMutable(ring).position = v(0, HIDDEN_Y, 0)
  if (want && !inside) {
    misting = true
    Transform.getMutable(glow).position = v(want.x, 0.25, want.z)
    const ps = ParticleSystem.getMutable(glow)
    if (!ps.active) ps.active = true
    if (Math.abs(want.r - lastR) > 0.05) {
      lastR = want.r
      ps.shape = ParticleSystem.Shape.Sphere({ radius: Math.max(0.3, want.r * 0.9) })
    }
  } else if (misting) {
    misting = false
    ParticleSystem.getMutable(glow).active = false // the last puffs drift away; the emitter parks once they are gone
    parkAt = Date.now() + 3500
  } else if (parkAt > 0 && Date.now() >= parkAt) {
    parkAt = 0
    Transform.getMutable(glow).position = v(0, HIDDEN_Y, 0)
  }
  want = null
}

// The indoor ring: two flat planes back to back, a hair apart, unlit.
function makeRing(): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: v(0, HIDDEN_Y, 0) })
  const src = 'assets/scene/Images/circleRing.png'
  for (const flip of [90, -90]) {
    const face = engine.addEntity()
    Transform.create(face, { parent: e, position: v(0, flip > 0 ? FACE_GAP : 0, 0), rotation: Quaternion.fromEulerDegrees(flip, 0, 0) })
    MeshRenderer.setPlane(face)
    Material.setBasicMaterial(face, { texture: Material.Texture.Common({ src }), alphaTexture: Material.Texture.Common({ src }), alphaTest: 0.5, diffuseColor: Color4.create(0.6, 0.48, 0.22, 1), castShadows: false })
  }
  return e
}

export function initHighlight() {
  ring = makeRing()
  glow = engine.addEntity()
  Transform.create(glow, { position: v(0, HIDDEN_Y, 0) })
  ParticleSystem.create(glow, {
    shape: ParticleSystem.Shape.Sphere({ radius: 0.8 }),
    rate: 5,
    maxParticles: 16,
    lifetime: 3,
    gravity: -0.12,
    initialSize: { start: 0.5, end: 0.85 }, // smaller see-through puffs cost the graphics card less (KJ, 14 Dec)
    sizeOverTime: { start: 0.5, end: 1.3 },
    initialVelocitySpeed: { start: 0.05, end: 0.2 },
    initialColor: { start: Color4.create(1, 0.82, 0.38, 0.45), end: Color4.create(1, 0.9, 0.55, 0.36) },
    colorOverTime: { start: Color4.create(1, 0.85, 0.45, 0.4), end: Color4.create(1, 0.85, 0.45, 0) },
    texture: { src: 'assets/scene/Images/mist.png' },
    simulationSpace: WORLD_SPACE,
    billboard: true,
    loop: true,
    active: false
  })
  engine.addSystem(step)
}
