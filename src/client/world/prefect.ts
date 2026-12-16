// The Prefect (V1 phase 2, shared/data/prefect.json): a staff member by the spawn who always says what to do next.
// Tap: he names the current goal (the HUD's own line), and can turn the 3D arrows on for a minute ("Show me the way")
// whatever the Settings say. If the player has sat on the same goal with nothing open for a while, one notice points them
// to him. AvatarShape NPC as the keepers (world/keepers.ts); a fresh avatar id per session.
import { cullFar } from '../cull'
import { AvatarShape, ColliderLayer, engine, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Color3, Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import prefectJson from '../../../shared/data/prefect.json'
import { groundY } from '../../../shared/ground'
import { currentGoal } from '../../../shared/goals'
import { site } from '../../../shared/layout'
import { client, notify, oncePerTap, playerXZ } from '../state'
import { goalText } from '../hud'
import { Node, skipCount, startTalk, talking } from '../ui/dialogue'
import { anyPanelOpen, carriedCount } from '../ui/kit'
import { carryLimitOf } from '../../../shared/upgrades'
import { loadingDone } from '../ui/loading'
import { highlightAt } from '../highlight'
import { mayInterrupt } from '../calm'
import { roughDirection } from '../onboarding'
import { npcTag } from './npcTag'

const prefect = prefectJson as unknown as {
  name: string
  body: 'female' | 'male'
  wearables: string[]
  skin: [number, number, number]
  hair: [number, number, number]
  standAt: { x: number; z: number }
  yawDeg: number
  idleHintSeconds: number
  wayMs: number
  greet: string[]
  next: string
  done: string
  scold: string[]
  approachM: number
}
const BASE = 'urn:decentraland:off-chain:base-avatars:'
const at = { x: site.spawn.x + prefect.standAt.x, z: site.spawn.z + prefect.standAt.z }
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]

let scolded = 0
function talk(auto = false) {
  if (talking()) return
  const text = goalText()
  // He nudges, he never leads: a compass point and a rough distance, no arrows and no glow (KJ, 24 Nov: discovery is the game).
  const hint = (): Node | null => ({ text: `${roughDirection() ?? 'Use your eyes, scholar.'} And please hurry.` })
  const fullLine = carriedCount() >= carryLimitOf(client.record) ? [{ label: 'Satchel full?', go: (): Node | null => ({ text: 'Samples to Mr Quill. Spare bait to Mrs Thistle.' }) }] : []
  const first: Node = text
    ? { text: `${skipCount() > scolded ? pick(prefect.scold) : pick(prefect.greet)} ${prefect.next}${text}.`, choices: [...fullLine, { label: 'Any hint?', go: hint }, { label: 'Thank you', go: () => null }] }
    : { text: prefect.done }
  scolded = skipCount()
  void auto
  startTalk(prefect.name, first, at)
}

// He steps in when you walk up to him (KJ, 24 Nov): once per goal, and again whenever you skipped a conversation since he last spoke.
let inside = false
let lastAuto = 0
function watchApproach() {
  const rec = client.record
  const me = playerXZ()
  if (!rec || !me || !loadingDone()) return
  const near = Math.hypot(me.x - at.x, me.z - at.z) < prefect.approachM
  if (!near) inside = false
  if (!near || inside) return
  if (!mayInterrupt()) return // never during the guided steps (he is a tap away); not over a cutscene or another message: he speaks up when it is quiet, if you are still there
  inside = true
  // every approach opens him (KJ, 24 Nov: it only worked the first time); a short cooldown stops edge flicker
  if (Date.now() - lastAuto < 15000) return
  lastAuto = Date.now()
  talk(true)
}

let idleFor = 0
let lastGoal = ''
let hinted = ''
function watchIdle(dt: number) {
  const rec = client.record
  if (!rec || !loadingDone() || !playerXZ()) return
  const id = currentGoal(rec)?.id ?? ''
  if (id !== lastGoal || anyPanelOpen() || talking()) {
    lastGoal = id
    idleFor = 0
    return
  }
  idleFor += dt
  if (idleFor >= prefect.idleHintSeconds && hinted !== id && mayInterrupt()) {
    hinted = id // once per goal
    notify('Lost? Summon the Prefect from your menu.')
    glowUntil = Date.now() + 25000 // a light on him instead of a sentence nobody reads (KJ, 24 Nov)
  }
}

// The floor glow marks the Prefect after the idle hint, until the player reaches him (or 25 s pass).
let glowUntil = 0
export const lostNow = () => Date.now() < glowUntil
export const lostStamp = () => glowUntil
// The satchel just filled: the Prefect button pulses and he glows, so the player knows who to ask (KJ, 25 Nov).
// The Prefect button (KJ, 25 Nov: finding him on foot is bad when you are lost): stands the player in front of him, facing him.
export function goToPrefect() {
  const yaw = (prefect.yawDeg * Math.PI) / 180
  glowUntil = 0
  void movePlayerTo({ newRelativePosition: Vector3.create(at.x + Math.sin(yaw) * 2.4, 0, at.z + Math.cos(yaw) * 2.4), cameraTarget: Vector3.create(at.x, 1.6, at.z) })
}
function glowPrefect() {
  const me = playerXZ()
  if (Date.now() > glowUntil || !me) return
  if (Math.hypot(me.x - at.x, me.z - at.z) < prefect.approachM) glowUntil = 0
  else highlightAt(at.x, 0, at.z, 1.6)
}

export function initPrefect() {
  const avatar = engine.addEntity()
  Transform.create(avatar, { position: Vector3.create(at.x, groundY(at.x, at.z), at.z), rotation: Quaternion.fromEulerDegrees(0, prefect.yawDeg, 0) })
  cullFar(avatar)
  AvatarShape.create(avatar, {
    id: `prefect-${Math.floor(Math.random() * 1e9).toString(36)}`,
    name: '', // npcTag below: the explorer's own tag adds four letters of the id
    bodyShape: `${BASE}Base${prefect.body === 'female' ? 'Female' : 'Male'}`,
    wearables: prefect.wearables.map((w) => BASE + w),
    emotes: [],
    skinColor: Color3.create(...prefect.skin),
    hairColor: Color3.create(...prefect.hair),
    eyeColor: Color3.create(0.3, 0.22, 0.15),
    expressionTriggerId: 'idle',
    expressionTriggerTimestamp: 0
  })
  npcTag(avatar, prefect.name)
  const hit = engine.addEntity()
  Transform.create(hit, { position: Vector3.create(at.x, 1, at.z), scale: Vector3.create(0.8, 2, 0.8) })
  MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER])
  pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Ask what is next', maxDistance: 8, showFeedback: true } }, oncePerTap(() => talk()))
  engine.addSystem(watchIdle)
  engine.addSystem(glowPrefect)
  engine.addSystem(watchApproach)
}
