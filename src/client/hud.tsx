import { isOpen } from '../../shared/features'
import { ClosePassLayer } from './closePass'
import ReactEcs, { ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { reportStep } from './funnel'
import { engine } from '@dcl/sdk/ecs'
import { openExternalUrl } from '~system/RestrictedActions'
import { isMobile } from '@dcl/sdk/platform'
import { photoState } from './world/photoZone'
import { pouredHearts } from './world/tea'
import { anyPanelOpen, panelShowing, carriedCount, carryLimit, FADED, GOLD, CREAM, Icon, pulse, IconButton, IconName, INK, ItemIcon, MAROON, ON_GOLD, PANEL, PANEL_DIM, PAPER, press, raised, SELECTED, sized, tapped, Text, WARN } from './ui/kit'
import { Color4 } from '@dcl/sdk/math'
import { site } from '../../shared/layout'
import { highlightAt } from './highlight'
import { heartsLive, heartsOf, MAX_HEARTS, WINDED_LINE } from '../../shared/health'
import { isRevealed } from '../../shared/reveal'
import { PhotoChip } from './ui/photoChip'
import hudJson from '../../shared/data/hud.json'
import itemsJson from '../../shared/data/items.json'
import { rarityOf, readsTier, rarityWord } from '../../shared/rarity'
import { tierBait, tierStep } from '../../shared/research'
import { easiest, whenGrows } from '../../shared/forage'
import { ItemDef } from '../../shared/types'
import { fogSecondsLeft } from './weather'
import { DialogueBox, keeperAt, startTalk, talkAt, talking } from './ui/dialogue'
import { howToRise, nextRankTitle, rankProgress, rankTitle, toNextRank } from '../../shared/ranks'
import { LoadingCover } from './ui/loading'
import { CoverLayer } from './ui/cover'
import { PurseStat, SparkleLayer } from './ui/sparkle'
import { DragGhost, openSatchel, SatchelBoard } from './ui/satchelPanel'
import { CounterBoard } from './ui/counter'
import { goToPrefect, lostNow, lostStamp } from './world/prefect'
import { baitLessonDue, GuideBoard, openGuide } from './ui/guide'
import { calm, focus, screenFree } from './calm'
import { lively, paced } from './ui/redraw'
import { closePassOn } from './closePass'
import { ToolRow } from './ui/toolRow'
import { PrintDock, PrintFlight, unseenPrint } from './ui/printflight'
import { UiWarmup } from './ui/warmup'
import { AdminBoard, openAdmin } from './ui/admin'
import { claimable, commissionsReady, openQuests, progressOf, QuestBoard, QuestDoneCard } from './ui/quests'
import { RewardCard } from './ui/rewardCard'
import { CareCard } from './ui/care'
import { boardFor, isoWeekKey } from '../../shared/quests'
import { compassOf, upgrades } from '../../shared/upgrades'
import { settingsOf } from '../../shared/settings'
import { currentGoal, fitsPresent, goalCount, guidedStep, ONBOARDING_LAST, residentToShow } from '../../shared/goals'
import { client, holdingFor, holdingSamples, notify, playerXZ, sendIntent, serverNow } from './state'
import { compassActive, fullStop, holdingFood, inBeat, needsDrink, tapCompass } from './onboarding'
import { fullAdvice } from '../../shared/satchel'
import { deskInReach } from './desks'
import { openSettings, SettingsBoard } from './ui/settings'
import { openSanctuary, SanctuaryBoard } from './ui/sanctuary'
import { hasSanctuary } from '../../shared/sanctuary'
import { offering, OfferOverlay } from './ui/offer'
import { InkInOverlay, inking } from './ui/inkin'
import { GrandStrip } from './ui/grandstrip'
import { TitleCard } from './ui/titlecard'
import { SketchCard, sketching } from './ui/sketchcard'
import { CameraOverlay, shooting } from './ui/camera'
import { TraceDemo, tracing } from './ui/trace'
import { HurtLayer, WarmGlow } from './ui/hurt'
import { OfferResultCard } from './ui/offerresult'
import { CameraFlash, cleanScreen, CompanionRow, EncounterJoin, WindupScreen } from './ui/companion'
import { foundNow, myCompanion } from './creatures/creatures'

// The HUD and every panel. The renderer uses screenInset 'interactable', so the explorer keeps all of it clear of
// its own HUD (chat, minimap, joystick) on every device. The root fills its area: the phone client clips children
// to their parent's box, so a size-less root shows nothing there. Panels hide the HUD and show notices themselves.
export const hud = { notice: '', noticeUntil: 0, noticeItem: '', refusal: '' } // noticeItem: the picture beside it; refusal: the last line that turned the player down

// ---------- The shout (KJ, 13 Nov: "gotta yell the your satchel's full") ----------
// A refusal that matters shows big and centred, over any open panel, for SHOUT_MS, with a short shake as it lands.
const SHOUT_MS = 3200
const SHAKE_MS = 350
const shoutCfg = (hudJson as unknown as { shouts?: { match: string; title: string; hint: string }[] }).shouts ?? []
const shoutState = { title: '', hint: '', at: 0, text: '', icon: '' as IconName | '', picture: '', spot: null as { x: number; z: number } | null }
// A full satchel says where to go (KJ, 25 Nov: less text, max impact; 30 Nov: one answer): a picture and the one place that takes it,
// lit with the golden mist for a while. Spare bait is sold to Mrs Thistle; a satchel mostly of samples goes to the library.
const THISTLE_PICTURE = 'assets/scene/Images/keeperThistle.png'
const thistle = () => keeperAt('counter')?.name ?? 'the counter'
function depositAdvice(): { hint: string; icon: IconName | ''; picture: string; spot: { x: number; z: number } } | null {
  const full = fullAdvice(client.record)
  if (full === 'bait') return { hint: `Sell spare bait to ${thistle()}`, icon: '', picture: THISTLE_PICTURE, spot: site.counter }
  if (full === 'samples') return { hint: 'Hand in samples at the library', icon: 'sample', picture: '', spot: site.library }
  return null
}
function Portrait(props: { src: string; size: number }) {
  return (
    <UiEntity uiTransform={{ width: props.size, height: props.size, flexShrink: 0, borderRadius: props.size / 2, borderWidth: 2, borderColor: GOLD }} uiBackground={{ textureMode: 'stretch', texture: { src: props.src } }} />
  )
}
const HIGHLIGHT_MS = 20000
// Returns true when the shout carries the message (the caller then skips the toast: KJ, 25 Nov, one notification per thing). The tap and the
// server's refusal both say the same thing within a moment; the second is swallowed (see `shouted`).
export function shoutFor(text: string): boolean {
  const known = shoutCfg.find((s) => text.includes(s.match))
  if (!known && !anyPanelOpen()) return false // in the world the toast is enough
  // No hearts: her picture, and the golden mist on her counter.
  const advice = known?.match === 'Satchel full' ? depositAdvice() : text === WINDED_LINE ? { hint: `No hearts left. Have a hot drink with ${thistle()}.`, icon: '' as const, picture: THISTLE_PICTURE, spot: site.counter } : null
  Object.assign(shoutState, { title: known?.title ?? text, hint: advice?.hint ?? known?.hint ?? '', at: Date.now(), text, icon: advice?.icon ?? '', picture: advice?.picture ?? '', spot: advice?.spot ?? null })
  return true
}
export const shouted = (text: string) => shoutState.text === text && Date.now() - shoutState.at < 1500

// "Turn round and go out" (KJ, 17 Nov): the first goal sends a new player out of the Academy, and the samples are all
// behind them. While they are still inside the building on that step, a quiet card says so, over the world, never a panel.
let insideSince = 0 // when the player came in (0 = outside)
const INSIDE_IDLE_MS = 25000
function LeavePrompt() {
  const g = currentGoal(client.record)
  const me = playerXZ()
  const b = site.building
  if (g?.id !== 'g01_sample' || !me || !b || anyPanelOpen() || inBeat()) {
    insideSince = 0
    return null
  }
  if (!(me.x > b[0] && me.x < b[2] && me.z > b[1] && me.z < b[3])) {
    insideSince = 0
    return null
  }
  // Only for a player who has been standing about inside for a while with no sample (KJ, 24 Nov: it was just in the way).
  if (insideSince === 0) insideSince = Date.now()
  if (Date.now() - insideSince < INSIDE_IDLE_MS) return null
  if (Date.now() < hud.noticeUntil) return null
  const S = sized(SIZES)
  // The lower parchment note (KJ, 19 Nov: the dark card ran under the Current Research card), the same spot as the toast.
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: isMobile() ? { bottom: '16%', left: S.toastLeft } : { top: S.toastTop, left: S.toastLeft },
        width: S.toastW,
        height: S.toastH + 14,
        padding: { left: 14, right: 14 },
        borderRadius: 6,
        borderWidth: 2,
        borderColor: GOLD,
        flexDirection: 'column',
        pointerFilter: 'none'
      }}
      uiBackground={{ color: PANEL }}
    >
      <Text value="Head out of the Academy" size={S.toast + 2} color={MAROON} height={(S.toastH + 14) * 0.4} align="middle-center" />
      <Text value="Follow the arrows to a sample." size={S.toast - 2} color={INK} height={(S.toastH + 14) * 0.5} align="middle-center" />
    </UiEntity>
  )
}

