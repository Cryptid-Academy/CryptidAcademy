// Module 1: the only place a PlayerRecord changes. Pure and synchronous, with no SDK imports, so it is unit tested
// and a spawn's check-and-claim can never interleave with another intent. Every rule reads shared/data, never ids.
// Rejections never mutate: each handler validates fully before its first write.
import { albumKey, albumStars, looksOf } from '../../../shared/album'
import { offerReachM } from '../../../shared/reach'
import { features, isOpen } from '../../../shared/features'
import creaturesJson from '../../../shared/data/creatures.json'
import itemsJson from '../../../shared/data/items.json'
import economyJson from '../../../shared/data/economy.json'
import pathsJson from '../../../shared/data/paths.json'
import spawnJson from '../../../shared/data/spawn.json'
import ranksJson from '../../../shared/data/ranks.json'
import { rankIndex } from '../../../shared/ranks'
import { bodyRadius, leavesAt, poseAt, scaleForWeight, secondsToWaypoint, spawnMotion } from '../../../shared/motion'
import { asSide, nextPose, posesOf, printsOf, withGroupPhoto, withPrint } from '../../../shared/photos'
import { rarityOf, readsTier, rollRarity, veiledHint, rarityWord } from '../../../shared/rarity'
import { companion, encounterById, encounterFor, encounterPhase, encounterReward, encounterTimes, followEndsAt, presentedSubject, stampKey } from '../../../shared/companion'
import { outOfPens } from '../../../shared/pens'
import { site, worldRect } from '../../../shared/layout'
import { boardFor, counts, isoWeekKey, questById } from '../../../shared/quests'
import { achieved, cumulativeSight, currentGoal, goalCount, goalCounts, goalDefs, guided, pinGoal, residentToShow } from '../../../shared/goals'
import { goalPhoto } from '../../../shared/endless'
import { grandHunt } from '../../../shared/grandHunt'
import { DRINK_PRICE, heartsLive, heartsOf, loseHeart, MAX_HEARTS, WINDED_LINE, winded } from '../../../shared/health'
import { DISH_SPOTS, dishReady, dishSample, stakeoutCfg } from '../../../shared/stakeout'
import { commissionById, photoWanted, refillCommissions } from '../../../shared/commissions'
import { carryLimitOf, forSale, lanternLit, lanternOf, owns, boughtLine, upgrades, upgradeById, upgradeFactor, upgradeOf } from '../../../shared/upgrades'
import { catalogue, dossierSize, filedFor, isRumoured, rumoursOpen } from '../../../shared/rumours'
import { cleanSettings } from '../../../shared/settings'
import { addTierSketch, befriendsTier, noteTierFiled, noteTierVisit, pageFill, readsCreature, readsTierPage, researchConfig, researchHint, tierFill, tierHint } from '../../../shared/research'
import { reactionTo, tasteConfig } from '../../../shared/taste'
import { foodGrows, foodShows, forageConfig } from '../../../shared/forage'
import { denCentres, makeDen, spotWidth, tracking } from '../../../shared/tracking'
import { addResident, capacityOf, PEN_REACH_M, feedPoints, feedDay, grownWeight, hasSanctuary, insidePen, larderCapacity, larderCount, mutateResidents, mutationById, penAt, releaseResident, removeResident, sanctuary } from '../../../shared/sanctuary'
import { lawnCentre } from '../spawns/spawns'
import { allBelongingsFound, belongingById, belongingsConfig, foundBelongings } from '../../../shared/belongings'
import { gateText, lockedWildAt, wildsConfig } from '../../../shared/wilds'
import {
  CreatureDef,
  RankConfig,
  CreatureId,
  CreatureProgress,
  EconomyConfig,
  GameEvent,
  Intent,
  IntentResult,
  ItemDef,
  LiveEncounter,
  PathDef,
  Pickup,
  GoalDef,
  PlayerRecord,
  QuestDef,
  Rarity,
  SCHEMA_VERSION,
  Spawn,
  SpawnConfig,
  TamingState,
  OfferQuality,
} from '../../../shared/types'

const creatures = creaturesJson as unknown as CreatureDef[] // every row, rumours included (for names)
const items = itemsJson as unknown as ItemDef[]
const rankTitles = (ranksJson as unknown as RankConfig).ranks.map((r) => r.title)
const economy = economyJson as unknown as EconomyConfig
const paths = pathsJson as unknown as PathDef[]
const spawnCfg = spawnJson as unknown as SpawnConfig

const STATE_ORDER: TamingState[] = ['unseen', 'sighted', 'identified', 'befriended', 'tamed']
const MAX_COUNT = 99 // per buy or sell intent
const LOCKED = 'You do not know this creature yet. Keep studying.'
// The server's copy of a player's position runs a step behind them (it arrives with the network), so a tap the
// player's own screen allowed was refused with "Get closer" just after they walked up, while their screen had already
// shown it working (playtest 13 Nov). Every server range check allows this much more than the client's.
const SLACK_M = spawnCfg.positionSlackM ?? 0
const OFFER_GRACE_MS = 14000 // the offer's timing ring and a sketch take a while, and the creature keeps walking on the server (KJ, 24 Nov: distance errors)
// What a full satchel says (KJ, 25 Nov: tell me where to empty it): samples go to the librarian, bait to the Sanctuary's pantry crate.
const SATCHEL_FULL = 'Satchel full: empty it to make space.'
const GONE = 'It has wandered off.'
const HIDING = 'It is hiding. Find it first.'

// Where the server sees the player, in scene metres. Null when it has no reading: for about a second after a join,
// and for the whole session on phone clients, whose avatar position never reaches the server (playtest 11 Nov; The
// Living Garden saw the same on 29 Sep). Range checks are skipped when it is null rather than refusing everything,
// since a player cannot hide a position the server does have; anyone with one is still checked.
export type PlayerPos = { x: number; z: number } | null

// Live shared state the rules read and claim. Owned by the server; module 2 fills spawn and pickups.
export interface World {
  spawns: Map<string, Spawn> // spawnId -> live creature; how many scales with players (spawn.json concurrency)
  sightedBy: Map<string, Set<string>> // spawnId -> addresses that logged it
  pickups: Map<string, Pickup & { collectedBy: Set<string> }> // pickupId -> live sample pickup
  forage: Map<string, Pickup & { collectedBy: Set<string> }> // pickupId -> live foraged ingredient (Pickup.sampleId is the ingredient's item id)
  followers: Map<string, { x: number; z: number }> // spawnId -> where its tamer is; a tamed creature walks at their heels
  encounters: Map<string, LiveEncounter> // spawnId -> its running special encounter
  pens: Map<string, number> // lowercased address -> their Sanctuary pen (index into layout.sanctuaries), players present
}

export function createWorld(): World {
  return { spawns: new Map(), sightedBy: new Map(), pickups: new Map(), forage: new Map(), followers: new Map(), encounters: new Map(), pens: new Map() }
}

// ---------- Records ----------

export function newRecord(address: string, now: number): PlayerRecord {
  const rec: PlayerRecord = {
    schemaVersion: SCHEMA_VERSION,
    address,
    firstVisit: now,
    visitDays: [],
    guineas: 0,
    creatures: {},
    inventory: { bait: {}, samples: {} },
    quests: [],
    trap: { placedAt: null, baitId: null, lastCollectedAt: null },
    firstFindDay: null,
    identifiedSamples: [],
    funnel: { arrived: 0 }
  }
  normaliseRecord(rec, now)
  return rec
}

// The Daily payment upgrade: its Guineas once per UTC day. Returns whether it paid.
function payGrant(rec: PlayerRecord, now: number): boolean {
  const g = upgradeOf(rec, 'grant')
  const today = new Date(now).toISOString().slice(0, 10)
  if (!g || rec.grantDay === today) return false
  rec.grantDay = today
  rec.guineas += g.guineas ?? 0
  return true
}

// V1 phase 3 migration: a creature the player has already met keeps reading, and its page shows complete. Only ever raises.
function backfillResearch(rec: PlayerRecord) {
  for (const c of catalogue) {
    const p = rec.creatures[c.id]
    if (!p || p.state === 'unseen' || c.rumoured) continue
    const page = rec.research?.[c.id] ?? { sketches: 0 }
    const sketches = Math.max(page.sketches, researchConfig.slots.sketches)
    const favourite = page.favourite ?? ((p.state === 'befriended' || p.state === 'tamed') && c.baitId ? c.baitId : undefined)
    if (sketches !== page.sketches || favourite !== page.favourite || !rec.research?.[c.id]) rec.research = { ...(rec.research ?? {}), [c.id]: { ...page, sketches, ...(favourite ? { favourite } : {}) } }
  }
}

// Brings a loaded record up to the current data tables without removing anything. Safe to run on every load.
// Returns notices for the player (the day's Daily payment); the caller saves the record when there are any.
// Admin "New player": the same record object (everything holding it sees the change) becomes a brand-new scholar's. Only Settings are kept,
// less the "intro seen" mark, so the opening plays again.
export function startOver(rec: PlayerRecord, now: number): void {
  const settings = rec.settings ? { ...rec.settings, introSeen: undefined } : undefined
  const fresh = newRecord(rec.address, now)
  for (const k of Object.keys(rec) as (keyof PlayerRecord)[]) if (!(k in fresh)) delete rec[k]
  Object.assign(rec, fresh, settings ? { settings } : {})
}

export function normaliseRecord(rec: PlayerRecord, now: number): string[] {
  for (const c of catalogue) {
    if (!rec.creatures[c.id]) rec.creatures[c.id] = { state: 'unseen', sightings: 0, bestWeightKg: null }
    // Records from before tiers were tracked: their sightings were made when every spawn was normal.
    const p = rec.creatures[c.id]
    if (!p.raritiesSeen && p.sightings > 0) p.raritiesSeen = ['normal']
  }
  if (!rec.identifiedSamples) rec.identifiedSamples = []
  if (!stakeoutCfg.on && rec.dish) {
    rec.inventory.bait[rec.dish.baitId] = (rec.inventory.bait[rec.dish.baitId] ?? 0) + 1
    rec.dish = undefined
  }
  refillCommissions(rec)
  const today = new Date(now).toISOString().slice(0, 10)
  if (!rec.visitDays.includes(today)) rec.visitDays.push(today)
  refreshUnlocks(rec)
  backfillResearch(rec)
  // Players who kept residents before the Sanctuary became an upgrade (13 Nov) already have one: its goal is done.
  if (hasSanctuary(rec) && rec.goals) for (const b of goalDefs.filter((x) => x.verb === 'build')) if (!rec.goals.done.includes(b.id)) rec.goals.done.push(b.id)
  const g = upgradeOf(rec, 'grant')
  const notes = payGrant(rec, now) ? [`Daily payment: +${g?.guineas ?? 0} Guineas.`] : []
  if (rec.grantsBanked) {
    rec.guineas += rec.grantsBanked
    notes.push(`From your Sanctuary: +${rec.grantsBanked} Guineas.`)
    delete rec.grantsBanked
  }
  if (mutateResidents(rec, now, Math.random).length > 0) notes.push('A friend in your Sanctuary has a new look. Go and see!') // one line however many (KJ, 26 Nov)
  return notes
}

