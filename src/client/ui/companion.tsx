// The befriended creature while it follows: the companion row on the HUD card (its time left, Farewell; it forages or
// does its trick by itself), and
// the special-encounter overlay everyone nearby sees (invite and Join, the dance, the 3-2-1, then a clear screen for a
// clip). The server runs the encounter's clock and pays the rewards; this only shows it and plays the emotes.
import { lively, redraw } from './redraw'
import { hush, screenFree, worldQuiet } from '../calm'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { AudioSource, engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { HIDDEN_Y } from '../greybox'
import creaturesJson from '../../../shared/data/creatures.json'
import { currentGoal } from '../../../shared/goals'
import { companion, encounterById, encounterFor, encounterPhase, encounterTrack, EncounterPhase, followEndsAt } from '../../../shared/companion'
import { hasSanctuary } from '../../../shared/sanctuary'
import { settingsOf } from '../../../shared/settings'
import { CreatureDef, LiveEncounter, Spawn } from '../../../shared/types'
import { room } from '../../shared/messages'
import { avatarName, client, notify, notifyQuietly, playerXZ, reportHere, serverNow } from '../state'
import { followerSpot, myCompanion } from '../creatures/creatures'
import { playBuiltInEmote } from '../emote'
import { groupPhotosOf } from '../../../shared/photos'
import { flyPrint } from './printflight'
import { celebrate, countFloat } from '../juice'
import { playSound } from '../sfx'
import { anyPanelOpen, GOLD, Icon, INK, MAROON, ON_GOLD, press, pulse, raised, SELECTED, sized, tapped, Text } from './kit'

const creatures = creaturesJson as unknown as CreatureDef[]
const creatureName = (id: string) => creatures.find((c) => c.id === id)?.name ?? 'creature'
const POSE_TEXT_MS = 800 // "Strike a pose!" shows this long, then the screen clears
const SHUTTER_MS = 2000 // into the held pose: the photograph of you together is taken
const FLASH_MS = 450
const REDANCE_MS = 4000 // built-in emotes are one-shots: re-trigger while the performance lasts
const NEAR_FACTOR = 1.5 // the invite shows a little beyond join range, so players walk over

const SIZES = {
  desktop: { line: 16, lineH: 24, button: 40 },
  mobile: { line: 14, lineH: 21, button: 40 }
}

const me = () => client.record?.address.toLowerCase() ?? ''
const joinedBy = (enc: LiveEncounter) => enc.joined.some((a) => a.toLowerCase() === me())
function nearEnough(enc: LiveEncounter): boolean {
  const def = encounterById(enc.encounterId)
  const at = followerSpot(enc.spawnId)
  const pos = playerXZ()
  if (!def || !at || !pos) return false
  return Math.hypot(at.x - pos.x, at.z - pos.z) <= def.rangeM * NEAR_FACTOR
}
// The encounter this player is part of, or the nearest one they could join.
function relevant(): LiveEncounter | null {
  return client.encounters.find(joinedBy) ?? client.encounters.find(nearEnough) ?? null
}

// ---------- Companion row on the HUD card ----------

// Clicking your own companion: what it is up to.
// A tap on your own friend answers (KJ, 1 Dec: with bait in hand it seemed to refuse it; the old line was filtered out as chatter).
export function nudgeCompanion(s: Spawn) {
  const bait = Object.values(client.record?.inventory.bait ?? {}).some((n) => n > 0)
  notify(`Your ${creatureName(s.creature)} is already your friend.${bait ? ' It needs no bait.' : ''}`)
}

// Its moment (KJ, 13 Nov: "more fun if a random one triggered with each creature"): a few seconds into each walk it
// does one thing of its own, picked by weight (companion.json moment): forage, or its party trick (the encounter;
// a creature without one forages). Not during guided onboarding or while a panel is open; once per walk.
const momentDone = new Set<string>()
function companionMoment() {
  const s = myCompanion()
  const m = companion.moment
  if (!s || !m || s.tamedAt === null || s.forage || s.encountered) return
  const key = `${s.id}@${s.tamedAt}`
  // While the step is to watch it, the moment is the step: it comes sooner, once the befriending has had its beat, and the hush does not hold it.
  const watching = currentGoal(client.record)?.verb === 'companion'
  const after = watching ? m.watchAfterSeconds : m.afterSeconds
  if (momentDone.has(key) || (watching ? !screenFree() : hush() || anyPanelOpen()) || serverNow() < s.tamedAt + after * 1000) return
  if (client.encounters.some((e) => e.spawnId === s.id)) return
  momentDone.add(key)
  const def = encounterFor(s.creature)
  const trick = !!def && Math.random() * (m.weights.forage + m.weights.trick) >= m.weights.forage
  // A build-up first (KJ, 18 Nov: "a dance out of nowhere doesn't satisfy; 'your creature is up to something... 3, 2, 1' is more
  // intriguing"): the line, a pause, then a 3-2-1 over its head with a tick each, and only then the thing itself.
  notify(`Your ${creatureName(s.creature)} is up to something...`)
  playSound('magic')
  windup = { id: s.id, start: Date.now(), shown: 4, trick, encounterId: def?.id ?? '' }
}

let windup: { id: string; start: number; shown: number; trick: boolean; encounterId: string } | null = null
// The 3-2-1 also on the screen itself (KJ, 25 Nov: over a big creature's head it was easy to miss).
export function WindupScreen() {
  const w = windup
  if (!w) return null
  const t = Date.now() - w.start - WINDUP_LEAD_MS
  const n = 3 - Math.floor(t / 1000)
  lively(33)
  if (t < 0 || n < 1 || n > 3) return null
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '14%' }, width: '100%', alignItems: 'center' }}>
      <Text value={String(n)} size={64} color={GOLD} height={80} align="middle-center" />
    </UiEntity>
  )
}
const WINDUP_LEAD_MS = 1200 // the line has a moment alone
function stepWindup() {
  const w = windup
  if (!w) return
  const s = myCompanion()
  if (!s || s.id !== w.id) {
    windup = null // it left, or was led home, before the reveal
    return
  }
  const t = Date.now() - w.start - WINDUP_LEAD_MS
  if (t < 0) return
  const at = () => {
    const p = followerSpot(w.id)
    return p ? Vector3.create(p.x, Math.max(3.2, p.top + 1.4), p.z) : null
  }
  const n = 3 - Math.floor(t / 1000) // 3, 2, 1, then 0 = go
  if (n < w.shown && n >= 1) {
    w.shown = n
    countFloat(String(n), at)
    playSound('click')
  }
  if (n <= 0) {
    windup = null
    const name = creatureName(s.creature)
    playSound('dispell')
    if (w.trick) {
      reportHere(true)
      room.send('startEncounter', { spawnId: s.id, encounterId: w.encounterId })
    } else {
      notify(`Your ${name} goes to look for food.`)
      playSound('drip')
      forage(s.id)
    }
  }
}

