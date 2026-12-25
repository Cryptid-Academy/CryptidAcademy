// The Mothman set (shared/data/drop.json): five wearables, each earned on its own by a Mothman milestone plus hours of active play.
// Pure: the server decides, the screen shows the same.
import dropJson from './data/drop.json'
import { pageFill } from './research'
import { residentsOf } from './sanctuary'
import { PlayerRecord } from './types'

export type PieceNeed = 'sightings' | 'photo' | 'resident' | 'gilded' | 'iridescent'
export interface Piece { id: string; name: string; urn: string; need: PieceNeed; count?: number; short: string; needText: string; tip?: string; hours: number; keyVar: string }
export const drop = dropJson as unknown as { creature: string; supply: number; rewardsUrl: string; pieces: Piece[] }
export const pieceById = (id: string) => drop.pieces.find((p) => p.id === id)

// Active play: each heartbeat that saw the player move or tap adds the time since the one before, up to this much.
export const ACTIVE_STEP_S = 30
export const hoursPlayed = (rec: PlayerRecord | null) => (rec?.activeS ?? 0) / 3600

// The best photograph of the set's creature, wherever it was taken (player report, 25 Dec): photoStars only counts ordinary wild ones, and a
// full page refuses more of those, so a scholar with 2 stars could never reach 3. Prints of rare ones and polaroids at home count too.
export function bestPhoto(rec: PlayerRecord | null): number {
  const page = rec?.research?.[drop.creature]
  const home = Object.entries(rec?.album ?? {}).filter(([key]) => key.startsWith(`${drop.creature}:`)).map(([, stars]) => stars)
  return Math.max(page?.photoStars ?? 0, ...(page?.prints ?? []).map((p) => p.stars), ...home)
}

export function milestoneMet(rec: PlayerRecord | null, p: Piece): boolean {
  if (!rec) return false
  const c = rec.creatures[drop.creature]
  switch (p.need) {
    case 'sightings':
      return (c?.sightings ?? 0) >= (p.count ?? 1)
    case 'photo':
      return bestPhoto(rec) >= (p.count ?? 1)
    case 'resident': {
      const f = pageFill(rec, drop.creature)
      return residentsOf(rec).some((r) => r.creature === drop.creature) && f.filled >= f.total
    }
    default:
      return (c?.raritiesTamed ?? []).includes(p.need)
  }
}

// How far along a piece's milestone is, short enough for one line on a phone: "7/15" (KJ, 14 Dec: show the full progress).
export function progressText(rec: PlayerRecord | null, p: Piece): string {
  const c = rec?.creatures[drop.creature]
  const of = (have: number, need: number) => `${Math.min(have, need)}/${need}`
  switch (p.need) {
    case 'sightings':
      return of(c?.sightings ?? 0, p.count ?? 1)
    case 'photo':
      return `${of(bestPhoto(rec), p.count ?? 1)} stars`
    case 'resident': {
      const f = rec ? pageFill(rec, drop.creature) : { filled: 0, total: 1 }
      const home = !!rec && residentsOf(rec).some((r) => r.creature === drop.creature)
      return `${home ? 'home' : 'not home'}, page ${f.filled}/${f.total}`
    }
    default:
      return milestoneMet(rec, p) ? 'done' : 'not yet'
  }
}

export type PieceState = 'claimed' | 'ready' | 'locked'
export function pieceState(rec: PlayerRecord | null, p: Piece): PieceState {
  if (rec?.wearables?.[p.id]) return 'claimed'
  return milestoneMet(rec, p) && hoursPlayed(rec) >= p.hours ? 'ready' : 'locked'
}

// The milestone as a bar (KJ, 15 Dec playtest: "clearly explain the wearable earnings"): 0..1 plus a short label, for the present card.
export function taskBar(rec: PlayerRecord | null, p: Piece): { fraction: number; label: string } {
  const c = rec?.creatures[drop.creature]
  const part = (have: number, need: number) => ({ fraction: Math.max(0, Math.min(1, have / need)), label: `${Math.min(have, need)} / ${need}` })
  switch (p.need) {
    case 'sightings':
      return part(c?.sightings ?? 0, p.count ?? 1)
    case 'photo': // stars of one photograph, not a count of photographs (player question, 25 Dec: "is that 3 pictures on 3 days?")
      return { ...part(bestPhoto(rec), p.count ?? 1), label: `Best photo: ${Math.min(bestPhoto(rec), p.count ?? 1)} of ${p.count ?? 1} stars` }
    case 'resident': {
      const f = rec ? pageFill(rec, drop.creature) : { filled: 0, total: 1 }
      const home = !!rec && residentsOf(rec).some((r) => r.creature === drop.creature)
      return { fraction: ((home ? 1 : 0) + Math.min(1, f.filled / Math.max(1, f.total))) / 2, label: `${home ? 'At home' : 'Not home'}, page ${f.filled} / ${f.total}` }
    }
    default: {
      const done = milestoneMet(rec, p)
      return { fraction: done ? 1 : 0, label: done ? 'Done' : 'Not yet' }
    }
  }
}

// What a refused claim says, from the Rewards service's `code` (its replies are {ok:false, error, code}; seen 10 Dec: 400
// "campaign_disabled"). Only that code is confirmed; the others are matched on words, and anything else says try again, never "none left".
export function refusalText(code: string | undefined, name: string): string {
  const c = (code ?? '').toLowerCase()
  if (/disabled|inactive|not_started|not_active|ended|expired/.test(c)) return `Not open yet: ${name}. Try again soon.`
  if (/already|limit|assigned/.test(c)) return `Already sent to this wallet: ${name}.`
  if (/stock|supply|sold|empty|no_items|exhausted/.test(c)) return `None left just now: ${name}. More come each week.`
  return `The tailor could not send it just now: ${name}. Try again soon.`
}
