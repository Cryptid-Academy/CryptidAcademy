// Module 2 client: a pool of creature slots (one per possible live spawn), each able to show any species at its
// rolled size. Movement is tweened by the explorer in short chunks computed from the shared motion function, so
// it is smooth and every client agrees. A creature is shy of a player without its bait: in that player's view it
// keeps its distance, backing off and going round them, then rejoins its path (this replaced the invisible bait wall,
// which playtests found unintuitive). A tamed creature follows its tamer's avatar, then wanders off to the nearest
// exit. Display only: clicks send intents; the server checks range, bait and locks.
import { winded, WINDED_LINE } from '../../../shared/health'
import { holdMoment, screenFree, worldQuiet } from '../calm'
import { offerReachM } from '../../../shared/reach'
import {
  Billboard,
  BillboardMode,
  ColliderLayer,
  EasingFunction,
  engine,
  Entity,
  InputAction,
  MeshCollider,
  Material,
  MeshRenderer,
  pointerEventsSystem,
  TextShape,
  Transform,
  Tween, Animator, AssetLoad, GltfContainer, GltfNodeModifiers } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { room } from '../../shared/messages'
import { inPicture, shooting, sitting, startShot } from '../ui/camera'
import { wound } from '../ui/hurt'
import { showOfferResult } from '../ui/offerresult'
import { outOfPens } from '../../../shared/pens'
import { addAmbientSource, Ambient, fxBurst, fxRing } from '../fx'
import { readsCreature, readsTierPage, researchConfig, researchHint, tierHint } from '../../../shared/research'
import { encounter, paceNow } from '../pace'
import creaturesJson from '../../../shared/data/creatures.json'
import itemsJson from '../../../shared/data/items.json'
import pathsJson from '../../../shared/data/paths.json'
import spawnJson from '../../../shared/data/spawn.json'
import { nextWaypoint, roomAt } from '../../../shared/nav'
import { clearOfBuilding } from '../../../shared/tracking'
import { site, worldRect } from '../../../shared/layout'
import { bodyRadius, isHeld, leavesAt, Pose, poseAt, spawnMotion } from '../../../shared/motion'
import { holdCreature, onLocalHold, releaseCreature } from '../ui/hold'
import { baitFor, readsTier, veiledHint, rarityWord } from '../../../shared/rarity'
import { upgradeFactor } from '../../../shared/upgrades'
import { mutationById, penAt } from '../../../shared/sanctuary'
import { denCentre, denSigns, ranOut } from '../../../shared/tracking'
import { fogActive } from '../../../shared/weather'
import { DenView, drawDens, drawTrails, initDens, initTracks, Trail } from './tracks'
import { noticeNow } from '../juice'
import { companion, encounterPhase, followEndsAt, heelSpot } from '../../../shared/companion'
import { photoButtonFor, PhotoSubject, tiptoeForMs, updatePhotoZone } from '../world/photoZone'
import { currentGoal, guided, pickFocus } from '../../../shared/goals'
import { goalPhoto } from '../../../shared/endless'
import { photoWanted } from '../../../shared/commissions'
import { posesOf } from '../../../shared/photos'
import { nudgeCompanion } from '../ui/companion'
import { offering, offeringTo, offerPending, onOfferSent, startOffer } from '../ui/offer'
import { CreatureDef, ItemDef, PathDef, Rarity, Spawn, SpawnConfig } from '../../../shared/types'
import { raining } from '../rain'
import { showTitleCard } from '../ui/titlecard'
import { nametagsShown } from '../plate'
import { avatarName, avatarPosition, carrying, client, isUnlocked, latency, myPen, notify, oncePerTap, playerXZ, refuse, reportHere, sendIntent, serverNow } from '../state'
import { highlightAt } from '../highlight'
import { scentTrail } from '../scentWisps'
import { rushed } from '../intro'
import { clearFinish, playTogether, sayAgain, refreshFinishesAs, setFinish, setRim, setSilhouette, syncModels, unsyncModels, showCopy, outlineNear } from '../finish'
import { clearShrink, creatureAssets, GOLD, hexToColor, hideAura, hue, liveFinish, HIDDEN_Y, makeAura, mutationSkin, paint, paintMutated, scaleForWeight, setAura, setGreyboxShape, shrinkAway, FADE_S, tierWord } from '../greybox'
import { creatureTag } from '../world/npcTag'
import { playEatThenBefriend, playRummage, playScuttle, playSniff, playSound } from '../sfx'
import { countFloat } from '../juice'
import { Choice, startTalk, talking } from '../ui/dialogue'
import { itemName, satchel } from '../ui/kit'
import { ledgerWord } from '../../../shared/taste'
import { celebrate, findMoment } from '../juice'
import { sampleSpots } from '../world/props'
import { reached } from '../ui/kit'

const creatures = creaturesJson as unknown as CreatureDef[]
const items = itemsJson as unknown as ItemDef[]
const paths = pathsJson as unknown as PathDef[]
const cfg = spawnJson as unknown as SpawnConfig

const GROUND_Y = 0.05 // top of the greybox ground
const CHUNK_MS = 500 // each tween covers this much of the walk; the explorer interpolates within it
const CHUNK_JOIN_MS = 250 // continue from the last chunk's end if it is this close to now, so chunks join seamlessly
// Shyness. It only changes where this player sees the creature: the server keeps the path position, which only
// matters for offering bait, and a player with the right bait is never shied from.
const SHY_CHUNK_MS = 250 // shorter steps while shying, so it reacts to the player quickly
const SHY_SPEED = 4.5 // m/s it backs off and goes round at (a walking avatar can still catch up, briefly)
const RING_INSIDE_M = 0.3 // the photo ring is drawn just inside the camera's reach, so standing on it works
const SHY_NEAR_M = 2 // within shyRadiusM plus this, it watches the player and the label explains
const SCENE_MIN = worldRect[0] + 1 // keep shying creatures inside the World, a metre in from the edge (it is square)
const SCENE_MAX = worldRect[2] - 1
const FOLLOW_CHUNK_MS = 250 // follower steps are short, since the tamer can turn at any moment
const FOLLOW_GAP_M = 2 // how far behind its tamer it walks, plus the widest follower's size
const FOLLOW_ELBOW_M = 0.6 // room between two followers
const FOLLOW_SPEEDUP = 2.5 // a follower can trot to keep up
const EXIT_SPEEDUP = 1.5
const ERRAND_SPEEDUP = 1.6 // a follower's walk to a forage find or a scent

interface Slot {
  plate: ReturnType<typeof creatureTag> // "Your Bigfoot", over one that walks with a scholar
  spawn: Spawn | null
  def: CreatureDef | null
  anchor: Entity // position only (tweened); carries the label
  rig: Entity // facing and size (tweened rotation); carries body and head
  body: Entity
  head: Entity
  aura: Entity // rarity disc under a model (a model keeps its own materials, so gilded / iridescent shows here)
  skin: Entity // KJ's model (creatures.json model.glb), a child of the rig; the greybox body stays as the tap collider
  dark: Entity // the same model in flat black, its own entity: the silhouette is never a material override removed later (KJ, 25 Nov: Bigfoot came out white)
  black: boolean // which of skin / dark is showing
  near: boolean // close enough for its outline to be worth drawing (finish.ts)
  finished: boolean // skin carries a rare tier's finish
  modelOn: boolean
  rainbow: boolean // an iridescent model: its finish is re-coloured a few times a second
  clip: string
  clipUntil: number
  clipSince: number
  lastAt: { x: number; z: number; t: number } | null
  mps: number // measured speed over the last moments (smoothed), to pace the walk clip
  label: Entity
  tag: Entity // the nametag over the label: tier-coloured name (and weight once logged)
  look: string
  hover: string
  holdSig: string // the creature's hold intervals as last seen: a change re-aims its walk at once
  tweenEndsAt: number // server ms
  shown: { x: number; z: number } | null // where the last chunk ends: the path position, unless it is shying
  yaw: number | null // facing at the end of the last chunk
  shyNoticed: boolean // the "it shies away" toast shows once per creature
  startledUntil: number // ms: this player rushed it while it was only a shape (the creep, encounter.json); until then it keeps well back and cannot be sketched
  leavingNoticed: boolean
  follow: { x: number; z: number; yaw: number } | null // where a tamed creature is, computed locally
  hidden: boolean // not yet found by this player (tracking): body and head at zero size, no collider, no label
  pace: { x: number; z: number; t: number; mps: number } | null // its tamer's measured speed, so a follower keeps up at the player's own pace (KJ, 17 Nov)
}

const slots: Slot[] = []
const logged = new Set<string>() // spawn ids this player has in their field guide (predicted on the sighting, then server-confirmed)
export const isLogged = (spawnId: string) => logged.has(spawnId)
export const forgetLogged = () => logged.clear() // an admin New player wiped the record: nothing on the grounds is logged any more

const v = Vector3.create
const yawQ = (deg: number) => Quaternion.fromEulerDegrees(0, deg, 0)
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
// The bait this specimen takes: its creature's bait in its own tier.
const baitOf = (spawn: Spawn) => baitFor(items, spawn.creature, spawn.rarity)
// A rare specimen this player cannot read yet (no sample of its tier identified): a veiled shimmer they cannot sight,
// befriend or name. The server applies the same rule (shared/rarity.ts readsTier).
// Your own friend is never a shadow, whatever your field guide says (KJ, 14 Dec: "my bigfoot is fully black"; a restarted guide
// keeps your residents, and one out for a walk was judged like a stranger in the wild).
const myFriend = (spawn: Spawn) => spawn.takenBy !== null && isMe(spawn.takenBy)
const veiled = (spawn: Spawn) => !spawn.grand && !myFriend(spawn) && (!readsTier(items, client.record?.identifiedSamples, spawn.rarity) || !readsTierPage(client.record, spawn.creature, spawn.rarity))
// A creature whose research page is not full enough (shared/research.ts): only a black shape in the trees. It can be sketched
// (that fills the page) but not logged or befriended; the server applies the same rule.
const shapeOf = (spawn: Spawn) => !spawn.grand && !myFriend(spawn) && !readsCreature(client.record, spawn.creature)
const sketched = new Set<string>() // spawn ids this player has already sketched (the server allows one each)
const carryingBaitFor = (spawn: Spawn) => carrying(baitOf(spawn)?.id ?? '')

function child(parent: Entity, position = v(0, 0, 0), scale = v(1, 1, 1)): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position, scale })
  return e
}

function buildSlot(): Slot {
  const anchor = engine.addEntity()
  Transform.create(anchor, { position: v(0, HIDDEN_Y, 0) })
  const rig = child(anchor)
  const body = child(rig)
  const head = child(rig, v(0, 0, 0), v(0.4, 0.4, 0.4))
  const skin = child(rig, v(0, 0, 0), v(0, 0, 0))
  const dark = child(rig, v(0, 0, 0), v(0, 0, 0))
  MeshRenderer.setSphere(head)
  const label = child(anchor)
  TextShape.create(label, { text: '', fontSize: 1.6, textColor: Color4.create(1, 0.93, 0.75, 1), outlineWidth: 0.15, outlineColor: Color4.Black() })
  Billboard.create(label, { billboardMode: BillboardMode.BM_Y })
  const tag = child(anchor)
  TextShape.create(tag, { text: '', fontSize: 2.4, textColor: Color4.create(1, 0.96, 0.86, 1), outlineWidth: 0.2, outlineColor: Color4.create(0.12, 0.06, 0.04, 1) })
  Billboard.create(tag, { billboardMode: BillboardMode.BM_Y })
  const aura = makeAura(rig)
  return { plate: creatureTag(anchor), spawn: null, def: null, anchor, rig, body, head, aura, skin, dark, black: true, near: true, finished: false, modelOn: false, rainbow: false, clip: '', clipUntil: 0, clipSince: 0, lastAt: null, mps: 0, label, tag, look: '', hover: '', tweenEndsAt: 0, holdSig: '', shown: null, yaw: null, shyNoticed: false, startledUntil: 0, leavingNoticed: false, follow: null, hidden: false, pace: null }
}

