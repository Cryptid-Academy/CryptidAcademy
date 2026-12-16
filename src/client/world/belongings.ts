// V1 phase 6b: the Dean's belongings lying about the grounds and wilds (shared/data/belongings.json). Each shows only within
// revealM of the player, while not yet found and while its wild is open to them; a tap within reach gathers it (the server decides).
import { features } from '../../../shared/features'
import { isOpen } from '../../../shared/features'
import { ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { belongingsConfig, foundBelongings } from '../../../shared/belongings'
import { gateText, lockedWildAt, wildsConfig } from '../../../shared/wilds'
import { room } from '../../shared/messages'
import { hexToColor, HIDDEN_Y, paint, setGreyboxShape } from '../greybox'
import { playSound } from '../sfx'
import { client, oncePerTap, playerXZ, refuse } from '../state'

const v = Vector3.create
const slots = new Map<string, { e: Entity; shown: boolean }>()
const sending = new Map<string, number>()
let acc = 0

function tick(dt: number) {
  acc += dt
  if (acc < 0.5) return
  acc = 0
  const me = playerXZ()
  const found = foundBelongings(client.record)
  for (const b of belongingsConfig.items) {
    const slot = slots.get(b.id)
    if (!slot) continue
    const visible = !!me && isOpen(client.record, 'belongings') && !found.includes(b.id) && !lockedWildAt(client.record, b.spot[0], b.spot[1]) && Math.hypot(b.spot[0] - me.x, b.spot[1] - me.z) <= belongingsConfig.revealM
    if (visible === slot.shown) continue
    slot.shown = visible
    Transform.getMutable(slot.e).position = visible ? v(b.spot[0], 0.3, b.spot[1]) : v(0, HIDDEN_Y, 0)
  }
}

export function initBelongings() {
  if (!features.on.belongings) return
  for (const b of belongingsConfig.items) {
    const e = engine.addEntity()
    Transform.create(e, { position: v(0, HIDDEN_Y, 0), scale: v(0.4, 0.3, 0.4), rotation: Quaternion.fromEulerDegrees(0, 35, 0) })
    setGreyboxShape(e, 'box', [ColliderLayer.CL_POINTER])
    MeshCollider.setBox(e, [ColliderLayer.CL_POINTER])
    paint(e, hexToColor(b.color))
    pointerEventsSystem.onPointerDown(
      { entity: e, opts: { button: InputAction.IA_POINTER, hoverText: `Pick up ${b.name}`, maxDistance: belongingsConfig.reachM + 1, showFeedback: true } },
      oncePerTap(() => {
        const closed = client.record ? lockedWildAt(client.record, b.spot[0], b.spot[1]) : null
        if (closed) return refuse(gateText(wildsConfig.gates.refused, closed))
        if (Date.now() - (sending.get(b.id) ?? 0) < 1500) return
        sending.set(b.id, Date.now())
        playSound('rummage')
        room.send('findBelonging', { id: b.id })
      })
    )
    slots.set(b.id, { e, shown: false })
  }
  engine.addSystem(tick)
}
