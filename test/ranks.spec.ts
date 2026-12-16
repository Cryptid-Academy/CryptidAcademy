import { describe, expect, it } from '@jest/globals'
import { newRecord } from '../src/server/state/rules'
import { rankIndex, scholarPoints } from '../shared/ranks'

describe('ranks', () => {
  it('ignores cutscene stamps (they once held timestamps and made everyone a Dean of Cryptids)', () => {
    const rec = newRecord('0xabc', 1)
    const base = scholarPoints(rec)
    rec.stamps = { 'scene:g04_bait': 1_700_000_000_000 }
    expect(scholarPoints(rec)).toBe(base)
    expect(rankIndex(rec)).toBe(0)
  })
})
