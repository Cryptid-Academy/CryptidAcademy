// The courtyard lamp (KJ, 17 Nov): after onboarding, tapping it brings on the night for a few minutes (server-timed for
// everyone, with a shared cooldown; shared/weather.ts). Before onboarding is done the server refuses, so it can never
// interfere with a new player. A brass post with a lantern that glows while the night lasts. Position: layout.json lamp.
import { ColliderLayer, engine, InputAction, Material, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { ONBOARDING_LAST } from '../../../shared/goals'
import { site } from '../../../shared/layout'
import { nightActive, nightCooldownMs, weather } from '../../../shared/weather'
import { room } from '../../shared/messages'
import { paint, setGreyboxShape } from '../greybox'
import { client, oncePerTap, serverNow } from '../state'

const v = Vector3.create
const REACH_M = 6

export function initLamp() {
  const at = site.lamp
  if (!at || !weather.night.enabled) return
  const post = engine.addEntity()
  Transform.create(post, { position: v(at.x, 1.3, at.z), scale: v(0.18, 2.6, 0.18) })
  setGreyboxShape(post, 'box')
  paint(post, Color4.create(0.3, 0.22, 0.12, 1))
  const lantern = engine.addEntity()
  Transform.create(lantern, { position: v(at.x, 2.85, at.z), scale: v(0.55, 0.7, 0.55) })
  setGreyboxShape(lantern, 'box', [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  const glow = (on: boolean) =>
    Material.setPbrMaterial(lantern, { albedoColor: Color4.create(1, 0.82, 0.4, 1), emissiveColor: Color3.create(1, 0.7, 0.25), emissiveIntensity: on ? 3 : 0.8 })
  glow(false)
  let lit = false
  engine.addSystem(() => {
    const on = nightActive(client.night, serverNow())
    if (on !== lit) {
      lit = on
      glow(on)
    }
  })
  const hover = () => {
    const now = serverNow()
    if (!(client.record?.goals?.done ?? []).includes(ONBOARDING_LAST)) return 'An old lamp'
    if (nightActive(client.night, now)) return 'Lit'
    return now < client.night.until + nightCooldownMs() ? 'Cooling' : 'Light'
  }
  pointerEventsSystem.onPointerDown({ entity: lantern, opts: { button: InputAction.IA_POINTER, hoverText: 'Light', maxDistance: REACH_M, showFeedback: true } }, oncePerTap(() => room.send('lightLamp', { dummy: true })))
  // Keep the hover text honest as the state changes.
  let since = 1
  let shown = ''
  engine.addSystem((dt: number) => {
    since += dt
    if (since < 0.5) return
    since = 0
    const h = hover()
    if (h === shown) return
    shown = h
    pointerEventsSystem.onPointerDown({ entity: lantern, opts: { button: InputAction.IA_POINTER, hoverText: h, maxDistance: REACH_M, showFeedback: true } }, oncePerTap(() => room.send('lightLamp', { dummy: true })))
  })
}
