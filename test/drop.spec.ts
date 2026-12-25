// The Mothman set (10 Dec): each piece on its own (a milestone plus hours of active play), never another piece.
import { describe, expect, it, jest } from '@jest/globals'
import { drop, hoursPlayed, milestoneMet, pieceById, pieceState, refusalText, taskBar } from '../shared/drop'
import { newRecord } from '../src/server/state/rules'
import { Resident } from '../shared/types'

const H = 3600
const piece = (id: string) => pieceById(id)!

describe('the Mothman set', () => {
  it('has five pieces of one collection, hood and jacket hardest', () => {
    expect(drop.pieces.map((p) => p.id)).toEqual(['boots', 'gloves', 'trousers', 'hood', 'jacket'])
    expect(new Set(drop.pieces.map((p) => p.urn)).size).toBe(5)
    expect(new Set(drop.pieces.map((p) => p.keyVar)).size).toBe(5)
    expect(piece('jacket').hours).toBeGreaterThan(piece('hood').hours)
    expect(piece('jacket').hours).toBeLessThan(15) // players, 22 Dec: 15 h feels long
  })
  it('needs the milestone and the hours, and nothing else', () => {
    const rec = newRecord('0xd', 0)
    rec.creatures.mothman.sightings = 14
    rec.activeS = 2 * H
    expect(pieceState(rec, piece('boots'))).toBe('locked')
    rec.creatures.mothman.sightings = 15
    expect(milestoneMet(rec, piece('boots'))).toBe(true)
    expect(pieceState(rec, piece('boots'))).toBe('ready')
    rec.activeS = 1.9 * H
    expect(hoursPlayed(rec)).toBeCloseTo(1.9)
    expect(pieceState(rec, piece('boots'))).toBe('locked') // not enough hours
  })
  it('a hard piece never waits on an easier one', () => {
    const rec = newRecord('0xd', 0)
    rec.creatures.mothman.raritiesTamed = ['iridescent']
    rec.activeS = 48 * H
    expect(pieceState(rec, piece('jacket'))).toBe('ready')
    expect(pieceState(rec, piece('boots'))).toBe('locked') // no sightings: the jacket did not need them
  })
  it('the gloves want a 3-star photo, the trousers a Mothman resident with its page full', () => {
    const rec = newRecord('0xd', 0)
    rec.research = { mothman: { sketches: 2, photoStars: 2, favourite: 'bait_mothman' } }
    expect(milestoneMet(rec, piece('gloves'))).toBe(false)
    rec.research.mothman.photoStars = 3
    expect(milestoneMet(rec, piece('gloves'))).toBe(true)
    rec.identifiedSamples = ['sample_mothman_feather', 'sample_mothman_dust']
    expect(milestoneMet(rec, piece('trousers'))).toBe(false) // page full, nobody at home
    const resident = (id: string, creature: string): Resident => ({ id, spawnId: id, creature, rarity: 'normal', weightKg: 40, keptAt: 0 })
    rec.residents = [resident('r1', 'bigfoot')]
    expect(milestoneMet(rec, piece('trousers'))).toBe(false)
    rec.residents = [resident('r1', 'bigfoot'), resident('r2', 'mothman')]
    expect(milestoneMet(rec, piece('trousers'))).toBe(true)
    rec.identifiedSamples = ['sample_mothman_feather']
    expect(milestoneMet(rec, piece('trousers'))).toBe(false) // page not full
  })
  it('any 3-star Mothman photograph earns the gloves: a rare one, or one at home (player report, 25 Dec: a full page at 2 stars was stuck)', () => {
    const rec = newRecord('0xd', 0)
    rec.research = { mothman: { sketches: 2, photoStars: 2 } }
    rec.album = { 'bigfoot:normal': 3 }
    expect(milestoneMet(rec, piece('gloves'))).toBe(false)
    rec.album['mothman:wee'] = 3
    expect(milestoneMet(rec, piece('gloves'))).toBe(true)
    rec.album = {}
    rec.research.mothman.prints = [{ pose: 'idle', stars: 3 }]
    expect(milestoneMet(rec, piece('gloves'))).toBe(true)
  })
  it('the gloves bar speaks of stars on one photograph, not of three photographs (player question, 25 Dec)', () => {
    const rec = newRecord('0xd', 0)
    rec.research = { mothman: { sketches: 5, photoStars: 1 } }
    expect(taskBar(rec, piece('gloves'))).toEqual({ fraction: 1 / 3, label: 'Best photo: 1 of 3 stars' })
    rec.research.mothman.photoStars = 3
    expect(taskBar(rec, piece('gloves')).fraction).toBe(1)
  })
  it('a claimed piece stays claimed', () => {
    const rec = newRecord('0xd', 0)
    rec.wearables = { hood: { at: 1, reward: 'r' } }
    expect(pieceState(rec, piece('hood'))).toBe('claimed')
  })
  it('says why a claim was refused, and never "none left" for an unknown reason', () => {
    expect(refusalText('campaign_disabled', 'Mothman Boots')).toBe('Not open yet: Mothman Boots. Try again soon.')
    expect(refusalText('out_of_stock', 'X')).toMatch(/^None left/)
    expect(refusalText('http_500', 'X')).toMatch(/^The tailor could not send it/)
    expect(refusalText(undefined, 'X')).toMatch(/^The tailor/)
  })
})

describe('the rank line', () => {
  it('fills toward the next title and says how to rise', () => {
    const { rankProgress, nextRankTitle, howToRise } = jest.requireActual<typeof import('../shared/ranks')>('../shared/ranks')
    const rec = newRecord('0xd', 0)
    expect(rankProgress(rec)).toBe(0)
    expect(nextRankTitle(rec)).toBe('Apprentice')
    rec.creatures.mothman.sightings = 7
    expect(rankProgress(rec)).toBeCloseTo(7 / 15)
    expect(howToRise()).toMatch(/^\n•  \+1  each sighting\n/)
  })
})
