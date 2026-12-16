// Module 4: the Marketplace Credits completion log, one CSV per ISO week in scene Storage (key credits-<week>.csv),
// downloaded from Creator Hub (Manage, the World's menu, View Storage) for the Foundation's manual weekly payout.
// Pure functions only (no SDK), so they are unit tested; src/server/server.ts does the Storage reads and writes.
// Rows stay in completion order. Rank counts only wallet holders (guests cannot be paid); the first `cap` are eligible.

export interface Completion {
  week: string // ISO week, e.g. 2026-W46
  at: number // completion time, epoch ms
  questId: string
  address: string
  name: string // display name, for reading the sheet; never used to pay
  guest: boolean
}

export const creditsKey = (week: string) => `credits-${week}.csv`

const HEADER = 'week,completedAtUtc,questId,address,name,isGuest,rank,eligible'
const clean = (s: string) => s.replace(/[,\r\n"]/g, ' ').trim() // keep every row to plain comma-separated fields

// A row's place this week: its rank among wallet holders (guests have none) and whether it is within the cap.
// The CSV and the player's in-game confirmation both use this, so they always agree.
export function placeOf(rows: Completion[], index: number, cap: number): { rank: number | null; eligible: boolean } {
  if (rows[index].guest) return { rank: null, eligible: false }
  const rank = rows.slice(0, index + 1).filter((r) => !r.guest).length
  return { rank, eligible: rank <= cap }
}

// Places still open this week: the cap minus wallet holders already logged (guests never take a place).
export const placesLeft = (rows: Completion[], cap: number) => Math.max(0, cap - rows.filter((r) => !r.guest).length)

export function toCsv(rows: Completion[], cap: number): string {
  const lines = rows.map((r, i) => {
    const { rank, eligible } = placeOf(rows, i, cap)
    return [r.week, new Date(r.at).toISOString(), r.questId, r.address, clean(r.name), r.guest, rank ?? '', eligible].join(',')
  })
  return [HEADER, ...lines].join('\n') + '\n'
}

export function fromCsv(csv: string): Completion[] {
  return csv
    .split('\n')
    .slice(1)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const [week, at, questId, address, name, guest] = l.split(',')
      return { week, at: Date.parse(at), questId, address, name, guest: guest === 'true' }
    })
}
