// THOR audio engine: everything synthesised at runtime with the Web Audio API (no files).
//   const audio = createAudio({ camera })
//   audio.unlock()                       // on any user gesture (idempotent)
//   audio.update(dt, time, camera)       // every rendered frame
//   audio.setMuted(bool); audio.muted    // getter
//   audio.setVolumes({ master, music, sfx })   // 0..1 each
//   audio.play(name, opts)               // extra: fire a named sound (dev / UI)
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { events } from '../core/events.js'
import { makeImpulse, clamp01, rr, lerp } from './dsp.js'
import { SFX } from './sfx.js'
import { createLayers } from './layers.js'
import { createMusic } from './music.js'

const MUSIC_TRIM = 0.42 // music is a bed: well under the effect peaks at default sliders
const AMB_TRIM = 0.4
const MAX_VOICES = 22
const HARD_VOICES = 36 // even pri-2 cues are dropped past this (a slam alone spawns ~45 nodes)
const REL_GAIN = { perfect: 1, great: 0.9, good: 0.75 } // other grades (early/late/weak) are quieter

// Builds the mix graph on any (Offline)AudioContext. Returns the buses.
export function buildGraph(ac, vol = { master: 0.8, music: 0.55, sfx: 0.85 }) {
  const master = ac.createGain()
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 24; hp.Q.value = 0.5
  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3.5; comp.attack.value = 0.006; comp.release.value = 0.24
  const lim = ac.createDynamicsCompressor()
  lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09
  // soft clip: linear to 0.7, then asymptote to 0.98, so the output can never clip
  const curve = new Float32Array(2049)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 1024 - 1), a = Math.abs(x)
    curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28))
  }
  const clip = ac.createWaveShaper(); clip.curve = curve; clip.oversample = '2x'
  master.connect(hp); hp.connect(comp); comp.connect(lim); lim.connect(clip); clip.connect(ac.destination)

  const music = ac.createGain(), sfx = ac.createGain(), amb = ac.createGain()
  music.connect(master); sfx.connect(master); amb.connect(master)

  const rvIn = ac.createGain()
  const rvLp = ac.createBiquadFilter(); rvLp.type = 'lowpass'; rvLp.frequency.value = 6500
  const conv = ac.createConvolver(); conv.buffer = makeImpulse(ac, 2.8, 2.5)
  const rvOut = ac.createGain(); rvOut.gain.value = 0.7
  rvIn.connect(rvLp); rvLp.connect(conv); conv.connect(rvOut); rvOut.connect(master)

  // music's reverb send must follow the music trim/slider too (it used to bypass both and sat at full level)
  const mSend = ac.createGain(); mSend.connect(rvIn)
  // and so must every cue's, or turning sfx down left the reverb tails behind
  const sSend = ac.createGain(); sSend.connect(rvIn)
  const g = { master, music, sfx, amb, rvIn, mSend, sSend, comp, lim }
  setVolumes(g, vol, 0, false)
  return g
}

function setVolumes(g, v, now, smooth = true) {
  const set = (p, x) => (smooth ? p.setTargetAtTime(x, now, 0.05) : (p.value = x))
  set(g.master.gain, v.master * v.master)
  set(g.music.gain, MUSIC_TRIM * v.music * v.music)
  set(g.mSend.gain, MUSIC_TRIM * v.music * v.music)
  set(g.sfx.gain, v.sfx * v.sfx)
  set(g.sSend.gain, (v.sfx * v.sfx) / (0.85 * 0.85)) // unity at the default slider, where the cue mix was tuned
  set(g.amb.gain, AMB_TRIM * v.sfx * v.sfx)
}

// Routes one sound into the graph (pan, reverb send) and starts it. Used live and by the test harness.
export function voice(ac, g, name, o, t) {
  const def = SFX[name]
  const inp = ac.createGain()
  inp.gain.value = def.g * (o.gain === undefined ? 1 : o.gain)
  let tail = inp
  if (o.pan) {
    const p = ac.createStereoPanner(); p.pan.value = o.pan
    inp.connect(p); tail = p
  }
  tail.connect(g[def.bus || 'sfx'])
  if (def.wet) {
    const w = ac.createGain(); w.gain.value = def.wet
    tail.connect(w); w.connect(g.sSend)
  }
  def.fn(ac, inp, t, o)
  return def
}

