// The common-room counter, as a conversation with the Quartermaster (KJ, 17 Nov: dialogue, not a 2D ledger). She sells
// each bait on the dialogue's choice list (a creature's bait is listed once it has been identified at the library) and
// confirms each sale in her own words. The upgrades ledger (satchels, compass, lantern, Sanctuary) is Mr Brasswick's (outfitter.tsx),
// the one list too long for a conversation. The 3D bait display comes later. The server decides every purchase.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { currentGoal } from '../../../shared/goals'
import { catalogue } from '../../../shared/rumours'
import { thistleHints } from '../../../shared/taste'
import { satchelFull, spareBait } from '../../../shared/satchel'
import { DRINK_PRICE, heartsOf, MAX_HEARTS } from '../../../shared/health'
import itemsJson from '../../../shared/data/items.json'
import { ItemDef, UpgradeDef } from '../../../shared/types'
import { shopOffers, shopPick, upgradeLevel } from '../../../shared/upgrades'
import { site } from '../../../shared/layout'
import { client, sendIntent } from '../state'
import { hud } from '../hud'
import { Choice, keeperAt, lineFor, Node, startTalk } from './dialogue'
import { CREAM, FADED, GOLD, Icon, IconName, INK, layout, MAROON, ON_GOLD, openPanel, Pager, Panel, PANEL, PANEL_DIM, panelShowing, press, pulse, raised, sized, tapped, Text } from './kit'


export const COUNTER_DESK = site.counter // Buy bait (shared/data/layout.json)
export const COUNTER_REACH_M = 4

// The upgrades shop (KJ, 30 Nov: clearer for new players): six picture cards a page on the left, the picked one explained on the right
// with the only button that spends. page null: turn to the picked card.
const PER_PAGE = 6
const shop = { kind: null as UpgradeDef['kind'] | null, page: null as number | null, boughtAt: 0 }
const REBUY_MS = 900 // the next size takes the bought one's place: a second tap in the same moment must not buy that too
const SAID_MS = 6000
const OF_A_PURCHASE = /^(Bought: |Your Sanctuary is ready)/ // shared/upgrades.ts boughtLine
const PICTURE: Record<UpgradeDef['kind'], IconName> = {
  sanctuary: 'sanctuary', satchel: 'satchel', compass: 'compass', stride: 'footprint', lantern: 'lantern', spyglass: 'eye', larder: 'berries',
  loupe: 'magnifier', boots: 'feather', offer: 'wave', treats: 'candy', pen: 'paw', jars: 'sample', bursary: 'coin', grant: 'coin'
}
const SHOP = {
  desktop: { gap: 10, icon: 52, name: 18, nameH: 46, price: 20, priceH: 32, bigIcon: 88, title: 28, titleH: 44, text: 19, textH: 100, level: 15, levelH: 28, btn: 22, btnH: 62, task: 13, taskH: 20 },
  mobile: { gap: 5, icon: 24, name: 12, nameH: 28, price: 13, priceH: 20, bigIcon: 36, title: 16, titleH: 24, text: 12, textH: 62, level: 10, levelH: 18, btn: 15, btnH: 40, task: 9, taskH: 14 }
}

const quartermaster = () => keeperAt('counter')
// The hot drink scene is world/tea.ts's; it hands itself in here.
let pourDrink: (() => void) | null = null
export const onDrink = (fn: () => void) => void (pourDrink = fn)
const hurtNow = () => !!pourDrink && heartsOf(client.record) < MAX_HEARTS
export function openCounter() {
  const k = quartermaster()
  const full = satchelFull(client.record) && spareBait(client.record).length > 0
  const line = hurtNow() ? 'You look hurt, dear. A hot drink will help.' : full ? "Your satchel is full, dear. I'll take what you can spare." : k ? lineFor(k) : 'What will it be?'
  startTalk(k ? k.name : 'The Shopkeeper', counterNode(line), COUNTER_DESK)
}

// Mrs Thistle no longer sells bait (KJ, 24 Nov). The upgrades are Mr Brasswick's, at the kit stand beside her (KJ, 4 Dec: he came back).
function counterNode(text: string): Node {
  const spare = spareBait(client.record)
  const pays = spare.reduce((n, s) => n + s.guineas, 0)
  const sell: Choice[] = spare.length > 0 ? [{ label: `Sell spare bait  ·  +${pays} Guineas`, glyph: 'coin', beckon: satchelFull(client.record), go: sellSpare }] : []
  const ask: Choice[] = askable().length > 0 ? [{ label: 'What do they eat?', go: askNode }] : []
  const price = (client.record?.guineas ?? 0) >= DRINK_PRICE ? `${DRINK_PRICE} Guineas` : 'Free'
  const drink: Choice[] = hurtNow() ? [{ label: `Hot drink  ·  ${price}`, glyph: 'mug', beckon: true, go: () => (pourDrink?.(), null) }] : []
  return { text, choices: [...drink, ...sell, ...ask, { label: 'Not now', go: () => null }] }
}

