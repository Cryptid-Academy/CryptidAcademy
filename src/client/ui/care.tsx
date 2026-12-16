// A resident's care card (KJ, 10 Dec: "feed and grow / care for my creatures in the sanctuary"). Tap one of your residents: its name,
// stage (Cub, Young, Grown, Elder) and weight, a bar through the stages, and Feed. Feed lists the spare bait it will eat (satchel and
// pantry, favourite first) and runs the offer ring (ui/offer.tsx: "feed should go into the food skill check"); a perfect meal grows it
// half as much again. Its first meal of the day: a better chance of a new look tonight, and the scholar's daily care points.
// Groom and play were cut (KJ: "we polish or we cut"). Photograph stays.
import { engine, Entity, EasingFunction, MeshRenderer, Transform, Tween, Billboard, BillboardMode, Material } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { isMobile } from '@dcl/sdk/platform'
import itemsJson from '../../../shared/data/items.json'
import creaturesJson from '../../../shared/data/creatures.json'
import { feedPoints, fedToday, growth, mealsToNext, mutationById, sanctuary, stageOf } from '../../../shared/sanctuary'
import { reactionTo } from '../../../shared/taste'
import { CreatureDef, ItemDef, OfferQuality, Resident } from '../../../shared/types'
import { playSeq, playSound } from '../sfx'
import { client, sendIntent, serverNow } from '../state'
import { reactResident } from '../world/sanctuary'
import { closePanel, FADED, GOLD, Icon, INK, ItemIcon, MAROON, openPanel, PANEL, PANEL_DIM, panelShowing, press, raised, sized, tapped, Text } from './kit'
import { startOffer } from './offer'
import { sparkleBurst } from './sparkle'

const items = itemsJson as unknown as ItemDef[]
const creatures = creaturesJson as unknown as CreatureDef[]
const SIZES = {
  desktop: { w: 470, title: 26, line: 17, lineH: 26, chip: 64, btn: { w: 150, h: 50, size: 19 } },
  mobile: { w: 340, title: 19, line: 13, lineH: 19, chip: 46, btn: { w: 104, h: 38, size: 14 } }
}

const care = { id: '', at: { x: 0, z: 0 }, picking: false, photo: null as null | (() => void) }
const residentNow = (): Resident | undefined => client.record?.residents?.find((r) => r.id === care.id)

export function openCare(residentId: string, at: { x: number; z: number }, photograph: () => void) {
  Object.assign(care, { id: residentId, at, picking: false, photo: photograph })
  openPanel('care', at)
}

// ---------- A meal in the pen (KJ, 10 Dec: "satisfying asmr") ----------
// A short score: a sniff, two slow chews and a swallow while it eats, then a heart that pops and floats off, and a purr.
const timeline: { at: number; go: () => void }[] = []
const later = (ms: number, go: () => void) => void timeline.push({ at: Date.now() + ms, go })
let heart: Entity | null = null
function heartOver(at: { x: number; z: number }, high: number) {
  if (!heart) {
    heart = engine.addEntity()
    MeshRenderer.setPlane(heart)
    Billboard.create(heart, { billboardMode: BillboardMode.BM_Y })
    Material.setBasicMaterial(heart, { texture: Material.Texture.Common({ src: 'assets/scene/Images/icons/heart.png' }), diffuseColor: Color4.create(0.95, 0.4, 0.5, 1), alphaTest: 0.3 })
    Transform.create(heart, { scale: Vector3.Zero() })
  }
  const h = heart
  const p = Vector3.create(at.x, high, at.z)
  Transform.getMutable(h).position = p
  Tween.createOrReplace(h, { mode: Tween.Mode.Scale({ start: Vector3.Zero(), end: Vector3.create(0.55, 0.55, 0.55) }), duration: 260, easingFunction: EasingFunction.EF_EASEOUTBACK })
  playSound('pop')
  later(420, () => Tween.createOrReplace(h, { mode: Tween.Mode.Move({ start: p, end: Vector3.create(at.x, high + 1.1, at.z) }), duration: 1300, easingFunction: EasingFunction.EF_EASEOUTSINE }))
  later(1650, () => Tween.createOrReplace(h, { mode: Tween.Mode.Scale({ start: Vector3.create(0.55, 0.55, 0.55), end: Vector3.Zero() }), duration: 250, easingFunction: EasingFunction.EF_EASEINQUAD }))
  later(1950, () => Tween.deleteFrom(h))
}
// Runs only while a meal is playing out.
engine.addSystem(() => {
  if (timeline.length === 0) return
  const now = Date.now()
  for (let i = timeline.length - 1; i >= 0; i--) if (now >= timeline[i].at) timeline.splice(i, 1)[0].go()
})

