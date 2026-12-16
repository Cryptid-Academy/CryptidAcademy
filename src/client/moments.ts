// Moments that talk (KJ, 25 Nov: a lot of our notifications could be cute dialogue cutscenes): a few story beats that used to be a banner are a short
// conversation instead. Each waits for a calm moment (calm.ts) so it never lands on top of another scene, and drops itself if it went stale while waiting.
// Plain numbers ("+5 Guineas") and refusals stay as toasts; only beats with a person to say them live here.
import { engine } from '@dcl/sdk/ecs'
import prefect from '../../shared/data/prefect.json'
import { calm, SCENE_GAP_MS, worldQuiet } from './calm'
import { invite } from './hud'
import { client } from './state'
import { room } from '../shared/messages'
import { grandCountdownS } from './ui/grandstrip'
import { Node, startTalk } from './ui/dialogue'

type Moment = { id: string; who: string; at: { x: number; z: number } | null; fresh: () => boolean; node: () => Node }
const queue: Moment[] = []
const add = (m: Moment) => {
  if (!queue.some((q) => q.id === m.id)) queue.push(m)
}

// The Grand Hunt is a minute away: the Prefect says so, with the invite one tap away. The first time, the Prefect also says what a
// Grand Hunt is (KJ, 30 Nov: explained when one is about to happen, not during a task about something else).
const EXPLAINED_ID = 'grand_hunt'
let explained = false // this session, until the stamp comes back from the server
export function momentGrandWarning() {
  add({
    id: 'grandWarn',
    who: prefect.name,
    at: null,
    fresh: () => grandCountdownS() > 0 && !worldQuiet(), // like the old notice, only for scholars past onboarding and not mid-way through a held step
    node: () => {
      const choices = [
        { label: 'Invite a friend', glyph: 'link' as const, go: () => (invite(), null) },
        { label: 'I will be ready', go: () => null }
      ]
      if (explained || (client.record?.stamps?.[`scene:${EXPLAINED_ID}`] ?? 0) > 0) return { text: 'The Grand Hunt begins in one minute! It will take friends to find this beast. Gather round!', choices }
      explained = true
      room.send('seenScene', { id: EXPLAINED_ID })
      return {
        text: 'The Grand Hunt begins in one minute! A huge golden beast will hide on the grounds, and it takes a few scholars to find it.',
        next: () => ({ text: 'If you are alone, Pip and Wren will help. Gather round!', choices })
      }
    }
  })
}

function tick() {
  if (queue.length === 0 || !calm(SCENE_GAP_MS)) return
  const m = queue.shift()!
  if (m.fresh()) startTalk(m.who, m.node(), m.at)
}
engine.addSystem(tick)
