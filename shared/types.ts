// Shared contract for every module. Change additively and say so in your session summary.
// Anything marked placeholder in the data files is a guess to tune in playtests.

export const SCHEMA_VERSION = 1

export type CreatureId = string // ids come from data/creatures.json, never hardcode in logic
export type TamingState = 'unseen' | 'sighted' | 'identified' | 'befriended' | 'tamed'
export type Rarity = 'normal' | 'gilded' | 'iridescent'
export type Classification = 'reported_cryptid' | 'folklore' | 'medieval_motif'

// ---------- Data tables (shared/data/*.json) ----------

export interface CreatureDef {
  id: CreatureId
  opensAt?: string // the scholar rank (ranks.json title) that catalogues it: the one unlock rule (16 Nov ladder). None: never by rank
  name: string
  latinName: string
  classification: Classification
  baitId: string
  sampleIds: string[]
  weightKg: { min: number; max: number; placeholder?: boolean }
  sizeByWeight: { minScale: number; maxScale: number; placeholder?: boolean } // greybox scale at weightKg.min and .max, linear between
  model: {
    greybox: { shape: 'box' | 'capsule' | 'cylinder' | 'sphere'; color: string; scale: [number, number, number] }
    glb?: { src: string; toon?: string; outline?: string; nativeHeightM: number; yawDeg?: number; walkMps: number; anim: Record<string, string> } // KJ's model: fitted to the greybox height; anim maps our moments (idle, walk, log, startle, flee, swat, eat, gift) to its clip names
  }
  baseSpawnWeight: number // relative weight, placeholder
  habitat?: Partial<Record<'day' | 'night' | 'fog' | 'rain', number>> // spawn weight multipliers while a condition holds (shared/habitat.ts), placeholders for KJ
  // A rumour (KJ's top 10, spawns on hold): never spawns, has no bait or podium; only its samples turn up, filed on
  // the library's Rumours shelf into a dossier (shared/rumours.ts). Making it real = drop the flag, add bait and unlock rows.
  rumoured?: boolean
  rumour?: { region: string; hint: string } // shown on its Rumours card: where it is reported, and what it looks like
  taste?: { favourite: string; likes: string[]; dislikes: string[] } // V1 phase 4b: which ingredient tags it warms to or recoils from (shared/taste.ts)
  clues?: { needs: number; text: string }[] // the Dean's notes on its research page, shown once the page has `needs` slots filled
  traits?: string // the library's clue: what it is like, to match a sample against (rumours use rumour.hint)
  walkSpeed: number // metres per second along its path, placeholder
  pauseSeconds: number // pause at each waypoint, placeholder
  placeholder?: boolean
}

// A walking route in scene metres. Creatures patrol points[0..n-2] back and forth; points[n-1] is the exit
// they walk to when they wander off. points[0] is where they appear.
export interface PathDef {
  id: string
  points: [number, number][] // [x, z], at least 3
  placeholder?: boolean
}

export interface UnlockRule {
  creature: CreatureId
  startsUnlocked?: boolean
  needs?: { creature: CreatureId; sightings: number }
  placeholder?: boolean
}

export type VoteWant = 'yes' | 'perhaps' | 'no'
export type QuestVerb = 'sight' | 'sample' | 'identify' | 'tame' | 'sell' | 'bait' | 'claim' | 'companion' | 'upgrade' | 'settle' | 'build' | 'present' | 'lamp' | 'sketch' | 'forage' | 'feed' // forage: any plant picked in the grounds; feed: a meal for a resident; companion: Forage, an encounter or Farewell with a befriended creature; upgrade: one bought at the counter; settle: a creature led home to the Sanctuary
export type QuestSlot = 'anchor' | 'rotating' | 'group'
export type QuestPeriod = 'weekly' | 'daily'

export interface QuestDef {
  id: string
  period: QuestPeriod // 'weekly' now, 'daily' later
  slot: QuestSlot
  verb: QuestVerb
  creature: CreatureId | 'any'
  count: number
  minWeightKg: number | null
  requires: { creature: CreatureId } | null // quest only offered when this is unlocked
  group: boolean // true = needs another scholar present
  paid: boolean // true = counts toward Marketplace Credits payout
  reward: { guineas: number }
  text: string // single-sentence player-facing text
  placeholder?: boolean
}

// One step of the always-on goal track (shared/data/goals.json): onboarding first, then field-guide goals. Exactly one
// is current; finishing it pays its reward and the next one appears. `target` is what the 3D arrows point at.
export interface GoalDef {
  textFound?: string // said instead of text once what the step hunts is out in the open
  needs?: { item: string; text: string } // said instead of text while the satchel lacks this bait: where and when to get it
  id: string
  text: string // single sentence, shown on the HUD
  verb: QuestVerb
  creature: CreatureId | 'any'
  count: number
  minWeightKg: number | null
  rarity: Rarity | null // only specimens of this tier count
  requires: { creature: CreatureId } | null // offered once this creature is unlocked
  target: 'pickup' | 'library' | 'counter' | 'upgrades' | 'creature' | 'noticeboard' | 'sanctuary' | 'lamp' | 'forage' | null
  reward: { guineas: number }
  placeholder?: boolean
  arrows?: boolean // false: no 3D arrows for this goal (after onboarding the arrows are the compass's alone, playtest 12 Nov)
  quiet?: boolean // the first friendship: side voices wait while the new friend is still with the player (goals.ts hushed)
  hold?: boolean // a step finished undisturbed: side voices, hunts and passing scenes wait (goals.ts held)
  guided?: boolean // a guided onboarding step: while one is current the player sees only what it needs (shared/goals.ts guided)
  pose?: string // endless goals (shared/endless.ts): the pose the photograph must catch
  look?: string // or the Sanctuary look to photograph ('any': any resident, any look)
  added?: boolean // a step put into the track later: never offered to a player already past it (goals.ts available)
  scene?: { giver: 'counter' | 'library' | 'upgrades'; lines: string[] } // a short cutscene to this keeper, once, when the goal first becomes current: they set the task (KJ, 18 Nov)
}

