// Photo-first phase 1: step tracking.
import { describe, expect, it } from '@jest/globals'
import { FUNNEL_STEPS, isClientStep, markSteps, stepsOf } from '../shared/funnel'
import { funnelFromCsv, funnelToCsv, FunnelRow, upsert } from '../src/server/funnelLog'
import { newRecord } from '../src/server/state/rules'

const NOW = Date.UTC(2026, 10, 27, 12)

describe('step tracking', () => {
  it('a new record starts its funnel; each step is noted once, as seconds since arrival', () => {
    const rec = newRecord('0xaaa', NOW)
    expect(rec.funnel).toEqual({ arrived: 0 })
    expect(markSteps(rec, ['photo', 'logged'], NOW + 61_400)).toEqual(['photo', 'logged'])
    expect(markSteps(rec, ['photo'], NOW + 90_000)).toEqual([])
    expect(rec.funnel?.photo).toBe(61)
  })

  it('a record from before tracking is never tracked', () => {
    const rec = newRecord('0xaaa', NOW)
    delete rec.funnel
    expect(markSteps(rec, ['photo'], NOW)).toEqual([])
    expect(rec.funnel).toBeUndefined()
  })

  it('reads steps from game events and takes only screen-side steps from a client', () => {
    const e = (verb: 'sketch' | 'tame' | 'claim') => ({ verb, creature: 'bigfoot', count: 1, weightKg: null })
    expect(stepsOf([e('sketch'), e('claim'), e('tame')])).toEqual(['photo', 'friend'])
    expect(isClientStep('creature_seen')).toBe(true)
    expect(isClientStep('friend')).toBe(false)
  })

  it('keeps one sheet row per scholar and arrival, and survives the round trip', () => {
    const row: FunnelRow = { address: '0xaaa', arrivedAt: NOW, guest: false, admin: true, steps: { arrived: 0, photo: 61 } }
    const rows: FunnelRow[] = []
    upsert(rows, row)
    upsert(rows, { ...row, steps: { ...row.steps, friend: 200 } })
    upsert(rows, { ...row, arrivedAt: NOW + 1000, steps: { arrived: 0 } })
    expect(rows.length).toBe(2)
    expect(funnelFromCsv(funnelToCsv(rows))).toEqual(rows)
    expect(funnelToCsv(rows).split('\n')[0]).toContain(FUNNEL_STEPS.join(','))
  })
})
