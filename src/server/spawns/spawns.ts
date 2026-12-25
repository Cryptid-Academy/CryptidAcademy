// Module 2: pure spawn, pickup and podium logic. No SDK imports and no timers, so it is unit tested;
// src/server/server.ts owns the clock, Storage and messages. Every number comes from shared/data.
import pathsJson from '../../../shared/data/paths.json'
import { followEndsAt } from '../../../shared/companion'
import spawnJson from '../../../shared/data/spawn.json'
import itemsJson from '../../../shared/data/items.json'
import { leavesAt, pointOnPath, spawnMotion } from '../../../shared/motion'
import { rarityOf, rollRarity } from '../../../shared/rarity'
import { currentGoal } from '../../../shared/goals'
import { tierStep } from '../../../shared/research'
import { catalogue } from '../../../shared/rumours'
import { Condition, habitatWeight } from '../../../shared/habitat'
import { forageConfig, ForageKind, growsNow, ForageConditions } from '../../../shared/forage'
import { makeDen, tracking } from '../../../shared/tracking'
import { site, worldRect } from '../../../shared/layout'
import { CreatureDef, ItemDef, PathDef, Pickup, Rarity, SCHEMA_VERSION, Spawn, SpawnConfig, WorldRecord, GoalDef, CreatureId, PlayerRecord } from '../../../shared/types'

const creatures = catalogue // rumoured creatures never spawn and have no podium
const paths = pathsJson as unknown as PathDef[]
const items = itemsJson as unknown as ItemDef[]
const cfg = spawnJson as unknown as SpawnConfig
const PICKUP_TRIES = 8

export type Vec2 = { x: number; z: number }
type Rand = () => number

const nearest = (x: number, z: number, players: Vec2[]) =>
  players.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.z - z)), Infinity)

const SOAKED_CHANCE = 0.4 // of the creatures that appear while it rains
function weightedCreature(rand: Rand, pool: CreatureDef[] = creatures, cond: Condition[] = []): CreatureDef {
  const w = (c: CreatureDef) => habitatWeight(c, cond)
  const total = pool.reduce((s, c) => s + w(c), 0)
  let r = rand() * total
  for (const c of pool) {
    r -= w(c)
    if (r <= 0) return c
  }
  return pool[pool.length - 1]
}

// ---------- How much is live: scales with the number of players present ----------

// Live creatures: base, plus one for every playersPerExtra players beyond the first, capped.
export function targetSpawnCount(players: number): number {
  const { base, playersPerExtra, max } = cfg.concurrency
  return Math.min(max, base + Math.floor(Math.max(0, players - 1) / playersPerExtra))
}

// True when some player present has nothing left to find: every wild creature is one they have already logged. The
// grounds then fill past the usual count (up to concurrency.max) and the next one comes soon (13 Nov: a player who had
// logged all four waited for one to walk off, up to two minutes, before anything new came).
export function someoneWaiting(players: string[], wild: { id: string }[], sightedBy: Map<string, Set<string>>): boolean {
  return players.some((a) => !wild.some((s) => !sightedBy.get(s.id)?.has(a)))
}

// Can a guided scholar's creature step be done with what is out? Their screen shows only an ordinary, wild creature
// of a kind they have unlocked (client/creatures/creatures.ts chooseFocus).
const GUIDED_CREATURE_VERBS = ['sight', 'sketch', 'bait', 'tame']
export function lacksGuidedCreature(goal: GoalDef | undefined, unlocked: string[], spawns: Spawn[]): boolean {
  if (!goal?.guided || !GUIDED_CREATURE_VERBS.includes(goal.verb)) return false
  return !spawns.some((s) => s.takenBy === null && s.rarity === 'normal' && unlocked.includes(s.creature))
}

// Live pickups: pickups.live with one player, perExtraPlayer more for each other player, capped.
export function targetPickupCount(players: number): number {
  return Math.min(cfg.pickups.max, cfg.pickups.live + cfg.pickups.perExtraPlayer * Math.max(0, players - 1))
}

// Gap before the next creature appears. Shorter when more are wanted, so a busy session fills up faster.
export function spawnDelayMs(players: number, rand: Rand): number {
  const { min, max } = cfg.spawnIntervalSeconds
  return ((min + rand() * (max - min)) * 1000) / targetSpawnCount(players)
}

// A random free path whose start is far enough from every player; if none is, the free one whose start is
// farthest away. Null when every path is taken: one creature per path, so they never walk through each other.
export function pickPath(players: Vec2[], rand: Rand, busy: Set<string> = new Set()): PathDef | null {
  const free = paths.filter((p) => !busy.has(p.id))
  if (free.length === 0) return null
  const clear = free.filter((p) => nearest(p.points[0][0], p.points[0][1], players) >= cfg.minPlayerDistanceM)
  if (clear.length > 0) return clear[Math.floor(rand() * clear.length)]
  return free.reduce((best, p) =>
    nearest(p.points[0][0], p.points[0][1], players) > nearest(best.points[0][0], best.points[0][1], players) ? p : best
  )
}

