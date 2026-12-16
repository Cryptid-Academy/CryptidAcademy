// Fog banks on the client (shared/weather.ts; the server times them for everyone). The fog thickens from the
// layout's everyday density to the bank's over its ramp and thins again before it ends; a notice at each end.
import { playSound } from './sfx'
import { engine, EnvironmentFog, Transform } from '@dcl/sdk/ecs'
import { site } from '../../shared/layout'
import { fogActive, fogLevel, weather } from '../../shared/weather'
import { gateHaze, wildsConfig } from '../../shared/wilds'
import { underRoof } from '../../shared/nav'
import { client, notify, serverNow } from './state'
import { fogColorNow, nightDarkness, nightLook } from './daycycle'
import { calm, worldQuiet } from './calm'
import { raining } from './rain'

let written = -1
let writtenTint = -1
let noticedFrom = 0 // the bank whose start was announced
let wasActive = false
let wasDark = false
let nightNoticed = true // the sky's night begun, announced yet?
let primed = false // the first look only records what is already going on: nothing is announced at join (KJ, 24 Nov)

function update() {
  const base = site.fog
  if (!base) return
  const now = serverNow()
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  const haze = me ? gateHaze(client.record, me.x, me.z) : 0
  const bank = base.density + (weather.fogBank.density - base.density) * fogLevel(client.fog, now)
  const rain = raining() ? base.density * 1.7 : base.density // a little closer in the rain
  const night = base.density + (weather.night.fogDensity - base.density) * nightLook() // capped (cycle.maxDark) so night never gets too dark
  // Under the roof (V1: fog reduced a tester's visibility inside) the weather never thickens the fog: only the everyday density applies.
  const indoors = me ? underRoof({ x: me.x, z: me.z }) : false
  const density = indoors ? base.density : Math.max(bank, night, rain, base.density + (wildsConfig.gates.haze.density - base.density) * haze)
  const [r, g, b] = fogColorNow() // follows the day and night cycle
  const tint = Math.round((r + g + b) * 60)
  if (Math.abs(density - written) > 0.0005 || tint !== writtenTint) {
    EnvironmentFog.createOrReplace(engine.RootEntity, { density, color: { keys: [{ time: 0, color: { r, g, b, a: 1 } }] } })
    written = density
    writtenTint = tint
  }
  const active = fogActive(client.fog, now)
  const dark = nightDarkness() > 0.5 // the sky's own night, which now comes round by itself
  if (!primed && client.record) {
    primed = true
    if (active) noticedFrom = client.fog.from
    wasDark = dark
    nightNoticed = true
  }
  if (!primed) return
  if (active && noticedFrom !== client.fog.from && calm()) {
    noticedFrom = client.fog.from
    if (!worldQuiet()) {
      notify(weather.fogBank.startNotice) // guided onboarding: only the step talks
      playSound('bell')
    }
  }
  if (wasActive && !active && !worldQuiet()) notify(weather.fogBank.endNotice)
  wasActive = active
  if (dark && !wasDark) nightNoticed = false
  if (dark && !nightNoticed && calm()) {
    nightNoticed = true
    if (!worldQuiet()) {
      notify(weather.night.startNotice)
      playSound('bell')
    }
  }
  if (wasDark && !dark && !worldQuiet()) notify(weather.night.endNotice)
  wasDark = dark
}

// Seconds left in the fog bank, or 0 when there is none (for the card).
export const fogSecondsLeft = () => (fogActive(client.fog, serverNow()) ? Math.ceil((client.fog.until - serverNow()) / 1000) : 0)

export function initWeather() {
  engine.addSystem(update)
}
