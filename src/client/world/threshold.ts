// The doorway sill (KJ, 14 Dec: the red ground peeped through where the Academy's floor meets the cobbles): a low walnut
// board with two brass lines over the seam, the width of the hall floor. Drawn only: the floor colliders carry the walker.
import { engine, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'

const SEAM = { x: 96.35, z: 105.56, w: 17.1 }
const WALNUT = { albedoColor: Color4.create(0.101, 0.025, 0.005, 1), metallic: 0, roughness: 0.55 }
const BRASS = { albedoColor: Color4.create(0.55, 0.38, 0.13, 1), metallic: 1, roughness: 0.35 }

export function buildThreshold() {
  const slab = (dz: number, y: number, h: number, d: number, look: typeof WALNUT) => {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(SEAM.x, y, SEAM.z + dz), scale: Vector3.create(SEAM.w, h, d) })
    MeshRenderer.setBox(e)
    Material.setPbrMaterial(e, look)
  }
  slab(0, 0.035, 0.07, 0.6, WALNUT)
  for (const dz of [-0.22, 0.22]) slab(dz, 0.072, 0.008, 0.05, BRASS)
}
