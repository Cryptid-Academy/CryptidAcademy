// The wilds (KJ idea, 16 Nov): the forest ring around the lawn as four seeded areas (shared/data/wilds.json). Pure and
// shared: the server (phase 3: wild creatures walk these paths and hide in these dens) and every client (draws them)
// grow the same layout from the same seed, so nothing is synced.
// Determinism: only + - * / comparisons, Math.floor and the seeded generator are used (no Math.hypot, sqrt or trig,
// which may differ in the last bit between JS engines), so the server and every explorer get identical layouts.
import wildsJson from './data/wilds.json'
import { rankIndex } from './ranks'
import ranksJson from './data/ranks.json'
import { PlayerRecord, RankConfig, WildDef, WildKindDef, WildLayout, WildProp, WildsConfig } from './types'

export const wildsConfig = wildsJson as unknown as WildsConfig

type Rand = () => number
type P = [number, number]

// Park-Miller, the generator the greybox forest uses.
function seeded(seed: number): Rand {
  let s = Math.floor(Math.abs(seed)) % 2147483647 || 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const between = ([lo, hi]: [number, number], t: number) => lo + (hi - lo) * t
const dist2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) * (ax - bx) + (az - bz) * (az - bz)

// Squared distance from a point to the segment a-b.
function segDist2(x: number, z: number, a: P, b: P) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const len2 = dx * dx + dz * dz
  const t = len2 === 0 ? 0 : clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1)
  return dist2(x, z, a[0] + dx * t, a[1] + dz * t)
}

// Paths start at the gate (pulled edgeM inside the wild) and wander toward an end of the wild's long axis: even paths to
// the far end, odd ones to the near end if it is at least minLengthM away (else the far end too, in their own lane).
function makePaths(w: WildDef, rand: Rand): P[][] {
  const { waypoints, edgeM, minLengthM } = wildsConfig.path
  const [x0, z0, x1, z1] = w.rect
  const alongX = x1 - x0 >= z1 - z0
  const lo: P = [x0 + edgeM, z0 + edgeM]
  const hi: P = [x1 - edgeM, z1 - edgeM]
  const a = alongX ? 0 : 1 // the long axis
  const c = 1 - a // the cross axis
  const start: P = [clamp(w.gate[0], lo[0], hi[0]), clamp(w.gate[1], lo[1], hi[1])]
  const ends = [lo[a], hi[a]].sort((p, q) => Math.abs(q - start[a]) - Math.abs(p - start[a])) // far end first
  const nearOk = Math.abs(ends[1] - start[a]) >= minLengthM
  const target = Array.from({ length: w.paths }, (_, i) => (i % 2 === 1 && nearOk ? ends[1] : ends[0]))
  // Paths heading for the same end each get their own lane across the wild, so they never run on top of each other.
  const lanes = target.map((e, i) => ({ lane: target.slice(0, i).filter((o) => o === e).length, of: target.filter((o) => o === e).length }))
  const span = hi[c] - lo[c]
  const paths: P[][] = []
  for (let i = 0; i < w.paths; i++) {
    const laneW = span / lanes[i].of
    const endCross = lo[c] + (lanes[i].lane + 0.2 + rand() * 0.6) * laneW
    const points: P[] = [start]
    for (let k = 1; k < waypoints; k++) {
      const t = k / (waypoints - 1)
      const p: P = [0, 0]
      p[a] = lerp(start[a], target[i], t)
      p[c] = clamp(lerp(start[c], endCross, t) + (rand() - 0.5) * laneW * 0.6, lo[c], hi[c])
      points.push(p)
    }
    paths.push(points)
  }
  return paths
}

// Dens: every waypoint past the first two, merged where two paths' clearings would overlap.
function makeDens(paths: P[][]): P[] {
  const clear2 = wildsConfig.den.clearM * wildsConfig.den.clearM
  const dens: P[] = []
  for (const path of paths) {
    for (const p of path.slice(2)) {
      if (!dens.some((d) => dist2(d[0], d[1], p[0], p[1]) < clear2)) dens.push(p)
    }
  }
  return dens
}