// A friend only stays so long (KJ, 17 Nov: "let the player know more clearly they have limited time"): a heads-up at 30 s
// and a last call at 10 s, so nobody is surprised when it heads home.
const warned = new Set<string>()
function companionTimeWarning() {
  const s = myCompanion()
  if (!s || s.tamedAt === null) return
  if (client.encounters.some((e) => e.spawnId === s.id)) return // the dance is on: nothing else talks
  const left = (followEndsAt(s) - serverNow()) / 1000
  const name = creatureName(s.creature)
  for (const [at, text] of [[30, `Your ${name} will leave in 30s`], [10, `Your ${name} will leave in 10s`]] as const) {
    const key = `${s.id}@${s.tamedAt}:${at}`
    if (left <= at && left > at - 6 && !warned.has(key)) {
      warned.add(key)
      notify(text)
    }
  }
}

// Gold, like the goal line: while a companion follows, this is the thing to do.
export function CompanionRow() {
  const s = myCompanion()
  if (!s) return null
  const S = sized(SIZES)
  const busy = client.encounters.some((e) => e.spawnId === s.id)
  const left = Math.max(0, Math.ceil((followEndsAt(s) - serverNow()) / 1000))
  const name = creatureName(s.creature)
  const home = !s.fromResident && hasSanctuary(client.record) // it can be kept: the house icon says "lead it home"
  // Paw, name and seconds left; a house when it can be led home; the wave is Farewell (not while guided). It forages
  // or does its trick by itself (companionMoment).
  return (
    <UiEntity uiTransform={{ width: '100%', height: S.button + 8, flexDirection: 'row', alignItems: 'center', margin: { top: 4 }, padding: { left: 6, right: 4 }, borderRadius: 6, flexShrink: 0 }} uiBackground={{ color: GOLD }}>
      <Icon name="paw" size={S.line + 6} color={ON_GOLD} />
      <UiEntity uiTransform={{ flexGrow: 1, height: S.button, margin: { left: 6 } }}>
        <Text value={busy ? `${name} · busy` : `${name} · ${left}s`} size={S.line + 1} color={ON_GOLD} height={S.button} />
      </UiEntity>
      {home && <Icon name="sanctuary" size={S.line + 6} color={ON_GOLD} />}
      {/* The Farewell button is off for now (KJ, 17 Nov: confusing); the server still handles 'farewell'. */}
    </UiEntity>
  )
}

