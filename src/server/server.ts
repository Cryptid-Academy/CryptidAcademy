import { worldRect } from '../../shared/layout'
import { claimFirsts, entryLabel, strikeFirsts } from '../../shared/firsts'
import { isOpen } from '../../shared/features'
import { EnvVar, Storage } from '@dcl/sdk/server'
import { tidyNotices } from '../../shared/notices'
import { PREDICTED_INTENTS, room } from '../shared/messages'
import { AvatarBase, AvatarEquippedData, engine, Entity, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import spawnJson from '../../shared/data/spawn.json'
import economyJson from '../../shared/data/economy.json'
import { AvatarLook, EconomyConfig, Intent, ItemDef, PenView, PlayerRecord, RankConfig, Spawn, SpawnConfig, WorldRecord } from '../../shared/types'
import { isoWeekKey, questById } from '../../shared/quests'
import { grandHunt, huntedWith } from '../../shared/grandHunt'
import { currentGoal, held, ONBOARDING_LAST } from '../../shared/goals'
import { denCentres, tracking } from '../../shared/tracking'
import { carryLimitOf, lanternLit } from '../../shared/upgrades'
import { choosePen, hasSanctuary, sanctuary as sanctuaryCfg } from '../../shared/sanctuary'
import { conditionsAt } from '../../shared/habitat'
import { fogActive, FogBank, fogLengthMs, foggyWeights, nextFogAt, nightActive, nightCooldownMs, nightLengthMs, nightWeights, weather } from '../../shared/weather'
import { weightForBigness } from '../../shared/motion'
import { rankIndex, rankTitle, scholarPoints } from '../../shared/ranks'
import { scholarStats } from '../../shared/boards'
import { FunnelStep, isClientStep, markSteps, stepsOf } from '../../shared/funnel'
import { dayOf, FunnelRow, funnelFromCsv, funnelKey, funnelToCsv, upsert } from './funnelLog'
import { Completion, creditsKey, fromCsv, placeOf, placesLeft, toCsv } from './quests/credits'
import { startOver, admireSanctuary, applyIntent, createWorld, holdSpawn, newRecord, normaliseRecord, partyShare, PlayerPos, rewardEncounter, settleGoals } from './state/rules'
import { plantsWanted, refillCommissions } from '../../shared/commissions'
import ranksJson from '../../shared/data/ranks.json'
import itemsJson from '../../shared/data/items.json'
import { rarityOf, rarityWord } from '../../shared/rarity'
import { catalogue, rumoured } from '../../shared/rumours'
import { ACTIVE_STEP_S, drop, pieceById, pieceState, refusalText } from '../../shared/drop'
import { askedPrefix, voteAllows, voteConfig, voteDue, wasAsked, addVoice, voteReport } from '../../shared/vote'
import { appendVotes, VoteRow, VOTES_KEY } from './voteLog'
import { nearForest, pickSpookItem, spookConfig } from '../../shared/spook'
import { tierBait } from '../../shared/research'
import { foodShows, forageConfig, forageWanted, growingNow, growsNow, isNightAt, targetForageCount } from '../../shared/forage'
import { createSpawn,
  newWorldRecord,
  normaliseWorldRecord,
  recordTame,
  rollPickup,
  rollForage,
  lawnCentre,
  spawnDelayMs,
  spawnEndsAt,
  targetPickupCount,
  targetSpawnCount,
  someoneWaiting, lacksGuidedCreature, sampleWanted, GILDED_SAMPLE_GAP_MS } from './spawns/spawns'
import { creatureMissing } from '../../shared/needs'
import { followEndsAt } from '../../shared/companion'

const cfg = spawnJson as unknown as SpawnConfig
const economy = economyJson as unknown as EconomyConfig
const RECORD_KEY = 'record'
const CREDITS_RETRY_MS = 30_000
const WORLD_KEY = 'world'
const RATE_LIMIT = { windowMs: 1000, max: 8 } // intents per player per window
const PRESENCE_TIMEOUT_MS = 60_000 // three missed 20 s heartbeats
const LOAD_FAILED = 'Progress is not loading. It will not be saved this visit.'

// refused: the notice answers something the player tried and could not do, so their client plays the error sound.
const notify = (address: string, text: string, refused = false, item = '') => room.send('notice', { text, refused, item }, { to: [address] })
const short = (address: string) => address.slice(0, 8)

// ---------- Player records (persisted, per player) ----------
const records = new Map<string, PlayerRecord>() // confirmed reads only; a record is never written before one
const loading = new Map<string, Promise<PlayerRecord | null>>() // one in-flight read per player, so racing messages share it

const PICKUP_GRACE_MS = 2500
function loadRecord(address: string): Promise<PlayerRecord | null> {
  const cached = records.get(address)
  if (cached) return Promise.resolve(cached)
  let pending = loading.get(address)
  if (!pending) {
    pending = readRecord(address).finally(() => loading.delete(address))
    loading.set(address, pending)
  }
  return pending
}

// For something owed to (or done to) a scholar who may have left: the live record if they are here, otherwise a quiet read of what is
// stored. Unlike loadRecord this is not a join: no visit counted, the away reel left alone, nothing cached (so nothing to evict later).
// Audit, 15 Dec: these paths used to run the full join routine for absent players and leaked a cached record for each.
async function loadForPayout(address: string): Promise<PlayerRecord | null> {
  const cached = records.get(address)
  if (cached) return cached
  if (lastSeen.has(address)) return loadRecord(address) // here, record still loading
  try {
    const stored = await Storage.player.get<PlayerRecord>(address, RECORD_KEY)
    if (!stored) return null
    const live = records.get(address) // came back while we read: theirs is the live one
    if (live) return live
    normaliseRecord(stored, Date.now())
    return stored
  } catch (e) {
    console.log('[SERVER] quiet record read FAILED for', short(address), e)
    return null
  }
}

async function readRecord(address: string): Promise<PlayerRecord | null> {
  try {
    const stored = await Storage.player.get<PlayerRecord>(address, RECORD_KEY) // throws on a failed read, null only if truly absent
    const now = Date.now()
    const rec = stored ?? newRecord(address, now)
    const notes = stored ? normaliseRecord(rec, now) : []
    records.set(address, rec)
    rec.lastAway = stored && rec.lastSeen ? { since: rec.lastSeen, at: now } : undefined
    rec.lastSeen = now
    rec.visits = (rec.visits ?? 0) + 1 // V1 tracking: one arrival per session start
    // A new record is saved at once too, so a scholar who leaves before doing anything is not counted as new again.
    void saveRecord(rec) // (and the day's payment and new looks, so a reload cannot redo them)
    if (!stored) logSteps(rec, ['arrived'])
    else if (rec.visitDays.length > 1) trackSteps(rec, ['returned'])
    // Welcome back is the away reel on the client (client/awayReel.ts): one thing shown, not a banner on top of it.
    if (notes.length > 0) notify(address, notes.join(' '))
    void backfillPlaces(rec)
    console.log(`[SERVER] record ${stored ? 'loaded' : 'created'} for ${short(address)}`)
    return rec
  } catch (e) {
    console.log('[SERVER] record read FAILED, not writing for', short(address), e)
    return null // not cached, so the next message retries the read
  }
}

// One write at a time per player, and a write queued behind a running one covers every change made before it starts (the record
// object is the live one): overlapping Storage writes lost updates and raised "Progress could not be saved" while a scholar was
// collecting bait quickly (KJ, 25 Nov, phone). A failed write is retried twice before it counts as failed.
const saveState = new Map<string, { running: boolean; queued: Promise<boolean> | null }>()
async function writeRecord(rec: PlayerRecord): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    if (await Storage.player.set(rec.address, RECORD_KEY, rec)) return true
    await new Promise<void>((r) => setTimeout(r, 200 * (i + 1)))
  }
  console.log('[SERVER] record save FAILED for', short(rec.address))
  return false
}
function saveRecord(rec: PlayerRecord): Promise<boolean> {
  if (lastSeen.has(rec.address)) rec.lastSeen = Date.now() // not for a scholar who has left: that stamp is when they went away
  void bookFirsts(rec) // every change to a record passes through here
  const st = saveState.get(rec.address) ?? { running: false, queued: null }
  saveState.set(rec.address, st)
  if (st.queued) return st.queued // not started yet: it will write the latest anyway
  const run = async () => {
    st.running = true
    try {
      return await writeRecord(rec)
    } finally {
      st.running = false
      if (!lastSeen.has(rec.address) && !st.queued) saveState.delete(rec.address) // a scholar who has left: nothing to evict later
    }
  }
  if (!st.running) return run()
  st.queued = (async () => {
    while (st.running) await new Promise<void>((r) => setTimeout(r, 50))
    st.queued = null
    return run()
  })()
  return st.queued
}

function sendState(address: string, rec: PlayerRecord) {
  room.send('playerState', { json: JSON.stringify(rec) }, { to: [address] })
}

// ---------- Whole-room broadcasts, at most four a second (audit, 11 Dec) ----------
// Lanterns, ranks and pens go to everyone whenever anyone changes them; under load (many players feeding, joining, earning points) that was
// one full list per change to every player. A change now marks the list, and it goes out once on the next flush.
const dirty = new Set<() => void>()
const flushBroadcasts = () => {
  const due = [...dirty]
  dirty.clear()
  for (const send of due) {
    try {
      send() // one failing list must not drop the others (audit, 15 Dec: dirty was already cleared)
    } catch (e) {
      console.log('[SERVER] broadcast failed', e)
    }
  }
}

// ---------- Presence and rate limit ----------
const lastSeen = new Map<string, number>()
const lastFullSync = new Map<string, number>()
const hits = new Map<string, { windowStart: number; count: number }>()

// Returns true the first time this server instance hears from a player (join, or rejoin after a server restart).
function touch(address: string, now: number): boolean {
  const isNew = !lastSeen.has(address)
  lastSeen.set(address, now)
  if (isNew) arrivedAt.set(address, now) // for their first fog bank (firstFogDue)
  return isNew
}

function allow(address: string, now: number): boolean {
  const h = hits.get(address)
  if (!h || now - h.windowStart >= RATE_LIMIT.windowMs) {
    hits.set(address, { windowStart: now, count: 1 })
    return true
  }
  h.count += 1
  return h.count <= RATE_LIMIT.max
}

// Drops players whose heartbeat stopped. Their record is re-read from Storage if they come back.
function evictAbsent(now: number) {
  let lanternGone = false
  let gone = false
  for (const [address, seen] of lastSeen) {
    if (now - seen < PRESENCE_TIMEOUT_MS) continue
    gone = true
    world.pens.delete(address.toLowerCase()) // their pen is free for the next arrival
    lanternGone ||= lanternLit(records.get(address) ?? null)
    lastSeen.delete(address)
    lastFullSync.delete(address)
    lastPing.delete(address)
    reported.delete(address.toLowerCase())
    arrivedAt.delete(address)
    hits.delete(address)
    records.delete(address)
    // and the rest kept per player (audit, 11 Dec: these outlived the visit, so a long-running server slowly grew with every visitor)
    if (!saveState.get(address)?.running) saveState.delete(address)
    gildedDueAt.delete(address)
    baitStepSince.delete(address)
    lastSpookAt.delete(address)
    nearBefore.delete(address)
    decoyed.delete(address)
    unseen.delete(address.toLowerCase())
    unplaced.delete(address.toLowerCase())
  }
  if (lanternGone) broadcastLanterns()
  if (gone) broadcastRanks()
  if (gone) for (const a of lastSeen.keys()) givePen(a) // a freed Sanctuary goes to someone waiting
  if (gone) broadcastPens()
}

// ---------- Shared spawns and pickups (live, not persisted; how many scales with players present) ----------
const world = createWorld()
let nextSpawnAtMs = 0
let spawnCounter = 0
let pickupCounter = 0

// Players as the authoritative server sees them: name from their avatar entity (position: positionOf, below).
// Looked up case-insensitively. getPlayer() compares addresses exactly, and a message's sender address can differ in
// case from the avatar's, which left those players with no position and every sighting refused with "finding your
// bearings" (playtest 11 Nov; Clean the Club lowercases for the same reason). A position of exactly 0,0,0 means the
// avatar has not synced yet, for about a second after joining. Phone clients never get a position onto the server at
// all (playtest 11 Nov; The Living Garden, 29 Sep): rules.ts then skips range checks for them.
const unseen = new Set<string>() // addresses already reported missing, so the diagnostic logs once each
const unplaced = new Set<string>() // addresses whose ranged intents ran with no position, logged once each

function avatarOf(address: string): Entity | null {
  const want = address.toLowerCase()
  for (const [entity, id] of engine.getEntitiesWith(PlayerIdentityData)) if (id.address.toLowerCase() === want) return entity
  if (!unseen.has(want)) {
    unseen.add(want)
    const seen = [...engine.getEntitiesWith(PlayerIdentityData)].map(([, id]) => short(id.address))
    console.log(`[SERVER] no avatar for ${short(address)} (avatars: ${seen.join(', ') || 'none'})`)
  }
  return null
}

// Where a player stands: what their client last reported ('here', client/state.ts reportHere; sent before every ranged
// tap and about once a second while moving). Not the avatar entity's Transform: on the deployed World that copy is not
// live (16 Nov: a pickup was refused at 100 m, the server placing KJ at 94,60 while they stood at the sample at
// 140,149; Clean the Club found player entities do not reliably replicate to the server runtime), and phones never had
// one. Every earlier "Get closer" fix widened a slack around that stale copy. Null until the first report: range checks
// are then skipped, as they always were for phones.
const reported = new Map<string, { x: number; z: number }>() // lower-case address -> last reported position
const WORLD_SLACK_M = 16
function noteHere(address: string, x: number, z: number) {
  const [x0, z0, x1, z1] = worldRect
  if (!Number.isFinite(x) || !Number.isFinite(z) || x < x0 - WORLD_SLACK_M || z < z0 - WORLD_SLACK_M || x > x1 + WORLD_SLACK_M || z > z1 + WORLD_SLACK_M) return
  reported.set(address.toLowerCase(), { x, z })
}
// Where the sender's screen drew the creature ('seen' in a message; 0,0 = not said). The rules decide how far to believe it.
const seenOf = (d: { seenX: number; seenZ: number }) => (Number.isFinite(d.seenX) && Number.isFinite(d.seenZ) && (d.seenX !== 0 || d.seenZ !== 0) ? { x: d.seenX, z: d.seenZ } : undefined)
function positionOf(address: string): PlayerPos {
  return reported.get(address.toLowerCase()) ?? null
}
// The avatar entity's own copy, for the admin's refusal reading only (to keep measuring how far off it runs).
function avatarCopy(address: string): string {
  const e = avatarOf(address)
  const p = e !== null ? Transform.getOrNull(e)?.position : undefined
  return p ? `${p.x.toFixed(1)},${p.z.toFixed(1)}` : 'none'
}
const nameOf = (address: string) => {
  const e = avatarOf(address)
  return (e !== null && AvatarBase.getOrNull(e)?.name) || null
}
const isGuestAddress = (address: string) => {
  const e = avatarOf(address)
  return e !== null && PlayerIdentityData.getOrNull(e)?.isGuest === true
}
const playerPositions = () =>
  [...lastSeen.keys()].map(positionOf).filter((p): p is NonNullable<PlayerPos> => p !== null)

