// Module 3: the field guide, the player's main screen (GDD "the field guide is the game"). Redrawn for players who do not read (KJ, 30 Nov):
// creature tabs along the top; a creature's page is its photograph and name on the left and, on the right, three big ticks (sample, photograph,
// favourite food), the foods tried as pictures, and one gold "Next" line. Everything else is behind "More records". The creatures still to come
// share one locked tab (their opening rank and the rumour files); the album has its own once there is a Sanctuary. Readable anywhere.
import { lively } from './redraw'
import { hush, unprompted } from '../calm'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import { Color4 } from '@dcl/sdk/math'
import itemsJson from '../../../shared/data/items.json'
import ranksJson from '../../../shared/data/ranks.json'
import { scholarPoints } from '../../../shared/ranks'
import { rarityOf } from '../../../shared/rarity'
import { encounterFor, encounters, stampKey } from '../../../shared/companion'
import { Condition, habitatOf } from '../../../shared/habitat'
import { features } from '../../../shared/features'
import { catalogue, dossierDone, dossierSize, filedFor, rumoured, rumoursOpen } from '../../../shared/rumours'
import { Classification, CreatureDef, ItemDef, RankConfig, Rarity } from '../../../shared/types'
import { pageFill, tierFill } from '../../../shared/research'
import { nextStep } from '../../../shared/journal'
import { FACTS_SHARE, fitGuide, PHOTO_SHARE } from '../../../shared/guideFit'
import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import { foodGrows, foodShows } from '../../../shared/forage'
import { hasSanctuary } from '../../../shared/sanctuary'
import { deanNotes, ledgerFor, tagsLearned } from '../../../shared/taste'
import { albumCreatures, albumLooks, albumSrc, albumStars } from '../../../shared/album'
import { groupPhotosOf, photoSrc, printsOf } from '../../../shared/photos'
import { cardHeight, PhotoCard, TogetherCard } from './photocard'
import { printSeen, unseenPrint } from './printflight'
import { Polaroid, polaroidHeight } from './polaroid'
import { client, isUnlocked } from '../state'
import { hexToColor, SILHOUETTE, tierWord } from '../greybox'
import { CREAM, FADED, GOLD, Icon, IconName, INK, ItemIcon, itemGlyph, layout, tagGlyph, MAROON, openPanel, Panel, PANEL, PANEL_DIM, panelShowing, press, pulse, raised, sized, tapped, Text, ON_GOLD } from './kit'

const RED = Color4.create(0.95, 0.4, 0.36, 1)
const creatures = catalogue
const MORE = 'more' // guide.page for the creatures still to come: the locked ones and the rumour files
const ALBUM = 'album' // guide.page for the polaroids of your residents
const items = itemsJson as unknown as ItemDef[]
const ranks = (ranksJson as unknown as RankConfig).ranks
const TIERS: Rarity[] = ['normal', 'gilded', 'iridescent']

const CLASSIFICATION: Record<Classification, string> = {
  reported_cryptid: 'Reported cryptid',
  folklore: 'Folklore',
  medieval_motif: 'Old art'
}

const SIZES = {
  desktop: { tab: 52, tabW: 190, tabName: 22, name: 34, line: 17, lineH: 28, sketch: 200, head: 19, chip: { w: 150, h: 44, size: 14 }, polaroid: 150, gap: 6,
    photo: 290, tickW: 220, tickH: 150, tickIcon: 56, tickName: 20, slotW: 118, slotH: 108, slotIcon: 54, slotWord: 17, next: 26, nextH: 66, moreW: 230, moreH: 52, more: 19 },
  // Phones: the page fits a landscape screen without scrolling.
  mobile: { tab: 26, tabW: 112, tabName: 14, name: 18, line: 12, lineH: 18, sketch: 96, head: 14, chip: { w: 124, h: 34, size: 12 }, polaroid: 72, gap: 4,
    photo: 108, tickW: 104, tickH: 56, tickIcon: 24, tickName: 11, slotW: 54, slotH: 46, slotIcon: 24, slotWord: 10, next: 15, nextH: 28, moreW: 120, moreH: 24, more: 11 }
}
// The width of a creature's page on this screen: the panel's share of the area the explorer leaves the UI, less the leather cover's
// edges, the page's padding and room for a scrollbar.
const SCROLLBAR = 16
function pageWidth(): number {
  const c = UiCanvasInformation.getOrNull(engine.RootEntity)
  if (!c) return Infinity
  const L = layout()
  const inner = c.width - (c.interactableArea?.left ?? 0) - (c.interactableArea?.right ?? 0)
  return (inner * parseFloat(L.panel.width)) / 100 - 2 * (L.pad + 4) - 2 * L.col.pad - SCROLLBAR
}
// Phones have their own sizes, made to fit; desktop windows come in every width.
const sizes = () => {
  const s = isMobile() ? sized(SIZES) : fitGuide(sized(SIZES), pageWidth())
  return { ...s, tabW: Math.min(s.tabW, Math.floor(pageWidth() / (creatures.length + 1)) - 8) } // every creature's tab and the album in one row (23 Dec: a third creature pushed the album off narrow windows)
}

