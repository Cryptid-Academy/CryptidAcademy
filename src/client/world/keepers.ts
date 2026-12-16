// The keepers (KJ, 13 Nov): a Quartermaster behind the counter and a Librarian behind the library desk
// (shared/data/keepers.json). Walking into a keeper's room makes it wave and say one line over its head: its line for
// the current goal when that goal is at its desk, else a greeting. When a goal is done in its room it claps (the
// reward beat). Tapping a keeper opens its desk. AvatarShape NPCs as in Clean the Club (npcCrowdSystem.ts): one stable
// id per keeper per session, created once and never hidden (a hidden AvatarShape keeps its nametag).
import { offStage } from '../stage'
import { cullFar } from '../cull'
import { groundY, pushOut } from '../../../shared/ground'
import { AvatarShape, Billboard, BillboardMode, ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import keepersJson from '../../../shared/data/keepers.json'
import { currentGoal } from '../../../shared/goals'
import { shaken } from '../../../shared/health'
import { site } from '../../../shared/layout'
import { KeeperDef } from '../../../shared/types'
import { route } from '../../../shared/nav'
import { room } from '../../shared/messages'
import { client, oncePerTap, playerXZ } from '../state'
import { focus } from '../calm'
import { inRoom } from '../desks'
import { openCounter } from '../ui/counter'
import { lineFor, talkAt, talking } from '../ui/dialogue'
import { anyPanelOpen } from '../ui/kit'
import { loadingDone } from '../ui/loading'
import { inBeat } from '../onboarding'
import { myCompanion } from '../creatures/creatures'
import { openLibrary } from '../ui/library'
import { openOutfitter } from '../ui/outfitter'
import { npcTag } from './npcTag'

const keepers = (keepersJson as unknown as { keepers: KeeperDef[] }).keepers
const BASE = 'urn:decentraland:off-chain:base-avatars:'
const BODY = { female: `${BASE}BaseFemale`, male: `${BASE}BaseMale` }
export const KEEPER_OPEN_M = 3 // this close to the desk, the keeper starts the conversation
export const KEEPER_REARM_M = 6.5 // and may again once you have been this far off
const SPEECH_Y = 2.75 // above the nameplate
const SAY_MS = 5000 // how long a line stays over the keeper's head
const LEAVE_M = 1.5 // as desks.ts: step this far out of the room to count as having left
const NONCE = Math.floor(Math.random() * 1e9).toString(36) // a fresh avatar id each session (stale cached nametags)
const open = { counter: openCounter, library: openLibrary, upgrades: openOutfitter }
// A keeper's room, or (the Outfitter has none) a few metres round the desk.
const NEAR_DESK_M = 5
const keeperNear = (def: KeeperDef, me: { x: number; z: number }, margin: number) => (site.rooms?.[def.desk] ? inRoom(def.desk, me, margin) : Math.hypot(site[def.desk].x - me.x, site[def.desk].z - me.z) <= NEAR_DESK_M + margin)

type Pt = { x: number; z: number }
type Live = { def: KeeperDef; avatar: Entity; speech: Entity; hit: Entity; stamp: number; inside: boolean; sayUntil: number; armed: boolean; present: boolean; wait: number; walk: { path: Pt[]; legs: number[]; total: number; at: number } | null }
const live: Live[] = []
let lastGoal = ''

function emote(k: Live, id: string) {
  k.stamp += 1
  const a = AvatarShape.getMutable(k.avatar)
  a.expressionTriggerId = id
  a.expressionTriggerTimestamp = k.stamp
}

// For the opening cutscene: make a keeper (by desk) play an emote, and where it stands and faces.
export function keeperEmote(desk: KeeperDef['desk'], id: string) {
  const k = live.find((x) => x.def.desk === desk)
  if (k) emote(k, id)
}
export function keeperStand(desk: KeeperDef['desk']): { x: number; z: number; yawDeg: number } | null {
  const d = keepers.find((x) => x.desk === desk)
  return d ? { x: site[d.desk].x + d.offset.x, z: site[d.desk].z + d.offset.z, yawDeg: d.yawDeg } : null
}

function say(k: Live, line: string) {
  TextShape.getMutable(k.speech).text = line
  k.sayUntil = Date.now() + SAY_MS
}

// Talking to this keeper now (the conversation is tied to its desk).
const talkingHere = (k: Live) => {
  const at = talkAt()
  return !!at && Math.hypot(at.x - site[k.def.desk].x, at.z - site[k.def.desk].z) < 1
}
// Something that should not be cut off: a cutscene (no desk), or a panel that is not a keeper's conversation. Running past
// two desks in a row (KJ, 17 Nov: the second never opened) the next keeper takes over from the last.
const busyElsewhere = (k: Live) => (talking() ? !talkAt() : anyPanelOpen()) && !talkingHere(k)

// ---------- Arrivals (KJ, 24 Nov): a keeper the story has not brought yet is parked out of sight, then walks in ----------
const PARKED = Vector3.create(0, -100, 0)
const WALK_MPS = 1.6
const ARRIVE_DELAY_S = 4 // a breath after the Librarian's scene about the first friend
const arrived = new Set<string>() // this session, until the saved stamp comes back
const stampOf = (k: Live) => `keeper_${k.def.desk}`
const hasTame = () => Object.values(client.record?.creatures ?? {}).some((c) => c.state === 'tamed' || c.state === 'befriended')
const standOf = (k: Live): Pt => ({ x: site[k.def.desk].x + k.def.offset.x, z: site[k.def.desk].z + k.def.offset.z })

function placeAt(k: Live, x: number, z: number, yawDeg: number) {
  const beside = k.walk ? pushOut(x, z) : null
  const clear = beside ? offStage(beside.x, beside.z) : { x, z } // walking in, never through the furniture or a scene
  Transform.getMutable(k.avatar).position = Vector3.create(clear.x, groundY(clear.x, clear.z), clear.z)
  Transform.getMutable(k.avatar).rotation = Quaternion.fromEulerDegrees(0, yawDeg, 0)
  Transform.getMutable(k.hit).position = Vector3.create(x, 1, z)
  Transform.getMutable(k.speech).position = Vector3.create(x, SPEECH_Y, z)
}
function park(k: Live) {
  for (const e of [k.avatar, k.hit, k.speech]) Transform.getMutable(e).position = PARKED
}

function stepArrival(k: Live, dt: number) {
  const rec = client.record
  if (!rec) return
  if (k.walk) {
    const w = k.walk
    w.at += WALK_MPS * Math.min(dt, 0.1)
    let d = w.at
    let leg = 0
    while (leg < w.legs.length - 1 && d > w.legs[leg]) d -= w.legs[leg++]
    const a = w.path[leg]
    const b = w.path[leg + 1]
    const f = w.legs[leg] > 0 ? Math.min(1, d / w.legs[leg]) : 1
    const yaw = (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI
    placeAt(k, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, yaw)
    if (w.at >= w.total) {
      k.walk = null
      k.present = true
      placeAt(k, b.x, b.z, k.def.yawDeg)
      emote(k, 'wave')
      say(k, 'Forgive me for the wait, scholar.')
    }
    return
  }
  if ((rec.stamps?.[`scene:${stampOf(k)}`] ?? 0) > 0 || arrived.has(stampOf(k))) {
    const s = standOf(k)
    placeAt(k, s.x, s.z, k.def.yawDeg) // already arrived in an earlier visit
    k.present = true
    return
  }
  if (!hasTame() || !loadingDone() || talking() || anyPanelOpen() || inBeat()) {
    k.wait = 0
    return
  }
  k.wait += dt
  if (k.wait < ARRIVE_DELAY_S) return
  arrived.add(stampOf(k))
  room.send('seenScene', { id: stampOf(k) })
  const from = { x: site.spawn.x, z: site.nav?.doors[0]?.at[1] ?? site.spawn.z - 18 }
  const path = route(from, standOf(k))
  const legs = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.z - path[i].z))
  k.walk = { path, legs, total: legs.reduce((a, b) => a + b, 0), at: 0 }
}

