// Module 3 UI kit: the paper-and-ink look from docs/ui/UI_Bait_Counter.png, phone and desktop layouts, one panel
// open at a time, and the satchel panel shared by the library and the counter. Every Label has an explicit height:
// the phone client collapses heightless wrapped labels.
import { lively, redraw } from './redraw'
import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import itemsJson from '../../../shared/data/items.json'
import { carryLimitOf } from '../../../shared/upgrades'
import { DEFAULT_UI_SIZE, settingsOf, UI_SIZE_STEPS } from '../../../shared/settings'
import { CreatureId, ItemDef, TamingState } from '../../../shared/types'
import { client, playerXZ } from '../state'
import { playSound } from '../sfx'

const items = itemsJson as unknown as ItemDef[]

export const FRAME = Color4.create(0.29, 0.1, 0.14, 0.97)
export const PAPER = Color4.create(0.94, 0.89, 0.78, 1)
export const PAPER_DIM = Color4.create(0.8, 0.76, 0.68, 1)
export const INK = Color4.create(0.17, 0.13, 0.09, 1)
export const FADED = Color4.create(0.45, 0.4, 0.33, 1)
export const GREEN = Color4.create(0.12, 0.2, 0.16, 1)
export const GOLD = Color4.create(0.89, 0.77, 0.48, 1)
export const MAROON = Color4.create(0.35, 0.1, 0.15, 1)
export const WARN = Color4.create(0.6, 0.12, 0.15, 1)
export const SELECTED = Color4.create(0.98, 0.86, 0.5, 1)
export const LOVE = Color4.create(0.9, 0.36, 0.38, 1) // the heart on the makers' question
// Reading surfaces (KJ, 24 Nov: darker panels with lighter text). Panels, rows and tabs are dark leather-brown; text that used to be ink on
// paper is cream, maroon headings are brass, faded notes are a muted tan. `Text` does the swap itself for INK / MAROON / FADED, so the code
// that says "ink" still means "the main reading colour". PANEL is the lighter dark (a picked tab, a card), PANEL_DIM the deeper one.
// ON_GOLD is ink for text on a bright button (gold / selected), which `Text` leaves alone.
export const PANEL = Color4.create(0.21, 0.155, 0.115, 1)
export const PANEL_DIM = Color4.create(0.135, 0.1, 0.075, 1)
export const CREAM = Color4.create(0.96, 0.92, 0.82, 1)
// The world boards' sheet (leaderboard, quest board, commissions; KJ, 2 Dec): dark burgundy with CREAM text on it.
export const BOARD = Color4.create(0.28, 0.07, 0.11, 1)
export const BRASS = Color4.create(0.94, 0.8, 0.48, 1)
export const MUTED = Color4.create(0.72, 0.66, 0.56, 1)
// A pulse that stays dark enough for cream text (a beckoning button breathes toward this, not toward bright gold).
export const GLOW = Color4.create(0.48, 0.34, 0.16, 1)
export const ON_GOLD = Color4.create(0.17, 0.13, 0.09, 1)
const WARN_LIGHT = Color4.create(0.96, 0.5, 0.44, 1)
const onDark = (c: Color4): Color4 => (c === INK ? CREAM : c === MAROON ? BRASS : c === FADED ? MUTED : c === WARN ? WARN_LIGHT : c)
// The field journal (KJ, 13 Nov: "not feeling the leather journal vibes"): every panel and the HUD card are a brown
// leather cover with gold stitching just inside the edge and a maroon ribbon bookmark; the pages are PAPER.
export const LEATHER = Color4.create(0.36, 0.22, 0.13, 1)
export const LEATHER_DARK = Color4.create(0.24, 0.14, 0.08, 1)
export const STITCH = Color4.create(0.86, 0.72, 0.42, 0.75)

