// Tracks stay off the Academy (KJ playtest 17 Nov: footprints ran through its walls).
import { describe, expect, it } from '@jest/globals'
import pathsJson from '../shared/data/paths.json'
import { site, worldRect } from '../shared/layout'
import { clearOfBuilding, denCentre, denCentres, denSigns, makeDen, ranOut, tracking } from '../shared/tracking'
import { poseAt, secondsToWaypoint } from '../shared/motion'
import { createSpawn } from '../src/server/spawns/spawns'
import { Spawn } from '../shared/types'
import { PathDef } from '../shared/types'

const paths = pathsJson as unknown as PathDef[]
const lawn = { x: (site.grounds[0] + site.grounds[2]) / 2, z: (site.grounds[1] + site.grounds[3]) / 2 }
const b = site.building!

describe('tracks and dens clear the Academy', () => {
  it('every den, hiding spot and footprint is outside the building walls, for every waypoint', () => {
    for (const path of paths) {
      for (let w = 0; w < path.points.length - 1; w++) {
        for (let seed = 0; seed < 25; seed++) {
          let n = seed + 1
          const rand = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646
          const den = makeDen(path, w, null, rand, lawn, worldRect)
          for (const s of [...den.spots, ...denSigns(den)]) {
            const inside = s.x > b[0] && s.x < b[2] && s.z > b[1] && s.z < b[3]
            expect(inside).toBe(false)
          }
          expect(clearOfBuilding(den.from, denCentre(den))).toBe(true)
        }
      }
    }
  })
})

describe('hiding places never crowd each other', () => {
  const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
  it('creatures arriving one after another, on every path, keep their dens apart', () => {
    for (let seed = 0; seed < 200; seed++) {
      let n = seed + 1
      const rand = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646
      const out: Spawn[] = []
      const busy = new Set<string>()
      for (let i = 0; i < paths.length; i++) {
        const s = createSpawn(`s${i}`, 0, [], rand, busy, undefined, undefined, [], denCentres(out))!
        busy.add(s.pathId)
        out.push(s)
      }
      const c = denCentres(out)
      c.forEach((a, i) => c.slice(i + 1).forEach((b) => expect(gap(a, b)).toBeGreaterThanOrEqual(tracking.denApartM - 2)))
    }
  })
  it('the spots within one den stand clear of each other', () => {
    for (const path of paths) {
      for (let w = 0; w < path.points.length - 1; w++) {
        const den = makeDen(path, w, null, () => 0.37, lawn, worldRect)
        den.spots.forEach((a, i) => den.spots.slice(i + 1).forEach((b) => expect(gap(a, b)).toBeGreaterThan(5)))
      }
    }
  })
})

describe('a found creature sets off from where it hid', () => {
  it('at the moment it is found, the server places it at that waypoint, not at the start of its path', () => {
    for (const path of paths) {
      for (let w = 0; w < path.points.length - 1; w++) {
        const m = { path, walkSpeed: 1.4, pauseSeconds: 3, spawnedAt: 1000, expiresAt: 200_000, startS: secondsToWaypoint(path, 1.4, 3, w) }
        const at = poseAt(m, 1000)
        expect(Math.hypot(at.x - path.points[w][0], at.z - path.points[w][1])).toBeLessThan(0.01)
      }
    }
  })
})

describe('a trail whose time is up', () => {
  const sp = (extra: Partial<Spawn>) => ({ id: 's1', ...extra }) as Spawn
  const den = makeDen(paths[0], 0, null, () => 0.4, lawn, worldRect)
  it('counts as gone, so its prints are never left without hiding spots', () => {
    expect(ranOut(sp({ den, hiddenUntil: 1000 }), 999)).toBe(false)
    expect(ranOut(sp({ den, hiddenUntil: 1000 }), 1000)).toBe(true)
    expect(ranOut(sp({ den }), 1000)).toBe(false)
    expect(ranOut(sp({ hiddenUntil: 1000 }), 2000)).toBe(false)
  })
})
