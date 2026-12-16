// Draws KJ's bait and sample models (shared/itemModels.ts) on an entity set aside for the model: scaled to fit and, with `centred`,
// stood so its middle is on the entity's origin (the stand-in flying to the satchel) instead of its foot. Returns false, and hides the entity, when the
// item has no model (the caller keeps its coloured block).
import { AssetLoad, engine, Entity, GltfContainer, GltfNodeModifiers, Transform } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { itemModel, itemModelIds, tieredModelIds } from '../../shared/itemModels'
import { hue } from './greybox'

const SPARE = Vector3.create(0, 0, 0)
const ONE = Vector3.create(1, 1, 1)

// An iridescent item cycles through colours like an iridescent creature (KJ, 2 Dec): its copy is baked pale with one material whose textures
// are also files beside it (tools/slim_glb.py --tier iridescent), and a moving hue is laid over them four times a second. The model holder has
// two children, so the iridescent copy keeps its override for good: an override is never taken off (taking one off a model still loading froze
// the scene, finish.ts).
const isRainbow = (src: string) => src.endsWith('_iridescent.glb')
const atlas = (src: string) => ({ base: src.replace(/\.glb$/, '.jpg'), normal: src.replace(/\.glb$/, '_normal.jpg') })
const parts = new Map<Entity, { plain: Entity; rainbow: Entity }>()
const rainbows = new Map<Entity, string>() // the rainbow child of each holder showing an iridescent item -> its model

function rainbowFinish(src: string, ms: number) {
  const c = hue(ms)
  const { base, normal } = atlas(src)
  return {
    material: {
      $case: 'pbr' as const,
      pbr: {
        texture: { tex: { $case: 'texture' as const, texture: { src: base } } },
        bumpTexture: { tex: { $case: 'texture' as const, texture: { src: normal } } },
        albedoColor: c,
        metallic: 0.3,
        roughness: 0.2,
        // a faint glow of its own texture, as every model has (KJ, 2 Dec: tools/slim_glb.py --emit 0.3), in the moving hue
        emissiveTexture: { tex: { $case: 'texture' as const, texture: { src: base } } },
        emissiveColor: Color3.create(c.r, c.g, c.b),
        emissiveIntensity: 0.3
      }
    }
  }
}
const tint = (e: Entity, src: string) => GltfNodeModifiers.createOrReplace(e, { modifiers: [{ path: '', material: rainbowFinish(src, Date.now()) }] })

let step = 0
function stepRainbows() {
  const now = Math.floor(Date.now() / 250)
  if (now === step) return
  step = now
  for (const [e, src] of rainbows) tint(e, src) // said again each step, so an override the explorer drops while loading comes back within 250 ms
}

// The atlas textures fetched up front: a texture first asked for by an override showed the model white while it downloaded (creatures, 24 Nov).
let started = false
function start() {
  if (started) return
  started = true
  const preload = engine.addEntity()
  const srcs = Array.from(new Set(tieredModelIds().map((id) => itemModel(`${id}_iridescent`)!.src)))
  // and the models themselves, every bait and sample in each finish (about 7 MB): a model first asked for when it appears showed as a black
  // slab until its textures arrived (KJ, 15 Dec: Coarse hair), as creatures showed white before they were fetched up front.
  const models = itemModelIds().flatMap((id) => [itemModel(id)!.src, ...(tieredModelIds().includes(id) ? [itemModel(`${id}_gilded`)!.src, itemModel(`${id}_iridescent`)!.src] : [])])
  AssetLoad.create(preload, { assets: [...new Set([...models, ...srcs.flatMap((s) => [atlas(s).base, atlas(s).normal])])] })
  engine.addSystem(stepRainbows)
}

export function newModelEntity(parent: Entity): Entity {
  start()
  const e = engine.addEntity()
  Transform.create(e, { parent, scale: SPARE })
  const plain = engine.addEntity()
  const rainbow = engine.addEntity()
  Transform.create(plain, { parent: e, scale: SPARE })
  Transform.create(rainbow, { parent: e, scale: SPARE })
  parts.set(e, { plain, rainbow })
  return e
}

// parentScale: the parent's own uniform scale, so the model comes out the same size in the world whichever entity holds it.
export function setItemModel(e: Entity, item: string | null, opts: { footY: number; centred?: boolean; parentScale?: number } = { footY: 0 }): boolean {
  const m = item ? itemModel(item) : null
  const t = Transform.getMutable(e)
  const { plain, rainbow } = parts.get(e)!
  if (!m) {
    t.scale = SPARE
    rainbows.delete(rainbow)
    return false
  }
  const iri = isRainbow(m.src)
  const on = iri ? rainbow : plain
  Transform.getMutable(on).scale = ONE
  Transform.getMutable(iri ? plain : rainbow).scale = SPARE
  if (GltfContainer.getOrNull(on)?.src !== m.src) GltfContainer.createOrReplace(on, { src: m.src })
  if (iri) {
    rainbows.set(rainbow, m.src)
    tint(rainbow, m.src)
  } else rainbows.delete(rainbow)
  const k = m.scale / (opts.parentScale ?? 1)
  t.scale = Vector3.create(k, k, k)
  // The model's own lowest point (baseM) goes to footY, or its middle to the origin: a model whose foot is below its origin no longer sinks.
  const foot = opts.centred ? -(m.heightM / 2) / (opts.parentScale ?? 1) : opts.footY
  t.position = Vector3.create(0, foot - m.baseM * k, 0)
  return true
}
