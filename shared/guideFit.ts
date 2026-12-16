// Fits the field guide's creature page to the screen. Its pictures have fixed pixel sizes, and on a small desktop window three ticks and
// five foods were wider than their column: cut off, with a scrollbar (KJ, 1 Dec). Only widths shrink, never the reading text, except the
// ticks' own labels, which must stay on one line inside a narrower tick. Pure: tested.
export type GuideSizes = { photo: number; tickW: number; tickName: number; slotW: number; moreW: number; polaroid: number; gap: number }

// The creature page's columns, as shares of the page (client/ui/guide.tsx).
export const PHOTO_SHARE = 0.34
export const FACTS_SHARE = 0.64
export const TICKS = 3
export const FOOD_SLOTS = 5 // four foods tried and the one still to try
const ALBUM_ROW = 5

export function fitGuide<T extends GuideSizes>(s: T, pageW: number): T {
  const facts = Math.floor(pageW * FACTS_SHARE)
  const tickW = Math.min(s.tickW, Math.floor(facts / TICKS) - s.gap * 2)
  return {
    ...s,
    photo: Math.min(s.photo, Math.floor(pageW * PHOTO_SHARE)),
    tickW,
    tickName: Math.min(s.tickName, Math.floor(tickW / 8)), // "Favourite food": 14 letters, each about half the size wide
    slotW: Math.min(s.slotW, Math.floor(facts / FOOD_SLOTS) - s.gap * 2),
    moreW: Math.min(s.moreW, Math.floor(facts / 2) - s.gap * 2),
    polaroid: Math.min(s.polaroid, Math.floor(pageW / ALBUM_ROW) - s.gap * 2)
  }
}
