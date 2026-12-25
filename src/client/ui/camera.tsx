// The Victorian camera (KJ, 26 Nov: instead of drawing sketches, take a photograph; it reads better across devices). Tapping a creature you can study raises a
// brass viewfinder: the view moves to look at the creature (KJ, 27 Nov: what is in frame is what you photograph, so nothing asks you to turn), you stand
// still, and a focus ring closes on a gold one, like the offer ring. Tap the shutter or press E as the rings meet: 3 stars for the moment, 2 close, 1
// otherwise, never a failure. A flash, a shutter click and the photograph: a sepia Victorian card of that creature in one of its poses
// (shared/photos.ts; art by tools/pose_photos.py) with the stars on its margin, or a colour polaroid in the Sanctuary. Nothing is captured from the screen. Leaving the camera
// is hidden by the brown cover (KJ, 27 Nov: the view was seen snapping back): it closes behind the photograph, the view changes under it, it opens.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { AvatarModifierArea, AvatarModifierType, engine, Entity, InputAction, inputSystem, MainCamera, PointerEventType, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { talkHasKey } from './dialogue'
import { freezePlayer, releasePlayer } from '../inputLock'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { holdCreature, releaseCreature } from './hold'
import { playSeq, playSound } from '../sfx'
import { Polaroid, polaroidHeight } from './polaroid'
import { cardHeight, PhotoCard } from './photocard'
import { flyPrint } from './printflight'
import { photoSrc, poseFor, printsOf, sideSeen } from '../../../shared/photos'
import { PhotoSide } from '../../../shared/types'
import { client } from '../state'
import { coverTo } from './cover'
import { isMobile } from '@dcl/sdk/platform'
import { CREAM, FRAME, GOLD, Icon, INK, ON_GOLD, PAPER, sized, Text } from './kit'

const RING_S = 1.8
const FROM = 2.2
const TO = 0.6
const MEET_S = (RING_S * (FROM - 1)) / (FROM - TO)
const PERFECT_S = 0.12
const GOOD_S = 0.3
const DEAF_S = 0.3
const FOV_DEG = 50
const BACK_PER_M = 2.1 // the camera stands this many creature-heights back from its edge, so it fills about half the picture
const NEAREST_M = 1.4
const RAISE_S = 0.35 // the view glides to the creature
const FLASH_S = 0.35
const POLAROID_S = 2.6
const COVER_MS = 300 // the cover closes
const COVERED_MS = COVER_MS + 80 // surely solid: the view is handed back
const OPEN_AT_MS = COVERED_MS + 600 // the player's own camera has settled
const UNCOVER_MS = 400
const RING_SRC = 'assets/scene/Images/circleRing.png'
const SIZES = {
  desktop: { ring: 120, bracket: 70, bar: 6, shutter: 74, card: 230 },
  mobile: { ring: 96, bracket: 46, bar: 5, shutter: 64, card: 180 }
}

type Print = { src: string; caption: string; saved: () => boolean } // an album polaroid in place of the sepia card
type Shot = { print?: Print; creature: string; height: number; radius: number; at: () => { x: number; z: number } | null; spawnId: string | null; startedAt: number; shutAt: number; leaveAt: number; stars: number; card: string; saved: () => boolean; onDone: (stars: number, pose: string, side?: PhotoSide) => void; open: () => boolean; clip: () => string; heading: () => number; pose: string }
let shot: Shot | null = null
export const shooting = () => shot !== null
// Whether a wild creature may be seen now: during a photograph only its subject is, so nothing walks into the picture.
export const inPicture = (spawnId: string) => !close && (!shot || shot.spawnId === spawnId)
// Whether this wild creature is being photographed: it holds still, facing as it was, so the print is what you framed.
export const sitting = (spawnId: string) => shot?.spawnId === spawnId
// What the shutter would catch now: the pose, and the side of it the camera is on.
function caught(s: Shot): { pose: string; side: PhotoSide | undefined } {
  const side = view ? sideSeen((Math.atan2(view.dx, view.dz) * 180) / Math.PI, s.heading()) : undefined
  return { pose: poseFor(s.creature, s.clip()), side }
}

