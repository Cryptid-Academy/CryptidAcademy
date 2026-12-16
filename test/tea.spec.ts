// The tea-drinking emote (tools/tea_emote.py writes the clips, the cup and shared/data/tea.json together).
import { describe, expect, it } from '@jest/globals'
import { existsSync, readFileSync } from 'fs'
import tea from '../shared/data/tea.json'
import { MAX_HEARTS } from '../shared/health'
import { cupAt, drinkMs } from '../shared/tea'

const glb = (path: string) => {
  const b = readFileSync(path)
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString())
}

describe('the tea emote', () => {
  it('carries the cup as a prop, keyed to the same frames as the drinker, for every number of hearts that can be missing', () => {
    for (let sips = 1; sips <= MAX_HEARTS; sips++) {
      const file = `assets/scene/Emotes/Tea${sips}_emote.glb`
      const g = glb(file)
      // the names the explorers look for
      expect(g.animations.map((a: { name: string }) => a.name)).toEqual([`Tea${sips}_Avatar`, `Tea${sips}_Prop`])
      expect(g.scenes[0].nodes.map((i: number) => g.nodes[i].name)).toContain('Armature_Prop')
      const frames = g.animations.flatMap((a: { samplers: { input: number }[] }) => a.samplers.map((s) => g.accessors[s.input].count))
      expect(new Set(frames).size).toBe(1)
      expect(frames[0]).toBeLessThanOrEqual(300) // the longest an emote may be
      const path = tea.cup[String(sips) as '1']
      expect(path[path.length - 1][0]).toBe(drinkMs(sips))
    }
    expect(existsSync('assets/scene/Models/TeaCup.glb')).toBe(true)
  })
  it('starts and ends the cup in her hands, lifts it to the mouth in the middle of a sip and holds it at the chest between', () => {
    for (const t of [0, drinkMs(1)]) expect([cupAt(1, t).x, cupAt(1, t).y, cupAt(1, t).z]).toEqual(tea.hers)
    const mid = cupAt(1, tea.handMs + tea.sipMs * 0.55)
    const chest = cupAt(1, tea.handMs)
    expect(mid.y).toBeGreaterThan(chest.y + 0.3)
    expect(Math.abs(mid.x)).toBeLessThan(0.1)
  })
})
