// The always-on goal track (shared/data/goals.json), shared by server and client: onboarding first (sample, library,
// sighting, bait, tame), then field-guide goals, so a player is never left without something to do (playtest 11 Nov).
// Exactly one goal is current: the first not yet done whose creature is unlocked. The server counts progress and
// pays rewards; the client shows the goal on the HUD and points the 3D arrows at its target.
import goalsJson from './data/goals.json'
import creaturesJson from './data/creatures.json'
import itemsJson from './data/items.json'
import { readsTier } from './rarity'
import { endlessGoal, isEndless } from './endless'
import { albumStars } from './album'
import { printsOf } from './photos'
import { CommissionDef, CreatureId, GameEvent, GoalDef, ItemDef, PlayerRecord, Resident } from './types'
import { canAffordUpgrade } from './upgrades'

const creatureDefs = creaturesJson as unknown as { id: string; name: string }[]
const goals = goalsJson as unknown as GoalDef[]
export const goalDefs = goals

// A goal is available when its creature is unlocked and, for a claim goal, a quest reward is actually waiting (playtest
// 11 Nov: the track sent a player to claim a quest still at 2 of 3). Unavailable goals wait; the next one shows.
function available(g: GoalDef, rec: PlayerRecord | null): boolean {
  if (g.requires !== null && rec?.creatures[g.requires.creature]?.unlocked !== true) return false
  if (g.verb === 'claim' && !(rec?.quests ?? []).some((q) => q.completedAt !== null && q.claimedAt === null)) return false
  // The upgrade goal waits until one is affordable, so it shows up the first time the player could buy one (KJ, 12 Nov:
  // the upgrades were never noticed).
  if (g.verb === 'upgrade' && !canAffordUpgrade(rec)) return false
  if ((g.verb === 'feed' || g.look) && !(rec?.residents ?? []).length) return false // nobody at home to feed or photograph
  // A step added to the track later (23 Dec) is for players who have not come this far: nobody is sent back to it.
  if (g.added) {
    const done = rec?.goals?.done ?? []
    if (goals.slice(goals.indexOf(g) + 1).some((later) => done.includes(later.id))) return false
  }
  return true
}

// The client replaces its record whole on every change and asks for the goal many times a frame, so for a sealed record it is worked out once
// a second at most (1 Dec: it was 7% of the script). The server changes records in place and never seals one.
const sealed = new WeakMap<PlayerRecord, { at: number; goal: GoalDef | undefined }>()
const SEAL_MS = 1000
export function seal(rec: PlayerRecord): PlayerRecord {
  sealed.set(rec, { at: 0, goal: undefined })
  return rec
}
export function currentGoal(rec: PlayerRecord | null): GoalDef | undefined {
  const memo = rec ? sealed.get(rec) : undefined
  const now = memo ? Date.now() : 0
  if (memo && now - memo.at < SEAL_MS) return memo.goal
  const done = rec?.goals?.done ?? []
  const goal = goals.find((g) => !done.includes(g.id) && available(g, rec)) ?? (rec ? endlessGoal(rec) : undefined)
  if (memo) {
    memo.at = now
    memo.goal = goal
  }
  return goal
}
// Notes the endless goal in hand on the record (the server), so it stays the same until it is done.
export function pinGoal(rec: PlayerRecord, g = currentGoal(rec)): void {
  if (g && isEndless(g.id) && rec.goals?.pinned !== g.id) rec.goals = { ...(rec.goals ?? { done: [], progress: null }), pinned: g.id }
}

// "Log 3 Bigfoot" counts every Bigfoot the player has logged, not only those logged while it was the current goal (KJ,
// 17 Nov: the counter sat at 0/3 after Bigfoot had been logged: sightings made while an earlier goal was current were
// never counted). The rec's own sighting tally is the progress, so it can never disagree with what the player did.
export const cumulativeSight = (g: GoalDef) => g.verb === 'sight' && g.creature !== 'any' && g.minWeightKg === null && g.rarity === null && g.count > 1

// How far the player is into a goal (counting starts when it becomes current, except cumulative sight goals).
export function goalCount(rec: PlayerRecord | null, g: GoalDef): number {
  if (cumulativeSight(g)) return Math.min(g.count, rec?.creatures?.[g.creature]?.sightings ?? 0)
  const p = rec?.goals?.progress
  return p && p.id === g.id ? p.count : 0
}

// The creature the player is working on: one identified but not yet befriended first, else the most sighted.
export function targetCreatureName(rec: PlayerRecord | null): string | undefined {
  const mine = Object.entries(rec?.creatures ?? {}).filter(([, c]) => c.state === 'identified' || c.state === 'sighted')
  mine.sort((a, b) => Number(b[1].state === 'identified') - Number(a[1].state === 'identified') || b[1].sightings - a[1].sightings)
  return mine.length > 0 ? creatureDefs.find((d) => d.id === mine[0][0])?.name : undefined
}