// weights: tier odds (shared/weather.ts raises the rare ones while a fog bank lasts).
export function createSpawn(id: string, now: number, players: Vec2[], rand: Rand, busy: Set<string> = new Set(), weights: Record<Rarity, number> = cfg.rarityWeights, pool?: CreatureDef[], cond: Condition[] = [], dens: Vec2[] = []): Spawn | null {
  const path = pickPath(players, rand, busy)
  if (!path) return null
  const c = weightedCreature(rand, pool && pool.length > 0 ? pool : creatures, cond)
  const spawn: Spawn = {
    id,
    creature: c.id,
    cond,
    rarity: rollRarity(weights, rand),
    weightKg: Math.round(c.weightKg.min + rand() * (c.weightKg.max - c.weightKg.min)),
    position: { x: path.points[0][0], y: 0, z: path.points[0][1] },
    pathId: path.id,
    spawnedAt: now,
    expiresAt: now + cfg.despawnSeconds * 1000,
    takenBy: null,
    tamedAt: null
  }
  if (cond.includes('rain') && rand() < SOAKED_CHANCE) spawn.mark = 'soaked' // rolled last so nothing else's odds move
  // Tracking: it arrives hiding at the first waypoint of its trail; its walk (and expiry) start when it is found.
  if (tracking.enabled) {
    spawn.den = makeDen(path, 0, null, rand, lawnCentre, worldRect, dens)
    spawn.hiddenUntil = now + tracking.hideSeconds * 1000
    spawn.expiresAt = spawn.hiddenUntil
  }
  return spawn
}

const [gx0, gz0, gx1, gz1] = site.grounds
export const lawnCentre = { x: (gx0 + gx1) / 2, z: (gz0 + gz1) / 2 }

// When the server removes the spawn: once it has walked out of its exit after wandering off, or, if tamed,
// once it has followed its tamer and had time to walk out.
export function spawnEndsAt(spawn: Spawn): number {
  if (spawn.tamedAt !== null) return followEndsAt(spawn) + cfg.followLeaveSeconds * 1000
  if (spawn.den) return spawn.hiddenUntil ?? spawn.expiresAt // unfound: it slips away
  const m = spawnMotion(spawn, creatures, paths)
  return m ? leavesAt(m) : spawn.expiresAt
}

// A sample on a creature's route, kept away from players where possible. Creature chosen by spawn weight.
// Lives between half and all of pickups.lifetimeSeconds.
// studied: only these creatures' samples (16 Nov ladder: the ones a player present has catalogued, so nobody is
// surrounded by samples they cannot pick up). Omitted or matching none: any catalogue creature.
// Samples and bait lie on the grounds, never in the courtyard or the building (KJ, 15 Dec: one sat in the courtyard). Creature routes
// do cross that rectangle, so a point inside it is drawn again.
const [bx0, bz0, bx1, bz1] = site.building ?? [0, 0, 0, 0]
function pointOutside(rand: Rand): [number, number] {
  let p = pointOnPath(paths[Math.floor(rand() * paths.length)], rand)
  for (let i = 0; i < 60 && p[0] >= bx0 && p[0] <= bx1 && p[1] >= bz0 && p[1] <= bz1; i++) p = pointOnPath(paths[Math.floor(rand() * paths.length)], rand)
  return p
}

const PICKUP_APART_M = 4 // the closest two samples may sit
export function rollPickup(id: string, now: number, players: Vec2[], rand: Rand, studied?: string[], tier?: Rarity, others: Vec2[] = []): Pickup {
  const pool = studied ? creatures.filter((c) => studied.includes(c.id)) : creatures
  const sampleId = catalogueSample(rand, pool.length > 0 ? pool : creatures, tier)
  let point = pointOutside(rand)
  // Never on top of another sample (KJ, 19 Nov: two in the same place): keep PICKUP_APART_M from every sample already out.
  const clear = (p: [number, number]) => nearest(p[0], p[1], players) >= cfg.minPlayerDistanceM && nearest(p[0], p[1], others) >= PICKUP_APART_M
  for (let i = 1; i < PICKUP_TRIES * 4 && !clear(point); i++) {
    point = pointOutside(rand)
  }
  const lifetimeMs = cfg.pickups.lifetimeSeconds * 1000 * (0.5 + rand() * 0.5) // staggered so pickups never all vanish at once
  return { id, sampleId, position: { x: point[0], y: 0, z: point[1] }, expiresAt: now + lifetimeMs }
}

// The gilded befriending waits on several filed samples of one creature (KJ, 29 Nov: stuck, "struggling to find more"). While it does, one
// is put back on the grounds this long after the last has gone, so the count asked for stays but the search is not down to luck.
export const GILDED_SAMPLE_GAP_MS = 60_000
export function gildedFileWanted(rec: PlayerRecord | null): CreatureId | null {
  const g = currentGoal(rec)
  const step = g?.verb === 'tame' && g.rarity === 'gilded' ? tierStep(rec, 'gilded', g.creature) : null
  return step?.kind === 'file' ? step.creature : null
}