// ---------- KJ's models ----------
// A creature with a model.glb always shows it: flat black until this player can read it, then its tier's or mutation's texture.
// A creature without one stays the greybox (flat black silhouette, rare veils, mutation paint). The greybox body keeps the pointer and
// physics collider either way, so taps, hover and the hop reactions work unchanged. Materials of the model are never touched.
const skinScale = (def: CreatureDef) => (def.model.glb ? def.model.greybox.scale[1] / def.model.glb.nativeHeightM : 0)
function setupSkin(s: Slot, def: CreatureDef) {
  const glb = def.model.glb
  s.modelOn = false
  s.clip = ''
  s.clipUntil = 0
  s.lastAt = null
  s.mps = 0
  Transform.getMutable(s.skin).scale = v(0, 0, 0)
  Transform.getMutable(s.dark).scale = v(0, 0, 0)
  if (!glb) {
    unsyncModels(s.skin)
    GltfContainer.deleteFrom(s.skin)
    Animator.deleteFrom(s.skin)
    GltfContainer.deleteFrom(s.dark)
    Animator.deleteFrom(s.dark)
    return
  }
  // The explorer throws (CleanupGltfNodeModifierSystem, a null renderer) when a material override is removed from a model whose renderers are
  // already gone, and that froze the scene (KJ, 24 Nov). So the override always goes while the old model is still loaded (release does it),
  // and the model itself is only swapped when the creature type changes.
  clearFinish(s.skin)
  s.finished = false
  const states = [...new Set(Object.values(glb.anim))].map((clip) => ({ clip, playing: false, loop: true }))
  for (const e of [s.skin, s.dark]) {
    const src = e === s.dark ? glb.outline ?? glb.src : glb.src // the outline shell is the silhouette too: flat black, front faces culled
    if (GltfContainer.getOrNull(e)?.src !== src) GltfContainer.createOrReplace(e, { src })
    Animator.createOrReplace(e, { states: states.map((x) => ({ ...x })) })
    Transform.getMutable(e).rotation = Quaternion.fromEulerDegrees(0, glb.yawDeg ?? 0, 0)
  }
  // The silhouette: a second copy of the model in flat black that is set once and only ever shown or hidden by scale.
  setSilhouette(s.dark)
  // Once both files are in, the clip starts afresh on both (stepAnimations picks it up on the next tick).
  syncModels([s.skin, s.dark], () => {
    s.clip = ''
    s.clipUntil = 0
  })
}
// Exactly one of the two copies shows, at the creature's size.
function applyScale(s: Slot) {
  const k = s.modelOn && !s.hidden && s.def ? skinScale(s.def) : 0
  const outlined = !!s.def?.model.glb?.outline // readable and toon: the model plus its black outline shell
  const skin = Transform.getMutable(s.skin)
  if (skin.scale.x === 0 && k > 0 && !s.black) sayAgain(s.skin) // out of its den: the finish again
  skin.scale = s.black ? v(0, 0, 0) : v(k, k, k)
  Transform.getMutable(s.dark).scale = s.black || outlined ? v(k, k, k) : v(0, 0, 0)
  showCopies(s)
}
function showCopies(s: Slot) {
  showCopy(s.skin, !s.black)
  showCopy(s.dark, s.black || (!!s.def?.model.glb?.outline && s.near))
}
// The outline comes and goes with distance (finish.ts).
function judgeNear(s: Slot, me: XZ | null) {
  const at = s.follow ?? s.shown
  const near = !me || !at || outlineNear(Math.hypot(at.x - me.x, at.z - me.z), s.near)
  if (near === s.near) return
  s.near = near
  if (!s.modelOn) return
  showCopies(s)
  // The outline back in view starts its clip afresh with the model (KJ, 2 Dec: out of step on phones): the phone explorer stops animating a
  // hidden copy, so it came back where it had stopped. stepAnimations replays the clip on both next tick (playTogether rewinds them together).
  if (near) s.clip = ''
}
// The model entities showing now: the plain model, and the black one (the silhouette, or the outline shell round a toon model).
const shownSkins = (s: Slot): Entity[] => (s.black ? [s.dark] : s.def?.model.glb?.outline ? [s.skin, s.dark] : [s.skin])
function showModel(s: Slot, on: boolean) {
  if (!s.def?.model.glb) return
  s.modelOn = on
  applyScale(s)
  if (on) {
    MeshRenderer.deleteFrom(s.body)
    MeshRenderer.deleteFrom(s.head)
  } else {
    setGreyboxShapeVisual(s.body, s.def.model.greybox.shape)
    MeshRenderer.setSphere(s.head)
  }
}
const setGreyboxShapeVisual = (e: Entity, shape: CreatureDef['model']['greybox']['shape']) => (shape === 'box' ? MeshRenderer.setBox(e) : shape === 'sphere' ? MeshRenderer.setSphere(e) : MeshRenderer.setCylinder(e))
// One clip at a time: a moment (wave, swat...) plays for a beat, then it goes back to walking or standing.
const MOMENT_S = 1.5
const SPEED_SAMPLE_MS = 250
const WALK_ON = 0.35 // m/s
const WALK_OFF = 0.12
const MIN_DWELL_MS = 600
const POSE_CYCLE_MS = 3600
// The pose the goal in hand wants of this creature (shared/endless.ts), else null.
function askedPose(spawn: Spawn): string | null {
  const g = currentGoal(client.record)
  return g?.pose && g.creature === spawn.creature ? g.pose : null
}
function playClip(s: Slot, clip: string | undefined) {
  if (!clip || s.clip === clip) return
  s.clip = clip
  s.clipSince = Date.now()
  playTogether(shownSkins(s), clip, clip === s.def?.model.glb?.anim.walk ? walkRate(s) : 1)
}
// Feet that match the ground (KJ, 24 Nov: it moved too fast for its animation): the walk clip runs at this creature's real speed over the
// speed the clip covers at its size, so a big slow Bigfoot strides slowly and a trotting one fast, never sliding. Quarter steps: it changes rarely.
function walkRate(s: Slot): number {
  const size = Transform.get(s.rig).scale.x || 1
  return Math.round(Math.min(3, Math.max(0.5, s.mps / ((s.def?.model.glb?.walkMps ?? 1) * size))) * 4) / 4
}
function momentClip(s: Slot, kind: string) {
  const clip = s.def?.model.glb?.anim[kind]
  if (!clip || !s.modelOn) return
  s.clipUntil = Date.now() + MOMENT_S * 1000
  s.clip = ''
  playClip(s, clip)
}
// An iridescent model's rainbow finish moves on: re-coloured four times a second, not every frame.
let rainbowStep = 0
function stepRainbow() {
  const step = Math.floor(Date.now() / 250)
  if (step === rainbowStep) return
  rainbowStep = step
  for (const s of slots) {
    if (!s.rainbow || !s.modelOn || !s.spawn) continue
    const fin = s.def?.model.glb ? liveFinish(s.def.model.glb, s.spawn.rarity, Date.now()) : undefined
    if (fin) GltfNodeModifiers.createOrReplace(s.skin, { modifiers: [{ path: '', material: fin }] })
  }
}
function stepAnimations() {
  stepRainbow()
  const now = Date.now()
  for (const s of slots) {
    const glb = s.def?.model.glb
    if (!glb || !s.modelOn) continue
    const p = Transform.get(s.anchor).position
    const last = s.lastAt
    if (!last) s.lastAt = { x: p.x, z: p.z, t: now }
    else if (now - last.t >= SPEED_SAMPLE_MS) {
      // Speed over a quarter second, not per frame: its tweens move in chunks, and a per-frame reading flickered between walking and standing.
      s.mps = s.mps * 0.5 + (Math.hypot(p.x - last.x, p.z - last.z) / ((now - last.t) / 1000)) * 0.5
      s.lastAt = { x: p.x, z: p.z, t: now }
    }
    if (now < s.clipUntil) continue
    // Sitting for the photograph a goal asks for: it strikes that pose every few seconds, and the shutter has to catch it.
    const asked = s.spawn && sitting(s.spawn.id) ? askedPose(s.spawn) : null
    if (asked) {
      playClip(s, now % POSE_CYCLE_MS < POSE_CYCLE_MS / 2 ? glb.anim.idle : posesOf(s.spawn!.creature).find((p) => p.id === asked)?.clip)
      continue
    }
    // Hysteresis and a minimum dwell (KJ, 24 Nov: the walk kept stopping and starting): it starts walking above WALK_ON, stands again only below WALK_OFF, and never changes clip within MIN_DWELL_MS.
    const walking = s.clip === glb.anim.walk
    const want = walking ? s.mps > WALK_OFF : s.mps > WALK_ON
    if (!s.clip || now - s.clipSince >= MIN_DWELL_MS) playClip(s, want ? glb.anim.walk : glb.anim.idle)
    if (s.clip === glb.anim.walk) {
      // A change of pace alone must not rewind the clip (shouldReset off), and goes to every showing copy or to none.
      const rate = walkRate(s)
      const shown = shownSkins(s)
      const walkOf = (states: readonly { clip: string; speed?: number }[]) => states.find((x) => x.clip === glb.anim.walk)
      if (shown.some((e) => Math.abs((walkOf(Animator.get(e).states)?.speed ?? 1) - rate) > 0.1)) {
        for (const e of shown) {
          const state = Animator.getMutable(e).states.find((x) => x.clip === glb.anim.walk)
          if (!state) continue
          state.speed = rate
          state.shouldReset = false
        }
      }
    }
  }
}

// Shape, size and colliders for this spawn. The collider is set after the size, so the explorer builds it at
// the new size (module 0 found it keeps the size an entity had when its collider was created).
// Puffs and glints (fx.ts): the creature's own colour, gold for gilded, a shifting hue for iridescent.
const fxColor = (def: CreatureDef, rarity: Rarity) => {
  if (rarity === 'gilded') return GOLD
  if (rarity === 'iridescent') return hue(Date.now())
  const c = hexToColor(def.model.greybox.color)
  return Color4.create(Math.min(1, c.r * 0.5 + 0.5), Math.min(1, c.g * 0.5 + 0.5), Math.min(1, c.b * 0.5 + 0.5), 1) // lifted so it reads against the grass
}
function fxAt(s: Slot, kind: 'appear' | 'vanish') {
  if (!s.spawn || !s.def) return
  const p = Transform.get(s.anchor).position
  const me = playerXZ()
  if (p.y < -10 || (me && Math.hypot(p.x - me.x, p.z - me.z) > 45)) return // parked, or too far to see
  fxBurst(kind, p.x, p.y + s.def.model.greybox.scale[1] * 0.5, p.z, fxColor(s.def, s.spawn.rarity))
}

function befriendFx(s: Slot) {
  if (!s.def) return
  const p = Transform.get(s.anchor).position
  fxBurst('befriend', p.x, p.y + 0.4, p.z, fxColor(s.def, s.spawn?.rarity ?? 'normal'))
  fxRing(p.x, p.z)
}

