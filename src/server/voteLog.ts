// The vote sheet: one CSV in scene Storage (key votes.csv), only ever added to, one row when a scholar is asked and one when they
// answer, so nothing is lost to a new round or an admin reset. Download it like the credits log: Creator Hub, Manage, the World's
// menu, View Storage. Pure functions only; src/server/server.ts does the reads and writes.
export const VOTES_KEY = 'votes.csv'

export interface VoteRow {
  at: number // epoch ms
  round: number
  address: string
  event: 'asked' | 'yes' | 'perhaps' | 'no'
  creature: string // chosen candidate; '' for asked and no
  visitDays: number // how keen a scholar this is
  goalsDone: number
  guest: boolean
  admin: boolean // leave these out when reading the numbers
  name: string // display name at the time; '' if unknown
}

const FIRST_HEADER = 'atUtc,round,address,event,creature,visitDays,goalsDone,isGuest,isAdmin'
const HEADER = `${FIRST_HEADER},name` // columns are only ever added at the end
// A name goes into one cell: no separators or quotes, and nothing a spreadsheet would read as a formula.
const cell = (name: string) => name.replace(/[,"\r\n]+/g, ' ').replace(/^[=+\-@\s]+/, '').trim()
const line = (r: VoteRow) => [new Date(r.at).toISOString(), r.round, r.address, r.event, r.creature, r.visitDays, r.goalsDone, r.guest, r.admin, cell(r.name)].join(',')

// The stored sheet with these rows added. Earlier rows are kept exactly as they are; only an older heading line gains the new column.
export function appendVotes(stored: string | null | undefined, rows: VoteRow[]): string {
  const kept = stored?.trimEnd() || HEADER
  const before = kept === FIRST_HEADER || kept.startsWith(`${FIRST_HEADER}\n`) ? HEADER + kept.slice(FIRST_HEADER.length) : kept
  return [before, ...rows.map(line)].join('\n') + '\n'
}
