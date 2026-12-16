// The steps only this screen knows (shared/funnel.ts): leaving the Academy, first seeing a creature, tapping Invite.
// Each is told to the server once a visit; the server keeps the first time only.
import { engine } from '@dcl/sdk/ecs'
import { FunnelStep } from '../../shared/funnel'
import { site } from '../../shared/layout'
import { room } from '../shared/messages'
import { calm } from './calm'
import { creatureInView } from './creatures/creatures'
import { client, playerXZ } from './state'
import { loadingDone } from './ui/loading'

const SEEN_M = 30
const EVERY_S = 0.5

const sent = new Set<FunnelStep>()
let sentFor = 0 // the arrival those were for: an admin "New player" starts a new one, whose steps are told afresh
export function reportStep(step: FunnelStep) {
  const rec = client.record
  if (!rec?.funnel) return
  if (rec.firstVisit !== sentFor) {
    sentFor = rec.firstVisit
    sent.clear()
  }
  if (rec.funnel[step] !== undefined || sent.has(step)) return
  sent.add(step)
  room.send('funnelStep', { step })
}

let wait = 0
function watch(dt: number) {
  wait += dt
  if (wait < EVERY_S) return
  wait = 0
  const me = playerXZ()
  if (!me || !loadingDone() || !calm()) return // not behind the cover, and not during a cutscene
  const b = site.building
  if (b && (me.x < b[0] || me.x > b[2] || me.z < b[1] || me.z > b[3])) reportStep('outdoors')
  if (creatureInView(SEEN_M)) reportStep('creature_seen')
}

export const initFunnel = () => engine.addSystem(watch)