function Shout() {
  const age = Date.now() - shoutState.at
  if (shoutState.spot && shoutState.at > 0 && age < HIGHLIGHT_MS) highlightAt(shoutState.spot.x, 0, shoutState.spot.z, 1.2)
  if (shoutState.at === 0 || age > SHOUT_MS) return null
  const S = sized(SIZES)
  const shake = age < SHAKE_MS ? Math.round(Math.sin(age / 25) * 10 * (1 - age / SHAKE_MS)) : 0
  if (age < SHAKE_MS) lively()
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { top: '34%', left: '20%' },
        width: '60%',
        flexDirection: 'column',
        alignItems: 'center'
      }}
    >
      <UiEntity
        uiTransform={{
          width: '100%',
          margin: { left: shake },
          padding: 18,
          borderRadius: 10,
          borderWidth: 4,
          borderColor: WARN,
          flexDirection: 'column',
          alignItems: 'center'
        }}
        uiBackground={{ color: PANEL }}
      >
        <Text value={shoutState.title} size={S.money + 10} color={WARN} height={S.money + 22} align="middle-center" />
        {shoutState.icon !== '' && <Icon name={shoutState.icon} size={S.money + 14} color={INK} />}
        {shoutState.picture !== '' && <Portrait src={shoutState.picture} size={S.money + 30} />}
        {shoutState.hint !== '' && <Text value={shoutState.hint} size={S.toast} color={INK} height={S.toastH * 0.8} align="middle-center" />}
      </UiEntity>
    </UiEntity>
  )
}