// A commission (shared/data/commissions.json): a small Guinea-only task. A player always has a few open at once
// (EconomyConfig.commissionSlots); claiming one draws a new one, so there is always something to choose between.
// Never counts toward Marketplace Credits.
export interface CommissionDef {
  id: string
  text: string // single sentence, shown on the quest board
  verb: QuestVerb
  creature: CreatureId | 'any'
  count: number
  minWeightKg: number | null
  rarity: Rarity | null // only specimens of this tier count
  requires: { creature: CreatureId } | null // only drawn once this creature is unlocked
  reward: { guineas: number }
  together?: boolean // counts only while another scholar is nearby (KJ, 18 Nov: shared commissions)
  home?: boolean // only drawn for a scholar with a creature living in their Sanctuary
  item?: string // only this item counts (a plant to gather); the server keeps one growing for the scholar who needs it
  placeholder?: boolean
}

export interface ItemDef {
  id: string
  kind: 'bait' | 'sample'
  name: string
  creature?: CreatureId
  buyPrice?: number // Guineas, bait only
  sellPrice?: number // Guineas, samples only
  rarity?: Rarity // tier; omitted means normal. Bait only works on a specimen of the same tier
  tags?: string[] // V1 phase 4b: what an ingredient is (sweet, fungal, damp...), judged against a creature's taste (shared/taste.ts)
  color?: string // hex, how a foraged ingredient looks in the world
  forage?: boolean // a decoy ingredient: foraged only, never sold or listed at the counter
  placeholder?: boolean
}

// Something bought once at the counter (shared/data/upgrades.json): a Guinea sink. Satchels add carry slots and are
// bought in order (`requires`); the compass lets the 3D arrows lead to the nearest live creature for a while.
export interface UpgradeDef {
  id: string
  retired?: boolean // no longer sold; owners keep it
  kind: 'satchel' | 'compass' | 'lantern' | 'spyglass' | 'loupe' | 'larder' | 'boots' | 'offer' | 'jars' | 'bursary' | 'treats' | 'grant' | 'pen' | 'sanctuary' | 'stride'
  name: string
  text: string // one line for the counter
  price: number // Guineas
  slots?: number // satchel: carry slots it adds on top of economy.carryLimit; pen: Sanctuary places it adds
  seconds?: number // compass: how long the arrows lead to a creature after each tap; treats: extra follow time
  factor?: number // spyglass: logging range ×; boots: shy distance ×; offer: timing window ×; jars: filing grant ×; bursary: first-of-kind bonus ×; stride: walk, jog and run speed ×
  guineas?: number // grant: paid on the first visit of each UTC day (and on the day it is bought)
  requires: string | null // upgrade id that must be owned first
  placeholder?: boolean
}

// Where everything stands in the World (shared/data/layout.json, from KJ's University Grounds sketch). Metres, x east,
// z north. Rectangles are [x0, z0, x1, z1]. The art pass replaces the floor zones with buildings.
export type Spot = { x: number; z: number }
export interface LayoutDef {
  grounds: [number, number, number, number] // the lawn creatures roam; the rest of the World is thick forest
  zones: { name: string; rect: [number, number, number, number]; color: string }[] // greybox floors
  building?: [number, number, number, number] // the Academy's outer footprint (scene metres, from the GLB): trails and dens keep clear of it
  spawn: Spot // where players arrive (keep scene.json spawnPoints in step)
  podiums: [number, number][] // one per catalogued creature, in catalogue order; nothing else stands there (test/spawns.spec.ts)
  ownPlinths?: number[] // the podiums (by index) the Academy model has no plinth for: the scene draws one
  counter: Spot // bait counter
  baitShelf?: Spot & { yawDeg?: number } // the tall shelf the bait jars stand on, beside the Quartermaster (18 Nov: the jars on the counter hid her); yawDeg 0 faces south
  library: Spot // identification desk
  upgrades: Spot // the upgrades counter (17 Nov); since 4 Dec (one shop) beside Mrs Thistle, who sells from it
  phone?: Spot // the telephone on the hall table in KJ's interior model (4 Dec): used instead of our own phone model while there is an environment
  lamp?: Spot // the courtyard lamp a player lights to bring on the night (after onboarding)
  commissionsBoard?: Spot & { yawDeg?: number; y?: number; w?: number; h?: number } // the 3D commissions board, as noticeboard
  noticeboard: Spot & { yawDeg?: number; y?: number; w?: number; h?: number } // quest board; y = its centre's height, w x h its face (defaults 1.2, 2.4 x 1.6)
  leaderboard?: Spot & { yawDeg?: number; y: number; h: number; columns: number[] } // the Scholars boards, one per hanging cloth on the north wall (x of each column, at z), text block centred y up and h tall; yawDeg turns their face
  sanctuaries?: (Spot & { w: number; d: number })[] // the Sanctuary pens: each player present is given one, and everyone sees its owner and residents
  rooms?: Record<string, [number, number, number, number]> // desk id -> the room it stands in [x0, z0, x1, z1]: walking in opens it
  lectern: Spot & { yawDeg?: number } // leave feedback
  firstsBook?: { x: number; z: number; yawDeg?: number } // the Book of Firsts' stand, in the library
  deansShelf?: { x: number; z: number; yawDeg?: number } // the Dean's shelf (his found belongings), in the library
  presents?: (Spot & { piece: string; y?: number })[] // the Mothman set's five presents across the courtyard, y: on a stone plinth (world/presents.ts)
  topScholar?: Spot & { yawDeg?: number } // the south-west stand: the Scholars board's leader (world/topScholar.ts)
  teaUrn?: Spot // Mrs Thistle's hot-drink urn, by her counter (shared/health.ts)
  interiorLight?: { x: number; z: number; y: number; intensity: number; rangeM: number; color: [number, number, number] } // one strong point light lighting the Academy inside (KJ, 2 Dec)
  extraLights?: { x: number; z: number; y: number; intensity: number; rangeM: number; color: [number, number, number] }[] // more point lights inside, no shadows (KJ, 4 Dec: the library too dark)
  solids?: [number, number, number, number, number][] // furniture in the environment model you cannot walk through: [x0, z0, x1, z1, height]
  seats?: (Spot & { yawDeg: number; kind: 'chair' | 'bench' | 'stool' | 'floor' })[] // somewhere to sit; x, z the seat's centre, yawDeg the way you then face
  floors?: [number, number, number, number, number][] // ground that sits above the walked floor: [x0, z0, x1, z1, top]
  ladder?: { z: number; footX: number; topX: number; topY: number } // the library ladder: a ramp collider along it
  forest: { spacingM: number; seed: number } // greybox trees fill the forest at about this spacing
  environment?: { src: string; walls: boolean; yawDeg?: number; at?: { x: number; z: number }; extras?: { src: string; walls: boolean; cull?: [number, number, number, number] }[] } // KJ's environment model, authored in scene metres (placed at the origin); walls: physics colliders on its meshes; yawDeg: 180 for a Blender export (see grounds.ts); at: shifts the model (scene metres) when its Blender frame is offset from the scene's; extras: more models in the same frame (interior, light pools, seasonal), each with its own walls flag; cull: the ground it covers, hidden when the player is far (cull.ts)
  nav?: { walls: [number, number, number, number][]; rooms: Record<string, [number, number, number, number]>; doors: { a: string; b: string; at: [number, number] }[] } // walls: the building's solid parts, which the goal arrows walk round (shared/nav.ts); rooms say what is indoors (a point in none is 'outside'); doors[0] is the courtyard's mouth
  fog?: { density: number; color: [number, number, number] } // scene fog (EnvironmentFog): per metre, fog = 1 - e^(-density × distance); linear colour
  placeholder?: boolean
}

