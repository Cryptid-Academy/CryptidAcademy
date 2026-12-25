import type { VoteReport } from '../../shared/vote'
import { showTitleCard } from './ui/titlecard'
import { sparkleBurst } from './ui/sparkle'
import { answer as answerPiece } from './ui/rewardCard'
import { shownCommissions } from '../../shared/commissions'
import { seal } from '../../shared/goals'
import { redraw } from './ui/redraw'
import { engine, InputAction, TouchScreenControls } from '@dcl/sdk/ecs'
import { room } from '../shared/messages'
import { Leader, LiveEncounter, PenView, Pickup, PlayerRecord, Spawn, WorldRecord } from '../../shared/types'
import { clearTapped, client, flushNotices, latency, noteReply, notify, playerXZ, reportHere, setLocalRecordListener, tappedSincePing } from './state'
import { hud, setupHud, shouted, shoutFor } from './hud'
import { forgetLogged, initCreatures, showSpawns } from './creatures/creatures'
import { initProps, refreshLeaderboard, refreshProps, setPickups, releaseSample } from './world/props'
import { buildGrounds } from './world/grounds'
import { initLanterns } from './world/lanterns'
import { initStride } from './world/stride'
import { initAmbience } from './ambience'
import { initPerf } from './perf'
import { initDesks } from './desks'
import { initHold } from './ui/hold'
import { initLibraryResume } from './ui/library'
import { initRain } from './rain'
import { initOffer } from './ui/offer'
import { initJuice, juiceRecord } from './juice'
import { initWeather } from './weather'
import { initRanks } from './ranks'
import { initSanctuary } from './world/sanctuary'
import { initKeepers } from './world/keepers'
import { initScholars } from './world/scholars'
import { initPresents } from './world/presents'
import { initTopScholar } from './world/topScholar'
import { initIntro } from './intro'
import { initCalm, screenFree, unprompted } from './calm'
import { initPace } from './pace'
import { initPrefect } from './world/prefect'
import { initForage, setForage, releaseForage } from './world/forage'
import { initLens } from './world/lens'
import { initBelongings } from './world/belongings'
import { initCalls } from './calls'
import { initNews } from './news'
import { initUpgradesStand } from './world/upgradesStand'
import { initDayCycle } from './daycycle'
import { initCommissionsBoard } from './world/commissionsBoard'
import { initHighlight } from './highlight'
import { initScentWisps } from './scentWisps'
import { initFeedbackPrompt } from './feedback'
import { initFunnel } from './funnel'
import { initLamp } from './world/lamp'
import { initMutationFx } from './world/mutationFx'
import { initFx } from './fx'
import { initStakeout } from './stakeout'
import { initCamera } from './ui/camera'
import { initFirstsBook } from './world/firstsBook'
import { initDeansShelf } from './world/deansShelf'
import { initFurniture } from './world/furniture'
import { noteArrival, setAwayGate } from './awayReel'
import { momentGrandWarning } from './moments'
import { nextRankTitle, rankIndex, rankTitle, toNextRank } from '../../shared/ranks'
import { guided } from '../../shared/goals'
import { gateText, wildsConfig, wildsOpenedBy } from '../../shared/wilds'
import { initCompanion } from './ui/companion'
import { initEmotes } from './emote'
import { initSfx, playBefriend, playSound } from './sfx'
import { initOnboarding } from './onboarding'
import { noteQuests } from './ui/quests'
import { settlePending, withPending } from '../../shared/pending'

const HEARTBEAT_S = 20

