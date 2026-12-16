// The HUD is rebuilt only as often as it changes. React-ECS draws every layer again on every frame, which was the largest single script cost
// (1 Dec: about a third). A layer that hands back the very same tree as last time is skipped whole. So a still screen is rebuilt a few times a
// second, and anything moving says so while it draws (lively). No imports here: every part of the UI may call it.

const STILL_MS = 100
let want = STILL_MS
let stamp = 0

// Something on screen is moving: build again within `ms` (0 = next frame). Call it while drawing the moving thing.
export const lively = (ms = 0) => void (want = Math.min(want, ms))
// Something happened (a tap, a notice, news from the server): every layer is rebuilt on the next frame.
export const redraw = () => void stamp++

// A layer drawn by `draw`. mode: the screen's state; a change rebuilds at once. always: states that are drawn every frame.
export function paced<T>(draw: () => T, mode: () => string, always: (m: string) => boolean): () => T {
  let tree: T
  let at = 0
  let every = 0
  let seen = -1
  let was = ''
  return () => {
    const now = Date.now()
    const m = mode()
    if (m !== was || seen !== stamp || now - at >= every || always(m)) {
      want = STILL_MS
      tree = draw()
      every = want
      at = now
      seen = stamp
      was = m
    }
    return tree
  }
}
