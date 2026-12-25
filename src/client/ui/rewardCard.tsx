// The Mothman set's reveal (KJ, 10 Dec: "much more exciting and rewarding by sequencing it and adding fx"). When a piece is earned
// (shared/drop.ts), once the screen is quiet: the screen dims and a sealed parcel drops in. The player breaks the seal, which sends
// the claim; only on the server's yes does the piece rise, with a gold ring, a few big glints and the sparkle sweep, its name, then
// the set row (black silhouettes for the rest) and the next piece's goal. A refusal opens an empty parcel with the reason. Later puts
// it off until the next visit; an earned present (world/presents.ts) opens the same card.
import { engine } from '@dcl/sdk/ecs'
import { openExternalUrl } from '~system/RestrictedActions'
import linksJson from '../../../shared/data/links.json'
import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import { getPlayer } from '@dcl/sdk/players'
import { drop, hoursPlayed, pieceById, pieceState, taskBar } from '../../../shared/drop'
import { room } from '../../shared/messages'
import { mayInterrupt } from '../calm'
import { hud } from '../hud'
import { playSeq, playSound } from '../sfx'
import { client, notify } from '../state'
import { anyPanelOpen, closePanel, FADED, GLOW, GOLD, Icon, IconName, INK, MAROON, ON_GOLD, openPanel, PANEL, PANEL_DIM, panelShowing, press, pulse, raised, sized, tapped, Text, Trim } from './kit'
import { lively } from './redraw'
import { sparkleBurst } from './sparkle'

const SIZES = {
  desktop: { title: 34, line: 20, lineH: 30, pic: 220, thumb: 52, btn: { w: 220, h: 56, size: 21 } },
  mobile: { title: 24, line: 15, lineH: 22, pic: 120, thumb: 34, btn: { w: 160, h: 44, size: 16 } }
}
const ARRIVE_MS = 600
const RISE_MS = 900
const WAIT_MS = 20000 // no answer from the server by then: say so, keep the piece for later
// The piece's picture, as the marketplace shows it (Decentraland's content server, from the item's urn).
const thumbnail = (urn: string) => `https://peer.decentraland.org/lambdas/collections/contents/${urn}/thumbnail`

type Phase = 'parcel' | 'opening' | 'won' | 'refused' | 'info'
const reveal = { piece: '', phase: 'parcel' as Phase, at: 0, text: '' }
// When each piece may be offered again (KJ, 10 Dec: a failed claim comes back after a short wait, or on the next visit). Later, or
// walking off: not this visit. A refusal or no answer: RETRY_MS. The map is empty on every visit, so everything is offered again then.
const RETRY_MS = 5 * 60_000
const putOff = new Map<string, number>()
const offerable = (id: string) => Date.now() >= (putOff.get(id) ?? 0)

function start(id: string) {
  reveal.piece = id
  reveal.phase = 'parcel'
  reveal.at = Date.now()
  reveal.text = ''
  openPanel('reward', null)
  playSeq([['crinkle', 120], ['tok', ARRIVE_MS]]) // a rustle as it drops, a soft knock as it lands (KJ, 10 Dec: asmr)
}
// An earned present's tap opens the same card (next frame).
let asked = ''
export const openReward = (id: string) => void (asked = id)
// An unearned present's tap opens the same card as a progress sheet: what it asks for, and how far along you are (KJ, 15 Dec).
let askedInfo = ''
export const openPresentInfo = (id: string) => void (askedInfo = id)

let acc = 0
engine.addSystem((dt) => {
  if (askedInfo && !reveal.piece && !anyPanelOpen()) {
    reveal.piece = askedInfo
    reveal.phase = 'info'
    reveal.at = Date.now()
    reveal.text = ''
    openPanel('reward', null)
    playSound('click')
    askedInfo = ''
  }
  if (asked && !reveal.piece && !anyPanelOpen()) {
    start(asked)
    asked = ''
  }
  if (reveal.piece && reveal.phase === 'opening' && Date.now() - reveal.at > WAIT_MS) answer(reveal.piece, false, 'The tailor is slow today. Your piece is kept: try again soon.')
  acc += dt
  if (acc < 1) return
  acc = 0
  if (reveal.piece || anyPanelOpen() || !mayInterrupt() || Date.now() < hud.noticeUntil) return
  if (getPlayer()?.isGuest === true) return // nothing can be sent to a guest; 
  const p = drop.pieces.find((x) => offerable(x.id) && pieceState(client.record, x) === 'ready')
  if (p) start(p.id)
})

