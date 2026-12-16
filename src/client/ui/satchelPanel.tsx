// The satchel and the pantry crate as squares (KJ, 27 Nov: "a square based inventory with drag and drop"): one square is one item, empty
// squares are the room left. Press a square and release it over the other grid to move it, or tap it and then tap where it should go (phones,
// and anything that does not report a release). The satchel opens from the HUD; at your own pantry crate both grids show side by side.
// Bait can be moved or dropped; samples stay in the satchel until they are filed.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, InputAction, inputSystem, PrimaryPointerInfo } from '@dcl/sdk/ecs'
import { isMobile } from '@dcl/sdk/platform'
import { larderCapacity, larderCount } from '../../../shared/sanctuary'
import { client, notify, sendIntent } from '../state'
import { hud } from '../hud'
import { playSound } from '../sfx'
import { keeperAt } from './dialogue'
import { feedFromPantry, larderSpot, moveAll, pantryUpgrades, upgradesForSale } from './larder'
import { carriedCount, carryLimit, FADED, GOLD, GREEN, INK, ItemIcon, itemName, MAROON, openPanel, Panel, PANEL, panelShowing, PAPER, press, raised, satchel, SELECTED, sized, tapped, Text } from './kit'

export const openSatchel = () => openPanel('satchel', null)
export const openPantry = () => openPanel('pantry', larderSpot())

const SIZES = {
  desktop: { cell: 58, gap: 6, head: 18, headH: 28, btnH: 44, btn: 17, pad: 12 },
  mobile: { cell: 36, gap: 4, head: 13, headH: 20, btnH: 30, btn: 12, pad: 6 }
}
const SMALL_ABOVE = 14 // a crate with more places than this draws smaller squares, so they all fit

type Zone = 'bag' | 'crate'
type Unit = { id: string; kind: 'sample' | 'bait' }
let held: (Unit & { zone: Zone; at: number }) | null = null

const bagUnits = (): Unit[] => satchel().flatMap((s) => Array.from({ length: s.count }, (): Unit => ({ id: s.id, kind: s.kind })))
const crateUnits = (): Unit[] => Object.entries(client.record?.larder ?? {}).flatMap(([id, n]) => Array.from({ length: Math.max(0, n) }, (): Unit => ({ id, kind: 'bait' })))
const librarian = () => keeperAt('library')?.name ?? 'the librarian'

// Move the held item. A refusal says why in the panel's footer and changes nothing.
function move(to: Zone | 'bin') {
  const h = held
  held = null
  if (!h) return
  if (h.kind === 'sample') return notify(to === 'crate' ? 'Only bait goes in the pantry.' : `Samples go to ${librarian()}.`)
  if (to === 'crate' && larderCount(client.record) >= larderCapacity(client.record)) return notify('The pantry is full.')
  if (to === 'bag' && carriedCount() >= carryLimit()) return notify('Your satchel is full.')
  const type = to === 'crate' ? 'stash' : to === 'bag' ? 'fetch' : 'drop'
  if (sendIntent({ type, itemId: h.id, count: 1 })) playSound('tap')
  else notify('Not just now.')
}

function down(zone: Zone, unit: Unit | undefined, at: number) {
  if (held && held.zone !== zone) return move(zone)
  const same = held?.zone === zone && held.at === at
  held = unit && !same ? { ...unit, zone, at } : null
}
// Released over the other grid: the end of a drag.
const up = (zone: Zone) => {
  if (held && held.zone !== zone) move(zone)
}