// Tap feedback (playtests 11 and 12 Nov: taps needed much clearer feedback, and sound). press() wraps a handler,
// remembers the tap and clicks; for a moment after it, tapped() darkens that button's colour and raised() presses it
// in, so every tap visibly and audibly lands.
const TAP_MS = 260
const taps = new Map<string, number>()
const isTapped = (id: string) => Date.now() - (taps.get(id) ?? 0) <= TAP_MS
export const press = (id: string, fn: () => void) => () => {
  taps.set(id, Date.now())
  playSound('click')
  fn()
  redraw()
}

// Everything tappable has a raised edge: a heavier bottom border, so buttons read as buttons and not as paper cards
// (playtest 11 Nov 2: "more clear where to click"). Pass the button's press() id and, just after a tap, the heavy edge
// moves to the top: the face drops by the edge's height, like a key pressed down. Spread into a uiTransform.
export const raised = (color: Color4 = INK, w = 2, id?: string) => {
  const down = id !== undefined && isTapped(id)
  return { borderWidth: { top: down ? w + 3 : w, left: w, right: w, bottom: down ? w : w + 3 }, borderColor: color === MAROON ? BRASS : color }
}
export function tapped(id: string, c: Color4): Color4 {
  if (!isTapped(id)) return c
  return Color4.create(c.r * 0.55, c.g * 0.55, c.b * 0.55, c.a)
}

// Handholding: a slow pulse between two colours on the thing to press next (playtest 11 Nov). 0..1, ~1.4 s cycle.
const pulsePhase = () => (Math.sin(Date.now() / 220) + 1) / 2
export function pulse(a: Color4, b: Color4): Color4 {
  lively(66)
  const t = pulsePhase()
  return Color4.create(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, 1)
}

type Pct = `${number}%`
// Virtual UI pixels. On phones panels stop short of the explorer's action buttons (F, E, pointer, jump), which sit
// over the right ~27% of the interactable area, and everything is smaller (playtest 10 Nov).
const DESKTOP = {
  panel: { left: '8%', top: '8%', width: '84%', height: '84%' } as Record<'left' | 'top' | 'width' | 'height', Pct>,
  pad: 24, header: 80, title: 40, sub: 17, subH: 28, leave: { w: 240, h: 56, size: 20 },
  col: { pad: 16, title: 28, titleH: 40, line: 16, lineH: 26 },
  slot: { w: 150, h: 96, m: 8, name: 17, nameH: 56, kind: 14 },
  card: { w: 260, h: 150, m: 10, name: 26, nameH: 40, like: 16, likeH: 50 },
  // Bait names wrap to two lines (playtest 11 Nov: the second line ran over the note); so may notes (noteH = two lines).
  row: { h: 116, name: 24, nameH: 62, note: 15, noteH: 44, price: 34, buy: { w: 120, h: 52, size: 22 } },
  note: 18, noteH: 44
}
const MOBILE: typeof DESKTOP = {
  // Phones draw panels on the whole-screen layer (hud.tsx): right of the explorer's top-left icons and emote button,
  // below the icons, and left of the jump button (~83% across; setup.ts hides the other action buttons).
  panel: { left: '13%', top: '16%', width: '68%', height: '80%' } as Record<'left' | 'top' | 'width' | 'height', Pct>,
  pad: 12, header: 64, title: 30, sub: 14, subH: 22, leave: { w: 170, h: 46, size: 16 },
  col: { pad: 10, title: 22, titleH: 30, line: 13, lineH: 22 },
  // Satchel slots two to a row at a share of the column (SatchelSlot), short enough that six fit without scrolling
  // (playtest 16 Nov: one 180 px slot per row ran past the column's foot and read as broken). w is unused on phones.
  slot: { w: 120, h: 52, m: 4, name: 14, nameH: 40, kind: 12 },
  card: { w: 168, h: 128, m: 6, name: 20, nameH: 30, like: 13, likeH: 66 }, // three lines of traits (library, 12 Nov)
  // One-line names: three bait rows, the tabs and the pager fit a phone's ledger (playtest 12 Nov: the pager was cut off).
  // Notes get two lines inside the same row height (playtest 16 Nov: "across the grounds." ran over the divider).
  row: { h: 56, name: 14, nameH: 22, note: 11, noteH: 32, price: 20, buy: { w: 76, h: 34, size: 15 } },
  note: 15, noteH: 36
}
// Our UI is drawn larger than the SDK's default virtual canvas, by scaling our own sizes. Shrinking the canvas
// instead (tried 11 Nov) is scene-wide and also blew up Decentraland's feedback panel past the phone screen.
const UI_SCALE = { desktop: 1.15, mobile: 1.5 } // phones 1.2 -> 1.35 (12 Nov) -> 1.5 (13 Nov: still too small); less text and more pages to match

