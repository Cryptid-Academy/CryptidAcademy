// The Sanctuary pens in the world (shared/sanctuary.ts; layout.json sanctuaries). Each player present who has built a
// Sanctuary at the counter (an upgrade since 13 Nov) is given a pen (the server says whose is whose); everyone sees every pen's keeper and residents, so players can walk over and
// visit (phase 3). Over each pen in use: a plaque with the keeper's avatar picture in a circle and their name, as on
// The Living Garden's plots (a square avatar picture under a frame with a round hole, then a tinted ring: the explorer
// ignores a mask on the picture itself). The picture is only requested near the pen. Your own pen's ring is gold.
// Tap someone else's plaque to admire their Sanctuary (a little for both of you, once a day each).
// Greybox residents: the creatures' own shapes, colours, tiers and mutations, slowly looking about; at most
// PER_PEN in someone else's pen, for phones; near your own, all of yours.
import { groundY } from '../../../shared/ground'
import { openCare } from '../ui/care'
import { Choice, keeperAt, Node, startTalk, talkNode } from '../ui/dialogue'
import { screenFree } from '../calm'
import { Animator, Billboard, BillboardMode, ColliderLayer, engine, Entity, GltfContainer, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, TextAlignMode, TextShape, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import creaturesJson from '../../../shared/data/creatures.json'
import { scaleForWeight } from '../../../shared/motion'
import { capacityOf, fullLine, hasSanctuary, insidePen, larderCapacity, mutationById, pens, stageOf, standAt } from '../../../shared/sanctuary'
import { site } from '../../../shared/layout'
import { forSale } from '../../../shared/upgrades'
import upgradesJson from '../../../shared/data/upgrades.json'
import { CreatureDef, PenView, Resident } from '../../../shared/types'
import { nametagsShown } from '../plate'
import { client, myPen, oncePerTap, playerXZ, reportHere, sendIntent, serverNow } from '../state'
import { room } from '../../shared/messages'
import { openLarder } from '../ui/larder'
import { showTitleCard } from '../ui/titlecard'
import { leadToPen } from '../onboarding'
import { closeUp, endCloseUp, shooting, startShot } from '../ui/camera'
import { albumSrc, albumStars, looksOf } from '../../../shared/album'
import { setFxTargets, FxTarget } from './mutationFx'
import { myCompanion, residentOut } from '../creatures/creatures'
import { HIDDEN_Y, hexToColor, mutationSkin, paint, paintMutated, setGreyboxShape, tierWord } from '../greybox'
import { isMobile } from '@dcl/sdk/platform'
import { outlineNear, playTogether, showCopy, setFinish, setRim, syncClips, unsyncModels } from '../finish'

const sanctuaryPrice = (upgradesJson as { kind: string; price: number }[]).find((u) => u.kind === 'sanctuary')?.price ?? 0
const creatures = creaturesJson as unknown as CreatureDef[]
const PER_PEN = 6 // creatures shown in someone else's pen, and in your own from afar (phones)
const ALL_MINE_M = 36 // this close to your own pen, every one of your residents stands in it: tapping it there is the only way to feed or photograph it
const ALL_MINE_SLACK_M = 4
const WOOD = Color4.create(0.16, 0.1, 0.06, 1) // dark wood, as the courtyard benches (KJ, 4 Dec: the lighter brown read orange under the warm lights)
const PLAQUE_DARK = Color3.create(0.085, 0.078, 0.067)
const RING_MINE = Color3.create(0.98, 0.78, 0.3)
const RING_OTHER = Color3.create(0.957, 0.918, 0.824)
const FENCE_MINE = { albedoColor: Color4.create(0.98, 0.78, 0.3, 1), emissiveColor: RING_MINE, emissiveIntensity: 0.6, metallic: 0, roughness: 0.8 } // your own fence is gold (a player, 25 Dec: light the player's Sanctuary very clearly)
const FACE_RANGE_M = 30 // the avatar picture is only fetched this close (The Living Garden: fetching every face at join was costly)
const IMG = (f: string) => `assets/scene/Images/${f}` // circleFrame, circleRing and roundedPanel come from The Living Garden
const hidden = Vector3.create(0, HIDDEN_Y, 0)

type Figure = { root: Entity; body: Entity; head: Entity; tag: Entity; skin: Entity; dark: Entity; tap: Entity; near: boolean; fresh: boolean; home: { root: Vector3; tag: Vector3; tap: Vector3 } }
// The pantry crate model: 1 m wide in its file, drawn 3 times; its box for taps is that size.
const CRATE_SCALE = 3 // 2.5 times the first size (KJ, 15 Dec)
const CRATE_MID_X = -0.029 // the model sits a little off its origin
const CRATE = { w: 3, h: 1.5, d: 1.25 }
type PenSlot = { fence: Entity[]; crate: Entity; plaque: Entity; face: Entity; ring: Entity; text: Entity; hit: Entity; figures: Figure[]; key: string; faceOwner: string; owner: string }
const slots: PenSlot[] = []
const viewMutation = new Map<Entity, string>() // figure root -> its mutation id, for the particle pool
let clock = 0
// A mutation tints the model's own texture: white pulled toward its colour.
const mixTint = (c: [number, number, number]) => Color4.create(0.45 + c[0] * 0.55, 0.45 + c[1] * 0.55, 0.45 + c[2] * 0.55, 1)
function plane(parent: Entity, pos: Vector3, scale: Vector3): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: pos, scale })
  MeshRenderer.setPlane(e)
  return e
}
// Unlit: the plaque reads the same by day, by night and in fog (KJ, 27 Nov).
const cutout = (src: string, c: Color3) => ({
  texture: Material.Texture.Common({ src }),
  alphaTexture: Material.Texture.Common({ src }),
  alphaTest: 0.5,
  diffuseColor: { ...c, a: 1 },
  castShadows: false
})

