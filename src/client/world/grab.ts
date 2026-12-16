// Picking something up off the ground: samples (props.ts) and bait patches (forage.ts) share it. The avatar turns to the
// thing and stoops (emote.ts); it stays drawn until the hand reaches it, then a stand-in cube flies into the satchel and
// the tap's notices follow.
import { EasingFunction, engine, Entity, Transform, Tween } from '@dcl/sdk/ecs'
import { itemModel } from '../../../shared/itemModels'
import { newModelEntity, setItemModel } from '../itemModel'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { playPickupEmote } from '../emote'
import { HIDDEN_Y, paint, setGreyboxShape } from '../greybox'
import { playSound } from '../sfx'
import { notify } from '../state'
import { rarityOf } from '../../../shared/rarity'

const v = Vector3.create
// Clean the Club's pickup timing (src/client/collectibleSystem.ts, emoteManager.ts). The pickup is predicted, so the
// server's list drops the thing at once; its source keeps drawing it until the hand reaches it (playtest 12 Nov: it
// vanished before the crouch).
const GRAB_AT_S = 0.8 // into PickUp_Anim_emote.glb, the hand touches the floor: CTC's tuned PICKUP_TOUCH_MS for this clip
const FLY_S = 0.25
const FLY_END = 0.2 // the stand-in's size as it reaches the satchel, against its size on the ground
const TURN_MAX_S = 0.6 // KJ, 18 Nov: face it first. Never wait longer than this for the turn to land

// How the real thing looked on the ground, so the stand-in takes over without a jump.
export type GrabPose = { y: number; rotation: Quaternion; scale: Vector3 }
export type Grab = {
  at: { x: number; z: number }
  color: Color4
  rarity?: ReturnType<typeof rarityOf>
  item?: string // with a model of KJ's (shared/itemModels.ts) it is the model that flies, not the block
  notices: string[] // held back until the hand lands (KJ, 24 Nov: toast, vanishing and hand arrive together)
  land: () => GrabPose // the source stops drawing the thing and says how it looked
}

type GrabPhase = 'idle' | 'turn' | 'stoop' | 'fly'
const state = { phase: 'idle' as GrabPhase, t: 0, token: 0, turned: false }
let current: Grab | null = null // set until the hand has landed
let ghost: Entity // moves; ghostCube (its child) scales
let ghostCube: Entity
let ghostModel: Entity

function hideGhost() {
  Tween.deleteFrom(ghost)
  Tween.deleteFrom(ghostCube)
  Tween.deleteFrom(ghostModel)
  setItemModel(ghostModel, null)
  Transform.getMutable(ghostCube).scale = v(1, 1, 1)
  Transform.getMutable(ghost).position = v(0, HIDDEN_Y, 0)
  paint(ghostCube, null) // stops any shimmer while hidden
  state.phase = 'idle'
}

function land(): { grab: Grab; pose: GrabPose } | null {
  const grab = current
  if (!grab) return null
  current = null
  const pose = grab.land()
  for (const n of grab.notices) notify(n)
  return { grab, pose }
}

export function startGrab(next: Grab) {
  if (state.phase !== 'idle') {
    land() // a second pickup cuts the first short: its beat lands now
    hideGhost()
  }
  current = next
  // Turn to face it, then stoop (KJ, 18 Nov, overriding the 11-12 Nov "never turn": the stoop looked sideways). The stoop
  // starts when the turn resolves, or after TURN_MAX_S whatever happens, so a stuck turn cannot eat it.
  const token = ++state.token
  Object.assign(state, { phase: 'turn', t: 0, turned: false })
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!me) return void (state.turned = true)
  const landed = () => {
    if (state.token === token) state.turned = true
  }
  try {
    movePlayerTo({ newRelativePosition: v(me.x, me.y, me.z), avatarTarget: v(next.at.x, me.y, next.at.z) }).then(landed, landed)
  } catch (e) {
    console.log('[GRAB] turn threw synchronously:', e)
    landed()
  }
}

function stepGrab(dt: number) {
  if (state.phase === 'idle') return
  state.t += dt
  if (state.phase === 'turn') {
    if (!state.turned && state.t < TURN_MAX_S) return
    playPickupEmote()
    Object.assign(state, { phase: 'stoop', t: 0 })
    return
  }
  if (state.phase === 'stoop' && state.t >= GRAB_AT_S) {
    const landed = land()
    if (!landed) return hideGhost()
    const { grab, pose } = landed
    const from = v(grab.at.x, pose.y, grab.at.z)
    Transform.getMutable(ghost).position = from
    const t = Transform.getMutable(ghostCube)
    t.rotation = pose.rotation
    t.scale = pose.scale
    paint(ghostCube, grab.color, grab.rarity)
    const model = grab.item ? itemModel(grab.item) : null
    if (model && setItemModel(ghostModel, grab.item!, { footY: 0, centred: true })) {
      t.scale = v(0, 0, 0) // the model stands in for the block
      const full = Transform.get(ghostModel).scale
      Transform.getMutable(ghostModel).rotation = pose.rotation
      Tween.createOrReplace(ghostModel, { mode: Tween.Mode.Scale({ start: full, end: Vector3.scale(full, FLY_END) }), duration: FLY_S * 1000, easingFunction: EasingFunction.EF_EASEINQUAD })
    }
    const me = Transform.getOrNull(engine.PlayerEntity)?.position
    const to = me ? v(me.x, me.y + 0.1, me.z) : from // the avatar's position is at its hips: into the satchel
    Tween.createOrReplace(ghost, { mode: Tween.Mode.Move({ start: from, end: to }), duration: FLY_S * 1000, easingFunction: EasingFunction.EF_EASEINQUAD })
    if (!model) Tween.createOrReplace(ghostCube, { mode: Tween.Mode.Scale({ start: pose.scale, end: Vector3.scale(pose.scale, FLY_END) }), duration: FLY_S * 1000, easingFunction: EasingFunction.EF_EASEINQUAD })
    playSound('pickup')
    Object.assign(state, { phase: 'fly', t: 0 })
  } else if (state.phase === 'fly' && state.t >= FLY_S) hideGhost()
}

export function initGrab() {
  ghost = engine.addEntity()
  Transform.create(ghost, { position: v(0, HIDDEN_Y, 0) })
  ghostCube = engine.addEntity()
  Transform.create(ghostCube, { parent: ghost })
  setGreyboxShape(ghostCube, 'box')
  ghostModel = newModelEntity(ghost)
  engine.addSystem(stepGrab)
}
