import { isMobile } from '@dcl/sdk/platform'
// Admin panel, for wallets in the server's ADMIN_ADDRESSES only (the server says who, and checks every request).
// Lists everyone in the scene with a button to restart their goal track, so onboarding can be replayed in tests.
import { forceRain } from '../rain'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { getPlayer } from '@dcl/sdk/players'
import { room } from '../../shared/messages'
import { hud } from '../hud'
import { Color4 } from '@dcl/sdk/math'
import { rumoured } from '../../../shared/rumours'
import { VoteWant } from '../../../shared/types'
import type { VoteReport } from '../../../shared/vote'
import { avatarName, client, latency, medianMs } from '../state'
import { toggleTrace } from './trace'
import { toggleGallery, galleryShown, toggleToon, toonOn } from '../world/gallery'
import { perf, toggleBiggerWorldLoad } from '../perf'
import { encounter, paceNow, paceTop } from '../pace'
import { closePanel, FADED, GOLD, Icon, IconName, INK, layout, LOVE, MAROON, openPanel, Panel, PANEL_DIM, panelShowing, PAPER, press, raised, tapped, Text } from './kit'

export const openAdmin = () => openPanel('admin', null)

function players(): { address: string; name: string; me: boolean }[] {
  const mine = getPlayer()?.userId.toLowerCase()
  const out: { address: string; name: string; me: boolean }[] = []
  for (const [, id] of engine.getEntitiesWith(PlayerIdentityData)) {
    const address = id.address.toLowerCase()
    out.push({ address, name: avatarName(id.address) || address.slice(0, 8), me: address === mine })
  }
  return out.sort((a, b) => Number(b.me) - Number(a.me))
}

function AdminButton(label: string, onPress: () => void) {
  const L = layout()
  return (
    <UiEntity
      uiTransform={{ width: '17%', height: L.row.buy.h, margin: { left: '1.5%', bottom: 6 }, borderRadius: 6, ...raised(INK, 2, `admin${label}`), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(`admin${label}`, MAROON) }}
      onMouseDown={press(`admin${label}`, onPress)}
    >
      <Text value={label} size={L.row.buy.size} color={PAPER} height={L.row.buy.h} align="middle-center" />
    </UiEntity>
  )
}

// "New player" wipes a whole record, so it asks for a second tap within CONFIRM_MS.
const CONFIRM_MS = 3000
const confirming = new Map<string, number>()
function newPlayer(address: string) {
  if (Date.now() - (confirming.get(address) ?? 0) < CONFIRM_MS) {
    confirming.delete(address)
    room.send('adminResetNewPlayer', { address })
  } else confirming.set(address, Date.now())
}

// Empties the Book of Firsts: a second tap within CONFIRM_MS, as for "New player".
let clearFirstsAt = 0
function clearFirsts() {
  if (Date.now() - clearFirstsAt < CONFIRM_MS) {
    clearFirstsAt = 0
    room.send('adminClearFirsts', { dummy: true })
  } else clearFirstsAt = Date.now()
}

