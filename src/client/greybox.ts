// V0 greybox helpers: primitive shapes and flat colours from creatures.json. The V1 art pass swaps in model.glb.
import { rarityWord } from '../../shared/rarity'
import { albumCreatures, albumLooks, albumSrc } from '../../shared/album'
import { sanctuary } from '../../shared/sanctuary'
import { ColliderLayer, EasingFunction, engine, Entity, Material, MeshCollider, MeshRenderer, Transform, Tween } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { CreatureDef, MutationDef, Rarity } from '../../shared/types'

export const HIDDEN_Y = -50 // pooled entities park below the ground instead of being destroyed
export const SILHOUETTE = Color4.create(0.04, 0.04, 0.05, 1)

export function hexToColor(hex: string, alpha = 1): Color4 {
  return Color4.create(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, alpha)
}

// No capsule primitive in SDK7, so a capsule is drawn as a cylinder.
export function setGreyboxShape(e: Entity, shape: CreatureDef['model']['greybox']['shape'], collider?: ColliderLayer[]) {
  if (shape === 'box') {
    MeshRenderer.setBox(e)
    if (collider) MeshCollider.setBox(e, collider)
  } else if (shape === 'sphere') {
    MeshRenderer.setSphere(e)
    if (collider) MeshCollider.setSphere(e, collider)
  } else {
    // explicit radii: left undefined, the collider's cylinder radius is not guaranteed to match the renderer's (a thicket hiding spot had no pointer, KJ 24 Nov)
    MeshRenderer.setCylinder(e, 0.5, 0.5)
    if (collider) MeshCollider.setCylinder(e, 0.5, 0.5, collider)
  }
}

export const GOLD = Color4.create(0.95, 0.76, 0.3, 1)
const SHIMMER_S = 0.25 // iridescent colour steps this often
const SHIMMER_CYCLE_MS = 4000
const mix = (a: Color4, b: Color4, f: number) => Color4.create(a.r + (b.r - a.r) * f, a.g + (b.g - a.g) * f, a.b + (b.b - a.b) * f, 1)
const glow = (c: Color4) => Color3.create(c.r, c.g, c.b)

// A slow rainbow for iridescent specimens.
export function hue(ms: number): Color4 {
  const a = ((ms % SHIMMER_CYCLE_MS) / SHIMMER_CYCLE_MS) * Math.PI * 2
  return Color4.create(0.55 + 0.45 * Math.sin(a), 0.55 + 0.45 * Math.sin(a + 2.09), 0.55 + 0.45 * Math.sin(a + 4.19), 1)
}

// Veiled: a rare specimen this player cannot read yet. A dark solid silhouette with a pulsing glow in its tier's colour
// (gold, or the iridescent rainbow) and none of the creature's own colour, so only its outline and its tier give anything
// away. Never see-through (KJ, 17 Nov: the old haze, blended with the scene's fog, was invisible yet clickable).
function veil(e: Entity, rarity: Rarity, ms: number) {
  const pulse = 0.5 + 0.5 * Math.sin((ms / SHIMMER_CYCLE_MS) * Math.PI * 4)
  const c = rarity === 'iridescent' ? hue(ms) : GOLD
  Material.setPbrMaterial(e, {
    albedoColor: SILHOUETTE,
    emissiveColor: glow(c),
    emissiveIntensity: 0.25 + 0.55 * pulse,
    metallic: 0,
    roughness: 1
  })
}

function apply(e: Entity, color: Color4 | null, rarity: Rarity, veiled = false) {
  if (color && veiled && rarity !== 'normal') return veil(e, rarity, Date.now())
  if (!color) return Material.setBasicMaterial(e, { diffuseColor: SILHOUETTE })
  if (rarity === 'gilded') {
    return Material.setPbrMaterial(e, { albedoColor: mix(color, GOLD, 0.8), metallic: 0.3, roughness: 0.35, emissiveColor: glow(GOLD), emissiveIntensity: 0.7 })
  }
  if (rarity === 'iridescent') {
    const h = hue(Date.now())
    return Material.setPbrMaterial(e, { albedoColor: mix(color, h, 0.6), metallic: 0.3, roughness: 0.25, emissiveColor: glow(h), emissiveIntensity: 1.1 })
  }
  Material.setPbrMaterial(e, { albedoColor: color, roughness: 1, metallic: 0 })
}

// Iridescent and veiled entities keep shimmering on their own; one system steps them all.
const shimmering = new Map<Entity, { color: Color4; rarity: Rarity; veiled: boolean }>()
let shimmerFor = 0
let shimmerStarted = false
function shimmer(dt: number) {
  shimmerFor += dt
  if (shimmerFor < SHIMMER_S) return
  shimmerFor = 0
  for (const [e, l] of shimmering) apply(e, l.color, l.rarity, l.veiled)
}

