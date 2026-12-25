// The Sanctuary (KJ, 13 Nov: the end goal). Pure rules shared by the server (which decides) and the client. A refuge,
// not an income (KJ, 30 Nov): residents earn nothing; what brings a player back is that they change their looks.
import sanctuaryJson from './data/sanctuary.json'
import { upgrades } from './upgrades'
import { reactionTo } from './taste'
import { rarityOf } from './rarity'
import { site } from './layout'
import creaturesJson from './data/creatures.json'
import { CreatureDef, ItemDef, MutationDef, PlayerRecord, Resident, SanctuaryConfig, Spawn } from './types'

export const sanctuary = sanctuaryJson as unknown as SanctuaryConfig

export const residentsOf = (rec: PlayerRecord | null) => rec?.residents ?? []
// A Sanctuary is built at the counter (an upgrade, KJ 13 Nov: later in the progression). Players who kept residents
// before it became an upgrade keep theirs.
export const hasSanctuary = (rec: PlayerRecord | null) =>
  !!rec && (residentsOf(rec).length > 0 || upgrades.some((u) => u.kind === 'sanctuary' && rec.upgrades?.includes(u.id)))
// The larder (KJ, 24 Nov: store bait in the Sanctuary): a few more places each upgrade; bait only, never samples.
export const larderCapacity = (rec: PlayerRecord | null) => upgrades.filter((u) => u.kind === 'larder' && rec?.upgrades?.includes(u.id)).reduce((n, u) => n + (u.slots ?? 0), 0)
export const larderCount = (rec: PlayerRecord | null) => Object.values(rec?.larder ?? {}).reduce((a, b) => a + b, 0)
export const capacityOf = (rec: PlayerRecord | null) =>
  sanctuary.capacity + upgrades.filter((u) => u.kind === 'pen' && rec?.upgrades?.includes(u.id)).reduce((n, u) => n + (u.slots ?? 0), 0)

export const mutationById = (id: string | undefined): MutationDef | undefined => sanctuary.mutations.find((m) => m.id === id)
// What a full Sanctuary says to a new friend. A scholar can hold more than there is room for (the limit was 12 before 27 Nov, and
// nobody's creatures are taken away), so it says how many must go: "full: 7 of 6" after letting one go read as a bug (KJ, 1 Dec).
export function fullLine(have: number, cap: number): string {
  if (have <= cap) return `Your Sanctuary is full: ${have} of ${cap}. What shall we do with your new friend?`
  return `You have ${have} creatures but room for only ${cap}. Let ${have - cap + 1} go to make room for your new friend.`
}
// Let a resident go from the list (a full Sanctuary asks for room).
export function removeResident(rec: PlayerRecord, id: string): Resident | null {
  const r = residentsOf(rec).find((x) => x.id === id)
  if (!r) return null
  rec.residents = residentsOf(rec).filter((x) => x.id !== id)
  return r
}

// A befriended creature moves in, if there is room. Returns the resident, or null when the Sanctuary is full.
export function addResident(rec: PlayerRecord, s: Spawn, now: number): Resident | null {
  if (residentsOf(rec).length >= capacityOf(rec)) return null
  const r: Resident = { id: `${s.id}@${s.tamedAt ?? now}`, spawnId: s.id, creature: s.creature, rarity: s.rarity, weightKg: s.weightKg, keptAt: now }
  if (s.mutation) r.mutation = s.mutation // found in a fog bank already mutated: it keeps the look (13 Nov)
  rec.residents = [...residentsOf(rec), r]
  return r
}

// A Farewell releases the creature it was: the resident it became on this befriend, or the resident out for a walk.
export function releaseResident(rec: PlayerRecord, s: Spawn): boolean {
  const id = s.fromResident ?? `${s.id}@${s.tamedAt ?? 0}`
  if (!residentsOf(rec).some((r) => r.id === id)) return false
  rec.residents = residentsOf(rec).filter((r) => r.id !== id)
  return true
}

// ---------- Mutations (phase 2) ----------
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

