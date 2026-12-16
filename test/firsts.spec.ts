// The Book of Firsts (KJ, 14 Dec).
import { describe, expect, it } from '@jest/globals'
import { chapters, claimFirsts, strikeFirsts, Book } from '../shared/firsts'
import { newWorldRecord, normaliseWorldRecord } from '../src/server/spawns/spawns'
import { PlayerRecord } from '../shared/types'

const scholar = (address: string, kg: number) =>
  ({ address, guineas: 0, creatures: { bigfoot: { state: 'tamed', sightings: 1, bestWeightKg: kg, raritiesTamed: ['gilded'] } }, residents: [{ id: 'r', creature: 'bigfoot', rarity: 'gilded', weightKg: kg, mutation: 'moonlit' }] }) as unknown as PlayerRecord

describe('the Book of Firsts', () => {
  it('writes the first name, keeps it, and passes a heaviest record on', () => {
    const book: Book = {}
    const first = claimFirsts(book, scholar('a', 100), 'Ada', 1)
    expect(first).toEqual(expect.arrayContaining(['bigfoot', 'bigfoot:gilded', 'look:bigfoot:moonlit', 'heavy:bigfoot']))
    expect(claimFirsts(book, scholar('a', 120), 'Ada', 2)).toEqual([])
    expect(claimFirsts(book, scholar('b', 150), 'Bea', 3)).toEqual(['heavy:bigfoot'])
    expect([book.bigfoot.name, book['heavy:bigfoot'].name, book['heavy:bigfoot'].kg]).toEqual(['Ada', 'Bea', 150])
  })
  it('strikes names out, and every entry it can write is listed in a chapter', () => {
    const book: Book = {}
    const keys = claimFirsts(book, scholar('a', 100), 'Ada', 1)
    const listed = chapters.flatMap((c) => c.entries.map((e) => e.key))
    for (const k of keys) expect(listed).toContain(k)
    expect(strikeFirsts(book, (x) => x === 'a')).toBe(true)
    expect(book).toEqual({})
  })
  it('strikes a name as well as an address', () => {
    const book: Book = {}
    claimFirsts(book, scholar('b', 100), 'Drake Dawnblade', 1)
    expect(strikeFirsts(book, (_a, n) => n === 'Drake Dawnblade')).toBe(true)
    expect(book).toEqual({})
  })
})

describe('an older world record', () => {
  it('loads without a book', () => {
    const rec = newWorldRecord()
    delete rec.firsts
    normaliseWorldRecord(rec)
    expect(rec.firsts ?? {}).toEqual({})
  })
})
