// The community vote: who is asked, what may be answered, and the sheet that keeps every answer.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import { catalogue } from '../shared/rumours'
import { ONBOARDING_LAST } from '../shared/goals'
import { addVoice, askedPrefix, rareKinds, REPORT_MOST, VOICES_KEPT, voteAllows, voteConfig, voteDue, voteReport, wasAsked } from '../shared/vote'
import { newRecord } from '../src/server/state/rules'
import { appendVotes, VoteRow } from '../src/server/voteLog'
import { CreatureDef, VoteVoice } from '../shared/types'

const friendOfAll = () => {
  const rec = newRecord('0xv', 0)
  rec.goals = { done: [ONBOARDING_LAST], progress: null }
  for (const c of catalogue) rec.creatures[c.id].state = c.id === 'mothman' ? 'befriended' : 'tamed'
  return rec
}

describe('community vote', () => {
  it('candidates are real rumoured creatures', () => {
    const defs = creaturesJson as unknown as CreatureDef[]
    for (const id of voteConfig.candidates) expect(defs.find((c) => c.id === id)?.rumoured).toBe(true)
  })
  it('asks only once every creature is befriended, once per round', () => {
    const rec = friendOfAll()
    rec.creatures.mothman.state = 'identified'
    expect(voteDue(rec)).toBe(false)
    rec.creatures.mothman.state = 'tamed'
    expect(voteDue(rec)).toBe(true)
    rec.vote = { round: voteConfig.round, creature: '', want: 'no' }
    expect(voteDue(rec)).toBe(false)
    rec.vote = { round: voteConfig.round - 1, creature: voteConfig.candidates[0] }
    expect(voteDue(rec)).toBe(true) // a new round asks everyone again
  })
  it('takes a candidate with yes or perhaps, and none with no', () => {
    const rec = friendOfAll()
    const c = voteConfig.candidates[0]
    expect(voteAllows(rec, 'yes', c)).toBe(true)
    expect(voteAllows(rec, 'perhaps', c)).toBe(true)
    expect(voteAllows(rec, 'no', '')).toBe(true)
    expect(voteAllows(rec, 'no', c)).toBe(false)
    expect(voteAllows(rec, 'yes', '')).toBe(false)
    expect(voteAllows(rec, 'yes', 'bigfoot')).toBe(false)
    expect(voteAllows(rec, 'maybe', c)).toBe(false)
  })
  it('remembers that a scholar was asked', () => {
    const rec = friendOfAll()
    expect(wasAsked(rec)).toBe(false)
    rec.stamps = { [`${askedPrefix()}2026-12-01`]: 1 }
    expect(wasAsked(rec)).toBe(true)
  })
  it('only ever adds to the vote sheet', () => {
    const row: VoteRow = { at: 0, round: 2, address: '0xv', event: 'asked', creature: '', visitDays: 2, goalsDone: 20, guest: false, admin: false, name: 'Ada' }
    const first = appendVotes(null, [row])
    const both = appendVotes(first, [{ ...row, event: 'yes', creature: 'woodwose' }])
    expect(both.startsWith(first)).toBe(true)
    expect(both.trim().split('\n')).toHaveLength(3)
    expect(both).toContain(',yes,woodwose,2,20,false,false,Ada')
  })
  it('adds the name column to an older sheet without touching its rows', () => {
    const old = 'atUtc,round,address,event,creature,visitDays,goalsDone,isGuest,isAdmin\n2026-12-01T00:00:00.000Z,2,0xv,asked,,2,20,false,false\n'
    const next = appendVotes(old, [{ at: 0, round: 3, address: '0xv', event: 'yes', creature: 'woodwose', visitDays: 2, goalsDone: 20, guest: false, admin: false, name: '=A,"b"\n' }])
    const lines = next.trim().split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0].endsWith(',isAdmin,name')).toBe(true)
    expect(lines[1]).toBe(old.split('\n')[1])
    expect(lines[2].endsWith(',false,false,A b')).toBe(true)
  })
  it('shows the rare kinds until every one is befriended', () => {
    const rec = friendOfAll()
    expect(rareKinds(rec).map((k) => k.found)).toEqual(catalogue.flatMap(() => [false, false]))
    rec.creatures.bigfoot.raritiesTamed = ['gilded']
    expect(rareKinds(rec).filter((k) => k.found)).toHaveLength(1)
    rec.creatures.bigfoot.raritiesTamed = ['gilded', 'iridescent']
    rec.creatures.mothman.raritiesTamed = ['gilded', 'iridescent']
    expect(rareKinds(rec)).toEqual([])
  })
  it('keeps one answer per scholar and reports the newest first', () => {
    const voice = (address: string, want: VoteVoice['want']): VoteVoice => ({ address, name: address, want, creature: '', admin: false, at: 0 })
    const changed = addVoice(addVoice([voice('a', 'yes'), voice('b', 'no')], voice('c', 'perhaps')), voice('a', 'no'))
    expect(changed.map((v) => `${v.address}:${v.want}`)).toEqual(['b:no', 'c:perhaps', 'a:no'])
    expect(voteReport('', changed).voices[0].name).toBe('a')
    let many: VoteVoice[] = []
    for (let i = 0; i < VOICES_KEPT + 5; i++) many = addVoice(many, voice(`w${i}`, 'yes'))
    expect(many).toHaveLength(VOICES_KEPT)
    const report = voteReport('', many)
    expect(report.voices).toHaveLength(REPORT_MOST)
    expect(report.earlier).toBe(VOICES_KEPT - REPORT_MOST)
  })
})
