// Sounds looped as two overlapping copies (score, wind, dust motes, rain). The explorer calls Play() again on any change to
// an AudioSource whose clip has finished while `playing` is still true (unity-explorer UpdateAudioSourceSystem), so a volume
// write restarted the finished copy from its start, and its next turn then cut it off: sound cutting in and out as the
// player walked to or from the building (KJ, 28 Nov). A copy is switched off just before its clip ends and left alone.
import { AudioSource, Entity } from '@dcl/sdk/ecs'

const TAIL_MS = 250 // off this early: the files' own fades have it near silent by then
const endsAt = new Map<Entity, number>()

// Call when a copy starts. clipSeconds: the file's length; from: how far into it playback begins.
export function copyStarted(e: Entity, clipSeconds: number, pitch = 1, from = 0) {
  endsAt.set(e, Date.now() + ((clipSeconds - from) / pitch) * 1000 - TAIL_MS)
}

// Every frame for each copy: its volume while the clip runs, off once it is over.
export function setCopyVolume(e: Entity, volume: number) {
  const a = AudioSource.getOrNull(e)
  if (!a) return
  if (Date.now() >= (endsAt.get(e) ?? Infinity)) {
    if (a.playing) AudioSource.getMutable(e).playing = false
  } else if (Math.abs((a.volume ?? 0) - volume) > 0.002) AudioSource.getMutable(e).volume = volume
}
