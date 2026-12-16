// The research page (shared/data/research.json; V1 phase 3). Pure functions over a player record, used identically by the
// server (rules) and the client (guide, silhouettes), like shared/rarity.ts. Only sketches and bait knowledge are stored
// (rec.research); the samples slot is read from rec.identifiedSamples.
import researchJson from './data/research.json'
import itemsJson from './data/items.json'
import creaturesJson from './data/creatures.json'
import { CreatureDef, CreatureId, ItemDef, PlayerRecord, Rarity, ResearchPage, TierPage } from './types'
import { rarityOf, rarityWord } from './rarity'
import { currentGoal } from './goals'

export const researchConfig = researchJson as unknown as {
  slots: { sketches: number; bait: number }
  readsAt: number
  sketchRangeM: number
  photoBonusGuineas?: number // a 3-star photo pays this much
  tiers: { dayHours: number; gilded: TierRule; iridescent: TierRule }
}
interface TierRule {
  extraSlots: number
  visits: number // (the old days-of-work rule, kept for the record; no longer gates anything)
  minDays?: number
  trust: number // KJ, 25 Nov: a rare one is befriended once this many of ITS samples of that tier have been filed at the library (each filing counts), so find, collect, file, befriend is one loop
}
const allItems = itemsJson as unknown as ItemDef[]
const defs = creaturesJson as unknown as CreatureDef[]
const defOf = (id: CreatureId) => defs.find((c) => c.id === id)

export interface PageFill {
  samples: number
  sketches: number
  bait: number
  filled: number
  total: number
  need: number // slots that make the creature read
}

export function pageFill(rec: PlayerRecord | null | undefined, creature: CreatureId): PageFill {
  const def = defOf(creature)
  const sampleSlots = def?.sampleIds.length ?? 0
  const page: ResearchPage | undefined = rec?.research?.[creature]
  const known = rec?.identifiedSamples ?? []
  const samples = (def?.sampleIds ?? []).filter((id) => known.includes(id)).length
  const sketches = Math.min(page?.sketches ?? 0, researchConfig.slots.sketches)
  const bait = page?.favourite ? Math.min(1, researchConfig.slots.bait) : 0
  const total = sampleSlots + researchConfig.slots.sketches + researchConfig.slots.bait
  return { samples, sketches, bait, filled: samples + sketches + bait, total, need: Math.ceil(total * researchConfig.readsAt) }
}

// Can this player make the creature out? Met creatures (sighted, befriended or tamed), rumoured ones and Grand Hunt beasts (the
// caller's exemption) always read; anything else once its page is `readsAt` full.
export function readsCreature(rec: PlayerRecord | null | undefined, creature: CreatureId): boolean {
  const def = defOf(creature)
  if (!def || def.rumoured) return true
  const state = rec?.creatures[creature]?.state
  if (state === 'sighted' || state === 'befriended' || state === 'tamed') return true // already met: never a shape again (identified is not: it only means a sample was filed)
  if ((rec?.creatures[creature]?.sightings ?? 0) > 0) return true // ...but filing a sample after a sighting moves the state on to 'identified'
  const f = pageFill(rec, creature)
  if (f.sketches >= 1 && currentGoal(rec ?? null)?.guided) return true // onboarding can never dead-end: the first sketch makes the guided creature real whichever sample was filed
  return f.filled >= f.need
}

// What the page still needs to read, as a player-facing hint (the refusal, the guide, the Prefect).
export function researchHint(rec: PlayerRecord | null | undefined, creature: CreatureId): string {
  const f = pageFill(rec, creature)
  const name = defOf(creature)?.name ?? 'It'
  if (f.samples < (defOf(creature)?.sampleIds.length ?? 0)) return `${name} is only a shadow so far. Hand in its samples.`
  return `${name} is only a shadow so far. Photograph it.`
}

// ---------- Rare-tier pages (V1 phase 5b) ----------
const ruleOf = (rarity: Rarity): TierRule | undefined => (rarity === 'normal' ? undefined : researchConfig.tiers[rarity])
export const dayNumber = (now: number) => Math.floor(now / (researchConfig.tiers.dayHours * 3_600_000))

export interface TierFill {
  filled: number
  total: number
  need: number
  visits: number
  visitsNeed: number
  spanDays: number
  spanNeed: number
}

// The extra page of a gilded/iridescent specimen: its filed samples of that tier plus tier sketches, out of `extraSlots`.
export function tierFill(rec: PlayerRecord | null | undefined, creature: CreatureId, rarity: Rarity): TierFill {
  const rule = ruleOf(rarity)
  const page: TierPage | undefined = rec?.research?.[creature]?.tiers?.[rarity]
  const known = rec?.identifiedSamples ?? []
  const samples = allItems.filter((i) => i.kind === 'sample' && i.creature === creature && rarityOf(i) === rarity && known.includes(i.id)).length
  const total = rule?.extraSlots ?? 0
  const filled = Math.min(total, samples + (page?.sketches ?? 0))
  const visits = page?.visits ?? []
  void visits
  // `visits`/`visitsNeed` are the filed samples of this tier against the trust rule (the names are older than the rule).
  // KJ, 25 Nov: "increase the sample requirements a lot": every filing counts, not just each kind once, so it is a real grind (trust 6 gilded, 12 iridescent).
  return { filled, total, need: Math.ceil(total * researchConfig.readsAt), visits: Math.max(page?.filed ?? 0, samples), visitsNeed: rule?.trust ?? 0, spanDays: 0, spanNeed: 0 }
}

const tierDone = (rec: PlayerRecord | null | undefined, creature: CreatureId, rarity: Rarity) => (rec?.creatures[creature]?.raritiesTamed ?? []).includes(rarity)

