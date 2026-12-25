// What a scholar's current step needs out on the grounds (KJ, 1 Dec: told to befriend a creature and lead it home, with only
// golden ones and Mothman about, neither of which they could befriend). The server brings one out; the client's arrows
// lead only to creatures that can be befriended.
import { foodGrows } from './forage'
import { currentGoal, inOnboarding, residentToShow } from './goals'
import itemsJson from './data/items.json'
import { readsCreature } from './research'
import { catalogue } from './rumours'
import { CreatureId, ItemDef, PlayerRecord, Spawn } from './types'

const items = itemsJson as unknown as ItemDef[]

// An ordinary creature of this kind can be befriended now: open to them, readable, and its everyday bait is in the satchel
// or grows at any hour.
export function befriendableNow(rec: PlayerRecord, creature: CreatureId): boolean {
  if (rec.creatures[creature]?.unlocked !== true || !readsCreature(rec, creature)) return false
  const holds = items.some((i) => i.kind === 'bait' && i.creature === creature && (i.rarity ?? 'normal') === 'normal' && (rec.inventory.bait[i.id] ?? 0) > 0)
  return holds || foodGrows(creature) === ''
}

// For the onboarding steps after the guided ones: the kinds of which one ordinary wild creature must be out, when none is.
// null when nothing is missing. (The guided steps have their own rule, spawns.ts lacksGuidedCreature.)
export function creatureMissing(rec: PlayerRecord | null | undefined, wild: Spawn[], logged: (spawnId: string) => boolean, hasFriend: boolean): CreatureId[] | null {
  const g = currentGoal(rec ?? null)
  if (!rec || !g || g.guided || !inOnboarding(g)) return null
  let kinds: CreatureId[] = []
  let fresh = false // one they have not found yet
  if (g.verb === 'sight' && g.creature !== 'any' && g.rarity === null) {
    kinds = rec.creatures[g.creature]?.unlocked ? [g.creature] : []
    fresh = true
  } else if (g.verb === 'sketch' && g.pose && g.creature !== 'any') {
    kinds = rec.creatures[g.creature]?.unlocked ? [g.creature] : [] // one already photographed can pose again
  } else if (!hasFriend && (g.verb === 'settle' || g.verb === 'companion' || (g.verb === 'present' && g.rarity === null && !residentToShow(rec)))) {
    kinds = catalogue.map((c) => c.id).filter((id) => befriendableNow(rec, id))
  }
  if (kinds.length === 0) return null
  const out = wild.some((s) => s.takenBy === null && s.rarity === 'normal' && kinds.includes(s.creature) && !(fresh && logged(s.id)))
  return out ? null : kinds
}
