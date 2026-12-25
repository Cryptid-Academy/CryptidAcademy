// Where the goal arrows (and a trailing creature) may walk. layout.json nav.walls lists the solid parts of KJ's Academy model as
// rectangles, and a test holds the list to the model itself (KJ, 30 Nov, for the sixth time: the arrows still crossed its walls; the old
// map of rooms and doors was drawn by hand and left walls out). A route is the shortest walk round those walls and the Sanctuary pens.
// nav.rooms only says whether a point is indoors. Pure: tested.
import { site } from './layout'
import { penRects, Rect, within } from './pens'

type Pt = { x: number; z: number }
const OUTSIDE = 'outside'
const SEAM_M = 0.8 // a point this close to a room, inside the building, is in it

export function roomAt(p: Pt): string {
  for (const [id, [x0, z0, x1, z1]] of Object.entries(site.nav?.rooms ?? {})) if (p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1) return id
  // Inside the Academy but in a wall's thickness between two rooms (a creature trailing its friend through the corridor's
  // north gap stood there): the nearest room, not "outside", or it was sent back round to the south entrance (KJ, 17 Nov:
  // stuck at the library entrance).
  const b = site.building
  if (b && p.x >= b[0] && p.x <= b[2] && p.z >= b[1] && p.z <= b[3]) {
    let best = OUTSIDE
    let bestD = SEAM_M
    for (const [id, [x0, z0, x1, z1]] of Object.entries(site.nav?.rooms ?? {})) {
      const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(z0 - p.z, 0, p.z - z1))
      if (d <= bestD) {
        best = id
        bestD = d
      }
    }
    return best
  }
  return OUTSIDE
}

const WALL_CLEAR_M = 1 // how far a route stays from a wall
const PEN_CLEAR_M = 2 // and from a Sanctuary pen
const TIGHT_M = 0.25 // beside one already, or going to something against it: as near as this
const CORNER_M = 0.05 // a turning point sits this far outside the cleared corner

// The five wearable presents stand in the open ground (KJ, 15 Dec playtest: the arrows ran through them): each is a small block to walk round.
const PRESENT_HALF_M = 0.6
const presentRects: Rect[] = ((site as unknown as { presents?: { x: number; z: number }[] }).presents ?? []).map((p) => [p.x - PRESENT_HALF_M, p.z - PRESENT_HALF_M, p.x + PRESENT_HALF_M, p.z + PRESENT_HALF_M])
const allWalls: Rect[] = [...(site.nav?.walls ?? []), ...presentRects] // built once: a route asks for the walls thousands of times
const walls = (): Rect[] => allWalls
const grow = (r: Rect, m: number): Rect => [r[0] - m, r[1] - m, r[2] + m, r[3] + m]

// Everything else you can bump into (KJ, 16 Dec: the arrows ran through the feedback box and the courtyard podiums): layout.json's
// solids and benches, and the props that bring their own collider. Sizes are those colliders', as world-aligned boxes. They are
// given less room than a wall, or the gaps between them would close.
const PROP_CLEAR_M = 0.6
const box = (at: Pt | undefined, halfX: number, halfZ: number): Rect[] => (at ? [[at.x - halfX, at.z - halfZ, at.x + halfX, at.z + halfZ]] : [])
function benches(): Rect[] {
  const out: Rect[] = []
  for (const seat of site.seats ?? []) {
    if (seat.kind !== 'bench') continue
    const r = box(seat, 0.7, 0.6)[0]
    const last = out[out.length - 1]
    if (last && r[0] <= last[2] + 0.2 && r[1] === last[1]) last[2] = r[2] // a pair side by side is one obstacle
    else out.push(r)
  }
  return out
}
const inside = (a: Rect, b: Rect) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]
export const propRects: Rect[] = [
  ...(site.solids ?? []).map(([x0, z0, x1, z1]): Rect => [x0, z0, x1, z1]),
  ...benches(),
  ...site.podiums.flatMap(([x, z]) => box({ x, z }, 1.65, 1.65)), // plinth, stone step and plaque
  ...box(site.topScholar, 1.2, 1.2), // the leader's stand
  ...(site.presents ?? []).filter((p) => p.y !== undefined).flatMap((p) => box(p, 1.2, 1.2)), // the present on a plinth
  ...box(site.lectern, 1.2, 1.2), // the feedback postbox
  ...box(site.teaUrn, 1.1, 1.1),
  ...box(site.phone, 0.5, 0.5),
  ...box(site.firstsBook, 0.8, 0.8),
  ...box(site.deansShelf, 0.85, 0.7),
  ...box(site.upgrades, 0.8, 2.7),
  ...[site.noticeboard, site.commissionsBoard].flatMap((b) => box(b, 1.75, 1.75)) // 4.8 m boards turned 45 degrees
].filter((r) => !(site.nav?.walls ?? []).some((w) => inside(r, grow(w, 0.3)))) // what a wall already covers adds nothing

