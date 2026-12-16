// Sound feedback (playtest 12 Nov: taps had no audio). Clips and the playback pattern come from Clean the Club
// (src/client/soundManager.ts): every sound sits on an entity parented to the player, so it plays at zero distance on
// every client (true global audio is desktop-only), and each sound has a small pool because one AudioSource cannot
// restart while it is still playing (the false-to-true toggle no-ops), which silently dropped quick repeat taps.
import { AudioSource, engine, Entity, InputAction, inputSystem, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { settingsOf } from '../../shared/settings'
import { client } from './state'

const SOUNDS = {
  // Every UI tap picks one of six soft keypad taps at random (KJ's clip, cut into taps; the old click was too shrill).
  click: { src: 'assets/scene/Sounds/Fx/asmr_tok.mp3', volume: 0.3, pool: 2, pitch: 1.4, pitchVar: 0.06 }, // every button: a small soft wooden tap (KJ, 11 Dec: asmr throughout)
  clickB: { src: 'assets/scene/Sounds/Fx/tapB.mp3', volume: 0.8, pool: 2 },
  clickC: { src: 'assets/scene/Sounds/Fx/tapC.mp3', volume: 0.8, pool: 2 },
  clickD: { src: 'assets/scene/Sounds/Fx/tapD.mp3', volume: 0.8, pool: 2 },
  clickE: { src: 'assets/scene/Sounds/Fx/tapE.mp3', volume: 0.8, pool: 2 },
  clickF: { src: 'assets/scene/Sounds/Fx/tapF.mp3', volume: 0.8, pool: 2 },
  closePass: { src: 'assets/scene/Sounds/Fx/closePass.mp3', volume: 1, pool: 1 }, // the whole of the close pass, timed to it (closePass.tsx)
  ouch: { src: 'assets/scene/Sounds/Fx/hurt.mp3', volume: 1, pool: 1 }, // a heart lost
  error: { src: 'assets/scene/Sounds/Fx/asmr_tok.mp3', volume: 0.45, pool: 1, pitch: 0.7 }, // a refused tap: a low soft knock, not a buzz (KJ, 11 Dec)
  notice: { src: 'assets/scene/Sounds/Fx/asmr_chime.mp3', volume: 0.3, pool: 2 }, // a toast: a soft two-note chime (KJ, 14 Dec: not the page swipe)
  money: { src: 'assets/scene/Sounds/moneySound.mp3', volume: 0.55, pool: 2 }, // Guineas earned
  fanfare: { src: 'assets/scene/Sounds/Fx/asmr_twinkle.mp3', volume: 0.36, pool: 2 }, // (KJ, 11 Dec: the twinkle, was the typewriter bell) // every success (setup.ts recordSound, a befriend): a typewriter bell (KJ, 12 Nov)
  pickup: { src: 'assets/scene/Sounds/PopcornSound_Short.mp3', volume: 0.6, pool: 3 }, // (KJ, 11 Dec: kept, the soft pop was not liked) // the hand reaches a sample (placeholder: KJ to replace)
  // Placeholders from the same clips, pitched (KJ, 18 Nov: a sound when a creature is tapped and when it is befriended).
  tap: { src: 'assets/scene/Sounds/PopcornSound_Short.mp3', volume: 0.5, pool: 3, pitch: 1.5 }, // a creature tapped: a small high pop
  // KJ's Freesound clips (18 Nov), trimmed, mono, mp3 in Sounds/Fx (credits in README). Originals are in the private docs folder.
  chatter: { src: 'assets/scene/Sounds/Fx/chatter.mp3', volume: 0.45, pool: 2 }, // a keeper's line appears: typewriter keys (the intro too)
  magic: { src: 'assets/scene/Sounds/Fx/magic.mp3', volume: 0.5, pool: 1 }, // a creature is up to something
  dispell: { src: 'assets/scene/Sounds/Fx/dispell.mp3', volume: 0.5, pool: 1 }, // ...and the reveal
  guitar: { src: 'assets/scene/Sounds/Fx/guitar.ogg', volume: 0.5, pool: 1 }, // a cheerful sting (a gift of coins)
  drip: { src: 'assets/scene/Sounds/Fx/drip.mp3', volume: 0.5, pool: 1 }, // a forage find
  sniffA: { src: 'assets/scene/Sounds/Fx/sniffA.mp3', volume: 0.6, pool: 1 }, // sniffing the bait
  sniffB: { src: 'assets/scene/Sounds/Fx/sniffB.mp3', volume: 0.6, pool: 1 },
  chew: { src: 'assets/scene/Sounds/Fx/chew.mp3', volume: 0.55, pool: 1 }, // eating it
  gobble: { src: 'assets/scene/Sounds/Fx/gobble.mp3', volume: 0.55, pool: 1 },
  swallow: { src: 'assets/scene/Sounds/Fx/swallow.mp3', volume: 0.55, pool: 1 },
  bell: { src: 'assets/scene/Sounds/Fx/bell.mp3', volume: 0.5, pool: 1 }, // a fog bank or night is coming
  flash: { src: 'assets/scene/Sounds/Fx/flash.mp3', volume: 0.5, pool: 1 }, // a memory: a rare friend
  scuttle: { src: 'assets/scene/Sounds/Fx/scuttle.mp3', volume: 1, pool: 2, pitch: 1, pitchVar: 0.22 }, // a creature bolts (the first 3 s of the clip, pitched a little differently each time)
  rummage: { src: 'assets/scene/Sounds/Fx/rummage.mp3', volume: 0.7, pool: 2, pitch: 1, pitchVar: 0.08 }, // searching a hiding spot
  blipA: { src: 'assets/scene/Sounds/PopcornSound_Short.mp3', volume: 0.4, pool: 2, pitch: 1.9 }, // bait gathered: a quick two-note rising blip (KJ, 25 Nov: it played a scuttle/rummage)
  blipB: { src: 'assets/scene/Sounds/PopcornSound_Short.mp3', volume: 0.4, pool: 2, pitch: 2.6 },
  keyA: { src: 'assets/scene/Sounds/typewriterKey.mp3', volume: 0.55, pool: 3, pitch: 1, pitchVar: 0.1 }, // a struck typewriter key (the phone sketch)
  keyB: { src: 'assets/scene/Sounds/typewriterKey.mp3', volume: 0.6, pool: 3, pitch: 1.3, pitchVar: 0.06 }, // a clean strike rings a little higher
  chime: { src: 'assets/scene/Sounds/Fx/asmr_twinkle.mp3', volume: 0.26, pool: 2, pitch: 1.25 }, // the second ring of the befriend flourish
  // Soft, close sounds for care and rewards (KJ, 10 Dec: "satisfying asmr"), synthesised by tools/asmr.py.
  crinkle: { src: 'assets/scene/Sounds/Fx/asmr_crinkle.mp3', volume: 0.5, pool: 2, pitch: 1, pitchVar: 0.08 }, // paper
  tok: { src: 'assets/scene/Sounds/Fx/asmr_tok.mp3', volume: 0.6, pool: 3, pitch: 1, pitchVar: 0.06 }, // a soft wooden knock: a ball lands, a parcel is set down
  tokSoft: { src: 'assets/scene/Sounds/Fx/asmr_tok.mp3', volume: 0.32, pool: 2, pitch: 1.15, pitchVar: 0.05 }, // ...a smaller bounce
  pop: { src: 'assets/scene/Sounds/Fx/asmr_pop.mp3', volume: 0.45, pool: 2, pitch: 1, pitchVar: 0.1 }, // a heart appears
  twinkle: { src: 'assets/scene/Sounds/Fx/asmr_twinkle.mp3', volume: 0.4, pool: 1 },
  stamp: { src: 'assets/scene/Sounds/Fx/asmr_stamp.mp3', volume: 0.6, pool: 2, pitch: 1, pitchVar: 0.06 }, // a rubber stamp pressed down // a favourite food, a full day of care, a reward rises
  purr: { src: 'assets/scene/Sounds/Fx/asmr_purr.mp3', volume: 0.6, pool: 1, pitch: 1, pitchVar: 0.08 } // a contented creature
}
export type Sound = keyof typeof SOUNDS

const pools = new Map<Sound, { entities: Entity[]; next: number }>()
const lastAt = new Map<Sound, number>()
const COOLDOWN_MS = 120 // one tap can trigger the same sound from two paths (the tap and the server's echo)

// A toast's ding waits a moment and stays quiet if a more telling sound (coins, a fanfare, an error) came with it.
const NOTICE_WAIT_MS = 120
let noticeAt = 0
let lastTelling = 0

// A typewriter key struck by the phone sketch: clean strikes ring higher, a smudge is a dull thud; every 8th glyph the carriage bell.
export function playKey(grade: 'perfect' | 'good' | 'smudge', index: number) {
  playSound(grade === 'smudge' ? 'keyA' : 'keyB')
  if (index > 0 && index % 8 === 7) delayed.push({ name: 'chime', at: Date.now() + 140 })
}
// A successful pick: two quick rising blips.
export function playBlip() {
  playSound('blipA')
  delayed.push({ name: 'blipB', at: Date.now() + 90 })
}
// The befriend flourish: the bell, then a higher ring and the coins a beat apart, so it reads as a reward and not a click.
export function playBefriend() {
  playSound('fanfare')
  delayed.push({ name: 'chime', at: Date.now() + 220 }, { name: 'money', at: Date.now() + 480 })
}
const delayed: { name: Sound; at: number }[] = []
// A small score: each sound at its moment (ms from now), so a moment unfolds instead of landing all at once.
export const playSeq = (steps: [Sound, number][]) => void delayed.push(...steps.map(([name, ms]) => ({ name, at: Date.now() + ms })))
let lastAnyAt = 0
// A keeper's line appears: typewriter keys.
// It loops while the line types out and stops the moment it is all shown (KJ, 18 Nov: sync the keys with the text).
let typingE: Entity | null = null
let typingOn = false
export function setTyping(on: boolean) {
  if (!typingE) return
  const a = AudioSource.getMutableOrNull(typingE)
  if (!a) return
  if (!on) {
    // Always enforce silence, not just on the change (KJ, 25 Nov, phone: the keys kept playing after the line, even outside
    // the dialogue): the mobile explorer can keep a looped clip going after playing=false, so also mute and stop the loop.
    if (a.playing || (a.volume ?? 0) > 0 || a.loop) {
      a.playing = false
      a.volume = 0
      a.loop = false
    }
    typingOn = false
    return
  }
  if (typingOn) return
  typingOn = true
  // A new source each line: a stop and a restart within one frame leaves the component unchanged, and the explorer then plays nothing.
  AudioSource.createOrReplace(typingE, { audioClipUrl: SOUNDS.chatter.src, playing: true, loop: true, volume: SOUNDS.chatter.volume * settingsOf(client.record).sfx, global: true, currentTime: Math.random() * 0.05 })
}
// A creature sniffs the bait, then eats it: the good timing gobbles, an ordinary one chews and swallows.
export const playSniff = () => playSound(Math.random() < 0.5 ? 'sniffA' : 'sniffB')
// The eat is played when the server confirms the befriend, not at the tap (KJ, 25 Nov: it looked like it ate the wrong bait too). The tap
// only notes how well it was timed; the bell and coins follow a beat after the chewing.
let lastPerfect = false
export const noteOfferTiming = (perfect: boolean) => (lastPerfect = perfect)
export function playEatThenBefriend() {
  playEat(lastPerfect)
  const at = Date.now() + 900
  delayed.push({ name: 'fanfare', at }, { name: 'chime', at: at + 220 }, { name: 'money', at: at + 480 })
}
export function playEat(perfect: boolean) {
  if (perfect) return playSound('gobble')
  playSound('chew')
  delayed.push({ name: 'swallow', at: Date.now() + 1000 })
}
// Searching a spot is a sequence (KJ, 18 Nov): the rummage first, then, if the creature bolts, the scuttle once the rummage has finished.
const RUMMAGE_MS = 1250
let rummagedAt = 0
export function playScuttle() {
  const wait = rummagedAt + RUMMAGE_MS - Date.now()
  if (wait > 0) delayed.push({ name: 'scuttle', at: Date.now() + wait })
  else playSound('scuttle')
}
export function playRummage() {
  rummagedAt = Date.now()
  playSound('rummage')
}

export function playSound(name: Sound) {
  const now = Date.now()
  if (name === 'notice') {
    noticeAt = now
    return
  }
  if (name !== 'click') lastTelling = now
  play(name)
}

// The bell can be rung by a tap's prediction, the server's echo and the befriend itself, a moment apart: once is enough.
const COOLDOWN_FOR: Partial<Record<Sound, number>> = { fanfare: 1500, chatter: 500, scuttle: 800, rummage: 300, sniffA: 600, sniffB: 600, chew: 600, gobble: 600, swallow: 600 }

const CLICKS: Sound[] = ['click', 'clickB', 'clickC', 'clickD', 'clickE', 'clickF']
let lastClick = 0
function play(name: Sound) {
  const now = Date.now()
  const asked = name
  if (name === 'click') {
    let k = Math.floor(Math.random() * CLICKS.length)
    if (k === lastClick) k = (k + 1) % CLICKS.length // never the same tap twice running
    lastClick = k
    name = CLICKS[k]
  }
  if (asked !== 'click') lastAnyAt = now
  if (now - (lastAt.get(asked) ?? 0) < (COOLDOWN_FOR[asked] ?? COOLDOWN_MS)) return
  lastAt.set(asked, now)
  const pool = pools.get(name)
  if (!pool) return
  const e = pool.entities[pool.next]
  pool.next = (pool.next + 1) % pool.entities.length
  // Null-safe: a throw inside a pointer callback kills the scene. Rewind and play: the SDK restarts a clip whose
  // playing flag is set again, but only once the flag was seen false, hence the reset first.
  const a = AudioSource.getMutableOrNull(e)
  if (!a) return
  a.volume = SOUNDS[name].volume * settingsOf(client.record).sfx // the Settings panel
  const spec = SOUNDS[name] as { pitch?: number; pitchVar?: number }
  a.pitch = (spec.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * (spec.pitchVar ?? 0)) // a little variety so a repeat is not identical
  a.playing = false
  a.currentTime = 0
  pending.push({ e, frame })
}

// The false-to-true toggle has to reach the explorer in separate frames (as CTC's setTimeout(0) does): set in the
// same frame, only the final true is sent, which changes nothing for a clip already marked playing.
let frame = 0
const pending: { e: Entity; frame: number }[] = []
// Every tap or click makes a sound (KJ, 18 Nov). Anything with its own sound plays it; a bare tap gets the click a beat later,
// only if nothing else played in between.
let clickAt = 0
function startPending() {
  frame++
  if (inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) clickAt = Date.now()
  if (clickAt > 0 && Date.now() - clickAt >= 90) {
    if (lastAnyAt < clickAt - 40) play('click')
    clickAt = 0
  }
  if (noticeAt > 0 && Date.now() - noticeAt >= NOTICE_WAIT_MS) {
    const quiet = lastTelling >= noticeAt - NOTICE_WAIT_MS
    noticeAt = 0
    if (!quiet) play('notice')
  }
  for (let i = delayed.length - 1; i >= 0; i--) {
    if (Date.now() >= delayed[i].at) play(delayed.splice(i, 1)[0].name)
  }
  while (pending.length > 0 && pending[0].frame < frame - 1) {
    const a = AudioSource.getMutableOrNull(pending.shift()!.e)
    if (a) a.playing = true
  }
}

export function initSfx() {
  for (const [name, s] of Object.entries(SOUNDS) as [Sound, (typeof SOUNDS)[Sound]][]) {
    const entities: Entity[] = []
    for (let i = 0; i < s.pool; i++) {
      const e = engine.addEntity()
      Transform.create(e, { parent: engine.PlayerEntity })
      AudioSource.create(e, { audioClipUrl: s.src, playing: false, loop: false, volume: s.volume, global: true }) // global: the opening cutscene's camera is far from the player, so a spatial clip was inaudible there (KJ, 18 Nov)
      entities.push(e)
    }
    pools.set(name, { entities, next: 0 })
  }
  typingE = engine.addEntity()
  Transform.create(typingE, { parent: engine.PlayerEntity })
  AudioSource.create(typingE, { audioClipUrl: SOUNDS.chatter.src, playing: false, loop: true, volume: SOUNDS.chatter.volume, global: true })
  engine.addSystem(startPending)
}
