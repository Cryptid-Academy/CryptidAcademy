// Rain (KJ, 25 Nov): a few minutes every so often, the same for everyone (shared/weather.ts rainAt reads the shared clock). One
// particle emitter follows the player (the research: a scene's emitter budget is small on phones, and every NPC avatar costs
// three slots, so rain gets exactly one) and the fog thickens a little. Under the roof the emitter is off and the sound of it is
// muffled; the courtyard is open to the sky (KJ, 30 Nov: heard before it was seen — it was counted as indoors, so no rain fell there).
import { AudioSource, engine, Entity, ParticleSystem, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { rainAt } from '../../shared/weather'
import { underRoof } from '../../shared/nav'
import { settingsOf } from '../../shared/settings'
import { client, notify, serverNow } from './state'
import { calm } from './calm'
import { copyStarted, setCopyVolume } from './loopCopies'

let wasRaining = false
let primed = false // the first look only records what is happening: nothing is announced at join

let forcedUntil = 0 // admin test: rain for a minute on this client
export const forceRain = (ms = 60_000) => (forcedUntil = Date.now() + ms)
const rainNow = () => (Date.now() < forcedUntil ? { from: 0, until: forcedUntil } : rainAt(serverNow()))
export const raining = () => !!rainNow()

// The sound of it: one clip (tools/rain_loop.py) played as two copies that overlap by their baked fades, as the score does, so there is
// never a gap at the join. It swells and fades with the shower and follows the Settings ambience level.
const RAIN_SRC = 'assets/scene/Sounds/Ambience/rainLoop.mp3'
const RAIN_CLIP_S = 12.5
const RAIN_FADE_S = 0.5
const RAIN_VOLUME = 0.5
const RAIN_INDOORS = 0.3
const SWELL_PER_S = 0.25 // volume change per second
const SOUND_AFTER_MS = 2000 // the drops are seen first, then heard
const FALL_FROM_M = 5
function initRainSound(level: () => number) {
  const copies: Entity[] = [0, 1].map(() => {
    const e = engine.addEntity()
    Transform.create(e, { parent: engine.PlayerEntity })
    return e
  })
  let turn = 0
  let untilNext = 0
  let volume = 0
  let starting: Entity | null = null // playing is set the frame after the clip is reset, or it never retriggers
  engine.addSystem((dt: number) => {
    if (starting !== null) {
      AudioSource.getMutable(starting).playing = true
      starting = null
    }
    const want = level() * RAIN_VOLUME * settingsOf(client.record).ambience
    const step = SWELL_PER_S * Math.min(dt, 0.1)
    volume += Math.max(-step, Math.min(step, want - volume))
    if (volume <= 0.001 && want === 0) {
      untilNext = 0
      for (const e of copies) if (AudioSource.getOrNull(e)?.playing) AudioSource.getMutable(e).playing = false
      return
    }
    untilNext -= dt
    if (untilNext <= 0) {
      AudioSource.createOrReplace(copies[turn], { audioClipUrl: RAIN_SRC, playing: false, loop: false, volume, global: true })
      starting = copies[turn]
      copyStarted(starting, RAIN_CLIP_S)
      turn = 1 - turn
      untilNext = RAIN_CLIP_S - RAIN_FADE_S
    }
    for (const e of copies) setCopyVolume(e, volume)
  })
}

export function initRain() {
  let loudness = 0 // 0 dry, 1 out in it, less indoors
  initRainSound(() => loudness)
  const phone = isMobile()
  const e = engine.addEntity()
  Transform.create(e, { parent: engine.PlayerEntity, position: Vector3.create(0, FALL_FROM_M, 0) })
  ParticleSystem.create(e, {
    shape: ParticleSystem.Shape.Box({ size: phone ? Vector3.create(10, 0.2, 10) : Vector3.create(12, 0.2, 12) }),
    rate: phone ? 24 : 36, // fewer again (KJ, 15 Dec: lag in the rain), fewest on phones
    maxParticles: phone ? 100 : 150,
    lifetime: 4.4, // about the fall to the grass
    gravity: 0.6, // slow, drifting rain (KJ, 25 Nov: still too fast)
    initialVelocitySpeed: { start: 0, end: 0 },
    initialSize: { start: 0.3, end: 0.42 },
    texture: { src: 'assets/scene/Images/rainStreak.png' },
    initialColor: { start: Color4.create(0.7, 0.84, 1, 0.9), end: Color4.create(0.82, 0.92, 1, 0.9) },
    colorOverTime: { start: Color4.create(0.75, 0.88, 1, 0.95), end: Color4.create(0.75, 0.88, 1, 0.45) },
    prewarm: true, // the air is already full of it when it comes on
    simulationSpace: 1 as never, // world space: drops stay where they fell (as fx.ts)
    billboard: true,
    loop: true,
    active: false
  })
  let acc = 0
  let since = 0 // when this client first saw this shower
  engine.addSystem((dt: number) => {
    acc += dt
    if (acc < 0.5) return
    acc = 0
    const rain = rainNow()
    const me = Transform.getOrNull(engine.PlayerEntity)?.position
    const outdoors = !me || !underRoof({ x: me.x, z: me.z })
    const on = !!rain && outdoors
    since = rain ? since || Date.now() : 0
    loudness = !rain || Date.now() - since < SOUND_AFTER_MS ? 0 : outdoors ? 1 : RAIN_INDOORS
    const ps = ParticleSystem.getOrNull(e)
    if (ps && ps.active !== on) ParticleSystem.getMutable(e).active = on
    if (primed && !!rain !== wasRaining && calm()) {
      notify(rain ? 'Rain is coming. Mind the mud!' : 'The rain eases.')
      wasRaining = !!rain
    } else if (!primed) {
      wasRaining = !!rain
      primed = true
    }
  })
}
