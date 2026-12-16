// The Town Board (KJ, 25 Nov): each category ranks the same roster by its own stat; nobody with nothing on a board is listed.
import { describe, expect, it } from '@jest/globals'
import { BOARDS, boardRows, scholarStats } from '../shared/boards'
import { Leader } from '../shared/types'
import { newRecord } from '../src/server/state/rules'

const L = (name: string, points: number, friends?: number, samples?: number): Leader => ({ address: name, name, points, title: 'Novice', friends, samples })
const roster = [L('a', 50, 1, 9), L('b', 40, 3, 2), L('c', 30, 3, 0), L('d', 90), L('e', 10, 0, 4)]
const board = (id: string) => BOARDS.find((b) => b.id === id)!

describe('town board', () => {
  it('ranks each category by its own stat, ties by rank points', () => {
    expect(boardRows(roster, board('rank'), 5).map((l) => l.name)).toEqual(['d', 'a', 'b', 'c', 'e'])
    expect(boardRows(roster, board('friends'), 5).map((l) => l.name)).toEqual(['b', 'c', 'a'])
    expect(boardRows(roster, board('samples'), 5).map((l) => l.name)).toEqual(['a', 'e', 'b'])
  })
  it('leaves out rows without stats (older records) and caps the list', () => {
    expect(boardRows(roster, board('samples'), 2)).toHaveLength(2)
    expect(boardRows([L('x', 5)], board('friends'), 5)).toEqual([])
  })
  it('works stats out from the record', () => {
    const rec = newRecord('0xb', 0)
    rec.identifiedSamples = ['s1', 's2']
    rec.creatures.bigfoot = { ...rec.creatures.bigfoot, state: 'tamed', sightings: 4 }
    const s = scholarStats(rec)
    expect(s.friends).toBe(1)
    expect(s.samples).toBe(2)
    expect(s.notes).toBeGreaterThanOrEqual(4)
  })
})
