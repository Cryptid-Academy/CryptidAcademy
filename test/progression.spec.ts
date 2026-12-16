// Scholar ranks, fog banks and the HUD card's gradual reveal (12 Nov). Numbers come from shared/data/ranks.json,
// weather.json, hud.json and goals.json.
import { describe, expect, it } from '@jest/globals'
import goalsJson from '../shared/data/goals.json'
import hudJson from '../shared/data/hud.json'
import ranksJson from '../shared/data/ranks.json'
import spawnJson from '../shared/data/spawn.json'
import { rankIndex, rankTitle, scholarPoints, toNextRank } from '../shared/ranks'
import { fogActive, fogLevel, foggyWeights, nextFogAt, weather } from '../shared/weather'
import { GoalDef, RankConfig, SpawnConfig } from '../shared/types'
import { newRecord } from '../src/server/state/rules'
import { createSpawn } from '../src/server/spawns/spawns'
import { researchConfig } from '../shared/research'
import creaturesJson from '../shared/data/creatures.json'
import { scaleForWeight, weightForBigness } from '../shared/motion'
import { spotWidth } from '../shared/tracking'
import { CreatureDef } from '../shared/types'

researchConfig.readsAt = 0 // these tests are about other rules: every creature reads (the research gate has its own spec)

const NOW = Date.UTC(2026, 10, 12, 12)
const ranks = ranksJson as unknown as RankConfig
const cfg = spawnJson as unknown as SpawnConfig
const creatures = creaturesJson as unknown as CreatureDef[]
function seeded(seed: number) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

describe('scholar ranks', () => {
  it('start at the first title and climb with sightings, filed samples, befriends, keepsakes and goals', () => {
    const rec = newRecord('0xaaa', NOW)
    expect(scholarPoints(rec)).toBe(0)
    expect(rankTitle(rec)).toBe(ranks.ranks[0].title)
    const first = Object.keys(rec.creatures)[0]
    rec.creatures[first].sightings = ranks.ranks[1].from // one point each
    expect(rankIndex(rec)).toBe(1)
    expect(toNextRank(rec)).toBe(ranks.ranks[2].from - ranks.ranks[1].from)
    rec.creatures[first].state = 'tamed'
    rec.identifiedSamples = ['a', 'b']
    rec.stamps = { 'ballroom:bigfoot': 2 }
    rec.goals = { done: ['g01_sample'], progress: null }
    const p = ranks.points
    expect(scholarPoints(rec)).toBe(ranks.ranks[1].from * p.sighting + p.befriendedSpecies + 2 * p.sampleKind + 2 * p.keepsake + p.goal)
  })
  it('titles are in ascending order', () => {
    for (let i = 1; i < ranks.ranks.length; i++) expect(ranks.ranks[i].from).toBeGreaterThan(ranks.ranks[i - 1].from)
  })
})

describe('fog banks', () => {
  const bank = { from: NOW, until: NOW + weather.fogBank.lastsMinutes * 60_000 }
  it('thicken over the ramp, hold, and thin before they end', () => {
    expect(fogActive(bank, NOW - 1)).toBe(false)
    expect(fogLevel(bank, NOW)).toBe(0)
    expect(fogLevel(bank, NOW + weather.fogBank.rampSeconds * 500)).toBeCloseTo(0.5)
    expect(fogLevel(bank, NOW + weather.fogBank.rampSeconds * 1000 + 1)).toBe(1)
    expect(fogLevel(bank, bank.until - weather.fogBank.rampSeconds * 500)).toBeCloseTo(0.5)
    expect(fogLevel(bank, bank.until)).toBe(0)
  })
  it('come every so often, and make rare specimens more common while they last', () => {
    const [a, b] = weather.fogBank.everyMinutes
    for (const r of [0, 0.5, 0.999]) {
      const at = nextFogAt(NOW, () => r)
      expect(at).toBeGreaterThanOrEqual(NOW + a * 60_000)
      expect(at).toBeLessThanOrEqual(NOW + b * 60_000)
    }
    const rare = (weights?: typeof cfg.rarityWeights) => {
      const rand = seeded(9)
      let n = 0
      for (let i = 0; i < 2000; i++) if (createSpawn(`s${i}`, NOW, [], rand, new Set(), weights)!.rarity !== 'normal') n++
      return n
    }
    expect(foggyWeights(cfg.rarityWeights).normal).toBe(cfg.rarityWeights.normal)
    expect(rare(foggyWeights(cfg.rarityWeights))).toBeGreaterThan(rare() * 2)
  })
})

describe('the HUD card fills in', () => {
  it('reveals each part on a real goal', () => {
    const ids = (goalsJson as unknown as GoalDef[]).map((g) => g.id)
    for (const goal of Object.values((hudJson as { reveal: Record<string, string> }).reveal)) expect(ids).toContain(goal)
  })
})

