// The befriended creature while it follows: forage, farewell and its special encounter (shared/companion.ts).
// Numbers come from shared/data/companion.json, encounters.json and spawn.json.
import { describe, expect, it } from '@jest/globals'
import itemsJson from '../shared/data/items.json'
import pathsJson from '../shared/data/paths.json'
import spawnJson from '../shared/data/spawn.json'
import { companion, encounterFor, encounterPhase, encounterReward, encounters, encounterTrack, followEndsAt, stampKey } from '../shared/companion'
import goalsJson from '../shared/data/goals.json'
import { currentGoal } from '../shared/goals'
import { site } from '../shared/layout'
import { GROUP_PHOTOS_KEPT, groupPhotosOf, withGroupPhoto } from '../shared/photos'
import { catalogue } from '../shared/rumours'
import { GoalDef, Intent, ItemDef, PathDef, PlayerRecord, SpawnConfig } from '../shared/types'
import { applyIntent, createWorld, newRecord, PlayerPos, rewardEncounter, World } from '../src/server/state/rules'
import { spawnEndsAt } from '../src/server/spawns/spawns'

const items = itemsJson as unknown as ItemDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const cfg = spawnJson as unknown as SpawnConfig
const NOW = Date.UTC(2026, 10, 12, 12)
const HOST = '0xhost'
const AT = { x: site.grounds[0] + 24, z: site.grounds[1] + 18 } // on the lawn, clear of its edges (follows layout.json)
const ballroom = encounters[0]
const bigfoot = catalogue[0]

// A creature HOST befriended at NOW, following them at AT.
function befriended(): { world: World; host: PlayerRecord; id: string } {
  const world = createWorld()
  const id = 's1'
  const [x, z] = path.points[0]
  world.spawns.set(id, { id, creature: bigfoot.id, rarity: 'normal', weightKg: 100, position: { x, y: 0, z }, pathId: path.id, spawnedAt: NOW - 1000, expiresAt: NOW + 60_000, takenBy: HOST, tamedAt: NOW, followUntil: undefined })
  world.sightedBy.set(id, new Set())
  world.followers.set(id, AT)
  return { world, host: newRecord(HOST, NOW), id }
}
const act = (rec: PlayerRecord, intent: Intent, world: World, now = NOW + 1000, pos: PlayerPos = AT) => applyIntent(rec, intent, world, now, pos)

describe('companion', () => {
  it('follows for followSeconds unless an action changes it', () => {
    const { world, id } = befriended()
    expect(followEndsAt(world.spawns.get(id)!)).toBe(NOW + cfg.followSeconds * 1000)
    expect(spawnEndsAt(world.spawns.get(id)!)).toBe(NOW + (cfg.followSeconds + cfg.followLeaveSeconds) * 1000)
  })

  it('forages once, for its friend only: a sample of its kind on the lawn that only they can collect', () => {
    const { world, host, id } = befriended()
    expect(act(newRecord('0xother', NOW), { type: 'forage', spawnId: id, x: 0, z: 0 }, world).ok).toBe(false)
    expect(act(host, { type: 'forage', spawnId: id, x: 0, z: 0 }, world).ok).toBe(true)
    expect(act(host, { type: 'forage', spawnId: id, x: 0, z: 0 }, world).ok).toBe(false) // once per befriend
    const find = world.pickups.get(`f-${id}`)!
    expect(items.find((i) => i.id === find.sampleId)?.creature).toBe(bigfoot.id)
    expect(find.ownedBy).toBe(HOST)
    expect(Math.hypot(find.position.x - AT.x, find.position.z - AT.z)).toBeCloseTo(companion.forage.distanceM, 1)
    const [x0, z0, x1, z1] = site.grounds
    expect(find.position.x >= x0 && find.position.x <= x1 && find.position.z >= z0 && find.position.z <= z1).toBe(true)
    const other = newRecord('0xother', NOW)
    other.creatures[bigfoot.id].unlocked = true
    const collect: Intent = { type: 'collectSample', pickupId: find.id, sampleId: find.sampleId }
    expect(act(other, collect, world, NOW + 1000, null).ok).toBe(false)
    expect(act(host, collect, world, NOW + 1000, null).ok).toBe(true)
  })

  it('a farewell sends it home now, pays, stamps the guide, and ends every other action', () => {
    const { world, host, id } = befriended()
    const before = host.guineas
    expect(act(host, { type: 'farewell', spawnId: id }, world).ok).toBe(true)
    expect(host.guineas - before).toBe(companion.farewell.guineas)
    expect(host.stamps?.[stampKey('farewell', bigfoot.id)]).toBe(1)
    expect(followEndsAt(world.spawns.get(id)!)).toBe(NOW + 1000)
    expect(act(host, { type: 'forage', spawnId: id, x: 0, z: 0 }, world, NOW + 2000).ok).toBe(false)
    expect(act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world, NOW + 2000).ok).toBe(false)
  })
})

describe('companion goal (onboarding)', () => {
  const goals = goalsJson as unknown as GoalDef[]
  const at = goals.findIndex((g) => g.verb === 'companion')
  it('comes straight after guided onboarding (the first befriend), and any of Forage, the encounter or Farewell completes it', () => {
    expect(goals[at - 1].guided).toBe(true)
    expect(goals[at + 1].verb).toBe('present') // watched first, then shown to Mr Quill (KJ, 30 Nov)
    expect(goals[at].guided).toBeFalsy()
    for (const intent of [
      (id: string): Intent => ({ type: 'forage', spawnId: id, x: 0, z: 0 }),
      (id: string): Intent => ({ type: 'startEncounter', spawnId: id, encounterId: ballroom.id }),
      (id: string): Intent => ({ type: 'farewell', spawnId: id })
    ]) {
      const { world, host, id } = befriended()
      host.goals = { done: goals.slice(0, at).map((g) => g.id), progress: null }
      expect(currentGoal(host)?.id).toBe(goals[at].id)
      const r = act(host, intent(id), world)
      expect(r.ok).toBe(true)
      expect(host.goals.done).toContain(goals[at].id)
    }
  })
})

