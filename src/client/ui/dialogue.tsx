// The dialogue box (KJ, 17 Nov: the keepers talk, the 2D shop screens go). One bottom-of-screen box, used by every
// conversation: the library and counter keepers, and the opening cutscene. A conversation is a chain of nodes: a node
// says a line (typed out, tap to finish it) and then offers Next, or choices, or nothing (it closes). Choices return the
// node that follows. Skip ends the whole conversation. It is a panel (kit.tsx), so the HUD card and toasts step aside
// and walking away from the keeper closes it.
import { lively } from './redraw'
import { isMobile } from '@dcl/sdk/platform'
import { setTyping } from '../sfx'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { engine, InputAction, inputSystem, PointerEventType, UiCanvasInformation } from '@dcl/sdk/ecs'
import { currentGoal } from '../../../shared/goals'
import keepersJson from '../../../shared/data/keepers.json'
import { KeeperDef } from '../../../shared/types'
import { client } from '../state'
import { closePanel, FADED, GLOW, GOLD, Icon, IconName, INK, ItemIcon, LEATHER, MAROON, openPanel, PANEL, PANEL_DIM, panelShowing, press, pulse, raised, sized, tapped, Trim, Text } from './kit'

type Pct = `${number}%`
export const keepers = (keepersJson as unknown as { keepers: KeeperDef[] }).keepers
export const keeperAt = (desk: 'counter' | 'library' | 'upgrades') => keepers.find((k) => k.desk === desk)

// The line for a keeper to open with: its line for the current goal when that goal is at its desk, else a greeting.
// goalLine false: a plain greeting (the 'present' line only fits while a friend is actually at the player's heels).
export function lineFor(def: KeeperDef, goalLine = true): string {
  const g = currentGoal(client.record)
  const forGoal = goalLine && g && g.target === def.desk ? def.goal[g.verb] : undefined
  return forGoal ?? def.greet[Math.floor(Math.random() * def.greet.length)] ?? ''
}

export type Choice = { label: string; sub?: string; item?: string; glyph?: IconName; pic?: string; tint?: Color4; beckon?: boolean; go: () => Node | null } // item/glyph: a picture on the left (KJ, 24 Nov: icons before words)
// A row of small picture cards above the line: things found and still to find.
export type Tiles = { title: string; items: { top: string; bottom: string; glyph: IconName; done: boolean }[] }
// across: the choices stand side by side, picture over words, instead of one under another. pic: a full picture on an across card
// (KJ, 11 Dec: the creature's portrait and its name to pick from, not a description), and the cards grow to hold it; on a row, a small one on the left.
export type Node = { who?: string; text: string; tiles?: Tiles; across?: boolean; choices?: Choice[]; next?: () => Node | null; enter?: () => void }

const talk = { who: '', node: null as Node | null, since: 0, page: 0, onEnd: null as (() => void) | null, at: null as { x: number; z: number } | null }

export const talking = () => talk.node !== null
let skips = 0 // times the player tapped Skip (the Prefect notices)
export const skipCount = () => skips
// Where the open conversation is tied to (null: none open, or a cutscene).
export const talkAt = () => (talk.node ? talk.at : null)

function show(node: Node) {
  talk.node = node
  talk.since = Date.now()
  talk.page = 0
  node.enter?.()
}

// who: the speaker's name (a node can name its own). at: the place it is tied to (walking 7 m away closes it).
export function startTalk(who: string, first: Node, at: { x: number; z: number } | null, onEnd?: () => void) {
  if (talk.node) endTalk() // never two at once
  talk.who = who
  talk.onEnd = onEnd ?? null
  talk.at = at
  openPanel('dialogue', at)
  show(first)
}

export function endTalk() {
  const done = talk.onEnd
  talk.node = null
  talk.onEnd = null
  setTyping(false)
  if (panelShowing('dialogue')) closePanel()
  done?.()
}

// A spammed tap lands on the line that has only just appeared (Dan, 15 Dec: it kept repeating one line): taps in its first 300 ms do nothing,
// and are checked before a choice's own action runs, so nothing is half done.
const ready = () => Date.now() - talk.since >= 300
function go(next: Node | null) {
  if (next) show(next)
  else endTalk()
}