// The onboarding goals: everything up to the first friend led home to the Sanctuary. Arrows always show for these, and the "keep the arrows?"
// question comes with them. (KJ, 30 Nov: the golden steps were a wall straight after the first friend; they are a later goal now.)
export const ONBOARDING_LAST = 'g05c_settle'
export const inOnboarding = (g: GoalDef | undefined) => {
  const at = g ? goals.findIndex((x) => x.id === g.id) : -1
  return at >= 0 && at <= goals.findIndex((x) => x.id === ONBOARDING_LAST)
}

// Whether the player has ever taken a photograph of it, in the wild or in the Sanctuary. (A page's sketch count will not do:
// older records have it filled in for any creature they had met.)
function photographed(rec: PlayerRecord, creature: CreatureId): boolean {
  const page = rec.research?.[creature]
  return (page?.prints?.length ?? 0) > 0 || (page?.photoStars ?? 0) > 0 || Object.values(page?.tiers ?? {}).some((t) => (t?.sketches ?? 0) > 0) || Object.keys(rec.album ?? {}).some((k) => k.startsWith(`${creature}:`))
}

// A guided step the record already shows done (KJ, 17 Nov: bought bait early and offered it to the first creature, and
// onboarding still sent them to buy bait). The server completes such steps as they come up, paying their rewards, so
// onboarding follows what the player has actually done, in whatever order. Only the early steps are judged this way.
export function achieved(g: GoalDef, rec: PlayerRecord | null): boolean {
  if (!rec) return false
  if (g.pose) return printsOf(rec, g.creature).some((p) => p.pose === g.pose)
  if (g.look === 'any') return Object.keys(rec.album ?? {}).length > 0
  if (g.look) return albumStars(rec, g.creature, g.look) > 0
  // A goal for one named creature is done once the record shows it, however it came about (KJ, 18 Nov: "Sight a Mothman" stayed
  // the goal after sighting, befriending and presenting one, because that all happened while an earlier goal was current).
  if (g.verb === 'sight' && g.creature !== 'any' && g.minWeightKg === null && g.rarity === null) return (rec.creatures[g.creature]?.sightings ?? 0) >= g.count
  if (g.verb === 'identify' && g.creature !== 'any' && g.rarity === null) return ['identified', 'tamed', 'befriended'].includes(rec.creatures[g.creature]?.state ?? '') // its bait is known
  if (g.verb === 'tame' && g.creature !== 'any' && g.rarity !== null) return (rec.creatures[g.creature]?.raritiesTamed ?? []).includes(g.rarity)
  if (g.verb === 'tame' && g.creature !== 'any') return ['tamed', 'befriended'].includes(rec.creatures[g.creature]?.state ?? '')
  // Done already by buying ahead of the prompt (KJ, 18 Nov: bought the Sanctuary before the goal came up and was stuck on "Build your Sanctuary").
  // A tier goal is met once the record shows that tier (KJ, 19 Nov: befriended a gilded creature while the goal was still "find one",
  // and "Befriend a gilded creature" never cleared). Befriending one implies having seen it.
  if (g.verb === 'tame' && g.creature === 'any' && g.rarity !== null) return Object.values(rec.creatures).some((c) => (c.raritiesTamed ?? []).includes(g.rarity!)) || Object.keys(rec.stamps ?? {}).some((k) => k.startsWith('presented:') && k.endsWith(`+${g.rarity}`)) // presented stamps cover records from before raritiesTamed
  if (g.verb === 'sight' && g.creature === 'any' && g.rarity !== null && g.minWeightKg === null) return Object.values(rec.creatures).some((c) => (c.raritiesSeen ?? []).includes(g.rarity!) || (c.raritiesTamed ?? []).includes(g.rarity!))
  // The same for a photograph (KJ, 30 Nov: asked to photograph a Mothman already photographed), a weight, a filed tier and an upgrade.
  if (g.verb === 'sketch' && g.creature !== 'any' && g.rarity === null) return photographed(rec, g.creature)
  if (g.verb === 'sight' && g.creature !== 'any' && g.minWeightKg !== null && g.rarity === null && g.count === 1) return (rec.creatures[g.creature]?.bestWeightKg ?? 0) >= g.minWeightKg
  if (g.verb === 'identify' && g.creature === 'any' && g.rarity !== null && g.count === 1) return readsTier(itemsJson as unknown as ItemDef[], rec.identifiedSamples, g.rarity)
  if (g.verb === 'upgrade') return (rec.upgrades ?? []).some((id) => id !== 'sanctuary')
  if (g.verb === 'build') return (rec.upgrades ?? []).includes('sanctuary')
  if (g.verb === 'settle') return (rec.residents?.length ?? 0) > 0
  if (!(g.guided || g.verb === 'present')) return false
  const cs = Object.values(rec.creatures)
  const tamedAny = cs.some((c) => c.state === 'tamed' || c.state === 'befriended')
  switch (g.verb) {
    case 'sample':
      return (rec.identifiedSamples?.length ?? 0) > 0 || Object.values(rec.inventory.samples).some((n) => n > 0) || tamedAny
    case 'identify':
      return (rec.identifiedSamples?.length ?? 0) > 0
    case 'sight':
      return g.creature === 'any' && g.count === 1 && g.minWeightKg === null && g.rarity === null && cs.some((c) => c.sightings > 0)
    case 'sketch':
      return Object.values(rec.research ?? {}).some((r) => r.sketches > 0) || tamedAny
    case 'bait':
      return Object.values(rec.inventory.bait).some((n) => n > 0) || tamedAny
    case 'present':
      return Object.keys(rec.stamps ?? {}).some((k) => k.startsWith('presented:') && (g.rarity === null || k.endsWith(`+${g.rarity}`)))
    case 'tame':
      return g.creature === 'any' ? tamedAny : rec.creatures[g.creature]?.state === 'tamed'
    default:
      return false
  }
}

