// V1 phase 4d: the page inks in. When a creature is befriended its research page appears and each slot stamps in, one by one
// (about 3 s; a tap skips). The first befriend's librarian scene waits for it (intro.ts).
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import creaturesJson from '../../../shared/data/creatures.json'
import { pageFill } from '../../../shared/research'
import { CreatureDef } from '../../../shared/types'
import { focus } from '../calm'
import { client } from '../state'
import { playSound } from '../sfx'
import { FADED, FRAME, GOLD, INK, PANEL, PAPER, sized, Text } from './kit'

const defs = creaturesJson as unknown as CreatureDef[]
const STEP_S = 0.5 // one slot inks in
const LEAD_S = 0.6
const HOLD_S = 0.9 // the finished page stays a moment
const EAT_MS = 3500 // the new friend eats first, with a clear screen; then its page
const SIZES = {
  desktop: { w: 360, title: 24, row: 18, rowH: 32 },
  mobile: { w: 300, title: 19, row: 14, rowH: 26 }
}

let page: { creature: string; startedAt: number; slots: { label: string; filled: boolean }[]; stamped: number } | null = null
const seen = new Set<string>()
let synced = false

export const inking = () => page !== null

// Called every tick with the record: starts the overlay for a creature that has just become a friend (not for ones already
// friends when the record first arrives).
export function watchInk() {
  const rec = client.record
  if (!rec) return
  const friends = Object.entries(rec.creatures).filter(([, c]) => c.state === 'tamed' || c.state === 'befriended').map(([id]) => id)
  if (!synced) {
    friends.forEach((id) => seen.add(id))
    synced = true
    return
  }
  const fresh = friends.find((id) => !seen.has(id))
  if (!fresh) return
  friends.forEach((id) => seen.add(id))
  const f = pageFill(rec, fresh)
  const def = defs.find((c) => c.id === fresh)
  const slots: { label: string; filled: boolean }[] = []
  for (let i = 0; i < (def?.sampleIds.length ?? 0); i++) slots.push({ label: `Sample ${i + 1}`, filled: i < f.samples })
  const sketchSlots = f.total - (def?.sampleIds.length ?? 0) - 1
  for (let i = 0; i < sketchSlots; i++) slots.push({ label: `Photo ${i + 1}`, filled: i < f.sketches })
  slots.push({ label: 'Favourite bait', filled: true }) // it took the bait: that is how it became a friend
  page = { creature: fresh, startedAt: Date.now() + EAT_MS, slots, stamped: 0 }
}

function elapsed() {
  return page ? (Date.now() - page.startedAt) / 1000 : 0
}

// Per-frame: stamp sounds as each slot inks in, close when done.
export function stepInk() {
  if (!page) return
  const on = focus()
  if (on !== 'reward' && on !== 'play') {
    page.startedAt = Date.now() + EAT_MS // it waits for the screen, then inks from the start
    return
  }
  const t = elapsed()
  const n = Math.min(page.slots.length, Math.max(0, Math.floor((t - LEAD_S) / STEP_S) + 1))
  while (page.stamped < n) {
    if (page.slots[page.stamped].filled) playSound('stamp')
    page.stamped++
  }
  if (t > LEAD_S + page.slots.length * STEP_S + HOLD_S) page = null
}

const skip = () => {
  page = null
}

export function InkInOverlay() {
  if (!page || elapsed() < 0) return null
  const S = sized(SIZES)
  const name = defs.find((c) => c.id === page!.creature)?.name ?? ''
  const t = elapsed()
  const shown = Math.max(0, Math.floor((t - LEAD_S) / STEP_S) + 1)
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} onMouseDown={skip}>
      <UiEntity uiTransform={{ width: S.w, flexDirection: 'column', alignItems: 'center', padding: 14, borderRadius: 8, borderWidth: 3, borderColor: GOLD }} uiBackground={{ color: FRAME }}>
        <Text value={name} size={S.title} color={GOLD} height={S.title + 12} align="middle-center" />
        {page.slots.map((s, i) => (
          <UiEntity key={`${s.label}`} uiTransform={{ width: '100%', height: S.rowH, margin: { top: 4 }, alignItems: 'center', justifyContent: 'center', borderRadius: 4 }} uiBackground={{ color: i < shown && s.filled ? PANEL : FADED }}>
            <Text value={i < shown && s.filled ? s.label : s.filled ? '' : `${s.label}: still blank`} size={S.row} color={INK} height={S.rowH} align="middle-center" />
          </UiEntity>
        ))}
        <Text value="Tap to continue" size={S.row - 3} color={PAPER} height={S.rowH} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}