// The buttons, shared by a tap and a key. The first press finishes a line still being typed, the next one moves on (playtest 15 Dec).
const stillTyping = (node: Node) => Date.now() - talk.since < node.text.length * TYPE_MS
const finishLine = (node: Node) => void (talk.since = Date.now() - node.text.length * TYPE_MS)
function skipTalk() {
  if (!talk.node) return
  if (stillTyping(talk.node)) return finishLine(talk.node)
  skips++
  endTalk()
}
function nextLine() {
  if (talk.node && ready()) go(talk.node.next ? talk.node.next() : null)
}

// Keys on a computer (KJ, 25 Dec): E for Next, Done or a lone button, F for Skip, each with its hint. A real choice stays a click, so a quick
// E cannot let a creature go or spend Guineas.
const keyed = (label: string, key: 'E' | 'F') => (isMobile() ? label : `${label} [${key}]`)
let keyAt = 0
export const talkNode = () => talk.node
// E also takes a photograph and offers food: not with a press meant for a conversation, nor the one that just closed it.
export const talkHasKey = () => talking() || Date.now() - keyAt < 250
function keys() {
  const node = talk.node
  if (!node || isMobile() || !ready() || !panelShowing('dialogue')) return
  const down = (action: InputAction) => inputSystem.isTriggered(action, PointerEventType.PET_DOWN)
  if (down(InputAction.IA_PRIMARY)) {
    keyAt = Date.now()
    if (stillTyping(node)) return finishLine(node)
    const all = node.choices ?? []
    if (all.length === 0) press('talkNext', nextLine)()
    else if (all.length === 1) press(node.across ? 'across0' : 'talk0', () => go(all[0].go()))()
  } else if (down(InputAction.IA_SECONDARY)) press('talkSkip', skipTalk)()
}
engine.addSystem(keys)

const SIZES = {
  desktop: { left: '33%', width: '60%', bottom: '4%', pad: 16, name: 26, nameH: 36, text: 26, lineH: 34, textW: 1000, choice: 23, subSize: 16, btnH: 62, gap: 8, skipW: 110, tileTitle: 22, tileIcon: 30, tileLine: 20, acrossH: 112 },
  mobile: { left: '22%', width: '58%', bottom: '5%', pad: 10, name: 19, nameH: 26, text: 19, lineH: 25, textW: 560, choice: 17, subSize: 12, btnH: 44, gap: 6, skipW: 80, tileTitle: 16, tileIcon: 18, tileLine: 14, acrossH: 74 }
}
// Choices to a page. Not in SIZES: everything there is scaled by the UI size, which turned a phone's 3 into 5 and pushed the box off the
// top of the screen (KJ, 30 Nov: Mrs Thistle's bait list).
const PER_PAGE = { desktop: 4, mobile: 3 }
const TYPE_MS = 22 // per character
const MAX_CHARS = 36
function wrapLines(text: string, perLine: number): number {
  let lines = 1
  let used = 0
  for (const word of text.split(' ')) {
    const w = word.length
    if (used > 0 && used + 1 + w > perLine) {
      lines++
      used = w
    } else used += used > 0 ? 1 + w : w
  }
  return lines
}

