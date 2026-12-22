// Commissions: small Guinea-only tasks, a few open at once (economy.json commissionSlots), drawn from
// shared/data/commissions.json. Claiming one draws a replacement in its place, so a player always has several things
// to choose between (playtest 11 Nov: "there should always be a bunch of things to do"). Draws are seeded by the
// player's address and draw count, so they are deterministic and testable. Never counts toward Marketplace Credits.
import { isOpen } from './features'
import { guided } from './goals'
import commissionsJson from './data/commissions.json'
import economyJson from './data/economy.json'
import { CommissionDef, CreatureId, EconomyConfig, PlayerRecord } from './types'
import { seededOrder } from './quests'

const pool = commissionsJson as unknown as CommissionDef[]
const economy = economyJson as unknown as EconomyConfig

export const commissionById = (id: string) => pool.find((c) => c.id === id)

const offered = (rec: PlayerRecord, c: CommissionDef) =>
  (!c.home || (rec.residents ?? []).length > 0) && (c.requires === null || rec.creatures[c.requires.creature]?.unlocked === true)

// The commissions a scholar can see: none until they open (features.json). Progress still counts underneath.
export const shownCommissions = (rec: PlayerRecord | null | undefined) => (isOpen(rec, 'commissions') ? rec?.commissions?.open ?? [] : [])

// The plants a scholar's open commissions still ask for by name (player feedback, 22 Dec: "find a way to use the plants").
export const plantsWanted = (rec: PlayerRecord | null | undefined): string[] =>
  !rec || guided(rec) ? [] : shownCommissions(rec).filter((o) => o.completedAt === null).map((o) => commissionById(o.id)?.item).filter((i): i is string => !!i)

// An open commission still wants a photograph of this creature: the camera allows it though the creature's page is full.
export const photoWanted = (rec: PlayerRecord | null | undefined, creature: CreatureId): boolean =>
  shownCommissions(rec).some((o) => {
    const c = commissionById(o.id)
    return o.completedAt === null && c?.verb === 'sketch' && (c.creature === 'any' || c.creature === creature)
  })

// Tops the open commissions up to commissionSlots, appending new draws. Never draws one already open, and avoids
// `skip` (the one just claimed) while anything else is left. Drops open entries no longer in the data.
export function refillCommissions(rec: PlayerRecord, skip: string[] = []): void {
  const state = rec.commissions ?? { open: [], drawn: 0 }
  state.open = state.open.filter((o) => commissionById(o.id) !== undefined)
  // One slot is always a shared commission (KJ, 18 Nov: more fun with friends), as long as one is on offer.
  const wantTogether = () => !state.open.some((o) => commissionById(o.id)?.together) && pool.some((c) => c.together && offered(rec, c) && !skip.includes(c.id))
  while (state.open.length < economy.commissionSlots) {
    const together = wantTogether() && state.open.length === economy.commissionSlots - 1
    const fresh = pool.filter((c) => offered(rec, c) && !state.open.some((o) => o.id === c.id) && (!together || c.together))
    const asked = state.open.map((o) => commissionById(o.id)?.item) // two open ones never ask for the same plant while anything else is left
    const preferred = fresh.filter((c) => !skip.includes(c.id) && (!c.item || !asked.includes(c.item)))
    const choices = preferred.length > 0 ? preferred : fresh
    if (choices.length === 0) break
    const pick = seededOrder(choices, `${rec.address}:${state.drawn}`)[0]
    state.drawn++
    state.open.push({ id: pick.id, count: 0, completedAt: null })
  }
  rec.commissions = state
}