// The one unlock rule (the ladder, KJ 16 Nov): a creature is catalogued once the player's scholar rank reaches its
// opensAt (creatures.json). Unlocks are permanent, so anyone who catalogued one under the old rule (3 Bigfoot sightings
// for Mothman, unlocks.json, now unused) keeps it. A creature without opensAt stays locked.
function refreshUnlocks(rec: PlayerRecord): CreatureId[] {
  const unlocked: CreatureId[] = []
  const rank = rankIndex(rec)
  for (const c of creatures) {
    const p = rec.creatures[c.id]
    const need = c.opensAt === undefined ? -1 : rankTitles.indexOf(c.opensAt)
    if (!p || p.unlocked || need < 0 || rank < need) continue
    p.unlocked = true
    unlocked.push(c.id)
  }
  return unlocked
}

export const isUnlocked = (rec: PlayerRecord, id: CreatureId) => rec.creatures[id]?.unlocked === true

// ---------- Intents ----------

// withOthers: another player is near this one (the server knows positions); group quests need it.
export function applyIntent(rec: PlayerRecord, intent: Intent, world: World, now: number, pos: PlayerPos, withOthers = false): IntentResult {
  const goalBefore = currentGoal(rec) // decided before the intent changes the record: claiming removes the very reward the claim goal waits for
  const result = route(rec, intent, world, now, pos)
  if (result.ok && goalBefore) pinGoal(rec, goalBefore) // an endless goal stays the one in hand though the intent changed what is missing
  if (result.ok && result.events.length > 0) {
    const done = progressQuests(rec, result.events, now, withOthers)
    if (done.length > 0) result.completed = done.map((q) => q.id)
    progressGoal(rec, goalBefore, result.events, result.notices)
    progressCommissions(rec, result.events, now, result.notices, withOthers)
  }
  if (result.ok) settleGoals(rec)
  return result
}

function route(rec: PlayerRecord, intent: Intent, world: World, now: number, pos: PlayerPos): IntentResult {
  switch (intent.type) {
    case 'sight':
      return sight(rec, intent.spawnId, world, now, pos, intent.seen)
    case 'drink':
      return drink(rec)
    case 'stakeout':
      return stakeout(rec, intent.baitId, intent.spot, now, pos)
    case 'collectDish':
      return collectDish(rec, now, pos)
    case 'spot':
      return spot(rec, intent.spawnId, world, now, pos)
    case 'collectSample':
      return collectSample(rec, intent.pickupId, intent.sampleId, world, pos)
    case 'findBelonging':
      return findBelonging(rec, intent.id, pos)
    case 'collectForage':
      return collectForage(rec, intent.pickupId, intent.itemId, world, pos)
    case 'sketch':
      return sketch(rec, intent.spawnId, world, now, pos, intent.stars, intent.seen, intent.pose, intent.side)
    case 'identify':
      return identify(rec, intent.sampleId, intent.creature, now)
    case 'offerBait':
      return offerBait(rec, intent.spawnId, intent.baitId, world, now, pos, intent.quality ?? '', intent.seen)
    case 'sellSample':
      return sellSample(rec, intent.sampleId, intent.count)
    case 'sellBait':
      return sellBait(rec, intent.baitId, intent.count)
    case 'buyBait':
      return buyBait(rec, intent.baitId, intent.count)
    case 'claimQuest':
      return claimQuest(rec, intent.questId, now)
    case 'claimCommission':
      return claimCommission(rec, intent.commissionId)
    case 'buyUpgrade':
      return buyUpgrade(rec, intent.upgradeId, now)
    case 'toggleLantern':
      return toggleLantern(rec, intent.on)
    case 'search':
      return search(rec, intent.spawnId, intent.spot, world, now, pos)
    case 'settle':
      return settleCompanion(rec, intent.spawnId, world, now, pos)
    case 'snap':
      return snap(rec, intent.residentId, intent.stars)
    case 'walkResident':
      return walkResident(rec, intent.residentId, world, now)
    case 'release':
      return release(rec, intent.residentId, world, now)
    case 'lamp':
      return accept(rec, [event('lamp', 'any')], [])
    case 'drop': {
      const have = rec.inventory.bait[intent.itemId] ?? 0
      if (!isCount(intent.count) || have < intent.count) return reject()
      rec.inventory.bait[intent.itemId] = have - intent.count
      if (rec.inventory.bait[intent.itemId] <= 0) delete rec.inventory.bait[intent.itemId]
      return accept(rec, [], [])
    }
    case 'feed':
      return feedResident(rec, intent.residentId, intent.itemId, world, pos, now, intent.quality)
    case 'stash':
    case 'fetch':
      return larder(rec, intent.type, intent.itemId, intent.count, world, pos)
    case 'saveSettings':
      rec.settings = cleanSettings(intent.settings)
      return { ok: true, changed: true, events: [], notices: [], unlocked: [] }
    case 'forage':
      return forage(rec, intent.spawnId, world, now, pos ?? { x: intent.x, z: intent.z })
    case 'feedbackThanks': {
      // Once per player. A scene: stamp, so it never counts toward rank points.
      const key = 'scene:feedback_thanks'
      if ((rec.stamps?.[key] ?? 0) > 0) return reject()
      rec.stamps = { ...(rec.stamps ?? {}), [key]: 1 }
      rec.guineas += economy.feedbackGuineas
      return accept(rec, [], [`Thank you for the feedback! +${economy.feedbackGuineas} Guineas.`])
    }
    case 'seenScene': {
      // A made-up id would grow the record for good (it is saved and sent whole): plain ids only, and a cap (audit, 15 Dec).
      if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(intent.id)) return reject()
      const key = `scene:${intent.id}`
      const known = rec.stamps ?? {}
      if (known[key] === undefined && Object.keys(known).filter((k) => k.startsWith('scene:')).length >= SCENE_STAMP_CAP) return reject()
      rec.stamps = { ...known, [key]: 1 }
      return { ok: true, changed: true, events: [], notices: [], unlocked: [] }
    }
    case 'farewell':
      return farewell(rec, intent.spawnId, world, now)
    case 'present':
      return present(rec, intent.spawnId, world, now)
    case 'startEncounter':
      return startEncounter(rec, intent.spawnId, intent.encounterId, world, now)
    case 'joinEncounter':
      return joinEncounter(rec, intent.spawnId, world, now, pos)
    case 'placeTrap': // module 5
    case 'collectTrap': // module 5
      return reject()
    default: {
      const unknown: never = intent
      return reject(String(unknown))
    }
  }
}

// Sightings count toward the paid Foundation quest, so range is checked here (when the server has a position), not
// trusted from the client.
// A creature following its tamer can still be sighted by everyone else: sightings never depend on the tame.
// Finding a rare creature is finding it (KJ, 25 Nov: "Find a gilded creature" stayed open for a gilded Bigfoot that was standing right there, because
// only logging counted, and logging needs the tier's page half full). Coming within SPOT_RANGE_M notes the tier as seen: no Guineas, no sighting
// tally, no log. A phone reports no position, so there it is accepted on the creature being live.
const SPOT_RANGE_M = 30
// A hot drink (shared/health.ts): hearts back to full for a few Guineas, free when you cannot pay so nobody is stuck. Shown, not told: no notice.
function drink(rec: PlayerRecord): IntentResult {
  if (heartsOf(rec) >= MAX_HEARTS) return reject()
  if (rec.guineas >= DRINK_PRICE) rec.guineas -= DRINK_PRICE
  rec.hearts = MAX_HEARTS
  return accept(rec, [], [])
}

// The stakeout (shared/stakeout.ts): bait goes on a dish stone, a visitor comes by itself, the sample is there to take afterwards. Collecting before
// the eating is done gives the bait back, so there is no way to lose it. Taking the dish is allowed from anywhere near, even long after.
function stakeout(rec: PlayerRecord, baitId: string, spotIx: number, now: number, pos: PlayerPos): IntentResult {
  const spotAt = DISH_SPOTS[spotIx]
  const bait = itemById(baitId)
  if (!spotAt || bait?.kind !== 'bait' || !bait.creature || bait.forage) return reject()
  if (rec.dish) return reject('A dish is already out.')
  if (!stakeoutCfg.on) return reject()
  if (!isUnlocked(rec, bait.creature)) return reject(LOCKED)
  if ((rec.inventory.bait[baitId] ?? 0) < 1) return reject('No bait for it.')
  if (pos && Math.hypot(spotAt.x - pos.x, spotAt.z - pos.z) > stakeoutCfg.reachM + SLACK_M) return tooFar('Get closer to the dish.')
  take(rec.inventory.bait, baitId, 1)
  rec.dish = { spot: spotIx, baitId, at: now }
  return accept(rec, [], [])
}
function collectDish(rec: PlayerRecord, now: number, pos: PlayerPos): IntentResult {
  const dish = rec.dish
  if (!dish) return reject()
  const spotAt = DISH_SPOTS[dish.spot]
  if (spotAt && pos && Math.hypot(spotAt.x - pos.x, spotAt.z - pos.z) > stakeoutCfg.reachM + SLACK_M) return tooFar('Get closer to the dish.')
  if (!dishReady(dish, now)) {
    rec.inventory.bait[dish.baitId] = (rec.inventory.bait[dish.baitId] ?? 0) + 1 // nobody ate yet: the bait comes back
    rec.dish = undefined
    return accept(rec, [], [])
  }
  const sample = dishSample(items, dish.baitId, dish.at)
  if (sample?.creature && carried(rec) + 1 > carryLimitOf(rec)) return reject(SATCHEL_FULL)
  rec.dish = undefined
  if (!sample?.creature) return accept(rec, [], [])
  rec.inventory.samples[sample.id] = (rec.inventory.samples[sample.id] ?? 0) + 1
  return accept(rec, [{ ...event('sample', sample.creature), rarity: rarityOf(sample) }], [])
}

function spot(rec: PlayerRecord, spawnId: string, world: World, now: number, pos: PlayerPos): IntentResult {
  const s = liveSpawn(world, spawnId, now) ?? leavingSpawn(world, spawnId, now) ?? followingSpawn(world, spawnId, now)
  if (!s || s.den || s.rarity === 'normal' || !isUnlocked(rec, s.creature)) return reject()
  const d = nearestRecently(s, pos, now, world)
  if (d !== null && d > SPOT_RANGE_M) return reject()
  const p = rec.creatures[s.creature]
  const tiers: Rarity[] = p.raritiesSeen ?? (p.sightings > 0 ? ['normal'] : [])
  if (tiers.includes(s.rarity)) return accept(rec, [], []) // already seen: nothing new, but the goal check still runs
  p.raritiesSeen = [...tiers, s.rarity]
  return accept(rec, [], [])
}

