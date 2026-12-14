// UI harness (&test=ui). Mocks player + game state and runs the real UI on top of the live world.
//   &screen=title|play|trial|countdown|results|pause|settings|trials|controls|credits|touch
//         freezes that screen for screenshots. Without it the harness is interactive (actions work)
//   &cycle   auto-cycles through every screen every 5 s
import { createUI } from '../ui/ui.js'
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { VIEWS } from '../world/layout.js'

const CYCLE = ['title', 'play', 'trial', 'countdown', 'results', 'pause', 'settings', 'trials', 'controls', 'credits', 'touch']

export async function setup({ THREE, camera, input, renderer, ctx, R, events, store }) {
  const params = new URLSearchParams(location.search)
  const frozen = params.get('screen')
  const cycle = params.has('cycle')
  const log = (window.__uiLog = [])

  // ---- game mock ---------------------------------------------------------------------------
  game.hudVisible = true
  game.collect = { apples: 11, applesTotal: 30 }
  game.trials = [
    { id: 'thunder', name: 'The First Thunder', desc: "Leap from Odin's high seat and carve down through the city of towers to the Thingstead.", best: 48.42, medal: 'gold', unlocked: true },
    { id: 'storm', name: 'Eye of the Storm', desc: "Glide into the storm over Thor's hall, ride its rising air up through the rings, then dive back.", best: 71.08, medal: 'silver', unlocked: true },
    { id: 'bifrost', name: 'Bifröst Run', desc: 'Down the burning bridge to the gate of Himinbjörg: skim the road through the arches.', best: 0, medal: null, unlocked: true },
  ]
  // the HUD points at the next trial ring (only during a trial); repositioned ahead of the camera each frame
  const ringMarker = { id: 'ring', type: 'ring', x: 0, y: 0, z: 0, label: 'Next ring', active: true }
  game.markers = [ringMarker]
  game.objective = null
  game.settings.reduceMotion = false

  const setScreen = (s) => { game.screen = s }
  game.actions.start = () => { log.push('start'); setScreen('play'); player.frozen = false }
  game.actions.resume = () => { log.push('resume'); setScreen('play') }
  game.actions.pause = () => { log.push('pause'); setScreen('pause') }
  game.actions.respawn = () => log.push('respawn')
  game.actions.setTime = (n) => { log.push('setTime ' + n); game.timeOfDay = n }
  game.actions.setSetting = (k, v) => { log.push(`setSetting ${k} ${v}`); game.settings[k] = v }
  game.actions.startTrial = (id) => { log.push('startTrial ' + id); setScreen('play'); startTrial(id) }
  game.actions.quitTrial = () => { log.push('quitTrial'); game.trial = null; setScreen('play') }
  game.actions.quitToTitle = () => { log.push('quitToTitle'); game.trial = null; setScreen('title') }
  game.actions.resetProgress = () => log.push('resetProgress')

  let trialClock = 0
  function startTrial(id) {
    const t = game.trials.find((x) => x.id === id) || game.trials[0]
    game.trial = { id: t.id, name: t.name, state: 'countdown', countdown: 3, time: 0, index: 0, total: 12, splits: [], best: t.best || 0, medal: null, medals: { gold: 55, silver: 70, bronze: 90 } }
    trialClock = 0
    events.emit('trialStart', { id: t.id, name: t.name })
  }
  function runTrial(dt) {
    const t = game.trial
    if (!t) return
    trialClock += dt
    if (t.state === 'countdown') {
      t.countdown = Math.max(0, 3 - trialClock)
      if (t.countdown <= 0) { t.state = 'running'; trialClock = 0 }
    } else if (t.state === 'running') {
      t.time = trialClock
      const idx = Math.min(12, Math.floor(trialClock / 1.2))
      if (idx > t.splits.length) {
        t.splits.push(trialClock); t.index = idx
        events.emit('ring', { index: idx, total: 12, split: trialClock })
      }
      if (idx >= 12) {
        t.state = 'finished'; t.medal = trialClock < 55 ? 'gold' : trialClock < 70 ? 'silver' : 'bronze'
        events.emit('trialFinish', { id: t.id, name: t.name, time: t.time, medal: t.medal, best: Math.min(t.best || 999, t.time), newBest: true })
      }
    }
  }

  // ---- UI ----------------------------------------------------------------------------------
  const ui = createUI({ input, ctx, camera, renderer, R })

  // ---- initial state per frozen screen -----------------------------------------------------
  function enter(name) {
    game.trial = null
    ui.state.sub = null
    player.frozen = false
    input.device = 'kbm'
    events.emit('device', 'kbm')
    switch (name) {
      case 'title': setScreen('title'); player.frozen = true; break
      case 'pause': setScreen('pause'); break
      case 'settings': setScreen(name); break
      case 'trials': case 'controls': setScreen('pause'); ui.state.sub = name; break
      case 'credits': setScreen('title'); ui.state.sub = 'credits'; break
      case 'trial': setScreen('play'); startTrial('storm'); trialClock = 0; game.trial.state = 'running'; game.trial.time = 23.41; game.trial.splits = [1, 2, 3, 4, 5, 6]; game.trial.index = 6; break
      case 'countdown': setScreen('play'); startTrial('storm'); game.trial.countdown = 2.3; break
      case 'results': setScreen('play'); startTrial('thunder'); Object.assign(game.trial, { state: 'finished', time: 47.19, medal: 'gold', best: 47.19 }); setScreen('results'); events.emit('trialFinish', { id: 'thunder', name: 'The First Thunder', time: 47.19, medal: 'gold', best: 47.19, newBest: true }); break
      case 'touch': setScreen('play'); input.device = 'touch'; events.emit('device', 'touch'); break
      default: setScreen('play')
    }
  }
  enter(frozen || 'title')
  if (!frozen) setScreen('title')

  events.on('input', (n) => {
    if (frozen) return
    if (n === 'pause') { if (game.screen === 'play') setScreen('pause'); else if (game.screen === 'pause') setScreen('play') }
  })

  // ---- per-frame mock ----------------------------------------------------------------------
  const eye = new THREE.Vector3(), tgt = new THREE.Vector3(), fwd = new THREE.Vector3()
  const va = new THREE.Vector3(...VIEWS.valhallaAir[0]), vb = new THREE.Vector3(...VIEWS.valhallaAir[1])
  const ta = new THREE.Vector3(...VIEWS.title[0]), tb = new THREE.Vector3(...VIEWS.title[1])
  player.preview = new THREE.Vector3()
  let T = 0
  let cycleT = 0, cycleI = 0
  let toastT = 2, nextToast = 0
  let fired = false

  function update(dt, time) {
    T += dt
    if (cycle) {
      cycleT += dt
      if (cycleT > 5 || (cycleI === 0 && cycleT === dt)) { cycleT = 0; enter(CYCLE[cycleI++ % CYCLE.length]) }
    }
    const title = game.screen === 'title' || (ui.state.sub === 'credits')
    const freezeT = frozen ? 0 : T
    // camera
    if (title) {
      const a = freezeT * 0.05
      eye.copy(ta); tgt.copy(tb)
      eye.x += Math.sin(a) * 60; eye.y += Math.sin(a * 1.3) * 12
    } else {
      const yaw = Math.sin(freezeT * 0.2) * 0.35
      eye.copy(va); tgt.copy(vb).sub(va)
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const x = tgt.x * c - tgt.z * s, z = tgt.x * s + tgt.z * c
      tgt.set(x, tgt.y, z).add(va)
    }
    camera.position.copy(eye)
    camera.lookAt(tgt)
    camera.updateMatrixWorld()
    fwd.subVectors(tgt, eye).normalize()

    // player
    player.renderPos.copy(eye).addScaledVector(fwd, 8)
    player.pos.copy(player.renderPos)
    player.facing = Math.atan2(-fwd.x, -fwd.z)
    player.lookYaw = player.facing
    const sp = 40 + 38 * Math.sin(freezeT * 0.7)
    player.speed = frozen ? 74 : sp
    player.mode = Math.sin(freezeT * 0.35) > 0 ? 'swing' : 'air'
    player.grounded = false
    player.altitude = 180
    player.gliding = player.mode === 'air' && Math.sin(freezeT * 0.35) < -0.5
    if (player.gliding) player.mode = 'glide'
    // reticle: a point ahead and slightly right
    player.preview.copy(eye).addScaledVector(fwd, 70); player.preview.x += 9; player.preview.y += 14
    // next trial ring marker: ahead and a little left (on screen)
    ringMarker.x = eye.x + fwd.x * 120 - 20; ringMarker.y = eye.y + fwd.y * 120 + 6; ringMarker.z = eye.z + fwd.z * 120

    // events
    if (frozen) {
      if (!fired && T > 0.3) {
        fired = true
        events.emit('toast', { title: 'Golden Apple', text: '12 of 30 gathered', kind: 'apple' })
      }
    } else {
      toastT -= dt
      if (toastT < 0 && game.screen === 'play') {
        toastT = 5
        const k = nextToast++ % 2
        if (k === 0) events.emit('apple', { id: 'a' + nextToast, count: 12, total: 30 })
        else events.emit('toast', { title: 'Perfect Release', text: 'Well swung, thunder-bearer', kind: 'good' })
      }
    }
    if (!frozen) runTrial(dt)
    if (frozen === 'trial' && game.trial) game.trial.time = 23.41 + (T % 1) * 0.0
    if (frozen === 'countdown' && game.trial) game.trial.countdown = 2.3

    const t0 = performance.now()
    ui.update(dt, time)
    const c1 = performance.now() - t0
    if (++costN > 120) { cost += c1; window.__uiCostMs = cost / (costN - 120); window.__uiCostMax = Math.max(window.__uiCostMax || 0, c1) }
  }
  let cost = 0, costN = 0
  return { update, ui }
}
