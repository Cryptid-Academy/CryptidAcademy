// Admin gallery: every creature with a model, once per rarity tier, standing still on the lawn south of the Academy to look at.
// Client-only (no server state, no taps). Toggled from the admin board. Two looks to compare:
//  - plain: the model's own material (normal), SDK PBR gold / rainbow override for gilded / iridescent (GltfNodeModifiers, path '').
//  - toon: the SDK has no custom shaders, so the toon look is built from parts: a posterised copy of the model's colour texture
//    (assets/.../Creatures/toon/<Name>_toon.jpg, made by tools/toon.py) on an UNLIT material (flat, no scene shading),
//    tier tints multiplied over it, and a black outline shell (<Name>_outline.glb: the mesh pushed out along its normals with the
//    triangle winding reversed, so only its back faces show) around it.
import { Animator, Billboard, BillboardMode, engine, Entity, GltfContainer, GltfNodeModifiers, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import creaturesJson from '../../../shared/data/creatures.json'
import { site } from '../../../shared/layout'
import { CreatureDef, Rarity } from '../../../shared/types'
import { GOLD, hideAura, hue, modelFinish, makeAura, setAura, tierWord } from '../greybox'

const TIERS: Rarity[] = ['normal', 'gilded', 'iridescent']
const CLIP_S = 3 // each clip plays this long, then the next
const BIG = 3.5 // the gallery shows them this much larger than life, to examine
const SPACING_M = 5 * BIG
const ROW_M = 8 * BIG
const FROM_SPAWN_M = 32 // south of the spawn, out on the lawn
const TOON_DIR = 'assets/scene/Models/Creatures/toon'
const defs = (creaturesJson as unknown as CreatureDef[]).filter((c) => c.model.glb)

interface Stand { def: CreatureDef; root: Entity; skin: Entity; outline: Entity | null; label: Entity; aura: Entity; clips: string[]; rarity: Rarity }
let stands: Stand[] = []
let shown = false
let toon = false
let clock = 0
let lastStep = 0

const tintOf = (rarity: Rarity, ms: number) => (rarity === 'iridescent' ? hue(ms) : rarity === 'gilded' ? GOLD : Color4.White())

// The material for a stand's model right now (undefined = leave the model's own).
function modifierFor(s: Stand, ms: number) {
  if (toon) return { path: '', material: { material: { $case: 'unlit' as const, unlit: { texture: Material_tex(`${TOON_DIR}/${s.def.name}_toon.jpg`), diffuseColor: tintOf(s.rarity, ms) } } } }
  const fin = modelFinish(s.rarity, ms)
  return fin ? { path: '', material: fin } : undefined
}
const Material_tex = (src: string) => ({ tex: { $case: 'texture' as const, texture: { src } } })

function look(s: Stand, ms: number) {
  const m = modifierFor(s, ms)
  if (m) GltfNodeModifiers.createOrReplace(s.skin, { modifiers: [m] })
  else GltfNodeModifiers.deleteFrom(s.skin)
}

function setOutline(s: Stand, on: boolean) {
  if (on && !s.outline) {
    const glb = s.def.model.glb!
    const o = engine.addEntity()
    const k = (s.def.model.greybox.scale[1] / glb.nativeHeightM) * BIG
    Transform.create(o, { parent: s.root, scale: Vector3.create(k, k, k), rotation: Quaternion.fromEulerDegrees(0, (glb.yawDeg ?? 0) + 180, 0) })
    GltfContainer.create(o, { src: `${TOON_DIR}/${s.def.name}_outline.glb` })
    Animator.create(o, { states: s.clips.map((clip) => ({ clip, playing: false, loop: true })) })
    GltfNodeModifiers.create(o, { modifiers: [{ path: '', castShadows: false, material: { material: { $case: 'unlit', unlit: { diffuseColor: Color4.create(0.05, 0.03, 0.03, 1) } } } }] })
    s.outline = o
  } else if (!on && s.outline) {
    const o = s.outline
    s.outline = null
    GltfNodeModifiers.deleteFrom(o) // first; the model goes a moment later (see toggleGallery)
    let wait = 0.6
    const id = `outline-${o}`
    engine.addSystem((dt: number) => {
      wait -= dt
      if (wait > 0) return
      engine.removeSystem(id)
      engine.removeEntity(o)
    }, 0, id)
  }
}

function build() {
  defs.forEach((def, row) => {
    const glb = def.model.glb!
    const clips = [...new Set(Object.values(glb.anim))]
    TIERS.forEach((rarity, i) => {
      const at = Vector3.create(site.spawn.x + (i - 1) * SPACING_M, 0, site.spawn.z - FROM_SPAWN_M - row * ROW_M)
      const root = engine.addEntity()
      Transform.create(root, { position: at })
      const k = (def.model.greybox.scale[1] / glb.nativeHeightM) * BIG
      const skin = engine.addEntity()
      Transform.create(skin, { parent: root, scale: Vector3.create(k, k, k), rotation: Quaternion.fromEulerDegrees(0, (glb.yawDeg ?? 0) + 180, 0) }) // facing the Academy (north is +z; yaw 180 faces south, so turn back)
      GltfContainer.create(skin, { src: glb.src })
      Animator.create(skin, { states: clips.map((clip) => ({ clip, playing: false, loop: true })) })
      const label = engine.addEntity()
      Transform.create(label, { parent: root, position: Vector3.create(0, (def.model.greybox.scale[1] + 0.7) * BIG, 0) })
      TextShape.create(label, { text: '', fontSize: 2, textColor: Color4.create(1, 0.96, 0.86, 1), outlineWidth: 0.2, outlineColor: Color4.create(0.12, 0.06, 0.04, 1) })
      Billboard.create(label, { billboardMode: BillboardMode.BM_Y })
      const aura = makeAura(root)
      setAura(aura, rarity, Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * 1.8 * BIG)
      const s: Stand = { def, root, skin, outline: null, label, aura, clips, rarity }
      look(s, Date.now())
      setOutline(s, toon)
      stands.push(s)
    })
  })
}

function cycle(dt: number) {
  clock += dt
  const ms = Date.now()
  const step = Math.floor(ms / 250) !== lastStep // the rainbow steps 4x a second, not every frame
  if (step) lastStep = Math.floor(ms / 250)
  const n = Math.floor(clock / CLIP_S)
  for (const s of stands) {
    const clip = s.clips[n % s.clips.length]
    for (const e of [s.skin, s.outline]) {
      if (!e) continue
      const a = Animator.getMutable(e)
      for (const st of a.states) st.playing = st.clip === clip
    }
    if (s.rarity === 'iridescent' && step) look(s, ms)
    TextShape.getMutable(s.label).text = `${tierWord(s.rarity)}${s.def.name}${toon ? ' (toon)' : ''}\n${clip}`
  }
}

export function toggleGallery(): boolean {
  shown = !shown
  if (shown) {
    build()
    clock = 0
    engine.addSystem(cycle, 0, 'gallery')
  } else {
    engine.removeSystem('gallery')
    // Material overrides first, the models a moment later: removing a model that still has one throws inside the explorer.
    const going = stands
    stands = []
    for (const s of going) {
      hideAura(s.aura)
      GltfNodeModifiers.deleteFrom(s.skin)
      if (s.outline) GltfNodeModifiers.deleteFrom(s.outline)
    }
    let wait = 0.6
    engine.addSystem((dt: number) => {
      wait -= dt
      if (wait > 0) return
      engine.removeSystem('gallery-remove')
      for (const s of going) engine.removeEntityWithChildren(s.root)
    }, 0, 'gallery-remove')
  }
  return shown
}
// Swap every stand between the plain and the toon look.
export function toggleToon(): boolean {
  toon = !toon
  for (const s of stands) {
    look(s, Date.now())
    setOutline(s, toon)
  }
  return toon
}
export const galleryShown = () => shown
export const toonOn = () => toon