// Every live creature, plus when the next one is due (playtest 11 Nov: not knowing if or when one is coming felt
// tense). The countdown only runs while fewer wild creatures are out than the player count allows.
function broadcastSpawns(to?: string[]) {
  if (!to) return void dirty.add(broadcastSpawnsNow) // batched like the other whole-room lists
  broadcastSpawnsNow(to)
}
function broadcastSpawnsNow(to?: string[]) {
  const payload = { json: JSON.stringify([...world.spawns.values()]) }
  const wild = [...world.spawns.values()].filter((s) => s.takenBy === null).length
  const timer = { at: wild < targetSpawnCount(lastSeen.size) ? Math.round(nextSpawnAtMs) : 0 } // Int64: a fractional ms failed to send every time
  if (to) {
    room.send('spawnsUpdate', payload, { to })
    room.send('spawnTimer', timer, { to })
  } else {
    room.send('spawnsUpdate', payload)
    room.send('spawnTimer', timer)
  }
}

// Only samples a player can pick up (the ladder, 16 Nov: two kinds of "Uncatalogued" sample, one collectable and one
// not, confused KJ). A sample shows once its creature is catalogued for that player; before their record is in, the
// first rank's creatures (a new player's).
const sampleCreature = new Map((itemsJson as unknown as ItemDef[]).filter((i) => i.kind === 'sample').map((i) => [i.id, i.creature ?? '']))
const firstRank = (ranksJson as unknown as RankConfig).ranks[0]?.title
const starters = catalogue.filter((c) => c.opensAt === firstRank).map((c) => c.id)
const catalogued = (rec: PlayerRecord | null, creature: string) => (rec ? rec.creatures[creature]?.unlocked === true : starters.includes(creature))
// The creatures whose samples are rolled: those a player present has catalogued.
function studiedHere(): string[] {
  const out = new Set(starters)
  for (const a of lastSeen.keys()) for (const [id, p] of Object.entries(records.get(a)?.creatures ?? {})) if (p.unlocked) out.add(id)
  return [...out]
}

// The gilded beat (KJ, 17 Nov: a gilded second creature that needed a gilded sample to identify "is perfect for
// onboarding, hard wire it in"): a player whose current goal is the gilded one is guaranteed a gilded specimen on the
// grounds and a gilded sample to collect, so the lesson (rare tiers need a rare sample filed first) always happens.
const GILDED_GOALS = ['g10a_gilded_sample', 'g10_gilded'] // the sample step, then the sighting. Not the befriending after it: the lesson has been taught, and forcing it made every spawn gilded (KJ, 18 Nov)
const itemList = itemsJson as unknown as ItemDef[]
const onGildedGoal = () => [...lastSeen.keys()].filter((a) => GILDED_GOALS.includes(currentGoal(records.get(a) ?? null)?.id ?? ''))
const unlockedFor = (a: string) => catalogue.filter((c) => records.get(a)?.creatures[c.id]?.unlocked === true)

const gildedDueAt = new Map<string, number>() // when each waiting player's next asked-for sample is due (sampleWanted)
// Everything lying on the grounds, samples and bait alike: a new one of either keeps clear of all of them.
const findSpots = () => [...world.pickups.values(), ...world.forage.values()].map((p) => ({ x: p.position.x, z: p.position.z }))

// Foraged ingredients (V1 phase 4c): what this player can see. A favourite only shows to someone who has filed a sample of that creature.
// A guided player sees the grounds' patches like everyone else (KJ, 11 Dec: one shared world), plus the patches laid for their bait step.
const itemDefs = itemsJson as unknown as ItemDef[]
function sendForage(address: string) {
  const rec = records.get(address) ?? null
  const list = [...world.forage.values()]
    .filter((p) => {
      if (p.collectedBy.has(address) || (p.ownedBy && p.ownedBy !== address)) return false
      if (p.ownedBy) return true // the patch made for this player always shows
      const owner = itemDefs.find((i) => i.id === p.sampleId)?.creature
      if (!owner) return true // a decoy
      return foodShows(rec, owner)
    })
    .map((p) => ({ id: p.id, sampleId: p.sampleId, position: p.position, expiresAt: p.expiresAt, ownedBy: p.ownedBy }))
  room.send('forageUpdate', { json: JSON.stringify(list) }, { to: [address] })
}

// The creature a guided player is working on, and so whose favourite their bait step wants: most sighted of those filed (the rules gather a favourite only once its creature is identified) but not befriended.
function guidedFavourite(rec: PlayerRecord): string | null {
  let mine = Object.entries(rec.creatures).filter(([, c]) => c.state === 'identified')
  if (mine.length === 0) mine = Object.entries(rec.creatures).filter(([, c]) => c.sightings > 0) // never leave the step without a patch (KJ, 24 Nov: nothing to forage)
  mine.sort((a, b) => b[1].sightings - a[1].sightings)
  return mine.length > 0 ? catalogue.find((c) => c.id === mine[0][0])?.taste?.favourite ?? null : null
}
// Holding the favourite completes the bait step even when it arrived without a tap (the Quartermaster's gift): goals only settle after an intent.
function settleHeldBait(address: string, rec: PlayerRecord) {
  if (settleGoals(rec) === 0) return
  sendState(address, rec)
  void saveRecord(rec)
}
const baitStepSince = new Map<string, number>()
const decoyed = new Set<string>()
// Two more ingredients for the first offers: one the creature likes (it sniffs: warmer) and one it dislikes (it recoils), from the forage kinds.
const GUIDED_REPLACE_SLACK_M = 12 // a guided favourite this far past the ring is laid again near the player
function guidedDecoys(fav: string): string[] {
  const taste = catalogue.find((c) => c.taste?.favourite === fav)?.taste
  if (!taste) return []
  const pool = forageConfig.kinds.map((k) => itemList.find((i) => i.id === k.item)).filter((i): i is ItemDef => !!i && !i.creature)
  const liked = pool.find((i) => (i.tags ?? []).some((t) => taste.likes.includes(t)) && !(i.tags ?? []).some((t) => taste.dislikes.includes(t)))
  const disliked = pool.find((i) => (i.tags ?? []).some((t) => taste.dislikes.includes(t)))
  return [liked?.id, disliked?.id].filter((x): x is string => !!x)
}
let forageCounter = 0
function tickForage(now: number) {
  let changed = false
  const cond = { night: isNightAt(now) || nightActive(night, now), fog: fogActive(fog, now) }
  for (const [id, p] of world.forage) {
    const kind = forageConfig.kinds.find((k) => k.item === p.sampleId)
    const faded = !p.ownedBy && !!kind && !growsNow(kind, cond) // night or fog is over: it fades
    if (now < p.expiresAt + PICKUP_GRACE_MS && !faded) continue
    world.forage.delete(id)
    if (id.startsWith('sp')) void returnSpooked(p, false)
    changed = true
  }
  const out = [...world.forage.values()].filter((p) => !p.ownedBy).map((p) => p.sampleId)
  for (const item of forageWanted(out, cond, targetForageCount(lastSeen.size))) {
    // A guaranteed one (named) lies near the Academy, where it can be found before dawn; the rest anywhere on the routes.
    const [lo, hi] = forageConfig.cropAroundM
    const f = rollForage(`f${++forageCounter}`, now, playerPositions(), Math.random, cond, findSpots(), item, item ? { ...lawnCentre, lo, hi } : undefined)
    world.forage.set(f.id, { ...f, collectedBy: new Set() })
    changed = true
  }
  // A scholar at the rare-bait step, or with a commission for a named plant, gets a patch of their own whenever none lies out for them (it
  // grows by day or night as that food does).
  for (const address of lastSeen.keys()) {
    const rec = records.get(address)
    const g = rec && currentGoal(rec)
    const baits = rec && g?.verb === 'tame' && g.rarity ? tierBait(rec, g.rarity, g.creature) : null
    const wanted = plantsWanted(rec).map((i) => [i])
    if (baits) wanted.push(baits.map((b) => b.item))
    if (g?.needs && !(rec?.inventory.bait[g.needs.item] ?? 0)) wanted.push([g.needs.item]) // the food the step names, whenever it grows
    for (const ids of wanted) {
      if ([...world.forage.values()].some((p) => ids.includes(p.sampleId) && !p.collectedBy.has(address) && (!p.ownedBy || p.ownedBy === address))) continue
      const item = growingNow(ids, cond)
      if (!item) continue
      const [lo, hi] = forageConfig.cropAroundM
      const f = rollForage(`f${++forageCounter}`, now, playerPositions(), Math.random, cond, findSpots(), item, { ...lawnCentre, lo, hi })
      f.expiresAt = now + forageConfig.guidedLifetimeSeconds * 1000
      world.forage.set(f.id, { ...f, ownedBy: address, collectedBy: new Set() })
      changed = true
    }
  }
  // The bait step of the guided onboarding: patches near the player, owned by them: their creature's favourite plus a liked and a disliked
  // ingredient, so the first offers are trial and error (KJ, 25 Nov); the Quartermaster's gift if it takes too long or two offers have failed.
  for (const address of lastSeen.keys()) {
    const rec = records.get(address)
    const g = rec && currentGoal(rec)
    if (!rec || g?.guided !== true || (g.verb !== 'bait' && g.verb !== 'tame')) {
      baitStepSince.delete(address)
      continue
    }
    const holdsAny = Object.values(rec.inventory.bait).some((n) => n > 0)
    if (g.verb === 'bait' && holdsAny) {
      baitStepSince.delete(address)
      settleHeldBait(address, rec) // already holding bait (a gift, a purchase, a find): the step is done
      continue
    }
    const fav = guidedFavourite(rec)
    if (!fav) continue
    // At the offer step only the favourite matters (KJ, 2 Dec: "I can't find the right bait"): any bait counted for the gather step, so a player
    // holding a decoy got no favourite patch here, and the gather step's one lay where they had stood then. Holding it, nothing more to grow.
    if ((rec.inventory.bait[fav] ?? 0) > 0) {
      baitStepSince.delete(address)
      continue
    }
    const known = positionOf(address)
    const at = known ?? lawnCentre // phones report no position until their first ranged action: the patch lies near the lawn centre then
    const [lo, hi] = forageConfig.guidedAroundM
    const patch = (item: string) => {
      const mine = [...world.forage.values()].filter((p) => p.ownedBy === address && p.sampleId === item && !p.collectedBy.has(address))
      // At the offer step a favourite left far behind (the player has walked on to their creature) is moved near them.
      const far = (p: { position: { x: number; z: number } }) => g.verb === 'tame' && !!known && Math.hypot(p.position.x - at.x, p.position.z - at.z) > hi + GUIDED_REPLACE_SLACK_M
      if (mine.some((p) => !far(p))) return
      for (const p of mine) p.collectedBy.add(address)
      const f = rollForage(`f${++forageCounter}`, now, [], Math.random, cond, findSpots(), item, { x: at.x, z: at.z, lo, hi })
      f.expiresAt = now + forageConfig.guidedLifetimeSeconds * 1000
      world.forage.set(f.id, { ...f, ownedBy: address, collectedBy: new Set() })
      changed = true
    }
    patch(fav)
    if (g.verb === 'bait' && !decoyed.has(address)) {
      decoyed.add(address)
      for (const d of guidedDecoys(fav)) patch(d)
    }
    const misses = Object.values(rec.research ?? {}).reduce((n, pg) => n + Object.values(pg.bait ?? {}).filter((r) => r !== 'warm').length, 0)
    const since = baitStepSince.get(address) ?? now
    baitStepSince.set(address, since)
    const hasRoom = Object.values(rec.inventory.bait).concat(Object.values(rec.inventory.samples)).reduce((a, b) => a + b, 0) < carryLimitOf(rec) // a gift never overfills
    if (hasRoom && (misses >= 2 || now - since >= forageConfig.giftAfterSeconds * 1000)) {
      baitStepSince.delete(address)
      rec.inventory.bait[fav] = 1
      for (const p of world.forage.values()) if (p.ownedBy === address) p.collectedBy.add(address)
      sendState(address, rec)
      notify(address, forageConfig.giftLine.replace('{bait}', itemDefs.find((i) => i.id === fav)?.name ?? 'bait'), false, fav)
      console.log(`[SERVER] gift ${short(address)} ${fav} (${misses} wrong offers, ${Math.round((now - since) / 1000)} s)`)
      settleHeldBait(address, rec)
      void saveRecord(rec)
      changed = true
    }
  }
  if (changed) lastSeen.forEach((_t, address) => sendForage(address))
}

// Pickups a player has not collected yet. Per player, because collecting is personal, not exclusive.
function sendPickups(address: string) {
  const rec = records.get(address) ?? null
  const list = [...world.pickups.values()]
    .filter((p) => !p.collectedBy.has(address) && catalogued(rec, sampleCreature.get(p.sampleId) ?? '') && (!p.ownedBy || p.ownedBy === address))
    .sort((a, b) => (b.ownedBy ? 1 : 0) - (a.ownedBy ? 1 : 0)) // a companion's find first, so it always has a slot
    .map((p) => ({ id: p.id, sampleId: p.sampleId, position: p.position, expiresAt: p.expiresAt, ownedBy: p.ownedBy })) // ownedBy is only ever the receiver's own, so the client can light it
  room.send('pickupsUpdate', { json: JSON.stringify(list) }, { to: [address] })
}

