// Rumours: the creatures of KJ's top 10 that are not on the grounds yet (creatures.json rows with `rumoured: true`).
// They never spawn. Their samples turn up now and then, once a player is past onboarding; filed on the library's
// Rumours shelf they build a dossier per creature, shown on the field guide's Rumours pages. Shared by server and client.
import creaturesJson from './data/creatures.json'
import economyJson from './data/economy.json'
import { CreatureDef, CreatureId, EconomyConfig, PlayerRecord } from './types'

const all = creaturesJson as unknown as CreatureDef[]
const economy = economyJson as unknown as EconomyConfig

export const catalogue = all.filter((c) => !c.rumoured) // creatures that spawn, have bait, podiums and guide pages
export const rumoured = all.filter((c) => c.rumoured)
export const isRumoured = (id: CreatureId | undefined) => rumoured.some((c) => c.id === id)
const rumourSamples = new Set(rumoured.flatMap((c) => c.sampleIds))
export const isRumourSample = (sampleId: string) => rumourSamples.has(sampleId)

// Rumour samples appear (and can be collected) once the onboarding goals are behind the player.
export const rumoursOpen = (rec: PlayerRecord | null) => (rec?.goals?.done.length ?? 0) >= economy.rumours.afterGoals

export const filedFor = (rec: PlayerRecord | null, id: CreatureId) => rec?.rumours?.[id] ?? 0
export const dossierDone = (rec: PlayerRecord | null, id: CreatureId) => filedFor(rec, id) >= economy.rumours.dossierSize
export const dossierSize = () => economy.rumours.dossierSize