function assign(s: Slot, spawn: Spawn, def: CreatureDef) {
  const g = def.model.greybox
  const k = scaleForWeight(def, spawn.weightKg) * (mutationById(spawn.mutation)?.scale ?? 1)
  s.spawn = spawn
  s.def = def
  clearShrink(s.rig)
  Transform.getMutable(s.rig).scale = v(k, k, k)
  const body = Transform.getMutable(s.body)
  body.position = v(0, g.scale[1] / 2, 0)
  body.scale = v(...g.scale)
  Transform.getMutable(s.head).position = v(0, g.scale[1] * 0.85, g.scale[2] * 0.55)
  setGreyboxShape(s.body, g.shape, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  Transform.getMutable(s.label).position = v(0, g.scale[1] * k + 0.9, 0)
  Transform.getMutable(s.tag).position = v(0, g.scale[1] * k + 1.55, 0)
  s.look = ''
  s.hover = ''
  s.tweenEndsAt = 0
  s.shown = null
  s.yaw = null
  s.shyNoticed = false
  s.leavingNoticed = false
  s.follow = null
  s.hidden = false
  setupSkin(s, def)
  if (spawn.den) setHidden(s, true) // no flash of it before the first frame
  else {
    Transform.getMutable(s.anchor).position = v(spawn.position.x, GROUND_Y, spawn.position.z)
    fxAt(s, 'appear') // it steps out of a soft puff
  }
}

// ---------- Tracking v2 (shared/tracking.ts): hiding creatures ----------
// While the server says a creature is hiding (spawn.den), it is not drawn: body and head at zero size (they are not
// tweened, so no Tween write-back can undo it), no collider, no label or pointer; its den and trail are drawn instead
// (tracks.ts). When it is found it bursts out of its spot for everyone and walks on to its trail.
// ---------- Guided onboarding focus (shared/goals.ts guided) ----------
// While a guided step is current its arrows lead to one creature: the one the step needs (for logging, any normal,
// readable, catalogued one; for befriending, preferably one that takes the bait they carry), chosen nearest and kept
// while it fits. Every creature on the grounds is shown to everyone, guided or not (KJ, 11 Dec: one shared world, and a
// new player is free to go after something else; until then, 13 Nov, the others were hidden).
let focusId = ''
const guidedNow = () => guided(client.record)
// The creature the guided step hunts is out of hiding, so there is something to point a camera at.
export const foundNow = () => slots.some((x) => x.spawn?.id === focusId && !x.spawn.den && x.spawn.takenBy === null)
function chooseFocus(me: XZ | null): string {
  const g = currentGoal(client.record)
  if (!g?.guided || !me) return ''
  // Between creature steps (buying bait, filing, leading home) the creature already in focus stays in view until it
  // leaves (playtest 13 Nov: the creature just logged vanished on the spot, as the next step was the counter).
  if (g.target !== 'creature') return slots.some((x) => x.spawn?.id === focusId && x.spawn.takenBy === null) ? focusId : ''
  const fits: { id: string; takes: boolean; away: number }[] = []
  for (const x of slots) {
    const sp = x.spawn
    const m = sp && spawnMotion(sp, creatures, paths)
    if (!sp || !m || sp.takenBy !== null || !isUnlocked(sp.creature) || veiled(sp) || sp.rarity !== 'normal') continue
    const at = sp.den ? sp.den.from : x.shown ?? poseAt(m, serverNow())
    fits.push({ id: sp.id, takes: g.verb === 'tame' && carrying(baitOf(sp)?.id ?? ''), away: flat(at, me) })
  }
  return pickFocus(focusId, fits)
}

// Trails whose start this player has reached: from there the prints lead, so the arrows step aside (and do not swing
// back to the start, or off to another creature's trail, while the player follows them).
const TRAIL_REACHED_M = 4
const walkedTrails = new Set<string>()
const trailKey = (s: Spawn) => `${s.id}:${s.den?.bolts ?? 0}`
// True while the player is following a trail they reached, to a creature still hiding (onboarding hides the arrows).
export function followingTrail(): boolean {
  return slots.some((x) => x.spawn?.den && !ranOut(x.spawn, serverNow()) && walkedTrails.has(trailKey(x.spawn)))
}

// A resident whose creature is out on the grounds (on a walk, or still walking home after being led in or after its
// walk): it shows there, not in its pen (KJ, 13 Nov: one creature can only be in one place at a time).
export const residentOut = (residentId: string) => slots.some((x) => x.spawn?.fromResident === residentId && x.tweenEndsAt !== Infinity) // Infinity: arrived home

// Is a creature drawn in front of this player, within `maxM`? (Step tracking: the first time they see one.)
export function creatureInView(maxM: number): boolean {
  const me = playerXZ()
  const cam = Transform.getOrNull(engine.CameraEntity)
  if (!me || !cam) return false
  const yaw = Quaternion.toEulerAngles(cam.rotation).y
  return slots.some((s) => {
    if (!s.spawn || s.hidden || !s.shown || flat(s.shown, me) > maxM) return false
    const off = (Math.atan2(s.shown.x - me.x, s.shown.z - me.z) * 180) / Math.PI - yaw
    return Math.abs(((((off + 180) % 360) + 360) % 360) - 180) <= VIEW_HALF_DEG
  })
}

const VIEW_HALF_DEG = 40
export const isHiding = (spawnId: string) => !!slots.find((x) => x.spawn?.id === spawnId)?.spawn?.den

function setHidden(s: Slot, hide: boolean) {
  if (s.hidden === hide || !s.def) return
  s.hidden = hide
  const g = s.def.model.greybox
  Transform.getMutable(s.body).scale = hide ? v(0, 0, 0) : v(...g.scale)
  Transform.getMutable(s.head).scale = hide ? v(0, 0, 0) : v(0.4, 0.4, 0.4)
  if (s.modelOn) applyScale(s)
  if (s.modelOn && s.spawn) hide ? hideAura(s.aura) : setAura(s.aura, s.spawn.rarity, Math.max(g.scale[0], g.scale[2]) * 1.8)
  if (hide) {
    MeshCollider.deleteFrom(s.body)
    pointerEventsSystem.removeOnPointerDown(s.body)
    s.hover = ''
    TextShape.getMutable(s.label).text = ''
    TextShape.getMutable(s.tag).text = ''
  } else {
    setGreyboxShape(s.body, g.shape, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
    if (s.modelOn) MeshRenderer.deleteFrom(s.body)
  }
}

// Found: it starts at the spot it burst out of, then walks to its trail (tweenChunk eases it back), with the "!".
function emerge(s: Slot, spawn: Spawn) {
  setHidden(s, false)
  const at = spawn.emergedFrom
  if (at) {
    s.shown = { x: at.x, z: at.z }
    s.tweenEndsAt = 0
    Transform.getMutable(s.anchor).position = v(at.x, GROUND_Y, at.z)
  }
  noticeNow(spawn.id)
  fxAt(s, 'appear')
  // The payoff (KJ, 25 Nov: the sniff-out reveal was anticlimactic): near enough to hear it, the hidden creature hops out startled with a
  // sting; if this player's companion had sniffed the den out, it cheers and a "Found it!" rises.
  const me = playerXZ()
  if (!at || !me || Math.hypot(at.x - me.x, at.z - me.z) > 25) return
  react(s, 'startle', false)
  playSound('dispell')
  const mine = [...sniffed].some((k) => k.startsWith(`${spawn.id}:`))
  const pal = myCompanion()
  const ps = pal ? slots.find((x) => x.spawn?.id === pal.id) : undefined
  if (mine && ps) react(ps, 'cheer', false)
  if (mine) countFloat('Found it!', () => (s.shown ? v(s.shown.x, GROUND_Y + 2.6, s.shown.z) : null))
}

const search = (spawnId: string, spot: number) => {
  playRummage()
  reportHere(true)
  room.send('search', { spawnId, spot })
}

function release(s: Slot) {
  fxAt(s, 'vanish') // slips away in a puff (read before the slot is cleared)
  if (s.spawn) logged.delete(s.spawn.id)
  setHidden(s, false)
  clearFinish(s.skin) // while the model is still loaded (see setupSkin)
  s.finished = false
  Transform.getMutable(s.skin).scale = v(0, 0, 0)
  Transform.getMutable(s.dark).scale = v(0, 0, 0)
  s.modelOn = false
  s.rainbow = false
  hideAura(s.aura)
  s.plate('')
  s.spawn = null
  s.def = null
  // Hide with a final tween rather than deleting the tween and writing the Transform: the explorer writes tweened
  // Transforms back to the scene, and that write can win over ours, leaving the creature standing where it ended.
  const hidden = v(0, HIDDEN_Y, 0)
  Tween.createOrReplace(s.anchor, { mode: Tween.Mode.Move({ start: hidden, end: hidden }), duration: 1, easingFunction: EasingFunction.EF_LINEAR })
  Tween.deleteFrom(s.rig)
  Transform.getMutable(s.anchor).position = hidden
  TextShape.getMutable(s.label).text = ''
  TextShape.getMutable(s.tag).text = ''
  pointerEventsSystem.removeOnPointerDown(s.body)
  paint(s.body, null) // stops any shimmer while hidden; assign repaints
  paint(s.head, null)
}

function setLook(s: Slot, def: CreatureDef, spawn: Spawn, catalogued: boolean) {
  const hazy = catalogued && veiled(spawn)
  const dark = catalogued && shapeOf(spawn) // only a shape yet: drawn black, but it is tappable
  catalogued = catalogued && !dark
  const look = !catalogued ? 'black' : `${def.id}:${spawn.rarity}${hazy ? ':veiled' : ''}:${spawn.mutation ?? ''}`
  if (s.look === look) return
  const c = hexToColor(def.model.greybox.color)
  const m = mutationById(spawn.mutation) // a resident out for a walk shows its mutation
  if (def.model.glb && (!m || def.model.glb.toon)) {
    // A creature the player cannot read yet is the model itself in flat black (KJ, 24 Nov: a cylinder is not a silhouette); a rare one
    // also keeps its tier's glowing disc. Readable: the model's own material.
    const fin = catalogued && !hazy ? mutationSkin(def.model.glb, spawn.rarity, m, Date.now()) : undefined
    s.rainbow = fin !== undefined && spawn.rarity === 'iridescent'
    const black = !(catalogued && !hazy)
    if (black !== s.black) {
      if (black && Animator.getOrNull(s.skin)) Animator.stopAllAnimations(s.skin) // the plain model is hidden: it stops animating
      s.clip = '' // the showing copies start their clip afresh
    }
    s.black = black
    if (!black) {
      if (fin) {
        setFinish(s.skin, fin)
        s.finished = true
      } else if (s.finished) {
        clearFinish(s.skin)
        s.finished = false
      }
    }
    if (def.model.glb.outline) setRim(s.dark, black ? undefined : m?.rim, m?.pulse)
    showModel(s, true)
    if (!catalogued && !hazy) hideAura(s.aura)
    else setAura(s.aura, spawn.rarity, Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * 1.8)
    s.look = look
    return
  }
  clearFinish(s.skin)
  s.rainbow = false
  if (s.modelOn) showModel(s, false)
  hideAura(s.aura)
  if (m && catalogued) {
    paintMutated(s.body, c, spawn.rarity, m)
    paintMutated(s.head, Color4.create(c.r * 0.6, c.g * 0.6, c.b * 0.6, 1), spawn.rarity, m)
  } else {
    paint(s.body, catalogued ? c : null, spawn.rarity, hazy)
    paint(s.head, catalogued ? Color4.create(c.r * 0.6, c.g * 0.6, c.b * 0.6, 1) : null, spawn.rarity, hazy)
  }
  s.look = look
}

// Shrink it away as it is about to leave (greybox fadeLevel); once gone it is at zero size, so it cannot be tapped.
function fadeOut(s: Slot, def: CreatureDef, spawn: Spawn, _catalogued: boolean, secondsLeft: number) {
  const k = scaleForWeight(def, spawn.weightKg) * (mutationById(spawn.mutation)?.scale ?? 1)
  shrinkAway(s.rig, v(k, k, k), secondsLeft) // a real tween over the last seconds (greybox)
  // Full size whenever it is not fading: the explorer writes tweened Transforms back (the rig turns by tween), and a size left
  // at nothing draws a name with no creature under it (KJ, 15 Dec, phone).
  if (secondsLeft > FADE_S && Math.abs(Transform.get(s.rig).scale.x - k) > 0.01) Transform.getMutable(s.rig).scale = v(k, k, k)
}

function setHover(s: Slot, text: string) {
  const reach = cfg.sightRangeM * upgradeFactor(client.record, 'spyglass') // the Brass telescope logs from farther
  const words = !shooting() && !photoButtonFor(s.anchor) // none over the viewfinder's picture, nor beside the on-screen button
  if (s.hover === `${text}|${reach}|${words}`) return
  pointerEventsSystem.removeOnPointerDown(s.body)
  pointerEventsSystem.onPointerDown(
    { entity: s.body, opts: { button: InputAction.IA_POINTER, hoverText: text, maxDistance: reach, showFeedback: words } },
    oncePerTap(() => onClick(s))
  )
  s.hover = `${text}|${reach}|${words}`
}

// Offer when it can work (catalogued, carrying its bait, close enough); otherwise log a sighting.
function onClick(s: Slot) {
  const spawn = s.spawn
  const def = s.def
  const m = spawn && spawnMotion(spawn, creatures, paths)
  const me = playerXZ()
  if (!spawn || !def || !m) return
  if (offering() || offerPending(spawn.id)) return // one offer at a time
  playSound('tap')
  if (spawn.takenBy !== null && isMe(spawn.takenBy)) return nudgeCompanion(spawn) // first: a friend is never photographed or logged by its own tap
  if (!isUnlocked(def.id)) return refuse(def.opensAt ? `Reach ${def.opensAt} rank to study this creature.` : 'You do not know this creature yet.')
  if (isUnlocked(def.id) && !spawn.grand && readsTier(items, client.record?.identifiedSamples, spawn.rarity) && !readsTierPage(client.record, spawn.creature, spawn.rarity)) return sketchIt(s, spawn, m, me) // a rare shimmer whose tier page is still thin: sketch it
  if (isUnlocked(def.id) && veiled(spawn)) {
    // Ask the server too (KJ, 24 Nov: a gilded one never reacted after its sample was filed): its record is the true one, so a stale client
    // copy can never block a tap. It answers with its own notice and re-sends the record; the local hint shows only when it is silent.
    sendIntent({ type: 'sight', spawnId: spawn.id, seen: drawnAt(spawn.id) }, undefined, spawn)
    return refuse(readsTier(items, client.record?.identifiedSamples, spawn.rarity) ? tierHint(client.record, spawn.creature, spawn.rarity) : veiledHint(spawn.rarity))
  }
  if (isUnlocked(def.id) && shapeOf(spawn)) return sketchIt(s, spawn, m, me)
  if (spawn.takenBy !== null) {
    return noteOrSight(spawn, def) // a follower can still be sighted by everyone else
  }
  // The first tap logs, whatever the satchel holds: the pointer says "Log", so it logs. (Holding bait turned that tap into an offer, and a Grand
  // Hunt beast two scholars had "logged" never counted either of them: KJ, 27 Nov.)
  if (!logged.has(spawn.id)) return noteOrSight(spawn, def)
  const bait = baitOf(spawn)
  const canOffer = isUnlocked(def.id) && bait !== undefined && carrying(bait.id)
  const near = offerNear(s, spawn, def, m, me)
  // Carrying bait besides its own (KJ, 17 Nov: "offer the wrong bait and things get messy"): the player chooses which to offer. Also while guided
  // (KJ, 25 Nov: the creature just took the right one without being asked): holding any bait, you always choose.
  const mine = satchel().filter((e) => e.kind === 'bait')
  // No hearts left (KJ, 1 Dec): said at once, before a bait is chosen or the ring starts, not after the throw.
  if (isUnlocked(def.id) && mine.length > 0 && near && winded(client.record)) return refuse(WINDED_LINE)
  if (isUnlocked(def.id) && mine.length > 0 && near) return pickBait(spawn, def, mine)
  if (canOffer && near) {
    startOffer(spawn.id, bait.id, def.name, () => stillBefriendable(spawn.id), () => seenAt(spawn.id)) // the timing tap (ui/offer.tsx) sends the offer
    return
  }
  if (canOffer) return refuse('Get closer.')
  noteOrSight(spawn, def) // reads its entry: what it is and what to do next
}

// Close enough to offer: the same edge rule as the server (shared/reach.ts), from where it is drawn (a shy creature backing off is further than its path says).
function offerNear(s: Slot, spawn: Spawn, def: CreatureDef, m: NonNullable<ReturnType<typeof spawnMotion>>, me: XZ | null): boolean {
  return !!me && flat(s.shown ?? poseAt(m, serverNow()), me) - bodyRadius(def, spawn.weightKg) <= offerReachM(spawn)
}

// The rain stops: a soaked creature near you shakes itself dry, once (a small blue puff and a hop). The mark was weather, not a class.
const dried = new Set<string>()
let dryAcc = 0
function dryOff(dt: number) {
  dryAcc += dt
  if (dryAcc < 1) return
  dryAcc = 0
  if (raining()) return
  const me = playerXZ()
  for (const s of slots) {
    const sp = s.spawn
    if (!sp || sp.mark !== 'soaked' || dried.has(sp.id) || s.hidden) continue
    dried.add(sp.id)
    const p = Transform.get(s.anchor).position
    if (p.y < -10 || (me && Math.hypot(p.x - me.x, p.z - me.z) > 25)) continue
    fxBurst('dislike', p.x, p.y + 0.9, p.z, Color4.create(0.6, 0.8, 1, 1))
    react(s, 'sniff', false)
  }
}

// Tap a shape: sketch it if close enough (the server checks again and says what the page needs).
// A sketch the server did not take (it moved out of reach, say) must not stay "already sketched" for good (KJ, 24 Nov: sketched Bigfoot in
// onboarding, nothing counted, and no way to try again): the page is checked a few seconds on, and an unchanged page frees the creature.
const pendingSketch: { id: string; creature: string; before: string; at: number }[] = []
// "Find a gilded creature" counts the finding (KJ, 25 Nov): while the current goal is to sight a tier, any creature of that tier in view within
// SPOT_VIEW_M tells the server once (intent 'spot'), which notes the tier as seen without logging it.
const SPOT_VIEW_M = 24 // the server takes 25 (SPOT_RANGE_M): the glints show from further than that, so be generous
const spotSent = new Map<string, number>() // spawn id -> when it was told; told again after 4 s while the goal still waits (a lost or early message)
// A Grand Hunt begins (KJ, 25 Nov): a title card, a bell and a sting, once per beast, only for those present when it starts (not someone joining mid-hunt).
const grandIntro = new Set<string>()
function grandOpening() {
  for (const s of slots) {
    const sp = s.spawn
    if (!sp?.grand || grandIntro.has(sp.id)) continue
    grandIntro.add(sp.id)
    if (!worldQuiet() && serverNow() - sp.spawnedAt < 20_000) showTitleCard('THE GRAND HUNT', 'Something great is hiding on the grounds', 'gem')
  }
}
function spotRare() {
  const g = currentGoal(client.record)
  const me = playerXZ()
  if (!g || g.verb !== 'sight' || g.rarity === null || !me) return
  for (const s of slots) {
    const sp = s.spawn
    if (!sp || sp.rarity !== g.rarity || sp.den || s.hidden || Date.now() - (spotSent.get(sp.id) ?? 0) < 4000) continue
    const at = Transform.get(s.anchor).position // not `shown`: that is null until its first chunk of path arrives
    if (at.y < -10 || Math.hypot(at.x - me.x, at.z - me.z) > SPOT_VIEW_M) continue
    spotSent.set(sp.id, Date.now())
    sendIntent({ type: 'spot', spawnId: sp.id }, undefined, sp)
  }
}
// What a photograph the server took changes: the creature's page, or the goal that asked for it.
const photoMark = (creature: string) => JSON.stringify([client.record?.research?.[creature] ?? null, client.record?.goals ?? null])
function checkSketches() {
  for (let i = pendingSketch.length - 1; i >= 0; i--) {
    const p = pendingSketch[i]
    if (Date.now() - p.at < 3500) continue
    pendingSketch.splice(i, 1)
    if (photoMark(p.creature) === p.before) {
      sketched.delete(p.id)
      notify('The photo did not work. Step closer and try again.')
    }
  }
}
function sketchIt(s: Slot, spawn: Spawn, m: NonNullable<ReturnType<typeof spawnMotion>>, me: XZ | null) {
  if (Date.now() < s.startledUntil) return refuse('It saw you! Wait, then move closer slowly.')
  if (sketched.has(spawn.id) && !askedPose(spawn)) return refuse('Already photographed. ' + researchHint(client.record, spawn.creature)) // (the label's word; a refused try is simply not repeated)
  const at = s.shown ?? poseAt(m, serverNow())
  if (me && flat(at, me) - (s.def ? bodyRadius(s.def, spawn.weightKg) : 0) > researchConfig.sketchRangeM) return refuse('Step closer to photograph it.') // to its edge, as the server measures
  if (shooting()) return
  // The Victorian camera (ui/camera.tsx): the photograph only counts once the shutter is pressed with the creature in frame.
  const size = s.def ? scaleForWeight(s.def, spawn.weightKg) * (mutationById(spawn.mutation)?.scale ?? 1) : 1
  const subject = { height: (s.def?.model.greybox.scale[1] ?? 1.5) * size, radius: s.def ? bodyRadius(s.def, spawn.weightKg) : 0.5 }
  startShot(spawn.creature, spawn.id, subject, () => s.shown ?? poseAt(m, serverNow()), () => !!s.spawn && s.spawn.id === spawn.id, (stars, pose, side) => {
    const wantedPose = askedPose(spawn)
    if (wantedPose && pose !== wantedPose) notify('Not quite. Try again as it strikes the pose.') // the print is still kept
    else {
      sketched.add(spawn.id)
      pendingSketch.push({ id: spawn.id, creature: spawn.creature, before: photoMark(spawn.creature), at: Date.now() })
    }
    react(s, 'sketch', true)
    room.send('sketch', { spawnId: spawn.id, stars, pose, side: side ?? '', ...seenAt(spawn.id) })
  }, undefined, () => s.clip, () => s.yaw ?? poseAt(m, serverNow()).yawDeg)
}

// Which bait to offer: a conversation with the satchel. The right one is not marked: working it out is the player's part.
function pickBait(spawn: Spawn, def: CreatureDef, mine: { id: string; count: number }[]) {
  const choices: Choice[] = mine.map((b) => ({
    label: `${itemName(b.id)}${b.count > 1 ? ` x${b.count}` : ''}`,
    sub: ledgerWord(client.record, def.id, b.id), // what your notes say it made of this last time
    item: b.id,
    go: () => {
      startOffer(spawn.id, b.id, def.name, () => stillBefriendable(spawn.id), () => seenAt(spawn.id))
      return null
    }
  }))
  choices.push({ label: 'Not now', go: () => null })
  startTalk('Your satchel', { text: `Offer the ${def.name} which bait?`, choices }, playerXZ())
  asking = spawn.id
  holdCreature(spawn.id) // it waits, facing you, while you choose
}
const OFFER_QUIET_MS = 8000 // after an offer, no creature remarks on being shy
let offeredAt = 0
// The creature a bait is being chosen for. Let go if the satchel shuts with nothing offered.
let asking = ''
function stepAsking() {
  if (asking === '' || (talking() && !offering())) return
  if (!offering()) releaseCreature()
  asking = ''
}
// It faces you while you offer it bait, and for a moment as it answers (KJ, 30 Nov). A bolt turns away at once.
const ANSWER_MS = 2000
const answeringMe = (spawn: Spawn) => !!spawn.reaction && spawn.reaction.kind !== 'flee' && isMe(spawn.reaction.by) && serverNow() - spawn.reaction.at < ANSWER_MS

// Still here and still wild (heading home is fine: it can be befriended until it reaches the forest); an open offer
// ring is called off otherwise.
function stillBefriendable(spawnId: string): boolean {
  const sp = slots.find((x) => x.spawn?.id === spawnId)?.spawn
  return !!sp && sp.takenBy === null
}

// Sighting: predicted at once (state.ts sendIntent), so a tap answers immediately instead of after the server's round
// trip (KJ, 12 Nov: "Sight" needed several taps). Returns whether it was logged.
function sightNow(spawn: Spawn): boolean {
  if (logged.has(spawn.id)) return false
  // No reward for a tap the server will turn down: measured as it measures, from where the creature is drawn to its edge.
  const me = playerXZ()
  const s = slots.find((x) => x.spawn?.id === spawn.id)
  const reach = cfg.sightRangeM * upgradeFactor(client.record, 'spyglass') + (cfg.positionSlackM ?? 0)
  if (me && s?.shown && s.def && flat(s.shown, me) - bodyRadius(s.def, spawn.weightKg) > reach) {
    refuse('Too far to make it out.')
    return false
  }
  const before = client.record?.creatures[spawn.creature]
  const best = before?.bestWeightKg ?? null
  const tiers = before?.raritiesSeen ?? []
  const ok = sendIntent({ type: 'sight', spawnId: spawn.id, seen: drawnAt(spawn.id) }, undefined, spawn)
  if (ok) {
    logged.add(spawn.id)
    reactTo(spawn.id, 'log')
    findMoment(spawn, best, tiers)
  }
  return ok
}

// A click: log it if not yet, else read its entry (what it is and what to do next).
function noteOrSight(spawn: Spawn, def: CreatureDef) {
  if (sightNow(spawn)) return
  if (logged.has(spawn.id)) notify(`${tierWord(spawn.rarity)}${def.name}, ${spawn.weightKg} kg. ${loggedHint(def, spawn)}.`)
}


// Every live creature, from the server. Slots keep their spawn while it lives, so motion never restarts.
const BEFRIEND_MOMENT_MS = 6000
export function showSpawns(list: Spawn[]) {
  const live = new Map(list.map((sp) => [sp.id, sp]))
  for (const s of slots) {
    if (!s.spawn) continue
    const next = live.get(s.spawn.id)
    if (next) {
      if (s.spawn.takenBy === null && next.takenBy !== null && !isMe(next.takenBy) && s.def) {
        notify(isUnlocked(s.def.id) ? `${nameOf(next.takenBy)} befriended the ${s.def.name}.` : 'Another scholar befriended one.')
      }
      if (s.spawn.den && !next.den) {
        s.spawn = next
        emerge(s, next)
      }
      if (s.spawn.takenBy === null && next.takenBy !== null && isMe(next.takenBy)) {
        if (next.rarity !== 'normal') playSound('flash') // a rare friend is a memory: the camera flash (KJ, 18 Nov)
        holdMoment(BEFRIEND_MOMENT_MS) // eating, fanfare, coins and the new name get the stage to themselves
        react(s, 'eat', true) // it eats the bait, then the bell and coins a beat later
        playEatThenBefriend()
        celebrate()
        befriendFx(s)
      }
      if (next.reaction && next.reaction.at !== s.spawn.reaction?.at && serverNow() - next.reaction.at < 8000) {
        react(s, next.reaction.kind, isMe(next.reaction.by))
        if (isMe(next.reaction.by)) {
          showOfferResult(next.reaction)
          if (next.reaction.kind === 'swat') {
            wound() // only a swat hurts: a red flash and a thud
          }
        }
      }
      s.spawn = next
      live.delete(next.id)
      continue
    }
    release(s)
  }
  // Wild creatures and your own friend come first: in a crowd, other people's followers filled every slot (audit, 14 Dec).
  const othersFriend = (sp: Spawn) => sp.takenBy !== null && !isMe(sp.takenBy)
  for (const sp of [...live.values()].sort((a, b) => Number(othersFriend(a)) - Number(othersFriend(b)))) {
    const def = creatures.find((c) => c.id === sp.creature)
    if (!def) continue
    let free = slots.find((s) => !s.spawn)
    if (!free && !othersFriend(sp)) {
      free = slots.find((s) => s.spawn && othersFriend(s.spawn))
      if (free) release(free)
    }
    if (free) assign(free, sp, def)
  }
}

type XZ = { x: number; z: number }
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const clampScene = (n: number) => Math.min(SCENE_MAX, Math.max(SCENE_MIN, n))

// Distance from p to the segment a-b.
function segmentDistance(a: XZ, b: XZ, p: XZ): number {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2))
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z)
}

