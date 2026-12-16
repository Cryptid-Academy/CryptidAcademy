// Keeps the creature a scholar is working with standing still (KJ, 25 Nov: it walked off mid-offer and the server refused for distance). The
// server holds it for a few seconds per request (shared/motion.ts holds); this asks again while the interaction runs and lets go at the end.
// The local hook (creatures.ts) applies the hold at once, so it does not take a step while the message travels.
import { engine } from '@dcl/sdk/ecs'
import { room } from '../../shared/messages'

const REASK_MS = 8000
let held: string | null = null
let sentAt = 0
let local: ((spawnId: string, on: boolean) => void) | null = null

export const onLocalHold = (f: (spawnId: string, on: boolean) => void) => (local = f)

export function holdCreature(spawnId: string) {
  if (held === spawnId) return
  if (held) releaseCreature()
  held = spawnId
  sentAt = Date.now()
  room.send('hold', { spawnId, on: true })
  local?.(spawnId, true)
}

export function releaseCreature() {
  if (!held) return
  const id = held
  held = null
  room.send('hold', { spawnId: id, on: false })
  local?.(id, false)
}

function reask() {
  if (held && Date.now() - sentAt >= REASK_MS) {
    sentAt = Date.now()
    room.send('hold', { spawnId: held, on: true })
  }
}
export const initHold = () => engine.addSystem(reask)
