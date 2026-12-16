// The Academy's other scholars (KJ, 25 Nov): a few cheap AvatarShape NPCs walking the lawn all the time, for a community
// feel. Their place is a pure function of the shared server clock (shared/data/scholars.json routes), so every player sees them
// in the same spot with no messages. The same names are the Grand Hunt helpers (shared/grandHunt.ts). Not tappable.
import { AvatarShape, engine, Transform } from '@dcl/sdk/ecs'
import { Color3, Quaternion, Vector3 } from '@dcl/sdk/math'
import { scholarAt, scholars } from '../../../shared/scholars'
import { serverNow } from '../state'
import { mayInterrupt } from '../calm'
import { startTalk } from '../ui/dialogue'
import { grandBeast, grandHelpers } from '../creatures/creatures'
import { npcTag } from './npcTag'
import { offStage } from '../stage'
import { cullFar } from '../cull'
import { groundY, pushOut } from '../../../shared/ground'

const BASE = 'urn:decentraland:off-chain:base-avatars:'
const NONCE = Math.floor(Math.random() * 1e9).toString(36)

export function initScholars() {
  const live = scholars.map((d) => {
    const e = engine.addEntity()
    const p = scholarAt(d, 0)
    Transform.create(e, { position: Vector3.create(p.x, 0, p.z), rotation: Quaternion.fromEulerDegrees(0, p.yawDeg, 0) })
    AvatarShape.create(e, {
      id: `scholar-${NONCE}-${d.id}`,
      name: '', // npcTag below: the explorer's own tag adds four letters of the id
      bodyShape: `${BASE}Base${d.body === 'female' ? 'Female' : 'Male'}`,
      wearables: d.wearables.map((w) => (w.startsWith('urn:') ? w : BASE + w)), // a full urn: a Mothman set piece (shared/data/drop.json)
      emotes: [],
      skinColor: Color3.create(d.skin[0], d.skin[1], d.skin[2]),
      hairColor: Color3.create(d.hair[0], d.hair[1], d.hair[2]),
      eyeColor: Color3.create(0.3, 0.22, 0.15),
      expressionTriggerId: 'idle',
      expressionTriggerTimestamp: 0
    })
    npcTag(e, d.name)
    cullFar(e)
    return { d, e, walking: false, stamp: 0, catching: false }
  })
  // A Grand Hunt with helpers (KJ, 25 Nov): the first `helpers` scholars leave their stroll and walk to the beast once it is
  // in the open (not while it hides: that would give the den away), stand round it, then stroll back when it is over.
  const RUN_MPS = 2.4
  const ring = (i: number, b: { x: number; z: number }) => {
    const ang = 2.4 + i * 1.9 // a loose half-circle on the lawn side
    return { x: b.x + Math.cos(ang) * 5.5, z: b.z + Math.sin(ang) * 5.5 }
  }
  // One quick line when helpers first fall in beside the player: who they are and why they are there (KJ, 15 Dec). Only with no real scholars
  // to hunt with (the server sends helpers only then), once per hunt, when the screen is quiet.
  let greeted = false
  engine.addSystem(() => {
    const n = grandHelpers()
    if (n === 0) return void (greeted = false)
    if (greeted || !mayInterrupt()) return
    greeted = true
    const names = live.slice(0, n).map((s) => s.d.name)
    const who = names.join(' and ')
    startTalk(who, { text: names.length > 1 ? 'We are with you for the Grand Hunt. We will stay close until other scholars arrive.' : 'I am with you for the Grand Hunt. I will stay close until other scholars arrive.', choices: [{ label: 'Thank you', go: () => null }] }, null)
  })
  engine.addSystem((dt: number) => {
    const step = Math.min(dt, 0.1) // every frame: stepping ten times a second made the walk stutter
    const t = serverNow() / 1000
    const beast = grandBeast()
    live.forEach((s, i) => {
      const sched = scholarAt(s.d, t)
      const party = i < grandHelpers() // with the player for the whole hunt (KJ, 25 Nov: "they should follow me around"), round the beast once it is in the open
      const helping = party
      const me = Transform.getOrNull(engine.PlayerEntity)?.position
      const cur0 = Transform.get(s.e).position
      let followSpeed = RUN_MPS
      let goal: { x: number; z: number } = sched
      if (party && beast) goal = ring(i, beast)
      else if (party && me) {
        // Follow: each helper has its own place round the player (a different bearing each, so two never stand in the same spot) and walks to it when it is
        // more than a step away; faster the further behind, and a helper far away steps in beside the player (a long way round would leave them out of the hunt).
        const dp = Math.hypot(cur0.x - me.x, cur0.z - me.z)
        if (dp > 45) Transform.getMutable(s.e).position = Vector3.create(me.x + 4 + i * 1.5, 0, me.z + 3)
        const from = Transform.get(s.e).position
        const ang = 0.9 + i * 2.3
        const spot = { x: me.x + Math.cos(ang) * 3.2, z: me.z + Math.sin(ang) * 3.2 }
        const dd = Math.hypot(from.x - me.x, from.z - me.z)
        goal = Math.hypot(from.x - spot.x, from.z - spot.z) <= 1.2 ? { x: from.x, z: from.z } : spot
        followSpeed = Math.min(6.5, Math.max(RUN_MPS, (dd - 3) * 1.2))
      }
      const tr = Transform.getMutable(s.e)
      const cur = tr.position
      let x = cur.x
      let z = cur.z
      let yaw = sched.yawDeg
      let walking = sched.walking
      if (!helping && !s.catching) {
        x = sched.x
        z = sched.z
      } else {
        s.catching = true
        const d = Math.hypot(goal.x - x, goal.z - z)
        const mv = followSpeed * step
        if (d <= Math.max(mv, 0.4)) {
          if (!helping) s.catching = false // back on its stroll
          x = goal.x
          z = goal.z
          walking = false
          if (helping) {
            const look = beast ?? me
            if (look) yaw = (Math.atan2(look.x - x, look.z - z) * 180) / Math.PI // face the beast, or the player
          }
        } else {
          x += ((goal.x - x) / d) * mv
          z += ((goal.z - z) / d) * mv
          yaw = (Math.atan2(goal.x - x, goal.z - z) * 180) / Math.PI
          walking = true
        }
      }
      const beside = pushOut(x, z)
      const clear = offStage(beside.x, beside.z) // never through a scene being played
      if (clear.x !== beside.x || clear.z !== beside.z) {
        s.catching = true // walk back to the stroll afterwards, not jump
        if (Math.hypot(clear.x - cur.x, clear.z - cur.z) < 0.005) walking = false // held at the edge
      }
      tr.position = Vector3.create(clear.x, groundY(clear.x, clear.z), clear.z)
      tr.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
      if (walking !== s.walking) {
        s.walking = walking
        if (!walking && helping && beast) {
          // a helper waves on reaching the beast, not every time it stops beside the player (KJ, 15 Dec: "they keep waving at me, it feels buggy");
          // (an 'idle' trigger on starting to walk cut the walk animation off)
          const a = AvatarShape.getMutable(s.e)
          a.expressionTriggerId = 'wave'
          a.expressionTriggerTimestamp = ++s.stamp
        }
      }
    })
  })
}
