// Pictures the screen needs later, asked for at the start. A UI picture is otherwise only fetched when it is first drawn, behind
// everything else still loading: a newly bought compass stayed blank for about 15 s (KJ, 27 Nov). One pixel, off the screen.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { albumCreatures } from '../../../shared/album'
import { photoSrc, posesOf } from '../../../shared/photos'
import { CLOSE_PASS_IMAGES } from '../closePass'

const CARDS = albumCreatures.flatMap((c) => posesOf(c.id).map((p) => photoSrc(c.id, p.id))) // a photograph must show the moment it is taken
const LATER = ['assets/scene/Images/compassDial.png', 'assets/scene/Images/magnifier.png', 'assets/scene/Images/lampLit.png', 'assets/scene/Images/lampDark.png', ...CARDS]

export function UiWarmup() {
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: -4 }, width: 1, height: 1, pointerFilter: 'none' }}>
      {[...LATER, ...CLOSE_PASS_IMAGES].map((src) => (
        <UiEntity key={src} uiTransform={{ positionType: 'absolute', width: 1, height: 1 }} uiBackground={{ textureMode: 'stretch', texture: { src } }} />
      ))}
    </UiEntity>
  )
}
