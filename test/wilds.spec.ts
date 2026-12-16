// The wilds (shared/wilds.ts): four seeded areas in the forest ring. The server and every client must grow the same
// layout, inside its own wild, off the lawn, with paths and dens clear of props, and within the phone budget.
import { describe, expect, it } from '@jest/globals'
import layoutJson from '../shared/data/layout.json'
import { worldRect } from '../shared/layout'
import ranksJson from '../shared/data/ranks.json'
import creaturesJson from '../shared/data/creatures.json'
import { rankTitle } from '../shared/ranks'
import { CreatureDef, LayoutDef, PlayerRecord } from '../shared/types'
import { buildWild, lockedWildAt, rankNeeded, wildLayouts, wildOpen, wildsConfig, wildsOpenedBy } from '../shared/wilds'
import { applyIntent, createWorld, newRecord } from '../src/server/state/rules'

const lawn = (layoutJson as unknown as LayoutDef).grounds
const ranks = (ranksJson as { ranks: { title: string; from: number }[] }).ranks
const titles = ranks.map((r) => r.title)
const { wilds, kinds, path, den } = wildsConfig
const inRect = ([x0, z0, x1, z1]: number[], x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1
const segDist = (x: number, z: number, a: number[], b: number[]) => {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t))
}

describe('wilds', () => {
  it('grows the same layout from the same seed', () => {
    for (const w of wilds) expect(buildWild(w)).toEqual(buildWild(w))
  })

  it('opens each wild at a real rank, and every prop kind exists', () => {
    for (const w of wilds) {
      expect(titles).toContain(w.opensAt)
      for (const p of w.props) expect(kinds[p.kind]).toBeDefined()
    }
  })

  it('keeps the wilds apart, off the lawn and inside the World', () => {
    for (const w of wilds) {
      const [x0, z0, x1, z1] = w.rect
      expect(x0).toBeGreaterThanOrEqual(worldRect[0])
      expect(z0).toBeGreaterThanOrEqual(worldRect[1])
      expect(x1).toBeLessThanOrEqual(worldRect[2])
      expect(z1).toBeLessThanOrEqual(worldRect[3])
      const overlapsLawn = x0 < lawn[2] && x1 > lawn[0] && z0 < lawn[3] && z1 > lawn[1]
      expect(overlapsLawn).toBe(false)
      for (const o of wilds) {
        if (o === w) continue
        const overlap = x0 < o.rect[2] && x1 > o.rect[0] && z0 < o.rect[3] && z1 > o.rect[1]
        expect(overlap).toBe(false)
      }
    }
  })

  it('starts every path by the gate and keeps it inside its wild', () => {
    for (const w of wilds) {
      const lay = wildLayouts().find((l) => l.id === w.id)!
      expect(lay.paths).toHaveLength(w.paths)
      for (const pts of lay.paths) {
        expect(pts).toHaveLength(path.waypoints)
        expect(Math.hypot(pts[0][0] - w.gate[0], pts[0][1] - w.gate[1])).toBeLessThanOrEqual(path.edgeM + 1.5 + 0.01) // the gate is on the lawn's edge, 1.5 m outside the wild
        for (const [x, z] of pts) expect(inRect(w.rect, x, z)).toBe(true)
        const last = pts[pts.length - 1]
        expect(Math.hypot(last[0] - pts[0][0], last[1] - pts[0][1])).toBeGreaterThanOrEqual(path.minLengthM)
      }
      expect(lay.dens.length).toBeGreaterThanOrEqual(w.paths)
    }
  })

  it('keeps props inside their wild and clear of paths and dens', () => {
    for (const w of wilds) {
      const lay = wildLayouts().find((l) => l.id === w.id)!
      for (const p of lay.props) {
        expect(inRect(w.rect, p.x, p.z)).toBe(true)
        for (const pts of lay.paths) for (let k = 1; k < pts.length; k++) expect(segDist(p.x, p.z, pts[k - 1], pts[k])).toBeGreaterThanOrEqual(path.widthM / 2)
        for (const d of lay.dens) expect(Math.hypot(p.x - d[0], p.z - d[1])).toBeGreaterThanOrEqual(den.clearM)
      }
    }
  })

  it('gives every wild props and stays within the phone budget', () => {
    // Budget (16 Nov): the old forest ring was ~277 always-drawn trees; landmarks stay near that, clutter is culled.
    let landmarks = 0
    let total = 0
    for (const lay of wildLayouts()) {
      expect(lay.props.length).toBeGreaterThan(20)
      total += lay.props.length
      landmarks += lay.props.filter((p) => kinds[p.kind].landmark).length
    }
    expect(landmarks).toBeLessThanOrEqual(320)
    expect(total).toBeLessThanOrEqual(750)
  })

  describe('gates', () => {
    const NOW = Date.UTC(2026, 10, 16, 12)
    const ranked = (goalsDone: number): PlayerRecord => {
      const rec = newRecord('0xaaa', NOW)
      rec.goals = { done: Array.from({ length: goalsDone }, (_, i) => `test${i}`), progress: null } // 2 rank points each
      return rec
    }
    const woods = wilds.find((w) => w.id === 'deep_woods')!
    const goalsFor = (title: string) => Math.ceil(ranks.find((r) => r.title === title)!.from / 2) // 2 rank points a goal
    const opener = goalsFor(woods.opensAt)

    it('keeps every wild shut for a new player and opens each at its rank', () => {
      const fresh = ranked(0)
      for (const w of wilds) expect(wildOpen(fresh, w)).toBe(false)
      const apprentice = ranked(opener)
      expect(rankTitle(apprentice)).toBe(woods.opensAt)
      expect(wildOpen(apprentice, woods)).toBe(true)
      for (const w of wilds) if (rankNeeded(w) > rankNeeded(woods)) expect(wildOpen(apprentice, w)).toBe(false)
      expect(wildsOpenedBy(fresh, apprentice).map((w) => w.id)).toEqual([woods.id])
    })

    it('knows a locked wild from the lawn', () => {
      const [x, z] = [(woods.rect[0] + woods.rect[2]) / 2, (woods.rect[1] + woods.rect[3]) / 2]
      expect(lockedWildAt(ranked(0), x, z)?.id).toBe(woods.id)
      expect(lockedWildAt(ranked(opener), x, z)).toBeNull()
      expect(lockedWildAt(ranked(0), (lawn[0] + lawn[2]) / 2, (lawn[1] + lawn[3]) / 2)).toBeNull()
    })

    it('refuses a sample inside a wild the player has not opened, and allows it once open', () => {
      const sample = (creaturesJson as unknown as CreatureDef[]).find((c) => c.id === 'bigfoot')!.sampleIds[0]
      const pickupIn = (world: ReturnType<typeof createWorld>) =>
        world.pickups.set('p1', { id: 'p1', sampleId: sample, position: { x: woods.gate[0], y: 0, z: woods.rect[3] - 6 }, expiresAt: NOW + 60_000, collectedBy: new Set() })
      const shut = createWorld()
      pickupIn(shut)
      const refused = applyIntent(ranked(0), { type: 'collectSample', pickupId: 'p1', sampleId: sample }, shut, NOW, null)
      expect(refused.ok).toBe(false)
      expect(refused.notices[0]).toBe(`The ${woods.name} opens at ${woods.opensAt}.`)
      const open = createWorld()
      pickupIn(open)
      expect(applyIntent(ranked(opener), { type: 'collectSample', pickupId: 'p1', sampleId: sample }, open, NOW, null).ok).toBe(true)
    })
  })
})