const DONE_GLOW = Color4.create(0.5, 0.38, 0.14, 1) // the goal card's flash as a step is finished
const SIZES = {
  desktop: {
    cardW: 360,
    money: 22,
    line: 16,
    lineH: 24,
    button: 44,
    icon: 48,
    toastW: '34%' as `${number}%`,
    toastLeft: '33%' as `${number}%`,
    toast: 18,
    toastH: 76,
    toastTop: 80,
    menu: 50,
    barTop: 12
  },
  // Phones: the toast sits bottom centre (16 Nov: left of the card it touched the chat icon and was off centre; at the
  // top centre it would run under the card). 25-75% across clears the joystick and emote button (left, ~7-22%) and jump
  // (right, ~83-93%); bottom 16% keeps it above them.
  mobile: {
    cardW: 220,
    money: 15,
    line: 12,
    lineH: 17,
    button: 34,
    icon: 30,
    toastW: '50%' as `${number}%`,
    toastLeft: '25%' as `${number}%`,
    toast: 14,
    toastH: 62,
    toastTop: 8,
    menu: 32,
    barTop: 6
  }
}

// Top right: the field journal (13 Nov: a leather cover, icons over words, like a phone's home screen). Guineas and
// satchel, the companion, the one goal, then a row of icons, one per page, with a badge for anything waiting. It fills
// in as the player goes (shared/data/hud.json): a new player sees only their goal.
const sanctuaryPrice = upgrades.find((u) => u.kind === 'sanctuary')?.price ?? 0

// A part of the card shows once its goal is done, or once the goal track is finished.
const revealed = (part: string) => isRevealed(client.record, part)

// The top-centre bar (KJ, 18 Nov mock-up, same on phones and desktop): Guineas, satchel and, while a fog bank is out, its clock, on
// one parchment bar with dividers. It has its own renderer over the whole screen so it sits at the true centre.
const RED_HEART = Color4.create(0.95, 0.35, 0.4, 1)
const HALF_HEART = Color4.create(0.78, 0.3, 0.34, 0.6) // half a heart left: dimmer than a whole one
function StatBar() {
  const S = sized(SIZES)
  const carried = carriedCount()
  const fogLeft = fogSecondsLeft()
  const cells: ReactEcs.JSX.Element[] = []
  if (revealed('guineas')) cells.push(PurseStat(S.money))
  if (revealed('satchel')) cells.push(Stat('satchel', `${carried}/${carryLimit()}`, S.money, carried >= carryLimit() ? WARN : INK, openSatchel))
  if (heartsLive(client.record)) {
    // Always there once they can be lost (KJ, 25 Nov: "I didn't see any hearts despite offering the wrong bait"): the danger is visible before it bites.
    const hearts = pouredHearts() ?? heartsOf(client.record)
    cells.push(
      <UiEntity key="hearts" uiTransform={{ height: S.money + 10, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
        {Array.from({ length: MAX_HEARTS }, (_, i) => (
          <UiEntity key={`h${i}`} uiTransform={{ margin: { left: 2, right: 2 } }}>
            <Icon name="heart" size={S.money} color={hearts >= i + 1 ? RED_HEART : hearts >= i + 0.5 ? HALF_HEART : FADED} />
          </UiEntity>
        ))}
      </UiEntity>
    )
  }
  if (fogLeft > 0) cells.push(Stat('clock', `${Math.floor(fogLeft / 60)}:${String(fogLeft % 60).padStart(2, '0')}`, S.money, MAROON))
  if (cells.length === 0) return null
  // Every item sits in the middle of an equal share of the bar (KJ, 1 Dec: they were not centred: each carried its own
  // spare room on the right).
  const cellW = Math.round(S.money * 5.6)
  const parts: ReactEcs.JSX.Element[] = []
  cells.forEach((c, i) => {
    if (i > 0) parts.push(<UiEntity key={`div${i}`} uiTransform={{ width: 2, height: S.money + 8, flexShrink: 0 }} uiBackground={{ color: FADED }} />)
    parts.push(
      <UiEntity key={`cell${c.key}`} uiTransform={{ width: cellW, height: S.money + 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexShrink: 0 }}>
        {c}
      </UiEntity>
    )
  })
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { top: S.barTop, left: 0 },
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'center',
        pointerFilter: 'none'
      }}
    >
      <UiEntity
        uiTransform={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: { left: 6, right: 6, top: 4, bottom: 4 },
          borderRadius: 22,
          borderWidth: 3,
          borderColor: GOLD
        }}
        uiBackground={{ color: PANEL }}
      >
        {parts}
      </UiEntity>
    </UiEntity>
  )
}

function Stat(icon: IconName, value: string, size: number, color = INK, onPress?: () => void) {
  return (
    <UiEntity
      key={icon}
      uiTransform={{
        height: size + 10,
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0
      }}
      onMouseDown={onPress}
    >
      <Icon name={icon} size={size} color={color} />
      <UiEntity uiTransform={{ width: Math.round(value.length * size * 0.62) + 6, height: size + 10, margin: { left: 4 } }}>
        <Text value={value} size={size} color={color} height={size + 10} />
      </UiEntity>
    </UiEntity>
  )
}

