// A finished copy must never be written to while it still says `playing`: the explorer would start it again.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { AudioSource, engine } from '@dcl/sdk/ecs'
import { copyStarted, setCopyVolume } from '../src/client/loopCopies'
import ambienceJson from '../shared/data/ambience.json'
import { AmbienceConfig } from '../shared/types'

// The test runner cannot read the SDK's module build; its CommonJS twin is the same code.
jest.mock('@dcl/sdk/ecs', () => jest.requireActual('@dcl/ecs/dist-cjs'))

const cfg = ambienceJson as unknown as AmbienceConfig

describe('overlapped loop copies', () => {
  let now = 1000
  beforeEach(() => void jest.spyOn(Date, 'now').mockImplementation(() => now))
  afterEach(() => void jest.restoreAllMocks())

  it('follows the volume while the clip runs, then switches off and stays untouched', () => {
    const e = engine.addEntity()
    AudioSource.create(e, { audioClipUrl: 'x.mp3', playing: true, volume: 0.1 })
    copyStarted(e, 32, 1)
    setCopyVolume(e, 0.2)
    expect(AudioSource.get(e).volume).toBeCloseTo(0.2)
    now += 32_000
    setCopyVolume(e, 0.3)
    expect(AudioSource.get(e).playing).toBe(false)
    setCopyVolume(e, 0.4)
    expect(AudioSource.get(e).volume).toBeCloseTo(0.2)
  })

  it('knows the length of every looped file', () => {
    const looped = [...cfg.score.tracks.map((t) => t.src), ...cfg.beds, cfg.dust.src]
    for (const src of looped) expect(cfg.clipSeconds[src]).toBeGreaterThan(0)
  })
})