function forage(spawnId: string) {
  const pos = playerXZ()
  room.send('forage', { spawnId, x: pos?.x ?? 0, z: pos?.z ?? 0 })
}

// ---------- What the encounter says ----------
// In the notice banner at the top, not across the middle of the screen (playtest 12 Nov: useful, but in the way of
// screenshots). The invite rings the typewriter key once; the countdown and "Strike a pose!" change it quietly. Joining
// is a gold button on the HUD card.

// True while the pose is held: every UI of ours hides so the clip is clean (only for those taking part or watching).
export function cleanScreen(): boolean {
  const enc = relevant()
  if (!enc) return false
  const now = serverNow()
  return encounterPhase(enc, now) === 'pose' && now >= enc.poseAt + POSE_TEXT_MS
}

const said = new Map<string, string>() // spawnId -> the last line said for it
function encounterNotices() {
  const enc = relevant()
  const def = enc && encounterById(enc.encounterId)
  if (!enc || !def) return
  const now = serverNow()
  const phase = encounterPhase(enc, now)
  const joined = joinedBy(enc)
  if (!joined && worldQuiet()) return // guided onboarding: no invitations to other players' parties yet
  const host = enc.host.toLowerCase() === me() ? 'Your' : `${avatarName(enc.host) || 'A scholar'}'s`
  let key = ''
  let text = ''
  // A 3-2-1 and it starts (playtest 12 Nov: 15 s of waiting was too long); others join while it is going.
  if (!joined && (phase === 'gather' || phase === 'perform')) {
    key = 'invite'
    text = `${host} ${creatureName(enc.creature)} ${def.invite.replace(/ Join in\.$/, '')} Tap Join on your card.`
  } else if (phase === 'perform' && joined) { // no "Dance in 3..." while others join: the wind-up already counted down (KJ, 25 Nov: too much at once)
    key = 'perform'
    text = `${def.verb}!`
  } else if (phase === 'countdown' && joined) {
    const n = Math.ceil((enc.poseAt - now) / 1000)
    key = `count${n}`
    text = `${n}...`
  } else if (phase === 'pose' && joined && now < enc.poseAt + POSE_TEXT_MS) {
    key = 'pose'
    text = 'Strike a pose!'
  }
  if (key === '' || said.get(enc.spawnId) === key) return
  const first = !said.has(enc.spawnId)
  said.set(enc.spawnId, key)
  if (first) notify(text)
  else notifyQuietly(text, key.startsWith('count') ? 1500 : key === 'pose' ? POSE_TEXT_MS : 2500)
}

// The card's Join button, while a nearby encounter is open to this player.
export function EncounterJoin(height: number, size: number) {
  const enc = relevant()
  const def = enc && encounterById(enc.encounterId)
  if (!enc || !def || joinedBy(enc) || worldQuiet()) return null
  const phase = encounterPhase(enc, serverNow())
  if (phase !== 'gather' && phase !== 'perform') return null
  return (
    <UiEntity uiTransform={{ width: '100%', height, margin: { bottom: 6 }, borderRadius: 6, ...raised(MAROON, 3, 'encJoin'), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: tapped('encJoin', pulse(GOLD, SELECTED)) }} onMouseDown={press('encJoin', () => {
      reportHere(true)
      room.send('joinEncounter', { spawnId: enc.spawnId })
    })}>
      <Text value={`Join ${def.name.toLowerCase()}!`} size={size} color={INK} height={height} align="middle-center" />
    </UiEntity>
  )
}

// ---------- Emotes for those taking part ----------