// Top right (the mock-up): a round menu button with a red "!" when something waits, and under it the Current Research card. The
// menu opens the pages and tools as a grid of labelled icons; a tap on one goes there and closes it.
let menuOpen = false
let lessonPrompted = false
let lessonReadyAt = 0
let lostSeen = 0
let invited = false
const JUMP_URL = 'https://decentraland.org/jump/?realm=cryptidacademy.dcl.eth'
export function invite() {
  invited = true
  reportStep('invite_tapped')
  notify('Send a friend the link from the page that opens. Group quests need two.')
  void openExternalUrl({ url: JUMP_URL }).catch(() => undefined)
}
function Card() {
  const S = sized(SIZES)
  const apps = Apps()
  // The first time a creature reacts to bait, the Field Guide opens itself on its page (KJ, 25 Nov, phone): once the reaction's own
  // line has been read and the screen has been calm for a breath. After that it only pulses its button, so the player learns the way.
  if (baitLessonDue() && !lessonPrompted && Date.now() > hud.noticeUntil) {
    if (!lessonReadyAt) lessonReadyAt = Date.now()
    if (calm() && Date.now() - lessonReadyAt > 1800) {
      lessonPrompted = true
      menuOpen = true
      openGuide()
    }
  }
  if (lostNow() && lostStamp() !== lostSeen) {
    lostSeen = lostStamp()
    menuOpen = true // the pulsing Prefect button is in the menu
  }
  const alert = apps.some((a) => a.alert)
  // Something waiting (a finished commission or quest): every few seconds the menu button pops out, in and out again while it wiggles,
  // no banner (KJ, 26 Nov; the wiggle alone did not catch the eye, 27 Nov).
  const beat = Date.now() % 2000
  const nudge = alert && !menuOpen && beat < 800 ? beat / 800 : null
  if (nudge !== null) lively()
  const wiggle = nudge === null ? 0 : Math.round(Math.sin(nudge * Math.PI * 6) * 10 * (1 - nudge))
  const pop = nudge === null ? 1 : 1 + Math.sin(nudge * Math.PI * 4) * 0.35 * (1 - nudge * 0.5)
  const menuSize = Math.round(S.menu * pop)
  const grown = Math.round((menuSize - S.menu) / 2) // it pops about its centre
  // The button moves inside a slot of fixed size, so nothing else moves with it (KJ, 1 Dec: the research card wiggled too:
  // the row's height changed with the button's).
  const menu = (
    <UiEntity uiTransform={{ width: '100%', height: S.menu, flexDirection: 'row', justifyContent: 'flex-end', flexShrink: 0 }}>
      {!menuOpen && PrintDock(S.menu, () => openGuide())}
      <UiEntity uiTransform={{ width: S.menu, height: S.menu, flexShrink: 0 }}>
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            position: { left: wiggle - grown, top: -grown },
            width: menuSize,
            height: menuSize,
            borderRadius: menuSize / 2,
            ...raised(INK, 2, 'hudMenu'),
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            flexShrink: 0
          }}
          uiBackground={{ color: tapped('hudMenu', menuOpen ? GOLD : PANEL) }}
          onMouseDown={press('hudMenu', () => (menuOpen = !menuOpen))}
        >
          {menuOpen ? (
            <Icon name="close" size={Math.round(menuSize * 0.5)} color={menuOpen ? ON_GOLD : undefined} />
          ) : (
            [0, 1, 2].map((i) => (
              <UiEntity
                key={`bar${i}`}
                uiTransform={{
                  width: Math.round(menuSize * 0.48),
                  height: Math.max(3, Math.round(menuSize * 0.08)),
                  margin: { top: i === 0 ? 0 : Math.round(menuSize * 0.09) },
                  borderRadius: 2
                }}
                uiBackground={{ color: CREAM }}
              />
            ))
          )}
          {alert && !menuOpen && (
            <UiEntity
              uiTransform={{
                positionType: 'absolute',
                position: { top: -6, right: -8 },
                width: Math.round(S.menu * 0.5),
                height: Math.round(S.menu * 0.5),
                borderRadius: Math.round(S.menu * 0.25),
                borderWidth: 2,
                borderColor: GOLD,
                alignItems: 'center',
                justifyContent: 'center'
              }}
              uiBackground={{ color: WARN }}
            >
              <Text value="!" size={Math.round(S.menu * 0.36)} color={PAPER} height={Math.round(S.menu * 0.5)} align="middle-center" />
            </UiEntity>
          )}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
  const grid = menuOpen && (
    <UiEntity
      uiTransform={{
        width: '100%',
        margin: { top: 6 },
        padding: 8,
        borderRadius: 10,
        borderWidth: 3,
        borderColor: GOLD,
        flexDirection: 'row',
        flexWrap: 'wrap',
        flexShrink: 0
      }}
      uiBackground={{ color: PANEL }}
    >
      {apps.map((a) => (
        <UiEntity key={a.id} uiTransform={{ width: '33%', margin: { top: 4, bottom: 4 }, flexDirection: 'column', alignItems: 'center' }}>
          <IconButton
            id={a.id}
            icon={a.icon}
            size={S.icon}
            onPress={() => {
              menuOpen = false
              a.go()
            }}
            highlight={a.highlight}
            badge={a.badge}
          />
          <Text value={a.label} size={S.line} color={INK} height={S.lineH} align="middle-center" />
        </UiEntity>
      ))}
    </UiEntity>
  )
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { top: 14, right: 12 },
        width: S.cardW,
        flexDirection: 'column'
      }}
    >
      {menu}
      {grid}
      {!menuOpen && revealed('guineas') && RankRow(S)}
      {!menuOpen && Research(S)}
      {!menuOpen && ToolRow()}
      {!menuOpen && GrandStrip(invite)}
    </UiEntity>
  )
}

