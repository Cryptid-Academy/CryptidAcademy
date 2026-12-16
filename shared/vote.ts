// The community vote (shared/data/vote.json). Pure rules, used by the server and the phone (client/calls.ts).
import { albumCreatures } from './album'
import { features } from './features'
import voteJson from './data/vote.json'
import { ONBOARDING_LAST } from './goals'
import { CreatureId, PlayerRecord, Rarity, VoteVoice, VoteWant } from './types'

export const voteConfig = voteJson as unknown as { round: number; candidates: string[]; who: string; hidden: string; question: string; answers: Record<VoteWant, string>; details: Record<VoteWant, string>; which: string; thanks: string }

// The rare kinds of each creature, found or still to be found: shown above the question. Empty once every one is befriended.
export function rareKinds(rec: PlayerRecord | null): { creature: CreatureId; name: string; rarity: Rarity; found: boolean }[] {
  const kinds = (['gilded', 'iridescent'] as const).flatMap((rarity) =>
    albumCreatures.map((c) => ({ creature: c.id, name: c.name, rarity, found: (rec?.creatures[c.id]?.raritiesTamed ?? []).includes(rarity) }))
  )
  return kinds.some((k) => !k.found) ? kinds : []
}

// Is there a question waiting for this scholar? Past onboarding, every creature befriended, not yet answered this round.
export function voteDue(rec: PlayerRecord | null): boolean {
  return (
    !!rec && features.on.vote && rec.vote?.round !== voteConfig.round && (rec.goals?.done ?? []).includes(ONBOARDING_LAST) &&
    albumCreatures.every((c) => ['befriended', 'tamed'].includes(rec.creatures[c.id]?.state ?? ''))
  )
}

// May this answer be given now? "No" names no creature; the others name a candidate.
export function voteAllows(rec: PlayerRecord, want: string, creature: string): want is VoteWant {
  if (!voteDue(rec)) return false
  if (want === 'no') return creature === ''
  return (want === 'yes' || want === 'perhaps') && voteConfig.candidates.includes(creature)
}

// The mark that the question was put to them on a day: it rings once a day until answered, and the first one counts as "asked".
export const askedPrefix = () => `scene:vote_r${voteConfig.round}_`
export const wasAsked = (rec: PlayerRecord | null) => Object.keys(rec?.stamps ?? {}).some((k) => k.startsWith(askedPrefix()))

// Who answered what, for admins. One line per scholar (a later answer replaces theirs), the newest VOICES_KEPT.
export const VOICES_KEPT = 300
export const addVoice = (voices: VoteVoice[], voice: VoteVoice): VoteVoice[] => [...voices.filter((v) => v.address !== voice.address), voice].slice(-VOICES_KEPT)

// What the admin panel is sent: the newest answers only, so the message stays small.
export const REPORT_MOST = 100
export interface VoteReport {
  counts: string
  voices: { name: string; want: VoteWant; creature: string; admin: boolean }[] // newest first
  earlier: number // answers left out of `voices` (they are all on the vote sheet)
}
export function voteReport(counts: string, voices: VoteVoice[]): VoteReport {
  const newest = [...voices].reverse()
  return {
    counts,
    voices: newest.slice(0, REPORT_MOST).map((v) => ({ name: v.name, want: v.want, creature: v.creature, admin: v.admin })),
    earlier: Math.max(0, newest.length - REPORT_MOST)
  }
}
