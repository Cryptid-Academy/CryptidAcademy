// The Grand Hunt config, shared by server and client.
import grandJson from './data/grandHunt.json'
import { GrandHuntConfig } from './types'

export const grandHunt = grandJson as unknown as GrandHuntConfig

import scholarsJson from './data/scholars.json'
// The NPC scholars' names: the Grand Hunt helpers, in the order they step in.
export const helperScholars = (scholarsJson as unknown as { scholars: { name: string }[] }).scholars.map((x) => x.name)

const NAMED_MAX = 4 // a longer list is hard to read in a banner

// Who one scholar hunted with, as words: the other real scholars who logged the beast first (null: one whose name is not to
// hand), then the NPC helpers that filled the places left (KJ, 29 Nov: real players were left out). '' when they hunted alone.
export function huntedWith(others: (string | null)[], bots: number): string {
  const named = [...others.filter((n): n is string => !!n), ...helperScholars.slice(0, bots)]
  const shown = named.slice(0, NAMED_MAX)
  const rest = named.length - shown.length + others.filter((n) => !n).length
  if (rest > 0) shown.push(shown.length === 0 && rest === 1 ? 'another scholar' : `${rest} ${shown.length === 0 ? 'other scholars' : 'more'}`)
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] ?? ''
}
