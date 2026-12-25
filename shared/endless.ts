// Goals that never run out (shared/data/endless.json; KJ, 1 Dec: after "Find 25 creatures" there were none). Shared by server and client:
// both work the same goal out from the record, and the server notes its id (goals.pinned) so it stays until it is done.
import endlessJson from './data/endless.json'
import itemsJson from './data/items.json'
import { albumCreatures, albumLooks, albumStars, looksOf } from './album'
import { posesOf, printsOf } from './photos'
import { isoWeekKey } from './quests'
import { rarityWord } from './rarity'
import { CreatureId, GoalDef, ItemDef, PlayerRecord, QuestVerb, Rarity } from './types'

const config = endlessJson as unknown as {
  reward: Record<'pose' | 'look' | 'rare' | 'study', number>
  poses: { pose: string; text: string }[]
  rareText: string
  lookText: string
  homeText: string
  studies: { text: string; verb: QuestVerb; count: number }[]
}
const items = itemsJson as unknown as ItemDef[]
const TIERS: Rarity[] = ['gilded', 'iridescent']
const PREFIX = 'e:'

export const isEndless = (id: string) => id.startsWith(PREFIX)

const nameOf = (creature: CreatureId) => albumCreatures.find((c) => c.id === creature)?.name ?? creature
// Only creatures the player has met: a goal never asks after a stranger or a shape in the trees.
const met = (rec: PlayerRecord, creature: CreatureId) => {
  const c = rec.creatures[creature]
  return c?.unlocked === true && ['sighted', 'befriended', 'tamed'].includes(c.state)
}
const base = (id: string, text: string, reward: number): GoalDef => ({ id: PREFIX + id, text, verb: 'sketch', creature: 'any', count: 1, minWeightKg: null, rarity: null, requires: null, target: 'creature', reward: { guineas: reward }, arrows: false })

function poseGoal(rec: PlayerRecord, creature: CreatureId, pose: string): GoalDef | undefined {
  const line = config.poses.find((p) => p.pose === pose)
  if (!line || !met(rec, creature) || !posesOf(creature).some((p) => p.id === pose)) return undefined
  return { ...base(`pose:${creature}:${pose}`, line.text.replace('{name}', nameOf(creature)), config.reward.pose), creature, pose }
}

function lookGoal(rec: PlayerRecord, creature: CreatureId, look: string): GoalDef | undefined {
  const found = albumLooks.find((l) => l.id === look)
  const home = (rec.residents ?? []).some((r) => r.creature === creature && looksOf(r).includes(look))
  if (!found || !albumCreatures.some((c) => c.id === creature) || (!home && albumStars(rec, creature, look) === 0)) return undefined // let go before its picture: another goal
  const text = (look === 'normal' ? config.homeText : config.lookText).replace('{look}', found.name.toLowerCase()).replace('{name}', nameOf(creature))
  return { ...base(`look:${creature}:${look}`, text, config.reward.look), creature, look, target: 'sanctuary' }
}

function rareGoal(rec: PlayerRecord, creature: CreatureId, rarity: Rarity): GoalDef | undefined {
  if (!met(rec, creature) || !TIERS.includes(rarity) || !items.some((i) => i.kind === 'sample' && i.creature === creature && i.rarity === rarity)) return undefined
  const text = config.rareText.replace('{tier}', rarityWord(rarity)).replace('{name}', nameOf(creature))
  return { ...base(`rare:${creature}:${rarity}`, text, config.reward.rare), verb: 'tame', creature, rarity }
}

function studyGoal(week: string): GoalDef {
  const n = Number(week.slice(-2)) || 0
  const s = config.studies[n % config.studies.length]
  return { ...base(`study:${week}`, s.text, config.reward.study), verb: s.verb, count: s.count }
}

// The goal an id stands for, if the player can still do it.
function decode(id: string, rec: PlayerRecord, now: number): GoalDef | undefined {
  const [, kind, a, b] = id.split(':')
  if (kind === 'pose') return poseGoal(rec, a, b)
  if (kind === 'look') return lookGoal(rec, a, b)
  if (kind === 'rare') return rareGoal(rec, a, b as Rarity)
  return kind === 'study' && a === isoWeekKey(now) ? studyGoal(a) : undefined
}

// The first gap of each kind. Quick ones lead, so the first goal after the track is soon done.
function gaps(rec: PlayerRecord, done: string[]): (GoalDef | undefined)[] {
  const fresh = (g: GoalDef | undefined) => (g && !done.includes(g.id) ? g : undefined)
  const first = (all: (() => GoalDef | undefined)[]) => {
    for (const make of all) {
      const g = fresh(make())
      if (g) return g
    }
    return undefined
  }
  const pose = first(
    config.poses.flatMap(({ pose }) => albumCreatures.map((c) => () => (printsOf(rec, c.id).some((p) => p.pose === pose) ? undefined : poseGoal(rec, c.id, pose))))
  )
  const look = first(
    (rec.residents ?? []).flatMap((r) => looksOf(r).map((l) => () => (albumStars(rec, r.creature, l) > 0 ? undefined : lookGoal(rec, r.creature, l))))
  )
  const rare = first(
    TIERS.flatMap((tier) => albumCreatures.map((c) => () => ((rec.creatures[c.id]?.raritiesTamed ?? []).includes(tier) ? undefined : rareGoal(rec, c.id, tier))))
  )
  return [pose, look, rare]
}

// The endless goal in hand: the noted one while it can still be done, else the next gap (the three kinds take turns), else this week's study.
// undefined once this week's study is done and nothing else is missing.
export function endlessGoal(rec: PlayerRecord, now = Date.now()): GoalDef | undefined {
  const done = rec.goals?.done ?? []
  const pinned = rec.goals?.pinned
  if (pinned && !done.includes(pinned)) {
    const g = decode(pinned, rec, now)
    if (g) return g
  }
  const found = gaps(rec, done)
  const turn = done.filter(isEndless).length
  for (let i = 0; i < found.length; i++) {
    const g = found[(turn + i) % found.length]
    if (g) return g
  }
  const study = studyGoal(isoWeekKey(now))
  return done.includes(study.id) || !Object.values(rec.creatures).some((c) => c.sightings > 0) ? undefined : study
}

// A photograph the goal in hand asks for, which the camera allows even when the creature's page needs no more.
export const goalPhoto = (g: GoalDef | undefined, creature: CreatureId) => !!g && (isEndless(g.id) || !!g.pose) && g.verb === 'sketch' && !g.look && (g.creature === 'any' || g.creature === creature)
