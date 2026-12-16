// Model looks that stick. The explorer can drop a material override that arrives while the model is still loading, which left toon creatures
// plain and their black outline shells white or mauve (KJ, 26 Nov: "two common Bigfoot, one black toon, one white"). So every override is
// said again once the model reports it has loaded, and a few more times after. On the same schedule a model and its outline shell are
// restarted together: each starts its clip when its own file arrives, which otherwise leaves one a few frames ahead for good.
import { Animator, AssetLoadLoadingState, engine, Entity, GltfContainerLoadingState, GltfNodeModifiers, LoadingState, VisibilityComponent } from '@dcl/sdk/ecs'
import { SILHOUETTE } from './greybox'

const AGAIN_MS = [1000, 3000, 8000]
const SYNC_AGAIN_MS = 3000
type Due = { since: number; loaded: boolean; times: number[] }
const schedule = (): Due => ({ since: Date.now(), loaded: false, times: AGAIN_MS.map((ms) => Date.now() + ms) })
// Due now? Fires when the model first reports loaded, and at each scheduled time. (An explorer that never reports it still gets the timed ones.)
function due(d: Due, es: Entity[]): boolean {
  let fire = false
  if (!d.loaded && es.every((e) => GltfContainerLoadingState.getOrNull(e)?.currentState === LoadingState.FINISHED)) {
    d.loaded = true
    if (Date.now() - d.since > 100) fire = true
    d.times.push(Date.now() + 500)
  }
  const left = d.times.filter((t) => t > Date.now())
  if (left.length < d.times.length) fire = true
  d.times = left
  return fire
}

type Material = NonNullable<Parameters<typeof GltfNodeModifiers.createOrReplace>[1]>['modifiers'][number]['material']
const finishes = new Map<Entity, Due & { material: Material; flip: boolean }>()
const write = (e: Entity, material: Material) => GltfNodeModifiers.createOrReplace(e, { modifiers: [{ path: '', material }] })

export function setFinish(e: Entity, material: Material) {
  write(e, material)
  finishes.set(e, { ...schedule(), material, flip: false })
}
const flat = (r: number, g: number, b: number): Material => ({ material: { $case: 'unlit', unlit: { diffuseColor: { r, g, b, a: 1 } } } })
export function setSilhouette(e: Entity) {
  breathing.delete(e)
  setFinish(e, flat(SILHOUETTE.r, SILHOUETTE.g, SILHOUETTE.b))
}
// A mutated creature's outline shell in its mutation's colour (shared/data/sanctuary.json rim), slowly brightening and dimming if it has a pulse.
const breathing = new Map<Entity, { rim: [number, number, number]; seconds: number }>()
export function setRim(e: Entity, rim?: [number, number, number], pulseSeconds?: number) {
  if (!rim) return setSilhouette(e)
  breathing.delete(e)
  setFinish(e, flat(...rim))
  if (pulseSeconds) breathing.set(e, { rim, seconds: pulseSeconds })
}
let breath = 0
function breathe() {
  const step = Math.floor(Date.now() / 200)
  if (step === breath) return
  breath = step
  for (const [e, b] of breathing) {
    const k = 0.72 + 0.28 * Math.sin(((step * 0.2) / b.seconds) * Math.PI * 2)
    const material = flat(b.rim[0] * k, b.rim[1] * k, b.rim[2] * k)
    const f = finishes.get(e)
    if (f) f.material = material
    write(e, material)
  }
}
// Back to the model's own look. (Only while the model is still loaded: removing an override from an unloaded one froze the scene.)
export function clearFinish(e: Entity) {
  finishes.delete(e)
  GltfNodeModifiers.deleteFrom(e)
}

