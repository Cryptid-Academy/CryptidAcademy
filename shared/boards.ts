// The Town Board (KJ, 25 Nov, from Claim Bite's board): one category at a time on the wall, each its own ranking of the same scholars.
// Everything is worked out from the record (scholarStats), so nothing new is tracked. More boards are one entry each.
import { Leader, PlayerRecord } from './types'

export interface BoardDef {
  id: string
  title: string
  sub: string
  stat: (l: Leader) => number
  say: (l: Leader) => string // the right-hand figure
}

export const BOARDS: BoardDef[] = [
  { id: 'rank', title: 'Scholar rank', sub: 'Rank points', stat: (l) => l.points, say: (l) => String(l.points) }, // no rank name (KJ, 14 Dec: it wrapped on the cloth)
  { id: 'friends', title: 'Friends made', sub: 'Kinds befriended', stat: (l) => l.friends ?? 0, say: (l) => String(l.friends ?? 0) },
  { id: 'samples', title: 'Sample collector', sub: 'Kinds handed in at the library', stat: (l) => l.samples ?? 0, say: (l) => String(l.samples ?? 0) }
]

export interface ScholarStats {
  friends: number
  samples: number
  notes: number
}
export function scholarStats(rec: PlayerRecord): ScholarStats {
  const cs = Object.values(rec.creatures)
  return {
    friends: cs.filter((c) => c.state === 'tamed' || c.state === 'befriended').length,
    samples: rec.identifiedSamples?.length ?? 0,
    notes: cs.reduce((n, c) => n + c.sightings, 0)
  }
}

// The top `n` of a board (best first, ties broken by rank points), leaving out scholars with nothing on it.
export function boardRows(leaders: Leader[], board: BoardDef, n: number): Leader[] {
  return leaders
    .filter((l) => board.stat(l) > 0)
    .sort((a, b) => board.stat(b) - board.stat(a) || b.points - a.points)
    .slice(0, n)
}