function sight(rec: PlayerRecord, spawnId: string, world: World, now: number, pos: PlayerPos, seen?: PlayerPos): IntentResult {
  const s = liveSpawn(world, spawnId, now) ?? leavingSpawn(world, spawnId, now) ?? followingSpawn(world, spawnId, now)
  if (!s) return reject(GONE)
  if (s.den) return reject(HIDING)
  if (!isUnlocked(rec, s.creature)) return reject(LOCKED)
  if (!s.grand && !readsTier(items, rec.identifiedSamples, s.rarity)) return reject(veiledHint(s.rarity)) // a Grand Hunt beast reads for everyone
  if (!s.grand && !readsCreature(rec, s.creature)) return reject(researchHint(rec, s.creature)) // its research page is not full enough yet
  if (!s.grand && !readsTierPage(rec, s.creature, s.rarity)) return reject(tierHint(rec, s.creature, s.rarity))
  const d = reachTo(s, pos, now, world, seen) // it keeps walking, and may be drawn off its path (KJ, 25 and 27 Nov: the distance error again)
  const reach = spawnCfg.sightRangeM * upgradeFactor(rec, 'spyglass') + SLACK_M + guidedSlack(rec)
  if (d !== null && d - girth(s) > reach) {
    const refused = tooFar('Too far to make it out.')
    refused.debug = `sight refused: ${(d - girth(s)).toFixed(1)} m to its edge, reach ${reach.toFixed(1)} m (you ${pos!.x.toFixed(1)},${pos!.z.toFixed(1)}; seen ${seen ? `${seen.x.toFixed(1)},${seen.z.toFixed(1)}` : 'none'})`
    return refused
  }
  const events: GameEvent[] = []
  const notices: string[] = []
  const next = s.takenBy === null ? ` ${nextStep(rec, s)}` : ''
  const paid = logSighting(rec, s, world, events, notices, now)
  if (paid === null) return reject(`Already noted.${next}`) // logged this spawn
  if (!s.grand) noteTierVisit(rec, s.creature, s.rarity, now)
  return accept(rec, events, notices)
}

// What to do next with this specimen: offer bait once the creature is identified, else the library. Which bait is never named (KJ, 27 Nov).
function nextStep(rec: PlayerRecord, s: Spawn): string {
  if (!reached(rec, s.creature, 'identified')) return `Hand in a ${creatureName(s.creature)} sample at the library.`
  return 'Offer it bait.'
}


function collectSample(rec: PlayerRecord, pickupId: string, sampleId: string, world: World, pos: PlayerPos): IntentResult {
  const pickup = world.pickups.get(pickupId)
  const item = itemById(sampleId)
  if (!pickup || pickup.sampleId !== sampleId || item?.kind !== 'sample' || !item.creature) return reject('Nothing to collect here.')
  if (pickup.ownedBy && pickup.ownedBy !== rec.address) return reject('Nothing to collect here.') // someone's companion found it for them
  if (!canStudy(rec, item.creature)) return reject(LOCKED)
  if (pickup.collectedBy.has(rec.address)) return reject() // samples are per player, not exclusive
  const closedP = lockedWildAt(rec, pickup.position.x, pickup.position.z)
  if (closedP) return reject(gateText(wildsConfig.gates.refused, closedP))
  const d = pos ? Math.hypot(pickup.position.x - pos.x, pickup.position.z - pos.z) : 0
  if (d > spawnCfg.pickupRangeM + Math.max(SLACK_M, spawnCfg.pickupSlackM ?? 0)) {
    const refused = tooFar('Get closer to pick it up.')
    refused.debug = `pickup refused: ${d.toFixed(1)} m on the server (you ${pos!.x.toFixed(1)},${pos!.z.toFixed(1)}; sample ${pickup.position.x.toFixed(1)},${pickup.position.z.toFixed(1)})`
    return refused
  }
  if (carried(rec) + 1 > carryLimitOf(rec)) return reject(SATCHEL_FULL)
  pickup.collectedBy.add(rec.address)
  rec.inventory.samples[sampleId] = (rec.inventory.samples[sampleId] ?? 0) + 1
  return accept(rec, [{ ...event('sample', item.creature), rarity: rarityOf(item) }], [])
}

// Picking up a foraged ingredient (V1 phase 4c). Like a sample: once per player, within reach, if the satchel has room. A favourite
// (an ingredient that is a creature's own bait) is only for players who have filed a sample of that creature, and counts as the
// 'bait' event for goals; every plant, decoys too, counts as 'forage' for commissions.
// The Dean's belongings (V1 phase 6b): fixed spots in shared/data/belongings.json, each gathered once per player.
function findBelonging(rec: PlayerRecord, id: string, pos: PlayerPos): IntentResult {
  const b = belongingById(id)
  if (!isOpen(rec, 'belongings')) return reject()
  if (!b) return reject('Nothing to gather here.')
  if (foundBelongings(rec).includes(id)) return reject('You already have that.')
  const closed = lockedWildAt(rec, b.spot[0], b.spot[1])
  if (closed) return reject(gateText(wildsConfig.gates.refused, closed))
  const d = pos ? Math.hypot(b.spot[0] - pos.x, b.spot[1] - pos.z) : 0
  if (d > belongingsConfig.reachM + Math.max(SLACK_M, spawnCfg.pickupSlackM ?? 0)) return tooFar('Get closer to pick it up.')
  rec.belongings = [...foundBelongings(rec), id]
  rec.guineas += b.reward
  const notes = [`${b.name}: ${b.line}`]
  if (allBelongingsFound(rec)) {
    rec.guineas += belongingsConfig.allBonus
    notes.push(belongingsConfig.allLine)
  }
  return accept(rec, [], notes)
}

// The Sanctuary larder (KJ, 24 Nov): bait only, at your own pen, as many places as the larder upgrades give. The satchel limit still
// applies when taking bait out, so a grinder stocks up for a big run but cannot carry more than the satchel holds.
function larder(rec: PlayerRecord, kind: 'stash' | 'fetch', itemId: string, count: number, world: World, pos: PlayerPos): IntentResult {
  if (!isCount(count)) return reject()
  const item = itemById(itemId)
  if (item?.kind !== 'bait') return reject('Only bait is kept in the larder.')
  const cap = larderCapacity(rec)
  if (cap <= 0) return reject('Buy a pantry crate for your Sanctuary first.')
  if (pos && !insidePen(penOf(rec, world), pos, PEN_REACH_M + SLACK_M)) return tooFar('Go to your Sanctuary.')
  const stored = rec.larder ?? {}
  if (kind === 'stash') {
    if ((rec.inventory.bait[itemId] ?? 0) < count) return reject('You are not carrying that much.')
    if (larderCount(rec) + count > cap) return reject('The larder is full.')
    rec.inventory.bait[itemId] -= count
    if (rec.inventory.bait[itemId] <= 0) delete rec.inventory.bait[itemId]
    rec.larder = { ...stored, [itemId]: (stored[itemId] ?? 0) + count }
    return accept(rec, [], [])
  }
  if ((stored[itemId] ?? 0) < count) return reject('The larder does not hold that much.')
  if (carried(rec) + count > carryLimitOf(rec)) return reject(SATCHEL_FULL)
  rec.inventory.bait[itemId] = (rec.inventory.bait[itemId] ?? 0) + count
  const left = { ...stored, [itemId]: stored[itemId] - count }
  if (left[itemId] <= 0) delete left[itemId]
  rec.larder = left
  return accept(rec, [], [])
}

// Spare bait for a resident, from the satchel first, then the larder. Refused (and kept) when it dislikes the food. It grows (KJ, 10 Dec),
// changed or not; its feed points raise its next overnight roll (spent by it either way).
function feedResident(rec: PlayerRecord, residentId: string, itemId: string, world: World, pos: PlayerPos, now: number, quality?: OfferQuality): IntentResult {
  const item = itemById(itemId)
  const res = (rec.residents ?? []).find((x) => x.id === residentId)
  if (item?.kind !== 'bait' || !res) return reject('Nothing to feed.')
  if (pos && !insidePen(penOf(rec, world), pos, PEN_REACH_M + SLACK_M)) return tooFar('Go to your Sanctuary.')
  const points = feedPoints(res.creature, item)
  if (points <= 0) return reject('It does not want that.')
  const fromSatchel = (rec.inventory.bait[itemId] ?? 0) > 0
  if (!fromSatchel && (rec.larder?.[itemId] ?? 0) <= 0) return reject('You have none of that.')
  if (fromSatchel) {
    rec.inventory.bait[itemId] -= 1
    if (rec.inventory.bait[itemId] <= 0) delete rec.inventory.bait[itemId]
  } else {
    rec.larder = { ...(rec.larder ?? {}), [itemId]: rec.larder![itemId] - 1 }
    if (rec.larder[itemId] <= 0) delete rec.larder[itemId]
  }
  res.fed = (res.fed ?? 0) + points
  res.weightKg = grownWeight(res.creature, res.weightKg, points * (quality === 'perfect' ? 1.5 : 1)) // the client's word for its timing, as with offers
  feedDay(rec, res, now)
  return accept(rec, [event('feed', res.creature)], [])
}


function collectForage(rec: PlayerRecord, pickupId: string, itemId: string, world: World, pos: PlayerPos): IntentResult {
  const node = world.forage.get(pickupId)
  const item = itemById(itemId)
  if (!node || node.sampleId !== itemId || item?.kind !== 'bait') return reject('Nothing to pick here.')
  if (node.ownedBy && node.ownedBy !== rec.address) return reject('Nothing to pick here.')
  if (node.collectedBy.has(rec.address)) return reject()
  if (item.creature && !node.ownedBy && !reached(rec, item.creature, 'identified')) return reject(`Hand in a ${creatureName(item.creature)} sample first.`)
  const closed = lockedWildAt(rec, node.position.x, node.position.z)
  if (closed) return reject(gateText(wildsConfig.gates.refused, closed))
  const d = pos ? Math.hypot(node.position.x - pos.x, node.position.z - pos.z) : 0
  if (d > forageConfig.reachM + Math.max(SLACK_M, spawnCfg.pickupSlackM ?? 0)) return tooFar('Get closer to pick it.')
  if (carried(rec) + 1 > carryLimitOf(rec)) return reject(SATCHEL_FULL)
  node.collectedBy.add(rec.address)
  rec.inventory.bait[itemId] = (rec.inventory.bait[itemId] ?? 0) + 1
  const picked: GameEvent = { ...event('forage', 'any'), rarity: rarityOf(item), item: itemId }
  return accept(rec, item.creature ? [event('bait', item.creature, 1), picked] : [picked], [])
}

