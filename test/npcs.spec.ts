// An NPC wearing an ID the catalogue does not have simply goes without it: Wren and Mira were bald (KJ, 27 Nov).
import { describe, expect, it } from '@jest/globals'
import keepers from '../shared/data/keepers.json'
import scholars from '../shared/data/scholars.json'
import prefect from '../shared/data/prefect.json'
import { drop } from '../shared/drop'

// Checked against urn:decentraland:off-chain:base-avatars on 27 Nov 2026. Add an ID here only after finding it in that list.
const HAIR = ['casual_hair_01', 'short_hair', 'shoulder_hair', 'pony_tail', 'standard_hair']
const OTHER = ['blue_tshirt', 'brown_pants', 'bun_shoes', 'f_sweater', 'green_hoodie', 'oxford_pants', 'sneakers', 'sport_black_shoes', 'trash_jean']

// The Mothman set (shared/data/drop.json), checked on the marketplace on 10 Dec 2026: published, for both body shapes.
const SET = drop.pieces.map((p) => p.urn)

type Npc = { wearables: string[] }
const npcs = (o: unknown): Npc[] => (Array.isArray(o) ? o.flatMap(npcs) : o && typeof o === 'object' ? ('wearables' in o ? [o as Npc] : Object.values(o).flatMap(npcs)) : [])

describe('the Academy people', () => {
  const all = npcs([keepers, scholars, prefect])
  it('finds them all', () => expect(all.length).toBeGreaterThanOrEqual(8))
  it('wear only items that exist, and every one has hair', () => {
    for (const n of all) {
      for (const w of n.wearables) expect([...HAIR, ...OTHER, ...SET]).toContain(w)
      expect(n.wearables.some((w) => HAIR.includes(w))).toBe(true)
    }
  })
})