const guide = { page: creatures[0]?.id ?? '', records: false, album: albumCreatures[0]?.id ?? '', print: '', together: false } // together: the photographs of you with it are showing; records: the creature's further records are showing; album: whose polaroids; print: the pose shown large ('' = the newest)

// The first-time bait lesson (KJ, 25 Nov: "check your field guide" is not enough). A creature that reacted to an offer during the guided
// onboarding leaves a lesson owed; once the first friendship is over (KJ, 27 Nov: it opened in the middle of offering) the Field Guide button
// pulses and the menu opens to it, on that creature's page with the bait notes and ledger moved to the top, framed and explained. Closing the
// guide ends the lesson.
let lessonOpen = false
let lessonDone = false
let lessonOwed = false
const reactedCreature = () => Object.entries(client.record?.research ?? {}).find(([, p]) => Object.keys(p.bait ?? {}).length > 0)?.[0]
export function baitLessonDue(): boolean {
  if (!unprompted() && reactedCreature() !== undefined) lessonOwed = true
  return lessonOwed && !lessonDone && !lessonOpen && !hush()
}
export function openGuide(creature?: string) {
  const fresh = unseenPrint() // a photograph just taken: open where it went
  const lesson = baitLessonDue() ? reactedCreature() : undefined
  if (lesson) {
    lessonOpen = true
    creature = lesson
  }
  if (!creature && fresh) {
    creature = fresh.album ? ALBUM : fresh.creature
    if (fresh.album) guide.album = fresh.creature
  }
  if (creature) {
    guide.page = creature
    guide.records = false
    guide.print = ''
    guide.together = !!fresh?.faces && fresh.creature === creature
  }
  printSeen()
  openPanel('guide', null)
}

// What a locked creature needs: the rank that catalogues it (the ladder, 16 Nov), e.g. "Catalogued at Apprentice:
// 6 more scholar points."
function unlockHint(def: CreatureDef): string {
  const rank = ranks.find((r) => r.title === def.opensAt)
  if (!rank) return 'Explore more to learn about it.'
  const left = Math.max(0, rank.from - scholarPoints(client.record))
  return `Opens at ${rank.title}: ${left} more scholar point${left === 1 ? '' : 's'}.`
}