// Every number in a size table times the platform's scale; percentages (strings) are left alone.
function scaleTable<T>(table: T, k: number): T {
  if (typeof table === 'number') return Math.round(table * k) as T
  if (table && typeof table === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(table as Record<string, unknown>)) out[key] = scaleTable(val, k)
    return out as T
  }
  return table
}
const scaledCache = new Map<string, Map<object, object>>()
// The platform's copy of a { desktop, mobile } size table, scaled, times the player's own UI size (Settings). Use for
// every UI size.
export function sized<T>(table: { desktop: T; mobile: T }): T {
  const base = (isMobile() ? table.mobile : table.desktop) as unknown as object
  const step = settingsOf(client.record).uiSize ?? DEFAULT_UI_SIZE
  const k = (isMobile() ? UI_SCALE.mobile : UI_SCALE.desktop) * (UI_SIZE_STEPS[step] ?? 1)
  const key = k.toFixed(3)
  if (!scaledCache.has(key)) scaledCache.set(key, new Map())
  const cache = scaledCache.get(key)!
  if (!cache.has(base)) cache.set(base, scaleTable(base, k))
  return cache.get(base) as T
}

export const layout = () => sized({ desktop: DESKTOP, mobile: MOBILE })

// ---------- One panel at a time ----------
export type PanelId = 'dialogue' | 'counter' | 'guide' | 'quests' | 'questDone' | 'reward' | 'care' | 'admin' | 'settings' | 'sanctuary' | 'satchel' | 'pantry'
const CLOSE_AWAY_M = 7 // walking this far from where a place-bound panel was opened closes it
const panels = { open: null as PanelId | null, at: null as { x: number; z: number } | null }

// `at` ties a panel to a place (the library desk, the counter); null means it can be read anywhere (the field guide).
export function openPanel(id: PanelId, at: { x: number; z: number } | null) {
  panels.open = id
  panels.at = at
}
export const closePanel = () => (panels.open = null)
export const anyPanelOpen = () => panels.open !== null

// True while this panel should draw. Closes it once the player walks away from where it was opened.
export function panelShowing(id: PanelId): boolean {
  if (panels.open !== id) return false
  const me = playerXZ()
  if (me && panels.at && Math.hypot(me.x - panels.at.x, me.z - panels.at.z) > CLOSE_AWAY_M) panels.open = null
  return panels.open === id
}

// ---------- Player state helpers ----------
const ORDER: TamingState[] = ['unseen', 'sighted', 'identified', 'befriended', 'tamed']
export const reached = (id: CreatureId, state: TamingState) =>
  ORDER.indexOf(client.record?.creatures[id]?.state ?? 'unseen') >= ORDER.indexOf(state)
export const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? id
// Names longer than this are drawn smaller wherever a box holds two lines of the usual size (16 Nov: "Scorched,
// sulphur-smelling grass" ran out of its satchel slot).
export const LONG_NAME = 20

export type Stack = { id: string; kind: 'sample' | 'bait'; count: number }

// Satchel contents as stacks, one tile per item type, samples first. Stacks rather than one tile per item, so an
// over-full satchel (filled before the limit existed) still shows everything.
export function satchel(): Stack[] {
  const inv = client.record?.inventory
  if (!inv) return []
  return [
    ...Object.entries(inv.samples).map(([id, count]): Stack => ({ id, kind: 'sample', count })),
    ...Object.entries(inv.bait).map(([id, count]): Stack => ({ id, kind: 'bait', count }))
  ].filter((s) => s.count > 0)
}
export const carriedCount = () => satchel().reduce((n, s) => n + s.count, 0)
export const carryLimit = () => carryLimitOf(client.record) // grows with satchel upgrades