// The server's answer (setup.ts). Shown in the card when it is waiting for it, else as a notice.
export function answer(piece: string, ok: boolean, text: string) {
  if (reveal.piece !== piece || reveal.phase !== 'opening') {
    if (!ok) {
      playSound('error')
      putOff.set(piece, Date.now() + RETRY_MS)
    }
    notify(text)
    return
  }
  reveal.phase = ok ? 'won' : 'refused'
  reveal.at = Date.now()
  reveal.text = text
  if (ok) {
    playSeq([['crinkle', 0], ['pop', 250], ['twinkle', 380]]) // the paper falls open, the piece pops up, three soft notes
    sparkleBurst(1.5)
  } else playSeq([['crinkle', 0], ['tokSoft', 300]]) // opened, and nothing inside: gentle, not an error buzz
}

function close() {
  if (reveal.phase !== 'info') putOff.set(reveal.piece, reveal.phase === 'refused' ? Date.now() + RETRY_MS : Infinity)
  reveal.piece = ''
  if (panelShowing('reward')) closePanel()
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)
const fade = (c: Color4, a: number) => Color4.create(c.r, c.g, c.b, c.a * a)

function Button(id: string, label: string, primary: boolean, go: () => void, w: number, S: (typeof SIZES)['desktop']) {
  return (
    <UiEntity
      key={id}
      uiTransform={{ width: w, height: S.btn.h, margin: { left: 6, right: 6 }, borderRadius: 8, ...raised(primary ? MAROON : INK, primary ? 3 : 2, id), alignItems: 'center', justifyContent: 'center' }}
      uiBackground={{ color: tapped(id, primary ? pulse(PANEL, GLOW) : PANEL) }}
      onMouseDown={press(id, go)}
    >
      <Text value={label} size={S.btn.size} color={INK} height={S.btn.h} align="middle-center" />
    </UiEntity>
  )
}

// The parcel (tools/parcel.py: kraft paper, a gold bow, a wax seal with a moth); it drops in and settles, sways while waiting, rocks
// hard while the tailor answers; opened and empty after a refusal.
function Parcel(S: (typeof SIZES)['desktop'], age: number, open: boolean) {
  const in01 = ease(age / ARRIVE_MS)
  const rock = reveal.phase === 'opening' ? Math.sin(age / 60) * 5 : reveal.phase === 'parcel' && in01 >= 1 ? Math.sin(age / 400) * 3 : 0
  const bob = reveal.phase === 'parcel' && in01 >= 1 ? Math.abs(Math.sin(age / 400)) * 4 : 0
  const size = Math.round(S.pic * 0.86)
  return (
    <UiEntity uiTransform={{ width: S.pic, height: S.pic }}>
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: Math.round((S.pic - size) / 2 - (1 - in01) * S.pic * 0.6 - bob), left: Math.round((S.pic - size) / 2 + rock) }, width: size, height: size }}
        uiBackground={{ textureMode: 'stretch', texture: { src: open ? 'assets/scene/Images/parcelOpen.png' : 'assets/scene/Images/parcel.png' }, color: Color4.create(1, 1, 1, in01) }}
      />
    </UiEntity>
  )
}

// The piece rising out of a gold ring, with three big glints that come and go in turn.
function Risen(S: (typeof SIZES)['desktop'], urn: string, age: number) {
  const k = ease(age / RISE_MS)
  const size = Math.round(S.pic * (0.45 + 0.55 * k))
  const ring = (age % 1800) / 1800
  const ringSize = Math.round(S.pic * (0.7 + 0.6 * ring))
  const glint = (i: number) => Math.max(0, Math.sin(((age / 1000) * 2.2 - i * 2.1) % (Math.PI * 2)))
  const spots = [{ top: 0.06, left: 0.1 }, { top: 0.2, left: 0.78 }, { top: 0.72, left: 0.14 }]
  return (
    <UiEntity uiTransform={{ width: S.pic, height: S.pic, alignItems: 'center', justifyContent: 'center' }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: Math.round((S.pic - ringSize) / 2), left: Math.round((S.pic - ringSize) / 2) }, width: ringSize, height: ringSize }} uiBackground={{ textureMode: 'stretch', texture: { src: 'assets/scene/Images/circleRing.png' }, color: fade(GOLD, 0.8 * (1 - ring) * k) }} />
      <UiEntity uiTransform={{ width: size, height: size }} uiBackground={{ textureMode: 'stretch', texture: { src: thumbnail(urn) }, color: Color4.create(1, 1, 1, k) }} />
      {spots.map((s, i) => (
        <UiEntity key={`g${i}`} uiTransform={{ positionType: 'absolute', position: { top: Math.round(S.pic * s.top), left: Math.round(S.pic * s.left) } }}>
          <Icon name="star" size={Math.round(S.pic * 0.16)} color={fade(GOLD, glint(i) * k)} />
        </UiEntity>
      ))}
    </UiEntity>
  )
}

