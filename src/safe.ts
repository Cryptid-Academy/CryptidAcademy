// One failing system must not stop the others (KJ, 15 Dec: "I can see the search hover but nothing is outlined and clicking does nothing,
// though I can still move"). The explorer draws the hover itself, so that part survives a stalled scene. Systems run in order each frame, and
// an exception ends the frame: every system after the one that threw (pointer events, the outline, the UI) never runs, on every frame.
// Each system is run inside its own try/catch instead, so a fault costs that one system's frame and is logged (first time, then every 600th)
// with its name, where `scene-insights logs` shows it. Imported first in index.ts, before anything adds a system.
import { engine } from '@dcl/sdk/ecs'

type System = Parameters<typeof engine.addSystem>[0]
const wrapped = new Map<System, System>()
const faults = new Map<string, number>()
const addSystem = engine.addSystem.bind(engine)
const removeSystem = engine.removeSystem.bind(engine)

function install() {
engine.addSystem = ((system: System, priority?: number, name?: string) => {
  const label = name ?? (system.name || 'system')
  const safe: System = (dt) => {
    try {
      system(dt)
    } catch (e) {
      const n = (faults.get(label) ?? 0) + 1
      faults.set(label, n)
      if (n === 1 || n % 600 === 0) console.log(`[safe] system "${label}" threw (${n}x): ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`)
    }
  }
  wrapped.set(system, safe)
  return addSystem(safe, priority, name)
}) as typeof engine.addSystem

engine.removeSystem = ((system: System | string) => {
  if (typeof system === 'string') return removeSystem(system)
  const safe = wrapped.get(system)
  wrapped.delete(system)
  return removeSystem(safe ?? system)
}) as typeof engine.removeSystem
}
try {
  install()
} catch (e) {
  console.log(`[safe] not installed: ${String(e)}`) // an engine that cannot be patched runs as it did
}
