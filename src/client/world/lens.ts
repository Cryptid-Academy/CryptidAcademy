// The magnifying glass (the loupe upgrade; KJ, 27 Nov: switch it on and off, and make it nice to use). While it is out, every find within a
// few paces wears a little brass-ringed label: its picture and its name, popping up as you come close, with a ring on the ground. The same
// switch covers the hover words. It starts out each visit and is not saved. Pooled planes, moved from this system (never a Tween).
import { Billboard, BillboardMode, engine, Entity, Material, MeshRenderer, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import itemsJson from '../../../shared/data/items.json'
import { upgradeOf } from '../../../shared/upgrades'
import { ItemDef } from '../../../shared/types'
import { client, playerXZ } from '../state'
import { HIDDEN_Y } from '../greybox'
import { playSound } from '../sfx'

const items = itemsJson as unknown as ItemDef[]
const RANGE_M = 12
const TAGS = 6
const POP_S = 0.3
const SOUND_GAP_MS = 1500
const GOLD = Color3.create(0.98, 0.78, 0.3)
const hidden = Vector3.create(0, HIDDEN_Y, 0)

export type Find = { id: string; itemId: string; x: number; z: number }
const sources: { finds: () => Find[]; redraw: () => void }[] = []
// Each kind of ground find says where its own are, and redraws its hover words when the glass is switched.
export const addFinds = (finds: () => Find[], redraw: () => void) => void sources.push({ finds, redraw })

let out = true
export const lensOwned = () => !!upgradeOf(client.record, 'loupe')
export const lensOn = () => out && lensOwned()
export function toggleLens() {
  out = !out
  playSound(out ? 'clickD' : 'clickB')
  for (const s of sources) s.redraw()
}

type Tag = { root: Entity; plate: Entity; text: Entity; ring: Entity; id: string; t: number }
const tags: Tag[] = []
// mask: where the picture shows. A picture is its own mask only if it is white wherever it is solid: phones dim a mask by its colour, so
// the dark plate has a mask of its own (tools/lens_art.py).
const PLATE_MASK = 'assets/scene/Images/lensMask.png'
const cutout = (src: string, c: Color3, mask = src) => ({ texture: Material.Texture.Common({ src }), alphaTexture: Material.Texture.Common({ src: mask }), alphaTest: 0.5, diffuseColor: { ...c, a: 1 }, castShadows: false })

function plane(parent: Entity | undefined, position: Vector3, scale: Vector3): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position, scale })
  MeshRenderer.setPlane(e)
  return e
}

function buildTag(): Tag {
  const root = engine.addEntity()
  Transform.create(root, { position: hidden })
  Billboard.create(root, { billboardMode: BillboardMode.BM_Y })
  // The viewer is on the -Z side of a billboard: the plate (its picture painted on, tools/lens_art.py) behind the words.
  const plate = plane(root, Vector3.create(0, 0, 0.03), Vector3.create(1.9, 0.56, 1))
  const text = engine.addEntity()
  Transform.create(text, { parent: root, position: Vector3.create(0.22, 0, -0.03) })
  TextShape.create(text, { text: '', fontSize: 1.1, textColor: Color4.create(0.957, 0.918, 0.824, 1), textAlign: TextAlignMode.TAM_MIDDLE_CENTER, width: 1.25, height: 0.5, textWrapping: true })
  const ring = plane(undefined, hidden, Vector3.create(1, 1, 1))
  Material.setBasicMaterial(ring, cutout('assets/scene/Images/circleRing.png', GOLD))
  return { root, plate, text, ring, id: '', t: 0 }
}

function dress(tag: Tag, f: Find) {
  const item = items.find((i) => i.id === f.itemId)
  Material.setBasicMaterial(tag.plate, cutout(`assets/scene/Images/lens/${f.itemId}.png`, Color3.White(), PLATE_MASK))
  TextShape.getMutable(tag.text).text = item?.name ?? 'A find'
}

let soundAt = 0
let clock = 0
function step(dt: number) {
  clock += dt
  const me = playerXZ()
  const away = (f: Find) => (me ? Math.hypot(f.x - me.x, f.z - me.z) : Infinity)
  const near = lensOn() ? sources.flatMap((s) => s.finds()).filter((f) => away(f) <= RANGE_M).sort((a, b) => away(a) - away(b)).slice(0, TAGS) : []
  // A tag stays with its find while it is among the nearest; a free one takes a newcomer.
  for (const tag of tags) {
    if (tag.id && !near.some((f) => f.id === tag.id)) {
      tag.id = ''
      Transform.getMutable(tag.root).position = hidden
      Transform.getMutable(tag.ring).position = hidden
    }
  }
  for (const f of near) {
    let tag = tags.find((t) => t.id === f.id)
    if (!tag) {
      tag = tags.find((t) => !t.id)
      if (!tag) continue
      tag.id = f.id
      tag.t = 0
      dress(tag, f)
      if (Date.now() - soundAt > SOUND_GAP_MS) {
        soundAt = Date.now()
        playSound('tap')
      }
    }
    tag.t = Math.min(POP_S, tag.t + dt)
    const k = tag.t / POP_S
    const pop = k * (1 + 0.35 * Math.sin(Math.PI * k)) // a small overshoot as it opens
    Object.assign(Transform.getMutable(tag.root), { position: Vector3.create(f.x, 1.25 + Math.sin(clock * 2 + f.x) * 0.04, f.z), scale: Vector3.create(pop, pop, pop) })
    const r = (1 + 0.08 * Math.sin(clock * 3)) * k
    Object.assign(Transform.getMutable(tag.ring), { position: Vector3.create(f.x, 0.09, f.z), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(r, r, 1) })
  }
}

export function initLens() {
  for (let i = 0; i < TAGS; i++) tags.push(buildTag())
  engine.addSystem(step)
}
