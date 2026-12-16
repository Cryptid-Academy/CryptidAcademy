// Rewards for the eye, in the journal's own language (KJ, 17 Nov: the paper confetti and the "+5" floating over the
// avatar did not match the look; "a full screen sparkle 2d ui could be better and funds popping into the funds
// container"). Two things, both 2D: a soft sparkle sweep over the whole screen at a milestone (twinkling crosses and a
// faint gold wash, never blocking taps), and the Guineas purse itself reacting to income: the number counts up, the
// purse glows gold, and a "+N" chip pops below it.
import { lively, redraw } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { client } from '../state'
import { BRASS, CREAM, GOLD, Icon, MAROON, ON_GOLD, PAPER, Text } from './kit'

const SWEEP_S = 1.6
const COUNT_S = 0.7
const CHIP_S = 1.8
const burst = { at: 0, k: 1 } // k: strength, 1 for the really special, half for an ordinary achievement (KJ, 17 Nov)
const purse = { from: 0, to: 0, at: 0, gain: 0, unseen: false }
const age = (at: number) => (Date.now() - at) / 1000
const ease = (t: number) => 1 - (1 - t) * (1 - t)

export const sparkleBurst = (strength = 1) => {
  burst.at = Date.now()
  burst.k = strength
  redraw()
}

// Guineas came in or were spent: count the purse from `before`, with a "+N" or "-N" chip below (KJ, 27 Nov: see them go down at the counter).
export function noteGain(before: number, after: number) {
  const running = purse.unseen || age(purse.at) < CHIP_S
  if (!purse.unseen) purse.from = age(purse.at) < COUNT_S ? purseShown(after) : before // a second gain mid-count carries on from where it shows
  purse.to = after
  const change = after - before
  purse.gain = (running && purse.gain * change > 0 ? purse.gain : 0) + change
  purse.at = Date.now()
  purse.unseen = true // the pop is the only word on pay, so it waits until the purse is on screen
}

// The number the purse shows: counting up after a gain, else the true one.
export function purseShown(actual: number): number {
  const t = age(purse.at) / COUNT_S
  if (purse.at === 0 || t >= 1 || actual !== purse.to) return actual
  return Math.round(purse.from + (purse.to - purse.from) * ease(Math.max(0, t)))
}

// The purse: coin, count and, for a moment after a change, the chip; income also glows gold.
export function PurseStat(size: number) {
  const actual = client.record?.guineas ?? 0
  if (purse.unseen) {
    purse.unseen = false
    purse.at = Date.now()
  }
  const t = age(purse.at)
  const glow = purse.at > 0 && purse.gain > 0 && t < COUNT_S + 0.5 ? Math.sin(Math.min(1, t / (COUNT_S + 0.5)) * Math.PI) : 0
  const chip = purse.at > 0 && t < CHIP_S && purse.gain !== 0
  if (purse.at > 0 && t < Math.max(CHIP_S, COUNT_S + 0.5)) lively()
  const label = purse.gain > 0 ? `+${purse.gain}` : `${purse.gain}`
  const pop = chip ? (t < 0.2 ? 0.6 + 2 * t : 1) : 1 // the chip grows into place
  const fade = chip ? (t > CHIP_S - 0.5 ? (CHIP_S - t) / 0.5 : 1) : 0
  const value = `${purseShown(actual)}`
  return (
    <UiEntity key="purse" uiTransform={{ height: size + 10, flexDirection: 'row', alignItems: 'center', padding: { left: 6, right: 6 }, borderRadius: 6, flexShrink: 0 }} uiBackground={{ color: Color4.create(GOLD.r, GOLD.g, GOLD.b, 0.85 * glow) }}>
      <Icon name="coin" size={size} color={glow > 0.45 ? ON_GOLD : BRASS} />
      <UiEntity uiTransform={{ width: Math.round(value.length * size * 0.62) + 6, height: size + 10, margin: { left: 4 } }}>
        <Text value={value} size={size} color={glow > 0.45 ? ON_GOLD : CREAM} height={size + 10} />
      </UiEntity>
      {chip && (
        <UiEntity uiTransform={{ width: Math.round((label.length * 0.62 + 1) * (size - 2) * pop) + 12, height: Math.round((size + 2) * pop), padding: { left: 6, right: 6 }, flexShrink: 0, positionType: 'absolute', position: { top: size + 18, left: 0 }, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: purse.gain > 0 ? Color4.create(MAROON.r, MAROON.g, MAROON.b, fade) : Color4.create(0.78, 0.12, 0.1, fade) }}>
          <Text value={label} size={Math.round((size - 2) * pop)} color={Color4.create(PAPER.r, PAPER.g, PAPER.b, fade)} height={Math.round((size + 2) * pop)} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}

// The sweep: 22 twinkling crosses at fixed scattered spots, staggered, over a faint gold wash.
const SPARKLES = Array.from({ length: 22 }, (_, i) => ({ x: (i * 37 + 11) % 97, y: (i * 61 + 7) % 91, s: 14 + ((i * 7) % 16), delay: (i % 8) * 0.09, warm: i % 3 !== 0 }))
export function SparkleLayer() {
  const t = age(burst.at)
  if (burst.at === 0 || t > SWEEP_S + 0.8) return null
  lively()
  const wash = Math.sin(Math.min(1, t / SWEEP_S) * Math.PI) * 0.13 * burst.k
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }} uiBackground={{ color: Color4.create(1, 0.9, 0.55, wash) }}>
      {SPARKLES.map((p, i) => {
        const k = (t - p.delay) / 0.8
        if (k <= 0 || k >= 1) return null
        const a = Math.sin(k * Math.PI)
        const s = Math.round(p.s * (0.5 + a))
        const c = p.warm ? Color4.create(1, 0.88, 0.5, a * 0.9 * burst.k) : Color4.create(1, 0.97, 0.88, a * 0.9 * burst.k)
        return (
          <UiEntity key={`sp${i}`} uiTransform={{ positionType: 'absolute', position: { left: `${p.x}%` as `${number}%`, top: `${p.y}%` as `${number}%` }, width: s, height: s, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}>
            <UiEntity uiTransform={{ positionType: 'absolute', width: s, height: 2, pointerFilter: 'none' }} uiBackground={{ color: c }} />
            <UiEntity uiTransform={{ positionType: 'absolute', width: 2, height: s, pointerFilter: 'none' }} uiBackground={{ color: c }} />
            <UiEntity uiTransform={{ width: Math.max(4, Math.round(s / 4)), height: Math.max(4, Math.round(s / 4)), borderRadius: 8, pointerFilter: 'none' }} uiBackground={{ color: c }} />
          </UiEntity>
        )
      })}
    </UiEntity>
  )
}
