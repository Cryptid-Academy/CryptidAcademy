// The first minute (V1 phase 2, a cutscene): right after the opening, before the first goal, something far too big walks right past the
// player (closePass.tsx, KJ, 27 Nov), and the Librarian asks about it. Once per scholar (stamp scene:first_minute), only for someone with
// no goal done. intro.ts runs it (scuttleScene); this file owns the rule and the lines.
import { client } from './state'
import { keeperAt, Node } from './ui/dialogue'

export const FIRST_MINUTE_ID = 'first_minute'
export const FIRST_MINUTE_DELAY_MS = 8000 // after the camera is handed back and the cover has lifted: 2.2 s read as one camera glitch, two fades back to back (KJ, 24 Nov), so the player gets a real breath of control first

export function firstMinuteDue(): boolean {
  const rec = client.record
  return !!rec && (rec.goals?.done.length ?? 0) === 0 && (rec.stamps?.[`scene:${FIRST_MINUTE_ID}`] ?? 0) === 0
}

export function quillNode(): { who: string; first: Node } {
  const k = keeperAt('library')
  const who = k?.name ?? 'The Librarian'
  const second: Node = { who, text: 'Bring me whatever it leaves behind: a footprint, a tuft of hair. Off you go!' }
  return { who, first: { who, text: "Something just walked past you. Didn't it?", next: () => ({ who, text: 'That was no deer. The Dean was looking for creatures like that when she disappeared.', next: () => second }) } }
}