// Built when a pen first needs one more (player report, 25 Dec), so eight pens do not each hold entities for 18.
function buildFigure(): Figure {
  const root = engine.addEntity()
  Transform.create(root, { position: hidden })
  const body = engine.addEntity()
  Transform.create(body, { parent: root })
  const head = engine.addEntity()
  Transform.create(head, { parent: root })
  MeshRenderer.setSphere(head)
  const tag = engine.addEntity()
  Transform.create(tag, { position: hidden, scale: tagsShown ? Vector3.One() : Vector3.Zero() })
  TextShape.create(tag, { text: '', fontSize: 1.8, textColor: Color4.White(), outlineWidth: 0.2, outlineColor: Color4.create(0.1, 0.06, 0.03, 1) })
  Billboard.create(tag, { billboardMode: BillboardMode.BM_Y })
  const skin = engine.addEntity() // KJ's model, a child of the root (the greybox body stays the stand-in for a creature without one)
  Transform.create(skin, { parent: root, scale: Vector3.create(0, 0, 0) })
  const dark = engine.addEntity() // the toon's black outline shell, round the model (KJ, 26 Nov: the pen's creatures lacked the toon look)
  Transform.create(dark, { parent: root, scale: Vector3.create(0, 0, 0) })
  const tap = engine.addEntity() // your own residents: tap for a polaroid
  Transform.create(tap, { position: hidden })
  return { root, body, head, tag, skin, dark, tap, near: true, fresh: false, home: { root: hidden, tag: hidden, tap: hidden } }
}

