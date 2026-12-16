// V1 phase 4b: ingredients are judged by the creature's taste: favourite accepted, shared 'likes' tag = it sniffs (warmer, item kept,
// cooldown), no overlap = ignores (colder, item kept), a 'dislikes' tag = it recoils (item used up, the wrong-bait table). Reactions
// are written to the research page and teach clues.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import goalsJson from '../shared/data/goals.json'
import itemsJson from '../shared/data/items.json'
import pathsJson from '../shared/data/paths.json'
import { CreatureDef, GoalDef, ItemDef, PathDef, PlayerRecord, Rarity, Spawn } from '../shared/types'
import { cluesFor, ledgerFor, ledgerWord, reactionTo, tasteConfig } from '../shared/taste'
import { pageFill } from '../shared/research'
import { applyIntent, createWorld, newRecord, PlayerPos, World } from '../src/server/state/rules'

const goals = goalsJson as unknown as GoalDef[]
const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const items = itemsJson as unknown as ItemDef[]
const path = (pathsJson as unknown as PathDef[])[0]
const HERE: PlayerPos = { x: path.points[0][0], z: path.points[0][1] }
const NOW = Date.UTC(2026, 10, 24, 12)
const bigfoot = creatures.find((c) => c.id === 'bigfoot')!
const item = (id: string) => items.find((i) => i.id === id)!

function setup(tag: string, guided = false) {
  const world: World = createWorld()
  const rec: PlayerRecord = newRecord(`0x${tag}`, NOW)
  if (!guided) rec.goals = { done: goals.slice(0, goals.findIndex((g) => g.id === 'g06_three')).map((g) => g.id), progress: null }
  rec.creatures.bigfoot = { ...rec.creatures.bigfoot, unlocked: true, state: 'identified' }
  rec.identifiedSamples = [...bigfoot.sampleIds]
  rec.guineas = 50
  const s = { id: `t${tag}`, creature: 'bigfoot', rarity: 'normal' as Rarity, weightKg: 100, position: { x: HERE!.x, y: 0, z: HERE!.z }, pathId: path.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null } as Spawn
  world.spawns.set(s.id, s)
  world.sightedBy.set(s.id, new Set())
  return { world, rec, s }
}
const offer = (rec: PlayerRecord, world: World, spawnId: string, baitId: string, at = NOW) => applyIntent(rec, { type: 'offerBait', spawnId, baitId, quality: '' }, world, at, HERE)

describe('reaction table', () => {
  it('judges every ingredient by tags: own favourite, warm, cold, wrong', () => {
    expect(reactionTo('bigfoot', item('bait_bigfoot'))).toBe('favourite')
    expect(reactionTo('bigfoot', item('forage_clover'))).toBe('warm') // sweet, green
    expect(reactionTo('bigfoot', item('forage_marsh_flower'))).toBe('cold') // damp, flower
    expect(reactionTo('bigfoot', item('forage_toadstool'))).toBe('wrong') // fungal
    expect(reactionTo('bigfoot', item('bait_mothman'))).toBe('wrong') // another's fungus: the old wrong bait
    expect(reactionTo('mothman', item('forage_marsh_flower'))).toBe('warm')
    expect(reactionTo('mothman', item('forage_clover'))).toBe('wrong') // sweet sickens it
  })
})