// The scholar's rank, always in sight (KJ, 10 Dec: the player's story is "I need to become the best scholar, and how do I do that"):
// the title, the points to the next one and a bar; tap for how to rise. In the journal card's own column, so it moves nothing else.
function RankRow(S: (typeof SIZES)['desktop']) {
  const rec = client.record
  const next = nextRankTitle(rec)
  const left = toNextRank(rec)
  const right = next && left !== null ? `${left} points to ${next}` : 'The highest title'
  const open = () =>
    startTalk('How to rise', { who: rankTitle(rec), text: `${next && left !== null ? `${left} more points to ${next}. ` : ''}Points come from:${howToRise()}` }, null)
  // Title on its own line and the points under the bar (KJ, 10 Dec: on a phone the title squeezed to one letter a line beside them).
  const inner = S.cardW - 20 - 4
  return (
    <UiEntity key="rank" uiTransform={{ width: '100%', margin: { bottom: 6 }, padding: { left: 10, right: 10, top: 6, bottom: 6 }, borderRadius: 8, borderWidth: 2, borderColor: GOLD, flexDirection: 'column' }} uiBackground={{ color: PANEL }} onMouseDown={open}>
      <UiEntity uiTransform={{ width: '100%', height: S.lineH, flexDirection: 'row', alignItems: 'center' }}>
        <Icon name="rank" size={S.line + 4} color={MAROON} />
        <UiEntity uiTransform={{ width: inner - (S.line + 4) - 6, height: S.lineH, margin: { left: 6 } }}>
          <Text value={rankTitle(rec)} size={S.line + 2} color={INK} height={S.lineH} />
        </UiEntity>
      </UiEntity>
      <UiEntity uiTransform={{ width: '100%', height: 5, margin: { top: 4 }, borderRadius: 3 }} uiBackground={{ color: PANEL_DIM }}>
        <UiEntity uiTransform={{ width: `${Math.round(rankProgress(rec) * 100)}%`, height: 5, borderRadius: 3 }} uiBackground={{ color: GOLD }} />
      </UiEntity>
      <UiEntity uiTransform={{ width: inner, height: S.lineH - 2, margin: { top: 2 } }}>
        <Text value={right} size={S.line - 2} color={FADED} height={S.lineH - 2} />
      </UiEntity>
    </UiEntity>
  )
}

// "Current Research" (the mock-up): the one goal, its count and a progress bar; the companion, the dance to join, the arrows
// question and the desk button live in the same card, as before.
function Research(S: (typeof SIZES)['desktop']) {
  const goal = goalInfo()
  const rows = [CompanionRow(), EncounterJoin(S.button, S.line + 2), ArrowsQuestion(S.button, S.line), DeskButton(S.button, S.line + 2)]
  if (!goal && rows.every((r) => !r)) return null
  return (
    <UiEntity
      key={`research${rows.map((r) => (r ? 1 : 0)).join('')}${goal?.text ?? ''}`}
      uiTransform={{
        width: '100%',
        margin: { top: 8 },
        padding: 10,
        borderRadius: 10,
        borderWidth: 3,
        borderColor: inBeat() ? SELECTED : GOLD,
        flexDirection: 'column'
      }}
      uiBackground={{ color: inBeat() ? pulse(PANEL, DONE_GLOW) : PANEL }}
    >
      {goal && (
        <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
          <UiEntity
            uiTransform={{
              width: '100%',
              height: S.lineH + 6,
              flexDirection: 'row',
              alignItems: 'center',
              flexShrink: 0
            }}
          >
            <Icon name="guide" size={S.line + 6} />
            <UiEntity uiTransform={{ flexGrow: 1, height: S.lineH + 6, margin: { left: 6 } }}>
              <Text value="Current Research" size={S.line + 2} color={INK} height={S.lineH + 6} />
            </UiEntity>
            {goal.of > 1 && (
              <UiEntity
                uiTransform={{
                  width: (`${goal.count}/${goal.of}`.length + 1) * (S.line + 1) * 0.6,
                  height: S.lineH + 6
                }}
              >
                <Text value={`${goal.count}/${goal.of}`} size={S.line + 1} color={INK} height={S.lineH + 6} align="middle-right" />
              </UiEntity>
            )}
          </UiEntity>
          <UiEntity uiTransform={{ width: '100%', height: 2, margin: { top: 2, bottom: 6 } }} uiBackground={{ color: GOLD }} />
          <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
            {goal.picture !== '' && <Portrait src={goal.picture} size={S.line * 3} />}
            <UiEntity uiTransform={{ flexGrow: 1, flexShrink: 1, margin: { left: goal.picture ? 6 : 0 } }}>
              <Text value={goal.text} size={S.line + 1} color={INK} height={S.lineH * Math.min(5, Math.max(1, Math.ceil((goal.text.length * (S.line + 1) * 0.58) / (S.cardW - 44 - (goal.picture ? S.line * 3 + 6 : 0)))))} />
            </UiEntity>
          </UiEntity>
          {goal.bar && (
            <UiEntity
              uiTransform={{
                width: '100%',
                height: Math.max(8, Math.round(S.line * 0.7)),
                margin: { top: 6, bottom: 4 },
                borderRadius: 6,
                borderWidth: 2,
                borderColor: GOLD,
                flexDirection: 'row',
                flexShrink: 0
              }}
              uiBackground={{ color: PANEL_DIM }}
            >
              {goal.fill > 0 && (
                <UiEntity
                  uiTransform={{
                    width: `${Math.round(goal.fill * 100)}%` as `${number}%`,
                    height: '100%',
                    borderRadius: 4
                  }}
                  uiBackground={{ color: MAROON }}
                />
              )}
              {goal.carried > 0 && (
                <UiEntity
                  uiTransform={{
                    width: `${Math.round(goal.carried * 100)}%` as `${number}%`,
                    height: '100%',
                    borderRadius: 4
                  }}
                  uiBackground={{ color: Color4.create(MAROON.r, MAROON.g, MAROON.b, 0.4) }}
                />
              )}
            </UiEntity>
          )}
        </UiEntity>
      )}
      {rows}
    </UiEntity>
  )
}

