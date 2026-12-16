// Hearts (KJ, 25 Nov, a demo): a creature that rejects your bait can hurt you for real. Three hearts; a swat takes a heart and a half; at none you are too
// shaken to offer bait until a hot drink from Mrs Thistle sets you right. Never a dead end: with no Guineas the drink is free.
import { features } from './features'
import { PlayerRecord } from './types'

export const MAX_HEARTS = 3
export const HEART_DAMAGE = 1.5 // a swat takes a heart and a half (KJ, 15 Dec playtest: wrong bait should punish): two swats and you are out
export const DRINK_PRICE = 5
// Hearts arrive once the first friend has been shown to Mr Quill: every offer after that can hurt (KJ, 30 Nov: swatted while befriending a
// second creature to lead home, with no heart lost and none on screen, because they waited for the end of onboarding).
export const HEARTS_AFTER = 'g05p_present'
export const heartsLive = (rec: PlayerRecord | null): boolean => features.on.health && (rec?.goals?.done ?? []).includes(HEARTS_AFTER)
// Before then, or with health switched off (features.json), everyone is whole and nothing takes a heart; what was saved stays.
export const heartsOf = (rec: PlayerRecord | null): number => (heartsLive(rec) ? Math.max(0, Math.min(MAX_HEARTS, rec?.hearts ?? MAX_HEARTS)) : MAX_HEARTS)
export function loseHeart(rec: PlayerRecord): void {
  if (heartsLive(rec)) rec.hearts = Math.max(0, heartsOf(rec) - HEART_DAMAGE)
}
// Badly shaken (one heart, or none): the way leads to Mrs Thistle, and her hot drink comes ahead of anything else a keeper would say.
export const shaken = (rec: PlayerRecord | null) => heartsOf(rec) <= HEART_DAMAGE // one swat from none
export const winded = (rec: PlayerRecord | null) => heartsOf(rec) <= 0
// Said by the tap (client, before any bait is held out) and by the server. data/hud.json shouts matches it.
export const WINDED_LINE = 'Too shaken to offer bait. Have a hot drink first.'
