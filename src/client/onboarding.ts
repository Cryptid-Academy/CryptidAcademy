// The goal track's 3D arrows: a row of KJ's chevrons (Arrow.glb, from Bloom Garden) from the current goal's target
// back to the player at hip height, every one aimed at the target, with a pulse running along the row toward it.
// Ported from Bloom Garden's onboarding (src/onboarding.ts drawTrail), including its lesson: the bob is driven from
// this system's own tick, never a looping Tween (the explorer writes every tweened Transform back to the scene each
// frame, which tanked Bloom Garden's tick rate). Hidden while a panel is open or once the player is at the target.
// The compass (an upgrade, shared/data/upgrades.json) borrows the same arrows for a while after each tap.
import { screenFree } from './calm'
import { ColliderLayer, engine, Entity, GltfContainer, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { currentGoal, fitsPresent, inOnboarding, residentToShow } from '../../shared/goals'
import { befriendableNow } from '../../shared/needs'
import { shaken } from '../../shared/health'
import { fullAdvice } from '../../shared/satchel'
import { compassOf, upgrades } from '../../shared/upgrades'
import { insidePen, penAt, someoneEats } from '../../shared/sanctuary'
import { clearAt, drawnRoute, huntArea } from '../../shared/nav'
import { settingsOf } from '../../shared/settings'
import { highlightAt } from './highlight'
import { carrying, client, holdingFor, myPen, notify, playerXZ, refuse } from './state'
import { baitFor, rarityOf, readsTier } from '../../shared/rarity'
import { tierBait, tierStep } from '../../shared/research'
import itemsJson from '../../shared/data/items.json'
import { ItemDef, Spawn } from '../../shared/types'
import { anyPanelOpen } from './ui/kit'
import { talking } from './ui/dialogue'
import { HIDDEN_Y } from './greybox'
import { LIBRARY_DESK } from './ui/library'
import { UPGRADES_DESK } from './ui/outfitter'
import { site } from '../../shared/layout'
import { COUNTER_DESK } from './ui/counter'
import { NOTICEBOARD, pickupSpots } from './world/props'
import { forageSpots } from './world/forage'
import { creatureSpots, followingTrail, isLogged, myCompanion } from './creatures/creatures'

const ARROW_SRC = 'assets/scene/Models/arrow/Arrow.glb'
const items = itemsJson as unknown as ItemDef[]
// Values from Bloom Garden's tuned config (src/shared/config.ts, 2026-09-20 to 09-29).
const ARROW_SCALE = 0.5
const ARROW_FORWARD_YAW = 180 // the model's forward axis; flip to 0 if the arrows point away from the target
const STANDOFF_M = 1.2 // the first chevron sits this far out from the target
const HIP_HEIGHT_M = 0.95 // the row floats at the player's hip, easier to see than a decal on the grass
const BOB_M = 0.08
const CHEVRON_MAX = 24
const CHEVRON_SPACING_M = 1.8
const WAVE_SPEED = 6
const WAVE_LENGTH = 5.4
const DESK_ARRIVED_M = 1.4 // at the front of a desk, close enough for its keeper
const ARRIVED_M = 3 // closer than this, the arrows step aside
const REPICK_S = 0.25 // how often the nearest target is re-chosen
const SAME_SPOT_M = 2.5 // a spot this close to the current target is the same thing (a walking creature moves)
const SWITCH_GAIN_M = 3 // only switch to another spot if it is this much closer (playtest 11 Nov: flipping between samples)

const chevrons: Entity[] = []
let target: { x: number; z: number } | null = null
let elapsed = 0
let sinceRepick = REPICK_S
let shown = 0
// The committed route (see update): its corners, leg lengths and total, the target it was built for, and when.
let plan: Spot[] | null = null
let planLen: number[] = []
let planTotal = 0
let planTarget: Spot | null = null
let plannedAt = 0
const TARGET_MOVE_M = 4 // a target (a walking creature) this far from where the route was built needs a new one
const DEVIATE_M = 4 // so does you being this far off the route
const REPLAN_MIN_MS = 1500 // and never more often than this
const MIN_AHEAD_M = 2 // chevrons nearer than this to the player are left out
const VIEW_M = 13 // and only this much of the route ahead is drawn: a long row ran through walls and furniture (KJ, 17 Nov)
const DESK_STANDOFF_M = 0.8 // a desk's arrows stop this far short of the spot in front of it
// The floor the arrows float over: the player's height while on the ground, held through a jump (they rose with the avatar).
let groundY = 0
let lastY = Infinity
let steady = 0

type Spot = { x: number; z: number }
const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)