// ---------- Building blocks ----------
// A white glyph from assets/scene/Images/icons (drawn by a script, 13 Nov), tinted.
export type IconName = 'guide' | 'quests' | 'sanctuary' | 'compass' | 'lantern' | 'settings' | 'admin' | 'coin' | 'satchel' | 'rank' | 'paw' | 'close' | 'notebook' | 'clock' | 'fog' | 'arrow' | 'farewell' | 'berries' | 'mushroom' | 'clover' | 'flower' | 'thistle' | 'leaf' | 'drop' | 'moon' | 'candy' | 'lemon' | 'flame' | 'snow' | 'cross' | 'star' | 'heart' | 'unknown' | 'footprint' | 'feather' | 'tuft' | 'dust' | 'pencil' | 'sample' | 'eye' | 'magnifier' | 'scales' | 'note' | 'wave' | 'gem' | 'prism' | 'lock' | 'sun' | 'leave' | 'mug' | 'camera' | 'link' | 'check' | 'question' | 'noentry'
// Pictures before words (KJ, 24 Nov: nobody reads): one glyph per ingredient and sample, per taste tag and per reaction, tinted by the item.
export const itemGlyph = (id: string): IconName =>
  id.includes('mothman') && id.startsWith('bait') ? 'mushroom'
    : id.includes('green_man') ? 'leaf'
    : id.startsWith('bait_') ? 'berries'
    : id === 'forage_clover' ? 'clover'
    : id === 'forage_toadstool' ? 'mushroom'
    : id === 'forage_thistle' ? 'thistle'
    : id === 'forage_marsh_flower' ? 'flower'
    : /footprint|print|handprint/.test(id) ? 'footprint'
    : /hair|fleece|beard/.test(id) ? 'tuft'
    : id.includes('feather') ? 'feather'
    : id.includes('dust') ? 'dust'
    : 'sample'
export const tagGlyph = (tag: string): IconName =>
  ({ sweet: 'candy', fruit: 'berries', fungal: 'mushroom', night: 'moon', damp: 'drop', green: 'leaf', bitter: 'lemon', flower: 'flower' } as Record<string, IconName>)[tag] ?? 'leaf'
export const reactionGlyph = (word: string): IconName => (word === 'its favourite' ? 'star' : word === 'warmer' ? 'flame' : word === 'colder' ? 'snow' : word === 'recoiled' ? 'cross' : 'unknown')
const RARE_TINT = { gilded: Color4.create(0.98, 0.8, 0.3, 1), iridescent: Color4.create(0.8, 0.55, 0.95, 1) }
export function ItemIcon(props: { id: string; size: number; tint?: Color4 }) {
  const item = items.find((i) => i.id === props.id)
  const rarity = item?.rarity ?? 'normal'
  const base = item?.color ? hexRgb(item.color) : CREAM
  const color = props.tint ?? (rarity === 'normal' ? lift(base) : RARE_TINT[rarity as 'gilded' | 'iridescent'] ?? base)
  return <Icon name={itemGlyph(props.id)} size={props.size} color={color} />
}
// An item's own colour, lightened so it still reads on the dark panels.
const lift = (c: Color4) => Color4.create(Math.min(1, c.r * 0.6 + 0.4), Math.min(1, c.g * 0.6 + 0.4), Math.min(1, c.b * 0.6 + 0.4), 1)
const hexRgb = (h: string) => Color4.create(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, 1)
export function Icon(props: { name: IconName; size: number; color?: Color4 }) {
  return (
    <UiEntity
      uiTransform={{ width: props.size, height: props.size, flexShrink: 0 }}
      uiBackground={{ textureMode: 'stretch', texture: { src: `assets/scene/Images/icons/${props.name}.png` }, color: onDark(props.color ?? INK) }}
    />
  )
}