// subject: how tall it stands and how far its edge is from its middle, in metres, to frame it.
export function startShot(creature: string, spawnId: string | null, subject: { height: number; radius: number }, at: () => { x: number; z: number } | null, open: () => boolean, onDone: (stars: number, pose: string, side?: PhotoSide) => void, print?: Print, clip: () => string = () => '', heading: () => number = () => 0) {
  if (shot) return
  shot = { print, creature, spawnId, ...subject, at, open, onDone, startedAt: Date.now(), shutAt: 0, leaveAt: 0, stars: 0, card: '', pose: '', clip, heading, saved: print?.saved ?? (() => false) }
  if (spawnId) holdCreature(spawnId) // it stands still for its portrait
  raise(shot)
  playSound('clickD')
}
// Put the camera down: cover first. shooting() stays true until the view is back, so nothing else starts and the screen stays clear.
function end() {
  if (!shot || shot.leaveAt > 0) return
  shot.leaveAt = Date.now()
  coverTo(1, COVER_MS)
}
function leave(s: Shot) {
  const since = Date.now() - s.leaveAt
  if (view && since >= COVERED_MS) {
    releaseCreature()
    lower()
  }
  if (since >= OPEN_AT_MS) {
    shot = null
    if (s.shutAt > 0) flyPrint({ creature: s.creature, src: s.print?.src ?? s.card, stars: s.stars, album: !!s.print, caption: s.print?.caption ?? '', saved: s.saved }) // off to the field guide
    coverTo(0, UNCOVER_MS)
  }
}

// The view through the camera: a virtual camera between the creature and the scholar, looking at it. While it is up the scholar stands still
// and avatars right beside them are hidden, so nobody's back fills the picture.
let view: { cam: Entity; target: Entity; hide: Entity; dx: number; dz: number } | null = null
function raise(s: Shot) {
  const at = s.at()
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!at || !me) return
  const away = Math.hypot(me.x - at.x, me.z - at.z)
  const [dx, dz] = away > 0.1 ? [(me.x - at.x) / away, (me.z - at.z) / away] : [0, -1]
  view = { cam: engine.addEntity(), target: engine.addEntity(), hide: engine.addEntity(), dx, dz }
  Transform.create(view.target)
  Transform.create(view.cam)
  aim(s)
  show(view)
  freezePlayer('camera')
}
function aim(s: Shot) {
  const at = s.at()
  if (!view || !at) return
  const back = s.radius + Math.max(NEAREST_M, s.height * BACK_PER_M)
  Transform.getMutable(view.target).position = Vector3.create(at.x, s.height * 0.45, at.z)
  Transform.getMutable(view.cam).position = Vector3.create(at.x + view.dx * back, Math.max(0.6, s.height * 0.65), at.z + view.dz * back)
}
function lower() {
  if (!view) return
  // hand back only if nothing else has taken the camera over in the meantime
  if (MainCamera.getOrNull(engine.CameraEntity)?.virtualCameraEntity === (view.cam as unknown as number)) {
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
    releasePlayer('camera')
  }
  for (const e of [view.cam, view.target, view.hide]) engine.removeEntity(e)
  view = null
}