// One step of where this player sees the creature: toward its path position, but if shy, never within shyRadiusM
// of the player and never through them. When the player is in the way it goes round them at that radius.
function shyStep(from: XZ, pose: XZ, me: XZ | null, shy: boolean, ms: number, radius?: number): XZ {
  const reach = (SHY_SPEED * ms) / 1000
  let target = pose
  if (shy && me) {
    const R = radius ?? cfg.shyRadiusM * upgradeFactor(client.record, 'boots') // Felt slippers let you closer
    const rPose = flat(pose, me)
    if (rPose < R || segmentDistance(from, pose, me) < R) {
      const r = Math.max(R, Math.min(flat(from, me), rPose))
      const at = Math.atan2(from.z - me.z, from.x - me.x)
      const turn = wrapAngle(Math.atan2(pose.z - me.z, pose.x - me.x) - at)
      const angle = at + Math.sign(turn) * Math.min(Math.abs(turn), reach / r)
      target = { x: me.x + Math.cos(angle) * r, z: me.z + Math.sin(angle) * r }
    }
  }
  target = outOfPens(target) // going round the player never takes it through a Sanctuary pen
  const d = flat(from, target)
  const k = d > reach ? reach / d : 1
  return { x: clampScene(from.x + (target.x - from.x) * k), z: clampScene(from.z + (target.z - from.z) * k) }
}