// Foraged bait sold back to her (KJ, 24 Nov): one tap sells every spare (30 Nov, one answer to teach).
function sellSpare(): Node {
  let sold = 0
  let pays = 0
  for (const s of spareBait(client.record)) {
    if (!sendIntent({ type: 'sellBait', baitId: s.id, count: s.count })) continue
    sold += s.count
    pays += s.guineas
  }
  const text = sold > 0 ? `${pays} Guineas for ${sold} spare bait, dear. There is room again.` : 'I cannot take any just now, dear.'
  return { text, choices: [{ label: 'Thank you', go: () => null }] }
}

// Mrs Thistle as the bait specialist (KJ, 25 Nov): plain hints about a creature's tastes, a little more once it has reacted to something.
const askable = () => catalogue.filter((c) => (client.record?.creatures[c.id]?.sightings ?? 0) > 0)
function askNode(): Node {
  return {
    text: 'Which one, dear?',
    choices: [
      ...askable().map((c) => ({ label: c.name, go: () => hintNode(c.id, c.name) } as Choice)),
      { label: 'Never mind', go: () => null }
    ]
  }
}
function hintNode(id: string, name: string): Node {
  const known = client.record?.research?.[id]?.favourite
  const fav = known ? itemById(known)?.name : undefined
  const hints = thistleHints(client.record, id)
  const tried = Object.keys(client.record?.research?.[id]?.bait ?? {}).length
  const body = hints.length > 0 ? hints.join(' ') : 'I could not say, dear.'
  return {
    text: `${name}? ${body}${fav ? ` And you know it loves ${fav}.` : tried === 0 ? ' Try a few morsels and watch it.' : ''}`,
    choices: [{ label: 'Another', go: askNode }, { label: 'Thank you', go: () => null }]
  }
}

const itemById = (id: string) => (itemsJson as unknown as ItemDef[]).find((i) => i.id === id)
// The ledger panel, on the upgrades (opens straight onto them).
export function openUpgradesAt(at: { x: number; z: number }): null {
  shop.kind = null
  shop.page = null
  openPanel('counter', at)
  return null
}
export const upgradeGoal = () => ['upgrade', 'build'].includes(currentGoal(client.record)?.verb ?? '')


// The task asks for this one: the Sanctuary while it is to be bought, anything affordable while any upgrade will do.
const wanted = (u: UpgradeDef) => upgradeGoal() && (currentGoal(client.record)?.verb !== 'build' || u.kind === 'sanctuary')

function Price(u: UpgradeDef, affordable: boolean) {
  const S = sized(SHOP)
  const color = affordable ? ON_GOLD : FADED
  return (
    <UiEntity uiTransform={{ height: S.priceH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: { left: 8, right: 8 }, borderRadius: S.priceH / 2, flexShrink: 0 }} uiBackground={{ color: affordable ? GOLD : PANEL_DIM }}>
      <Icon name="coin" size={Math.round(S.priceH * 0.7)} color={color} />
      <UiEntity uiTransform={{ width: Math.round(`${u.price}`.length * S.price * 0.7) + 4, height: S.priceH, margin: { left: 4 } }}>
        <Text value={`${u.price}`} size={S.price} color={color} height={S.priceH} align="middle-center" nowrap />
      </UiEntity>
    </UiEntity>
  )
}

