// DEMO (admin only): a skill check where the player traces an outline with the cursor or a finger to make a sketch.
// Not wired into the game. It exists to answer two questions on a real desktop and a real phone: does a held drag over UI cells
// report "enter" events fast enough to follow a line, and does a finger produce them at all? The readout under the card shows what
// the client reported, so the answer can be read off the screen. Cells along the outline are hit areas (invisible, bigger than the dots
// drawn on them); entering the next one while pressed inks it. Staying off the line costs steadiness, and the time is shown.
import { freezePlayer, releasePlayer } from '../inputLock'
import { engine, Entity, MainCamera, PrimaryPointerInfo, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import { holdCreature, releaseCreature } from './hold'
import { playKey } from '../sfx'
import { FADED, GOLD, MAROON, pulse, ON_GOLD as ON_PAPER, PAPER, sized, Text } from './kit'

const SIZES = {
  desktop: { w: 420, h: 400, area: 360, hit: 30, dot: 11, step: 20, title: 20, line: 14 },
  // Phones: the SDK reports no finger movement over UI, and an unlocked drag walks the avatar and turns the camera (KJ, 24 Nov, tested twice),
  // so phones tap big dots in order with input locked, until a better input is chosen.
  mobile: { w: 330, h: 330, area: 270, hit: 72, dot: 18, step: 62, title: 16, line: 12 }
}
const INK_LINE = Color4.create(0.17, 0.13, 0.09, 0.95)
const GUIDE = Color4.create(0.42, 0.34, 0.24, 0.45)
const HIT = Color4.create(0, 0, 0, 0.02)

// A creature's head-and-shoulders outline, bottom left to bottom right, in 0..1 of the drawing area.
const OUTLINE: [number, number][] = [[0.14, 0.95], [0.1, 0.62], [0.2, 0.44], [0.33, 0.35], [0.29, 0.2], [0.38, 0.07], [0.5, 0.03], [0.62, 0.07], [0.71, 0.2], [0.67, 0.35], [0.8, 0.44], [0.9, 0.62], [0.86, 0.95]]

function chaikin(pts: [number, number][], rounds: number): [number, number][] {
  let p = pts
  for (let r = 0; r < rounds; r++) {
    const out: [number, number][] = [p[0]]
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i]
      const b = p[i + 1]
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75])
    }
    out.push(p[p.length - 1])
    p = out
  }
  return p
}
// Evenly spaced points along the smoothed outline, `gap` pixels apart in an area of `size` pixels.
function resample(size: number, gap: number): { x: number; y: number }[] {
  const poly = chaikin(OUTLINE, 3).map(([x, y]) => ({ x: x * size, y: y * size }))
  const out = [poly[0]]
  let carry = 0
  for (let i = 1; i < poly.length; i++) {
    let a = poly[i - 1]
    const b = poly[i]
    let seg = Math.hypot(b.x - a.x, b.y - a.y)
    while (carry + seg >= gap) {
      const t = (gap - carry) / seg
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      out.push(a)
      seg = Math.hypot(b.x - a.x, b.y - a.y)
      carry = 0
    }
    carry += seg
  }
  return out
}

