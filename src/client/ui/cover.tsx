// A full-screen brown cover that fades in and out: hides a camera cut (KJ, 17 Nov: the cutscene to the Librarian showed
// the camera flying through walls; "fade to a brown notebook, then fade in on the Librarian"). The leather of the
// journal, so it reads as turning a page.
import { lively, redraw } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { LEATHER } from './kit'

const cover = { from: 0, to: 0, start: 0, ms: 1 }
const alphaNow = () => cover.from + (cover.to - cover.from) * Math.min(1, (Date.now() - cover.start) / cover.ms)

// Fade the cover to `to` (0 clear, 1 solid) over ms.
export function coverTo(to: number, ms: number) {
  cover.from = alphaNow()
  cover.to = to
  cover.start = Date.now()
  cover.ms = Math.max(1, ms)
  redraw()
}

export function CoverLayer() {
  const a = alphaNow()
  if (Date.now() - cover.start < cover.ms + 100) lively()
  if (a <= 0.01) return null
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }} uiBackground={{ color: Color4.create(LEATHER.r * 0.7, LEATHER.g * 0.7, LEATHER.b * 0.7, a) }} />
}