// The five pieces: yours in full, the rest as black silhouettes; then what the nearest one asks for.
function SetRow(S: (typeof SIZES)['desktop']) {
  const next = drop.pieces.find((p) => pieceState(client.record, p) !== 'claimed' && p.id !== reveal.piece)
  const owned = drop.pieces.filter((p) => pieceState(client.record, p) === 'claimed' || p.id === reveal.piece).length
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center', margin: { top: 6 } }}>
      <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center' }}>
        {drop.pieces.map((p) => {
          const mine = pieceState(client.record, p) === 'claimed' || p.id === reveal.piece
          return (
            <UiEntity key={p.id} uiTransform={{ width: S.thumb, height: S.thumb, margin: { left: 3, right: 3 }, borderRadius: 6, borderWidth: 2, borderColor: mine ? GOLD : FADED }} uiBackground={{ color: PANEL_DIM }}>
              <UiEntity uiTransform={{ width: '100%', height: '100%' }} uiBackground={{ textureMode: 'stretch', texture: { src: thumbnail(p.urn) }, color: mine ? Color4.White() : Color4.Black() }} />
            </UiEntity>
          )
        })}
      </UiEntity>
      <Text value={next ? `${owned} of ${drop.pieces.length}. Next: ${next.needText}.` : 'The whole Mothman set is yours.'} size={S.line} color={FADED} height={S.lineH} align="middle-center" />
    </UiEntity>
  )
}

// A bar with a label inside it.
function Bar(S: (typeof SIZES)['desktop'], icon: IconName, heading: string, fraction: number, label: string) {
  const done = fraction >= 1
  return (
    <UiEntity key={heading} uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'center', margin: { top: 8 } }}>
      <Icon name={icon} size={S.thumb - 10} color={done ? GOLD : FADED} />
      <UiEntity uiTransform={{ flexDirection: 'column', flexGrow: 1, margin: { left: 10 } }}>
        <Text value={heading} size={S.line} color={INK} height={S.lineH} align="middle-left" />
        <UiEntity uiTransform={{ width: '100%', height: S.line + 12, borderRadius: 6, borderWidth: 2, borderColor: done ? GOLD : FADED }} uiBackground={{ color: PANEL_DIM }}>
          <UiEntity uiTransform={{ width: `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`, height: '100%', borderRadius: 4 }} uiBackground={{ color: done ? GOLD : GLOW }} />
          <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>
            <Text value={label} size={S.line - 3} color={done ? ON_GOLD : INK} height={S.line + 8} align="middle-center" />
          </UiEntity>
        </UiEntity>
      </UiEntity>
      {done && <Icon name="check" size={S.thumb - 16} color={GOLD} />}
    </UiEntity>
  )
}