// The ring has been judged: the meal goes to the server, and plays out in the pen.
function eat(r: Resident, itemId: string, quality: OfferQuality) {
  const first = !fedToday(r, serverNow())
  if (!sendIntent({ type: 'feed', residentId: r.id, itemId, quality })) return
  const def = creatures.find((c) => c.id === r.creature)
  const high = (def?.model.greybox.scale[1] ?? 1.5) + 0.4
  const at = care.at
  const item = items.find((i) => i.id === itemId)
  const fav = !!item && reactionTo(r.creature, item) === 'favourite'
  playSeq([['chew', 300], ['chew', 950], ['swallow', 1550]])
  reactResident(r.id, [['eat', 0], ['idle', 2200]])
  later(1700, () => heartOver(at, high))
  later(1850, () => playSound('purr'))
  if (fav || quality === 'perfect' || first) later(2100, () => playSound('twinkle'))
  if (first) later(2100, () => sparkleBurst(0.6))
}

function feedWith(r: Resident, itemId: string) {
  const name = creatures.find((c) => c.id === r.creature)?.name ?? 'creature'
  const id = r.id
  const at = care.at
  care.id = ''
  closePanel()
  startOffer(id, itemId, name, () => !!client.record?.residents?.some((x) => x.id === id), () => ({ seenX: at.x, seenZ: at.z }), (q) => {
    const now = client.record?.residents?.find((x) => x.id === id)
    if (now) {
      care.at = at
      eat(now, itemId, q)
    }
  })
}

// The bait it will eat, carried or in the pantry, best first.
function foods(r: Resident) {
  const rec = client.record
  const ids = [...new Set([...Object.keys(rec?.inventory.bait ?? {}), ...Object.keys(rec?.larder ?? {})])]
  return ids
    .map((id) => ({ id, item: items.find((i) => i.id === id), have: (rec?.inventory.bait[id] ?? 0) + (rec?.larder?.[id] ?? 0) }))
    .filter((f): f is { id: string; item: ItemDef; have: number } => !!f.item && f.have > 0 && feedPoints(r.creature, f.item) > 0)
    .sort((a, b) => feedPoints(r.creature, b.item) - feedPoints(r.creature, a.item))
}

function Button(S: (typeof SIZES)['desktop'], id: string, label: string, primary: boolean, go: () => void, icon?: 'camera') {
  return (
    <UiEntity key={id} uiTransform={{ width: S.btn.w, height: S.btn.h, margin: { left: 5, right: 5 }, borderRadius: 8, ...raised(primary ? MAROON : INK, primary ? 3 : 2, id), flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: tapped(id, PANEL) }} onMouseDown={press(id, go)}>
      {icon && <Icon name={icon} size={S.btn.size + 2} color={INK} />}
      <Text value={icon ? ` ${label}` : label} size={S.btn.size} color={INK} height={S.btn.h} align="middle-center" />
    </UiEntity>
  )
}