// The creep (encounter.json): rushing a shape that is within the alert radius startles it for this player only.
function checkStartle(s: Slot, spawn: Spawn, shape: boolean, me: XZ | null) {
  if (!shape || !me || Date.now() < s.startledUntil) return
  const at = s.shown ?? me
  if (flat(at, me) > encounter.alertRadiusM || paceNow() <= encounter.creepMaxSpeed || tiptoeForMs() < encounter.startleGraceMs) return
  s.startledUntil = Date.now() + (guidedNow() ? encounter.guidedStartledSeconds : encounter.startledSeconds) * 1000
  if (guidedNow()) rushed()
  if (!spawn.den) react(s, 'startle', true) // it hops and shows a mark; the nametag says the rest
}

// Shy of this player unless they carry its bait (and it is catalogued for them); never while it is leaving.
// Holding any bait at all keeps it calm: judging a decoy must not send it off (KJ, 24 Nov: it backed away mid-offer and the server refused for distance).
const carryingAnyBait = () => Object.values(client.record?.inventory.bait ?? {}).some((n) => n > 0)
const shyOf = (spawn: Spawn, pose: Pose) => !pose.leaving && !isHeld(spawn.holds, serverNow()) && !(isUnlocked(spawn.creature) && !veiled(spawn) && (carryingBaitFor(spawn) || carryingAnyBait()))

function tweenChunk(s: Slot, now: number, m: NonNullable<ReturnType<typeof spawnMotion>>, spawn: Spawn, me: XZ | null) {
  const posing = sitting(spawn.id)
  const answering = answeringMe(spawn)
  const facing = asking === spawn.id || offeringTo(spawn.id) || answering
  const sig = `${(spawn.holds ?? []).map((h) => h[1]).join()}${posing ? '|posing' : ''}${facing ? '|facing' : ''}`
  if (sig !== s.holdSig) {
    s.holdSig = sig
    s.tweenEndsAt = 0 // held or let go: re-aim now, not at the end of this half second
  }
  if (now < s.tweenEndsAt - 50) return
  const t0 = Math.abs(now - s.tweenEndsAt) < CHUNK_JOIN_MS ? s.tweenEndsAt : now
  const a = poseAt(m, t0)
  const start = s.shown ?? { x: a.x, z: a.z }
  const shy = shyOf(spawn, a)
  const startled = Date.now() < s.startledUntil
  const R = (startled ? encounter.startledRadiusM : cfg.shyRadiusM * upgradeFactor(client.record, 'boots')) + SHY_NEAR_M
  const displaced = flat(start, a) > 0.05
  const active = displaced || (shy && me !== null && Math.min(flat(start, me), flat(a, me)) < R + 2)
  const ms = active || posing || facing ? SHY_CHUNK_MS : CHUNK_MS // facing you: it turns round briskly
  const b = poseAt(m, t0 + ms)
  const end = answering ? start : active ? shyStep(start, b, me, shy, ms, startled ? encounter.startledRadiusM : undefined) : { x: b.x, z: b.z }
  // Facing: as it was while it is photographed; you while you offer it bait; else a player it is shy of while they are close; else where it is going.
  const moved = flat(start, end)
  const yaw = posing
    ? s.yaw ?? a.yawDeg
    : me && (facing || (shy && flat(end, me) < R))
      ? (Math.atan2(me.x - end.x, me.z - end.z) * 180) / Math.PI
      : displaced && moved > 0.02
        ? (Math.atan2(end.x - start.x, end.z - start.z) * 180) / Math.PI
        : b.yawDeg
  Tween.createOrReplace(s.anchor, {
    mode: Tween.Mode.Move({ start: v(start.x, GROUND_Y, start.z), end: v(end.x, GROUND_Y, end.z) }),
    duration: ms,
    easingFunction: EasingFunction.EF_LINEAR
  })
  Tween.createOrReplace(s.rig, {
    mode: Tween.Mode.Rotate({ start: yawQ(s.yaw ?? a.yawDeg), end: yawQ(yaw) }),
    duration: ms,
    easingFunction: EasingFunction.EF_LINEAR
  })
  s.shown = end
  s.yaw = yaw
  s.tweenEndsAt = t0 + ms
}

// The label over a wild creature says what it is and what to do next (playtest 13 Nov: that went in the pointer's
// hover text, which phones cut off; the hover is now one word). Hidden beyond LABEL_M so the lawn is not a wall of text.
const LABEL_M = 35
function updateLabel(s: Slot, def: CreatureDef, spawn: Spawn, pose: Pose, me: XZ | null, inReach: boolean) {
  const catalogued = isUnlocked(def.id)
  const at = s.shown ?? pose
  const dist = me ? flat(at, me) : Infinity
  const shyZone = me !== null && !pose.leaving && dist < cfg.shyRadiusM * upgradeFactor(client.record, 'boots') + SHY_NEAR_M
  const shy = shyOf(spawn, pose)
  const hazy = catalogued && veiled(spawn)
  const shape = catalogued && !hazy && shapeOf(spawn)
  const startled = Date.now() < s.startledUntil
  const home = pose.leaving ? ' · heading home' : ''
  let text = ''
  let tag = ''
  if (dist > LABEL_M) text = ''
  else if (!catalogued) {
    tag = 'Unknown'
    text = def.opensAt ? `Locked: opens at ${def.opensAt} rank` : 'Locked'
  } else if (shape) {
    tag = 'A shadow in the trees'
    text = startled ? 'It saw you! Wait a moment' : sketched.has(spawn.id) ? 'Photographed' : dist - bodyRadius(def, spawn.weightKg) <= researchConfig.sketchRangeM ? 'Tap to photograph' : 'Walk closer to photograph it'
  } else if (hazy) {
    tag = `Something ${rarityWord(spawn.rarity)}`
    text = `Hand in a ${rarityWord(spawn.rarity)} sample at the library`
  } else {
    const strange = mutationById(spawn.mutation)?.name // a resident out for a walk
    tag = `${spawn.grand ? 'GRAND ' : ''}${strange ? `${strange} ` : ''}${tierWord(spawn.rarity)}${def.name}${home}${logged.has(spawn.id) ? `\n${spawn.weightKg} kg` : ''}`
    const bait = carryingBaitFor(spawn)
    text = spawn.grand && !spawn.grand.paid
      ? `Grand Hunt: ${spawn.grand.have}/${spawn.grand.need} scholars have found it${logged.has(spawn.id) ? '' : '. Tap to note it'}`
      : !logged.has(spawn.id)
      ? 'Tap to note it'
      : bait && inReach
        ? 'Tap to offer bait'
        : bait
          ? 'Go closer to offer bait'
          : !reached(def.id, 'identified')
            ? 'Study it at the library'
            : 'It looks hungry'
  }
  if (photoButtonFor(s.anchor)) text = '' // the Photograph button is the one prompt
  if (!nametagsShown()) tag = ''
  s.plate('')
  if (TextShape.get(s.label).text !== text) TextShape.getMutable(s.label).text = text
  const shown = TextShape.get(s.tag)
  if (shown.text !== tag) TextShape.getMutable(s.tag).text = tag
  const tint = TAG_TINT[hazy || !catalogued ? 'normal' : spawn.rarity]
  if (shown.textColor?.r !== tint.r || shown.textColor?.g !== tint.g) TextShape.getMutable(s.tag).textColor = tint
  // Not on top of an offer's answer (KJ, 30 Nov): giving away your last bait makes creatures shy again in the same moment,
  // and "Perhaps some bait?" landed with the reaction. One you have offered to never says it.
  if (offering() || asking !== '') offeredAt = Date.now()
  if (offeringTo(spawn.id) || asking === spawn.id) s.shyNoticed = true
  if (shyZone && shy && catalogued && !s.shyNoticed) {
    s.shyNoticed = true
    if (Date.now() - offeredAt > OFFER_QUIET_MS) notify(hazy ? veiledHint(spawn.rarity) : `The ${def.name} is shy. Perhaps some bait?`)
  }
}

// Nametag colours by tier: cream, brass gold, pearl blue.
const TAG_TINT = { normal: Color4.create(1, 0.96, 0.86, 1), gilded: Color4.create(1, 0.82, 0.35, 1), iridescent: Color4.create(0.72, 0.95, 1, 1) }
const isMe = (address: string) => getPlayer()?.userId.toLowerCase() === address.toLowerCase()
const nameOf = (address: string) => avatarName(address) || 'Another scholar'

