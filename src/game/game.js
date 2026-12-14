// Game glue: owns the loop, screens and actions; wires physics, camera, Thor, FX, audio,
// objectives and UI together. Modules built by other systems are loaded defensively so a
// missing or failing one never takes the whole game down.
import * as THREE from 'three'
import { player } from '../player/state.js'
import { api } from '../player/api.js'
import { createPhysics } from '../player/physics.js'
import { createRig } from '../player/camera.js'
import { game } from './state.js'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { U, applyPreset } from '../render/uniforms.js'
import { START, VIEWS } from '../world/layout.js'
import { smoothstep } from '../core/math.js'

const STEP = 1 / 60
const GAMEPLAY = ['jump', 'swing', 'zip', 'bolt', 'dive', 'boost', 'reset']
const optional = import.meta.glob(['../player/thor.js', '../fx/fx.js', '../audio/audio.js', '../ui/ui.js', './objectives.js'])

async function load(path, name, ...args) {
  const loader = optional[path]
  if (!loader) { console.warn(`[game] ${path} not present yet`); return null }
  try {
    const mod = await loader()
    const fn = mod[name]
    if (typeof fn !== 'function') { console.warn(`[game] ${path} has no ${name}()`); return null }
    return await fn(...args)
  } catch (e) {
    console.error(`[game] ${name} failed`, e)
    return null
  }
}

function safe(obj, method) {
  return (...a) => {
    if (!obj || typeof obj[method] !== 'function') return
    try { obj[method](...a) } catch (e) {
      if (!obj.__err) { obj.__err = true; console.error(`[game] ${method} threw`, e) }
    }
  }
}

