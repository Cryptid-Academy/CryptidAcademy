// Greybox of the wilds (shared/wilds.ts, shared/data/wilds.json): each wild's ground, its trodden paths, den clearings
// and props from the shared seeded layout. Trees and pools are always drawn. Everything else is KJ's bush and rocks (14 Dec:
// no more blocks), loaded only within cull.clutterM of the player and re-checked when they cross into a new cull.cellM cell;
// what blocks the way keeps its invisible collider throughout. Game logic only reads the layout.
// Gates (phase 2): a wild this player has not opened (shared/wilds.ts wildOpen, by rank) is walled on every side that
// faces walkable ground: an invisible physics wall, for this player only (17 Nov: the mist cards were dropped, KJ found them
// ugly). Its gate sign says what opens it, and a notice repeats it when the player walks up to the wall. The walls are rebuilt when the set of locked wilds changes (a rank-up, admin New player).
import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Material, MeshCollider, MeshRenderer, TextShape, Transform, GltfContainer } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { WildDef, WildKindDef, WildProp } from '../../../shared/types'
import { gateText, lockedWildAt, wildLayouts, wildOpen, wildsConfig } from '../../../shared/wilds'
import { hexToColor } from '../greybox'
import { movePlayerTo } from '~system/RestrictedActions'
import { client, notify } from '../state'
import { worldRect } from '../../../shared/layout'
import { ROCKS } from './rockModels'

const v = Vector3.create

function setShape(e: Entity, shape: WildKindDef['shape']) {
  if (shape === 'box') MeshRenderer.setBox(e)
  else if (shape === 'sphere') MeshRenderer.setSphere(e)
  else MeshRenderer.setCylinder(e, 0.5, shape === 'cone' ? 0 : 0.5)
}

function setCollider(e: Entity, shape: WildKindDef['shape']) {
  if (shape === 'box') MeshCollider.setBox(e, ColliderLayer.CL_PHYSICS)
  else if (shape === 'sphere') MeshCollider.setSphere(e, ColliderLayer.CL_PHYSICS)
  else MeshCollider.setCylinder(e, 0.5, shape === 'cone' ? 0 : 0.5, ColliderLayer.CL_PHYSICS)
}

// A flat strip from a to b, just above the wild's ground.
function strip(a: [number, number], b: [number, number], width: number, y: number, color: string) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const e = engine.addEntity()
  Transform.create(e, {
    position: v((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2),
    rotation: Quaternion.fromEulerDegrees(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0),
    scale: v(width, 0.01, Math.hypot(dx, dz) + width) // overlap the joints
  })
  MeshRenderer.setBox(e)
  Material.setPbrMaterial(e, { albedoColor: hexToColor(color), roughness: 1, metallic: 0 })
}

// KJ's tree (14 Dec: in place of the pine cones), as tall as the cone was, but smaller by the World's edge: the explorer
// does not draw what hangs outside the scene. It is bumped into by its own trunk colliders.
function placeModel(p: WildProp, model: NonNullable<WildKindDef['model']>): Entity {
  const e = engine.addEntity()
  const [wx0, wz0, wx1, wz1] = worldRect
  const room = Math.min(p.x - wx0, wx1 - p.x, p.z - wz0, wz1 - p.z)
  const k = Math.min(p.h / model.heightM, room / model.reachM)
  Transform.create(e, { position: v(p.x, 0, p.z), rotation: Quaternion.fromEulerDegrees(0, p.yawDeg, 0), scale: v(k, k, k) })
  GltfContainer.create(e, { src: model.src, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS })
  return e
}

