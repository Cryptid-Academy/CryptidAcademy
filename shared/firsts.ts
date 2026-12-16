// The Book of Firsts (KJ, 14 Dec: "extend it to cover mutations and everything we can think of, so lots of players can get on the
// list over time"). Everything is read from the player's own record, so a new entry needs no new event. One name per entry, held
// for good, except the heaviest records, which pass to whoever beats them. Admins are never written in (and are struck out).
import { albumCreatures } from './album'
import dropJson from './data/drop.json'
import ranksJson from './data/ranks.json'
import sanctuaryJson from './data/sanctuary.json'
import { posesOf, printsOf } from './photos'
import { rankIndex } from './ranks'
import { rarityWord } from './rarity'
import { FirstRecord, PlayerRecord } from './types'

export type Book = Record<string, FirstRecord>
export type Entry = { key: string; label: string }
export type Chapter = { name: string; entries: Entry[] }

const RARE = ['gilded', 'iridescent'] as const
const ranks = (ranksJson as unknown as { ranks: { title: string }[] }).ranks
const looks = (sanctuaryJson as unknown as { mutations: { id: string; name: string }[] }).mutations
const pieces = (dropJson as unknown as { pieces: { id: string; name: string }[] }).pieces
const cap = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`
const heavyKey = (id: string) => `heavy:${id}`
const conditions = [['night', 'at night'], ['fog', 'in fog'], ['rain', 'in rain']] as const

export const chapters: Chapter[] = [
  { name: 'Friends made', entries: albumCreatures.flatMap((c) => [{ key: c.id, label: c.name }, ...RARE.map((r) => ({ key: `${c.id}:${r}`, label: `${cap(rarityWord(r))} ${c.name}` }))]) },
  { name: 'New looks', entries: albumCreatures.flatMap((c) => looks.map((m) => ({ key: `look:${c.id}:${m.id}`, label: `${m.name} ${c.name}` }))) },
  { name: 'Photographs', entries: albumCreatures.flatMap((c) => posesOf(c.id).map((p) => ({ key: `photo:${c.id}:${p.id}`, label: `${c.name}, ${p.name.toLowerCase()}` }))) },
  { name: 'Sightings', entries: albumCreatures.flatMap((c) => conditions.map(([id, words]) => ({ key: `seen:${c.id}:${id}`, label: `${c.name} ${words}` }))) },
  { name: 'Ranks', entries: ranks.slice(1).map((r) => ({ key: `rank:${r.title}`, label: r.title })) },
  {
    name: 'Records',
    entries: [
      ...albumCreatures.map((c) => ({ key: heavyKey(c.id), label: `Heaviest ${c.name}` })),
      ...albumCreatures.map((c) => ({ key: `poses:${c.id}`, label: `Every ${c.name} photograph` })),
      ...pieces.map((p) => ({ key: `piece:${p.id}`, label: p.name }))
    ]
  }
]

// The entries this record has earned (the heaviest ones apart, which compare).
function earned(rec: PlayerRecord): string[] {
  const keys: string[] = []
  for (const c of albumCreatures) {
    const tamed = rec.creatures[c.id]?.raritiesTamed ?? []
    if (tamed.length > 0) keys.push(c.id)
    for (const r of RARE) if (tamed.includes(r)) keys.push(`${c.id}:${r}`)
    for (const home of rec.residents ?? []) if (home.creature === c.id && home.mutation) keys.push(`look:${c.id}:${home.mutation}`)
    const poses = posesOf(c.id)
    const taken = poses.filter((p) => printsOf(rec, c.id).some((x) => x.pose === p.id))
    for (const p of taken) keys.push(`photo:${c.id}:${p.id}`)
    if (poses.length > 0 && taken.length === poses.length) keys.push(`poses:${c.id}`)
    for (const [id] of conditions) if (rec.creatures[c.id]?.seenWhen?.includes(id)) keys.push(`seen:${c.id}:${id}`)
  }
  for (let i = 1; i <= rankIndex(rec); i++) keys.push(`rank:${ranks[i].title}`)
  for (const p of pieces) if (rec.wearables?.[p.id]) keys.push(`piece:${p.id}`)
  return keys
}

// Writes this player into every entry they have earned and nobody holds. Returns the keys that are newly theirs.
export function claimFirsts(book: Book, rec: PlayerRecord, name: string, now: number): string[] {
  const fresh = earned(rec).filter((k, i, all) => !book[k] && all.indexOf(k) === i)
  for (const key of fresh) book[key] = { name, address: rec.address, at: now }
  for (const c of albumCreatures) {
    const kg = rec.creatures[c.id]?.bestWeightKg ?? 0
    const held = book[heavyKey(c.id)]
    if (kg <= (held?.kg ?? 0)) continue
    if (held?.address !== rec.address) fresh.push(heavyKey(c.id)) // beating your own record is not news
    book[heavyKey(c.id)] = { name, address: rec.address, at: now, kg }
  }
  return fresh
}

// Strikes out entries held by anyone `gone` says yes to. True when the book changed.
export function strikeFirsts(book: Book, gone: (address: string, name: string | null) => boolean): boolean {
  const out = Object.keys(book).filter((k) => gone(book[k].address, book[k].name))
  for (const k of out) delete book[k]
  return out.length > 0
}

export const entryLabel = (key: string) => chapters.flatMap((c) => c.entries).find((e) => e.key === key)?.label ?? key