const TASK_ICON: Record<string, IconName> = { sightings: 'eye', photo: 'camera', resident: 'sanctuary', gilded: 'star', iridescent: 'gem' }
function InfoCard(S: (typeof SIZES)['desktop'], p: NonNullable<ReturnType<typeof pieceById>>) {
  const rec = client.record
  const task = taskBar(rec, p)
  const played = Math.min(hoursPlayed(rec), p.hours)
  const clock = `${played < 10 ? played.toFixed(1) : Math.floor(played)} / ${p.hours} h`
  const claimed = pieceState(rec, p) === 'claimed'
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.55) }}>
      <UiEntity uiTransform={{ width: isMobile() ? '56%' : '34%', padding: 18, borderRadius: 4, borderWidth: 3, borderColor: GOLD, flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: PANEL }}>
        <Trim inset={6} />
        <Text value={p.name} size={S.title} color={MAROON} height={S.title + 14} align="middle-center" />
        <UiEntity uiTransform={{ width: S.pic * 0.7, height: S.pic * 0.7 }} uiBackground={{ textureMode: 'stretch', texture: { src: thumbnail(p.urn) }, color: claimed ? Color4.White() : Color4.create(0.75, 0.75, 0.75, 1) }} />
        {claimed ? (
          <Text value="This one is yours." size={S.line} color={GOLD} height={S.lineH + 10} align="middle-center" />
        ) : (
          <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', margin: { top: 6 } }}>
            {Bar(S, TASK_ICON[p.need] ?? 'star', p.needText, task.fraction, task.label)}
            {p.tip && task.fraction < 1 && <Text value={p.tip} size={S.line - 3} color={FADED} height={S.lineH} align="middle-center" grow />}
            {Bar(S, 'clock', 'Time spent in the Academy', played / p.hours, clock)}
            <Text value="Fill both and the tailor sends it." size={S.line - 2} color={FADED} height={S.lineH + 8} align="middle-center" />
          </UiEntity>
        )}
        <UiEntity uiTransform={{ width: '100%', height: S.btn.h + 14, margin: { top: 4 }, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          {Button('presentDone', 'Close', true, close, S.btn.w, S)}
          {linksJson.discordUrl && Button('presentHelp', 'Help', false, () => void openExternalUrl({ url: linksJson.discordUrl }).catch(() => undefined), S.btn.w, S)}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

export function RewardCard() {
  if (!reveal.piece) return null
  if (!panelShowing('reward')) {
    if (reveal.phase === 'info') reveal.piece = ''
    else if (reveal.phase === 'parcel') {
      putOff.set(reveal.piece, Infinity) // walked off into another panel: offered again next visit, or opened at the figure
      reveal.piece = ''
    }
    return null
  }
  const p = pieceById(reveal.piece)
  if (!p) return null
  const S = sized(SIZES)
  if (reveal.phase === 'info') return InfoCard(S, p)
  const age = Date.now() - reveal.at
  const dim = reveal.phase === 'parcel' ? ease(age / ARRIVE_MS) : 1
  if (reveal.phase !== 'refused') lively() // it is always moving: the parcel rocks, the ring and the glints turn
  const title = reveal.phase === 'won' ? p.name : reveal.phase === 'refused' ? 'Not this time' : 'A parcel for you'
  const sub = reveal.phase === 'won' ? `Earned: ${p.needText}. It reaches your backpack soon.` : reveal.phase === 'refused' ? reveal.text : reveal.phase === 'opening' ? 'Opening...' : `From the Academy tailor, for: ${p.needText}.`
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.55 * dim) }}>
      <UiEntity uiTransform={{ width: isMobile() ? '52%' : '38%', padding: 18, borderRadius: 4, borderWidth: 3, borderColor: GOLD, flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: fade(PANEL, dim) }}>
        <Trim inset={6} />
        <Text value={title} size={S.title} color={MAROON} height={S.title + 14} align="middle-center" />
        {reveal.phase === 'won' ? Risen(S, p.urn, age) : Parcel(S, age, reveal.phase === 'refused')}
        <Text value={sub} size={S.line} color={reveal.phase === 'refused' ? INK : FADED} height={S.lineH * (sub.length > 48 ? 2 : 1)} align="middle-center" />
        {reveal.phase === 'won' && age > RISE_MS && SetRow(S)}
        <UiEntity uiTransform={{ width: '100%', height: S.btn.h + 14, margin: { top: 8 }, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          {reveal.phase === 'parcel' && [
            Button('rewardOpen', 'Break the seal', true, () => {
              reveal.phase = 'opening'
              reveal.at = Date.now()
              playSeq([['crinkle', 0], ['crinkle', 700], ['crinkle', 1400]]) // the seal cracks and the paper rustles while the tailor answers
              room.send('claimPiece', { piece: p.id })
            }, S.btn.w, S),
            Button('rewardLater', 'Later', false, close, Math.round(S.btn.w * 0.6), S)
          ]}
          {(reveal.phase === 'won' || reveal.phase === 'refused') && Button('rewardDone', reveal.phase === 'won' ? 'Wonderful' : 'Close', reveal.phase === 'won', close, S.btn.w, S)}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
