// Storm lanterns (an upgrade, shared/data/upgrades.json): a lit lantern in its owner's right hand and a tall, soft
// column of light above their head that everyone on the grounds can see, so scholars can find each other (KJ, 12 Nov).
// The server sends who has one lit (lanternsUpdate); this player's own lantern follows their record at once, so a tap
// on the card's Lantern button shows straight away. The column follows its avatar from this system's own tick, never
// a Tween (the explorer writes every tweened Transform back to the scene each frame; see onboarding.ts).
// The lantern in the hand is KJ's iron lantern (4 Dec: StormLantern_v1.glb, one of the Academy's wall lanterns at hand size); the column
// is an emissive cylinder, and a real point light sits where the orb was above the head (KJ, 19 Nov: it helps scholars find each other at
// night), for the first few lit lanterns only (this player's own first) to keep the cost down on phones. Indoors (layout.building)
// the column and the light are off (KJ, 4 Dec: they washed out the rooms); the lantern stays in the hand.
import { AvatarAnchorPointType, AvatarAttach, ColliderLayer, engine, Entity, GltfContainer, LightSource, Material, MaterialTransparencyMode, MeshRenderer, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { lanternLit } from '../../../shared/upgrades'
import { avatarOf, client } from '../state'
import { HIDDEN_Y } from '../greybox'
import { site } from '../../../shared/layout'

const MAX_LANTERNS = 16
const MAX_LIGHTS = 4
const LIGHT_COLOR = Color3.create(1, 0.72, 0.36)
const LIGHT_INTENSITY = 250000 // candela: bright enough to find a scholar across the grounds at night
const LIGHT_RANGE_M = 45
const COLUMN_H_M = 16
const COLUMN_W_M = 0.35
const COLUMN_FROM_M = 3.4 // above the avatar's feet: clear over the head and its nameplate (KJ, 30 Nov: the orb sat on the plate)
const LANTERN_SRC = 'assets/scene/Models/light/StormLantern_v1.glb' // 0.43 m, hanging from its origin at the top of the carry loop
const WARM = Color3.create(1, 0.78, 0.38)
const BEAM = Color4.create(1, 0.82, 0.45, 0.28)

type Slot = { address: string; column: Entity; orb: Entity; hand: Entity }
const slots: Slot[] = []
const hidden = Vector3.create(0, HIDDEN_Y, 0)

function glowing(e: Entity, color: Color4, intensity: number, seeThrough: boolean) {
  Material.setPbrMaterial(e, {
    albedoColor: color,
    emissiveColor: WARM,
    emissiveIntensity: intensity,
    metallic: 0,
    roughness: 1,
    castShadows: false,
    transparencyMode: seeThrough ? MaterialTransparencyMode.MTM_ALPHA_BLEND : MaterialTransparencyMode.MTM_OPAQUE
  })
}

function makeSlot(): Slot {
  const column = engine.addEntity()
  Transform.create(column, { position: hidden, scale: Vector3.create(COLUMN_W_M, COLUMN_H_M, COLUMN_W_M) })
  MeshRenderer.setCylinder(column)
  glowing(column, BEAM, 1.5, true)
  const orb = engine.addEntity() // no mesh: it only carries the light
  Transform.create(orb, { position: hidden })
  // The hand anchor is parked below the ground until it has an avatar to attach to.
  const hand = engine.addEntity()
  Transform.create(hand, { position: hidden })
  const lantern = engine.addEntity()
  Transform.create(lantern, { parent: hand, position: Vector3.create(0, 0.02, 0), rotation: Quaternion.fromEulerDegrees(180, 0, 0) }) // the hand anchor's up runs down the fingers: turned over, it hangs (KJ, 4 Dec: it stood upside down)
  GltfContainer.create(lantern, { src: LANTERN_SRC, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
  return { address: '', column, orb, hand }
}

function release(s: Slot) {
  s.address = ''
  AvatarAttach.deleteFrom(s.hand)
  LightSource.deleteFrom(s.orb)
  Transform.getMutable(s.hand).position = hidden
  Transform.getMutable(s.column).position = hidden
  Transform.getMutable(s.orb).position = hidden
}

// Every lit lantern present: the server's list, with this player's own taken from their record.
function litAddresses(): string[] {
  const me = client.record?.address.toLowerCase() ?? ''
  const others = client.lanterns.map((a) => a.toLowerCase()).filter((a) => a !== me)
  return lanternLit(client.record) ? [me, ...others] : others
}

function update() {
  const want = litAddresses().slice(0, MAX_LANTERNS)
  for (const s of slots) if (s.address !== '' && !want.includes(s.address)) release(s)
  for (const address of want) {
    const avatar = avatarOf(address)
    const at = avatar !== null ? Transform.getOrNull(avatar)?.position : undefined
    let s = slots.find((x) => x.address === address)
    if (!avatar || !at) {
      if (s) release(s) // out of view or not loaded yet: picked up again once its avatar is
      continue
    }
    if (!s) {
      s = slots.find((x) => x.address === '')
      if (!s) continue
      s.address = address
      // AvatarAttach wants the avatar's id exactly as the explorer spells it.
      const avatarId = PlayerIdentityData.getOrNull(avatar)?.address ?? address
      AvatarAttach.createOrReplace(s.hand, { avatarId, anchorPointId: AvatarAnchorPointType.AAPT_RIGHT_HAND })
    }
    const b = site.building
    const indoors = !!b && at.x >= b[0] && at.x <= b[2] && at.z >= b[1] && at.z <= b[3]
    const lit = !indoors && want.indexOf(address) < MAX_LIGHTS
    if (lit && !LightSource.has(s.orb)) LightSource.create(s.orb, { type: LightSource.Type.Point({}), color: LIGHT_COLOR, intensity: LIGHT_INTENSITY, range: LIGHT_RANGE_M, shadow: false, active: true })
    else if (!lit && LightSource.has(s.orb)) LightSource.deleteFrom(s.orb)
    // The beam only stands in for a light this lantern did not get (past MAX_LIGHTS): the light alone is enough (KJ, 4 Dec).
    Transform.getMutable(s.column).position = indoors || lit ? hidden : Vector3.create(at.x, at.y + COLUMN_FROM_M + COLUMN_H_M / 2, at.z)
    Transform.getMutable(s.orb).position = indoors ? hidden : Vector3.create(at.x, at.y + COLUMN_FROM_M, at.z)
  }
}

export function initLanterns() {
  for (let i = 0; i < MAX_LANTERNS; i++) slots.push(makeSlot())
  engine.addSystem(update)
}
