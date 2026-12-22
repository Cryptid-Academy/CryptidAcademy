import { describe, expect, it } from '@jest/globals'
import { newRecord } from '../src/server/state/rules'
import ranksJson from '../shared/data/ranks.json'
import { nextRankTitle, rankIndex, rankTitle, scholarPoints, toNextRank } from '../shared/ranks'

describe('ranks', () => {
  it('ignores cutscene stamps (they once held timestamps and made everyone a Dean of Cryptids)', () => {
    const rec = newRecord('0xabc', 1)
    const base = scholarPoints(rec)
    rec.stamps = { 'scene:g04_bait': 1_700_000_000_000 }
    expect(scholarPoints(rec)).toBe(base)
    expect(rankIndex(rec)).toBe(0)
  })
  it('goes on after Dean of Cryptids, and every title is its own', () => {
    const rec = newRecord('0xabc', 1)
    rec.creatures.bigfoot.sightings = 550
    expect([rankTitle(rec), nextRankTitle(rec), toNextRank(rec)]).toEqual(['Dean of Cryptids', 'Provost', 300])
    rec.creatures.bigfoot.sightings = 3000
    expect([rankTitle(rec), nextRankTitle(rec)]).toEqual(['Legend of the Academy', null])
    const titles = ranksJson.ranks.map((r) => r.title)
    expect(new Set(titles).size).toBe(titles.length) // creatures, wilds and the Book of Firsts look ranks up by title
  })
})
