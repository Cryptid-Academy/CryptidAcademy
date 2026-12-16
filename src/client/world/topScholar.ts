// The top scholar's stand (KJ, 10 Dec: the player's story is "I need to become the best scholar"): the south-west courtyard stand
// holds the Scholars board's leader (client.leaders[0], most rank points), in their own avatar as the server last saw it (Academy clothes
// until then), with their name, title and points over the head. Tap: who it is and how to take the stand.
import { AvatarShape, Billboard, BillboardMode, ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { howToRise } from '../../../shared/ranks'
import { site } from '../../../shared/layout'
import { AvatarLook } from '../../../shared/types'
import { client, oncePerTap } from '../state'
import { startTalk } from '../ui/dialogue'
import { STAND_H, standCollider } from './stand'
import { cullFar } from '../cull'

const BASE = 'urn:decentraland:off-chain:base-avatars:'
const LOOK = ['standard_hair', 'f_sweater', 'oxford_pants', 'sport_black_shoes'].map((w) => BASE + w)
const NAME = 'Top scholar'
const leader = () => client.leaders?.[0] ?? null
const nameOf = (l: { name: string | null; address: string }) => l.name ?? `${l.address.slice(0, 6)}...`

function talk() {
  const l = leader()
  const mine = !!l && l.address.toLowerCase() === (getPlayer()?.userId ?? '').toLowerCase()
  const text = !l
    ? `This stand waits for the Academy's best scholar. Points come from:${howToRise()}`
    : mine
      ? `That is you: ${l.title}, ${l.points} points. Others are working to take your place. Points come from:${howToRise()}`
      : `${nameOf(l)}, ${/^[AEIOU]/.test(l.title) ? 'an' : 'a'} ${l.title}, with ${l.points} points. Pass them and this stand is yours. Points come from:${howToRise()}`
  const at = site.topScholar!
  startTalk(NAME, { who: NAME, text }, { x: at.x, z: at.z })
}

// The leader's own avatar, as the server last saw it; the Academy's clothes until it has (KJ, 10 Dec). No nametag: the plaque says who.
function dress(fig: Entity, look: AvatarLook | undefined) {
  const c = (v: number[] | undefined, d: [number, number, number]) => Color3.create(...((v?.length === 3 ? v : d) as [number, number, number]))
  AvatarShape.createOrReplace(fig, {
    id: 'top-scholar-figure',
    name: '',
    bodyShape: look?.body ?? `${BASE}BaseFemale`,
    wearables: look?.wearables.length ? look.wearables : LOOK,
    emotes: [],
    skinColor: c(look?.skin, [0.85, 0.7, 0.6]),
    hairColor: c(look?.hair, [0.35, 0.2, 0.1]),
    eyeColor: c(look?.eyes, [0.25, 0.3, 0.2]),
    expressionTriggerId: 'idle',
    expressionTriggerTimestamp: 0
  })
}

export function initTopScholar() {
  const at = site.topScholar
  if (!at) return
  standCollider(at)
  const fig = engine.addEntity()
  Transform.create(fig, { position: Vector3.create(at.x, STAND_H, at.z), rotation: Quaternion.fromEulerDegrees(0, at.yawDeg ?? 0, 0), scale: Vector3.Zero() })
  cullFar(fig)
  const plaque = engine.addEntity()
  Transform.create(plaque, { position: Vector3.create(at.x, STAND_H + 2.45, at.z) })
  Billboard.create(plaque, { billboardMode: BillboardMode.BM_Y }) // as the podium labels (props.ts)
  TextShape.create(plaque, { text: '', fontSize: 1.4, textColor: Color4.create(1, 0.85, 0.45, 1), outlineWidth: 0.15, outlineColor: Color4.Black() })
  const hit = engine.addEntity()
  Transform.create(hit, { position: Vector3.create(at.x, STAND_H + 1, at.z), scale: Vector3.create(0.8, 2, 0.8) })
  MeshCollider.setBox(hit, [ColliderLayer.CL_POINTER])
  pointerEventsSystem.onPointerDown({ entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: NAME, maxDistance: 8, showFeedback: true } }, oncePerTap(talk))

  // Follows the board: a new leader, name or score changes the plaque; nobody yet, the stand is empty.
  let shownLook = '-' // the outfit is only re-dressed when who it is, or what they wear, changes (audit, 15 Dec: every point re-dressed it)
  let shownText = '-'
  let acc = 0
  engine.addSystem((dt) => {
    acc += dt
    if (acc < 1) return
    acc = 0
    const l = leader()
    const lookKey = l ? `${l.address}|${JSON.stringify(l.look ?? null)}` : ''
    if (lookKey !== shownLook) {
      shownLook = lookKey
      dress(fig, l?.look)
      Transform.getMutable(fig).scale = l ? Vector3.One() : Vector3.Zero()
    }
    const text = l ? `TOP SCHOLAR\n${nameOf(l)}\n${l.title} · ${l.points} points` : 'TOP SCHOLAR\nWho will it be?'
    if (text === shownText) return
    shownText = text
    TextShape.getMutable(plaque).text = text
  })
}
