// Weather (KJ, 12 Nov: "thicker fog, rarer creatures"). A fog bank is a window of server time shared by everyone;
// these pure helpers are used by the server (spawn odds, timing) and the client (how thick the fog is now).
import weatherJson from './data/weather.json'
import { Rarity, WeatherConfig } from './types'

export const weather = weatherJson as unknown as WeatherConfig
export type FogBank = { from: number; until: number } // server ms; until 0 = none yet

export const fogActive = (bank: FogBank, now: number) => now >= bank.from && now < bank.until

// 0 outside a fog bank, rising to 1 over rampSeconds after it starts and falling back before it ends.
export function fogLevel(bank: FogBank, now: number): number {
  if (!fogActive(bank, now)) return 0
  const ramp = weather.fogBank.rampSeconds * 1000
  return Math.min(1, (now - bank.from) / ramp, (bank.until - now) / ramp)
}

// Spawn weights while a fog bank lasts: the rare tiers more likely.
export function foggyWeights(weights: Record<Rarity, number>): Record<Rarity, number> {
  const k = weather.fogBank.rareMultiplier
  const out = { ...weights }
  for (const t of Object.keys(out) as Rarity[]) if (t !== 'normal') out[t] *= k
  return out
}

// When the next fog bank starts, after one that ended at `after`.
export function nextFogAt(after: number, rand: () => number): number {
  const [a, b] = weather.fogBank.everyMinutes
  return after + (a + rand() * (b - a)) * 60_000
}

export const fogLengthMs = () => weather.fogBank.lastsMinutes * 60_000

// The lamp's night (KJ, 17 Nov): a window of server time like a fog bank, started by one player lighting the courtyard lamp
// after onboarding. Rare tiers are likelier while it lasts. The sky only darkens for players who have finished onboarding.
export type NightWindow = { from: number; until: number }
export const nightActive = (n: NightWindow, now: number) => now >= n.from && now < n.until
export function nightLevel(n: NightWindow, now: number): number {
  if (!nightActive(n, now)) return 0
  const ramp = weather.night.rampSeconds * 1000
  return Math.min(1, (now - n.from) / ramp, (n.until - now) / ramp)
}
export function nightWeights(weights: Record<Rarity, number>): Record<Rarity, number> {
  const out = { ...weights }
  for (const t of Object.keys(out) as Rarity[]) if (t !== 'normal') out[t] *= weather.night.rareMultiplier
  return out
}
export const nightLengthMs = () => weather.night.lastsMinutes * 60_000
export const nightCooldownMs = () => weather.night.cooldownMinutes * 60_000

// ---------- The day and night cycle (weather.json cycle) ----------
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
export const cycleMs = () => weather.cycle.minutes * 60_000
export const cyclePhase = (now: number) => (now % cycleMs()) / cycleMs() // 0 = start of the day

// How dark it is (0 day .. 1 full night) and how warm the sky is (0 golden .. 1 red), at a phase.
export function cycleDark(phase: number): number {
  const c = weather.cycle
  if (!c.enabled) return 0
  if (phase < c.duskFrom) return 0
  if (phase < c.nightFrom) return smooth(c.duskFrom, c.nightFrom, phase)
  if (phase < c.nightTo) return 1
  return 1 - smooth(c.nightTo, c.dawnTo, phase)
}
export function cycleWarm(phase: number): number {
  const c = weather.cycle
  if (phase < c.nightFrom) return smooth(c.warmFrom, c.duskFrom + (c.nightFrom - c.duskFrom) * 0.5, phase)
  if (phase < c.nightTo) return 1
  return 1 - smooth(c.nightTo, c.dawnTo, phase)
}
// The night's window of server time that `now` falls in (rare tiers about), or null by day.
export function scheduledNight(now: number): NightWindow | null {
  const c = weather.cycle
  if (!c.enabled) return null
  const start = Math.floor(now / cycleMs()) * cycleMs()
  const w = { from: start + c.rareFrom * cycleMs(), until: start + c.nightTo * cycleMs() }
  return nightActive(w, now) ? w : null
}

// ---------- Rain (KJ, 25 Nov) ----------
// Not scheduled by the server: a pure function of the shared clock, so every client agrees with no messages and a server restart
// changes nothing. Time is cut into RAIN_PERIOD_MIN windows; each window rains for RAIN_LENGTH_MIN with chance RAIN_CHANCE, starting
// at a hashed point inside it. Returns the rain now (or null) and when it began and ends (server ms).
export const RAIN_PERIOD_MIN = 22
export const RAIN_LENGTH_MIN = 4
export const RAIN_CHANCE = 0.55
const hash = (n: number) => {
  let x = (n * 2654435761) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 2246822519) >>> 0
  x ^= x >>> 13
  return (x >>> 0) / 4294967296
}
export function rainAt(nowMs: number): { from: number; until: number } | null {
  const period = RAIN_PERIOD_MIN * 60_000
  const n = Math.floor(nowMs / period)
  if (hash(n) >= RAIN_CHANCE) return null
  const from = n * period + Math.floor(hash(n + 7919) * (period - RAIN_LENGTH_MIN * 60_000))
  const until = from + RAIN_LENGTH_MIN * 60_000
  return nowMs >= from && nowMs < until ? { from, until } : null
}
