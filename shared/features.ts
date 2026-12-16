// Which systems are on, and when each opens for a scholar (shared/data/features.json). Pure: server and screen agree.
import featuresJson from './data/features.json'
import { ONBOARDING_LAST } from './goals'
import { PlayerRecord } from './types'

export type Moment = 'photo' | 'friend' | 'secondDay'
export type Opening = 'invite' | 'grandHunt' | 'commissions' | 'belongings' | 'calls'

export const features = featuresJson as unknown as {
  on: { health: boolean; vote: boolean; rumours: boolean; belongings: boolean }
  earlier: Partial<Record<Opening, Moment>>
  later: Partial<Record<Opening, Moment>>
}

const befriended = (rec: PlayerRecord) => (rec.loopsCompleted ?? 0) > 0 || Object.values(rec.creatures).some((c) => c.state === 'tamed')

export function reached(rec: PlayerRecord, moment: Moment): boolean {
  if (moment === 'secondDay') return rec.visitDays.length > 1
  if (moment === 'friend') return befriended(rec)
  const photographed = Object.values(rec.research ?? {}).some((p) => p.sketches > 0 || Object.values(p.tiers ?? {}).some((t) => (t?.sketches ?? 0) > 0))
  return photographed || befriended(rec) // a friend made without a photograph is further along, not behind
}

export function isOpen(rec: PlayerRecord | null | undefined, what: Opening): boolean {
  if (!rec || (what === 'belongings' && !features.on.belongings)) return false // the Dean's belongings are put away for now (KJ, 14 Dec)
  const early = features.earlier[what]
  if (early) return reached(rec, early) || (rec.goals?.done ?? []).includes(ONBOARDING_LAST)
  const late = features.later[what]
  return !late || !rec.funnel || reached(rec, late) // no funnel: a record from before the pivot keeps what it had
}