export async function createGame({ R, renderer, scene, camera, post, lights, env, ctx, input, timeName = 'dusk' }) {
  // ---------- settings
  const S = game.settings
  for (const k of Object.keys(S)) S[k] = store.get('set.' + k, S[k])
  input.setSetting('sensitivity', S.sensitivity)
  input.setSetting('invertY', S.invertY)
  input.setSetting('padSensitivity', S.padSensitivity)
  game.timeOfDay = timeName // main.js already applied it

  // ---------- core systems
  const rig = createRig(camera, ctx.collision, post)
  rig.fovMul = S.fov
  rig.reduceMotion = S.reduceMotion
  const physics = createPhysics({ collision: ctx.collision, anchors: ctx.anchors, input, getAim: () => rig.aim })
  api.teleport(new THREE.Vector3(START.x, START.y, START.z), START.yaw)
  rig.yaw = START.yaw
  rig.pitch = START.pitch // over the prow's tip, down onto the city
  player.lookYaw = rig.yaw
  player.lookPitch = rig.pitch
  rig.snap()

  // ---------- optional systems
  let thor = await load('../player/thor.js', 'createThor', ctx)
  if (!thor) thor = fallbackThor(ctx)
  const fx = await load('../fx/fx.js', 'createFX', { ctx, thor, post, camera })
  const audio = await load('../audio/audio.js', 'createAudio', { camera })
  const objectives = await load('./objectives.js', 'createObjectives', ctx)
  const ui = await load('../ui/ui.js', 'createUI', { input, ctx, camera, renderer, R })
  if (audio) safe(audio, 'setVolumes')({ master: S.master, music: S.music, sfx: S.sfx })

  // ---------- time of day
  function setTime(name) {
    game.timeOfDay = name
    const p = applyPreset(name, lights)
    scene.environment = env.update()
    renderer.toneMappingExposure = p.exposure
    store.set('time', name)
    events.emit('time', { name })
  }

  // ---------- screens and actions
  let fade = 0, fadeTarget = 0
  function setScreen(s) {
    if (game.screen === s) return
    game.screen = s
    events.emit('screen', { screen: s })
  }
  const A = game.actions
  A.start = () => {
    safe(audio, 'unlock')()
    input.requestLock()
    player.frozen = false
    setScreen('play')
  }
  A.resume = () => {
    safe(audio, 'unlock')(); input.requestLock(); player.frozen = false; setScreen('play')
    setTimeout(lockHint, 700)
  }
  A.pause = () => { if (game.screen === 'play') { setScreen('pause'); input.exitLock() } }
  // the rig owns yaw/pitch (it overwrites player.lookYaw each frame), so teleports must aim it explicitly
  function faceCheckpoint(pitch = START.pitch) {
    rig.yaw = player.checkpointYaw
    rig.pitch = pitch
    rig.yawRest = rig.pitchRest = 0
    player.lookYaw = rig.yaw
    player.lookPitch = rig.pitch
    rig.snap()
  }
  A.respawn = () => { physics.respawn(); A.resume() } // physics emits 'respawn', which aims and snaps the camera
  let mapFrom = 'play'
  A.openMap = () => { if (game.screen === 'play' || game.screen === 'pause') { mapFrom = game.screen; setScreen('map'); input.exitLock() } }
  // closing goes back where the map was opened from (pause menu or straight to flying)
  A.closeMap = () => { if (game.screen !== 'map') return; if (mapFrom === 'pause') setScreen('pause'); else A.resume() }
  A.setTime = (name) => setTime(name)
  A.setSetting = (key, value) => {
    S[key] = value
    store.set('set.' + key, value)
    if (key === 'sensitivity' || key === 'invertY' || key === 'padSensitivity') input.setSetting(key, value)
    if (key === 'master' || key === 'music' || key === 'sfx') safe(audio, 'setVolumes')({ master: S.master, music: S.music, sfx: S.sfx })
    if (key === 'fov') rig.fovMul = value
    if (key === 'reduceMotion') rig.reduceMotion = value
    if (key === 'quality') store.set('quality', value)
  }
  A.startTrial = (id) => { if (objectives) safe(objectives, 'startTrial')(id); A.resume() } // the frame loop aims at ring 0
  let aimedTrial = null
  A.quitTrial = () => {
    if (objectives) safe(objectives, 'quitTrial')()
    if (game.screen === 'results') A.resume() // Exit on the results screen goes back to flying
  }
  A.quitToTitle = () => { A.quitTrial(); input.exitLock(); player.frozen = true; setScreen('title') }
  A.resetProgress = () => { if (objectives) safe(objectives, 'resetProgress')() }

  // pointer lock lost while playing = pause (Esc)
  events.on('unlock', () => { if (game.screen === 'play' && input.device === 'kbm') A.pause() })
  canvasClickToLock(renderer.domElement, input)
  // the browser can refuse to re-lock right after Esc: tell the player how to take control back
  let lockHintT = 0
  const lockHint = () => {
    if (game.screen !== 'play' || input.locked || input.device !== 'kbm' || time - lockHintT < 6) return
    lockHintT = time
    events.emit('toast', { title: 'Click to take the reins', text: 'The mouse steers once the game has it.', kind: 'info' })
  }
  events.on('lockerror', lockHint)

  events.on('respawn', () => { fade = 1; fadeTarget = 0; faceCheckpoint() })

  // ---------- title camera
  let titleBlend = 1 // 1 = title camera fully, 0 = gameplay camera
  const titleCam = new THREE.PerspectiveCamera()
  const camFrom = new THREE.Vector3(), camQ = new THREE.Quaternion()
  function updateTitleCamera(t) {
    const [eye, target] = VIEWS.title
    const a = t * 0.025
    const cx = target[0], cz = target[2]
    const dx = eye[0] - cx, dz = eye[2] - cz
    const r = Math.hypot(dx, dz), a0 = Math.atan2(dz, dx)
    titleCam.position.set(cx + Math.cos(a0 + a) * r, eye[1] + Math.sin(t * 0.07) * 20, cz + Math.sin(a0 + a) * r)
    titleCam.lookAt(target[0], target[1], target[2])
  }

  // ---------- loop state
  let acc = 0
  let time = 0
  let last = performance.now()
  let resultsT = 0
  setScreen('title')
  player.frozen = true

  function frame(now) {
    requestAnimationFrame(frame)
    const dtMs = now - last
    last = now
    const dt = Math.min(0.1, dtMs / 1000)
    time += dt
    game.time = time
    R.govern(dtMs)
    input.menuMode = game.screen !== 'play' // D-pad: menu navigation outside play, time/respawn during it
    input.update()

    // global toggles
    if (input.take('mute')) { if (audio) safe(audio, 'setMuted')(!audio.muted); events.emit('toast', { title: audio && audio.muted ? 'Sound off' : 'Sound on', kind: 'info' }) }
    if (input.take('hud')) game.hudVisible = !game.hudVisible
    if (input.take('time')) {
      const order = ['dusk', 'night', 'dawn']
      setTime(order[(order.indexOf(game.timeOfDay) + 1) % order.length])
    }
    if (input.take('pause')) {
      const sub = ui && ui.state.sub
      if (game.screen === 'play') A.pause()
      else if (game.screen === 'map') A.closeMap()
      else if (game.screen === 'results' || sub) ui.goBack() // Esc steps back one level; only the top-level pause menu resumes
      else if (game.screen === 'pause') A.resume()
    }
    if (input.take('map')) { if (game.screen === 'map') A.closeMap(); else A.openMap() }

    // a finished trial hands over to a real results screen: sim frozen, pointer released
    const tr = game.trial
    if (game.screen === 'play' && tr && tr.state === 'finished') {
      resultsT += dt
      if (resultsT > 1.5) { resultsT = 0; setScreen('results'); player.frozen = true; input.exitLock() }
    } else resultsT = 0

    const playing = game.screen === 'play' // the map, menus and title pause the simulation
    if (playing) {
      const look = input.consumeLook(dt)
      rig.locked = input.locked
      rig.applyLook(look, Math.hypot(input.move.x, input.move.y) > 0.05)
      acc += dt
      let n = 0
      while (acc >= STEP && n < 12) { physics.tick(STEP); acc -= STEP; n++ }
      if (n === 12) acc = 0
      const alpha = acc / STEP
      player.renderPos.lerpVectors(player.prevPos, player.pos, alpha)
      if (objectives) safe(objectives, 'update')(dt, time, camera)
    } else {
      input.consumeLook(dt)
      // drop gameplay presses made in menus (menu keys stay latched for the UI below)
      for (const k of GAMEPLAY) { input.take(k); input.takeReleased(k) }
      player.renderPos.copy(player.pos)
    }

    // every trial start (menu, flying into a start circle, a respawn restart) faces ring 0 for the countdown
    if (game.trial && game.trial !== aimedTrial) {
      aimedTrial = game.trial
      if (game.trial.state === 'countdown') {
        faceCheckpoint(game.trial.pitch != null ? game.trial.pitch : START.pitch)
        rig.pitchRest = -3 // the grounded idle clamp (after 1.5 s) would pull that aim down during the 3 s countdown
      }
    }

    // camera: title orbit blending into the gameplay rig
    rig.update(dt, { steering: Math.hypot(input.move.x, input.move.y) > 0.05 })
    if (game.screen === 'title') titleBlend = Math.min(1, titleBlend + dt * 0.8)
    else titleBlend = Math.max(0, titleBlend - dt * 0.7)
    if (titleBlend > 0) {
      updateTitleCamera(time)
      const k = smoothstep(0, 1, titleBlend)
      camFrom.copy(camera.position)
      camQ.copy(camera.quaternion)
      camera.position.lerpVectors(camFrom, titleCam.position, k)
      camera.quaternion.slerpQuaternions(camQ, titleCam.quaternion, k)
      camera.updateMatrixWorld()
    }

    // uStormPower is written by thor.js (smoothed)
    U.uTime.value = time

    safe(thor, 'update')(dt, time, camera)
    safe(fx, 'update')(dt, time, camera)
    safe(audio, 'update')(dt, time, camera)
    safe(ui, 'update')(dt, time)
    for (const fn of ctx.updates) fn(dt, time, camera)

    // grade: drain colour when the storm is empty, electric edge when boosting / full
    const G = post.grade
    const low = player.stormLocked ? 1 : smoothstep(18, 0, player.storm) * 0.6
    G.get('uDesat').value += (low - G.get('uDesat').value) * (1 - Math.exp(-4 * dt))
    const edge = player.boosting ? 0.55 : player.storm >= player.stormMax - 0.5 && playing ? 0.12 : 0
    G.get('uStormEdge').value += (edge - G.get('uStormEdge').value) * (1 - Math.exp(-5 * dt))
    fade += (fadeTarget - fade) * (1 - Math.exp(-3.5 * dt))
    G.get('uFade').value = fade
    // screen-space pop for bolts and slams; fx owns U.uFlash (world light), the grade gets half of it
    G.get('uFlash').value = S.reduceMotion ? 0 : U.uFlash.value * 0.5

    // shadows follow Thor (or the camera on the title screen)
    const focus = titleBlend > 0.5 ? titleCam.position : player.renderPos
    const alt = titleBlend > 0.5 ? 400 : (isFinite(player.altitude) ? player.altitude : 600)
    lights.update(focus, camera, alt, player.speed)

    post.update(dt, time)
    renderer.info.reset()
    post.render(dt)
  }

  return {
    start() { requestAnimationFrame((t) => { last = t; frame(t) }) },
    physics, rig, thor, fx, audio, objectives, ui,
    player, state: game, events, api,
  }
}

