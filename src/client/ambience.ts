// The soundscape (shared/data/ambience.json). v2, after KJ's 12 Nov note that v1 felt unintentional and noisy: music
// first, quiet air underneath, so it feels cosy, eerie and welcoming.
// - Score: KJ's three tracks, each played once in turn with a stretch of air alone between them (KJ, 15 Dec: one short theme on
//   repeat wore thin). The first is the Academy's, on entering and through the intro. Volumes per place come from the data (all
//   one steady level since playtest 12 Nov: changing them as players moved felt like stop-start). It stops while encounter music
//   plays, and the next track follows.
// - Air: a low wind bed (two cuts overlapped on baked fades) and sparse birds and twig ticks placed in 3D toward the
//   forest, at random times, volumes and pitches. The birds go quiet while a creature is near.
import { AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import ambienceJson from '../../shared/data/ambience.json'
import { site } from '../../shared/layout'
import { AmbienceConfig, AmbienceLayer } from '../../shared/types'
import { client, playerXZ, serverNow } from './state'
import { settingsOf } from '../../shared/settings'
import { wildCreatures } from './creatures/creatures'
import { musicPlaying } from './ui/companion'
import { fogLevel } from '../../shared/weather'
import { nightDarkness } from './daycycle'
import { nearestSampleM } from './world/props'
import { groundsLevel } from './closePass'
import { copyStarted, setCopyVolume } from './loopCopies'

const cfg = ambienceJson as unknown as AmbienceConfig
const POOL = 6 // one-shots that can sound at once
const CANDIDATES = 6 // spots tried per one-shot; the one deepest toward the forest wins
const BED_RATE = 0.05 // bed volume change per second (no jumps on entering a building; KJ, 18 Nov: it must all feel gentle and seamless)
// The wind comes and goes slowly (KJ, 27 Nov: the one-second fades baked into the files sounded harsh): each copy rises and falls over
// bedFadeSeconds, along a sine, so two overlapping copies cross-fade at an even level.
const windAge = new Map<Entity, number>()
const bedLen = new Map<Entity, number>() // this copy's length: each pass of the bed has its own pitch
const BED_PITCHES = [0.9, 0.95, 1, 1.06]
const swell = (age: number, len: number) => Math.sin((Math.PI / 2) * Math.max(0, Math.min(1, age / cfg.bedFadeSeconds, (len - age) / cfg.bedFadeSeconds)))
function setWind(e: Entity, volume: number, len: number, dt: number) {
  const age = (windAge.get(e) ?? len) + dt
  windAge.set(e, age)
  setVolume(e, volume * swell(age, len))
}
const DUST_FLOOR = 0.45 // the dust motes never fall silent: far from a sample they sit at this share of their level and swell from there (KJ, 18 Nov: music fading in and out as he ran)
const DUST_EASE_S = 3.5 // time constant of that swell, in seconds
const RESUME_GAP_S = 2 // a frame gap longer than this (a phone app-switch) restarts the score and bed cleanly

const rand = ([a, b]: [number, number]) => a + Math.random() * (b - a)
const [gx0, gz0, gx1, gz1] = site.grounds
const centre = { x: (gx0 + gx1) / 2, z: (gz0 + gz1) / 2 }
const indoors = (x: number, z: number) => site.zones.some(({ rect: [x0, z0, x1, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1)
const towards = (from: number, to: number, step: number) => from + Math.max(-step, Math.min(step, to - from))

// ---------- Starting a clip: reset it, then set playing a frame later (setting playing on the frame it resets never
// retriggers a finished clip; same as sfx.ts) ----------
let frame = 0
const toStart: { e: Entity; at: number }[] = []
function play(e: Entity, clip: string, volume: number, opts: { pitch?: number; global?: boolean; from?: number } = {}) {
  AudioSource.createOrReplace(e, { audioClipUrl: clip, playing: false, loop: false, volume: volume * groundsLevel(), pitch: opts.pitch ?? 1, global: opts.global, currentTime: opts.from ?? 0 })
  toStart.push({ e, at: frame + 1 })
  const seconds = cfg.clipSeconds[clip] // looped files only
  if (seconds) copyStarted(e, seconds, opts.pitch, opts.from)
}
function startDue() {
  for (let i = toStart.length - 1; i >= 0; i--) {
    if (frame < toStart[i].at) continue
    AudioSource.getMutable(toStart[i].e).playing = true
    toStart.splice(i, 1)
  }
}
const setVolume = (e: Entity, level: number) => setCopyVolume(e, level * groundsLevel())

// ---------- Score ----------
type Stem = { copies: Entity[]; volume: number }
const stems: Stem[] = []
let scoreTurn = 0
let untilNextLoop = 0
let scoreOn = false

let nextTrack = 0
function startLoop(lateBy: number) {
  const { tracks, restSeconds } = cfg.score
  const track = tracks[nextTrack]
  nextTrack = (nextTrack + 1) % tracks.length
  cfg.score.stems.forEach((_, i) => play(stems[i].copies[scoreTurn], track.src, stems[i].volume, { global: true, from: lateBy }))
  scoreTurn = 1 - scoreTurn
  untilNextLoop = track.seconds - lateBy + rand(restSeconds)
}
function stopScore() {
  for (const s of stems) for (const e of s.copies) if (AudioSource.has(e)) AudioSource.getMutable(e).playing = false
  scoreOn = false
}

function stepScore(dt: number, inside: boolean, near: boolean) {
  if (musicPlaying()) {
    // The encounter's track takes over: the score fades out (never a cut), stops once silent, and starts again after.
    if (scoreOn) {
      let quiet = true
      cfg.score.stems.forEach((_, i) => {
        stems[i].volume = towards(stems[i].volume, 0, cfg.score.fadePerSecond * Math.min(dt, 0.1))
        for (const e of stems[i].copies) setVolume(e, stems[i].volume)
        if (stems[i].volume > 0.01) quiet = false
      })
      if (quiet) stopScore()
    }
    return
  }
  if (!scoreOn) {
    scoreOn = true
    startLoop(0)
  } else {
    untilNextLoop -= dt
    if (untilNextLoop <= 0) startLoop(Math.min(-untilNextLoop, 0.2)) // a late frame starts the copy that much in
  }
  cfg.score.stems.forEach((def, i) => {
    const target = (near ? def.nearVolume : inside ? def.indoorVolume : def.volume) * settingsOf(client.record).music
    stems[i].volume = towards(stems[i].volume, target, cfg.score.fadePerSecond * Math.min(dt, 0.1))
    for (const e of stems[i].copies) setVolume(e, stems[i].volume)
  })
}

// ---------- Air: bed and one-shots ----------
// The dust motes' music (KJ, 17 Nov: "ethereal music on approach"): a glassy loop that swells as the player nears a sample
// and fades as they leave, under the score. Looped by the player's own AudioSource, silent when no sample is near.
const dust: Entity[] = [] // two copies, started loopSeconds apart so their baked fades overlap (as the score does)
const DUST_PITCHES = [0.94, 1, 1.06]
let dustTurn = 0
let untilNextDust = 0
let dustVolume = 0
const whistle: Entity[] = [] // the wind whistle: swells with the dark and with fog banks, silent by day
let whistleTurn = 0
let untilNextWhistle = 0
let whistleVolume = 0
const beds: Entity[] = []
let bedTurn = 0
let untilNextBed = 0
let bedVolume = 0
const voices: Entity[] = []
let nextVoice = 0
const untilNext = new Map<string, number>()
let hushedFor = 0 // seconds the birds stay quiet
const heardAt = new Map<string, number>() // creature spawn id -> Date.now() it last hushed the birds
// The forest's level: the Settings panel's choice, lowered under encounter music.
const duck = () => (musicPlaying() ? cfg.musicDuck : 1) * settingsOf(client.record).ambience

// Around the player at a random distance, pulled toward the forest: the farthest from the lawn's centre of a few tries.
function spotNear(me: { x: number; z: number }, distanceM: [number, number]) {
  let best = me
  let bestOut = -1
  for (let i = 0; i < CANDIDATES; i++) {
    const a = Math.random() * Math.PI * 2
    const d = rand(distanceM)
    const p = { x: me.x + Math.cos(a) * d, z: me.z + Math.sin(a) * d }
    const out = Math.hypot(p.x - centre.x, p.z - centre.z)
    if (out > bestOut) {
      best = p
      bestOut = out
    }
  }
  return best
}

function stepLayer(layer: AmbienceLayer, me: { x: number; z: number }, inside: boolean, dt: number) {
  const left = (untilNext.get(layer.name) ?? rand(layer.everySeconds)) - dt * (inside ? layer.indoorFactor : 1)
  if (left > 0) {
    untilNext.set(layer.name, left)
    return
  }
  untilNext.set(layer.name, rand(layer.everySeconds))
  if (layer.hushed && hushedFor > 0) return
  const at = spotNear(me, layer.distanceM)
  const e = voices[nextVoice]
  nextVoice = (nextVoice + 1) % voices.length
  Transform.getMutable(e).position = Vector3.create(at.x, 2, at.z)
  const clip = layer.clips[Math.floor(Math.random() * layer.clips.length)]
  play(e, clip, rand(layer.volume) * (inside ? layer.indoorFactor : 1) * duck(), { pitch: rand(layer.pitch) })
}

// A wild creature within range: the birds go quiet for a while (once per creature per cooldown) and stay quiet while
// it is near. Returns whether one is near now, for the score's eerie stem.
function creatureNear(me: { x: number; z: number }): boolean {
  const c = cfg.creatureNear
  let near = false
  for (const s of wildCreatures()) {
    if (Math.hypot(s.x - me.x, s.z - me.z) > c.withinM) continue
    near = true
    hushedFor = Math.max(hushedFor, 0.5)
    if (Date.now() - (heardAt.get(s.id) ?? 0) < c.cooldownSeconds * 1000) continue
    heardAt.set(s.id, Date.now())
    hushedFor = c.hushSeconds
  }
  return near
}

function update(dt: number) {
  frame++
  startDue()
  const me = playerXZ()
  if (!me) {
    stepScore(dt, false, false) // the theme starts with the scene, before the avatar is placed
    return
  }
  if (dt > RESUME_GAP_S) {
    stopScore()
    untilNextBed = 0
    untilNextWhistle = 0
  }
  const inside = indoors(me.x, me.z)
  hushedFor = Math.max(0, hushedFor - dt)
  const near = creatureNear(me)
  stepScore(dt, inside, near)

  untilNextBed -= dt
  if (untilNextBed <= 0) {
    // The wind never rests (KJ, 27 Nov: it chopped in and out; it used to go silent 6 to 26 s after every other cut). A different
    // pitch each pass keeps its owl hoot off a rhythm (KJ, 17 Nov), without the gaps.
    const pitch = BED_PITCHES[Math.floor(Math.random() * BED_PITCHES.length)]
    play(beds[bedTurn], cfg.beds[Math.floor(Math.random() * cfg.beds.length)], 0, { global: true, pitch })
    windAge.set(beds[bedTurn], 0)
    bedLen.set(beds[bedTurn], cfg.bedSeconds / pitch)
    bedTurn = 1 - bedTurn
    untilNextBed = cfg.bedSeconds / pitch - cfg.bedOverlapSeconds
  }
  bedVolume = towards(bedVolume, cfg.bedVolume * (inside ? cfg.bedIndoorFactor : 1) * duck(), BED_RATE * Math.min(dt, 0.1))
  for (const e of beds) setWind(e, bedVolume, bedLen.get(e) ?? cfg.bedSeconds, dt)
  for (const layer of cfg.layers) stepLayer(layer, me, inside, dt)
  if (cfg.whistle && whistle.length > 0) {
    const w = cfg.whistle
    const want = Math.max(nightDarkness(), fogLevel(client.fog, serverNow())) * w.volume * settingsOf(client.record).ambience // the same indoors: walking about must not change it
    whistleVolume += (want - whistleVolume) * (1 - Math.exp(-Math.min(dt, 0.1) / 4))
    untilNextWhistle -= dt
    if (untilNextWhistle <= 0) {
      untilNextWhistle = w.loopSeconds - cfg.bedFadeSeconds
      // Always rolling, silent by day: starting it only when audible left up to 38 s of nothing after the fog came in.
      play(whistle[whistleTurn], w.src, 0, { global: true })
      windAge.set(whistle[whistleTurn], 0)
      whistleTurn = 1 - whistleTurn
    }
    for (const e of whistle) setWind(e, whistleVolume, w.loopSeconds, dt) // real time, as the clip plays: a capped step drifted behind on slow frames
  }
  if (dust.length > 0) {
    untilNextDust -= dt
    if (untilNextDust <= 0) {
      // A different pitch each pass so it never repeats the same phrase (KJ, 17 Nov); a lower pitch plays longer.
      const pitch = DUST_PITCHES[Math.floor(Math.random() * DUST_PITCHES.length)]
      play(dust[dustTurn], cfg.dust.src, dustVolume, { global: true, pitch })
      dustTurn = 1 - dustTurn
      untilNextDust = cfg.dust.loopSeconds / pitch
    }
    const d = nearestSampleM(me)
    const lin = Math.max(0, Math.min(1, (cfg.dust.farM - d) / (cfg.dust.farM - cfg.dust.nearM)))
    const near = lin * lin * (3 - 2 * lin) // smoothstep: no sudden step as the player walks past the edge (KJ, 18 Nov: it stopped and started)
    // Ease toward the target with a ~1.5 s time constant: a gradual swell and fade whatever the player does.
    dustVolume += ((DUST_FLOOR + (1 - DUST_FLOOR) * near) * cfg.dust.volume * settingsOf(client.record).music - dustVolume) * (1 - Math.exp(-Math.min(dt, 0.1) / DUST_EASE_S))
    for (const e of dust) setVolume(e, dustVolume)
  }
}

function onPlayer(): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent: engine.PlayerEntity })
  return e
}

export function initAmbience() {
  for (let i = 0; i < POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e)
    voices.push(e)
  }
  dust.push(onPlayer(), onPlayer())
  whistle.push(onPlayer(), onPlayer())
  beds.push(onPlayer(), onPlayer())
  bedVolume = cfg.bedVolume
  cfg.score.stems.forEach(() => stems.push({ copies: [onPlayer(), onPlayer()], volume: 0 })) // fades in on the first pass
  engine.addSystem(update)
}
