// The Prefect (V1 phase 2, shared/data/prefect.json): a staff member by the spawn who always says what to do next.
// Tap: he names the current goal (the HUD's own line), and can turn the 3D arrows on for a minute ("Show me the way")
// whatever the Settings say. If the player makes no progress for a while, he says one tip and
// the way lights up (watchStuck). AvatarShape NPC as the keepers (world/keepers.ts); a fresh avatar id per session.
import { cullFar } from '../cull'
import { AvatarShape, ColliderLayer, engine, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Color3, Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import prefectJson from '../../../shared/data/prefect.json'
import { groundY } from '../../../shared/ground'
import { currentGoal, goalCount, inOnboarding, residentToShow } from '../../../shared/goals'
import { site } from '../../../shared/layout'
import { carrying, client, holdingFor, notify, oncePerTap, playerXZ } from '../state'
import { goalText } from '../hud'
import { Node, skipCount, startTalk, talking } from '../ui/dialogue'
import { carriedCount } from '../ui/kit'
import { settingsOf } from '../../../shared/settings'
import { GoalDef } from '../../../shared/types'
import { carryLimitOf, upgrades } from '../../../shared/upgrades'
import { myCompanion } from '../creatures/creatures'
import { loadingDone } from '../ui/loading'
import { highlightAt } from '../highlight'
import { busy, calm, mayInterrupt } from '../calm'
import { compassActive, fullStop, holdingFood, needsDrink, roughDirection, showWayFor, somewhereToGo } from '../onboarding'
import { npcTag } from './npcTag'

const prefect = prefectJson as unknown as {
  name: string
  body: 'female' | 'male'
  wearables: string[]
  skin: [number, number, number]
  hair: [number, number, number]
  standAt: { x: number; z: number }
  yawDeg: number
  stuck: { firstS: number; laterS: number; againS: number; onboardingMax: number; wayMs: number }
  tips: Record<string, string>
  greet: string[]
  next: string
  done: string
  scold: string[]
  approachM: number
}
const sanctuaryPrice = upgrades.find((u) => u.kind === 'sanctuary')?.price ?? 0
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

// Which tip fits the step in hand, given what the player carries.
function tipKey(g: GoalDef): string {
  const hasBait = Object.values(client.record?.inventory.bait ?? {}).some((n) => n > 0)
  const friend = myCompanion()
  if (g.verb === 'build') return (client.record?.guineas ?? 0) >= sanctuaryPrice ? 'build' : 'saving'
  if (!somewhereToGo()) return 'away'
  if (g.verb === 'identify') return holdingFor(g) ? 'identify' : 'sample'
  if (g.look) return 'home'
  if (g.pose) return 'pose'
  if (g.verb === 'feed') return holdingFood() ? 'feed' : 'forage'
  if (g.needs && !carrying(g.needs.item)) return 'forage'
  const befriending = g.verb === 'tame' || (['settle', 'present', 'companion'].includes(g.verb) && !friend)
  if (befriending && !(g.verb === 'present' && residentToShow(client.record))) return hasBait ? 'tame' : 'noBait'
  return g.verb
}

// Stuck (KJ, 23 Dec: "consider better guidance"): no progress on the goal for a while with the screen free. He says one tip and the way
// lights up to the exact spot. It speaks during the guided steps too, where most players were lost; the old hint never did.
let idleFor = 0
let lastMark = ''
let lastGoal = ''
let nudges = 0
function watchStuck(dt: number) {
  const rec = client.record
  const g = currentGoal(rec)
  if (!rec || !g || !loadingDone() || !playerXZ()) return
  if (g.id !== lastGoal) {
    lastGoal = g.id
    nudges = 0
  }
  const mark = `${g.id}:${goalCount(rec, g)}:${rec.guineas}:${carriedCount()}` // anything found, filed, earned or spent is progress
  if (mark !== lastMark || busy()) {
    lastMark = mark
    idleFor = 0
    return
  }
  idleFor += dt
  const early = inOnboarding(g)
  const { firstS, laterS, againS, onboardingMax, wayMs } = prefect.stuck
  if (nudges >= (early ? onboardingMax : 1) || idleFor < (nudges > 0 ? againS : early ? firstS : laterS)) return
  if (g.quiet && myCompanion()) return // the first friendship plays out undisturbed
  if (compassActive() || needsDrink() || fullStop() || !calm() || (!early && !mayInterrupt())) return // the card already says what to do, or it is not the moment
  const tip = prefect.tips[tipKey(g)]
  if (!tip) return
  nudges++
  idleFor = 0
  notify(`${prefect.name}: ${tip}`)
  showWayFor(wayMs, early || settingsOf(rec).arrows)
  if (!early) glowUntil = Date.now() + 25000 // later on, his button pulses too: he has more to say
}

// His button pulses after a later tip (hud.tsx). The floor glow marks him only when there is nowhere better to lead the player.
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
  else if (!somewhereToGo()) highlightAt(at.x, 0, at.z, 1.6)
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
  engine.addSystem(watchStuck)
  engine.addSystem(glowPrefect)
  engine.addSystem(watchApproach)
}