// At a desk: one wide gold button to open it (KJ, 12 Nov), so nobody has to aim at the desk itself.
function DeskButton(height: number, size: number) {
  const d = deskInReach()
  if (!d) return null
  return (
    <UiEntity
      uiTransform={{
        width: '100%',
        height,
        margin: { top: 6 },
        borderRadius: 6,
        ...raised(INK, 2, `desk${d.id}`),
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0
      }}
      uiBackground={{ color: tapped(`desk${d.id}`, GOLD) }}
      onMouseDown={press(`desk${d.id}`, d.open)}
    >
      <Text value={d.label} size={size} color={ON_GOLD} height={height} align="middle-center" />
    </UiEntity>
  )
}

// End of onboarding (KJ, 13 Nov): offer to put the goal arrows away, once. The answer is saved with the settings.
function ArrowsQuestion(height: number, size: number) {
  const rec = client.record
  const s = settingsOf(rec)
  if (!rec || s.arrowsAsked || !s.arrows || !rec.goals?.done.includes(ONBOARDING_LAST) || inBeat()) return null
  const answer = (arrows: boolean) => sendIntent({ type: 'saveSettings', settings: { ...s, arrows, arrowsAsked: true } })
  const button = (label: string, arrows: boolean) => (
    <UiEntity
      uiTransform={{
        width: '30%',
        height,
        borderRadius: 6,
        ...raised(INK, 2, `arrows${label}`),
        alignItems: 'center',
        justifyContent: 'center'
      }}
      uiBackground={{ color: tapped(`arrows${label}`, arrows ? PANEL : GOLD) }}
      onMouseDown={press(`arrows${label}`, () => answer(arrows))}
    >
      <Text value={label} size={size} color={arrows ? INK : ON_GOLD} height={height} align="middle-center" />
    </UiEntity>
  )
  return (
    <UiEntity
      uiTransform={{
        width: '100%',
        height,
        margin: { top: 6 },
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0
      }}
    >
      <Icon name="arrow" size={size + 6} color={ON_GOLD} />
      <UiEntity uiTransform={{ width: '30%', height }}>
        <Text value="Arrows?" size={size} color={INK} height={height} />
      </UiEntity>
      {button('Keep', true)}
      {button('Off', false)}
    </UiEntity>
  )
}

// "1/3": this week's anchor quest at a glance, as the Quests icon's badge.
function questsBadge(): string | undefined {
  const week = isoWeekKey(serverNow())
  const anchor = boardFor(week, client.record)[0]
  const p = anchor && progressOf(anchor, week)
  if (!anchor || p?.claimedAt != null) return undefined
  return `${Math.min(p?.count ?? 0, anchor.count)}/${anchor.count}`
}

// The menu's items: one per page or tool, in a fixed order, each only once it is revealed or owned. alert: something is waiting.
type App = {
  id: string
  icon: IconName
  label: string
  go: () => void
  highlight: boolean
  badge?: string
  alert: boolean
}
function Apps(): App[] {
  const rec = client.record
  const reward = claimable().length + commissionsReady() > 0
  const apps: App[] = []
  const add = (id: string, icon: IconName, label: string, go: () => void, highlight = false, badge?: string, alert = false) => apps.push({ id, icon, label, go, highlight, badge, alert })
  if (revealed('satchel')) add('appSatchel', 'satchel', 'Satchel', openSatchel)
  const lesson = baitLessonDue()
  if (revealed('guide') || lesson || unseenPrint()) add('appGuide', 'guide', 'Field Guide', openGuide, lesson || !!unseenPrint(), lesson ? '!' : undefined, lesson)
  if (revealed('quests')) add('appQuests', 'quests', 'Quests', openQuests, reward, reward ? '!' : questsBadge(), reward)
  if (hasSanctuary(rec)) add('appSanctuary', 'sanctuary', 'Sanctuary', openSanctuary)
  if (compassOf(rec)) add('appCompass', 'compass', 'Compass', tapCompass, compassActive())
  if (rec) add('appPrefect', 'rank', 'Prefect', goToPrefect, lostNow(), lostNow() ? '!' : undefined, lostNow())
  if (revealed('settings')) add('appSettings', 'settings', 'Settings', openSettings)
  // Play together (KJ, 18 Nov): from the first photograph (features.json), a pulsing Invite opens a link to this World that a friend can use to jump in.
  if (isOpen(rec, 'invite')) add('appInvite', 'link', 'Invite', invite, !invited)
  if (client.isAdmin) add('appAdmin', 'admin', 'Admin', openAdmin)
  return apps
}

