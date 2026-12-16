// The camera's photographs of wild creatures (shared/data/photos.json): each catches one pose, and the research page keeps a print per pose
// (KJ, 27 Nov). The photographer's screen says which pose it caught.
import photosJson from './data/photos.json'
import { CreatureId, GroupPhoto, PhotoSide, PlayerRecord, PhotoPrint } from './types'

const poses = (photosJson as unknown as { poses: Record<string, { id: string; name: string; clip: string }[]> }).poses

export const posesOf = (creature: CreatureId) => poses[creature] ?? []

// The card's picture; a creature with no model yet gets the blurred plate.
export function photoSrc(creature: CreatureId, pose: string, side?: PhotoSide): string {
  const all = posesOf(creature)
  const base = !pose || pose === all[0]?.id ? creature : `${creature}_${pose}`
  const file = all.length === 0 ? 'unknown' : side ? `${base}_${side}` : base
  return `assets/scene/Images/photos/${file}.png`
}

// The print shows the side you photographed (KJ, 30 Nov: taken from behind, it showed the creature facing the camera).
// Both angles are headings in degrees: the creature's own, and from the creature to the camera.
export const PHOTO_SIDES: PhotoSide[] = ['back', 'left', 'right']
const FRONT_DEG = 55
const BACK_DEG = 125
export function sideSeen(toCameraDeg: number, headingDeg: number): PhotoSide | undefined {
  const turn = ((((toCameraDeg - headingDeg + 180) % 360) + 360) % 360) - 180
  if (Math.abs(turn) <= FRONT_DEG) return undefined
  if (Math.abs(turn) >= BACK_DEG) return 'back'
  return turn > 0 ? 'right' : 'left'
}
export const asSide = (s: string | undefined): PhotoSide | undefined => PHOTO_SIDES.find((x) => x === s)

// The prints on a research page, oldest first. A page photographed before poses existed shows the first pose.
export function printsOf(rec: PlayerRecord | null, creature: CreatureId): PhotoPrint[] {
  const page = rec?.research?.[creature]
  if (page?.prints) return page.prints
  const first = posesOf(creature)[0]
  return first && (page?.sketches ?? 0) > 0 ? [{ pose: first.id, stars: page?.photoStars ?? 1 }] : []
}

// The pose a photograph catches: what the creature is doing when the shutter goes (KJ, 30 Nov: the print showed a wave it was not
// doing). A clip with no card of its own prints as the first pose. '' for a creature with no poses.
export function poseFor(creature: CreatureId, clip: string): string {
  const all = posesOf(creature)
  return (all.find((p) => p.clip === clip) ?? all[0])?.id ?? ''
}

// The pose when the photographer's screen did not say (an older client): one not in the guide yet while any is left. '' for a creature with no poses.
export function nextPose(rec: PlayerRecord | null, creature: CreatureId, spawnId: string): string {
  const all = posesOf(creature).map((p) => p.id)
  if (all.length === 0) return ''
  const taken = printsOf(rec, creature).map((p) => p.pose)
  const left = all.filter((id) => !taken.includes(id))
  const from = left.length > 0 ? left : all
  let hash = 0
  for (let i = 0; i < spawnId.length; i++) hash = (hash * 31 + spawnId.charCodeAt(i)) >>> 0
  return from[hash % from.length]
}

// The prints with this one added as the newest; a pose taken again keeps its best stars.
export function withPrint(prints: PhotoPrint[], pose: string, stars: number, side?: PhotoSide): PhotoPrint[] {
  const old = prints.find((p) => p.pose === pose)
  return [...prints.filter((p) => p !== old), { pose, stars: Math.max(stars, old?.stars ?? 0), ...(side ? { side } : {}) }]
}

// Photographs of you together (the pose at the end of a dance). The picture is made, not captured: the creature's wave, with the
// faces of those in it. The newest few of each creature are kept.
export const GROUP_PHOTOS_KEPT = 4
export const groupPoseOf = (creature: CreatureId): string => posesOf(creature).find((p) => p.id === 'wave')?.id ?? ''
export const groupPhotosOf = (rec: PlayerRecord | null, creature: CreatureId): GroupPhoto[] => (rec?.groupPhotos ?? []).filter((p) => p.creature === creature)
export function withGroupPhoto(list: GroupPhoto[], photo: GroupPhoto): GroupPhoto[] {
  const same = list.filter((p) => p.creature === photo.creature && p.at !== photo.at)
  const dropped = new Set(same.slice(0, Math.max(0, same.length - (GROUP_PHOTOS_KEPT - 1))))
  return [...list.filter((p) => !dropped.has(p) && !(p.creature === photo.creature && p.at === photo.at)), photo]
}
