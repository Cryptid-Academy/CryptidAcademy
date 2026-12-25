// Module 2 client: sample pickups, the courtyard podiums, and the greybox library desk and counter that open the
// module 3 panels. The V1 art pass replaces the shapes. Layout numbers are scene layout, not rules.
import { Animator, Billboard, BillboardMode, ColliderLayer, engine, Entity, GltfContainer, InputAction, MeshCollider, MeshRenderer, ParticleSystem, pointerEventsSystem, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import creaturesJson from '../../../shared/data/creatures.json'
import itemsJson from '../../../shared/data/items.json'
import spawnJson from '../../../shared/data/spawn.json'
import { CreatureDef, ItemDef, Leader, Pickup, SpawnConfig } from '../../../shared/types'
import { site } from '../../../shared/layout'
import { boardFor, isoWeekKey } from '../../../shared/quests'
import { liveFinish } from '../greybox'
import { setFinish, setSilhouette, syncClips } from '../finish'
import { client, holdNotices, releaseHeldNotices, serverNow, hasSighted, holdingSamples, isUnlocked, oncePerTap, playerXZ, refuse, sendIntent } from '../state'
import { BOARD, carriedCount, carryLimit, CREAM } from '../ui/kit'
import { currentGoal, guided } from '../../../shared/goals'
import { BOARDS, boardRows, scholarStats } from '../../../shared/boards'
import { scholarPoints } from '../../../shared/ranks'
import { initTea } from './tea'
import { highlightAt } from '../highlight'
import { fxBurst } from '../fx'
import { clearShrink, hexToColor, HIDDEN_Y, paint, scaleForWeight, setGreyboxShape, shrinkAway, tierWord } from '../greybox'
import { rarityOf } from '../../../shared/rarity'
import { catalogue } from '../../../shared/rumours'
import { GrabPose, initGrab, startGrab } from './grab'
import { newModelEntity, setItemModel } from '../itemModel'
import { itemModel } from '../../../shared/itemModels'
import { addFinds, lensOn } from './lens'
import { playSound } from '../sfx'
import { LIBRARY_DESK, LIBRARY_REACH_M, openLibrary } from '../ui/library'
import { leaveFeedback, thanked } from '../feedback'
import { openQuests, progressOf } from '../ui/quests'

const creatures = creaturesJson as unknown as CreatureDef[]
const items = itemsJson as unknown as ItemDef[]
const cfg = spawnJson as unknown as SpawnConfig

// Positions come from shared/data/layout.json (KJ's University Grounds sketch).
const PLINTH_H = 0.4
const LECTERN = site.lectern // leave feedback, beside the courtyard where players arrive
const LECTERN_REACH_M = 4
export const NOTICEBOARD = site.noticeboard // the quest board, on the hall's north wall (13 Nov)
export const NOTICEBOARD_REACH_M = 5
const INK = CREAM // the boards' text, on their dark BOARD sheet (KJ, 2 Dec)

const v = Vector3.create
// An unscaled anchor for a desk's label: a label parented to the stretched desk box would be stretched too.
function sign(at: { x: number; z: number }): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: v(at.x, 0, at.z) })
  return e
}
const creatureOf = (item: ItemDef | undefined) => creatures.find((c) => c.id === item?.creature)

function label(parent: Entity, y: number, size: number): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: v(0, y, 0) })
  TextShape.create(e, { text: '', fontSize: size, textColor: INK })
  Billboard.create(e, { billboardMode: BillboardMode.BM_Y })
  return e
}

function onClick(e: Entity, hoverText: string, maxDistance: number, cb: () => void) {
  pointerEventsSystem.removeOnPointerDown(e)
  pointerEventsSystem.onPointerDown({ entity: e, opts: { button: InputAction.IA_POINTER, hoverText, maxDistance, showFeedback: true } }, oncePerTap(cb))
}

