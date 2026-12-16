// Pickups the screen has counted that the server has not yet answered. A player record from the server that was sent in between (for an
// earlier tap, an offer, a goal) does not hold them yet; laid over it as it was, the satchel looked to have room again and let the player
// pick up more than it holds, only for the server to put the extra back (KJ, 30 Nov). So they are counted on top until answered.
import { PlayerRecord } from './types'

export const PENDING_MS = 8000 // an answer that never comes (dropped message) stops counting; longer than the server's own range retries

type Pending = { kind: 'samples' | 'bait'; item: string; at: number }
const waiting = new Map<string, Pending>() // by pickup id

export const notePending = (pickupId: string, kind: Pending['kind'], item: string, now: number) => void waiting.set(pickupId, { kind, item, at: now })
export const settlePending = (pickupId: string) => void waiting.delete(pickupId)

// The server's record with the unanswered pickups added.
export function withPending(rec: PlayerRecord, now: number): PlayerRecord {
  for (const [id, p] of waiting) {
    if (now - p.at > PENDING_MS) waiting.delete(id)
    else rec.inventory[p.kind][p.item] = (rec.inventory[p.kind][p.item] ?? 0) + 1
  }
  return rec
}
