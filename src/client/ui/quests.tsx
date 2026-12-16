// Module 4: the quest board, two tabs. Commissions: a few small Guinea tasks, open at once, each replaced when claimed
// (shared/commissions.ts). This week: the two weekly quests (the anchor first), progress, and Claim; the board comes
// from shared/quests.ts, the same draw the server uses. Progress comes from the player's own record. Readable
// anywhere; the courtyard noticeboard opens it too.
import { isRevealed } from '../../../shared/reveal'
import { shownCommissions } from '../../../shared/commissions'
import { mayInterrupt } from '../calm'
import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import { openExternalUrl } from '~system/RestrictedActions'
import { getPlayer } from '@dcl/sdk/players'
import linksJson from '../../../shared/data/links.json'
import economyJson from '../../../shared/data/economy.json'
import { boardFor, isoWeekKey, questById } from '../../../shared/quests'
import { commissionById } from '../../../shared/commissions'
import { CommissionProgress, EconomyConfig, PlayerRecord, QuestDef, QuestProgress } from '../../../shared/types'
import { client, sendIntent, serverNow } from '../state'
import { hud } from '../hud'
import { closePanel, FADED, GLOW, GOLD, Icon, INK, layout, MAROON, ON_GOLD, openPanel, Pager, Panel, PANEL, PANEL_DIM, panelShowing, press, pulse, raised, SELECTED, sized, tapped, Text, WARN } from './kit'

const economy = economyJson as unknown as EconomyConfig
const WEEK_MS = 7 * 86_400_000

const SIZES = {
  desktop: { cardH: 190, paidH: 290, title: 24, line: 16, lineH: 26, bar: 14, claim: { w: 260, h: 56, size: 21 }, rowH: 92, tabH: 50, tab: 19 },
  mobile: { cardH: 178, paidH: 232, title: 18, line: 13, lineH: 20, bar: 10, claim: { w: 190, h: 46, size: 16 }, rowH: 64, tabH: 34, tab: 14 }
}
const sizes = () => sized(SIZES)

type BoardTab = 'commissions' | 'week'
const questsPage = { index: 0, tab: 'commissions' as BoardTab }
// Opens on whichever tab has a reward waiting (weekly first), else where the player left it.
export function openQuests() {
  questsPage.tab = claimable().length > 0 ? 'week' : commissionsReady() > 0 ? 'commissions' : questsPage.tab
  openPanel('quests', null)
}

// The commissions board in the hall opens straight onto the Commissions tab.
export function openCommissions() {
  questsPage.tab = 'commissions'
  openPanel('quests', null)
}

// Finished commissions waiting for a claim.
export const commissionsReady = () => shownCommissions(client.record).filter((o) => o.completedAt !== null).length

export const progressOf = (q: QuestDef, week: string): QuestProgress | undefined =>
  client.record?.quests.find((p) => p.questId === q.id && p.weekKey === week)

// Finished but unclaimed, this week or last: the HUD's Quests button turns gold for these.
export function claimable(): QuestProgress[] {
  const lastWeek = isoWeekKey(serverNow() - WEEK_MS)
  return (client.record?.quests ?? []).filter((p) => p.weekKey >= lastWeek && p.completedAt !== null && p.claimedAt === null)
}

// The Marketplace Credits promise, in words a new player can act on. Shown wherever a paid quest is.
export const creditsLine = () =>
  isMobile()
    ? `Marketplace Credits for the first ${economy.paidCapPerWeek} scholars to finish each week, sent to your wallet weekly by the Cryptid Academy team.`
    : `Marketplace Credits: the first ${economy.paidCapPerWeek} scholars to finish this quest each week receive Marketplace Credits, sent to their wallet once a week by the Cryptid Academy team. Log in with a wallet, not as a guest.`

const celebrate = { questId: null as string | null, dueAt: 0 }
// The card waits for a quiet screen (KJ, 26 Nov: it landed on top of the befriending, the ink page and Mr Quill).
const CARD_WAIT_MS = 1500
engine.addSystem(() => {
  if (celebrate.dueAt === 0 || Date.now() < celebrate.dueAt || !mayInterrupt() || Date.now() < hud.noticeUntil || !isRevealed(client.record, 'quests')) return // after the line on screen, never with it
  celebrate.dueAt = 0
  openPanel('questDone', null)
})
// The progress entry the Quest complete card is about: this quest's latest completion.
const celebrateProgress = (q: QuestDef) =>
  (client.record?.quests ?? []).filter((p) => p.questId === q.id && p.completedAt !== null).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))[0]

