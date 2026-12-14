// THOR UI: title, HUD, menus, map, toasts and touch controls. Mounted inside #ui.
//   const ui = createUI({ input, ctx, camera, renderer, R }); ui.update(dt, time) every rendered frame.
import './ui.css'
import { events } from '../core/events.js'
import { game } from '../game/state.js'
import { h, knotUrl, glyphs } from './util.js'
import { createHud } from './hud.js'
import { createMenus } from './menus.js'
import { createMap } from './map.js'
import { createToasts } from './toasts.js'
import { createTouch } from './touch.js'

export function createUI({ input, ctx, camera, renderer, R }) {
  const host = document.getElementById('ui')
  const root = h('div', 'ui-root')
  root.style.setProperty('--knot', knotUrl())
  host.append(root)

  const ui = {
    root, input, camera, renderer, R, ctx,
    device: input.device,
    onDevice: [],
    S: {},
    state: { sub: null, mapOpen: false },
    navMode: 'mouse',
    menuActive: false,
    current: null,
    screensEl: null,
    click() { events.emit('uiClick') },
    hover() { events.emit('uiHover') },
    deny(el) {
      events.emit('uiHover')
      el.classList.remove('deny'); void el.offsetWidth; el.classList.add('deny')
    },
    emitSound() {},
  }

  const hud = createHud(ui)
  const screensEl = h('div', 'screens')
  root.append(screensEl)
  ui.screensEl = screensEl
  const menus = createMenus(ui)
  const map = createMap(ui)
  ui.S.map = { name: 'map', el: map.el, items: [{ el: map.zoomBtn, activate: map.toggleZoom }], focus: -1, cols: 1, hints: [], back: () => { ui.state.mapOpen = false; if (game.screen === 'map') game.actions.resume() } }
  const toasts = createToasts(ui)
  const touch = createTouch(ui)

  const fps = h('div', 'fps')
  root.append(fps)

  // ---- device
  function setDevice(d) {
    ui.device = d
    root.classList.toggle('is-touch', d === 'touch')
    root.dataset.device = d
    menus.syncHints()
    map.setDevice(d, glyphs)
    for (const f of ui.onDevice) f(d)
  }
  events.on('device', setDevice)
  setDevice(input.device)

  // ---- map toggle (Tab). The glue may also switch game.screen to 'map'; both stay consistent.
  events.on('input', (name) => {
    if (name !== 'map') return
    if (ui.state.mapOpen) ui.state.mapOpen = false
    else if (game.screen === 'play') ui.state.mapOpen = true
  })

  // ---- resolve which screen to show
  let lastGameScreen = ''
  let finishAt = -1
  function target(time) {
    const s = game.screen
    if (s !== lastGameScreen) { if (lastGameScreen) ui.state.sub = null; lastGameScreen = s; if (s !== 'play') ui.state.mapOpen = false }
    const tr = game.trial
    if (tr && tr.state === 'finished') { if (finishAt < 0) finishAt = time } else finishAt = -1
    if (s === 'boot') return null
    if (s === 'title' || s === 'pause') return ui.state.sub || s
    if (s === 'map' || s === 'journal' || s === 'settings' || s === 'results') return s
    if (ui.state.mapOpen) return 'map'
    if (finishAt >= 0 && time - finishAt > 1.5) return 'results'
    return null
  }

  let lastShown = ''
  let fpsT = 0
  let reduce = null
  return {
    state: ui.state,
    update(dt, time) {
      dt = Math.max(0, Math.min(dt, 0.1))
      if (input.device !== ui.device) setDevice(input.device)
      const name = target(time)
      ui.current = name
      const shown = name || game.screen
      if (shown !== lastShown) { lastShown = shown; events.emit('screen', { screen: shown }) }

      menus.update(dt, time, name)
      map.update(time, name === 'map')

      const play = game.screen === 'play'
      const hudOn = play && game.hudVisible && name !== 'map' && name !== 'results'
      hud.update(dt, time, hudOn)
      toasts.update(play || name === 'results')
      touch.update(ui.device === 'touch' && hudOn)

      const rm = !!game.settings.reduceMotion
      if (rm !== reduce) { reduce = rm; root.classList.toggle('reduce-motion', rm) }

      const sf = !!game.settings.showFps
      fps.classList.toggle('show', sf)
      if (sf) {
        fpsT -= dt
        if (fpsT <= 0) { fpsT = 0.25; const v = R && R.fps ? R.fps() : 0; fps.textContent = Math.round(v) + ' FPS' }
      }
    },
  }
}
