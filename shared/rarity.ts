// Rarity tiers, shared by server and client. Tiers are data: each tier of bait and sample is its own row in
// items.json with a `rarity` field, so adding a tier or a creature means adding rows, not code.
import { CreatureId, ItemDef, Rarity } from './types'

// The word players read for a tier. The saved value stays 'gilded' (KJ, 30 Nov: a hard word).
export const rarityWord = (rarity: string) => (rarity === 'gilded' ? 'golden' : rarity)

export const rarityOf = (item: ItemDef | undefined): Rarity => item?.rarity ?? 'normal'

// The bait a specimen of this creature and tier takes. Bait must match the specimen's tier exactly.
export function baitFor(items: ItemDef[], creature: CreatureId, rarity: Rarity): ItemDef | undefined {
  return items.find((i) => i.kind === 'bait' && i.creature === creature && rarityOf(i) === rarity)
}

export function rollRarity(weights: Record<Rarity, number>, rand: () => number): Rarity {
  const tiers = Object.keys(weights) as Rarity[]
  const total = tiers.reduce((s, t) => s + weights[t], 0)
  let r = rand() * total
  for (const t of tiers) {
    r -= weights[t]
    if (r <= 0) return t
  }
  return 'normal'
}

// A rare specimen reads as a shimmer you cannot make out until you have identified a sample of its tier in the library
// (any creature's sample of that tier). Then every catalogued specimen of that tier reads clearly and can be sighted
// and befriended. Normal specimens always read.
export function readsTier(items: ItemDef[], identified: string[] | undefined, rarity: Rarity): boolean {
  if (rarity === 'normal') return true
  return (identified ?? []).some((id) => {
    const item = items.find((i) => i.id === id)
    return item?.kind === 'sample' && rarityOf(item) === rarity
  })
}

export const veiledHint = (rarity: Rarity) => `You cannot see it clearly yet. Find a ${rarityWord(rarity)} sample and hand it in at the library.`
