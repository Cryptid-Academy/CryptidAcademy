// The hot drink's timing and the path of the cup in it (shared/data/tea.json, written with the emote by tools/tea_emote.py).
import teaJson from './data/tea.json'

export const tea = teaJson as unknown as { apartM: number; hers: [number, number, number]; takeMs: number; handMs: number; sipMs: number; giveMs: number; returnMs: number; cup: Record<string, [number, number, number, number][]> }

export const drinkMs = (sips: number) => tea.handMs + sips * tea.sipMs + tea.returnMs

// Where the cup is at ms into the drink, in the drinker's own space (facing +z, their right is -x).
export function cupAt(sips: number, ms: number): { x: number; y: number; z: number } {
  const path = tea.cup[String(sips)]
  const i = path.findIndex((p) => p[0] >= ms)
  const b = path[i < 0 ? path.length - 1 : i]
  const a = path[i > 0 ? i - 1 : i < 0 ? path.length - 1 : 0]
  const k = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (ms - a[0]) / (b[0] - a[0])))
  return { x: a[1] + (b[1] - a[1]) * k, y: a[2] + (b[2] - a[2]) * k, z: a[3] + (b[3] - a[3]) * k }
}
