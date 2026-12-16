// One colour polaroid: a white-bordered print with its picture, a caption and the stars (the camera's reward and the album's slots).
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { Icon, Text } from './kit'

const PRINT = Color4.create(0.97, 0.95, 0.9, 1)
const EMPTY = Color4.create(0.2, 0.16, 0.12, 0.28)
const CAPTION = Color4.create(0.24, 0.16, 0.09, 1)
const FAINT = Color4.create(0.36, 0.22, 0.1, 0.22)
const STAR = Color4.create(0.78, 0.55, 0.12, 1)
export const polaroidHeight = (w: number) => Math.round(w * 1.3)

// stars 0 = not taken yet: a blank print with a question mark.
export function Polaroid(key: string, w: number, src: string, caption: string, stars: number) {
  const edge = Math.round(w * 0.07)
  const side = w - edge * 2
  const line = Math.round(w * 0.16)
  const star = Math.round(w * 0.13)
  return (
    <UiEntity key={key} uiTransform={{ width: w, height: polaroidHeight(w), padding: { top: edge, left: edge, right: edge }, borderRadius: 4, flexDirection: 'column', alignItems: 'center', flexShrink: 0 }} uiBackground={{ color: PRINT }}>
      <UiEntity uiTransform={{ width: side, height: side, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={stars > 0 ? { textureMode: 'stretch', texture: { src } } : { color: EMPTY }}>
        {stars === 0 && <Icon name="unknown" size={Math.round(side * 0.4)} color={PRINT} />}
      </UiEntity>
      <UiEntity uiTransform={{ width: w, height: line, flexShrink: 0 }}>
        <Text value={caption} size={Math.max(10, Math.round(w * 0.095))} color={CAPTION} height={line} align="middle-center" />
      </UiEntity>
      <UiEntity uiTransform={{ width: w, height: star, flexDirection: 'row', justifyContent: 'center', flexShrink: 0 }}>
        {[1, 2, 3].map((n) => (
          <UiEntity key={`${key}s${n}`} uiTransform={{ margin: { left: 1, right: 1 } }}>
            <Icon name="star" size={star} color={n <= stars ? STAR : FAINT} />
          </UiEntity>
        ))}
      </UiEntity>
    </UiEntity>
  )
}
