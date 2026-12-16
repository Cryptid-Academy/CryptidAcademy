import { QUESTION_BANK } from './lib/bank'
import { IntroSpec, QuestionSpec } from './lib/shared/series'

// Cryptid Academy's playtest check-ins. lib/ is Decentraland's Scene Feedback module, copied unchanged from
// decentraland/sdk7-test-scenes scenes/0,-1-scene-feedback at commit 0bc387a (9 Nov 2026); replace lib/ to update,
// keep this file. Answers land as CSV in scene Storage (Creator Hub: Manage, the World's menu, View Storage).
//
// Everything is asked at the lectern (src/client/feedback.ts). Answers earn a one-off thank-you in Guineas (KJ, 19 Nov; it was no reward
// before, 10 Nov, to avoid biasing answers: the reward is once, for answering at all, never per answer).

// "Ask <id>" buttons, top-left, visible only in preview and to the World's owner and deployers. Off since 12 Nov
// (KJ: remove the side tab); turn on to test a question, and filter trigger = debug out of the CSV.
// Simplified 12 Nov (KJ): one question per moment. tameSatisfying and worthIt are no longer asked; their past
// answers stay in the CSV under their ids.
export const DEBUG = false

// Local preview only: the phone layout on desktop. Ignored once deployed.
export const PREVIEW_MOBILE = false

// Game check-ins go only to players who said yes to the Intro.
export const ASK_PARTICIPANTS_ONLY = true

// Shown when the player opens the lectern's form (a greeting; yes joins the group). Avatar left out: the World owner's face.
export const INTRO: IntroSpec | null = {
  title: 'Hello from the Cryptid Academy team!',
  text: "We're testing a new game and your thoughts shape it. A few short questions: ratings are quick and comments are optional. Answer any and earn a few Guineas as thanks."
}

// Once live, never change a Question's text under its id: new wording, new id.
export const QUESTIONS = {
  // The form at the Leave feedback lectern, the only place feedback is asked (KJ, 19 Nov: the three automatic check-ins loopClear,
  // togetherBetter and wantNext were folded into the six playtest questions below). Answering pays a one-off thank-you in Guineas.
  comeBack: QUESTION_BANK.motivation.comeBack,
  funWithFriends: {
    text: 'Is it more fun to play with friends?',
    scale: ['Much less fun', 'Less fun', 'No difference', 'More fun', 'Much more fun'],
    commentPrompt: 'Why? (optional)'
  },
  loseInterest: {
    text: 'At what point do you lose interest in the game?',
    commentOnly: true,
    commentPrompt: 'A moment, a task or a wait. Or "I have not yet". '
  },
  onboardingAmount: {
    text: 'Do you want more onboarding tasks or less?',
    scale: ['Far fewer', 'Fewer', 'About right', 'More', 'Many more'],
    commentPrompt: 'Which ones? (optional)'
  },
  moneyAmount: {
    text: 'Do you feel like you have too much or too little money?',
    scale: ['Far too little', 'Too little', 'About right', 'Too much', 'Far too much'],
    commentPrompt: 'What did you want to buy? (optional)'
  },
  moreFun: {
    text: 'What would make this more fun for you?',
    commentOnly: true,
    commentPrompt: 'Anything at all.'
  },
  blocked: {
    text: 'Is anything unclear, confusing or blocking you from playing?',
    commentOnly: true,
    commentPrompt: 'What and where. Or "nothing".'
  },
  anythingElse: {
    text: 'Is there anything you would like the Academy to know?',
    commentOnly: true,
    commentPrompt: 'Anything confusing, broken, delightful or missing.'
  }
} satisfies Record<string, QuestionSpec>
