// Mr Brasswick's counter is part of the interior model (KJ, 14 Dec), which has no colliders: an unseen box over it makes it solid
// and tappable. Its long side runs north to south along the east wall (layout.json "upgrades" is its middle).
import { ColliderLayer, engine, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { oncePerTap } from '../state'
import { openOutfitter, UPGRADES_DESK } from '../ui/outfitter'

const SIZE = Vector3.create(1.6, 1.1, 5.4)

export function initUpgradesStand() {
  const counter = engine.addEntity()
  Transform.create(counter, { position: Vector3.create(UPGRADES_DESK.x, SIZE.y / 2, UPGRADES_DESK.z), scale: SIZE })
  MeshCollider.setBox(counter, [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER])
  pointerEventsSystem.onPointerDown(
    { entity: counter, opts: { button: InputAction.IA_POINTER, hoverText: 'Talk', maxDistance: 8, showFeedback: true } },
    oncePerTap(openOutfitter)
  )
}
