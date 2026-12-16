// The foot of the screen while closing on a creature to photograph (world/photoZone.ts): a quiet footsteps sign while tiptoeing, then one
// gold button once close enough. The button is the only prompt then (the creature's own hover words rest), and E does the same on desktop.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { photoState, takePhoto } from '../world/photoZone'
import { CREAM, GOLD, Icon, INK, ON_GOLD, press, raised, sized, tapped, Text } from './kit'

export function PhotoChip() {
  const state = photoState()
  if (state === 'none') return null
  const ready = state === 'ready'
  const S = sized({ desktop: { icon: 34, text: 22 }, mobile: { icon: 34, text: 19 } }) // desktop bigger, with a keycap (playtest 15 Dec: 'press E to photograph' was not clear)
  const keycap = ready && !isMobile()
  const value = ready ? 'Photograph' : 'Tiptoe'
  const color = ready ? ON_GOLD : CREAM // (ink would be swapped for cream: Text reads it as page ink on a dark ground)
  const width = Math.round(value.length * S.text * 0.62)
  const row = (
    <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
      {keycap && (
        <UiEntity uiTransform={{ width: S.icon + 6, height: S.icon + 6, margin: { right: 10 }, borderRadius: 6, borderWidth: 3, borderColor: INK, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: CREAM }}>
          <Text value="E" size={S.text + 4} color={ON_GOLD} height={S.icon} align="middle-center" />
        </UiEntity>
      )}
      <Icon name={ready ? 'camera' : 'footprint'} size={S.icon} color={color} />
      <UiEntity uiTransform={{ width, height: S.icon, margin: { left: 8 } }}>
        <Text value={value} size={S.text} color={color} height={S.icon} />
      </UiEntity>
    </UiEntity>
  )
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: '18%', left: 0 }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
      {ready ? (
        <UiEntity uiTransform={{ alignItems: 'center', padding: { top: 12, bottom: 12, left: 22, right: 22 }, borderRadius: 12, ...raised(INK, 3, 'photoChip') }} uiBackground={{ color: tapped('photoChip', GOLD) }} onMouseDown={press('photoChip', takePhoto)}>
          {row}
        </UiEntity>
      ) : (
        <UiEntity uiTransform={{ alignItems: 'center', padding: { top: 6, bottom: 6, left: 14, right: 14 }, borderRadius: 12, borderWidth: 2, borderColor: CREAM, pointerFilter: 'none' }} uiBackground={{ color: Color4.create(0.13, 0.09, 0.06, 0.88) }}>
          {row}
        </UiEntity>
      )}
    </UiEntity>
  )
}
