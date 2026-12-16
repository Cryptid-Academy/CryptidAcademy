// Scholar nametags (ported from Clean The Club's rankBadgeSystem, KJ 19 Nov): the explorer's own nametags are hidden across the
// scene and our own plate is drawn for every player instead: their name on the first line, their scholar rank under it. Phones
// do not draw the explorer's AvatarNametag at all (KJ, 18 Nov: no rank plates on mobile), so one plate of our own is the
// only way every player gets the same tag on every device. The server sends everyone else's rank (client.ranks); this
// player's own comes from their record, so a rank-up shows at once. Names are the avatars' own (AvatarBase).
// The plate is attached to the player's name-tag anchor (AvatarAttach); on phones, where that anchor does not follow the
// avatar, it follows the avatar's position every frame instead.
import { AvatarAnchorPointType, AvatarAttach, AvatarModifierArea, AvatarModifierType, engine, Entity, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { applyDistance, applyScale, buildPlate, destroyPlate, nametagsShown, Plate, renderPlate } from './plate'
import { rankTitle } from '../../shared/ranks'
import { avatarName, client } from './state'
import { shooting } from './ui/camera'
import { worldRect } from '../../shared/layout'

const PHONE_HEAD_M = 2.45 // above the feet, where the phone plate sits
const EVERY_S = 0.4

type Worn = Plate & { root: Entity; avatar: Entity; key: string }
const plates = new Map<string, Worn>()
// Hide the explorer's tags over the whole World so the plates replace them, never stack under them.
let hideArea: Entity | null = null
function armHideArea() {
  if (!hideArea) {
    hideArea = engine.addEntity()
    Transform.create(hideArea, { position: Vector3.create((worldRect[0] + worldRect[2]) / 2, 20, (worldRect[1] + worldRect[3]) / 2) })
  }
  AvatarModifierArea.createOrReplace(hideArea, { area: Vector3.create(worldRect[2] - worldRect[0] + 8, 60, worldRect[3] - worldRect[1] + 8), modifiers: [AvatarModifierType.AMT_HIDE_NAMETAGS], excludeIds: [] })
}

function wear(address: string, avatar: Entity): Worn {
  const root = engine.addEntity()
  if (isMobile()) Transform.create(root, { position: Vector3.create(0, -100, 0) })
  else AvatarAttach.create(root, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
  return { ...buildPlate(root), root, avatar, key: '' }
}

function takeOff(p: Worn) {
  destroyPlate(p)
  engine.removeEntity(p.root)
}

// Every frame, and only writing what changed: the scale, and on phones the position.
function animate() {
  const phone = isMobile()
  for (const p of plates.values()) {
    if (phone) {
      const at = Transform.getOrNull(p.avatar)?.position // the plate's own avatar: no search each frame
      const t = Transform.getMutable(p.root)
      const y = at ? at.y + PHONE_HEAD_M : -100
      if (!at) t.position = Vector3.create(0, -100, 0)
      else if (t.position.x !== at.x || t.position.y !== y || t.position.z !== at.z) t.position = Vector3.create(at.x, y, at.z)
    }
    applyScale(p, nametagsShown() && !shooting()) // nameplates stay out of photographs
  }
}

let since = EVERY_S
function reconcile(dt: number) {
  since += dt
  if (since < EVERY_S) return
  since = 0
  const me = client.record?.address.toLowerCase() ?? ''
  const present = new Set<string>()
  for (const [avatar, id] of engine.getEntitiesWith(PlayerIdentityData)) {
    const address = id.address.toLowerCase()
    present.add(address)
    let plate = plates.get(address)
    if (!plate) {
      plate = wear(address, avatar)
      plates.set(address, plate)
    }
    plate.avatar = avatar
    const title = address === me ? rankTitle(client.record) : client.ranks[address] ?? ''
    const name = avatarName(address) ?? `${address.slice(0, 6)}…`
    const key = `${name}|${title}`
    if (key !== plate.key) {
      plate.key = key
      renderPlate(plate, name, title)
    }
    const feet = Transform.getOrNull(avatar)?.position
    if (feet) applyDistance(plate, feet)
  }
  for (const [address, plate] of plates) {
    if (present.has(address)) continue
    takeOff(plate)
    plates.delete(address)
  }
}

export function initRanks() {
  armHideArea()
  let rearm = 0
  engine.addSystem((dt: number) => {
    rearm += dt
    if (rearm > 20) {
      rearm = 0
      armHideArea() // a phone's app-switch can drop the modifier area: re-arm it, or the real tags return
    }
    reconcile(dt)
    animate()
  })
}
