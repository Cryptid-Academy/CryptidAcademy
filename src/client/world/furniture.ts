// What you can bump into and sit on inside and around KJ's Academy model, which carries no colliders of its own
// (layout.json solids and seats; KJ, 14 Dec). Invisible boxes; tap a seat to sit, walk to get up.
import { ColliderLayer, engine, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import sitJson from '../../../shared/data/sit.json'
import { site } from '../../../shared/layout'
import { canSit } from '../../../shared/reach'
import { playBuiltInEmote, playSitEmote } from '../emote'
import { oncePerTap, playerXZ } from '../state'

const SIZE = { chair: [1.45, 1.05], bench: [1.4, 1.2], stool: [0.75, 0.75], floor: [0.75, 0.75] } as const // width, depth
const CAMERA_WALL_M = 3.5
const SETTLE_S = 0.4 // the emote starts once the move has landed, or the move cancels it
const RISEN_M = 1.2 // this far from the seat you have got up: it is solid again

let pending: { kind: keyof typeof sitJson.kinds; left: number } | null = null

// The seats and whether each can be tapped just now: its pointer layer (and so the "Sit" hint) is only there while canSit says
// so. A floor cushion is walked over, not bumped into.
type Tappable = { e: ReturnType<typeof engine.addEntity>; seat: NonNullable<typeof site.seats>[number]; on: boolean }
const tappable: Tappable[] = []
let sitting: Tappable | null = null // its box is not solid while you are on it: the pose sits inside it
let ledge: ReturnType<typeof engine.addEntity> | null = null // holds your feet at the pose's height
const LEDGE_M = 0.7
const CHECK_S = 0.2
let sinceCheck = 0
function setSeat(t: Tappable, on: boolean) {
  t.on = on
  const solid = t.seat.kind === 'floor' || t === sitting ? [] : [ColliderLayer.CL_PHYSICS]
  MeshCollider.setBox(t.e, on ? [ColliderLayer.CL_POINTER, ...solid] : solid.length > 0 ? solid : ColliderLayer.CL_NONE)
}
// Up again: the seat is solid and the ledge gone.
function stand() {
  if (!sitting) return
  const t = sitting
  sitting = null
  setSeat(t, t.on)
  if (ledge) MeshCollider.deleteFrom(ledge)
}
function checkSeats(dt: number) {
  sinceCheck += dt
  if (sinceCheck < CHECK_S) return
  sinceCheck = 0
  const me = playerXZ()
  if (!me) return
  if (sitting && !pending && Math.hypot(me.x - sitting.seat.x, me.z - sitting.seat.z) > RISEN_M) stand()
  for (const t of tappable) {
    const on = canSit(me, t.seat, site.nav?.walls ?? [])
    if (on !== t.on) setSeat(t, on)
  }
}

export function initFurniture() {
  // The lawn and the courtyard sit a few centimetres above the walked floor: without these your boots sank into them.
  for (const [x0, z0, x1, z1, top] of site.floors ?? []) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create((x0 + x1) / 2, top - 0.25, (z0 + z1) / 2), scale: Vector3.create(x1 - x0, 0.5, z1 - z0) })
    MeshCollider.setBox(e, [ColliderLayer.CL_PHYSICS])
  }
  ladder()
  ledge = engine.addEntity()
  Transform.create(ledge, { position: Vector3.create(0, -5, 0), scale: Vector3.create(LEDGE_M, 0.2, LEDGE_M) })
  for (const [x0, z0, x1, z1, h] of site.solids ?? []) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create((x0 + x1) / 2, h / 2, (z0 + z1) / 2), scale: Vector3.create(x1 - x0, h, z1 - z0) })
    // A wall (3.5 m or more) also carries CL_POINTER: the desktop camera only stops at physics AND pointer colliders (as in Clean The Club), so the
    // camera no longer swings through the library and wing walls (KJ, 15 Dec). Lower furniture stays physics-only so it never shadows a tap.
    MeshCollider.setBox(e, h >= CAMERA_WALL_M ? [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER] : [ColliderLayer.CL_PHYSICS])
  }
  for (const seat of site.seats ?? []) {
    const kind = sitJson.kinds[seat.kind]
    const [w, d] = SIZE[seat.kind]
    const h = seat.kind === 'chair' ? 1 : kind.topM
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(seat.x, h / 2, seat.z), rotation: Quaternion.fromEulerDegrees(0, seat.yawDeg, 0), scale: Vector3.create(w, h, d) })
    const t: Tappable = { e, seat, on: false }
    setSeat(t, false)
    tappable.push(t)
    const front = { x: Math.sin((seat.yawDeg * Math.PI) / 180), z: Math.cos((seat.yawDeg * Math.PI) / 180) }
    pointerEventsSystem.onPointerDown(
      { entity: e, opts: { button: InputAction.IA_POINTER, hoverText: 'Sit', maxDistance: 5, showFeedback: true } },
      oncePerTap(() => {
        const at = Vector3.create(seat.x + front.x * kind.outM, kind.upM + 0.05, seat.z + front.z * kind.outM)
        const look = Vector3.create(at.x + front.x * 3, at.y + 1, at.z + front.z * 3)
        stand()
        sitting = t
        setSeat(t, t.on)
        if (kind.upM > 0 && ledge) {
          Transform.getMutable(ledge).position = Vector3.create(at.x, kind.upM - 0.1, at.z)
          MeshCollider.setBox(ledge, [ColliderLayer.CL_PHYSICS])
        }
        void movePlayerTo({ newRelativePosition: at, avatarTarget: look }).catch(() => undefined)
        pending = { kind: seat.kind, left: SETTLE_S }
      })
    )
  }
  engine.addSystem(checkSeats)
  engine.addSystem((dt: number) => {
    if (!pending) return
    pending.left -= dt
    if (pending.left > 0) return
    const kind = sitJson.kinds[pending.kind]
    if ('emotes' in kind) playBuiltInEmote(kind.emotes[Math.floor(Math.random() * kind.emotes.length)])
    else playSitEmote(kind.src)
    pending = null
  })
}

// The library ladder (KJ, 14 Dec: no click, "regular ramp collider"): a thin solid slab laid along it, foot to top.
function ladder() {
  const at = site.ladder
  if (!at) return
  const run = at.topX - at.footX
  const e = engine.addEntity()
  Transform.create(e, {
    position: Vector3.create((at.footX + at.topX) / 2, at.topY / 2, at.z),
    rotation: Quaternion.fromEulerDegrees(0, 0, (-Math.atan2(run, at.topY) * 180) / Math.PI),
    scale: Vector3.create(0.1, Math.hypot(run, at.topY), 1)
  })
  MeshCollider.setBox(e, [ColliderLayer.CL_PHYSICS])
}
