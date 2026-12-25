// The offer (KJ, 12 Nov: more gamey): befriending is a timing tap. A paper ring closes on a gold one; tap (or click, or
// press E) as they meet. Perfect pays a bonus (shared/data/economy.json offer), good just befriends, and a miss runs the
// ring again: after MAX_TRIES it befriends anyway, so nobody is ever locked out. The server still checks range, bait
// and tier before anything happens.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { talkHasKey } from './dialogue'
import { freezePlayer, releasePlayer } from '../inputLock'
import { room } from '../../shared/messages'
import { holdCreature, releaseCreature } from './hold'
import { OfferQuality } from '../../../shared/types'
import { client, notify, reportHere } from '../state'
import { upgradeFactor } from '../../../shared/upgrades'
import { noteOfferTiming, playSniff, playSound } from '../sfx'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { CREAM, FRAME, GOLD, Icon, INK, ON_GOLD, PAPER, sized, Text, WARN } from './kit'

const RING_S = 1.6 // one closing ring
const FROM = 2.4 // the paper ring starts at this times the gold ring's size...
const TO = 0.5 // ...and shrinks to this
const MEET_S = (RING_S * (FROM - 1)) / (FROM - TO) // when they meet
const PERFECT_S = 0.09
const GOOD_S = 0.25
const DEAF_S = 0.25 // ignore taps this soon after the ring appears (the click that opened it)
const VERDICT_S = 0.7 // "Too soon!" and the like show this long
const MAX_TRIES = 3
const RING_SRC = 'assets/scene/Images/circleRing.png'
const GOLD_SOFT = Color4.create(1, 0.85, 0.4, 0.7) // the target ring until the closing one is near
let hinted = false // the words show only until the first tap
const SIZES = {
  desktop: { ring: 120, label: 16, verdict: 26, hint: 18, hintW: 560, hintH: 40 },
  mobile: { ring: 100, label: 13, verdict: 20, hint: 14, hintW: 380, hintH: 34 }
}

type Offer = { spawnId: string; baitId: string; name: string; startedAt: number; tries: number; verdict: string; until: number; sent: boolean; met?: boolean; open: () => boolean; seen: () => { seenX: number; seenZ: number }; land?: (q: OfferQuality) => void }
let offer: Offer | null = null
// The ring as last drawn (seconds into it). Week 2 playtest (5 Dec): "can't join the two rings", put down to server lag. The server
// plays no part in the timing; the tap was judged against the clock when the scene got round to it, while the player tapped at the
// ring they could see. In a busy scene the frame rate drops, the picture trails the clock by a frame or two and good taps scored
// "Too late!". A tap now counts against whichever is kinder: the clock or the ring as it was on screen.
let shownT = -1

export const offering = () => offer !== null
export const offeringTo = (spawnId: string) => offer?.spawnId === spawnId

// From a click on a creature the player can befriend now. open: whether it still can be (not heading home, not
// befriended by someone else); the ring is called off when it stops being true.
// land: feeding a Sanctuary resident (KJ, 10 Dec: "feed should go into the food skill check") uses the same ring; the timing goes to
// land instead of the server's offer, and nothing in the wild is held.
export function startOffer(spawnId: string, baitId: string, name: string, open: () => boolean, seen: () => { seenX: number; seenZ: number }, land?: (q: OfferQuality) => void) {
  if (offer) return
  playSniff()
  offer = { spawnId, baitId, name, startedAt: Date.now(), tries: 0, verdict: '', until: 0, sent: false, open, seen, land }
  // The player stands still while the ring runs (KJ, 24 Nov: walking about meant the server saw them out of reach).
  freezePlayer('offer')
  if (!land) holdCreature(spawnId) // and it stands still too
}
function endOffer() {
  offer = null
  shownT = -1
  releaseCreature()
  releasePlayer('offer')
}

// An offer on its way to the server. Until it answers, taps on that creature are ignored (KJ, 14 Dec: the bait question came up
// twice) and it sniffs at once, so the wait is not dead air.
const ANSWER_WAIT_MS = 2500
let sent = { id: '', at: 0 }
let onSent: (spawnId: string) => void = () => {}
export const offerPending = (spawnId: string) => sent.id === spawnId && Date.now() - sent.at < ANSWER_WAIT_MS
export const onOfferSent = (f: (spawnId: string) => void) => (onSent = f)

function send(o: Offer, quality: OfferQuality) {
  if (o.land) {
    o.land(quality)
    o.sent = true
    return
  }
  reportHere(true)
  room.send('offerBait', { spawnId: o.spawnId, baitId: o.baitId, quality, ...o.seen() })
  sent = { id: o.spawnId, at: Date.now() }
  onSent(o.spawnId)
  o.sent = true
}

function say(o: Offer, verdict: string) {
  o.verdict = verdict
  o.until = Date.now() + VERDICT_S * 1000
}