// How far along a route the point nearest to p lies, and how far p is from the route.
function nearestOnRoute(path: Spot[], len: number[], p: Spot): { along: number; off: number } {
  let best = { along: 0, off: Infinity }
  let before = 0
  for (let i = 0; i < len.length; i++) {
    const a = path[i]
    const b = path[i + 1]
    const L = len[i] || 1
    const f = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (L * L)))
    const off = Math.hypot(p.x - (a.x + (b.x - a.x) * f), p.z - (a.z + (b.z - a.z) * f))
    if (off < best.off) best = { along: before + f * L, off }
    before += len[i]
  }
  return best
}
const progressAlong = (path: Spot[], len: number[], p: Spot) => nearestOnRoute(path, len, p).along

// The nearest spot, but sticky: keep following the current target (or where it has moved to) unless another spot is
// clearly closer, so two samples at similar distances don't make the arrows flip back and forth.
function nearest(spots: Spot[], me: Spot): Spot | null {
  const best = spots.reduce<Spot | null>((b, s) => (!b || dist(s, me) < dist(b, me) ? s : b), null)
  const kept = target ? spots.find((s) => dist(s, target!) < SAME_SPOT_M) : undefined
  if (kept && best && dist(best, me) > dist(kept, me) - SWITCH_GAIN_M) return kept
  return best
}

// ---------- Compass ----------
// For `seconds` after a tap the arrows lead to the nearest wild creature this player has not logged yet (any wild
// one once all are logged) instead of the goal's target.
const compass = { until: 0 }
export const compassActive = () => Date.now() < compass.until

function compassSpots(): Spot[] {
  const fresh = creatureSpots((s) => !isLogged(s.id))
  return fresh.length > 0 ? fresh : creatureSpots()
}

// A tap while it is pointing puts it away (playtest 13 Nov: it could not be turned off).
export function tapCompass() {
  const u = compassOf(client.record)
  const me = playerXZ()
  if (!u || !me) return
  if (compassActive()) {
    compass.until = 0
    target = null
    sinceRepick = REPICK_S
    return notify('Compass put away.')
  }
  const spots = compassSpots()
  if (spots.length === 0) return refuse('No creature is about.')
  const d = Math.min(...spots.map((s) => dist(s, me)))
  compass.until = Date.now() + (u.seconds ?? 30) * 1000
  target = null
  sinceRepick = REPICK_S // re-aim at once
  notify(`Creature ${Math.round(d)} m away.`)
}

// Down to one heart (or none) the card and the arrows lead to Mrs Thistle for a hot drink, before anything else (KJ, 1 Dec: walk there).
export const needsDrink = () => shaken(client.record) && !inBeat() && !compassActive()

// Food in the satchel that someone at home will eat (the feeding step).
export const holdingFood = () => items.some((i) => carrying(i.id) && someoneEats(client.record, i))

// A full satchel takes over the card and the arrows (KJ, 30 Nov), except while the step in hand spends what you carry or a friend is following.
export function fullStop(): 'bait' | 'samples' | null {
  const verb = currentGoal(client.record)?.verb
  const guidedElsewhere = currentGoal(client.record)?.guided && verb !== 'sample' && verb !== 'bait'
  if (inBeat() || compassActive() || myCompanion() || guidedElsewhere || verb === 'tame' || verb === 'present' || verb === 'companion' || verb === 'settle') return null
  const g = currentGoal(client.record)
  if (g && verb === 'identify' && holdingFor(g)) return null
  if (verb === 'feed' && holdingFood()) return null
  return fullAdvice(client.record)
}