// A prop made of bush or rocks: a box the size the layout gives, standing on the ground, with one model fitted into it, or a
// row of them along a long one (walls, logs). The models come and go with the player; the collider stays.
function placeSkinned(p: WildProp, kind: WildKindDef, skin: NonNullable<WildKindDef['skin']>) {
  const box = engine.addEntity()
  const d = p.d
  Transform.create(box, { position: v(p.x, p.h / 2, p.z), rotation: Quaternion.fromEulerDegrees(0, p.yawDeg, 0), scale: v(p.w, p.h, d) })
  if (kind.collider) setCollider(box, kind.shape)
  const m = ROCKS[skin.model]
  const long = d > p.w ? 'z' : 'x'
  const n = skin.eachM ? Math.max(1, Math.round(Math.max(p.w, d) / skin.eachM)) : 1
  let parts: Entity[] = []
  clutter.push({
    x: p.x,
    z: p.z,
    shown: false,
    show: (near) => {
      for (const e of parts) engine.removeEntity(e)
      parts = []
      if (!near) return
      for (let i = 0; i < n; i++) {
        const e = engine.addEntity()
        const tall = n === 1 ? 1 : 0.7 + 0.3 * ((i * 7) % 3) * 0.5 // a row is not all one height
        const [kx, kz] = n === 1 ? [1, 1] : long === 'x' ? [1.2 / n, 2] : [2, 1.2 / n]
        const along = n === 1 ? 0 : -0.5 + (i + 0.5) / n
        const at = v((long === 'x' ? along : 0) - (m.cx * kx) / m.w, -0.5, (long === 'z' ? along : 0) - (m.cz * kz) / m.d)
        Transform.create(e, { parent: box, position: at, rotation: Quaternion.Identity(), scale: v(kx / m.w, tall / m.h, kz / m.d) })
        GltfContainer.create(e, { src: m.src, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
        parts.push(e)
      }
    }
  })
}

function placeProp(p: WildProp, kind: WildKindDef) {
  if (kind.model) return void placeModel(p, kind.model)
  if (kind.skin) return placeSkinned(p, kind, kind.skin)
  const e = engine.addEntity()
  const y = (kind.lift ?? 0) + p.h / 2 - (kind.sink ?? 0) * p.h
  Transform.create(e, { position: v(p.x, y, p.z), rotation: Quaternion.fromEulerDegrees(0, p.yawDeg, 0), scale: v(p.w, p.h, p.d) })
  setShape(e, kind.shape)
  Material.setPbrMaterial(e, { albedoColor: hexToColor(kind.color), roughness: 1, metallic: 0 })
}

type Clutter = { x: number; z: number; shown: boolean; show: (near: boolean) => void }
const clutter: Clutter[] = []
let cell = ''

function cull() {
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!me) return
  const { cellM, clutterM } = wildsConfig.cull
  const here = `${Math.floor(me.x / cellM)},${Math.floor(me.z / cellM)}`
  if (here === cell) return
  cell = here
  const r2 = clutterM * clutterM
  for (const c of clutter) {
    const near = (c.x - me.x) * (c.x - me.x) + (c.z - me.z) * (c.z - me.z) <= r2
    if (near === c.shown) continue
    c.shown = near
    c.show(near)
  }
}

export function buildWilds() {
  const { kinds, path, den } = wildsConfig
  const layouts = wildLayouts()
  wildsConfig.wilds.forEach((w, i) => {
    const lay = layouts[i]
    const [x0, z0, x1, z1] = w.rect
    const ground = engine.addEntity()
    Transform.create(ground, { position: v((x0 + x1) / 2, 0.058, (z0 + z1) / 2), scale: v(x1 - x0, 0.01, z1 - z0) })
    MeshRenderer.setBox(ground)
    Material.setPbrMaterial(ground, { albedoColor: hexToColor(w.ground), roughness: 1, metallic: 0 })
    for (const pts of lay.paths) for (let k = 1; k < pts.length; k++) strip(pts[k - 1], pts[k], path.widthM, 0.064, path.color)
    for (const d of lay.dens) {
      const e = engine.addEntity()
      Transform.create(e, { position: v(d[0], 0.061, d[1]), scale: v(den.clearM * 2, 0.01, den.clearM * 2) })
      MeshRenderer.setCylinder(e, 0.5, 0.5)
      Material.setPbrMaterial(e, { albedoColor: hexToColor(den.color), roughness: 1, metallic: 0 })
    }
    for (const p of lay.props) placeProp(p, kinds[p.kind])
    signs.set(w.id, gateSign(w))
  })
  engine.addSystem(cull)
  engine.addSystem(updateGates)
}

// ---------- Gates ----------
const SIGN_INK = Color4.create(0.95, 0.9, 0.78, 1)
const signs = new Map<string, Entity>()
let gateParts: Entity[] = []
let gateKey: string | null = null
let since = 1
let insideTicks = 0

function gateSign(w: WildDef): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: v(w.gate[0], wildsConfig.gates.signH, w.gate[1]) })
  TextShape.create(e, { text: w.name, fontSize: 2.2, textColor: SIGN_INK })
  Billboard.create(e, { billboardMode: BillboardMode.BM_Y })
  return e
}

