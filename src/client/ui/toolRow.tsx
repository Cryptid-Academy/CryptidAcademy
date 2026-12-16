// The tools under the goal card, side by side (KJ, 27 Nov): the brass compass, the magnifying glass and the oil lamp, each only once
// owned. All three behave alike: a tap puts the tool away (smaller and dimmed) or takes it out again (full size and bright). Away, the
// compass still turns, the glass stops labelling finds (world/lens.ts) and the lamp is out (the Storm lantern upgrade, saved).
// Pictures: tools/magnifier_art.py, tools/lamp_art.py.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { lanternLit, lanternOf } from '../../../shared/upgrades'
import { client, sendIntent } from '../state'
import { lensOn, lensOwned, toggleLens } from '../world/lens'
import { compassFace, headingHeight, ownsCompass } from './compassDial'
import { press, sized } from './kit'

// slot: the width each tool keeps, so nothing shifts when one is put away. Three fit across the card.
const SIZES = { desktop: { slot: 108, out: 104, away: 72 }, mobile: { slot: 70, out: 68, away: 48 } }
const AWAY = Color4.create(0.5, 0.45, 0.4, 0.75)
let compassOut = true // for this visit, like the glass

type Tool = { id: string; out: boolean; toggle: () => void; face: (size: number, tint: Color4) => ReactEcs.JSX.Element | null }

const picture = (src: string) => (size: number, tint: Color4) =>
  <UiEntity uiTransform={{ width: size, height: size, flexShrink: 0 }} uiBackground={{ textureMode: 'stretch', texture: { src }, color: tint }} />

function tools(): Tool[] {
  const list: Tool[] = []
  if (ownsCompass()) list.push({ id: 'toolCompass', out: compassOut, toggle: () => (compassOut = !compassOut), face: (size, tint) => compassFace(size, tint, compassOut) })
  if (lensOwned()) list.push({ id: 'toolLens', out: lensOn(), toggle: toggleLens, face: picture('assets/scene/Images/magnifier.png') })
  const rec = client.record
  if (lanternOf(rec)) {
    const lit = lanternLit(rec)
    list.push({ id: 'toolLamp', out: lit, toggle: () => sendIntent({ type: 'toggleLantern', on: !lit }), face: picture(`assets/scene/Images/lamp${lit ? 'Lit' : 'Dark'}.png`) })
  }
  return list
}

export function ToolRow() {
  const list = tools()
  if (!list.length) return null
  const S = sized(SIZES)
  // Room under the pictures for the compass heading, kept while the compass is put away too, so nothing jumps (KJ, 1 Dec: the Grand
  // Hunt strip covered "NE"; the heading hung outside a row only as tall as the pictures).
  const below = ownsCompass() ? headingHeight() : 0
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', margin: { top: 6 }, flexShrink: 0 }}>
      {list.map((t) => (
        <UiEntity key={t.id} uiTransform={{ width: S.slot, flexDirection: 'column', alignItems: 'center', flexShrink: 0 }} onMouseDown={press(t.id, t.toggle)}>
          <UiEntity uiTransform={{ width: S.slot, height: S.out + below, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', flexShrink: 0 }}>
            <UiEntity uiTransform={{ width: t.out ? S.out : S.away, margin: { top: Math.round((S.out - (t.out ? S.out : S.away)) / 2) }, flexShrink: 0 }}>
              {t.face(t.out ? S.out : S.away, t.out ? Color4.White() : AWAY)}
            </UiEntity>
          </UiEntity>
        </UiEntity>
      ))}
    </UiEntity>
  )
}
