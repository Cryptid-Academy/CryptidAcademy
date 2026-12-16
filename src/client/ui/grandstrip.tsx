// V1 phase 5a: the Grand Hunt announced. A strip while the server's countdown runs, with the invite button (a Grand Hunt needs
// company), then a chip while it is on. Both sit in the goal card's column, under the card, so they can never cover it (KJ, 27 Nov).
import { worldQuiet } from '../calm'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { client, serverNow } from '../state'
import { grandHunting } from '../creatures/creatures'
import { FRAME, GOLD, Icon, ON_GOLD, PAPER, sized, Text } from './kit'

const SIZES = {
  desktop: { h: 44, text: 17, btnW: 90 },
  mobile: { h: 36, text: 12, btnW: 62 }
}

export const grandCountdownS = () => (client.grandStartAt > 0 ? Math.max(0, Math.ceil((client.grandStartAt - serverNow()) / 1000)) : 0)

export function GrandStrip(onInvite: () => void) {
  const left = worldQuiet() ? 0 : grandCountdownS()
  const S = sized(SIZES)
  if (left <= 0) return GrandChip(S)
  return (
    <UiEntity uiTransform={{ width: '100%', height: S.h, margin: { top: 8 }, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: { left: 10, right: 6 }, borderRadius: 6, borderWidth: 2, borderColor: GOLD }} uiBackground={{ color: FRAME }}>
      <UiEntity uiTransform={{ flexGrow: 1, height: S.h }}>
        <Text value={`Grand Hunt in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`} size={S.text} color={PAPER} height={S.h} align="middle-left" />
      </UiEntity>
      <UiEntity uiTransform={{ width: S.btnW, height: S.h - 12, flexShrink: 0, borderRadius: 4, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: GOLD }} onMouseDown={onInvite}>
        <Text value="Invite" size={S.text} color={ON_GOLD} height={S.h - 12} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}

// While the hunt is on: a gem, the time left and how many scholars have logged it (an eye and have/need).
function GrandChip(S: { h: number; text: number }) {
  const hunt = grandHunting()
  if (!hunt) return null
  const urgent = hunt.left <= 30
  const time = `${Math.floor(hunt.left / 60)}:${String(hunt.left % 60).padStart(2, '0')}`
  const icon = Math.round(S.h * 0.62)
  // Words as well as icons (KJ, 15 Dec playtest: "Grand Hunt NPCs buggy/confusing"): what it is, how long, and who must find it. Your helper
  // scholars count toward the number, so a lone player is not stuck.
  const who = `${hunt.have}/${hunt.need} scholars`
  const seg = (t: string) => Math.ceil(t.length * S.text * 0.74) + 12 // generous: a serif face runs wide, and a short box clipped the words (playtest 15 Dec)
  const w = seg('Grand Hunt') + seg(time) + seg(who) + icon * 2 + 40
  return (
    <UiEntity uiTransform={{ width: '100%', margin: { top: 8 }, flexShrink: 0, flexDirection: 'row', justifyContent: 'flex-end' }}>
      <UiEntity uiTransform={{ width: w, height: S.h, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: { left: 8, right: 8 }, borderRadius: 6, borderWidth: 2, borderColor: GOLD }} uiBackground={{ color: FRAME }}>
        <UiEntity uiTransform={{ width: seg('Grand Hunt'), height: S.h }}>
          <Text value="Grand Hunt" size={S.text} color={GOLD} height={S.h} align="middle-center" nowrap />
        </UiEntity>
        <Icon name="clock" size={icon} color={urgent ? PAPER : GOLD} />
        <UiEntity uiTransform={{ width: seg(time), height: S.h }}>
          <Text value={time} size={S.text} color={urgent ? PAPER : GOLD} height={S.h} align="middle-center" nowrap />
        </UiEntity>
        <Icon name="eye" size={icon} color={PAPER} />
        <UiEntity uiTransform={{ width: seg(who), height: S.h }}>
          <Text value={who} size={S.text} color={PAPER} height={S.h} align="middle-center" nowrap />
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
