// Module 4: the weekly quest board, shared by server and client so both always show the same two quests.
// Weeks are ISO weeks in UTC (reset Monday 00:00 UTC). The board is a paid (anchor) quest plus one other, by turns
// a rotating quest and a group quest. Each slot goes through its rows of quests.json in order, one a turn, for ever, so
// no deploy is needed for a new week. Add rows at the end of a slot, and never change what the running week shows: the
// paid log would list a player once for the old quest and once for the new. A quest whose `requires` creature the player
// has not unlocked is skipped for them (locks hide creatures, never break quests).
import questsJson from './data/quests.json'
import { GameEvent, PlayerRecord, QuestDef, QuestSlot } from './types'

const quests = questsJson as unknown as QuestDef[]
const DAY_MS = 86_400_000

export function isoWeekKey(ms: number): string {
  const d = new Date(ms)
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)) // the Thursday of this week decides its year
  const week = Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / DAY_MS + 1) / 7)
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

// Whole weeks since the rotation began (2026-W52 = 0). Counted, not read off the week's number: 2026 has a week 53.
const ROTATION_START = Date.UTC(2026, 11, 21)
export function weeksIn(weekKey: string): number {
  const [year, week] = weekKey.split('-W').map(Number)
  const jan4 = new Date(Date.UTC(year, 0, 4)) // always in week 1
  const monday = jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * DAY_MS + (week - 1) * 7 * DAY_MS
  return Math.round((monday - ROTATION_START) / (7 * DAY_MS))
}

// Deterministic shuffle seeded by a string (FNV-1a hash into a small PRNG).
export function seededOrder<T>(list: T[], seed: string): T[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export const offeredTo = (rec: PlayerRecord | null) => (q: QuestDef) =>
  q.requires === null || rec?.creatures[q.requires.creature]?.unlocked === true

// This week's board for a player: the paid quest first, then the week's other quest.
export function boardFor(weekKey: string, rec: PlayerRecord | null): QuestDef[] {
  const offered = offeredTo(rec)
  const weekly = quests.filter((q) => q.period === 'weekly')
  const n = weeksIn(weekKey)
  const turn = (slot: QuestSlot, k: number) => {
    const list = weekly.filter((q) => q.slot === slot)
    const at = ((k % list.length) + list.length) % list.length
    return [...list.slice(at), ...list.slice(0, at)].find(offered)
  }
  const primary: QuestSlot = n % 2 === 0 ? 'rotating' : 'group'
  const fallback: QuestSlot = primary === 'rotating' ? 'group' : 'rotating'
  const anchor = turn('anchor', n)
  const other = turn(primary, Math.floor(n / 2)) ?? turn(fallback, Math.floor(n / 2))
  return [anchor, other].filter((q): q is QuestDef => q !== undefined)
}

// Does this game event count toward this quest? Paid quests count only live play, never trap or idle rewards.
export function counts(q: QuestDef, e: GameEvent, withOthers: boolean): boolean {
  if (e.verb !== q.verb) return false
  if (q.creature !== 'any' && q.creature !== e.creature) return false
  if (q.minWeightKg !== null && (e.weightKg === null || e.weightKg < q.minWeightKg)) return false
  if (q.group && !withOthers) return false
  if (q.paid && (e.source ?? 'play') !== 'play') return false
  return true
}

export const questById = (id: string) => quests.find((q) => q.id === id)