// Where a creature leaves the grounds: the nearest path exit it can reach without crossing the Academy. From inside the
// building it goes out by the front door first (the walk below aims at doors), so only exits on the lawn side count.
function nearestExit(x: number, z: number): { x: number; z: number } {
  const door = site.nav?.doors.find((d) => d.a === 'outside' || d.b === 'outside')
  const from = roomAt({ x, z }) !== 'outside' && door ? { x: door.at[0], z: door.at[1] - 6 } : { x, z }
  const exits = paths.map((p) => ({ x: p.points[p.points.length - 1][0], z: p.points[p.points.length - 1][1] }))
  const clear = exits.filter((e) => clearOfBuilding(from, e))
  const pool = clear.length > 0 ? clear : exits
  return pool.reduce((best, e) => (Math.hypot(e.x - from.x, e.z - from.z) < Math.hypot(best.x - from.x, best.z - from.z) ? e : best))
}

// A tamed creature: trots after its tamer's avatar until followSeconds are up, then walks to the nearest exit and
// hides there. Each client draws this from the tamer's avatar position, so nothing extra is sent.
// During its special encounter it stays put while the group gathers, then dances on the spot until the pose, facing its
// dancing partner. Hop and turn are short one-shot tweens from this tick, never looping ones (see onboarding.ts).
const DANCE_HOP_M = 0.35
function dance(s: Slot, f: { x: number; z: number; yaw: number }, now: number, moving: boolean, partner: { x: number; z: number } | null | undefined) {
  // A model that has a dance clip plays it (KJ, 25 Nov: Bigfoot just spun on the spot while it has a Dance animation); only a plain shape spins and hops.
  const clip = s.def?.model.glb?.anim.gift
  const animated = moving && !!clip && s.modelOn
  if (animated && clip) {
    s.clipUntil = now + FOLLOW_CHUNK_MS * 2 // kept up each tick; the normal idle/walk logic resumes once the dance ends
    if (s.clip !== clip) playClip(s, clip)
  }
  const up = moving && !animated && Math.floor(now / FOLLOW_CHUNK_MS) % 2 === 0
  // Faces you while you dance together (KJ, 30 Nov); someone only watching sees it face its friend.
  const yaw = partner ? (Math.atan2(partner.x - f.x, partner.z - f.z) * 180) / Math.PI : f.yaw
  Tween.createOrReplace(s.anchor, {
    mode: Tween.Mode.Move({ start: v(f.x, GROUND_Y, f.z), end: v(f.x, GROUND_Y + (up ? DANCE_HOP_M : 0), f.z) }),
    duration: FOLLOW_CHUNK_MS,
    easingFunction: EasingFunction.EF_EASEOUTQUAD
  })
  Tween.createOrReplace(s.rig, { mode: Tween.Mode.Rotate({ start: yawQ(f.yaw), end: yawQ(yaw) }), duration: FOLLOW_CHUNK_MS, easingFunction: EasingFunction.EF_LINEAR })
  s.follow = { ...f, yaw }
  s.tweenEndsAt = now + FOLLOW_CHUNK_MS
}

// Your own companion, when its walk with you ends, heads for your Sanctuary (it lives there now) rather than the forest.
function homeFor(spawn: Spawn): { x: number; z: number } | null {
  const pen = penAt(myPen())
  if (!pen || !spawn.takenBy || !isMe(spawn.takenBy)) return null
  const ids = (client.record?.residents ?? []).map((r) => r.id)
  return spawn.fromResident && ids.includes(spawn.fromResident) ? { x: pen.x, z: pen.z } : null
}

// The hiding spot a companion would sniff out: the right spot of the nearest den within hunt.sniffM of its friend.
const sniffAt = new Map<Slot, number>() // when each companion last snuffled at a den
const SNIFF_BEAT_MS = 2400
const sniffed = new Set<string>() // dens this player's companion has already announced
function scentNear(p: { x: number; z: number }): { key: string; spot: { x: number; z: number }; reach: number } | null {
  const hunt = companion.hunt
  if (!hunt) return null
  let best: { key: string; spot: { x: number; z: number }; reach: number } | null = null
  let bestD = hunt.sniffM
  for (const x of slots) {
    const d = x.spawn?.den
    if (!x.spawn || !d || !x.def || ranOut(x.spawn, serverNow())) continue
    const c = denCentre(d)
    const dist = Math.hypot(c.x - p.x, c.z - p.z)
    if (dist > bestD) continue
    bestD = dist
    const k = scaleForWeight(x.def, x.spawn.weightKg)
    best = { key: `${x.spawn.id}:${d.bolts}`, spot: d.spots[d.right], reach: (Math.max(x.def.model.greybox.scale[0], x.def.model.greybox.scale[2]) * k * 1.45) / 2 }
  }
  return best
}

// A spot nudged out of the way of any sample lying on the grounds: a creature never stands on one (KJ, 17-18 Nov: it covered it).
function clearOfSamples(at: { x: number; z: number }, size: number): { x: number; z: number } {
  const clear = 1.3 + size / 2
  let out = at
  for (const p of sampleSpots()) {
    const d = Math.hypot(out.x - p.x, out.z - p.z)
    if (d >= clear) continue
    const away = d > 0.01 ? { x: (out.x - p.x) / d, z: (out.z - p.z) / d } : { x: 1, z: 0 }
    out = { x: p.x + away.x * clear, z: p.z + away.z * clear }
  }
  return out
}

function updateFollower(s: Slot, spawn: Spawn, def: CreatureDef, m: NonNullable<ReturnType<typeof spawnMotion>>, now: number) {
  const tamedAt = spawn.tamedAt ?? now
  if (!s.follow) {
    const at = poseAt(m, tamedAt)
    const from = s.shown ?? spawn.emergedFrom // where this player saw it, or the pen a resident set out from
    s.follow = { x: from?.x ?? at.x, z: from?.z ?? at.z, yaw: s.yaw ?? at.yawDeg }
  }
  if (now < s.tweenEndsAt - 30) return
  const f = s.follow
  const enc = client.encounters.find((e) => e.spawnId === spawn.id)
  const phase = enc ? encounterPhase(enc, now) : 'over'
  const tamer = spawn.takenBy ? avatarPosition(spawn.takenBy) : undefined
  if (enc && phase !== 'over') return dance(s, f, now, phase === 'perform' || phase === 'countdown', enc.joined.some(isMe) ? playerXZ() : tamer)
  const following = now < followEndsAt(spawn) && tamer !== undefined
  // Foraging: it trots to where it found something, then comes back.
  const foraging = following && spawn.forage !== undefined && now < spawn.forage.at + companion.forage.trotSeconds * 1000
  const size = def.model.greybox.scale[0] * scaleForWeight(def, spawn.weightKg)
  // Hunting partner (KJ, 13 Nov: something to do with it after the dance and forage): near a hiding creature's den,
  // it trots to the spot the creature is in and sniffs at it. Every client works this out the same way (the den and
  // its friend's position), so everyone sees it point.
  const scent = following && tamer && !foraging ? scentNear(tamer) : null
  if (scent && spawn.takenBy && isMe(spawn.takenBy) && !sniffed.has(scent.key)) {
    sniffed.add(scent.key)
    notify(`Your ${def.name} caught a scent!`)
  }
  if (scent && spawn.takenBy && isMe(spawn.takenBy)) highlightAt(scent.spot.x, 0.8, scent.spot.z, 1.1) // the hiding spot it points at (KJ, 18 Nov)
  let target: { x: number; z: number }
  if (foraging && spawn.forage && tamer) {
    // Beside the find, on the far side from its friend, never on top of it (KJ, 17 Nov: it hid the sample).
    const away = Math.hypot(spawn.forage.x - tamer.x, spawn.forage.z - tamer.z) || 1
    const gap = 1.6 + size / 2
    target = { x: spawn.forage.x + ((spawn.forage.x - tamer.x) / away) * gap, z: spawn.forage.z + ((spawn.forage.z - tamer.z) / away) * gap }
  } else if (foraging && spawn.forage) target = spawn.forage
  else if (scent && tamer) {
    // Behind the spot, on the far side from its friend, so it points the way without standing between them and the
    // spot they want to tap (playtest 13 Nov: it covered the spots).
    const away = Math.hypot(scent.spot.x - tamer.x, scent.spot.z - tamer.z) || 1
    const gap = scent.reach + size / 2 + 0.6
    target = { x: scent.spot.x + ((scent.spot.x - tamer.x) / away) * gap, z: scent.spot.z + ((scent.spot.z - tamer.z) / away) * gap }
  } else if (following && tamer) {
    const pack = packOf(spawn.takenBy ?? '', now)
    const widest = Math.max(size, ...pack.map(widthOf))
    const lead = pack[0] ?? s
    // The leader keeps to its own side of its friend; the rest take their places beside it.
    target = heelSpot(tamer, lead.follow ?? f, Math.max(0, pack.indexOf(s)), FOLLOW_GAP_M + widest, widest + FOLLOW_ELBOW_M)
  } else target = homeFor(spawn) ?? nearestExit(f.x, f.z)
  target = clearOfSamples(target, size) // never stand on a sample (KJ, 18 Nov)
  // A follower matches its friend's pace (KJ, 17 Nov: it could not keep up with a jogging player): a little faster than
  // they move, so it closes the gap, and never slower than its own trot.
  if (tamer) {
    const prev = s.pace
    const mps = prev && now > prev.t ? Math.hypot(tamer.x - prev.x, tamer.z - prev.z) / ((now - prev.t) / 1000) : 0
    s.pace = { x: tamer.x, z: tamer.z, t: now, mps: prev ? prev.mps * 0.7 + Math.min(mps, 14) * 0.3 : 0 }
  }
  // Sprints with its friend (KJ, 17 Nov): the further behind it is, the faster it runs to catch up.
  const lag = Math.hypot(target.x - f.x, target.z - f.z)
  // An errand (a forage find, a scent) is a readable trot, not a sprint (KJ, 18 Nov: it moved too fast going to sniff something out); the catch-up sprint is for keeping up with its friend.
  const errand = following && (foraging || !!scent)
  const speed = errand ? def.walkSpeed * ERRAND_SPEEDUP : following ? Math.max(def.walkSpeed * FOLLOW_SPEEDUP, (s.pace?.mps ?? 0) * 1.3, (lag - 0.4) * 3.5) : def.walkSpeed * EXIT_SPEEDUP
  // Through doors, never walls (17 Nov, KJ: a creature leaving the Librarian must use the exit): aim at the next door on
  // the way to the target, as the goal arrows do. Not while sniffing at a den (that is out on the lawn).
  const aim = scent ? target : nextWaypoint(f, target)
  const dx = aim.x - f.x
  const dz = aim.z - f.z
  const d = Math.hypot(dx, dz)
  // The sniff (KJ, 25 Nov): wisps drift from it toward the spot, thicker the nearer you are; once it is there it nods and snuffles on a beat.
  if (scent && tamer && spawn.takenBy && isMe(spawn.takenBy)) {
    scentTrail({ x: f.x, z: f.z }, scent.spot, Math.max(0, Math.min(1, 1 - Math.hypot(tamer.x - scent.spot.x, tamer.z - scent.spot.z) / (companion.hunt?.sniffM ?? 14))))
    if (d <= 0.8 && now - (sniffAt.get(s) ?? 0) > SNIFF_BEAT_MS) {
      sniffAt.set(s, now)
      react(s, 'sniff', false)
      playSniff()
    }
  }
  const step = Math.min(d, (speed * FOLLOW_CHUNK_MS) / 1000)
  // A follower that is already beside its friend stands (idle clip) instead of creeping about its gap (KJ, 25 Nov: not idling when still).
  const next = d > (following && !errand ? 0.35 : 0.05) ? { x: f.x + (dx / d) * step, z: f.z + (dz / d) * step, yaw: (Math.atan2(dx, dz) * 180) / Math.PI } : { ...f }
  // Arrived beside its find: face it.
  if (foraging && spawn.forage && d <= 0.3) next.yaw = (Math.atan2(spawn.forage.x - f.x, spawn.forage.z - f.z) * 180) / Math.PI
  if (!following && Math.hypot(target.x - f.x, target.z - f.z) <= 0.05) {
    // Reached the exit: hide here until the server removes it.
    Tween.createOrReplace(s.anchor, { mode: Tween.Mode.Move({ start: v(0, HIDDEN_Y, 0), end: v(0, HIDDEN_Y, 0) }), duration: 1, easingFunction: EasingFunction.EF_LINEAR })
    s.tweenEndsAt = Infinity
    return
  }
  Tween.createOrReplace(s.anchor, {
    mode: Tween.Mode.Move({ start: v(f.x, GROUND_Y, f.z), end: v(next.x, GROUND_Y, next.z) }),
    duration: FOLLOW_CHUNK_MS,
    easingFunction: EasingFunction.EF_LINEAR
  })
  Tween.createOrReplace(s.rig, {
    mode: Tween.Mode.Rotate({ start: yawQ(f.yaw), end: yawQ(next.yaw) }),
    duration: FOLLOW_CHUNK_MS,
    easingFunction: EasingFunction.EF_LINEAR
  })
  s.follow = next
  s.tweenEndsAt = now + FOLLOW_CHUNK_MS
  const what = veiled(spawn) ? `${rarityWord(spawn.rarity)} find` : `${tierWord(spawn.rarity).toLowerCase()}${def.name}`
  // Your own companion names what it can do, over its head (playtest 12 Nov: the card's buttons went unnoticed).
  const mine = isMe(spawn.takenBy ?? '')
  const name = what[0].toUpperCase() + what.slice(1)
  s.plate(!following || !isUnlocked(def.id) ? '' : mine ? `Your ${name}` : `${nameOf(spawn.takenBy ?? '')}'s ${name}`, def.model.greybox.scale[1] * (Transform.get(s.rig).scale.y || 1) + 0.5)
  if (TextShape.get(s.label).text !== '') TextShape.getMutable(s.label).text = ''
  if (TextShape.get(s.tag).text !== '') TextShape.getMutable(s.tag).text = ''
}