function TopTab(id: string, label: string, icon?: IconName) {
  const S = sizes()
  const picked = guide.page === id
  return (
    <UiEntity
      key={`tab${id}`}
      uiTransform={{ width: S.tabW, height: S.tab, margin: { right: 8 }, borderRadius: 6, ...raised(picked ? GOLD : FADED, 2, `tab${id}`), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(`tab${id}`, picked ? PANEL : PANEL_DIM) }}
      onMouseDown={press(`tab${id}`, () => pick(id))}
    >
      {icon && <Icon name={icon} size={S.tabName + 4} color={picked ? GOLD : FADED} />}
      {/* Room to spare: serif capitals and "m" are wide, and a snug box broke "Mothman" in two (KJ, 1 Dec). */}
      <UiEntity uiTransform={{ width: Math.min(S.tabW - (icon ? S.tabName + 8 : 0) - 8, Math.round(label.length * S.tabName * 0.8) + 16), margin: { left: icon ? 4 : 0 } }}>
        <Text value={label} size={S.tabName} color={picked ? INK : FADED} height={S.tabName + 6} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}

// The creatures with a page, then one locked tab for all still to come, then the album once there is somewhere to take it.
function Tabs() {
  const open = creatures.filter((c) => isUnlocked(c.id))
  const toCome = creatures.length - open.length + (features.on.rumours ? rumoured.filter((c) => filedFor(client.record, c.id) === 0).length : 0)
  const album = hasSanctuary(client.record) || Object.keys(client.record?.album ?? {}).length > 0 || guide.page === ALBUM
  return [
    ...open.map((c) => TopTab(c.id, c.name)),
    ...(toCome > 0 || features.on.rumours ? [TopTab(MORE, toCome > 0 ? `${toCome} more` : 'Rumours', 'lock')] : []),
    ...(album ? [TopTab(ALBUM, 'Album', 'camera')] : [])
  ]
}

// The polaroids, one creature at a time: every look it can wear, blank until photographed in your Sanctuary (shared/album.ts).
function Album() {
  const S = sizes()
  const shown = albumCreatures.filter((c) => isUnlocked(c.id) || albumLooks.some((l) => albumStars(client.record, c.id, l.id) > 0))
  const def = shown.find((c) => c.id === guide.album) ?? shown[0]
  if (!def) return <Text value="No creatures yet." size={S.line} color={FADED} height={S.lineH} grow />
  const got = (id: string) => albumLooks.filter((l) => albumStars(client.record, id, l.id) > 0).length
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', flexShrink: 0, margin: { bottom: 4 } }}>
        {shown.map((c) => (
          <UiEntity key={`al${c.id}`} uiTransform={{ width: S.polaroid * 2, height: S.lineH + 12, margin: { left: 4, right: 4 }, borderRadius: 6, alignItems: 'center', justifyContent: 'center', ...raised(c.id === def.id ? GOLD : FADED, 2, `al${c.id}`) }} uiBackground={{ color: tapped(`al${c.id}`, c.id === def.id ? PANEL : PANEL_DIM) }} onMouseDown={press(`al${c.id}`, () => (guide.album = c.id))}>
            <Text value={`${c.name} ${got(c.id)}/${albumLooks.length}`} size={S.line} color={INK} height={S.lineH} align="middle-center" />
          </UiEntity>
        ))}
      </UiEntity>
      {Object.keys(client.record?.album ?? {}).length === 0 && <Text value="Tap a friend in your Sanctuary to photograph it." size={S.line} color={MAROON} height={S.lineH} align="middle-center" />}
      {/* Five to a row; every other print hangs a little lower, like pinned photographs. */}
      <UiEntity uiTransform={{ width: (S.polaroid + S.gap * 2) * 5, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', flexShrink: 0 }}>
        {albumLooks.map((l, i) => {
          const stars = albumStars(client.record, def.id, l.id)
          return (
            <UiEntity key={`print${def.id}${l.id}`} uiTransform={{ width: S.polaroid, height: polaroidHeight(S.polaroid) + S.gap * 2, margin: { left: S.gap, right: S.gap }, padding: { top: i % 2 ? S.gap * 2 : 0 }, flexShrink: 0 }}>
              {Polaroid(`p${l.id}`, S.polaroid, albumSrc(def.id, l.id), l.name, stars)}
            </UiEntity>
          )
        })}
      </UiEntity>
    </UiEntity>
  )
}

// One unconfirmed report: where it comes from and what it looks like; its name and classification once one of its
// samples is filed, and how full its dossier is.
function RumourEntry(def: CreatureDef) {
  const S = sizes()
  const filed = filedFor(client.record, def.id)
  const evidence = dossierDone(client.record, def.id) ? 'File complete' : `Evidence ${filed} of ${dossierSize()}`
  return (
    <UiEntity key={def.id} uiTransform={{ width: '100%', margin: { bottom: 6 }, padding: { bottom: 4 }, borderWidth: { bottom: 1 }, borderColor: FADED, flexDirection: 'column', flexShrink: 0 }}>
      {/* A creature still to come: a black shape until its dossier has a sample (the collection feels big from day one). */}
      <UiEntity uiTransform={{ width: '100%', height: S.head + 10, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: S.head, height: S.head, borderRadius: 4, margin: { right: 8 }, flexShrink: 0 }} uiBackground={{ color: filed > 0 ? hexToColor(def.model.greybox.color) : SILHOUETTE }} />
        <Text value={filed > 0 ? def.name : 'Unconfirmed report'} size={S.head} color={filed > 0 ? INK : FADED} height={S.head + 10} />
      </UiEntity>
      <Text value={evidence} size={S.line - 2} color={filed > 0 ? MAROON : FADED} height={S.lineH} />
      <Text value={`${def.rumour?.region ?? ''}${filed > 0 ? `. ${CLASSIFICATION[def.classification]}` : ''}`} size={S.line - 1} color={FADED} height={S.lineH * 2} />
      <Text value={def.rumour?.hint ?? ''} size={S.line - 1} color={INK} height={S.lineH * 2} grow />
    </UiEntity>
  )
}

const rumourIntro = () =>
  !rumoursOpen(client.record)
    ? 'Other creatures are reported. Finish your first studies to find their samples.'
    : 'Hand in their samples at the library. A full file earns Guineas.'

// A slot of the page, picture first (KJ, 24 Nov): a glyph (the item's own, tinted, when filled; a faint outline when empty) and a short word.
const chipSeen = new Map<string, boolean>()
const chipStamp = new Map<string, number>()
const STAMP_MS = 1300
// The ink-in beat: a slot that fills while the guide is open flashes gold and pops, then settles (KJ, 24 Nov: make it feel magical). 1 down to 0.
function inkBeat(key: string, filled: boolean): number {
  if (chipSeen.get(key) === false && filled) chipStamp.set(key, Date.now())
  chipSeen.set(key, filled)
  const k = Math.max(0, 1 - (Date.now() - (chipStamp.get(key) ?? 0)) / STAMP_MS)
  if (k > 0) lively()
  return k
}
const flush = (base: Color4, k: number) => (k > 0 ? Color4.create(base.r + (GOLD.r * 0.6 - base.r) * k, base.g + (GOLD.g * 0.6 - base.g) * k, base.b + (GOLD.b * 0.6 - base.b) * k, 1) : base)
function Chip(key: string, label: string, filled: boolean, glyph?: IconName, itemId?: string) {
  const C = sizes().chip
  const px = C.h - 12
  const k = inkBeat(key, filled)
  const bg = flush(filled ? PANEL : PANEL_DIM, k)
  const pop = Math.round(C.w * 0.08 * k)
  return (
    <UiEntity
      key={key}
      uiTransform={{ width: C.w + pop, height: C.h + Math.round(pop / 2), margin: 4, padding: { left: 6, right: 4 }, borderRadius: 4, borderWidth: filled ? 2 + (k > 0 ? 1 : 0) : 1, borderColor: filled ? GOLD : FADED, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}
      uiBackground={{ color: bg }}
    >
      {itemId && filled ? <ItemIcon id={itemId} size={px} /> : glyph ? <Icon name={glyph} size={px} color={filled ? GOLD : FADED} /> : null}
      <UiEntity uiTransform={{ width: C.w - px - 20, height: C.h, margin: { left: 4 }, flexShrink: 0 }}>
        <Text value={label} size={C.size} color={filled ? INK : FADED} height={C.h} align="middle-left" />
      </UiEntity>
    </UiEntity>
  )
}

// Every creature still to come: the next one to open (a black shape and what it takes), then the rumour files.
function MorePage() {
  const S = sizes()
  const next = creatures.find((c) => !isUnlocked(c.id))
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
      {next && LockedPage(next)}
      {features.on.rumours && <UiEntity uiTransform={{ width: '100%', margin: { top: S.gap * 2 }, flexShrink: 0 }}>{RumourAll()}</UiEntity>}
    </UiEntity>
  )
}
function LockedPage(def: CreatureDef) {
  const S = sizes()
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: S.photo, height: S.photo, borderRadius: 8, margin: { right: 16 }, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: SILHOUETTE }}>
        <Icon name="lock" size={Math.round(S.photo * 0.4)} color={CREAM} />
      </UiEntity>
      <UiEntity uiTransform={{ flexGrow: 1, flexShrink: 1, flexDirection: 'column' }}>
        <Text value="Unknown creature" size={S.name} color={INK} height={S.name + 12} grow />
        <Text value={unlockHint(def)} size={S.line + 2} color={INK} height={S.lineH * 3} grow />
      </UiEntity>
    </UiEntity>
  )
}

