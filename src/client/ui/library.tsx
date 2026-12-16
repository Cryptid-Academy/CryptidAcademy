// The library, as a conversation with the Librarian (KJ, 17 Nov: "entirely dialogue based"; it was a 2D board). He asks
// which creature left each sample in the satchel and the player answers by choosing from the bestiary: a match files
// the sample and pays its grant, a miss changes nothing (the server decides, the rules are the same). A rumour's sample
// is matched against the rumoured creatures instead.
import { rarityWord } from '../../../shared/rarity'
import { catalogue, dossierSize, filedFor, isRumourSample, rumoured } from '../../../shared/rumours'
import { site } from '../../../shared/layout'
import itemsJson from '../../../shared/data/items.json'
import { CreatureDef, ItemDef } from '../../../shared/types'
import { companion, presentedSubject, stampKey } from '../../../shared/companion'
import { room } from '../../shared/messages'
import { currentGoal, fitsPresent, residentToShow } from '../../../shared/goals'
import { followEndsAt } from '../../../shared/companion'
import { client, serverNow, isUnlocked, sendIntent } from '../state'
import { myCompanion } from '../creatures/creatures'
import { playBuiltInEmote } from '../emote'
import { playSceneAtDesk } from '../intro'
import { Choice, keeperAt, lineFor, Node, startTalk } from './dialogue'
import { engine } from '@dcl/sdk/ecs'
import { itemName, panelShowing, satchel } from './kit'
import { openGuide } from './guide'
import { playSound } from '../sfx'
import { sparkleBurst } from './sparkle'
import { settingsOf } from '../../../shared/settings'

const itemsAll = itemsJson as unknown as ItemDef[]

export const LIBRARY_DESK = site.library // the Research area (shared/data/layout.json)
export const LIBRARY_REACH_M = 4 // open from this close

const creatureName = (id: string) => [...catalogue, ...rumoured].find((c) => c.id === id)?.name ?? 'creature'
const HINT_FILINGS = 3 // samples filed with the right answer highlighted (onboarding help), then it stops
const librarian = () => keeperAt('library')
const firstSample = () => satchel().find((e) => e.kind === 'sample')?.id ?? null
const itemCreature = (id: string) => itemsAll.find((i) => i.id === id)?.creature

export function openLibrary() {
  const k = librarian()
  const who = k ? k.name : 'The Librarian'
  const friend = myCompanion()
  const goal = currentGoal(client.record)
  // The friend this step wants may be at home already; one walking with you that fits comes first.
  const home = goal && friend && fitsPresent(goal, friend) ? undefined : residentToShow(client.record)
  const greeting = k ? lineFor(k, !!friend || !!home || goal?.verb !== 'present') : 'Quietly now.'
  const timeLeft = friend ? (followEndsAt(friend) - serverNow()) / 1000 : 0
  const unlisted = !!friend && timeLeft > 8
  const known = !!friend && (client.record?.stamps?.[stampKey('presented', presentedSubject(friend.creature, friend.rarity))] ?? 0) > 0
  const base: Node = firstSample() ? { text: greeting, next: sampleNode } : { text: 'You have no samples to hand in. Bring me some from the grounds.' }
  // A friend at your heels that is not in the catalogue yet: he offers to enter it (KJ, 17 Nov).
  const homeName = home ? `${home.rarity === 'normal' ? '' : `${rarityWord(home.rarity)} `}${creatureName(home.creature)}` : ''
  const fromHome: Node | null = home ? { text: `Your ${homeName} lives in your Sanctuary? Do tell me about it.`, choices: [{ label: `Describe your ${homeName}`, beckon: true, go: () => present(home.id, home.creature, home.rarity, false, true) }, { label: 'Not now', go: () => (firstSample() ? sampleNode() : null) }] } : null
  const first: Node = fromHome ?? (unlisted && friend ? { text: known ? `Your ${creatureName(friend.creature)} again, right behind you!` : `Why, who is this? A ${creatureName(friend.creature)}!`, choices: [{ label: `Present your ${creatureName(friend.creature)}`, beckon: true, go: () => present(friend.id, friend.creature, friend.rarity, known) }, { label: 'Not now', go: () => (firstSample() ? sampleNode() : null) }] } : base)
  startTalk(who, first, LIBRARY_DESK, () => {
    if (guideWait.pending) return // the field guide is about to open: the next task waits until it closes
    void playSceneAtDesk('library', LIBRARY_DESK) // the next task, said here, not in a cutscene
  })
}

// Opening the field guide from Mr Quill (KJ, 25 Nov: the next cutscene took the screen before the guide could be read): his next task
// waits until the guide has been opened and closed again, then plays at his desk.
const guideWait = { pending: false, opened: false, since: 0 }
export function initLibraryResume() {
  engine.addSystem(() => {
    if (!guideWait.pending) return
    if (panelShowing('guide')) guideWait.opened = true
    else if (guideWait.opened || Date.now() - guideWait.since > 3000) { // (or it never opened)
      guideWait.pending = false
      void playSceneAtDesk('library', LIBRARY_DESK)
    }
  })
}

