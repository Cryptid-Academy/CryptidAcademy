// Small rewards for the eye (KJ, 12 Nov: more gamey): a "!" pops over a wild creature the first time the player comes
// close, and a find's weight counts up over its head. Income and milestones are 2D now (ui/sparkle.tsx; 17 Nov: the
// floating "+15" and the paper confetti did not match the journal look). All pooled and moved from this system's own tick, never a Tween (the explorer writes
// every tweened Transform back each frame; see onboarding.ts).
import { Billboard, BillboardMode, engine, Entity, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { PlayerRecord, Rarity, Spawn } from '../../shared/types'
import { playSound } from './sfx'
import { isHiding, wildCreatures } from './creatures/creatures'
import { HIDDEN_Y } from './greybox'
import { playerXZ } from './state'
import { noteGain, sparkleBurst } from './ui/sparkle'

const GOLD = Color4.create(0.98, 0.82, 0.4, 1)
const hidden = Vector3.create(0, HIDDEN_Y, 0)
const ease = (t: number) => 1 - (1 - t) * (1 - t)

// ---------- Floating text: "+15" over the player, "!" over a creature ----------
type Float = { e: Entity; t: number; life: number; rise: number; follow: (() => Vector3 | null) | null; base: Vector3; pop: boolean }
const floats: Float[] = []
let nextFloat = 0

function makeFloat(): Float {
  const e = engine.addEntity()
  Transform.create(e, { position: hidden })
  TextShape.create(e, { text: '', fontSize: 4, textColor: GOLD, outlineWidth: 0.15, outlineColor: Color4.create(0.2, 0.08, 0.1, 1) })
  Billboard.create(e, { billboardMode: BillboardMode.BM_Y })
  return { e, t: 0, life: 0, rise: 0, follow: null, base: hidden, pop: false }
}

function float(text: string, at: Vector3, opts: { life: number; rise: number; size: number; pop?: boolean; follow?: () => Vector3 | null }) {
  const f = floats[nextFloat]
  nextFloat = (nextFloat + 1) % floats.length
  const ts = TextShape.getMutable(f.e)
  ts.text = text
  ts.fontSize = opts.size
  Object.assign(f, { t: 0, life: opts.life, rise: opts.rise, base: at, follow: opts.follow ?? null, pop: opts.pop ?? false })
}

// A big number over a spot, for a countdown (a creature winding up to something): pops and rises over a second.
export function countFloat(text: string, follow: () => Vector3 | null) {
  const at = follow()
  if (at) float(text, at, { life: 0.95, rise: 0.4, size: 9, pop: true, follow })
}

function stepFloats(dt: number) {
  for (const f of floats) {
    if (f.life === 0) continue
    f.t += dt
    if (f.t >= f.life) {
      f.life = 0
      Transform.getMutable(f.e).position = hidden
      continue
    }
    const k = f.t / f.life
    const base = f.follow?.() ?? f.base
    const scale = f.pop ? (k < 0.15 ? 1.4 * (k / 0.15) : k < 0.3 ? 1.4 - 0.4 * ((k - 0.15) / 0.15) : 1) : 1
    const t = Transform.getMutable(f.e)
    t.position = Vector3.create(base.x, base.y + f.rise * ease(k), base.z)
    t.scale = Vector3.create(scale, scale, scale)
    TextShape.getMutable(f.e).textColor = Color4.create(GOLD.r, GOLD.g, GOLD.b, k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1)
  }
}

// ---------- "!" when a wild creature first notices the player ----------
const NOTICE_M = 9
const NOTICE_AGAIN_MS = 45_000
const CREATURE_TOP_M = 3.2
const noticedAt = new Map<string, number>()

function stepNotices() {
  const me = playerXZ()
  if (!me) return
  for (const c of wildCreatures()) {
    if (isHiding(c.id)) continue // hiding: no "!" over something unseen
    if (Math.hypot(c.x - me.x, c.z - me.z) > NOTICE_M) continue
    if (Date.now() - (noticedAt.get(c.id) ?? 0) < NOTICE_AGAIN_MS) continue
    noticedAt.set(c.id, Date.now())
    const where = () => {
      const now = wildCreatures().find((w) => w.id === c.id)
      return now ? Vector3.create(now.x, CREATURE_TOP_M, now.z) : null
    }
    float('!', Vector3.create(c.x, CREATURE_TOP_M, c.z), { life: 1.3, rise: 0.3, size: 7, pop: true, follow: where })
  }
}

// The "!" at once, for a creature that just stepped out of hiding (tracking): it has noticed the player.
export function noticeNow(spawnId: string) {
  noticedAt.set(spawnId, Date.now())
  const where = () => {
    const now = wildCreatures().find((w) => w.id === spawnId)
    return now ? Vector3.create(now.x, CREATURE_TOP_M, now.z) : null
  }
  const at = where()
  if (at) float('!', at, { life: 1.3, rise: 0.3, size: 7, pop: true, follow: where })
}

// ---------- The find ----------
// A first rare tier or a new best weight gets confetti and the bell. No words (KJ, 26 Nov): the weight is on the nametag.
// best/tiers: this species' record before this find.
export function findMoment(spawn: Spawn, best: number | null, tiers: Rarity[]) {
  const newBest = best !== null && spawn.weightKg > best
  if (newBest || (!tiers.includes(spawn.rarity) && spawn.rarity !== 'normal')) {
    sparkleBurst()
    playSound('fanfare')
  }
}

// ---------- Hooks ----------
import { heartsOf } from '../../shared/health'
import { wound } from './ui/hurt'
export const celebrate = () => sparkleBurst()

// Called with every record change (a tap's prediction and the server's), from setup.ts.
export function juiceRecord(before: PlayerRecord | null, next: PlayerRecord, milestone: boolean) {
  if (!before) return
  if (heartsOf(next) < heartsOf(before)) wound()
  if (next.guineas !== before.guineas) noteGain(before.guineas, next.guineas)
  if (milestone) sparkleBurst(0.5) // an ordinary achievement: half the glow
}

function update(dt: number) {
  stepFloats(dt)
  stepNotices()
}

export function initJuice() {
  for (let i = 0; i < 6; i++) floats.push(makeFloat())
  engine.addSystem(update)
}