function update(dt: number) {
  const me = playerXZ()
  const goal = currentGoal(client.record)?.id ?? 'all-done'
  const goalDone = !!client.record && lastGoal !== '' && goal !== lastGoal
  if (client.record) lastGoal = goal
  for (const k of live) {
    if (k.def.arrives && !k.present) {
      stepArrival(k, dt)
      continue
    }
    if (k.sayUntil && Date.now() > k.sayUntil) {
      k.sayUntil = 0
      TextShape.getMutable(k.speech).text = ''
    }
    if (!me) continue
    if (!keeperNear(k.def, me, LEAVE_M)) k.inside = false
    else if (!k.inside && keeperNear(k.def, me, 0)) {
      k.inside = true
      emote(k, 'wave')
      say(k, lineFor(k.def, !!myCompanion() || currentGoal(client.record)?.verb !== 'present'))
    }
    // Walk up to a keeper and they start talking (KJ, 17 Nov), once per visit: it re-arms when you step well away.
    const away = Math.hypot(site[k.def.desk].x - me.x, site[k.def.desk].z - me.z)
    if (focus() === 'cutscene' && away <= KEEPER_OPEN_M) k.armed = false // the hot drink scene is running here: no second conversation after it
    else if (away > KEEPER_REARM_M) k.armed = true
    else if (away <= KEEPER_OPEN_M && talkingHere(k)) k.armed = false // already talking here: not again on close
    else if (k.armed && away <= KEEPER_OPEN_M && loadingDone() && !busyElsewhere(k) && !inBeat()) {
      k.armed = false
      if (!(k.def.desk === 'counter' && shaken(client.record))) open[k.def.desk]() // shaken, she meets you with the cup instead (tea.ts)
    }
    if (goalDone && k.inside) {
      emote(k, 'clap')
      say(k, 'Well done!')
    }
  }
}

