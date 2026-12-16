// Which parts of the screen a player has been shown yet (shared/data/hud.json `reveal`), one new thing at a time.
import hudJson from './data/hud.json'
import { currentGoal } from './goals'
import { isEndless } from './endless'
import { PlayerRecord } from './types'

const reveal = (hudJson as unknown as { reveal: Record<string, string> }).reveal

// A part shows once its goal is done, or once the goal track is finished. A part with no goal always shows.
export function isRevealed(rec: PlayerRecord | null, part: string): boolean {
  if (!rec) return false
  const goal = reveal[part]
  const now = currentGoal(rec)
  return !goal || (rec.goals?.done ?? []).includes(goal) || !now || isEndless(now.id)
}
