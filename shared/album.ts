// The Sanctuary album (KJ, 27 Nov): colour polaroids of your own residents, kept in the field guide. One slot per creature per look; the
// picture itself is pre-made (tools/album_photos.py -> assets/scene/Images/album), the record only keeps the best stars for each slot.
import creaturesJson from './data/creatures.json'
import sanctuaryJson from './data/sanctuary.json'
import { CreatureDef, CreatureId, PlayerRecord, Resident } from './types'

const mutations = (sanctuaryJson as unknown as { mutations: { id: string; name: string; skin?: boolean }[] }).mutations

export const albumCreatures = (creaturesJson as unknown as CreatureDef[]).filter((c) => c.model.glb?.toon)

export const albumLooks: { id: string; name: string }[] = [
  { id: 'normal', name: 'Normal' },
  { id: 'gilded', name: 'Golden' },
  { id: 'iridescent', name: 'Iridescent' },
  ...mutations.map(({ id, name }) => ({ id, name }))
]

// The looks one photograph of this resident shows. A tiered one wears its tier's colours, so a colouring mutation does not show on it; a
// change of size does.
export function looksOf(r: Pick<Resident, 'rarity' | 'mutation'>): string[] {
  const m = mutations.find((x) => x.id === r.mutation)
  const looks: string[] = r.rarity === 'normal' ? [] : [r.rarity]
  if (m && (r.rarity === 'normal' || !m.skin)) looks.push(m.id)
  return looks.length > 0 ? looks : ['normal']
}

export const albumKey = (creature: CreatureId, look: string) => `${creature}:${look}`
export const albumSrc = (creature: CreatureId, look: string) => `assets/scene/Images/album/${creature}_${look}.jpg`
export const albumStars = (rec: PlayerRecord | null, creature: CreatureId, look: string): number => rec?.album?.[albumKey(creature, look)] ?? 0
