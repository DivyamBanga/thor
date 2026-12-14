// UI harness (&test=ui). Mocks player + game state and runs the real UI on top of the live world.
//   &screen=title|play|playfull|playlow|playlocked|trial|countdown|results|pause|settings|trials|journal|controls|credits|map|touch
//         freezes that screen for screenshots. Without it the harness is interactive (actions work)
//   &cycle   auto-cycles through every screen every 5 s
import { createUI } from '../ui/ui.js'
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { VIEWS } from '../world/layout.js'

const VERSES = [
  ['The Song of Anvils', 'Under the cloud-sea the forge-fires sing,\niron remembers the first lightning\'s ring.'],
  ['The Road Above', 'Nine worlds hang from one green tree;\nthe road between them is made of nerve.'],
  ['The Raven\'s Counsel', 'Two black wings and a patient eye\nread the wind before the sky.'],
  ['The Hall of Rain', 'Thunder keeps a quiet house\nwhere every storm is welcome home.'],
]
const SAGA = [['Perfect Release', 1200, 3], ['Skimmer', 450, 2], ['Slam Chain', 900, 4], ['Zip Cascade', 600, 5], ['Eagle Dive', 300, 2]]
const CYCLE = ['title', 'play', 'trial', 'countdown', 'results', 'pause', 'settings', 'trials', 'journal', 'controls', 'credits', 'map', 'touch']

