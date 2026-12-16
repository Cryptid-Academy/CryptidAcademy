// A player's own settings (the Settings panel, KJ 12 Nov): whether the 3D arrows lead to goals, and how loud the music,
// sound effects and forest sounds are. Saved on their record so they follow the player to any device. Shared by
// the server (to clean what it is sent) and the client.
import { PlayerRecord, PlayerSettings } from './types'

export const DEFAULT_SETTINGS: PlayerSettings = { arrows: true, music: 1, sfx: 1, ambience: 1 }
export const VOLUME_STEPS = [0, 0.35, 0.7, 1] // Off, Low, Medium, High
export const UI_SIZE_STEPS = [0.85, 1, 1.1, 1.2] // S, M, L, XL: times the platform's own scale (KJ, 13 Nov: let players size the UI; XL 1.3 pushed panels past the screen)
export const DEFAULT_UI_SIZE = 1

export const settingsOf = (rec: PlayerRecord | null): PlayerSettings => ({ ...DEFAULT_SETTINGS, ...(rec?.settings ?? {}) })

// Volumes kept to 0..1 in hundredths; anything else falls back to the default.
export function cleanSettings(s: Partial<PlayerSettings>): PlayerSettings {
  const vol = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : d)
  return {
    arrows: typeof s.arrows === 'boolean' ? s.arrows : DEFAULT_SETTINGS.arrows,
    music: vol(s.music, DEFAULT_SETTINGS.music),
    sfx: vol(s.sfx, DEFAULT_SETTINGS.sfx),
    ambience: vol(s.ambience, DEFAULT_SETTINGS.ambience),
    ...(s.arrowsAsked === true ? { arrowsAsked: true } : {}),
    ...(s.hideNametags === true ? { hideNametags: true } : {}),
    ...(s.introSeen === true ? { introSeen: true } : {}),
    ...(Number.isInteger(s.uiSize) && s.uiSize! >= 0 && s.uiSize! < UI_SIZE_STEPS.length && s.uiSize !== DEFAULT_UI_SIZE ? { uiSize: s.uiSize } : {})
  }
}