// Every running special encounter (shared/companion.ts), to everyone: anyone nearby may join, everyone sees it.
function broadcastEncounters(to?: string[]) {
  const payload = { json: JSON.stringify([...world.encounters.values()]) }
  if (to) room.send('encountersUpdate', payload, { to })
  else room.send('encountersUpdate', payload)
}

// An encounter is over: pay everyone who took part (present or not), then tell everyone it ended.
async function endEncounter(spawnId: string) {
  const enc = world.encounters.get(spawnId)
  if (!enc) return
  world.encounters.delete(spawnId)
  broadcastEncounters()
  console.log(`[SERVER] encounter ${enc.encounterId} on ${spawnId} ended with ${enc.joined.length} scholar(s)`)
  for (const address of enc.joined) {
    const rec = await loadForPayout(address)
    if (!rec) continue
    const r = rewardEncounter(rec, enc, nameOf)
    if (!r.ok) continue
    if (lastSeen.has(address)) {
      sendState(address, rec)
      notify(address, r.notices.join(' '))
    }
    if (!(await saveRecord(rec))) console.log('[SERVER] encounter reward save FAILED for', short(address))
  }
}

function sendPodiums(to?: string[]) {
  const payload = { json: JSON.stringify(worldRecord?.podiums ?? null) }
  const firsts = { json: JSON.stringify(worldRecord?.firsts ?? {}) }
  if (to) {
    room.send('podiumsUpdate', payload, { to })
    room.send('firstsUpdate', firsts, { to })
  } else {
    room.send('podiumsUpdate', payload)
    room.send('firstsUpdate', firsts)
  }
}

// Who is present with a lit lantern (an upgrade): everyone draws its glow over that avatar, so scholars can find each
// other on the grounds (KJ, 12 Nov). Sent on join, when a lantern is bought, lit or hidden, and when its owner leaves.
function broadcastLanterns(to?: string[]) {
  if (!to) return void dirty.add(broadcastLanternsNow)
  broadcastLanternsNow(to)
}
function broadcastLanternsNow(to?: string[]) {
  const lit = [...lastSeen.keys()].filter((a) => lanternLit(records.get(a) ?? null))
  const payload = { json: JSON.stringify(lit) }
  if (to) room.send('lanternsUpdate', payload, { to })
  else room.send('lanternsUpdate', payload)
}

// Each present player's scholar rank title (shared/ranks.ts), for the plate over their name. Sent on join, when a
// rank changes, and when someone leaves.
function broadcastRanks(to?: string[]) {
  if (!to) return void dirty.add(broadcastRanksNow)
  broadcastRanksNow(to)
}
function broadcastRanksNow(to?: string[]) {
  const titles: Record<string, string> = {}
  for (const a of lastSeen.keys()) {
    const rec = records.get(a)
    if (rec) titles[a.toLowerCase()] = rankTitle(rec)
  }
  const payload = { json: JSON.stringify(titles) }
  if (to) room.send('ranksUpdate', payload, { to })
  else room.send('ranksUpdate', payload)
}

// ---------- Sanctuary pens (phase 3): one per player present ----------
// Given on arrival (the one they had last, if it is free), freed when they leave; everyone is sent every pen's owner and residents, so
// players can walk over and visit each other's Sanctuaries.
function givePen(address: string) {
  const a = address.toLowerCase()
  if (world.pens.has(a)) return
  const rec = [...records.entries()].find(([k]) => k.toLowerCase() === a)?.[1]
  if (!hasSanctuary(rec ?? null)) return // built at the counter first
  const given = rec && choosePen(rec, world.pens.values())
  if (!given) return console.log(`[SERVER] no free Sanctuary pen for ${short(address)}`)
  world.pens.set(a, given.pen)
  if (rec.pen !== given.pen) {
    rec.pen = given.pen
    if (given.moved) rec.penMovedAt = Date.now()
    sendState(rec.address, rec)
    void saveRecord(rec)
  }
  broadcastPens()
}
function broadcastPens(to?: string[]) {
  if (!to) return void dirty.add(broadcastPensNow)
  broadcastPensNow(to)
}
function broadcastPensNow(to?: string[]) {
  const list: PenView[] = []
  for (const [a, pen] of world.pens) {
    const rec = [...records.entries()].find(([k]) => k.toLowerCase() === a)?.[1]
    if (!rec) continue
    list.push({ address: a, name: nameOf(rec.address), pen, residents: (rec.residents ?? []).map(({ id, creature, rarity, weightKg, mutation }) => ({ id, creature, rarity, weightKg, mutation })) })
  }
  const payload = { json: JSON.stringify(list) }
  if (to) room.send('pensUpdate', payload, { to })
  else room.send('pensUpdate', payload)
}
const residentsKey = (rec: PlayerRecord) => (rec.residents ?? []).map((r) => `${r.id}:${r.mutation ?? ''}:${Math.round(r.weightKg)}`).join(',') // weight: a fed resident grows for everyone

// ---------- The hunting party: scholars near a find or a befriend share it ----------
async function shareWithParty(actor: string, kind: 'find' | 'befriend', spawnId: string, at: { x: number; z: number }) {
  const party = cfg.party
  if (!party) return
  const s = world.spawns.get(spawnId)
  if (!s) return
  for (const address of lastSeen.keys()) {
    if (address.toLowerCase() === actor.toLowerCase()) continue
    const pos = positionOf(address)
    const rec = records.get(address)
    if (!pos || !rec || Math.hypot(pos.x - at.x, pos.z - at.z) > party.rangeM) continue
    if (currentGoal(rec)?.guided) continue // guided onboarding: nothing from outside the current step
    const notes: string[] = []
    if (kind === 'find') {
      const r = applyIntent(rec, { type: 'sight', spawnId }, world, Date.now(), pos)
      if (r.ok) notes.push(...r.notices)
      if (r.ok) room.send('sightingLogged', { spawnId }, { to: [address] })
    }
    notes.push(partyShare(rec, kind, s.creature))
    notify(address, notes.join(' '))
    sendState(address, rec)
    if (!(await saveRecord(rec))) notify(address, 'Progress could not be saved just now.')
  }
  void grandCheck(spawnId)
}

// ---------- The Grand Hunt (shared/data/grandHunt.json) ----------
// With enough scholars who have made a friend (features.json) in the World, a great gilded beast hides on the grounds. It pays only when `need`
// different scholars have logged it (the same sightedBy set that logs every sighting), then every one of them.
const eligible = () => [...lastSeen.keys()].filter((a) => isOpen(records.get(a), 'grandHunt') && !held(records.get(a) ?? null))
let grandNextAt = 0
let grandStartAt = 0 // a hunt announced to begin at this server ms (0 = none)
let lastGrandAt = 0
function broadcastGrand(to?: string[]) {
  if (to) room.send('grandUpdate', { startAt: grandStartAt }, { to })
  else room.send('grandUpdate', { startAt: grandStartAt })
}
// Three scholars (grandHunt.gatherCount) within gatherRangeM of each other: the hunt may begin early. Only players the server
// can place count (phones have no server position: for them the timer does it).
function gathered(): boolean {
  const here = eligible().map((a) => positionOf(a)).filter((p): p is NonNullable<typeof p> => !!p)
  return here.some((p) => here.filter((q) => Math.hypot(p.x - q.x, p.z - q.z) <= grandHunt.gatherRangeM).length >= grandHunt.gatherCount)
}
// NPC helpers (grandHunt.helpers): they fill the places real scholars have not, so a solo scholar can finish a hunt.
const helpersNow = () => (grandHunt.helpers.enabled ? Math.max(0, grandHunt.need - eligible().length) : 0)
const minHunters = () => (grandHunt.helpers.enabled ? 1 : grandHunt.minPlayers)
const grandActive = () => [...world.spawns.values()].some((s) => s.grand && !s.grand.paid)

function startGrandHunt(now: number, force = false): boolean {
  const who = eligible()
  if (who.length === 0 || (!force && (!grandHunt.enabled || who.length < minHunters())) || grandActive()) return false
  const pool = catalogue.filter((c) => who.every((a) => records.get(a)?.creatures[c.id]?.unlocked === true)) // everyone can log it
  const busy = new Set([...world.spawns.values()].filter((s) => s.takenBy === null).map((s) => s.pathId))
  const make = (taken: Set<string>) => createSpawn(`s${++spawnCounter}`, now, playerPositions(), Math.random, taken, { normal: 0, gilded: 1, iridescent: 0 }, pool.length > 0 ? pool : undefined, [], denCentres(world.spawns.values()))
  // Every path busy (the grounds full of ordinary creatures) used to cancel the hunt after its countdown, then announce another at once (KJ, 26 Nov: it triggers twice,
  // nothing happens the first time). The beast may share a path with an ordinary creature instead.
  const s = make(busy) ?? make(new Set())
  if (!s) return false
  const def = catalogue.find((c) => c.id === s.creature)
  s.weightKg = def ? weightForBigness(def, grandHunt.sizeX) : Math.round(s.weightKg * grandHunt.weightX) // noticeably bigger than any ordinary one
  lastGrandAt = now
  s.grand = { need: grandHunt.helpers.enabled ? grandHunt.need : Math.max(1, Math.min(grandHunt.need, who.length)), have: 0, paid: false }
  if (s.den) {
    s.hiddenUntil = now + grandHunt.hideSeconds * 1000 // it hides: following its trail IS the hunt (KJ, 26 Nov)
    s.expiresAt = s.hiddenUntil
  }
  world.spawns.set(s.id, s)
  world.sightedBy.set(s.id, new Set())
  console.log(`[SERVER] GRAND HUNT ${s.id}: ${s.creature} ${s.weightKg} kg, needs ${s.grand.need} of ${who.length}`)
  const bots = helpersNow()
  s.grand.helpers = bots
  // The title card on the client says it has begun (one notification per thing): the line below only says who is with you.
  if (bots === 0) for (const a of who) notify(a, `${s.grand.need} scholars to find it.`) // with helpers, they say so themselves (client/world/scholars.ts)
  broadcastSpawns()
  return true
}

function tickGrandHunt(now: number) {
  if (!grandHunt.enabled) return
  // Real scholars take precedence over the helper NPCs (KJ, 15 Dec, Dan: two helpers trailed him with other players about): as scholars arrive or leave
  // the number of helpers follows, every tick, not only when something is sighted.
  for (const g of world.spawns.values()) {
    if (g.grand && !g.grand.paid && g.grand.helpers !== helpersNow()) {
      g.grand.helpers = helpersNow()
      broadcastSpawns()
    }
  }
  if (eligible().length < minHunters()) {
    grandNextAt = 0
    if (grandStartAt !== 0) {
      grandStartAt = 0
      broadcastGrand()
    }
    return
  }
  if (grandNextAt === 0) grandNextAt = now + (eligible().length < grandHunt.minPlayers ? grandHunt.helpers.soloFirstAfterMinutes : grandHunt.firstAfterMinutes) * 60_000
  if (grandActive()) {
    if (grandStartAt !== 0) {
      grandStartAt = 0 // a forced hunt got there first
      broadcastGrand()
    }
    return
  }
  // Fog and night only stop a countdown from being ANNOUNCED. Once announced the hunt goes ahead (KJ, 26 Nov: a countdown, then three minutes of
  // nothing, then another countdown: a fog bank (3 minutes) starting during the countdown was silently cancelling it).
  if (grandStartAt === 0) {
    if (fogActive(fog, now) || nightActive(night, now)) return
    const early = now >= lastGrandAt + grandHunt.gatherCooldownMinutes * 60_000 && gathered()
    if (now < grandNextAt && !early) return
    grandStartAt = now + grandHunt.warnSeconds * 1000 // announce it first: the countdown
    // The warning is a short conversation on the client (client/moments.ts), not a banner.
    broadcastGrand()
    return
  }
  if (now < grandStartAt) return
  grandStartAt = 0
  broadcastGrand()
  if (startGrandHunt(now)) {
    const [a, b] = grandHunt.everyMinutes
    grandNextAt = now + (a + Math.random() * (b - a)) * 60_000
  } else {
    grandNextAt = now + 30_000 // could not start: try again quietly in half a minute, never a second countdown straight away
    console.log('[SERVER] Grand Hunt could not start after its countdown; retrying in 30 s')
  }
}

// Who each paid hunt has already rewarded, so anyone who logs the beast later is paid too, once (KJ, 14 Dec: in a crowd the
// first three filled the party in seconds and everyone after them got nothing). Kept off the spawn: it is not sent to players.
const huntPaid = new Map<string, { bots: number; to: Set<string> }>()

// Pays every scholar who has logged the beast and has not been paid for it yet.
async function payHunt(spawnId: string) {
  const paid = huntPaid.get(spawnId)
  if (!paid) return
  const who = [...(world.sightedBy.get(spawnId) ?? [])]
  const due = who.filter((a) => !paid.to.has(a))
  for (const a of due) paid.to.add(a) // marked before any await: two sightings at once never pay twice
  for (const a of due) {
    const rec = records.get(a) ?? (await loadForPayout(a))
    if (!rec) {
      paid.to.delete(a)
      continue
    }
    rec.guineas += paid.bots > 0 ? Math.round(grandHunt.reward * grandHunt.helpers.rewardX) : grandHunt.reward
    const company = huntedWith(who.filter((b) => b !== a).map(nameOf), paid.bots)
    notify(a, company ? `${grandHunt.helpers.doneNotice.replace('{names}', company)}.` : `${grandHunt.doneNotice}.`)
    sendState(a, rec)
    await saveRecord(rec)
  }
}

// After any sighting or shared find: update the beast's count, and pay the whole party once it is enough.
async function grandCheck(spawnId: string) {
  const s = world.spawns.get(spawnId)
  if (!s?.grand) return
  if (s.grand.paid) return payHunt(spawnId)
  const who = [...(world.sightedBy.get(spawnId) ?? [])]
  const bots = who.length > 0 ? helpersNow() : 0 // the helpers only count once someone has found it
  const count = who.length + bots
  s.grand.helpers = helpersNow() // the scholars walking to it step aside as real ones join
  if (count === s.grand.have && count < s.grand.need) return
  s.grand.have = count
  if (count >= s.grand.need) {
    s.grand.paid = true
    for (const id of huntPaid.keys()) if (!world.spawns.has(id)) huntPaid.delete(id)
    huntPaid.set(spawnId, { bots, to: new Set() })
    const pod = worldRecord?.podiums[s.creature] // befriended before the party was complete: name them now
    if (worldRecord && pod && s.takenBy && pod.tamerAddress === s.takenBy) {
      pod.helpers = helperNames(s.id, s.takenBy)
      sendPodiums()
      saveWorld(`podium helpers ${s.creature}`)
    }
    await payHunt(spawnId)
  }
  broadcastSpawns()
}

