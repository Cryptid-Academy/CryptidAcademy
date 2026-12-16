// The commissions board (KJ, 17 Nov): a second board in the hall, opposite the weekly quest board, holding the player's
// open commissions (shared/data/commissions.json) as the Commissions tab lists them. Leather frame, paper sheet, ink
// text, as the quest board; tapping it opens the Quests page on the Commissions tab. Position and size: layout.json
// commissionsBoard. The sheet faces local -z and layout yawDeg turns it to face the spawn (a first guess, +45 as the quest
// board is -45: check it faces the corridor).
import { shownCommissions } from '../../../shared/commissions'
import { ColliderLayer, engine, Entity, InputAction, pointerEventsSystem, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { commissionById } from '../../../shared/commissions'
import { site } from '../../../shared/layout'
import { paint, setGreyboxShape } from '../greybox'
import { client, oncePerTap, playerXZ } from '../state'
import { highlightAt } from '../highlight'
import { openCommissions } from '../ui/quests'
import { BOARD, CREAM } from '../ui/kit'

const v = Vector3.create
const INK = CREAM // on the dark BOARD sheet (KJ, 2 Dec)
const REACH_M = 5

// A finished commission lights its board for a while, so the player knows where the reward is.
let glowUntil = 0
export const pointToCommissions = (ms: number) => (glowUntil = Date.now() + ms)
let text: Entity | null = null
let shown = ''

function lines(): string {
  const open = shownCommissions(client.record)
  if (open.length === 0) return 'No commissions yet.\nCome back soon.'
  return open
    .map((o) => {
      const c = commissionById(o.id)
      if (!c) return ''
      return `${c.text}  (${o.completedAt !== null ? 'done! claim it' : `${Math.min(o.count, c.count)}/${c.count}`})`
    })
    .filter((s) => s !== '')
    .join('\n\n')
}

function refresh() {
  if (text === null) return
  const next = lines()
  if (next === shown) return
  shown = next
  TextShape.getMutable(text).text = next
}

export function initCommissionsBoard() {
  const at = site.commissionsBoard
  if (!at) return
  engine.addSystem(() => {
    if (Date.now() > glowUntil) return
    const me = playerXZ()
    if (me && Math.hypot(me.x - at.x, me.z - at.z) < REACH_M) glowUntil = 0 // arrived
    else highlightAt(at.x, 0, at.z, 1.8)
  })
  const y = at.y ?? 1.2
  const h = at.h ?? 1.6
  const w = at.w ?? 2.4
  const root = engine.addEntity()
  Transform.create(root, { position: v(at.x, 0, at.z), rotation: Quaternion.fromEulerDegrees(0, at.yawDeg ?? 0, 0) })
  const part = (pos: Vector3, scale: Vector3, color: Color4, tap = false) => {
    const e = engine.addEntity()
    Transform.create(e, { parent: root, position: pos, scale })
    setGreyboxShape(e, 'box', tap ? [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS] : undefined)
    paint(e, color)
    return e
  }
  const frame = part(v(0, y, 0), v(w, h, 0.14), Color4.create(0.36, 0.22, 0.13, 1), true)
  part(v(0, y, -0.08), v(w * 0.92, h * 0.9, 0.02), BOARD)
  part(v(0, y + h * 0.5 - 0.08, -0.09), v(w * 0.92, 0.07, 0.02), Color4.create(0.78, 0.6, 0.2, 1))
  const k = h / 3.6
  const label = (yy: number, size: number, align: TextAlignMode) => {
    const e = engine.addEntity()
    Transform.create(e, { parent: root, position: v(0, yy, -0.1) })
    TextShape.create(e, { text: '', fontSize: size * k, textColor: INK, textAlign: align, textWrapping: true, width: (w * 0.82) / k })
    return e
  }
  TextShape.getMutable(label(y + h * 0.5 - 0.5 * k, 2.4, TextAlignMode.TAM_MIDDLE_CENTER)).text = 'Commissions'
  text = label(y + h * 0.5 - 0.95 * k, 1.15, TextAlignMode.TAM_TOP_CENTER)
  pointerEventsSystem.onPointerDown({ entity: frame, opts: { button: InputAction.IA_POINTER, hoverText: 'Commissions', maxDistance: REACH_M, showFeedback: true } }, oncePerTap(openCommissions))
  let since = 1
  engine.addSystem((dt: number) => {
    since += dt
    if (since < 0.5) return
    since = 0
    refresh()
  })
  refresh()
}
