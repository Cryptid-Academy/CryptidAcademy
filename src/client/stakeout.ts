// The stakeout (KJ, 25 Nov, the Neko Atsume idea): set creature bait on a dish stone outside the Academy, step back, and watch a creature come, sniff, eat
// and sit content, then wander off. It cannot be touched or tapped: you only watch. Afterwards the dish holds a sample it left. The visit is a pure
// function of the dish's start time (shared/stakeout.ts), so there is nothing to sync and nothing to miss while you are away.
import { Animator, engine, Entity, GltfContainer, GltfNodeModifiers, InputAction, pointerEventsSystem, TextShape, Transform, ColliderLayer } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import creaturesJson from '../../shared/data/creatures.json'
import itemsJson from '../../shared/data/items.json'
import { CreatureDef, ItemDef } from '../../shared/types'
import { itemModel } from '../../shared/itemModels'
import { newModelEntity, setItemModel } from './itemModel'
import { DISH_SPOTS, dishPhase, dishReady, DishPhase, stakeoutCfg, visitPose } from '../../shared/stakeout'
import { rarityOf } from '../../shared/rarity'
import { playTogether } from './finish'
import { client, isUnlocked, oncePerTap, sendIntent, serverNow } from './state'
import { Choice, Node, startTalk } from './ui/dialogue'
import { itemName } from './ui/kit'
import { HIDDEN_Y, hexToColor, liveFinish, paint, setGreyboxShape, SILHOUETTE } from './greybox'
import { fxBurst } from './fx'
import { playSound } from './sfx'

const creatures = creaturesJson as unknown as CreatureDef[]
const items = itemsJson as unknown as ItemDef[]
const v = Vector3.create
const STONE_H = 0.3

type Visitor = { id: string; root: Entity; skin: Entity; dark: Entity; body: Entity | null; clip: string; finKey: string; finAt: number; shown: boolean }
const visitors = new Map<string, Visitor>() // one per creature type, made the first time it comes and kept (its model is never swapped)
const stones: { stone: Entity; bowl: Entity; model: Entity; shown: string }[] = []
let lastPhase: DishPhase | null = null
let lastDishKey = ''
let glintAt = 0

const skinScale = (def: CreatureDef) => (def.model.glb ? def.model.greybox.scale[1] / def.model.glb.nativeHeightM : 1)

function visitorFor(id: string): Visitor | null {
  const have = visitors.get(id)
  if (have) return have
  const def = creatures.find((c) => c.id === id)
  if (!def) return null
  const root = engine.addEntity()
  Transform.create(root, { position: v(0, HIDDEN_Y, 0) })
  const skin = engine.addEntity()
  const dark = engine.addEntity()
  Transform.create(skin, { parent: root, scale: v(0, 0, 0) })
  Transform.create(dark, { parent: root, scale: v(0, 0, 0) })
  let body: Entity | null = null
  const glb = def.model.glb
  if (glb) {
    const states = [...new Set(Object.values(glb.anim))].map((clip) => ({ clip, playing: false, loop: true }))
    GltfContainer.create(skin, { src: glb.src })
    Animator.create(skin, { states: states.map((s) => ({ ...s })) })
    Transform.getMutable(skin).rotation = Quaternion.fromEulerDegrees(0, glb.yawDeg ?? 0, 0)
    if (glb.outline) {
      GltfContainer.create(dark, { src: glb.outline })
      Animator.create(dark, { states: states.map((s) => ({ ...s })) })
      Transform.getMutable(dark).rotation = Quaternion.fromEulerDegrees(0, glb.yawDeg ?? 0, 0)
      GltfNodeModifiers.create(dark, { modifiers: [{ path: '', material: { material: { $case: 'unlit', unlit: { diffuseColor: SILHOUETTE } } } }] })
    }
  } else {
    body = engine.addEntity() // no model yet: the greybox shape, standing still
    const g = def.model.greybox
    Transform.create(body, { parent: root, position: v(0, g.scale[1] / 2, 0), scale: v(g.scale[0], g.scale[1], g.scale[2]) })
    setGreyboxShape(body, g.shape)
    paint(body, hexToColor(g.color))
  }
  const made = { id, root, skin, dark, body, clip: '', finKey: '', finAt: 0, shown: false }
  visitors.set(id, made)
  return made
}

