// Far things are not drawn (KJ, 14 Dec: frames drop on a machine already under pressure): the furnished interior and the NPC
// avatars are hidden once the player is well away, and shown again a few metres closer so they do not flicker at the line. A
// cutscene camera counts as a second pair of eyes (lookingAt): without it, Mr Brasswick and his room were missing when the
// camera cut to him from across the grounds (KJ, 15 Dec).
import { engine, Entity, Transform, VisibilityComponent } from '@dcl/sdk/ecs'

const HIDE_M = 48
const SHOW_M = 42
const EVERY_S = 0.5

type Rect = [number, number, number, number] // x0, z0, x1, z1
type Far = { e: Entity; rect?: Rect; hidden: boolean; stands?: boolean } // stands: drawn only while the thing it stands in for is hidden
const list: Far[] = []
let since = 0
let focus: { x: number; z: number } | null = null
export function lookingAt(at: { x: number; z: number } | null) {
  focus = at
  since = EVERY_S // judged on the very next frame
}

// How far the player is from the entity, or from the ground its model covers (rect).
function away(f: Far, me: { x: number; z: number }): number {
  if (f.rect) return Math.hypot(Math.max(f.rect[0] - me.x, 0, me.x - f.rect[2]), Math.max(f.rect[1] - me.z, 0, me.z - f.rect[3]))
  const at = Transform.getOrNull(f.e)?.position
  return at ? Math.hypot(at.x - me.x, at.z - me.z) : 0
}

function step(dt: number) {
  since += dt
  if (since < EVERY_S) return
  since = 0
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!me) return
  const eyes = focus ? [me, focus] : [me]
  for (const f of list) {
    const d = Math.min(...eyes.map((p) => away(f, p)))
    const hidden = f.hidden ? d > SHOW_M : d > HIDE_M
    if (hidden === f.hidden) continue
    f.hidden = hidden
    VisibilityComponent.createOrReplace(f.e, { visible: f.stands ? hidden : !hidden })
  }
  for (const l of lamps) {
    const lit = eyes.some((p) => l.rects.some((r) => inside(r, p)))
    if (lit === l.lit) continue
    l.lit = lit
    l.set(lit)
  }
}

const inside = (r: Rect, p: { x: number; z: number }) => p.x >= r[0] && p.x <= r[2] && p.z >= r[1] && p.z <= r[3]
const lamps: { rects: Rect[]; lit: boolean; set: (lit: boolean) => void }[] = []

// A lamp that shines only while the player (or the camera of a cutscene) is in one of these rooms. It casts no shadows, so
// from outside its light showed through the walls (KJ, 15 Dec).
export function litWithin(rects: Rect[], set: (lit: boolean) => void) {
  start()
  lamps.push({ rects, lit: false, set })
}

function start() {
  if (list.length === 0 && lamps.length === 0) engine.addSystem(step)
}

export function cullFar(e: Entity, rect?: Rect) {
  start()
  list.push({ e, rect, hidden: false })
}

// A dark block that stands in for a culled interior (KJ, 15 Dec: running up to the Academy, the walls are not solid models, so the empty
// building looked see-through). Drawn only while the interior is not; judged by the same distance, so the two swap at one line.
export function standIn(e: Entity, rect: Rect) {
  start()
  VisibilityComponent.createOrReplace(e, { visible: false })
  list.push({ e, rect, hidden: false, stands: true })
}
