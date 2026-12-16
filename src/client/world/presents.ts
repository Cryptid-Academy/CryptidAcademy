// The Mothman set as five presents across the courtyard, in view from the spawn point (KJ, 14 Dec: "most peeps will play for the
// wearables": out in the open, early and obvious; then "too much text and not pretty presents"). layout.json `presents`: one spot per
// piece of shared/data/drop.json, each also a solid. A wrapped present (tools/present_models.py), the item floating over it in a
// gold frame, and a nameplate with its name and how many are left. What it asks for is on the tap (and the hover); tapping an
// earned one opens the reveal (ui/rewardCard.tsx).
import { Billboard, BillboardMode, ColliderLayer, EasingFunction, engine, Entity, executeTask, GltfContainer, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, Transform, Tween, TweenLoop, TweenSequence } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { drop, Piece, pieceState } from '../../../shared/drop'
import { site } from '../../../shared/layout'
import { applyDistance, applyScale, buildPlate, Plate, renderPlate } from '../plate'
import { client, oncePerTap } from '../state'
import { shooting } from '../ui/camera'
import { endTalk, talking } from '../ui/dialogue'
import { openPresentInfo, openReward } from '../ui/rewardCard'
import { standCollider } from './stand'

const MODELS = 'assets/scene/Models/light/'
const FRAME_Y = 1.95
const PLATE_AT_Y = 3.05
const FLOAT_M = 0.1
const FLOAT_MS = 2200
const SUPPLY_URL = 'https://marketplace-api.decentraland.org/v1/items?contractAddress='
const SUPPLY_EVERY_S = 300
const REDRAW_S = 0.5

const thumbnail = (urn: string) => `https://peer.decentraland.org/lambdas/collections/contents/${urn}/thumbnail`

// How many of each are still to be had, from the marketplace (the collection's own count, so claims from anywhere are in it).
const left: Record<string, number> = {}
async function fetchSupply() {
  const contract = drop.pieces[0].urn.split(':')[4]
  try {
    const res = await fetch(SUPPLY_URL + contract)
    const body = (await res.json()) as { data?: { itemId: string; available: number }[] }
    for (const p of drop.pieces) {
      const item = body.data?.find((i) => i.itemId === p.urn.split(':')[5])
      if (item) left[p.id] = item.available
    }
  } catch (e) {
    console.log('[PRESENTS] supply not read', e)
  }
}

// The nameplate's second line: the one thing to know from across the lawn.
function status(p: Piece): string {
  const state = pieceState(client.record, p)
  if (state === 'claimed') return 'Yours'
  if (state === 'ready') return 'Claim now'
  if (left[p.id] === 0) return 'All gone'
  return `${left[p.id] ?? drop.supply} left`
}

function tap(p: Piece, _at: { x: number; z: number }) {
  if (talking()) endTalk() // a keeper's words give way to the card (KJ, 15 Dec: the Prefect's text stayed up)
  if (pieceState(client.record, p) === 'ready') return openReward(p.id)
  openPresentInfo(p.id) // two bars: what it asks for, and the hours (ui/rewardCard.tsx)
}

// The item's picture: see-through by its own alpha (a basic material read the colours as the mask, and the dark cloth vanished:
// KJ, 14 Dec, "the materials aren't loading"), lit by itself so dusk does not dim it.
function picture(parent: Entity, p: Piece) {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: Vector3.create(0, 0, -0.08), scale: Vector3.create(1.05, 1.05, 1) })
  MeshRenderer.setPlane(e)
  const tex = Material.Texture.Common({ src: thumbnail(p.urn) })
  Material.setPbrMaterial(e, { texture: tex, emissiveTexture: tex, emissiveColor: Color3.White(), emissiveIntensity: 0.6, albedoColor: Color4.White(), metallic: 0, roughness: 1, specularIntensity: 0, castShadows: false, transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND })
}

type Stand = { p: Piece; plate: Plate; feet: Vector3; shown: string }

function build(p: Piece, at: { x: number; z: number; y?: number }, i: number): Stand {
  const up = at.y ?? 0
  if (up) standCollider(at)
  const box = engine.addEntity()
  const yaw = (Math.atan2(site.spawn.x - at.x, site.spawn.z - at.z) * 180) / Math.PI // its front to the arrivals
  Transform.create(box, { position: Vector3.create(at.x, up, at.z), rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  GltfContainer.create(box, { src: `${MODELS}Present_${p.id}.glb`, visibleMeshesCollisionMask: 0 })

  const turn = engine.addEntity()
  Transform.create(turn, { position: Vector3.create(at.x, up + FRAME_Y, at.z) })
  Billboard.create(turn, { billboardMode: BillboardMode.BM_Y })
  const float = engine.addEntity()
  Transform.create(float, { parent: turn })
  const frame = engine.addEntity()
  Transform.create(frame, { parent: float })
  GltfContainer.create(frame, { src: `${MODELS}PresentFrame.glb`, visibleMeshesCollisionMask: 0 })
  picture(float, p)
  // A slow float, each a little out of step with its neighbour.
  Tween.create(float, { mode: Tween.Mode.Move({ start: Vector3.create(0, -FLOAT_M / 2, 0), end: Vector3.create(0, FLOAT_M / 2, 0) }), duration: FLOAT_MS + i * 130, easingFunction: EasingFunction.EF_EASESINE })
  TweenSequence.create(float, { sequence: [], loop: TweenLoop.TL_YOYO })

  const root = engine.addEntity()
  Transform.create(root, { position: Vector3.create(at.x, up + PLATE_AT_Y, at.z) })
  const plate = buildPlate(root)

  const hit = engine.addEntity()
  Transform.create(hit, { position: Vector3.create(at.x, up + 1.3, at.z), scale: Vector3.create(1.2, 2.6, 1.2) })
  MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER])
  pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: `${p.short} + ${p.hours} h`, maxDistance: 8, showFeedback: true } }, oncePerTap(() => tap(p, at)))
  return { p, plate, feet: Vector3.create(at.x, up + PLATE_AT_Y - 2, at.z), shown: '' }
}

export function initPresents() {
  const built = (site.presents ?? []).flatMap((at, i) => {
    const p = drop.pieces.find((x) => x.id === at.piece)
    return p ? [build(p, at, i)] : []
  })
  if (built.length === 0) return
  let sinceSupply = SUPPLY_EVERY_S
  let sinceDraw = REDRAW_S
  engine.addSystem((dt: number) => {
    sinceSupply += dt
    if (sinceSupply >= SUPPLY_EVERY_S) {
      sinceSupply = 0
      executeTask(fetchSupply)
    }
    sinceDraw += dt
    const redraw = sinceDraw >= REDRAW_S
    if (redraw) sinceDraw = 0
    for (const b of built) {
      const line = redraw ? status(b.p) : b.shown
      if (line !== b.shown) {
        b.shown = line
        renderPlate(b.plate, b.p.name.replace('Mothman ', ''), line)
      }
      applyDistance(b.plate, b.feet)
      applyScale(b.plate, !shooting())
    }
  })
}