// Watches the player's record: a quest that just completed opens the "Quest complete" card (playtest 11 Nov:
// finishing a quest had no celebration or nudge to claim).
export function noteQuests(before: PlayerRecord | null, next: PlayerRecord) {
  if (!before) return
  for (const p of next.quests) {
    const was = before.quests.find((b) => b.questId === p.questId && b.weekKey === p.weekKey)
    if (p.completedAt !== null && was?.completedAt == null && p.claimedAt === null) {
      celebrate.questId = p.questId
      celebrate.dueAt = Date.now() + CARD_WAIT_MS
    }
  }
}

function ClaimButton(id: string, guineas: number, claim: () => void) {
  const S = sizes()
  return (
    <UiEntity
      uiTransform={{ width: S.claim.w, height: S.claim.h, borderRadius: 6, ...raised(MAROON, 2, `claim${id}`), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(`claim${id}`, pulse(GOLD, SELECTED)) }}
      onMouseDown={press(`claim${id}`, claim)}
    >
      <Text value={`Claim ${guineas} Guineas`} size={S.claim.size} color={ON_GOLD} height={S.claim.h} align="middle-center" />
    </UiEntity>
  )
}

const claimQuest = (q: QuestDef, after?: () => void) =>
  ClaimButton(q.id, q.reward.guineas, () => {
    sendIntent({ type: 'claimQuest', questId: q.id })
    after?.()
  })

const links = linksJson as { discordUrl: string; creditsInfoUrl: string }

function openLink(url: string) {
  try {
    openExternalUrl({ url }).catch((e) => console.log('[LINK] failed:', e))
  } catch (e) {
    console.log('[LINK] threw:', e)
  }
}

// What happens next for Marketplace Credits: links out (Discord, the Foundation's page; hidden until set in
// shared/data/links.json), and for guests the one thing they must do to be paid (playtest 11 Nov: "how would this
// player get their credits?").
function CreditsFollowUp() {
  const S = sizes()
  const guest = getPlayer()?.isGuest === true
  const buttons = [
    links.discordUrl ? { label: 'Join our Discord', url: links.discordUrl } : null,
    links.creditsInfoUrl ? { label: 'How credits work', url: links.creditsInfoUrl } : null
  ].filter((b): b is { label: string; url: string } => b !== null)
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
      {guest && <Text value="You are playing as a guest. Log in with a wallet to receive credits." size={S.line} color={WARN} height={S.lineH * 2} align="middle-center" />}
      {buttons.length > 0 && (
        <UiEntity uiTransform={{ width: '100%', height: S.claim.h, margin: { top: 6 }, flexDirection: 'row', justifyContent: 'center' }}>
          {buttons.map((b) => (
            <UiEntity
              key={b.label}
              uiTransform={{ width: S.claim.w, height: S.claim.h, margin: { left: 6, right: 6 }, borderRadius: 6, ...raised(MAROON, 2, `link${b.label}`), alignItems: 'center', justifyContent: 'center' }}
              uiBackground={{ color: tapped(`link${b.label}`, PANEL) }}
              onMouseDown={press(`link${b.label}`, () => openLink(b.url))}
            >
              <Text value={b.label} size={S.claim.size - 2} color={INK} height={S.claim.h} align="middle-center" />
            </UiEntity>
          ))}
        </UiEntity>
      )}
    </UiEntity>
  )
}

const shortWallet = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

// The player's place for a paid quest, in plain words: which place, and the wallet the credits go to.
function PlaceLine(p: QuestProgress | undefined) {
  const S = sizes()
  if (!p || p.completedAt === null) return null
  const c = p.credit
  const wallet = getPlayer()?.userId ?? ''
  const waited = serverNow() - p.completedAt > 90_000 // the server answers in seconds; past this, say so
  const text = !c
    ? waited
      ? 'Your place is unconfirmed. Ask on our Discord.'
      : 'Recording your place...'
    : c.eligible
      ? `You placed #${c.rank} of ${economy.paidCapPerWeek} this week. Credits go to ${shortWallet(wallet)}.`
      : c.rank === null
        ? 'Guests cannot receive credits. Log in with a wallet next time.'
        : `You placed #${c.rank}. All ${economy.paidCapPerWeek} places were taken this week.`
  return (
    <UiEntity uiTransform={{ width: '100%', height: S.lineH * 2, margin: { top: 6 }, padding: { left: 10, right: 10 }, borderRadius: 6, borderWidth: 2, borderColor: c?.eligible ? GOLD : FADED, flexShrink: 0 }} uiBackground={{ color: PANEL }}>
      <Text value={text} size={S.line} color={c?.eligible ? MAROON : INK} height={S.lineH * 2} align="middle-center" />
    </UiEntity>
  )
}

