// The Sanctuary album (shared/album.ts): polaroids of your own residents.
import { describe, expect, it } from '@jest/globals'
import { existsSync } from 'fs'
import { albumCreatures, albumLooks, albumSrc, albumStars, looksOf } from '../shared/album'
import { applyIntent, createWorld, newRecord, startOver } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 27, 12)
const withResident = () => {
  const rec = newRecord('0xabc', NOW)
  rec.residents = [{ id: 'r1', creature: 'bigfoot', rarity: 'normal', weightKg: 200, mutation: 'moonlit', keptAt: NOW } as never]
  return rec
}
const snap = (rec: ReturnType<typeof newRecord>, residentId: string, stars: number) => applyIntent(rec, { type: 'snap', residentId, stars }, createWorld(), NOW, null)

describe('album', () => {
  it('has a picture for every creature and look', () => {
    for (const c of albumCreatures) for (const l of albumLooks) expect(existsSync(albumSrc(c.id, l.id))).toBe(true)
  })

  it('keeps the best stars for a look, and pays nothing', () => {
    const rec = withResident()
    expect(snap(rec, 'r1', 2).ok).toBe(true)
    snap(rec, 'r1', 1)
    expect(albumStars(rec, 'bigfoot', 'moonlit')).toBe(2)
    snap(rec, 'r1', 99)
    expect(albumStars(rec, 'bigfoot', 'moonlit')).toBe(3)
    expect(rec.guineas).toBe(0)
    expect(albumStars(rec, 'bigfoot', 'normal')).toBe(0)
  })

  it('only photographs your own residents, and a new player starts with a blank album', () => {
    const rec = withResident()
    expect(snap(rec, 'someone-else', 3).ok).toBe(false)
    expect(rec.album).toBeUndefined()
    snap(rec, 'r1', 3)
    startOver(rec, NOW)
    expect(rec.album).toBeUndefined()
  })

  it('shows what the creature visibly wears', () => {
    expect(looksOf({ rarity: 'normal' })).toEqual(['normal'])
    expect(looksOf({ rarity: 'gilded', mutation: 'frost' })).toEqual(['gilded'])
    expect(looksOf({ rarity: 'gilded', mutation: 'giant' })).toEqual(['gilded', 'giant'])
    expect(looksOf({ rarity: 'normal', mutation: 'wee' })).toEqual(['wee'])
  })
})