// A close look at something that is not photographed (a resident about to be let go): the same view, framed clear of the dialogue box, which
// fills the lower part of the screen. dir: from the thing toward the camera. tall: everything to be seen, its arrow included.
const CLOSE = { desktop: { back: 2.1, up: 0.38 }, mobile: { back: 2.8, up: 0.5 } } // up: how far above the middle it stands, as a share of half the picture
let close = false
export function closeUp(at: { x: number; z: number }, dir: { x: number; z: number }, tall: number, radius: number) {
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (shot || view || !me) return
  close = true
  const { back, up } = isMobile() ? CLOSE.mobile : CLOSE.desktop
  const far = radius + tall * back
  const y = Math.max(0.8, tall * 0.45)
  const pitch = Math.atan((tall / 2 - y) / far) - (up * FOV_DEG * Math.PI) / 360
  view = { cam: engine.addEntity(), target: engine.addEntity(), hide: engine.addEntity(), dx: dir.x, dz: dir.z }
  Transform.create(view.target, { position: Vector3.create(at.x, y + far * Math.tan(pitch), at.z) })
  Transform.create(view.cam, { position: Vector3.create(at.x + dir.x * far, y, at.z + dir.z * far) })
  show(view)
  freezePlayer('closeUp')
}
export function endCloseUp() {
  if (!close) return
  close = false
  lower()
  releasePlayer('closeUp') // whatever took the view meanwhile, the hold is ours to give back
}
function show(v: NonNullable<typeof view>) {
  VirtualCamera.create(v.cam, { lookAtEntity: v.target as unknown as number, fov: FOV_DEG, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(RAISE_S) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: v.cam as unknown as number })
  Transform.create(v.hide, { position: Vector3.clone(Transform.get(engine.PlayerEntity).position) })
  AvatarModifierArea.create(v.hide, { area: Vector3.create(3, 5, 3), modifiers: [AvatarModifierType.AMT_HIDE_AVATARS], excludeIds: [] })
}

function press() {
  const s = shot
  if (!s || s.shutAt > 0 || s.leaveAt > 0) return
  const t = (Date.now() - s.startedAt) / 1000
  if (t < DEAF_S) return
  const miss = Math.abs(t - MEET_S)
  s.stars = miss <= PERFECT_S ? 3 : miss <= GOOD_S ? 2 : 1
  s.shutAt = Date.now()
  const { pose, side } = caught(s)
  if (!s.print) {
    // The print shows what it is doing at this moment, from where you stand (shared/photos.ts).
    s.pose = pose
    const stars = s.stars
    s.card = photoSrc(s.creature, pose, side)
    s.saved = () => printsOf(client.record, s.creature).some((p) => p.pose === pose && p.stars >= stars)
  }
  playSeq([['flash', 0], ['crinkle', 550]]) // the shutter, then the print sliding out (KJ, 11 Dec: asmr)
  s.onDone(s.stars, s.pose, s.print ? undefined : side) // sent at once; the polaroid is only the show
}

function step() {
  const s = shot
  if (!s) return
  if (s.leaveAt > 0) return leave(s)
  if (s.shutAt > 0) {
    if (Date.now() - s.shutAt > (FLASH_S + POLAROID_S) * 1000) end()
    return
  }
  if (!s.open()) return end()
  aim(s)
  if (!talkHasKey() && inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) press()
  else if ((Date.now() - s.startedAt) / 1000 > RING_S + 0.15) s.startedAt = Date.now() // the rings run again, for as long as you like
}

// Both rings are placed from the same square's centre (KJ, 26 Nov: they did not line up).
const ring = (box: number, size: number, color: Color4) => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { left: Math.round((box - size) / 2), top: Math.round((box - size) / 2) }, width: size, height: size }} uiBackground={{ textureMode: 'stretch', texture: { src: RING_SRC }, color }} />
)
// A box of this size in the middle of the screen, placed by hand: phones do not centre absolute children.
const middle = (w: number, h: number) => ({ positionType: 'absolute' as const, position: { left: '50%' as const, top: '50%' as const }, margin: { left: -Math.round(w / 2), top: -Math.round(h / 2) }, width: w, height: h })

