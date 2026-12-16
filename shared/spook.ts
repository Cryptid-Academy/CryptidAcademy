// The forest-edge night spook (V1 phase 6a, shared/data/spook.json). Pure helpers; the server runs the event.
import spookJson from './data/spook.json'
import { wildsConfig } from './wilds'
import { PlayerRecord } from './types'

export const spookConfig = spookJson as unknown as {
  enabled: boolean
  edgeM: number
  chance: number
  cooldownMinutes: number
  pickupSeconds: number
  dropM: number
  lines: string[]
}

// Metres from a point to the nearest wild (0 inside one).
export function metresToForest(x: number, z: number): number {
  let best = Infinity
  for (const w of wildsConfig.wilds) {
    const [x0, z0, x1, z1] = w.rect
    const dx = Math.max(x0 - x, 0, x - x1)
    const dz = Math.max(z0 - z, 0, z - z1)
    best = Math.min(best, Math.hypot(dx, dz))
  }
  return best
}
export const nearForest = (x: number, z: number) => metresToForest(x, z) <= spookConfig.edgeM

// One carried item chosen to drop, weighted by count (samples and bait), or null when the satchel is empty.
export function pickSpookItem(rec: PlayerRecord, rand: () => number): { id: string; kind: 'sample' | 'bait' } | null {
  const all: { id: string; kind: 'sample' | 'bait'; n: number }[] = [
    ...Object.entries(rec.inventory.samples).map(([id, n]) => ({ id, kind: 'sample' as const, n })),
    ...Object.entries(rec.inventory.bait).map(([id, n]) => ({ id, kind: 'bait' as const, n }))
  ].filter((e) => e.n > 0)
  const total = all.reduce((s, e) => s + e.n, 0)
  if (total === 0) return null
  let r = rand() * total
  for (const e of all) {
    r -= e.n
    if (r < 0) return e
  }
  return all[all.length - 1]
}