export interface SpawnConfig {
  party?: { rangeM: number; findGuineas: number; befriendGuineas: number } // the hunting party: scholars this close share a find or a befriend
  pickupSlackM?: number // pickups only: a plausibility bound, not a reach (13 Nov: 'Get closer' after a pickup the player's screen allowed, twice). Samples are per player and low stakes; phones are never checked
  positionSlackM?: number // added to every range the server checks: its copy of a player's position runs a step behind theirs
  dailyBoost: number
  spawnIntervalSeconds: { min: number; max: number }
  waitingPlayerSpawnSeconds: number // a player whose goal needs a creature never waits longer than this for one
  despawnSeconds: number
  followSeconds: number
  firstFriendFollowSeconds?: number // the first creature a player befriends follows this long // a tamed creature follows its tamer this long, then wanders off
  followLeaveSeconds: number // time it gets to walk out after following; the server removes it after this
  concurrency: { base: number; playersPerExtra: number; max: number }
  rarityWeights: Record<Rarity, number> // relative odds of each tier, for creatures and for samples // live creatures: base, +1 per playersPerExtra players beyond the first, capped
  trapHours: number
  minPlayerDistanceM: number // creatures and pickups appear at least this far from every player
  shyRadiusM: number // a creature keeps this far from a player without its bait (in that player's view only)
  sightRangeM: number // furthest a player can be from a creature to log a sighting (server checked)
  sanctuaryExtraSeconds?: number // a player with a Sanctuary gets this much longer with a new friend, time to lead it home (KJ, 18 Nov)
  wrongBait?: { flee: number; swat: number; shrug?: number; gift?: number; swatGuineas: number; giftGuineas?: number } // odds (weights) a creature bolts or swats when offered the wrong bait, and the Guineas a swat costs
  offerRangeM: number // furthest a player can be from a creature to offer bait (server checked)
  pickupRangeM: number // furthest a player can be from a sample to collect it (server checked)
  groupRangeM: number // another player within this counts as together, for group quests
  originM?: number // where the World starts on both axes (negative once parcels were added west and south of the base parcel). Optional: 0 if absent
  groundsM?: number // side of the square World in metres (scene.json parcels x 16); creatures are kept inside it. Optional: 32 if absent // share of new pickups that are a rumoured creature's sample
  pickups: { live: number; perExtraPlayer: number; max: number; lifetimeSeconds: number } // live = with one player
  placeholder?: boolean
}

// How well the befriending tap was timed (client/ui/offer.tsx): '' = it took the bait after the misses ran out.
export type OfferQuality = 'perfect' | 'good' | ''

export interface EconomyConfig {
  feedbackGuineas: number // a one-off thank-you for answering the lectern's feedback form (KJ, 19 Nov)
  carryLimit: number // starting satchel size, bait and samples together; satchel upgrades add to it
  rewards: { sighting: number; identify: number; tame: number } // Guineas
  firstFindMultiplier: number // the first catalogued sighting of each UTC day pays this many times the sighting reward
  paidCapPerWeek: number // completions of a paid quest per week marked eligible for Marketplace Credits (Bay decides)
  commissionSlots: number // commissions a player has open at once
  rumours: { afterGoals: number; dossierSize: number; dossierReward: number } // rumour samples appear once this many goals are done; a dossier is complete at dossierSize filed and pays dossierReward
  offer?: { perfect: number; good: number } // bonus Guineas for a well-timed befriending tap
  placeholder?: boolean
}

// ---------- Saved state (server is authoritative) ----------

export interface CreatureProgress {
  state: TamingState
  sightings: number
  bestWeightKg: number | null
  unlocked?: boolean // set by the server from unlocks.json, permanent once true. Optional so v1 records load unchanged
  raritiesTamed?: Rarity[] // tiers this player has befriended, so a tier goal is met however it came about
  marksSeen?: 'soaked'[] // weather marks it has been sighted wearing, for the guide
  seenWhen?: ('day' | 'night' | 'fog' | 'rain')[] // conditions it has been sighted under, so the guide can show when it appears
  raritiesSeen?: Rarity[] // tiers this player has sighted, for the field guide's specimen slots. Optional so v1 records load unchanged
}

// A creature's research page (V1 phase 3, shared/research.ts). Only what cannot be derived is stored: the samples slot is
// read from PlayerRecord.identifiedSamples.
export type PhotoSide = 'back' | 'left' | 'right'

export interface PhotoPrint {
  pose: string // shared/data/photos.json
  stars: number
  side?: PhotoSide // which side it was taken from; absent = from the front
}

// The keepsake of a pose held together (shared/photos.ts): who was in it, and when.
export interface GroupPhoto {
  creature: CreatureId
  encounterId: string
  at: number // when the pose began (epoch ms)
  with: { address: string; name: string }[] // the other scholars; the record's owner is always in it
}