function hideVisitor(vis: Visitor) {
  if (!vis.shown) return
  vis.shown = false
  vis.clip = ''
  Transform.getMutable(vis.root).position = v(0, HIDDEN_Y, 0)
  for (const e of [vis.skin, vis.dark]) Transform.getMutable(e).scale = v(0, 0, 0)
}

function clipFor(def: CreatureDef, phase: DishPhase): string | undefined {
  const a = def.model.glb?.anim
  if (!a) return undefined
  return phase === 'arrive' || phase === 'leave' ? a.walk : phase === 'sniff' ? a.sniff : phase === 'eat' ? a.eat : phase === 'content' ? a.content ?? a.sit ?? a.idle : a.idle
}

function step() {
  const dish = client.record?.dish
  const key = dish ? `${dish.baitId}:${dish.at}` : ''
  if (key !== lastDishKey) {
    lastDishKey = key
    lastPhase = null
    for (const vis of visitors.values()) hideVisitor(vis)
  }
  // The bowls: bait showing on the stone that holds the dish.
  stones.forEach((s, i) => {
    const here = dish && dish.spot === i
    const bait = here ? items.find((x) => x.id === dish!.baitId) : undefined
    const eaten = here && dishReady(dish!, serverNow())
    // KJ's model of the bait sits on the stone until it is eaten; a bait without one is the coloured bowl, and an empty dish the flat bowl.
    const want = bait && !eaten ? bait.id : ''
    if (s.shown !== want) {
      s.shown = want
      setItemModel(s.model, want || null, { footY: 0 })
    }
    const modelled = want !== '' && itemModel(want) !== null
    Transform.getMutable(s.bowl).scale = here && !modelled ? v(0.5, eaten ? 0.05 : 0.22, 0.5) : v(0, 0, 0)
    if (bait) paint(s.bowl, bait.color ? hexToColor(bait.color) : Color4.create(0.8, 0.7, 0.5, 1))
  })
  if (!dish) return
  const bait = items.find((i) => i.id === dish.baitId)
  const spotAt = DISH_SPOTS[dish.spot]
  const def = bait?.creature ? creatures.find((c) => c.id === bait.creature) : undefined
  if (!bait || !spotAt || !def) return
  const elapsed = (serverNow() - dish.at) / 1000
  const pose = visitPose(spotAt, dish.at, elapsed)
  const ready = dishReady(dish, serverNow())
  // The dish says it is ready: a glint over it now and then, and the pictures over the creature's head as it goes.
  if (ready && Date.now() - glintAt > 2200) {
    glintAt = Date.now()
    fxBurst('pick', spotAt.x, STONE_H + 0.5, spotAt.z, Color4.create(1, 0.85, 0.4, 1))
  }
  const vis = visitorFor(def.id)
  if (!vis) return
  const present = pose.phase !== 'wait' && pose.phase !== 'gone'
  if (!present || !isUnlocked(def.id)) {
    hideVisitor(vis)
    lastPhase = pose.phase
    return
  }
  const rarity = rarityOf(bait)
  const rootT = Transform.getMutable(vis.root)
  rootT.position = v(pose.x, 0, pose.z)
  rootT.rotation = Quaternion.fromEulerDegrees(0, (pose.yaw * 180) / Math.PI, 0)
  if (!vis.shown) {
    vis.shown = true
    const k = skinScale(def)
    Transform.getMutable(vis.skin).scale = v(k, k, k)
    if (def.model.glb?.outline) Transform.getMutable(vis.dark).scale = v(k, k, k)
    vis.finAt = Date.now()
    vis.finKey = ''
  }
  const glb = def.model.glb
  if (glb) {
    // The toon finish is set once it shows and said again after a second: set in the same moment a model first appears it can be dropped (white models).
    const fk = `${rarity}`
    if (vis.finKey !== fk || (vis.finAt > 0 && Date.now() - vis.finAt > 1000)) {
      if (vis.finKey === fk) vis.finAt = 0
      vis.finKey = fk
      const fin = liveFinish(glb, rarity, Date.now())
      if (fin) GltfNodeModifiers.createOrReplace(vis.skin, { modifiers: [{ path: '', material: fin }] })
    }
    const clip = clipFor(def, pose.phase)
    if (clip && clip !== vis.clip) {
      vis.clip = clip
      playTogether(glb.outline ? [vis.skin, vis.dark] : [vis.skin], clip)
    }
  }
  if (pose.phase !== lastPhase) {
    if (pose.phase === 'content') {
      fxBurst('like', pose.x, 1.6, pose.z, Color4.create(1, 0.82, 0.35, 1))
      playSound('chime')
    }
    lastPhase = pose.phase
  }
}

