// Walking gear (shared/data/upgrades.json, kind "stride"): this player walks, jogs and runs faster, for the large grounds
// (KJ, 27 Nov). A player is given speeds only once they own some or first tiptoe; after that they follow the record, so an admin's
// "New player" puts the explorer's own speeds back.
import { AvatarLocomotionSettings, engine } from '@dcl/sdk/ecs'
import { speedsOf, upgradeFactor } from '../../../shared/upgrades'
import { encounter } from '../pace'
import { client } from '../state'
import { tiptoeing } from './photoZone'

let applied = '1|false'

// While tiptoeing (world/photoZone.ts) the walk is quickened, so a walking creature can be caught up with and still not be startled.
function update() {
  const k = upgradeFactor(client.record, 'stride')
  const key = `${k}|${tiptoeing()}`
  if (key === applied) return
  applied = key
  const speeds = speedsOf(client.record)
  if (tiptoeing()) speeds.walkSpeed = Math.max(speeds.walkSpeed, encounter.tiptoeWalkMps)
  AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, speeds)
}

export function initStride() {
  engine.addSystem(update)
}