// ---------- Sample pickups ----------
// A fixed pool; the server sends only the pickups this player has not collected yet. Each slot is an invisible 1 m
// tap target holding a small visible cube: the cube alone was too small to tap on a phone (playtest 10 Nov).
const PICKUP_TARGET_M = 1
const SAMPLE_CUBE = 0.3 // the block's size; KJ's model for the sample rides on it
const pickupSlots: { e: Entity; cube: Entity; model: Entity; look: string; exp: number; color: Color4; rarity: ReturnType<typeof rarityOf> }[] = []
// Easier to spot (playtest 11 Nov): each sample bobs and turns, with soft glints rising from it.
// Driven from this system's tick, not a looping Tween (tweened Transforms are written back to the scene every frame).
const CUBE_Y = 0.25 - PICKUP_TARGET_M / 2 // cube's resting height inside its tap target
const BOB_M = 0.08
// KJ's model of a sample stands with its foot this far above the ground at the bottom of the bob (KJ, 2 Dec: tall plants centred on the
// cube sank through the floor), in the cube's own units since it rides the cube. Tall or short, it never dips below the ground.
// Measured from the drawn floor, not y 0 (KJ, 2 Dec: coarse hair still dipped): the lawn, zone, wild and path slabs (grounds.ts, wilds.ts)
// have their tops up to 0.087 m, so 0.03 m sank the flat trays at the bottom of each bob.
const MODEL_CLEAR_M = 0.12
const MODEL_FOOT = (MODEL_CLEAR_M - (PICKUP_TARGET_M / 2 + CUBE_Y)) / SAMPLE_CUBE
let pickupClock = 0

function animatePickups(dt: number) {
  pickupClock += dt
  const found = shownPickups().find((p) => p.ownedBy) // a companion's forage find: lit so it reads as the thing to collect (KJ, 18 Nov)
  if (found) highlightAt(found.position.x, CUBE_Y + 0.1, found.position.z, 0.5)
  pickupSlots.forEach((slot, i) => {
    if (slot.look === 'none' || slot.look === '') return
    const t = Transform.getMutable(slot.cube)
    t.position = v(0, CUBE_Y + BOB_M + Math.sin(pickupClock * 2.2 + i) * BOB_M, 0)
    t.rotation = Quaternion.fromEulerDegrees(0, (pickupClock * 60 + i * 45) % 360, 0)
    // About to fade away (KJ, 17 Nov: it vanished as I took it): the same warm pulse as a creature that is leaving.
    shrinkAway(slot.cube, v(0.3, 0.3, 0.3), (slot.exp - serverNow()) / 1000) // a real tween (greybox)
  })
}
let pickups: Pickup[] = []

// Motes are pale: the creature's colour lifted toward cream; gilded drift gold, iridescent a cool pearl.
function moteTint(c: Color4, rarity: ReturnType<typeof rarityOf>): Color4 {
  if (rarity === 'gilded') return Color4.create(1, 0.84, 0.42, 0.85)
  if (rarity === 'iridescent') return Color4.create(0.72, 0.95, 1, 0.85)
  return Color4.create(c.r * 0.4 + 0.6, c.g * 0.4 + 0.58, c.b * 0.4 + 0.5, 0.8)
}

// How far the nearest shown sample is from the player, for the approach music (ambience.ts). Infinity when none.
export function nearestSampleM(me: { x: number; z: number }): number {
  let best = Infinity
  for (const p of shownPickups()) best = Math.min(best, Math.hypot(p.position.x - me.x, p.position.z - me.z))
  return best
}

// A sample this player can actually collect: a catalogued creature's. The server only sends those (the ladder, 16 Nov:
// no black "Uncatalogued" samples, no rumour samples); this also covers the moment between a rank-up and its resend.
function collectable(p: Pickup): ItemDef | null {
  const item = items.find((it) => it.id === p.sampleId)
  const def = creatureOf(item)
  return item && def !== undefined && isUnlocked(def.id) ? item : null
}

// Guided onboarding (shared/goals.ts): one sample on the lawn while a step needs one (pick up a sample, or file one
// with none in the satchel), the nearest collectable, kept until taken; none in the other steps (KJ, 13 Nov: keep a
// new player on track).
let focusPickup = ''
// The server keeps a sample a couple of seconds past its time (server.ts), so a tap just as it goes still counts; the
// player never sees it past its time.
const live = (p: Pickup) => serverNow() < p.expiresAt
// Every sample on the grounds this player can collect, guided or not (KJ, 11 Dec: one shared world; a new player may pick up
// as many as they like. Until then a guided step showed one sample only).
function shownPickups(): Pickup[] {
  return pickups.filter((p) => live(p) && collectable(p))
}

// The samples a guided step's arrows lead to: one, nearest, kept while it lies there; none while the step needs none.
function guidedPickups(): Pickup[] {
  const g = currentGoal(client.record)
  if (!(g?.target === 'pickup' || (g?.target === 'library' && !holdingSamples()))) return []
  const ok = shownPickups()
  let p = ok.find((x) => x.id === focusPickup)
  const me = playerXZ()
  if (!p && me) p = ok.reduce<Pickup | undefined>((b, x) => (!b || Math.hypot(x.position.x - me.x, x.position.z - me.z) < Math.hypot(b.position.x - me.x, b.position.z - me.z) ? x : b), undefined)
  focusPickup = p?.id ?? ''
  return p ? [p] : []
}

