// The screen holds one thing at a time (KJ, 26 Nov: "everything can overlap and be very confusing"). This is the single place that decides
// what that is. From the top:
//   loading   the cover while the World loads
//   cutscene  the camera is telling something (the intro, the hot drink, the held pose of a dance)
//   skill     a timing moment: the camera, the bait rings, tracing, a sketch
//   page      a dialogue or an open panel
//   reward    the ink page and the title card
//   play      nobody holds it: the HUD, notices, hints and strips show here, and only here
// `focus()` says who holds it now; each overlay in hud.tsx draws only in its own turn. Anything that starts on its own (a cutscene, the
// phone, the Prefect, a weather bell, a news line, the feedback form) asks `calm()` and waits: free, and the last holder ended `gapMs` ago.
import { engine } from '@dcl/sdk/ecs'
import { guided, held, hushed } from '../../shared/goals'
import { myCompanion } from './creatures/creatures'
import { inBeat } from './onboarding'
import { client } from './state'
import { shooting } from './ui/camera'
import { cleanScreen } from './ui/companion'
import { talking } from './ui/dialogue'
import { inking } from './ui/inkin'
import { anyPanelOpen, panelShowing } from './ui/kit'
import { loadingDone } from './ui/loading'
import { offering } from './ui/offer'
import { sketching } from './ui/sketchcard'
import { titleShowing } from './ui/titlecard'
import { tracing } from './ui/trace'

export const SCENE_GAP_MS = 2500 // between two cutscenes or big moments
export const SOFT_GAP_MS = 1500 // before a notice, a sound or a nudge

export type Focus = 'loading' | 'cutscene' | 'skill' | 'page' | 'reward' | 'play'

// Lazy wrappers, not the functions themselves: these modules import each other in a ring, and reading an export while the ring is still
// loading would throw before the scene even starts.
const cutscenes: (() => boolean)[] = [() => cleanScreen()]
// Other modules with a camera moment of their own (the intro, the hot drink) add themselves here.
export const registerCutscene = (probe: () => boolean) => void cutscenes.push(probe)

export function focus(): Focus {
  if (!loadingDone()) return 'loading'
  if (cutscenes.some((p) => p())) return 'cutscene'
  if (shooting() || offering() || tracing() || sketching()) return 'skill'
  if (talking() || anyPanelOpen()) return 'page'
  if (inking() || titleShowing()) return 'reward'
  return 'play'
}
export const screenFree = () => focus() === 'play'
export const inTalk = () => talking()
// Side voices wait (shared/goals.ts hushed).
export const hush = () => hushed(client.record, myCompanion() !== null)
// Voices from the wider World (weather, calls, news, hunts, invitations) also wait through a held step (shared/goals.ts held). What is
// about the player's own friend or task asks hush() alone.
export const worldQuiet = () => hush() || held(client.record)
// A panel (not a conversation) is open: it shows the latest notice in its own footer.
export const pageFooter = () => focus() === 'page' && !talking() && !cardUp()
// The Quest complete card is a moment with no footer: a line that arrives under it waits its turn (KJ, 27 Nov: two notifications at once).
export const cardUp = () => panelShowing('questDone')

// A moment that plays out in the world with no panel to hold the screen, such as a creature just befriended: nothing unasked
// starts over it (KJ, 29 Nov: the fog bank's notice took over a befriending).
let momentUntil = 0
export const holdMoment = (ms: number) => void (momentUntil = Math.max(momentUntil, Date.now() + ms))

let busyNow = true
let lastBusyEnd = Date.now()

function watch() {
  const b = !screenFree() || inBeat() || Date.now() < momentUntil
  if (busyNow && !b) lastBusyEnd = Date.now()
  busyNow = b
}

export const busy = () => busyNow
export const calm = (gapMs = SOFT_GAP_MS) => !busyNow && Date.now() - lastBusyEnd >= gapMs
// The one gate for anything nobody asked for (KJ, 27 Nov: "multiple things going on in the background"): a camera move, a panel, someone
// starting to talk. A scholar still in the guided steps gets none of it: the goal line, the arrows and what they tap carry those. So a new
// feature asks this, not calm(), and is quiet during onboarding without having to remember to be. The only exceptions are the two authored
// openings (intro.ts: the welcome and the close pass).
export const unprompted = () => !guided(client.record)
export const mayInterrupt = (gapMs = SOFT_GAP_MS) => unprompted() && calm(gapMs)
export const initCalm = () => engine.addSystem(watch, 0, 'calm')