// What a change to the record sounds and looks like (juice.ts for the looks). The typewriter bell rings for every
// success: a milestone (a goal done, a quest complete, a creature catalogued or befriended for the first time, a
// keepsake stamped), which also gets confetti, and a sample filed. Befriending again rings it from creatures.ts, as the
// record barely changes (playtest 12 Nov: the bell was almost never heard). Else coins for Guineas earned. Runs for a
// tap's predicted record and the server's.
const MILESTONE: string[] = ['befriended', 'tamed']
const total = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0)
const keepsakes = (o: Record<string, number> | undefined) => Object.entries(o ?? {}).reduce((a, [k, v]) => (k.startsWith('scene:') ? a : a + v), 0) // cutscene stamps are not keepsakes
function recordSound(before: PlayerRecord | null, next: PlayerRecord) {
  if (!before) return
  const goals = (r: PlayerRecord) => r.goals?.done.length ?? 0
  const quests = (r: PlayerRecord) => r.quests.filter((q) => q.completedAt !== null).length
  const flags = (r: PlayerRecord) => Object.values(r.creatures).filter((c) => c.unlocked || MILESTONE.includes(c.state)).length
  const milestone = goals(next) > goals(before) || quests(next) > quests(before) || flags(next) > flags(before) || keepsakes(next.stamps) > keepsakes(before.stamps)
  const filed = total(next.inventory.samples) < total(before.inventory.samples) && next.guineas > before.guineas
  const rankUp = rankIndex(next) > rankIndex(before)
  const bought = next.guineas < before.guineas && (total(next.inventory.bait) > total(before.inventory.bait) || (next.upgrades?.length ?? 0) > (before.upgrades?.length ?? 0))
  if (rankUp && !guided(next)) {
    // A rank that opens a wild says so in the same notice (one voice; the gate's wall lifts on its own, wilds.ts).
    const opened = wildsOpenedBy(before, next).map((w) => ` ${gateText(wildsConfig.gates.opened, w)}`).join('')
    // A title card, not a toast (KJ, 10 Dec: becoming the best scholar is the player's story, so a new title is a big moment).
    const after = toNextRank(next)
    const nextTitle = nextRankTitle(next)
    showTitleCard(`You are now ${/^[AEIOU]/.test(rankTitle(next)) ? 'an' : 'a'} ${rankTitle(next)}`, opened.trim() || (nextTitle && after !== null ? `${after} points to ${nextTitle}` : 'The highest title of the Academy'), 'rank')
    sparkleBurst(1.2)
  }
  // A quest or commission finished (KJ, 25 Nov: no success sound): the full bell, chime and coins; the commission's board glows.
  const commissions = (r: PlayerRecord) => shownCommissions(r).filter((c) => c.completedAt !== null).length
  const taskDone = quests(next) > quests(before) || commissions(next) > commissions(before)
  if (taskDone) playBefriend()
  else if (filed || milestone || rankUp) playSound('fanfare') // a filed sample: just the twinkle (KJ, 14 Dec: the pencil rub was not liked)
  else if (next.guineas > before.guineas || bought) playSound('money') // coins in, or coins spent on bait or an upgrade (KJ, 18 Nov)
  juiceRecord(before, next, milestone || rankUp)
}