// Victorian academy trim (KJ, 15 Dec playtest: "make the boxes more Victorian academia"): a thin second gold rule inside the frame, like
// the double rule on a bound book's label, and a small brass stud at each corner. Square-ish corners go with it. Put it FIRST inside
// a framed box (it is drawn beneath whatever follows, so it never covers a button), and give the box at least `inset` of padding.
const STUD = 7
export function Trim(props: { inset?: number; rule?: boolean }) {
  const i = props.inset ?? 6
  const stud = (key: string, pos: { top?: number; bottom?: number; left?: number; right?: number }) => (
    <UiEntity key={key} uiTransform={{ positionType: 'absolute', position: pos, width: STUD, height: STUD, borderRadius: 1, pointerFilter: 'none' }} uiBackground={{ color: BRASS }} />
  )
  const o = Math.max(0, i - 2)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}>
      {props.rule !== false && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: i, left: i, right: i, bottom: i }, borderWidth: 1, borderColor: STITCH, borderRadius: 2, pointerFilter: 'none' }} />}
      {stud('tl', { top: o, left: o })}
      {stud('tr', { top: o, right: o })}
      {stud('bl', { bottom: o, left: o })}
      {stud('br', { bottom: o, right: o })}
    </UiEntity>
  )
}

// The leather cover: stitching inset from the edge, and a ribbon down from the top. Children go inside the stitching.
// fit: as tall as its contents (the HUD card) instead of filling its parent (a panel).
export function Leather(props: { pad: number; ribbon?: boolean; fit?: boolean; children?: ReactEcs.JSX.Element | (ReactEcs.JSX.Element | null | false)[] | null }) {
  const fill = props.fit ? {} : { height: '100%' as const }
  return (
    <UiEntity uiTransform={{ width: '100%', ...fill, padding: 5, borderRadius: 5, borderWidth: 2, borderColor: BRASS }} uiBackground={{ color: LEATHER }}>
      <Trim rule={false} inset={9} />
      <UiEntity uiTransform={{ width: '100%', ...fill, padding: props.pad - 5, borderRadius: 3, borderWidth: 2, borderColor: STITCH, flexDirection: 'column' }}>
        {props.children}
      </UiEntity>
      {props.ribbon && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, right: '12%' }, width: 14, height: 46, borderRadius: 2 }} uiBackground={{ color: MAROON }} />}
    </UiEntity>
  )
}

// grow: `height` is only the least height; the label takes as many lines as its text needs at this width, so a long line at a
// big UI size pushes the next one down instead of printing over it (KJ, 17 Nov: the field guide's stats overlapped). Opt-in
// while it is checked on both explorers; GROW_ALL turns it on for every label.
const GROW_ALL = false
export function Text(props: { value: string; size: number; color: Color4; height: number; align?: 'middle-left' | 'middle-center' | 'middle-right'; grow?: boolean; nowrap?: boolean }) {
  const grow = props.grow || GROW_ALL
  return (
    <Label
      value={props.value}
      fontSize={props.size}
      color={onDark(props.color)}
      font="serif"
      textWrap={props.nowrap ? 'nowrap' : 'wrap'} // nowrap: numbers and prices never break over two lines (KJ, 11 Dec: "40 / 0")
      textAlign={props.align ?? 'middle-left'}
      uiTransform={grow ? { width: '100%', minHeight: props.height, flexShrink: 0 } : { width: '100%', height: props.height, flexShrink: 0 }}
    />
  )
}

// A round icon button (the close X, the card's journal buttons). highlight: something waiting, so it pulses gold.
export function IconButton(props: { id: string; icon: IconName; size: number; onPress: () => void; highlight?: boolean; badge?: string }) {
  return (
    <UiEntity
      uiTransform={{ width: props.size, height: props.size, borderRadius: props.size / 2, ...raised(INK, 2, props.id), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(props.id, props.highlight ? pulse(PANEL, GLOW) : PANEL) }}
      onMouseDown={press(props.id, props.onPress)}
    >
      <Icon name={props.icon} size={Math.round(props.size * 0.58)} />
      {props.badge && (
        // Bigger with a gold rim (16 Nov: "1/3" and "!" were hard to see on phones).
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: -10, right: -14 }, height: Math.round(props.size * 0.56), minWidth: Math.round(props.size * 0.56), padding: { left: 6, right: 6 }, borderRadius: Math.round(props.size * 0.28), borderWidth: 2, borderColor: GOLD, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: MAROON }}>
          <Label value={props.badge} fontSize={Math.round(props.size * 0.42)} color={PAPER} uiTransform={{ height: Math.round(props.size * 0.56) }} />
        </UiEntity>
      )}
    </UiEntity>
  )
}

