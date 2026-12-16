// The stage (KJ, 14 Dec: "make sure npcs cant walk through any of the tea or dialogue cutscenes"): the ground a camera shot or
// a conversation takes place on. Anything that walks asks offStage() where it may stand, and goes round.
import { engine, Transform } from '@dcl/sdk/ecs'
import { outOfCircle } from '../../shared/ground'
import { talkAt } from './ui/dialogue'

type Circle = { x: number; z: number; r: number }
const AROUND_M = 2.5 // beyond the two talking: the camera behind you looks across this

let shot: Circle | null = null
export const setShot = (c: Circle | null) => void (shot = c)

function stage(): Circle | null {
  if (shot) return shot
  const at = talkAt()
  const me = at && Transform.getOrNull(engine.PlayerEntity)?.position
  return at && me ? { x: (at.x + me.x) / 2, z: (at.z + me.z) / 2, r: Math.hypot(at.x - me.x, at.z - me.z) / 2 + AROUND_M } : null
}

export function offStage(x: number, z: number): { x: number; z: number } {
  const c = stage()
  return c ? outOfCircle(x, z, c) : { x, z }
}