// Greybox client: ground, pooled walking creatures, pickups, counter and podiums. Display only; the server decides.
export function initClient() {
  initSfx()
  buildGrounds()
  initCompanion()

  // Phones: hide the on-screen buttons this game never uses (pointer, E, F and the + action menu), for less clutter and
  // more room for panels (playtest 11 Nov). Jump and the joystick stay. No effect on desktop.
  TouchScreenControls.createOrReplace(engine.RootEntity, {
    touchInputs: [
      InputAction.IA_POINTER,
      InputAction.IA_PRIMARY,
      InputAction.IA_SECONDARY,
      InputAction.IA_ACTION_3,
      InputAction.IA_ACTION_4,
      InputAction.IA_ACTION_5,
      InputAction.IA_ACTION_6
    ].map((inputAction) => ({ inputAction, hide: true })),
    hideJoystick: false,
    hideCrosshair: true // KJ, 18 Nov: it jumped when a cutscene froze the controls (the touch buttons vanish and the centre of the free area moves). Nothing is aimed at on a phone: the pointer button is hidden and everything is tapped.
  })

  initCreatures()
  initProps()
  initStakeout()
  initCamera()
  initEmotes()
  initOnboarding()
  initLanterns()
  initStride()
  initAmbience()
  initPerf()
  initDesks()
  initOffer()
  initHold()
  initLibraryResume()
  initRain()
  initJuice()
  initWeather()
  initRanks()
  initSanctuary()
  initKeepers()
  initScholars()
  initPresents()
  initTopScholar()
  initCalm()
  initFirstsBook()
  initDeansShelf()
  initFurniture()
  setAwayGate(() => screenFree() && unprompted())
  engine.addSystem(flushNotices)
  initIntro()
  initPace()
  initPrefect()
  initForage()
  initLens()
  initBelongings()
  initCalls()
  initNews()
  initUpgradesStand()
  initDayCycle()
  initCommissionsBoard()
  initLamp()
  initHighlight()
  initScentWisps()
  initFeedbackPrompt()
  initFunnel()
  initMutationFx()
  initFx()
  engine.addSystem(() => reportHere()) // where this player stands, for the server's range checks (state.ts)

  // Only an admin reset forgets what is logged. (Guessing it from a falling sighting count also fired on every refused tap, so one creature could
  // be "logged", with its reward, again and again: KJ, 27 Nov.)
  room.onMessage('sightingsForgotten', forgetLogged)
  room.onMessage('spawnsUpdate', (data) => showSpawns(JSON.parse(data.json) as Spawn[]))
  room.onMessage('forageUpdate', (data) => setForage(JSON.parse(data.json) as Pickup[]))
  room.onMessage('pickupsUpdate', (data) => setPickups(JSON.parse(data.json) as Pickup[]))
  room.onMessage('grandUpdate', (data) => {
    if (data.startAt > 0 && client.grandStartAt === 0) {
      playSound('bell')
      momentGrandWarning()
    }
    // announced: a bell (the banner alone was easy to miss, KJ 25 Nov) and the Prefect's word
    client.grandStartAt = data.startAt
  })
  room.onMessage('firstsUpdate', (data) => (client.firsts = JSON.parse(data.json) as NonNullable<WorldRecord['firsts']>))
  room.onMessage('podiumsUpdate', (data) => {
    client.podiums = JSON.parse(data.json) as WorldRecord['podiums'] | null
    refreshProps()
  })
  // A tap's own result is already on screen (state.ts sendIntent); the same hooks run for it.
  setLocalRecordListener((before, next) => {
    noteQuests(before, next)
    recordSound(before, next)
    refreshProps()
  })
  room.onMessage('pickupSettled', (data) => {
    settlePending(data.pickupId)
    if (data.ok) return
    releaseSample(data.pickupId) // refused: it is drawn again at once, not after the hold runs out
    releaseForage(data.pickupId)
  })
  room.onMessage('playerState', (data) => {
    noteReply()
    const before = client.record
    client.record = seal(withPending(JSON.parse(data.json) as PlayerRecord, Date.now()))
    redraw()
    noteQuests(before, client.record) // a quest just completed: show the Quest complete card
    recordSound(before, client.record)
    if (!before) noteArrival(client.record) // the first record of this visit: the away reel
    refreshProps() // unlocks and sightings change what pickups, counter and podiums show
  })
  room.onMessage('pieceResult', (data) => answerPiece(data.piece, data.ok, data.text))
  room.onMessage('notice', (data) => {
    noteReply()
    if (data.text === hud.notice && Date.now() < hud.noticeUntil) return // already shown by the tap itself (with its sound)
    if (data.refused) {
      if (shouted(data.text)) return // the tap already said it
      playSound('error') // the server refused something the player tried (playtest 13 Nov: no error sound)
      hud.refusal = data.text
      if (!shoutFor(data.text)) notify(data.text) // a big card replaces the toast; never both
      return
    }
    notify(data.text, data.item)
  })
  room.onMessage('spawnTimer', (data) => (client.nextSpawnAt = data.at))
  room.onMessage('adminStatus', (data) => (client.isAdmin = data.on))
  room.onMessage('voteReport', (data) => {
    client.voteReport = JSON.parse(data.json) as VoteReport
    redraw()
  })
  room.onMessage('creditPlaces', (data) => (client.places = { week: data.week, left: data.left }))
  room.onMessage('encountersUpdate', (data) => (client.encounters = JSON.parse(data.json) as LiveEncounter[]))
  room.onMessage('lanternsUpdate', (data) => (client.lanterns = JSON.parse(data.json) as string[]))
  room.onMessage('weatherUpdate', (data) => { client.fog = { from: data.fogFrom, until: data.fogUntil }; client.night = { from: data.nightFrom, until: data.nightUntil } })
  room.onMessage('ranksUpdate', (data) => (client.ranks = JSON.parse(data.json) as Record<string, string>))
  room.onMessage('pensUpdate', (data) => (client.pens = JSON.parse(data.json) as PenView[]))
  room.onMessage('leadersUpdate', (data) => {
    client.leaders = JSON.parse(data.json) as Leader[] | null
    refreshLeaderboard()
  })
  let clockSeen = false
  room.onMessage('pong', (data) => {
    // Keeps walking creatures and scholars in step with the server. The offset was the raw latest sample, so each pong's own travel time moved
    // the clock by tens or hundreds of milliseconds, and the scholars (placed from this clock every frame) jumped back and forth: the phone
    // and desktop explorers read that as walk, stop, walk (KJ, 15 Dec). Now the sample is corrected by half the round trip and eased in.
    const rtt = latency.pingSentAt > 0 ? Date.now() - latency.pingSentAt : 0
    const sample = data.serverTime + rtt / 2 - Date.now()
    const first = !clockSeen
    clockSeen = true
    const gap = sample - client.clockOffsetMs
    client.clockOffsetMs = first || Math.abs(gap) > 1500 ? sample : client.clockOffsetMs + gap * 0.1
    client.serverTicksPerS = data.ticksPerS
    if (latency.pingSentAt > 0) latency.pingMs = Date.now() - latency.pingSentAt
    latency.pingSentAt = 0
  })

  setupHud()
  latency.pingSentAt = Date.now()
  room.send('ping', { dummy: !!client.record, active: false }) // wakes the server; replies with spawn, pickups, podiums and player state

  // Heartbeat: keeps this player present on the server, refreshes the clock and resyncs after a server restart.
  let sincePing = 0
  let lastAt = playerXZ()
  engine.addSystem((dt) => {
    sincePing += dt
    if (sincePing < HEARTBEAT_S) return
    sincePing = 0
    latency.pingSentAt = Date.now()
    reportHere(true) // a player standing still is placed again after a server restart
    // Active play: walked a little or tapped something since the last heartbeat. Standing idle earns no hours.
    const at = playerXZ()
    const active = tappedSincePing || (!!at && !!lastAt && Math.hypot(at.x - lastAt.x, at.z - lastAt.z) > 1)
    lastAt = at
    clearTapped()
    room.send('ping', { dummy: !!client.record, active }) // dummy false: no record yet, send it all again
  })
}