// Each new UTC day, every resident without a mutation may gain one (days missed while away roll too, up to
// catchUpDays). Earnings are banked first, so the new rate starts now. Returns each change.
// Feeding a resident (KJ, 24 Nov: "something to do with the bait I don't use"): any bait counts, so decoys and surplus have a home.
// Its favourite counts double, a food it likes once, a food it is indifferent to half, a food it dislikes nothing (it refuses);
// rarer bait counts more. Points raise the next daily mutation roll (below) and are spent by it.
export function feedPoints(creature: string, item: ItemDef): number {
  const base = { favourite: 2, warm: 1, cold: 0.5, wrong: 0 }[reactionTo(creature, item)]
  return base * { normal: 1, gilded: 2, iridescent: 3 }[rarityOf(item)]
}
// Will anyone at home eat this?
export const someoneEats = (rec: PlayerRecord | null, item: ItemDef | undefined): boolean => item?.kind === 'bait' && (rec?.residents ?? []).some((r) => feedPoints(r.creature, item) > 0)
export const feedBonus = (r: Resident) => Math.min(sanctuary.feed?.maxBonus ?? 0, (r.fed ?? 0) * (sanctuary.feed?.perPoint ?? 0))

export function mutateResidents(rec: PlayerRecord, now: number, rand: () => number): { mutation: string; creature: string }[] {
  const today = day(now)
  const notices: { mutation: string; creature: string }[] = []
  const rolled: Resident[] = []
  for (const r of residentsOf(rec)) {
    const last = r.rolledDay ?? day(r.keptAt)
    if (last >= today) continue
    const days = Math.min(sanctuary.catchUpDays, Math.max(1, Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000)))
    r.rolledDay = today
    const bonus = feedBonus(r)
    r.fed = 0 // fed or not, today's roll spends it
    if (r.mutation) continue
    let gained: MutationDef | undefined
    for (let i = 0; i < days && !gained; i++) if (rand() < sanctuary.dailyChance + (i === 0 ? bonus : 0)) gained = pickMutation(rand)
    if (!gained) {
      rolled.push(r)
      continue
    }
    r.mutation = gained.id
    notices.push({ mutation: gained.name, creature: r.creature })
  }
  // The first return is promised a change (KJ, 30 Nov: at 30% a day, a scholar with one friend usually came back to nothing).
  if (!rec.firstLook && notices.length === 0 && rolled.length > 0 && !residentsOf(rec).some((r) => r.mutation)) {
    const gained = pickMutation(rand)
    rolled[0].mutation = gained.id
    notices.push({ mutation: gained.name, creature: rolled[0].creature })
  }
  if (residentsOf(rec).some((r) => r.mutation)) rec.firstLook = true
  return notices
}

function pickMutation(rand: () => number): MutationDef {
  const total = sanctuary.mutations.reduce((n, m) => n + m.weight, 0)
  let x = rand() * total
  for (const m of sanctuary.mutations) {
    x -= m.weight
    if (x <= 0) return m
  }
  return sanctuary.mutations[0]
}

// Every mutation this player's residents have shown (for "2 of 7 mutations").
export const mutationsSeen = (rec: PlayerRecord | null) => new Set(residentsOf(rec).map((r) => r.mutation).filter((m): m is string => !!m)).size

// ---------- Pens (phase 3): one per player present, in layout.sanctuaries ----------
export const pens = site.sanctuaries ?? []
export const penAt = (i: number | undefined) => (i === undefined ? undefined : pens[i])
// Where resident k of `count` stands in pen i: a loose grid, nudged so it does not look planted. Up to the first capacity it is 3 x 2; a
// Sanctuary with wings has a finer one, with its last corner (+x, +z) left free for the pantry crate.
export function standAt(i: number, k: number, count: number): { x: number; z: number } {
  const pen = pens[i]
  const small = count <= sanctuary.capacity
  const cols = small ? 3 : Math.ceil(Math.sqrt(count + 1))
  const rows = small ? Math.ceil(sanctuary.capacity / cols) : Math.ceil((count + 1) / cols)
  const jitter = (n: number) => ((Math.sin(n * 12.9898) * 43758.5453) % 1) * 0.6
  return {
    x: pen.x - pen.w / 2 + (((k % cols) + 0.5) / cols) * pen.w + jitter(k + i * 7 + 1),
    z: pen.z - pen.d / 2 + ((Math.floor(k / cols) + 0.5) / rows) * pen.d + jitter(k + i * 7 + 5)
  }
}
export const PEN_REACH_M = 4 // feeding and the larder work within this far of your own pen's fence
export const insidePen = (i: number | undefined, p: { x: number; z: number }, margin = 0) => {
  const pen = penAt(i)
  return !!pen && Math.abs(p.x - pen.x) <= pen.w / 2 + margin && Math.abs(p.z - pen.z) <= pen.d / 2 + margin
}
// A free pen in front of the Academy (any of them, so that scholars who come at different times rarely remember the same one), else one
// behind it; undefined when every pen is taken.
export function freePen(taken: Iterable<number>, rand: () => number = Math.random): number | undefined {
  const used = new Set(taken)
  const free = pens.map((_, i) => i).filter((i) => !used.has(i))
  const front = free.filter((i) => !site.building || pens[i].z < site.building[1])
  const from = front.length > 0 ? front : free
  return from[Math.floor(rand() * from.length)]
}
// The pen for a scholar who is here (a player, 25 Dec: the lowest free one was handed out afresh each visit, so a returning scholar found an
// empty pen where their friends had been). Theirs again if it is free, else another, which they then keep. `moved`: they have friends at home and
// this is not the pen they knew (or it was never written down), so they must be told.
export function choosePen(rec: PlayerRecord, taken: Iterable<number>, rand: () => number = Math.random): { pen: number; moved: boolean } | null {
  const used = new Set(taken)
  const pen = rec.pen !== undefined && pens[rec.pen] && !used.has(rec.pen) ? rec.pen : freePen(used, rand)
  return pen === undefined ? null : { pen, moved: pen !== rec.pen && residentsOf(rec).length > 0 }
}

