// Fixes from the 15 Dec audit: a hold belongs to whoever made it, and made-up scene stamps cannot grow a record without end.
import { describe, expect, it } from '@jest/globals'
import pathsJson from '../shared/data/paths.json'
import creaturesJson from '../shared/data/creatures.json'
import { CreatureDef, PathDef, Rarity, Spawn } from '../shared/types'
import { poseAt, spawnMotion } from '../shared/motion'
import { applyIntent, createWorld, holdSpawn, newRecord } from '../src/server/state/rules'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const paths = pathsJson as unknown as PathDef[]
const NOW = Date.UTC(2026, 11, 15, 12)

describe('holds', () => {
  it('only the holder can let a hold go early', () => {
    const p = paths[0]
    const s: Spawn = { id: 'h1', creature: creatures[0].id, rarity: 'normal' as Rarity, weightKg: 100, position: { x: p.points[0][0], y: 0, z: p.points[0][1] }, pathId: p.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null }
    const world = createWorld()
    world.spawns.set(s.id, s)
    const pose = poseAt(spawnMotion(s, creatures, paths)!, NOW + 1000)
    const here = { x: pose.x, z: pose.z }
    expect(holdSpawn(world, s.id, true, here, NOW + 1000, '0xaaa')).toBe(true)
    expect(holdSpawn(world, s.id, false, here, NOW + 2000, '0xbbb')).toBe(false) // someone else cannot cut it short
    expect(holdSpawn(world, s.id, false, here, NOW + 2000, '0xaaa')).toBe(true)
  })
})

describe('scene stamps', () => {
  it('accept plain ids, refuse odd ones, and stop at the cap', () => {
    const rec = newRecord('0xaaa', NOW)
    const world = createWorld()
    const send = (id: string) => applyIntent(rec, { type: 'seenScene', id }, world, NOW, null).ok
    expect(send('first_minute')).toBe(true)
    expect(send('call_2026-12-15')).toBe(true)
    expect(send('bad id with spaces')).toBe(false)
    expect(send('')).toBe(false)
    for (let i = 0; i < 400; i++) send(`made_up_${i}`)
    const scenes = Object.keys(rec.stamps ?? {}).filter((k) => k.startsWith('scene:'))
    expect(scenes.length).toBeLessThanOrEqual(200)
    expect(send('first_minute')).toBe(true) // one it already has is still fine
  })
})