// One scholar's followers, longest befriended first (their places behind the scholar, shared/companion.ts heelSpot).
function packOf(address: string, now: number): Slot[] {
  return slots
    .filter((x) => x.spawn?.takenBy === address && now < followEndsAt(x.spawn))
    .sort((a, b) => (a.spawn!.tamedAt ?? 0) - (b.spawn!.tamedAt ?? 0) || a.spawn!.id.localeCompare(b.spawn!.id))
}
const widthOf = (x: Slot) => (x.def && x.spawn ? 2 * bodyRadius(x.def, x.spawn.weightKg) * (mutationById(x.spawn.mutation)?.scale ?? 1) : 1)

// The creature this player befriended, while it still follows them (the companion card's actions).
export function myCompanion(): Spawn | null {
  const now = serverNow()
  for (const s of slots) if (s.spawn?.takenBy && isMe(s.spawn.takenBy) && now < followEndsAt(s.spawn)) return s.spawn
  return null
}

// Where this player sees a tamed creature right now (for joining its encounter), if it is shown.
export function followerSpot(spawnId: string): { x: number; z: number; top: number } | null {
  const s = slots.find((x) => x.spawn?.id === spawnId)
  if (!s?.follow) return null
  // top: just above its head, so a tall creature's countdown is not hidden inside it (KJ, 18 Nov)
  const top = s.def && s.spawn ? s.def.model.greybox.scale[1] * scaleForWeight(s.def, s.spawn.weightKg) : 1.6
  return { x: s.follow.x, z: s.follow.z, top }
}

// The Grand Hunt beast when it is out in the open (not hiding in its den), for the helper scholars to walk to; null otherwise.
// The Grand Hunt on now, for the on-screen chip (KJ, 25 Nov: "an icon to know it is active and how much longer"): seconds left, scholars who have logged it, and how many it needs.
// Where this player's screen has a creature now, for the messages the server range-checks (0,0 when it is not drawn).
const drawnAt = (spawnId: string) => slots.find((s) => s.spawn?.id === spawnId)?.shown ?? undefined
export function seenAt(spawnId: string): { seenX: number; seenZ: number } {
  const at = slots.find((s) => s.spawn?.id === spawnId)?.shown
  return { seenX: at?.x ?? 0, seenZ: at?.z ?? 0 }
}
export function grandHunting(): { left: number; have: number; need: number } | null {
  for (const s of slots) {
    const sp = s.spawn
    if (sp?.grand && !sp.grand.paid && sp.takenBy === null && sp.expiresAt > serverNow()) return { left: Math.max(0, Math.ceil((sp.expiresAt - serverNow()) / 1000)), have: Math.max(sp.grand.have, sp.grand.helpers ?? 0), need: sp.grand.need }
  }
  return null
}
// How many NPC helpers are with the player: while a Grand Hunt beast is live and unclaimed, hiding or not (grandBeast only answers once it is in the open).
export function grandHelpers(): number {
  for (const s of slots) {
    const sp = s.spawn
    if (sp?.grand && !sp.grand.paid && sp.takenBy === null && sp.expiresAt > serverNow()) return sp.grand.helpers ?? 0
  }
  return 0
}
export function grandBeast(): { x: number; z: number; helpers: number } | null {
  const now = serverNow()
  for (const s of slots) {
    const sp = s.spawn
    if (!sp?.grand || sp.grand.paid || sp.takenBy !== null || sp.den) continue
    const m = spawnMotion(sp, creatures, paths)
    if (!m) continue
    const pose = poseAt(m, now)
    if (!pose.leaving) return { ...(s.shown ?? { x: pose.x, z: pose.z }), helpers: sp.grand.helpers ?? 0 }
  }
  return null
}

// Every wild creature on the grounds now, catalogued or not (the soundscape hushes near any of them).
export function wildCreatures(): { id: string; x: number; z: number }[] {
  const now = serverNow()
  const out: { id: string; x: number; z: number }[] = []
  for (const s of slots) {
    const m = s.spawn && s.spawn.takenBy === null && spawnMotion(s.spawn, creatures, paths)
    if (!s.spawn || !m) continue
    const den = s.spawn.den
    if (den) {
      out.push({ id: s.spawn.id, ...den.spots[den.right] }) // hiding: where it really is (the birds hush there)
      continue
    }
    const pose = poseAt(m, now)
    if (!pose.leaving) out.push({ id: s.spawn.id, ...(s.shown ?? { x: pose.x, z: pose.z }) })
  }
  return out
}

// Where the wild, catalogued creatures this player can read are now (not leaving, not following anyone, not veiled),
// for the goal track's arrows and the compass.
// match: only spawns it accepts; omit for any.
export function creatureSpots(match?: (spawn: Spawn) => boolean): { x: number; z: number }[] {
  const now = serverNow()
  const out: { x: number; z: number }[] = []
  for (const s of slots) {
    const m = s.spawn && s.spawn.takenBy === null && spawnMotion(s.spawn, creatures, paths)
    if (!s.spawn || !m || !isUnlocked(s.spawn.creature) || veiled(s.spawn) || (match && !match(s.spawn))) continue
    if (guidedNow() && s.spawn.id !== focusId) continue // guided onboarding: the arrows lead to the creature this step needs
    if (ranOut(s.spawn, now)) continue
    if (s.spawn.den) {
      // Hiding: arrows lead to where its tracks start; the prints do the rest (KJ, 13 Nov). Once the player has reached
      // that start, this trail is theirs to follow and gives no arrow target.
      if (!walkedTrails.has(trailKey(s.spawn))) out.push(s.spawn.den.from)
      continue
    }
    const pose = poseAt(m, now)
    if (!pose.leaving) out.push(s.shown ?? { x: pose.x, z: pose.z }) // where this player sees it, shying included
  }
  return out
}

function update() {
  const now = serverNow()
  const me = playerXZ()
  const trails: Trail[] = []
  const dens: DenView[] = []
  const subjects: PhotoSubject[] = [] // creatures that still need this player's photograph
  const wasFocus = focusId
  focusId = guidedNow() ? chooseFocus(me) : ''
  if (focusId !== '' && focusId !== wasFocus) announceTrail(focusId)
  const foggy = fogActive(client.fog, now)
  for (const s of slots) {
    const spawn = s.spawn
    const def = s.def
    const m = spawn && spawnMotion(spawn, creatures, paths)
    if (!spawn || !def || !m) continue
    const catalogued = isUnlocked(def.id)
    const hazy = catalogued && veiled(spawn)
    judgeNear(s, me)
    setLook(s, def, spawn, catalogued)
    if (!inPicture(spawn.id)) {
      setHidden(s, true)
      continue
    }
    if (spawn.takenBy !== null) {
      setHidden(s, false)
      updateFollower(s, spawn, def, m, now)
      fadeOut(s, def, spawn, catalogued, 99) // a follower does not fade: it just walks off when its time is up (KJ, 17 Nov)
      setHover(s, isMe(spawn.takenBy) ? `Your ${def.name}` : hazy ? `Something ${rarityWord(spawn.rarity)}` : !catalogued ? 'Locked' : logged.has(spawn.id) ? 'Noted' : 'Note')
      continue
    }
    if (spawn.den) {
      setHidden(s, true)
      if (ranOut(spawn, now)) {
        traceStale(spawn, now)
        continue // prints and spots go together
      }
      if (me && flat(spawn.den.from, me) <= TRAIL_REACHED_M) walkedTrails.add(trailKey(spawn))
      const feet = Math.min(1.6, Math.max(0.7, scaleForWeight(def, spawn.weightKg) * def.model.greybox.scale[0])) // bigger creature, bigger feet
      const left = ((spawn.hiddenUntil ?? now + 1e9) - now) / 1000 // its trail and spots pulse as it nears slipping away
      trails.push({ id: spawn.id, signs: denSigns(spawn.den), color: catalogued && !hazy && !shapeOf(spawn) ? hexToColor(def.model.greybox.color) : null, feet, left })
      const k = scaleForWeight(def, spawn.weightKg)
      const size = { w: Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * k, h: def.model.greybox.scale[1] * k }
      dens.push({ id: spawn.id, den: spawn.den, foggy, left, size })
      traceTrailEnd(spawn, trails[trails.length - 1], size, left, me)
      continue
    }
    setHidden(s, false)
    const pose = poseAt(m, now)
    fadeOut(s, def, spawn, catalogued, (leavesAt(m) - now) / 1000)
    tweenChunk(s, now, m, spawn, me)
    const near = offerNear(s, spawn, def, m, me)
    checkStartle(s, spawn, catalogued && !hazy && shapeOf(spawn), me)
    updateLabel(s, def, spawn, pose, me, near)
    // One word: the label above says the rest (phones cut long hover text off).
    // Once sketched, the word says so and the tap no longer offers a sketch (KJ, 25 Nov: it kept pointing at a sketch that could not be redone).
    const thinTier = catalogued && !spawn.grand && readsTier(items, client.record?.identifiedSamples, spawn.rarity) && !readsTierPage(client.record, spawn.creature, spawn.rarity)
    const forGoal = catalogued && !hazy && !spawn.grand && spawn.takenBy === null && (goalPhoto(currentGoal(client.record), spawn.creature) || photoWanted(client.record, spawn.creature))
    const wanted = catalogued && ((!hazy && shapeOf(spawn)) || thinTier || forGoal) && (!sketched.has(spawn.id) || !!askedPose(spawn)) && Date.now() >= s.startledUntil
    if (wanted && me && s.shown) subjects.push({ anchor: s.anchor, distM: flat(s.shown, me), reachM: researchConfig.sketchRangeM + bodyRadius(def, spawn.weightKg) - RING_INSIDE_M, shoot: () => { const at = playerXZ(); if (screenFree()) sketchIt(s, spawn, m, at) }, creep: !hazy && shapeOf(spawn) })
    if (catalogued && !hazy && (shapeOf(spawn) || thinTier)) setHover(s, sketched.has(spawn.id) ? 'Photographed' : 'Photograph')
    else if (hazy) setHover(s, `Something ${rarityWord(spawn.rarity)}`)
    else setHover(s, !catalogued ? 'Locked' : !logged.has(spawn.id) ? 'Note' : near && carryingAnyBait() ? (winded(client.record) ? 'Too shaken' : 'Offer bait') : 'Noted') // the word is what the tap does
    if (pose.leaving && !s.leavingNoticed) notify(catalogued && !hazy ? `The ${def.name} wandered off.` : 'It wandered off.')
    s.leavingNoticed = pose.leaving
  }
  updatePhotoZone(subjects)
  drawTrails(trails, foggy)
  drawDens(dens, now)
  hintTracks(trails, me)
}