function Row(p: { address: string; name: string; me: boolean }) {
  const L = layout()
  const asking = Date.now() - (confirming.get(p.address) ?? 0) < CONFIRM_MS
  return (
    <UiEntity key={p.address} uiTransform={{ width: '100%', height: L.row.h + L.row.buy.h + 14, flexDirection: 'column', borderWidth: { bottom: 1 }, borderColor: FADED, flexShrink: 0 }}>
      <Text value={p.me ? `${p.name} (you)` : p.name} size={L.row.name} color={INK} height={L.row.h} />
      <UiEntity uiTransform={{ width: '100%', height: L.row.buy.h, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
        {AdminButton(isMobile() ? 'Goals' : 'Restart goals', () => room.send('adminResetGoals', { address: p.address }))}
        {AdminButton(isMobile() ? 'Quests' : 'Restart quests', () => room.send('adminResetQuests', { address: p.address }))}
        {AdminButton('Mutate pen', () => room.send('adminMutate', { address: p.address }))}
        {AdminButton('Restart guide', () => room.send('adminResetGuide', { address: p.address }))}
        {AdminButton(asking ? 'Sure? Tap' : 'New player', () => newPlayer(p.address))}
      </UiEntity>
    </UiEntity>
  )
}

// The community vote: the counts, then who answered what, grouped under the same marks the players tapped.
const ANSWERS: { want: VoteWant; title: string; glyph: IconName; tint: Color4 }[] = [
  { want: 'yes', title: 'Love it', glyph: 'heart', tint: LOVE },
  { want: 'perhaps', title: 'Maybe', glyph: 'question', tint: GOLD },
  { want: 'no', title: 'No', glyph: 'noentry', tint: INK }
]
function VoteSection(report: VoteReport) {
  const L = layout()
  const line = (text: string, key: string) => (
    <UiEntity key={key} uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
      <Text value={text} size={L.col.line} color={INK} height={L.col.lineH} grow />
    </UiEntity>
  )
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', margin: { bottom: 8 }, flexShrink: 0 }}>
      <Text value={report.counts} size={L.col.line} color={INK} height={L.col.lineH * 3} />
      {ANSWERS.map((a) => {
        const who = report.voices.filter((v) => v.want === a.want)
        return (
          <UiEntity key={`vote_${a.want}`} uiTransform={{ width: '100%', flexDirection: 'column', margin: { bottom: 6 }, flexShrink: 0 }}>
            <UiEntity uiTransform={{ width: '100%', height: L.col.titleH, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
              <Icon name={a.glyph} size={L.col.titleH - 6} color={a.tint} />
              <UiEntity uiTransform={{ width: '80%', height: L.col.titleH, margin: { left: 8 } }}>
                <Text value={`${a.title} (${who.length})`} size={L.col.title} color={INK} height={L.col.titleH} />
              </UiEntity>
            </UiEntity>
            {who.length === 0
              ? line('Nobody yet.', 'none')
              : who.map((v, i) => line(`${v.name}${v.creature ? `: ${rumoured.find((r) => r.id === v.creature)?.name ?? v.creature}` : ''}${v.admin ? ' (admin, not counted)' : ''}`, `v${i}`))}
          </UiEntity>
        )
      })}
      {report.earlier > 0 ? line(`${report.earlier} earlier answers are on the vote sheet (votes.csv).`, 'earlier') : null}
    </UiEntity>
  )
}
// Tap once to fetch and show it, again to put it away.
function toggleVote() {
  if (client.voteReport) client.voteReport = null
  else room.send('adminVote', { dummy: true })
}

export function AdminBoard() {
  if (!client.isAdmin || !panelShowing('admin')) return null
  const L = layout()
  const footer = Date.now() < hud.noticeUntil ? hud.notice : isMobile() ? 'New player: tap twice.' : 'New player (tap twice): a full fresh start to replay onboarding, Settings kept. Goals: the goal track only. Quests: this week\'s quests restart and the player leaves this week\'s credits list.'
  const body = (
    <UiEntity uiTransform={{ width: '100%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL_DIM }}>
      <Text
        value={`Round trip: last tap answered in ${latency.lastMs || '-'} ms (median ${medianMs() || '-'} ms over ${latency.samples.length}). Ping ${latency.pingMs || '-'} ms. Server ${client.serverTicksPerS || '-'} ticks/s.`}
        size={L.col.line}
        color={INK}
        height={L.col.lineH * 2}
      />
      <Text
        value={`This device: ${perf.fps || '-'} fps (slowest frame ${perf.slowestMs || '-'} ms), ${perf.entities || '-'} entities, UI canvas ${perf.canvas || '-'}.${perf.extra ? ' Bigger-World load ON.' : ''}`}
        size={L.col.line}
        color={INK}
        height={L.col.lineH * 2}
      />
      <Text value={`Your pace: ${paceNow().toFixed(1)} m/s now, ${paceTop().toFixed(1)} top over 8 s. Creep limit ${encounter.creepMaxSpeed} m/s: walk slowly past it, then jog, and read the top figure on desktop and on a phone.`} size={L.col.line} color={INK} height={L.col.lineH * 3} />
      <UiEntity uiTransform={{ width: '100%', minHeight: L.row.buy.h + 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 }}>
        {AdminButton(perf.extra ? 'Load off' : 'More trees', toggleBiggerWorldLoad)}
        {AdminButton('Tracking', () => room.send('adminTracking', { dummy: true }))}
        {AdminButton(client.voteReport ? 'Vote off' : 'Vote', toggleVote)}
        {AdminButton('Grand Hunt', () => room.send('adminGrandHunt', { dummy: true }))}
        {AdminButton('Rain 1 min', () => forceRain())}
        {AdminButton('Night', () => room.send('adminNight', { dummy: true }))}
        {AdminButton('Fog bank', () => room.send('adminFog', { dummy: true }))}
        {AdminButton('+1,000 G', () => room.send('adminGuineas', { amount: 1000 }))}
        {AdminButton('+10,000 G', () => room.send('adminGuineas', { amount: 10000 }))}
        {AdminButton('+1 hour', () => room.send('adminHour', { dummy: true }))}
        {AdminButton(Date.now() - clearFirstsAt < CONFIRM_MS ? 'Sure? Tap' : 'Clear Firsts', clearFirsts)}
        {AdminButton(galleryShown() ? 'Gallery off' : 'Gallery', toggleGallery)}
        {AdminButton('Trace demo', () => {
          closePanel()
          toggleTrace()
        })}
        {AdminButton(toonOn() ? 'Toon off' : 'Toon', toggleToon)}
      </UiEntity>
      {client.voteReport ? VoteSection(client.voteReport) : null}
      <Text value="Scholars in the scene" size={L.col.title} color={INK} height={L.col.titleH} />
      {players().map((p) => Row(p))}
    </UiEntity>
  )
  return <Panel title="Admin" footer={footer} body={body} />
}
