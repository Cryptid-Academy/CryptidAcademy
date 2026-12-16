// The courtyard stands (layout.json podiums): the Academy model has the stone plinth, the scene adds its solid box, as for
// the creature podiums (props.ts).
import { ColliderLayer, engine, MeshCollider, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

export const STAND_H = 0.4
export function standCollider(at: { x: number; z: number }) {
  const base = engine.addEntity()
  Transform.create(base, { position: Vector3.create(at.x, STAND_H / 2, at.z), scale: Vector3.create(1.8, STAND_H, 1.8) })
  MeshCollider.setBox(base, [ColliderLayer.CL_PHYSICS])
}
