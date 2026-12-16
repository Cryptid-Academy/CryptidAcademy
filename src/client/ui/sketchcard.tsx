// A sketch you can see (playtest: "tap to sketch feels weird if I don't see a sketch"). Tapping a shape opens a parchment card
// where a rough ink drawing of the creature is drawn line by line (about 1.6 s; a tap skips), then the card says what the page
// gained. The drawing is a silhouette profile built from ink strips, tinted to nothing but ink: it shows a shape, never the creature.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { pageFill, readsCreature } from '../../../shared/research'
import { client } from '../state'
import { FADED, ON_GOLD as ON_PAPER, PAPER, sized, Text } from './kit'
import { Color4 } from '@dcl/sdk/math'

const DRAW_S = 1.6
const HOLD_S = 1.2
const SIZES = {
  desktop: { w: 300, h: 330, strip: 12, title: 20, line: 15 },
  mobile: { w: 230, h: 260, strip: 9, title: 16, line: 12 }
}
// Half-widths (0..1 of the card's drawing area) from the top: ears, head, neck, shoulders, body, hips, legs.
const PROFILE = [0.1, 0.18, 0.22, 0.2, 0.12, 0.14, 0.22, 0.34, 0.4, 0.42, 0.42, 0.4, 0.36, 0.3, 0.24, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.22, 0.24]
const INK_LINE = Color4.create(0.17, 0.13, 0.09, 0.92)

let card: { creature: string; startedAt: number } | null = null
export const sketching = () => card !== null

export function startSketch(creature: string) {
  card = { creature, startedAt: Date.now() }
}
const close = () => (card = null)

export function stepSketch() {
  if (card && (Date.now() - card.startedAt) / 1000 > DRAW_S + HOLD_S) card = null
}

export function SketchCard() {
  if (!card) return null
  const S = sized(SIZES)
  const t = (Date.now() - card.startedAt) / 1000
  const drawn = Math.min(PROFILE.length, Math.floor((t / DRAW_S) * PROFILE.length) + 1)
  const done = t >= DRAW_S
  const f = pageFill(client.record, card.creature)
  const reads = readsCreature(client.record, card.creature)
  const area = S.w - 40
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} onMouseDown={close}>
      <UiEntity uiTransform={{ width: S.w, height: S.h, flexDirection: 'column', alignItems: 'center', padding: 14, borderRadius: 6, borderWidth: 2, borderColor: FADED }} uiBackground={{ color: PAPER }}>
        <Text value={done ? 'Sketched' : 'Sketching...'} size={S.title} color={ON_PAPER} height={S.title + 10} align="middle-center" />
        <UiEntity uiTransform={{ width: area, flexDirection: 'column', alignItems: 'center', flexGrow: 1 }}>
          {PROFILE.slice(0, drawn).map((w, i) => (
            <UiEntity key={`st${i}`} uiTransform={{ width: Math.round(area * w * 2) + (i % 3) * 3, height: S.strip, margin: { top: 1 }, borderRadius: 3, flexShrink: 0 }} uiBackground={{ color: INK_LINE }} />
          ))}
        </UiEntity>
        <Text value={done ? (reads ? 'You can make it out now.' : `Page ${f.filled} of ${f.total}`) : ' '} size={S.line} color={ON_PAPER} height={S.line + 10} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}