export async function setup({ THREE, camera, input, renderer, ctx, R, events, store }) {
  const params = new URLSearchParams(location.search)
  const frozen = params.get('screen')
  const cycle = params.has('cycle')
  const log = (window.__uiLog = [])

  // ---- game mock ---------------------------------------------------------------------------
  game.hudVisible = true
  game.collect = { apples: 11, applesTotal: 30, runes: 4, runesTotal: 12, beacons: 2, beaconsTotal: 9 }
  game.saga = { score: 18450, combo: 3, multiplier: 3, chain: 3, last: 'Perfect Release', best: 42310 }
  game.trials = [
    { id: 'gjallar', name: 'Gjallar Run', desc: 'Thread twelve rune rings along the Ring Road.', best: 48.42, medal: 'gold', unlocked: true },
    { id: 'storm', name: 'Storm Ring Rush', desc: 'Race the thunderhead across the western plain.', best: 71.08, medal: 'silver', unlocked: true },
    { id: 'bifrost', name: 'Bifröst Dash', desc: 'Burn along the rainbow bridge without touching it.', best: 96.5, medal: 'bronze', unlocked: true },
    { id: 'valkyrie', name: 'Valkyrie Circuit', desc: 'A lap around the spires of Valhalla.', best: 0, medal: null, unlocked: true },
    { id: 'jotun', name: 'Jötunn Gauntlet', desc: 'Through the giant mason\'s unfinished wall.', best: 0, medal: null, unlocked: false },
  ]
  game.markers = [
    { id: 'm1', type: 'trial', x: 60, y: 340, z: -360, label: 'Valkyrie Circuit', active: true },
    { id: 'm2', type: 'apple', x: 200, y: 400, z: -420, label: 'Golden apple', active: true },
    { id: 'm3', type: 'beacon', x: 0, y: 520, z: -700, label: 'Beacon', active: true },
    { id: 'm4', type: 'rune', x: 420, y: 330, z: -60, label: 'Runestone', active: true },
    { id: 'm5', type: 'trial', x: -430, y: 330, z: -270, label: 'Locked', active: false },
  ]
  game.objective = { text: 'Light the beacon above Bilskirnir', x: 430, y: 520, z: 210 }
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
    game.trial = { id: t.id, name: t.name, state: 'countdown', countdown: 3, time: 0, index: 0, total: 12, splits: [], best: t.best || 0, medal: null, medals: { gold: 55, silver: 70, bestSplits: undefined, bronze: 90 } }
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
  store.set('runes', VERSES.map(([title, verse]) => ({ id: title, title, verse })))
  const ui = createUI({ input, ctx, camera, renderer, R })

  // ---- initial state per frozen screen -----------------------------------------------------
  function enter(name) {
    game.trial = null
    ui.state.sub = null
    player.stormLocked = false
    player.frozen = false
    input.device = 'kbm'
    events.emit('device', 'kbm')
    mockStorm = null
    switch (name) {
      case 'title': setScreen('title'); player.frozen = true; break
      case 'pause': setScreen('pause'); break
      case 'settings': case 'journal': case 'map': setScreen(name); break
      case 'trials': case 'controls': setScreen('pause'); ui.state.sub = name; break
      case 'credits': setScreen('title'); ui.state.sub = 'credits'; break
      case 'playfull': setScreen('play'); mockStorm = 100; break
      case 'playlow': setScreen('play'); mockStorm = 13; break
      case 'playlocked': setScreen('play'); mockStorm = 6; player.stormLocked = true; break
      case 'trial': setScreen('play'); startTrial('storm'); trialClock = 0; game.trial.state = 'running'; game.trial.time = 23.41; game.trial.splits = [1, 2, 3, 4, 5, 6]; game.trial.index = 6; break
      case 'countdown': setScreen('play'); startTrial('storm'); game.trial.countdown = 2.3; break
      case 'results': setScreen('play'); startTrial('gjallar'); Object.assign(game.trial, { state: 'finished', time: 47.19, medal: 'gold', best: 47.19 }); events.emit('trialFinish', { id: 'gjallar', name: 'Gjallar Run', time: 47.19, medal: 'gold', best: 47.19, newBest: true }); break
      case 'touch': setScreen('play'); input.device = 'touch'; events.emit('device', 'touch'); break
      default: setScreen('play')
    }
  }
  let mockStorm = null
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
  player.boltTarget = new THREE.Vector3()
  let T = 0
  let cycleT = 0, cycleI = 0
  let sagaT = 1, toastT = 2, nextToast = 0
  let fired = false
  const stormT = { v: 100 }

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
    player.flying = false
    // reticles: a point ahead and slightly right / left
    player.preview.copy(eye).addScaledVector(fwd, 70); player.preview.x += 9; player.preview.y += 14
    player.boltTarget.copy(eye).addScaledVector(fwd, 95); player.boltTarget.x -= 22; player.boltTarget.y -= 12
    // storm
    if (mockStorm != null) player.storm = mockStorm
    else if (frozen) player.storm = 64
    else {
      stormT.v += (Math.sin(time * 0.9) > 0.1 ? -dt * 9 : dt * 16)
      stormT.v = Math.max(0, Math.min(100, stormT.v))
      if (stormT.v <= 0.5) player.stormLocked = true
      if (stormT.v > 18) player.stormLocked = false
      player.storm = stormT.v
    }

    // events
    if (frozen) {
      if (!fired && T > 0.3) {
        fired = true
        events.emit('saga', { name: 'Perfect Release', points: 1200, combo: 3, multiplier: 3 })
        events.emit('toast', { title: 'Golden Apple', text: '12 of 30 gathered', kind: 'apple' })
        events.emit('rune', { id: 'extra', count: 5, total: 12, title: 'Runestone found', verse: 'Where the thunder sleeps, the roots remember.' })
      }
      if (T > 1.0 && !frozenSaga) { frozenSaga = true; events.emit('saga', { name: 'Skimmer', points: 450, combo: 4, multiplier: 4 }) }
    } else {
      sagaT -= dt; toastT -= dt
      if (sagaT < 0 && game.screen === 'play') {
        sagaT = 1.6
        const s = SAGA[Math.floor(Math.random() * SAGA.length)]
        game.saga.score += s[1]; game.saga.multiplier = s[2]; game.saga.combo = s[2]
        events.emit('saga', { name: s[0], points: s[1], combo: s[2], multiplier: s[2] })
      }
      if (toastT < 0 && game.screen === 'play') {
        toastT = 5
        const k = nextToast++ % 3
        if (k === 0) events.emit('apple', { id: 'a' + nextToast, count: 12, total: 30 })
        else if (k === 1) events.emit('beacon', { id: 'b1', count: 3, total: 9 })
        else events.emit('toast', { title: 'Perfect Release', text: 'Storm restored by 14', kind: 'good' })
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
  let frozenSaga = false
  let cost = 0, costN = 0
  return { update, ui }
}