export interface ResearchPage {
  prints?: PhotoPrint[] // the photographs shown in the field guide, oldest first (shared/photos.ts). Optional so older records load unchanged
  photoStars?: number // the best star rating of a photo of this creature (the Victorian camera, client/ui/camera.tsx)
  sketches: number // photos (formerly sketches) taken of this creature (any tier), counted up to the page's slots
  bait?: Record<string, 'warm' | 'cold' | 'wrong'> // baitId -> strongest reaction seen (phase 4 writes it)
  favourite?: string // baitId confirmed as its favourite: fills the bait slot
  tiers?: Partial<Record<Rarity, TierPage>> // V1 phase 5b: the extra page of a gilded/iridescent specimen
}

export interface TierPage {
  sketches: number
  visits: number[] // distinct 'days' (research.json tiers.dayHours) the tier page was worked on
  filed?: number // samples of this tier filed at the library, every one counted (the befriend gate, shared/research.ts)
}

export interface QuestProgress {
  questId: string
  weekKey: string // ISO week, e.g. "2026-W46"
  count: number
  completedAt: number | null // epoch ms
  claimedAt: number | null
  credit?: { rank: number | null; eligible: boolean } // paid quests: this player's place in the week's Marketplace Credits log
}

export interface CommissionProgress {
  id: string
  count: number
  completedAt: number | null // epoch ms; claimable from then until claimed
}

export interface TrapState {
  placedAt: number | null // epoch ms, set by server
  baitId: string | null
  lastCollectedAt: number | null
}

// The Settings panel's choices (shared/settings.ts has the defaults). Volumes 0..1.
export interface PlayerSettings {
  arrows: boolean // the 3D arrows lead to the current goal (the compass always uses them)
  music: number
  sfx: number
  ambience: number // the forest: wind, birds, ticks
  uiSize?: number // index into UI_SIZE_STEPS (shared/settings.ts): the player's own UI scale (13 Nov)
  introSeen?: boolean // watched (or skipped) the opening cutscene (17 Nov)
  hideNametags?: boolean // the Settings panel: no names over players, NPCs or creatures (16 Dec)
  arrowsAsked?: boolean // answered the end-of-onboarding "keep the goal arrows?" question (13 Nov)
}

export interface PlayerRecord {
  schemaVersion: number
  address: string // wallet address, also needed for Marketplace Credits logging
  firstVisit: number // epoch ms, for day-7 retention
  visitDays: string[] // UTC dates "YYYY-MM-DD"
  vote?: { round: number; creature: CreatureId; want?: VoteWant } // this player's answer in a round (shared/data/vote.json); creature '' with want 'no'
  belongings?: string[] // V1 phase 6b: the Dean's belongings this player has found (shared/data/belongings.json)
  research?: Record<CreatureId, ResearchPage> // V1 phase 3: sketches and bait knowledge per creature. Optional so older records load unchanged
  visits?: number // V1 tracking: arrivals (one per session start); with visitDays and loopsCompleted it shows return behaviour
  loopsCompleted?: number // V1 tracking: creatures befriended, i.e. full investigate -> prepare -> encounter -> record loops
  arrival?: string // optional acquisition tag, if the platform allows
  funnel?: Partial<Record<string, number>> // step tracking (shared/funnel.ts): seconds from firstVisit to each step. Only on records made since it began
  guineas: number
  creatures: Record<CreatureId, CreatureProgress>
  inventory: { bait: Record<string, number>; samples: Record<string, number> }
  quests: QuestProgress[]
  trap: TrapState
  firstFindDay: string | null // UTC date of the last first-find bonus
  grantDay?: string // UTC date the Daily payment upgrade last paid. Optional so v1 records load unchanged
  identifiedSamples?: string[] // sample item ids identified in the library. Optional so v1 records load unchanged
  goals?: { done: string[]; progress: { id: string; count: number } | null; pinned?: string } // goal track; pinned: the endless goal in hand (shared/endless.ts). Optional so v1 records load unchanged
  commissions?: { open: CommissionProgress[]; drawn: number } // drawn = how many have been drawn, seeds the next draw. Optional so v1 records load unchanged
  upgrades?: string[] // upgrade ids bought at the counter. Optional so v1 records load unchanged
  rumours?: Record<CreatureId, number> // rumour samples filed per rumoured creature (its dossier). Optional so v1 records load unchanged
  stamps?: Record<string, number> // field-guide keepsakes, "<encounterId or farewell>:<creature>" -> times. Optional so v1 records load unchanged
  groupPhotos?: GroupPhoto[] // oldest first, a few per creature (shared/photos.ts). Optional so older records load unchanged
  lanternOff?: boolean // the lantern upgrade is hidden (it is lit unless this is true). Optional so v1 records load unchanged
  settings?: PlayerSettings // the Settings panel (shared/settings.ts). Optional so v1 records load unchanged
  larder?: Record<string, number> // bait kept in the Sanctuary's larder (itemId -> count; shared/sanctuary.ts larderCapacity). Optional so older records load unchanged
  residents?: Resident[] // the Sanctuary. Optional so v1 records load unchanged
  album?: Record<string, number> // polaroids of residents, "<creature>:<look>" -> best stars (shared/album.ts). Optional so older records load unchanged
  grantsBanked?: number // from when the Sanctuary earned Guineas: paid out on the next load
  firstLook?: boolean // a resident has gained its first new look (the first return is promised one)
  careDays?: number // days this scholar fed a resident (scholar points, shared/ranks.ts)
  careDay?: string // UTC date of the last of those
  admired?: { day: string; who: string[] } // Sanctuaries this player admired today (once each per day)
  dish?: { spot: number; baitId: string; at: number } // the stakeout (shared/stakeout.ts): bait set on a dish stone at epoch ms `at`. One at a time
  pen?: number // the Sanctuary pen this scholar had last (index into layout.sanctuaries): theirs again next visit if it is free
  penMovedAt?: number // epoch ms when they were last given a different one: the client says so and leads them there
  lastSeen?: number // ms of the last save: how long the player was away when they come back (client/awayReel.ts)
  lastAway?: { since: number; at: number } // set on arrival: they were last seen at `since`, arrived at `at`. The client shows the reel once per arrival
  hearts?: number // shared/health.ts: 3 when absent; a creature's swat takes one, a hot drink restores them
  welcomeGrant?: boolean // the first resident's welcome gift has been paid
  activeS?: number // seconds of active play (moving or tapping), for the Mothman set (shared/drop.ts)
  wearables?: Record<string, { at: number; reward: string }> // Mothman set pieces claimed: when, and the Rewards service's id
}