// One objective on the card, and it is always the one the 3D arrows lead to (playtest 12 Nov: the goal, the weekly
// quest and the companion all showing at once, with one row of arrows, was confusing). The compass borrows the line
// while it is pointing; the companion goal is the companion row itself.
const items = itemsJson as unknown as ItemDef[]
// fill: the bar, done; carried: a fainter stretch after it for samples in the satchel that will count once handed in; bar: whether
// there is anything to count at all (week 2 playtest, 5 Dec: "research bar stays empty after collecting samples": it was drawn
// empty under every one-step goal, and the rare-sample step only counted samples filed at the library, never ones picked up).
type GoalInfo = { text: string; count: number; of: number; fill: number; carried: number; bar: boolean; picture: string }
function goalInfo(): GoalInfo | null {
  const t = goalText()
  if (!t) return null
  if (needsDrink()) return { text: t, count: 0, of: 1, fill: 0, carried: 0, bar: false, picture: THISTLE_PICTURE }
  const full = fullStop()
  if (full) return { text: t, count: 0, of: 1, fill: 0, carried: 0, bar: false, picture: full === 'bait' ? THISTLE_PICTURE : '' }
  const g = currentGoal(client.record)
  const step = blockedBy()
  const of = step ? step.need : g && !inBeat() && !compassActive() ? g.count : 1
  const count = step ? step.have : g && of > 1 ? goalCount(client.record, g) : 0
  const held = step?.kind === 'file' && g?.rarity ? heldSamples(step.creature, g.rarity) : 0
  const fill = inBeat() ? 1 : of > 1 ? Math.min(1, count / of) : 0
  const carried = inBeat() || !step || step.need <= 0 ? 0 : Math.min(1 - fill, held / step.need)
  return { text: t, count, of, fill, carried, bar: inBeat() || of > 1 || carried > 0, picture: '' }
}
// How many samples of this creature and tier are in the satchel.
function heldSamples(creature: string, rarity: string): number {
  return Object.entries(client.record?.inventory.samples ?? {}).reduce((n, [id, k]) => n + (k > 0 && items.some((i) => i.id === id && i.creature === creature && rarityOf(i) === rarity) ? k : 0), 0)
}

// The step in front of a rare befriend, when the current goal is one and cannot be done yet: the card shows that instead.
function blockedBy() {
  const g = currentGoal(client.record)
  if (inBeat() || compassActive() || g?.verb !== 'tame' || !g.rarity) return null
  return tierStep(client.record, g.rarity, g.creature)
}

export function goalText(): string | null {
  const g = currentGoal(client.record)
  if (inBeat()) return 'Done!' // the reward beat before the next step
  if (compassActive()) return 'Compass: follow the arrows.'
  if (needsDrink()) return `Shaken: visit ${thistle()} for a hot drink`
  const full = fullStop()
  if (full) return full === 'bait' ? `Satchel full: sell bait to ${thistle()}` : `Satchel full: hand in samples to ${keeperAt('library')?.name ?? 'the library'}`
  if (!g) return null
  const step = guidedStep(client.record)
  const lead = step ? `${step.n}/${step.of} · ` : '' // guided onboarding counts its steps
  const blocked = blockedBy()
  if (blocked && g.rarity) {
    if (blocked.kind === 'photo') return `Photograph a ${rarityWord(g.rarity)} ${blocked.name}`
    const held = Object.entries(client.record?.inventory.samples ?? {}).some(([id, n]) => n > 0 && items.some((i) => i.id === id && i.creature === blocked.creature && rarityOf(i) === g.rarity))
    return held ? `Take your ${rarityWord(g.rarity)} sample to ${keeperAt('library')?.name ?? 'the library'}` : `Find and hand in ${rarityWord(g.rarity)} ${blocked.name} samples`
  }
  // Samples in and photographed: now its rare food, found out on the grounds (KJ, 1 Dec).
  const baits = g.verb === 'tame' && g.rarity ? tierBait(client.record, g.rarity, g.creature) : null
  if (baits && g.rarity) {
    const item = easiest(baits.map((b) => b.item))
    const when = whenGrows(item)
    return `Find ${rarityWord(g.rarity)} bait for ${baits.find((b) => b.item === item)!.name}${when ? ` ${when}` : ''}`
  }
  // The Sanctuary is a savings target, then an upgrade waiting (KJ, 13 Nov: "upgrade available", not "save 300").
  if (g.verb === 'build') {
    const have = client.record?.guineas ?? 0
    return have >= sanctuaryPrice ? `Buy your Sanctuary from ${keeperAt('upgrades')?.name ?? 'the keeper'}` : `Save for your Sanctuary: ${have}/${sanctuaryPrice} Guineas`
  }
  // The friend has gone home (or was never made): the line says what leads to the next one (KJ, 17 Nov).
  const friend = myCompanion()
  if (g.verb === 'present' && !(friend && fitsPresent(g, friend))) {
    const keeper = keeperAt('library')?.name ?? 'the keeper'
    const kind = g.rarity ? `${rarityWord(g.rarity)} ` : '' // a golden step says so
    if (residentToShow(client.record)) return `Tell ${keeper} about your ${kind}friend`
    const hasBait = Object.values(client.record?.inventory.bait ?? {}).some((n) => n > 0)
    return hasBait ? `Befriend a ${kind}creature to show ${keeper}` : `Gather bait and befriend a ${kind}creature for ${keeper}`
  }
  if (g.verb === 'settle' && !myCompanion()) return 'Befriend a creature and lead it home'
  if (g.verb === 'companion' && !myCompanion()) return 'Befriend a creature and stay by it' // (it left before its moment)
  if (g.needs && !(client.record?.inventory.bait[g.needs.item] ?? 0)) return g.needs.text
  if (g.rarity && g.target === 'library') {
    // A rare sample to find, then to file: the line changes once it is in the satchel (KJ, 25 Nov: it should tell me when I had found it).
    const held = Object.entries(client.record?.inventory.samples ?? {}).some(([id, n]) => n > 0 && rarityOf(items.find((i) => i.id === id)) === g.rarity)
    return held ? `${lead}Hand your ${rarityWord(g.rarity)} sample to ${keeperAt('library')?.name ?? 'the keeper'}` : `${lead}${g.text.replace(' and hand it in', '')}`
  }
  if (g.verb === 'feed' && !holdingFood()) return 'Gather food for your friend'
  if (g.verb === 'identify' && g.creature !== 'any' && holdingFor(g)) return `Take your sample to ${keeperAt('library')?.name ?? 'the library'}`
  if (g.verb === 'identify' && g.creature === 'any' && g.target === 'library' && !holdingSamples()) return `${lead}Explore the grounds to find samples` // the arrows lead to the samples while there is nothing to file
  // A rare-tier hunt, once a sample of that tier is filed: just the hunt (KJ, 17 Nov).
  if (g.rarity && g.target === 'creature' && readsTier(items, client.record?.identifiedSamples, g.rarity)) return `${lead}${g.text.split(':')[0]}`
  return `${lead}${g.textFound && foundNow() ? g.textFound : g.text}`
}

