// A swat from a creature (KJ, 30 Nov: a short hit, then the normal screen): you are knocked down and get up, with a red flash and a thud.
// The camera stays yours: a shake meant taking it over, and the cut back read as a jerk (KJ, 14 Dec).
// Nothing red stays on screen; the grey heart on the top bar shows the damage. ui/offerresult.tsx shows what it cost.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { playKnockDownEmote } from '../emote'
import { playSound } from '../sfx'
import { warmth } from '../world/tea'

const LIFE_MS = 1600
const WASH_MS = 350 // the whole screen flushes for the first moment
const RED = { r: 0.8, g: 0.04, b: 0.04 }
const VIGNETTE = 'assets/scene/Images/vignette.png'
let at = 0
// The one hit, for a swat and for a heart lost: both arrive for the same blow, so the second is swallowed.
export function wound() {
  if (Date.now() - at < LIFE_MS) return
  at = Date.now()
  playSound('ouch')
  playKnockDownEmote()
}

const FULL = { positionType: 'absolute' as const, position: { top: 0, left: 0 }, width: '100%' as const, height: '100%' as const, pointerFilter: 'none' as const }

// A warm golden edge after the hot drink.
export function WarmGlow() {
  const glow = warmth()
  if (glow <= 0) return null
  lively(33)
  return <UiEntity uiTransform={FULL} uiBackground={{ textureMode: 'stretch', texture: { src: VIGNETTE }, color: Color4.create(1, 0.72, 0.28, 0.7 * glow) }} />
}

export function HurtLayer() {
  const t = Date.now() - at
  if (at === 0 || t > LIFE_MS) return null
  lively()
  const fade = 1 - t / LIFE_MS
  const wash = Math.max(0, 1 - t / WASH_MS)
  return (
    <UiEntity uiTransform={FULL}>
      <UiEntity key="edge" uiTransform={FULL} uiBackground={{ textureMode: 'stretch', texture: { src: VIGNETTE }, color: Color4.create(RED.r, RED.g, RED.b, fade) }} />
      <UiEntity key="wash" uiTransform={FULL} uiBackground={{ color: Color4.create(RED.r, RED.g, RED.b, 0.5 * wash) }} />
    </UiEntity>
  )
}