// A guided player's creature has a fresh trail (KJ, 17 Nov): a bell and one notice, once per creature. The arrows lead to it.
const announced = new Set<string>()
function announceTrail(spawnId: string) {
  const sp = slots.find((x) => x.spawn?.id === spawnId)?.spawn
  if (!sp?.den || announced.has(spawnId)) return
  announced.add(spawnId)
  playSound('fanfare')
  notify('Fresh tracks on the grounds!')
}

// For the phone's >_ console, so a trail that seems to lead nowhere can be explained: what should stand at its end when the player
// gets there, and any trail this screen still holds well after its time. Once per trail.
const TRAIL_END_M = 8
const STALE_LOG_MS = 5000
const traced = new Set<string>()
function traceTrailEnd(spawn: Spawn, trail: Trail, size: { w: number; h: number }, left: number, me: XZ | null) {
  const key = `end:${trailKey(spawn)}`
  if (!me || !spawn.den || traced.has(key) || flat(trail.signs[0], me) > TRAIL_END_M) return
  traced.add(key)
  const at = (p: XZ) => `${p.x.toFixed(0)},${p.z.toFixed(0)}`
  console.log(`[TRACKS] at the end of ${spawn.id}: me ${at(me)}, spots ${spawn.den.spots.map(at).join(' ')}, size ${size.w.toFixed(1)}x${size.h.toFixed(1)}, ${left.toFixed(0)} s left`)
}
function traceStale(spawn: Spawn, now: number) {
  const key = `stale:${trailKey(spawn)}`
  const over = now - (spawn.hiddenUntil ?? now)
  if (over < STALE_LOG_MS || traced.has(key)) return
  traced.add(key)
  console.log(`[TRACKS] ${spawn.id} ran out ${(over / 1000).toFixed(0)} s ago and is still here (last ping ${latency.pingMs} ms${latency.pingSentAt > 0 ? ', one unanswered' : ''})`)
}

// Once a visit, the first time the player comes near a trail: what the signs are for.
const HINT_M = 10
let tracksHinted = false
function hintTracks(trails: Trail[], me: XZ | null) {
  if (tracksHinted || !me) return
  if (!trails.some((t) => t.signs.some((sg) => flat(sg, me) <= HINT_M))) return
  tracksHinted = true
  notify('Something is hiding. Tap a spot to search.')
}

// Hover once a specimen is logged: what the player needs next (playtest 11 Nov: "Sight" with no confirmation).
function loggedHint(def: CreatureDef, spawn: Spawn): string {
  if (!reached(def.id, 'identified')) return 'Noted. Hand in its sample'
  return carryingAnyBait() ? 'Noted. Offer bait' : 'Noted. You have no bait' // never ask for what they cannot do (KJ, 27 Nov)
}

// A wrong bait, acted out (KJ, 18 Nov: it just wandered off, and a gift of coins had no effect at all): everyone nearby sees the
// creature hop, the player who offered sees a mark over it. flee: a startled double hop; swat: one big; shrug: one small, sulking;
// gift: one cheerful, with coins.
const HOPS: Record<string, { n: number; h: number; s: number }> = { flee: { n: 2, h: 0.55, s: 0.5 }, swat: { n: 1, h: 0.8, s: 0.6 }, shrug: { n: 1, h: 0.25, s: 0.9 }, gift: { n: 2, h: 0.4, s: 0.7 }, log: { n: 1, h: 0.35, s: 0.5 }, sketch: { n: 1, h: 0.18, s: 0.45 }, startle: { n: 2, h: 0.6, s: 0.4 }, eat: { n: 3, h: 0.22, s: 0.7 }, sniff: { n: 4, h: 0.1, s: 1.1 }, warm: { n: 2, h: 0.3, s: 0.6 }, cold: { n: 1, h: 0.08, s: 0.9 }, cheer: { n: 3, h: 0.55, s: 0.9 } }
const MARK: Record<string, string> = { log: '!', startle: '!!' } // noticing you; an offer is answered by the body alone (KJ, 26 Nov: the pictures and words confused)
const hops = new Map<Slot, { at: number; kind: string }>()
function react(s: Slot, kind: string, mine: boolean) {
  hops.set(s, { at: Date.now(), kind })
  momentClip(s, kind)
  if (kind === 'flee') {
    const me = playerXZ()
    if (!me || !s.shown || Math.hypot(s.shown.x - me.x, s.shown.z - me.z) < 25) playScuttle() // near enough to hear it
  }
  if (!mine) return
  const text = MARK[kind]
  if (text) countFloat(text, () => (s.shown ? v(s.shown.x, GROUND_Y + 2.2, s.shown.z) : null))
  if (kind === 'gift') {
    celebrate()
    playSound('guitar')
  }
  if (kind === 'shrug') playSound('error')
  // Warmer / colder, shown not told (KJ, 25 Nov: it was all in the banner): a pink glow and a happy double hop, or a cold blue puff and a flat sigh.
  if (kind === 'warm' || kind === 'cold') {
    const p = s.shown
    if (p && s.def) fxBurst(kind === 'warm' ? 'like' : 'dislike', p.x, GROUND_Y + s.def.model.greybox.scale[1] * 1.05, p.z, kind === 'warm' ? Color4.create(1, 0.62, 0.25, 1) : Color4.create(0.55, 0.78, 1, 1))
    playSound(kind === 'warm' ? 'sniffB' : 'error')
  }
  if (kind === 'flee') playSound('error') // a swat has its own thud (ui/hurt.tsx)
}
// Felt feedback on the creature itself (KJ, 24 Nov): a hop and a mark when it is logged, sketched, startled or eats.
export function reactTo(spawnId: string, kind: 'log' | 'sketch' | 'startle' | 'eat') {
  const s = slots.find((x) => x.spawn?.id === spawnId)
  if (s) react(s, kind, true)
}
// Which creature is mine (KJ, 25 Nov: a name over its head means looking up): a soft gold ring on the ground under my own companion, pulsing
// gently. Two flat planes back to back, like fx.ts's rings; created on first use and parked when there is no companion.
let friendRing: Entity | null = null
function stepFriendRing() {
  const pal = myCompanion()
  const at = pal ? followerSpot(pal.id) : null
  if (!at || !pal || !inPicture(pal.id) || serverNow() - (pal.tamedAt ?? 0) < 1200) {
    if (friendRing) Transform.getMutable(friendRing).position = v(0, HIDDEN_Y, 0)
    return
  }
  if (!friendRing) {
    friendRing = engine.addEntity()
    Transform.create(friendRing, { position: v(0, HIDDEN_Y, 0) })
    for (const flip of [90, -90]) {
      const face = engine.addEntity()
      Transform.create(face, { parent: friendRing, rotation: Quaternion.fromEulerDegrees(flip, 0, 0) })
      MeshRenderer.setPlane(face)
      Material.setBasicMaterial(face, { texture: Material.Texture.Common({ src: 'assets/scene/Images/circleRing.png' }), alphaTexture: Material.Texture.Common({ src: 'assets/scene/Images/circleRing.png' }), alphaTest: 0.5, diffuseColor: Color4.create(1, 0.85, 0.4, 1) })
    }
  }
  const def = creatures.find((c) => c.id === pal.creature)
  const width = def ? Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * scaleForWeight(def, pal.weightKg) : 1
  const d = Math.max(1.5, width * 1.5) * (1 + 0.05 * Math.sin(Date.now() / 450))
  const t = Transform.getMutable(friendRing)
  t.position = v(at.x, 0.1, at.z)
  t.scale = v(d, 1, d)
}
function stepReactions() {
  const now = Date.now()
  for (const [s, h] of hops) {
    const spec = HOPS[h.kind]
    const t = (now - h.at) / 1000 / spec.s
    const g = s.def?.model.greybox
    if (!g) {
      hops.delete(s)
      continue
    }
    const base = g.scale[1] / 2
    if (t >= 1) {
      Transform.getMutable(s.body).position = v(0, base, 0)
      Transform.getMutable(s.skin).position = v(0, 0, 0)
      Transform.getMutable(s.dark).position = v(0, 0, 0)
      hops.delete(s)
      continue
    }
    const lift = spec.h * Math.abs(Math.sin(t * Math.PI * spec.n))
    Transform.getMutable(s.body).position = v(0, base + lift, 0)
    Transform.getMutable(s.skin).position = v(0, lift, 0)
    Transform.getMutable(s.dark).position = v(0, lift, 0)
  }
}

export function initCreatures() {
  // Answer an offer at once with a sniff; whether the bait is taken is the server's call.
  onOfferSent((id) => {
    const s = slots.find((x) => x.spawn?.id === id)
    if (!s) return
    react(s, 'sniff', false)
    playSniff()
  })
  engine.addSystem(stepAsking)
  // The local half of a hold (ui/hold.ts): the same interval the server will confirm, applied now.
  onLocalHold((spawnId, on) => {
    const sp = slots.find((x) => x.spawn?.id === spawnId)?.spawn
    if (!sp || sp.takenBy !== null) return
    const now = serverNow()
    const holds = sp.holds ?? []
    const last = holds[holds.length - 1]
    if (on) {
      if (last && last[1] >= now - 400) last[1] = now + 12_000
      else holds.push([now, now + 12_000])
    } else if (last && last[1] > now) last[1] = Math.max(last[0], now)
    sp.holds = holds
  })
  engine.addSystem(checkSketches)
  engine.addSystem(spotRare)
  engine.addSystem(grandOpening)
  engine.addSystem(dryOff)
  // Ambient magic (fx.ts): rare creatures leave a slow trail of glints; a hiding creature's spots hold a few drifting fireflies (centred on
  // all of its spots, so which one hides it stays unknown).
  addAmbientSource(() => {
    const out: Ambient[] = []
    for (const s of slots) {
      const sp = s.spawn
      if (!sp || !s.def || sp.takenBy !== null || ranOut(sp, serverNow())) continue
      if (sp.den) {
        const n = sp.den.spots.length
        if (n === 0) continue
        const cx = sp.den.spots.reduce((a, p) => a + p.x, 0) / n
        const cz = sp.den.spots.reduce((a, p) => a + p.z, 0) / n
        const r = Math.min(6, 0.5 + Math.max(...sp.den.spots.map((p) => Math.hypot(p.x - cx, p.z - cz))))
        out.push({ x: cx, y: 0.8, z: cz, kind: 'den', color: Color4.create(0.85, 0.95, 0.55, 1), radius: r })
      } else if (sp.mark === 'soaked' && raining() && !s.hidden) {
        // A weather mark (not a tier): drips fall off it while the rain lasts; it never recolours the body.
        const p = Transform.get(s.anchor).position
        if (p.y > -10) out.push({ x: p.x, y: p.y + 1.1, z: p.z, kind: 'soaked', color: Color4.create(0.55, 0.78, 1, 1), radius: 0.5 })
      } else if (sp.rarity !== 'normal' && !s.hidden) {
        const p = Transform.get(s.anchor).position
        if (p.y > -10) out.push({ x: p.x, y: p.y + 0.9, z: p.z, kind: sp.rarity, color: fxColor(s.def, sp.rarity), radius: 0.9 })
      }
    }
    return out
  })
  // Fetch every creature model now, so the first sighting shows the finished model, not an untextured white one while it downloads (KJ, 24 Nov).
  const preload = engine.addEntity()
  AssetLoad.create(preload, { assets: creatureAssets(creatures) })
  refreshFinishesAs(preload)
  room.onMessage('sightingRefused', (d) => {
    logged.delete(d.spawnId)
  })
  room.onMessage('sightingLogged', (d) => {
    logged.add(d.spawnId)
    reactTo(d.spawnId, 'log')
  })
  for (let i = 0; i < cfg.concurrency.max * 2; i++) slots.push(buildSlot()) // wild ones plus tamed ones following
  initTracks()
  initDens(search)
  engine.addSystem(update)
  engine.addSystem(stepReactions)
  engine.addSystem(stepFriendRing)
  engine.addSystem(stepAnimations)
}
