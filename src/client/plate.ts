// The Academy's nameplate (parchment pill, gold rim, ink name), drawn by us for players (ranks.ts) and NPCs (world/npcTag.ts),
// so everyone reads the same on every device.
import { Billboard, BillboardMode, engine, Entity, Material, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { settingsOf } from '../../shared/settings'
import { client } from './state'

export const nametagsShown = () => !settingsOf(client.record).hideNametags

// The Academy's UI theme (ui/kit.tsx): parchment plate, ink name, maroon title, gold rim
const NAME_COLOR = Color4.create(0.17, 0.11, 0.07, 1) // INK
const TITLE_COLOR = Color4.create(0.5, 0.12, 0.17, 1) // MAROON
const PAPER_RGB = Color4.create(0.94, 0.89, 0.78, 1)
const GOLD_RGB = Color4.create(0.82, 0.66, 0.3, 1)
const PILL_TEX = 'assets/scene/Images/plate_pill.png' // a white stadium in the middle 25% band of a square PNG; the tint colours it
const PILL_BAND = 0.25
const PILL_H = 0.3
const PILL_PER_CHAR = 0.052
const PILL_PAD = 0.16
const PLATE_Y = 0.1
const NAME_FONT = 0.95
const TITLE_FONT = 0.8
const REF_DIST_M = 6 // authored at this distance and scaled by the camera's, so the plate keeps a near-constant screen size
const SCALE_MIN = 0.7
const SCALE_MAX = 2.6
const FADE_START_M = 14
const FADE_END_M = 20

export type Plate = { carrier: Entity; rim: Entity; pill: Entity; nameT: Entity; titleT: Entity; fade: number; scale: number; applied: number }

// The plate's parts, under `root` (whatever the caller places: an avatar anchor, or an entity it moves itself).
export function buildPlate(root: Entity): Plate {
  const carrier = engine.addEntity()
  Transform.create(carrier, { parent: root, position: Vector3.create(0, PLATE_Y, 0) })
  Billboard.create(carrier, { billboardMode: BillboardMode.BM_ALL })
  const rim = engine.addEntity()
  Transform.create(rim, { parent: carrier, position: Vector3.create(0, 0, 0.004) })
  MeshRenderer.setPlane(rim)
  const pill = engine.addEntity()
  Transform.create(pill, { parent: carrier })
  MeshRenderer.setPlane(pill)
  const nameT = engine.addEntity()
  Transform.create(nameT, { parent: carrier, position: Vector3.create(0, 0.062, -0.012) })
  TextShape.create(nameT, { text: '', fontSize: NAME_FONT, textColor: NAME_COLOR, outlineColor: PAPER_RGB, outlineWidth: 0.06 })
  const titleT = engine.addEntity()
  Transform.create(titleT, { parent: carrier, position: Vector3.create(0, -0.075, -0.012) })
  TextShape.create(titleT, { text: '', fontSize: TITLE_FONT, textColor: TITLE_COLOR, outlineColor: PAPER_RGB, outlineWidth: 0.06 })
  return { carrier, rim, pill, nameT, titleT, fade: -1, scale: 1, applied: -1 }
}

export function destroyPlate(p: Plate) {
  for (const e of [p.rim, p.pill, p.nameT, p.titleT, p.carrier]) engine.removeEntity(e)
}

// Unlit, so no lantern or lamp can wash the plate out (KJ, 30 Nov). alphaTexture keeps the quad's clear corners clear.
function paintPlane(e: Entity, rgb: Color4, alpha: number) {
  const tex = Material.Texture.Common({ src: PILL_TEX })
  Material.setBasicMaterial(e, { texture: tex, alphaTexture: tex, alphaTest: 0.5, diffuseColor: Color4.create(rgb.r, rgb.g, rgb.b, alpha), castShadows: false })
}
const paintPill = (p: Plate, fade: number) => paintPlane(p.pill, PAPER_RGB, 0.96 * fade)
const paintRim = (p: Plate, fade: number) => paintPlane(p.rim, GOLD_RGB, fade)

export function renderPlate(p: Plate, name: string, title = '') {
  p.fade = -1 // repaint
  TextShape.getMutable(p.nameT).text = name
  const tt = TextShape.getMutable(p.titleT)
  tt.text = title.toUpperCase()
  const chars = Math.max(name.length, Math.round(title.length * 1.15))
  const w = PILL_PER_CHAR * chars + PILL_PAD
  const h = (title ? PILL_H : PILL_H * 0.6) / PILL_BAND
  Transform.getMutable(p.nameT).position = Vector3.create(0, title ? 0.062 : 0, -0.012) // one line sits in the middle
  Transform.getMutable(p.pill).scale = Vector3.create(w, h, 1)
  Transform.getMutable(p.rim).scale = Vector3.create(w + 0.05, h + 0.05 / PILL_BAND, 1) // the gold rim, behind the parchment
}

// Distance-compensated scale and a fade at range, like the explorer's own tag. `feet` is where the wearer stands.
export function applyDistance(p: Plate, feet: Vector3) {
  const cam = Transform.getOrNull(engine.CameraEntity)?.position
  if (!cam) return
  const dist = Math.hypot(cam.x - feet.x, cam.y - (feet.y + 2), cam.z - feet.z)
  const fade = dist <= FADE_START_M ? 1 : Math.max(0, 1 - (dist - FADE_START_M) / (FADE_END_M - FADE_START_M))
  p.scale = fade > 0.05 ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, dist / REF_DIST_M)) : 0 // gone at range, whatever the material makes of a faint alpha
  if (Math.abs(fade - p.fade) <= 0.03) return
  p.fade = fade
  paintPill(p, fade)
  paintRim(p, fade)
  const nt = TextShape.getMutable(p.nameT)
  nt.textColor = Color4.create(NAME_COLOR.r, NAME_COLOR.g, NAME_COLOR.b, fade)
  nt.outlineColor = Color4.create(PAPER_RGB.r, PAPER_RGB.g, PAPER_RGB.b, fade)
  TextShape.getMutable(p.titleT).textColor = Color4.create(TITLE_COLOR.r, TITLE_COLOR.g, TITLE_COLOR.b, fade)
}

// Only writes when the scale changed. `show` false hides it (photographs, a parked NPC).
export function applyScale(p: Plate, show: boolean) {
  const scale = show ? p.scale : 0
  if (Math.abs(scale - p.applied) < 0.001) return
  const ct = Transform.getMutableOrNull(p.carrier)
  if (!ct) return
  p.applied = scale
  ct.scale = Vector3.create(scale, scale, scale)
}
