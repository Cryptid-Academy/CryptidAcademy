// A new photograph goes to the field guide where it can be seen (KJ, 27 Nov): once the camera is down, the print shrinks away to the top
// right, then waits beside the menu button (hud.tsx) for a while; a tap on it opens the guide on it. Until the guide is next opened, its
// menu button pulses and it opens on that page.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Polaroid, polaroidHeight } from './polaroid'
import { cardHeight, PhotoCard, TogetherCard } from './photocard'
import { press, sized } from './kit'

// album: a colour polaroid for the guide's Album tab; otherwise a sepia card for the creature's page. saved: whether the record holds it
// (a photograph the server refused flies nowhere).
export type NewPrint = { creature: string; src: string; stars: number; album: boolean; caption: string; saved: () => boolean; faces?: string[] } // faces: a picture of you together, with these in it

const FLY_MS = 900
const DOCK_MS = 8000
const SIZES = { desktop: { from: 230, to: 44 }, mobile: { from: 180, to: 30 } }
let flying: { print: NewPrint; at: number } | null = null // at 0: waiting for a calm screen
let docked: { print: NewPrint; until: number } | null = null
let unseen: NewPrint | null = null

export const flyPrint = (print: NewPrint) => (flying = { print, at: 0 })
export const unseenPrint = () => unseen
export function printSeen() {
  unseen = null
  docked = null
}

const picture = (key: string, w: number, p: NewPrint) => (p.faces ? TogetherCard(key, w, p.creature, p.faces) : p.album ? Polaroid(key, w, p.src, w > 100 ? p.caption : '', p.stars) : PhotoCard(key, w, p.src, p.stars))

// Drawn on the whole-screen layer while the screen is free.
export function PrintFlight() {
  const f = flying
  if (!f) return null
  if (!f.at) {
    if (!f.print.saved()) return null
    f.at = Date.now()
  }
  const t = Math.min(1, (Date.now() - f.at) / FLY_MS)
  if (t >= 1) {
    flying = null
    unseen = f.print
    docked = { print: f.print, until: Date.now() + DOCK_MS }
    return null
  }
  const S = sized(SIZES)
  const k = t * t * (3 - 2 * t)
  const w = Math.round(S.from + (S.to - S.from) * k)
  const h = f.print.album ? polaroidHeight(w) : cardHeight(w)
  // from the middle of the screen to just inside its top right corner
  lively()
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: `${50 + 40 * k}%`, top: `${50 - 43 * k}%` }, margin: { left: -Math.round(w / 2), top: -Math.round(h / 2) }, width: w, height: h, pointerFilter: 'none' }}>
      {picture('flight', w, f.print)}
    </UiEntity>
  )
}

// Beside the menu button. size: the button's own, so the row keeps its height.
export function PrintDock(size: number, open: (p: NewPrint) => void) {
  const d = docked
  if (!d || Date.now() > d.until) return null
  const w = Math.round(size / (d.print.album ? 1.3 : 1.25))
  const nod = Date.now() % 1200 < 150 ? 3 : 0 // a small hop now and then, so it is noticed
  lively(50)
  return (
    <UiEntity key="printdock" uiTransform={{ width: w, height: size, margin: { right: 10, top: -nod, bottom: nod }, flexShrink: 0 }} onMouseDown={press('printdock', () => open(d.print))}>
      {picture('docked', w, d.print)}
    </UiEntity>
  )
}
