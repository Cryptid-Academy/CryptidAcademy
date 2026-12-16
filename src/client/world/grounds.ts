// Greybox of KJ's University Grounds (shared/data/layout.json): the whole World is forest floor, with the lawn
// creatures roam in the middle, flat floors for the Academy's rooms and the path, and cone trees filling the forest.
// The art pass replaces all of it; game logic only reads positions from the layout.
import { cullFar, litWithin, standIn } from '../cull'
import { noteLoaded } from '../ui/loading'
import { ColliderLayer, engine, Entity, EnvironmentFog, GltfContainer, GltfContainerLoadingState, LightSource, LoadingState, Material, MeshCollider, MeshRenderer, TextShape, TextureWrapMode, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { site, worldRect } from '../../../shared/layout'
import { wildsConfig } from '../../../shared/wilds'
import { hexToColor } from '../greybox'
import { buildThreshold } from './threshold'
import { buildWilds } from './wilds'

const FOREST_FLOOR = Color4.create(0.13, 0.15, 0.11, 1)
const LAWN_TEX = 'assets/scene/Images/lawnToon.jpg' // cel-shaded bands and tufts (KJ, 4 Dec: more cartoony); made by a script, lawnGrass.jpg kept
const LAWN_TILE_M = 8 // one texture repeat on the ground
const TREE = Color4.create(0.09, 0.17, 0.1, 1)
const LABEL = Color4.create(0.95, 0.9, 0.78, 1)
const TREE_CLEAR_M = 1.5 // trees stop this far outside the lawn
const v = Vector3.create

// A flat floor slab, drawn just above the ground (the ground's collider is the one walked on).
function slab(rect: [number, number, number, number], y: number, color: Color4) {
  const [x0, z0, x1, z1] = rect
  const e = engine.addEntity()
  Transform.create(e, { position: v((x0 + x1) / 2, y, (z0 + z1) / 2), scale: v(x1 - x0, 0.01, z1 - z0) })
  MeshRenderer.setBox(e)
  Material.setPbrMaterial(e, { albedoColor: color, roughness: 1, metallic: 0 })
}

// The campus lawn: flat planes with the grass texture tiled every LAWN_TILE_M metres (KJ, 4 Dec: "just a nice ground texture").
// UVs come from world position, so neighbouring pieces carry on the same tiling.
function lawnPiece([x0, z0, x1, z1]: [number, number, number, number]) {
  if (x1 <= x0 || z1 <= z0) return
  const [u0, u1, w0, w1] = [x0, x1, z0, z1].map((n) => n / LAWN_TILE_M)
  const e = engine.addEntity()
  Transform.create(e, { position: v((x0 + x1) / 2, 0, (z0 + z1) / 2), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: v(x1 - x0, z1 - z0, 1) })
  // The plane's corners run up its local Y first (KJ, 4 Dec: listing x first laid the tiles across, stretched into streaks)
  MeshRenderer.setPlane(e, [u0, w0, u0, w1, u1, w1, u1, w0, u0, w0, u0, w1, u1, w1, u1, w0])
  Material.setPbrMaterial(e, { texture: Material.Texture.Common({ src: LAWN_TEX, wrapMode: TextureWrapMode.TWM_REPEAT }), albedoColor: Color4.White(), roughness: 1, metallic: 0 })
}

// The lawn round the Academy, never under it (KJ, 4 Dec: grass showed through the indoor floors): four pieces about layout.building.
function lawn(rect: [number, number, number, number], hole?: [number, number, number, number]) {
  if (!hole) return lawnPiece(rect)
  const [x0, z0, x1, z1] = rect
  const [hx0, hz0, hx1, hz1] = hole
  lawnPiece([x0, z0, x1, hz0]) // south
  lawnPiece([x0, hz1, x1, z1]) // north
  lawnPiece([x0, hz0, hx0, hz1]) // west
  lawnPiece([hx1, hz0, x1, hz1]) // east
}

// The forest floor you see (the box above is only walked on): the whole World, or its four strips round `hole`.
function forestFloor(hole?: [number, number, number, number]) {
  const [wx0, wz0, wx1, wz1] = worldRect
  const pieces: [number, number, number, number][] = hole
    ? [[wx0, wz0, wx1, hole[1]], [wx0, hole[3], wx1, wz1], [wx0, hole[1], hole[0], hole[3]], [hole[2], hole[1], wx1, hole[3]]]
    : [worldRect]
  for (const [x0, z0, x1, z1] of pieces) {
    const e = engine.addEntity()
    Transform.create(e, { position: v((x0 + x1) / 2, -0.07, (z0 + z1) / 2), scale: v(x1 - x0, 0.1, z1 - z0) })
    MeshRenderer.setBox(e)
    Material.setPbrMaterial(e, { albedoColor: FOREST_FLOOR, roughness: 1, metallic: 0 })
  }
}

// The room's name painted on its floor, readable from the third-person camera.
function floorName(rect: [number, number, number, number], name: string) {
  const e = engine.addEntity()
  Transform.create(e, { position: v((rect[0] + rect[2]) / 2, 0.09, (rect[1] + rect[3]) / 2), rotation: Quaternion.fromEulerDegrees(90, 0, 0) })
  TextShape.create(e, { text: name, fontSize: 4, textColor: LABEL })
}

// A seeded random, so every client grows the same forest.
function seeded(seed: number) {
  let s = seed % 2147483647 || 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const inWild = (x: number, z: number) => wildsConfig.wilds.some(({ rect: [x0, z0, x1, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1)

function plantForest() {
  const { spacingM, seed } = site.forest
  const rand = seeded(seed)
  const [x0, z0, x1, z1] = site.grounds
  const [wx0, wz0, wx1, wz1] = worldRect
  for (let gx = wx0 + spacingM / 2; gx < wx1; gx += spacingM) {
    for (let gz = wz0 + spacingM / 2; gz < wz1; gz += spacingM) {
      const x = gx + (rand() - 0.5) * spacingM * 0.7
      const z = gz + (rand() - 0.5) * spacingM * 0.7
      const height = 12 + rand() * 6 // few and big (KJ, 15 Dec)
      const radius = 1.8 + rand() * 0.8
      if (x < wx0 + 1 || z < wz0 + 1 || x > wx1 - 1 || z > wz1 - 1) continue
      if (x > x0 - TREE_CLEAR_M && x < x1 + TREE_CLEAR_M && z > z0 - TREE_CLEAR_M && z < z1 + TREE_CLEAR_M) continue
      if (inWild(x, z)) continue // the wilds grow their own (wilds.ts); cone trees only fill what no wild covers
      const tree = engine.addEntity()
      Transform.create(tree, { position: v(x, height / 2, z), scale: v(1, height, 1) })
      MeshRenderer.setCylinder(tree, radius, 0)
      MeshCollider.setCylinder(tree, radius, 0, [ColliderLayer.CL_PHYSICS])
      Material.setPbrMaterial(tree, { albedoColor: TREE, roughness: 1, metallic: 0 })
    }
  }
}

// The Academy's models' load states, logged once all have settled (a model that fails or lands outside the World shows
// nothing, with no error on screen). The loading cover waits for every one: it used to wait for the walls alone, and on a
// phone the 14 MB interior popped in after it lifted (KJ, 14 Dec).
const envParts: { e: Entity; src: string }[] = []
let envLogged = false
function logEnvironment() {
  if (!envParts.length || envLogged) return
  const states = envParts.map((p) => GltfContainerLoadingState.getOrNull(p.e)?.currentState)
  if (states.some((s) => s === undefined || s === LoadingState.LOADING || s === LoadingState.UNKNOWN)) return
  envLogged = true
  states.forEach((s, i) => console.log(`[ENV] ${envParts[i].src}: ${s === LoadingState.FINISHED ? 'loaded' : s === LoadingState.NOT_FOUND ? 'NOT FOUND' : 'FAILED'}`))
  noteLoaded('environment')
}

const STAND_IN_H = 15 // metres: as tall as the furnished interior (15.9 m), so the arch is filled to its top
export function buildGrounds() {
  const [wx0, wz0, wx1, wz1] = worldRect
  const ground = engine.addEntity()
  // Top 2 cm below 0 (KJ, 4 Dec): the Academy's own floors sit at 0 to 3 cm in the models, and a ground at +5 cm hid them.
  Transform.create(ground, { position: v((wx0 + wx1) / 2, -0.07, (wz0 + wz1) / 2), scale: v(wx1 - wx0, 0.1, wz1 - wz0) })
  MeshCollider.setBox(ground, [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER]) // pointer too, so the desktop camera cannot be scrolled under the world (as in Clean The Club)
  // With KJ's model the lawn area is his own ground: draw neither the old lawn nor the forest floor under it (KJ, 14 Dec).
  if (site.environment) forestFloor(site.grounds)
  else {
    forestFloor()
    lawn(site.grounds, site.building)
  }
  // The greybox room floors and their painted names, only while there is no Academy model: drawn over it they hid its floors.
  if (!site.environment) {
    site.zones.forEach((z, i) => {
      slab(z.rect, 0.07 + i * 0.002, hexToColor(z.color)) // later zones sit a hair higher, so overlaps never flicker
      if (z.name) floorName(z.rect, z.name)
    })
  }
  plantForest()
  buildWilds()
  buildThreshold()
  // KJ's environment model (layout.json environment), authored in scene metres, so it sits at the origin. Physics only
  // when walls is on, never pointer: its walls must not catch taps meant for the desks and creatures.
  // Turned 180 degrees (yawDeg): Decentraland's glTF import mirrors X (glTF to Unity handedness), so a Blender export
  // laid out at Blender (x, y) arrives at scene (-x, -y), turned about the origin, and outside the World where it is
  // hidden (13 Nov: the first export was invisible). The turn puts Blender (x, y) at scene (x, z). Checked against
  // The Living Garden's scene.glb, whose plants (placed in code) sit on its pots only with X mirrored.
  const env = site.environment
  if (!env) noteLoaded('environment') // nothing to wait for
  if (env) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(env.at?.x ?? 0, 0, env.at?.z ?? 0), rotation: Quaternion.fromEulerDegrees(0, env.yawDeg ?? 0, 0) })
    envParts.push({ e, src: env.src })
    engine.addSystem(logEnvironment)
    GltfContainer.create(e, {
      src: env.src,
      // Physics AND pointer (KJ, 24 Nov: the camera clipped through walls): the explorer's camera only collides with colliders on both layers
      // (physics alone blocks the avatar and nothing else). The cost: a wall also stops a tap's ray, so nothing can be tapped through one.
      visibleMeshesCollisionMask: env.walls ? ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER : ColliderLayer.CL_NONE,
      invisibleMeshesCollisionMask: ColliderLayer.CL_NONE
    })
    // The rest of the Academy in the same frame (KJ, 4 Dec): the furnished interior and the light pools draw only (no colliders: the walls
    // model keeps the rooms; desks and counters have their own tap boxes), the Christmas tree is solid. Remove a line in layout.json to drop one.
    for (const x of env.extras ?? []) {
      const m = engine.addEntity()
      envParts.push({ e: m, src: x.src })
      if (x.cull) {
        cullFar(m, x.cull)
        // Dark where the interior is not drawn: the block fills the rooms (a little inside the walls, so it never shows through them from
        // outside at the wall's face) and stands as high as the tallest shelves.
        const [x0, z0, x1, z1] = x.cull
        const block = engine.addEntity()
        Transform.create(block, { position: v((x0 + x1) / 2, STAND_IN_H / 2, (z0 + z1) / 2), scale: v(x1 - x0 - 1.6, STAND_IN_H, z1 - z0 - 1.6) })
        MeshRenderer.setBox(block)
        Material.setBasicMaterial(block, { diffuseColor: Color4.create(0.05, 0.035, 0.03, 1) })
        standIn(block, x.cull)
      }
      Transform.create(m, { position: v(env.at?.x ?? 0, 0, env.at?.z ?? 0), rotation: Quaternion.fromEulerDegrees(0, env.yawDeg ?? 0, 0) })
      GltfContainer.create(m, {
        src: x.src,
        visibleMeshesCollisionMask: x.walls ? ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER : ColliderLayer.CL_NONE,
        invisibleMeshesCollisionMask: ColliderLayer.CL_NONE
      })
    }
  }
  // The Academy lit inside (KJ, 2 Dec: nice and strong): point lights high in the north block (KJ, 4 Dec: the first stood in the courtyard, in front of the arch), plus a low orange one at the fireplace. No shadows, so it
  // shines through the interior walls into the counter and library too (and a little onto the lawn by the walls); one light keeps phones cheap.
  for (const lamp of [site.interiorLight, ...(site.extraLights ?? [])]) {
    if (!lamp) continue
    const e = engine.addEntity()
    Transform.create(e, { position: v(lamp.x, lamp.y, lamp.z) })
    litWithin(Object.values(site.nav?.rooms ?? {}), (lit) => {
      if (lit) LightSource.createOrReplace(e, { type: LightSource.Type.Point({}), color: Color3.create(...lamp.color), intensity: lamp.intensity, range: lamp.rangeM, shadow: false, active: true })
      else LightSource.deleteFrom(e)
    })
  }
  // Fog (KJ, 12 Nov): the forest past the lawn hazes into the dusk. Scene-wide, set on the root; players who turned fog
  // off in their quality settings see none.
  const fog = site.fog
  if (fog) {
    const [r, g, b] = fog.color
    EnvironmentFog.createOrReplace(engine.RootEntity, { density: fog.density, color: { keys: [{ time: 0, color: { r, g, b, a: 1 } }] } })
  }
}
