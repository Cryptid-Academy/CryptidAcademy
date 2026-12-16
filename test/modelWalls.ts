// The walls of KJ's Academy model, cut flat at walking height and put where the scene puts them (layout.environment). For tests only.
import * as fs from 'fs'
import { site } from '../shared/layout'

export type Seg = [{ x: number; z: number }, { x: number; z: number }]
type V3 = [number, number, number]

export function modelWalls(heights: number[]): Seg[] {
  const env = site.environment!
  if (env.yawDeg !== 180) throw new Error('modelWalls only knows the 180 degree turn')
  const f = fs.readFileSync(env.src)
  const jsonBytes = f.readUInt32LE(12)
  const gltf = JSON.parse(f.subarray(20, 20 + jsonBytes).toString('utf8'))
  const bin = 28 + jsonBytes
  const read = (i: number): number[][] => {
    const a = gltf.accessors[i]
    const view = gltf.bufferViews[a.bufferView]
    const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1
    const n = a.type === 'VEC3' ? 3 : 1
    const at = bin + (view.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const one = (o: number) => (a.componentType === 5126 ? f.readFloatLE(o) : f.readUIntLE(o, size))
    return Array.from({ length: a.count }, (_, r) => Array.from({ length: n }, (_, k) => one(at + r * (view.byteStride || size * n) + k * size)))
  }
  const segs: Seg[] = []
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue
    if (node.rotation || node.matrix) throw new Error(`modelWalls: ${node.name} is rotated`)
    const t: V3 = node.translation ?? [0, 0, 0]
    const s: V3 = node.scale ?? [1, 1, 1]
    for (const prim of gltf.meshes[node.mesh].primitives) {
      const points = read(prim.attributes.POSITION).map((p) => p.map((v, i) => v * s[i] + t[i]) as V3)
      const index = prim.indices === undefined ? points.map((_, i) => i) : read(prim.indices).map((x) => x[0])
      for (let k = 0; k < index.length; k += 3) {
        const tri = [points[index[k]], points[index[k + 1]], points[index[k + 2]]]
        for (const h of heights) {
          const cut: { x: number; z: number }[] = []
          for (let e = 0; e < 3; e++) {
            const a = tri[e]
            const b = tri[(e + 1) % 3]
            if ((a[1] - h) * (b[1] - h) >= 0) continue
            const u = (h - a[1]) / (b[1] - a[1])
            cut.push({ x: env.at!.x + a[0] + (b[0] - a[0]) * u, z: env.at!.z - (a[2] + (b[2] - a[2]) * u) })
          }
          if (cut.length === 2) segs.push([cut[0], cut[1]])
        }
      }
    }
  }
  return segs
}
