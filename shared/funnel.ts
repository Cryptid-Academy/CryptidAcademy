// Step tracking (photo-first pivot, phase 1): how far each new scholar gets, and how soon. A step is noted once, as
// seconds since the first visit, on the player's record. Only records made since tracking began carry `funnel`, so
// older players are never mixed into a new player's numbers. Pure: the server stores and logs (src/server/funnelLog.ts).
import { GameEvent, PlayerRecord, QuestVerb } from './types'

// In the order of today's first session. `returned` = a second UTC day.
export const FUNNEL_STEPS = ['arrived', 'intro_done', 'outdoors', 'creature_seen', 'sample', 'filed', 'photo', 'logged', 'bait', 'friend', 'invite_tapped', 'returned'] as const
export type FunnelStep = (typeof FUNNEL_STEPS)[number]

// The steps only the player's screen knows about; the server takes no others from a client.
export const CLIENT_STEPS: readonly FunnelStep[] = ['outdoors', 'creature_seen', 'invite_tapped']
export const isClientStep = (s: string): s is FunnelStep => (CLIENT_STEPS as readonly string[]).includes(s)

const BY_VERB: Partial<Record<QuestVerb, FunnelStep>> = { sample: 'sample', identify: 'filed', sketch: 'photo', sight: 'logged', bait: 'bait', tame: 'friend' }
export const stepsOf = (events: GameEvent[]): FunnelStep[] => events.map((e) => BY_VERB[e.verb]).filter((s): s is FunnelStep => !!s)

// Notes the steps this record has not reached yet and returns them.
export function markSteps(rec: PlayerRecord, steps: readonly FunnelStep[], now: number): FunnelStep[] {
  const funnel = rec.funnel
  if (!funnel) return []
  return steps.filter((s) => {
    if (funnel[s] !== undefined) return false
    funnel[s] = Math.max(0, Math.round((now - rec.firstVisit) / 1000))
    return true
  })
}
