// KJ's creature models (creatures.json model.glb): the file exists, every mapped clip is in it, and nativeHeightM is the model's real height,
// so the fit to the greybox height cannot silently drift when a model is re-exported.
import { describe, expect, it } from '@jest/globals'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import creaturesJson from '../shared/data/creatures.json'
import sanctuaryJson from '../shared/data/sanctuary.json'
import { CreatureDef, MutationDef } from '../shared/types'

const withModel = (creaturesJson as unknown as CreatureDef[]).filter((c) => c.model.glb)

function gltfJson(file: string) {
  const b = readFileSync(join(__dirname, '..', file))
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as { animations: { name: string }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { max: number[] }[] }
}

describe('creature models', () => {
  it('has at least the two delivered models', () => expect(withModel.map((c) => c.id)).toEqual(expect.arrayContaining(['bigfoot', 'mothman'])))
  for (const c of withModel) {
    it(`${c.id}: clips exist and the height is real`, () => {
      const glb = c.model.glb!
      const j = gltfJson(glb.src)
      const clips = j.animations.map((a) => a.name)
      for (const clip of Object.values(glb.anim)) expect(clips).toContain(clip)
      const top = Math.max(...j.meshes.flatMap((m) => m.primitives.map((p) => j.accessors[p.attributes.POSITION].max[1])))
      expect(glb.nativeHeightM).toBeCloseTo(top, 2)
    })
    it(`${c.id}: every skinned mutation has its texture`, () => {
      const skinned = (sanctuaryJson as unknown as { mutations: MutationDef[] }).mutations.filter((m) => m.skin)
      expect(skinned.length).toBeGreaterThan(0)
      for (const m of skinned) expect(existsSync(join(__dirname, '..', c.model.glb!.toon!.replace('_toon.jpg', `_toon_${m.id}.jpg`)))).toBe(true)
    })
  }
})
