// Shop news (KJ, 17 Nov: "a notification when new bait becomes available or new upgrades become available"). A quiet toast
// when a bait newly goes on the counter's stand (its creature identified at the library) and when an upgrade first becomes
// affordable. Nothing at load (the first look just records what is already there), and nothing during guided onboarding,
// where only the step talks.
import { engine } from '@dcl/sdk/ecs'
import { forSale } from '../../shared/upgrades'
import { client, notify } from './state'
import { calm, worldQuiet } from './calm'

let seenUpgrades: Set<string> | null = null
let since = 0

function update(dt: number) {
  since += dt
  if (since < 1 || !client.record) return
  since = 0
  const affordable = forSale(client.record).filter((u) => u.price <= client.record!.guineas)
  if (seenUpgrades === null) {
    seenUpgrades = new Set(affordable.map((u) => u.id))
    return
  }
  if (!calm()) return // announced at a quiet moment, never over a scene or a dialogue
  const newUp = affordable.filter((u) => !seenUpgrades!.has(u.id))
  newUp.forEach((u) => seenUpgrades!.add(u.id))
  // An upgrade that went out of reach (spent Guineas) may be announced again when it is next affordable.
  for (const id of [...seenUpgrades]) if (!affordable.some((u) => u.id === id)) seenUpgrades.delete(id)
  if (worldQuiet()) return
  if (newUp.length > 0) notify(`New from Mr Brasswick: ${newUp[0].name}${newUp.length > 1 ? ` and ${newUp.length - 1} more` : ''}.`)
}

export function initNews() {
  engine.addSystem(update)
}