// Does this friend finish a "show your friend to Mr Quill" goal? (A golden step wants a golden one.)
export const fitsPresent = (g: GoalDef, f: { creature: CreatureId; rarity: string }) => (g.creature === 'any' || f.creature === g.creature) && (g.rarity === null || f.rarity === g.rarity)

// That friend led home before Mr Quill saw it: he can be told of it from the Sanctuary (KJ, 30 Nov: a golden friend taken
// home sent the player off to befriend again, and any creature was accepted, round and round).
export function residentToShow(rec: PlayerRecord | null): Resident | undefined {
  const g = currentGoal(rec)
  return g?.verb === 'present' ? (rec?.residents ?? []).find((r) => fitsPresent(g, r)) : undefined
}

// Does this event count toward a goal or a commission (same matching rules)?
export function goalCounts(g: GoalDef | CommissionDef, e: GameEvent): boolean {
  if (e.verb !== g.verb || 'pose' in g || 'look' in g) return false // a pose or a look is judged from the record (achieved), not counted
  if (g.creature !== 'any' && g.creature !== e.creature) return false
  if (g.minWeightKg !== null && (e.weightKg === null || e.weightKg < g.minWeightKg)) return false
  if (g.rarity !== null && e.rarity !== g.rarity) return false
  if ('item' in g && g.item !== e.item) return false
  return true
}

// ---------- Guided onboarding (KJ, 13 Nov: "a simple A, B, C, D with dopamine between each step") ----------
// The first goals are guided steps (goals.json guided: true). While one is current the client shows only what that
// step needs (one sample, one creature), only that step talks, and each step ends on a reward beat.
const guidedGoals = goals.filter((g) => g.guided)
export const guided = (rec: PlayerRecord | null) => !!rec && currentGoal(rec)?.guided === true
// The one creature a guided player sees. The one already in view stays for as long as it fits the step, whatever is in the satchel (KJ,
// 27 Nov: it vanished on gathering the last bait step's decoy, because the befriend step then asked for its favourite in hand). A new
// choice prefers one that takes a bait they carry, then the nearest.
export function pickFocus(current: string, fits: { id: string; takes: boolean; away: number }[]): string {
  if (fits.some((c) => c.id === current)) return current
  return [...fits].sort((a, b) => Number(b.takes) - Number(a.takes) || a.away - b.away)[0]?.id ?? ''
}
// One thing at a time (KJ, 27 Nov: "a bunch of almost overlapping notifications" on the first befriend). Guided mode ended the instant the
// friend was made, so everything it had held back spoke at once. The side voices (hunts, calls, weather, shop news, rank, the companion's own
// moment) stay quiet through the quiet step too, for as long as the friend is still following.
export const hushed = (rec: PlayerRecord | null, following: boolean) => guided(rec) || (following && currentGoal(rec)?.quiet === true)
// A step the player should finish undisturbed (goals.json `hold`): the gilded beat, until the gilded friend has been shown to Mr Quill.
// Weather, calls, news, hunts and invitations wait (KJ, 30 Nov).
export const held = (rec: PlayerRecord | null) => currentGoal(rec)?.hold === true
// "Step 3 of 7" while guided, else null.
export function guidedStep(rec: PlayerRecord | null): { n: number; of: number } | null {
  const g = currentGoal(rec)
  if (!g?.guided) return null
  return { n: guidedGoals.findIndex((x) => x.id === g.id) + 1, of: guidedGoals.length }
}
