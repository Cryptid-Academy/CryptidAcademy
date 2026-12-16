// The one thing to do next for a creature (the gold line on its field guide page, KJ, 30 Nov): sample, photograph and favourite food first
// (the three ticks), then the rest of its page, then its golden and iridescent kinds.
import itemsJson from './data/items.json'
import { CreatureId, ItemDef, PlayerRecord } from './types'
import { rarityWord } from './rarity'
import { pageFill, researchConfig, tierBait, tierStep } from './research'
import creaturesJson from './data/creatures.json'

const items = itemsJson as unknown as ItemDef[]
const creatures = creaturesJson as unknown as { id: string; sampleIds: string[] }[]

export function nextStep(rec: PlayerRecord | null, creature: CreatureId): string {
  const f = pageFill(rec, creature)
  if (f.samples === 0) return 'Next: hand in a sample'
  if (f.sketches === 0) return 'Next: photograph it'
  if (!rec?.research?.[creature]?.favourite) return 'Next: offer it a new food'
  if (f.samples < (creatures.find((c) => c.id === creature)?.sampleIds.length ?? 0)) return 'Next: hand in its other sample'
  if (f.sketches < researchConfig.slots.sketches) return 'Next: photograph it again'
  for (const rarity of ['gilded', 'iridescent'] as const) {
    if ((rec.creatures[creature]?.raritiesTamed ?? []).includes(rarity)) continue
    if (!items.some((i) => i.kind === 'sample' && i.creature === creature && i.rarity === rarity)) continue
    const word = rarityWord(rarity)
    const step = tierStep(rec, rarity, creature)
    if (!step) return tierBait(rec, rarity, creature) ? `Next: find its ${word} food` : `Next: befriend a ${word} one`
    return step.kind === 'photo' ? `Next: photograph a ${word} one` : `Next: hand in ${word} samples (${step.have}/${step.need})`
  }
  return 'This page is complete!'
}