// Every collectable sample's spot (creatures keep off them).
export const sampleSpots = () => shownPickups().map((p) => ({ x: p.position.x, z: p.position.z }))

// Where this player's collectable samples lie, for the goal track's arrows (a guided step: only the one it leads to). match: only
// these (a rare-tier goal wants its own tier).
export function pickupSpots(match?: (item: ItemDef) => boolean): { x: number; z: number }[] {
  return (guided(client.record) ? guidedPickups() : shownPickups())
    .filter((p) => {
      const item = collectable(p)
      return !!item && (!match || match(item))
    })
    .map((p) => ({ x: p.position.x, z: p.position.z }))
}

// Samples this player just took, by pickup id. The server re-sends everyone's sample list whenever any sample appears
// or expires (server.ts tickSpawns), and a list sent before it handled this player's pickup still holds the taken one:
// it reappeared and could be picked up a second time (playtest 12 Nov). Ignore it until the server has caught up;
// after that, trust the server (a refused pickup comes back).
const TAKEN_HOLD_MS = 6000
const takenAt = new Map<string, number>()
// Samples tapped whose stoop has not reached the floor yet (grab.ts): they stay drawn until the hand lands.
const dustHeld = new Map<string, Pickup>() // kept apart: the server's next list already lacks them
export function releaseSample(id: string) {
  takenAt.delete(id)
  dustHeld.delete(id)
}
// The hand has reached it: stop drawing it, and say how it looked for the stand-in.
function landSample(p: Pickup): GrabPose {
  const slot = pickupSlots.find((sl) => sl.look !== 'none' && Math.abs(Transform.get(sl.e).position.x - p.position.x) < 0.05 && Math.abs(Transform.get(sl.e).position.z - p.position.z) < 0.05)
  const t = slot ? Transform.get(slot.cube) : null
  const model = itemModel(p.sampleId)
  // The flying stand-in is drawn centred (grab.ts): start it where the model's middle was, above the cube's centre.
  const lift = model ? MODEL_FOOT * SAMPLE_CUBE + model.heightM / 2 : 0
  const pose = { y: (t?.position.y ?? CUBE_Y + BOB_M) + PICKUP_TARGET_M / 2 + lift, rotation: t?.rotation ?? Quaternion.Identity(), scale: v(0.3, 0.3, 0.3) }
  dustHeld.delete(p.id)
  setPickups(pickups)
  return pose
}

export function setPickups(list: Pickup[]) {
  const now = Date.now()
  for (const [id, at] of takenAt) if (now - at > TAKEN_HOLD_MS) takenAt.delete(id)
  pickups = [...list.filter((p) => !takenAt.has(p.id)), ...dustHeld.values()]
  refreshPickups()
}

// Guided onboarding changes which samples show as the player moves through the steps: redraw when it changes.
let shownKey = ''
function refocusPickups() {
  if (shownPickups().map((p) => p.id).join(',') !== shownKey) refreshPickups()
}

