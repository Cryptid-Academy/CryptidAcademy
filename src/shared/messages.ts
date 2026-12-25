import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'

// The intents the client predicts with the shared rules and shows at once (client/state.ts sendIntent). The server
// stays quiet when it agrees with one, and speaks only to refuse (13 Nov: its echo of the client's notice, and the
// echo's slightly different text, made three banners per tap).
export const PREDICTED_INTENTS = ['identify', 'buyBait', 'sellBait', 'buyUpgrade', 'claimQuest', 'claimCommission', 'collectSample', 'collectForage', 'toggleLantern', 'sight', 'spot', 'drink', 'stakeout', 'collectDish', 'saveSettings', 'walkResident', 'release', 'snap', 'stash', 'fetch', 'feed', 'drop'] as const

// Typed contract between client and server. Add new intents and updates here only.
// Payloads that carry shared/types.ts objects travel as JSON strings and are validated server side.
export const Messages = {
  // Client -> Server
  // One message per Intent in shared/types.ts; the server maps each onto applyIntent.
  // claimQuest (module 4), placeTrap and collectTrap (module 5) are registered by their modules.
  ping: Schemas.Map({ dummy: Schemas.Boolean, active: Schemas.Boolean }), // active: the player moved or tapped since the last one (hours played, shared/drop.ts); // join and heartbeat; the first ping a server sees from a player triggers a full sync
  here: Schemas.Map({ x: Schemas.Float, z: Schemas.Float }), // where this player stands (client/state.ts reportHere): the server's only position source (16 Nov; deploy client and server together)
  sight: Schemas.Map({ spawnId: Schemas.String, seenX: Schemas.Float, seenZ: Schemas.Float }), // player clicked the current spawn; seen: as for offerBait
  stakeout: Schemas.Map({ baitId: Schemas.String, spot: Schemas.Int }), // set bait on a dish stone (shared/stakeout.ts)
  collectDish: Schemas.Map({ dummy: Schemas.Boolean }), // take what the stakeout left
  drink: Schemas.Map({ dummy: Schemas.Boolean }), // a hot drink from Mrs Thistle (hearts back to full)
  spot: Schemas.Map({ spawnId: Schemas.String }), // a rare creature is in view (KJ, 25 Nov: finding a gilded one must count as finding it)
  collectSample: Schemas.Map({ pickupId: Schemas.String, sampleId: Schemas.String }),
  identify: Schemas.Map({ sampleId: Schemas.String, creature: Schemas.String }),
  collectForage: Schemas.Map({ pickupId: Schemas.String, itemId: Schemas.String }), // gather a foraged ingredient
  claimPiece: Schemas.Map({ piece: Schemas.String }), // claim a Mothman set piece (shared/data/drop.json)
  voteAsked: Schemas.Map({ dummy: Schemas.Boolean }), // the Dean's question about more creatures was put to this scholar
  castVote: Schemas.Map({ want: Schemas.String, creature: Schemas.String }), // their answer (shared/data/vote.json); creature '' with want 'no'
  findBelonging: Schemas.Map({ id: Schemas.String }), // gather one of the Dean's belongings
  sketch: Schemas.Map({ spawnId: Schemas.String, stars: Schemas.Int, pose: Schemas.String, side: Schemas.String, seenX: Schemas.Float, seenZ: Schemas.Float }), // photograph a creature for its research page (stars 1-3; the message keeps its old name)
  hold: Schemas.Map({ spawnId: Schemas.String, on: Schemas.Boolean }), // keep a creature standing still while its scholar offers bait or sketches it (shared/motion.ts holds)
  offerBait: Schemas.Map({ spawnId: Schemas.String, baitId: Schemas.String, quality: Schemas.String, seenX: Schemas.Float, seenZ: Schemas.Float }), // seen: where their screen drew it (a shy creature backs off from its path) // quality: 'perfect' | 'good' | '' (the timing tap)
  sellSample: Schemas.Map({ sampleId: Schemas.String, count: Schemas.Int }),
  buyBait: Schemas.Map({ baitId: Schemas.String, count: Schemas.Int }),
  sellBait: Schemas.Map({ baitId: Schemas.String, count: Schemas.Int }),
  claimQuest: Schemas.Map({ questId: Schemas.String }),
  claimCommission: Schemas.Map({ commissionId: Schemas.String }),
  buyUpgrade: Schemas.Map({ upgradeId: Schemas.String }), // satchel sizes and the compass, at the counter
  forage: Schemas.Map({ spawnId: Schemas.String, x: Schemas.Float, z: Schemas.Float }), // companion: x, z = where the client stands (phones only)
  present: Schemas.Map({ spawnId: Schemas.String }), // companion: show it to the Librarian (17 Nov: deploy client and server together)
  seenScene: Schemas.Map({ id: Schemas.String }), // a goal cutscene has played (stamped on the record)
  funnelStep: Schemas.Map({ step: Schemas.String }), // step tracking: one only the client can see (shared/funnel.ts CLIENT_STEPS; deploy client and server together)
  feedbackThanks: Schemas.Map({ dummy: Schemas.Boolean }), // the feedback form was answered: a one-off thank-you in Guineas
  farewell: Schemas.Map({ spawnId: Schemas.String }), // companion: say goodbye, it heads home
  startEncounter: Schemas.Map({ spawnId: Schemas.String, encounterId: Schemas.String }), // companion: start its special encounter
  joinEncounter: Schemas.Map({ spawnId: Schemas.String }), // join someone's running encounter
  toggleLantern: Schemas.Map({ on: Schemas.Boolean }), // light or hide the lantern upgrade
  search: Schemas.Map({ spawnId: Schemas.String, spot: Schemas.Int }), // search one hiding spot (tracking)
  drop: Schemas.Map({ itemId: Schemas.String, count: Schemas.Int }), // drop bait
  feed: Schemas.Map({ residentId: Schemas.String, itemId: Schemas.String, quality: Schemas.String }), // spare bait to a resident
  stash: Schemas.Map({ itemId: Schemas.String, count: Schemas.Int }), // bait into the Sanctuary larder
  fetch: Schemas.Map({ itemId: Schemas.String, count: Schemas.Int }), // bait out of it
  settle: Schemas.Map({ spawnId: Schemas.String }), // lead your companion into your Sanctuary
  walkResident: Schemas.Map({ residentId: Schemas.String }), // take a resident out for a walk
  release: Schemas.Map({ residentId: Schemas.String }), // let a resident go
  snap: Schemas.Map({ residentId: Schemas.String, stars: Schemas.Int }), // an album polaroid of a resident
  admire: Schemas.Map({ owner: Schemas.String }), // admire another player's Sanctuary
  saveSettings: Schemas.Map({ arrows: Schemas.Boolean, music: Schemas.Float, sfx: Schemas.Float, ambience: Schemas.Float, arrowsAsked: Schemas.Boolean, introSeen: Schemas.Boolean, hideNametags: Schemas.Boolean, uiSize: Schemas.Int }), // the Settings panel (arrowsAsked 13 Nov: deploy client and server together)
  adminResetGoals: Schemas.Map({ address: Schemas.String }), // admin only, checked on the server: restart a player's goal track
  adminResetQuests: Schemas.Map({ address: Schemas.String }), // admin only: restart a player's quests this week (and drop them from this week's credits log)
  adminResetGuide: Schemas.Map({ address: Schemas.String }), // admin only: forget every creature and sample a player has seen (field guide back to new)
  lightLamp: Schemas.Map({ dummy: Schemas.Boolean }), // light the courtyard lamp: night falls for a few minutes (after onboarding; shared cooldown)
  adminNight: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: night falls now (ignores the cooldown and onboarding gate)
  adminMutate: Schemas.Map({ address: Schemas.String }), // admin only: give each of a player's Sanctuary residents the next mutation in turn (to see them all)
  adminTracking: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: a summary of the online scholars' return counters (visits, loops)
  adminGrandHunt: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: start a Grand Hunt now (to test it)
  adminVote: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: ask for the community vote's counts and who answered what
  adminHour: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: add an hour of active play to your own record (to test the Mothman set)
  adminGuineas: Schemas.Map({ amount: Schemas.Int }), // admin only: add Guineas to your own purse (to test prices and upgrades)
  adminUnlock: Schemas.Map({ creature: Schemas.String }), // admin only: catalogue a creature for yourself now, whatever your rank (to test it)
  adminFog: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: start a fog bank now (to test it)
  adminClearFirsts: Schemas.Map({ dummy: Schemas.Boolean }), // admin only: empty the Book of Firsts (test names, before real players)
  adminResetNewPlayer: Schemas.Map({ address: Schemas.String }), // admin only: start a player over as brand new (replay onboarding)
  // Server -> Client
  pong: Schemas.Map({ serverTime: Schemas.Int64, ticksPerS: Schemas.Int }), // ticksPerS: server engine ticks in the last few seconds, per second (messages leave once per tick)
  playerState: Schemas.Map({ json: Schemas.String }), // PlayerRecord for this player only
  spawnsUpdate: Schemas.Map({ json: Schemas.String }), // Spawn[] (every live creature), sent to everyone
  encountersUpdate: Schemas.Map({ json: Schemas.String }), // LiveEncounter[] (every running special encounter), sent to everyone
  grandUpdate: Schemas.Map({ startAt: Schemas.Int64 }), // when the Grand Hunt begins (server ms); 0 = none announced
  firstsUpdate: Schemas.Map({ json: Schemas.String }), // WorldRecord['firsts'] (the library's book of firsts)
  forageUpdate: Schemas.Map({ json: Schemas.String }), // Pickup[] of foraged ingredients this player has not gathered (sampleId = the ingredient's item id)
  pickupsUpdate: Schemas.Map({ json: Schemas.String }), // Pickup[] this player has not collected yet
  podiumsUpdate: Schemas.Map({ json: Schemas.String }), // WorldRecord['podiums'] | null (null = unavailable, show silhouettes)
  creditPlaces: Schemas.Map({ week: Schemas.String, left: Schemas.Int }), // Marketplace Credits places still open this ISO week, for the paid quest card
  pieceResult: Schemas.Map({ piece: Schemas.String, ok: Schemas.Boolean, text: Schemas.String }), // how a Mothman set claim went, for the reveal (client/ui/rewardCard.tsx)
  notice: Schemas.Map({ text: Schemas.String, refused: Schemas.Boolean, item: Schemas.String }), // item: its picture beside the words, or ''
  // short toast text for this player; refused: something they tried was refused (the client plays the error sound)
  pickupSettled: Schemas.Map({ pickupId: Schemas.String, ok: Schemas.Boolean }), // the server's answer to one collect tap, sent before the player record that reflects it (shared/pending.ts)
  sightingLogged: Schemas.Map({ spawnId: Schemas.String }), // this player has this spawn in their field guide
  sightingRefused: Schemas.Map({ spawnId: Schemas.String }), // a tap to log it was turned down: it can be tried again
  sightingsForgotten: Schemas.Map({}), // an admin wiped this player's field guide: nothing on the grounds is logged for them
  spawnTimer: Schemas.Map({ at: Schemas.Int64 }), // server time the next creature is due, or 0 when none is waiting
  adminStatus: Schemas.Map({ on: Schemas.Boolean }), // this player may use the admin panel
  voteReport: Schemas.Map({ json: Schemas.String }), // VoteReport (shared/vote.ts), to the admin who asked only
  lanternsUpdate: Schemas.Map({ json: Schemas.String }), // string[]: addresses of players present with a lit lantern, sent to everyone
  weatherUpdate: Schemas.Map({ fogFrom: Schemas.Int64, fogUntil: Schemas.Int64, nightFrom: Schemas.Int64, nightUntil: Schemas.Int64 }), // the current or last fog bank (server ms), sent to everyone
  ranksUpdate: Schemas.Map({ json: Schemas.String }), // Record<address, rank title> for players present, sent to everyone
  leadersUpdate: Schemas.Map({ json: Schemas.String }), // Leader[] (the Scholars board), or null when the world record is unavailable
  pensUpdate: Schemas.Map({ json: Schemas.String }) // PenView[]: every present player's Sanctuary pen, owner and residents
}

export const room = registerMessages(Messages)

// A message handler that throws (or an async one that rejects) must not take anything else down with it (audit, 15 Dec): each handler is
// run inside its own try/catch, and a fault is logged with the message name (first time, then every 200th).
const messageFaults = new Map<string, number>()
function logFault(name: string, e: unknown) {
  const n = (messageFaults.get(name) ?? 0) + 1
  messageFaults.set(name, n)
  if (n === 1 || n % 200 === 0) console.log(`[safe] message "${name}" threw (${n}x): ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`)
}
try {
  const onMessage = room.onMessage.bind(room) as (name: string, cb: (d: unknown, c: unknown) => unknown) => unknown
  ;(room as unknown as { onMessage: typeof onMessage }).onMessage = (name, cb) =>
    onMessage(name, (d, c) => {
      try {
        const r = cb(d, c)
        if (r instanceof Promise) r.catch((e: unknown) => logFault(name, e))
      } catch (e) {
        logFault(name, e)
      }
    })
} catch (e) {
  console.log(`[safe] message handlers not wrapped: ${String(e)}`)
}