// Under the Academy's roof: only the north hall is. The courtyard between the wings is a room to walk through but open to the sky.
export const underRoof = (p: Pt) => roomAt(p) === 'north'

// Whether a straight walk from p to q passes through a rectangle's inside. Called thousands of times a route: nothing is allocated.
export function crosses(p: Pt, q: Pt, r: Rect): boolean {
  if ((p.x <= r[0] && q.x <= r[0]) || (p.x >= r[2] && q.x >= r[2]) || (p.z <= r[1] && q.z <= r[1]) || (p.z >= r[3] && q.z >= r[3])) return false
  const dx = q.x - p.x
  const dz = q.z - p.z
  // Past the box test above, the line passes through unless all four corners lie on one side of it.
  const a = dx * (r[1] - p.z) - dz * (r[0] - p.x)
  const b = dx * (r[1] - p.z) - dz * (r[2] - p.x)
  const c = dx * (r[3] - p.z) - dz * (r[0] - p.x)
  const d = dx * (r[3] - p.z) - dz * (r[2] - p.x)
  return !((a >= -1e-9 && b >= -1e-9 && c >= -1e-9 && d >= -1e-9) || (a <= 1e-9 && b <= 1e-9 && c <= 1e-9 && d <= 1e-9))
}

// What is in the way of this walk: each wall and pen with its room to spare, less of it when an end is already that close, and not at
// all when an end is in it (a scholar going into their own pen).
function inTheWay(ends: Pt[]): Rect[] {
  const out: Rect[] = []
  const add = (r: Rect, clear: number) => {
    const m = [clear, TIGHT_M, 0].find((k) => !ends.some((e) => within(e, grow(r, k))))
    if (m !== undefined) out.push(grow(r, m))
  }
  for (const r of walls()) add(r, WALL_CLEAR_M)
  for (const r of propRects) add(r, PROP_CLEAR_M)
  for (const r of penRects(0)) add(r, PEN_CLEAR_M)
  return out
}

// The turning points a route may use (just outside every cleared corner, not inside a wall or a pen) and which can see which. Worked out
// once, at the first route that has something to walk round.
let graph: { points: Pt[]; sees: number[][] } | null = null
function turningGraph() {
  if (graph) return graph
  const solid = [...walls(), ...propRects, ...penRects(0)]
  const around = (r: Rect, m: number) => {
    const [x0, z0, x1, z1] = grow(r, m + CORNER_M)
    return [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }]
  }
  const all: Pt[] = []
  for (const r of walls()) all.push(...around(r, WALL_CLEAR_M))
  for (const r of propRects) all.push(...around(r, PROP_CLEAR_M))
  for (const r of penRects(0)) all.push(...around(r, PEN_CLEAR_M))
  const points = all.filter((p) => !solid.some((r) => within(p, grow(r, TIGHT_M))))
  const blocks = inTheWay([])
  const sees: number[][] = points.map(() => [])
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (blocks.some((r) => crosses(points[i], points[j], r))) continue
      sees[i].push(j)
      sees[j].push(i)
    }
  }
  graph = { points, sees }
  return graph
}

// The route from me to the target, me first: straight when nothing is in the way, else the shortest walk by the corners (A*).
export function route(me: Pt, target: Pt): Pt[] {
  if (Math.hypot(target.x - me.x, target.z - me.z) < 0.01) return [me]
  const blocks = inTheWay([me, target])
  const clear = (a: Pt, b: Pt) => !blocks.some((r) => crosses(a, b, r))
  if (clear(me, target)) return [me, target]
  const { points, sees } = turningGraph()
  const n = points.length
  const START = n
  const END = n + 1
  const at = (i: number) => (i === START ? me : i === END ? target : points[i])
  const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z)
  const cost = new Array<number>(n + 2).fill(Infinity)
  const from = new Array<number>(n + 2).fill(-1)
  const done = new Array<boolean>(n + 2).fill(false)
  cost[START] = 0
  const reach = (i: number, j: number) => {
    const c = cost[i] + far(at(i), at(j))
    if (c >= cost[j]) return
    cost[j] = c
    from[j] = i
  }
  for (;;) {
    let next = -1
    let best = Infinity
    for (let i = 0; i < n + 2; i++) {
      if (done[i] || cost[i] === Infinity) continue
      const total = cost[i] + far(at(i), target)
      if (total < best) {
        next = i
        best = total
      }
    }
    if (next < 0) return [me, target] // no way round: point straight at it
    if (next === END) break
    done[next] = true
    if (next === START) {
      for (let j = 0; j < n; j++) if (clear(me, points[j])) reach(START, j)
    } else {
      for (const j of sees[next]) if (!done[j]) reach(next, j)
      if (clear(points[next], target)) reach(next, END)
    }
  }
  const out: Pt[] = []
  for (let i = END; i >= 0; i = from[i]) out.unshift(at(i))
  return out
}