// ---------- Weather: fog banks (shared/weather.ts) ----------
// Server-timed so every player is in the same fog. Not persisted: a restart just schedules the next one.
const fog: FogBank = { from: 0, until: 0 }
let nextFog = nextFogAt(Date.now(), Math.random)
const night = { from: 0, until: 0 } // the lamp's night: lit by a player who has finished onboarding, one at a time, with a shared cooldown
function broadcastWeather(to?: string[]) {
  const payload = { fogFrom: fog.from, fogUntil: fog.until, nightFrom: night.from, nightUntil: night.until }
  if (to) room.send('weatherUpdate', payload, { to })
  else room.send('weatherUpdate', payload)
}
function startFog(now: number) {
  fog.from = now
  fog.until = now + fogLengthMs()
  nextFog = nextFogAt(fog.until, Math.random)
  nextSpawnAtMs = Math.min(nextSpawnAtMs, now + weather.fogBank.spawnSoonSeconds * 1000) // something to find in it
  console.log(`[SERVER] fog bank until ${new Date(fog.until).toISOString()}, next about ${new Date(nextFog).toISOString()}`)
  broadcastWeather()
}

// A player's first fog bank comes a few minutes into their visit (13 Nov: at 5 minutes there was nothing to stay for),
// unless one has already run since they arrived, and never right after the last one.
const arrivedAt = new Map<string, number>()
function firstFogDue(now: number): boolean {
  const f = weather.fogBank
  if (f.firstAfterMinutes === undefined || now - fog.until < (f.minGapMinutes ?? 0) * 60_000) return false
  return [...lastSeen.keys()].some((a) => {
    const at = arrivedAt.get(a)
    return at !== undefined && fog.from < at && now - at >= f.firstAfterMinutes! * 60_000
  })
}

function lightLamp(address: string) {
  const now = Date.now()
  const n = weather.night
  if (!n.enabled) return
  if (!(records.get(address)?.goals?.done ?? []).includes(ONBOARDING_LAST)) {
    notify(address, n.lockedNotice, true)
    return
  }
  if (nightActive(night, now) || fogActive(fog, now)) {
    notify(address, n.busyNotice, true)
    return
  }
  const wait = night.until + nightCooldownMs() - now
  if (wait > 0) {
    notify(address, `${n.coolNotice} ${Math.ceil(wait / 60_000)} min.`, true)
    return
  }
  night.from = now
  night.until = now + nightLengthMs()
  nextFog = Math.max(nextFog, night.until + 60_000) // no fog bank on top of the night
  nextSpawnAtMs = Math.min(nextSpawnAtMs, now + n.spawnSoonSeconds * 1000)
  console.log(`[SERVER] night lit by ${short(address)} until ${new Date(night.until).toISOString()}`)
  broadcastWeather()
  void handleIntent(address, { type: 'lamp' }) // counts toward the lamp goal
}

// Everything a player needs on first contact with this server instance (join, or rejoin after a restart).
function syncWorld(address: string) {
  if (isAdmin(address)) room.send('adminStatus', { on: true }, { to: [address] })
  broadcastSpawns([address])
  sendPickups(address)
  sendPodiums([address])
  sendLeaders([address])
  broadcastEncounters([address])
  broadcastLanterns([address])
  broadcastWeather([address])
  broadcastGrand([address])
  broadcastRanks([address])
  broadcastPens([address])
  void sendPlaces([address])
}

function endSpawn(id: string, now: number) {
  world.spawns.delete(id)
  world.sightedBy.delete(id)
  world.followers.delete(id)
  nextSpawnAtMs = Math.max(nextSpawnAtMs, now + spawnDelayMs(lastSeen.size, Math.random))
  broadcastSpawns()
}

// Guaranteed round 1 (KJ, 17 Nov: "if the player waits, tracks disappear alongside the arrows and they wait for the next,
// which is bad onboarding"). A creature a guided player still needs never slips away or walks out: while they log it
// (any normal one they have not logged) or, once they have, until they have bought bait and befriended it, its timer
// is pushed out as it nears its end. Capped at HOLD_MAX_MS per creature, so an abandoned new player cannot pin a path.
const HOLD_MAX_MS = 10 * 60_000
const HOLD_NEAR_MS = 30_000
const heldSince = new Map<string, number>()
function holdForGuided(now: number) {
  for (const id of [...heldSince.keys()]) if (!world.spawns.has(id)) heldSince.delete(id)
  const guidedHere = [...lastSeen.keys()].filter((a) => {
    const rec = records.get(a)
    const g = rec && currentGoal(rec)
    return (!!g?.guided && (g.verb === 'sight' || g.verb === 'sketch' || g.verb === 'bait' || g.verb === 'tame')) || GILDED_GOALS.includes(g?.id ?? '')
  })
  if (guidedHere.length === 0) return
  let changed = false
  for (const s of world.spawns.values()) {
    if (s.takenBy !== null) continue
    const needed = guidedHere.some((a) => {
      const g = currentGoal(records.get(a)!)!
      if (GILDED_GOALS.includes(g.id)) return s.rarity === 'gilded' && !(world.sightedBy.get(s.id)?.has(a) ?? false)
      if (s.rarity !== 'normal') return false
      const logged = world.sightedBy.get(s.id)?.has(a) ?? false
      return g.verb === 'sight' || g.verb === 'sketch' ? !logged : logged
    })
    if (!needed) continue
    const since = heldSince.get(s.id) ?? now
    heldSince.set(s.id, since)
    if (now - since > HOLD_MAX_MS || spawnEndsAt(s) - now > HOLD_NEAR_MS) continue
    if (s.den) {
      s.hiddenUntil = now + tracking.hideSeconds * 1000
      s.expiresAt = s.hiddenUntil
    } else s.expiresAt = now + cfg.despawnSeconds * 1000
    changed = true
  }
  if (changed) broadcastSpawns()
}

// ---------- The forest-edge night spook (shared/data/spook.json) ----------
// At night a scholar who steps up to the forest may be startled: one carried item falls at their feet as a pickup only they see.
// It is never lost (the pickup lasts spook.pickupSeconds). Rolled once per approach, with a cooldown.
const lastSpookAt = new Map<string, number>()
const nearBefore = new Set<string>()
let spookCounter = 0
// A dropped item nobody picked up (they left, or the pickup ran out) goes back into its owner's satchel: it is never lost (audit, 15 Dec).
async function returnSpooked(p: { sampleId: string; ownedBy?: string | null; collectedBy: Set<string> }, sample: boolean) {
  if (!p.ownedBy || p.collectedBy.has(p.ownedBy)) return
  const rec = await loadForPayout(p.ownedBy)
  if (!rec) return
  const bag = sample ? rec.inventory.samples : rec.inventory.bait
  bag[p.sampleId] = (bag[p.sampleId] ?? 0) + 1
  if (lastSeen.has(p.ownedBy)) sendState(p.ownedBy, rec)
  void saveRecord(rec)
}

function tickSpook(now: number) {
  if (!spookConfig.enabled) return
  const dark = isNightAt(now) && !fogActive(fog, now)
  for (const address of lastSeen.keys()) {
    const at = positionOf(address)
    const rec = records.get(address)
    const near = !!at && nearForest(at.x, at.z)
    const wasNear = nearBefore.has(address)
    if (near) nearBefore.add(address)
    else nearBefore.delete(address)
    if (!near || wasNear || !dark || !at || !rec) continue
    if (!(rec.goals?.done ?? []).includes(ONBOARDING_LAST) || currentGoal(rec)?.guided || held(rec)) continue
    if (now - (lastSpookAt.get(address) ?? 0) < spookConfig.cooldownMinutes * 60_000) continue
    if (Math.random() >= spookConfig.chance) continue
    const drop = pickSpookItem(rec, Math.random)
    if (!drop) continue
    lastSpookAt.set(address, now)
    const bag = drop.kind === 'sample' ? rec.inventory.samples : rec.inventory.bait
    bag[drop.id] = (bag[drop.id] ?? 0) - 1
    if (bag[drop.id] <= 0) delete bag[drop.id]
    const a = Math.random() * Math.PI * 2
    const spot = { x: at.x + Math.cos(a) * spookConfig.dropM, y: 0, z: at.z + Math.sin(a) * spookConfig.dropM }
    const id = `sp${++spookCounter}`
    const node = { id, sampleId: drop.id, position: spot, expiresAt: now + spookConfig.pickupSeconds * 1000, ownedBy: address, collectedBy: new Set<string>() }
    if (drop.kind === 'sample') {
      world.pickups.set(id, node)
      sendPickups(address)
    } else {
      world.forage.set(id, node)
      sendForage(address)
    }
    sendState(address, rec)
    notify(address, spookConfig.lines[Math.floor(Math.random() * spookConfig.lines.length)])
    void saveRecord(rec)
  }
}

const strandedNoted = new Set<string>()
function tickSpawns() {
  const now = Date.now()
  evictAbsent(now)
  const hunting = grandStartAt !== 0 || grandActive() // no weather rolls in over a Grand Hunt's countdown or the hunt itself
  if (!hunting && now >= nextFog && !fogActive(fog, now) && !nightActive(night, now) && lastSeen.size > 0) startFog(now)
  else if (!hunting && !fogActive(fog, now) && !nightActive(night, now) && firstFogDue(now)) startFog(now)
  if ((creditQueue.length > 0 || creditsUnsaved.size > 0 || voteQueue.length > 0) && now - lastCreditTry >= CREDITS_RETRY_MS) {
    void flushCredits()
    void flushVotes()
  }
  if (funnelPending.size > 0 && now % CREDITS_RETRY_MS < 1000) void flushFunnel() // a write that failed
  if (isoWeekKey(now) !== placesWeek) void sendPlaces() // Monday 00:00 UTC: every place is open again
  holdForGuided(now)
  tickGrandHunt(now)
  tickSpook(now)
  for (const s of [...world.spawns.values()]) if (now >= spawnEndsAt(s)) endSpawn(s.id, now) // walked out of its exit
  // A tamed creature walks at its tamer's heels: track the tamer for range checks. It no longer holds its path
  // or a place in the count, so a fresh creature can take over while it follows.
  const wild = [...world.spawns.values()].filter((s) => s.takenBy === null)
  for (const s of world.spawns.values()) {
    if (s.takenBy === null) continue
    const at = positionOf(s.takenBy)
    if (at) world.followers.set(s.id, at)
    else world.followers.delete(s.id)
  }
  // Nobody should wait out the full timer with nothing to find (playtest 11 Nov: a new player told to "log a sighting"
  // with nothing on the grounds for 30 s would have left; 13 Nov: likewise once every wild one is already logged).
  // A guided player on a creature step needs one their screen will show. With none out (all of a kind they have not unlocked,
  // all rare, or theirs was befriended), one comes at once, even past the usual count: waiting for a timer left them with no
  // tracks and no creature (KJ, 27 Nov; before, only the bait and tame steps were hurried, and never past a full count).
  // The later onboarding steps need one too (KJ, 1 Dec: shared/needs.ts), from the kinds that would serve.
  const missing = new Map<string, string[]>()
  for (const a of lastSeen.keys()) {
    const hasFriend = [...world.spawns.values()].some((s) => s.takenBy === a && now < followEndsAt(s))
    const kinds = creatureMissing(records.get(a), wild, (id) => world.sightedBy.get(id)?.has(a) ?? false, hasFriend)
    if (kinds) missing.set(a, kinds)
  }
  const stranded = [...lastSeen.keys()].filter((a) => missing.has(a) || lacksGuidedCreature(records.get(a) && currentGoal(records.get(a)!), unlockedFor(a).map((c) => c.id), wild))
  for (const a of strandedNoted) if (!stranded.includes(a)) strandedNoted.delete(a)
  for (const a of stranded) {
    if (strandedNoted.has(a)) continue
    strandedNoted.add(a)
    if ([...world.spawns.values()].some((s) => s.takenBy !== null && s.takenBy !== a && s.rarity === 'normal')) notify(a, 'Another scholar got there first. A new creature is on its way.')
  }
  if (stranded.length > 0 && wild.length < cfg.concurrency.max + 2) {
    const busy = new Set(wild.map((s) => s.pathId))
    const s = createSpawn(`s${++spawnCounter}`, now, playerPositions(), Math.random, busy, { normal: 1, gilded: 0, iridescent: 0 }, unlockedFor(stranded[0]).filter((c) => missing.get(stranded[0])?.includes(c.id) ?? true), conditionsAt(now, fog, night), denCentres(world.spawns.values()))
    if (s) {
      world.spawns.set(s.id, s)
      world.sightedBy.set(s.id, new Set())
      wild.push(s)
      console.log(`[SERVER] spawn ${s.id}: ${s.creature} for onboarding ${short(stranded[0])} on ${s.pathId}`)
      broadcastSpawns()
    }
  }
  const waiting = lastSeen.size > 0 && someoneWaiting([...lastSeen.keys()], wild, world.sightedBy)
  if (waiting) nextSpawnAtMs = Math.min(nextSpawnAtMs, now + cfg.waitingPlayerSpawnSeconds * 1000)
  const gilders = onGildedGoal()
  // A gilded Mothman the scholar has not unlocked is no use to them (KJ, 25 Nov: it blocked "find a gilded creature"): only one of their unlocked kinds counts.
  const mineGilded = (a: string) => wild.some((s) => s.rarity === 'gilded' && s.takenBy === null && unlockedFor(a).some((c) => c.id === s.creature))
  const forceGilded = gilders.length > 0 && gilders.some((a) => !mineGilded(a)) && wild.length < cfg.concurrency.max + 2
  if (forceGilded || (wild.length < (waiting ? cfg.concurrency.max : targetSpawnCount(lastSeen.size)) && now >= nextSpawnAtMs)) {
    const busy = new Set(wild.map((s) => s.pathId))
    const weights = forceGilded ? { normal: 0, gilded: 1, iridescent: 0 } : nightActive(night, now) ? nightWeights(cfg.rarityWeights) : fogActive(fog, now) ? foggyWeights(cfg.rarityWeights) : cfg.rarityWeights
    const s = createSpawn(`s${++spawnCounter}`, now, playerPositions(), Math.random, busy, weights, forceGilded ? unlockedFor(gilders.find((a) => !mineGilded(a)) ?? gilders[0]) : undefined, conditionsAt(now, fog, night), denCentres(world.spawns.values()))
    nextSpawnAtMs = now + spawnDelayMs(lastSeen.size, Math.random)
    if (s) {
      world.spawns.set(s.id, s)
      world.sightedBy.set(s.id, new Set())
      console.log(`[SERVER] spawn ${s.id}: ${s.creature} ${s.weightKg} kg on ${s.pathId} (${wild.length + 1} wild, ${lastSeen.size} players)`)
      broadcastSpawns()
    }
  }
  let pickupsChanged = false
  for (const [id, p] of world.pickups) {
    if (now < p.expiresAt + PICKUP_GRACE_MS) continue // a tap just as it fades still counts (KJ, 17 Nov)
    world.pickups.delete(id)
    if (id.startsWith('sp')) void returnSpooked(p, true)
    pickupsChanged = true
  }
  for (const [spawnId, enc] of world.encounters) if (now >= enc.endsAt) void endEncounter(spawnId)
  while ([...world.pickups.values()].filter((p) => !p.ownedBy).length < targetPickupCount(lastSeen.size)) { // a companion's finds are extra
    const p = rollPickup(`k${++pickupCounter}`, now, playerPositions(), Math.random, studiedHere(), undefined, findSpots())
    world.pickups.set(p.id, { ...p, collectedBy: new Set() })
    pickupsChanged = true
  }
  for (const a of gilders) {
    const has = [...world.pickups.values()].some((p) => !p.ownedBy && !p.collectedBy.has(a) && rarityOf(itemList.find((i) => i.id === p.sampleId)) === 'gilded')
    if (has) continue
    const p = rollPickup(`k${++pickupCounter}`, now, playerPositions(), Math.random, unlockedFor(a).map((c) => c.id), 'gilded', findSpots())
    world.pickups.set(p.id, { ...p, collectedBy: new Set() })
    pickupsChanged = true
  }
  for (const a of lastSeen.keys()) {
    const wanted = sampleWanted(records.get(a) ?? null)
    if (!wanted) continue
    const has = [...world.pickups.values()].some((p) => {
      const item = itemList.find((i) => i.id === p.sampleId)
      return !p.ownedBy && !p.collectedBy.has(a) && item?.creature === wanted.creature && rarityOf(item) === wanted.tier
    })
    if (has) gildedDueAt.set(a, now + GILDED_SAMPLE_GAP_MS)
    else if (now >= (gildedDueAt.get(a) ?? 0)) {
      const p = rollPickup(`k${++pickupCounter}`, now, playerPositions(), Math.random, [wanted.creature], wanted.tier, findSpots())
      world.pickups.set(p.id, { ...p, collectedBy: new Set() })
      pickupsChanged = true
    }
  }
  if (pickupsChanged) lastSeen.forEach((_t, address) => sendPickups(address))
  tickForage(now)
}

