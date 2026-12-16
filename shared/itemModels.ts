// KJ's 3D models for bait and samples (shared/data/itemModels.json). Pure: the client draws them, the tests check the files exist.
import json from './data/itemModels.json'

export interface ItemModel {
  src: string
  nativeM: number
  heightM: number
  baseM: number // the model's lowest point in its own units (0: it stands on its origin)
  scale: number // uniform scale that makes the model heightM tall
}
const models = json.models as Record<string, { src: string; nativeM: number; heightM: number; baseM?: number; tiers?: boolean }>

export const plainItemId = (id: string) => id.replace(/_(gilded|iridescent)$/, '')
const tierOf = (id: string) => /_(gilded|iridescent)$/.exec(id)?.[1] ?? null

// A gilded or iridescent item wears its plain item's model, baked in its tier's finish (KJ, 2 Dec: tools/slim_glb.py --tier writes X_gilded.glb, X_iridescent.glb).
export function itemModel(id: string): ItemModel | null {
  const own = models[id]
  const m = own ?? models[plainItemId(id)]
  if (!m) return null
  const tier = own ? null : tierOf(id)
  return { src: tier ? m.src.replace(/\.glb$/, `_${tier}.glb`) : m.src, nativeM: m.nativeM, heightM: m.heightM, baseM: m.baseM ?? 0, scale: m.heightM / m.nativeM }
}
export const itemModelIds = () => Object.keys(models)
export const tieredModelIds = () => itemModelIds().filter((id) => models[id].tiers !== false)