// Filing at the library: a correct match takes the sample out of the satchel and pays its research grant (its
// sample price), plus a bonus the first time each sample type is identified. A wrong match changes nothing.
// Each sample is filed once, so identifying cannot be farmed.
// A rumour sample is matched against the Rumours shelf instead and adds to that creature's dossier; a full dossier
// pays economy.rumours.dossierReward once. Rumours never change a creature's state or unlocks.
// Sketching (V1 phase 3): works on any live spawn the player can study, even one that is only a shape in the trees (that is how
// its page fills enough to read). Once per spawn per player (kept in memory: a restart only lets an old spawn be sketched again,
// and spawns last under a minute). Phase 4 makes it the creep-up-or-it-flees mechanic.
const sketchedBy = new WeakMap<Spawn, Set<string>>()
// A guided scholar is new and the creature will not stand still: a few more metres of forgiveness (KJ, 25 Nov, again).
const guidedSlack = (rec: PlayerRecord) => (currentGoal(rec)?.guided ? 6 : 0)
function sketch(rec: PlayerRecord, spawnId: string, world: World, now: number, pos: PlayerPos, starsIn?: number, seen?: PlayerPos, caught?: string, from?: string): IntentResult {
  const stars = Math.max(1, Math.min(3, Math.round(starsIn ?? 1))) // the viewfinder's rating: the client's word, so it only ever pays a couple of Guineas
  const s = liveSpawn(world, spawnId, now) ?? leavingSpawn(world, spawnId, now)
  if (!s) return reject(GONE)
  if (s.den) return reject(HIDING)
  if (!isUnlocked(rec, s.creature) || isRumoured(s.creature)) return reject(LOCKED)
  const d = reachTo(s, pos, now, world, seen)
  if (d !== null && d - girth(s) > researchConfig.sketchRangeM + SLACK_M + guidedSlack(rec)) return tooFar('Get closer to take its photograph.')
  const done = sketchedBy.get(s) ?? new Set<string>()
  const asked = goalPhoto(currentGoal(rec), s.creature) || photoWanted(rec, s.creature) // the goal in hand or a commission asks for this photograph, full page or not (a missed pose can be retried)
  const again = goalPhoto(currentGoal(rec), s.creature) && !!currentGoal(rec)?.pose
  if (done.has(rec.address) && !again) return reject('Already photographed.')
  const page = rec.research?.[s.creature] ?? { sketches: 0 }
  const rare = s.rarity !== 'normal' && !s.grand
  if (!rare && !asked && page.sketches >= researchConfig.slots.sketches) return reject(`Your page of ${creatureName(s.creature)} has all the photographs it needs.`)
  done.add(rec.address)
  sketchedBy.set(s, done)
  const before = pageFill(rec, s.creature).filled
  // The pose the photographer caught, if it is one this creature has (shared/photos.ts).
  const pose = posesOf(s.creature).some((p) => p.id === caught) ? caught! : nextPose(rec, s.creature, s.id)
  const prints = pose ? withPrint(printsOf(rec, s.creature), pose, stars, asSide(from)) : undefined
  const keepPrint = () => {
    if (prints) rec.research = { ...(rec.research ?? {}), [s.creature]: { ...(rec.research?.[s.creature] ?? { sketches: 0 }), prints } }
  }
  if (rare) {
    const full = (page.tiers?.[s.rarity]?.sketches ?? 0) >= tierFill(rec, s.creature, s.rarity).total
    if (full && !asked) return reject(`Your ${rarityWord(s.rarity)} page of ${creatureName(s.creature)} has all the photographs it needs.`)
    if (!full) addTierSketch(rec, s.creature, s.rarity) // a rare specimen fills its tier page, not the normal one
    noteTierVisit(rec, s.creature, s.rarity, now)
    keepPrint()
    rec.guineas += stars === 3 ? researchConfig.photoBonusGuineas ?? 0 : 0
    return accept(rec, [event('sketch', s.creature)], [`Photographed the ${rarityWord(s.rarity)} ${creatureName(s.creature)}.`])
  }
  const sketches = Math.min(page.sketches + 1, Math.max(page.sketches, researchConfig.slots.sketches))
  rec.research = { ...(rec.research ?? {}), [s.creature]: { ...page, sketches, photoStars: Math.max(page.photoStars ?? 0, stars) } }
  keepPrint()
  rec.guineas += stars === 3 ? researchConfig.photoBonusGuineas ?? 0 : 0
  const f = pageFill(rec, s.creature)
  const reads = f.filled >= f.need && before < f.need
  const events: GameEvent[] = [event('sketch', s.creature)]
  const notices = [`Photographed ${creatureName(s.creature)}. Page ${f.filled}/${f.total}.${reads ? ' You can make it out now.' : ''}`]
  // While guided, the photograph notes the creature too (KJ, 30 Nov: being told to tap what they had just photographed puzzled players).
  if (currentGoal(rec)?.guided && readsCreature(rec, s.creature)) logSighting(rec, s, world, events, notices, now)
  return accept(rec, events, notices)
}

function identify(rec: PlayerRecord, sampleId: string, creature: CreatureId, now: number): IntentResult {
  const item = itemById(sampleId)
  if (item?.kind !== 'sample' || !item.creature || (rec.inventory.samples[sampleId] ?? 0) < 1) return reject('You have no such sample.')
  if (!canStudy(rec, creature)) return reject(LOCKED)
  if (item.creature !== creature) return reject('No match.')
  const known = rec.identifiedSamples ?? []
  const firstOfType = !known.includes(sampleId)
  const grant = Math.round(((item.sellPrice ?? 0) + (firstOfType ? economy.rewards.identify * upgradeFactor(rec, 'bursary') : 0)) * upgradeFactor(rec, 'jars'))
  const fed = foodShows(rec, creature) // before this hand-in
  take(rec.inventory.samples, sampleId, 1)
  if (firstOfType) rec.identifiedSamples = [...known, sampleId]
  noteTierVisit(rec, creature, rarityOf(item), now)
  noteTierFiled(rec, creature, rarityOf(item))
  if (isRumoured(creature)) return fileRumour(rec, item, creature, grant)
  advance(rec.creatures[creature], 'identified')
  rec.guineas += grant
  // One short line (KJ, 24 Nov: too much text on filing); the new-kind-of-sample note was dropped, the field guide shows it.
  // The first hand-in that makes a night or fog food show says so, in the same line.
  const when = fed ? null : foodGrows(creature)
  const food = when ? ` ${creatureName(creature)} food now grows ${when}.` : ''
  return accept(rec, [{ ...event('identify', creature), rarity: rarityOf(item) }, event('sell', creature)], [`Handed in: ${item.name}.${food}`])
}

function fileRumour(rec: PlayerRecord, item: ItemDef, creature: CreatureId, grant: number): IntentResult {
  const filed = filedFor(rec, creature) + 1
  rec.rumours = { ...(rec.rumours ?? {}), [creature]: filed }
  const complete = filed === dossierSize()
  const bonus = complete ? economy.rumours.dossierReward : 0
  rec.guineas += grant + bonus
  const note = complete
    ? ` File complete! +${bonus} Guineas.`
    : filed < dossierSize() ? ` Rumour file: ${filed} of ${dossierSize()}.` : ''
  return accept(rec, [{ ...event('identify', creature), rarity: rarityOf(item) }, event('sell', creature)], [`Handed in: ${item.name} (${creatureName(creature)}).${note}`])
}

// A creature whose samples this player can collect and file: catalogued (unlocked), or a rumour once rumours are open.
const canStudy = (rec: PlayerRecord, id: CreatureId) => (isRumoured(id) ? rumoursOpen(rec) : isUnlocked(rec, id))

// First valid offer wins the spawn. The tamer also logs a sighting if they had not clicked it yet.
function offerBait(rec: PlayerRecord, spawnId: string, baitId: string, world: World, now: number, pos: PlayerPos, quality: OfferQuality, seen?: PlayerPos): IntentResult {
  // A creature heading home can still be befriended (playtest 13 Nov: refusing it felt wrong): it turns back and follows.
  const s = liveSpawn(world, spawnId, now) ?? leavingSpawn(world, spawnId, now)
  if (!s) return reject(GONE) // gone, or befriended by another
  if (s.den) return reject(HIDING)
  if (!isUnlocked(rec, s.creature)) return reject(LOCKED)
  if (!s.grand && !readsTier(items, rec.identifiedSamples, s.rarity)) return reject(veiledHint(s.rarity)) // a Grand Hunt beast reads for everyone: anyone may offer it its bait (KJ, 29 Nov)
  if (!s.grand && !readsCreature(rec, s.creature)) return reject(researchHint(rec, s.creature))
  if (!s.grand && !readsTierPage(rec, s.creature, s.rarity)) return reject(tierHint(rec, s.creature, s.rarity))
  if (!s.grand && !befriendsTier(rec, s.creature, s.rarity)) return reject(tierHint(rec, s.creature, s.rarity))
  if (winded(rec)) return reject(WINDED_LINE)
  if ((rec.inventory.bait[baitId] ?? 0) < 1) return reject('No bait for it.')
  const def = creatures.find((c) => c.id === s.creature)
  const bait = itemById(baitId)
  if (!def || bait?.kind !== 'bait') return reject(`The ${creatureName(s.creature)} is not interested.`)
  // The wrong bait (17 Nov, KJ: "things can get messy"): another creature's bait is
  // used up and the creature reacts (wrongBait below). Not during guided onboarding, and a gilded or iridescent specimen
  // given the wrong tier is still just told what it takes.
  const foreign = bait.creature !== s.creature
  const guided = currentGoal(rec)?.guided === true
  const reaction = foreign ? reactionTo(s.creature, bait) : null // V1 4b: judged by its taste, not always wrong
  const wrong = reaction === 'wrong'
  if (!reaction && bait.creature !== s.creature) return reject(`The ${creatureName(s.creature)} is not interested.`)
  // The timing ring takes a few seconds and the creature keeps walking (KJ, 19 Nov: it wandered out of range mid-offer and the offer
  // failed): reach counts if it was in range at any point in the grace window before the tap.
  const d = reachTo(s, pos, now, world, seen)
  const reach = d === null ? 0 : d - bodyRadius(def, s.weightKg) // to its edge, so a big creature is not "out of reach" while touched
  if (reach > offerReachM(s) + SLACK_M + guidedSlack(rec)) {
    const refused = tooFar('Get closer to offer bait.')
    refused.debug = `offer refused: ${reach.toFixed(1)} m from its edge (${d?.toFixed(1)} m to centre), limit ${offerReachM(s)} m (you ${pos ? `${pos.x.toFixed(1)},${pos.z.toFixed(1)}` : 'unknown'}; seen ${seen ? `${seen.x.toFixed(1)},${seen.z.toFixed(1)}` : 'none'}; it is ${s.rarity} ${s.creature}, ${s.takenBy === null ? 'wild' : 'taken'}, ${s.fled ? 'fled' : 'not fled'})`
    return refused
  }
  // Its own bait in the wrong tier (a golden one only takes golden bait). The creature answers it like any other offer: a notice
  // alone was easy to miss, so nothing seemed to happen (KJ, 1 Dec). The bait is used up, except while guided (KJ, 15 Dec: the testers who like it
  // most asked for more punishment; wrong and cold bait were already eaten, this was the one refusal that kept it).
  if (!reaction && rarityOf(bait) !== s.rarity) {
    if (!guided) take(rec.inventory.bait, baitId, 1)
    s.reaction = { kind: 'shrug', at: now, by: rec.address, bait: baitId, coins: 0, wants: s.rarity }
    return accept(rec, [], [])
  }
  if (reaction === 'warm' || reaction === 'cold') return sniffOrIgnore(rec, s, baitId, reaction, now)
  if (wrong) {
    noteReaction(rec, s.creature, baitId, 'wrong')
    return wrongBait(rec, s, baitId, now, guided)
  }
  const events: GameEvent[] = []
  const notices: string[] = []
  logSighting(rec, s, world, events, notices, now)
  s.takenBy = rec.address
  s.tamedAt = now
  const treatSeconds = upgrades.filter((u) => u.kind === 'treats' && owns(rec, u.id)).reduce((n, u) => n + (u.seconds ?? 0), 0) // each tin adds its own
  const treats = treatSeconds > 0
  const homeTime = hasSanctuary(rec) ? spawnCfg.sanctuaryExtraSeconds ?? 0 : 0 // time to lead it home
  if (treats || homeTime > 0) s.followUntil = now + (spawnCfg.followSeconds + treatSeconds + homeTime) * 1000 // the Treat tin: it stays longer
  // The very first friend stays long enough for the scenes and the walk to Mr Quill (KJ, 26 Nov: it left mid-onboarding and the goal went back to foraging).
  if ((rec.loopsCompleted ?? 0) === 0) s.followUntil = now + Math.max(spawnCfg.firstFriendFollowSeconds ?? 0, spawnCfg.followSeconds + treatSeconds + homeTime) * 1000
  take(rec.inventory.bait, baitId, 1)
  setFavourite(rec, s.creature, baitId)
  advance(rec.creatures[s.creature], 'tamed')
  const tamedTiers = rec.creatures[s.creature].raritiesTamed ?? []
  if (!tamedTiers.includes(s.rarity)) rec.creatures[s.creature].raritiesTamed = [...tamedTiers, s.rarity]
  // A well-timed tap pays a little extra. Guineas only: quests and paid-quest credit never depend on it (it is the
  // client's word).
  const bonus = quality === '' ? 0 : economy.offer?.[quality] ?? 0
  rec.guineas += economy.rewards.tame + bonus
  // It moves into the Sanctuary (it still walks with its friend first); a Farewell releases it instead.
  rec.loopsCompleted = (rec.loopsCompleted ?? 0) + 1
  events.push({ verb: 'tame', creature: s.creature, count: 1, weightKg: s.weightKg, rarity: s.rarity })
  return accept(rec, events, notices) // no words: the eating, the fanfare, the purse and the new name over its head say it (KJ, 26 Nov)
}

