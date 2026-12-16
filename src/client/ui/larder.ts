// The Sanctuary larder (KJ, 24 Nov): the crate at your own pen. Tap it for a short conversation: what you carry can be stored,
// what is stored can be taken out. Bait only; counts move whole stacks so a grinder is not tapping one item at a time.
import itemsJson from '../../../shared/data/items.json'
import { feedPoints, larderCapacity, larderCount, penAt } from '../../../shared/sanctuary'
import { carryLimitOf, forSale } from '../../../shared/upgrades'
import { UpgradeDef } from '../../../shared/types'
import creaturesJson from '../../../shared/data/creatures.json'
import { CreatureDef, ItemDef } from '../../../shared/types'
import { client, myPen, sendIntent } from '../state'
import { Choice, Node, startTalk } from './dialogue'
import { carriedCount } from './kit'
import { openPantry } from './satchelPanel'

const items = itemsJson as unknown as ItemDef[]
const creatures = creaturesJson as unknown as CreatureDef[]
const nameOf = (id: string) => items.find((i) => i.id === id)?.name ?? id

export function larderSpot(): { x: number; z: number } | null {
  const pen = penAt(myPen())
  return pen ? { x: pen.x + pen.w / 2 - 1.2, z: pen.z + pen.d / 2 - 1.2 } : null
}

// Two plain stores, said plainly (KJ, 25 Nov: "do I have it? do I not?"): the satchel goes with you, the pantry crate stays here. Everything moves
// between them from this one list; a shortcut each way moves the lot.
// The Sanctuary's own upgrades (KJ, 25 Nov: "not clear where to upgrade my sanctuary"): the bigger crate and the extra room, bought right here at the crate
// as well as at the Outfitter's counter.
const sanctuaryUpgrades = (): UpgradeDef[] => forSale(client.record).filter((u) => u.kind === 'larder' || u.kind === 'pen')
function buyHere(u: UpgradeDef): Node {
  const short = u.price - (client.record?.guineas ?? 0)
  if (short > 0) return larderNode(`${u.name} is ${u.price} Guineas. You are ${short} short.`)
  return sendIntent({ type: 'buyUpgrade', upgradeId: u.id }) ? { who: 'Pantry crate', text: `${u.name} is yours.`, next: () => larderNode('Your pantry crate.') } : larderNode('Not just now.')
}
const upgradeChoices = (): Choice[] => sanctuaryUpgrades().map((u) => ({ label: `${u.name}  ·  ${u.price} Guineas`, sub: u.text, glyph: 'coin', beckon: (client.record?.guineas ?? 0) >= u.price, go: () => buyHere(u) }) as Choice)
// The crate itself is a panel of squares (satchelPanel.tsx). This conversation is what is left: feeding, and the Sanctuary's upgrades.
function larderNode(text: string): Node {
  const cap = larderCapacity(client.record)
  if (cap <= 0) return { who: 'Pantry crate', text: 'A pantry crate stores spare bait and saves satchel space.', choices: [...upgradeChoices(), { label: 'Done', go: () => null }] }
  return { who: 'Pantry crate', text, choices: [{ label: 'Open the pantry', go: () => (openPantry(), null) }, ...upgradeChoices(), { label: 'Done', go: () => null }] }
}

// Everything that fits, one way (the panel's "Store all" and "Take all").
export function moveAll(kind: 'stash' | 'fetch') {
  const rec = client.record
  let left = kind === 'stash' ? larderCapacity(rec) - larderCount(rec) : carryLimitOf(rec) - carriedCount()
  for (const [id, n] of Object.entries((kind === 'stash' ? rec?.inventory.bait : rec?.larder) ?? {})) {
    const move = Math.min(n, left)
    if (move > 0 && sendIntent({ type: kind, itemId: id, count: move })) left -= move
  }
}
export const upgradesForSale = () => sanctuaryUpgrades().length > 0
export const pantryUpgrades = () => startTalk('Pantry crate', larderNode('What shall we add?'), larderSpot())
export const feedFromPantry = () => startTalk('Pantry crate', feedBaitNode(), larderSpot())

// Feeding: pick a food, then a resident. Every bait counts, so decoys and surplus have somewhere to go.
function feedBaitNode(): Node {
  const rec = client.record
  const ids = [...new Set([...Object.keys(rec?.inventory.bait ?? {}), ...Object.keys(rec?.larder ?? {})])].filter((id) => (rec?.inventory.bait[id] ?? 0) + (rec?.larder?.[id] ?? 0) > 0)
  return { who: 'Pantry crate', text: 'Which food?', choices: [...ids.map((id) => ({ label: nameOf(id), sub: `${(rec?.inventory.bait[id] ?? 0) + (rec?.larder?.[id] ?? 0)} to spare`, go: () => feedResidentNode(id) }) as Choice), { label: 'Back', go: () => larderNode('Your pantry crate.') }] }
}
function feedResidentNode(itemId: string): Node {
  const item = items.find((i) => i.id === itemId)
  const residents = (client.record?.residents ?? []).filter((r) => !r.mutation)
  return {
    who: 'Pantry crate',
    text: `Feed the ${nameOf(itemId)} to whom?`,
    choices: [
      ...residents.map((r) => ({
        label: creatures.find((c) => c.id === r.creature)?.name ?? 'Resident',
        sub: r.rarity === 'normal' ? undefined : r.rarity,
        go: () => (item && feedPoints(r.creature, item) <= 0 ? { text: 'It does not want that.', next: () => feedResidentNode(itemId) } : sendIntent({ type: 'feed', residentId: r.id, itemId }) ? { text: 'It eats it all happily.', next: () => larderNode('Your pantry crate.') } : { text: 'Not just now.', next: () => larderNode('Your pantry crate.') })
      }) as Choice),
      { label: 'Back', go: () => feedBaitNode() }
    ]
  }
}

export function openLarder() {
  if (larderCapacity(client.record) > 0) return openPantry()
  startTalk('Pantry crate', larderNode(''), larderSpot())
}

// (The satchel-full warning no longer fires as it fills: KJ, 25 Nov, it made a good pick-up look failed. It speaks only when a pick-up is refused.)
