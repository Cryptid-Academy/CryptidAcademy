// One place that freezes the player (audit, 15 Dec). Six flows (intro, first minute, offer ring, camera, trace, tea lady) each wrote and
// deleted the same InputModifier: one flow's release freed the player mid-cutscene of another, and a flow that never released left a phone
// player frozen for good. Each flow now holds the lock under its own name; the player is freed only when nobody holds it, and a hold that is
// never released lapses after MAX_HOLD_MS.
import { engine, InputModifier } from '@dcl/sdk/ecs'

const MAX_HOLD_MS = 180_000
const holds = new Map<string, number>() // owner -> when its hold lapses

const apply = () => InputModifier.createOrReplace(engine.PlayerEntity, { mode: { $case: 'standard', standard: { disableAll: true } } })

export function freezePlayer(owner: string) {
  holds.set(owner, Date.now() + MAX_HOLD_MS)
  apply()
}

export function releasePlayer(owner: string) {
  if (!holds.delete(owner)) return
  if (holds.size === 0) InputModifier.deleteFrom(engine.PlayerEntity)
}

let acc = 0
engine.addSystem((dt) => {
  acc += dt
  if (acc < 2 || holds.size === 0) return
  acc = 0
  const now = Date.now()
  for (const [owner, until] of holds) if (now >= until) holds.delete(owner)
  if (holds.size === 0) InputModifier.deleteFrom(engine.PlayerEntity)
})