function refreshPickups() {
  const shown = shownPickups()
  shownKey = shown.map((p) => p.id).join(',')
  pickupSlots.forEach((slot, i) => {
    const p = shown[i]
    const t = Transform.getMutable(slot.e)
    if (!p) {
      t.position = v(0, HIDDEN_Y, 0)
      pointerEventsSystem.removeOnPointerDown(slot.e)
      if (slot.look !== 'none') {
        paint(slot.cube, null) // stops any shimmer while hidden
        ParticleSystem.getMutable(slot.e).active = false
      }
      slot.look = 'none'
      slot.exp = Infinity
      clearShrink(slot.cube, v(0.3, 0.3, 0.3))
      return
    }
    const item = collectable(p)! // shownPickups holds collectable ones only
    const def = creatureOf(item)!
    t.position = v(p.position.x, PICKUP_TARGET_M / 2, p.position.z)
    if (slot.look === 'none' || slot.look === '') ParticleSystem.getMutable(slot.e).active = true
    const look = `${def.id}:${rarityOf(item)}:${item.id}` // rare samples glint (gilded) or shimmer (iridescent)
    if (slot.look !== look) {
      // KJ's model of the sample (shared/itemModels.ts) in place of the block; the model rides the cube, so it bobs, turns and shrinks away with it.
      if (setItemModel(slot.model, item.id, { footY: MODEL_FOOT, parentScale: SAMPLE_CUBE })) MeshRenderer.deleteFrom(slot.cube)
      else if (!MeshRenderer.has(slot.cube)) MeshRenderer.setBox(slot.cube)
      const tint = moteTint(hexToColor(def.model.greybox.color), rarityOf(item))
      const ps = ParticleSystem.getMutable(slot.e)
      ps.initialColor = { start: tint, end: tint }
      paint(slot.cube, hexToColor(def.model.greybox.color), rarityOf(item))
    }
    slot.look = look
    const prevExp = slot.exp
    slot.exp = p.expiresAt
    if (slot.exp !== prevExp) {
      clearShrink(slot.cube)
      Transform.getMutable(slot.cube).scale = v(0.3, 0.3, 0.3)
    }
    slot.color = hexToColor(def.model.greybox.color)
    slot.rarity = rarityOf(item)
    onClick(slot.e, lensOn() ? `Collect ${item.name}` : 'Collect sample', cfg.pickupRangeM, () => {
      // Only a pickup the rules accept stoops (no stoop for locked samples or a full satchel, playtest 11 Nov). The
      // slot empties at once and the stand-in cube is picked up by the stoop.
      if (takenAt.has(p.id)) return
      // The screen's own count decides first (KJ, 27 Nov: a sample went in while the satchel showed full): when it says full, nothing is sent.
      if (carriedCount() >= carryLimit()) {
        return refuse('Satchel full: empty it to make space.')
      }
      holdNotices()
      if (!sendIntent({ type: 'collectSample', pickupId: p.id, sampleId: p.sampleId }, p)) {
        releaseHeldNotices()
        playSound('error') // a refusal made no sound (KJ's playtest)
        return
      }
      const notices = releaseHeldNotices()
      takenAt.set(p.id, Date.now())
      fxBurst('pick', p.position.x, 0.5, p.position.z, hexToColor(def.model.greybox.color))
      dustHeld.set(p.id, p) // drawn until the hand reaches it
      startGrab({ at: p.position, color: hexToColor(def.model.greybox.color), rarity: rarityOf(item), item: item.id, notices, land: () => landSample(p) })
    })
  })
}

// ---------- Podiums ----------
const podiums: { def: CreatureDef; figure: Entity; title: Entity; text: Entity; look: string; skin: Entity; dark: Entity; face: number }[] = []

// Latest tame per species. A player who has not sighted a species sees a silhouette and no name (no spoilers).
function refreshPodiums() {
  for (const p of podiums) {
    const rec = client.podiums ? client.podiums[p.def.id] ?? null : null
    const seen = client.podiums !== null && hasSighted(p.def.id)
    // True size: the tamed specimen at its own weight. Mid-range size while records are unavailable.
    const g = p.def.model.greybox
    const k = scaleForWeight(p.def, rec?.weightKg ?? (p.def.weightKg.min + p.def.weightKg.max) / 2)
    const t = Transform.getMutable(p.figure)
    t.scale = v(g.scale[0] * k, g.scale[1] * k, g.scale[2] * k)
    // No tame yet: the creature's black silhouette waits on the plinth (KJ, 11 Dec: an empty podium said nothing).
    const empty = client.podiums !== null && !rec
    t.position = v(0, PLINTH_H + (g.scale[1] * k) / 2, 0)
    const look = seen && !empty ? `colour:${rec?.rarity ?? 'normal'}` : 'black'
    const glb = p.def.model.glb
    if (glb) {
      // KJ, 25 Nov: the podium creatures are 3D now. The model stands on the plinth, facing the hall; a species you have not sighted is the same model in flat
      // black (its own entity, shown by scale), and a rare one keeps its tier finish.
      const kk = (g.scale[1] * k) / glb.nativeHeightM
      MeshRenderer.deleteFrom(p.figure)
      Transform.getMutable(p.figure).position = v(0, HIDDEN_Y, 0)
      for (const e of [p.skin, p.dark]) Object.assign(Transform.getMutable(e), { position: v(0, PLINTH_H, 0), rotation: Quaternion.fromEulerDegrees(0, (glb.yawDeg ?? 0) + p.face, 0) })
      Transform.getMutable(p.skin).scale = seen && !empty ? v(kk, kk, kk) : v(0, 0, 0)
      // The toon look as in the world (creatures.ts): the toon texture is in the finish below, and a model with an outline shell keeps its black outline round it.
      Transform.getMutable(p.dark).scale = empty || !seen || !!glb.outline ? v(kk, kk, kk) : v(0, 0, 0)
      if (p.look !== look && seen && !empty) {
        const fin = liveFinish(glb, rec?.rarity ?? 'normal', 0)
        if (fin) setFinish(p.skin, fin)
        syncClips([p.skin, p.dark], glb.anim.idle ?? 'Idle') // shown afresh: the model and its outline start together
      }
    } else if (p.look !== look) paint(p.figure, seen && !empty ? hexToColor(p.def.model.greybox.color) : null, rec?.rarity ?? 'normal')
    p.look = look
    // The plaque in front of the podium (KJ, 15 Dec: "put the details on the podium so it can be read"): the name big, the rest below.
    const known = client.podiums !== null && !!rec && seen
    TextShape.getMutable(p.title).text = client.podiums === null ? 'Records unavailable' : !rec ? 'Not tamed yet' : !seen ? 'Unknown creature' : `${tierWord(rec.rarity)}${p.def.name}`
    TextShape.getMutable(p.text).text = known && rec ? `${rec.weightKg} kg\nTamed by ${rec.tamerName ?? 'a scholar'}${rec.helpers && rec.helpers.length > 0 ? `\nwith ${rec.helpers.join(', ')}` : ''}` : ''
  }
}

