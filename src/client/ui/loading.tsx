// The loading cover (KJ, 17 Nov: "a loading screen so we don't have to wait for the cut scene"). A full-screen journal
// cover, over everything, until the player's record has arrived and the Academy model has loaded (or failed: the log says
// why), then it fades away and the opening cutscene begins. It logs how long each part took ("[LOAD] ..."), so a slow
// start can be traced to the server or the model.
import { lively } from './redraw'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { client, playerXZ } from '../state'
import { FADED, GOLD, Icon, INK, LEATHER, MAROON, PAPER, sized, Text, Trim } from './kit'

const MIN_S = 4.5 // long enough to read (KJ, 17 Nov), never a one-frame flash
const MAX_S = 90 // never trapped behind it
const FADE_S = 0.9
const start = Date.now()
const marks: Record<string, number> = {}
let doneAt = 0
let reported = false

const secs = () => (Date.now() - start) / 1000
export function noteLoaded(part: string) {
  if (marks[part] === undefined) marks[part] = secs()
}

// Called every frame by the cover and by the cutscene's gate.
function check() {
  if (client.record) noteLoaded('record')
  if (playerXZ()) noteLoaded('avatar')
  if (doneAt > 0) return
  const all = marks.record !== undefined && marks.environment !== undefined && marks.avatar !== undefined
  if ((all && secs() >= MIN_S) || secs() > MAX_S) {
    doneAt = Date.now()
    if (!reported) {
      reported = true
      console.log(`[LOAD] ready after ${secs().toFixed(1)}s: ${Object.entries(marks).map(([k, v]) => `${k} ${v.toFixed(1)}s`).join(', ')}`)
    }
  }
}

// True once everything the cutscene needs is in place.
export function loadingDone(): boolean {
  check()
  return doneAt > 0
}

const SIZES = { desktop: { title: 46, sub: 22, line: 22, page: 880, pic: 380 }, mobile: { title: 28, sub: 15, line: 15, page: 560, pic: 220 } }

// A field journal page laid open on the leather cover (KJ, 15 Dec): the World's thumbnail as a taped polaroid on the left, and a
// checklist on the right that is ticked in ink as each part arrives.
const INK_BLUE = Color4.create(0.16, 0.2, 0.36, 1)
const PRINT = Color4.create(0.98, 0.96, 0.91, 1)
const TAPE = Color4.create(0.88, 0.8, 0.55, 0.85)
export function LoadingCover() {
  check()
  const fade = doneAt > 0 ? 1 - (Date.now() - doneAt) / 1000 / FADE_S : 1
  if (fade <= 0) return null
  lively(33)
  const S = sized(SIZES)
  const dots = '.'.repeat(1 + (Math.floor(Date.now() / 400) % 3))
  const a = (c: Color4, k = 1) => Color4.create(c.r, c.g, c.b, c.a * fade * k)
  const row = (label: string, key: string) => {
    const done = marks[key] !== undefined
    return (
      <UiEntity key={key} uiTransform={{ width: '100%', flexDirection: 'row', alignItems: 'center', margin: { top: 6 } }}>
        <UiEntity uiTransform={{ width: S.line + 8, height: S.line + 8, borderRadius: 3, borderWidth: 2, borderColor: a(INK, 0.7), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {done && <Icon name="check" size={S.line + 2} color={a(INK_BLUE)} />}
        </UiEntity>
        <UiEntity uiTransform={{ margin: { left: 12 }, flexGrow: 1 }}>
          <Text value={label} size={S.line} color={a(done ? INK_BLUE : INK, done ? 1 : 0.6)} height={S.line + 12} />
        </UiEntity>
      </UiEntity>
    )
  }
  const picW = S.pic
  const picH = Math.round((picW * 9) / 16)
  const edge = Math.round(picW * 0.06)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }} uiBackground={{ color: Color4.create(LEATHER.r * 0.55, LEATHER.g * 0.55, LEATHER.b * 0.55, fade) }}>
      <UiEntity uiTransform={{ width: S.page, padding: 26, borderRadius: 4, borderWidth: 3, borderColor: a(GOLD), flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: a(PAPER) }}>
        <Trim inset={7} />
        <Text value="Cryptid Academy" size={S.title} color={a(MAROON)} height={S.title + 16} align="middle-center" />
        <Text value="Field journal. Preparing the grounds" size={S.sub} color={a(FADED)} height={S.sub + 14} align="middle-center" />
        <UiEntity uiTransform={{ width: '100%', margin: { top: 12 }, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
          <UiEntity uiTransform={{ width: picW + edge * 2, padding: { top: edge, left: edge, right: edge, bottom: edge * 3 }, borderRadius: 3, flexShrink: 0 }} uiBackground={{ color: a(PRINT) }}>
            <UiEntity uiTransform={{ width: picW, height: picH }} uiBackground={{ textureMode: 'stretch', texture: { src: 'assets/scene/Images/loadingThumb.jpg' }, color: Color4.create(1, 1, 1, fade) }} />
            <UiEntity uiTransform={{ positionType: 'absolute', position: { top: -10, left: Math.round(picW * 0.38) }, width: Math.round(picW * 0.24), height: 20 }} uiBackground={{ color: a(TAPE) }} />
          </UiEntity>
          <UiEntity uiTransform={{ width: '44%', flexDirection: 'column' }}>
            <Text value={`Packing the satchel${dots}`} size={S.sub} color={a(INK)} height={S.sub + 12} />
            {row('Your journal', 'record')}
            {row('The Academy', 'environment')}
            {row('Your scholar', 'avatar')}
          </UiEntity>
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
