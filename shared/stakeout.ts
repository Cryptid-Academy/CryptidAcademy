// The stakeout (KJ, 25 Nov, the Neko Atsume idea): set bait on a dish stone and watch a creature come and eat it. You cannot touch it; you only watch,
// and afterwards the dish holds a sample it left. One dish per player. Everything the visitor does is a pure function of the dish's start time, so the
// server and every client agree without any sync, and it plays out the same if you were away: no creature is spawned and none can be missed.
import stakeoutJson from './data/stakeout.json'
import { CreatureId, ItemDef, PlayerRecord } from './types'
import { rarityOf } from './rarity'

type Cfg = { on: boolean; reachM: number; approachM: number; waitS: number; arriveS: number; sniffS: number; eatS: number; contentS: number; leaveS: number; spots: { x: number; z: number }[] }
export const stakeoutCfg = stakeoutJson as unknown as Cfg
export const DISH_SPOTS = stakeoutCfg.spots

export type DishPhase = 'wait' | 'arrive' | 'sniff' | 'eat' | 'content' | 'leave' | 'gone'
const ORDER: [DishPhase, number][] = [['wait', stakeoutCfg.waitS], ['arrive', stakeoutCfg.arriveS], ['sniff', stakeoutCfg.sniffS], ['eat', stakeoutCfg.eatS], ['content', stakeoutCfg.contentS], ['leave', stakeoutCfg.leaveS]]
export const VISIT_S = ORDER.reduce((n, [, s]) => n + s, 0)
// The bait is eaten (and the sample left) once the eating is done; the creature may still be sitting there happy.
export const READY_S = stakeoutCfg.waitS + stakeoutCfg.arriveS + stakeoutCfg.sniffS + stakeoutCfg.eatS

export function dishPhase(elapsedS: number): { phase: DishPhase; t: number } {
  let left = Math.max(0, elapsedS)
  for (const [phase, len] of ORDER) {
    if (left < len) return { phase, t: left / len }
    left -= len
  }
  return { phase: 'gone', t: 1 }
}
export const dishReady = (dish: NonNullable<PlayerRecord['dish']>, now: number) => (now - dish.at) / 1000 >= READY_S

const hash = (n: number) => {
  let x = Math.floor(n) % 2147483647 || 1
  x = (x * 48271) % 2147483647
  return (x % 100000) / 100000
}

// Where the visitor is and which way it faces: it walks in from a side the dish's start time picks, stops at the dish, and wanders off the other way.
export function visitPose(spot: { x: number; z: number }, at: number, elapsedS: number): { x: number; z: number; yaw: number; phase: DishPhase; walking: boolean } {
  const { phase, t } = dishPhase(elapsedS)
  const a = hash(at) * Math.PI * 2
  const out = a + Math.PI * (0.6 + hash(at + 7) * 0.8)
  const R = stakeoutCfg.approachM
  const STOP = 1.3
  const at_ = (ang: number, d: number) => ({ x: spot.x + Math.sin(ang) * d, z: spot.z + Math.cos(ang) * d })
  const faceDish = (p: { x: number; z: number }) => Math.atan2(spot.x - p.x, spot.z - p.z)
  if (phase === 'wait') return { ...at_(a, R), yaw: faceDish(at_(a, R)), phase, walking: false }
  if (phase === 'arrive') {
    const p = at_(a, R + (STOP - R) * t)
    return { ...p, yaw: faceDish(p), phase, walking: true }
  }
  if (phase === 'leave' || phase === 'gone') {
    const k = phase === 'gone' ? 1 : t
    const p = at_(out, STOP + (R - STOP) * k)
    return { ...p, yaw: Math.atan2(p.x - spot.x, p.z - spot.z), phase, walking: phase === 'leave' }
  }
  const p = at_(a, STOP)
  return { ...p, yaw: faceDish(p), phase, walking: false }
}

// The sample it leaves: one of its creature's samples at the bait's tier, picked by the dish's start time.
export function dishSample(items: ItemDef[], baitId: string, at: number): ItemDef | undefined {
  const bait = items.find((i) => i.id === baitId)
  if (!bait?.creature) return undefined
  const tier = rarityOf(bait)
  const pool = items.filter((i) => i.kind === 'sample' && i.creature === (bait.creature as CreatureId) && rarityOf(i) === tier)
  return pool.length > 0 ? pool[Math.floor(hash(at + 13) * pool.length) % pool.length] : undefined
}