// Catalogued: the creature's colour in its tier's finish (gilded gold, iridescent shimmer), or veiled (see veil) while
// this player cannot read the tier. Not catalogued (null): flat unlit black, whatever the tier, so a silhouette gives
// nothing away. Callers track the current look so this is only called when it changes.
export function paint(e: Entity, color: Color4 | null, rarity: Rarity = 'normal', veiled = false) {
  if (color && (rarity === 'iridescent' || (veiled && rarity !== 'normal'))) {
    shimmering.set(e, { color, rarity, veiled })
    if (!shimmerStarted) engine.addSystem(shimmer)
    shimmerStarted = true
  } else shimmering.delete(e)
  apply(e, color, rarity, veiled)
}

// Leaving soon (KJ, 17 Nov: "players know it is fading and need to hurry"). Over its last FADE_S seconds a creature, its prints,
// its hiding spots and a dust-mote sample shrink smoothly to nothing (scale only: the blink was glitchy, and see-through alpha
// piled up with the scene's fog into invisible, still-clickable things). Gone, it cannot be tapped.
export const FADE_S = 8
export function fadeSmooth(secondsLeft: number): number {
  const k = Math.max(0, Math.min(1, secondsLeft / FADE_S))
  return k * k * (3 - 2 * k)
}
export function fadeLevel(secondsLeft: number): number {
  return Math.round(fadeSmooth(secondsLeft) * 100) / 100 // smoothstep, in steps of 0.01 (about 12 a second: reads as a continuous shrink, 18 Nov) so callers only update on a change
}

// The same shrink as a real one-shot Tween (KJ, 18 Nov: "10x better if tweened"): started once when the last FADE_S seconds
// begin, with the time left as its duration, so the explorer interpolates every frame and the scene does no per-frame work.
// Call it every frame with the seconds left; it only touches the entity when the tween has to start, restart (the leave time
// moved, e.g. a follower's was extended) or be undone (it is no longer leaving). Only for entities whose scale nothing else
// writes while they are leaving.
const shrinking = new Map<Entity, number>() // entity -> when its tween ends (ms)
export function shrinkAway(e: Entity, full: { x: number; y: number; z: number }, secondsLeft: number) {
  if (secondsLeft > FADE_S) return clearShrink(e, full)
  const t = Transform.getMutableOrNull(e)
  if (!t) return
  if (secondsLeft <= 0.05) {
    if (shrinking.delete(e)) Tween.deleteFrom(e)
    t.scale = { x: 0, y: 0, z: 0 }
    return
  }
  const endsAt = Date.now() + secondsLeft * 1000
  const had = shrinking.get(e)
  if (had !== undefined && Math.abs(had - endsAt) < 1500) return
  const k = fadeLevel(secondsLeft)
  Tween.createOrReplace(e, {
    mode: Tween.Mode.Scale({ start: { x: full.x * k, y: full.y * k, z: full.z * k }, end: { x: 0, y: 0, z: 0 } }),
    duration: secondsLeft * 1000,
    easingFunction: EasingFunction.EF_EASEQUAD
  })
  shrinking.set(e, endsAt)
}

// Stop a shrink and put the entity back to `full` (a no-op if it was not shrinking).
export function clearShrink(e: Entity, full?: { x: number; y: number; z: number }) {
  if (!shrinking.delete(e)) return
  Tween.deleteFrom(e)
  const t = Transform.getMutableOrNull(e)
  if (t && full) t.scale = { x: full.x, y: full.y, z: full.z }
}

// A Sanctuary resident's mutation (shared/data/sanctuary.json): its colour blended toward the mutation's tint, glowing
// if the mutation glows. No mutation: the ordinary look (paint).
export function paintMutated(e: Entity, color: Color4, rarity: Rarity, m: MutationDef | undefined) {
  if (!m) return paint(e, color, rarity)
  const [r, g, b] = m.color
  const t = Color4.create(r, g, b, 1)
  // A tiered creature keeps its gold or its shimmer, its colour tilted toward the mutation (KJ, 18 Nov: a gilded or iridescent
  // resident looked like a common one).
  if (rarity !== 'normal') return paint(e, mix(color, t, 0.35), rarity)
  shimmering.delete(e)
  Material.setPbrMaterial(e, {
    albedoColor: mix(color, t, 0.65),
    emissiveColor: glow(t),
    emissiveIntensity: m.glow,
    metallic: rarity === 'normal' ? 0 : 0.6,
    roughness: rarity === 'normal' ? 1 : 0.35
  })
}

