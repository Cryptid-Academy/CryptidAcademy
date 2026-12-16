// The furniture boxes (layout.json solids) and seats never cover a spot the game puts the player or a keeper (KJ, 14 Dec).
import { describe, expect, it } from '@jest/globals'
import keepersJson from '../shared/data/keepers.json'
import sitJson from '../shared/data/sit.json'
import teaJson from '../shared/data/tea.json'
import { site } from '../shared/layout'
import { groundY, pushOut } from '../shared/ground'
import { scholarAt, scholars } from '../shared/scholars'
import { canSit } from '../shared/reach'
import { drop } from '../shared/drop'

const BODY_M = 0.3
const solids = site.solids ?? []
const blocked = (x: number, z: number) => solids.filter(([x0, z0, x1, z1]) => x > x0 - BODY_M && x < x1 + BODY_M && z > z0 - BODY_M && z < z1 + BODY_M)
const keeper = (desk: 'counter' | 'library' | 'upgrades') => {
  const def = (keepersJson as unknown as { keepers: { desk: string; offset: { x: number; z: number } }[] }).keepers.find((k) => k.desk === desk)
  return def ? { x: site[desk].x + def.offset.x, z: site[desk].z + def.offset.z } : null
}

describe('furniture', () => {
  it('every seat stands you somewhere clear', () => {
    expect(site.seats?.length).toBeGreaterThan(0)
    for (const seat of site.seats ?? []) {
      const out = sitJson.kinds[seat.kind].outM
      if (out === 0) continue // sat on the spot, on a floor cushion
      const a = (seat.yawDeg * Math.PI) / 180
      expect([seat.x, seat.z, blocked(seat.x + Math.sin(a) * out, seat.z + Math.cos(a) * out)]).toEqual([seat.x, seat.z, []])
    }
  })
  it('keepers and the tea spot are clear of it', () => {
    for (const desk of ['counter', 'library'] as const) {
      const at = keeper(desk)
      expect(at && [desk, blocked(at.x, at.z)]).toEqual([desk, []])
    }
    const lady = keeper('counter')
    expect(lady && blocked(lady.x, lady.z - teaJson.apartM)).toEqual([])
  })
})

describe('the ground and walkers', () => {
  it('no scholar route ever stands in furniture once pushed out', () => {
    for (const d of scholars) {
      for (let t = 0; t < 600; t += 1) {
        const at = scholarAt(d, t)
        const clear = pushOut(at.x, at.z)
        expect([d.id, t, blocked(clear.x, clear.z).length]).toEqual([d.id, t, 0])
      }
    }
  })
  it('the courtyard and lawn sit above the floor, indoors does not', () => {
    expect(groundY(96, 90)).toBeCloseTo(0.1)
    expect(groundY(20, 20)).toBeCloseTo(0.06)
    expect(groundY(96, 115)).toBe(0)
  })
})

// KJ, 14 Dec: "I can click through walls to sit on things".
describe('sitting', () => {
  const walls = site.nav?.walls ?? []
  const front = (s: { x: number; z: number; yawDeg: number }, m: number) => ({ x: s.x + Math.sin((s.yawDeg * Math.PI) / 180) * m, z: s.z + Math.cos((s.yawDeg * Math.PI) / 180) * m })
  it('every seat can be tapped from where it stands you, and from a few steps in front', () => {
    for (const seat of site.seats ?? []) {
      const out = sitJson.kinds[seat.kind].outM
      expect([seat, canSit(front(seat, out), seat, walls)]).toEqual([seat, true])
      expect([seat, canSit(front(seat, 2), seat, walls)]).toEqual([seat, true])
    }
  })
  it('a backed seat cannot be tapped from behind (through the wall), nor any seat from far off', () => {
    for (const seat of site.seats ?? []) {
      if (seat.kind !== 'floor') expect(canSit(front(seat, -1.5), seat, walls)).toBe(false)
      expect(canSit(front(seat, 6), seat, walls)).toBe(false)
    }
  })
})

describe('the presents under the tree', () => {
  it('one for every piece of the set, each solid', () => {
    expect((site.presents ?? []).map((p) => p.piece)).toEqual(drop.pieces.map((p) => p.id))
    for (const p of site.presents ?? []) expect(blocked(p.x, p.z).length).toBeGreaterThan(0)
  })
})