// The next place to head for on the way to the target.
export const nextWaypoint = (me: Pt, target: Pt): Pt => route(me, target)[1] ?? target

// ---------- What the arrows may be drawn over ----------
// KJ, 30 Nov: the route was clear but what was drawn from it (the hunt area, the rounded corners, the sway) was never checked.
const SKIN_M = 0.2
const PEN_SKIN_M = 0.3
const SAMPLE_M = 0.3

// A place an arrow may lie: not in a wall, nor in a pen other than one the walk starts or ends in.
export function clearAt(p: Pt, ends: Pt[]): boolean {
  const open = (r: Rect, skin: number) => !within(p, grow(r, skin)) || ends.some((e) => within(e, grow(r, skin)))
  return walls().every((r) => open(r, SKIN_M)) && propRects.every((r) => open(r, SKIN_M)) && penRects(0).every((r) => open(r, PEN_SKIN_M))
}

// Whether a drawn line stays in the clear all the way.
export function pathClear(pts: Pt[], ends: Pt[]): boolean {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SAMPLE_M))
    for (let k = 0; k <= n; k++) if (!clearAt({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }, ends)) return false
  }
  return true
}

// The route as it is drawn: each corner a smooth arc (KJ, 24 Nov, twice: still right angles), a quadratic curve starting up to BEND_M back
// along the arriving leg. Where that arc would clip a wall or a pen it is drawn tighter, and failing that the corner stays square.
const BEND_M = 5
const BEND_STEPS = 12
export function drawnRoute(me: Pt, target: Pt): Pt[] {
  const path = route(me, target)
  if (path.length < 3) return path
  const ends = [me, target]
  const out: Pt[] = [path[0]]
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1]
    const b = path[i]
    const c = path[i + 1]
    const ab = Math.hypot(b.x - a.x, b.z - a.z)
    const bc = Math.hypot(c.x - b.x, c.z - b.z)
    const most = Math.min(BEND_M, ab / 2, bc / 2)
    let arc: Pt[] = [b]
    for (const r of [most, most / 2, most / 4]) {
      if (r < 0.2) break
      const p0 = { x: b.x + ((a.x - b.x) * r) / ab, z: b.z + ((a.z - b.z) * r) / ab }
      const p2 = { x: b.x + ((c.x - b.x) * r) / bc, z: b.z + ((c.z - b.z) * r) / bc }
      const tried = Array.from({ length: BEND_STEPS + 1 }, (_, k) => {
        const t = k / BEND_STEPS
        const u = 1 - t
        return { x: u * u * p0.x + 2 * u * t * b.x + t * t * p2.x, z: u * u * p0.z + 2 * u * t * b.z + t * t * p2.z }
      })
      if (pathClear(tried, ends)) {
        arc = tried
        break
      }
    }
    out.push(...arc)
  }
  out.push(path[path.length - 1])
  return out
}

// A hunt shows the area round its quarry, not the spot: a point a few metres off, in the same room or the same lawn, never across a wall
// or in a pen. angle: where it tries first (steady per goal). With nowhere clear, the quarry itself.
export function huntArea(target: Pt, offsetM: number, angle: number): Pt {
  const room = roomAt(target)
  for (const r of [offsetM, offsetM * 0.7, offsetM * 0.4]) {
    for (let k = 0; k < 8; k++) {
      const a = angle + (k * Math.PI) / 4
      const p = { x: target.x + Math.cos(a) * r, z: target.z + Math.sin(a) * r }
      if (roomAt(p) === room && pathClear([target, p], [target])) return p
    }
  }
  return target
}
