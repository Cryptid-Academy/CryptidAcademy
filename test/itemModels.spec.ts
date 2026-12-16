// KJ's bait and sample models (2 Dec): every one is a real file, sized sensibly, and a tier wears its plain item's model in its own baked finish.
import { describe, expect, it } from '@jest/globals'
import { existsSync } from 'fs'
import { join } from 'path'
import itemsJson from '../shared/data/items.json'
import { itemModel, itemModelIds, plainItemId, tieredModelIds } from '../shared/itemModels'
import { ItemDef } from '../shared/types'

const items = itemsJson as unknown as ItemDef[]

describe('item models', () => {
  it('every model is a file in the scene and names a real item', () => {
    for (const id of itemModelIds()) {
      expect(items.some((i) => i.id === id)).toBe(true)
      expect(existsSync(join(__dirname, '..', itemModel(id)!.src))).toBe(true)
      if (!tieredModelIds().includes(id)) continue
      for (const tier of ['_gilded', '_iridescent']) expect(existsSync(join(__dirname, '..', itemModel(id + tier)!.src))).toBe(true)
      // the iridescent copy's atlas, which the game tints with a moving hue (src/client/itemModel.ts)
      for (const end of ['.jpg', '_normal.jpg']) expect(existsSync(join(__dirname, '..', itemModel(`${id}_iridescent`)!.src.replace(/\.glb$/, end)))).toBe(true)
    }
  })
  it('stands at a sensible size', () => {
    for (const id of itemModelIds()) {
      const m = itemModel(id)!
      expect(m.heightM).toBeGreaterThan(0.1) // the flat samples (hair, feather, footprint) are low trays
      expect(m.heightM).toBeLessThan(1)
      expect(m.scale * m.nativeM).toBeCloseTo(m.heightM)
    }
  })
  it('a gilded or iridescent item wears its plain item\'s model in its tier\'s finish', () => {
    expect(plainItemId('bait_bigfoot_gilded')).toBe('bait_bigfoot')
    expect(itemModel('bait_mothman_iridescent')?.src).toBe('assets/scene/Models/Bait/light/NightMushroom_iridescent.glb')
    expect(itemModel('sample_bigfoot_hair_gilded')?.src).toBe('assets/scene/Models/Bait/light/CoarseHair_gilded.glb')
    expect(itemModel('sample_bigfoot_hair_gilded')?.heightM).toBe(itemModel('sample_bigfoot_hair')?.heightM)
    expect(itemModel('bait_nothing')).toBeNull()
  })
  it('covers every bait; the grey mushroom has no gilded or iridescent copy, as no such item exists', () => {
    expect(items.filter((i) => i.kind === 'bait' && !itemModel(i.id)).map((i) => i.id)).toEqual([])
    for (const id of itemModelIds().filter((id) => !tieredModelIds().includes(id))) expect(items.some((i) => i.id === `${id}_gilded` || i.id === `${id}_iridescent`)).toBe(false)
  })
})
