// The Sanctuary panel (shared/sanctuary.ts): your residents and their looks. Opened from the card's Sanctuary icon
// anywhere. It earns nothing: it is a refuge.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import creaturesJson from '../../../shared/data/creatures.json'
import { capacityOf, feedBonus, mutationById, insidePen, mutationsSeen, residentsOf, sanctuary } from '../../../shared/sanctuary'
import { CreatureDef, Resident } from '../../../shared/types'
import { client, myPen, playerXZ, sendIntent } from '../state'
import { leadToPen } from '../onboarding'
import { hud } from '../hud'
import { tierWord } from '../greybox'
import { closePanel, FADED, INK, layout, MAROON, openPanel, Pager, Panel, PANEL, PANEL_DIM, panelShowing, PAPER, press, raised, tapped, Text } from './kit'

const creatures = creaturesJson as unknown as CreatureDef[]
const PER_PAGE = () => (isMobile() ? 2 : 3) // phones: two at the bigger text (13 Nov)
const view = { page: 0 }

export const openSanctuary = () => openPanel('sanctuary', null)

// What a resident is up to (KJ, 25 Nov: say what it is working toward). A plain one has a daily chance of a new look
// (fed bait raises it); one that has changed shows its look.
function residentNote(r: Resident): string {
  const m = mutationById(r.mutation)
  if (m) return `${m.name} look · ${r.weightKg} kg`
  const chance = Math.round((sanctuary.dailyChance + feedBonus(r)) * 100)
  return `A new look may come overnight (${chance}%) · ${r.weightKg} kg`
}

// One resident: its name (mutation first: "Moonlit Gilded Bigfoot"), its note, and Walk: it comes out as your
// companion (phase 2).
function Row(r: Resident) {
  const L = layout().row
  const m = mutationById(r.mutation)
  const name = `${m ? `${m.name} ` : ''}${tierWord(r.rarity)}${creatures.find((c) => c.id === r.creature)?.name ?? 'Creature'}`
  const id = `walk${r.id}`
  return (
    <UiEntity key={r.id} uiTransform={{ width: '100%', height: L.h, flexDirection: 'row', alignItems: 'center', borderWidth: { bottom: 1 }, borderColor: FADED, flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: '56%', height: L.h, flexDirection: 'column', justifyContent: 'center' }}>
        <Text value={name} size={L.name} color={m ? MAROON : INK} height={L.nameH} />
        <Text value={residentNote(r)} size={L.note} color={FADED} height={L.noteH} />
      </UiEntity>
      <UiEntity
        uiTransform={{ width: L.buy.w, height: L.buy.h, margin: { left: '4%' }, borderRadius: 6, ...raised(INK, 2, id), alignItems: 'center', justifyContent: 'center' }}
        uiBackground={{ color: tapped(id, PANEL_DIM) }}
        onMouseDown={press(id, () => {
          if (sendIntent({ type: 'walkResident', residentId: r.id })) closePanel() // out you go: the panel would hide it
        })}
      >
        <Text value="Walk" size={L.buy.size} color={INK} height={L.buy.h} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}

export function SanctuaryBoard() {
  if (!panelShowing('sanctuary')) return null
  const L = layout()
  const rec = client.record
  const list = [...residentsOf(rec)].reverse() // newest first
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE()))
  view.page = Math.min(view.page, pages - 1)
  const footer = Date.now() < hud.noticeUntil ? hud.notice : ''
  const body = (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'row' }}>
      <UiEntity uiTransform={{ width: '100%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL }}>
        <Text value={isMobile() ? `Residents ${list.length}/${capacityOf(rec)}` : `Residents ${list.length} of ${capacityOf(rec)} · new looks ${mutationsSeen(rec)} of ${sanctuary.mutations.length}`} size={L.col.title - 4} color={INK} height={L.col.titleH} />
        {myPen() !== undefined && !insidePen(myPen(), playerXZ() ?? { x: 0, z: 0 }, 3) && (
          <UiEntity
            uiTransform={{ width: L.row.buy.w * 1.8, height: L.row.buy.h, margin: { bottom: L.col.pad }, borderRadius: 6, ...raised(INK, 2, 'penWay'), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
            uiBackground={{ color: tapped('penWay', MAROON) }}
            onMouseDown={press('penWay', () => {
              leadToPen()
              closePanel()
            })}
          >
            <Text value="Show me the way" size={L.row.buy.size} color={PAPER} height={L.row.buy.h} align="middle-center" />
          </UiEntity>
        )}
        {list.length === 0 && <Text value="Lead a friend in to keep it here." size={L.col.line} color={FADED} height={L.col.lineH * 2} />}
        {list.slice(view.page * PER_PAGE(), (view.page + 1) * PER_PAGE()).map((r) => Row(r))}
        {pages > 1 && (
          <UiEntity uiTransform={{ width: '100%', margin: { top: L.col.pad }, flexShrink: 0 }}>
            <Pager index={view.page} count={pages} onGo={(i) => (view.page = i)} />
          </UiEntity>
        )}
      </UiEntity>
    </UiEntity>
  )
  return <Panel title="Your Sanctuary" footer={footer} body={body} />
}