function pickTarget(me: { x: number; z: number }, forGlow = false): { x: number; z: number } | null {
  if (compassActive()) {
    const spots = compassSpots()
    if (spots.length > 0) return nearest(spots, me)
    compass.until = 0 // it left: back to the goal
  }
  if (leadingToPen(me)) return penAt(myPen())! // asked for, or their Sanctuary has moved: whatever the goal or the arrows setting says
  const g = currentGoal(client.record)
  if (inBeat()) return null // the reward beat: arrows rest until the next step shows
  if (needsDrink()) return front(COUNTER_DESK) // whatever the arrows setting says
  const full = fullStop()
  if (full) return front(full === 'bait' ? COUNTER_DESK : LIBRARY_DESK) // whatever the arrows setting says: the player is stuck
  // A goal without arrows, or the player turned them off in Settings. Guided onboarding steps always show them: the
  // switch is for later play (playtest 13 Nov: a player who had switched them off got none through onboarding).
  // The floor glow (V1: highlights instead of arrows) marks the goal's target for everyone, whatever the arrows setting says.
  if (!forGlow && !(arrowsLent && showingWay()) && (g?.arrows === false || (!g?.guided && (!inOnboarding(g) || settingsOf(client.record).arrowsAsked) && !settingsOf(client.record).arrows))) return null
  if ((g?.target === 'creature' || g?.target === 'sanctuary') && !myCompanion() && followingTrail() && !showingWay()) return null // the prints lead now
  switch (g?.target) {
    case 'pickup':
      return nearest(pickupSpots(), me)
    case 'library': {
      // Nothing to file yet: lead to the samples first, then to the desk (playtest 12 Nov: the arrows pointed at the
      // library with only bait in the satchel).
      if (g.verb === 'present') { // with the friend it wants, walking or at home: his desk; otherwise befriend one
        const friend = myCompanion()
        return (friend && fitsPresent(g, friend)) || residentToShow(client.record) ? front(LIBRARY_DESK) : befriendTarget(me, (s) => (g.rarity ? s.rarity === g.rarity : couldBefriend(s)))
      }
      if (g.rarity) { // a rare sample to file (the gilded step): lead to one of that tier, then to the desk
        const rare = (i: ItemDef) => rarityOf(i) === g.rarity
        const holdingRare = Object.entries(client.record?.inventory.samples ?? {}).some(([id, n]) => n > 0 && rare(items.find((i) => i.id === id) as ItemDef))
        return holdingRare ? front(LIBRARY_DESK) : nearest(pickupSpots(rare), me)
      }
      return holdingFor(g) ? front(LIBRARY_DESK) : nearest(pickupSpots((i) => g.creature === 'any' || i.creature === g.creature), me)
    }
    case 'upgrades': // the Sanctuary goal is a savings target first: arrows only once it can be bought
      if (g.verb === 'build' && (client.record?.guineas ?? 0) < (upgrades.find((u) => u.kind === 'sanctuary')?.price ?? 0)) return null
      return front(UPGRADES_DESK)
    case 'forage':
      return nearest(forageSpots(), me)
    case 'counter':
      return front(COUNTER_DESK)
    case 'noticeboard':
      return NOTICEBOARD
    case 'lamp':
      return site.lamp ?? null
    case 'sanctuary': // lead your companion home; without one, befriend one first
      if (g.verb === 'feed') return holdingFood() ? penAt(myPen()) ?? null : nearest(forageSpots((id) => someoneEats(client.record, items.find((i) => i.id === id))), me)
      if (g.look && penAt(myPen())) return penAt(myPen())! // a photograph of a resident
      if (myCompanion() && penAt(myPen())) return penAt(myPen())!
      return g.verb === 'settle' ? befriendTarget(me, couldBefriend) : nearest(creatureSpots(), me) // no friend yet: lead to one first
    case 'creature': {
      // A rare-tier goal stays veiled until a sample of that tier is identified: lead to the library with one in the
      // satchel, else to the samples on the grounds.
      if (g.rarity && !readsTier(items, client.record?.identifiedSamples, g.rarity)) {
        const holding = Object.entries(client.record?.inventory.samples ?? {}).some(([id, n]) => n > 0 && rarityOf(items.find((i) => i.id === id)) === g.rarity)
        return holding ? front(LIBRARY_DESK) : nearest(pickupSpots((i) => rarityOf(i) === g.rarity), me)
      }
      // A rare befriend still blocked (the card shows the step): lead to that step.
      const step = g.verb === 'tame' && g.rarity ? tierStep(client.record, g.rarity, g.creature) : null
      if (step) {
        const wanted = (i: ItemDef | undefined) => !!i && i.creature === step.creature && rarityOf(i) === g.rarity
        if (step.kind === 'photo') return nearest(creatureSpots((s) => s.creature === step.creature && s.rarity === g.rarity), me)
        const holding = Object.entries(client.record?.inventory.samples ?? {}).some(([id, n]) => n > 0 && wanted(items.find((i) => i.id === id)))
        return holding ? front(LIBRARY_DESK) : nearest(pickupSpots(wanted), me)
      }
      const baits = g.verb === 'tame' && g.rarity ? tierBait(client.record, g.rarity, g.creature) : null
      if (baits) return nearest(forageSpots((item) => baits.some((b) => b.item === item)), me)
      // The companion goal is done on the card, so no arrows while a companion follows; without one, befriend again.
      if (g.verb === 'companion' && myCompanion()) return null
      const species = (s: Spawn) => (g.verb === 'companion' ? couldBefriend(s) : g.creature === 'any' || s.creature === g.creature)
      if (g.verb !== 'tame' && g.verb !== 'companion') return nearest(creatureSpots(species), me)
      if (g.needs && !carrying(g.needs.item)) return nearest(forageSpots((item) => item === g.needs!.item), me) // its food first, as the card says
      return befriendTarget(me, species)
    }
    default:
      return null
  }
}

