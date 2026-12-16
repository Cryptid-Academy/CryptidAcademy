// Which creature a keeper may still exclaim over (client/intro.ts). Only one found just now, after onboarding, with none of
// its samples handed in (KJ, 1 Dec: "Good heavens, a Mothman!" as a Bigfoot was led home: the sighting was an old one,
// held back until onboarding ended).
import { ONBOARDING_LAST } from './goals'
import itemsJson from './data/items.json'
import { ItemDef, PlayerRecord } from './types'

const items = itemsJson as unknown as ItemDef[]
export const NEW_SPECIES_FRESH_MS = 60_000

// Call with every record seen, from the first: what was already found then, or during onboarding, is never news.
export function newSpeciesWatch() {
  const foundAt = new Map<string, number>()
  let started = false
  return (rec: PlayerRecord, now: number): string | undefined => {
    const news = started && !!rec.goals?.done.includes(ONBOARDING_LAST)
    started = true
    let fresh: string | undefined
    for (const [id, c] of Object.entries(rec.creatures)) {
      if (c.sightings === 0) continue
      if (!foundAt.has(id)) foundAt.set(id, news ? now : -Infinity)
      const filed = (rec.identifiedSamples ?? []).some((s) => items.find((i) => i.id === s)?.creature === id)
      if (c.state === 'sighted' && !filed && now - foundAt.get(id)! <= NEW_SPECIES_FRESH_MS) fresh = id
    }
    return fresh
  }
}
