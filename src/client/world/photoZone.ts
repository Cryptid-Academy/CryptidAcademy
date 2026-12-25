// Getting close enough to photograph (KJ, 30 Nov: "tricky and not super intuitive"). A player moves at a jog, far faster than the creep a
// shadow tolerates, so near one that still needs its photograph the explorer's jog is switched off and they tiptoe by themselves. On
// desktop a sprint can still be chosen, and still startles it; on phones sprint is off too. A dashed ring on the grass shows where the camera reaches and turns gold from inside it.
import { talkHasKey } from '../ui/dialogue'
import { offering } from '../ui/offer'
import { engine, Entity, InputAction, InputModifier, inputSystem, Material, MeshRenderer, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { encounter } from '../pace'
import { isMobile } from '@dcl/sdk/platform'
import { shooting } from '../ui/camera'

const RING_TEX = 'assets/scene/Images/photoRing.png'
const RING_EDGE = 0.97 // where the dashes are drawn, as a share of the picture's half width (tools/photo_ring_art.py)
const RING_Y = 0.06
const LEAVE_M = 1 // step this far beyond the zone to have left it (no flicker at the edge)
const SHOW_M = 25
const FAR = Color4.create(0.96, 0.92, 0.82, 0.85)
const NEAR = Color4.create(1, 0.76, 0.22, 1)

// A creature that still needs its photograph. reachM: how far from its middle the camera works; creep: it is startled by a rush.
export type PhotoSubject = { anchor: Entity; distM: number; reachM: number; creep: boolean; shoot: () => void }

let ring: Entity | null = null
let painted = ''
let since = 0 // when this tiptoe began; 0 while walking normally
let state: 'none' | 'tiptoe' | 'ready' = 'none'

export const tiptoeing = () => since > 0
export const tiptoeForMs = () => (since > 0 ? Date.now() - since : 0)
export const photoState = () => state
let aimed: PhotoSubject | undefined // the one the on-screen button would photograph now
export const photoButtonFor = (anchor: Entity) => aimed?.anchor === anchor
export const takePhoto = () => aimed?.shoot()

function paint(e: Entity, ready: boolean) {
  const key = ready ? 'near' : 'far'
  if (painted === key) return
  painted = key
  const tex = Material.Texture.Common({ src: RING_TEX })
  Material.setBasicMaterial(e, { texture: tex, alphaTexture: tex, alphaTest: 0.5, diffuseColor: ready ? NEAR : FAR, castShadows: false })
}

function drawRing(s: PhotoSubject | undefined, ready: boolean) {
  if (!s) {
    if (ring !== null) Transform.getMutable(ring).scale = Vector3.Zero()
    return
  }
  if (ring === null) {
    ring = engine.addEntity()
    Transform.create(ring)
    MeshRenderer.setPlane(ring)
  }
  const side = (s.reachM * 2) / RING_EDGE
  const t = Transform.get(ring)
  if (t.parent !== s.anchor || t.scale.x !== side) {
    Transform.createOrReplace(ring, { parent: s.anchor, position: Vector3.create(0, RING_Y, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(side, side, 1) })
  }
  paint(ring, ready)
}

// Cutscenes, the camera and the offer rings lock movement with the same component: theirs always wins, and ours returns once they let go.
function setCreep(on: boolean) {
  const mode = InputModifier.getOrNull(engine.PlayerEntity)?.mode
  const std = mode?.$case === 'standard' ? mode.standard : undefined
  if (std?.disableAll) return
  const disableRun = isMobile() // a phone's stick sprints by itself when held fully over for half a second: not a choice there
  if (on && !std?.disableAll && (!std?.disableJog || !!std.disableRun !== disableRun)) InputModifier.createOrReplace(engine.PlayerEntity, { mode: { $case: 'standard', standard: { disableJog: true, disableRun } } })
  else if (!on && std?.disableJog) InputModifier.deleteFrom(engine.PlayerEntity)
}

// Called every frame by creatures.ts with every creature that still needs a photograph.
export function updatePhotoZone(subjects: PhotoSubject[]) {
  const edge = encounter.tiptoeRadiusM + (since > 0 ? LEAVE_M : 0)
  const creep = subjects.some((s) => s.creep && s.distM <= edge)
  if (!creep) since = 0
  else if (since === 0) since = Date.now()
  setCreep(creep)
  const nearest = [...subjects].sort((a, b) => a.distM - a.reachM - (b.distM - b.reachM))[0]
  const shown = nearest && nearest.distM <= SHOW_M && !shooting() ? nearest : undefined // never in the photograph
  const ready = !!shown && shown.distM <= shown.reachM
  state = ready ? 'ready' : creep ? 'tiptoe' : 'none'
  drawRing(shown, ready)
  aimed = ready ? shown : undefined
  if (aimed && !talkHasKey() && !offering() && !isMobile() && inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) takePhoto()
}