function judge() {
  const o = offer
  if (!o || o.verdict !== '') return
  if ((Date.now() - o.startedAt) / 1000 >= DEAF_S) hinted = true
  const t = (Date.now() - o.startedAt) / 1000
  if (t < DEAF_S) return
  const seenT = shownT >= 0 ? shownT : t
  const off = Math.min(Math.abs(t - MEET_S), Math.abs(seenT - MEET_S))
  const early = Math.abs(t - MEET_S) <= Math.abs(seenT - MEET_S) ? t < MEET_S : seenT < MEET_S
  const easier = upgradeFactor(client.record, 'offer') // Steady hands
  if (off <= GOOD_S * easier) {
    const perfect = off <= PERFECT_S * easier
    noteOfferTiming(perfect) // it eats only once the server says the bait was right (creatures.ts); a wrong one must not look eaten
    say(o, perfect ? 'Perfect!' : 'Good!')
    return send(o, perfect ? 'perfect' : 'good')
  }
  miss(o, early ? 'Too soon!' : 'Too late!')
}

function miss(o: Offer, verdict: string) {
  o.tries++
  if (o.tries >= MAX_TRIES) {
    say(o, 'Offered') // the server's answer says how it went (no claim here that it took the bait)
    return send(o, '')
  }
  playSound('error')
  say(o, verdict)
}

function step() {
  const o = offer
  if (!o) return
  if (!o.sent && !o.open()) {
    endOffer()
    notify(`The ${o.name} has gone. Your bait is safe.`)
    return
  }
  if (o.verdict !== '') {
    if (Date.now() < o.until) return
    if (o.sent) endOffer() // landed: the server's answer takes it from here
    else {
      o.verdict = '' // missed: the ring runs again
      o.startedAt = Date.now()
      o.met = false
      shownT = -1
    }
    return
  }
  if (!o.met && (Date.now() - o.startedAt) / 1000 >= MEET_S) {
    o.met = true
    playSound('clickD') // the rings meet: a soft tick, so it can be felt as well as seen
  }
  if (inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN) || (!talkHasKey() && inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN))) judge()
  else if ((Date.now() - o.startedAt) / 1000 > RING_S + 0.2) miss(o, 'Too late!')
}

export function OfferOverlay() {
  const o = offer
  if (!o) return null
  const S = sized(SIZES)
  const t = o.verdict !== '' ? MEET_S : Math.min(RING_S, (Date.now() - o.startedAt) / 1000)
  if (o.verdict === '') shownT = t
  const outer = Math.round(S.ring * (FROM + (TO - FROM) * (t / RING_S)))
  const close = Math.abs(t - MEET_S) <= GOOD_S
  const sinceMeet = t - MEET_S
  const pulse = o.verdict === '' && sinceMeet > -0.04 && sinceMeet < 0.3 ? Math.sin(((sinceMeet + 0.04) / 0.34) * Math.PI) : 0 // the target swells as the rings meet
  const verdict = o.verdict
  const missed = verdict === 'Too soon!' || verdict === 'Too late!'
  const icon = missed ? 'cross' : 'heart'
  const tint = missed ? WARN : verdict === 'Perfect!' ? GOLD : verdict === '' ? PAPER : PAPER
  const ring = (size: number, color: typeof GOLD) => (
    <UiEntity uiTransform={{ positionType: 'absolute', width: size, height: size }} uiBackground={{ textureMode: 'stretch', texture: { src: RING_SRC }, color }} />
  )
  // Shown, not told (KJ, 25 Nov: icons before words): the ring sprite closes on a gold one; the heart is the offer, a gold heart a perfect one, a cross a miss.
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} onMouseDown={judge}>
      <UiEntity uiTransform={{ positionType: 'absolute', width: S.ring, height: S.ring, borderRadius: S.ring / 2, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: FRAME }}>
        <Icon name={icon} size={Math.round(S.ring * (verdict === 'Perfect!' ? 0.62 : 0.5))} color={tint} />
      </UiEntity>
      {ring(Math.round(S.ring * (1 + 0.28 * pulse)), close || verdict === 'Perfect!' ? GOLD : GOLD_SOFT)}
      {verdict === '' && ring(outer, close ? GOLD : PAPER)}
      {verdict === '' && !isMobile() && (
        // Desktop: E does the tap too (KJ, 15 Dec), so the key stays shown the whole time; the words only until the first tap.
        <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: '20%' }, flexDirection: 'row', alignItems: 'center', padding: { top: 6, bottom: 6, left: 8, right: hinted ? 8 : 14 }, borderRadius: 8, pointerFilter: 'none' }} uiBackground={{ color: FRAME }}>
          <UiEntity uiTransform={{ width: 40, height: 40, margin: { right: hinted ? 0 : 10 }, borderRadius: 6, borderWidth: 3, borderColor: INK, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }} uiBackground={{ color: CREAM }}>
            <Text value="E" size={26} color={ON_GOLD} height={34} align="middle-center" />
          </UiEntity>
          {!hinted && (
            // A width of its own: the box is only as wide as what is in it, and a label alone gives it none, so the words ran out of it (KJ, 25 Dec).
            <UiEntity uiTransform={{ width: Math.round(S.hint * 12.5), height: S.hintH, flexShrink: 0, pointerFilter: 'none' }}>
              <Text value={'Tap as the rings meet'} size={S.hint} color={PAPER} height={S.hintH} align="middle-center" nowrap />
            </UiEntity>
          )}
        </UiEntity>
      )}
      {verdict === '' && !hinted && isMobile() && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: '20%' }, width: S.hintW, height: S.hintH, borderRadius: 6, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: FRAME }}>
          <Text value={'Tap as the rings meet'} size={S.hint} color={PAPER} height={S.hintH} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}

export function initOffer() {
  engine.addSystem(step)
}
