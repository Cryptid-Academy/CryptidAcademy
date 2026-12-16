// Upgrades bought once at the counter (shared/data/upgrades.json), shared by server and client: satchels, compasses,
// the lantern, and since 13 Nov (KJ: ran out of upgrades) a spyglass, boots, steady hands, jars, a bursary, a treat
// tin and the daily Daily payment. Each kind's effect lives where that rule does; the numbers are data. Long-term Guinea sinks and a reason to come back (KJ, 10 and 11 Nov).
import upgradesJson from './data/upgrades.json'
import economyJson from './data/economy.json'
import { EconomyConfig, PlayerRecord, UpgradeDef } from './types'

export const upgrades = upgradesJson as unknown as UpgradeDef[]
const economy = economyJson as unknown as EconomyConfig

export const upgradeById = (id: string) => upgrades.find((u) => u.id === id)
export const owns = (rec: PlayerRecord | null, id: string) => rec?.upgrades?.includes(id) ?? false

// Satchel size: the starting limit plus every satchel upgrade owned.
export const carryLimitOf = (rec: PlayerRecord | null) =>
  economy.carryLimit + upgrades.filter((u) => u.kind === 'satchel' && owns(rec, u.id)).reduce((n, u) => n + (u.slots ?? 0), 0)

// The compass this player owns, if any.
// The best compass this player owns (the Owl-eye compass leads for longer), if any.
export const compassOf = (rec: PlayerRecord | null) =>
  upgrades.filter((u) => u.kind === 'compass' && owns(rec, u.id)).sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0))[0]

// Every owned upgrade of a kind multiplies its effect (1 when none is owned).
export const upgradeFactor = (rec: PlayerRecord | null, kind: UpgradeDef['kind']) =>
  upgrades.filter((u) => u.kind === kind && owns(rec, u.id)).reduce((k, u) => k * (u.factor ?? 1), 1)
export const upgradeOf = (rec: PlayerRecord | null, kind: UpgradeDef['kind']) => upgrades.find((u) => u.kind === kind && owns(rec, u.id))

// The lantern this player owns, if any, and whether it is lit (lit unless they hid it).
export const lanternOf = (rec: PlayerRecord | null) => upgrades.find((u) => u.kind === 'lantern' && owns(rec, u.id))
export const lanternLit = (rec: PlayerRecord | null) => lanternOf(rec) !== undefined && rec?.lanternOff !== true

// How fast this player moves (m/s): the explorer's own speeds times every stride upgrade owned. Walking must stay under
// encounter.json creepMaxSpeed, or creeping up on a creature would startle it (tested).
const EXPLORER_SPEEDS = { walkSpeed: 1.5, jogSpeed: 8, runSpeed: 10 } // docs.decentraland.org, avatar locomotion
export function speedsOf(rec: PlayerRecord | null) {
  const k = upgradeFactor(rec, 'stride')
  return { walkSpeed: EXPLORER_SPEEDS.walkSpeed * k, jogSpeed: EXPLORER_SPEEDS.jogSpeed * k, runSpeed: EXPLORER_SPEEDS.runSpeed * k }
}

// Something on the counter this player can pay for now: the upgrade goal waits for it (shared/goals.ts).
export const canAffordUpgrade = (rec: PlayerRecord | null) => forSale(rec).some((u) => u.price <= (rec?.guineas ?? 0))

// What the counter offers: not owned yet, and its `requires` owned (so satchels appear one size at a time).
export const forSale = (rec: PlayerRecord | null) => upgrades.filter((u) => !u.retired && !owns(rec, u.id) && (u.requires === null || owns(rec, u.requires)))

// Where an upgrade's kind sits in the data, for a ledger that keeps its order.
export const kindPlace = (u: UpgradeDef) => upgrades.findIndex((o) => o.kind === u.kind)

// The shop's cards (KJ, 30 Nov): each kind keeps its place, so the next size appears where the one just bought was (27 Nov).
export const shopOffers = (rec: PlayerRecord | null) => forSale(rec).sort((a, b) => kindPlace(a) - kindPlace(b))
// The card to show as picked: the kind already picked while it is still on sale; else what the task asks for; else the first that can
// be paid for; else the first.
export function shopPick(rec: PlayerRecord | null, task: string | undefined, kind: UpgradeDef['kind'] | null): UpgradeDef | undefined {
  const offers = shopOffers(rec)
  return offers.find((u) => u.kind === kind) ?? (task === 'build' ? offers.find((u) => u.kind === 'sanctuary') : undefined) ?? offers.find((u) => u.price <= (rec?.guineas ?? 0)) ?? offers[0]
}

// Which size this is among the upgrades of its kind that follow one from another; null when there is only one.
export function upgradeLevel(u: UpgradeDef): { n: number; of: number } | null {
  const same = upgrades.filter((o) => o.kind === u.kind)
  if (same.length < 2) return null
  const depth = (o: UpgradeDef): number => {
    const before = same.find((p) => p.id === o.requires)
    return before ? depth(before) + 1 : 1
  }
  return { n: depth(u), of: same.length }
}

// What a newly bought upgrade does, for the shopkeeper's reply and the purchase notice.
export function upgradeHint(u: UpgradeDef, rec: PlayerRecord | null): string {
  const what: Partial<Record<UpgradeDef['kind'], string>> = {
    satchel: ` You can carry ${carryLimitOf(rec)} items.`,
    compass: ' Tap Compass to find a creature.',
    lantern: ' It is lit for all to see. Tap the lamp to put it out.',
    sanctuary: ' It is ready, beside the Academy.'
  }
  return what[u.kind] ?? ` ${u.text}`
}

// The notice for a purchase. The Sanctuary says its own name once (KJ, 30 Nov: "Bought: Your Sanctuary. Its Sanctuary is...").
export const boughtLine = (u: UpgradeDef, rec: PlayerRecord | null): string =>
  u.kind === 'sanctuary' ? 'Your Sanctuary is ready, beside the Academy.' : `Bought: ${u.name}.${upgradeHint(u, rec)}`
