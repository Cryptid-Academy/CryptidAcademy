// Scene emotes, ported from Clean the Club (src/client/emoteManager.ts, src/client/preload.ts).
// Every emote RPC is fire-and-forget, and an unhandled rejection or synchronous throw inside a pointer callback
// kills the whole scene; the mobile explorer can do both after an app suspend. So every call is caught both ways.
import { AssetLoad, engine, Entity } from '@dcl/sdk/ecs'
import { stopEmote, triggerEmote, triggerSceneEmote } from '~system/RestrictedActions'
import { MAX_HEARTS } from '../../shared/health'
import { drinkMs } from '../../shared/tea'
import sitJson from '../../shared/data/sit.json'

const PICKUP_EMOTE_SRC = 'assets/scene/Emotes/PickUp_Anim_emote.glb'
const PICKUP_EMOTE_S = 1.5 // clip length, as in CTC's PICKUP_EMOTE_MS
const KNOCKDOWN_EMOTE_SRC = 'assets/scene/Emotes/KnockDown_emote.glb' // tools/knockdown_emote.py
const KNOCKDOWN_EMOTE_S = 2.3
export const TEA_CUP_SRC = 'assets/scene/Models/TeaCup.glb' // the cup in her hands (world/tea.ts), the same shape as the emote's prop
const teaEmoteSrc = (sips: number) => `assets/scene/Emotes/Tea${sips}_emote.glb` // tools/tea_emote.py: one clip per number of sips
const EMOTES = [PICKUP_EMOTE_SRC, KNOCKDOWN_EMOTE_SRC, sitJson.kinds.floor.src, ...Array.from({ length: MAX_HEARTS }, (_, i) => teaEmoteSrc(i + 1))]

function fireEmote(src: string) {
  try {
    triggerSceneEmote({ src, loop: false }).catch((e) => console.log('[EMOTE] trigger failed:', e))
  } catch (e) {
    console.log('[EMOTE] trigger threw synchronously:', e)
  }
}

// Sitting (world/furniture.ts) holds until the player moves, so it loops and nothing stops it.
export function playSitEmote(src: string) {
  engine.removeSystem(stopWhenDone)
  try {
    triggerSceneEmote({ src, loop: true }).catch((e) => console.log('[EMOTE] sit failed:', e))
  } catch (e) {
    console.log('[EMOTE] sit threw synchronously:', e)
  }
}

function fireStop() {
  try {
    stopEmote({}).catch((e) => console.log('[EMOTE] stop failed:', e))
  } catch (e) {
    console.log('[EMOTE] stop threw synchronously:', e)
  }
}

// A one-shot, stopped after the clip as CTC does. A second one restarts the clip and the timer.
let stopIn = 0
function stopWhenDone(dt: number) {
  stopIn -= dt
  if (stopIn > 0) return
  engine.removeSystem(stopWhenDone)
  fireStop()
}

function playOnce(src: string, seconds: number) {
  engine.removeSystem(stopWhenDone)
  fireEmote(src)
  stopIn = seconds
  engine.addSystem(stopWhenDone)
}
export const playPickupEmote = () => playOnce(PICKUP_EMOTE_SRC, PICKUP_EMOTE_S)
// A creature's swat: knocked onto your back, and up again.
export const playKnockDownEmote = () => playOnce(KNOCKDOWN_EMOTE_SRC, KNOCKDOWN_EMOTE_S)

// A hot drink: take the cup, a sip for each heart coming back, hand it back.
export const playTeaEmote = (sips: number) => playOnce(teaEmoteSrc(sips), drinkMs(sips) / 1000)

// One of the explorer's built-in avatar emotes ('dance', 'fistpump', 'wave', ...), for companion encounters. Moving
// cancels it, as with every emote.
export function playBuiltInEmote(name: string) {
  engine.removeSystem(stopWhenDone) // a pending pickup stop must not cut this one short
  try {
    triggerEmote({ predefinedEmote: name }).catch((e) => console.log('[EMOTE] built-in failed:', name, e))
  } catch (e) {
    console.log('[EMOTE] built-in threw synchronously:', name, e)
  }
}

// Emote GLBs are not placed in the scene, so without this the first of each pays the full download stall.
// A phone app-switch suspends the client without reloading the scene, and the OS can reclaim the emote meanwhile: the
// pickup then silently stopped stooping until a reload (CTC, emoteManager.ts emoteRewarmOnResume). A long gap
// between frames is the resume signal; asking again forces the re-fetch.
const RESUME_GAP_MS = 5000
let preload: Entity
let lastFrameMs = 0
function rewarmOnResume() {
  const now = Date.now()
  const gap = lastFrameMs === 0 ? 0 : now - lastFrameMs
  lastFrameMs = now
  if (gap < RESUME_GAP_MS) return
  console.log(`[EMOTE] resumed after ${Math.round(gap / 1000)} s: preloading again`)
  AssetLoad.createOrReplace(preload, { assets: [...EMOTES, TEA_CUP_SRC] })
}

export function initEmotes() {
  preload = engine.addEntity()
  AssetLoad.create(preload, { assets: [...EMOTES, TEA_CUP_SRC] })
  engine.addSystem(rewarmOnResume)
}