export interface PodiumRecord {
  creature: CreatureId
  rarity: Rarity
  weightKg: number
  tamerAddress: string
  tamerName: string | null // display on podiums still an open question
  helpers?: string[] // Grand Hunt beast: the other scholars who logged it (V1 phase 5a)
  at: number
}

export interface WorldRecord {
  schemaVersion: number
  podiums: Record<CreatureId, PodiumRecord | null>
  tipTally: { total: number; goalIndex: number }
  firsts?: Record<string, FirstRecord> // the Book of Firsts, by entry key (shared/firsts.ts). Optional so older records load unchanged
  votes?: { round: number; tally: Record<CreatureId, number>; asked?: number; wants?: Partial<Record<VoteWant, number>>; voices?: VoteVoice[] } // the community vote for the current round: counts (admins left out) and who answered what
  drop?: Record<string, number> // Mothman set pieces handed out, per piece
  leaders?: Leader[] // the leaderboard: top scholars by points, best first. Optional so v1 records load unchanged
}

// One scholar's answer to the community vote, for admins only. Never sent to other players.
export interface VoteVoice {
  address: string
  name: string
  want: VoteWant
  creature: string // chosen candidate; '' for no
  admin: boolean // left out of the counts
  at: number
}

// Who holds an entry in the library's book of firsts.
export interface FirstRecord {
  name: string | null
  address: string
  at: number
  kg?: number // the heaviest records only
}

// One row of the leaderboard (shared/ranks.ts points; the server keeps the top LEADERS).
// A player's avatar as the server last saw it (AvatarBase + AvatarEquippedData): colours as [r, g, b] 0..1.
export interface AvatarLook { body: string; skin: number[]; hair: number[]; eyes: number[]; wearables: string[] }
export interface Leader {
  address: string
  name: string | null
  look?: AvatarLook // their avatar, kept from the last time they were here, for the top scholar's stand (client/world/topScholar.ts)
  points: number
  title: string
  friends?: number // kinds befriended (the Town Board; older rows lack the stats until the scholar next plays)
  samples?: number // kinds of sample filed in the library
  notes?: number // creatures logged
}

// ---------- Live spawn (not persisted) ----------

export interface Spawn {
  id: string
  creature: CreatureId
  rarity: Rarity
  weightKg: number
  position: { x: number; y: number; z: number } // where it appears (its path's first point)
  pathId: string // walks this path; position at any time comes from shared/motion.ts
  spawnedAt: number
  startS?: number // seconds into its patrol at spawnedAt (found at a later waypoint of its path)
  cond?: ('day' | 'night' | 'fog' | 'rain')[] // the conditions it appeared under (shared/habitat.ts); sighting it teaches the player them
  mark?: 'soaked' // a weather mark (KJ, 25 Nov): a visual only, shown while its weather lasts; never changes bait, trust or rewards
  fled?: boolean // it recoiled from bait and bolts: it leaves at a run (shared/motion.ts FLEE_X)
  wrongs?: number // wrong offers this creature has had; each one makes it warier (the next is likelier to send it bolting)
  reaction?: { kind: 'flee' | 'swat' | 'shrug' | 'gift' | 'eat' | 'warm' | 'cold'; at: number; by: string; bait?: string; coins?: number; wants?: Rarity } // wants: it was the right food in the wrong tier, and the bait was kept. Its answer to the wrong bait, for the client to act out (KJ, 18 Nov); bait and the Guineas won or lost, for the result card
  expiresAt: number // after this it wanders off along its exit and can no longer be sighted or tamed
  holds?: [number, number][] // [from, to] ms where it stands still because a scholar is interacting with it (shared/motion.ts); only grows, so past positions stay computable
  heldBy?: string // the scholar whose hold it is: only they can let it go early (audit, 15 Dec)
  takenBy: string | null // address of the first valid offer, null while available
  tamedAt: number | null // when it was tamed; it follows takenBy until followUntil (shared/companion.ts followEndsAt)
  followUntil?: number // set by companion actions: a farewell ends following now, an encounter keeps it until the pose is over. Omitted means tamedAt + followSeconds
  forage?: { x: number; z: number; at: number } // where and when its companion forage went; once per befriend
  farewell?: boolean
  encountered?: boolean // it has hosted its encounter (once per befriend)
  den?: Den // hiding (tracking): set while unfound; it cannot be logged or befriended until found
  hiddenUntil?: number // while hiding: it slips away at this time if nobody finds it
  emergedFrom?: Spot // the hiding spot it burst out of when found (or the pen a resident set out from), so clients start it there
  fromResident?: string // a resident out for a walk with its friend (Resident.id); led home, it goes back in
  mutation?: string // a walking resident's mutation, so everyone sees its look
  grand?: { need: number; have: number; paid: boolean; helpers?: number } // a Grand Hunt beast (shared/data/grandHunt.json): pays everyone who logged it once `need` scholars have
}

// A sample lying on the grounds. Shared, but each player can collect it once.
export interface Pickup {
  id: string
  sampleId: string
  position: { x: number; y: number; z: number }
  expiresAt: number
  ownedBy?: string // only this player sees and collects it (a companion's forage find). Omitted means everyone
}

// ---------- Companion: the befriended creature while it follows its tamer (shared/data/companion.json) ----------

export interface CompanionConfig {
  forage: { rarityWeights: Record<Rarity, number>; distanceM: number; trotSeconds: number } // it trots this far away and turns up a sample of its own kind
  farewell: { guineas: number }
  present?: { guineas: number } // showing a friend to the Librarian (once per species): his catalogue entry, a keepsake point and these Guineas
  moment?: { afterSeconds: number; watchAfterSeconds: number; weights: { forage: number; trick: number } } // its one surprise per walk (client ui/companion.ts)
  hunt?: { sniffM: number; bonusSeconds: number } // it sniffs out the right hiding spot of a den within sniffM of its friend; each find keeps it bonusSeconds longer
  placeholder?: boolean
}

