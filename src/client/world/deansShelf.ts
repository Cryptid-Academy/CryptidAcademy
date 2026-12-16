// The Dean's shelf (KJ, 27 Nov: its own object in the library, not a line in Mr Quill's menu): a small bookcase left of his desk. Each of
// the Dean's belongings a scholar has found stands in its own place on it; tap it to read about them. Greybox shapes until there is a model.
import { features } from '../../../shared/features'
import { Billboard, BillboardMode, ColliderLayer, engine, Entity, InputAction, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { belongingsConfig, foundBelongings } from '../../../shared/belongings'
import { site } from '../../../shared/layout'
import { hexToColor, paint, setGreyboxShape } from '../greybox'
import { playSound } from '../sfx'
import { client, oncePerTap } from '../state'
import { Node, startTalk } from '../ui/dialogue'

const v = Vector3.create
const REACH_M = 4
const WOOD = Color4.create(0.3, 0.19, 0.11, 1)
const DARK = Color4.create(0.18, 0.11, 0.07, 1)
const PER_ROW = 3
const ROW_Y = [1.12, 0.62] // the two shelves things stand on

// One belonging to a page.
function itemNode(found: typeof belongingsConfig.items, i: number): Node {
  const b = found[i]
  return { text: `${b.name}. ${b.line}`, next: i + 1 < found.length ? () => itemNode(found, i + 1) : undefined }
}
function shelfNode(): Node {
  const ids = foundBelongings(client.record)
  const found = belongingsConfig.items.filter((b) => ids.includes(b.id))
  if (found.length === 0) return { text: "Empty for now. The Dean's lost things lie around the grounds." }
  return { text: `${found.length} of ${belongingsConfig.items.length} found.`, next: () => itemNode(found, 0) }
}

export function initDeansShelf() {
  const at = site.deansShelf
  if (!at || !features.on.belongings) return
  const root = engine.addEntity()
  Transform.create(root, { position: v(at.x, 0, at.z), rotation: Quaternion.fromEulerDegrees(0, at.yawDeg ?? 0, 0) })
  const open = () => {
    playSound('tok') // a book set down on the desk
    startTalk("The Dean's shelf", shelfNode(), { x: at.x, z: at.z })
  }
  const part = (position: Vector3, scale: Vector3, color: Color4): Entity => {
    const e = engine.addEntity()
    Transform.create(e, { parent: root, position, scale })
    setGreyboxShape(e, 'box', [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
    paint(e, color)
    pointerEventsSystem.onPointerDown({ entity: e, opts: { button: InputAction.IA_POINTER, hoverText: "The Dean's shelf", maxDistance: REACH_M, showFeedback: true } }, oncePerTap(open))
    return e
  }
  part(v(0, 0.85, 0.2), v(1.5, 1.7, 0.06), DARK) // back
  for (const x of [-0.75, 0.75]) part(v(x, 0.85, 0), v(0.07, 1.7, 0.46), WOOD)
  for (const y of [0.08, 0.5, 1.0, 1.7]) part(v(0, y, 0), v(1.5, 0.06, 0.46), WOOD)
  const items = belongingsConfig.items.map((b, i) => {
    const e = part(v(((i % PER_ROW) - 1) * 0.44, ROW_Y[Math.floor(i / PER_ROW) % ROW_Y.length], -0.05), v(0, 0, 0), hexToColor(b.color))
    return { e, id: b.id }
  })
  const sign = engine.addEntity()
  Transform.create(sign, { parent: root, position: v(0, 2.1, 0) })
  TextShape.create(sign, { text: "The Dean's shelf", fontSize: 1.2, textColor: Color4.create(0.95, 0.92, 0.85, 1), outlineWidth: 0.15, outlineColor: Color4.create(0.2, 0.08, 0.1, 1) })
  Billboard.create(sign, { billboardMode: BillboardMode.BM_Y })

  let since = 1
  let shown = ''
  engine.addSystem((dt) => {
    since += dt
    if (since < 0.5) return
    since = 0
    const ids = foundBelongings(client.record)
    if (ids.join(',') === shown) return
    shown = ids.join(',')
    for (const item of items) Transform.getMutable(item.e).scale = ids.includes(item.id) ? v(0.22, 0.2, 0.2) : v(0, 0, 0)
  })
}
