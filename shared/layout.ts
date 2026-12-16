// The World's layout (shared/data/layout.json): where the stations, podiums, spawn and greybox floors stand.
import layoutJson from './data/layout.json'
import spawnJson from './data/spawn.json'
import { LayoutDef } from './types'

export const site = layoutJson as unknown as LayoutDef

// The whole World in scene metres (scene.json parcels), [x0, z0, x1, z1]. It starts below zero: parcels were added all round the base one.
const { originM, groundsM } = spawnJson
export const worldRect: [number, number, number, number] = [originM, originM, originM + groundsM, originM + groundsM]