// V1 phase 4b: what the creature has taught this player about an ingredient, kept on its research page (the page's bait ledger and clues).
function noteReaction(rec: PlayerRecord, creature: CreatureId, baitId: string, reaction: 'warm' | 'cold' | 'wrong') {
  const page = rec.research?.[creature] ?? { sketches: 0 }
  rec.research = { ...(rec.research ?? {}), [creature]: { ...page, bait: { ...(page.bait ?? {}), [baitId]: reaction } } }
}
// Its favourite is confirmed by it taking the bait (the lowest tier's row wins, so a gilded find does not displace it).
function setFavourite(rec: PlayerRecord, creature: CreatureId, baitId: string) {
  const page = rec.research?.[creature] ?? { sketches: 0 }
  if (!page.favourite) rec.research = { ...(rec.research ?? {}), [creature]: { ...page, favourite: baitId } }
}
// A warm or cold reaction keeps the item and puts that creature on a short cooldown for this player (in memory: it is a pacing rule,
// not progress).
const reactedAt = new WeakMap<Spawn, Map<string, number>>()
function sniffOrIgnore(rec: PlayerRecord, s: Spawn, baitId: string, reaction: 'warm' | 'cold', now: number): IntentResult {
  const name = creatureName(s.creature)
  const last = reactedAt.get(s)?.get(rec.address) ?? 0
  if (now - last < tasteConfig.cooldownSeconds * 1000) return reject(tasteConfig.lines.cooling.replace('{name}', name))
  const per = reactedAt.get(s) ?? new Map<string, number>()
  per.set(rec.address, now)
  reactedAt.set(s, per)
  noteReaction(rec, s.creature, baitId, reaction)
  if (reaction === 'warm' && s.expiresAt > now && !s.den) {
    // Warmer has to mean something (KJ, 25 Nov: "I get nothing out of it, nor lose anything"): it likes the smell, so it lingers.
    s.expiresAt = Math.min(s.expiresAt + (tasteConfig.warmStaySeconds ?? 25) * 1000, s.spawnedAt + spawnCfg.despawnSeconds * 2000)
  }
  // A refused offer is eaten anyway: cold (KJ, 25 Nov) and warm too (KJ, 15 Dec: "close but not right"), except a warm one while guided.
  if (reaction === 'cold' || currentGoal(rec)?.guided !== true) take(rec.inventory.bait, baitId, 1)
  // A cold reaction can turn into a real swat (KJ, 26 Nov): the visible swat must cost what it looks like it costs. Never during guided onboarding.
  const swat = reaction === 'cold' && currentGoal(rec)?.guided !== true && seededRand(`${s.id}:${rec.address}:${now}:cold`)() < (tasteConfig.coldSwatChance ?? 0)
  const stung = swat ? Math.min(rec.guineas, spawnCfg.wrongBait?.swatGuineas ?? 0) : 0
  if (swat) {
    loseHeart(rec)
    rec.guineas -= stung // the same sting as a wrong-bait swat
  }
  s.reaction = { kind: swat ? 'swat' : reaction, at: now, by: rec.address, bait: baitId, coins: -stung } // the client acts it out and shows the result card
  return accept(rec, [], [])
}

// The wrong bait is used up. Then, by weight (spawn.json wrongBait): it bolts (it walks out of the grounds, though a
// player can still turn it back with the right bait while it heads for the forest), or it swats the jar and your
// purse: a few Guineas lost. Seeded, so the outcome is the same however often it is replayed.
function wrongBait(rec: PlayerRecord, s: Spawn, baitId: string, now: number, free = false): IntentResult {
  const cfgW = spawnCfg.wrongBait ?? { flee: 60, swat: 40, swatGuineas: 4 }
  take(rec.inventory.bait, baitId, 1)
  // A reaction picked by weight (KJ, 18 Nov: more random, playful reactions). Seeded, so the outcome is the same however often it is replayed.
  const rand = seededRand(`${s.id}:${rec.address}:${now}`)
  // Tension (KJ, 25 Nov: nothing felt at risk): every wrong offer to the same creature makes it warier. The shrugs and gifts fade and the bolt grows likelier, so the third guess is a real gamble.
  const wary = free ? 0 : s.wrongs ?? 0
  if (!free) s.wrongs = wary + 1
  // With hearts on, bait it hates is always answered with a swat, so the danger is certain (KJ, 30 Nov: spammed bad bait and took no
  // damage; a swat was under half of the outcomes). Before hearts arrive, or with them
  // switched off, the mixed outcomes apply, less the swat while hearts are still to come: a swat that costs no heart reads as a fault.
  const kinds: ['flee' | 'swat' | 'shrug' | 'gift', number][] = free ? [['shrug', 1]] : heartsLive(rec) ? [['swat', 1]] : [['flee', cfgW.flee + 40 * wary], ['swat', features.on.health ? 0 : cfgW.swat], ['shrug', (cfgW.shrug ?? 0) / (1 + wary * 2)], ['gift', wary > 0 ? 0 : cfgW.gift ?? 0]]
  let x = rand() * kinds.reduce((n, k) => n + k[1], 0)
  let kind: 'flee' | 'swat' | 'shrug' | 'gift' = 'flee'
  for (const [k, w] of kinds) {
    x -= w
    if (x <= 0) {
      kind = k
      break
    }
  }
  const lost = kind === 'swat' ? Math.min(rec.guineas, cfgW.swatGuineas) : 0
  const gift = kind === 'gift' ? cfgW.giftGuineas ?? 0 : 0
  s.reaction = { kind, at: now, by: rec.address, bait: baitId, coins: gift - lost } // onboarding's wrong offers are free (KJ, 25 Nov): a shrug, no sting, no loss, no bolting
  if (kind === 'flee' || kind === 'swat') {
    s.expiresAt = now // it recoils and runs for the forest (KJ, 25 Nov: it should actually run off); the right bait can still turn it back while it goes
    s.fled = true
  }
  rec.guineas += gift - lost
  if (kind === 'swat' && !free) loseHeart(rec) // it really hurts (KJ, 25 Nov)
  return accept(rec, [], []) // no banner: the creature acts it out and the result card shows what it cost (ui/offerresult.tsx)
}

function sellSample(rec: PlayerRecord, sampleId: string, count: number): IntentResult {
  const item = itemById(sampleId)
  if (!isCount(count) || item?.kind !== 'sample' || !item.creature || item.sellPrice === undefined) return reject()
  if ((rec.inventory.samples[sampleId] ?? 0) < count) return reject('You do not have that many.')
  if (!(rec.identifiedSamples ?? []).includes(sampleId)) return reject('Identify it in the library first.')
  take(rec.inventory.samples, sampleId, count)
  rec.guineas += item.sellPrice * count
  return accept(rec, [event('sell', item.creature, count)], []) // the purse pops: no banner
}

// Foraged bait sold back to the Quartermaster (KJ, 24 Nov: nothing else to do with a spare plant). Guineas only; never counts toward a goal.
function sellBait(rec: PlayerRecord, baitId: string, count: number): IntentResult {
  const item = itemById(baitId)
  if (!isCount(count) || item?.kind !== 'bait' || item.sellPrice === undefined) return reject()
  if ((rec.inventory.bait[baitId] ?? 0) < count) return reject('You do not have that many.')
  // The guided steps need what you carry: never the last of a creature's food, nor the last bait of all (KJ, 30 Nov: selling spares is allowed).
  if (guided(rec)) {
    const bait = Object.values(rec.inventory.bait).reduce((a, b) => a + b, 0)
    if (bait <= count || (item.creature && (rec.inventory.bait[baitId] ?? 0) <= count)) return reject('Keep hold of that for now.')
  }
  take(rec.inventory.bait, baitId, count)
  rec.guineas += item.sellPrice * count
  return accept(rec, [], []) // the purse pops: no banner
}

function buyBait(rec: PlayerRecord, baitId: string, count: number): IntentResult {
  const item = itemById(baitId)
  if (!isCount(count) || item?.kind !== 'bait' || !item.creature || item.buyPrice === undefined) return reject()
  if (!isUnlocked(rec, item.creature)) return reject(LOCKED)
  if (!reached(rec, item.creature, 'identified')) return reject(`Hand in a ${creatureName(item.creature)} sample first.`)
  if (carried(rec) + count > carryLimitOf(rec)) return reject(SATCHEL_FULL)
  const cost = item.buyPrice * count
  if (rec.guineas < cost) return reject('Not enough Guineas.')
  rec.guineas -= cost
  rec.inventory.bait[baitId] = (rec.inventory.bait[baitId] ?? 0) + count
  return accept(rec, [event('bait', item.creature, count)], [`Bought ${count} ${item.name}.`])
}

// Upgrades are bought once each, in order: a satchel size appears once the one before it is owned.
function buyUpgrade(rec: PlayerRecord, upgradeId: string, now: number): IntentResult {
  const u = upgradeById(upgradeId)
  if (!u) return reject()
  if (owns(rec, u.id)) return reject('You already have that.')
  if (!forSale(rec).includes(u)) return reject(`Buy the ${upgradeById(u.requires ?? '')?.name ?? 'one before it'} first.`)
  if (rec.guineas < u.price) return reject('Not enough Guineas.')
  rec.guineas -= u.price
  rec.upgrades = [...(rec.upgrades ?? []), u.id]
  const events = u.kind === 'sanctuary' ? [event('upgrade', 'any'), event('build', 'any')] : [event('upgrade', 'any')]
  return accept(rec, events, [boughtLine(u, rec)])
}