// ---------- Care (KJ, 10 Dec: "feed and grow / care for my creatures in the sanctuary") ----------
// Feeding grows a resident: each feed point adds care.growPerPoint of its creature's weight range, up to its heaviest ordinary
// weight (one already heavier, a Grand Hunt beast, never shrinks). Its stage is where its weight sits in that range, so residents
// from before keep their size and their stage. Feeding goes through the offer ring; a perfect meal grows it half as much again.
// Groom and play were cut (KJ, 10 Dec: "we polish or we cut"). Nothing ever shrinks, sickens or goes hungry.

const careCfg = () => sanctuary.care ?? { growPerPoint: 0.02, firstMealFed: 4, stages: [{ name: 'Grown', from: 0 }] }
const defOf = (creature: string) => (creaturesJson as unknown as CreatureDef[]).find((c) => c.id === creature)
const span = (d: CreatureDef) => Math.max(1, d.weightKg.max - d.weightKg.min)
// Where a weight sits in the creature's ordinary range, 0..1.
export function growth(creature: string, kg: number): number {
  const d = defOf(creature)
  return d ? Math.min(1, Math.max(0, (kg - d.weightKg.min) / span(d))) : 1
}
export function stageOf(creature: string, kg: number): { index: number; name: string; next: { name: string; from: number } | null } {
  const st = careCfg().stages
  const g = growth(creature, kg)
  let i = 0
  st.forEach((s, k) => {
    if (g >= s.from) i = k
  })
  return { index: i, name: st[i].name, next: st[i + 1] ?? null }
}
// The weight after a meal of `points`.
export function grownWeight(creature: string, kg: number, points: number): number {
  const d = defOf(creature)
  if (!d) return kg
  return Math.max(kg, Math.min(d.weightKg.max, kg + points * careCfg().growPerPoint * span(d)))
}
// Favourite meals (2 points each) still needed for the next stage; null at the last one.
export function mealsToNext(creature: string, kg: number): number | null {
  const d = defOf(creature)
  const next = stageOf(creature, kg).next
  if (!d || !next) return null
  const need = d.weightKg.min + next.from * span(d) - kg
  return Math.max(1, Math.ceil(need / (2 * careCfg().growPerPoint * span(d))))
}
export const careDayOf = (now: number) => new Date(now).toISOString().slice(0, 10)
export const fedToday = (r: Resident, now: number) => r.fedDay === careDayOf(now)
// A meal's daily part: a resident's first meal of the day adds care.firstMealFed points toward tonight's roll, and the scholar's first
// feeding of the day is a care day (scholar points). Returns whether this was the resident's first meal today.
export function feedDay(rec: PlayerRecord, r: Resident, now: number): boolean {
  const today = careDayOf(now)
  const first = r.fedDay !== today
  r.fedDay = today
  if (first) r.fed = (r.fed ?? 0) + careCfg().firstMealFed
  if (rec.careDay !== today) {
    rec.careDay = today
    rec.careDays = (rec.careDays ?? 0) + 1
  }
  return first
}
