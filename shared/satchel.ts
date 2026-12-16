// A full satchel has one taught answer (KJ, 30 Nov): sell the spare bait to Mrs Thistle. One of each kind is kept; with no doubles, the cheapest
// single goes so there is always room again. A satchel mostly of samples goes to the library instead.
import itemsJson from './data/items.json'
import { ItemDef, PlayerRecord } from './types'
import { carryLimitOf } from './upgrades'

const items = itemsJson as unknown as ItemDef[]
const itemOf = (id: string) => items.find((i) => i.id === id)
const total = (held: Record<string, number>) => Object.values(held).reduce((a, b) => a + b, 0)

export const carriedBy = (rec: PlayerRecord) => total(rec.inventory.bait) + total(rec.inventory.samples)
export const satchelFull = (rec: PlayerRecord | null) => !!rec && carriedBy(rec) >= carryLimitOf(rec)

export type Spare = { id: string; count: number; guineas: number }
export function spareBait(rec: PlayerRecord | null): Spare[] {
  if (!rec) return []
  const held = Object.entries(rec.inventory.bait).flatMap(([id, n]) => {
    const item = itemOf(id)
    return item && n > 0 && (item.sellPrice ?? 0) > 0 ? [{ item, n }] : []
  })
  const extras = held.filter((h) => h.n > 1).map((h) => ({ id: h.item.id, count: h.n - 1, guineas: (h.n - 1) * h.item.sellPrice! }))
  if (extras.length > 0 || !satchelFull(rec) || held.length < 2) return extras
  // All singles: plain forage goes before any creature's own food.
  const [least] = [...held].sort((a, b) => Number(!!a.item.creature) - Number(!!b.item.creature) || a.item.sellPrice! - b.item.sellPrice!)
  return [{ id: least.item.id, count: 1, guineas: least.item.sellPrice! }]
}

// Where a full satchel should go, or null while there is room.
export function fullAdvice(rec: PlayerRecord | null): 'bait' | 'samples' | null {
  if (!rec || !satchelFull(rec)) return null
  const samples = total(rec.inventory.samples)
  const spare = spareBait(rec).length > 0
  if (spare && (samples === 0 || total(rec.inventory.bait) >= samples)) return 'bait'
  return samples > 0 ? 'samples' : spare ? 'bait' : null
}