function canvasClickToLock(canvas, input) {
  canvas.addEventListener('click', () => {
    if (game.screen === 'play' && !input.locked && input.device !== 'touch') input.requestLock()
  })
}

// A simple stand-in so the game is playable before the character module exists.
function fallbackThor(ctx) {
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.25, 6, 12), new THREE.MeshStandardMaterial({ color: 0x8a2a1c, roughness: 0.6 }))
  body.position.y = 1.05
  body.castShadow = true
  g.add(body)
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x777788, metalness: 0.8, roughness: 0.35 }))
  ctx.scene.add(g)
  ctx.scene.add(hammer)
  const tmp = new THREE.Vector3()
  return {
    root: g,
    update() {
      g.position.copy(player.renderPos)
      g.rotation.y = player.facing
      if (player.hammerOut) hammer.position.copy(player.hammerPos)
      else hammer.position.copy(player.renderPos).add(tmp.set(0.5, 1.0, 0))
    },
    getHand(side, out) { return out.copy(player.renderPos).add(tmp.set(side === 'L' ? -0.5 : 0.5, 1.9, 0)) },
    getHammerHead(out) { return out.copy(hammer.position) },
    getChest(out) { return out.copy(player.renderPos).add(tmp.set(0, 1.3, 0)) },
    setVisible(v) { g.visible = v; hammer.visible = v },
  }
}