// ---------- Podiums (World-wide, persisted) ----------
// Same guard as player records: never written before a confirmed read. If the read fails, podiums stay silhouettes.
let worldRecord: WorldRecord | null = null
let worldLoading: Promise<WorldRecord | null> | null = null

function loadWorldRecord(): Promise<WorldRecord | null> {
  if (worldRecord) return Promise.resolve(worldRecord)
  if (!worldLoading) worldLoading = readWorldRecord().finally(() => (worldLoading = null))
  return worldLoading
}

async function readWorldRecord(): Promise<WorldRecord | null> {
  try {
    const stored = await Storage.get<WorldRecord>(WORLD_KEY)
    const rec = stored ?? newWorldRecord()
    if (stored) normaliseWorldRecord(rec)
    worldRecord = rec
    console.log(`[SERVER] world record ${stored ? 'loaded' : 'created'}`)
    sendPodiums()
    sendLeaders()
    return rec
  } catch (e) {
    console.log('[SERVER] world record read FAILED, podiums show silhouettes only', e)
    return null
  }
}

const creatureNameOf = (id: string) => catalogue.find((c) => c.id === id)?.name ?? 'creature'

// The other scholars who logged a Grand Hunt beast, by name, for its podium.
function helperNames(spawnId: string, tamer: string): string[] {
  return [...(world.sightedBy.get(spawnId) ?? [])].filter((a) => a.toLowerCase() !== tamer.toLowerCase()).map((a) => nameOf(a) ?? 'a scholar')
}

// The return counters of whoever is online right now (V1 tracking): arrivals and finished loops per scholar, and the totals.
// Only scholars the server has loaded; a full cohort readout needs the records exported (Storage cannot be listed from here).
function trackingSummary(): string {
  const online = [...lastSeen.keys()].map((a) => records.get(a)).filter((r): r is PlayerRecord => !!r)
  if (online.length === 0) return 'Tracking: nobody loaded.'
  const visits = online.map((r) => r.visits ?? 0)
  const loops = online.map((r) => r.loopsCompleted ?? 0)
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  const returned = visits.filter((v) => v > 1).length
  return `Tracking, ${online.length} online: arrivals ${sum(visits)} (returned ${returned}), loops ${sum(loops)} (${loops.filter((l) => l > 0).length} scholars finished one).`
}

// The community vote (shared/data/vote.json): one answer per wallet per round. Every ask and answer goes on the vote sheet; the
// world record keeps the counts, with admins left out of them.
function voteCounts(world: WorldRecord): NonNullable<WorldRecord['votes']> {
  if (world.votes?.round !== voteConfig.round) world.votes = { round: voteConfig.round, tally: {} }
  return world.votes
}
async function voteAsked(address: string) {
  const rec = records.get(address)
  if (!rec || !voteDue(rec)) return
  const first = !wasAsked(rec)
  const now = Date.now()
  rec.stamps = { ...(rec.stamps ?? {}), [`${askedPrefix()}${new Date(now).toISOString().slice(0, 10)}`]: 1 }
  sendState(address, rec)
  void saveRecord(rec)
  if (!first) return
  logVote(rec, 'asked', '', now)
  const world = await loadWorldRecord()
  if (!world || isAdmin(address)) return
  const counts = voteCounts(world)
  counts.asked = (counts.asked ?? 0) + 1
  saveWorld(`vote asked ${short(address)}`)
}
async function castVote(address: string, want: string, creature: string) {
  const rec = records.get(address)
  if (!rec || !voteAllows(rec, want, creature)) return
  rec.vote = { round: voteConfig.round, creature, want } // taken before any await, so a double tap cannot count twice
  const world = await loadWorldRecord()
  if (!world) {
    rec.vote = undefined
    return notify(address, 'Your answer could not be saved. Try the phone again soon.', true)
  }
  logVote(rec, want, creature, Date.now())
  const counts = voteCounts(world)
  counts.voices = addVoice(counts.voices ?? [], { address, name: nameOf(address) ?? short(address), want, creature, admin: isAdmin(address), at: Date.now() })
  if (!isAdmin(address)) {
    counts.wants = { ...counts.wants, [want]: (counts.wants?.[want] ?? 0) + 1 }
    if (creature) counts.tally[creature] = (counts.tally[creature] ?? 0) + 1
  }
  saveWorld(`vote ${want} ${creature}`)
  console.log(`[SERVER] VOTE round ${voteConfig.round}: ${short(address)} -> ${want} ${creature}`)
  sendState(address, rec)
  if (!(await saveRecord(rec))) notify(address, 'Progress could not be saved just now.')
}
async function sendVoteReport(to: string) {
  const world = await loadWorldRecord()
  if (!world) return notify(to, 'Vote counts unavailable.')
  const c = world.votes?.round === voteConfig.round ? world.votes : undefined
  const n = (k: 'yes' | 'perhaps' | 'no') => c?.wants?.[k] ?? 0
  const picks = voteConfig.candidates.map((id) => `${rumoured.find((r) => r.id === id)?.name ?? id} ${c?.tally[id] ?? 0}`).join(', ')
  const counts = `Asked ${c?.asked ?? 0}, love it ${n('yes')}, maybe ${n('perhaps')}, no ${n('no')} (admins left out). First choice: ${picks}.`
  room.send('voteReport', { json: JSON.stringify(voteReport(counts, c?.voices ?? [])) }, { to: [to] })
}

// ---------- The Mothman set (shared/drop.ts) ----------
// Hours of active play: a heartbeat that saw the player move or tap adds the time since the last heartbeat (up to ACTIVE_STEP_S).
// Kept in memory with the record and saved every ten minutes of play, or with the record's next save.
const lastPing = new Map<string, number>()
function countActive(address: string, active: boolean, now: number) {
  const before = lastPing.get(address)
  lastPing.set(address, now)
  const rec = records.get(address)
  if (!active || before === undefined || !rec) return
  const was = rec.activeS ?? 0
  rec.activeS = was + Math.min(ACTIVE_STEP_S, Math.max(0, (now - before) / 1000))
  if (Math.floor(rec.activeS / 600) > Math.floor(was / 600)) void saveRecord(rec)
}

// A claim goes to Decentraland's Rewards service with the piece's dispenser key (a server env var, never sent to players). The
// dispenser itself keeps one per address and the weekly batches. A refusal is told apart by the service's `code` (refusalText).
const claiming = new Set<string>()
async function claimPiece(address: string, pieceId: string) {
  const rec = records.get(address)
  const piece = pieceById(pieceId)
  if (!rec || !piece) return
  const answer = (ok: boolean, text: string) => room.send('pieceResult', { piece: piece.id, ok, text }, { to: [address] })
  if (pieceState(rec, piece) !== 'ready') return answer(false, pieceState(rec, piece) === 'claimed' ? `Already yours: ${piece.name}.` : `Not earned yet: ${piece.name}.`)
  // A guest has no wallet of their own: a piece minted to the guest address would be lost to them.
  if (isGuestAddress(address)) return answer(false, 'Sign in with a wallet to receive it. Your progress is kept.')
  const key = `${address}:${piece.id}`
  if (claiming.has(key)) return
  claiming.add(key)
  try {
    const secret = await EnvVar.get(piece.keyVar).catch(() => '')
    if (!secret) return answer(false, `Not ready yet: ${piece.name}. Ask again soon.`)
    let reward = ''
    let code: string | undefined
    try {
      const res = await fetch(drop.rewardsUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaign_key: secret, beneficiary: address }) })
      const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: { id?: string }[]; error?: string; code?: string } | null
      if (res.ok && body?.ok && body.data?.[0]?.id) reward = body.data[0].id
      else code = body?.code ?? `http_${res.status}`
      if (!reward) console.log(`[SERVER] DROP ${piece.id} refused for ${short(address)}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`)
    } catch (e) {
      console.log(`[SERVER] DROP ${piece.id} could not reach the Rewards service`, e)
      return answer(false, 'The tailor could not be reached. Try again soon.')
    }
    // The dispenser keeps one per address: "already" means this wallet has had it from the dispenser, so it is theirs; stop offering it.
    if (!reward && /already|limit|assigned/.test((code ?? '').toLowerCase())) reward = 'dispenser'
    if (reward === 'dispenser') {
      rec.wearables = { ...(rec.wearables ?? {}), [piece.id]: { at: Date.now(), reward } }
      sendState(address, rec)
      void saveRecord(rec)
      return answer(false, refusalText(code, piece.name))
    }
    if (!reward) return answer(false, refusalText(code, piece.name))
    rec.wearables = { ...(rec.wearables ?? {}), [piece.id]: { at: Date.now(), reward } }
    console.log(`[SERVER] DROP ${piece.id} -> ${short(address)} (${reward})`)
    sendState(address, rec)
    if (!(await saveRecord(rec))) console.log(`[SERVER] DROP ${piece.id} for ${short(address)} granted but the record save FAILED`)
    answer(true, `Yours: ${piece.name}. It reaches your backpack soon.`)
    const world = await loadWorldRecord()
    if (world) {
      world.drop = { ...(world.drop ?? {}), [piece.id]: (world.drop?.[piece.id] ?? 0) + 1 }
      saveWorld(`drop ${piece.id}`)
    }
  } finally {
    claiming.delete(key)
  }
}

// Rows wait here until written; one write at a time, and the sheet is only written over after a confirmed read.
const voteQueue: VoteRow[] = []
let votesFlushing = false
function logVote(rec: PlayerRecord, event: VoteRow['event'], creature: string, at: number) {
  voteQueue.push({ at, round: voteConfig.round, address: rec.address, event, creature, visitDays: rec.visitDays.length, goalsDone: rec.goals?.done.length ?? 0, guest: isGuestAddress(rec.address), admin: isAdmin(rec.address), name: nameOf(rec.address) ?? '' })
  void flushVotes()
}
async function flushVotes() {
  if (votesFlushing || voteQueue.length === 0) return
  votesFlushing = true
  try {
    const batch = voteQueue.slice()
    const stored = await Storage.get<string>(VOTES_KEY)
    if (await Storage.set(VOTES_KEY, appendVotes(stored, batch))) voteQueue.splice(0, batch.length)
    else console.log('[SERVER] vote sheet write FAILED')
  } catch (e) {
    console.log('[SERVER] vote sheet read or write FAILED', e) // kept in the queue; retried with the credits log
  } finally {
    votesFlushing = false
  }
}

async function recordPodium(spawn: Spawn, tamer: string) {
  const rec = await loadWorldRecord()
  if (!rec) return
  recordTame(rec, spawn, tamer, nameOf(tamer), Date.now(), spawn.grand ? helperNames(spawn.id, tamer) : [])
  sendPodiums()
  saveWorld(`podium ${spawn.creature}: ${spawn.weightKg} kg by ${short(tamer)}`)
}