// The runs of a locked wild's edge that face walkable ground: inside the World and not against another locked wild.
// Each side is cut exactly where the other locked wilds start and end (cutting it into fixed steps left a 4 m gap at
// a corner, where one step faced both the lawn and a locked wild). Each run: its two ends and the outward direction.
type Run = { a: [number, number]; b: [number, number]; n: [number, number] }
function exposedRuns(w: WildDef, locked: WildDef[]): Run[] {
  const [x0, z0, x1, z1] = w.rect
  const sides: Run[] = [
    { a: [x0, z0], b: [x1, z0], n: [0, -1] },
    { a: [x1, z0], b: [x1, z1], n: [1, 0] },
    { a: [x0, z1], b: [x1, z1], n: [0, 1] },
    { a: [x0, z0], b: [x0, z1], n: [-1, 0] }
  ]
  const others = locked.filter((o) => o !== w)
  const runs: Run[] = []
  for (const { a, b, n } of sides) {
    const k = a[0] === b[0] ? 1 : 0 // the coordinate that runs along this side
    const fixed = a[1 - k]
    const cuts = [a[k], b[k], ...others.flatMap((o) => [o.rect[k], o.rect[k + 2]]).filter((c) => c > a[k] && c < b[k])].sort((p, q) => p - q)
    const at = (along: number): [number, number] => (k === 0 ? [along, fixed] : [fixed, along])
    let start: number | null = null
    for (let i = 0; i < cuts.length - 1; i++) {
      const [ox, oz] = at((cuts[i] + cuts[i + 1]) / 2)
      const px = ox + n[0]
      const pz = oz + n[1]
      const open = px > worldRect[0] && pz > worldRect[1] && px < worldRect[2] && pz < worldRect[3] && !others.some((o) => inRect(o, px, pz))
      if (open && start === null) start = cuts[i]
      if (!open && start !== null) {
        runs.push({ a: at(start), b: at(cuts[i]), n })
        start = null
      }
    }
    if (start !== null) runs.push({ a: at(start), b: at(cuts[cuts.length - 1]), n })
  }
  return runs
}
const inRect = (o: WildDef, x: number, z: number) => x >= o.rect[0] && x <= o.rect[2] && z >= o.rect[1] && z <= o.rect[3]

function buildGates(locked: WildDef[], standingIn: WildDef | null) {
  for (const e of gateParts) engine.removeEntity(e)
  gateParts = []
  const { wallH, wallT } = wildsConfig.gates
  for (const w of locked) {
    for (const { a, b, n } of exposedRuns(w, locked)) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const yaw = (Math.atan2(n[0], n[1]) * 180) / Math.PI // faces the walkable side
      // No wall round the wild the player is standing in (admin New player out in the wilds): never trap anyone.
      // It walls itself once they step out.
      if (w === standingIn) continue
      const wall = engine.addEntity()
      Transform.create(wall, { position: v((a[0] + b[0]) / 2, wallH / 2, (a[1] + b[1]) / 2), rotation: Quaternion.fromEulerDegrees(0, yaw, 0), scale: v(len + wallT, wallH, wallT) })
      MeshCollider.setBox(wall, ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER) // both layers so the camera stops at it too
      gateParts.push(wall)
    }
  }
  for (const w of wildsConfig.wilds) {
    const sign = signs.get(w.id)
    if (sign) TextShape.getMutable(sign).text = wildOpen(client.record, w) ? w.name : gateText(wildsConfig.gates.locked, w)
  }
}

// Twice a second: rebuild the gates when what is locked, or where the player stands, changes.
const NEAR_WALL_M = 2.5 // this close to a closed wild's edge, a notice says what opens it (its wall is invisible)
const NOTE_EVERY_MS = 20_000
let lastNote = 0
function updateGates(dt: number) {
  since += dt
  if (since < 0.5) return
  since = 0
  const locked = wildsConfig.wilds.filter((w) => !wildOpen(client.record, w))
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  const standingIn = me ? lockedWildAt(client.record, me.x, me.z) : null
  if (me && !standingIn && Date.now() - lastNote > NOTE_EVERY_MS) {
    const near = locked.find((w) => me.x > w.rect[0] - NEAR_WALL_M && me.x < w.rect[2] + NEAR_WALL_M && me.z > w.rect[1] - NEAR_WALL_M && me.z < w.rect[3] + NEAR_WALL_M)
    if (near) {
      lastNote = Date.now()
      notify(gateText(wildsConfig.gates.refused, near))
    }
  }
  // A closed wild's wall can fail to hold (KJ, 25 Nov: a Field scholar walked into the Marsh on a phone). The wall is only the first line: anyone found inside a wild
  // that has not opened for them is turned back at its gate after two seconds. Admins are left alone (New player can stand in the wilds).
  if (standingIn && !client.isAdmin) {
    insideTicks++
    if (insideTicks >= 4 && me) {
      insideTicks = 0
      notify(gateText(wildsConfig.gates.refused, standingIn))
      movePlayerTo({ newRelativePosition: v(standingIn.gate[0], me.y + 0.3, standingIn.gate[1]) }).catch(() => undefined)
    }
  } else insideTicks = 0
  const key = `${locked.map((w) => w.id).join(',')}|${standingIn?.id ?? ''}`
  if (key === gateKey) return
  gateKey = key
  buildGates(locked, standingIn)
}