// ---------- Phones: "Strike the Key" (KJ, 25 Nov: the tap-the-dot version felt like typing into a journal) ----------
// The same sketch, typeset on the Librarian's typewriter: the outline is a row of glyphs (/ \\ | _ ( ) ...) with a face (o o =) inside, and
// each tap on the big key strikes the next one onto the sheet, to a gentle beat (a ring closes on the glyph). On the beat is a clean
// dark strike, near it a fainter one, off it a smudge. No fail state: the sheet always finishes; the grade only shows how clean it was.
const BEAT_MS = 560
const PERFECT_MS = 150
const GOOD_MS = 320
const GRADE_VALUE = { perfect: 1, good: 0.6, smudge: 0.25 }
type Grade = keyof typeof GRADE_VALUE
const grades: Grade[] = []
type Glyph = { x: number; y: number; ch: string }
// Glyph by the line's local direction, then the face. Positions are in the drawing area (px).
function typeCells(size: number): Glyph[] {
  const pts = resample(size, Math.max(24, Math.round(size * 0.11)))
  const out: Glyph[] = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI // 0 = right, 90 = down
    const m = Math.abs(ang)
    const ch = m < 25 || m > 155 ? '_' : m > 65 && m < 115 ? '|' : (dx > 0) === (dy < 0) ? '/' : '\\'
    return { x: p.x, y: p.y, ch }
  })
  out.push({ x: size * 0.4, y: size * 0.3, ch: 'o' }, { x: size * 0.6, y: size * 0.3, ch: 'o' }, { x: size * 0.5, y: size * 0.46, ch: '=' })
  return out
}
function strike(total: number) {
  if (endedAt > 0 || next >= total) return
  const now = Date.now()
  let g: Grade = 'perfect'
  if (startedAt === 0) startedAt = now // the first strike sets the beat
  else {
    const off = Math.abs(now - (startedAt + next * BEAT_MS))
    g = off <= PERFECT_MS ? 'perfect' : off <= GOOD_MS ? 'good' : 'smudge'
  }
  grades[next] = g
  playKey(g, next)
  next++
  if (next >= total) endedAt = now
}
// A glyph whose beat has passed unstruck is smudged and the carriage moves on.
function missed(total: number) {
  const now = Date.now()
  while (startedAt > 0 && endedAt === 0 && next < total && now > startedAt + next * BEAT_MS + GOOD_MS) {
    grades[next] = 'smudge'
    next++
    if (next >= total) endedAt = now
  }
}
const gradeWord = (total: number) => {
  const mean = grades.reduce((a, g) => a + GRADE_VALUE[g], 0) / Math.max(1, total)
  return mean >= 0.85 ? 'Vivid' : mean >= 0.6 ? 'Clear' : 'Faded'
}

let open = false
let next = 0 // index of the next cell to ink
let pressed = false
let off = false // pointer is over the card's background, not on the line
let offMs = 0
let lastTick = 0
let startedAt = 0
let endedAt = 0
let skips = 0
const diag = { enters: 0, downs: 0, ups: 0, lastEnterAt: 0, gaps: [] as number[] }

export const tracing = () => open
// While the card is up the avatar stands still (KJ, 24 Nov: on a phone the drag also moved the joystick, and the avatar walked off before the line was drawn).
// The camera is pinned too (KJ, 24 Nov: the same drag turned the camera): a virtual camera parked where the real one is takes over for the
// card's lifetime, so a touch-drag cannot swing the view, and it is handed back on release.
let holdCam: Entity | null = null
function lock() {
  freezePlayer('trace')
  if (holdCam) return
  const cam = Transform.getOrNull(engine.CameraEntity)
  if (!cam) return
  holdCam = engine.addEntity()
  Transform.create(holdCam, { position: cam.position, rotation: cam.rotation })
  VirtualCamera.create(holdCam, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: holdCam as unknown as number })
}
function unlock() {
  releasePlayer('trace')
  if (!holdCam) return
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
  engine.removeEntity(holdCam)
  holdCam = null
}
// The real sketch (KJ, 24 Nov: the card only played an animation): the player traces the outline; finishing, or "Quick sketch", calls onDone.
let game: { name: string; onDone: () => void } | null = null
let openedAt = 0
export function startTrace(name: string, onDone: () => void, spawnId?: string) {
  if (open) return
  if (spawnId) holdCreature(spawnId) // it stands still while it is drawn
  game = { name, onDone }
  openedAt = Date.now()
  open = true
  lock()
  reset()
}
function finishGame(sketch: boolean) {
  const g = game
  open = false
  game = null
  unlock()
  if (sketch) g?.onDone() // the sketch is sent while it is still held,
  releaseCreature() // then it is let go
}
export function toggleTrace() {
  game = null
  open = !open
  if (open) {
    lock()
    reset()
  } else unlock()
}
function reset() {
  next = 0
  grades.length = 0
  pressed = false
  off = false
  offMs = 0
  startedAt = 0
  endedAt = 0
  skips = 0
  lastTick = Date.now()
  diag.enters = diag.downs = diag.ups = 0
  diag.gaps = []
}