function CreditsBox(height: number, size: number) {
  return (
    <UiEntity uiTransform={{ width: '100%', height, padding: { left: 10, right: 10 }, margin: { top: 6 }, borderRadius: 6, flexShrink: 0 }} uiBackground={{ color: GOLD }}>
      <Text value={creditsLine()} size={size} color={ON_GOLD} height={height} />
    </UiEntity>
  )
}

// The "Quest complete" card: centred, gold-edged, one big Claim button.
export function QuestDoneCard() {
  if (!panelShowing('questDone')) return null
  const q = celebrate.questId ? questById(celebrate.questId) : undefined
  if (!q) return null
  const S = sizes()
  const close = () => {
    celebrate.questId = null
    closePanel()
  }
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
      <UiEntity uiTransform={{ width: isMobile() ? '62%' : '46%', padding: 22, borderRadius: 10, borderWidth: 3, borderColor: GOLD, flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: PANEL }}>
        <Text value="Quest complete!" size={S.title + 10} color={MAROON} height={S.title + 22} align="middle-center" />
        <Text value={q.text} size={S.title} color={INK} height={S.title + 12} align="middle-center" />
        {q.paid && CreditsBox(S.lineH * 4, S.line)}
        {q.paid && PlaceLine(celebrateProgress(q))}
        {q.paid && CreditsFollowUp()}
        <UiEntity uiTransform={{ width: '100%', height: S.claim.h + 16, margin: { top: 12 }, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          {claimQuest(q, close)}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

// Time until Monday 00:00 UTC, as "3 days" or "5 hours".
function untilReset(now: number): string {
  const d = new Date(now)
  const day = d.getUTCDay() || 7
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 8 - day)
  const hours = Math.ceil((next - now) / 3_600_000)
  return hours > 36 ? `${Math.round(hours / 24)} days` : `${hours} hour${hours === 1 ? '' : 's'}`
}

// "14 of 20 places left this week", from the server's credits log, so players see the cap before they start (and
// the advert's promise stays honest). Nothing while the count is unknown or from an earlier week.
function placesText(): string {
  const p = client.places
  if (!p || p.week !== isoWeekKey(serverNow())) return ''
  return p.left > 0 ? `${p.left} of ${economy.paidCapPerWeek} places left this week` : `All ${economy.paidCapPerWeek} places taken this week`
}

function Card(q: QuestDef, p: QuestProgress | undefined, label: string) {
  const S = sizes()
  const count = p?.count ?? 0
  const done = p?.completedAt != null
  const claimed = p?.claimedAt != null
  const status = claimed ? 'Reward claimed.' : done ? 'Complete. Claim your reward.' : `Reward: ${q.reward.guineas} Guineas.`
  return (
    <UiEntity key={`${label}${q.id}`} uiTransform={{ width: '100%', height: q.paid ? S.paidH : S.cardH, margin: { bottom: 12 }, padding: 14, borderRadius: 8, borderWidth: 2, borderColor: q.paid ? GOLD : FADED, flexDirection: 'column', flexShrink: 0 }} uiBackground={{ color: PANEL }}>
      <UiEntity uiTransform={{ width: '100%', height: S.lineH, flexDirection: 'row', justifyContent: 'space-between', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: '45%', height: S.lineH }}>
          <Text value={label} size={S.line} color={q.paid ? WARN : FADED} height={S.lineH} />
        </UiEntity>
        {q.paid && p?.completedAt == null && (
          <UiEntity uiTransform={{ width: '55%', height: S.lineH }}>
            <Text value={placesText()} size={S.line} color={client.places?.left === 0 ? WARN : MAROON} height={S.lineH} align="middle-right" />
          </UiEntity>
        )}
      </UiEntity>
      <Text value={q.text} size={S.title} color={INK} height={textLines(q.text, S.title, isMobile() ? 0.36 : 0.5) * (S.title + 8) + 2} />
      <UiEntity uiTransform={{ width: '100%', height: S.bar, margin: { top: 6, bottom: 6 }, borderRadius: 4, flexShrink: 0 }} uiBackground={{ color: PANEL_DIM }}>
        <UiEntity uiTransform={{ width: `${Math.round((Math.min(count, q.count) / q.count) * 100)}%`, height: '100%', borderRadius: 4 }} uiBackground={{ color: GOLD }} />
      </UiEntity>
      {q.paid && (p?.completedAt != null ? PlaceLine(p) : CreditsBox(S.lineH * (isMobile() ? 2 : 3), S.line - 1))}
      {isMobile() ? (
        // Phones: the count and the reward on one line, the coin standing for "Guineas" (KJ, 18 Nov: too much text).
        <UiEntity uiTransform={{ width: '100%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <UiEntity uiTransform={{ height: S.lineH, flexDirection: 'row', alignItems: 'center' }}>
            <UiEntity uiTransform={{ width: (S.line + 2) * 4, height: S.lineH }}>
              <Text value={`${Math.min(count, q.count)}/${q.count}`} size={S.line + 2} color={INK} height={S.lineH} />
            </UiEntity>
            <UiEntity uiTransform={{ margin: { left: 14 }, flexDirection: 'row', alignItems: 'center' }}>
              <Icon name="coin" size={S.line + 2} color={MAROON} />
              <UiEntity uiTransform={{ width: (S.line + 2) * 6, height: S.lineH }}>
              <Text value={claimed ? 'Claimed' : done ? 'Claim!' : `${q.reward.guineas}`} size={S.line + 2} color={claimed ? FADED : MAROON} height={S.lineH} />
              </UiEntity>
            </UiEntity>
          </UiEntity>
          {done && !claimed && claimQuest(q)}
        </UiEntity>
      ) : (
        <UiEntity uiTransform={{ width: '100%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <UiEntity uiTransform={{ width: '60%', height: S.lineH * 2, flexDirection: 'column' }}>
            <Text value={`${Math.min(count, q.count)} of ${q.count}`} size={S.line} color={INK} height={S.lineH} />
            <Text value={status} size={S.line} color={FADED} height={S.lineH} />
          </UiEntity>
          {done && !claimed && claimQuest(q)}
        </UiEntity>
      )}
    </UiEntity>
  )
}

// One open commission: what to do, progress, reward, and Claim once done.
// How many lines a text wraps to in about `share` of the screen's width (the renderer does not measure labels, so a long one
// overflowed into the line under it: KJ, 18 Nov, phone).
const canvasWidth = () => UiCanvasInformation.getOrNull(engine.RootEntity)?.width ?? 1280
const textLines = (text: string, size: number, share: number) => Math.max(1, Math.ceil((text.length * size * 0.6) / (canvasWidth() * share)))

function CommissionRow(o: CommissionProgress) {
  const c = commissionById(o.id)
  if (!c) return null
  const S = sizes()
  const done = o.completedAt !== null
  // Beside the Claim button the text has 58% of the row and wraps: give it room for two lines (big UI sizes overlapped).
  const share = (isMobile() ? 0.4 : 0.5) * (done ? 0.58 : 1) // roughly the text's share of the screen width
  const th = textLines(c.text, S.title, share) * (S.title + 8) + 2
  const sh = textLines(done ? 'Done! Claim it for a new one.' : `${o.count} of ${c.count}. Reward: ${c.reward.guineas} Guineas.`, S.line, share) * S.lineH
  const status = done ? 'Done! Claim it for a new one.' : `${o.count} of ${c.count}. Reward: ${c.reward.guineas} Guineas.`
  return (
    <UiEntity key={o.id} uiTransform={{ width: '100%', height: Math.max(S.rowH, th + sh + 24), margin: { bottom: 8 }, padding: { left: 12, right: 12 }, borderRadius: 8, borderWidth: 2, borderColor: done ? GOLD : FADED, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }} uiBackground={{ color: PANEL }}>
      <UiEntity uiTransform={{ width: done ? '58%' : '100%', height: th + sh, flexDirection: 'column' }}>
        <Text value={c.text} size={S.title} color={INK} height={th} />
        <Text value={status} size={S.line} color={done ? MAROON : FADED} height={sh} />
      </UiEntity>
      {done && ClaimButton(o.id, c.reward.guineas, () => sendIntent({ type: 'claimCommission', commissionId: o.id }))}
    </UiEntity>
  )
}

// stacked: one above the other (the phone layout's left column), else side by side.
function Tabs(stacked = false) {
  const S = sizes()
  const tabH = stacked ? Math.round(S.tabH * 1.6) : S.tabH // stacked tabs are narrow: room for "(1 to claim)" on a second line
  const tab = (id: BoardTab, label: string, ready: number) => {
    const picked = questsPage.tab === id
    return (
      <UiEntity
        key={id}
        uiTransform={{ width: stacked ? '100%' : '49%', height: tabH, margin: stacked ? { bottom: 6 } : undefined, borderRadius: 6, ...(picked ? { borderWidth: 2, borderColor: GOLD } : raised(INK, 2, `qtab${id}`)), alignItems: 'center', justifyContent: 'center' }}
        uiBackground={{ color: tapped(`qtab${id}`, picked ? PANEL : ready > 0 ? pulse(PANEL_DIM, GLOW) : PANEL_DIM) }}
        onMouseDown={press(`qtab${id}`, () => {
          questsPage.tab = id
          questsPage.index = 0
        })}
      >
        <Text value={ready > 0 ? `${label} (${ready} to claim)` : label} size={S.tab} color={picked ? MAROON : INK} height={tabH} align="middle-center" />
      </UiEntity>
    )
  }
  return (
    <UiEntity uiTransform={{ width: '100%', height: stacked ? (tabH + 6) * 2 : S.tabH, margin: stacked ? undefined : { bottom: 8 }, flexDirection: stacked ? 'column' : 'row', justifyContent: 'space-between', flexShrink: 0 }}>
      {tab('commissions', 'Commissions', commissionsReady())}
      {tab('week', 'This week', claimable().length)}
    </UiEntity>
  )
}

// Phones (playtest 16 Nov: the tabs, a quest card and the pager stacked past the panel's foot, so the board scrolled):
// a landscape phone has width to spare, so the tabs and the pager stand in a column on the left and the quest or the
// commissions fill the right, all on one screen. The column is 30% so the pager's "1 / 2" still fits.
function PhoneBoard(list: (ReactEcs.JSX.Element | null)[], pager: ReactEcs.JSX.Element | null) {
  const L = layout()
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'row' }}>
      <UiEntity uiTransform={{ width: '30%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', justifyContent: 'space-between' }} uiBackground={{ color: PANEL_DIM }}>
        {Tabs(true)}
        {pager}
      </UiEntity>
      <UiEntity uiTransform={{ width: '68%', height: '100%', margin: { left: '2%' }, padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL_DIM }}>
        {list}
      </UiEntity>
    </UiEntity>
  )
}

export function QuestBoard() {
  if (!panelShowing('quests')) return null
  const L = layout()
  const now = serverNow()
  const noticing = Date.now() < hud.noticeUntil
  if (questsPage.tab === 'commissions') {
    const rows = shownCommissions(client.record).map((o) => CommissionRow(o))
    const body = isMobile() ? (
      PhoneBoard(rows, null)
    ) : (
      <UiEntity uiTransform={{ width: '100%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL_DIM }}>
        {Tabs()}
        {rows}
      </UiEntity>
    )
    const footer = noticing ? hud.notice : ''
    return <Panel title="Quest board" footer={footer} body={body} />
  }
  const week = isoWeekKey(now)
  const lastWeek = isoWeekKey(now - WEEK_MS)
  const board = boardFor(week, client.record)
  // Last week's finished but unclaimed rewards stay claimable after the reset.
  const carried = (client.record?.quests ?? []).filter((p) => p.weekKey === lastWeek && p.completedAt !== null && p.claimedAt === null)
  const footer = noticing ? hud.notice : isMobile() ? '' : `New weekly quests in ${untilReset(now)} (Monday, UTC).`
  const cards: (() => ReactEcs.JSX.Element)[] = [
    ...board.map((q) => () => Card(q, progressOf(q, week), q.paid ? 'Foundation quest' : q.group ? 'Group quest' : 'This week')),
    ...carried.flatMap((p) => {
      const q = questById(p.questId)
      return q ? [() => Card(q, p, 'From last week')] : []
    })
  ]
  // Phones: one quest per page (playtest 11 Nov: two cards did not fit and the board cannot scroll).
  const paged = isMobile() && cards.length > 1
  questsPage.index = Math.min(questsPage.index, Math.max(0, cards.length - 1))
  const pager = paged ? <Pager index={questsPage.index} count={cards.length} onGo={(i) => (questsPage.index = i)} prev="Back" /> : null
  const body = isMobile() ? (
    PhoneBoard(paged ? [cards[questsPage.index]()] : cards.map((c) => c()), pager)
  ) : (
    <UiEntity uiTransform={{ width: '100%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL_DIM }}>
      {Tabs()}
      {cards.map((c) => c())}
    </UiEntity>
  )
  return <Panel title="Quest board" footer={footer} body={body} />
}