// Light or hide the lantern upgrade. Its owner only; the server tells everyone who has one lit.
function toggleLantern(rec: PlayerRecord, on: boolean): IntentResult {
  if (!lanternOf(rec)) return reject('Buy a lantern at the counter first.')
  if (lanternLit(rec) === on) return { ok: true, changed: false, events: [], notices: [], unlocked: [] }
  if (on) delete rec.lanternOff
  else rec.lanternOff = true
  return accept(rec, [], []) // the lamp on the screen shows it
}

// ---------- Tracking: searching a hiding creature's spots (shared/tracking.ts) ----------
// Anyone can search. The right spot: it bursts out and starts its walk now, for everyone. A wrong one: it bolts on to
// the next waypoint of its trail (a new den, its trail starting from the old one), up to tracking.maxBolts times;
// after that a wrong spot is just empty.
function search(rec: PlayerRecord, spawnId: string, spot: number, world: World, now: number, pos: PlayerPos): IntentResult {
  const s = world.spawns.get(spawnId)
  const d = s?.den
  if (!s || !d || s.takenBy !== null) return reject('Nothing hides there now.')
  if (!Number.isInteger(spot) || spot < 0 || spot >= d.spots.length) return reject()
  const at = d.spots[spot]
  const closedS = lockedWildAt(rec, at.x, at.z)
  if (closedS) return reject(gateText(wildsConfig.gates.refused, closedS))
  const def = creatures.find((c) => c.id === s.creature)
  // To the spot's edge, as the screen's tap reach is: a Grand Hunt beast's spots are metres wide (KJ, 27 Nov: "out of range").
  const edge = pos ? Math.hypot(at.x - pos.x, at.z - pos.z) - (def ? spotWidth(Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * scaleForWeight(def, s.weightKg), spot) / 2 : 0) : 0
  if (edge > tracking.searchReachM + SLACK_M) {
    const refused = tooFar('Get closer to search it.')
    refused.debug = `search refused: ${edge.toFixed(1)} m from the spot's edge, limit ${tracking.searchReachM} m`
    return refused
  }
  if (spot === d.right) {
    s.emergedFrom = at
    delete s.den
    delete s.hiddenUntil
    s.spawnedAt = now
    // It sets off from the waypoint it hid at. Starting every one at the path's beginning put the server's creature tens of metres from
    // the one on screen after a bolt, and offers right beside it were refused (KJ, 30 Nov: "lots of get closer").
    const route = paths.find((p) => p.id === s.pathId)
    if (route && def) s.startS = secondsToWaypoint(route, def.walkSpeed, def.pauseSeconds, d.waypoint)
    s.expiresAt = now + (s.grand ? grandHunt.foundSeconds : spawnCfg.despawnSeconds) * 1000
    const notices: string[] = [] // no line for the find itself (KJ, 30 Nov: a box under the Photograph button): it steps out in plain view, with its own prompt
    // A find while their companion follows keeps it with them a little longer (it loves the hunt).
    const bonus = (companion.hunt?.bonusSeconds ?? 0) * 1000
    let kept = 0
    for (const c of world.spawns.values()) {
      if (bonus <= 0 || c.takenBy?.toLowerCase() !== rec.address.toLowerCase() || now >= followEndsAt(c)) continue
      c.followUntil = followEndsAt(c) + bonus
      kept++
    }
    if (kept > 0) notices.push(`Companion${kept > 1 ? 's' : ''} +${bonus / 1000}s`) // one line (13 Nov: it said "Your Bigfoot" twice)
    return accept(rec, [], notices)
  }
  // Guided onboarding: a wrong spot is just empty (it never bolts), so a new player's first find stays a few taps.
  if (d.bolts >= tracking.maxBolts || currentGoal(rec)?.guided) return accept(rec, [], ['Nothing there.'])
  const path = paths.find((p) => p.id === s.pathId)
  if (!path) return reject()
  const centre = { x: path.points[d.waypoint][0], z: path.points[d.waypoint][1] }
  s.den = { ...makeDen(path, d.waypoint + 1, centre, Math.random, lawnCentre, worldRect, [centre, ...denCentres([...world.spawns.values()].filter((o) => o.id !== s.id))]), bolts: d.bolts + 1 }
  return accept(rec, [], ['It ran away! Follow the new tracks.'])
}

// ---------- The Sanctuary: leading companions home, taking residents for walks (shared/sanctuary.ts) ----------
// In this player's own pen (the one the server gave them). No server position (a phone): trust the client.
const penOf = (rec: PlayerRecord, world: World) => world.pens.get(rec.address.toLowerCase())
const inOwnPen = (rec: PlayerRecord, world: World, pos: PlayerPos) => !pos || insidePen(penOf(rec, world), pos, SLACK_M)

// Led into the pen: a befriended creature moves in (KJ, 13 Nov: keeping is a choice, and the player takes it there);
// a resident out for a walk goes back in. Either way the walk ends here.
function settleCompanion(rec: PlayerRecord, spawnId: string, world: World, now: number, pos: PlayerPos): IntentResult {
  const s = ownCompanion(rec, spawnId, world, now)
  if (typeof s === 'string') return reject(s)
  if (!hasSanctuary(rec)) return reject('Build a Sanctuary first.')
  // All eight pens taken (audit, 14 Dec, the stress test): the friend moves in from wherever you are, so nobody is stuck.
  if (penOf(rec, world) !== undefined && !inOwnPen(rec, world, pos)) return reject('Lead it into your Sanctuary.')
  const name = creatureName(s.creature)
  if (s.fromResident) {
    s.followUntil = now
    return accept(rec, [], [`Your ${name} is home.`])
  }
  const r = addResident(rec, s, now)
  if (!r) return reject(`Sanctuary full (${capacityOf(rec)}).`)
  s.fromResident = r.id
  s.followUntil = now
  let gift = 0
  if (!rec.welcomeGrant) {
    rec.welcomeGrant = true
    gift = sanctuary.welcomeGrant ?? 0
    rec.guineas += gift
  }
  return accept(rec, [event('settle', s.creature)], [`Your ${name} now lives in your Sanctuary.${gift > 0 ? ` A welcome gift: +${gift} Guineas.` : ''}${!r.mutation && sanctuary.settleHint ? ` ${sanctuary.settleHint}` : ''}`])
}

// A resident comes out with its friend as a companion: it follows, hunts, forages and dances like a newly befriended
// one, and goes back in when led home or when its walk ends. One companion at a time.
let walks = 0
// Back to the wild, with the same parting gift as a Farewell. One that is out for a walk leaves from where it is.
function release(rec: PlayerRecord, residentId: string, world: World, now: number): IntentResult {
  const r = removeResident(rec, residentId)
  if (!r) return reject('It is not in your Sanctuary.')
  for (const s of world.spawns.values()) {
    if (s.fromResident !== residentId || s.takenBy?.toLowerCase() !== rec.address.toLowerCase()) continue
    s.followUntil = now
    s.farewell = true
  }
  rec.guineas += companion.farewell.guineas
  stamp(rec, 'farewell', r.creature)
  return accept(rec, [event('companion', r.creature)], [`Your ${creatureName(r.creature)} returns to the wild. +${companion.farewell.guineas} Guineas.`])
}

// A polaroid of one of your residents for the album (shared/album.ts). It pays nothing, so the viewfinder's stars are simply kept (best of each).
function snap(rec: PlayerRecord, residentId: string, starsIn: number): IntentResult {
  const r = (rec.residents ?? []).find((x) => x.id === residentId)
  if (!r) return reject()
  const stars = Math.max(1, Math.min(3, Math.round(starsIn) || 1))
  for (const look of looksOf(r)) rec.album = { ...(rec.album ?? {}), [albumKey(r.creature, look)]: Math.max(albumStars(rec, r.creature, look), stars) }
  return accept(rec, [], [])
}

function walkResident(rec: PlayerRecord, residentId: string, world: World, now: number): IntentResult {
  const r = (rec.residents ?? []).find((x) => x.id === residentId)
  const pen = penAt(penOf(rec, world))
  if (!r) return reject()
  if (!pen) return reject('Every Sanctuary is full. Yours opens when one is free.')
  const me = rec.address.toLowerCase()
  for (const s of world.spawns.values()) {
    if (s.takenBy?.toLowerCase() === me && s.tamedAt !== null && now < followEndsAt(s)) return reject('One companion at a time.')
  }
  const id = `walk${++walks}-${now}`
  world.spawns.set(id, {
    id,
    creature: r.creature,
    rarity: r.rarity,
    weightKg: r.weightKg,
    position: { x: pen.x, y: 0, z: pen.z },
    pathId: paths[0].id,
    spawnedAt: now,
    expiresAt: now,
    takenBy: rec.address,
    tamedAt: now,
    emergedFrom: { x: pen.x, z: pen.z },
    fromResident: r.id,
    mutation: r.mutation
  })
  world.sightedBy.set(id, new Set())
  const look = mutationById(r.mutation)?.name
  return accept(rec, [], [`${look ? `${look} ` : ''}${creatureName(r.creature)} is out for a walk.`])
}

// ---------- Together (13 Nov, KJ: why is it better with friends?) ----------
// Admiring another player's Sanctuary pays both of them, once per Sanctuary per UTC day. Not your own.
export function admireSanctuary(admirer: PlayerRecord, owner: PlayerRecord, now: number): IntentResult {
  const pay = sanctuary.admireGuineas ?? 0
  const who = owner.address.toLowerCase()
  if (who === admirer.address.toLowerCase()) return reject()
  if ((owner.residents ?? []).length === 0) return reject('Nothing to see yet: no creatures live here.')
  const today = new Date(now).toISOString().slice(0, 10)
  const seen = admirer.admired?.day === today ? admirer.admired.who : []
  if (seen.includes(who)) return reject('Admired today already.')
  admirer.admired = { day: today, who: [...seen, who] }
  admirer.guineas += pay
  owner.guineas += pay
  return accept(admirer, [], [`You admire the Sanctuary. +${pay} Guineas for you, and for its keeper.`])
}

// The hunting party: a scholar nearby when someone finds or befriends a creature gets a share of it (a find also
// logs it for them, done by the caller with a sight). One animal, one tamer still holds: the creature is not shared.
export function partyShare(rec: PlayerRecord, kind: 'find' | 'befriend', creature: string): string {
  const party = spawnCfg.party
  const pay = kind === 'find' ? party?.findGuineas ?? 0 : party?.befriendGuineas ?? 0
  rec.guineas += pay
  return kind === 'find' ? `Hunting party: you were there for the ${creatureName(creature)}! +${pay} Guineas.` : `Hunting party: you helped befriend the ${creatureName(creature)}. +${pay} Guineas.`
}

// ---------- Companion: the befriended creature while it follows (shared/companion.ts) ----------
// Each action once per befriend, only by its tamer, only while it still follows them.

function ownCompanion(rec: PlayerRecord, spawnId: string, world: World, now: number): Spawn | string {
  const s = followingSpawn(world, spawnId, now)
  if (!s) return 'It has already headed home.'
  if (s.takenBy?.toLowerCase() !== rec.address.toLowerCase()) return 'Only its friend can ask that.'
  if (world.encounters.has(s.id)) return 'Not while it is busy with the others.'
  return s
}

