// How this device is coping, for deciding how big the World can grow (KJ, 12 Nov): frame rate (average and slowest
// frame over the last few seconds), the scene's entity count and the UI canvas the explorer gives us. Shown on the admin
// panel and logged as [PERF] every 30 s (the phone client's >_ console shows it too).
// The admin panel's "Bigger-World load" adds the extra forest a 12x12 World would need, on this device only, so the
// cost can be measured before the World is resized.
import { ColliderLayer, engine, Entity, Material, MeshCollider, MeshRenderer, Transform, UiCanvasInformation } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { site, worldRect } from '../../shared/layout'

const WINDOW_S = 5
const LOG_EVERY_S = 30
// About 120 more trees: what growing 9x9 (144 m) to 12x12 (192 m) added. Phones held their frame rate under it
// (12 Nov). It grew to 14x14 on 27 Nov; the button measures a further step up.
const EXTRA_TREES = 120
const TREE = Color4.create(0.16, 0.26, 0.15, 1)

export const perf = { fps: 0, slowestMs: 0, entities: 0, canvas: '', extra: false }

let frames = 0
let windowS = 0
let slowest = 0
let sinceLog = 0
function measure(dt: number) {
  frames++
  windowS += dt
  slowest = Math.max(slowest, dt)
  if (windowS < WINDOW_S) return
  perf.fps = Math.round(frames / windowS)
  perf.slowestMs = Math.round(slowest * 1000)
  const c = UiCanvasInformation.getOrNull(engine.RootEntity)
  perf.canvas = c ? `${Math.round(c.width)}x${Math.round(c.height)} @${c.devicePixelRatio.toFixed(2)}x` : '?'
  sinceLog += windowS
  if (sinceLog >= LOG_EVERY_S) {
    sinceLog = 0
    perf.entities = 0 // counted only here: walking every entity into an array each 5 s was a hitch of its own
    for (const _ of engine.getEntitiesWith(Transform)) perf.entities++
    console.log(`[PERF] ${isMobile() ? 'phone' : 'desktop'} ${perf.fps} fps, slowest frame ${perf.slowestMs} ms, ${perf.entities} entities, UI canvas ${perf.canvas}${perf.extra ? ', with bigger-World load' : ''}`)
  }
  frames = 0
  windowS = 0
  slowest = 0
}

// Extra trees scattered over the forest (never the lawn), built like world/grounds.ts's.
const extra: Entity[] = []
export function toggleBiggerWorldLoad() {
  perf.extra = !perf.extra
  if (!perf.extra) {
    for (const e of extra) engine.removeEntity(e)
    extra.length = 0
    return
  }
  const [wx0, wz0, wx1, wz1] = worldRect
  const [x0, z0, x1, z1] = site.grounds
  while (extra.length < EXTRA_TREES) {
    const x = wx0 + 1 + Math.random() * (wx1 - wx0 - 2)
    const z = wz0 + 1 + Math.random() * (wz1 - wz0 - 2)
    if (x > x0 - 6 && x < x1 + 6 && z > z0 - 6 && z < z1 + 6) continue
    const height = 7 + Math.random() * 4
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(x, height / 2, z), scale: Vector3.create(1, height, 1) })
    const radius = 1.1 + Math.random() * 0.6
    MeshRenderer.setCylinder(e, radius, 0)
    MeshCollider.setCylinder(e, radius, 0, [ColliderLayer.CL_PHYSICS]) // as the real trees: physics is part of the cost
    Material.setPbrMaterial(e, { albedoColor: TREE, roughness: 1, metallic: 0 })
    extra.push(e)
  }
}

export function initPerf() {
  engine.addSystem(measure)
}