// ---------- the dialogue at a dish stone ----------
const here = () => client.record?.dish
function chooseBait(i: number): Node {
  const rec = client.record
  const baits = Object.entries(rec?.inventory.bait ?? {})
    .filter(([id, n]) => n > 0 && items.find((x) => x.id === id)?.creature && !items.find((x) => x.id === id)?.forage && isUnlocked(items.find((x) => x.id === id)!.creature!))
    .map(([id, n]) => ({ id, n }))
  const who = 'Dish stone'
  if (baits.length === 0) return { who, text: 'Leave bait here and a creature may come to eat it. You are carrying none of a creature you know.', choices: [{ label: 'Done', go: () => null }] }
  const choices: Choice[] = baits.map(
    ({ id, n }) =>
      ({
        label: itemName(id),
        sub: `${n} carried`,
        item: id,
        go: () => (sendIntent({ type: 'stakeout', baitId: id, spot: i }) ? { who, text: 'Set. Step back and keep still. You cannot touch what comes.', next: () => null } : { who, text: 'Not just now.', next: () => null })
      }) as Choice
  )
  return { who, text: 'Set out some bait, then step back and watch. Whoever comes leaves you a sample.', choices: [...choices, { label: 'Done', go: () => null }] }
}
function dishNode(i: number): Node {
  const who = 'Dish stone'
  const d = here()
  if (!d) return chooseBait(i)
  if (d.spot !== i) return { who, text: 'Your dish is out on another stone.', choices: [{ label: 'Done', go: () => null }] }
  const ready = dishReady(d, serverNow())
  const { phase } = dishPhase((serverNow() - d.at) / 1000)
  if (ready) {
    return { who, text: phase === 'content' || phase === 'eat' ? 'It has eaten, and left something behind.' : 'Someone came, ate, and left something behind.', choices: [{ label: 'Take the sample', sub: 'It is yours', glyph: 'satchel', go: () => (sendIntent({ type: 'collectDish' }) ? { who, text: 'Taken.', next: () => null } : { who, text: 'Your satchel is full.', next: () => null }) } as Choice, { label: 'Leave it', go: () => null }] }
  }
  return { who, text: phase === 'wait' ? 'Nothing yet. Step back and keep still.' : 'Something is here. Keep back and watch.', choices: [{ label: 'Take the bait back', go: () => (sendIntent({ type: 'collectDish' }) ? { who, text: 'Taken back.', next: () => null } : { who, text: 'Not just now.', next: () => null }) } as Choice, { label: 'Keep watching', go: () => null }] }
}

export function initStakeout() {
  if (!stakeoutCfg.on) return
  DISH_SPOTS.forEach((p, i) => {
    const stone = engine.addEntity()
    Transform.create(stone, { position: v(p.x, STONE_H / 2, p.z), scale: v(1.3, STONE_H, 1.3) })
    setGreyboxShape(stone, 'cylinder', [ColliderLayer.CL_POINTER, ColliderLayer.CL_PHYSICS])
    paint(stone, Color4.create(0.5, 0.5, 0.48, 1))
    const bowl = engine.addEntity()
    Transform.create(bowl, { position: v(p.x, STONE_H + 0.08, p.z), scale: v(0, 0, 0) })
    setGreyboxShape(bowl, 'cylinder')
    pointerEventsSystem.onPointerDown({ entity: stone, opts: { button: InputAction.IA_POINTER, hoverText: 'Dish stone', maxDistance: stakeoutCfg.reachM, showFeedback: true } }, oncePerTap(() => startTalk('Dish stone', dishNode(i), { x: p.x, z: p.z })))
    const label = engine.addEntity()
    Transform.create(label, { position: v(p.x, 1.2, p.z) })
    TextShape.create(label, { text: 'Stakeout', fontSize: 2, textColor: Color4.create(0.95, 0.9, 0.75, 1) })
    const holder = engine.addEntity()
    Transform.create(holder, { position: v(p.x, STONE_H, p.z) })
    stones.push({ stone, bowl, model: newModelEntity(holder), shown: '' })
  })
  engine.addSystem(step)
}
