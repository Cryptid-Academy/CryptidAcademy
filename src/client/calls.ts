// The daily phone call (V1 phase 2, shared/data/calls.json): the library's old phone rings the first time a scholar
// visits each day, once onboarding is over. Answer it (tap the phone, or walk up to it) and the Dean's next message
// plays; past calls stay in the log (tap the phone any time). One call per UTC day, stamped on the record
// (scene:call_<date>, through the existing seenScene intent), so no schema change.
import { isOpen } from '../../shared/features'
import { rumoured } from '../../shared/rumours'
import { VoteWant } from '../../shared/types'
import { rarityWord } from '../../shared/rarity'
import { askedPrefix, rareKinds, voteConfig, voteDue, wasAsked } from '../../shared/vote'
import { AudioSource, ColliderLayer, engine, Entity, GltfContainer, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import callsJson from '../../shared/data/calls.json'
import { ONBOARDING_LAST } from '../../shared/goals'
import { site } from '../../shared/layout'
import { room } from '../shared/messages'
import { settingsOf } from '../../shared/settings'
import { client, notify, oncePerTap, playerXZ, serverNow } from './state'
import { highlightAt } from './highlight'
import { playSound } from './sfx'
import { Choice, Node, startTalk, talking } from './ui/dialogue'
import { anyPanelOpen, CREAM, GOLD, IconName, LOVE } from './ui/kit'
import { loadingDone } from './ui/loading'
import { calm, worldQuiet } from './calm'

const calls = (callsJson as unknown as { calls: { id: string; lines: string[] }[] }).calls
// Opposite the feedback lectern across the hall (KJ, 25 Nov): the lectern stands against the east wall, the phone mirrors it against the west, on its own little stand.
// With KJ's Academy model, the telephone on the hall table in its interior is the phone (KJ, 4 Dec: layout.json "phone"): no model of
// our own, and always there; before the first call it only says the line is silent, a hint that something is coming.
const HALL_PHONE = site.environment ? site.phone : undefined
const PHONE = HALL_PHONE ?? { x: 2 * site.spawn.x - site.lectern.x, z: site.lectern.z }
const ANSWER_M = 2.5
const PREFIX = 'scene:call_'
const answeredNow = new Set<string>() // this session, until the stamp comes back

const today = () => new Date(serverNow()).toISOString().slice(0, 10)
const stamped = () => Object.keys(client.record?.stamps ?? {}).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length))
const days = () => Array.from(new Set([...stamped(), ...answeredNow])).sort()
// The makers' question about more creatures (shared/data/vote.json; KJ, 1 Dec). Asked on the phone; closed without an answer, it
// rings again another day and can be answered from the phone at any time.
const askedNow = new Set<string>()
const askedToday = () => askedNow.has(today()) || `${askedPrefix()}${today()}` in (client.record?.stamps ?? {})
const voteRinging = () => voteDue(client.record) && !askedToday()
function voteNode(): Node {
  const answer = (want: VoteWant, creature: string): Node => {
    room.send('castVote', { want, creature })
    return { who: voteConfig.who, text: voteConfig.thanks }
  }
  const which = (want: VoteWant): Node => ({
    who: voteConfig.who,
    text: voteConfig.which,
    choices: voteConfig.candidates.map((id) => ({ label: rumoured.find((c) => c.id === id)?.name ?? id, glyph: 'unknown', go: () => answer(want, id) }))
  })
  const choice = (want: VoteWant, glyph: IconName, tint: Color4, go: () => Node): Choice => ({ label: voteConfig.answers[want], sub: voteConfig.details[want], glyph, tint, go })
  const kinds = rareKinds(client.record)
  return {
    who: voteConfig.who,
    text: voteConfig.question,
    // What is still out there, so the question never reads as "you have finished" (KJ, 1 Dec).
    tiles: kinds.length === 0 ? undefined : {
      title: voteConfig.hidden,
      items: kinds.map((k) => {
        const word = rarityWord(k.rarity)
        return { top: `${word[0].toUpperCase()}${word.slice(1)}`, bottom: k.name, glyph: k.found ? 'check' : k.rarity === 'gilded' ? 'gem' : 'prism', done: k.found }
      })
    },
    across: true,
    choices: [
      choice('yes', 'heart', LOVE, () => which('yes')),
      choice('perhaps', 'question', GOLD, () => which('perhaps')),
      choice('no', 'noentry', CREAM, () => answer('no', ''))
    ]
  }
}
function askVote() {
  askedNow.add(today())
  room.send('voteAsked', { dummy: true })
  startTalk(voteConfig.who, voteNode(), { x: PHONE.x, z: PHONE.z })
}