// It trots a few metres off and turns up a sample of its own kind, with better rare odds than the grounds. Only its
// tamer sees and collects it. Placed from the server's position for the tamer, or the client's for phones (the
// server never gets one for them); kept on the lawn either way.
function forage(rec: PlayerRecord, spawnId: string, world: World, now: number, near: { x: number; z: number }): IntentResult {
  const s = ownCompanion(rec, spawnId, world, now)
  if (typeof s === 'string') return reject(s)
  if (s.forage) return reject('It has already found food for you.')
  const rand = seededRand(`${s.id}:${now}`)
  const rarity = rollRarity(companion.forage.rarityWeights, rand)
  const sample = items.find((i) => i.kind === 'sample' && i.creature === s.creature && rarityOf(i) === rarity) ?? items.find((i) => i.kind === 'sample' && i.creature === s.creature)
  if (!sample) return reject()
  const angle = rand() * Math.PI * 2
  const [x0, z0, x1, z1] = site.grounds
  const { x, z } = outOfPens({ x: Math.min(x1 - 1, Math.max(x0 + 1, near.x + Math.cos(angle) * companion.forage.distanceM)), z: Math.min(z1 - 1, Math.max(z0 + 1, near.z + Math.sin(angle) * companion.forage.distanceM)) })
  const id = `f-${s.id}`
  world.pickups.set(id, { id, sampleId: sample.id, position: { x, y: 0, z }, expiresAt: Math.max(followEndsAt(s), now + 60_000), collectedBy: new Set(), ownedBy: rec.address })
  s.forage = { x, z, at: now }
  return accept(rec, [event('companion', s.creature)], [`Your ${creatureName(s.creature)} sniffs something out. Go and see!`])
}

// Showing a friend to the Librarian (KJ, 17 Nov: "I wasn't able to give my bigfoot to the librarian"): he catalogues the
// species, once. A keepsake point for the field guide and a few Guineas; the friend stays at their heels.
function present(rec: PlayerRecord, spawnId: string, world: World, now: number): IntentResult {
  const home = residentToShow(rec)
  if (home && home.id === spawnId) { // told of at the desk, from the Sanctuary: spawnId is the resident's id
    const pay = record(rec, home.creature, home.rarity)
    return accept(rec, [{ ...event('present', home.creature), rarity: home.rarity }], [`The Librarian records your ${creatureName(home.creature)}.${pay > 0 ? ` +${pay} Guineas.` : ''} A new page for your field guide.`])
  }
  const s = ownCompanion(rec, spawnId, world, now)
  if (typeof s === 'string') return reject(s)
  if (followEndsAt(s) - now < 3000) return reject(`Your ${creatureName(s.creature)} is already on its way home.`)
  // Every friend goes to the Librarian (KJ, 17 Nov: it is the flow we teach); only a first page pays.
  const first = (rec.stamps?.[stampKey('presented', presentedSubject(s.creature, s.rarity))] ?? 0) === 0
  const pay = record(rec, s.creature, s.rarity)
  // Once it is in the catalogue it heads home, out of the Academy by the door (the client walks it through doors). A
  // resident out for a walk keeps following: it still has to go back to its pen.
  const leaves = !s.fromResident
  if (leaves) s.followUntil = now
  return accept(rec, [{ ...event('present', s.creature), rarity: s.rarity }], [`The Librarian ${first ? 'records' : 'greets'} your ${creatureName(s.creature)}.${pay > 0 ? ` +${pay} Guineas.` : ''}${first ? ' A new page for your field guide.' : ''}${leaves ? ' It wanders home.' : ''}`])
}

// Mr Quill enters it in the catalogue: only a first page pays. Returns the pay.
function record(rec: PlayerRecord, creature: CreatureId, rarity: Rarity): number {
  const first = (rec.stamps?.[stampKey('presented', presentedSubject(creature, rarity))] ?? 0) === 0
  const pay = first ? (companion.present?.guineas ?? 0) : 0
  stamp(rec, 'presented', presentedSubject(creature, rarity))
  rec.guineas += pay
  return pay
}

// It says goodbye and heads home now: a few Guineas and a keepsake stamp in the field guide.
function farewell(rec: PlayerRecord, spawnId: string, world: World, now: number): IntentResult {
  const s = ownCompanion(rec, spawnId, world, now)
  if (typeof s === 'string') return reject(s)
  s.followUntil = now
  s.farewell = true
  rec.guineas += companion.farewell.guineas
  stamp(rec, 'farewell', s.creature)
  const released = releaseResident(rec, s) // back to the wild, not to the Sanctuary
  return accept(rec, [event('companion', s.creature)], [`Your ${creatureName(s.creature)} waves goodbye${released ? ' and returns to the wild' : ''}. +${companion.farewell.guineas} Guineas. A small gift for your field guide.`])
}

// The tamer starts their companion's encounter; it keeps following until the pose is over.
function startEncounter(rec: PlayerRecord, spawnId: string, encounterId: string, world: World, now: number): IntentResult {
  const s = ownCompanion(rec, spawnId, world, now)
  if (typeof s === 'string') return reject(s)
  const def = encounterById(encounterId)
  if (!def || def.id !== encounterFor(s.creature)?.id) return reject('That is not its party trick.')
  if (s.encountered) return reject('It is tired out.')
  const t = encounterTimes(def, now)
  world.encounters.set(s.id, { spawnId: s.id, encounterId: def.id, creature: s.creature, host: rec.address, ...t, joined: [rec.address] })
  s.encountered = true
  s.followUntil = Math.max(followEndsAt(s), t.endsAt + 2000)
  return accept(rec, [event('companion', s.creature)], [`Your ${creatureName(s.creature)} ${def.invite.replace(/ Join in\.$/, '')} Scholars nearby can join in.`])
}

// Anyone (tamer included) can join while the group is gathering or performing, within range of the creature.
function joinEncounter(rec: PlayerRecord, spawnId: string, world: World, now: number, pos: PlayerPos): IntentResult {
  const enc = world.encounters.get(spawnId)
  const def = enc && encounterById(enc.encounterId)
  if (!enc || !def) return reject('It is over.')
  const phase = encounterPhase(enc, now)
  if (phase !== 'gather' && phase !== 'perform') return reject('Too late to join this one.')
  if (enc.joined.some((a) => a.toLowerCase() === rec.address.toLowerCase())) return reject()
  const at = world.followers.get(spawnId)
  if (pos && at && Math.hypot(at.x - pos.x, at.z - pos.z) > def.rangeM + SLACK_M) return tooFar('Get closer to join in.')
  enc.joined.push(rec.address)
  return accept(rec, [], [phase === 'gather' ? 'You are in! Get ready.' : 'You are in!'])
}

// Paid by the server to each scholar who took part, once the encounter ends.
export function rewardEncounter(rec: PlayerRecord, enc: LiveEncounter, nameOf: (address: string) => string | null = () => null): IntentResult {
  const def = encounterById(enc.encounterId)
  if (!def) return reject()
  const paid = encounterReward(def, enc.joined.length)
  rec.guineas += paid
  stamp(rec, def.id, enc.creature)
  const company = enc.joined.filter((a) => a.toLowerCase() !== rec.address.toLowerCase()).map((a) => ({ address: a, name: nameOf(a) ?? '' }))
  rec.groupPhotos = withGroupPhoto(rec.groupPhotos ?? [], { creature: enc.creature, encounterId: def.id, at: enc.poseAt, with: company.slice(0, 8) })
  const others = enc.joined.length - 1
  const crowd = others > 0 ? ` with ${others} other scholar${others === 1 ? '' : 's'}` : ''
  return accept(rec, [], [`${def.stamp} the ${creatureName(enc.creature)}${crowd}!`])
}

function stamp(rec: PlayerRecord, kind: string, creature: CreatureId) {
  const key = stampKey(kind, creature)
  rec.stamps = { ...(rec.stamps ?? {}), [key]: (rec.stamps?.[key] ?? 0) + 1 }
}

// The same numbers for the same seed: rules stay pure, and a forage find is reproducible in tests.
function seededRand(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  let x = (h >>> 0) % 2147483647 || 1
  return () => (x = (x * 16807) % 2147483647) / 2147483647
}

// ---------- Helpers ----------

// A wild creature walking out after its time is up: still visible, so it can still be sighted (playtest 11 Nov:
// refusing it was frustrating), but no longer offered bait.
function leavingSpawn(world: World, spawnId: string, now: number): Spawn | null {
  const s = world.spawns.get(spawnId)
  const m = s && spawnMotion(s, creatures, paths)
  return s && m && s.takenBy === null && now >= s.expiresAt && now < leavesAt(m) ? s : null
}

function liveSpawn(world: World, spawnId: string, now: number): Spawn | null {
  const s = world.spawns.get(spawnId)
  return s && now < s.expiresAt && s.takenBy === null ? s : null
}

// Distance from the player to where the creature is at `now` (it walks its path). Null if either is unknown.
// A tamed creature that is still following its tamer; it can be sighted but not offered to.
function followingSpawn(world: World, spawnId: string, now: number): Spawn | null {
  const s = world.spawns.get(spawnId)
  return s && s.takenBy !== null && s.tamedAt !== null && now < followEndsAt(s) ? s : null
}

// Distance from the player to the creature at `now`: on its path, or at its tamer's heels. Null if it cannot be
// measured (no server position for the player, or for a phone tamer the follower is with): the check is skipped.
// A creature stands still while a scholar offers it bait or sketches it (KJ, 25 Nov: it walked off mid-interaction and the server refused for
// distance). The hold is a [from, to] interval on the spawn that shared/motion.ts skips, so server and every client compute the same stillness; it
// only ever grows, so earlier positions stay computable. Each request holds HOLD_MS more (clients re-ask while the interaction runs), at most
// HOLD_TOTAL_MS per creature so nobody can pin one for good. Returns true if the spawn changed.
const SCENE_STAMP_CAP = 200
const HOLD_MS = 12_000
const HOLD_TOTAL_MS = 90_000
export function holdSpawn(world: World, spawnId: string, on: boolean, pos: PlayerPos, now: number, by?: string): boolean {
  const s = world.spawns.get(spawnId)
  if (!s || s.takenBy !== null || s.den || now >= s.expiresAt) return false
  const holds = s.holds ?? []
  const last = holds[holds.length - 1]
  if (!on) {
    if (!last || last[1] <= now) return false
    if (by !== undefined && s.heldBy !== undefined && s.heldBy !== by) return false // someone else's hold: it runs out by itself
    const was = last[1]
    last[1] = Math.max(last[0], now)
    s.expiresAt = Math.max(now, s.expiresAt - (was - last[1])) // the unused part of the hold is given back
    s.holds = holds
    return true
  }
  const used = holds.reduce((n, [a, b]) => n + (b - a), 0)
  if (used >= HOLD_TOTAL_MS || holds.length >= 24) return false
  const m = spawnMotion(s, creatures, paths)
  const at = m ? poseAt(m, now) : null
  if (pos && at && Math.hypot(at.x - pos.x, at.z - pos.z) > spawnCfg.offerRangeM * 3 + 10) return false // only someone close can pin it
  // A hold also pushes its expiry back by the time it adds (KJ, 25 Nov, phone: a creature near the end of its stay still walked off
  // mid-offer). The path clock stops while held, so the creature simply waits; it leaves only after the scholar has let go.
  const covered = last && last[1] > now ? last[1] : now
  const end = now + HOLD_MS
  if (last && last[1] >= now - 400) last[1] = Math.max(last[1], end)
  else holds.push([now, end])
  if (end > covered) s.expiresAt += end - covered
  s.holds = holds
  if (by !== undefined) s.heldBy = by
  return true
}