// A special encounter (shared/data/encounters.json): one engine, one row per kind. The tamer starts it with their
// companion; scholars in range join; everyone who joined performs, then poses on a countdown with the screen clear for
// a clip, and is rewarded (more for a bigger group). Stamped in the field guide as "<stamp> <creature>".
export interface EncounterDef {
  id: string
  name: string
  verb: string // the companion card's button
  invite: string // after "<name>'s <creature>"
  stamp: string // field-guide keepsake, before the creature's name
  joinSeconds: number
  performSeconds: number
  countdownSeconds: number
  poseSeconds: number // screen kept clear this long after "Strike a pose!"
  rangeM: number // join within this distance of the creature
  emote: string // built-in avatar emote while performing (the first of `emotes` when that is set)
  poseEmote: string // built-in avatar emote at the pose
  emotes?: string[] // built-in emotes cycled while performing, for variety (KJ, 12 Nov)
  poseEmotes?: string[] // one picked at random for the pose
  music?: string[] // tracks; every client picks the same one per running encounter
  creatures?: CreatureId[] // which creatures offer this encounter; omitted = any creature not listed elsewhere
  fx?: 'lanterns' // a scene effect around the creature while it runs (Lantern vigil: a ring of floating lanterns)
  reward: { guineas: number; perJoiner: number; maxJoiners: number } // guineas + perJoiner for each other scholar, up to maxJoiners
  placeholder?: boolean
}

// Scholar ranks (shared/data/ranks.json, shared/ranks.ts).
export interface RankConfig {
  points: { sighting: number; sampleKind: number; befriendedSpecies: number; keepsake: number; goal: number; care?: number }
  ranks: { title: string; from: number }[] // ascending by `from`
  placeholder?: boolean
}

// The Sanctuary (shared/data/sanctuary.json, shared/sanctuary.ts).
export interface SanctuaryConfig {
  capacity: number // residents kept before any pen upgrade
  settleHint?: string // said when a plain friend settles in: the reason to return (KJ, 1 Dec)
  dailyChance: number // each day a resident without a mutation has this chance of gaining one
  catchUpDays: number // days missed while away still roll, up to this many
  mutations: MutationDef[]
  care?: { growPerPoint: number; firstMealFed: number; stages: { name: string; from: number }[] } // KJ, 10 Dec: feeding grows a resident (shared/sanctuary.ts)
  feed?: { perPoint: number; maxBonus: number } // spare bait fed to a resident adds points; each point raises its next daily mutation chance by perPoint, up to maxBonus
  admireGuineas?: number // admiring another's Sanctuary pays both this, once per Sanctuary per day
  welcomeGrant?: number // paid when a player's first resident moves in
  placeholder?: boolean
}

// A mutation a resident can gain in the Sanctuary: a new look. The Sanctuary is a refuge: it earns nothing.
export interface MutationDef {
  id: string
  name: string // before the creature's name: "Moonlit Bigfoot"
  color: [number, number, number] // tint (0..1, sRGB-ish); blended with the creature's own colour
  glow: number // emissive strength, 0 = none
  scale: number // size ×
  weight: number // how likely, relative to the others
  skin?: boolean // a model has its own texture for this mutation: <creature>_toon_<id>.jpg (tools/mutation_textures.py)
  rim?: [number, number, number] // the model's outline in this colour instead of black
  pulse?: number // seconds for one slow breath of the rim's brightness
  fx?: { color: [number, number, number]; rate: number; size: number; life: number; gravity: number } // a few soft particles, for creatures still greybox (negative gravity rises)
}

// One player's Sanctuary as everyone sees it (the server sends these for the players present).
export interface PenView {
  address: string
  name: string | null
  pen: number // index into layout.sanctuaries
  residents: Pick<Resident, 'id' | 'creature' | 'rarity' | 'weightKg' | 'mutation'>[]
}

// A befriended creature living in its friend's Sanctuary.
export interface Resident {
  id: string // "<spawnId>@<tamedAt>": unique across server restarts
  spawnId: string // the creature it was, so a Farewell during its walk releases it
  creature: CreatureId
  rarity: Rarity
  weightKg: number
  keptAt: number
  mutation?: string // a mutation id (sanctuary.json mutations) it gained living here
  rolledDay?: string // UTC date of its last daily mutation roll
  fed?: number // feeding points since its last roll (spare bait, shared/sanctuary.ts feedPoints)
  fedDay?: string // UTC date of its last meal (shared/sanctuary.ts feedDay: the first meal of a day counts more)
}

// Tracking (shared/data/tracking.json, shared/tracking.ts).
export interface TrackingConfig {
  enabled: boolean
  spots: number // hiding spots around a den; the creature is in one
  spotRadiusM: number
  denApartM: number // two dens' centres stay at least this far apart // how far the spots stand from the den's centre
  signs: number // signs on the trail leading to the den
  trailLengthM: number // how far out the trail starts
  buildingClearM: number // trails keep this far outside the Academy footprint (layout.building)
  searchReachM: number // a spot can be searched from this close to its edge (when the server knows the player's position)
  spotWidths: number[] // each hiding spot (bush, boulder, thicket) is this many times the creature's width
  spotMinWidthM: number // and never narrower than this
  maxBolts: number // wrong searches that send it on to the next den
  hideSeconds: number // unfound this long, it slips away
  twitchEverySeconds: number // the right spot rustles this often (the clue)
  fogTwitchEverySeconds: number // the same in a fog bank
  fogSignAlpha: number // signs' opacity in a fog bank (times their usual)
  placeholder?: boolean
}

// Where a hiding creature is hidden (shared/tracking.ts). The server decides and keeps it; clients draw it.
export interface Den {
  spots: Spot[] // the hiding spots; the creature is in spots[right]
  right: number
  from: Spot // where its trail of signs starts
  waypoint: number // index into its path's points: the den's centre
  bolts: number // how often a wrong search has sent it on
}

