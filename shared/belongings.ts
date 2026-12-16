// The Dean's belongings (shared/data/belongings.json; V1 phase 6b). Pure helpers over a player record.
import belongingsJson from './data/belongings.json'
import { PlayerRecord } from './types'

export interface BelongingDef {
  id: string
  name: string
  line: string
  spot: [number, number]
  reward: number
  color: string
}
export const belongingsConfig = belongingsJson as unknown as {
  revealM: number
  reachM: number
  allBonus: number
  allLine: string
  items: BelongingDef[]
}
export const belongingById = (id: string) => belongingsConfig.items.find((b) => b.id === id)
export const foundBelongings = (rec: PlayerRecord | null | undefined) => rec?.belongings ?? []
export const allBelongingsFound = (rec: PlayerRecord | null | undefined) => belongingsConfig.items.every((b) => foundBelongings(rec).includes(b.id))