function Grid(zone: Zone, title: string, units: Unit[], places: number) {
  const S = sized(SIZES)
  const cell = places > SMALL_ABOVE ? Math.round(S.cell * 0.78) : S.cell
  const target = held !== null && held.zone !== zone
  return (
    <UiEntity uiTransform={{ flexDirection: 'column', flexGrow: 1, flexShrink: 1, flexBasis: 0, padding: S.pad, margin: { left: 3, right: 3 }, borderRadius: 6, borderWidth: 2, borderColor: target ? SELECTED : GOLD }} uiBackground={{ color: PANEL }}>
      <Text value={`${title}  ${units.length}/${places}`} size={S.head} color={INK} height={S.headH} />
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' }}>
        {Array.from({ length: Math.max(places, units.length) }, (_, i) => {
          const unit = units[i]
          const picked = held?.zone === zone && held.at === i
          return (
            <UiEntity
              key={`${zone}${i}`}
              uiTransform={{ width: cell, height: cell, margin: S.gap / 2, borderRadius: 6, borderWidth: picked ? 4 : 2, borderColor: picked ? SELECTED : unit ? GOLD : FADED, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              uiBackground={{ color: unit ? (unit.kind === 'sample' ? MAROON : PANEL) : GREEN }}
              onMouseDown={() => down(zone, unit, i)}
              onMouseUp={() => up(zone)}
            >
              {unit && <ItemIcon id={unit.id} size={Math.round(cell * 0.72)} />}
            </UiEntity>
          )
        })}
      </UiEntity>
    </UiEntity>
  )
}

function Button(id: string, label: string, onPress: () => void) {
  const S = sized(SIZES)
  return (
    <UiEntity key={id} uiTransform={{ height: S.btnH, flexGrow: 1, flexBasis: 0, margin: { left: 3, right: 3 }, borderRadius: 6, ...raised(INK, 2, id), alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: tapped(id, MAROON) }} onMouseDown={press(id, onPress)}>
      <Text value={label} size={S.btn} color={PAPER} height={S.btnH} align="middle-center" />
    </UiEntity>
  )
}

export function SatchelBoard() {
  const pantry = panelShowing('pantry')
  if (!pantry && !panelShowing('satchel')) {
    held = null
    return null
  }
  const S = sized(SIZES)
  const bag = bagUnits()
  const buttons = pantry
    ? [
        Button('pantryStore', 'Store all', () => moveAll('stash')),
        Button('pantryTake', 'Take all', () => moveAll('fetch')),
        ...((client.record?.residents ?? []).some((r) => !r.mutation) ? [Button('pantryFeed', 'Feed', feedFromPantry)] : []),
        ...(upgradesForSale() ? [Button('pantryUp', 'Upgrades', pantryUpgrades)] : [])
      ]
    : []
  // The bin: drag bait onto it, or tap bait and then it.
  const bin = (
    <UiEntity
      uiTransform={{ width: '100%', height: S.btnH, margin: { top: S.gap }, borderRadius: 6, borderWidth: 2, borderColor: held?.kind === 'bait' && held.zone === 'bag' ? SELECTED : FADED, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: PANEL }}
      onMouseDown={() => (held?.zone === 'bag' ? move('bin') : notify('Drag bait here to drop it.'))}
      onMouseUp={() => held?.zone === 'bag' && move('bin')}
    >
      <Text value="Drop" size={S.btn} color={held?.kind === 'bait' ? INK : FADED} height={S.btnH} align="middle-center" />
    </UiEntity>
  )
  const body = (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', overflow: 'scroll' }}>
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'stretch', flexShrink: 0 }}>
        {Grid('bag', 'Satchel', bag, carryLimit())}
        {pantry && Grid('crate', 'Pantry', crateUnits(), larderCapacity(client.record))}
      </UiEntity>
      {!pantry && bin}
      {pantry && <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', margin: { top: S.gap }, flexShrink: 0 }}>{buttons}</UiEntity>}
    </UiEntity>
  )
  const hint = held ? itemName(held.id) : pantry ? 'Drag bait across, or tap it and then the other side.' : bag.some((u) => u.kind === 'sample') ? `Samples go to ${librarian()}.` : 'Your samples and bait are kept here.'
  const footer = Date.now() < hud.noticeUntil ? hud.notice : hint
  return <Panel title={pantry ? 'Pantry crate' : `Satchel ${carriedCount()}/${carryLimit()}`} footer={footer} body={body} />
}

// Desktop: the held item follows the pointer while the button is down.
export function DragGhost() {
  if (held && !isMobile()) lively() // a drag is followed from its first frame
  if (!held || isMobile() || !inputSystem.isPressed(InputAction.IA_POINTER)) return null
  const at = PrimaryPointerInfo.getOrNull(engine.RootEntity)?.screenCoordinates
  if (!at) return null
  lively()
  const size = Math.round(sized(SIZES).cell * 0.72)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: at.x + 6, top: at.y + 6 }, width: size, height: size, pointerFilter: 'none' }}>
      <ItemIcon id={held.id} size={size} />
    </UiEntity>
  )
}