// Befriending needs the right bait: lead to its forage patch first, then to a creature that takes the bait carried
// (playtest 11 Nov: the arrows kept pointing at a creature the player could not befriend yet).
// An ordinary creature this scholar could befriend now (never a golden one they cannot yet, KJ, 1 Dec).
const couldBefriend = (s: Spawn) => s.rarity === 'normal' && !!client.record && befriendableNow(client.record, s.creature)

function befriendTarget(me: { x: number; z: number }, species: (s: Spawn) => boolean): { x: number; z: number } | null {
  const takes = (s: Spawn) => species(s) && carrying(baitFor(items, s.creature, s.rarity)?.id ?? '')
  const ready = creatureSpots(takes)
  if (ready.length > 0) return nearest(ready, me)
  const hasAnyBait = Object.values(client.record?.inventory.bait ?? {}).some((n) => n > 0)
  return hasAnyBait ? nearest(creatureSpots(species), me) ?? nearest(forageSpots(), me) : nearest(forageSpots(), me) ?? nearest(creatureSpots(species), me)
}

// The keepers stand behind their desks, and the desks and their jars are solid: arrows lead to the open (south) side of a desk,
// never to the desk itself (KJ, 18 Nov: they ran through the counters, library, upgrades and bait stands).
const FRONT_M = 2.6
// (Mr Brasswick's counter runs north to south along the east side: its open side is west.)
const front = (d: Spot): Spot => (d === UPGRADES_DESK ? { x: d.x - FRONT_M, z: d.z } : { x: d.x, z: d.z - FRONT_M })
const isDesk = (t: Spot) => [COUNTER_DESK, UPGRADES_DESK, LIBRARY_DESK].some((d) => Math.hypot(front(d).x - t.x, front(d).z - t.z) < 0.5)