// Can this player make out a rare specimen of the creature? Its tier page must be `readsAt` full (the library's any-sample-of-the-tier
// veil, shared/rarity.ts, still applies first). A tier already befriended always reads.
export function readsTierPage(rec: PlayerRecord | null | undefined, creature: CreatureId, rarity: Rarity): boolean {
  if (rarity === 'normal' || tierDone(rec, creature, rarity)) return true
  const f = tierFill(rec, creature, rarity)
  return f.filled >= f.need
}

// May it be befriended? The page has been worked on over enough days.
export function befriendsTier(rec: PlayerRecord | null | undefined, creature: CreatureId, rarity: Rarity): boolean {
  if (rarity === 'normal' || tierDone(rec, creature, rarity)) return true
  const f = tierFill(rec, creature, rarity)
  return f.visits >= f.visitsNeed // enough of its samples of this tier filed (an action count, never a wait)
}

export function tierHint(rec: PlayerRecord | null | undefined, creature: CreatureId, rarity: Rarity): string {
  const name = defOf(creature)?.name ?? 'It'
  const f = tierFill(rec, creature, rarity)
  if (f.filled < f.need) return `Just a faint shine. Hand in ${rarityWord(rarity)} ${name} samples and photograph it (${f.filled}/${f.need}).`
  const f2 = tierFill(rec, creature, rarity)
  return `It does not trust you yet. Hand in ${f2.visitsNeed - f2.visits} more ${rarityWord(rarity)} ${name} samples (${f2.visits}/${f2.visitsNeed}).`
}

// What stands between this player and a rare befriend (KJ, 26 Nov: "surface that as a current goal"): first enough filed samples of that
// tier, then a page full enough (a photograph tops it up). Null once any unlocked creature asked for is open to befriending.
export type TierStep = { kind: 'file' | 'photo'; creature: CreatureId; name: string; have: number; need: number }
export function tierStep(rec: PlayerRecord | null | undefined, rarity: Rarity, creature: CreatureId | 'any'): TierStep | null {
  if (rarity === 'normal') return null
  const options = defs.filter((d) => (creature === 'any' || d.id === creature) && rec?.creatures[d.id]?.unlocked === true && allItems.some((i) => i.kind === 'sample' && i.creature === d.id && rarityOf(i) === rarity))
  if (options.length === 0 || options.some((d) => readsTierPage(rec, d.id, rarity) && befriendsTier(rec, d.id, rarity))) return null
  const best = options.map((d) => ({ d, f: tierFill(rec, d.id, rarity) })).sort((a, b) => b.f.visits - a.f.visits)[0] // the one furthest along
  const base = { creature: best.d.id, name: best.d.name }
  return best.f.visits < best.f.visitsNeed ? { ...base, kind: 'file', have: best.f.visits, need: best.f.visitsNeed } : { ...base, kind: 'photo', have: best.f.filled, need: best.f.need }
}

// After the samples and the photograph: the rare bait itself (KJ, 1 Dec). Lists the baits that would do, one per creature now open to a rare
// befriend, while none of them is carried; null once one is, or while an earlier step is still in the way.
export function tierBait(rec: PlayerRecord | null | undefined, rarity: Rarity, creature: CreatureId | 'any'): { creature: CreatureId; name: string; item: string }[] | null {
  if (rarity === 'normal' || tierStep(rec, rarity, creature)) return null
  const ready = defs
    .filter((d) => (creature === 'any' || d.id === creature) && rec?.creatures[d.id]?.unlocked === true && readsTierPage(rec, d.id, rarity) && befriendsTier(rec, d.id, rarity))
    .flatMap((d) => {
      const bait = allItems.find((i) => i.kind === 'bait' && i.creature === d.id && rarityOf(i) === rarity)
      return bait ? [{ creature: d.id, name: d.name, item: bait.id }] : []
    })
  return ready.length === 0 || ready.some((b) => (rec?.inventory.bait[b.item] ?? 0) > 0) ? null : ready
}

// Records a day's work on a tier page (filing, sketching or logging a specimen of the tier). Returns true when it was a new day.
export function noteTierVisit(rec: PlayerRecord, creature: CreatureId, rarity: Rarity, now: number): boolean {
  if (rarity === 'normal' || !ruleOf(rarity)) return false
  const page: ResearchPage = rec.research?.[creature] ?? { sketches: 0 }
  const tier: TierPage = page.tiers?.[rarity] ?? { sketches: 0, visits: [] }
  const day = dayNumber(now)
  if (tier.visits.includes(day)) return false
  rec.research = { ...(rec.research ?? {}), [creature]: { ...page, tiers: { ...(page.tiers ?? {}), [rarity]: { ...tier, visits: [...tier.visits, day] } } } }
  return true
}

// One more sample of this tier filed (the befriend gate counts every filing).
export function noteTierFiled(rec: PlayerRecord, creature: CreatureId, rarity: Rarity): void {
  if (rarity === 'normal') return
  const page: ResearchPage = rec.research?.[creature] ?? { sketches: 0 }
  const tier: TierPage = page.tiers?.[rarity] ?? { sketches: 0, visits: [] }
  rec.research = { ...(rec.research ?? {}), [creature]: { ...page, tiers: { ...(page.tiers ?? {}), [rarity]: { ...tier, filed: (tier.filed ?? 0) + 1 } } } }
}
export function addTierSketch(rec: PlayerRecord, creature: CreatureId, rarity: Rarity): void {
  const page: ResearchPage = rec.research?.[creature] ?? { sketches: 0 }
  const tier: TierPage = page.tiers?.[rarity] ?? { sketches: 0, visits: [] }
  rec.research = { ...(rec.research ?? {}), [creature]: { ...page, tiers: { ...(page.tiers ?? {}), [rarity]: { ...tier, sketches: tier.sketches + 1 } } } }
}