// Stopped on one frame, started on the next, so neither copy keeps a head start. restart: play what should be playing, on all of them.
const synced = new Map<Entity, Due & { all: Entity[]; restart: () => void }>()
let starting: (() => void)[] = []
export function syncModels(all: Entity[], restart: () => void) {
  synced.set(all[0], { since: Date.now(), loaded: false, times: [Date.now() + SYNC_AGAIN_MS], all, restart }) // fewer repeats than a finish: a restart can be seen
}
export const syncClips = (all: Entity[], clip: string) => syncModels(all, () => playTogether(all, clip))
// Starts a clip on every copy at once. The phone explorer rewinds a clip each time its Animator arrives with shouldReset set, and the SDK
// sends a component only when it changed: a copy whose settings already matched was not rewound with the other, and stayed out of step
// (KJ, 1 Dec: a golden Bigfoot and its outline walking apart). A speed a hair different each time makes every copy change.
let beats = 0
export function playTogether(all: Entity[], clip: string, speed = 1) {
  const mark = (++beats % 64) * 1e-5
  for (const e of all) {
    if (!Animator.playSingleAnimation(e, clip, true)) continue
    const state = Animator.getMutable(e).states.find((x) => x.clip === clip)
    if (state) state.speed = speed + mark
  }
}
export const unsyncModels = (first: Entity) => void synced.delete(first)

// Each creature is drawn twice (the model and its black outline shell, both animated). A copy that cannot be seen is not drawn at all, and
// the outline is dropped far off, where it is finer than a pixel on a phone (KJ, 1 Dec: lag). Its clip keeps in step.
const OUTLINE_M = 28
const OUTLINE_SLACK_M = 4
export const outlineNear = (away: number, was: boolean) => away < OUTLINE_M + (was ? OUTLINE_SLACK_M : 0)
export function showCopy(e: Entity, visible: boolean) {
  if (VisibilityComponent.getOrNull(e)?.visible === visible) return
  VisibilityComponent.createOrReplace(e, { visible })
  // Back in view after a while hidden (a Grand beast waits in its den, a far copy is dropped): the explorer may have let the model go, and a
  // model that returns wears its own plain material (KJ, 15 Dec: a Grand Golden Bigfoot, dark brown). The finish is said again as it shows.
  if (visible) sayAgain(e)
}
// A copy drawn again after being shrunk away or hidden: its finish is said once more, a few times.
export function sayAgain(e: Entity) {
  const f = finishes.get(e)
  if (f) f.times.push(Date.now() + 300, Date.now() + 1500, Date.now() + 4000)
}

// An identical value could be ignored as "nothing changed": each repeat nudges the colour by an amount no eye can see.
function nudged(material: Material, flip: boolean): Material {
  const m = material?.material
  if (m?.$case !== 'unlit' || !flip) return material
  const c = m.unlit.diffuseColor ?? { r: 1, g: 1, b: 1, a: 1 }
  return { ...material, material: { $case: 'unlit', unlit: { ...m.unlit, diffuseColor: { ...c, a: (c.a ?? 1) - 0.001 } } } }
}

// A texture that arrives after its creature was dressed left it white: as each preloaded file lands, every finish is said once more.
let watched: Entity | null = null
let arrived = 0
let allArrived = false // every preloaded file is in: stop counting them every frame (audit, 15 Dec)
export const refreshFinishesAs = (preload: Entity) =>
  void ((watched = preload), (allArrived = false))
function noticeArrivals() {
  if (watched === null || allArrived) return
  let n = 0
  let total = 0
  for (const a of AssetLoadLoadingState.get(watched)) {
    total++
    if (a.currentState === LoadingState.FINISHED) n++
  }
  if (total > 0 && n === total) allArrived = true
  if (n <= arrived) return
  arrived = n
  for (const f of finishes.values()) f.times.push(Date.now() + 200)
}

engine.addSystem(() => {
  noticeArrivals()
  breathe()
  for (const [e, f] of finishes) {
    if (f.times.length === 0 && f.loaded) continue
    if (!due(f, [e])) continue
    f.flip = !f.flip
    write(e, nudged(f.material, f.flip))
  }
  const now = starting
  starting = []
  now.forEach((restart) => restart())
  for (const s of synced.values()) {
    if (s.times.length === 0 && s.loaded) continue
    if (!due(s, s.all) || !s.all.every((e) => Animator.getOrNull(e))) continue
    for (const e of s.all) Animator.stopAllAnimations(e)
    starting.push(s.restart)
  }
})
