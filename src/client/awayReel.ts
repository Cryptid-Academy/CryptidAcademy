// The away highlights reel (KJ, 25 Nov, bestiary step 4): coming back after a while, a few title cards say what happened while you were gone. It only
// shows what already happened (a stakeout visitor): it adds no reward of its own, so staying away earns nothing extra.
// At most three cards, nothing at all if there is nothing to say or you were away under an hour.
import { engine } from '@dcl/sdk/ecs'
import { dishReady } from '../../shared/stakeout'
import { PlayerRecord } from '../../shared/types'
import { IconName } from './ui/kit'
import { showTitleCard } from './ui/titlecard'
import itemsJson from '../../shared/data/items.json'
import { ItemDef } from '../../shared/types'

const items = itemsJson as unknown as ItemDef[]
export const AWAY_MIN_MS = 3_600_000
const GAP_S = 0.4 // between cards, once the one before has left the screen
const MAX_CARDS = 3

type Card = { title: string; sub: string; icon: IconName }
export function awayCards(rec: PlayerRecord, now: number): Card[] {
  const away = rec.lastAway
  if (!away || away.at - away.since < AWAY_MIN_MS) return []
  const hours = Math.floor((away.at - away.since) / 3_600_000)
  const gone = hours >= 48 ? `${Math.floor(hours / 24)} days` : hours === 1 ? 'an hour' : `${hours} hours`
  const cards: Card[] = []
  if (rec.dish && dishReady(rec.dish, now)) {
    const who = items.find((i) => i.id === rec.dish!.baitId)?.creature
    cards.push({ title: 'A VISITOR CAME', sub: `${who ? who.replace(/_/g, ' ') : 'Something'} ate your bait and left a sample`, icon: 'footprint' })
  }
  if (cards.length === 0) return []
  return [{ title: 'WHILE YOU WERE AWAY', sub: `Gone ${gone}`, icon: 'clock' }, ...cards.slice(0, MAX_CARDS - 1)]
}

let queue: Card[] = []
// Whether the screen can take a card (calm.ts, handed in at setup: this module stays free of UI imports for its tests).
let screenFree = () => true
export const setAwayGate = (free: () => boolean) => void (screenFree = free)
let wait = 0
let shownFor = 0
export function noteArrival(rec: PlayerRecord) {
  if (!rec.lastAway || rec.lastAway.at === shownFor) return
  shownFor = rec.lastAway.at
  queue = awayCards(rec, Date.now() + 0)
  wait = 3 // a beat after arriving, once the scene is up
}
function tick(dt: number) {
  if (queue.length === 0 || !screenFree()) return
  wait -= dt
  if (wait > 0) return
  const c = queue.shift()!
  showTitleCard(c.title, c.sub, c.icon)
  wait = GAP_S
}
engine.addSystem(tick)
