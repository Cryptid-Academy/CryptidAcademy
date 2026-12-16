// What a wrong offer cost, in one glance (KJ, 27 Nov: a red flash and a quietly smaller satchel did not make sense): the bait
// with a red cross and "-1", any Guineas lost or left, and a few words for what the creature did.
import { lively } from './redraw'
import { guided } from '../../../shared/goals'
import { client } from '../state'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { rarityWord } from '../../../shared/rarity'
import { Spawn } from '../../../shared/types'
import { BRASS, CREAM, GOLD, Icon, ItemIcon, MAROON, PAPER, sized, Text } from './kit'

const LIFE_MS = 2600
const DELAY_MS = 350 // the creature reacts first
const LINES: Record<string, string> = { flee: 'Wrong bait! It ran off.', swat: 'Wrong bait! It swatted you.', shrug: 'Wrong bait.', gift: 'Wrong bait, but it left a gift.', cold: 'Wrong bait.', warm: 'Close, but not right.' }
type Reaction = NonNullable<Spawn['reaction']>
let shown: { r: Reaction; at: number } | null = null

export function showOfferResult(r: Reaction) {
  if (r.bait && LINES[r.kind]) shown = { r, at: Date.now() + DELAY_MS }
}

export function OfferResultCard() {
  if (!shown) return null
  const t = Date.now() - shown.at
  if (t > LIFE_MS) return null
  lively(33)
  if (t < 0) return null
  const { r } = shown
  const S = sized({ desktop: { icon: 34, text: 16 }, mobile: { icon: 46, text: 20 } })
  const warm = r.kind === 'warm'
  const kept = (warm || r.wants !== undefined) && guided(client.record) // only a new scholar keeps a near miss (rules.ts)
  const line = r.wants ? `It wants ${r.wants === 'normal' ? 'ordinary' : rarityWord(r.wants)} bait.` : LINES[r.kind]
  const coins = r.coins ?? 0
  const pop = t < 160 ? 0.7 + 0.3 * (t / 160) : 1
  const icon = Math.round(S.icon * pop)
  const figure = (value: string, color: Color4) => (
    <UiEntity uiTransform={{ width: value.length * S.text + 8, height: icon, margin: { left: 6 } }}>
      <Text value={value} size={Math.round((S.text + 6) * pop)} color={color} height={icon} />
    </UiEntity>
  )
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '24%', left: 0 }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
      <UiEntity uiTransform={{ flexDirection: 'column', alignItems: 'center', padding: { top: 8, bottom: 8, left: 18, right: 18 }, borderRadius: 12, borderWidth: 2, borderColor: kept ? GOLD : MAROON }} uiBackground={{ color: Color4.create(0.13, 0.07, 0.07, 0.92) }}>
        <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', height: icon + 4 }}>
          <UiEntity uiTransform={{ width: icon, height: icon }}>
            {ItemIcon({ id: r.bait as string, size: icon })}
            {!warm && (
              <UiEntity uiTransform={{ positionType: 'absolute', position: { right: -8, bottom: -4 } }}>
                <Icon name="cross" size={Math.round(icon * 0.62)} color={Color4.create(1, 0.25, 0.2, 1)} />
              </UiEntity>
            )}
          </UiEntity>
          {warm && (
            <UiEntity uiTransform={{ margin: { left: 8 } }}>
              <Icon name="flame" size={icon} color={GOLD} />
            </UiEntity>
          )}
          {!kept && figure('-1', PAPER)}
          {coins !== 0 && (
            <UiEntity uiTransform={{ margin: { left: 14 } }}>
              <Icon name="coin" size={icon} color={BRASS} />
            </UiEntity>
          )}
          {coins !== 0 && figure(coins > 0 ? `+${coins}` : `${coins}`, coins > 0 ? GOLD : Color4.create(1, 0.45, 0.38, 1))}
        </UiEntity>
        <UiEntity uiTransform={{ width: line.length * S.text * 0.6 + 12, height: S.text + 10 }}>
          <Text value={line} size={S.text} color={CREAM} height={S.text + 10} align="middle-center" />
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