function buildPen(i: number): PenSlot {
  const pen = pens[i]
  const fence: Entity[] = []
  const box = (pos: Vector3, scale: Vector3) => {
    const e = engine.addEntity()
    Transform.create(e, { position: pos, scale })
    MeshRenderer.setBox(e)
    paint(e, WOOD)
    fence.push(e)
  }
  const [x0, x1, z0, z1] = [pen.x - pen.w / 2, pen.x + pen.w / 2, pen.z - pen.d / 2, pen.z + pen.d / 2]
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) box(Vector3.create(x, 0.6, z), Vector3.create(0.2, 1.2, 0.2)) // corner posts
  for (const [x, z] of [[pen.x, z0], [pen.x, z1], [x0, pen.z], [x1, pen.z]]) box(Vector3.create(x, 0.5, z), Vector3.create(0.14, 1, 0.14)) // a post half way along each long rail
  box(Vector3.create(pen.x, 0.85, z0), Vector3.create(pen.w, 0.1, 0.08)) // rails
  box(Vector3.create(pen.x, 0.85, z1), Vector3.create(pen.w, 0.1, 0.08))
  box(Vector3.create(x0, 0.85, pen.z), Vector3.create(0.08, 0.1, pen.d))
  box(Vector3.create(x1, 0.85, pen.z), Vector3.create(0.08, 0.1, pen.d))
  // The plaque, over the pen's lawn-side rail, facing whoever looks at it. The viewer is on the -Z side of a billboard,
  // so depth order from the back: panel, avatar (a plain square), the frame with a round hole, the ring, the text.
  const plaque = engine.addEntity()
  Transform.create(plaque, { position: hidden, scale: Vector3.create(0.75, 0.75, 0.75) })
  Billboard.create(plaque, { billboardMode: BillboardMode.BM_Y })
  const panel = plane(plaque, Vector3.create(0, 0, 0.3), Vector3.create(4.3, 1.6, 1))
  Material.setBasicMaterial(panel, cutout(IMG('roundedPanel.png'), PLAQUE_DARK))
  const face = plane(plaque, Vector3.create(-1.55, 0, 0), Vector3.create(0, 0, 0))
  const frame = plane(plaque, Vector3.create(-1.55, 0, -0.12), Vector3.create(1.15, 1.15, 1.15))
  Material.setBasicMaterial(frame, cutout(IMG('circleFrame.png'), PLAQUE_DARK))
  const ring = plane(plaque, Vector3.create(-1.55, 0, -0.24), Vector3.create(1.15, 1.15, 1.15))
  const text = engine.addEntity()
  Transform.create(text, { parent: plaque, position: Vector3.create(0.7, 0, -0.26) })
  TextShape.create(text, { text: '', fontSize: 2.1, textColor: Color4.create(0.957, 0.918, 0.824, 1), textAlign: TextAlignMode.TAM_MIDDLE_LEFT, width: 2.6, height: 1.5, textWrapping: true, outlineWidth: 0.12, outlineColor: Color4.create(0.1, 0.06, 0.03, 1) })
  // A tap target over the plaque (a billboard has no collider of its own here): tap to admire.
  const hit = engine.addEntity()
  Transform.create(hit, { position: hidden, scale: Vector3.create(3.2, 1.3, 0.3) })
  // The larder crate, in the pen's south-east corner (your own pen only, once the Sanctuary is built): tap to store or take bait.
  // `crate` is an unseen box for taps and bumps; KJ's pantry crate (14 Dec) is fitted into it, standing on the ground.
  const crate = engine.addEntity()
  Transform.create(crate, { position: hidden, scale: Vector3.create(CRATE.w, CRATE.h, CRATE.d) })
  const crateModel = engine.addEntity()
  Transform.create(crateModel, { parent: crate, position: Vector3.create((-CRATE_MID_X * CRATE_SCALE) / CRATE.w, -0.5, 0), scale: Vector3.create(CRATE_SCALE / CRATE.w, CRATE_SCALE / CRATE.h, CRATE_SCALE / CRATE.d) })
  GltfContainer.create(crateModel, { src: 'assets/scene/Models/PantryCrate.glb', visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
  return { fence, crate, plaque, face, ring, text, hit, figures: [], key: '', faceOwner: '\u0000', owner: '' }
}

// Only your own pen and the nearest other one show their creatures (KJ, 27 Nov: eight full pens at once is too much for a phone). The
// other pens keep their name plate. A new nearest pen must be SWITCH_M closer than the one showing, so walking between two does not flicker.
const SWITCH_M = 4
let neighbour = -1
let drawn = new Set<number>()
let allMine = false
function choosePens(me: { x: number; z: number } | null) {
  const mine = client.pens.find((p) => p.address === client.record?.address.toLowerCase())?.pen
  const away = (i: number) => (me ? Math.hypot(me.x - pens[i].x, me.z - pens[i].z) : i)
  const others = client.pens.filter((p) => p.pen !== mine && p.residents.length > 0 && pens[p.pen]).map((p) => p.pen)
  const nearest = others.sort((a, b) => away(a) - away(b))[0]
  if (!others.includes(neighbour) || (nearest !== undefined && away(nearest) + SWITCH_M < away(neighbour))) neighbour = nearest ?? -1
  drawn = new Set([mine ?? -1, neighbour])
  if (me) allMine = mine !== undefined && !!pens[mine] && away(mine) < ALL_MINE_M + (allMine ? ALL_MINE_SLACK_M : 0)
}

// What each pen should show: its keeper (yours from your own record, so a new resident appears at once) or nobody.
function viewOf(i: number): PenView | null {
  const v = client.pens.find((p) => p.pen === i)
  if (!v) return null
  const me = client.record?.address.toLowerCase()
  const residents = v.address === me && client.record ? (client.record.residents ?? []).map(({ id, creature, rarity, weightKg, mutation }) => ({ id, creature, rarity, weightKg, mutation })) : v.residents
  return { ...v, residents: residents.filter((r) => !residentOut(r.id)) } // out on the grounds: not in the pen yet
}

// A model that is not shown costs nothing to draw and does not animate. (It stays loaded: removing a finished model froze the scene.)
function rest(e: Entity) {
  Transform.getMutable(e).scale = Vector3.create(0, 0, 0)
  if (!GltfContainer.getOrNull(e)) return
  unsyncModels(e)
  if (Animator.getOrNull(e)) Animator.stopAllAnimations(e)
  VisibilityComponent.createOrReplace(e, { visible: false })
}

function refreshPen(i: number, s: PenSlot, me: { x: number; z: number } | null) {
  const v = viewOf(i)
  const pen = pens[i]
  const mine = !!v && v.address === client.record?.address.toLowerCase()
  const unbuilt = mine && !hasSanctuary(client.record) // reset or new: the pen is assigned but not bought yet
  const show = drawn.has(i)
  // Your own keep their places (one out for a walk leaves a gap, the first ones are those seen from afar); another scholar's newest show.
  const own = mine ? (client.record?.residents ?? []) : []
  const count = mine && allMine ? own.length : PER_PEN
  const places = mine ? Math.max(capacityOf(client.record), own.length) : PER_PEN
  const key = v ? `${show}|${count}|${own.length}|${mine ? capacityOf(client.record) : 0}|${places}|${v.address}|${v.name}|${v.residents.map((r) => `${r.id}:${r.mutation ?? ''}:${Math.round(r.weightKg)}`).join(',')}|${unbuilt}|${mine}|${mine ? larderCapacity(client.record) : 0}` : 'empty'
  if (key !== s.key) {
    s.key = key
    s.owner = v?.address ?? ''
    const behind = !!site.building && pen.z > site.building[3] // a pen behind the Academy: its plate faces away from the wall
    for (const e of s.fence) mine && !unbuilt ? Material.setPbrMaterial(e, FENCE_MINE) : paint(e, WOOD)
    const plaqueAt = Vector3.create(pen.x, mine ? 3.3 : 2.6, pen.z + (behind ? 1 : -1) * (pen.d / 2 + 0.4))
    Transform.getMutable(s.plaque).scale = mine ? Vector3.create(1.2, 1.2, 1.2) : Vector3.create(0.75, 0.75, 0.75)
    Transform.getMutable(s.plaque).position = plaqueAt // an empty pen keeps a plaque that says what a Sanctuary is (KJ, 11 Dec)
    const crateOn = mine && !unbuilt && larderCapacity(client.record) > 0 // only once the Pantry crate is bought (KJ, 25 Nov: it was unclear whether I had one)
    const corner = { x: pen.x + pen.w / 2 - CRATE.w / 2 - 0.4, z: pen.z + pen.d / 2 - CRATE.d / 2 - 0.4 }
    const crateAt = Transform.getMutable(s.crate)
    crateAt.position = crateOn ? Vector3.create(corner.x, groundY(corner.x, corner.z) + CRATE.h / 2, corner.z) : hidden
    crateAt.rotation = Quaternion.fromEulerDegrees(0, behind ? 0 : 180, 0) // its front (+Z) the way the plate faces
    pointerEventsSystem.removeOnPointerDown(s.crate)
    if (crateOn) {
      MeshCollider.setBox(s.crate, [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
      pointerEventsSystem.onPointerDown({ entity: s.crate, opts: { button: InputAction.IA_POINTER, hoverText: 'Pantry crate', maxDistance: 8, showFeedback: true } }, oncePerTap(openLarder))
    } else MeshCollider.deleteFrom(s.crate)
    Transform.getMutable(s.hit).position = v && !mine ? plaqueAt : hidden
    TextShape.getMutable(s.text).text = v ? (unbuilt ? `Buy a Sanctuary from ${keeperAt('upgrades')?.name ?? 'the shopkeeper'}\nto house your friends.\n${sanctuaryPrice} Guineas` : mine ? `Your Sanctuary\n${own.length} of ${capacityOf(client.record)} friends` : `${v.name || 'A scholar'}'s Sanctuary`) : 'A Sanctuary\nBefriend creatures and raise them here.'
    Material.setBasicMaterial(s.ring, cutout(IMG('circleRing.png'), mine ? RING_MINE : RING_OTHER))
    pointerEventsSystem.removeOnPointerDown(s.hit)
    if (v && !mine) {
      MeshCollider.setBox(s.hit, [ColliderLayer.CL_POINTER])
      const owner = v.address
      pointerEventsSystem.onPointerDown({ entity: s.hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Admire', maxDistance: 14, showFeedback: true } }, oncePerTap(() => room.send('admire', { owner })))
    } else MeshCollider.deleteFrom(s.hit)
    const list: (Pick<Resident, 'id' | 'creature' | 'rarity' | 'weightKg' | 'mutation'> | undefined)[] = !show ? [] : mine ? own.slice(0, count).map((r) => (residentOut(r.id) ? undefined : r)) : (v?.residents ?? []).slice(-PER_PEN)
    while (s.figures.length < list.length) s.figures.push(buildFigure())
    s.figures.forEach((f, k) => {
      const r = list[k]
      for (const [id, held] of figureOf) if (held.f === f) figureOf.delete(id) // whoever stood here before
      if (r) figureOf.set(r.id, { f, creature: r.creature })
      const def = r && creatures.find((c) => c.id === r.creature)
      pointerEventsSystem.removeOnPointerDown(f.tap)
      f.home = { root: hidden, tag: hidden, tap: hidden }
      if (!r || !def || !mine) {
        MeshCollider.deleteFrom(f.tap)
        Transform.getMutable(f.tap).position = hidden
      }
      if (!r || !def) {
        Transform.getMutable(f.root).position = hidden
        Transform.getMutable(f.tag).position = hidden
        viewMutation.delete(f.root)
        for (const e of [f.skin, f.dark]) rest(e)
        TextShape.getMutable(f.tag).text = ''
        return
      }
      const g = def.model.greybox
      const m = mutationById(r.mutation)
      const size = scaleForWeight(def, r.weightKg) * (m?.scale ?? 1)
      const at = standAt(i, k, places)
      Object.assign(Transform.getMutable(f.root), { position: Vector3.create(at.x, 0.06, at.z), scale: Vector3.create(size, size, size) })
      Object.assign(Transform.getMutable(f.body), { position: Vector3.create(0, g.scale[1] / 2, 0), scale: Vector3.create(...g.scale) })
      Object.assign(Transform.getMutable(f.head), { position: Vector3.create(0, g.scale[1] * 0.85, g.scale[2] * 0.55), scale: Vector3.create(0.4, 0.4, 0.4) })
      const c = hexToColor(g.color)
      if (m?.fx && !def.model.glb?.toon) viewMutation.set(f.root, m.id)
      else viewMutation.delete(f.root)
      const glb = def.model.glb
      if (glb) {
        // A creature with KJ's model stands as the model (KJ, 25 Nov: Bigfoot became a cylinder in the pen). Its tier finish as in the world; a new look
        // tints the texture toward the mutation's colour instead of repainting a stand-in.
        MeshRenderer.deleteFrom(f.body)
        MeshRenderer.deleteFrom(f.head)
        const k = g.scale[1] / glb.nativeHeightM
        const idle = glb.anim.idle ?? 'Idle'
        for (const [e, src] of [[f.skin, glb.src], [f.dark, glb.outline]] as const) {
          if (!src) {
            Transform.getMutable(e).scale = Vector3.create(0, 0, 0)
            continue
          }
          VisibilityComponent.createOrReplace(e, { visible: true })
          if (GltfContainer.getOrNull(e)?.src !== src) {
            GltfContainer.createOrReplace(e, { src })
            Animator.createOrReplace(e, { states: [{ clip: idle, playing: true, loop: true }] })
          }
          Object.assign(Transform.getMutable(e), { scale: Vector3.create(k, k, k), rotation: Quaternion.fromEulerDegrees(0, glb.yawDeg ?? 0, 0) })
        }
        const toon = mutationSkin(glb, r.rarity, m, 0)
        // A mutation has its own texture and outline colour; a model with no toon texture is tinted on its own material.
        if (toon) setFinish(f.skin, toon)
        else if (m) setFinish(f.skin, { material: { $case: 'pbr', pbr: { albedoColor: mixTint(m.color), metallic: 0, roughness: 1 } } })
        if (glb.outline) {
          setRim(f.dark, m?.rim, m?.pulse)
          syncClips([f.skin, f.dark], idle)
        }
      } else {
        setGreyboxShape(f.body, g.shape)
        for (const e of [f.skin, f.dark]) Transform.getMutable(e).scale = Vector3.create(0, 0, 0)
        paintMutated(f.body, c, r.rarity, m)
        paintMutated(f.head, Color4.create(c.r * 0.6, c.g * 0.6, c.b * 0.6, 1), r.rarity, m)
      }
      if (mine) {
        const tall = g.scale[1] * size
        const wide = Math.max(g.scale[0], g.scale[2]) * size
        Object.assign(Transform.getMutable(f.tap), { position: Vector3.create(at.x, tall / 2, at.z), scale: Vector3.create(wide, tall, wide) })
        MeshCollider.setBox(f.tap, [ColliderLayer.CL_POINTER])
        pointerEventsSystem.onPointerDown({ entity: f.tap, opts: { button: InputAction.IA_POINTER, hoverText: 'Care', maxDistance: 10, showFeedback: true } }, oncePerTap(() => openCare(r.id, at, () => polaroidOf(f.root, r.id, at, { height: tall, radius: wide / 2 }))))
      }
      // A nametag in the mutation's colour (a mutated creature stands out: Grow a Garden style): "Moonlit Gilded Bigfoot".
      const lift = (n: number) => 0.55 + n * 0.45 // keep dark mutations readable
      const tint = m ? Color4.create(lift(m.color[0]), lift(m.color[1]), lift(m.color[2]), 1) : Color4.create(1, 0.96, 0.86, 1)
      Transform.getMutable(f.tag).position = Vector3.create(at.x, g.scale[1] * size + 0.75, at.z)
      const ts = TextShape.getMutable(f.tag)
      ts.text = `${m ? `${m.name} ` : ''}${tierWord(r.rarity)}${def.name}`
      ts.textColor = tint
      f.home = { root: Transform.get(f.root).position, tag: Transform.get(f.tag).position, tap: mine ? Transform.get(f.tap).position : hidden }
      f.fresh = true // just redrawn: its outline is judged again
      redrawn = true // a pen redrawn during a photograph is cleared again
    })
  }
  // The keeper's picture, fetched only once someone is near the pen.
  const near = !!me && Math.hypot(me.x - pen.x, me.z - pen.z) <= FACE_RANGE_M
  if (s.owner !== s.faceOwner && (near || !s.owner)) {
    s.faceOwner = s.owner
    if (s.owner) {
      const tex = Material.Texture.Avatar({ userId: s.owner })
      Material.setBasicMaterial(s.face, { texture: tex, castShadows: false })
      Transform.getMutable(s.face).scale = Vector3.create(1.04, 1.04, 1.04)
    } else {
      // An empty pen: the Sanctuary sign in the circle instead of a keeper's face.
      Material.setBasicMaterial(s.face, cutout(IMG('icons/sanctuary.png'), RING_MINE))
      Transform.getMutable(s.face).scale = Vector3.create(0.8, 0.8, 0.8)
    }
  }
}

// A polaroid for the album (shared/album.ts): the same viewfinder as in the wild, then a colour print of the look it wears.
// While it is taken the sitter turns to face you (stage below).
let posing: { root: Entity; yaw: number } | null = null
let staged = false
let redrawn = false
let tagsShown = true
function stage() {
  if (nametagsShown() !== tagsShown) {
    tagsShown = !tagsShown
    const k = tagsShown ? 1 : 0
    for (const s of slots) for (const f of s.figures) Transform.getMutable(f.tag).scale = Vector3.create(k, k, k)
  }
  const on = shooting() || pointed !== null
  if (!on) posing = null
  if (on === staged && !redrawn) return // redrawn: setting staged back instead left the other pens' creatures hidden for good
  staged = on
  redrawn = false
  // During any photograph (and while one is pointed out) only its sitter stands: no other resident, in any pen, gets into the picture. After it, all go back.
  for (const s of slots) {
    for (const f of s.figures) {
      Transform.getMutable(f.root).position = on && f.root !== posing?.root ? hidden : f.home.root
      Transform.getMutable(f.tag).position = on ? hidden : f.home.tag
      Transform.getMutable(f.tap).position = on ? hidden : f.home.tap
    }
  }
}
function polaroidOf(root: Entity, residentId: string, at: { x: number; z: number }, subject: { height: number; radius: number }) {
  const here = () => client.record?.residents?.find((x) => x.id === residentId && !residentOut(x.id))
  const r = here()
  if (!r || shooting()) return
  const me = playerXZ()
  const look = looksOf(r)[0]
  posing = { root, yaw: me ? (Math.atan2(me.x - at.x, me.z - at.z) * 180) / Math.PI : 0 }
  startShot(r.creature, null, subject, () => at, () => !!here(), (stars) => sendIntent({ type: 'snap', residentId, stars }), { src: albumSrc(r.creature, look), caption: residentName(r), saved: () => albumStars(client.record, r.creature, look) > 0 })
}

// A full Sanctuary asks (KJ, 27 Nov: collecting goes on by letting creatures go, or taking the new friend to Mr Quill).
const residentName = (r: Resident) => `${mutationById(r.mutation)?.name ? `${mutationById(r.mutation)!.name} ` : ''}${tierWord(r.rarity)}${creatures.find((c) => c.id === r.creature)?.name ?? 'creature'}`
const librarian = () => keeperAt('library')?.name ?? 'the librarian'
function fullNode(spawnId: string): Node {
  const have = client.record?.residents?.length ?? 0
  const wing = forSale(client.record).find((u) => u.kind === 'pen') // the next room for sale at the counter (KJ, 15 Dec: say so)
  return {
    text: fullLine(have, capacityOf(client.record)),
    choices: [
      { label: 'Let one go', sub: 'Make room for it', glyph: 'farewell', go: () => letGoNode(spawnId) },
      ...(wing ? [{ label: 'Make more room', sub: `${wing.name} · ${wing.price} Guineas`, glyph: 'guide', go: () => ({ text: `${keeperAt('upgrades')?.name ?? 'The shopkeeper'} sells a ${wing.name} at the upgrades counter: room for ${wing.slots ?? 3} more friends, for ${wing.price} Guineas. Then this one can come home.` }) } as Choice] : []),
      { label: `Take it to ${librarian()}`, sub: 'It goes home after that', glyph: 'guide', go: () => ({ text: `Lead it to ${librarian()} at the library before it goes home.` }) },
      { label: 'Not now', go: () => null }
    ]
  }
}
// Which one is it? Its picture, size and time here, as its care card says them (player report, 25 Dec: "Mothman, Mothman, Mothman").
function aboutOf(r: Resident): string {
  const days = Math.floor((serverNow() - r.keptAt) / 86_400_000)
  return `${stageOf(r.creature, r.weightKg).name} · ${Math.round(r.weightKg)} kg · ${days < 1 ? 'new today' : days === 1 ? 'here 1 day' : `here ${days} days`}`
}
// While the player is asked about one, the camera shows that one alone, under a big arrow (KJ, 25 Dec: a glow and a nametag were not clear enough).
let asked: { id: string; node: Node } | null = null
let pointed: Figure | null = null
let arrow: Entity | null = null
const ARROW_M = 1.3 // from the top of its head to the top of the arrow, its bob included
function makeArrow(): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: hidden })
  for (const [y, h, bottom, top] of [[0.25, 0.5, 0, 0.42], [0.72, 0.45, 0.16, 0.16]]) {
    const part = engine.addEntity()
    Transform.create(part, { parent: e, position: Vector3.create(0, y, 0), scale: Vector3.create(1, h, 1) })
    MeshRenderer.setCylinder(part, bottom, top)
    Material.setPbrMaterial(part, { ...FENCE_MINE, emissiveIntensity: 1.5, castShadows: false })
  }
  return e
}
function pointOut() {
  if (asked && talkNode() !== asked.node) asked = null
  const f = (asked && figureOf.get(asked.id)?.f) || null
  const here = f && f.home.root !== hidden ? f : null
  if (here !== pointed) {
    if (pointed) {
      endCloseUp()
      if (arrow) Transform.getMutable(arrow).position = hidden
    }
    pointed = here
    if (here) {
      const at = here.home.root
      const pen = pens[myPen() ?? 0]
      const away = Math.hypot(pen.x - at.x, pen.z - at.z)
      const dir = away > 0.5 ? { x: (pen.x - at.x) / away, z: (pen.z - at.z) / away } : { x: 0, z: -1 } // from the middle of the pen, so no plaque or fence is in the way
      const box = Transform.get(here.tap).scale // its size, as drawn
      posing = { root: here.root, yaw: (Math.atan2(dir.x, dir.z) * 180) / Math.PI }
      closeUp(at, dir, box.y + ARROW_M, box.x / 2)
    }
  }
  if (!here) return
  arrow ??= makeArrow()
  Transform.getMutable(arrow).position = Vector3.create(here.home.root.x, Transform.get(here.tap).scale.y + 0.2 + Math.abs(Math.sin(Date.now() / 260)) * 0.15, here.home.root.z)
}
function letGoNode(spawnId: string): Node {
  return {
    text: 'Who goes back to the wild?',
    choices: [
      ...(client.record?.residents ?? []).filter((r) => !residentOut(r.id)).map((r): Choice => ({ label: residentName(r), sub: aboutOf(r), pic: albumSrc(r.creature, looksOf(r)[0]), go: () => sureNode(spawnId, r) })),
      { label: 'Back', go: () => fullNode(spawnId) }
    ]
  }
}
// Asked twice: it cannot be undone.
function sureNode(spawnId: string, r: Resident): Node {
  const node: Node = {
    text: `Let this ${residentName(r)} go? You cannot call it back.\n${aboutOf(r)}`,
    choices: [
      { label: 'Let it go', go: () => {
        if (!sendIntent({ type: 'release', residentId: r.id })) return { text: 'Not just now.' }
        if ((client.record?.residents?.length ?? 0) >= capacityOf(client.record)) return fullNode(spawnId)
        return { text: 'It is back in the wild. Your new friend has room.' }
      } },
      { label: 'Keep it', go: () => letGoNode(spawnId) }
    ]
  }
  asked = { id: r.id, node }
  return node
}

// Leading your companion into your own pen keeps it (a newly befriended one moves in; a resident back from a walk
// goes home): the server decides, once per companion.
const ledIn = new Map<string, number>() // spawn id -> when the settle was last sent. Retried every few seconds while it is still at your heels (18 Nov: one refused try left it to wander off)
const SETTLE_RETRY_MS = 3000
const askedFull = new Set<string>() // friends the full Sanctuary has asked about, until you step well out of the pen
const ASK_AGAIN_M = 3
function leadHome(me: { x: number; z: number } | null) {
  if (me && !insidePen(myPen(), me, ASK_AGAIN_M)) askedFull.clear()
  const s = myCompanion()
  if (!s || !me || (s.fromResident && ledIn.has(s.id)) || !(myPen() === undefined ? hasSanctuary(client.record) : insidePen(myPen(), me)) || Date.now() - (ledIn.get(s.id) ?? 0) < SETTLE_RETRY_MS) return
  // Full: asked once per visit, when the screen is free, and nothing is sent (it was refused again every few seconds). The
  // conversation belongs to where you stand: tied to the pen's middle it closed at once, as you are still at the edge, further than
  // a conversation reaches, and was never asked again (KJ, 29 Nov: a Grand Hunt friend would not stay).
  if (!s.fromResident && (client.record?.residents?.length ?? 0) >= capacityOf(client.record)) {
    if (askedFull.has(s.id) || !screenFree()) return
    askedFull.add(s.id)
    return startTalk('Your Sanctuary', fullNode(s.id), { x: me.x, z: me.z })
  }
  ledIn.set(s.id, Date.now())
  reportHere(true)
  room.send('settle', { spawnId: s.id })
}

// A resident acts out a moment of care (ui/care.tsx): its own clips in turn (creatures.json anim keys: sniff, eat, content, gift, cheer),
// then back to idle. Each clip is added to its Animator the first time (the pen starts with idle only).
const figureOf = new Map<string, { f: Figure; creature: string }>()
const acts: { at: number; id: string; anim: string }[] = []
export function reactResident(residentId: string, steps: [string, number][]) {
  const now = Date.now()
  for (let i = acts.length - 1; i >= 0; i--) if (acts[i].id === residentId) acts.splice(i, 1) // a new moment replaces the last
  for (const [anim, ms] of steps) acts.push({ at: now + ms, id: residentId, anim })
}
function act() {
  const now = Date.now()
  for (let i = acts.length - 1; i >= 0; i--) {
    if (now < acts[i].at) continue
    const { id, anim } = acts.splice(i, 1)[0]
    const hit = figureOf.get(id)
    const glb = hit && creatures.find((c) => c.id === hit.creature)?.model.glb
    if (!hit || !glb) continue
    const clip = glb.anim[anim] ?? glb.anim.idle ?? 'Idle'
    const copies = [hit.f.skin, hit.f.dark].filter((e) => Animator.has(e))
    for (const e of copies) {
      const states = Animator.getMutable(e).states
      if (!states.some((s) => s.clip === clip)) states.push({ clip, playing: false, loop: anim === 'idle' || anim === 'content' })
    }
    playTogether(copies, clip)
    lastAct.set(id, now)
  }
}

// The phone explorer plays a creature and its outline on clocks of their own, so they drift apart (KJ, 15 Dec: every pen, phone only; the
// desktop pairs stay together). Each idle pair is rewound together every 6 loops of the 3.04 s clip: the pair is in step then, so the
// rewind lands on a loop boundary and only the one that has slipped is seen to move. Not while a reaction is playing or queued.
const IDLE_LOOP_S = 3.0417
const RESYNC_S = IDLE_LOOP_S * 6
const REACTION_MS = 9000
const lastAct = new Map<string, number>()
let resyncIn = RESYNC_S
function keepInStep(dt: number) {
  if (!isMobile()) return
  resyncIn -= dt
  if (resyncIn > 0) return
  resyncIn = RESYNC_S
  const now = Date.now()
  for (const [id, hit] of figureOf) {
    const glb = creatures.find((c) => c.id === hit.creature)?.model.glb
    if (!glb || !glb.outline || !hit.f.near) continue
    if (acts.some((a) => a.id === id) || now - (lastAct.get(id) ?? 0) < REACTION_MS) continue
    const copies = [hit.f.skin, hit.f.dark].filter((e) => Animator.has(e))
    if (copies.length === 2) playTogether(copies, glb.anim.idle ?? 'Idle')
  }
}

// Over your own pen: the Sanctuary sign in a gold ring, high enough to find from across the grounds. It grows with the distance, so it reads the
// same from afar, and is put away once you are at the pen or taking a photograph.
const MARK_NEAR_M = 13
let mark: Entity | null = null
function markMine(me: { x: number; z: number } | null) {
  const pen = hasSanctuary(client.record) ? pens[myPen() ?? -1] : undefined
  const away = pen && me ? Math.hypot(me.x - pen.x, me.z - pen.z) : 0
  if (!mark) {
    if (!pen) return
    mark = engine.addEntity()
    Transform.create(mark, { position: hidden })
    Billboard.create(mark, { billboardMode: BillboardMode.BM_Y })
    Material.setBasicMaterial(plane(mark, Vector3.Zero(), Vector3.One()), cutout(IMG('circleRing.png'), RING_MINE))
    Material.setBasicMaterial(plane(mark, Vector3.create(0, 0, -0.05), Vector3.create(0.62, 0.62, 0.62)), cutout(IMG('icons/sanctuary.png'), RING_MINE))
  }
  const size = pen && away > MARK_NEAR_M && !shooting() ? Math.round(Math.min(6, Math.max(2, away / 14)) * 5) / 5 : 0 // in steps, so it is not rewritten every frame
  const t = Transform.get(mark)
  if (t.scale.x === size && (size === 0 || (t.position.x === pen!.x && t.position.z === pen!.z))) return
  Object.assign(Transform.getMutable(mark), { position: size > 0 ? Vector3.create(pen!.x, 5.5 + size / 2, pen!.z) : hidden, scale: Vector3.create(size, size, size) })
}

// Given another pen than last time: say so once the screen is free, and lead the way.
const MOVED_FRESH_MS = 180_000
let movedTold = 0
function tellMoved() {
  const at = client.record?.penMovedAt ?? 0
  if (at === 0 || at === movedTold || myPen() === undefined || !screenFree()) return
  movedTold = at
  if (serverNow() - at > MOVED_FRESH_MS) return // from an earlier visit
  showTitleCard('THIS WAY TO YOUR SANCTUARY', 'It may have moved. All your friends are safe.', 'sanctuary')
  leadToPen()
}

function update(dt: number) {
  const me = playerXZ()
  act()
  keepInStep(dt)
  choosePens(me)
  slots.forEach((s, i) => refreshPen(i, s, me))
  leadHome(me)
  markMine(me)
  pointOut()
  tellMoved()
  stage()
  const fx: FxTarget[] = []
  slots.forEach((s) =>
    s.figures.forEach((f) => {
      const p = Transform.getOrNull(f.root)
      const m = viewMutation.get(f.root)
      if (p && m && p.position.y > HIDDEN_Y + 1) fx.push({ x: p.position.x, y: p.position.y + 0.8, z: p.position.z, mutation: m })
    })
  )
  setFxTargets(fx)
  clock += dt
  slots.forEach((s, i) =>
    s.figures.forEach((f, k) => {
      if (!s.owner || f.home.root === hidden) return // nobody stands there: nothing to turn
      const near = !me || outlineNear(Math.hypot(f.home.root.x - me.x, f.home.root.z - me.z), f.near)
      if (near !== f.near || f.fresh) {
        f.near = near
        f.fresh = false
        if (GltfContainer.getOrNull(f.dark)) showCopy(f.dark, near)
      }
      if (!near && posing?.root !== f.root) return // out of sight: no turning to write (audit, 15 Dec)
      const yaw = Math.sin(clock * 0.25 + k * 1.7 + i) * 70 + k * 40
      Transform.getMutable(f.root).rotation = Quaternion.fromEulerDegrees(0, posing?.root === f.root ? posing.yaw : yaw, 0)
    })
  )
}

export function initSanctuary() {
  if (pens.length === 0) return
  pens.forEach((_, i) => slots.push(buildPen(i)))
  engine.addSystem(update)
}
