// The Book of Firsts (KJ, 26 Nov: its own object to walk up to, not a line in Mr Quill's menu): an open book on a stand in the library,
// right of his desk. Tap it to read who first befriended each creature. KJ's model (2 Dec; the 512 px copy made by tools/slim_glb.py --img 512 --emit 0.3; 1024 px cost 32 MB each on phones).
import { Billboard, BillboardMode, ColliderLayer, engine, GltfContainer, InputAction, MeshCollider, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { site } from '../../../shared/layout'
import { playSound } from '../sfx'
import { oncePerTap } from '../state'
import { startTalk } from '../ui/dialogue'
import { firstsNode } from '../ui/records'

const v = Vector3.create
const REACH_M = 4
const BOOK_SRC = 'assets/scene/Models/light/BookOfFirsts.glb'
// The model's reading side (where its bookmarks hang) is its +Z; the greybox read from the stand's -Z, so the model turns round to keep it.
const BOOK_YAW_DEG = 180

export function initFirstsBook() {
  const at = site.firstsBook
  if (!at) return
  const root = engine.addEntity()
  Transform.create(root, { position: v(at.x, 0, at.z), rotation: Quaternion.fromEulerDegrees(0, at.yawDeg ?? 0, 0) })
  const model = engine.addEntity()
  Transform.create(model, { parent: root, rotation: Quaternion.fromEulerDegrees(0, BOOK_YAW_DEG, 0) })
  GltfContainer.create(model, { src: BOOK_SRC })
  // One invisible box round the stand, book and side shelf (1.46 x 1.4 x 0.8 m; Decentraland mirrors the file's X, so the shelf is on -X here):
  // tap anywhere on it, and you cannot walk through it.
  const hit = engine.addEntity()
  Transform.create(hit, { parent: model, position: v(-0.12, 0.7, 0), scale: v(1.46, 1.4, 0.8) })
  MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  const open = () => {
    playSound('tok') // a book set down on the desk
    startTalk('The Book of Firsts', firstsNode(), { x: at.x, z: at.z })
  }
  pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Read the Book of Firsts', maxDistance: REACH_M, showFeedback: true } }, oncePerTap(open))
  const sign = engine.addEntity()
  Transform.create(sign, { parent: root, position: v(0, 1.85, 0) })
  TextShape.create(sign, { text: 'Book of Firsts', fontSize: 1.2, textColor: Color4.create(0.95, 0.92, 0.85, 1), outlineWidth: 0.15, outlineColor: Color4.create(0.2, 0.08, 0.1, 1) })
  Billboard.create(sign, { billboardMode: BillboardMode.BM_Y })
}