function accrue() {
  const now = Date.now()
  if (pressed && off && startedAt > 0 && endedAt === 0) offMs += now - lastTick
  lastTick = now
}
function enterCell(i: number, total: number) {
  accrue()
  const now = Date.now()
  if (diag.lastEnterAt > 0) diag.gaps = [...diag.gaps.slice(-19), now - diag.lastEnterAt]
  diag.lastEnterAt = now
  diag.enters++
  off = false
  if (!pressed || endedAt > 0) return
  if (i >= next && i <= next + 3) {
    if (startedAt === 0) startedAt = now
    skips += i - next // cutting a corner by a cell or two is forgiven but counted
    next = i + 1
    if (next >= total) endedAt = now
  }
}
const down = () => {
  accrue()
  pressed = true
  diag.downs++
}
const up = () => {
  accrue()
  pressed = false
  diag.ups++
}

export function TraceDemo() {
  if (!open) return null
  const S = sized(SIZES)
  const cells = resample(S.area, S.step)
  const gameMode = game !== null
  const tapMode = gameMode && isMobile() // phones: tap the glowing dot, one at a time; desktop drags along the outline (KJ, 25 Nov)
  const done = endedAt > 0
  accrue()
  const secs = startedAt > 0 ? ((done ? endedAt : Date.now()) - startedAt) / 1000 : 0
  const steady = startedAt > 0 ? Math.max(0, Math.round(100 - (offMs / Math.max(1, secs * 1000)) * 100 - skips * 1.5)) : 100
  const ptr = PrimaryPointerInfo.getOrNull(engine.RootEntity)
  const med = diag.gaps.length > 0 ? [...diag.gaps].sort((a, b) => a - b)[Math.floor(diag.gaps.length / 2)] : 0
  if (game && !done && Date.now() - openedAt > 45000) {
    finishGame(false) // never hold the avatar still for long: an abandoned card lets go
    return null
  }
  if (game && done && Date.now() - endedAt > 1100) {
    finishGame(true)
    return null
  }
  if (tapMode) return TypewriterCard(S)
  const status = tapMode ? (done ? 'Clean sketch!' : 'Tap the glowing dot') : done ? `Sketch finished: steadiness ${steady}%, ${secs.toFixed(1)} s` : startedAt > 0 ? `Tracing... ${Math.round((next / cells.length) * 100)}%` : (isMobile() ? 'Tap the dots, left foot first' : 'Press at the left foot and drag along the line')
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.35) }} onMouseDown={down} onMouseUp={up}>
      <UiEntity uiTransform={{ width: S.w, height: S.h, flexDirection: 'column', alignItems: 'center', padding: 12, borderRadius: 6, borderWidth: 2, borderColor: FADED }} uiBackground={{ color: PAPER }}>
        <Text value={game ? `Sketch the ${game.name}` : 'Trace the outline (demo)'} size={S.title} color={ON_PAPER} height={S.title + 8} align="middle-center" />
        <UiEntity
          uiTransform={{ width: S.area, height: S.area, flexShrink: 0 }}
          onMouseEnter={() => {
            accrue()
            off = true
          }}
          onMouseDown={down}
          onMouseUp={up}
        >
          {cells.map((c, i) => (
            <UiEntity
              key={`tc${i}`}
              uiTransform={{ positionType: 'absolute', position: { left: Math.round(c.x - S.hit / 2), top: Math.round(c.y - S.hit / 2) }, width: S.hit, height: S.hit, alignItems: 'center', justifyContent: 'center' }}
              uiBackground={{ color: HIT }}
              onMouseEnter={() => enterCell(i, cells.length)}
              onMouseDown={() => {
                down()
                enterCell(i, cells.length) // a tap on the next cell counts too (a finger that only reports touches)
              }}
              onMouseUp={up}
            >
              <UiEntity uiTransform={{ width: tapMode && i === next ? S.dot * 2 : i < next ? S.dot + 3 : tapMode ? 8 : S.dot, height: tapMode && i === next ? S.dot * 2 : i < next ? S.dot + 3 : tapMode ? 8 : S.dot, borderRadius: S.dot }} uiBackground={{ color: i < next ? INK_LINE : tapMode ? (i === next ? pulse(MAROON, GOLD) : GUIDE) : i === next && isMobile() ? MAROON : GUIDE }} />
            </UiEntity>
          ))}
        </UiEntity>
        <Text value={status} size={S.line} color={ON_PAPER} height={S.line + 8} align="middle-center" />
        <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', margin: { top: 4 }, flexShrink: 0 }}>
          {gameMode ? Btn('Skip drawing', () => finishGame(true)) : Btn('Again', reset)}
          {Btn(gameMode ? 'Cancel' : 'Close', () => (gameMode ? finishGame(false) : ((open = false), unlock())))}
        </UiEntity>
        {!gameMode && <Text value={`enter events ${diag.enters} (median gap ${med} ms), downs ${diag.downs}, ups ${diag.ups}, pointer ${ptr?.pointerType ?? 'none'}`} size={S.line - 3} color={ON_PAPER} height={S.line + 4} align="middle-center" />}
      </UiEntity>
    </UiEntity>
  )
}