// While performing, the emote steps through the encounter's list every REDANCE_MS (playtest 12 Nov: more variety);
// the pose is one of its pose emotes, picked at random.
const lastPhase = new Map<string, EncounterPhase>()
let danceAt = 0
let danceStep = 0
const pick = (list: string[] | undefined, fallback: string) => (list && list.length > 0 ? list[Math.floor(Math.random() * list.length)] : fallback)
function encounterEmotes() {
  const now = serverNow()
  for (const enc of client.encounters) {
    const def = encounterById(enc.encounterId)
    if (!def || !joinedBy(enc)) continue
    const phase = encounterPhase(enc, now)
    const before = lastPhase.get(enc.spawnId)
    lastPhase.set(enc.spawnId, phase)
    if (phase === 'perform' && (before !== 'perform' || Date.now() - danceAt >= REDANCE_MS)) {
      const moves = def.emotes && def.emotes.length > 0 ? def.emotes : [def.emote]
      danceStep = before !== 'perform' ? 0 : danceStep + 1
      playBuiltInEmote(moves[danceStep % moves.length])
      danceAt = Date.now()
    }
    if (phase === 'pose' && before !== 'pose') {
      playBuiltInEmote(pick(def.poseEmotes, def.poseEmote))
      celebrate() // the payoff: a burst of sparkle with the cheer
    }
  }
  for (const id of [...lastPhase.keys()]) if (!client.encounters.some((e) => e.spawnId === id)) lastPhase.delete(id)
}

// A one-time hint once your new companion has settled in, just before its moment (after the "Befriended!" toast,
// which it would otherwise replace).
const HINT_AFTER_MS = 3500
let hinted = ''
function companionHint() {
  const s = myCompanion()
  if (!s || hinted === s.id || serverNow() < (s.tamedAt ?? 0) + HINT_AFTER_MS || hush()) return // guided: only the step talks
  hinted = s.id
  if (currentGoal(client.record)?.verb === 'companion') return // the step to try it: its moment speaks, one line only
  notify(`Your ${creatureName(s.creature)} walks with you.`)
}

// ---------- The photograph of you together ----------
// Taken in the middle of the held pose (KJ, 30 Nov: tie the pose to a photo in the book, without getting in the way of
// recording or streaming): a click and a soft flash, and nothing else on screen. The camera stays the player's own. When
// the dance is over the print flies to the field guide; the server keeps who was in it (rewardEncounter).
let shotFor = ''
let flashAt = 0
function groupShot() {
  const enc = client.encounters.find(joinedBy)
  if (!enc || shotFor === enc.spawnId || encounterPhase(enc, serverNow()) !== 'pose' || serverNow() < enc.poseAt + SHUTTER_MS) return
  shotFor = enc.spawnId
  flashAt = Date.now()
  redraw()
  playSound('flash')
  const faces = [me(), ...enc.joined.filter((a) => a.toLowerCase() !== me())]
  const { creature, poseAt } = enc
  flyPrint({ creature, src: '', stars: 0, album: false, caption: '', faces, saved: () => groupPhotosOf(client.record, creature).some((p) => p.at === poseAt) })
}
export function CameraFlash() {
  const k = 1 - (Date.now() - flashAt) / FLASH_MS
  if (k <= 0) return null
  lively()
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }} uiBackground={{ color: Color4.create(1, 0.97, 0.9, 0.6 * k) }} />
}

// ---------- Music for those taking part or watching ----------
// The encounter's track plays at the creature from the invite to the end of the pose, so the party can be heard from
// across the lawn and draws others in; a cheer at the pose. Every client picks the same track (encounterTrack) and
// starts it where the encounter is now, so a late arrival hears the same moment as everyone else.
const CHEER = 'assets/scene/Sounds/Music/crowdCheer.mp3'
const MUSIC_VOLUME = 1
const MUSIC_FADE_S = 2 // fades out over the last seconds of the pose
let music: Entity | null = null
let cheer: Entity | null = null
let playingFor = '' // spawnId whose track is playing
let cheeredFor = ''
export const musicPlaying = () => playingFor !== ''

function stopMusic() {
  if (music !== null && playingFor !== '') AudioSource.getMutable(music).playing = false
  playingFor = ''
}

