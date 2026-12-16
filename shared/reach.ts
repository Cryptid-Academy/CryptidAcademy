// How near a scholar must stand to offer bait, from a creature's edge. Server and screen agree.
import spawnJson from './data/spawn.json'
import { grandHunt } from './grandHunt'
import { crosses } from './nav'
import { Rect, within } from './pens'
import { Spawn, SpawnConfig } from './types'

const cfg = spawnJson as unknown as SpawnConfig

// A Grand Hunt beast stands as tall as a house: beside it on screen is many metres from it on the ground (KJ, 27 Nov: refused at 10.7 m).
export const offerReachM = (s: Pick<Spawn, 'grand'>) => cfg.offerRangeM + (s.grand ? grandHunt.reachExtraM : 0)

// Whether a seat can be tapped from where the scholar stands (KJ, 14 Dec: "I can click through walls to sit on things"). The
// explorer's ray slips through the model's one-sided walls, so: near enough, on the seat's open side (a seat against a wall has
// the wall at its back), and no wall in between. A wall the seat itself stands in or against is not counted. A floor cushion has
// no back, so any side does.
const SIT_REACH_M = 4
const BEHIND_M = 0.3 // beside it, or a touch behind, still counts as its side
const AGAINST_M = 0.2
export function canSit(me: { x: number; z: number }, seat: { x: number; z: number; yawDeg: number; kind: string }, walls: Rect[]): boolean {
  const dx = me.x - seat.x
  const dz = me.z - seat.z
  if (Math.hypot(dx, dz) > SIT_REACH_M) return false
  const yaw = (seat.yawDeg * Math.PI) / 180
  if (seat.kind !== 'floor' && dx * Math.sin(yaw) + dz * Math.cos(yaw) < -BEHIND_M) return false
  return walls.every((r) => within(seat, [r[0] - AGAINST_M, r[1] - AGAINST_M, r[2] + AGAINST_M, r[3] + AGAINST_M]) || !crosses(me, seat, r))
}