function hideFrom(i: number) {
  if (i === 0) plan = null // a new route next time
  for (let k = i; k < shown; k++) Transform.getMutable(chevrons[k]).position = Vector3.create(0, HIDDEN_Y, 0)
  shown = Math.min(shown, i)
}

// Help for a stuck player (world/prefect.ts): for a while the way leads to the very spot, not the area round it. `arrows` lends the 3D
// arrows too, whatever the goal says; without it only the glow shows.
let wayUntil = 0
let arrowsLent = false
const showingWay = () => Date.now() < wayUntil || Date.now() < penUntil
// The way to your own Sanctuary, until you are there (a player, 25 Dec: it had moved and they could not find it).
const PEN_WAY_MS = 120_000
let penUntil = 0
const leadingToPen = (me: { x: number; z: number }) => {
  if (Date.now() >= penUntil) return false
  if (penAt(myPen()) && !insidePen(myPen(), me, ARRIVED_M)) return true
  penUntil = 0
  return false
}
export function leadToPen() {
  penUntil = Date.now() + PEN_WAY_MS
  sinceRepick = REPICK_S
}
export function showWayFor(ms: number, arrows: boolean) {
  wayUntil = Date.now() + ms
  arrowsLent = arrows
  sinceRepick = REPICK_S
}
// Is there anywhere to lead them just now? (No creature of that kind about, or its food not growing: no.)
export function somewhereToGo(): boolean {
  const me = playerXZ()
  return !!me && (followingTrail() || pickTarget(me, true) !== null) // the tracks lead somewhere too
}