// The phone is discovered later, not on the first befriend (KJ, 24 Nov): for a new scholar, on a second day's visit
// (features.json); for one from before the pivot, once onboarding is finished, as it was.
const callsOpen = () => {
  const rec = client.record
  return !!rec && (rec.funnel ? isOpen(rec, 'calls') : (rec.goals?.done ?? []).includes(ONBOARDING_LAST))
}
let phoneEntity: Entity | null = null
const phoneThere = () => callsOpen() || voteDue(client.record) || wasAsked(client.record) // it stays once it has rung with the question
// The question takes that day's ring, so the Dean's next message waits for tomorrow.
const messageDue = () => callsOpen() && !askedToday() && !days().includes(today()) && days().length < calls.length
const ringing = () => !!client.record && !worldQuiet() && (voteRinging() || messageDue())

function callNode(index: number, i = 0): Node {
  const lines = calls[index].lines
  return { who: 'The old phone', text: lines[i], next: i + 1 < lines.length ? () => callNode(index, i + 1) : undefined }
}
const play = (index: number) => startTalk('The old phone', callNode(index), { x: PHONE.x, z: PHONE.z })

function answerToday() {
  if (voteRinging()) {
    silence()
    phase = 'idle'
    playSound('click')
    return askVote()
  }
  const day = today()
  const index = days().length // the next unheard call
  answeredNow.add(day)
  room.send('seenScene', { id: `call_${day}` })
  silence()
  phase = 'idle'
  playSound('click')
  play(index)
}

function openPhone() {
  if (talking()) return
  if (ringing()) return answerToday()
  const heard = days().slice(0, calls.length)
  const waiting = voteDue(client.record)
  if (heard.length === 0) return waiting ? askVote() : notify('The phone is silent.')
  const choices: Choice[] = heard.map((d, i) => ({ label: `Call ${i + 1}`, sub: d, go: () => callNode(i) })) // the call goes on in this conversation (starting a new one here closed it at once).reverse() // newest first
  if (waiting) choices.unshift({ label: voteConfig.who, glyph: 'question', go: () => voteNode() })
  startTalk('Call log', { who: 'Call log', text: 'The Dean\'s messages so far.', choices }, { x: PHONE.x, z: PHONE.z })
}

