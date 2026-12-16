// A title card for big moments (KJ, 25 Nov: the Grand Hunt "didn't feel like enough of an event"): a dark band across the screen, an icon and a
// big title that fade in and out over a few seconds, with a bell and a sting. No camera work: the player stays in control the whole time.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { playSound } from '../sfx'
import { GOLD, Icon, IconName, PAPER, sized, Text } from './kit'

const SIZES = {
  desktop: { band: 190, title: 54, sub: 22, icon: 64 },
  mobile: { band: 130, title: 32, sub: 15, icon: 44 }
}
const IN_MS = 500
const HOLD_MS = 2600
const OUT_MS = 700
const STALE_MS = 20000 // a card that never got the screen is dropped
let card: { title: string; sub: string; icon: IconName; at: number; asked: number; sting: boolean } | null = null
// On screen now: it starts when the screen is its to take (calm.ts), not when asked for.
export const titleShowing = () => !!card && card.at > 0 && Date.now() - card.at <= IN_MS + HOLD_MS + OUT_MS

export function showTitleCard(title: string, sub: string, icon: IconName) {
  card = { title, sub, icon, at: 0, asked: Date.now(), sting: false }
}

export function TitleCard() {
  if (!card) return null
  if (card.at === 0) {
    if (Date.now() - card.asked > STALE_MS) {
      card = null
      return null
    }
    card.at = Date.now()
    playSound('bell')
  }
  const age = Date.now() - card.at
  if (age > IN_MS + HOLD_MS + OUT_MS) {
    card = null
    return null
  }
  if (!card.sting && age > 450) {
    card.sting = true
    playSound('magic') // a beat after the bell (no timers in the scene: it is the render that keeps time)
  }
  const a = age < IN_MS ? age / IN_MS : age > IN_MS + HOLD_MS ? 1 - (age - IN_MS - HOLD_MS) / OUT_MS : 1
  if (a < 1) lively()
  const S = sized(SIZES)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '26%', left: 0 }, width: '100%', height: S.band, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }} uiBackground={{ color: Color4.create(0.08, 0.04, 0.05, 0.82 * a) }}>
      <UiEntity uiTransform={{ width: '100%', height: S.band - 12, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderWidth: 0 }}>
        <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: S.icon + 6, margin: { bottom: 4 } }}>
          <Icon name={card.icon} size={S.icon} color={Color4.create(GOLD.r, GOLD.g, GOLD.b, a)} />
        </UiEntity>
        <Text value={card.title} size={S.title} color={Color4.create(GOLD.r, GOLD.g, GOLD.b, a)} height={S.title + 10} align="middle-center" />
        <Text value={card.sub} size={S.sub} color={Color4.create(PAPER.r, PAPER.g, PAPER.b, a)} height={S.sub + 10} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}