// World record saves one at a time: Storage rewrites the whole value, and two overlapping writes can lose one (the
// podium and the leaderboard both write it). Each save writes the latest in-memory record.
let worldSaves: Promise<void> = Promise.resolve()
// One write in flight and at most one waiting (audit, 11 Dec: every leaderboard change chained a whole-record write, so a busy server built an
// ever-longer queue of identical writes). The waiting write sends the record as it is when it runs, so nothing is lost.
let worldSaveWaiting = false
function saveWorld(why: string) {
  if (worldSaveWaiting) return
  worldSaveWaiting = true
  worldSaves = worldSaves.then(async () => {
    worldSaveWaiting = false
    if (!worldRecord) return
    if (!(await Storage.set(WORLD_KEY, worldRecord))) console.log(`[SERVER] world record save FAILED (${why})`)
    else console.log(`[SERVER] world record saved: ${why}`)
  })
}

// What a present player looks like, for the top scholar's stand (KJ, 10 Dec: "match the top scholar's outfit and overall appearance").
// Null when the avatar data is not there (a phone may not send it): the stand keeps the last look it had.
function lookOf(address: string): AvatarLook | null {
  const e = avatarOf(address)
  const base = e !== null ? AvatarBase.getOrNull(e) : null
  const worn = e !== null ? AvatarEquippedData.getOrNull(e) : null
  if (!base?.bodyShapeUrn || !worn) return null
  const rgb = (c: { r: number; g: number; b: number } | undefined, d: number[]) => (c ? [c.r, c.g, c.b] : d)
  return { body: base.bodyShapeUrn, skin: rgb(base.skinColor, [0.8, 0.65, 0.55]), hair: rgb(base.hairColor, [0.2, 0.15, 0.1]), eyes: rgb(base.eyesColor, [0.3, 0.22, 0.15]), wearables: [...worn.wearableUrns] }
}

// ---------- The Scholars board: the top scholars by rank points (shared/ranks.ts) ----------
const LEADERS = 40 // the roster every Town Board category ranks (shared/boards.ts); the wall shows the top few of each
function sendLeaders(to?: string[]) {
  // Only the leader is drawn as a figure: the other rows' outfits made this tens of kilobytes (audit, 14 Dec).
  const payload = { json: JSON.stringify(worldRecord ? (worldRecord.leaders ?? []).map((l, i) => (i ? { ...l, look: undefined } : l)) : null) }
  if (to) room.send('leadersUpdate', payload, { to })
  else room.send('leadersUpdate', payload)
}
const broadcastLeadersNow = () => sendLeaders()
// The board changes with every point anyone earns: its saves are gathered into one write every 15 s (the rows are rebuilt from each
// player's own record at their next save, so a restart inside the gap loses nothing that matters).
let leaderSaveTimer: ReturnType<typeof setTimeout> | null = null
let leaderSaveWhy = ''
function saveWorldSoon(why: string) {
  leaderSaveWhy = why
  if (leaderSaveTimer) return
  leaderSaveTimer = setTimeout(() => {
    leaderSaveTimer = null
    saveWorld(leaderSaveWhy)
  }, 15000)
}
// Puts this player on the board at their current points, if they make the top LEADERS. Saved and sent only on a change.
async function updateLeaders(rec: PlayerRecord) {
  const world = await loadWorldRecord()
  if (!world) return
  const points = scholarPoints(rec)
  const me = rec.address.toLowerCase()
  const list = (world.leaders ?? []).filter((l) => l.address.toLowerCase() !== me)
  const look = lookOf(rec.address) ?? (world.leaders ?? []).find((l) => l.address.toLowerCase() === me)?.look
  const row = { address: me, name: nameOf(rec.address), points, title: rankTitle(rec), ...scholarStats(rec), ...(look ? { look } : {}) }
  const next = [...list, row].sort((a, b) => b.points - a.points).slice(0, LEADERS)
  if (JSON.stringify(next) === JSON.stringify(world.leaders ?? [])) return
  world.leaders = next
  dirty.add(broadcastLeadersNow) // batched with the other whole-room lists (audit, 15 Dec: this went out on every point)
  saveWorldSoon(`leaderboard: ${short(rec.address)} ${points} points`)
}

// ---------- The Book of Firsts (shared/firsts.ts) ----------
async function bookFirsts(rec: PlayerRecord) {
  const world = await loadWorldRecord()
  const name = nameOf(rec.address)
  if (!world || !adminsKnown || isAdmin(rec.address) || !name || keptOutOfBook(name)) return // a name still unknown is written in at the next save
  const book = (world.firsts = world.firsts ?? {})
  const fresh = claimFirsts(book, rec, name, Date.now())
  if (fresh.length === 0) return
  sendPodiums()
  saveWorld(`firsts: ${fresh.join(' ')}`)
  notify(rec.address, fresh.length === 1 ? `Your name is in the Book of Firsts: ${entryLabel(fresh[0])}.` : `Your name is in the Book of Firsts, ${fresh.length} times over!`)
  // A first golden or iridescent friend is news for everyone (the one the World already heard).
  for (const key of fresh) {
    const [creature, tier] = key.split(':')
    if (tier !== 'gilded' && tier !== 'iridescent') continue
    const line = `${name} is the first to befriend a ${rarityWord(tier)} ${creatureNameOf(creature)}!`
    for (const a of lastSeen.keys()) if (a !== rec.address) notify(a, line)
  }
}

// Names KJ asked to keep out of the book (15 Dec: Drake Dawnblade). Struck at every server start and never written in again.
const KEPT_OUT_OF_BOOK = new Set(['drake dawnblade'])
const keptOutOfBook = (name: string | null) => name !== null && KEPT_OUT_OF_BOOK.has(name.trim().toLowerCase())

// Admins test everything first: their names come out of the book (KJ, 14 Dec).
async function strikeAdmins() {
  const world = await loadWorldRecord()
  if (!world?.firsts || !strikeFirsts(world.firsts, (address, name) => isAdmin(address) || keptOutOfBook(name))) return
  sendPodiums()
  saveWorld('Book of Firsts: admin names struck out')
}

// ---------- Admins ----------
// Wallets allowed to use admin tools, from the server environment variable ADMIN_ADDRESSES (comma-separated), set with
// `npx sdk-commands storage env set ADMIN_ADDRESSES --value 0x…,0x…`. Kept out of the public repo. Empty = no admins.
let admins = new Set<string>()
let adminsKnown = false // nothing is written in the Book of Firsts before we know who the admins are
const ADMIN_GRANT_MAX = 10_000
const isAdmin = (address: string) => admins.has(address.toLowerCase())

async function loadAdmins() {
  try {
    const list = await EnvVar.get('ADMIN_ADDRESSES')
    admins = new Set(list.split(',').map((a) => a.trim().toLowerCase()).filter((a) => a !== ''))
    console.log(`[SERVER] admins loaded: ${admins.size}`)
    adminsKnown = true
    void strikeAdmins()
    for (const address of lastSeen.keys()) if (isAdmin(address)) room.send('adminStatus', { on: true }, { to: [address] })
  } catch (e) {
    console.log('[SERVER] admin list read FAILED', e)
  }
}

// Restart a player's goal track (onboarding included). Their other progress is untouched.
async function resetGoals(admin: string, requested: string) {
  if (!isAdmin(admin)) return console.log('[SERVER] adminResetGoals refused for', short(admin))
  // Use the address exactly as this server knows the player (records are keyed by it); the panel sends lowercase.
  const target = [...lastSeen.keys()].find((a) => a.toLowerCase() === requested.toLowerCase()) ?? requested
  const rec = await loadForPayout(target)
  if (!rec) return notify(admin, 'Could not load that player.')
  rec.goals = { done: [], progress: null }
  if (!(await saveRecord(rec))) return notify(admin, 'Reset not saved. Try again.')
  broadcastRanks()
  if (lastSeen.has(target)) {
    sendState(target, rec)
    sendPickups(target) // rumour samples hide again until onboarding is done
    if (target !== admin) notify(target, 'Your Academy goals were restarted.')
  }
  notify(admin, `Goals restarted for ${nameOf(target) ?? short(target)}.`)
  console.log(`[SERVER] admin ${short(admin)} reset goals for ${short(target)}`)
}

// Restart a player's quests for this week, for testing. Also removes them from this week's Marketplace Credits log,
// so a re-run can never put the same wallet on the payout list twice; the rest of the list re-ranks.
async function resetQuests(admin: string, requested: string) {
  if (!isAdmin(admin)) return console.log('[SERVER] adminResetQuests refused for', short(admin))
  const target = [...lastSeen.keys()].find((a) => a.toLowerCase() === requested.toLowerCase()) ?? requested
  const rec = await loadForPayout(target)
  if (!rec) return notify(admin, 'Could not load that player.')
  const week = isoWeekKey(Date.now())
  rec.quests = rec.quests.filter((q) => q.weekKey !== week)
  rec.commissions = undefined // fresh commissions too
  refillCommissions(rec)
  const rows = await creditWeek(week)
  if (!rows) return notify(admin, 'Credits list not readable right now. Nothing changed.')
  const kept = rows.filter((r) => r.address.toLowerCase() !== target.toLowerCase())
  if (kept.length !== rows.length) {
    rows.splice(0, rows.length, ...kept)
    creditsUnsaved.add(week)
    void flushCredits()
    void sendPlaces()
  }
  if (!(await saveRecord(rec))) return notify(admin, 'Reset not saved. Try again.')
  broadcastRanks()
  if (lastSeen.has(target)) sendState(target, rec)
  notify(admin, `Weekly quests restarted for ${nameOf(target) ?? short(target)}.`)
  console.log(`[SERVER] admin ${short(admin)} reset ${week} quests for ${short(target)} (credits rows removed: ${rows.length === kept.length ? 0 : 'yes'})`)
}

// Start a player over as a brand-new scholar, to replay onboarding from the first step (KJ, 13 Nov). Everything on the
// record goes back to a new player's (Guineas, satchel, guide, goals, quests, upgrades, residents, stamps); only their
// Settings are kept. They leave this week's Marketplace Credits list (as Restart quests does), their companions head
// home, and the grounds forget them. The panel asks for a second tap first.
async function resetNewPlayer(admin: string, requested: string) {
  if (!isAdmin(admin)) return console.log('[SERVER] adminResetNewPlayer refused for', short(admin))
  const target = [...lastSeen.keys()].find((a) => a.toLowerCase() === requested.toLowerCase()) ?? requested
  const rec = await loadForPayout(target)
  if (!rec) return notify(admin, 'Could not load that player.')
  const week = isoWeekKey(Date.now())
  const rows = await creditWeek(week)
  if (!rows) return notify(admin, 'Credits list not readable right now. Nothing changed.')
  const kept = rows.filter((r) => r.address.toLowerCase() !== target.toLowerCase())
  if (kept.length !== rows.length) {
    rows.splice(0, rows.length, ...kept)
    creditsUnsaved.add(week)
    void flushCredits()
    void sendPlaces()
  }
  const now = Date.now()
  startOver(rec, now)
  logSteps(rec, ['arrived'])
  for (const seen of world.sightedBy.values()) seen.delete(target)
  for (const p of world.pickups.values()) p.collectedBy.delete(target)
  for (const s of world.spawns.values()) if (s.takenBy?.toLowerCase() === target.toLowerCase() && s.tamedAt !== null) s.followUntil = now
  if (!(await saveRecord(rec))) return notify(admin, 'Reset not saved. Try again.')
  broadcastRanks()
  broadcastPens()
  broadcastLanterns() // theirs is gone for everyone
  broadcastSpawns()
  void updateLeaders(rec)
  if (lastSeen.has(target)) {
    sendState(target, rec)
    room.send('sightingsForgotten', {}, { to: [target] })
    sendPickups(target)
    notify(target, 'You are starting over as a new scholar. Welcome to the Academy!')
  }
  if (target !== admin) notify(admin, `${nameOf(target) ?? short(target)} starts over as a new player.`)
  console.log(`[SERVER] admin ${short(admin)} reset ${short(target)} to a new player`)
}

// Test the Sanctuary mutations: each press moves every resident on to the next mutation in sanctuary.json (starting from
// the first), so a pen of seven shows all seven looks.
async function mutateAll(admin: string, requested: string) {
  if (!isAdmin(admin)) return console.log('[SERVER] adminMutate refused for', short(admin))
  const target = [...lastSeen.keys()].find((a) => a.toLowerCase() === requested.toLowerCase()) ?? requested
  const rec = await loadForPayout(target)
  if (!rec) return notify(admin, LOAD_FAILED)
  const ms = sanctuaryCfg.mutations
  const rs = rec.residents ?? []
  if (rs.length === 0) return notify(admin, 'That scholar has no Sanctuary creatures.')
  rs.forEach((r, i) => {
    const at = ms.findIndex((m) => m.id === r.mutation)
    r.mutation = ms[(at + 1 + (at < 0 ? i : 0)) % ms.length].id
  })
  if (!(await saveRecord(rec))) return notify(admin, 'Not saved. Try again.')
  broadcastPens()
  if (lastSeen.has(target)) sendState(target, rec)
  notify(admin, `Residents now: ${rs.map((r) => r.mutation).join(', ')}`)
}

// Field guide back to a new player's: every creature unseen (unlocks re-applied, so gated ones lock again), no
// identified samples, samples dropped from the satchel (a locked creature's sample could not be filed). Live creatures
// and samples on the grounds forget this player too, so they can be sighted and collected again at once. Guineas,
// bait, goals and quests are untouched (they have their own buttons).
async function resetGuide(admin: string, requested: string) {
  if (!isAdmin(admin)) return console.log('[SERVER] adminResetGuide refused for', short(admin))
  const target = [...lastSeen.keys()].find((a) => a.toLowerCase() === requested.toLowerCase()) ?? requested
  const rec = await loadForPayout(target)
  if (!rec) return notify(admin, 'Could not load that player.')
  rec.creatures = {}
  rec.identifiedSamples = []
  rec.rumours = {}
  rec.inventory.samples = {}
  normaliseRecord(rec, Date.now())
  for (const seen of world.sightedBy.values()) seen.delete(target)
  for (const p of world.pickups.values()) p.collectedBy.delete(target)
  if (!(await saveRecord(rec))) return notify(admin, 'Reset not saved. Try again.')
  broadcastRanks()
  if (lastSeen.has(target)) {
    sendState(target, rec)
    room.send('sightingsForgotten', {}, { to: [target] })
    sendPickups(target)
    if (target !== admin) notify(target, 'Your field guide was restarted.')
  }
  notify(admin, `Field guide restarted for ${nameOf(target) ?? short(target)}.`)
  console.log(`[SERVER] admin ${short(admin)} reset the field guide for ${short(target)}`)
}

