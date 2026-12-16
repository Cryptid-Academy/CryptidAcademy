// The brass heirloom compass (KJ, 25 Nov, phone: the 3D one annoyed; a flat one under Current Research would be more useful). A
// picture of a brass pocket compass whose card and needle turn on a spring to keep pointing at world north as the camera turns, a
// small mark at the top showing the way you face, and, while it is out, the heading in words underneath ("NE"). Drawn in the tool row
// (ui/toolRow.tsx) for owners of the Brass compass upgrade. Only the picture turns: the UI cannot rotate an element, so the dial's UV corners are
// rotated about the centre each frame (docs: ui_background, the spinner technique). The turn direction is the one thing to check
// on a device: flip DIAL_SIGN if the needle turns the wrong way.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion } from '@dcl/sdk/math'
import { compassOf } from '../../../shared/upgrades'
import { client } from '../state'
import { sized, Text, GOLD, PANEL, CREAM } from './kit'

const DIAL_SIGN = 1
const SPRING = 40 // pull to north
const DAMP = 5 // low enough that the needle swings past and settles, like a real one
// The picture has transparent padding (the dial fills 80% of it) so the rotating corners never show an edge: dial = the size of the whole picture.
const SIZES = { desktop: { text: 15 }, mobile: { text: 13 } }
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
// The room the heading pill takes under the dial: the tool row keeps it, so nothing below is drawn over the heading.
const PILL_GAP = 2
const pillH = (text: number) => text + 10
export const headingHeight = () => PILL_GAP + pillH(sized(SIZES).text)

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
let ang = 0
let vel = 0
let last = 0
let primed = false

export const ownsCompass = () => !!compassOf(client.record) // admins too: after "New player" it must be gone (KJ, 27 Nov)

const yawNow = () => {
  const cam = Transform.getOrNull(engine.CameraEntity)
  return cam ? Quaternion.toEulerAngles(cam.rotation).y : null
}

export function compassFace(size: number, tint: Color4, heading: boolean) {
  const yaw = yawNow()
  if (yaw === null) return null
  const S = sized(SIZES)
  lively(33) // it turns with the camera
  const now = Date.now()
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
  last = now
  const target = -yaw // north's bearing relative to where you face
  if (!primed) {
    ang = target
    vel = 0
    primed = true
  }
  vel += (SPRING * wrap(target - ang) - DAMP * vel) * dt
  ang += vel * dt
  const a = (DIAL_SIGN * ang * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const rot = (u: number, v: number): [number, number] => [0.5 + (u - 0.5) * c - (v - 0.5) * s, 0.5 + (u - 0.5) * s + (v - 0.5) * c]
  const [x0, y0] = rot(0, 0) // BL, TL, TR, BR
  const [x1, y1] = rot(0, 1)
  const [x2, y2] = rot(1, 1)
  const [x3, y3] = rot(1, 0)
  const point = POINTS[Math.round((((yaw % 360) + 360) % 360) / 45) % 8]
  return (
    <UiEntity uiTransform={{ width: size, alignItems: 'center', flexDirection: 'column', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: size, height: size, alignItems: 'center', flexShrink: 0 }}>
        <UiEntity
          uiTransform={{ width: size, height: size, positionType: 'absolute' }}
          uiBackground={{ textureMode: 'stretch', texture: { src: 'assets/scene/Images/compassDial.png', wrapMode: 'clamp' }, uvs: [x0, y0, x1, y1, x2, y2, x3, y3], color: tint }}
        />
        {/* explicit left: an absolute child ignores the parent's centring on the phone (the mark sat in the corner) */}
        <UiEntity uiTransform={{ width: 8, height: 14, positionType: 'absolute', position: { top: Math.round(size * 0.1) - 4, left: Math.round(size / 2) - 4 } }} uiBackground={{ color: GOLD }} />
      </UiEntity>
      {heading && (
        // A dark pill with light text behind the heading, the HUD's own light-on-dark theme (KJ, 25 Nov): ink on the world was unreadable. Explicit width: text in an auto-width parent collapses.
        <UiEntity uiTransform={{ width: Math.ceil(S.text * 3.4), height: pillH(S.text), margin: { top: PILL_GAP }, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: GOLD }} uiBackground={{ color: PANEL }}>
          <Text value={point} size={S.text} color={CREAM} height={S.text + 8} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}
