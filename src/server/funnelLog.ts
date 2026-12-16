// The step-tracking sheet: one CSV per arrival day in scene Storage (key funnel-<YYYY-MM-DD>.csv), one row per new
// scholar, each step in seconds since they arrived (blank = not reached). Download it like the credits log: Creator Hub,
// Manage, the World's menu, View Storage. Pure functions only; src/server/server.ts does the reads and writes.
import { FUNNEL_STEPS, FunnelStep } from '../../shared/funnel'

export interface FunnelRow {
  address: string
  arrivedAt: number // epoch ms
  guest: boolean
  admin: boolean // leave these out when reading the numbers
  steps: Partial<Record<FunnelStep, number>>
}

export const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)
export const funnelKey = (day: string) => `funnel-${day}.csv`

const HEADER = ['address', 'arrivedAtUtc', 'isGuest', 'isAdmin', ...FUNNEL_STEPS]

export function funnelToCsv(rows: FunnelRow[]): string {
  const lines = rows.map((r) => [r.address, new Date(r.arrivedAt).toISOString(), r.guest, r.admin, ...FUNNEL_STEPS.map((s) => r.steps[s] ?? '')].join(','))
  return [HEADER.join(','), ...lines].join('\n') + '\n'
}

// Reads by column name, so a sheet written before a step was added still loads.
export function funnelFromCsv(csv: string): FunnelRow[] {
  const [head = '', ...lines] = csv.split('\n')
  const columns = head.split(',')
  return lines
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const cells = l.split(',')
      const cell = (name: string) => cells[columns.indexOf(name)] ?? ''
      const steps: FunnelRow['steps'] = {}
      for (const s of FUNNEL_STEPS) if (cell(s) !== '') steps[s] = Number(cell(s))
      return { address: cell('address'), arrivedAt: Date.parse(cell('arrivedAtUtc')), guest: cell('isGuest') === 'true', admin: cell('isAdmin') === 'true', steps }
    })
}

// One row per scholar and arrival (an admin "New player" starts a new one). A later write replaces the earlier row.
export function upsert(rows: FunnelRow[], row: FunnelRow): void {
  const i = rows.findIndex((r) => r.address === row.address && r.arrivedAt === row.arrivedAt)
  if (i < 0) rows.push(row)
  else rows[i] = row
}