function Card(u: UpgradeDef, picked: boolean) {
  const S = sized(SHOP)
  const affordable = u.price <= (client.record?.guineas ?? 0)
  const task = upgradeGoal() && currentGoal(client.record)?.verb === 'build' && u.kind === 'sanctuary'
  return (
    <UiEntity
      key={`card_${u.kind}`}
      uiTransform={{ width: '31.3%', height: '48%', margin: { left: '1%', right: '1%', bottom: '2%' }, padding: 2, borderRadius: 8, borderWidth: picked ? 4 : 2, borderColor: picked ? GOLD : FADED, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      uiBackground={{ color: tapped(`card_${u.kind}`, PANEL) }}
      onMouseDown={press(`card_${u.kind}`, () => (shop.kind = u.kind))}
    >
      <Icon name={PICTURE[u.kind]} size={S.icon} color={affordable ? GOLD : FADED} />
      <Text value={u.name} size={S.name} color={INK} height={S.nameH} align="middle-center" grow />
      {Price(u, affordable)}
      {task && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, right: 0 }, width: Math.round(S.task * 6), height: S.taskH, borderRadius: 5 }} uiBackground={{ color: GOLD }}>
          <Text value="Your task" size={S.task} color={ON_GOLD} height={S.taskH} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}

function Detail(u: UpgradeDef) {
  const mine = OF_A_PURCHASE.test(hud.notice) || hud.notice === hud.refusal // not whatever else happens to be said just then (KJ, 25 Dec)
  const said = mine && Date.now() < hud.noticeUntil && Date.now() - shop.boughtAt < SAID_MS ? hud.notice : ''
  const S = sized(SHOP)
  const short = u.price - (client.record?.guineas ?? 0)
  const level = upgradeLevel(u)
  const nudge = short <= 0 && wanted(u)
  const buy = () => {
    if (Date.now() - shop.boughtAt < REBUY_MS) return
    if (sendIntent({ type: 'buyUpgrade', upgradeId: u.id })) shop.boughtAt = Date.now()
  }
  return (
    <UiEntity uiTransform={{ width: '38%', height: '100%', margin: { left: '2%' }, padding: S.gap, borderRadius: 8, flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between' }} uiBackground={{ color: PANEL }}>
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center', flexShrink: 1, overflow: 'hidden' }}>
        <Icon name={PICTURE[u.kind]} size={S.bigIcon} color={GOLD} />
        <Text value={u.name} size={S.title} color={INK} height={S.titleH} align="middle-center" />
        {/* A purchase is confirmed here, where it was tapped (a footer line would squash the cards on a phone). */}
        <Text value={said || u.text} size={S.text} color={said ? MAROON : FADED} height={S.textH} align="middle-center" />
        {level && (
          <UiEntity uiTransform={{ width: '100%', height: S.levelH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {Array.from({ length: level.of }, (_, i) => (
              <UiEntity key={`pip${i}`} uiTransform={{ width: S.level, height: S.level, margin: { right: 4 }, borderRadius: S.level / 2, borderWidth: 2, borderColor: GOLD }} uiBackground={{ color: i < level.n - 1 ? GOLD : PANEL }} />
            ))}
            <UiEntity uiTransform={{ width: Math.round(S.level * 10), height: S.levelH, margin: { left: 4 } }}>
              <Text value={`Buys level ${level.n} of ${level.of}`} size={S.level} color={FADED} height={S.levelH} nowrap />
            </UiEntity>
          </UiEntity>
        )}
      </UiEntity>
      {short <= 0 ? (
        <UiEntity uiTransform={{ width: '100%', height: S.btnH, borderRadius: 8, ...raised(nudge ? pulse(CREAM, MAROON) : ON_GOLD, nudge ? 4 : 2, 'shopBuy'), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: tapped('shopBuy', GOLD) }} onMouseDown={press('shopBuy', buy)}>
          <Text value={`Buy for ${u.price}`} size={S.btn} color={ON_GOLD} height={S.btnH} align="middle-center" />
        </UiEntity>
      ) : (
        <UiEntity uiTransform={{ width: '100%', height: S.btnH, borderRadius: 8, borderWidth: 2, borderColor: FADED, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} uiBackground={{ color: PANEL_DIM }}>
          <Text value={`${short} Guineas to go`} size={S.btn} color={FADED} height={S.btnH} align="middle-center" />
        </UiEntity>
      )}
    </UiEntity>
  )
}

export function CounterBoard() {
  if (!panelShowing('counter')) return null
  const L = layout()
  const offers = shopOffers(client.record)
  const pick = shopPick(client.record, upgradeGoal() ? currentGoal(client.record)?.verb : undefined, shop.kind)
  if (pick && pick.kind !== shop.kind) {
    shop.kind = pick.kind // it stays picked while the Guineas change under it
    shop.page = null
  }
  const pages = Math.max(1, Math.ceil(offers.length / PER_PAGE))
  const page = Math.min(shop.page ?? Math.max(0, Math.floor(offers.findIndex((u) => u.kind === shop.kind) / PER_PAGE)), pages - 1)
  shop.page = page
  const turn = (i: number) => {
    shop.page = i
    shop.kind = offers[i * PER_PAGE]?.kind ?? null
  }
  const body = pick ? (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'row' }}>
      <UiEntity uiTransform={{ width: '60%', height: '100%', flexDirection: 'column' }}>
        <UiEntity uiTransform={{ width: '100%', flexGrow: 1, flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', overflow: 'hidden' }}>
          {offers.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((u) => Card(u, u.kind === pick.kind))}
        </UiEntity>
        {pages > 1 && <Pager index={page} count={pages} onGo={turn} />}
      </UiEntity>
      {Detail(pick)}
    </UiEntity>
  ) : (
    <Text value="You own every upgrade. More are coming." size={L.col.line} color={FADED} height={L.col.lineH * 2} align="middle-center" />
  )
  return <Panel title="Upgrades" footer="" body={body} />
}