describe('tracking v2: hiding spots', () => {
  const { denCentre, denSigns, tracking } = require('../shared/tracking') as typeof import('../shared/tracking')
  const { applyIntent, createWorld } = require('../src/server/state/rules') as typeof import('../src/server/state/rules')
  const { spawnEndsAt } = require('../src/server/spawns/spawns') as typeof import('../src/server/spawns/spawns')
  const hidden = () => {
    const world = createWorld()
    const s = createSpawn('s1', NOW, [], seeded(5))!
    world.spawns.set(s.id, s)
    world.sightedBy.set(s.id, new Set())
    const rec = newRecord('0xaaa', NOW)
    rec.creatures[s.creature].unlocked = true
    return { world, s, rec }
  }
  const act = (rec: ReturnType<typeof newRecord>, intent: Parameters<typeof applyIntent>[1], world: ReturnType<typeof createWorld>, now = NOW + 1000) => applyIntent(rec, intent, world, now, null)

  it('a new creature arrives hiding in one of its spots, cannot be logged or befriended, and slips away unfound', () => {
    const { world, s, rec } = hidden()
    expect(s.den?.spots.length).toBe(tracking.spots)
    expect(s.den!.right).toBeGreaterThanOrEqual(0)
    expect(s.den!.right).toBeLessThan(tracking.spots)
    expect(spawnEndsAt(s)).toBe(NOW + tracking.hideSeconds * 1000)
    expect(act(rec, { type: 'sight', spawnId: s.id }, world).notices[0]).toMatch(/hiding/)
  })

  it('reach to a spot is measured to its edge, so a Grand Hunt beast\'s wide spots can be searched from beside them', () => {
    const { world, s, rec } = hidden()
    const def = creatures.find((c) => c.id === s.creature)!
    s.weightKg = weightForBigness(def, 2.2)
    const spot = s.den!.right
    const at = s.den!.spots[spot]
    const radius = spotWidth(Math.max(def.model.greybox.scale[0], def.model.greybox.scale[2]) * scaleForWeight(def, s.weightKg), spot) / 2
    const limit = radius + tracking.searchReachM + (spawnJson.positionSlackM ?? 0)
    const from = (m: number) => applyIntent(rec, { type: 'search', spawnId: s.id, spot }, world, NOW + 1000, { x: at.x + m, z: at.z })
    expect(from(limit + 0.5).tooFar).toBe(true)
    expect(from(limit - 0.5).ok).toBe(true)
  })

  it('a wrong spot sends it on along its trail (up to maxBolts), then is just empty', () => {
    const { world, s, rec } = hidden()
    rec.goals = { done: (require('../shared/data/goals.json') as { id: string; guided?: boolean }[]).filter((g) => g.guided).map((g) => g.id), progress: null } // past onboarding
    const wrong = () => (s.den!.right + 1) % tracking.spots
    for (let b = 1; b <= tracking.maxBolts; b++) {
      const before = s.den!.waypoint
      expect(act(rec, { type: 'search', spawnId: s.id, spot: wrong() }, world).notices[0]).toMatch(/ran away/)
      expect(s.den!.bolts).toBe(b)
      expect(s.den!.waypoint).toBeGreaterThanOrEqual(before)
    }
    expect(act(rec, { type: 'search', spawnId: s.id, spot: wrong() }, world).notices[0]).toMatch(/Nothing there/)
    expect(s.den).toBeDefined()
  })

  it('the right spot: it bursts out there, starts its walk now, and can be logged', () => {
    const { world, s, rec } = hidden()
    const at = s.den!.spots[s.den!.right]
    const found = NOW + 5000
    expect(act(rec, { type: 'search', spawnId: s.id, spot: s.den!.right }, world, found).notices).toEqual([]) // it is seen stepping out: no line
    expect(s.den).toBeUndefined()
    expect(s.emergedFrom).toEqual(at)
    expect(s.spawnedAt).toBe(found)
    expect(act(rec, { type: 'sight', spawnId: s.id }, world, found + 1000).ok).toBe(true)
  })

  it('a find while your companion follows keeps it with you longer', () => {
    const { companion, followEndsAt } = require('../shared/companion') as typeof import('../shared/companion')
    const { world, s, rec } = hidden()
    const friend = createSpawn('s2', NOW, [], seeded(8))!
    Object.assign(friend, { den: undefined, takenBy: rec.address, tamedAt: NOW })
    world.spawns.set(friend.id, friend)
    const before = followEndsAt(friend)
    const r = act(rec, { type: 'search', spawnId: s.id, spot: s.den!.right }, world, NOW + 5000)
    expect(followEndsAt(friend)).toBe(before + companion.hunt!.bonusSeconds * 1000)
    expect(r.notices.join(' ')).toMatch(/Companion \+\d+s/)
  })

  it('its trail leads into the den, every print facing the den, none pointing at the spot it is in', () => {
    const { s } = hidden()
    const signs = denSigns(s.den!)
    expect(signs.length).toBe(tracking.signs)
    const c = denCentre(s.den!)
    const d = (p: { x: number; z: number }) => Math.hypot(p.x - c.x, p.z - c.z)
    expect(d(signs[0])).toBeLessThan(d(signs[signs.length - 1])) // freshest nearest
    expect(new Set(signs.map((x) => x.yawDeg.toFixed(3))).size).toBe(1) // all along the trail, no tell
  })

  it('every spot rustles, each as often as the others: the rustle is no clue', () => {
    const { twitching } = require('../shared/tracking') as typeof import('../shared/tracking')
    const counts = Array.from({ length: tracking.spots }, (_, spot) => {
      let n = 0
      for (let t = 0; t < 60_000; t += 50) if (twitching(NOW + t, false, spot)) n++
      return n
    })
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
    expect(counts[0]).toBeGreaterThan(0)
  })

  it('during guided onboarding a wrong spot is just empty: it never bolts', () => {
    const goals = require('../shared/data/goals.json') as { id: string; guided?: boolean }[]
    const { world, s, rec } = hidden()
    rec.goals = { done: goals.filter((g) => g.guided).slice(0, 2).map((g) => g.id), progress: null } // on the find-and-log step
    const wrong = (s.den!.right + 1) % tracking.spots
    expect(act(rec, { type: 'search', spawnId: s.id, spot: wrong }, world).notices[0]).toMatch(/Nothing there/)
    expect(s.den!.bolts).toBe(0)
  })
})