// Re-run when the player's record or the podiums change (unlocks and sightings change what is shown).
export function refreshProps() {
  refreshQuestBoard()
  refreshPickups()
  refreshPodiums()
}

export function initProps() {
  addFinds(() => shownPickups().map((p) => ({ id: p.id, itemId: p.sampleId, x: p.position.x, z: p.position.z })), refreshPickups)
  initGrab()
  for (let i = 0; i < cfg.pickups.max + 1; i++) { // +1: a companion's forage find comes on top of the grounds' samples
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0), scale: v(PICKUP_TARGET_M, PICKUP_TARGET_M, PICKUP_TARGET_M) })
    MeshCollider.setBox(e, [ColliderLayer.CL_POINTER]) // pointer only: you walk through it
    const cube = engine.addEntity()
    // 17 Nov: the sample is a drift of soft motes (below, KJ: "magical dust motes"), and the placeholder cube stays
    // inside them (KJ's playtest: with the cube gone the collected sample had nothing to see) until the art pass.
    Transform.create(cube, { parent: e, position: v(0, 0.25 / PICKUP_TARGET_M - 0.5, 0), scale: v(0.3, 0.3, 0.3), rotation: Quaternion.fromEulerDegrees(0, 45, 0) })
    setGreyboxShape(cube, 'box')
    // A few big, soft glints drifting up from the sample (KJ's FX rule: few large alpha glints, never many tiny
    // additive sparks; playtest 11 Nov preferred particles to the light pillar). Off while the slot is unused.
    ParticleSystem.create(e, {
      shape: ParticleSystem.Shape.Sphere({ radius: 0.55 }),
      rate: 2.5,
      maxParticles: 8,
      lifetime: 3,
      gravity: -0.03,
      initialVelocitySpeed: { start: 0.04, end: 0.14 },
      initialSize: { start: 0.2, end: 0.38 },
      sizeOverTime: { start: 1, end: 0.3 },
      initialColor: { start: Color4.create(1, 0.92, 0.65, 0.8), end: Color4.create(1, 0.85, 0.5, 0.7) },
      colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
      texture: { src: 'assets/scene/Images/glint.png' }, // without one a particle is a see-through square (KJ, 14 Dec)
      billboard: true,
      loop: true,
      active: false
    })
    pickupSlots.push({ e, cube, model: newModelEntity(cube), look: '', exp: Infinity, color: Color4.White(), rarity: 'normal' })
  }

  catalogue.forEach((def, i) => {
    const at = site.podiums[i]
    if (!at) return console.log('[CLIENT] no podium spot in layout.json for', def.id)
    const plinth = engine.addEntity()
    Transform.create(plinth, { position: v(at[0], 0, at[1]) })
    const base = engine.addEntity()
    Transform.create(base, { parent: plinth, position: v(0, PLINTH_H / 2, 0), scale: v(1.8, PLINTH_H, 1.8) })
    if (site.environment) MeshCollider.setBox(base, [ColliderLayer.CL_PHYSICS]) // the Academy model has the stone-and-wood podium (KJ, 4 Dec)
    else {
      setGreyboxShape(base, 'box', [ColliderLayer.CL_PHYSICS])
      paint(base, Color4.create(0.55, 0.5, 0.42, 1))
    }
    if (site.environment && site.ownPlinths?.includes(i)) {
      // The Academy model has four plinths and all are taken: a brick one with a gilt top, as those.
      for (const [y, h, w, color] of [[0.15, 0.3, 2.2, Color4.create(0.42, 0.2, 0.13, 1)], [0.35, 0.1, 2, Color4.create(0.72, 0.48, 0.16, 1)]] as const) {
        const slab = engine.addEntity()
        Transform.create(slab, { parent: plinth, position: v(0, y, 0), scale: v(w, h, w) })
        setGreyboxShape(slab, 'box')
        paint(slab, color)
      }
    }
    const figure = engine.addEntity()
    const g = def.model.greybox
    Transform.create(figure, { parent: plinth, position: v(0, HIDDEN_Y, 0), scale: v(...g.scale) })
    setGreyboxShape(figure, g.shape)
    const skin = engine.addEntity()
    const dark = engine.addEntity()
    const glb = def.model.glb
    for (const e of [skin, dark]) {
      Transform.create(e, { parent: plinth, position: v(0, PLINTH_H, 0), scale: v(0, 0, 0) })
      if (glb) {
        GltfContainer.create(e, { src: e === dark ? glb.outline ?? glb.src : glb.src })
        Animator.create(e, { states: [{ clip: glb.anim.idle ?? 'Idle', playing: true, loop: true }] })
      }
    }
    if (glb) {
      setSilhouette(dark)
      syncClips([skin, dark], glb.anim.idle ?? 'Idle')
    }
    // A wider stone step round the plinth and a plaque on it, turned to face the hall (the sheet and text are on local -z, as the boards').
    const face = at[0] < site.spawn.x ? 90 : -90
    const stone = Color4.create(0.4, 0.27, 0.24, 1)
    const step = engine.addEntity()
    Transform.create(step, { parent: plinth, position: v(0, 0.06, 0), scale: v(3.2, 0.12, 3.2) })
    setGreyboxShape(step, 'box')
    paint(step, stone)
    const plaque = engine.addEntity()
    Transform.create(plaque, { parent: plinth, position: v(Math.sign(face) * 1.45, 0.12, 0), rotation: Quaternion.fromEulerDegrees(0, -face, 0) })
    const part = (pos: Vector3, scale: Vector3, color: Color4, solid = false) => {
      const e = engine.addEntity()
      Transform.create(e, { parent: plaque, position: pos, scale })
      setGreyboxShape(e, 'box', solid ? [ColliderLayer.CL_PHYSICS] : undefined)
      paint(e, color)
      return e
    }
    part(v(0, 0.12, 0), v(1.9, 0.24, 0.34), stone, true) // the foot
    part(v(0, 0.78, 0), v(2.0, 1.0, 0.1), Color4.create(0.36, 0.22, 0.13, 1)) // leather frame
    part(v(0, 0.78, -0.06), v(1.88, 0.88, 0.02), BOARD) // the sheet
    part(v(0, 1.22, -0.07), v(1.88, 0.05, 0.02), Color4.create(0.78, 0.6, 0.2, 1)) // brass strip
    const words = (y: number, size: number, align: TextAlignMode) => {
      const e = engine.addEntity()
      Transform.create(e, { parent: plaque, position: v(0, y, -0.08) })
      TextShape.create(e, { text: '', fontSize: size, textColor: INK, textAlign: align, textWrapping: true, width: 1.8 / size })
      return e
    }
    podiums.push({ def, figure, title: words(1.12, 1.15, TextAlignMode.TAM_TOP_CENTER), text: words(0.8, 0.8, TextAlignMode.TAM_TOP_CENTER), look: '', skin, dark, face })
  })

  // Library desk: opens the identification board (module 3). Greybox until the art pass builds the library.
  const desk = engine.addEntity()
  Transform.create(desk, { position: v(LIBRARY_DESK.x, 0.45, LIBRARY_DESK.z), scale: v(2.2, 0.9, 1.1) })
  if (site.environment) MeshCollider.setBox(desk, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS]) // Mr Quill's desk is in the Academy model (KJ, 4 Dec)
  else {
    setGreyboxShape(desk, 'box', [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
    paint(desk, Color4.create(0.36, 0.24, 0.16, 1))
  }
  onClick(desk, 'Talk', LIBRARY_REACH_M, openLibrary)

  // The bait counter is gone (KJ, 18 Nov): the bait stands on the shelf (world/baitStand.ts), and Mrs Thistle opens her desk when tapped.

  // Leave feedback: KJ's postbox (14 Dec), the playtest's feedback form, any time. On the east side of the courtyard (KJ, 25 Dec),
  // twice the size, clear of the presents (KJ, 14 Dec: they were fighting); layout.json lectern, its front (+Z) to the
  // arrivals. The box for taps and bumps is its own, unseen.
  const turned = Quaternion.fromEulerDegrees(0, LECTERN.yawDeg ?? 0, 0)
  const postbox = engine.addEntity() // 1 m in its file; drawn 2.4 m, on the paving
  Transform.create(postbox, { position: v(LECTERN.x, 0.09, LECTERN.z), scale: v(2.4, 2.4, 2.4), rotation: turned })
  GltfContainer.create(postbox, { src: 'assets/scene/Models/Postbox.glb', visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
  const lectern = engine.addEntity()
  Transform.create(lectern, { position: v(LECTERN.x, 1.3, LECTERN.z), scale: v(1.8, 2.4, 1.1), rotation: turned })
  MeshCollider.setBox(lectern, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  TextShape.getMutable(label(sign(LECTERN), 3, 2.4)).text = 'Leave feedback'
  // The thank-you is paid once (rules.ts feedbackThanks): after it, the hover stops promising Guineas.
  let feedbackHover = ''
  engine.addSystem(() => {
    const text = thanked() ? 'Leave feedback' : 'Feedback · earn Guineas'
    if (text === feedbackHover) return
    feedbackHover = text
    onClick(lectern, text, LECTERN_REACH_M, leaveFeedback)
  })

  // The quest board: this week's quests (module 4). Size and height from layout.json.
  // Looks like the Quests page (KJ, 17 Nov): a leather frame, a paper sheet, the week's quests in ink with their progress.
  // The sheet is on local -z (as the Scholars board's) and layout yawDeg turns it to face the spawn.
  const boardY = NOTICEBOARD.y ?? 1.2
  const boardH = NOTICEBOARD.h ?? 1.6
  const boardW = NOTICEBOARD.w ?? 2.4
  const qroot = engine.addEntity()
  Transform.create(qroot, { position: v(NOTICEBOARD.x, 0, NOTICEBOARD.z), rotation: Quaternion.fromEulerDegrees(0, NOTICEBOARD.yawDeg ?? 0, 0) })
  const qpart = (pos: Vector3, scale: Vector3, color: Color4, tap = false) => {
    const e = engine.addEntity()
    Transform.create(e, { parent: qroot, position: pos, scale })
    setGreyboxShape(e, 'box', tap ? [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS] : undefined)
    paint(e, color)
    return e
  }
  const frame = qpart(v(0, boardY, 0), v(boardW, boardH, 0.14), Color4.create(0.36, 0.22, 0.13, 1), true) // leather
  qpart(v(0, boardY, -0.08), v(boardW * 0.92, boardH * 0.9, 0.02), BOARD) // the sheet
  qpart(v(0, boardY + boardH * 0.5 - 0.08, -0.09), v(boardW * 0.92, 0.07, 0.02), Color4.create(0.78, 0.6, 0.2, 1)) // brass strip, as the panel's gold border
  const qk = boardH / 3.6
  const qtext = (y: number, size: number, align: TextAlignMode, color = INK) => {
    const e = engine.addEntity()
    Transform.create(e, { parent: qroot, position: v(0, y, -0.1) })
    TextShape.create(e, { text: '', fontSize: size * qk, textColor: color, textAlign: align, textWrapping: true, width: boardW * 0.82 / qk })
    return e
  }
  TextShape.getMutable(qtext(boardY + boardH * 0.5 - 0.5 * qk, 2.4, TextAlignMode.TAM_MIDDLE_CENTER)).text = 'Quest board'
  questText = qtext(boardY + boardH * 0.5 - 0.95 * qk, 1.15, TextAlignMode.TAM_TOP_CENTER)
  refreshQuestBoard()
  onClick(frame, 'Quests', NOTICEBOARD_REACH_M, openQuests)

  // The Scholars boards (KJ, 4 Dec: the data straight on the hanging cloths, no arrows): one board per green banner on the
  // north wall, all three at once (shared/boards.ts; the first, rank, on the middle cloth). No board or sheet behind the
  // text: cream lettering on the cloth itself. Text hangs off an unscaled root, turned by layout yawDeg (face on local -z).
  const at = site.leaderboard
  if (at) {
    const k = at.h / 2.9
    const order = [1, 0, 2] // BOARDS index per cloth, west to east: the rank board in the middle
    at.columns.forEach((x, col) => {
      const root = engine.addEntity()
      Transform.create(root, { position: v(x, 0, at.z), rotation: Quaternion.fromEulerDegrees(0, at.yawDeg ?? 0, 0) })
      const text = (y: number, size: number, align: TextAlignMode) => {
        const e = engine.addEntity()
        Transform.create(e, { parent: root, position: v(0, at.y + y * k, -0.05) })
        // Wrapped inside the cloth (4.48 m wide) so a long name breaks to a second line instead of running off it.
        TextShape.create(e, { text: '', fontSize: size * k, textColor: INK, textAlign: align, textWrapping: true, width: BOARD_TEXT_W / k })
        return e
      }
      // KJ, 5 Dec: "cant read the leaderboard": everything about 1.7x bigger, spread over the cloth from just under the photo cards
      // (lowest bottom edge about 10.4 m) to just above its hem (6.45 m).
      panels.push({
        board: BOARDS[order[col] ?? col],
        title: text(1.65, 3.6, TextAlignMode.TAM_MIDDLE_CENTER),
        sub: text(1.25, 1.6, TextAlignMode.TAM_MIDDLE_CENTER),
        first: text(0.95, 2.7, TextAlignMode.TAM_TOP_CENTER),
        // One line of text each, so the space between them is ours to set (KJ, 16 Dec: 15 names, spaced out).
        rest: Array.from({ length: ROWS_SHOWN - 1 }, (_, i) => text(0.27 - i * ROW_PITCH, 2.2, TextAlignMode.TAM_MIDDLE_CENTER)),
        you: text(-4.2, 2.0, TextAlignMode.TAM_MIDDLE_CENTER)
      })
    })
    refreshLeaderboard()
  }

  initTea()
  engine.addSystem(animatePickups)
  engine.addSystem(refocusPickups)
  refreshProps()
}

let questText: Entity | null = null
// The week's quests on the board, each with its progress, as the Quests page lists them.
export function refreshQuestBoard() {
  if (questText === null) return
  const week = isoWeekKey(serverNow())
  const rows = boardFor(week, client.record).map((q) => {
    const p = progressOf(q, week)
    const done = p?.claimedAt != null ? 'claimed' : p?.completedAt != null ? 'done!' : `${Math.min(p?.count ?? 0, q.count)}/${q.count}`
    return `${q.text}  (${done})`
  })
  const text = rows.length > 0 ? rows.join('\n\n') : 'No quests yet.\nCome back soon.'
  if (TextShape.get(questText).text !== text) TextShape.getMutable(questText).text = text
}

type BoardPanel = { board: (typeof BOARDS)[number]; title: Entity; sub: Entity; first: Entity; rest: Entity[]; you: Entity }
const panels: BoardPanel[] = []
const LEADERS_SHOWN = 40
const ROWS_SHOWN = 15
const ROW_PITCH = 0.3
const ROW_NAME_MAX = 20 // a longer name is cut short: a wrapped one would print over the row below
const BOARD_TEXT_W = 4.0 // metres of each green cloth the lettering may use
const shortName = (l: Leader) => l.name || `${l.address.slice(0, 6)}...${l.address.slice(-4)}`
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
const set = (e: Entity, text: string) => {
  if (TextShape.get(e).text !== text) TextShape.getMutable(e).text = text // unchanged text is not rewritten (audit, 15 Dec)
}
export function refreshLeaderboard() {
  for (const p of panels) drawBoard(p)
}
function drawBoard({ board, title, sub, first, rest, you }: BoardPanel) {
  set(title, board.title)
  set(sub, board.sub)
  const list = client.leaders
  if (list === null) {
    set(first, 'Records unavailable just now.')
    for (const e of rest) set(e, '')
    set(you, '')
    return
  }
  const rows = boardRows(list, board, ROWS_SHOWN)
  if (rows.length === 0) {
    set(first, 'Nobody yet. Be the first.')
  } else {
    set(first, `1.  ${shortName(rows[0])}   ${board.say(rows[0])}`)
  }
  rest.forEach((e, i) => {
    const l = rows[i + 1]
    if (!l) return set(e, '')
    const name = shortName(l)
    set(e, `${i + 2}. ${name.length > ROW_NAME_MAX ? `${name.slice(0, ROW_NAME_MAX - 1)}…` : name}, ${board.say(l)}`)
  })
  // Your own standing, always (even outside the list).
  const rec = client.record
  const mine = rec ? list.find((l) => l.address.toLowerCase() === rec.address.toLowerCase()) : undefined
  const place = mine ? boardRows(list, board, LEADERS_SHOWN).findIndex((l) => l.address === mine.address) : -1
  const own = rec ? board.stat({ ...(mine ?? { address: rec.address, name: null, title: '' }), points: scholarPoints(rec), ...scholarStats(rec) }) : 0
  set(you, rec ? `You: ${own}${place >= 0 ? `  (${ordinal(place + 1)})` : ''}` : '')
}
