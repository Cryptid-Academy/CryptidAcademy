// The upgrades counter (KJ, 17 Nov: upgrades went unnoticed behind the Quartermaster; "a separate upgrades counter"). Since 4 Dec
// it stands beside Mrs Thistle, kept by the Outfitter, Mr Brasswick (shared/data/keepers.json), with a 3D display of the kit on the counter
// (world/upgradesStand.ts). Talking to him offers the upgrades ledger (satchels, compass, lantern, Sanctuary), where the
// server decides every purchase.
import { site } from '../../../shared/layout'
import { openUpgradesAt, upgradeGoal } from './counter'
import { keeperAt, lineFor, startTalk } from './dialogue'

export const UPGRADES_DESK = site.upgrades
export const UPGRADES_REACH_M = 4

export function openOutfitter() {
  const k = keeperAt('upgrades')
  const first = {
    text: k ? lineFor(k) : 'Take a look.',
    choices: [
      { label: 'Show me what you have', sub: 'Satchels, compass, lantern, Sanctuary', beckon: upgradeGoal(), go: () => openUpgradesAt(UPGRADES_DESK) },
      { label: 'Ok', go: () => null }
    ]
  }
  startTalk(k ? k.name : 'The Shopkeeper', first, UPGRADES_DESK)
}
