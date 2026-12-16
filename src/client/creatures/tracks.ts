// Drawing hiding creatures' trails of footprints and their hiding spots (shared/tracking.ts says where they lie).
// Pooled, and each pooled print is only rewritten when it shows a different drop or the fog changes, never every frame.
import { ROCKS } from '../world/rockModels'
import { settingsOf } from '../../../shared/settings'
import { client, oncePerTap, playerXZ } from '../state'
import { AudioSource, ColliderLayer, engine, Entity, GltfContainer, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { isMobile } from '@dcl/sdk/platform'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { Sign, spotWidth, tracking, twitching } from '../../../shared/tracking'
import spawnJson from '../../../shared/data/spawn.json'
import { Den, SpawnConfig } from '../../../shared/types'
import { clearShrink, fadeSmooth, HIDDEN_Y, shrinkAway } from '../greybox'

const POOL = (spawnJson as unknown as SpawnConfig).concurrency.max * tracking.signs // every wild creature's whole trail
const AGE_FADE = 0.06 // each older footprint this much fainter
const DARK = Color4.create(0.5, 0.48, 0.5, 1) // an unknown creature's prints: pale grey
const FOOT = 'assets/scene/Images/footprint.png' // made by a script: a sole, a heel and four toes, white, tinted here
const FOOT_W = 0.42
const FOOT_L = 0.8
const PHONE_FOOT_X = 1.7 // prints are this much bigger on a phone
const STRIDE_SIDE_M = 0.28 // left and right of the line it walked

// Footprints (playtest 13 Nov: glowing dots did not read as tracks): flat on the grass, stepping left and right along
// the trail, tinted in the creature's colour, bigger for a bigger creature, older ones fainter. The freshest points at
// the spot it is hiding in.
type Pooled = { print: Entity; key: string }
const pool: Pooled[] = []
const hidden = Vector3.create(0, HIDDEN_Y, 0)

export type Trail = { id: string; signs: Sign[]; color: Color4 | null; feet: number; left: number } // color null: uncatalogued; feet: print size ×

function paint(p: Pooled, color: Color4 | null, alpha: number, glow = 0) {
  const c = color ?? DARK
  Material.setPbrMaterial(p.print, {
    texture: Material.Texture.Common({ src: FOOT }),
    albedoColor: Color4.create(c.r + (0.42 - c.r) * glow * 0.9, c.g + (0.4 - c.g) * glow * 0.9, c.b + (0.42 - c.b) * glow * 0.9, alpha),
    emissiveColor: Color3.create(c.r, c.g, c.b),
    emissiveIntensity: 0.5 * alpha * (1 - glow), // lit from within a little, so they read on the dusk lawn
    metallic: 0,
    roughness: 1,
    castShadows: false,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
}

// Every trail to show this frame. foggy: prints fainter (a fog bank).
export function drawTrails(trails: Trail[], foggy: boolean) {
  let i = 0
  for (const t of trails) {
    for (const s of t.signs) {
      if (i >= pool.length) break
      const p = pool[i++]
      const on = t.left > 0.05 // shrinks to nothing as the creature nears slipping away (a tween, greybox shrinkAway)
      const key = `${t.id}:${s.drop}:${s.age}:${s.x.toFixed(2)}:${foggy}:${t.color ? 'c' : 'd'}`
      const size = FOOT_W * t.feet * (isMobile() ? PHONE_FOOT_X : 1)
      const full = Vector3.create(size, (FOOT_L / FOOT_W) * size, 1)
      if (p.key === key) {
        if (on) shrinkAway(p.print, full, t.left)
        continue
      }
      p.key = key
      clearShrink(p.print)
      if (!on) {
        Transform.getMutable(p.print).position = hidden
        continue
      }
      const alpha = Math.max(isMobile() ? 0.6 : 0.25, 1 - s.age * AGE_FADE) * (foggy ? tracking.fogSignAlpha : 1)
      const side = s.drop % 2 === 0 ? 1 : -1 // left foot, right foot
      const yaw = (s.yawDeg * Math.PI) / 180
      const x = s.x + Math.cos(yaw) * STRIDE_SIDE_M * side
      const z = s.z - Math.sin(yaw) * STRIDE_SIDE_M * side
      Object.assign(Transform.getMutable(p.print), {
        position: Vector3.create(x, 0.11, z),
        rotation: Quaternion.fromEulerDegrees(90, s.yawDeg + side * 6, 0),
        scale: full
      })
      paint(p, t.color, alpha, isMobile() ? 0.4 : 0) // phones (KJ, 18 Nov: hard to see): bigger, bolder, paler
      shrinkAway(p.print, full, t.left)
    }
  }
  for (; i < pool.length; i++) {
    const p = pool[i]
    if (p.key === '') continue
    p.key = ''
    clearShrink(p.print)
    Transform.getMutable(p.print).position = hidden
  }
}

export function initTracks() {
  for (let i = 0; i < POOL; i++) {
    const print = engine.addEntity()
    Transform.create(print, { position: hidden })
    MeshRenderer.setPlane(print)
    pool.push({ print, key: '' })
  }
}

// ---------- Hiding spots (tracking v2) ----------
// Each hiding creature's den: a bush and two rocks (in that order, by spot index) around a waypoint. Tap one to
// search it; the server answers. Every spot rustles now and then, in turn, so nothing gives the right one away
// (shared/tracking.ts twitching). A tapped spot shakes at once, before the server's answer arrives.
export type DenView = { id: string; den: Den; foggy: boolean; left: number; size: { w: number; h: number } } // size: the hiding creature's width and height, so its spots can hide it
type SpotSlot = { e: Entity; model: Entity; key: string; shakeUntil: number; rustledAt: number; fade: number }
const SPOT_POOL = (spawnJson as unknown as SpawnConfig).concurrency.max * tracking.spots
// A bush and two rocks (KJ's models, 14 Dec: in place of the plain shapes), each big enough to hide the creature (playtest 13
// Nov: fixed-size spots were too small for most): width and height from the creature's own, never smaller than a person.
// model: its width, depth, height above its origin and centre, in the file's own units (measured from the GLB).
type SpotKind = { src: string; model: { w: number; d: number; h: number; cx: number; cz: number }; h: number; tilt: number }
const SPOT_SHAPES: SpotKind[] = [
  { src: ROCKS.bush.src, model: ROCKS.bush, h: 1.15, tilt: 0 },
  { src: ROCKS.rockA.src, model: ROCKS.rockA, h: 1.0, tilt: 12 },
  { src: ROCKS.rockB.src, model: ROCKS.rockB, h: 1.2, tilt: 40 }
]
const spotSize = (spot: number, size: { w: number; h: number }) => ({ w: spotWidth(size.w, spot), h: Math.max(1.4, size.h * SPOT_SHAPES[spot % SPOT_SHAPES.length].h) })
// A short twig tick, quiet, only when the player is close, and no more than one every few seconds across all spots (KJ,
// 17 Nov: the long tonal tick03 at 0.9 played from every spot every ~1.3 s, heard as a hoot looping in the background).
const RUSTLE = 'assets/scene/Sounds/Ambience/tick01.mp3'
const RUSTLE_NEAR_M = 9
const RUSTLE_GAP_MS = 5000
let lastRustleSound = 0
const spotSlots: SpotSlot[] = []
const rustlePending: Entity[] = []
let onSearch: (spawnId: string, spot: number) => void = () => {}

function placeSpot(slot: SpotSlot, at: { x: number; z: number }, kind: number, wobble: number, size: { w: number; h: number }, grow = 1) {
  const k = SPOT_SHAPES[kind % SPOT_SHAPES.length]
  const { w, h } = spotSize(kind, size)
  const t = Transform.getMutable(slot.e)
  t.position = Vector3.create(at.x, h / 2 + Math.abs(wobble) * 0.15, at.z)
  t.rotation = Quaternion.fromEulerDegrees(wobble * 6, k.tilt, wobble * 6)
  t.scale = grow > 0.04 ? Vector3.create(w * grow * (1 + wobble * 0.06), h * grow, w * grow * (1 - wobble * 0.06)) : Vector3.create(0, 0, 0)
}

export function drawDens(dens: DenView[], now: number) {
  for (const e of rustlePending.splice(0)) AudioSource.getMutable(e).playing = true // started a frame after the reset
  let i = 0
  for (const d of dens) {
    d.den.spots.forEach((at, spot) => {
      if (i >= spotSlots.length) return
      const slot = spotSlots[i++]
      const key = `${d.id}:${d.den.bolts}:${spot}`
      if (slot.key !== key) {
        slot.key = key
        const k = SPOT_SHAPES[spot % SPOT_SHAPES.length]
        MeshCollider.setBox(slot.e, [ColliderLayer.CL_POINTER])
        // The slot is a unit box scaled to the spot's size; the model is fitted into it, its origin on the ground.
        const m = k.model
        // Tall enough to hide a big creature, the model widens with its height (KJ, 15 Dec: the bush was stretched up). It keeps 85% of its own
        // proportions, so it may overhang the tap box a little, never look pulled.
        const box = spotSize(spot, d.size)
        const wide = Math.max(1, (box.h * (m.w / m.h) * 0.85) / box.w)
        Transform.createOrReplace(slot.model, { parent: slot.e, position: Vector3.create((-m.cx / m.w) * wide, -0.5, (-m.cz / m.d) * wide), scale: Vector3.create(wide / m.w, 1 / m.h, wide / m.d) })
        GltfContainer.createOrReplace(slot.model, { src: k.src, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
        slot.fade = 1
        pointerEventsSystem.removeOnPointerDown(slot.e)
        pointerEventsSystem.onPointerDown({ entity: slot.e, opts: { button: InputAction.IA_POINTER, hoverText: 'Search', maxDistance: tracking.searchReachM + 3, showFeedback: true } }, oncePerTap(() => {
          slot.shakeUntil = Date.now() + 400
          onSearch(d.id, spot)
        }))
      }
      const f = fadeSmooth(d.left) // fades out as the creature nears slipping away
      const shaking = Date.now() < slot.shakeUntil
      const rustling = twitching(now, d.foggy, spot)
      const sfx = settingsOf(client.record).sfx // playtest 13 Nov: the rustle looped on with every sound turned off
      const me = playerXZ()
      const close = !!me && Math.hypot(at.x - me.x, at.z - me.z) <= RUSTLE_NEAR_M
      if (rustling && sfx > 0 && close && now - slot.rustledAt > 1000 && now - lastRustleSound > RUSTLE_GAP_MS) {
        slot.rustledAt = now
        lastRustleSound = now
        AudioSource.createOrReplace(slot.e, { audioClipUrl: RUSTLE, playing: false, loop: false, volume: 0.4 * sfx, currentTime: 0 })
        rustlePending.push(slot.e)
      }
      const wobble = shaking || rustling ? Math.sin(now / 35) : 0
      placeSpot(slot, at, spot, wobble, d.size, f)
    })
  }
  for (; i < spotSlots.length; i++) {
    const slot = spotSlots[i]
    if (slot.key === '') continue
    slot.key = ''
    pointerEventsSystem.removeOnPointerDown(slot.e)
    MeshCollider.deleteFrom(slot.e)
    Transform.getMutable(slot.e).position = hidden
  }
}

export function initDens(search: (spawnId: string, spot: number) => void) {
  onSearch = search
  for (let i = 0; i < SPOT_POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: hidden })
    spotSlots.push({ e, model: engine.addEntity(), key: '', shakeUntil: 0, rustledAt: 0, fade: 1 })
  }
}