function Btn(label: string, run: () => void) {
  return (
    <UiEntity uiTransform={{ width: 110, height: 28, margin: { left: 6, right: 6 }, borderRadius: 5, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: MAROON }} onMouseDown={run}>
      <Text value={label} size={14} color={PAPER} height={22} align="middle-center" />
    </UiEntity>
  )
}

// The phone's typewriter sheet: glyph ghosts, struck glyphs, the ring closing on the next one, the big key.
const INK = Color4.create(0.13, 0.09, 0.06, 1)
const FAINT = Color4.create(0.13, 0.09, 0.06, 0.16)
const PALE = Color4.create(0.13, 0.09, 0.06, 0.62)
const SMUDGE = Color4.create(0.3, 0.25, 0.2, 0.4)
function TypewriterCard(S: { w: number; h: number; area: number; title: number; line: number }) {
  const glyphs = typeCells(S.area)
  const total = glyphs.length
  missed(total)
  const now = Date.now()
  const done = endedAt > 0
  const started = startedAt > 0
  const ring = started && !done ? Math.max(0, Math.min(1.2, (startedAt + next * BEAT_MS - now) / BEAT_MS)) : 1 // 1 = just opened, 0 = on the beat
  const status = done ? `${gradeWord(total)} sketch!` : started ? `${next} of ${total}` : 'Tap the key to begin'
  const G = 26 // glyph box
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.35) }}>
      <UiEntity uiTransform={{ width: S.w, height: S.h + 70, flexDirection: 'column', alignItems: 'center', padding: 10, borderRadius: 6, borderWidth: 2, borderColor: FADED }} uiBackground={{ color: PAPER }}>
        <Text value={game ? `Typeset the ${game.name}` : 'Typeset the sketch'} size={S.title} color={ON_PAPER} height={S.title + 8} align="middle-center" />
        <UiEntity uiTransform={{ width: S.area, height: S.area, flexShrink: 0 }} onMouseDown={() => strike(total)}>
          {glyphs.map((c, i) => {
            const struck = i < next
            const g = grades[i]
            const jx = struck ? ((i * 7) % 5) - 2 : 0 // a struck key lands a hair off, never on a grid
            const jy = struck ? ((i * 11) % 5) - 2 : 0
            const isNext = i === next && !done
            const r = isNext ? Math.round(G * (1 + ring * 1.6)) : 0
            return (
              <UiEntity key={`g${i}`} uiTransform={{ positionType: 'absolute', position: { left: Math.round(c.x - G / 2) + jx, top: Math.round(c.y - G / 2) + jy }, width: G, height: G, alignItems: 'center', justifyContent: 'center' }}>
                {isNext && <UiEntity uiTransform={{ positionType: 'absolute', position: { left: Math.round((G - r) / 2), top: Math.round((G - r) / 2) }, width: r, height: r, borderRadius: r, borderWidth: 2, borderColor: ring < 0.25 ? GOLD : MAROON }} />}
                <Text value={c.ch} size={struck ? 24 : 20} color={struck ? (g === 'perfect' ? INK : g === 'good' ? PALE : SMUDGE) : isNext ? pulse(MAROON, GOLD) : FAINT} height={G} align="middle-center" />
              </UiEntity>
            )
          })}
        </UiEntity>
        <Text value={status} size={S.line + 2} color={ON_PAPER} height={S.line + 10} align="middle-center" />
        <UiEntity uiTransform={{ width: 200, height: 52, margin: { top: 4 }, borderRadius: 8, borderWidth: 3, borderColor: GOLD, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: MAROON }} onMouseDown={() => strike(total)}>
          <Text value={done ? 'Done' : 'STRIKE'} size={22} color={PAPER} height={30} align="middle-center" />
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', margin: { top: 4 }, flexShrink: 0 }}>
          {Btn('Skip drawing', () => finishGame(true))}
          {Btn('Cancel', () => finishGame(false))}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