// A parchment note at the top centre of the screen, for a few seconds after each notice. It has its own renderer
// over the whole screen (screenInset 'none'): centred inside the interactable area it sat off-centre, most visibly
// on phones where that area starts ~27% in from the left (playtest 10 Nov).
function Toast() {
  const S = sized(SIZES)
  const show = Date.now() < hud.noticeUntil
  // As tall as its words (a long notice ran out of its box).
  const wide = isMobile() ? 0.5 : 0.34
  const perLine = Math.max(8, Math.floor((wide * 100 * (isMobile() ? 9 : 14) - 28) / (S.toast * 0.52)))
  const lines = Math.max(1, Math.ceil(hud.notice.length / perLine))
  const toastH = Math.max(S.toastH, Math.round(lines * S.toast * 1.35 + 22))
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%' }}>
      {show && (
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            // On a phone, lifted clear of the Photograph button when that is up.
            position: isMobile() ? { bottom: photoState() === 'none' ? '16%' : '32%', left: S.toastLeft } : { top: S.toastTop, left: S.toastLeft },
            width: S.toastW,
            height: toastH,
            padding: { left: 14, right: 14 },
            borderRadius: 6,
            borderWidth: 2,
            borderColor: GOLD,
            flexDirection: 'row',
            alignItems: 'center'
          }}
          uiBackground={{ color: PANEL }}
        >
          {hud.noticeItem !== '' && <ItemIcon id={hud.noticeItem} size={Math.round(S.toast * 1.6)} />}
          <UiEntity uiTransform={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, height: toastH }}>
            <Text value={hud.notice} size={S.toast} color={INK} height={toastH} align="middle-center" />
          </UiEntity>
        </UiEntity>
      )}
    </UiEntity>
  )
}

// Spending Guineas: the purse bar stays up at both counters and the pantry (KJ, 27 Nov).
function shopping(): boolean {
  if (panelShowing('counter') || panelShowing('pantry')) return true
  const at = talking() ? talkAt() : null
  return !!at && [site.counter, site.upgrades].some((d) => Math.hypot(at.x - d.x, at.z - d.z) < 1)
}

// The panels. Desktop: inside the interactable area. Phones: on the whole-screen layer, where they get more width.
function Boards() {
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>
      {DialogueBox()}
      {SatchelBoard()}
      {DragGhost()}
      {CounterBoard()}
      {GuideBoard()}
      {QuestBoard()}
      {AdminBoard()}
      {SettingsBoard()}
      {SanctuaryBoard()}
    </UiEntity>
  )
}

// Every frame while the screen is playing something out; else only as often as it changes (ui/redraw.ts).
const screenMode = () => `${focus()}${closePassOn() ? ' pass' : ''}`
const playingOut = (mode: string) => mode !== 'play' && mode !== 'page'

export function setupHud() {
  ReactEcsRenderer.setUiRenderer(
    paced(() => {
      if (!screenFree()) menuOpen = false // the menu is shut when anything else takes the screen
      return (
        <UiEntity uiTransform={{ width: '100%', height: '100%' }}>
          {screenFree() && Card()}
          {!cleanScreen() && !isMobile() && Boards()}
        </UiEntity>
      )
    }, screenMode, playingOut),
    { screenInset: 'interactable' } // default virtual canvas: our sizes are scaled in ui/kit.tsx sized()
  )
  // Whole-screen layer: the toast and the Quest complete card, centred on the real screen (playtest 11 Nov: inside
  // the interactable area the card sat right of centre on phones).
  ReactEcsRenderer.addUiRenderer(
    engine.addEntity(),
    paced(() => {
      // One thing at a time (calm.ts): each layer draws only while the screen is its own.
      const on = focus()
      const play = on === 'play'
      return (
        <UiEntity uiTransform={{ width: '100%', height: '100%' }}>
          {UiWarmup()}
          {WarmGlow()}
          {!cleanScreen() && isMobile() && Boards()}
          {(play || shopping() || pouredHearts() !== null) && StatBar()}
          {play && Toast()}
          {(play || on === 'page') && Shout()}
          {(play || on === 'reward') && TitleCard()}
          {HurtLayer()}
          {CameraFlash()}
          {play && OfferResultCard()}
          {play && PhotoChip()}
          {play && LeavePrompt()}
          {(play || on === 'reward' || on === 'page') && SparkleLayer()}
          {ClosePassLayer()}
          {CoverLayer()}
          {play && PrintFlight()}
          {LoadingCover()}
          {!cleanScreen() && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>{QuestDoneCard()}</UiEntity>}
          {!cleanScreen() && RewardCard()}
          {!cleanScreen() && CareCard()}
          {play && WindupScreen()}
          {on === 'skill' && sketching() && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>{SketchCard()}</UiEntity>}
          {on === 'skill' && tracing() && TraceDemo()}
          {on === 'skill' && shooting() && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}>{CameraOverlay()}</UiEntity>}
          {on === 'reward' && inking() && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>{InkInOverlay()}</UiEntity>}
          {on === 'skill' && offering() && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>{OfferOverlay()}</UiEntity>}
        </UiEntity>
      )
    }, screenMode, playingOut),
    { screenInset: 'none' }
  )
}
