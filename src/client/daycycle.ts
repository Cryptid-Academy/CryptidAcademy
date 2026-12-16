// The sky: one shared day for everyone (KJ, 5 Dec, after the week 2 playtest). Morning, the golden hour, dusk, night, dawn, one loop
// every weather.json cycle.minutes of server time, so every player sees the same hour the server's night-only bait grows and rare
// creatures are likelier. Onboarding used to keep its own daylight-only sky ("stuck on dusk" in the playtest, and a sky that disagreed
// with the shared night); that rule is gone. Night may never get too dark: cycle.maxDark caps how far the fog goes to night (nightLook).
import { engine, SkyboxTime, TransitionMode } from '@dcl/sdk/ecs'
import { cycleDark, cyclePhase, cycleWarm, nightLevel, weather } from '../../shared/weather'
import { client, serverNow } from './state'

const GOLD = { time: 61200, fog: [0.62, 0.42, 0.22] }
const RED = { time: 66000, fog: [0.6, 0.28, 0.18] }

const lerp = (a: number, b: number, f: number) => a + (b - a) * f

// Phase of the cycle to a time of day on the skybox (seconds; past 86400 it wraps through midnight). Always moving forward.
const SKY = [
  [0, 28800], // 08:00 morning
  [0.2, 43200], // noon
  [0.4, 61200], // 17:00 golden hour
  [0.55, 79200], // 22:00 dusk has gone
  [0.85, 104400], // 05:00 the small hours, first light
  [1, 115200] // 08:00 morning again
]
function skyTime(phase: number): number {
  for (let i = 1; i < SKY.length; i++) {
    if (phase > SKY[i][0]) continue
    const k = (phase - SKY[i - 1][0]) / (SKY[i][0] - SKY[i - 1][0])
      return Math.round(lerp(SKY[i - 1][1], SKY[i][1], k * k * (3 - 2 * k))) % 86400 // eased: the sun lingers at each key hour and glides between them
  }
  return 28800
}

function now() {
  const t = serverNow()
  const phase = cyclePhase(t)
  const f = cycleWarm(phase)
  const dark = Math.max(cycleDark(phase), nightLevel(client.night, t))
  const look = Math.min(dark, maxDark())
  const n = weather.night
  const fog = GOLD.fog.map((v, k) => lerp(lerp(v, RED.fog[k], f), n.fogColor[k], look)) as [number, number, number]
  const admin = nightLevel(client.night, t) // an admin's night darkens the sky whatever the hour
  const time = Math.round(lerp(skyTime(phase), n.skyTime, admin > cycleDark(phase) ? admin : 0))
  return { time, fog, dark, look }
}
// How dark the look of night may get (0..1): weather.json cycle.maxDark, 1 = the full night fog.
const maxDark = () => Math.min(1, Math.max(0, weather.cycle.maxDark ?? 1))

// The fog colour now, for weather.ts, and how dark the lamp's night is for this player (0..1).
export const fogColorNow = (): [number, number, number] => now().fog
export const nightDarkness = () => now().dark // for the night notice and the night sounds: the real hour
export const nightLook = () => now().look // for the fog: capped at cycle.maxDark

let since = 99
let last = 0
function update(dt: number) {
  since += dt
  if (since < 0.25) return
  since = 0
  const { time } = now()
  SkyboxTime.createOrReplace(engine.RootEntity, { fixedTime: time, transitionMode: time >= last || time < last - 40000 ? TransitionMode.TM_FORWARD : TransitionMode.TM_BACKWARD })
  last = time
}

export function initDayCycle() {
  last = now().time
  engine.addSystem(update)
}