// The sample a scholar's step waits on: a golden one (above), or an ordinary one of the creature the goal names (23 Dec: "Find a Mothman
// sample" had arrows but often no sample to lead to). null when none is needed or one is already in the satchel.
export function sampleWanted(rec: PlayerRecord | null): { creature: CreatureId; tier: Rarity } | null {
  const gilded = gildedFileWanted(rec)
  if (gilded) return { creature: gilded, tier: 'gilded' }
  const g = currentGoal(rec)
  if (!rec || g?.verb !== 'identify' || g.creature === 'any' || g.rarity !== null) return null
  const held = items.some((i) => i.kind === 'sample' && i.creature === g.creature && (rec.inventory.samples[i.id] ?? 0) > 0)
  return held ? null : { creature: g.creature, tier: 'normal' }
}

// A foraged patch on a creature's route (V1 phase 4c), kept away from players and other patches/samples. `kinds` is what may grow now
// (the caller filters by the player-visible rules); `forced` makes it one given ingredient (a guided player's favourite).
export function rollForage(id: string, now: number, players: Vec2[], rand: Rand, cond: ForageConditions, others: Vec2[] = [], forced?: string, around?: { x: number; z: number; lo: number; hi: number }): Pickup {
  const grows: ForageKind[] = forageConfig.kinds.filter((k) => growsNow(k, cond))
  const total = grows.reduce((n, k) => n + k.weight, 0)
  let r = rand() * total
  let item = (grows[grows.length - 1] ?? forageConfig.kinds[0]).item
  for (const k of grows) {
    r -= k.weight
    if (r <= 0) {
      item = k.item
      break
    }
  }
  if (forced) item = forced
  let point = pointOutside(rand)
  const clear = (p: [number, number]) => nearest(p[0], p[1], players) >= cfg.minPlayerDistanceM && nearest(p[0], p[1], others) >= forageConfig.apartM
  for (let i = 1; i < PICKUP_TRIES * 4 && !clear(point); i++) point = pointOutside(rand)
  if (around) {
    // A guided patch lies on a real creature route within reach of the player (a random point in a ring could fall inside a wall or off the
    // grounds). It must also stand clear of everything already out: this search ignored that, and two baits landed on one spot (KJ, 30 Nov).
    // A clear point just outside the ring beats a crowded one inside it.
    const d = (q: [number, number]) => Math.hypot(q[0] - around.x, q[1] - around.z)
    const cost = (q: [number, number]) => (nearest(q[0], q[1], others) >= forageConfig.apartM ? 0 : 1000) + Math.max(0, around.lo - d(q), d(q) - around.hi)
    let best = point
    for (let i = 0; i < 200 && cost(best) > 0; i++) {
      const q = pointOutside(rand)
      if (cost(q) < cost(best)) best = q
    }
    point = best
  }
  const lifetimeMs = forageConfig.lifetimeSeconds * 1000 * (0.6 + rand() * 0.4)
  return { id, sampleId: item, position: { x: point[0], y: 0, z: point[1] }, expiresAt: now + lifetimeMs }
}

function catalogueSample(rand: Rand, from: CreatureDef[], forced?: Rarity): string {
  const c = weightedCreature(rand, from)
  // Rarer specimens leave rarer samples: roll the tier, then one of this creature's samples of that tier.
  const tier = forced ?? rollRarity(cfg.rarityWeights, rand)
  const ofTier = items.filter((i) => i.kind === 'sample' && i.creature === c.id && rarityOf(i) === tier).map((i) => i.id)
  const pool = ofTier.length > 0 ? ofTier : c.sampleIds
  return pool[Math.floor(rand() * pool.length)]
}

// ---------- Podiums (World-wide, persisted) ----------

export function newWorldRecord(): WorldRecord {
  const rec: WorldRecord = { schemaVersion: SCHEMA_VERSION, podiums: {}, tipTally: { total: 0, goalIndex: 0 } }
  normaliseWorldRecord(rec)
  return rec
}

// Adds a podium slot for any creature added to the data since the record was saved. Never removes one.
export function normaliseWorldRecord(rec: WorldRecord): void {
  for (const c of creatures) if (!(c.id in rec.podiums)) rec.podiums[c.id] = null
}

export function recordTame(rec: WorldRecord, spawn: Spawn, tamerAddress: string, tamerName: string | null, now: number, helpers: string[] = []): void {
  rec.podiums[spawn.creature] = { creature: spawn.creature, rarity: spawn.rarity, weightKg: spawn.weightKg, tamerAddress, tamerName, at: now, ...(helpers.length > 0 ? { helpers } : {}) }
}