describe('offering ingredients', () => {
  it('warm: close but not right, it eats the item, the page remembers, and a second try waits for the cooldown', () => {
    const { world, rec, s } = setup('a')
    rec.inventory.bait.forage_clover = 2
    const r = offer(rec, world, s.id, 'forage_clover')
    expect(r.ok).toBe(true)
    expect(s.reaction?.kind).toBe('warm') // shown by the creature, not a banner
    expect(rec.inventory.bait.forage_clover).toBe(1)
    expect(s.takenBy).toBeNull()
    expect(rec.research?.bigfoot?.bait?.forage_clover).toBe('warm')
    expect(offer(rec, world, s.id, 'forage_clover', NOW + 1000).ok).toBe(false) // still considering
    expect(offer(rec, world, s.id, 'forage_clover', NOW + tasteConfig.cooldownSeconds * 1000 + 1).ok).toBe(true)
  })

  it('cold: it ignores, and eats it anyway', () => {
    const { world, rec, s } = setup('b')
    rec.inventory.bait.forage_marsh_flower = 1
    const chance = tasteConfig.coldSwatChance
    tasteConfig.coldSwatChance = 0 // the swat chance has its own test (health.spec)
    offer(rec, world, s.id, 'forage_marsh_flower')
    tasteConfig.coldSwatChance = chance
    expect(s.reaction?.kind).toBe('cold')
    expect(rec.inventory.bait.forage_marsh_flower ?? 0).toBe(0)
    expect(rec.research?.bigfoot?.bait?.forage_marsh_flower).toBe('cold')
  })

  it('wrong: it recoils, the item is used up, and it is written down', () => {
    const { world, rec, s } = setup('c')
    rec.inventory.bait.forage_toadstool = 1
    expect(offer(rec, world, s.id, 'forage_toadstool').ok).toBe(true)
    expect(rec.inventory.bait.forage_toadstool ?? 0).toBe(0)
    expect(rec.research?.bigfoot?.bait?.forage_toadstool).toBe('wrong')
  })

  it('the favourite befriends it and fills the bait slot', () => {
    const { world, rec, s } = setup('d')
    rec.inventory.bait.bait_bigfoot = 1
    const before = pageFill(rec, 'bigfoot').filled
    expect(offer(rec, world, s.id, 'bait_bigfoot').ok).toBe(true)
    expect(s.takenBy).toBe(rec.address)
    expect(rec.inventory.bait.bait_bigfoot ?? 0).toBe(0) // the favourite is used up when it accepts
    expect(rec.research?.bigfoot?.favourite).toBe('bait_bigfoot')
    expect(pageFill(rec, 'bigfoot').filled).toBeGreaterThan(before)
  })

  it('during guided onboarding a wrong ingredient is judged by taste: warm is kept, free', () => {
    const { world, rec, s } = setup('e', true)
    rec.inventory.bait.forage_clover = 1
    const r = offer(rec, world, s.id, 'forage_clover')
    expect(r.ok).toBe(true)
    expect(s.reaction?.kind).toBe('warm') // shown by the creature, not a banner
    expect(rec.inventory.bait.forage_clover).toBe(1)
  })
})

describe('what reactions teach', () => {
  it('a warm clover teaches what Bigfoot likes; a recoil teaches what it dislikes; the ledger lists both', () => {
    const { world, rec, s } = setup('f')
    rec.inventory.bait.forage_clover = 1
    rec.inventory.bait.forage_toadstool = 1
    offer(rec, world, s.id, 'forage_clover')
    offer(rec, world, s.id, 'forage_toadstool') // same moment: the creature has not wandered out of reach (the cooldown is for sniffs only)
    const notes = cluesFor(rec, 'bigfoot')
    expect(notes).toContain(tasteConfig.tagClues.likes.sweet)
    expect(notes).toContain(tasteConfig.tagClues.dislikes.fungal)
    expect(ledgerFor(rec, 'bigfoot').map((l) => l.word).sort()).toEqual(['recoiled', 'warmer'])
  })

  it("the Dean's notes appear as the page fills", () => {
    const rec = newRecord('0xg', NOW)
    expect(cluesFor(rec, 'bigfoot').length).toBe(0)
    rec.identifiedSamples = [...bigfoot.sampleIds]
    expect(cluesFor(rec, 'bigfoot').length).toBeGreaterThan(0)
  })
})

describe('the bait ledger', () => {
  it('lists carried ingredients as "not tried" and gives nothing away', () => {
    const { rec } = setup('ledger1')
    rec.inventory.bait = { bait_bigfoot: 1, forage_toadstool: 1 }
    const rows = ledgerFor(rec, 'bigfoot')
    expect(rows.map((r) => r.word)).toEqual(['not tried', 'not tried'])
    expect(ledgerWord(rec, 'bigfoot', 'forage_clover')).toBe('not tried')
  })
  it('shows what a reaction taught, and the favourite once known', () => {
    const { rec } = setup('ledger2')
    rec.research = { bigfoot: { sketches: 0, bait: { forage_clover: 'warm', forage_toadstool: 'wrong' }, favourite: 'bait_bigfoot' } }
    expect(ledgerWord(rec, 'bigfoot', 'forage_clover')).toBe('warmer')
    expect(ledgerWord(rec, 'bigfoot', 'forage_toadstool')).toBe('recoiled')
    expect(ledgerWord(rec, 'bigfoot', 'bait_bigfoot')).toBe('its favourite')
  })
})
