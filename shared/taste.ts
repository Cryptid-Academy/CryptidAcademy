// What a creature makes of an ingredient (V1 phase 4b; shared/data/taste.json, creatures.json taste/clues, items.json tags).
// Pure, used by the server (offerBait) and the client (research page). Favourites keep their old bait ids, so saved satchels
// are untouched; decoys are extra ingredient rows.
import tasteJson from './data/taste.json'
import creaturesJson from './data/creatures.json'
import itemsJson from './data/items.json'
import { CreatureDef, CreatureId, ItemDef, PlayerRecord } from './types'
import { pageFill } from './research'

export const tasteConfig = tasteJson as unknown as {
  cooldownSeconds: number
  coldSwatChance?: number // a cold reaction (it dislikes the bait) may swat for real: a heart lost (KJ, 26 Nov: "I lose no health when it swats, because the bait is cold")
  warmStaySeconds?: number // a warm reaction (it likes the bait, not enough) keeps the creature around this much longer
  lines: { cooling: string }
  tagClues: { likes: Record<string, string>; dislikes: Record<string, string> }
}
const defs = creaturesJson as unknown as CreatureDef[]
const items = itemsJson as unknown as ItemDef[]
const itemById = (id: string) => items.find((i) => i.id === id)

export type Reaction = 'favourite' | 'warm' | 'cold' | 'wrong'

// How a creature takes an ingredient, whatever tier of specimen. Its own favourite (same creature's bait row) is 'favourite';
// the caller still checks the specimen's tier for those.
export function reactionTo(creature: CreatureId, item: ItemDef): Reaction {
  if (item.creature === creature) return 'favourite'
  const taste = defs.find((c) => c.id === creature)?.taste
  const tags = item.tags ?? []
  if (!taste) return 'wrong' // a creature with no taste data keeps the old rule: anything not its own bait is wrong
  if (tags.some((t) => taste.dislikes.includes(t))) return 'wrong'
  if (tags.some((t) => taste.likes.includes(t))) return 'warm'
  return 'cold'
}

// The Dean's static notes only, as the page fills (riddles: unconfirmed until a reaction bears them out).
export function deanNotes(rec: PlayerRecord | null | undefined, creature: CreatureId): string[] {
  const def = defs.find((c) => c.id === creature)
  const filled = pageFill(rec, creature).filled
  return (def?.clues ?? []).filter((c) => filled >= c.needs).map((c) => c.text)
}

// Mrs Thistle's plain-language hints (KJ, 25 Nov: the bait specialist): a first taste straight away, more once the creature has reacted to something.
export function thistleHints(rec: PlayerRecord | null | undefined, creature: CreatureId): string[] {
  const def = defs.find((c) => c.id === creature)
  const taste = def?.taste
  if (!def || !taste) return []
  const tried = Object.keys(rec?.research?.[creature]?.bait ?? {}).length
  const likes = taste.likes.map((t) => tasteConfig.tagClues.likes[t]).filter((x): x is string => !!x)
  const dislikes = taste.dislikes.map((t) => tasteConfig.tagClues.dislikes[t]).filter((x): x is string => !!x)
  return tried === 0 ? likes.slice(0, 1) : [...likes, ...dislikes.slice(0, 1)]
}

// The notes on a creature's page: the Dean's static notes as the page fills, then what each reaction taught.
export function cluesFor(rec: PlayerRecord | null | undefined, creature: CreatureId): string[] {
  const def = defs.find((c) => c.id === creature)
  if (!def) return []
  const filled = pageFill(rec, creature).filled
  const out = (def.clues ?? []).filter((c) => filled >= c.needs).map((c) => c.text)
  const seen = rec?.research?.[creature]?.bait ?? {}
  const taught = new Set<string>()
  for (const [id, reaction] of Object.entries(seen)) {
    const tags = itemById(id)?.tags ?? []
    if (reaction === 'warm') for (const t of tags) if (def.taste?.likes.includes(t) && tasteConfig.tagClues.likes[t]) taught.add(tasteConfig.tagClues.likes[t])
    if (reaction === 'wrong') for (const t of tags) if (def.taste?.dislikes.includes(t) && tasteConfig.tagClues.dislikes[t]) taught.add(tasteConfig.tagClues.dislikes[t])
  }
  return [...out, ...taught]
}

// The tastes this scholar has worked out, for icons instead of sentences: a tag the creature warmed to (likes) or recoiled from (dislikes).
export function tagsLearned(rec: PlayerRecord | null | undefined, creature: CreatureId): { tag: string; kind: 'likes' | 'dislikes' }[] {
  const def = defs.find((c) => c.id === creature)
  const seen = rec?.research?.[creature]?.bait ?? {}
  const out = new Map<string, 'likes' | 'dislikes'>()
  for (const [id, reaction] of Object.entries(seen)) {
    for (const t of itemById(id)?.tags ?? []) {
      if (reaction === 'warm' && def?.taste?.likes.includes(t)) out.set(t, 'likes')
      if (reaction === 'wrong' && def?.taste?.dislikes.includes(t)) out.set(t, 'dislikes')
    }
  }
  return [...out].map(([tag, kind]) => ({ tag, kind }))
}

// How this scholar's notes say a creature took an ingredient: warmer, colder, recoiled, its favourite, or "not tried". Reads the page only.
const WORDS = { warm: 'warmer', cold: 'colder', wrong: 'recoiled' }
export function ledgerWord(rec: PlayerRecord | null | undefined, creature: CreatureId, baitId: string): string {
  const page = rec?.research?.[creature]
  if (page?.favourite === baitId) return 'its favourite'
  const r = page?.bait?.[baitId]
  return r ? WORDS[r] : 'not tried'
}

// The page's bait ledger (KJ, 24 Nov: a journal page that fills out as you learn): every ingredient this scholar has tried on the creature
// or is carrying now, with what it made of it. "Not tried" is neutral, so carrying the favourite gives nothing away.
export function ledgerFor(rec: PlayerRecord | null | undefined, creature: CreatureId): { id: string; name: string; word: string }[] {
  const page = rec?.research?.[creature]
  const ids = new Set<string>([...Object.keys(page?.bait ?? {}), ...(page?.favourite ? [page.favourite] : [])])
  for (const id of Object.keys(rec?.inventory?.bait ?? {})) if ((rec?.inventory.bait[id] ?? 0) > 0 && itemById(id)?.kind === 'bait') ids.add(id)
  return [...ids].map((id) => ({ id, name: itemById(id)?.name ?? id, word: ledgerWord(rec, creature, id) }))
}