// The Prefect's hint (KJ, 24 Nov: he must not hand over the way): a compass point and a rough distance, never a marker.
export function roughDirection(): string | null {
  const me = playerXZ()
  const t = me ? pickTarget(me, true) : null
  if (!me || !t) return null
  const dx = t.x - me.x
  const dz = t.z - me.z
  const d = Math.hypot(dx, dz)
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
  const dir = names[(Math.round((Math.atan2(dx, dz) * 180) / Math.PI / 45) + 8) % 8]
  return d < 12 ? 'Very near now. Look about you.' : `Try the ${dir}. ${d < 35 ? 'Not far.' : 'A fair walk.'}`
}
let glowTarget: { x: number; z: number } | null = null
const SEEN_M = 16 // a creature goal's arrows and glow rest inside this distance
const GLOW_R_M = 0.8 // radius of the floor glow under the goal's target
// Discovery (KJ: arrows took me straight there; keep it easy but make me find it): goals that hunt something (a sample, a
// foraged plant, a creature) lead only to a search area, a point HINT_OFFSET_M from the real spot in a fixed direction per goal,
// with a wide glow, and the arrows stop at HINT_ARRIVED_M from it. Desks, doors and boards stay exact.
const HINT_OFFSET_M = 7
const HINT_ARRIVED_M = 8
const HINT_GLOW_R_M = 6
const SWAY_M = 0.55 // sideways swing of the arrow trail
const SWAY_FREQ = 0.32 // radians per metre along the route
// A desk is never a hunt, whatever the goal: on "Show your friend to Mr Quill" his desk was marked as a search area, a wide
// ring 7 m off that circled the Book of Firsts (KJ, 28 Nov).
function discovery(t: Spot): boolean {
  const g = currentGoal(client.record)
  if (!g || compassActive() || isDesk(t) || showingWay()) return false
  return g.target === 'pickup' || g.target === 'forage' || g.target === 'creature' || g.target === 'library'
}
function hintPoint(t: Spot): Spot {
  const id = currentGoal(client.record)?.id ?? ''
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return huntArea(t, HINT_OFFSET_M, ((h % 360) * Math.PI) / 180)
}
function update(dt: number) {
  elapsed += dt
  sinceRepick += dt
  const me = playerXZ()
  if (me && sinceRepick >= REPICK_S) {
    sinceRepick = 0
    target = pickTarget(me)
    glowTarget = pickTarget(me, true)
    // Once the quarry is in view the guidance steps aside (KJ, 24 Nov: too many arrows and glows once a creature is seen).
    if (currentGoal(client.record)?.target === 'creature' && !showingWay()) {
      if (target && Math.hypot(target.x - me.x, target.z - me.z) < SEEN_M) target = null
      if (glowTarget && Math.hypot(glowTarget.x - me.x, glowTarget.z - me.z) < SEEN_M) glowTarget = null
    }
  }
  if (me && glowTarget && !anyPanelOpen() && !talking() && !compassActive()) {
    const vague = discovery(glowTarget)
    const at = vague ? hintPoint(glowTarget) : glowTarget
    highlightAt(at.x, 0, at.z, vague ? HINT_GLOW_R_M : GLOW_R_M)
  }
  const player = Transform.getOrNull(engine.PlayerEntity)?.position
  const aim = target && discovery(target) ? hintPoint(target) : target // a hunt shows the area, not the spot
  if (!me || !player || !aim || anyPanelOpen() || talking() || Math.hypot(aim.x - me.x, aim.z - me.z) < (isDesk(aim) ? DESK_ARRIVED_M : discovery(aim) ? HINT_ARRIVED_M : ARRIVED_M)) return hideFrom(0)

  // The walk round the Academy's walls and the pens (shared/nav.ts route): chevrons are spread along the whole route, the first
  // just short of the aim, each pointing the way its leg runs.
  // Dropping to a lower floor follows at once; rising only after the height has held still for a moment, so the top of a jump
  // (where it is briefly still) never counts as the floor.
  if (player.y < groundY) groundY = player.y
  steady = Math.abs(player.y - lastY) < 0.01 ? steady + dt : 0
  if (steady > 0.5) groundY = player.y
  lastY = player.y
  // The route is committed (KJ, 17 Nov: it kept recalculating, looked glitchy and clipped walls): it is built once and then
  // stays put while you walk it. Only a new aim (or a creature that has moved well away), or you leaving the route, builds
  // a fresh one. Chevrons sit at fixed distances back from the aim along it, so they hold still and the ones you pass
  // simply drop off the near end.
  const now = Date.now()
  const moved = !planTarget || dist(planTarget, aim) > TARGET_MOVE_M
  const off = plan !== null && nearestOnRoute(plan, planLen, me).off > DEVIATE_M
  if (!plan || moved || (off && now - plannedAt > REPLAN_MIN_MS)) {
    plan = drawnRoute(me, aim)
    planTarget = { x: aim.x, z: aim.z }
    plannedAt = now
    planLen = []
    planTotal = 0
    for (let i = 1; i < plan.length; i++) {
      planLen.push(dist(plan[i], plan[i - 1]))
      planTotal += planLen[i - 1]
    }
  }
  const path = plan
  const legLen = planLen
  const total = planTotal
  const mine = progressAlong(plan, planLen, me) // how far along the route you already are
  const standoff = isDesk(aim) ? DESK_STANDOFF_M : STANDOFF_M
  const kMax = Math.floor((total - mine - MIN_AHEAD_M - standoff) / CHEVRON_SPACING_M)
  const kMin = Math.max(0, Math.ceil((total - mine - VIEW_M - standoff) / CHEVRON_SPACING_M))
  if (kMax < kMin) return hideFrom(0)
  const count = Math.min(CHEVRON_MAX, kMax - kMin + 1)
  const used: boolean[] = []
  for (let n = 0; n < count; n++) {
    const k = kMax - n
    const out = standoff + CHEVRON_SPACING_M * k // metres back from the aim along the route
    let along = total - out // from the route's start
    let leg = 0
    while (leg < legLen.length - 1 && along > legLen[leg]) along -= legLen[leg++]
    const p = path[leg]
    const q = path[leg + 1]
    const f = legLen[leg] > 0 ? Math.max(0, Math.min(1, along / legLen[leg])) : 0
    const dx = (q.x - p.x) / (legLen[leg] || 1)
    const dz = (q.z - p.z) / (legLen[leg] || 1)
    const bob = ((Math.sin(((elapsed * WAVE_SPEED - out) / WAVE_LENGTH) * Math.PI * 2) + 1) / 2) * BOB_M
    used[k % CHEVRON_MAX] = true
    const tr = Transform.getMutable(chevrons[k % CHEVRON_MAX])
    // A gentle S-curve across the route (KJ: the arrows should curve): sideways by a sine of the distance, easing to nothing at both ends
    const taper = Math.min(1, out / 5) // eases to nothing at the target
    const phase = out * SWAY_FREQ // anchored to the target, so the curve holds still as you walk
    const lat = Math.sin(phase) * SWAY_M * taper
    const slope = Math.cos(phase) * SWAY_M * SWAY_FREQ * taper // how fast the sideways offset changes along the route
    // Discovery goals fade the trail as you close in (KJ, 24 Nov: more self-discovery): the chevrons shrink with the distance left, and the
    // ones nearest the target go first, so you finish the hunt by looking, not following.
    const closing = discovery(aim) ? Math.max(0, Math.min(1, (total - mine - HINT_ARRIVED_M) / 30)) : 1
    const sc = ARROW_SCALE * (0.25 + 0.75 * closing)
    tr.scale = Vector3.create(sc, sc, sc)
    if (closing < 1 && out < (1 - closing) * 14) {
      tr.position = Vector3.create(0, HIDDEN_Y, 0)
      continue
    }
    const on = { x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f }
    const swayed = { x: on.x - dz * lat, z: on.z + dx * lat }
    const lie = clearAt(swayed, [me, aim]) ? swayed : on // the sway rests beside a wall or a pen
    tr.position = Vector3.create(lie.x, groundY + HIP_HEIGHT_M + bob, lie.z)
    tr.rotation = Quaternion.fromEulerDegrees(0, (Math.atan2(dx, dz) * 180) / Math.PI - (Math.atan(slope) * 180) / Math.PI + ARROW_FORWARD_YAW, 0)
  }
  for (let i = 0; i < CHEVRON_MAX; i++) if (!used[i]) Transform.getMutable(chevrons[i]).position = Vector3.create(0, HIDDEN_Y, 0)
  shown = CHEVRON_MAX
}

