// Playtest feedback (Decentraland's Scene Feedback module, src/scene-feedback/). The questions and the Intro are in
// src/scene-feedback/questions.ts. Asked only at the Leave feedback lectern (KJ, 19 Nov: the automatic check-ins were folded into
// the form). Answering at least one question pays a one-off thank-you in Guineas (economy.feedbackGuineas), sent once per
// player and checked by the server. Answers are saved by the server as CSV; nothing else here affects the game.
import { engine } from '@dcl/sdk/ecs'
import { room } from '../shared/messages'
import { feedback } from '../scene-feedback'
import { ONBOARDING_LAST } from '../../shared/goals'
import { client } from './state'
import { myCompanion } from './creatures/creatures'
import { calm } from './calm'
import { loadingDone } from './ui/loading'

export const FORM = ['funWithFriends', 'loseInterest', 'onboardingAmount', 'moneyAmount', 'moreFun', 'blocked', 'comeBack', 'anythingElse'] as const
export const thanked = () => (client.record?.stamps?.['scene:feedback_thanks'] ?? 0) > 0

export function leaveFeedback() {
  void feedback.leaveFeedback(FORM, 'lectern').then((results) => {
    if (!thanked() && results.some((r) => r === 'submitted')) room.send('feedbackThanks', { dummy: true })
  })
}

// Once per player (KJ, 19 Nov: nothing prompted the form after onboarding): when onboarding is done and the player has been idle
// for a few seconds (no panel, talk, beat or companion), the form opens by itself, skippable. A scene: stamp remembers it.
const PROMPT_ID = 'feedback_prompt'
const IDLE_S = 6
let idle = 0
let promptSent = false
function promptAfterOnboarding(dt: number) {
  const rec = client.record
  if (!rec || promptSent || !loadingDone() || !(rec.goals?.done ?? []).includes(ONBOARDING_LAST) || (rec.stamps?.[`scene:${PROMPT_ID}`] ?? 0) > 0) return
  if (!calm() || myCompanion() !== null) {
    idle = 0
    return
  }
  idle += dt
  if (idle < IDLE_S) return
  promptSent = true
  room.send('seenScene', { id: PROMPT_ID })
  leaveFeedback()
}
export const initFeedbackPrompt = () => engine.addSystem(promptAfterOnboarding)
