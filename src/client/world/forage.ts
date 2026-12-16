// V1 phase 4c: foraged ingredients in the grounds. The server sends only the patches this player may gather (a favourite
// shows once its creature has been met; a guided player sees only the patch made for them). A fixed pool of tap targets,
// each a small coloured cluster. Gathering is predicted (collectForage) and picked up like a sample (grab.ts): the patch
// stays until the hand reaches it; the server's playerState and next forageUpdate settle it.
import { ColliderLayer, engine, Entity, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import itemsJson from '../../../shared/data/items.json'
import { forageConfig, glows } from '../../../shared/forage'
import { ItemDef, Pickup } from '../../../shared/types'
import { clearShrink, hexToColor, HIDDEN_Y, paint, setGreyboxShape } from '../greybox'
import { holdNotices, oncePerTap, refuse, releaseHeldNotices, sendIntent, serverNow } from '../state'
import { addFinds, lensOn } from './lens'
import { carriedCount, carryLimit } from '../ui/kit'
import { playSound } from '../sfx'
import { GrabPose, startGrab } from './grab'
import { addAmbientSource, fxBurst } from '../fx'
import { newModelEntity, setItemModel } from '../itemModel'

const items = itemsJson as unknown as ItemDef[]
const v = Vector3.create
const REACH_M = forageConfig.reachM
const POOL = forageConfig.max + 6 // the night's crop comes on top of the count, and a player's own patches too
// A patch on the ground: its cube's height inside the tap target, its size and its turn.
const SLOT_Y = 0.5
const CUBE_Y = -0.25
const CUBE_SCALE = v(0.4, 0.3, 0.4)
const CUBE_TURN = Quaternion.fromEulerDegrees(0, 30, 0)
const slots: { e: Entity; cube: Entity; model: Entity; id: string }[] = []
// With KJ's model the block is not drawn, except as a flat glowing pool under a night or fog plant (so it can still be found in the dark).
const POOL_SCALE = v(0.55, 0.04, 0.55)
const POOL_Y = -SLOT_Y + 0.03
let list: Pickup[] = []
const taken = new Map<string, number>()

export const forageSpots = (match?: (item: string) => boolean) => visible().filter((p) => !match || match(p.sampleId)).map((p) => ({ x: p.position.x, z: p.position.z }))
const held = new Map<string, Pickup>() // tapped, the hand not there yet: still drawn
const visible = () => [...list.filter((p) => !taken.has(p.id) && serverNow() < p.expiresAt), ...held.values()]

export function setForage(next: Pickup[]) {
  const now = Date.now()
  for (const [id, at] of taken) if (now - at > 6000) taken.delete(id)
  list = next
  refresh()
}

export function releaseForage(id: string) {
  taken.delete(id)
  held.delete(id)
  refresh()
}

function land(p: Pickup): GrabPose {
  held.delete(p.id)
  refresh()
  return { y: SLOT_Y + CUBE_Y, rotation: CUBE_TURN, scale: CUBE_SCALE }
}

// KJ's model stands on the ground, the block only for an item without one.
function drawPatch(slot: (typeof slots)[number], itemId: string, tone: Color4) {
  const withModel = setItemModel(slot.model, itemId, { footY: -SLOT_Y + 0.02 })
  const glow = glows(itemId)
  const t = Transform.getMutable(slot.cube)
  if (!withModel) {
    t.position = v(0, CUBE_Y, 0)
    t.scale = CUBE_SCALE
    if (!MeshRenderer.has(slot.cube)) setGreyboxShape(slot.cube, 'box')
  } else if (glow) {
    t.position = v(0, POOL_Y, 0)
    t.scale = POOL_SCALE
    if (!MeshRenderer.has(slot.cube)) setGreyboxShape(slot.cube, 'box')
  } else MeshRenderer.deleteFrom(slot.cube)
  if (!withModel || glow) {
    paint(slot.cube, tone)
    // Night growth shines of itself (KJ, 30 Nov: two nights without seeing one: a small dull block in the dark).
    if (glow) Material.setPbrMaterial(slot.cube, { albedoColor: tone, emissiveColor: Color3.create(tone.r, tone.g, tone.b), emissiveIntensity: 2.2, roughness: 1, metallic: 0 })
    clearShrink(slot.cube)
  }
}

function refresh() {
  const shown = visible()
  slots.forEach((slot, i) => {
    const p = shown[i]
    if (!p) {
      Transform.getMutable(slot.e).position = v(0, HIDDEN_Y, 0)
      pointerEventsSystem.removeOnPointerDown(slot.e)
      slot.id = ''
      return
    }
    const item = items.find((x) => x.id === p.sampleId)
    Transform.getMutable(slot.e).position = v(p.position.x, SLOT_Y, p.position.z)
    const tone = hexToColor(item?.color ?? '#9a8f6a')
    drawPatch(slot, p.sampleId, tone)
    slot.id = p.id
    pointerEventsSystem.removeOnPointerDown(slot.e)
    pointerEventsSystem.onPointerDown(
      { entity: slot.e, opts: { button: InputAction.IA_POINTER, hoverText: lensOn() ? `Pick ${item?.name ?? 'bait'}` : 'Pick bait', maxDistance: REACH_M, showFeedback: true } },
      oncePerTap(() => {
        if (taken.has(p.id)) return
        if (carriedCount() >= carryLimit()) {
          return refuse('Satchel full: empty it to make space.')
        }
        const color = hexToColor(item?.color ?? '#9a8f6a')
        holdNotices()
        if (!sendIntent({ type: 'collectForage', pickupId: p.id, itemId: p.sampleId }, p)) {
          releaseHeldNotices()
          return playSound('error')
        }
        const notices = releaseHeldNotices()
        taken.set(p.id, Date.now())
        held.set(p.id, p)
        fxBurst('pick', p.position.x, SLOT_Y, p.position.z, color) // a little puff where it is
        refresh()
        startGrab({ at: p.position, color, item: p.sampleId, notices, land: () => land(p) })
      })
    )
  })
}

export function initForage() {
  addFinds(() => visible().map((p) => ({ id: p.id, itemId: p.sampleId, x: p.position.x, z: p.position.z })), refresh)
  // Patches glint softly in the item's own colour (fx.ts hands the emitters to the nearest ones).
  addAmbientSource(() =>
    visible().map((p) => {
      const c = hexToColor(items.find((x) => x.id === p.sampleId)?.color ?? '#9a8f6a')
      return { x: p.position.x, y: 0.5, z: p.position.z, kind: 'forage' as const, color: Color4.create(Math.min(1, c.r * 0.5 + 0.5), Math.min(1, c.g * 0.5 + 0.5), Math.min(1, c.b * 0.5 + 0.5), 1), radius: 0.5 }
    })
  )
  for (let i = 0; i < POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0), scale: v(1, 1, 1) })
    MeshCollider.setBox(e, [ColliderLayer.CL_POINTER]) // pointer only: you walk through it
    const cube = engine.addEntity()
    Transform.create(cube, { parent: e, position: v(0, CUBE_Y, 0), scale: CUBE_SCALE, rotation: CUBE_TURN })
    setGreyboxShape(cube, 'box')
    slots.push({ e, cube, model: newModelEntity(e), id: '' })
  }
  // A patch that has run out its time goes quiet on this client too, without waiting for the server's next list.
  let acc = 0
  engine.addSystem((dt: number) => {
    acc += dt
    if (acc < 2) return
    acc = 0
    if (slots.some((s) => s.id !== '' && !visible().some((p) => p.id === s.id))) refresh()
  })
  void Color4
}