function encounterMusic() {
  if (music === null || cheer === null) return
  const enc = relevant()
  const def = enc && encounterById(enc.encounterId)
  const track = enc && def && encounterTrack(def, enc.spawnId)
  const now = serverNow()
  const phase = enc ? encounterPhase(enc, now) : 'over'
  if (!enc || !def || !track || phase === 'over') return stopMusic()
  const at = followerSpot(enc.spawnId)
  if (at) Transform.getMutable(music).position = Vector3.create(at.x, 1.5, at.z)
  const mine = joinedBy(enc) || myCompanion()?.id === enc.spawnId
  if (playingFor !== enc.spawnId) {
    // a short waltz looped under the whole dance (KJ, 18 Nov). For those dancing it plays at full level, not from a spot on the lawn (KJ, 27 Nov: too quiet)
    AudioSource.createOrReplace(music, { audioClipUrl: track, playing: true, loop: true, volume: MUSIC_VOLUME, currentTime: 0, global: mine })
    playingFor = enc.spawnId
  }
  // someone who joins after the music began hears it at full level too, not from the creature's place (KJ, 1 Dec: not noticed)
  if (AudioSource.get(music).global !== mine) AudioSource.getMutable(music).global = mine
  const left = (enc.endsAt - now) / 1000
  AudioSource.getMutable(music).volume = MUSIC_VOLUME * settingsOf(client.record).music * Math.min(1, Math.max(0, left / MUSIC_FADE_S))
  if (phase === 'pose' && cheeredFor !== enc.spawnId) {
    cheeredFor = enc.spawnId
    if (at) Transform.getMutable(cheer).position = Vector3.create(at.x, 1.5, at.z)
    AudioSource.createOrReplace(cheer, { audioClipUrl: CHEER, playing: true, loop: false, volume: 0.9 * settingsOf(client.record).sfx })
  }
}

// ---------- Lantern vigil: a ring of floating lanterns around the creature ----------
// So the vigil looks and sounds like its own thing, not the ballroom (playtest 12 Nov). Lanterns circle slowly and rise
// over the encounter, moved from this system's tick (never a Tween; see onboarding.ts).
const RING_COUNT = 8
const RING_RADIUS_M = 2.6
const ring: Entity[] = []
let ringShown = false
function lanternRing() {
  const enc = relevant()
  const def = enc && encounterById(enc.encounterId)
  const at = enc && followerSpot(enc.spawnId)
  const now = serverNow()
  const on = enc && def?.fx === 'lanterns' && at && encounterPhase(enc, now) !== 'over'
  if (!on || !enc || !at || !def) {
    if (ringShown) for (const e of ring) Transform.getMutable(e).position = Vector3.create(0, HIDDEN_Y, 0)
    ringShown = false
    return
  }
  ringShown = true
  const startedAt = enc.joinUntil - def.joinSeconds * 1000
  const k = Math.min(1, Math.max(0, (now - startedAt) / (enc.endsAt - startedAt)))
  const t = now / 1000
  ring.forEach((e, i) => {
    const a = (i / RING_COUNT) * Math.PI * 2 + t * 0.25
    const y = 1.0 + 1.4 * k + 0.15 * Math.sin(t * 1.6 + i)
    Transform.getMutable(e).position = Vector3.create(at.x + Math.cos(a) * RING_RADIUS_M, y, at.z + Math.sin(a) * RING_RADIUS_M)
  })
}

export function initCompanion() {
  for (let i = 0; i < RING_COUNT; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, HIDDEN_Y, 0), scale: Vector3.create(0.22, 0.3, 0.22) })
    MeshRenderer.setSphere(e)
    Material.setPbrMaterial(e, { albedoColor: Color4.create(1, 0.85, 0.5, 0.9), emissiveColor: Color3.create(1, 0.75, 0.35), emissiveIntensity: 2.5, metallic: 0, roughness: 1, castShadows: false, transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND })
    ring.push(e)
  }
  engine.addSystem(lanternRing)
  engine.addSystem(encounterNotices)
  engine.addSystem(companionMoment)
  engine.addSystem(stepWindup)
  engine.addSystem(companionTimeWarning)
  music = engine.addEntity()
  Transform.create(music)
  cheer = engine.addEntity()
  Transform.create(cheer)
  engine.addSystem(encounterEmotes)
  engine.addSystem(groupShot)
  engine.addSystem(companionHint)
  engine.addSystem(encounterMusic)
}