// A journal page: the leather cover with the title in gold, a round X to close, the body, and a footer line.
// leavePulse: nothing left to do here, so the X pulses.
export function Panel(props: { title: string; footer: string; body: ReactEcs.JSX.Element; leavePulse?: boolean }) {
  const L = layout()
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: L.panel.left, top: L.panel.top }, width: L.panel.width, height: L.panel.height }}>
      <Leather pad={L.pad} ribbon>
        <UiEntity uiTransform={{ width: '100%', height: L.header, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <UiEntity uiTransform={{ width: '75%', height: L.header }}>
            <Text value={props.title} size={L.title} color={GOLD} height={L.header} />
          </UiEntity>
          <IconButton id="leave" icon="close" size={L.leave.h} onPress={closePanel} highlight={props.leavePulse} />
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', flexGrow: 1, flexShrink: 1, flexDirection: 'row', margin: { top: L.pad / 2 }, overflow: 'hidden' }}>{props.body}</UiEntity>
        {props.footer !== '' && (
          <UiEntity uiTransform={{ width: '100%', height: L.noteH, margin: { top: L.pad / 2 }, flexShrink: 0 }}>
            <Text value={props.footer} size={L.note} color={GOLD} height={L.noteH} />
          </UiEntity>
        )}
      </Leather>
    </UiEntity>
  )
}