export function CameraOverlay() {
  const s = shot
  if (!s) return null
  const S = sized(SIZES)
  const shut = s.shutAt > 0
  const aiming = !shut && s.leaveAt === 0
  const since = shut ? (Date.now() - s.shutAt) / 1000 : 0
  const t = Math.min(RING_S, (Date.now() - s.startedAt) / 1000)
  const outer = Math.round(S.ring * (FROM + (TO - FROM) * (t / RING_S)))
  const close = Math.abs(t - MEET_S) <= GOOD_S
  const bracket = (key: string, pos: { top?: `${number}%`; bottom?: `${number}%`; left?: `${number}%`; right?: `${number}%` }) => (
    <UiEntity key={key} uiTransform={{ positionType: 'absolute', position: pos, width: S.bracket, height: S.bracket }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: pos.top ? 0 : undefined, bottom: pos.bottom ? 0 : undefined, left: 0 }, width: S.bracket, height: S.bar }} uiBackground={{ color: PAPER }} />
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: pos.left ? 0 : undefined, right: pos.right ? 0 : undefined }, width: S.bar, height: S.bracket }} uiBackground={{ color: PAPER }} />
    </UiEntity>
  )
  const flash = shut && since < FLASH_S ? 1 - since / FLASH_S : 0
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}>
      {/* The print it would be, asked for ahead so it shows the moment it is taken. */}
      {aiming && !s.print && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: -4 }, width: 1, height: 1 }} uiBackground={{ textureMode: 'stretch', texture: { src: photoSrc(s.creature, caught(s).pose, caught(s).side) } }} />}
      {aiming && bracket('tl', { top: '14%', left: '14%' })}
      {aiming && bracket('tr', { top: '14%', right: '14%' })}
      {aiming && bracket('bl', { bottom: '14%', left: '14%' })}
      {aiming && bracket('br', { bottom: '14%', right: '14%' })}
      {aiming && (
        <UiEntity uiTransform={middle(S.ring, S.ring)}>
          {ring(S.ring, S.ring, close ? GOLD : Color4.create(1, 0.85, 0.4, 0.6))}
          {ring(S.ring, outer, close ? GOLD : PAPER)}
        </UiEntity>
      )}
      {aiming && !isMobile() && (
        // Desktop: the E keycap beside the shutter, as on the Photograph chip (KJ, 15 Dec: it was missing for the Sanctuary).
        <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: '18%' }, flexDirection: 'row', alignItems: 'center' }}>
          <UiEntity uiTransform={{ width: 40, height: 40, margin: { right: 14 }, borderRadius: 6, borderWidth: 3, borderColor: INK, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }} uiBackground={{ color: CREAM }}>
            <Text value="E" size={26} color={ON_GOLD} height={34} align="middle-center" />
          </UiEntity>
          <UiEntity uiTransform={{ width: S.shutter, height: S.shutter, borderRadius: S.shutter / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: GOLD }} uiBackground={{ color: GOLD }} onMouseDown={press}>
            <Icon name="camera" size={Math.round(S.shutter * 0.6)} color={FRAME} />
          </UiEntity>
        </UiEntity>
      )}
      {aiming && isMobile() && (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { bottom: '18%' }, width: S.shutter, height: S.shutter, borderRadius: S.shutter / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: GOLD }}
          uiBackground={{ color: GOLD }}
          onMouseDown={press}
        >
          <Icon name="camera" size={Math.round(S.shutter * 0.6)} color={FRAME} />
        </UiEntity>
      )}
      {aiming && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '14%', right: '8%' }, width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: FRAME }} onMouseDown={end}>
          <Icon name="close" size={28} color={PAPER} />
        </UiEntity>
      )}
      {flash > 0 && <UiEntity uiTransform={{ positionType: 'absolute', width: '100%', height: '100%' }} uiBackground={{ color: Color4.create(1, 1, 1, flash) }} />}
      {shut && since >= FLASH_S && s.print && (
        <UiEntity uiTransform={middle(S.card, polaroidHeight(S.card))}>{Polaroid('shot', S.card, s.print.src, s.print.caption, s.stars)}</UiEntity>
      )}
      {shut && since >= FLASH_S && !s.print && (
        <UiEntity uiTransform={middle(S.card, cardHeight(S.card))}>{PhotoCard('shot', S.card, s.card, s.stars)}</UiEntity>
      )}
    </UiEntity>
  )
}

export function initCamera() {
  engine.addSystem(step)
}
