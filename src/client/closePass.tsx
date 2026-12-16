// The close pass (KJ, 27 Nov: "pass a really close up silhouette of the creature on the 2d ui so it's like it's in front of our eyes",
// instead of a far shape and a bang): the view dims, the sound of the grounds drops away, something far too big walks across the screen,
// stops, looks out of it, and leaves. All on the screen, over the player's own view. tools/close_pass_art.py and close_pass_sound.py make
// the pictures and the sound; the times below match the sound.
import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { playSound } from './sfx'

const ATLAS = 'assets/scene/Images/closePass.png'
const EYE = 'assets/scene/Images/closePassEye.png'
export const CLOSE_PASS_IMAGES = [ATLAS, EYE]
const COLS = 4
const ROWS = 3
const WALK_FRAMES = 8
const LOOK_FRAME = 8
const FRAME_MS = 150
const STEP_MS = 575 // between footfalls: the figure dips with each

const IN_AT = 1900 // it comes into view
const STOP_AT = 3900 // standing in the middle
const LEAVE_AT = 4850
const GONE_AT = 6300
const DONE_AT = 7200
const EYES: [number, number] = [4200, 4780]
const BLINK: [number, number] = [4440, 4620]
const LID_MS = 90 // to open or shut
// In the look frame, as shares of the picture: where the model's own eyes are, and their width (printed by tools/close_pass_art.py).
const EYES_AT: [number, number][] = [[0.5174, 0.2499], [0.5792, 0.2505]]
const EYE_W = 0.0178
const FACE_X = (EYES_AT[0][0] + EYES_AT[1][0]) / 2 // it stops with its face, not the picture, in the middle
const EYE_BOX = EYE_W * 2.3 // the eye picture: the iris fills its middle half, a little larger than life, the rest is glow

const SIZE = 2.4 // the picture's height, in screen heights: head and shoulders fill the view (KJ, 27 Nov: closer)
const EYE_SCREEN_Y = 0.34 // where its eyes sit when it looks out
const WALK_TOP = -0.28 // the walking frames' top edge, in screen heights: the head stays under the top bar

let run: { at: number; done: () => void } | null = null
export const closePassOn = () => run !== null

export function startClosePass(done: () => void) {
  run = { at: Date.now(), done }
  playSound('closePass')
}

const ramp = (t: number, from: number, to: number) => Math.max(0, Math.min(1, (t - from) / (to - from)))
const ease = (v: number) => v * v * (3 - 2 * v)

// How loud the grounds are (ambience.ts): they fall silent for the pass and come back after it.
export function groundsLevel(): number {
  if (!run) return 1
  const t = Date.now() - run.at
  return Math.max(1 - ramp(t, 0, 700), ramp(t, GONE_AT, DONE_AT + 600))
}

engine.addSystem(() => {
  if (!run || Date.now() - run.at < DONE_AT) return
  const done = run.done
  run = null
  done()
})

const pct = (v: number): `${number}%` => `${Math.round(v * 10000) / 100}%`

export function ClosePassLayer() {
  if (!run) return null
  const t = Date.now() - run.at
  const canvas = UiCanvasInformation.getOrNull(engine.RootEntity)
  const aspect = canvas && canvas.width > 0 ? canvas.height / canvas.width : 9 / 16
  const dim = ease(ramp(t, 0, 1500)) * (1 - ease(ramp(t, GONE_AT, DONE_AT)))
  const w = SIZE * aspect // the picture's width as a share of the screen's
  const middle = 0.5 - FACE_X * w
  const walking = (t >= IN_AT && t < STOP_AT) || (t >= LEAVE_AT && t < GONE_AT)
  const x = t < STOP_AT ? -w + ease(ramp(t, IN_AT, STOP_AT)) * (middle + w) : t < LEAVE_AT ? middle : middle + Math.pow(ramp(t, LEAVE_AT, GONE_AT), 1.6) * (1 - middle)
  const dip = walking ? Math.abs(Math.sin(((t - IN_AT) / STEP_MS) * Math.PI)) * 0.035 : Math.sin(t / 330) * 0.006 // standing: it breathes
  const looking = t >= STOP_AT && t < LEAVE_AT
  const frame = looking ? LOOK_FRAME : Math.floor(t / FRAME_MS) % WALK_FRAMES
  const u0 = (frame % COLS) / COLS
  const u1 = u0 + 1 / COLS
  const v1 = 1 - Math.floor(frame / COLS) / ROWS
  const v0 = v1 - 1 / ROWS
  const half = (BLINK[1] - BLINK[0]) / 2
  const blink = Math.max(0, 1 - Math.abs(t - BLINK[0] - half) / half)
  const open = looking ? Math.min(ramp(t, EYES[0], EYES[0] + LID_MS), 1 - ramp(t, EYES[1] - LID_MS, EYES[1]), 1 - blink) : 0
  const top = looking ? EYE_SCREEN_Y - EYES_AT[0][1] * SIZE : WALK_TOP
  const bar = (edge: 'top' | 'bottom', h: number) => <UiEntity uiTransform={{ positionType: 'absolute', position: edge === 'top' ? { top: 0, left: 0 } : { bottom: 0, left: 0 }, width: '100%', height: pct(h * dim) }} uiBackground={{ color: Color4.create(0.02, 0.01, 0.01, 1) }} />
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', overflow: 'hidden', pointerFilter: 'none' }} uiBackground={{ color: Color4.create(0.04, 0.03, 0.02, 0.42 * dim) }}>
      {t >= IN_AT && t < GONE_AT && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: pct(top + dip), left: pct(x) }, width: pct(w), height: pct(SIZE) }} uiBackground={{ textureMode: 'stretch', texture: { src: ATLAS, wrapMode: 'clamp' }, uvs: [u0, v0, u0, v1, u1, v1, u1, v0] }}>
          {open > 0.05 &&
            EYES_AT.map(([ex, ey], n) => (
              <UiEntity key={`eye${n}`} uiTransform={{ positionType: 'absolute', position: { top: pct(ey - (EYE_BOX * open) / 2), left: pct(ex - EYE_BOX / 2) }, width: pct(EYE_BOX), height: pct(EYE_BOX * open) }} uiBackground={{ textureMode: 'stretch', texture: { src: EYE, wrapMode: 'clamp' } }} />
            ))}
        </UiEntity>
      )}
      {bar('top', 0.08)}
      {bar('bottom', 0.12)}
    </UiEntity>
  )
}
