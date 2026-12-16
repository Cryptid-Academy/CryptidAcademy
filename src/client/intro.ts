// The opening cutscene (KJ, 17 Nov): a new player's first moments are a short story told by the Academy and its two
// keepers, over a camera that starts outside the building and pushes in towards the spawn and the keepers. Played once
// per player (settings.introSeen), only to someone with no goal done yet (an admin 'New player' replays it), and
// Skip is always there. Camera = a VirtualCamera on a tweened entity looking at a tweened target; controls are frozen
// while it plays. If the client has no virtual cameras the lines still play over the normal view.
import { shaken } from '../../shared/health'
import { coverTo } from './ui/cover'
import { lookingAt } from './cull'
import { engine, Entity, EasingFunction, MainCamera, Transform, Tween, VirtualCamera } from '@dcl/sdk/ecs'
import { freezePlayer, releasePlayer } from './inputLock'
import { Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { settingsOf } from '../../shared/settings'
import { site } from '../../shared/layout'
import { currentGoal, held, targetCreatureName } from '../../shared/goals'
import { newSpeciesWatch } from '../../shared/newSpecies'
import { myCompanion } from './creatures/creatures'
import creaturesJson from '../../shared/data/creatures.json'
import { CreatureDef } from '../../shared/types'
import { capacityOf, hasSanctuary, residentsOf } from '../../shared/sanctuary'
import { forSale } from '../../shared/upgrades'
import { room } from '../shared/messages'
import { stepInk, watchInk } from './ui/inkin'
import { stepSketch } from './ui/sketchcard'
import { client, notify, playerXZ, sendIntent } from './state'
import { loadingDone } from './ui/loading'
import { keeperEmote, keeperStand } from './world/keepers'
import { keeperAt, Node, startTalk } from './ui/dialogue'
import { calm, mayInterrupt, registerCutscene, SCENE_GAP_MS } from './calm'
import { firstMinuteDue, FIRST_MINUTE_DELAY_MS, FIRST_MINUTE_ID, quillNode } from './firstMinute'
import { startClosePass } from './closePass'

const START_DELAY_S = 1.2 // after the loading cover has lifted: a moment for the keepers to appear
const v = (x: number, y: number, z: number) => Vector3.create(x, y, z)
const cx = site.spawn.x // the Academy's centre line

let state: 'waiting' | 'playing' | 'done' = 'waiting'
let waited = 0
let camera = engine.addEntity()
let target = engine.addEntity()
let endedAt = 0
const REARM_MS = 20_000 // after it ends, wait for the saved introSeen to come back before it may re-arm

function shot(from: Vector3, to: Vector3, lookFrom: Vector3, lookTo: Vector3, seconds: number) {
  const ms = seconds * 1000
  lookingAt(lookTo)
  Transform.createOrReplace(camera, { position: from })
  Transform.createOrReplace(target, { position: lookFrom })
  Tween.createOrReplace(camera, { mode: Tween.Mode.Move({ start: from, end: to }), duration: ms, easingFunction: EasingFunction.EF_LINEAR })
  Tween.createOrReplace(target, { mode: Tween.Mode.Move({ start: lookFrom, end: lookTo }), duration: ms, easingFunction: EasingFunction.EF_LINEAR })
}

// A cut to a keeper, a slow push in on their face while they wave (KJ's playtest: each line should show who speaks).
const closeUp = (desk: 'library' | 'counter' | 'upgrades') => () => {
  const k = keeperStand(desk)
  if (!k) return
  const fx = Math.sin((k.yawDeg * Math.PI) / 180)
  const fz = Math.cos((k.yawDeg * Math.PI) / 180)
  const look = v(k.x, 1.55, k.z)
  shot(v(k.x + fx * 3.6, 1.75, k.z + fz * 3.6), v(k.x + fx * 2.6, 1.7, k.z + fz * 2.6), look, look, 7)
  keeperEmote(desk, 'wave')
}

function begin(freeze = true, cut = false) {
  VirtualCamera.createOrReplace(camera, { lookAtEntity: target as unknown as number, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(cut ? 0 : 0.6) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera as unknown as number })
  if (freeze) freezePlayer('intro')
}

const RELEASE_DELAY_MS = 350
let releasing: { at: number; camera: Entity; target: Entity } | null = null
function release() {
  const r = releasing
  releasing = null
  if (!r) return
  lookingAt(null)
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
  releasePlayer('intro')
  engine.removeEntity(r.camera)
  engine.removeEntity(r.target)
}

function end(markSeen = true) {
  state = 'done'
  endedAt = Date.now()
  // Skip used to blend the camera from wherever the shot was to the player's own in 0.6 s: a fast flight across the grounds
  // (KJ's playtest). Cut the shot to just behind the player first, then hand the camera back a moment later.
  const me = Transform.getOrNull(engine.PlayerEntity)
  if (me) {
    let fwd = Vector3.rotate(Vector3.Forward(), me.rotation)
    // The intro ends on "Out to the grounds!" (KJ, 11 Dec): turn the player (and the camera behind them) round from the keepers to
    // face the doors to the grounds, under the brown cover so the turn is never seen.
    const door = site.nav?.doors[0]?.at
    if (markSeen && door) {
      const d = Vector3.normalize(v(door[0] - me.position.x, 0, door[1] - me.position.z))
      const look = v(me.position.x + d.x * 10, 1.5, me.position.z + d.z * 10)
      void movePlayerTo({ newRelativePosition: v(me.position.x, me.position.y, me.position.z), cameraTarget: look, avatarTarget: look })
      fwd = d
    }
    Tween.deleteFrom(camera)
    Tween.deleteFrom(target)
    Transform.createOrReplace(camera, { position: v(me.position.x - fwd.x * 3.2, me.position.y + 2.3, me.position.z - fwd.z * 3.2) })
    Transform.createOrReplace(target, { position: v(me.position.x, me.position.y + 1.4, me.position.z) })
  }
  releasing = { at: Date.now() + RELEASE_DELAY_MS, camera, target }
  if (markSeen) {
    sendIntent({ type: 'saveSettings', settings: { ...settingsOf(client.record), introSeen: true } })
    if (firstMinuteDue()) scuttleAt = Date.now() + FIRST_MINUTE_DELAY_MS // its own timer: finish() re-arms `pending` right after this returns
  }
}

function play() {
  state = 'playing'
  camera = engine.addEntity() // end() removes them, so a replay (admin New player) needs fresh ones
  target = engine.addEntity()
  const lib = keeperAt('library')
  const cook = keeperAt('counter')
  const narrator = 'Cryptid Academy'
  const z0 = site.nav?.doors[0]?.at[1] ?? site.spawn.z - 18 // the corridor's mouth, where the lawn ends
  const wide = (text: string, next?: () => Node | null, who?: string, enter?: () => void): Node => ({ text, next, who, enter })
  // The last shot, on "Out to the grounds!": from the keepers' side of the player, looking past them to the doors and the grounds
  // (KJ, 11 Dec: it looked back at the Librarian). end() then turns the player that way, so the hand-back is a short hop.
  const door = site.nav?.doors[0]?.at ?? [site.spawn.x, z0]
  const handBack = () => shot(v(site.spawn.x, 3.2, site.spawn.z + 5), v(site.spawn.x, 2.6, site.spawn.z + 3.5), v(door[0], 1.6, door[1]), v(door[0], 1.4, door[1]), 5)
  // The aim comes first (KJ, 30 Nov: nothing said what the game is for).
  const first: Node = wide('Welcome to Cryptid Academy!', () =>
    wide('Strange creatures roam the grounds. Find them, and make friends with them.', () =>
      wide('Bring me samples from the grounds, and I will tell you who left them.', () =>
        wide('Every creature has a favourite food, dear. It grows on the grounds.', () => wide('Off you go. Out to the grounds!', undefined, narrator, handBack), cook?.name, closeUp('counter')),
        lib?.name,
        closeUp('library')
      )
    )
  )
  first.enter = () => shot(v(cx, 7, z0 - 40), v(cx, 4, z0 - 4), v(cx, 6, z0 + 24), v(cx, 3, site.spawn.z), 14)
  begin()
  startTalk(narrator, first, null, () => finish(true))
}

let scuttleAt = 0
// The creature walks past only once the player is out on the grounds, not in the Academy or its courtyard (KJ, 15 Dec: it crossed the
// player's view while they were looking at the presents, and the tension was lost).
function onTheGrounds() {
  const me = playerXZ()
  const b = site.building
  const m = 12 // metres of margin past the building and courtyard: the pass must not start at the Academy's own doors
  return !!me && (!b || me.x < b[0] - m || me.x > b[2] + m || me.z < b[1] - m || me.z > b[3] + m)
}
function poll(dt: number) {
  if (scuttleAt && Date.now() >= scuttleAt && onTheGrounds() && !pending && !releasing && state !== 'playing' && calm(SCENE_GAP_MS)) {
    scuttleAt = 0
    scuttleScene()
  }
  if (pending && Date.now() >= pending.at) {
    const p = pending
    pending = null
    p.run()
  }
  if (releasing && Date.now() >= releasing.at) release()
  if (state === 'playing' || !client.record || !playerXZ()) return
  const rec = client.record
  const fresh = !settingsOf(rec).introSeen && (rec.goals?.done.length ?? 0) === 0
  // Admin New player (13 Nov) clears introSeen and the goals: a finished intro re-arms for the new scholar.
  if (state === 'done' && fresh && Date.now() - endedAt > REARM_MS) {
    state = 'waiting'
    waited = 0
  }
  if (state !== 'waiting') return
  if (!fresh) {
    state = 'done'
    return
  }
  if (!loadingDone()) return // behind the loading cover: the cutscene starts when the cover lifts
  waited += dt
  if (waited >= START_DELAY_S) play()
}

export function initIntro() {
  registerCutscene(() => state === 'playing' || !!pending || !!releasing) // a cutscene (or its camera hand-back) is on
  engine.addSystem(poll)
  engine.addSystem(befriendPages)
  engine.addSystem(watchGoalScene)
  engine.addSystem(watchSanctuaryScene)
  engine.addSystem(watchNewSpeciesScene)
}

// The befriend's own pages: the field note inks in, then the sketch. No camera cut follows (KJ, 30 Nov: the task card already says to
// show the friend to Mr Quill, and he praises the player at his desk), so the new friend's moment is never interrupted.
function befriendPages() {
  watchInk()
  stepSketch()
  stepInk()
}

// A fade to the journal's brown hides every cut to a keeper (KJ, 17 Nov: the camera flew through walls).
const FADE_MS = 450
// Handing the camera back (KJ, 17 Nov: it spun round as the player's own camera returned, in the opening and the befriend
// scene): fade to brown first, hand the camera back while it is solid, and only fade out once it has settled.
function finish(markSeen: boolean) {
  coverTo(1, FADE_MS)
  later(FADE_MS + 80, () => {
    end(markSeen)
    later(RELEASE_DELAY_MS + 700, () => coverTo(0, FADE_MS + 200))
  })
}
let pending: { at: number; run: () => void } | null = null
function later(ms: number, run: () => void) {
  pending = { at: Date.now() + ms, run }
}
// The first minute: the player stands still while it passes in front of them, then the Librarian speaks.
function scuttleScene() {
  if (!firstMinuteDue()) return
  state = 'playing'
  room.send('seenScene', { id: FIRST_MINUTE_ID })
  freezePlayer('firstMinute')
  startClosePass(() => {
    const q = quillNode()
    startTalk(q.who, q.first, null, () => {
      releasePlayer('firstMinute')
      state = 'done'
      endedAt = Date.now()
    })
  })
}

// A keeper sets the next task (KJ, 18 Nov: "cutscenes to the NPCs with them prompting the next task"). When a goal with a
// `scene` (shared/data/goals.json) first becomes current, after its reward beat and once nothing else is on screen, the
// camera fades to that keeper, who says the lines; then the camera comes back. Once per goal per player (a record stamp).
const sceneDone = new Set<string>() // this session, until the stamp comes back from the server
let sceneReadyAt = 0
function watchGoalScene(dt: number) {
  const rec = client.record
  if (!rec || shaken(rec) || state === 'playing' || pending || releasing || !loadingDone() || !playerXZ()) return
  const g = currentGoal(rec)
  if (!g?.scene || sceneDone.has(g.id) || (rec.stamps?.[`scene:${g.id}`] ?? 0) > 0) {
    sceneReadyAt = 0
    return
  }
  if (!mayInterrupt(SCENE_GAP_MS)) {
    sceneReadyAt = 0
    return
  }
  sceneReadyAt += dt
  if (sceneReadyAt < 1.2) return // a breath after the reward beat
  sceneReadyAt = 0
  sceneDone.add(g.id)
  room.send('seenScene', { id: g.id })
  goalScene(g.scene.giver, g.scene.lines.map(fillCreature), undefined)
}

const fillCreature = (line: string) => line.replace('{creature}', targetCreatureName(client.record) ?? 'creature')

// The next goal's scene, said at the desk the player is already standing at, straight after the conversation that finished the last one
// (KJ, 25 Nov: a cutscene right after talking to Mr Quill about the same thing is jarring; tag it on instead). No fade, no camera.
export function playSceneAtDesk(giver: 'counter' | 'library' | 'upgrades', at: { x: number; z: number }): boolean {
  const rec = client.record
  const g = currentGoal(rec)
  if (!rec || !g?.scene || g.scene.giver !== giver || sceneDone.has(g.id) || (rec.stamps?.[`scene:${g.id}`] ?? 0) > 0 || g.scene.lines.length === 0) return false
  const k = keeperAt(giver)
  if (!k) return false
  sceneDone.add(g.id)
  room.send('seenScene', { id: g.id })
  const lines = g.scene.lines.map(fillCreature)
  const node = (n: number): Node => ({ who: k.name, text: lines[n], next: n + 1 < lines.length ? () => node(n + 1) : undefined })
  startTalk(k.name, node(0), at)
  return true
}

// The first time the player rushes a creature that is still only a shape (the creep, creatures.ts checkStartle), it bolts and one line says
// why (KJ, 24 Nov: at the moment it is needed, not at the goal's start).
const RUSHED_ID = 'rushed_creature'
export function rushed() {
  const rec = client.record
  if (!rec || sceneDone.has(RUSHED_ID) || (rec.stamps?.[`scene:${RUSHED_ID}`] ?? 0) > 0) return
  sceneDone.add(RUSHED_ID)
  room.send('seenScene', { id: RUSHED_ID })
  notify('It ran away! Walk slowly to get close enough.') // a line, not a camera cut: it happens in the middle of the first photograph
}
// The Sanctuary is nearly full (KJ, 18 Nov: at 10 of 12): the Outfitter offers the wing once, so a full Sanctuary is never a surprise.
const NEARLY_FULL_ID = 'sanctuary_nearly_full'
function watchSanctuaryScene(dt: number) {
  const rec = client.record
  if (!rec || shaken(rec) || state === 'playing' || pending || releasing || !loadingDone() || !playerXZ() || !hasSanctuary(rec)) return
  const wing = forSale(rec).find((u) => u.kind === 'pen')
  const cap = capacityOf(rec)
  if (!wing || residentsOf(rec).length < cap - 2 || sceneDone.has(NEARLY_FULL_ID + cap) || (rec.stamps?.[`scene:${NEARLY_FULL_ID}${cap}`] ?? 0) > 0) return
  if (!mayInterrupt(SCENE_GAP_MS)) return
  sceneReadyAt += dt
  if (sceneReadyAt < 1.2) return
  sceneReadyAt = 0
  sceneDone.add(NEARLY_FULL_ID + cap)
  room.send('seenScene', { id: NEARLY_FULL_ID + cap })
  goalScene('upgrades', [
    `Your Sanctuary is nearly full: ${residentsOf(rec).length} of ${cap} places taken.`,
    `A ${wing.name} gives you room for more friends. ${wing.price} Guineas, when you are ready.`
  ])
}

// A new species sighted but not yet identified (KJ, 19 Nov): a keeper explains that samples come first. Once per species, only soon after
// it is found (shared/newSpecies.ts), after onboarding (the first creature has its own guided steps), never over a goal's own cutscene and
// never while a friend is walking with you.
const NEW_SPECIES_ID = 'newspecies_'
const justFound = newSpeciesWatch()
let speciesReadyAt = 0
function watchNewSpeciesScene(dt: number) {
  const rec = client.record
  if (!rec) return
  const found = justFound(rec, Date.now()) // every frame, so it knows what was already found
  if (shaken(rec) || state === 'playing' || pending || releasing || !loadingDone() || !playerXZ()) return
  if (currentGoal(rec)?.scene || held(rec) || myCompanion()) return
  const id = found && !sceneDone.has(NEW_SPECIES_ID + found) && (rec.stamps?.[`scene:${NEW_SPECIES_ID}${found}`] ?? 0) === 0 ? found : undefined
  if (!id || !mayInterrupt(SCENE_GAP_MS)) {
    speciesReadyAt = 0
    return
  }
  speciesReadyAt += dt
  if (speciesReadyAt < 2) return // a breath after the sighting's own feedback
  speciesReadyAt = 0
  sceneDone.add(NEW_SPECIES_ID + id)
  room.send('seenScene', { id: NEW_SPECIES_ID + id })
  const name = (creaturesJson as unknown as CreatureDef[]).find((c) => c.id === id)?.name ?? 'creature'
  const quill = sceneDone.size % 2 === 0
  goalScene(quill ? 'library' : 'counter', [
    `Good heavens, a ${name}!`,
    quill ? `Bring me one of its samples, and we will learn what it eats.` : `Hand in one of its samples at the library, dear, and we will find its favourite bait.`
  ])
}

function goalScene(giver: 'counter' | 'library' | 'upgrades', lines: string[], tail?: () => Node | null) {
  const k = keeperAt(giver)
  if (!k || lines.length === 0) return
  state = 'playing'
  coverTo(1, FADE_MS)
  later(FADE_MS + 80, () => {
    camera = engine.addEntity()
    target = engine.addEntity()
    const node = (i: number): Node => ({ who: k.name, text: lines[i], enter: i === 0 ? closeUp(giver) : undefined, next: i + 1 < lines.length ? () => node(i + 1) : tail })
    begin(true, true)
    startTalk(k.name, node(0), null, () => finish(false))
    coverTo(0, FADE_MS + 200)
  })
}
