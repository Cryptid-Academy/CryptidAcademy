// The bestiary's "appears when" (KJ, 25 Nov, from Fisch's bestiary: each entry shows when and where it turns up). A creature has habitat
// multipliers on its spawn weight for the conditions it favours (creatures.json `habitat`, placeholders): a night creature is likelier at night
// and rarer by day, never impossible. The server stamps the conditions on each spawn; sighting one teaches the player that condition.
import { CreatureDef } from './types'
import { fogActive, FogBank, nightActive, NightWindow, rainAt, scheduledNight } from './weather'

export type Condition = 'day' | 'night' | 'fog' | 'rain'
export const CONDITIONS: Condition[] = ['day', 'night', 'fog', 'rain']

// What is true at server time `now`. Night is the lamp's or the cycle's; rain and the cycle are pure functions of the clock.
export function conditionsAt(now: number, fog: FogBank, night: NightWindow): Condition[] {
  const dark = nightActive(night, now) || scheduledNight(now) !== null
  const out: Condition[] = [dark ? 'night' : 'day']
  if (fogActive(fog, now)) out.push('fog')
  if (rainAt(now)) out.push('rain')
  return out
}

// The conditions a creature has a say about, in display order.
export const habitatOf = (def: CreatureDef): Condition[] => CONDITIONS.filter((c) => def.habitat?.[c] !== undefined)

// Spawn weight under these conditions: its base weight times every multiplier whose condition holds.
export function habitatWeight(def: CreatureDef, now: Condition[]): number {
  let w = def.baseSpawnWeight
  for (const c of now) w *= def.habitat?.[c] ?? 1
  return w
}