// Weather (shared/data/weather.json, shared/weather.ts).
export interface WeatherConfig {
  fogBank: {
    everyMinutes: [number, number] // random wait between fog banks
    lastsMinutes: number
    density: number // EnvironmentFog density at its thickest
    rampSeconds: number // fades in and out over this long
    rareMultiplier: number // gilded and iridescent spawn weights times this while it lasts
    spawnSoonSeconds: number // the next creature comes this soon after it starts
    startNotice: string
    endNotice: string
    firstAfterMinutes?: number // a player's first fog bank comes this long into their visit
    minGapMinutes?: number // but never sooner than this after the last one ended
  }
  // The day and night cycle (KJ, 18 Nov): one real day-night loop every `minutes`, on server time so everyone shares it (phase = 0..1).
  // Day to duskFrom, dusk darkens to nightFrom, full night to nightTo, dawn back to day at dawnTo. The sky warms from warmFrom.
  // Rare tiers are likelier (night.rareMultiplier) from rareFrom to nightTo. Tuned for a 15 minute session: one full night every 10 minutes.
  cycle: { enabled: boolean; minutes: number; duskFrom: number; nightFrom: number; nightTo: number; dawnTo: number; warmFrom: number; rareFrom: number; maxDark?: number /* 0..1: how far the fog goes to night (KJ, 5 Dec: never too dark); 1 or absent = all the way */ }
  night: {
    enabled: boolean // false: no lamp in the world and the server refuses it (off for the first multiplayer playtest)
    lastsMinutes: number // the lamp's night lasts this long
    rampSeconds: number // sky and fog change over this long at each end
    rareMultiplier: number // gilded and iridescent spawn weights times this while it lasts
    cooldownMinutes: number // after a night ends, the lamp cannot be lit again for this long (for everyone)
    spawnSoonSeconds: number
    skyTime: number // time of day (seconds) the sky moves to at the darkest
    fogDensity: number
    fogColor: [number, number, number]
    startNotice: string
    endNotice: string
    lockedNotice: string // refused: the player has not finished onboarding
    busyNotice: string
    coolNotice: string // followed by the time left
  }
  placeholder?: boolean
}

// The background soundscape (shared/data/ambience.json, client only).
export interface AmbienceLayer {
  name: string
  clips: string[]
  everySeconds: [number, number] // random wait between one-shots
  distanceM: [number, number] // from the player, toward the forest
  volume: [number, number]
  pitch: [number, number]
  indoorFactor: number // volume and frequency inside the Academy's floors
  hushed: boolean // falls silent while a wild creature is near
}
export interface ScoreStem {
  name: string
  volume: number // on the lawn
  indoorVolume: number // inside the Academy's floors
  nearVolume: number // while a wild creature is near
}
export interface AmbienceConfig {
  // tracks: each played once, in this order and round again, with restSeconds of air alone between them
  score: { fadePerSecond: number; restSeconds: [number, number]; tracks: { src: string; seconds: number }[]; stems: ScoreStem[] } // stems: the layers' levels (one today)
  whistle?: { src: string; loopSeconds: number; volume: number } // a wind whistle that swells with the dark and with fog banks
  dust: { src: string; loopSeconds: number; volume: number; nearM: number; farM: number } // the dust motes' music: full volume within nearM of a sample, silent beyond farM
  clipSeconds: Record<string, number> // each looped file's length: a finished copy is switched off (client/loopCopies.ts)
  beds: string[] // steady wind, each with baked fades; overlapped so no loop point is ever heard
  bedSeconds: number
  bedOverlapSeconds: number
  bedFadeSeconds: number // the wind's slow rise and fall, applied over the files' own short fades
  bedVolume: number
  bedIndoorFactor: number
  layers: AmbienceLayer[]
  creatureNear: { withinM: number; hushSeconds: number; cooldownSeconds: number } // the birds go quiet and the score's eerie stem rises
  musicDuck: number // the air's volumes times this while encounter music plays (the score stops)
  placeholder?: boolean
}

// A running encounter (live, not persisted). Times are server epoch ms.
export interface LiveEncounter {
  spawnId: string
  encounterId: string
  creature: CreatureId
  host: string
  joinUntil: number // joining closes and the performance starts
  poseAt: number // performance ends: countdown before this, pose after
  endsAt: number // screen comes back, rewards paid
  joined: string[] // addresses, host first
}

// ---------- Intents: client asks, server validates ----------

export type Intent =
  | { type: 'sight'; spawnId: string; seen?: { x: number; z: number } } // seen: where their screen drew it
  | { type: 'stakeout'; baitId: string; spot: number } // set bait on a dish stone (shared/stakeout.ts)
  | { type: 'collectDish' } // take what the visitor left (or the bait back, if nobody came yet)
  | { type: 'drink' } // a hot drink from Mrs Thistle: hearts back to full
  | { type: 'spot'; spawnId: string } // a rare creature came into view: notes the tier as seen, without logging it (logging needs its page half full)
  | { type: 'collectSample'; pickupId: string; sampleId: string } // pickupId names the world pickup, sampleId cross-checks it
  | { type: 'identify'; sampleId: string; creature: CreatureId }
  | { type: 'offerBait'; spawnId: string; baitId: string; quality?: OfferQuality; seen?: { x: number; z: number } } // quality: the timing tap (client/ui/offer.tsx)
  | { type: 'sellSample'; sampleId: string; count: number }
  | { type: 'buyBait'; baitId: string; count: number }
  | { type: 'sellBait'; baitId: string; count: number } // sell foraged bait to Mrs Thistle at the counter (KJ, 24 Nov)
  | { type: 'placeTrap'; baitId: string }
  | { type: 'collectTrap' }
  | { type: 'claimQuest'; questId: string }
  | { type: 'claimCommission'; commissionId: string }
  | { type: 'buyUpgrade'; upgradeId: string }
  | { type: 'forage'; spawnId: string; x: number; z: number } // x, z: where the client stands, used only when the server has no position (phones)
  | { type: 'farewell'; spawnId: string }
  | { type: 'feedbackThanks' } // answered the feedback form at the lectern: economy.feedbackGuineas, once
  | { type: 'findBelonging'; id: string } // pick up one of the Dean's belongings (V1 phase 6b)
  | { type: 'collectForage'; pickupId: string; itemId: string } // pick up a foraged ingredient (V1 phase 4c)
  | { type: 'sketch'; spawnId: string; stars?: number; pose?: string; side?: string; seen?: { x: number; z: number } } // photograph a creature (the intent keeps its old name; stars 1-3 from the viewfinder, shared/data/research.json photo) (even one that is only a shape yet): fills a research-page slot, once per spawn
  | { type: 'seenScene'; id: string } // a goal cutscene has played (stamp scene:<goal id>), so it never plays again
  | { type: 'present'; spawnId: string } // show your companion to the Librarian
  | { type: 'startEncounter'; spawnId: string; encounterId: string }
  | { type: 'joinEncounter'; spawnId: string }
  | { type: 'toggleLantern'; on: boolean } // light or hide the lantern upgrade
  | { type: 'saveSettings'; settings: PlayerSettings } // the Settings panel
  | { type: 'search'; spawnId: string; spot: number } // search one hiding spot of a hiding creature (tracking)
  | { type: 'lamp' } // the courtyard lamp was lit (the server checked the night rules first)
  | { type: 'drop'; itemId: string; count: number } // put bait down for good (the satchel is full); samples are never dropped, they are filed
  | { type: 'feed'; residentId: string; itemId: string; quality?: OfferQuality } // quality: the feeding ring (perfect grows it half as much again); feed one spare bait to a resident at your pen: it grows, and its chance of a mutation overnight rises
  | { type: 'stash'; itemId: string; count: number } // put bait from the satchel into the Sanctuary larder, at your pen
  | { type: 'fetch'; itemId: string; count: number } // take bait out of the larder into the satchel
  | { type: 'settle'; spawnId: string } // lead your companion into your Sanctuary: it becomes a resident (or a walking resident goes home)
  | { type: 'walkResident'; residentId: string } // take a resident out for a walk as your companion
  | { type: 'snap'; residentId: string; stars: number } // a polaroid of your own resident for the field guide's album (shared/album.ts)
  | { type: 'release'; residentId: string } // let a resident go back to the wild, from anywhere (a full Sanctuary asks)

