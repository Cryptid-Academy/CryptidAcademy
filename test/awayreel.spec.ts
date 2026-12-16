// The away reel (client/awayReel.ts): says what already happened, nothing more, and only after an hour or more away.
import { describe, expect, it, jest } from '@jest/globals'
jest.mock('@dcl/sdk/ecs', () => ({ engine: { addSystem: () => undefined } }))
jest.mock('../src/client/ui/titlecard', () => ({ showTitleCard: () => undefined }))
jest.mock('../src/client/state', () => ({ serverNow: () => Date.now() }))
import { newRecord } from '../src/server/state/rules'
import { awayCards } from '../src/client/awayReel'
import { READY_S } from '../shared/stakeout'

const NOW = Date.UTC(2026, 10, 25, 12)
const H = 3_600_000
function rec() {
  const r = newRecord('0xaway', NOW - 10 * H)
  r.lastAway = { since: NOW - 5 * H, at: NOW }
  return r
}
describe('away reel', () => {
  it('is empty when there is nothing to say, or the player was gone under an hour', () => {
    expect(awayCards(rec(), NOW)).toEqual([])
    const r = rec()
    r.lastAway = { since: NOW - 0.5 * H, at: NOW }
    r.dish = { spot: 0, baitId: 'bait_bigfoot', at: NOW - 3 * H }
    expect(awayCards(r, NOW)).toEqual([])
  })
  it('reports a finished stakeout, behind one header, and never more than three cards', () => {
    const r = rec()
    r.dish = { spot: 0, baitId: 'bait_bigfoot', at: NOW - (READY_S + 100) * 1000 }
    const cards = awayCards(r, NOW)
    expect(cards[0].title).toBe('WHILE YOU WERE AWAY')
    expect(cards.map((c) => c.title)).toContain('A VISITOR CAME')
    expect(cards.length).toBeLessThanOrEqual(3)
  })
})