// A broken edge for a slot still empty (the engine has no dashed borders).
function Dashes(w: number, h: number) {
  const len = Math.max(4, Math.round(h * 0.12))
  const edge = (key: string, across: boolean, far: boolean) => (
    <UiEntity key={key} uiTransform={{ positionType: 'absolute', position: across ? (far ? { bottom: 0, left: 0 } : { top: 0, left: 0 }) : far ? { right: 0, top: 0 } : { left: 0, top: 0 }, width: across ? w : 3, height: across ? 3 : h, flexDirection: across ? 'row' : 'column', justifyContent: 'space-between' }}>
      {Array.from({ length: Math.max(3, Math.round((across ? w : h) / (len * 2))) }, (_, i) => (
        <UiEntity key={`${key}${i}`} uiTransform={{ width: across ? len : 3, height: across ? 3 : len, flexShrink: 0 }} uiBackground={{ color: FADED }} />
      ))}
    </UiEntity>
  )
  return [edge('top', true, false), edge('bottom', true, true), edge('left', false, false), edge('right', false, true)]
}

// One of the three big ticks: a solid gold card with a check once done, a broken edge and a question mark while missing.
function Tick(creature: string, label: string, icon: IconName, done: boolean) {
  const S = sizes()
  const k = inkBeat(`tick${creature}${label}`, done)
  return (
    <UiEntity key={`tick${label}`} uiTransform={{ width: S.tickW, height: S.tickH, margin: { right: S.gap * 2 }, borderRadius: 8, ...(done ? { borderWidth: 4, borderColor: GOLD } : {}), flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: flush(done ? PANEL : PANEL_DIM, k) }}>
      {!done && Dashes(S.tickW, S.tickH)}
      {done ? <Icon name={icon} size={S.tickIcon} color={GOLD} /> : <Text value="?" size={Math.round(S.tickIcon * 0.8)} color={FADED} height={S.tickIcon} align="middle-center" />}
      <Text value={label} size={S.tickName} color={done ? INK : FADED} height={S.tickName + 8} align="middle-center" />
      {done && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 2, right: 2 }, width: S.tickName + 8, height: S.tickName + 8, borderRadius: (S.tickName + 8) / 2, alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: GOLD }}>
          <Icon name="check" size={S.tickName + 2} color={ON_GOLD} />
        </UiEntity>
      )}
    </UiEntity>
  )
}

