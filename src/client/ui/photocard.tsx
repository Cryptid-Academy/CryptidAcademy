// One sepia Victorian photograph with its stars on the lower margin (art: tools/photo_card.py): the camera's reward, the field guide's
// prints and the one flying there.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { groupPoseOf, photoSrc } from '../../../shared/photos'
import { CreatureId } from '../../../shared/types'
import { GOLD, Icon, PANEL_DIM, Text } from './kit'

const STAR_INK = Color4.create(0.36, 0.22, 0.1, 1)
const STAR_FAINT = Color4.create(0.36, 0.22, 0.1, 0.22)
const CARD_RATIO = 1.25 // the card art is 256 x 320
export const cardHeight = (w: number) => Math.round(w * CARD_RATIO)

export function PhotoCard(key: string, w: number, src: string, stars: number) {
  const star = Math.round(w * 0.13)
  const gap = Math.max(1, Math.round(w * 0.013))
  return (
    <UiEntity key={key} uiTransform={{ width: w, height: cardHeight(w), flexShrink: 0 }} uiBackground={{ textureMode: 'stretch', texture: { src } }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { left: 0, top: Math.round(cardHeight(w) * 0.87 - star / 2) }, width: w, height: star, flexDirection: 'row', justifyContent: 'center' }}>
        {[1, 2, 3].map((n) => (
          <UiEntity key={`${key}s${n}`} uiTransform={{ margin: { left: gap, right: gap } }}>
            <Icon name="star" size={star} color={n <= stars ? STAR_INK : STAR_FAINT} />
          </UiEntity>
        ))}
      </UiEntity>
    </UiEntity>
  )
}

// You together: the creature's wave with the faces of those in the picture along the lower margin (your own first).
const FACES_SHOWN = 4
export function TogetherCard(key: string, w: number, creature: CreatureId, faces: string[]) {
  const face = Math.round(w * 0.22)
  const shown = faces.slice(0, faces.length > FACES_SHOWN ? FACES_SHOWN - 1 : FACES_SHOWN)
  const more = faces.length - shown.length
  const rim = Math.max(1, Math.round(face * 0.07))
  const circle = { width: face, height: face, margin: { left: 1, right: 1 }, borderRadius: face / 2, borderWidth: rim, borderColor: GOLD, flexShrink: 0 }
  return (
    <UiEntity key={key} uiTransform={{ width: w, height: cardHeight(w), flexShrink: 0 }} uiBackground={{ textureMode: 'stretch', texture: { src: photoSrc(creature, groupPoseOf(creature)) } }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { left: 0, top: Math.round(cardHeight(w) * 0.85 - face / 2) }, width: w, height: face, flexDirection: 'row', justifyContent: 'center' }}>
        {shown.map((address) => (
          <UiEntity key={`${key}f${address}`} uiTransform={circle} uiBackground={{ textureMode: 'stretch', avatarTexture: { userId: address.toLowerCase() } }} />
        ))}
        {more > 0 && (
          <UiEntity key={`${key}more`} uiTransform={{ ...circle, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: PANEL_DIM }}>
            <Text value={`+${more}`} size={Math.max(8, Math.round(face * 0.4))} color={GOLD} height={face} align="middle-center" />
          </UiEntity>
        )}
      </UiEntity>
    </UiEntity>
  )
}
