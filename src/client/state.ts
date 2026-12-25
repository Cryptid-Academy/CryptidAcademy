// Client-side view of server state. Display only: the server decides everything, the client sends intents.
import type { VoteReport } from '../../shared/vote'
import { notePending } from '../../shared/pending'
import { seal } from '../../shared/goals'
import { redraw } from './ui/redraw'
import { tidyNotices } from '../../shared/notices'
import { DEFAULT_UI_SIZE } from '../../shared/settings'
import { AvatarBase, engine, Entity, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import itemsJson from '../../shared/data/items.json'
import { CreatureId, GoalDef, Intent, ItemDef, Leader, LiveEncounter, PenView, Pickup, PlayerRecord, Spawn, WorldRecord } from '../../shared/types'
import { PREDICTED_INTENTS, room } from '../shared/messages'
import { FogBank } from '../../shared/weather'
import { applyIntent, createWorld } from '../server/state/rules'
import { hud, shouted, shoutFor } from './hud'
import { playSound } from './sfx'
import { cardUp, inTalk, pageFooter, screenFree, hush } from './calm'

export const client = {
  record: null as PlayerRecord | null,
  grandStartAt: 0, // server ms the announced Grand Hunt begins (0 = none)
  firsts: {} as NonNullable<WorldRecord['firsts']>, // the book of firsts
  podiums: null as WorldRecord['podiums'] | null, // null = unavailable: podiums show silhouettes only
  clockOffsetMs: 0, // server time minus local time, refreshed by every pong
  nextSpawnAt: 0, // server time the next creature is due; 0 when none is waiting
  isAdmin: false, // the server lists this wallet in ADMIN_ADDRESSES
  voteReport: null as VoteReport | null, // admins only: the community vote, once asked for
  serverTicksPerS: 0, // the server's engine tick rate, from pong; messages leave each side once per tick
  places: null as { week: string; left: number } | null, // Marketplace Credits places still open, from the server; null = unknown
  encounters: [] as LiveEncounter[], // every running special encounter, from the server
  lanterns: [] as string[], // addresses of players present with a lit lantern, from the server
  fog: { from: 0, until: 0 } as FogBank,
  night: { from: 0, until: 0 } as FogBank, // the lamp's night, server ms // the current or last fog bank, server ms (shared/weather.ts)
  ranks: {} as Record<string, string>, // lowercased address -> scholar rank title, players present, from the server
  leaders: null as Leader[] | null, // the Scholars board, best first; null = unavailable
  pens: [] as PenView[] // every present player's Sanctuary pen (phase 3), from the server
}

// Server clock, so every client places a walking creature at the same spot.
export const serverNow = () => Date.now() + client.clockOffsetMs

export const isUnlocked = (id: CreatureId) => client.record?.creatures[id]?.unlocked === true
export const hasSighted = (id: CreatureId) => (client.record?.creatures[id]?.sightings ?? 0) > 0
export const carrying = (itemId: string) => (client.record?.inventory.bait[itemId] ?? 0) > 0
// This player's Sanctuary pen (index into layout.sanctuaries), once the server has given them one.
export const myPen = () => client.pens.find((p) => p.address === (client.record?.address.toLowerCase() ?? '-'))?.pen

// Any sample in the satchel to file at the library.
export const holdingSamples = () => Object.values(client.record?.inventory.samples ?? {}).some((n) => n > 0)
const itemDefs = itemsJson as unknown as ItemDef[]
// A sample this goal can use: one of the creature it names, or any at all.
export const holdingFor = (g: GoalDef) =>
  g.creature === 'any' ? holdingSamples() : itemDefs.some((i) => i.kind === 'sample' && i.creature === g.creature && (client.record?.inventory.samples[i.id] ?? 0) > 0)

// Another player's avatar by address, matched case-insensitively (getPlayer() compares exactly, and server-side
// addresses can differ in case from the avatar's).
export function avatarOf(address: string): Entity | null {
  const want = address.toLowerCase()
  for (const [entity, id] of engine.getEntitiesWith(PlayerIdentityData)) if (id.address.toLowerCase() === want) return entity
  return null
}
export const avatarName = (address: string) => {
  const e = avatarOf(address)
  return (e !== null && AvatarBase.getOrNull(e)?.name) || null
}
export const avatarPosition = (address: string) => {
  const e = avatarOf(address)
  return e !== null ? Transform.getOrNull(e)?.position : undefined
}

export function playerXZ(): { x: number; z: number } | null {
  const p = Transform.getOrNull(engine.PlayerEntity)?.position
  return p ? { x: p.x, z: p.z } : null
}

// One tap, one action (16 Nov). The SDK's tap dispatcher walks a Map of handlers and calls each one whose entity has a
// tap this frame. A handler that re-registers taps while it runs (taking a sample redraws the samples, and the redraw
// re-registers every slot) is deleted and re-added to that Map, so the same pass reaches it again with the same tap:
// it took the next sample in that slot, which redrew again, until the satchel was full. Logs showed one tap sending
// pickups for samples 30-80 m away, refused as "Get closer", each burst + the samples carried = the satchel's 4 (and
// round 34's false "Satchel full", round 12's double pickup). Every tap handler goes through this: a tap already handled
// is ignored.
// The re-fire arrives in the same frame pass, so a repeat counts only if it comes within REFIRE_MS: a tap whose timestamp
// repeats later (18 Nov: after the Foundation's multiplayer changes KJ had to spam taps to log a creature; if the explorer
// now reuses or zeroes timestamps, a timestamp-only check swallows every tap after the first) still goes through.
let handledTap = -1
let handledAt = 0
const REFIRE_MS = 150
export let tappedSincePing = false // any tap counts as active play (shared/drop.ts)
export const clearTapped = () => void (tappedSincePing = false)
export function oncePerTap(cb: () => void): (event: { timestamp: number }) => void {
  return (event) => {
    const now = Date.now()
    tappedSincePing = true
    if (event.timestamp === handledTap && now - handledAt < REFIRE_MS) return
    handledTap = event.timestamp
    handledAt = now
    cb()
    redraw()
  }
}

// Where this player stands, told to the server, which uses it for every range check (16 Nov). The server's own copy of
// an avatar's position on the deployed World is not live (it read 100 m stale at a pickup; Clean the Club found player
// entities do not reliably replicate to the server runtime), and phones never had one. force: just before a tap that
// needs range, so the server has the position of that moment (messages arrive in order). Else at most once a second
// while moving, so the server can tell who is near whom (hunting party, group quests, where creatures appear).
const HERE_MOVE_M = 2
const HERE_EVERY_MS = 1000
let lastHere: { x: number; z: number; at: number } | null = null
export function reportHere(force = false) {
  const p = playerXZ()
  if (!p || (p.x === 0 && p.z === 0)) return // not placed yet
  const now = Date.now()
  const moved = lastHere ? Math.hypot(p.x - lastHere.x, p.z - lastHere.z) : Infinity
  if (!force && lastHere && (moved < HERE_MOVE_M || now - lastHere.at < HERE_EVERY_MS)) return // forced always sends: a restarted server knows nothing
  lastHere = { x: p.x, z: p.z, at: now }
  void room.send('here', { x: p.x, z: p.z })
}

// Long enough to read: about 0.07 s per character, between 3.5 and 9 s (playtest 11 Nov: not enough time to read).
const noticeMs = (text: string) => Math.min(9000, Math.max(3500, 2000 + text.length * 70))
// Short toast in the spike HUD, from the server or from a local hint.
// Banner = need-to-know only (KJ, 24 Nov): chatter the world, the nametag or the card already says is dropped.
const CHATTER = [/^Welcome, scholar/, /^Creature \d+ m away/, /^Fresh tracks/, /^Something is hiding/, /^Photographed /, /^New (bait|from Mr Brasswick)/, /caught a scent/, /is up to something/, /feels like dancing/, /goes to look for food/, /Stay close!$/, /walks with you\.$/, /^\d+(\.\d+)? kg\./, /^Rain is coming/, /^The rain eases/, /^Compass put away/, /^It stopped ringing/, /^The phone is silent/, /wandered off\.$/, /^Lead it home/]
// A toast is never replaced before it has been on screen for MIN_DWELL_MS (KJ, 25 Nov, phone: a quest-complete line "flashed and
// disappeared" under the notices that followed it in the same moment). Later ones wait their turn, in order.
const MIN_DWELL_MS = 2400
const queued: { text: string; at: number; item?: string }[] = [] // a waiting line older than QUEUE_STALE_MS is dropped, not shown late (KJ, 25 Nov: too many, too often)
const QUEUE_STALE_MS = 8000
const KEEPS = /^Mrs Thistle gave you/ // waits for a clear screen: in a shop's panel it read as part of the purchase (KJ, 25 Dec)
const NEVER_STALE = /has a new look|^Mrs Thistle gave you/ // the reason to walk to the Sanctuary: it waits out a long load
let shownAt = 0
function showNotice(text: string, item = '') {
  redraw()
  playSound('notice')
  hud.notice = text
  hud.noticeItem = item
  hud.noticeUntil = Date.now() + noticeMs(text)
  shownAt = Date.now()
}
const AFTERWARDS = [/^You are now /, /^New in your guide/] // news that keeps: held while hushed, said afterwards
const afterwards: string[] = []
export function notify(text: string, item = '') {
  if (CHATTER.some((r) => r.test(text))) return
  if (AFTERWARDS.some((r) => r.test(text)) && hush()) return void (afterwards.includes(text) || afterwards.push(text))
  if (hud.notice === text && Date.now() < hud.noticeUntil) return
  if (pageFooter() && !KEEPS.test(text)) return showNotice(text, item) // the open panel's footer
  // While something else holds the screen (calm.ts) the line waits for it.
  if (!screenFree() || (hud.notice && Date.now() < hud.noticeUntil && Date.now() < shownAt + MIN_DWELL_MS)) {
    if (!queued.some((q) => q.text === text) && (queued.length < 2 || KEEPS.test(text))) queued.push({ text, item, at: NEVER_STALE.test(text) ? Infinity : Date.now() })
    return
  }
  showNotice(text, item)
}
// Shows the next waiting toast once the current one has had its dwell.
export function flushNotices() {
  if (cardUp()) for (const q of queued) q.at = Date.now() // held back by the card, so not stale
  if (!screenFree()) return
  if (afterwards.length > 0 && queued.length === 0 && !hush()) queued.push({ text: afterwards.shift()!, at: Date.now() })
  while (queued.length > 0 && Date.now() - queued[0].at > QUEUE_STALE_MS) queued.shift()
  if (queued.length === 0) return
  if (hud.notice && Date.now() < hud.noticeUntil && Date.now() < shownAt + MIN_DWELL_MS) return
  const next = queued.shift()!
  showNotice(next.text, next.item)
}
// A notice for something the player tried and could not do: the banner and the error sound.
export function refuse(text: string) {
  if (shouted(text)) return // already said, with its sound, a moment ago
  playSound('error')
  if (!shoutFor(text)) notify(text) // a big card replaces the toast; never both
}

// The same banner without a sound, for a line that changes quickly (an encounter's countdown). It only ever extends
// the banner's time: setting it to exactly a second each second let it lapse for a frame between "3", "2" and "1",
// so the whole banner blinked out and in (playtest 13 Nov). Now the text changes in place.
export function notifyQuietly(text: string, ms: number) {
  hud.notice = text
  hud.noticeItem = ''
  hud.noticeUntil = Math.max(hud.noticeUntil, Date.now() + ms)
  redraw()
}

// A caller that plays an animation first (the sample stoop, props.ts) holds the local notices until its beat lands, so the toast, the
// sample vanishing and the avatar's hand all arrive together (KJ, 24 Nov: not perfectly synced).
let held: string[] | null = null
export const holdNotices = () => {
  held = []
}
export const releaseHeldNotices = (): string[] => {
  const h = held ?? []
  held = null
  return h
}

// ---------- Instant taps ----------
// Why taps felt slow (KJ, 11 Nov: every screen, desktop and phone): nothing on screen changed until the server's
// playerState came back. A message waits for this client's next engine tick, crosses to the server, waits for the
// server's next tick, is answered, and crosses back to wait for another client tick (@dcl/sdk/network
// message-bus-sync.js queues messages and sends them once per tick, both ways). The rules are pure (rules.ts has no
// SDK imports), so the client runs the very same rules on a copy of its record and shows the result at once. The
// server still decides: its playerState replaces the copy when it arrives.
export type InstantIntent = Extract<Intent, { type: (typeof PREDICTED_INTENTS)[number] }>

let onLocalRecord: (before: PlayerRecord | null, next: PlayerRecord) => void = () => {}
export const setLocalRecordListener = (fn: typeof onLocalRecord) => (onLocalRecord = fn)

function sendToServer(intent: InstantIntent) {
  switch (intent.type) {
    case 'identify':
      return room.send('identify', { sampleId: intent.sampleId, creature: intent.creature })
    case 'sellBait':
      return room.send('sellBait', { baitId: intent.baitId, count: intent.count })
    case 'buyBait':
      return room.send('buyBait', { baitId: intent.baitId, count: intent.count })
    case 'buyUpgrade':
      return room.send('buyUpgrade', { upgradeId: intent.upgradeId })
    case 'claimQuest':
      return room.send('claimQuest', { questId: intent.questId })
    case 'claimCommission':
      return room.send('claimCommission', { commissionId: intent.commissionId })
    case 'collectSample':
      return room.send('collectSample', { pickupId: intent.pickupId, sampleId: intent.sampleId })
    case 'collectForage':
      return room.send('collectForage', { pickupId: intent.pickupId, itemId: intent.itemId })
    case 'toggleLantern':
      return room.send('toggleLantern', { on: intent.on })
    case 'sight':
      return room.send('sight', { spawnId: intent.spawnId, seenX: intent.seen?.x ?? 0, seenZ: intent.seen?.z ?? 0 })
    case 'spot':
      return room.send('spot', { spawnId: intent.spawnId })
    case 'stakeout':
      return room.send('stakeout', { baitId: intent.baitId, spot: intent.spot })
    case 'collectDish':
      return room.send('collectDish', { dummy: true })
    case 'drink':
      return room.send('drink', { dummy: true })
    case 'saveSettings':
      return room.send('saveSettings', { ...intent.settings, arrowsAsked: intent.settings.arrowsAsked === true, introSeen: intent.settings.introSeen === true, hideNametags: intent.settings.hideNametags === true, uiSize: intent.settings.uiSize ?? DEFAULT_UI_SIZE })
    case 'drop':
      return room.send('drop', { itemId: intent.itemId, count: intent.count })
    case 'feed':
      return room.send('feed', { residentId: intent.residentId, itemId: intent.itemId, quality: intent.quality ?? '' })
    case 'stash':
      return room.send('stash', { itemId: intent.itemId, count: intent.count })
    case 'fetch':
      return room.send('fetch', { itemId: intent.itemId, count: intent.count })
    case 'walkResident':
      return room.send('walkResident', { residentId: intent.residentId })
    case 'release':
      return room.send('release', { residentId: intent.residentId })
    case 'snap':
      return room.send('snap', { residentId: intent.residentId, stars: intent.stars })
  }
}

// Things done by choosing a line in a conversation: the reply says what happened, so no notice repeats it (KJ, 26 Nov).
const ANSWERED_IN_TALK: InstantIntent['type'][] = ['identify', 'buyBait', 'sellBait', 'buyUpgrade', 'drink', 'stash', 'fetch', 'feed', 'release', 'saveSettings']

// pickup: the thing being picked up, for collectSample and collectForage; spawn: the creature being sighted, for sight (the only ones of
// these that need the grounds). Sight was the one tap left waiting on the server, a second or more in a World, so it
// was tapped again and again (KJ, 12 Nov). Returns true when the local rules accepted it (the server normally agrees).
export function sendIntent(intent: InstantIntent, pickup?: Pickup, spawn?: Spawn): boolean {
  latency.sentAt = Date.now()
  latency.what = intent.type
  reportHere(true)
  void sendToServer(intent)
  if (!client.record) return false
  const world = createWorld()
  if (pickup) (intent.type === 'collectForage' ? world.forage : world.pickups).set(pickup.id, { ...pickup, collectedBy: new Set() })
  if (spawn) world.spawns.set(spawn.id, spawn)
  const copy = JSON.parse(JSON.stringify(client.record)) as PlayerRecord
  const result = applyIntent(copy, intent, world, serverNow(), null) // no position: the server checks range
  // A local "no" stays quiet: the server decides and says it (13 Nov: "Satchel full" while the server, holding the real
  // count, collected the sample; the local copy still counted a pickup the server had refused and not yet rolled back).
  if (!result.ok) return false
  if (result.notices.length > 0 && !(inTalk() && ANSWERED_IN_TALK.includes(intent.type))) {
    if (held) held.push(tidyNotices(result.notices))
    else notify(tidyNotices(result.notices))
  }
  if (intent.type === 'collectSample') notePending(intent.pickupId, 'samples', intent.sampleId, Date.now())
  if (intent.type === 'collectForage') notePending(intent.pickupId, 'bait', intent.itemId, Date.now())
  const before = client.record
  client.record = seal(copy)
  redraw()
  onLocalRecord(before, copy)
  return true
}

// ---------- Round trip, measured (admin panel and console) ----------
// Time from a tap to the server's answer, and from a ping to its pong, so lag can be read as a number.
export const latency = { sentAt: 0, what: '', lastMs: 0, samples: [] as number[], pingSentAt: 0, pingMs: 0 }
export function noteReply() {
  if (latency.sentAt === 0) return
  const ms = Date.now() - latency.sentAt
  latency.sentAt = 0
  latency.lastMs = ms
  latency.samples = [...latency.samples.slice(-19), ms]
  console.log(`[LATENCY] ${latency.what}: server answered after ${ms} ms`)
}
export const medianMs = () => {
  const s = [...latency.samples].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}
