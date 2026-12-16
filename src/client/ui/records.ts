// The Academy's records (V1 phase 4d): the Book of Firsts.
import { chapters, Chapter } from '../../../shared/firsts'
import { client } from '../state'
import { Node } from './dialogue'

const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
function line({ key, label }: Chapter['entries'][number]): string {
  const f = client.firsts[key]
  if (!f) return `${label}: waiting for a name`
  return `${label}: ${f.name ?? 'unknown scholar'}, ${f.kg ? `${Math.round(f.kg)} kg` : day(f.at)}`
}

// A chapter a few entries to a page; after the last page, back to the contents.
const PER_PAGE = 4
function chapterPage(c: Chapter, n: number): Node {
  const rows = c.entries.slice(n * PER_PAGE, (n + 1) * PER_PAGE)
  return { text: rows.map(line).join('\n'), next: () => ((n + 1) * PER_PAGE < c.entries.length ? chapterPage(c, n + 1) : firstsNode()) }
}

export function firstsNode(): Node {
  return {
    text: 'Who was first? Names still to be written are waiting for you.',
    choices: chapters.map((c) => ({ label: `${c.name}  ·  ${c.entries.filter((e) => client.firsts[e.key]).length}/${c.entries.length}`, go: () => chapterPage(c, 0) }))
  }
}
