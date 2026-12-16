// Desks that open themselves. The counter and the library stand in their own rooms (layout.json rooms): walking into
// the room opens it, every time (KJ, 13 Nov: they are inside rooms, so nobody passing by is ambushed). The quest board
// stands in the open, so it opens on arrival only when a reward is waiting (12 Nov). While in reach, the HUD card also
// shows a big button for the desk (easier than clicking it, above all on phones).
import { engine } from '@dcl/sdk/ecs'
import { currentGoal } from '../../shared/goals'
import { isRevealed } from '../../shared/reveal'
import { client, holdingSamples, playerXZ } from './state'
import { screenFree } from './calm'
import { COUNTER_DESK, COUNTER_REACH_M, openCounter } from './ui/counter'
import { LIBRARY_DESK, LIBRARY_REACH_M, openLibrary } from './ui/library'
import { keeperAt } from './ui/dialogue'
import { openOutfitter, UPGRADES_DESK, UPGRADES_REACH_M } from './ui/outfitter'
import { claimable, commissionsReady, openQuests } from './ui/quests'
import { NOTICEBOARD, NOTICEBOARD_REACH_M } from './world/props'
import { site } from '../../shared/layout'

type Desk = { id: string; label: string; at: { x: number; z: number }; reach: number; open: () => void; wanted: () => boolean; there?: () => boolean }
const LEAVE_M = 1.5 // step this far beyond reach (or out of the room) to count as having left (no flicker at the edge)
export const inRoom = (id: string, me: { x: number; z: number }, margin = 0) => {
  const r = site.rooms?.[id]
  return !!r && me.x >= r[0] - margin && me.x <= r[2] + margin && me.z >= r[1] - margin && me.z <= r[3] + margin
}

const goal = () => currentGoal(client.record)
// Built on first use, not at import: these modules import each other in a ring, and a desk position read while the ring was still loading
// was undefined, which threw on every frame once the scene was live (deployed afkj.dcl.eth, 24 Nov: "reading 'x'").
let deskList: Desk[] | null = null
const desks = (): Desk[] => (deskList ??= [
  { id: 'counter', label: `Talk to ${keeperAt('counter')?.name ?? 'the keeper'}`, at: COUNTER_DESK, reach: COUNTER_REACH_M, open: openCounter, wanted: () => false }, // Mrs Thistle is in the room from the start
  { id: 'upgrades', label: `Talk to ${keeperAt('upgrades')?.name ?? 'the keeper'}`, at: UPGRADES_DESK, reach: UPGRADES_REACH_M, open: openOutfitter, wanted: () => goal()?.target === 'upgrades' },
  { id: 'library', label: `Talk to ${keeperAt('library')?.name ?? 'the keeper'}`, at: LIBRARY_DESK, reach: LIBRARY_REACH_M, open: openLibrary, wanted: () => holdingSamples() },
  { id: 'board', label: 'Read the quest board', at: NOTICEBOARD, reach: NOTICEBOARD_REACH_M, open: openQuests, wanted: () => isRevealed(client.record, 'quests') && claimable().length + commissionsReady() > 0 }
])

const inside = new Set<string>()
let near: Desk | null = null

// The desk the player is standing at, for the card's button.
export const deskInReach = () => near

function update() {
  const me = playerXZ()
  near = null
  if (!me) return
  for (const d of desks()) {
    if (d.there && !d.there()) continue
    const dist = Math.hypot(d.at.x - me.x, d.at.z - me.z)
    if (dist <= d.reach) near = d
    if (site.rooms?.[d.id]) {
      // In its room: opens on the way in, every visit.
      if (!inRoom(d.id, me, LEAVE_M)) inside.delete(d.id)
      if (!inRoom(d.id, me) || inside.has(d.id)) continue
      inside.add(d.id)
      if (d.wanted() && screenFree()) d.open() // a conversation opens by itself only when there is something to say; else tap the keeper or desk
      continue
    }
    if (dist > d.reach + LEAVE_M) inside.delete(d.id)
    if (dist > d.reach || inside.has(d.id)) continue
    inside.add(d.id) // arrived: decide once per visit
    if (d.wanted() && screenFree()) d.open()
  }
}

export function initDesks() {
  engine.addSystem(update)
}