export function SatchelSlot(entry: Stack | undefined, index: number, selected: string | null, onPick?: (s: Stack) => void, pulseSamples = false) {
  const L = layout().slot
  const isSample = entry?.kind === 'sample'
  const picked = isSample && selected === entry.id
  const label = entry ? `${itemName(entry.id)}${entry.count > 1 ? ` x${entry.count}` : ''}` : ''
  return (
    <UiEntity
      key={`slot${index}`}
      uiTransform={{ width: isMobile() ? '46%' : L.w, height: L.h, margin: isMobile() ? { top: L.m, bottom: L.m, left: '2%', right: '2%' } : L.m, padding: 4, borderWidth: pulseSamples && isSample ? 4 : 2, borderRadius: 6, borderColor: picked ? SELECTED : pulseSamples && isSample ? pulse(GOLD, MAROON) : GOLD, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      uiBackground={{ color: tapped(`slot${index}`, entry ? PANEL : GREEN) }}
      onMouseDown={press(`slot${index}`, () => entry && onPick?.(entry))}
    >
      {/* The name gets the whole slot (playtest 12 Nov: a three-line name ran into a "bait" label under it). Bait names say
          "bait"; samples are in ink, bait faded. */}
      {/* Picture first (KJ, 24 Nov: nobody reads): the item's glyph and its count, the name small underneath. */}
      {entry ? (
        <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ItemIcon id={entry.id} size={Math.round(L.h * 0.5)} />
            {entry.count > 1 && (
              <UiEntity uiTransform={{ width: Math.round(L.name * 2.4), height: Math.round(L.h * 0.5), flexShrink: 0 }}>
                <Text value={`x${entry.count}`} size={L.name} color={INK} height={Math.round(L.h * 0.5)} align="middle-center" />
              </UiEntity>
            )}
          </UiEntity>
          <Text value={itemName(entry.id)} size={Math.max(10, Math.round(L.name * 0.62))} color={isSample ? INK : FADED} height={Math.round(L.h * 0.3)} align="middle-center" />
        </UiEntity>
      ) : (
        <Text value={label} size={L.name} color={FADED} height={L.h - 8} align="middle-center" />
      )}
    </UiEntity>
  )
}

// The green satchel column: Guineas, slots (empty ones dashed-green), how full it is, then any extra content.
// pulseSamples: samples are the thing to press next (the library, before one is picked).
// Previous / "2 / 5" / Next. Every child has a fixed share of the row: a full-width label between the buttons
// squeezed them to nothing (playtest 11 Nov: "Previous" one letter per line, Next pushed off the panel).
export function Pager(props: { index: number; count: number; onGo: (index: number) => void; prev?: string; next?: string }) {
  const L = layout()
  const button = (label: string, enabled: boolean, to: number) => (
    <UiEntity
      uiTransform={{ width: '38%', height: L.leave.h, borderRadius: 6, ...(enabled ? raised(INK, 2, `pager${label}`) : { borderWidth: 2, borderColor: FADED }), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(`pager${label}`, enabled ? MAROON : PANEL_DIM) }}
      onMouseDown={press(`pager${label}`, () => enabled && props.onGo(to))}
    >
      <Text value={label} size={L.leave.size} color={enabled ? PAPER : FADED} height={L.leave.h} align="middle-center" />
    </UiEntity>
  )
  return (
    <UiEntity uiTransform={{ width: '100%', height: L.leave.h, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
      {button(props.prev ?? 'Previous', props.index > 0, props.index - 1)}
      <UiEntity uiTransform={{ width: '20%', height: L.leave.h, borderRadius: 6, borderWidth: 2, borderColor: INK, flexShrink: 0 }} uiBackground={{ color: PANEL }}>
        <Text value={`${props.index + 1} / ${props.count}`} size={L.leave.size} color={INK} height={L.leave.h} align="middle-center" />
      </UiEntity>
      {button(props.next ?? 'Next', props.index < props.count - 1, props.index + 1)}
    </UiEntity>
  )
}

// samplesOnly: just the samples, no empty slots (the library: bait there only confused, playtest 12 Nov).
export function SatchelPanel(props: { width: Pct; selected?: string | null; onPick?: (s: Stack) => void; extra?: ReactEcs.JSX.Element; pulseSamples?: boolean; samplesOnly?: boolean }) {
  const L = layout()
  const all = satchel()
  const contents = props.samplesOnly ? all.filter((s) => s.kind === 'sample') : all
  const carried = all.reduce((n, s) => n + s.count, 0)
  const limit = carryLimit()
  const samples = contents.reduce((n, s) => n + s.count, 0)
  const slots: (Stack | undefined)[] = props.samplesOnly ? contents : [...contents, ...Array.from({ length: Math.max(0, limit - carried) }, () => undefined)]
  const status = props.samplesOnly
    ? samples > 0 ? `${samples} sample${samples === 1 ? '' : 's'} to hand in` : 'No samples. Look along the trails.'
    : `${carried} of ${limit} slots carried${carried > limit ? '. Too full: hand some in.' : ''}`
  return (
    <UiEntity uiTransform={{ width: props.width, height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: GREEN }}>
      <UiEntity uiTransform={{ width: '100%', height: L.col.titleH, flexDirection: 'row', justifyContent: 'space-between', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: '60%', height: L.col.titleH }}>
          <Text value={isMobile() ? 'Satchel' : 'Your satchel'} size={L.col.title} color={GOLD} height={L.col.titleH} />
        </UiEntity>
        <UiEntity uiTransform={{ width: '38%', height: L.col.titleH, borderRadius: 6, padding: { right: 8 } }} uiBackground={{ color: FRAME }}>
          <Text value={`${client.record?.guineas ?? 0} Guineas`} size={L.col.line} color={GOLD} height={L.col.titleH} align="middle-right" />
        </UiEntity>
      </UiEntity>
      <Text value={status} size={L.col.line} color={PAPER} height={L.col.lineH} />
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', flexWrap: 'wrap', flexShrink: 0 }}>{slots.map((e, i) => SatchelSlot(e, i, props.selected ?? null, props.onPick, props.pulseSamples ?? false))}</UiEntity>
      {props.extra ?? null}
    </UiEntity>
  )
}
