// Hot drinks from Mrs Thistle (KJ, 30 Nov: one person for food, spare bait and hot drinks; the tea lady outside the door is gone). Her urn is on a
// small table by her counter. Hurt, a drink puts your hearts back (shared/health.ts): choose it when you talk to her. Down to one heart (or none) you
// walk to her (KJ, 1 Dec; the card and the arrows lead there) and as you arrive the screen fades to the two of you: she hands over the cup, it steams, you take it and sip, and your hearts come back one swallow at a time. The cup is
// a prop inside the tea emote (tools/tea_emote.py), so it stays in your hand frame for frame; the scene shows its own copy only in her hands,
// before and after, and keeps the steam over it (shared/tea.ts).
import { npcTag } from './npcTag'
import { features } from '../../../shared/features'
import { freezePlayer, releasePlayer } from '../inputLock'
import { ColliderLayer, engine, Entity, GltfContainer, InputAction, MainCamera, MeshCollider, ParticleSystem, pointerEventsSystem, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { movePlayerTo } from '~system/RestrictedActions'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { DRINK_PRICE, heartsOf, MAX_HEARTS, shaken } from '../../../shared/health'
import { site } from '../../../shared/layout'
import { cupAt, drinkMs, tea } from '../../../shared/tea'
import { busy, registerCutscene } from '../calm'
import { fxBurst } from '../fx'
import { playTeaEmote, TEA_CUP_SRC } from '../emote'
import { highlightAt } from '../highlight'
import { playSound } from '../sfx'
import { client, oncePerTap, playerXZ, sendIntent } from '../state'
import { onDrink } from '../ui/counter'
import { setShot } from '../stage'
import { KEEPER_OPEN_M, KEEPER_REARM_M, keeperEmote, keeperStand } from './keepers'
import { coverTo } from '../ui/cover'
import { loadingDone } from '../ui/loading'
import { keeperAt, startTalk, talkAt } from '../ui/dialogue'

const v = Vector3.create
const FADE_MS = 450
const SETTLE_MS = 350 // under the cover, for the player and camera to arrive
const SWALLOW_AT = 0.45
const HEART_AT = 0.65
const GLOW_MS = 3500
const WARM = Color4.create(1, 0.72, 0.38, 1)
const SHOT_R_M = 4.5 // the ground the drink is filmed on: the camera stands 3.3 m from the two of you
// A cup taken with every heart full is one sip, for the pleasure of it: no hearts, no price.
const sipsFrom = (hearts: number) => Math.ceil(Math.max(1, MAX_HEARTS - hearts))
const COVER_MS = 150 // the scene's cup stays this long into the emote, while the prop appears in the same spot

// While the cup is being drunk the hearts on screen fill one at a time (the record is whole as soon as the drink is bought).
let showing: number | null = null
export const pouredHearts = () => showing
// The warmth after the last sip: 1 down to 0, for the golden edge of the screen (ui/hurt.tsx).
let warmedAt = 0
export const warmth = () => (warmedAt === 0 ? 0 : Math.max(0, 1 - (Date.now() - warmedAt) / GLOW_MS))

const TROLLEY_SRC = 'assets/scene/Models/light/TeaTrolley.glb'
const TROLLEY_YAW_DEG = 180

export function initTea() {
  const urn = site.teaUrn
  const lady = keeperStand('counter')
  if (!urn || !lady || !features.on.health) return // no hearts to restore: no urn
  const NAME = keeperAt('counter')?.name ?? 'The Shopkeeper'
  // KJ's tea trolley (2 Dec; the 512 px copy made by tools/slim_glb.py --img 512 --emit 0.3; 1024 px cost 32 MB each on phones): 2 x 1 m, 1.63 m tall, its front (+Z) turned to the room
  // like her. One invisible box round it: tap anywhere on it for a cup, and you cannot walk through it.
  const trolley = engine.addEntity()
  Transform.create(trolley, { position: v(urn.x, 0, urn.z), rotation: Quaternion.fromEulerDegrees(0, TROLLEY_YAW_DEG, 0) })
  GltfContainer.create(trolley, { src: TROLLEY_SRC })
  const body = engine.addEntity()
  Transform.create(body, { parent: trolley, position: v(0, 0.82, -0.04), scale: v(2, 1.64, 1.02) })
  MeshCollider.setBox(body, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
  npcTag(trolley, 'Hot drinks', 2.05) // the same plate as the names (KJ, 14 Dec: the dark text could not be read)

  // The scene: a fade, you are beside her, the camera watches the two of you from the side.
  const stand = { x: lady.x, z: lady.z - tea.apartM }
  const look = v(lady.x, 1.3, (lady.z + stand.z) / 2)
  // Paths are in the avatar's own space; you face +z, and the model's right (-x) is the world's +x.
  const placed = (c: { x: number; y: number; z: number }) => v(stand.x - c.x, c.y, stand.z + c.z)
  const hers = placed({ x: tea.hers[0], y: tea.hers[1] + 0.12, z: tea.hers[2] }) // +0.12: the counter top is 1.17 m and the cup's base sank into it (KJ, 15 Dec) // where she holds the cup out, and takes it back
  let filming = false
  registerCutscene(() => filming)
  let made: Entity[] = []
  let cup: Entity | null = null
  let pour: { at: number; from: number; heard: number; filled: number } | null = null
  let waiting: { at: number; run: () => void }[] = []
  const later = (ms: number, run: () => void) => void waiting.push({ at: Date.now() + ms, run })
  const make = () => {
    const e = engine.addEntity()
    made.push(e)
    return e
  }

  const offerRaised = () => keeperEmote('counter', 'raiseHand')

  // Her copy of the cup, and the steam, which stays over the cup wherever it goes.
  let steam: Entity | null = null
  const pourCup = () => {
    cup = make()
    Transform.create(cup, { position: hers })
    GltfContainer.create(cup, { src: TEA_CUP_SRC })
    steam = make()
    Transform.create(steam, { position: v(hers.x, hers.y + 0.1, hers.z) })
    ParticleSystem.create(steam, {
      shape: ParticleSystem.Shape.Sphere({ radius: 0.03 }),
      rate: 7,
      maxParticles: 16,
      lifetime: 1.8,
      gravity: -0.07,
      initialSize: { start: 0.07, end: 0.11 },
      sizeOverTime: { start: 0.6, end: 2.2 },
      initialColor: { start: Color4.White(), end: Color4.White() },
      colorOverTime: { start: Color4.create(1, 1, 1, 0.5), end: Color4.create(1, 1, 1, 0) },
      texture: { src: 'assets/scene/Images/mist.png' },
      simulationSpace: 1 as never, // world space: the steam is left behind as the cup moves
      billboard: true,
      loop: true,
      active: true
    })
  }
  const herCup = (shown: boolean) => {
    if (cup !== null) Transform.getMutable(cup).scale = shown ? v(1, 1, 1) : v(0, 0, 0)
  }

  const leave = () => {
    coverTo(1, FADE_MS)
    later(FADE_MS + 80, () => {
      MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
      releasePlayer('tea')
      for (const e of made) engine.removeEntity(e)
      made = []
      cup = null
      steam = null
      showing = null
      later(SETTLE_MS + 500, () => {
        filming = false
        setShot(null)
        coverTo(0, FADE_MS + 200)
      })
    })
  }

  const finishDrink = () => {
    pour = null
    herCup(true) // back in her hands
    const mended = showing !== null
    if (mended) showing = MAX_HEARTS // a stalled frame cannot leave the last one empty
    warmedAt = Date.now()
    fxBurst('befriend', stand.x, 1, stand.z, WARM)
    playSound('fanfare')
    startTalk(NAME, { text: mended ? 'There now, warm right through. Be gentle with the next one.' : 'There now. Nothing like a hot cup.', choices: [{ label: 'Thank you', go: () => null }] }, null, leave)
  }

  const startDrink = () => {
    const from = heartsOf(client.record)
    const hurt = from < MAX_HEARTS
    if (hurt && !sendIntent({ type: 'drink' })) return false
    showing = hurt ? from : null
    offerRaised()
    pourCup()
    playTeaEmote(sipsFrom(from))
    pour = { at: Date.now(), from, heard: 0, filled: 0 }
    return true
  }

  const stepDrink = () => {
    if (!pour || steam === null) return
    const t = Date.now() - pour.at
    const sips = sipsFrom(pour.from)
    herCup(t < COVER_MS)
    if (t > tea.handMs && t < tea.handMs + sips * tea.sipMs) {
      const n = Math.floor((t - tea.handMs) / tea.sipMs)
      const k = (t - tea.handMs - n * tea.sipMs) / tea.sipMs
      if (pour.heard <= n && k >= SWALLOW_AT) {
        pour.heard = n + 1
        playSound('swallow')
      }
      if (pour.from < MAX_HEARTS && pour.filled <= n && k >= HEART_AT) {
        pour.filled = n + 1
        showing = Math.min(MAX_HEARTS, pour.from + pour.filled)
        playSound('chime')
        fxBurst('like', stand.x, 1.5, stand.z, WARM)
      }
    }
    const at = placed(cupAt(sips, t))
    Transform.getMutable(steam).position = v(at.x, at.y + 0.1, at.z)
    if (t >= drinkMs(sips)) finishDrink()
  }

  // words: what she says as she offers the cup; null when you have already asked for it.
  const meet = (words: string | null) => {
    if (filming) return
    filming = true
    setShot({ x: look.x, z: look.z, r: SHOT_R_M })
    coverTo(1, FADE_MS)
    freezePlayer('tea')
    later(FADE_MS + 80, () => {
      void movePlayerTo({ newRelativePosition: v(stand.x, 0.1, stand.z), avatarTarget: v(lady.x, 0.1, lady.z) }).catch(() => undefined)
      const target = make()
      Transform.create(target, { position: look })
      const cam = make()
      Transform.create(cam, { position: v(look.x + 3.1, 1.75, look.z - 1.2) })
      VirtualCamera.create(cam, { lookAtEntity: target as unknown as number, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
      MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam as unknown as number })
      later(SETTLE_MS, () => {
        coverTo(0, FADE_MS + 200)
        offerRaised()
        if (words === null) {
          later(FADE_MS, () => void (startDrink() || leave()))
          return
        }
        let taken = false
        const price = (client.record?.guineas ?? 0) >= DRINK_PRICE ? `${DRINK_PRICE} Guineas` : 'Free'
        startTalk(
          NAME,
          {
            text: words,
            choices: [
              { label: `Take the cup  ·  ${price}`, glyph: 'mug', go: () => ((taken = startDrink()), null) },
              { label: 'Not now', go: () => null }
            ]
          },
          null,
          () => {
            if (!taken) leave()
          }
        )
      })
    })
  }
  onDrink(() => meet(null))
  // The trolley is only about drinks (KJ, 14 Dec: it opened her selling and bait talk, "which is confusing"), and pours for
  // anyone who fancies a cup, hurt or not.
  const order = () => {
    if (filming) return
    const hurt = heartsOf(client.record) < MAX_HEARTS
    const price = hurt && (client.record?.guineas ?? 0) >= DRINK_PRICE ? `${DRINK_PRICE} Guineas` : 'Free'
    startTalk(
      'Hot drinks',
      { text: hurt ? 'A hot drink will mend you.' : 'A cup of something hot?', choices: [{ label: `Take a cup  ·  ${price}`, glyph: 'mug', go: () => (meet(null), null) }, { label: 'Not now', go: () => null }] },
      { x: urn.x, z: urn.z }
    )
  }
  pointerEventsSystem.onPointerDown({ entity: body, opts: { button: InputAction.IA_POINTER, hoverText: 'Hot drinks', maxDistance: 6, showFeedback: true } }, oncePerTap(order))

  // Down to one heart (or none), she meets you with the cup as you reach her counter: once a visit, again after you have stepped well away.
  let armed = true
  engine.addSystem(() => {
    const due = waiting.filter((w) => Date.now() >= w.at)
    waiting = waiting.filter((w) => !due.includes(w))
    for (const w of due) w.run()
    stepDrink()
    if (heartsOf(client.record) < MAX_HEARTS && !filming) highlightAt(urn.x, 0, urn.z, 1)
    const me = playerXZ()
    if (!me || !client.record || !shaken(client.record)) {
      armed = true
      return
    }
    const away = Math.hypot(site.counter.x - me.x, site.counter.z - me.z)
    const talk = talkAt()
    if (away > KEEPER_REARM_M) armed = true
    else if (talk && Math.hypot(talk.x - site.counter.x, talk.z - site.counter.z) < 1) armed = false // you asked her yourself: not again as you finish
    else if (armed && away <= KEEPER_OPEN_M && !filming && loadingDone() && !busy()) {
      armed = false
      meet(heartsOf(client.record) > 0 ? 'Goodness, you have gone quite pale! Come, a hot drink.' : 'Oh my, you are shaking! Here, drink this.')
    }
  })
}