export function createAudio({ camera: initialCamera } = {}) {
  let ac = null, g = null, layers = null, music = null
  let camera = initialCamera
  let muted = false
  const vol = { master: game.settings.master ?? 0.8, music: game.settings.music ?? 0.55, sfx: game.settings.sfx ?? 0.85 }
  const lastPlay = {}
  const voices = []
  const st = { speed: 0, alt: 0, flying: false, boosting: false, diving: false, tether: false }
  let acc = 0, stepTimer = 0, stepAlt = false, nextThunder = 14
  let intensity = 0.1, night = 0, lastCount = -1, lastTrialState = '', musicAcc = 0, clock = 0

  // ---- spatial helper: pan and attenuation of a world point relative to the camera ----
  let _pan = 0, _att = 1
  function place(pos, range = 120) {
    _pan = 0; _att = 1
    if (!pos || !camera) return
    const e = camera.matrixWorld.elements
    const dx = pos.x - camera.position.x, dy = pos.y - camera.position.y, dz = pos.z - camera.position.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
    _pan = Math.max(-1, Math.min(1, ((dx * e[0] + dy * e[1] + dz * e[2]) / d) * 0.9 * Math.min(1, d / 8)))
    _att = 1 / (1 + d / range)
  }

  function play(name, o = {}) {
    if (!ac || muted || ac.state !== 'running') return
    const def = SFX[name]
    if (!def) return
    const now = ac.currentTime
    if (now - (lastPlay[name] ?? -9) < def.cd) return
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i] < now) voices.splice(i, 1)
    if (voices.length >= HARD_VOICES || (voices.length >= MAX_VOICES && def.pri < 2)) return
    lastPlay[name] = now
    const delay = o.delay || 0
    voice(ac, g, name, o, now + 0.01 + delay)
    voices.push(now + delay + def.dur)
  }

  function spatial(name, pos, o, range, panAmt = 1) {
    place(pos, range)
    o.pan = _pan * panAmt; o.gain = _att
    play(name, o)
  }

  // ---- events ----
  const off = []
  const on = (n, fn) => off.push(events.on(n, fn))
  on('cast', (d) => spatial('cast', d && d.to, { speed: player.speed }, 200, 0.5))
  on('attach', (d) => spatial('attach', d && d.anchor, { speed: d && d.speed }, 200, 0.7))
  on('release', (d) => play('release', { speed: d ? d.speed : player.speed, quality: d && d.quality, gain: (d && REL_GAIN[d.grade]) || 0.6 }))
  on('perfect', () => play('perfect'))
  on('jump', (d) => play(d && d.blast ? 'jumpBlast' : d && d.grip ? 'jumpGrip' : 'jump'))
  on('land', (d) => play('land', { speed: d && d.speed, hard: d && d.hard }))
  on('slam', (d) => play('slam', { power: d && d.power }))
  on('flyStart', () => play('flyStart'))
  on('boostStart', () => play('boostStart'))
  on('glideStart', () => play('glideStart'))
  on('diveStart', () => play('diveStart', { speed: player.speed }))
  on('zip', () => play('zip'))
  on('zipArrive', (d) => spatial('zipArrive', d && d.pos, {}, 200, 0.3))
  on('boltFail', () => play('denied'))
  on('castFail', () => play('castFail'))
  on('hammerCatch', (d) => play('catch', { power: d && d.power }))
  on('bonk', (d) => play('bonk', { speed: d && d.speed }))
  on('trialCountdown', (d) => { if (d && d.n > 0) play('tick') }) // n=0 coincides with trialStart's horn
  on('nearMiss', (d) => play('nearMiss', { speed: d && d.speed }))
  on('stormEmpty', () => play('stormEmpty'))
  on('stormRestored', () => play('stormRestored'))
  on('stormFull', () => play('stormFull'))
  on('respawn', () => play('respawn'))
  on('saga', (d) => play('saga', { combo: d && d.combo }))
  on('ring', (d) => spatial('ring', d && d.pos, { index: d ? d.index : 0, total: d && d.total }, 400, 0.6))
  on('trialStart', () => play('trialStart'))
  on('trialFinish', (d) => play('trialFinish', { medal: d && d.medal }))
  on('apple', () => play('apple'))
  on('rune', () => play('rune'))
  on('beacon', () => play('beacon'))
  on('uiClick', () => play('uiClick'))
  on('uiHover', () => play('uiHover'))
  on('bolt', (d) => {
    if (!ac) return
    const to = d && d.to
    let dist = 0
    if (to && camera) {
      const dx = to.x - camera.position.x, dy = to.y - camera.position.y, dz = to.z - camera.position.z
      dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
    }
    spatial('bolt', to, {}, 400, 0.8)
    const delay = Math.min(3, dist / 340)
    place(to, 800)
    play('thunder', { delay, dist: clamp01(dist / 1500), power: 0.55 + 0.45 * clamp01(1 - dist / 1500), pan: _pan * 0.7, gain: Math.max(0.35, _att * 1.8) })
  })

  function unlock() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return
      try { ac = new AC({ latencyHint: 'interactive' }) } catch { return }
      g = buildGraph(ac, vol)
      if (muted) g.master.gain.value = 0
      layers = createLayers(ac, g.amb, g.sfx)
      music = createMusic(ac, g.music, g.mSend, ac.currentTime)
      music.setMood(intensity, night, ac.currentTime)
    }
    if (ac.state !== 'running') ac.resume().catch(() => {})
  }
  const UNLOCK_EVS = ['pointerdown', 'keydown', 'touchend']
  for (const ev of UNLOCK_EVS) window.addEventListener(ev, unlock, { capture: true, passive: true })
  const onVis = () => {
    if (!ac) return
    if (document.hidden) ac.suspend().catch(() => {})
    else ac.resume().catch(() => {})
  }
  document.addEventListener('visibilitychange', onVis)

  function applyMaster(now) {
    const target = muted ? 0 : vol.master * vol.master
    g.master.gain.setTargetAtTime(target, now, 0.06)
  }

  function update(dt, time, cam) {
    if (cam) camera = cam
    if (!ac || ac.state !== 'running') return
    const now = ac.currentTime
    clock = time
    const screen = game.screen
    const playing = screen === 'play'
    const trial = game.trial

    // intensity: speed, flow, trial
    let target = 0.6 * clamp01(player.speed / 90) + 0.4 * clamp01(player.flow)
    if (trial && trial.state === 'running') target = Math.min(1, target + 0.35)
    else if (trial && trial.state === 'countdown') target = Math.min(1, target + 0.15)
    if (!playing) target = screen === 'title' ? 0.12 : target * 0.4
    intensity += (target - intensity) * (1 - Math.exp(-dt / (target > intensity ? 3 : 7)))
    const nTarget = game.timeOfDay === 'night' ? 1 : game.timeOfDay === 'dawn' ? 0.3 : 0
    night += (nTarget - night) * (1 - Math.exp(-dt / 2))

    // trial countdown ticks
    if (trial) {
      if (trial.state === 'countdown') {
        const c = Math.ceil(trial.countdown)
        if (c !== lastCount && c > 0) play('tick', {})
        lastCount = c
      } else if (lastTrialState === 'countdown' && trial.state === 'running') play('tick', { go: true })
      lastTrialState = trial.state
    } else { lastCount = -1; lastTrialState = '' }

    // footsteps
    if (playing && player.grounded && player.flatSpeed > 1.5 && !player.frozen) {
      stepTimer -= dt
      if (stepTimer <= 0) {
        stepAlt = !stepAlt
        play('footstep', { speed: player.flatSpeed, alt: stepAlt })
        stepTimer = Math.max(0.27, Math.min(0.6, 2.4 / player.flatSpeed)) * rr(0.95, 1.05)
      }
    } else stepTimer = Math.min(stepTimer, 0.1)

    // ambient distant thunder from the northern storm (-z)
    if (playing && time > nextThunder) {
      nextThunder = time + rr(20, 55)
      if (camera) {
        const e = camera.matrixWorld.elements // right vector dotted with north (0,0,-1)
        const pan = Math.max(-1, Math.min(1, -e[2] * 0.8))
        play('thunder', { dist: rr(0.7, 1), power: rr(0.35, 0.6), pan, gain: rr(0.5, 0.9) })
      }
    }

    // throttle continuous param updates to ~30 Hz
    acc += dt
    if (acc >= 1 / 30) {
      acc = 0
      st.speed = player.speed
      st.alt = isFinite(player.altitude) ? player.altitude : 300
      st.flying = player.flying && playing
      st.boosting = player.boosting
      st.diving = player.diving
      st.tether = !!player.anchor && playing
      const duck = playing ? 1 : screen === 'title' ? 0.5 : 0.15
      if (!playing) { st.speed *= duck; st.flying = false; st.tether = false }
      layers.update(st, now, time)
    }
    musicAcc += dt
    if (musicAcc >= 0.1) {
      musicAcc = 0
      music.setMood(intensity, night, now)
      music.tick(now)
    }
  }

  return {
    unlock,
    update,
    play,
    names: Object.keys(SFX),
    setMuted(m) {
      muted = !!m
      if (ac) applyMaster(ac.currentTime)
    },
    get muted() { return muted },
    setVolumes(v = {}) {
      if (v.master !== undefined) vol.master = clamp01(v.master)
      if (v.music !== undefined) vol.music = clamp01(v.music)
      if (v.sfx !== undefined) vol.sfx = clamp01(v.sfx)
      if (!ac) return
      setVolumes(g, vol, ac.currentTime)
      applyMaster(ac.currentTime)
    },
    get context() { return ac },
    dispose() {
      off.forEach((f) => f())
      for (const ev of UNLOCK_EVS) window.removeEventListener(ev, unlock, { capture: true })
      document.removeEventListener('visibilitychange', onVis)
      if (ac) ac.close()
    },
  }
}