export function CareCard() {
  if (!care.id || !panelShowing('care')) return null
  const r = residentNow()
  if (!r) {
    care.id = ''
    closePanel()
    return null
  }
  const S = sized(SIZES)
  const def = creatures.find((c) => c.id === r.creature)
  const m = mutationById(r.mutation)
  const st = stageOf(r.creature, r.weightKg)
  const meals = mealsToNext(r.creature, r.weightKg)
  const fed = fedToday(r, serverNow())
  const stages = sanctuary.care?.stages ?? []
  const inner = S.w - 32 - 6 // the card's padding and border
  const close = () => {
    care.id = ''
    closePanel()
  }
  const list = care.picking ? foods(r) : []
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
      <UiEntity uiTransform={{ width: S.w, padding: 16, borderRadius: 10, borderWidth: 3, borderColor: GOLD, flexDirection: 'column', alignItems: 'center' }} uiBackground={{ color: PANEL }}>
        <Text value={`${m ? `${m.name} ` : ''}${def?.name ?? 'Creature'}`} size={S.title} color={MAROON} height={S.title + 10} align="middle-center" />
        <Text value={`${st.name} · ${Math.round(r.weightKg)} kg`} size={S.line} color={INK} height={S.lineH} align="middle-center" />
        <UiEntity uiTransform={{ width: inner, height: S.lineH, flexDirection: 'row', margin: { top: 8 } }}>
          {stages.map((s, i) => (
            <UiEntity key={s.name} uiTransform={{ width: Math.floor(inner / stages.length), height: S.lineH }}>
              <Text value={s.name} size={S.line - 3} color={i === st.index ? MAROON : FADED} height={S.lineH} align="middle-center" />
            </UiEntity>
          ))}
        </UiEntity>
        <UiEntity uiTransform={{ width: inner, height: 8, borderRadius: 4 }} uiBackground={{ color: PANEL_DIM }}>
          <UiEntity uiTransform={{ width: `${Math.max(3, Math.round(growth(r.creature, r.weightKg) * 100))}%`, height: 8, borderRadius: 4 }} uiBackground={{ color: GOLD }} />
        </UiEntity>
        <Text value={meals === null ? 'Fully grown' : `${meals} favourite meal${meals === 1 ? '' : 's'} to ${st.next?.name}`} size={S.line - 2} color={FADED} height={S.lineH} align="middle-center" />
        {care.picking ? (
          <UiEntity uiTransform={{ width: inner, flexDirection: 'column', alignItems: 'center', margin: { top: 6 } }}>
            <Text value={list.length ? 'Which food?' : 'No food it will eat. Forage or buy bait.'} size={S.line} color={INK} height={S.lineH} align="middle-center" />
            <UiEntity uiTransform={{ width: inner, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
              {list.slice(0, isMobile() ? 5 : 6).map((f) => {
                const fav = reactionTo(r.creature, f.item) === 'favourite'
                const id = `careFood${f.id}`
                return (
                  <UiEntity key={id} uiTransform={{ width: S.chip, height: S.chip + S.lineH, margin: 4, borderRadius: 8, ...raised(fav ? GOLD : INK, 2, id), flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: tapped(id, PANEL) }} onMouseDown={press(id, () => feedWith(r, f.id))}>
                    <ItemIcon id={f.id} size={Math.round(S.chip * 0.6)} />
                    <Text value={fav ? `${f.have} ★` : `${f.have}`} size={S.line - 3} color={fav ? MAROON : FADED} height={S.lineH - 4} align="middle-center" />
                  </UiEntity>
                )
              })}
            </UiEntity>
          </UiEntity>
        ) : (
          <Text value={fed ? 'Fed today.' : 'First meal today: a better chance of a new look tonight.'} size={S.line - 2} color={fed ? FADED : INK} height={S.lineH * (isMobile() && !fed ? 2 : 1)} align="middle-center" />
        )}
        <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', margin: { top: 10 } }}>
          {care.picking
            ? Button(S, 'careBack', 'Back', false, () => (care.picking = false))
            : [
                Button(S, 'careFeed', 'Feed', true, () => (care.picking = true)),
                Button(S, 'carePhoto', 'Photo', false, () => {
                  const shoot = care.photo
                  close()
                  shoot?.()
                }, 'camera')
              ]}
          {Button(S, 'careClose', 'Done', false, close)}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
