// An NPC's name over its head (KJ, 11 Dec). An AvatarShape given a `name` gets the explorer's own nametag, which tacks the
// last four letters of the avatar's id onto the name ("Mr Quill" + "rian" from "…-librarian"). So every NPC avatar is created
// with name '' and gets the Academy's plate (plate.ts), the same one players wear (KJ, 14 Dec). The explorer eases an
// NPC towards where the scene puts it, at its own pace, and skips frames of that walk under load (unity-explorer
// SDKAvatarShapesMotionSystem, throttled), so a plate placed by the scene reaches the spot long before a running figure (KJ,
// 14 Dec). On a computer the plate therefore rides the drawn avatar (AvatarAttach by the NPC's id). Phones keep the eased plate.
import { AvatarAnchorPointType, AvatarAttach, AvatarShape, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { isMobile } from '@dcl/sdk/platform'
import { Vector3 } from '@dcl/sdk/math'
import { applyDistance, applyScale, buildPlate, destroyPlate, nametagsShown, Plate, renderPlate } from '../plate'
import { shooting } from '../ui/camera'

export const NPC_TAG_Y = 2.2 // above the head; keeper speech sits above this
const EASE_S = 0.12
const JUMP_M = 3 // further than this is a teleport, not a walk
const NAME_ANCHOR_M = 2.1 // about where the explorer's name-tag anchor sits above an avatar's feet

type Tag = Plate & { root: Entity; avatar: Entity; y: number; hidden: boolean; anchor?: Entity }
const tags: Tag[] = []

function follow(dt: number) {
  const k = 1 - Math.exp(-dt / EASE_S)
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i]
    const at = Transform.getOrNull(t.avatar)?.position
    if (!at) {
      destroyPlate(t)
      engine.removeEntity(t.root)
      if (t.anchor) engine.removeEntity(t.anchor)
      tags.splice(i, 1)
      continue
    }
    if (!t.anchor) {
      const was = Transform.get(t.root).position
      const goal = Vector3.create(at.x, at.y + t.y, at.z)
      const next = Vector3.distance(was, goal) > JUMP_M ? goal : Vector3.lerp(was, goal, k)
      if (Vector3.distance(was, next) > 0.001) Transform.getMutable(t.root).position = next
    }
    applyDistance(t, at)
    applyScale(t, nametagsShown() && !t.hidden && !shooting() && at.y > -5) // a parked NPC is under the ground
  }
}

export function npcTag(avatar: Entity, name: string, y = NPC_TAG_Y): void {
  addTag(avatar, name, y)
}

function addTag(avatar: Entity, name: string, y: number): Tag {
  if (tags.length === 0) engine.addSystem(follow)
  const root = engine.addEntity()
  const npc = isMobile() ? null : AvatarShape.getOrNull(avatar)
  let anchor: Entity | undefined
  if (npc) {
    anchor = engine.addEntity()
    Transform.create(anchor, { position: Vector3.create(0, -100, 0) })
    AvatarAttach.create(anchor, { avatarId: npc.id, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
    Transform.create(root, { parent: anchor, position: Vector3.create(0, y - NAME_ANCHOR_M, 0) })
  } else Transform.create(root, { position: Vector3.create(0, -100, 0) })
  const tag: Tag = { ...buildPlate(root), root, avatar, anchor, y, hidden: name === '' }
  renderPlate(tag, name)
  tags.push(tag)
  return tag
}

// The same plate over a creature that walks with a scholar ("Your Bigfoot", KJ, 14 Dec): the name and height change, '' hides it.
export function creatureTag(anchor: Entity) {
  const tag = addTag(anchor, '', NPC_TAG_Y)
  let shown = ''
  return (name: string, y = tag.y) => {
    tag.y = y
    tag.hidden = name === ''
    if (name === '' || name === shown) return
    shown = name
    renderPlate(tag, name)
  }
}