// ---------- Tier aura for models ----------
// A creature shown by KJ's model keeps its own materials (never overridden), so its rarity shows as a glowing disc on the ground under it:
// a gold one for gilded, a slowly shifting rainbow one for iridescent (the same finishes as the greybox bodies, painted on a flat disc), breathing gently.
const AURA_GOLD = Color4.create(0.95, 0.76, 0.3, 1)
const auras = new Map<Entity, number>() // disc -> its diameter
let auraStarted = false
let auraClock = 0
function breathe(dt: number) {
  auraClock += dt
  const k = 1 + 0.05 * Math.sin(auraClock * 1.6)
  for (const [e, d] of auras) Transform.getMutable(e).scale = Vector3.create(d * k, 0.03, d * k)
}
export function makeAura(parent?: Entity): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: Vector3.create(0, 0.04, 0), scale: Vector3.create(0, 0, 0) })
  MeshRenderer.setCylinder(e) // no collider: it never catches a tap
  return e
}
export function setAura(e: Entity, rarity: Rarity, diameter: number) {
  if (rarity === 'normal' || diameter <= 0) return hideAura(e)
  auras.set(e, diameter)
  if (!auraStarted) engine.addSystem(breathe)
  auraStarted = true
  paint(e, AURA_GOLD, rarity)
}
export function hideAura(e: Entity) {
  if (auras.delete(e)) Transform.getMutable(e).scale = Vector3.create(0, 0, 0)
}

// The finish of a creature shown by its model (KJ, 24 Nov: gilded Bigfoot was not gilded in the world): an SDK material override on the whole
// model (GltfNodeModifiers, path '') in metallic gold, or a metallic rainbow that the caller re-asks for ~4 times a second. A normal one
// returns undefined and keeps the model's own material. The override replaces the model's painted colour; the ground disc stays as well.
export function modelFinish(rarity: Rarity, ms: number) {
  if (rarity === 'normal') return undefined
  const c = rarity === 'iridescent' ? hue(ms) : GOLD
  const gold = rarity === 'gilded'
  return {
    material: {
      $case: 'pbr' as const,
      pbr: { albedoColor: c, metallic: gold ? 1 : 0.9, roughness: gold ? 0.28 : 0.15, emissiveColor: Color3.create(c.r, c.g, c.b), emissiveIntensity: gold ? 0.12 : 0.3 }
    }
  }
}

// Every file a creature's looks need: its model, outline shell and each texture (plain, tiers, mutations). All fetched at the start: a
// texture asked for only when first worn showed the creature plain white while it downloaded (KJ, 24 and 27 Nov).
export function creatureAssets(creatures: CreatureDef[]): string[] {
  const skins = sanctuary.mutations.filter((m) => m.skin).map((m) => m.id)
  return creatures.flatMap(({ model: { glb } }) =>
    !glb ? [] : [glb.src, ...(glb.outline ? [glb.outline] : []), ...(glb.toon ? [glb.toon, ...['gilded', 'pale', ...skins].map((look) => tierTexture(glb.toon!, look))] : [])])
    .concat(albumCreatures.flatMap((c) => albumLooks.map((l) => albumSrc(c.id, l.id)))) // and the album's polaroids
}

// The toon look on a live creature (KJ, 25 Nov: no toons on the creatures; admin gallery only until now): the posterised colour texture on a flat
// unlit material, the tier as a tint over it, and a black outline shell (`glb.outline`) around the model. A creature without toon files keeps `modelFinish`.
export const tierTexture = (toon: string, tier: string) => toon.replace('_toon.jpg', `_toon_${tier}.jpg`)
export function liveFinish(glb: NonNullable<CreatureDef['model']['glb']>, rarity: Rarity, ms: number) {
  if (!glb.toon) return modelFinish(rarity, ms)
  // The tier is baked into the texture (tools/tier_textures.py): a gold tint over the brown toon texture came out as dark brown.
  const src = rarity === 'gilded' ? tierTexture(glb.toon, 'gilded') : rarity === 'iridescent' ? tierTexture(glb.toon, 'pale') : glb.toon
  const tint = rarity === 'iridescent' ? hue(ms) : Color4.White()
  return { material: { $case: 'unlit' as const, unlit: { texture: { tex: { $case: 'texture' as const, texture: { src } } }, diffuseColor: tint } } }
}

// The same, for a mutated creature: a common one wears the mutation's own texture. A gilded or iridescent one keeps its tier's (KJ, 18 Nov:
// a tiered resident must not look common) and shows the mutation on its outline (finish.ts setRim).
export function mutationSkin(glb: NonNullable<CreatureDef['model']['glb']>, rarity: Rarity, m: MutationDef | undefined, ms: number) {
  if (!m?.skin || rarity !== 'normal' || !glb.toon) return liveFinish(glb, rarity, ms)
  return { material: { $case: 'unlit' as const, unlit: { texture: { tex: { $case: 'texture' as const, texture: { src: tierTexture(glb.toon, m.id) } } }, diffuseColor: Color4.White() } } }
}

// "Gilded " / "Iridescent " / "" for names.
export const tierWord = (rarity: Rarity) => (rarity === 'normal' ? '' : `${rarityWord(rarity)[0].toUpperCase()}${rarityWord(rarity).slice(1)} `)

export { scaleForWeight } from '../../shared/motion' // shared with the server, which measures reach to the creature's edge
