// Foraged ingredients (shared/data/forage.json, V1 phase 4c): what can grow now, and how many patches a busy grounds holds.
import forageJson from './data/forage.json'
import { cycleDark, cyclePhase } from './weather'
import itemsJson from './data/items.json'
import { CreatureId, ItemDef, PlayerRecord } from './types'

const items = itemsJson as unknown as ItemDef[]

export interface ForageKind {
  item: string
  weight: number
  when: ('any' | 'night' | 'fog')[]
  atLeast?: number // while it can grow, this many are always out
}
export const forageConfig = forageJson as unknown as {
  live: number
  perExtraPlayer: number
  max: number
  lifetimeSeconds: number
  reachM: number
  apartM: number
  cropAroundM: [number, number]
  guidedLifetimeSeconds: number
  guidedAroundM: [number, number]
  giftAfterSeconds: number
  giftLine: string
  kinds: ForageKind[]
}

export const targetForageCount = (players: number) => Math.min(forageConfig.max, forageConfig.live + forageConfig.perExtraPlayer * Math.max(0, players - 1))

// The patches to roll now, given those lying out (personal ones apart): first any a kind is short of its guaranteed number
// (named), then chance ones (undefined) up to the count. Guaranteed ones come on top, so the day's patches still lying about
// at nightfall cannot crowd out the night's (KJ, 30 Nov: no Night mushroom seen in ages).
export function forageWanted(out: string[], c: ForageConditions, target: number): (string | undefined)[] {
  const wanted: (string | undefined)[] = []
  let chance = out.length // those that count toward the target
  for (const k of forageConfig.kinds) {
    if (!k.atLeast || !growsNow(k, c)) continue
    const have = out.filter((i) => i === k.item).length
    chance -= Math.min(have, k.atLeast)
    for (let n = have; n < k.atLeast; n++) wanted.push(k.item)
  }
  for (; chance < target; chance++) wanted.push(undefined)
  return wanted
}

// The day/night cycle is a function of server time, so the server and every client agree whether it is night (>= half dark).
export const isNightAt = (serverMs: number) => cycleDark(cyclePhase(serverMs)) >= 0.5

export interface ForageConditions {
  night: boolean
  fog: boolean
}
// Grows only in the dark or in fog: it glows, so it can be seen then.
export const glows = (item: string) => forageConfig.kinds.some((k) => k.item === item && !k.when.includes('any'))
export const growsNow = (k: ForageKind, c: ForageConditions) => k.when.some((w) => w === 'any' || (w === 'night' && c.night) || (w === 'fog' && c.fog))

// The first of these that grows now, with any that grows at all hours ahead; and when the best of them grows ('' = any time).
const kindOf = (item: string) => forageConfig.kinds.find((k) => k.item === item)
const byEase = (ids: string[]) => [...ids].sort((a, b) => Number(!kindOf(a)?.when.includes('any')) - Number(!kindOf(b)?.when.includes('any')))
export const growingNow = (ids: string[], c: ForageConditions) => byEase(ids).find((id) => !!kindOf(id) && growsNow(kindOf(id)!, c))
export function whenGrows(item: string): string {
  const kind = kindOf(item)
  return !kind || kind.when.includes('any') ? '' : kind.when.map((w) => (w === 'night' ? 'at night' : 'in fog')).join(' or ')
}
export const easiest = (ids: string[]) => byEase(ids)[0]

// A creature's own food shows to a scholar only once they have handed in one of its samples (or befriended one). The same
// rule decides what the server sends and what the player is told (KJ, 30 Nov: "that's not surfaced to me as a player").
export function foodShows(rec: PlayerRecord | null, creature: CreatureId): boolean {
  const filed = (rec?.identifiedSamples ?? []).some((id) => items.find((i) => i.id === id)?.creature === creature)
  return filed || ['befriended', 'tamed'].includes(rec?.creatures[creature]?.state ?? '')
}
// When its everyday food grows: 'at night or in fog', '' if at any time, null if none is foraged.
export function foodGrows(creature: CreatureId): string | null {
  const kind = forageConfig.kinds.find((k) => items.some((i) => i.id === k.item && i.creature === creature && (i.rarity ?? 'normal') === 'normal'))
  if (!kind) return null
  return kind.when.includes('any') ? '' : kind.when.map((w) => (w === 'night' ? 'at night' : 'in fog')).join(' or ')
}