// ---------- Group check (module 4) ----------
// Another present player within groupRangeM of this one, from the server's own view of positions.
function othersNear(address: string): boolean {
  const me = positionOf(address)
  if (!me) return false
  for (const other of lastSeen.keys()) {
    if (other === address) continue
    const at = positionOf(other)
    if (at && Math.hypot(at.x - me.x, at.z - me.z) <= cfg.groupRangeM) return true
  }
  return false
}

// ---------- Step tracking (shared/funnel.ts) ----------
// One sheet per arrival day. Rows wait here until written; one write at a time (overlapping Storage writes lose
// updates), and a day is never written before a confirmed read.
const funnelDays = new Map<string, FunnelRow[]>()
const funnelPending = new Map<string, FunnelRow>() // by day, address and arrival
let funnelFlushing = false

// Prints each step and queues the scholar's row.
function logSteps(rec: PlayerRecord, steps: FunnelStep[]) {
  if (!rec.funnel || steps.length === 0) return
  for (const s of steps) console.log(`[FUNNEL] ${s} ${short(rec.address)} ${rec.funnel[s]}s`)
  funnelPending.set(`${dayOf(rec.firstVisit)}|${rec.address}|${rec.firstVisit}`, { address: rec.address, arrivedAt: rec.firstVisit, guest: isGuestAddress(rec.address), admin: isAdmin(rec.address), steps: { ...rec.funnel } })
  void flushFunnel()
}

// Notes any of these steps not reached before. True if the record changed (the caller saves it).
function trackSteps(rec: PlayerRecord, steps: FunnelStep[]): boolean {
  const reached = markSteps(rec, steps, Date.now())
  logSteps(rec, reached)
  return reached.length > 0
}

async function flushFunnel() {
  if (funnelFlushing) return
  funnelFlushing = true
  try {
    while (funnelPending.size > 0) {
      const day = [...funnelPending.keys()][0].split('|')[0]
      let rows = funnelDays.get(day)
      if (!rows) {
        const stored = await Storage.get<string>(funnelKey(day))
        rows = stored ? funnelFromCsv(stored) : []
        funnelDays.set(day, rows)
      }
      const batch = [...funnelPending].filter(([k]) => k.startsWith(`${day}|`))
      for (const [, row] of batch) upsert(rows, row)
      if (!(await Storage.set(funnelKey(day), funnelToCsv(rows)))) return console.log('[SERVER] funnel write FAILED for', day)
      for (const [k, row] of batch) if (funnelPending.get(k) === row) funnelPending.delete(k) // a newer row stays queued
    }
  } catch (e) {
    console.log('[SERVER] funnel read or write FAILED', e) // kept in the queue; retried on the next tick
  } finally {
    funnelFlushing = false
  }
}

// ---------- Marketplace Credits log (module 4) ----------
// Paid-quest completions, appended in order to credits-<week>.csv. Same guard as every other record: a week's file
// is never written before a confirmed read. Completions wait in a queue until written, retried every 30 s.
const creditWeeks = new Map<string, Completion[]>() // weeks read from Storage
const creditQueue: Completion[] = []
const creditsUnsaved = new Set<string>() // weeks whose last write failed; rewritten on the next retry
let creditsFlushing = false
let lastCreditTry = 0

function logCompletion(address: string, questId: string, at: number) {
  creditQueue.push({ week: isoWeekKey(at), at, questId, address, name: nameOf(address) ?? '', guest: isGuestAddress(address) })
  console.log(`[SERVER] credits: ${questId} completed by ${short(address)}`)
  void flushCredits()
}

// A week's log, read from Storage once and then kept in memory. Null if the read failed (never written over then).
async function creditWeek(week: string): Promise<Completion[] | null> {
  const cached = creditWeeks.get(week)
  if (cached) return cached
  try {
    const stored = await Storage.get<string>(creditsKey(week))
    const rows = stored ? fromCsv(stored) : []
    creditWeeks.set(week, rows)
    return rows
  } catch (e) {
    console.log('[SERVER] credits read FAILED for', week, e)
    return null
  }
}

// Paid-quest completions logged before places were saved on records (11 Nov) never got one, and waited forever on
// "Recording your place". On load, look the player up in that week's log and save their place.
async function backfillPlaces(rec: PlayerRecord) {
  let changed = false
  for (const p of rec.quests) {
    if (p.completedAt === null || p.credit || !questById(p.questId)?.paid) continue
    const rows = await creditWeek(p.weekKey)
    const i = rows?.findIndex((r) => r.questId === p.questId && r.address.toLowerCase() === rec.address.toLowerCase()) ?? -1
    if (!rows || i < 0) continue
    p.credit = placeOf(rows, i, economy.paidCapPerWeek)
    changed = true
  }
  if (!changed || !(await saveRecord(rec))) return
  if (lastSeen.has(rec.address)) sendState(rec.address, rec)
}

// "N of 20 places left this week" on the paid quest card. Sent on join, after every new completion and when the week
// turns. Nothing is sent while the week's log cannot be read, so the card shows no count rather than a wrong one.
let placesWeek = ''
async function sendPlaces(to?: string[]) {
  const week = isoWeekKey(Date.now())
  if (!to) placesWeek = week // set before the read, so a failed read is not retried every tick
  const rows = await creditWeek(week)
  if (!rows) return
  const payload = { week, left: placesLeft(rows, economy.paidCapPerWeek) }
  if (to) room.send('creditPlaces', payload, { to })
  else room.send('creditPlaces', payload)
}

async function flushCredits() {
  if (creditsFlushing) return
  creditsFlushing = true
  lastCreditTry = Date.now()
  try {
    while (creditQueue.length > 0) {
      const c = creditQueue[0]
      const rows = await creditWeek(c.week)
      if (!rows) return // read failed: retried on the next tick
      rows.push(c)
      creditQueue.shift()
      creditsUnsaved.add(c.week)
      void confirmPlace(c, placeOf(rows, rows.length - 1, economy.paidCapPerWeek))
      if (c.week === isoWeekKey(Date.now())) void sendPlaces()
    }
    for (const week of [...creditsUnsaved]) {
      const rows = creditWeeks.get(week)
      if (rows && (await Storage.set(creditsKey(week), toCsv(rows, economy.paidCapPerWeek)))) creditsUnsaved.delete(week)
      else console.log('[SERVER] credits save FAILED for', week, '- will retry')
    }
  } finally {
    creditsFlushing = false
  }
}

// Saves the player's place on their record and tells them plainly, so they know whether credits are coming and to
// which wallet (KJ pays them by hand from the CSV; playtest 11 Nov: it must be easy and unmistakable).
async function confirmPlace(c: Completion, place: { rank: number | null; eligible: boolean }) {
  const rec = await loadForPayout(c.address)
  const p = rec?.quests.find((q) => q.questId === c.questId && q.weekKey === c.week)
  if (!rec || !p) return
  p.credit = place
  if (!(await saveRecord(rec))) console.log('[SERVER] credit place save FAILED for', short(c.address))
  if (!lastSeen.has(c.address)) return
  sendState(c.address, rec)
  notify(
    c.address,
    place.eligible
      ? `You placed #${place.rank} this week. Marketplace Credits will be sent to your wallet.`
      : c.guest
        ? 'Guests cannot receive Marketplace Credits. Log in with a wallet next time.'
        : `All ${economy.paidCapPerWeek} places are taken this week. Try again next week.`
  )
}

// ---------- Intents ----------
// Everything between the record load and the first await afterwards is synchronous, so a spawn's
// check-and-claim (sighting marks, first tamer) can never interleave with another player's intent.
// "Get closer" when the player was in reach (playtest 13 Nov, a sample picked up while the notice said Get closer):
// the server's copy of a player's position arrives with the network, so a player who taps as they arrive is still
// metres back on the server. A refusal on range alone is retried for up to RETRY_MS * RETRIES while that copy catches
// up, and only the last one is said. Nothing changes on a refusal, so retrying is safe.
const RETRY_MS = 300
const RETRIES = 5
const retries: { address: string; intent: Intent; at: number; tries: number }[] = []
function retryDue() {
  const now = Date.now()
  for (let i = retries.length - 1; i >= 0; i--) {
    const r = retries[i]
    if (r.at > now) continue
    retries.splice(i, 1)
    void handleIntent(r.address, r.intent, r.tries)
  }
}

async function handleIntent(address: string, intent: Intent, tries = 0) {
  const now = Date.now()
  const fresh = touch(address, now)
  if (fresh) syncWorld(address) // first contact since a server restart
  if (tries === 0 && !allow(address, now)) return
  const rec = await loadRecord(address)
  if (!rec) return notify(address, LOAD_FAILED)
  if (fresh && lanternLit(rec)) broadcastLanterns()
  if (fresh) broadcastRanks()
  if (fresh) givePen(address)
  const pos = positionOf(address)
  if (!pos && intent.type !== 'claimQuest' && intent.type !== 'claimCommission' && !unplaced.has(address.toLowerCase())) {
    unplaced.add(address.toLowerCase())
    const e = avatarOf(address)
    const t = e !== null ? Transform.getOrNull(e)?.position : undefined
    console.log(`[SERVER] no reported position for ${short(address)} yet (avatar: ${e === null ? 'no entity' : t ? `transform ${t.x},${t.y},${t.z}` : 'no transform'}). Range checks skipped until their client reports one`)
  }
  const rankBefore = rankIndex(rec)
  const pointsBefore = scholarPoints(rec)
  const residentsBefore = residentsKey(rec)
  const hidingBefore = intent.type === 'search' ? world.spawns.get(intent.spawnId)?.den : undefined
  const result = applyIntent(rec, intent, world, Date.now(), pos, othersNear(address))
  for (const id of result.completed ?? []) {
    if (questById(id)?.paid) logCompletion(address, id, Date.now())
  }
  if (result.debug || result.tooFar) console.log(`[SERVER] ${short(address)} ${result.debug ?? result.notices[0]}${result.tooFar ? ` (try ${tries + 1} of ${RETRIES + 1})` : ''}`)
  if (result.tooFar && tries < RETRIES) {
    retries.push({ address, intent, at: Date.now() + RETRY_MS, tries: tries + 1 })
    return
  }
  // A pickup is answered before any record that reflects it goes out (shared/pending.ts).
  if (intent.type === 'collectSample' || intent.type === 'collectForage') room.send('pickupSettled', { pickupId: intent.pickupId, ok: result.ok }, { to: [address] })
  // One toast per action. A predicted intent's client already said what happened: the server speaks only to refuse.
  // Admins see the server's own measurement on a range refusal, to read lag in-world (13 Nov: logs need a sign-in).
  const predicted = (PREDICTED_INTENTS as readonly string[]).includes(intent.type)
  const why = result.tooFar && isAdmin(address) ? ` [server: ${result.debug ?? 'out of range'}; avatar copy ${avatarCopy(address)}]` : ''
  // The Librarian answers a presented friend in conversation, so that one needs no notice either.
  if (result.notices.length > 0 && !(result.ok && (predicted || intent.type === 'present'))) notify(address, tidyNotices(result.notices) + why, !result.ok)
  // Tell the client this spawn is logged for this player (first time or a repeat click), so its hover can say so.
  if (intent.type === 'sight' || intent.type === 'offerBait') void grandCheck(intent.spawnId)
  if ((intent.type === 'sight' || intent.type === 'offerBait' || intent.type === 'sketch') && world.sightedBy.get(intent.spawnId)?.has(address)) {
    room.send('sightingLogged', { spawnId: intent.spawnId }, { to: [address] })
  } else if (intent.type === 'sight') room.send('sightingRefused', { spawnId: intent.spawnId }, { to: [address] })
  if (result.ok && (intent.type === 'offerBait' || intent.type === 'sketch') && holdSpawn(world, intent.spawnId, false, null, Date.now())) broadcastSpawns() // the interaction is over: it walks on
  if (!result.ok) {
    // The client already showed its own prediction of this tap (src/client/state.ts sendIntent): put it right.
    sendState(address, rec)
    if (intent.type === 'collectSample') sendPickups(address)
    if (intent.type === 'collectForage') sendForage(address)
    return
  }
  if (!result.changed) return
  const steps: FunnelStep[] = stepsOf(result.events)
  if (intent.type === 'saveSettings' && intent.settings.introSeen) steps.push('intro_done') // watched or skipped
  if (trackSteps(rec, steps)) void saveRecord(rec)
  for (const e of result.events) {
    console.log(`[SERVER] event ${short(address)} ${e.verb} ${e.creature} x${e.count}${e.weightKg === null ? '' : ` ${e.weightKg} kg`}`)
  }
  sendState(address, rec)
  if (intent.type === 'collectForage' || intent.type === 'sketch') sendForage(address)
  if (intent.type === 'collectSample' || intent.type === 'forage' || result.unlocked.length > 0) sendPickups(address) // a newly catalogued creature's samples appear
  if (intent.type === 'forage' || intent.type === 'farewell' || intent.type === 'present' || intent.type === 'startEncounter' || intent.type === 'search' || intent.type === 'settle' || intent.type === 'walkResident' || intent.type === 'release' || (intent.type === 'offerBait' && !world.spawns.get(intent.spawnId)?.takenBy)) broadcastSpawns() // (a wrong bait can send it off) // everyone sees it trot off, leave, stay, burst out or bolt
  if (intent.type === 'startEncounter' || intent.type === 'joinEncounter') broadcastEncounters()
  if (intent.type === 'toggleLantern' || intent.type === 'buyUpgrade') broadcastLanterns()
  if (intent.type === 'buyUpgrade' && intent.upgradeId === 'sanctuary') givePen(address) // just built: its pen
  if (rankIndex(rec) !== rankBefore) broadcastRanks()
  if (scholarPoints(rec) !== pointsBefore) void updateLeaders(rec)
  if (residentsKey(rec) !== residentsBefore) broadcastPens()
  // The hunting party: a find (it burst out of a hiding spot) or a befriend, shared with scholars nearby.
  if (intent.type === 'search' && hidingBefore && !world.spawns.get(intent.spawnId)?.den) {
    const at = hidingBefore.spots[hidingBefore.right]
    void shareWithParty(address, 'find', intent.spawnId, at)
  }
  const tamed = intent.type === 'offerBait' ? world.spawns.get(intent.spawnId) : undefined
  if (tamed?.takenBy) {
    const at = positionOf(address)
    if (at) world.followers.set(tamed.id, at)
    nextSpawnAtMs = Math.max(nextSpawnAtMs, Date.now() + spawnDelayMs(lastSeen.size, Math.random)) // a wild one to replace it
    broadcastSpawns() // everyone sees who it now follows
    void recordPodium(tamed, address)
    if (at) void shareWithParty(address, 'befriend', tamed.id, at) // phones (no server position) cannot be measured, so share nothing
  }
  if (!(await saveRecord(rec))) notify(address, 'Progress could not be saved just now.')
}

