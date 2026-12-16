// The Settings panel (KJ, 12 Nov): the goal arrows on or off, and how loud the music, sound effects and forest are.
// Each choice is saved on the player's record at once (state.ts sendIntent, shared/settings.ts), so it follows them.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import { DEFAULT_UI_SIZE, settingsOf, VOLUME_STEPS } from '../../../shared/settings'
import { PlayerSettings } from '../../../shared/types'
import { client, sendIntent } from '../state'
import { hud } from '../hud'
import { FADED, INK, layout, MAROON, ON_GOLD, openPanel, Panel, PANEL, panelShowing, press, raised, SELECTED, tapped, Text } from './kit'

export const openSettings = () => openPanel('settings', null)

const LEVELS = ['Off', 'Low', 'Medium', 'High']

function save(change: Partial<PlayerSettings>) {
  sendIntent({ type: 'saveSettings', settings: { ...settingsOf(client.record), ...change } })
}

function Choice(id: string, label: string, on: boolean, pick: () => void) {
  const L = layout().row
  return (
    <UiEntity
      key={id}
      uiTransform={{ width: L.buy.w * 1.3, height: L.buy.h, margin: { left: 8 }, borderRadius: 6, ...raised(on ? MAROON : INK, on ? 3 : 2, id), alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      uiBackground={{ color: tapped(id, on ? SELECTED : PANEL) }}
      onMouseDown={press(id, pick)}
    >
      <Text value={label} size={L.buy.size} color={on ? ON_GOLD : INK} height={L.buy.h} align="middle-center" />
    </UiEntity>
  )
}

// Six rows must fit the page without a scroll bar (KJ, 17 Nov: the explorer's scroll bars are ugly and cannot be styled):
// the rows shrink to share the panel's body, never taller than their usual height.
const ROWS = 6
function rowHeight(usual: number): number {
  const canvasH = UiCanvasInformation.getOrNull(engine.RootEntity)?.height ?? 0
  if (canvasH <= 0) return usual
  const L = layout()
  const body = canvasH * (parseFloat(L.panel.height) / 100) - L.pad * 2 - L.header - 60 - L.col.pad * 2 // 60: the footer
  return Math.min(usual, Math.floor(body / (ROWS + 0.3)))
}

function Row(name: string, choices: ReactEcs.JSX.Element[]) {
  const L = layout().row
  const h = rowHeight(L.h)
  return (
    <UiEntity key={name} uiTransform={{ width: '100%', height: h, flexDirection: 'row', alignItems: 'center', borderWidth: { bottom: 1 }, borderColor: FADED, flexShrink: 0 }}>
      <UiEntity uiTransform={{ width: '30%', height: h }}>
        <Text value={name} size={L.name} color={INK} height={h} />
      </UiEntity>
      <UiEntity uiTransform={{ width: '70%', height: h, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>{choices}</UiEntity>
    </UiEntity>
  )
}

// The level closest to a saved volume.
const level = (v: number) => VOLUME_STEPS.reduce((best, s, i) => (Math.abs(s - v) < Math.abs(VOLUME_STEPS[best] - v) ? i : best), 0)

function Volume(name: string, key: 'music' | 'sfx' | 'ambience') {
  const current = level(settingsOf(client.record)[key])
  return Row(name, LEVELS.map((label, i) => Choice(`set${key}${i}`, label, current === i, () => save({ [key]: VOLUME_STEPS[i] }))))
}

export function SettingsBoard() {
  if (!panelShowing('settings')) return null
  const L = layout()
  const s = settingsOf(client.record)
  const footer = Date.now() < hud.noticeUntil ? hud.notice : ''
  const body = (
    <UiEntity uiTransform={{ width: '100%', height: '100%', padding: L.col.pad, borderRadius: 8, flexDirection: 'column' }} uiBackground={{ color: PANEL }}>
      {/* First, so a size too big for the screen can always be undone. */}
      {Row('UI size', ['S', 'M', 'L', 'XL'].map((label, i) => Choice(`setUi${i}`, label, (s.uiSize ?? DEFAULT_UI_SIZE) === i, () => save({ uiSize: i }))))}
      {Row('Goal arrows (after onboarding)', [Choice('setArrowsOn', 'On', s.arrows, () => save({ arrows: true, arrowsAsked: true })), Choice('setArrowsOff', 'Off', !s.arrows, () => save({ arrows: false, arrowsAsked: true }))])}
      {Row('Nametags', [Choice('setTagsOn', 'On', !s.hideNametags, () => save({ hideNametags: false })), Choice('setTagsOff', 'Off', !!s.hideNametags, () => save({ hideNametags: true }))])}
      {Volume('Music', 'music')}
      {Volume('Sound effects', 'sfx')}
      {Volume('Forest sounds', 'ambience')}
    </UiEntity>
  )
  return <Panel title="Settings" footer={footer} body={body} />
}