// One jittered grid per kind (landmarks first, so clutter can step around them). Every grid cell draws the same number
// of randoms whether or not its prop is kept, so rejecting one never reshuffles the rest.
function makeProps(w: WildDef, paths: P[][], dens: P[]): WildProp[] {
  const { edgeMarginM, path, den, kinds } = wildsConfig
  const [x0, z0, x1, z1] = w.rect
  const props: WildProp[] = []
  const solid: { x: number; z: number; r: number }[] = [] // placed landmarks
  const order = w.props.flatMap((p, i) => {
    const def: WildKindDef | undefined = kinds[p.kind]
    return def ? [{ id: p.kind, spacingM: p.spacingM, i, def }] : []
  })
  order.sort((p, q) => Number(!!q.def.landmark) - Number(!!p.def.landmark) || p.i - q.i)
  for (const entry of order) {
    const kind = entry.def
    const rand = seeded(w.seed * 31 + entry.i + 1)
    const s = entry.spacingM
    for (let gx = x0 + s / 2; gx < x1; gx += s) {
      for (let gz = z0 + s / 2; gz < z1; gz += s) {
        const x = gx + (rand() - 0.5) * s * 0.7
        const z = gz + (rand() - 0.5) * s * 0.7
        const wd = between(kind.w, rand())
        const h = between(kind.h, rand())
        const dRoll = rand()
        const d = kind.d ? between(kind.d, dRoll) : wd
        const yawDeg = Math.floor(rand() * 360)
        const r = (wd > d ? wd : d) / 2 + (kind.shape === 'box' ? (wd < d ? wd : d) / 2 : 0) // boxes: a safe bound for any turn
        const m = edgeMarginM + r
        if (x < x0 + m || x > x1 - m || z < z0 + m || z > z1 - m) continue
        const pathClear = path.widthM / 2 + r
        if (paths.some((pts) => pts.some((a, k) => k > 0 && segDist2(x, z, pts[k - 1], a) < pathClear * pathClear))) continue
        const denClear = den.clearM + r
        if (dens.some((dn) => dist2(x, z, dn[0], dn[1]) < denClear * denClear)) continue
        if (solid.some((o) => dist2(x, z, o.x, o.z) < (o.r + r) * (o.r + r))) continue
        if (kind.landmark) solid.push({ x, z, r })
        props.push({ kind: entry.id, x, z, yawDeg, w: wd, h, d })
      }
    }
  }
  return props
}

export function buildWild(w: WildDef): WildLayout {
  const paths = makePaths(w, seeded(w.seed))
  const dens = makeDens(paths)
  return { id: w.id, paths, dens, props: makeProps(w, paths, dens) }
}

let built: WildLayout[] | null = null
// Every wild's layout, grown once.
export function wildLayouts(): WildLayout[] {
  if (!built) built = wildsConfig.wilds.map(buildWild)
  return built
}

// ---------- Gates (phase 2): a wild opens when the player's scholar rank reaches its opensAt ----------
const titles = (ranksJson as unknown as RankConfig).ranks.map((r) => r.title)
export const rankNeeded = (w: WildDef) => titles.indexOf(w.opensAt) // -1 for an unknown title: open to all
export const wildOpen = (rec: PlayerRecord | null, w: WildDef) => rankIndex(rec) >= rankNeeded(w)
const inRect = ([x0, z0, x1, z1]: WildDef['rect'], x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1
export const wildAt = (x: number, z: number) => wildsConfig.wilds.find((w) => inRect(w.rect, x, z)) ?? null
// The wild at this point if the player has not opened it yet, else null.
export function lockedWildAt(rec: PlayerRecord | null, x: number, z: number): WildDef | null {
  const w = wildAt(x, z)
  return w && !wildOpen(rec, w) ? w : null
}
// Gate haze (KJ, 17 Nov: the scene's own fog is the barrier, not cards): 0..1, how close (x, z) is to a wild this player has
// not opened, outside it. 1 at its edge, 0 at gates.haze.rangeM. weather.ts thickens the scene fog by it.
export function gateHaze(rec: PlayerRecord | null, x: number, z: number): number {
  const { rangeM } = wildsConfig.gates.haze
  let best = 0
  for (const w of wildsConfig.wilds) {
    if (wildOpen(rec, w)) continue
    const dx = Math.max(w.rect[0] - x, 0, x - w.rect[2])
    const dz = Math.max(w.rect[1] - z, 0, z - w.rect[3])
    best = Math.max(best, 1 - Math.hypot(dx, dz) / rangeM)
  }
  return Math.max(0, Math.min(1, best))
}
// The wilds a change of record opened (a rank-up), for the notice.
export const wildsOpenedBy = (before: PlayerRecord | null, next: PlayerRecord) => wildsConfig.wilds.filter((w) => !wildOpen(before, w) && wildOpen(next, w))
export const gateText = (template: string, w: WildDef) => template.replace('{name}', w.name).replace('{rank}', w.opensAt)