// The call as an event (KJ, 24 Nov: it must be a moment, not a line of text): a few quiet seconds after the player is in the grounds, then the
// old bell phone starts ringing by the Prefect, louder the longer it goes unanswered. Reach it and answer within RING_WINDOW_MS or it
// stops ("it stopped ringing") and tries again a while later; nothing is lost. The floor glow only helps after a few seconds, so a player
// who knows where it is does not need it.
const START_DELAY_MS = 8000
const RING_WINDOW_MS = 45_000
const RETRY_MS = 90_000
const GLOW_AFTER_MS = 0 // lit from the first ring (KJ, 25 Nov: nothing told me where the phone was)
const RING_SRC = 'assets/scene/Sounds/Fx/phone.mp3'
let phase: 'idle' | 'waiting' | 'ringing' | 'missed' = 'idle'
let phaseAt = 0
let ringEntity: Entity | null = null
const inAcademy = (x: number, z: number) => site.zones.some(({ rect: [x0, z0, x1, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1)
let lastCallHint = 0

function ringSound(volume: number) {
  if (!ringEntity) {
    ringEntity = engine.addEntity()
    Transform.create(ringEntity, { position: Vector3.create(PHONE.x, 1.2, PHONE.z) })
  }
  const a = AudioSource.getMutableOrNull(ringEntity)
  if (!a) AudioSource.create(ringEntity, { audioClipUrl: RING_SRC, loop: true, playing: true, volume, global: true }) // global: the grounds are big and a spatial ring was silent unless you stood at it (KJ, 25 Nov); the volume follows the distance instead
  else {
    a.volume = volume
    a.playing = true
  }
}
function silence() {
  if (!ringEntity) return
  const a = AudioSource.getMutableOrNull(ringEntity)
  if (a) a.playing = false
}

function update() {
  if (phoneEntity && !HALL_PHONE) Transform.getMutable(phoneEntity).position = Vector3.create(PHONE.x, phoneThere() ? 0 : -200, PHONE.z)
  if (!loadingDone() || !playerXZ() || !ringing()) {
    if (phase !== 'idle') silence()
    phase = 'idle'
    return
  }
  const me = playerXZ()!
  const now = Date.now()
  if (phase === 'idle') {
    phase = 'waiting'
    phaseAt = now
  }
  // It rings only inside the Academy (KJ, 15 Dec, playtest: nobody knew where the ring came from). Outside, a call is waiting: say so, once in a while.
  if (!inAcademy(me.x, me.z) && phase !== 'missed') {
    if (phase === 'ringing') silence()
    phase = 'waiting'
    phaseAt = now
    if (now - lastCallHint > 120_000) {
      lastCallHint = now
      notify('You have a call. Take it in the Academy.')
    }
    return
  }
  if (phase === 'waiting') {
    if (calm(4000) && now - phaseAt >= START_DELAY_MS) {
      phase = 'ringing'
      phaseAt = now
      notify('The old phone is ringing!') // the sound and the glow say where
    }
    return
  }
  const d = Math.hypot(me.x - PHONE.x, me.z - PHONE.z)
  if (phase === 'missed') {
    if (now - phaseAt >= RETRY_MS) {
      phase = 'waiting'
      phaseAt = now - START_DELAY_MS + 2000 // a shorter lull the second time
    }
    return
  }
  const elapsed = now - phaseAt
  if (elapsed >= RING_WINDOW_MS) {
    silence()
    phase = 'missed'
    phaseAt = now
    notify('It stopped ringing.')
    return
  }
  const build = 0.6 + 0.4 * Math.min(1, elapsed / 20_000) // the longer it rings the louder it gets, but it starts loud
  const near = 1 - (Math.min(d, 60) / 60) * 0.45 // never below about half: it must carry across the grounds
  ringSound(Math.min(1, build * near * 1.2) * settingsOf(client.record).sfx)
  if (elapsed >= GLOW_AFTER_MS && !anyPanelOpen()) highlightAt(PHONE.x, 0, PHONE.z, 1.4)
  if (d <= ANSWER_M && !anyPanelOpen() && !talking()) answerToday()
}

// KJ's telephone table (2 Dec; the 512 px copy made by tools/slim_glb.py --img 512 --emit 0.3; 1024 px cost 32 MB each on phones). 1.19 m tall in its file, standing on its origin, its
// plaque on the model's +Z: turned to face east into the hall from the west wall, and drawn 1.5x (KJ, 2 Dec), the tap box with it.
const PHONE_SRC = 'assets/scene/Models/light/Telephone.glb'
const PHONE_YAW_DEG = 90
const PHONE_SCALE = 1.5

export function initCalls() {
  const phone = engine.addEntity() // on the floor; parked underground until the call is unlocked, and its model and collider go with it
  phoneEntity = phone
  const scale = HALL_PHONE ? 1 : PHONE_SCALE
  Transform.create(phone, { position: Vector3.create(PHONE.x, 0, PHONE.z), rotation: Quaternion.fromEulerDegrees(0, PHONE_YAW_DEG, 0), scale: Vector3.create(scale, scale, scale) })
  if (!HALL_PHONE) {
    const model = engine.addEntity()
    Transform.create(model, { parent: phone })
    GltfContainer.create(model, { src: PHONE_SRC })
  }
  // One invisible box round the table and phone: tap anywhere on it, and you cannot walk through it.
  const hit = engine.addEntity()
  Transform.create(hit, { parent: phone, position: Vector3.create(0, HALL_PHONE ? 0.65 : 0.6, 0), scale: HALL_PHONE ? Vector3.create(0.9, 1.3, 0.9) : Vector3.create(0.8, 1.2, 0.45) })
  MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Old phone', maxDistance: 6, showFeedback: true } }, oncePerTap(openPhone))
  engine.addSystem(update)
}