// The foods tried on it, as pictures with how it took them, then an empty slot until its favourite is found.
const FOODS_SHOWN = 4
function Foods(def: CreatureDef) {
  const S = sizes()
  const tried = ledgerFor(client.record, def.id).filter((l) => l.word !== 'not tried').sort((a, b) => Number(a.word === 'its favourite') - Number(b.word === 'its favourite')).slice(-FOODS_SHOWN)
  const found = !!client.record?.research?.[def.id]?.favourite
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0, margin: { top: S.gap * 2 }, ...(lessonOpen ? { padding: 4, borderWidth: 3, borderRadius: 8, borderColor: pulse(GOLD, MAROON) } : {}) }}>
      <UiEntity uiTransform={{ width: '100%', height: S.lineH + 4, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: lessonOpen || found ? '100%' : '36%', flexShrink: 0 }}>
          <Text value={lessonOpen ? 'How it liked each food' : 'Food you tried'} size={S.line + 1} color={MAROON} height={S.lineH + 4} />
        </UiEntity>
        {!lessonOpen && !found && FoodWhere(def.id)}
      </UiEntity>
      <UiEntity uiTransform={{ width: '100%', height: S.slotH, flexDirection: 'row', flexShrink: 0 }}>
        {tried.map((l) => {
          const liked = l.word === 'its favourite' || l.word === 'warmer'
          return (
            <UiEntity key={`food${l.id}`} uiTransform={{ width: S.slotW, height: S.slotH, margin: { right: S.gap * 2 }, borderRadius: 8, borderWidth: 2, borderColor: liked ? GOLD : RED, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: PANEL_DIM }}>
              <ItemIcon id={l.id} size={S.slotIcon} />
              <Text value={liked ? 'Liked' : 'Hated'} size={S.slotWord} color={liked ? INK : RED} height={S.slotWord + 6} align="middle-center" />
            </UiEntity>
          )
        })}
        {!found && (
          <UiEntity key="foodTry" uiTransform={{ width: S.slotW, height: S.slotH, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {Dashes(S.slotW, S.slotH)}
            <Text value="?" size={Math.round(S.slotIcon * 0.7)} color={FADED} height={S.slotIcon} align="middle-center" />
            <Text value="Try" size={S.slotWord} color={FADED} height={S.slotWord + 6} align="middle-center" />
          </UiEntity>
        )}
      </UiEntity>
    </UiEntity>
  )
}

