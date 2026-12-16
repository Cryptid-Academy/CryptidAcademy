import { describe, expect, it } from '@jest/globals'
import { FACTS_SHARE, fitGuide, FOOD_SLOTS, PHOTO_SHARE, TICKS } from '../shared/guideFit'

// The desktop sizes at the ordinary UI size (1.15 of client/ui/guide.tsx).
const desktop = { photo: 334, tickW: 253, tickName: 23, slotW: 136, moreW: 265, polaroid: 173, gap: 7 }

describe('the field guide fits the window', () => {
  it('leaves a wide screen as designed', () => {
    expect(fitGuide(desktop, 1400)).toEqual(desktop)
  })
  it('on a narrow window every row fits its column', () => {
    for (const page of [600, 700, 820, 1000]) {
      const s = fitGuide(desktop, page)
      expect(s.photo).toBeLessThanOrEqual(page * PHOTO_SHARE)
      expect(TICKS * (s.tickW + s.gap * 2)).toBeLessThanOrEqual(page * FACTS_SHARE)
      expect(FOOD_SLOTS * (s.slotW + s.gap * 2)).toBeLessThanOrEqual(page * FACTS_SHARE)
      expect(2 * (s.moreW + s.gap * 2)).toBeLessThanOrEqual(page * FACTS_SHARE)
      expect(5 * (s.polaroid + s.gap * 2)).toBeLessThanOrEqual(page)
    }
  })
})