// home: told of from the Sanctuary (spawnId is then the resident's id).
function present(spawnId: string, creature: string, rarity: string, known: boolean, home = false): Node {
  const first = !Object.keys(client.record?.stamps ?? {}).some((key) => key.startsWith(stampKey('presented', '')))
  playBuiltInEmote('wave')
  room.send('present', { spawnId })
  const rare = rarity !== 'normal'
  if (rare) {
    sparkleBurst() // a gilded or iridescent friend is special: full glow and the fanfare (KJ, 17 Nov: he reacted the same to a common one)
    playSound('fanfare')
  }
  const name = creatureName(creature)
  const pay = !known && companion.present?.guineas ? ` +${companion.present.guineas} Guineas.` : '' // only a first page pays
  const line = home
    ? `A ${rare ? `${rarityWord(rarity)} ` : ''}${name}, safe at home! Splendid.`
    : rare
    ? `A ${rarityWord(rarity)} ${name}! Look how it shines.`
    : known
      ? 'Always a pleasure. Off it goes, then.'
      : rumoured.some((c) => c.id === creature)
        ? `A ${name}! The rumour was true.` // the first of a rumoured creature (KJ, 18 Nov: he never asked to see my Mothman)
        : `A real ${name}! I will add it to the guide.`
  // Small pages, one thought each (KJ, 17 Nov: never a wall of text). The first time a creature is entered, the guide opens on its page.
  const guideNode = (): Node | null =>
    known
      ? firstSample()
        ? sampleNode()
        : null
      : {
          text: `Done. See its page in your field guide.`,
          choices: [
            { label: 'Open the field guide', beckon: true, go: () => { guideWait.pending = true; guideWait.opened = false; guideWait.since = Date.now(); openGuide(creature); return null } },
            { label: 'Later', go: () => (firstSample() ? sampleNode() : null) }
          ]
        }
  const entry: Node = {
    text: line + pay,
    next: () => (home ? arrowsNode(guideNode) : { text: 'It will go home soon.', next: () => arrowsNode(guideNode) })
  }
  // The very first friend ever shown to him earns his praise first (KJ, 30 Nov: here at his desk, not in a camera cut after the befriend).
  return first ? { text: 'Your first friend! Splendid work.', next: () => entry } : entry
}

// The end of the guided steps (KJ, 17 Nov: the arrows vanished and nobody asked): keep the guidance arrows, or put them away.
function arrowsNode(after: () => Node | null): Node | null {
  const s = settingsOf(client.record)
  if (s.arrowsAsked || !s.arrows) return after()
  const answer = (arrows: boolean): Node | null => {
    sendIntent({ type: 'saveSettings', settings: { ...s, arrows, arrowsAsked: true } })
    return after()
  }
  return {
    text: 'Do you want to keep the golden arrows?',
    choices: [
      { label: 'Keep the arrows', beckon: true, go: () => answer(true) },
      { label: 'Switch them off', sub: 'You can change this in Settings', go: () => answer(false) }
    ]
  }
}

// One sample at a time, first in the satchel: which creature left it?
function sampleNode(): Node | null {
  const id = firstSample()
  if (!id) return { text: 'That is all. Come back when you find more.' }
  const rumour = isRumourSample(id)
  const defs = rumour ? rumoured : catalogue.filter((c) => isUnlocked(c.id))
  // A known creature is picked by its portrait and name (KJ, 11 Dec: a picture, not a paragraph); a rumour keeps its written hint.
  const choices: Choice[] = defs.map((def) => ({
    label: rumour ? (filedFor(client.record, def.id) > 0 ? def.name : def.rumour?.region ?? 'Unconfirmed report') : def.name,
    sub: rumour ? def.rumour?.hint : undefined,
    pic: rumour ? undefined : `assets/scene/Images/album/${def.id}_normal.jpg`,
    beckon: !rumour && itemCreature(id) === def.id && (client.record?.identifiedSamples?.length ?? 0) < HINT_FILINGS, // the right card beckons for the first few filings, then the player has to know
    go: () => file(id, def)
  }))
  choices.push({ label: 'Not now', glyph: 'cross', go: () => null })
  return { text: `${itemName(id)}. Which creature left it?`, choices, across: !rumour && choices.length <= 3 }
}

// A match files it and pays; a miss keeps it on the desk to try another card.
function file(sampleId: string, def: CreatureDef): Node {
  const before = client.record?.guineas ?? 0
  const opened = catalogue.filter((c) => isUnlocked(c.id)).map((c) => c.id)
  if (!sendIntent({ type: 'identify', sampleId, creature: def.id })) return { text: 'Hm, no. Look at its features again.', next: sampleNode }
  const gained = (client.record?.guineas ?? 0) - before
  const pay = gained > 0 ? ` Handed in. +${gained} Guineas.` : ' Handed in.'
  // Everything filing earns is said here, not in a notice: the pay, a rumour's file, a creature new to the guide.
  const filed = def.rumoured ? filedFor(client.record, def.id) : 0
  const rumourNote = !def.rumoured ? '' : filed >= dossierSize() ? ' File complete!' : ` Rumour file: ${filed} of ${dossierSize()}.`
  const fresh = catalogue.filter((c) => isUnlocked(c.id) && !opened.includes(c.id)).map((c) => ` New in your guide: ${c.name}!`).join('')
  const yes = `Yes! ${def.rumoured ? 'A report confirmed' : `A ${def.name}`}.${pay}${rumourNote}${fresh}`
  return firstSample() ? { text: yes, next: sampleNode } : { text: yes, next: () => ({ text: 'Come back when you find more.' }) }
}