// Where its food is to be had, on the food heading's line: what unlocks it, then when it grows.
function FoodWhere(creature: string) {
  const S = sizes()
  const when = foodGrows(creature)
  if (when === null) return null
  const shows = foodShows(client.record, creature)
  const icons: IconName[] = !shows ? ['lock'] : when === '' ? ['leaf'] : [...(when.includes('night') ? ['moon' as const] : []), ...(when.includes('fog') ? ['fog' as const] : [])]
  const words = !shows ? 'Hand in a sample to see its food' : when === '' ? 'Its food grows on the grounds' : `Its food grows ${when}`
  return (
    <UiEntity key="foodWhere" uiTransform={{ width: '64%', height: S.lineH + 4, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', flexShrink: 0 }}>
      {icons.map((i) => (
        <UiEntity key={`fw${i}`} uiTransform={{ width: S.lineH, height: S.lineH, margin: { right: S.gap }, flexShrink: 0 }}>
          <Icon name={i} size={S.lineH} color={shows ? GOLD : FADED} />
        </UiEntity>
      ))}
      <UiEntity uiTransform={{ width: Math.round(words.length * S.line * 0.5) + 8, flexShrink: 1 }}>
        <Text value={words} size={S.line} color={shows ? INK : FADED} height={S.lineH + 4} align="middle-right" />
      </UiEntity>
    </UiEntity>
  )
}

function CreaturePage(def: CreatureDef) {
  const S = sizes()
  const p = client.record?.creatures[def.id]
  const f = pageFill(client.record, def.id)
  const prints = printsOf(client.record, def.id)
  const main = prints.find((x) => x.pose === guide.print) ?? prints[prints.length - 1]
  const facts = `Seen ${p?.sightings ?? 0}${p?.bestWeightKg ? ` · Heaviest ${p.bestWeightKg} kg` : ''}`
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: `${PHOTO_SHARE * 100}%`, flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
        {main ? (
          PhotoCard(`page${def.id}`, S.photo, photoSrc(def.id, main.pose, main.side), main.stars)
        ) : (
          <UiEntity uiTransform={{ width: S.photo, height: cardHeight(S.photo), borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: SILHOUETTE }}>
            <Icon name="camera" size={Math.round(S.photo * 0.4)} color={CREAM} />
          </UiEntity>
        )}
        <Text value={def.name} size={S.name} color={INK} height={S.name + 8} align="middle-center" />
        <Text value={facts} size={S.line} color={FADED} height={S.lineH} align="middle-center" />
      </UiEntity>
      <UiEntity uiTransform={{ width: `${FACTS_SHARE * 100}%`, flexDirection: 'column', flexShrink: 0 }}>
        <UiEntity uiTransform={{ width: '100%', height: S.tickH, flexDirection: 'row', flexShrink: 0 }}>
          {Tick(def.id, 'Sample', 'sample', f.samples > 0)}
          {Tick(def.id, 'Photo', 'camera', f.sketches > 0)}
          {Tick(def.id, 'Favourite food', 'star', !!client.record?.research?.[def.id]?.favourite)}
        </UiEntity>
        {Foods(def)}
        <UiEntity uiTransform={{ width: '100%', height: S.nextH, margin: { top: S.gap * 2 }, padding: { left: 10, right: 10 }, borderRadius: 8, flexShrink: 0 }} uiBackground={{ color: GOLD }}>
          <Text value={nextStep(client.record, def.id)} size={S.next} color={ON_GOLD} height={S.nextH} align="middle-center" />
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'flex-end', margin: { top: S.gap * 2 }, flexShrink: 0 }}>
          {groupPhotosOf(client.record, def.id).length > 0 && PageButton('together', 'Together', () => (guide.together = true), 'camera')}
          {PageButton('moreRecords', 'More records', () => (guide.records = true))}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

function PageButton(key: string, label: string, act: () => void, icon?: IconName) {
  const S = sizes()
  return (
    <UiEntity key={key} uiTransform={{ width: S.moreW, height: S.moreH, margin: { left: S.gap * 2 }, borderRadius: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', ...raised(FADED, 2, key), flexShrink: 0 }} uiBackground={{ color: tapped(key, PANEL_DIM) }} onMouseDown={press(key, act)}>
      {icon && <Icon name={icon} size={S.more + 6} color={GOLD} />}
      <UiEntity uiTransform={{ width: Math.round(label.length * S.more * 0.6) + 8, margin: { left: icon ? 6 : 0 } }}>
        <Text value={label} size={S.more} color={INK} height={S.moreH} align="middle-center" />
      </UiEntity>
    </UiEntity>
  )
}

// Photographs of you together (the pose at the end of a dance), the newest first, with who was there.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function company(names: string[]): string {
  if (names.length === 0) return 'Just you two'
  const first = names[0] || 'a scholar'
  return names.length === 1 ? `With ${first}` : `With ${first} +${names.length - 1}`
}
function Together(def: CreatureDef) {
  const S = sizes()
  const photos = [...groupPhotosOf(client.record, def.id)].reverse()
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', flexShrink: 0 }}>
        {PageButton('togetherBack', 'Back', () => (guide.together = false))}
      </UiEntity>
      <Text value={`You and the ${def.name}`} size={S.head} color={MAROON} height={S.head + 12} align="middle-center" />
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', flexShrink: 0 }}>
        {photos.map((p) => {
          const when = new Date(p.at)
          return (
            <UiEntity key={`tg${p.at}`} uiTransform={{ width: S.photo, margin: { left: S.gap * 2, right: S.gap * 2 }, flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
              {TogetherCard(`tg${p.at}`, S.photo, def.id, [client.record?.address ?? '', ...p.with.map((w) => w.address)])}
              <Text value={`${encounters.find((e) => e.id === p.encounterId)?.name ?? 'Together'}, ${when.getDate()} ${MONTHS[when.getMonth()]}`} size={S.line - 1} color={INK} height={S.lineH} align="middle-center" />
              <Text value={company(p.with.map((w) => w.name))} size={S.line - 1} color={FADED} height={S.lineH} align="middle-center" />
            </UiEntity>
          )
        })}
      </UiEntity>
    </UiEntity>
  )
}

// Your photographs of it, one per pose caught: the chosen one large (the newest to start), the rest beside it to tap.
function Prints(creature: string) {
  const S = sizes()
  const prints = printsOf(client.record, creature)
  const big = Math.round(S.sketch * 0.8)
  const small = Math.round(S.sketch * 0.25)
  const main = prints.find((p) => p.pose === guide.print) ?? prints[prints.length - 1]
  return (
    <UiEntity uiTransform={{ width: '100%', height: cardHeight(big), flexDirection: 'row', margin: { top: 8, bottom: 8 }, flexShrink: 0 }}>
      {main ? (
        PhotoCard(`main${creature}`, big, photoSrc(creature, main.pose, main.side), main.stars)
      ) : (
        <UiEntity uiTransform={{ width: big, height: cardHeight(big), borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: SILHOUETTE }}>
          <Icon name="camera" size={Math.round(big * 0.4)} color={CREAM} />
        </UiEntity>
      )}
      {prints.length > 1 && (
        <UiEntity uiTransform={{ width: (small + 10) * 2, margin: { left: 8 }, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', flexShrink: 0 }}>
          {prints.map((p) => (
            <UiEntity key={`th${creature}${p.pose}`} uiTransform={{ width: small + 6, height: cardHeight(small) + 6, padding: 1, margin: { right: 4, bottom: 4 }, borderWidth: 2, borderRadius: 4, borderColor: p === main ? GOLD : FADED, flexShrink: 0 }} onMouseDown={press(`th${p.pose}`, () => (guide.print = p.pose))}>
              {PhotoCard(`s${creature}${p.pose}`, small, photoSrc(creature, p.pose, p.side), p.stars)}
            </UiEntity>
          ))}
        </UiEntity>
      )}
    </UiEntity>
  )
}

// Stamps from time spent with befriended ones (shared/companion.ts): "Keepsakes: Ballroom ×1, Farewell ×2".
function keepsakes(id: string): { icon: IconName; name: string; count: number }[] {
  const stamps = client.record?.stamps ?? {}
  // Its own party trick, plus any other an older record already holds.
  const tricks = encounters.filter((e) => e.id === encounterFor(id)?.id || (stamps[stampKey(e.id, id)] ?? 0) > 0)
  const kinds = [...tricks.map((e) => ({ key: stampKey(e.id, id), name: e.name, icon: (/lantern|vigil/i.test(e.id) ? 'lantern' : /ballroom|dance|waltz/i.test(e.id) ? 'note' : 'star') as IconName })), { key: stampKey('farewell', id), name: 'Farewell', icon: 'wave' as IconName }]
  return kinds.filter((k) => (stamps[k.key] ?? 0) > 0).map((k) => ({ icon: k.icon, name: k.name, count: stamps[k.key] }))
}
const CONDITION_ICON: Record<Condition, IconName> = { day: 'sun', night: 'moon', fog: 'fog', rain: 'drop' }
const CONDITION_WORD: Record<Condition, string> = { day: 'By day', night: 'At night', fog: 'In fog', rain: 'In rain' }
// Filled and empty dots for a count out of a total: easier to read at a glance than "3/3".
function Pips(n: number, total: number) {
  const S = sizes()
  const d = Math.round(S.lineH * 0.45)
  return (
    <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', margin: { right: 18 }, flexShrink: 0 }}>
      {Array.from({ length: Math.min(total, 10) }, (_, i) => (
        <UiEntity key={`pip${i}`} uiTransform={{ width: d, height: d, margin: { right: 3 }, borderRadius: d / 2, borderWidth: 2, borderColor: i < n ? GOLD : FADED, flexShrink: 0 }} uiBackground={{ color: i < n ? GOLD : PANEL_DIM }} />
      ))}
    </UiEntity>
  )
}
// A picture and its short word: one fact of a page (the word stays: a picture alone did not read, KJ 25 Nov).
function Fact(icon: IconName, value: string, color: Color4) {
  const S = sizes()
  return (
    <UiEntity key={`f${icon}${value}`} uiTransform={{ flexDirection: 'row', alignItems: 'center', margin: { right: 18 }, flexShrink: 0 }}>
      <Icon name={icon} size={S.lineH + 6} color={color} />
      {value !== '' && (
        <UiEntity uiTransform={{ width: Math.ceil(value.length * S.line * 0.62) + 8, margin: { left: 6 }, flexShrink: 0 }}>
          <Text value={value} size={S.line} color={INK} height={S.lineH} />
        </UiEntity>
      )}
    </UiEntity>
  )
}

// "More records": everything else the page knows.
function Records(def: CreatureDef) {
  const S = sizes()
  const p = client.record?.creatures[def.id]
  const seen = p?.raritiesSeen ?? []
  const filed = client.record?.identifiedSamples ?? []
  const samples = items.filter((i) => i.kind === 'sample' && i.creature === def.id)
  const heading = (value: string) => <Text value={value} size={S.head} color={MAROON} height={S.head + 12} grow />
  const row = (children: ReactEcs.JSX.Element[]) => <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', flexShrink: 0, margin: { bottom: 4 } }}>{children}</UiEntity>
  const tiers = (['gilded', 'iridescent'] as const).filter((t) => samples.some((i) => rarityOf(i) === t && filed.includes(i.id)) || seen.includes(t))
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: S.moreW, height: S.moreH, borderRadius: 6, alignItems: 'center', justifyContent: 'center', ...raised(GOLD, 2, 'recordsBack'), flexShrink: 0 }} uiBackground={{ color: tapped('recordsBack', PANEL_DIM) }} onMouseDown={press('recordsBack', () => (guide.records = false))}>
        <Text value="Back" size={S.more} color={INK} height={S.moreH} align="middle-center" />
      </UiEntity>
      <Text value={`${def.name}. ${def.latinName ? `${def.latinName}. ` : ''}${CLASSIFICATION[def.classification]}.`} size={S.line} color={FADED} height={S.lineH} grow />
      {Prints(def.id)}
      {/* When it appears (the bestiary, KJ 25 Nov): only the conditions it favours, a question mark until one has been sighted under it. Then the weather mark. */}
      {heading('When it comes out')}
      {row([
        ...habitatOf(def).filter((c) => (def.habitat?.[c] ?? 1) > 1).map((c) => ((p?.seenWhen ?? []).includes(c) ? Fact(CONDITION_ICON[c], CONDITION_WORD[c], GOLD) : Fact('unknown', 'Appears when?', FADED))),
        (p?.marksSeen ?? []).includes('soaked') ? Fact('drop', 'Soaked in rain', INK) : Fact('unknown', 'Weather mark?', FADED)
      ])}
      {keepsakes(def.id).length > 0 && heading('Keepsakes')}
      {row(keepsakes(def.id).map((k) => Fact(k.icon, `${k.name} ×${k.count}`, MAROON)))}
      {heading('Creatures recorded')}
      {row(TIERS.map((t) => Chip(`${def.id}${t}`, seen.includes(t) ? tierWord(t).trim() || 'Normal' : 'Not seen', seen.includes(t), seen.includes(t) ? (t === 'gilded' ? 'gem' : t === 'iridescent' ? 'prism' : 'leaf') : 'lock')))}
      {tiers.map((t) => {
        const tf = tierFill(client.record, def.id, t)
        return row([
          Fact(t === 'gilded' ? 'gem' : 'prism', `${t === 'gilded' ? 'Golden' : 'Iridescent'} page`, t === 'gilded' ? GOLD : MAROON),
          Pips(tf.filled, tf.total),
          Fact('sample', 'Samples handed in', MAROON),
          Pips(Math.min(tf.visits, tf.visitsNeed), tf.visitsNeed)
        ])
      })}
      {heading('Samples')}
      {row(samples.map((s) => Chip(s.id, filed.includes(s.id) ? s.name : rarityOf(s) === 'normal' ? 'Sample' : `${tierWord(rarityOf(s)).trim()}, not handed in`, filed.includes(s.id), itemGlyph(s.id), s.id)))}
      {/* Tastes worked out so far: the taste icon with a heart (likes) or a cross (dislikes). */}
      {tagsLearned(client.record, def.id).length > 0 && heading('Tastes')}
      {row(tagsLearned(client.record, def.id).map((t) => (
        <UiEntity key={`t${t.tag}`} uiTransform={{ height: S.lineH + 16, margin: { right: 14, bottom: 4 }, padding: { left: 6, right: 8 }, borderRadius: 6, borderWidth: 1, borderColor: t.kind === 'likes' ? GOLD : RED, flexDirection: 'row', alignItems: 'center', flexShrink: 0 }} uiBackground={{ color: PANEL_DIM }}>
          <Icon name={tagGlyph(t.tag)} size={S.lineH + 6} color={CREAM} />
          <UiEntity uiTransform={{ margin: { left: 6 }, flexShrink: 0 }}>
            <Icon name={t.kind === 'likes' ? 'heart' : 'cross'} size={S.lineH} color={t.kind === 'likes' ? GOLD : RED} />
          </UiEntity>
        </UiEntity>
      )))}
      {deanNotes(client.record, def.id).length > 0 && heading("The Dean's hints (not yet proven)")}
      {deanNotes(client.record, def.id).map((c, i) => (
        <UiEntity key={`c${i}`} uiTransform={{ width: '100%', flexShrink: 0 }}>
          <Text value={c.replace("The Dean's note: ", '')} size={S.line - 1} color={FADED} height={S.lineH * 2} grow />
        </UiEntity>
      ))}
    </UiEntity>
  )
}

// ---------- One big section under tabs along the top (KJ, 24 Nov: tabs at the top, not two cramped pages) ----------
function pick(id: string) {
  guide.print = ''
  guide.page = id
  guide.records = false
  guide.together = false
}

function RumourAll() {
  const S = sizes()
  return (
    <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', flexShrink: 0 }}>
      <Text value={rumourIntro()} size={S.line - 1} color={MAROON} height={S.lineH * 2} grow />
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', flexShrink: 0 }}>
        {rumoured.map((c) => (
          <UiEntity key={`rw${c.id}`} uiTransform={{ width: isMobile() ? '100%' : '48%', flexShrink: 0 }}>
            {RumourEntry(c)}
          </UiEntity>
        ))}
      </UiEntity>
    </UiEntity>
  )
}

export function GuideBoard() {
  if (!panelShowing('guide')) {
    if (lessonOpen) {
      lessonOpen = false
      lessonDone = true
    }
    return null
  }
  const L = layout()
  const S = sizes()
  const def = creatures.find((c) => c.id === guide.page) ?? creatures[0]
  const footer = '' // never a footer: notices of achievements opened one and shortened the page (KJ, 18 Nov)
  const content = guide.page === ALBUM ? Album() : guide.page === MORE ? MorePage() : guide.together && groupPhotosOf(client.record, def.id).length > 0 ? Together(def) : !isUnlocked(def.id) ? LockedPage(def) : guide.records ? Records(def) : CreaturePage(def)
  const body = (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column' }}>
      <UiEntity uiTransform={{ width: '100%', height: S.tab + 6, flexDirection: 'row', flexShrink: 0, overflow: 'hidden' }}>{Tabs()}</UiEntity>
      <UiEntity uiTransform={{ width: '100%', flexGrow: 1, margin: { top: 8 }, padding: L.col.pad, borderRadius: 8, flexDirection: 'column', overflow: 'scroll' }} uiBackground={{ color: PANEL }}>
        {content}
      </UiEntity>
    </UiEntity>
  )
  return <Panel title="Field guide" footer={footer} body={body} />
}