// First arrival: one line on what the arrows are for (playtest 12 Nov: more of an onboarding funnel).
function welcome() {
  if (!client.record) return
  engine.removeSystem(welcome)
  if ((client.record.goals?.done.length ?? 0) === 0) notify('Welcome, scholar! Follow the arrows.')
}

// ---------- The reward beat between steps (KJ, 13 Nov: "do thing, get dopamine, then the next thing") ----------
// When a goal is done its bell, confetti and "+N" play (setup.ts recordSound); for BEAT_MS after, the card says
// "Done!" and the arrows rest, then the next step and its arrows appear.
const BEAT_MS = 1800
let lastGoalId = ''
let beatUntil = 0
let beatDue = false // a goal finished while something else held the screen: the flash waits until the card can be seen
export const inBeat = () => Date.now() < beatUntil
function watchGoal() {
  const id = currentGoal(client.record)?.id ?? 'all-done'
  if (!client.record) return
  if (lastGoalId !== '' && id !== lastGoalId) beatDue = true
  lastGoalId = id
  if (beatDue && screenFree()) {
    beatDue = false
    beatUntil = Date.now() + BEAT_MS
  }
}

export function initOnboarding() {
  engine.addSystem(watchGoal)
  engine.addSystem(welcome)
  for (let i = 0; i < CHEVRON_MAX; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, HIDDEN_Y, 0), scale: Vector3.create(ARROW_SCALE, ARROW_SCALE, ARROW_SCALE) })
    GltfContainer.create(e, { src: ARROW_SRC, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
    chevrons.push(e)
  }
  engine.addSystem(update)
}
