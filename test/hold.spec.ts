// A creature stands still while a scholar interacts with it (KJ, 25 Nov: it walked off mid-offer and the server refused for distance).
import { describe, expect, it } from '@jest/globals'
import pathsJson from '../shared/data/paths.json'
import creaturesJson from '../shared/data/creatures.json'
import { CreatureDef, PathDef, Rarity, Spawn } from '../shared/types'
import { heldMs, isHeld, poseAt, spawnMotion } from '../shared/motion'
import { createWorld, holdSpawn } from '../src/server/state/rules'

const creatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => !c.rumoured)
const paths = pathsJson as unknown as PathDef[]
const NOW = Date.UTC(2026, 10, 25, 12)

function spawn(): Spawn {
  const p = paths[0]
  return { id: 'h1', creature: creatures[0].id, rarity: 'normal' as Rarity, weightKg: 100, position: { x: p.points[0][0], y: 0, z: p.points[0][1] }, pathId: p.id, spawnedAt: NOW, expiresAt: NOW + 600_000, takenBy: null, tamedAt: null }
}
const at = (s: Spawn, t: number) => {
  const pose = poseAt(spawnMotion(s, creatures, paths)!, t)
  return [Math.round(pose.x * 100) / 100, Math.round(pose.z * 100) / 100]
}

describe('holding a creature still', () => {
  it('counts only the time inside the interval', () => {
    expect(heldMs([[100, 200]], 50)).toBe(0)
    expect(heldMs([[100, 200]], 150)).toBe(50)
    expect(heldMs([[100, 200]], 999)).toBe(100)
    expect(isHeld([[100, 200]], 150)).toBe(true)
    expect(isHeld([[100, 200]], 200)).toBe(false)
  })

  it('does not move during a hold, and carries on from the same spot afterwards', () => {
    const s = spawn()
    const before = at(s, NOW + 20_000)
    s.holds = [[NOW + 20_000, NOW + 32_000]]
    expect(at(s, NOW + 20_000)).toEqual(before)
    expect(at(s, NOW + 26_000)).toEqual(before)
    expect(at(s, NOW + 32_000)).toEqual(before)
    // 5 s after letting go it is where it would have been 5 s after it stopped, not 17 s on
    const noHold = spawn()
    expect(at(s, NOW + 37_000)).toEqual(at(noHold, NOW + 25_000))
  })

  it('does not hurt leaving: it still departs on schedule', () => {
    const s = spawn()
    s.holds = [[NOW + 10_000, NOW + 22_000]]
    const m = spawnMotion(s, creatures, paths)!
    expect(poseAt(m, s.expiresAt - 1).leaving).toBe(false)
    expect(poseAt(m, s.expiresAt + 1).leaving).toBe(true)
  })

  it('the server holds it, extends while asked, lets go on request, and caps the total', () => {
    const world = createWorld()
    const s = spawn()
    world.spawns.set(s.id, s)
    const here = (() => { const m = spawnMotion(s, creatures, paths)!; const p = poseAt(m, NOW + 1000); return { x: p.x, z: p.z } })()
    expect(holdSpawn(world, s.id, true, here, NOW + 1000)).toBe(true)
    expect(s.holds).toHaveLength(1)
    expect(holdSpawn(world, s.id, true, here, NOW + 9000)).toBe(true) // still the same hold, extended
    expect(s.holds).toHaveLength(1)
    expect(s.holds![0][1]).toBe(NOW + 21_000)
    expect(holdSpawn(world, s.id, false, here, NOW + 10_000)).toBe(true)
    expect(s.holds![0][1]).toBe(NOW + 10_000)
    for (let i = 0; i < 20; i++) holdSpawn(world, s.id, true, here, NOW + 30_000 + i * 20_000)
    const used = s.holds!.reduce((n, [a, b]) => n + (b - a), 0)
    expect(used).toBeLessThan(110_000) // capped near HOLD_TOTAL_MS
  })

  it('a hold pushes the expiry back by the time it adds, and a release gives the unused part back (it cannot walk off mid-offer)', () => {
    const world = createWorld()
    const s = spawn()
    world.spawns.set(s.id, s)
    const was = s.expiresAt
    const here = (() => { const m = spawnMotion(s, creatures, paths)!; const p = poseAt(m, NOW + 1000); return { x: p.x, z: p.z } })()
    holdSpawn(world, s.id, true, here, NOW + 1000)
    expect(s.expiresAt).toBe(was + 12_000)
    holdSpawn(world, s.id, true, here, NOW + 9000) // asked again: only the 8 s it adds
    expect(s.expiresAt).toBe(was + 20_000)
    holdSpawn(world, s.id, false, here, NOW + 10_000) // let go 11 s early
    expect(s.expiresAt).toBe(was + 9000)
  })

  it('refuses a faraway scholar and a creature already taken', () => {
    const world = createWorld()
    const s = spawn()
    world.spawns.set(s.id, s)
    expect(holdSpawn(world, s.id, true, { x: 5000, z: 5000 }, NOW + 1000)).toBe(false)
    s.takenBy = '0xa'
    expect(holdSpawn(world, s.id, true, null, NOW + 1000)).toBe(false)
  })
})