export function DialogueBox() {
  const node = talk.node
  if (!node) return null
  if (!panelShowing('dialogue')) {
    endTalk() // walked away, or another panel took over
    return null
  }
  const S = sized(SIZES)
  const shown = Math.floor((Date.now() - talk.since) / TYPE_MS)
  const typing = shown < node.text.length
  setTyping(typing)
  if (typing) lively(33)
  // The text's real width: the box is a share of the screen (the old fixed width let long lines run out of their box).
  const canvasW = UiCanvasInformation.getOrNull(engine.RootEntity)?.width ?? 0
  const boxPct = parseFloat(S.width) / 100
  const textW = canvasW > 0 ? Math.min(S.textW, canvasW * boxPct - S.pad * 2 - 32) : S.textW
  // Word-wrapped, and cautious (KJ, 25 Nov, desktop: Mr Quill's text overflowed its box): a line breaks at a space, so a plain length/width count
  // runs short. The canvas width can also overstate the real box (KJ, 27 Nov: Mrs Thistle's line ran out of it), so a line is never counted
  // as longer than MAX_CHARS. Better a little spare room than text over the buttons. The count is only the least height: the label and its box
  // grow with the wrapped text where the explorer measures it.
  const charsPerLine = Math.max(8, Math.min(MAX_CHARS, Math.floor((textW * 0.9) / (S.text * 0.66))))
  const lines = Math.max(1, node.text.split('\n').reduce((n, para) => n + wrapLines(para, charsPerLine), 0))
  const textH = lines * S.lineH + 8
  const all = node.choices ?? []
  const perPage = isMobile() ? PER_PAGE.mobile : PER_PAGE.desktop
  const pages = Math.max(1, Math.ceil(all.length / perPage))
  const page = Math.min(talk.page, pages - 1)
  const slice = all.slice(page * perPage, (page + 1) * perPage)
  const across = node.across === true
  const cardH = all.some((c) => c.pic) ? Math.round(S.acrossH * 1.7) : S.acrossH
  const rows = typing || across ? 0 : slice.length + (pages > 1 ? 1 : 0) + (all.length === 0 ? 1 : 0)
  // A choice's small line wraps on a phone: its row grows by the lines it needs (KJ, 14 Dec: text ran into the next button).
  const subLineH = S.subSize + 5
  const subPerLine = Math.max(10, Math.floor((textW - 28 - S.btnH) / (S.subSize * 0.58)))
  const subH = (c: Choice) => (c.sub ? Math.max(Math.round(S.btnH * 0.4), wrapLines(c.sub, subPerLine) * subLineH) : 0)
  const btnHeight = (c: Choice) => (c.sub ? Math.max(S.btnH, Math.round(S.btnH * 0.55) + subH(c) + 6) : S.btnH)
  const rowH = S.btnH + S.gap
  const tallerBy = typing || across ? 0 : slice.reduce((n, c) => n + btnHeight(c) - S.btnH, 0)
  const tileH = S.tileIcon + S.tileLine * 2 + 8
  const tilesH = node.tiles ? S.tileTitle + tileH + S.gap : 0
  const height = S.pad * 2 + S.nameH + tilesH + textH + 14 + rows * rowH + tallerBy + (across && !typing ? cardH + S.gap : 0)
  const who = node.who ?? talk.who
  const finish = () => {
    if (typing) finishLine(node)
  }
  const name = (c: Choice) => (all.length === 1 ? keyed(c.label, 'E') : c.label)
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { bottom: S.bottom as Pct, left: S.left as Pct }, width: S.width as Pct, minHeight: height, padding: S.pad, borderRadius: 4, borderWidth: 3, borderColor: GOLD, flexDirection: 'column' }}
      uiBackground={{ color: LEATHER }}
      onMouseDown={finish}
    >
      <Trim inset={5} />
      <UiEntity uiTransform={{ width: '100%', height: S.nameH, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: '70%', height: S.nameH }}>
          <Text value={who} size={S.name} color={GOLD} height={S.nameH} />
        </UiEntity>
        <UiEntity uiTransform={{ width: S.skipW, height: S.nameH, borderRadius: 6, ...raised(INK, 2, 'talkSkip'), alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: tapped('talkSkip', PANEL) }} onMouseDown={press('talkSkip', skipTalk)}>
          <Text value={keyed('Skip', 'F')} size={S.subSize + 2} color={INK} height={S.nameH} align="middle-center" />
        </UiEntity>
      </UiEntity>
      {node.tiles && (
        <UiEntity uiTransform={{ width: '100%', height: tilesH, flexDirection: 'column', flexShrink: 0 }}>
          <Text value={node.tiles.title} size={S.subSize + 1} color={GOLD} height={S.tileTitle} align="middle-center" />
          <UiEntity uiTransform={{ width: '100%', height: tileH, flexDirection: 'row', justifyContent: 'space-between' }}>
            {node.tiles.items.map((t, i) => (
              <UiEntity key={`tile${i}`} uiTransform={{ width: '24%', height: tileH, padding: { top: 4 }, borderRadius: 6, borderWidth: 1, borderColor: t.done ? GOLD : FADED, flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: PANEL_DIM }}>
                <Icon name={t.glyph} size={S.tileIcon} color={t.done ? GOLD : FADED} />
                <Text value={t.top} size={S.subSize} color={t.done ? INK : FADED} height={S.tileLine} align="middle-center" />
                <Text value={t.bottom} size={S.subSize} color={t.done ? INK : FADED} height={S.tileLine} align="middle-center" />
              </UiEntity>
            ))}
          </UiEntity>
        </UiEntity>
      )}
      <UiEntity uiTransform={{ width: '100%', minHeight: textH + 14, flexDirection: 'column', margin: { top: 4 }, padding: { left: 12, right: 12, top: 4, bottom: 4 }, borderRadius: 6, flexShrink: 0 }} uiBackground={{ color: PANEL }}>
        <Text value={typing ? node.text.slice(0, shown) : node.text} size={S.text} color={INK} height={textH} grow />
      </UiEntity>
      {!typing && across && (
        <UiEntity uiTransform={{ width: '100%', height: cardH, margin: { top: S.gap }, flexDirection: 'row', justifyContent: 'space-between', flexShrink: 0 }}>
          {all.map((c, i) => (
            <UiEntity
              key={`a${i}`}
              uiTransform={{ width: all.length <= 2 ? '48%' : '32%', height: cardH, borderRadius: 6, ...raised(c.beckon ? MAROON : INK, c.beckon ? 4 : 2, `across${i}`), flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
              uiBackground={{ color: tapped(`across${i}`, c.beckon ? pulse(PANEL, GLOW) : PANEL) }}
              onMouseDown={press(`across${i}`, () => ready() && go(c.go()))}
            >
              {c.pic && <UiEntity uiTransform={{ width: Math.round(cardH * 0.62), height: Math.round(cardH * 0.62), borderRadius: 6, flexShrink: 0 }} uiBackground={{ textureMode: 'stretch', texture: { src: c.pic } }} />}
              {c.glyph && !c.pic && <Icon name={c.glyph} size={Math.round(S.acrossH * 0.4)} color={c.tint ?? GOLD} />}
              <Text value={name(c)} size={S.choice} color={INK} height={Math.round(S.acrossH * 0.28)} align="middle-center" />
              {c.sub && <Text value={c.sub} size={S.subSize} color={FADED} height={Math.round(S.acrossH * 0.2)} align="middle-center" />}
            </UiEntity>
          ))}
        </UiEntity>
      )}
      {!typing && !across &&
        slice.map((c, i) => (
          <UiEntity
            key={`c${page}_${i}`}
            uiTransform={{ width: '100%', height: btnHeight(c), margin: { top: S.gap }, padding: { left: 14, right: 14 }, borderRadius: 6, ...raised(c.beckon ? MAROON : INK, c.beckon ? 4 : 2, `talk${i}`), flexDirection: 'column', justifyContent: 'center', flexShrink: 0 }}
            uiBackground={{ color: tapped(`talk${i}`, c.beckon ? pulse(PANEL, GLOW) : PANEL) }}
            onMouseDown={press(`talk${i}`, () => ready() && go(c.go()))}
          >
            <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'row', alignItems: 'center' }}>
              {c.pic && <UiEntity uiTransform={{ width: S.btnH - 10, height: S.btnH - 10, borderRadius: 6, flexShrink: 0 }} uiBackground={{ textureMode: 'stretch', texture: { src: c.pic } }} />}
              {c.item && !c.pic && <ItemIcon id={c.item} size={S.btnH - 14} />}
              {c.glyph && !c.item && !c.pic && <Icon name={c.glyph} size={S.btnH - 14} color={c.tint ?? GOLD} />}
              <UiEntity uiTransform={{ width: c.item || c.glyph || c.pic ? '80%' : '100%', flexDirection: 'column', margin: { left: c.item || c.glyph || c.pic ? 10 : 0 }, justifyContent: 'center', flexShrink: 1 }}>
                <Text value={name(c)} size={S.choice} color={INK} height={c.sub ? Math.round(S.btnH * 0.55) : S.btnH} />
                {c.sub && <Text value={c.sub} size={S.subSize} color={FADED} height={subH(c)} />}
              </UiEntity>
            </UiEntity>
          </UiEntity>
        ))}
      {!typing && !across && pages > 1 && (
        <UiEntity uiTransform={{ width: '100%', height: S.btnH, margin: { top: S.gap }, borderRadius: 6, ...raised(INK, 2, 'talkMore'), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: tapped('talkMore', PANEL) }} onMouseDown={press('talkMore', () => (talk.page = (page + 1) % pages))}>
          <Text value={`More  (${page + 1}/${pages})`} size={S.choice} color={INK} height={S.btnH} align="middle-center" />
        </UiEntity>
      )}
      {!typing && all.length === 0 && (
        <UiEntity uiTransform={{ width: '100%', height: S.btnH, margin: { top: S.gap }, borderRadius: 6, ...raised(MAROON, 3, 'talkNext'), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: tapped('talkNext', pulse(PANEL, GLOW)) }} onMouseDown={press('talkNext', nextLine)}>
          <Text value={keyed(node.next ? 'Next' : 'Done', 'E')} size={S.choice} color={INK} height={S.btnH} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}
