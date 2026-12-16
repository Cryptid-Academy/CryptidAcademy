// Scholar ranks (KJ, 12 Nov): a title from points worked out from the player's record, so nothing new is saved and old
// records rank at once. Shared by the server (it tells everyone each present player's title) and the client.
import ranksJson from './data/ranks.json'
import { PlayerRecord, RankConfig } from './types'

const cfg = ranksJson as unknown as RankConfig

export function scholarPoints(rec: PlayerRecord | null): number {
  if (!rec) return 0
  const p = cfg.points
  const creatures = Object.values(rec.creatures)
  const sightings = creatures.reduce((n, c) => n + c.sightings, 0)
  const befriended = creatures.filter((c) => c.state === 'tamed' || c.state === 'befriended').length
  // Not the cutscene stamps (scene:<goal>): those held a timestamp, which made every scholar a Dean of Cryptids at once (KJ, 18 Nov).
  const keepsakes = Object.entries(rec.stamps ?? {}).reduce((n, [k, v]) => (k.startsWith('scene:') ? n : n + v), 0)
  return sightings * p.sighting + (rec.identifiedSamples?.length ?? 0) * p.sampleKind + befriended * p.befriendedSpecies + keepsakes * p.keepsake + (rec.goals?.done.length ?? 0) * p.goal + (rec.careDays ?? 0) * (p.care ?? 0)
}

// The index into ranks.json of the player's rank.
export function rankIndex(rec: PlayerRecord | null): number {
  const pts = scholarPoints(rec)
  let i = 0
  cfg.ranks.forEach((r, k) => {
    if (pts >= r.from) i = k
  })
  return i
}
export const rankTitle = (rec: PlayerRecord | null) => cfg.ranks[rankIndex(rec)]?.title ?? ''
// Points still needed for the next rank, or null at the top.
export function toNextRank(rec: PlayerRecord | null): number | null {
  const next = cfg.ranks[rankIndex(rec) + 1]
  return next ? next.from - scholarPoints(rec) : null
}

// How far into the current rank, 0..1 (1 at the top rank), for the journal's rank line.
export function rankProgress(rec: PlayerRecord | null): number {
  const i = rankIndex(rec)
  const here = cfg.ranks[i]
  const next = cfg.ranks[i + 1]
  if (!here || !next) return 1
  return Math.min(1, Math.max(0, (scholarPoints(rec) - here.from) / (next.from - here.from)))
}
export const nextRankTitle = (rec: PlayerRecord | null) => cfg.ranks[rankIndex(rec) + 1]?.title ?? null
// "How to rise", in the order the points are worth.
// One line each, points first (KJ, 11 Dec: "would love it bullet-pointed"). Starts on a new line.
export const howToRise = () =>
  [
    [cfg.points.sighting, 'each sighting'],
    [cfg.points.sampleKind, 'a new kind of sample'],
    [cfg.points.befriendedSpecies, 'a species befriended'],
    [cfg.points.keepsake, 'a keepsake'],
    [cfg.points.goal, 'a goal done'],
    [cfg.points.care ?? 0, 'feeding a resident (once a day)']
  ]
    .map(([n, what]) => `\n•  +${n}  ${what}`)
    .join('')
