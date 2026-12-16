// The tiptoe's numbers must let a player reach the camera without startling anything.
import { describe, expect, it } from '@jest/globals'
import creaturesJson from '../shared/data/creatures.json'
import encounter from '../shared/data/encounter.json'
import research from '../shared/data/research.json'

describe('the tiptoe zone', () => {
  it('begins before a creature can notice, and before the camera reaches', () => {
    expect(encounter.tiptoeRadiusM).toBeGreaterThan(encounter.alertRadiusM)
    expect(encounter.alertRadiusM).toBeGreaterThan(research.sketchRangeM)
    // the grace is longer than the window the player's pace is measured over, so the jog on the way in is forgotten
    expect(encounter.startleGraceMs).toBeGreaterThan(encounter.speedWindowS * 1000)
  })
  it('is slow enough not to startle and quick enough to catch every creature', () => {
    expect(encounter.tiptoeWalkMps).toBeLessThan(encounter.creepMaxSpeed)
    for (const c of creaturesJson as unknown as { walkSpeed: number }[]) expect(encounter.tiptoeWalkMps).toBeGreaterThan(c.walkSpeed)
  })
})