// ---------- Intent results: what the server reports after applying one intent ----------

export interface GameEvent {
  verb: QuestVerb
  creature: CreatureId
  count: number
  weightKg: number | null // set for sight and tame
  rarity?: Rarity // the specimen's or sample's tier, for sight, tame, sample and identify
  item?: string // the plant picked, for forage
  source?: 'play' | 'trap' // where it came from; omitted means play. Paid quests count play only
}

export interface IntentResult {
  ok: boolean // false = rejected, nothing changed
  changed: boolean // true = the record changed and must be saved
  events: GameEvent[] // quest progress input for module 4
  notices: string[] // short player-facing texts
  unlocked: CreatureId[] // creatures this intent unlocked
  completed?: string[] // quest ids this intent completed (the server logs paid ones for Marketplace Credits)
  debug?: string // a line for the server log, e.g. the measured distance when an offer is refused
  tooFar?: boolean // refused only on the server's (lagging) copy of the player's position: worth a retry
}

// A keeper NPC behind a desk (shared/data/keepers.json, client/world/keepers.ts).
export interface KeeperDef {
  id: string
  name: string
  title: string
  desk: 'counter' | 'library' | 'upgrades'
  offset: { x: number; z: number }
  yawDeg: number
  body: 'female' | 'male'
  wearables: string[]
  skin: [number, number, number]
  hair: [number, number, number]
  greet: string[]
  goal: Partial<Record<string, string>>
  arrives?: 'firstTame' // absent until the story brings them: they walk in from the Academy's door after the player's first befriend (KJ, 24 Nov)
  placeholder?: boolean
}

// The wilds (shared/data/wilds.json, generated by shared/wilds.ts): the forest ring around the lawn as four seeded
// areas that open by scholar rank. Rects are [x0, z0, x1, z1] in scene metres; sizes are [min, max] in metres.
export type WildShape = 'box' | 'sphere' | 'cylinder' | 'cone'
export interface WildKindDef {
  model?: { src: string; heightM: number; reachM: number } // drawn in place of the shape: its height and widest reach from the trunk in its file
  skin?: { model: 'bush' | 'rockA' | 'rockB'; eachM?: number } // KJ's bush or rocks on a box of this size; eachM: a row of them
  shape: WildShape
  w: [number, number] // width (diameter for round shapes)
  h: [number, number] // height
  d?: [number, number] // depth (defaults to the width)
  sink?: number // fraction of the height below the ground
  lift?: number // metres above the ground (a canopy)
  color: string
  landmark?: boolean // always drawn; otherwise clutter, drawn only near the player
  collider?: boolean // physics collider (never pointer)
}
export interface WildDef {
  id: string
  name: string
  opensAt: string // a ranks.json title
  rect: [number, number, number, number]
  gate: [number, number] // where it meets the lawn; its paths start here
  seed: number
  ground: string
  paths: number
  props: { kind: string; spacingM: number }[]
}
export interface WildsConfig {
  edgeMarginM: number
  cull: { cellM: number; clutterM: number }
  path: { widthM: number; waypoints: number; edgeM: number; minLengthM: number; color: string } // edgeM: paths keep this far inside the rect; a path heads for the far end of the wild unless the near end is minLengthM away
  den: { clearM: number; color: string }
  gates: { wallH: number; wallT: number; cardW: number; cardH: number; alpha: number; signH: number; haze: { rangeM: number; density: number }; locked: string; opened: string; refused: string } // a locked wild's mist wall (cards and an invisible physics wall), its gate sign, and the notice when it opens
  kinds: Record<string, WildKindDef>
  wilds: WildDef[]
  placeholder?: boolean
}
export interface WildProp {
  kind: string
  x: number
  z: number
  yawDeg: number
  w: number
  h: number
  d: number
}
export interface WildLayout {
  id: string
  paths: [number, number][][] // from the gate inward; same shape as PathDef.points
  dens: [number, number][] // clearings on the paths where creatures can hide
  props: WildProp[]
}

// The Grand Hunt (shared/data/grandHunt.json).
export interface GrandHuntConfig {
  reachExtraM: number // added to the bait offer reach for the great beast
  enabled: boolean
  minPlayers: number // scholars past onboarding present before one starts
  need: number // different scholars who must log the beast (never more than are present)
  firstAfterMinutes: number
  everyMinutes: [number, number]
  hideSeconds: number
  foundSeconds: number // how long it stays once found
  weightX: number // fallback weight multiplier
  sizeX: number // the beast is this many times its kind's biggest ordinary size (weightForBigness)
  reward: number // Guineas to each scholar who logged it
  warnSeconds: number // the countdown shown before a hunt begins
  gatherCount: number // this many scholars standing together start the countdown early
  gatherRangeM: number
  gatherCooldownMinutes: number // an early start waits this long after the last hunt began
  helpers: { enabled: boolean; soloFirstAfterMinutes: number; rewardX: number; joinNotice: string; doneNotice: string } // NPC scholars (scholars.json) fill the missing places so a solo player can finish a hunt; they step aside as real scholars join, and the reward is rewardX of the full one
  warnNotice: string
  startNotice: string
  doneNotice: string
  placeholder?: boolean
}
