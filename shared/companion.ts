// The befriended creature while it follows its tamer: forage, farewell and special encounters. Shared by server,
// client and tests; numbers come from shared/data/companion.json, encounters.json and spawn.json.
import companionJson from './data/companion.json'
import encountersJson from './data/encounters.json'
import spawnJson from './data/spawn.json'
import { CompanionConfig, EncounterDef, LiveEncounter, Spawn, SpawnConfig } from './types'

export const companion = companionJson as unknown as CompanionConfig
export const encounters = encountersJson as unknown as EncounterDef[]
const spawnCfg = spawnJson as unknown as SpawnConfig

export const encounterById = (id: string) => encounters.find((e) => e.id === id)

// Each creature has its own party trick (KJ, 12 Nov: more variety in the dance moments): the encounter that lists it,
// else the catch-all one with no list.
export const encounterFor = (creature: string): EncounterDef | undefined =>
  encounters.find((e) => e.creatures?.includes(creature)) ?? encounters.find((e) => !e.creatures) ?? encounters[0]

// The track a running encounter plays, the same on every client (picked from its spawn id).
export function encounterTrack(def: EncounterDef, spawnId: string): string | undefined {
  const list = def.music ?? []
  if (list.length === 0) return undefined
  let h = 0
  for (const ch of spawnId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return list[h % list.length]
}

// When a tamed creature stops following its tamer and starts walking out.
export function followEndsAt(s: Spawn): number {
  return s.followUntil ?? (s.tamedAt ?? 0) + spawnCfg.followSeconds * 1000
}

// The timeline of an encounter started at `now`.
export function encounterTimes(def: EncounterDef, now: number) {
  const joinUntil = now + def.joinSeconds * 1000
  const poseAt = joinUntil + def.performSeconds * 1000
  return { joinUntil, poseAt, endsAt: poseAt + def.poseSeconds * 1000 }
}

export type EncounterPhase = 'gather' | 'perform' | 'countdown' | 'pose' | 'over'
export function encounterPhase(enc: LiveEncounter, now: number): EncounterPhase {
  const def = encounterById(enc.encounterId)
  if (now < enc.joinUntil) return 'gather'
  if (now < enc.poseAt - (def?.countdownSeconds ?? 0) * 1000) return 'perform'
  if (now < enc.poseAt) return 'countdown'
  if (now < enc.endsAt) return 'pose'
  return 'over'
}

// Guineas each scholar who took part earns: more for a bigger group, capped.
export function encounterReward(def: EncounterDef, joined: number): number {
  return def.reward.guineas + def.reward.perJoiner * Math.min(Math.max(0, joined - 1), def.reward.maxJoiners)
}

// Several friends can follow one scholar (a new one befriended while another still walks). Each has a place of its own in a fan behind
// them, or they all trot to the same point and stand inside one another (KJ, 1 Dec). Place 0 is the longest befriended and leads;
// the others stand to one side and the other of the line from the scholar to it. gap: metres behind the scholar; spacing: metres
// between neighbours.
export function heelSpot(tamer: { x: number; z: number }, lead: { x: number; z: number }, place: number, gap: number, spacing: number): { x: number; z: number } {
  const d = Math.hypot(lead.x - tamer.x, lead.z - tamer.z)
  const back = d > 0.01 ? Math.atan2(lead.x - tamer.x, lead.z - tamer.z) : Math.PI
  const step = 2 * Math.asin(Math.min(1, spacing / (2 * gap)))
  const a = back + (place % 2 === 1 ? 1 : -1) * Math.ceil(place / 2) * step
  return { x: tamer.x + Math.sin(a) * gap, z: tamer.z + Math.cos(a) * gap }
}

// A gilded or iridescent individual is its own page in the catalogue (KJ, 17 Nov: a gilded Bigfoot could not be presented
// after the ordinary one).
export const presentedSubject = (creature: string, rarity: string) => (rarity === 'normal' ? creature : `${creature}+${rarity}`)

export const stampKey = (kind: string, creature: string) => `${kind}:${creature}`