describe('special encounter', () => {
  it('runs gather, perform, countdown, pose; keeps the creature until it is over; once per befriend', () => {
    const { world, host, id } = befriended()
    const start = NOW + 80_000 // late in its stay: the encounter must still finish
    expect(act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world, start).ok).toBe(true)
    const enc = world.encounters.get(id)!
    expect(enc.joined).toEqual([HOST])
    expect(followEndsAt(world.spawns.get(id)!)).toBeGreaterThan(enc.endsAt)
    expect(encounterPhase(enc, start)).toBe('gather')
    expect(encounterPhase(enc, enc.joinUntil)).toBe('perform')
    expect(encounterPhase(enc, enc.poseAt - 1)).toBe('countdown')
    expect(encounterPhase(enc, enc.poseAt)).toBe('pose')
    expect(encounterPhase(enc, enc.endsAt)).toBe('over')
    expect(act(host, { type: 'forage', spawnId: id, x: 0, z: 0 }, world, start + 1000).ok).toBe(false) // busy
    expect(act(host, { type: 'farewell', spawnId: id }, world, start + 1000).ok).toBe(false)
    world.encounters.delete(id)
    expect(act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world, start + 1000).ok).toBe(false) // once
  })

  it('scholars in range join while it gathers or performs; not twice, not from afar, not at the pose', () => {
    const { world, host, id } = befriended()
    act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world)
    const enc = world.encounters.get(id)!
    const a = newRecord('0xa', NOW)
    const far = newRecord('0xfar', NOW)
    const late = newRecord('0xlate', NOW)
    expect(act(a, { type: 'joinEncounter', spawnId: id }, world, NOW + 2000, { x: AT.x + 3, z: AT.z }).ok).toBe(true)
    expect(act(a, { type: 'joinEncounter', spawnId: id }, world, NOW + 2000).ok).toBe(false)
    expect(act(far, { type: 'joinEncounter', spawnId: id }, world, NOW + 2000, { x: AT.x + ballroom.rangeM + (cfg.positionSlackM ?? 0) + 1, z: AT.z }).notices[0]).toMatch(/closer/)
    expect(act(far, { type: 'joinEncounter', spawnId: id }, world, enc.joinUntil + 1000, null).ok).toBe(true) // phones: no position, not refused
    expect(act(late, { type: 'joinEncounter', spawnId: id }, world, enc.poseAt).ok).toBe(false)
    expect(enc.joined).toEqual([HOST, '0xa', '0xfar'])
  })

  it('pays everyone who took part, more for a bigger group (capped), and stamps their guide', () => {
    const { world, host, id } = befriended()
    act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world)
    const enc = world.encounters.get(id)!
    enc.joined.push('0xa', '0xb')
    const before = host.guineas
    expect(rewardEncounter(host, enc).ok).toBe(true)
    expect(host.guineas - before).toBe(ballroom.reward.guineas + 2 * ballroom.reward.perJoiner)
    expect(host.stamps?.[stampKey(ballroom.id, bigfoot.id)]).toBe(1)
    expect(encounterReward(ballroom, 1)).toBe(ballroom.reward.guineas)
    expect(encounterReward(ballroom, 100)).toBe(ballroom.reward.guineas + ballroom.reward.maxJoiners * ballroom.reward.perJoiner)
  })
})

describe('photographs of you together', () => {
  it('the dance leaves one with who was there, and keeps the newest few of that creature', () => {
    const { world, host, id } = befriended()
    expect(act(host, { type: 'startEncounter', spawnId: id, encounterId: ballroom.id }, world).ok).toBe(true)
    const enc = world.encounters.get(id)!
    enc.joined.push('0xa')
    rewardEncounter(host, enc, (a) => (a === '0xa' ? 'Ada' : null))
    expect(groupPhotosOf(host, bigfoot.id)).toEqual([{ creature: bigfoot.id, encounterId: ballroom.id, at: enc.poseAt, with: [{ address: '0xa', name: 'Ada' }] }])
    for (let i = 1; i <= GROUP_PHOTOS_KEPT + 1; i++) rewardEncounter(host, { ...enc, poseAt: enc.poseAt + i })
    host.groupPhotos = withGroupPhoto(host.groupPhotos!, { creature: 'mothman', encounterId: 'vigil', at: 1, with: [] })
    expect(groupPhotosOf(host, bigfoot.id).map((p) => p.at - enc.poseAt)).toEqual([2, 3, 4, 5])
    expect(groupPhotosOf(host, 'mothman')).toHaveLength(1)
  })
})

describe('party tricks (variety)', () => {
  it('each creature has one, the server refuses another, and everyone gets the same track pick', () => {
    for (const e of encounters) for (const c of e.creatures ?? []) expect(encounterFor(c)?.id).toBe(e.id)
    expect(encounterFor(bigfoot.id)?.creatures).toBeUndefined() // the catch-all for unlisted creatures
    const other = encounters.find((e) => e.id !== encounterFor(bigfoot.id)?.id)!
    const { world, host, id } = befriended()
    expect(act(host, { type: 'startEncounter', spawnId: id, encounterId: other.id }, world).ok).toBe(false)
    for (const e of encounters) {
      expect(e.music?.length).toBeGreaterThan(0) // the looped waltz clips (KJ removed the CTC music, 18 Nov)
      expect(encounterTrack(e, 's42')).toBe(encounterTrack(e, 's42'))
    }
  })
})