// The closest it has been to the player over the grace window (a wild creature keeps walking while the player taps, traces or draws; once
// tamed it follows, so only now counts). Reach counts if it was in range at any point in the window.
function nearestRecently(s: Spawn, pos: PlayerPos, now: number, world: World): number | null {
  const d0 = distanceTo(s, pos, now, world)
  if (d0 === null || s.takenBy !== null) return d0
  let best = d0
  for (let t = 1000; t <= OFFER_GRACE_MS; t += 1000) best = Math.min(best, distanceTo(s, pos, now - t, world) ?? best)
  return best
}
// Reach is to a creature's edge, not its middle: this is how far apart the two are.
function girth(s: Spawn): number {
  const def = creatures.find((c) => c.id === s.creature)
  return def ? bodyRadius(def, s.weightKg) : 0
}
// A creature is not always drawn on its path: a shy one backs away on that player's screen only, so measuring to the path refused offers made
// right beside it (KJ, 26-27 Nov: "out of range"). Where the player saw it counts too, as long as that is near enough to the path to be true.
// 15 Dec playtest: an offer was refused six times at 9.4 m while the client, measuring to where it drew the creature, said it was in reach (the drawn spot was further than 25 m from the path, so it was ignored): the leash is wider, and the debug line prints both spots.
const SEEN_LEASH_M = 35
function reachTo(s: Spawn, pos: PlayerPos, now: number, world: World, seen?: PlayerPos): number | null {
  const d = nearestRecently(s, pos, now, world)
  if (d === null || !pos || !seen) return d
  const drift = nearestRecently(s, seen, now, world)
  return drift === null || drift > SEEN_LEASH_M ? d : Math.min(d, Math.hypot(seen.x - pos.x, seen.z - pos.z))
}
function distanceTo(s: Spawn, pos: PlayerPos, now: number, world: World): number | null {
  if (!pos) return null
  if (s.takenBy !== null) {
    const at = world.followers.get(s.id)
    return at ? Math.hypot(at.x - pos.x, at.z - pos.z) : null
  }
  const m = spawnMotion(s, creatures, paths)
  if (!m) return null
  const pose = poseAt(m, now)
  return Math.hypot(pose.x - pos.x, pose.z - pos.z)
}

// Everything in the satchel: bait and samples share one limit (economy.carryLimit plus satchel upgrades).
const carried = (rec: PlayerRecord) =>
  Object.values(rec.inventory.bait).reduce((a, b) => a + b, 0) + Object.values(rec.inventory.samples).reduce((a, b) => a + b, 0)

// Marks the sighting before anything else so a second tap on the same spawn is a no-op. Returns false if already logged.
// Returns the Guineas paid, or null if this player had already logged this spawn.
function logSighting(rec: PlayerRecord, s: Spawn, world: World, events: GameEvent[], notices: string[], now: number): number | null {
  let seen = world.sightedBy.get(s.id)
  if (!seen) world.sightedBy.set(s.id, (seen = new Set()))
  if (seen.has(rec.address)) return null
  seen.add(rec.address)
  const p = rec.creatures[s.creature]
  p.sightings += 1
  advance(p, 'sighted')
  if (s.cond?.some((c) => !(p.seenWhen ?? []).includes(c))) p.seenWhen = [...new Set([...(p.seenWhen ?? []), ...s.cond])] // it teaches the player when it appears
  if (s.mark && !(p.marksSeen ?? []).includes(s.mark)) p.marksSeen = [...(p.marksSeen ?? []), s.mark]
  if (p.bestWeightKg === null || s.weightKg > p.bestWeightKg) p.bestWeightKg = s.weightKg
  const tiers = p.raritiesSeen ?? []
  if (!tiers.includes(s.rarity)) {
    p.raritiesSeen = [...tiers, s.rarity]
  }
  // First find of the day: the first sighting each UTC day pays more, a reason to come back tomorrow.
  const today = new Date(now).toISOString().slice(0, 10)
  let paid = economy.rewards.sighting
  if (rec.firstFindDay !== today) {
    rec.firstFindDay = today
    paid *= economy.firstFindMultiplier
  }
  rec.guineas += paid
  events.push({ verb: 'sight', creature: s.creature, count: 1, weightKg: s.weightKg, rarity: s.rarity })
  return paid
}

// ---------- Goal track ----------

// Counts this intent's events toward the player's current goal. Finishing it pays its reward at once (no claim
// step: the track should flow) and names the next goal.
function progressGoal(rec: PlayerRecord, g: GoalDef | undefined, events: GameEvent[], notices: string[]) {
  if (!g) return
  const add = events.filter((e) => goalCounts(g, e)).reduce((n, e) => n + e.count, 0)
  if (add === 0) return
  const state = rec.goals ?? { done: [], progress: null }
  const count = cumulativeSight(g) ? goalCount(rec, g) : goalCount(rec, g) + add // a cumulative goal's count is the sighting tally, already updated
  if (count < g.count) {
    rec.goals = { ...state, progress: { id: g.id, count } }
    return
  }
  finishGoal(rec, g)
  // The same events may also be the next step (KJ, 25 Nov: befriending a gilded Bigfoot logged it, finished "Find a gilded creature", and then asked
  // for a second gilded befriend). What the player just did counts for every step it satisfies, in order.
  const next = currentGoal(rec)
  if (next && next.id !== g.id && !next.guided) progressGoal(rec, next, events, notices)
}

function finishGoal(rec: PlayerRecord, g: GoalDef) {
  const state = rec.goals ?? { done: [], progress: null }
  rec.goals = { done: [...state.done, g.id], progress: null }
  rec.guineas += g.reward.guineas
  // No banner: the goal card flashes "Done" and the purse pops with the pay (KJ, 27 Nov).
}

// Guided steps the record already shows done are completed as they come up (goals.ts achieved), so the next step
// follows what the player did, not the order we expected.
// Returns how many it completed.
export function settleGoals(rec: PlayerRecord): number {
  for (let i = 0; i < 10; i++) {
    pinGoal(rec)
    const g = currentGoal(rec)
    if (!g || !achieved(g, rec)) return i
    finishGoal(rec, g)
  }
  return 10
}

// ---------- Quests (module 4) ----------

// Counts this intent's events toward the player's board for this week. Returns the quests it completed.
export function progressQuests(rec: PlayerRecord, events: GameEvent[], now: number, withOthers: boolean): QuestDef[] {
  const week = isoWeekKey(now)
  const done: QuestDef[] = []
  for (const q of boardFor(week, rec)) {
    const add = events.filter((e) => counts(q, e, withOthers)).reduce((n, e) => n + e.count, 0)
    if (add === 0) continue
    let p = rec.quests.find((x) => x.questId === q.id && x.weekKey === week)
    if (!p) rec.quests.push((p = { questId: q.id, weekKey: week, count: 0, completedAt: null, claimedAt: null }))
    if (p.completedAt !== null) continue
    p.count = Math.min(q.count, p.count + add)
    if (p.count >= q.count) {
      p.completedAt = now
      done.push(q)
    }
  }
  const lastWeek = isoWeekKey(now - 7 * 86_400_000)
  rec.quests = rec.quests.filter((x) => x.weekKey >= lastWeek) // this week and last (unclaimed rewards survive the reset)
  return done
}

// A completed quest from this week or last pays its reward once.
function claimQuest(rec: PlayerRecord, questId: string, now: number): IntentResult {
  const q = questById(questId)
  const lastWeek = isoWeekKey(now - 7 * 86_400_000)
  const p = rec.quests.find((x) => x.questId === questId && x.weekKey >= lastWeek && x.completedAt !== null && x.claimedAt === null)
  if (!q || !p) return reject(rec.quests.some((x) => x.questId === questId && x.claimedAt !== null) ? 'Already claimed.' : 'Not finished yet.')
  p.claimedAt = now
  rec.guineas += q.reward.guineas
  return accept(rec, [{ verb: 'claim', creature: q.creature, count: 1, weightKg: null }], [])
}

// ---------- Commissions ----------

// Counts this intent's events toward the open commissions. Finished ones wait on the board for a claim.
function progressCommissions(rec: PlayerRecord, events: GameEvent[], now: number, notices: string[], withOthers: boolean) {
  for (const o of rec.commissions?.open ?? []) {
    const c = commissionById(o.id)
    if (!c || o.completedAt !== null) continue
    if (c.together && !withOthers) continue // a shared commission only moves while another scholar is near
    const add = events.filter((e) => goalCounts(c, e)).reduce((n, e) => n + e.count, 0)
    if (add === 0) continue
    o.count = Math.min(c.count, o.count + add)
    if (o.count >= c.count) {
      o.completedAt = now
    }
  }
  // No banner when one completes (KJ, 26 Nov): the menu button wiggles and the quests button badges.
}

// Pays a finished commission and draws a new one into its place on the board.
function claimCommission(rec: PlayerRecord, commissionId: string): IntentResult {
  const open = rec.commissions?.open ?? []
  const i = open.findIndex((o) => o.id === commissionId && o.completedAt !== null)
  const c = commissionById(commissionId)
  if (i < 0 || !c) return reject('Not finished yet.')
  rec.guineas += c.reward.guineas
  open.splice(i, 1)
  refillCommissions(rec, [commissionId])
  const board = rec.commissions!.open // refill replaces the array and appends; move the new one to where the claimed one was
  const added = board.length > open.length ? board.pop() : undefined
  if (added) board.splice(i, 0, added)
  const next = added ? commissionById(added.id)?.text : undefined
  return accept(rec, [], next ? [`New commission: ${next}`] : [])
}

const reached = (rec: PlayerRecord, id: CreatureId, state: TamingState) =>
  STATE_ORDER.indexOf(rec.creatures[id]?.state ?? 'unseen') >= STATE_ORDER.indexOf(state)

function advance(p: CreatureProgress, to: TamingState) {
  if (STATE_ORDER.indexOf(to) > STATE_ORDER.indexOf(p.state)) p.state = to
}

function take(bag: Record<string, number>, id: string, n: number) {
  bag[id] -= n
  if (bag[id] <= 0) delete bag[id]
}

function accept(rec: PlayerRecord, events: GameEvent[], notices: string[]): IntentResult {
  const unlocked = refreshUnlocks(rec)
  for (const id of unlocked) notices.push(`New in your guide: ${creatureName(id)}!`)
  return { ok: true, changed: true, events, notices, unlocked }
}

function reject(notice?: string): IntentResult {
  return { ok: false, changed: false, events: [], notices: notice ? [notice] : [], unlocked: [] }
}
// Out of range by the server's copy of the position, which runs behind a moving player: the server retries it.
const tooFar = (notice: string): IntentResult => ({ ...reject(notice), tooFar: true })

const event = (verb: GameEvent['verb'], creature: CreatureId, count = 1): GameEvent => ({ verb, creature, count, weightKg: null })
const itemById = (id: string) => items.find((i) => i.id === id)
const creatureName = (id: CreatureId) => creatures.find((c) => c.id === id)?.name ?? id
const isCount = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_COUNT