export function initKeepers() {
  for (const def of keepers) {
    const desk = site[def.desk]
    const at = Vector3.create(desk.x + def.offset.x, 0, desk.z + def.offset.z)
    const avatar = engine.addEntity()
    Transform.create(avatar, { position: at, rotation: Quaternion.fromEulerDegrees(0, def.yawDeg, 0) })
    cullFar(avatar)
    AvatarShape.create(avatar, {
      id: `keeper-${NONCE}-${def.id}`,
      name: '', // npcTag below: the explorer's own tag adds four letters of the id
      bodyShape: BODY[def.body],
      wearables: def.wearables.map((w) => BASE + w),
      emotes: [],
      skinColor: Color3.create(...def.skin),
      hairColor: Color3.create(...def.hair),
      eyeColor: Color3.create(0.3, 0.22, 0.15),
      expressionTriggerId: 'idle',
      expressionTriggerTimestamp: 0
    })
    npcTag(avatar, def.name)
    // Tap target: an avatar takes no pointer events of its own.
    const hit = engine.addEntity()
    Transform.create(hit, { position: Vector3.create(at.x, 1, at.z), scale: Vector3.create(0.8, 2, 0.8) })
    MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER])
    pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Talk', maxDistance: 6, showFeedback: true } }, oncePerTap(() => open[def.desk]()))
    const speech = engine.addEntity()
    Transform.create(speech, { position: Vector3.create(at.x, SPEECH_Y, at.z) })
    TextShape.create(speech, { text: '', textAlign: TextAlignMode.TAM_BOTTOM_CENTER, fontSize: 1.4, textColor: Color4.create(1, 0.96, 0.86, 1), outlineWidth: 0.15, outlineColor: Color4.create(0.2, 0.08, 0.1, 1), textWrapping: true, width: 4 })
    Billboard.create(speech, { billboardMode: BillboardMode.BM_Y })
    const k: Live = { def, avatar, speech, hit, stamp: 0, inside: false, sayUntil: 0, armed: true, present: !def.arrives, wait: 0, walk: null }
    if (def.arrives) park(k)
    live.push(k)
  }
  engine.addSystem(update)
}