// ---------- Server entry ----------
// The server's engine tick rate. Every message, both ways, waits for a tick to be sent, so a slow tick is slow taps
// (KJ, 11 Nov). Measured over 10 s windows, logged once a minute, and sent to clients in pong for the admin panel.
let ticksPerS = 0
function measureTicks() {
  let ticks = 0
  let windowS = 0
  let sinceLog = 0
  engine.addSystem((dt) => {
    ticks++
    windowS += dt
    if (windowS < 10) return
    ticksPerS = Math.round(ticks / windowS)
    sinceLog += windowS
    if (sinceLog >= 60) {
      console.log(`[SERVER] engine ${ticksPerS} ticks/s`)
      sinceLog = 0
    }
    ticks = 0
    windowS = 0
  })
}

export function initServer() {
  console.log('[SERVER] Cryptid Academy server started')
  measureTicks()
  engine.addSystem(retryDue)
  nextSpawnAtMs = Date.now() + 3000
  // Timers are guarded too: one throw must cost that tick only, not the rest of its work (audit, 15 Dec).
  const guarded = (label: string, fn: () => void) => () => {
    try {
      fn()
    } catch (e) {
      console.log(`[SERVER] ${label} threw`, e)
    }
  }
  setInterval(guarded('tickSpawns', tickSpawns), 1000) // same approach as Clean the Club's server loop
  setInterval(guarded('flushBroadcasts', flushBroadcasts), 250)
  void loadWorldRecord()
  void loadAdmins()

  // Join and heartbeat. Pong every time (keeps the client clock in step for creature motion); full sync on
  // first contact, and on every heartbeat until the record has loaded.
  room.onMessage('here', (d, c) => c && noteHere(c.from, d.x, d.z))
  room.onMessage('funnelStep', async (d, c) => {
    const step = String(d.step)
    if (!c || !isClientStep(step) || !allow(c.from, Date.now())) return
    const rec = await loadRecord(c.from)
    if (rec && trackSteps(rec, [step])) void saveRecord(rec)
  })
  room.onMessage('ping', async (data, context) => {
    if (!context) return
    const address = context.from
    room.send('pong', { serverTime: Date.now(), ticksPerS }, { to: [address] })
    countActive(address, data.active === true, Date.now())
    const isNew = touch(address, Date.now())
    // A reload within the eviction window arrives with nothing but looks known here: send it all again (audit, 14 Dec).
    if (data.dummy && !isNew && records.has(address)) return
    // A full sync at most every 4 s per player: a flood of heartbeats must not become a flood of full world sends (audit, 15 Dec).
    const nowMs = Date.now()
    if (!isNew && records.has(address) && nowMs - (lastFullSync.get(address) ?? 0) < 4000) return
    lastFullSync.set(address, nowMs)
    syncWorld(address)
    const rec = await loadRecord(address)
    if (rec) sendState(address, rec)
    if (rec) for (const [spawnId, seen] of world.sightedBy) if (seen.has(rec.address)) room.send('sightingLogged', { spawnId }, { to: [address] }) // back again: still logged
    if (rec) sendForage(address)
    if (rec) sendPickups(address) // their catalogued creatures' samples, now the record is in
    else if (isNew) notify(address, LOAD_FAILED)
    if (rec && lanternLit(rec)) broadcastLanterns() // everyone sees this player's lantern once their record is in
    if (rec) broadcastRanks() // and their rank
    if (rec) void updateLeaders(rec) // and the Scholars board, for points earned before it existed
    if (rec) givePen(address) // and a Sanctuary pen
  })

  room.onMessage('sight', (d, c) => c && handleIntent(c.from, { type: 'sight', spawnId: d.spawnId, seen: seenOf(d) }))
  room.onMessage('spot', (d, c) => c && handleIntent(c.from, { type: 'spot', spawnId: d.spawnId }))
  room.onMessage('stakeout', (d, c) => c && handleIntent(c.from, { type: 'stakeout', baitId: d.baitId, spot: d.spot }))
  room.onMessage('collectDish', (_d, c) => c && handleIntent(c.from, { type: 'collectDish' }))
  room.onMessage('drink', (_d, c) => c && handleIntent(c.from, { type: 'drink' }))
  room.onMessage('collectSample', (d, c) => c && handleIntent(c.from, { type: 'collectSample', pickupId: d.pickupId, sampleId: d.sampleId }))
  room.onMessage('identify', (d, c) => c && handleIntent(c.from, { type: 'identify', sampleId: d.sampleId, creature: d.creature }))
  room.onMessage('offerBait', (d, c) => c && handleIntent(c.from, { type: 'offerBait', spawnId: d.spawnId, baitId: d.baitId, quality: d.quality === 'perfect' || d.quality === 'good' ? d.quality : '', seen: seenOf(d) }))
  room.onMessage('sellBait', (d, c) => c && handleIntent(c.from, { type: 'sellBait', baitId: d.baitId, count: d.count }))
  room.onMessage('sellSample', (d, c) => c && handleIntent(c.from, { type: 'sellSample', sampleId: d.sampleId, count: d.count }))
  room.onMessage('buyBait', (d, c) => c && handleIntent(c.from, { type: 'buyBait', baitId: d.baitId, count: d.count }))
  room.onMessage('claimQuest', (d, c) => c && handleIntent(c.from, { type: 'claimQuest', questId: d.questId }))
  room.onMessage('claimCommission', (d, c) => c && handleIntent(c.from, { type: 'claimCommission', commissionId: d.commissionId }))
  room.onMessage('buyUpgrade', (d, c) => c && handleIntent(c.from, { type: 'buyUpgrade', upgradeId: d.upgradeId }))
  room.onMessage('forage', (d, c) => c && handleIntent(c.from, { type: 'forage', spawnId: d.spawnId, x: d.x, z: d.z }))
  room.onMessage('collectForage', (d, c) => c && handleIntent(c.from, { type: 'collectForage', pickupId: d.pickupId, itemId: d.itemId }))
  room.onMessage('claimPiece', (d, c) => c && allow(c.from, Date.now()) && void claimPiece(c.from, d.piece))
  room.onMessage('voteAsked', (_d, c) => c && allow(c.from, Date.now()) && void voteAsked(c.from))
  room.onMessage('castVote', (d, c) => c && allow(c.from, Date.now()) && void castVote(c.from, d.want, d.creature))
  room.onMessage('findBelonging', (d, c) => c && handleIntent(c.from, { type: 'findBelonging', id: d.id }))
  room.onMessage('sketch', (d, c) => c && handleIntent(c.from, { type: 'sketch', spawnId: d.spawnId, stars: d.stars, pose: d.pose, side: d.side, seen: seenOf(d) }))
  room.onMessage('hold', (d, c) => {
    if (c && allow(c.from, Date.now()) && holdSpawn(world, d.spawnId, d.on, positionOf(c.from), Date.now(), c.from)) broadcastSpawns() // the creature stands still for everyone
  })
  room.onMessage('present', (d, c) => c && handleIntent(c.from, { type: 'present', spawnId: d.spawnId }))
  room.onMessage('feedbackThanks', (_d, c) => c && handleIntent(c.from, { type: 'feedbackThanks' }))
  room.onMessage('seenScene', (d, c) => c && handleIntent(c.from, { type: 'seenScene', id: String(d.id).slice(0, 40) }))
  room.onMessage('farewell', (d, c) => c && handleIntent(c.from, { type: 'farewell', spawnId: d.spawnId }))
  room.onMessage('startEncounter', (d, c) => c && handleIntent(c.from, { type: 'startEncounter', spawnId: d.spawnId, encounterId: d.encounterId }))
  room.onMessage('joinEncounter', (d, c) => c && handleIntent(c.from, { type: 'joinEncounter', spawnId: d.spawnId }))
  room.onMessage('toggleLantern', (d, c) => c && handleIntent(c.from, { type: 'toggleLantern', on: d.on }))
  room.onMessage('search', (d, c) => c && handleIntent(c.from, { type: 'search', spawnId: d.spawnId, spot: d.spot }))
  room.onMessage('drop', (d, c) => c && handleIntent(c.from, { type: 'drop', itemId: d.itemId, count: d.count }))
  room.onMessage('feed', (d, c) => c && handleIntent(c.from, { type: 'feed', residentId: d.residentId, itemId: d.itemId, quality: d.quality === 'perfect' || d.quality === 'good' ? d.quality : '' }))
  room.onMessage('stash', (d, c) => c && handleIntent(c.from, { type: 'stash', itemId: d.itemId, count: d.count }))
  room.onMessage('fetch', (d, c) => c && handleIntent(c.from, { type: 'fetch', itemId: d.itemId, count: d.count }))
  room.onMessage('admire', async (d, c) => {
    if (!c || !allow(c.from, Date.now())) return
    const admirer = await loadRecord(c.from)
    const ownerAddress = [...records.keys()].find((k) => k.toLowerCase() === d.owner.toLowerCase())
    const owner = ownerAddress ? records.get(ownerAddress) : undefined
    if (!admirer || !owner || !ownerAddress) return notify(c.from, 'Its keeper has left.')
    const r = admireSanctuary(admirer, owner, Date.now())
    notify(c.from, tidyNotices(r.notices), !r.ok)
    if (!r.ok) return
    notify(ownerAddress, `${nameOf(c.from) ?? 'A scholar'} admired your Sanctuary! +${sanctuaryCfg.admireGuineas ?? 0} Guineas.`)
    sendState(c.from, admirer)
    sendState(ownerAddress, owner)
    await saveRecord(admirer)
    await saveRecord(owner)
  })
  room.onMessage('settle', (d, c) => c && handleIntent(c.from, { type: 'settle', spawnId: d.spawnId }))
  room.onMessage('walkResident', (d, c) => c && handleIntent(c.from, { type: 'walkResident', residentId: d.residentId }))
  room.onMessage('release', (d, c) => c && handleIntent(c.from, { type: 'release', residentId: d.residentId }))
  room.onMessage('snap', (d, c) => c && handleIntent(c.from, { type: 'snap', residentId: d.residentId, stars: d.stars }))
  room.onMessage('saveSettings', (d, c) => c && handleIntent(c.from, { type: 'saveSettings', settings: { arrows: d.arrows, music: d.music, sfx: d.sfx, ambience: d.ambience, arrowsAsked: d.arrowsAsked, introSeen: d.introSeen, hideNametags: d.hideNametags, uiSize: d.uiSize } }))
  room.onMessage('adminResetGoals', (d, c) => c && resetGoals(c.from, d.address))
  room.onMessage('adminResetQuests', (d, c) => c && resetQuests(c.from, d.address))
  room.onMessage('adminResetGuide', (d, c) => c && resetGuide(c.from, d.address))
  room.onMessage('adminResetNewPlayer', (d, c) => c && resetNewPlayer(c.from, d.address))
  room.onMessage('lightLamp', (_d, c) => c && lightLamp(c.from))
  room.onMessage('adminNight', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    const now = Date.now()
    night.from = now
    night.until = now + nightLengthMs()
    nextSpawnAtMs = Math.min(nextSpawnAtMs, now + weather.night.spawnSoonSeconds * 1000)
    broadcastWeather()
    notify(c.from, 'Night started.')
  })
  room.onMessage('adminMutate', (d, c) => c && mutateAll(c.from, d.address))
  room.onMessage('adminTracking', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    notify(c.from, trackingSummary())
  })
  room.onMessage('adminGrandHunt', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    notify(c.from, startGrandHunt(Date.now(), true) ? 'Grand Hunt started.' : 'Could not start one (one is running, or nobody is past onboarding).')
  })
  room.onMessage('adminVote', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    void sendVoteReport(c.from)
  })
  room.onMessage('adminHour', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    const rec = records.get(c.from)
    if (!rec) return
    rec.activeS = (rec.activeS ?? 0) + 3600
    sendState(c.from, rec)
    void saveRecord(rec)
    notify(c.from, `Hours played: ${(rec.activeS / 3600).toFixed(1)}.`)
  })
  room.onMessage('adminGuineas', async (d, c) => {
    if (!c || !isAdmin(c.from)) return
    const rec = records.get(c.from)
    if (!rec) return notify(c.from, LOAD_FAILED)
    const amount = Math.max(0, Math.min(ADMIN_GRANT_MAX, Math.round(d.amount) || 0))
    rec.guineas += amount
    sendState(c.from, rec)
    notify(c.from, (await saveRecord(rec)) ? `+${amount} Guineas (admin).` : 'Not saved. Try again.')
    console.log(`[SERVER] admin ${short(c.from)} took ${amount} Guineas`)
  })
  room.onMessage('adminUnlock', async (d, c) => {
    if (!c || !isAdmin(c.from)) return
    const rec = records.get(c.from)
    if (!rec) return notify(c.from, LOAD_FAILED)
    const def = catalogue.find((k) => k.id === d.creature)
    const p = rec.creatures[d.creature]
    if (!def || !p) return notify(c.from, 'No such creature in this build.')
    p.unlocked = true
    sendState(c.from, rec)
    notify(c.from, (await saveRecord(rec)) ? `${def.name} unlocked (admin).` : 'Not saved. Try again.')
  })
  room.onMessage('adminClearFirsts', async (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    const world = await loadWorldRecord()
    if (!world) return notify(c.from, 'World record not readable right now. Nothing changed.')
    const n = Object.keys(world.firsts ?? {}).length
    world.firsts = {}
    saveWorld('Book of Firsts cleared by an admin')
    sendPodiums()
    notify(c.from, `Book of Firsts cleared (${n} entries).`)
  })
  room.onMessage('adminFog', (_d, c) => {
    if (!c || !isAdmin(c.from)) return
    startFog(Date.now())
    notify(c.from, 'Fog bank started.')
  })
}
