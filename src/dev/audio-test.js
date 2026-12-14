// Audio dev harness (?test=audio). Renders every sound offline and logs peak/RMS dB (NaN and clipping
// checks), runs the continuous layers and the music offline too, and offers live trigger buttons.
import { createAudio, buildGraph, voice } from '../audio/audio.js'
import { SFX } from '../audio/sfx.js'
import { createLayers } from '../audio/layers.js'
import { createMusic } from '../audio/music.js'
import { player } from '../player/state.js'
import { game } from '../game/state.js'

const SR = 44100
const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180)

// target MIX peak (dBFS at default volumes, through the whole bus chain) per sound; default -6
const TARGET = { cast: -9, attach: -7, release: -8, boostStart: -6, glideStart: -16, diveStart: -11, slam: -3, zip: -8, bolt: -5, thunder: -10, footstep: -18, land: -10, jump: -17, ring: -8, tick: -14, trialStart: -9, apple: -9, rune: -9, beacon: -7, stormEmpty: -8, stormRestored: -8, stormFull: -16, flyStart: -12, nearMiss: -20, saga: -20, respawn: -14, catch: -15, uiClick: -16, uiHover: -26 }

// representative options for each sound when rendered offline
const OPTS = {
  cast: { speed: 60 }, attach: { speed: 70 }, release: { speed: 90, quality: 1 }, land: { speed: 50, hard: true }, slam: { power: 1 },
  footstep: { speed: 10 }, ring: { index: 2, total: 10 }, trialFinish: { medal: 'gold' }, diveStart: { speed: 80 }, thunder: { dist: 0.3, power: 1 },
  nearMiss: { speed: 70 }, saga: { combo: 3 }, catch: { power: 0.8 },
}

function measure(buf, from = 0, to = buf.length) {
  let peak = 0, sum = 0, n = 0, nan = false
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c)
    for (let i = from; i < to; i++) {
      const v = d[i]
      if (v !== v || v === Infinity || v === -Infinity) { nan = true; continue }
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
      sum += v * v; n++
    }
  }
  return { peak: db(peak), rms: db(Math.sqrt(sum / Math.max(1, n))), nan }
}
const f1 = (x) => Math.round(x * 10) / 10

async function renderSfx(name) {
  const def = SFX[name], o = { ...(OPTS[name] || {}) }
  const dur = Math.min(11, def.dur + 0.7), len = Math.floor(SR * (dur + 0.5))
  let raw = -180, mix = -180, rms = 0, ms = 0
  for (let k = 0; k < 3; k++) { // peaks vary with the random jitter: take the max of three
    const ac = new OfflineAudioContext(2, len, SR)
    const gn = ac.createGain(); gn.gain.value = def.g; gn.connect(ac.destination)
    def.fn(ac, gn, 0.5, o)
    const m = measure(await ac.startRendering())
    if (m.nan) return { name, nan: true }
    raw = Math.max(raw, m.peak)
    const ac2 = new OfflineAudioContext(2, len, SR)
    voice(ac2, buildGraph(ac2), name, o, 0.5)
    const t0 = performance.now()
    const m2 = measure(await ac2.startRendering())
    ms = Math.round(performance.now() - t0)
    if (m2.nan) return { name, nan: true }
    mix = Math.max(mix, m2.peak); rms += m2.rms / 3
  }
  const tgt = TARGET[name] ?? -6
  return { name, rawPeak: f1(raw), peak: f1(mix), rms: f1(rms), nan: false, g: def.g, suggest: +(def.g * Math.pow(10, (tgt - mix) / 20)).toFixed(3), ms, dur: +dur.toFixed(1), target: tgt }
}

async function renderLayers() {
  const states = {
    rest: { speed: 0, alt: 0 }, walk: { speed: 8, alt: 0 }, swing40: { speed: 40, alt: 80 }, swing80: { speed: 80, alt: 120, tether: true },
    fast120: { speed: 120, alt: 300 }, dive100: { speed: 100, alt: 200, diving: true }, fly: { speed: 50, alt: 200, flying: true },
    boost: { speed: 90, alt: 200, flying: true, boosting: true }, tether60: { speed: 60, alt: 60, tether: true },
  }
  const out = []
  for (const [k, s] of Object.entries(states)) {
    const ac = new OfflineAudioContext(2, SR * 5, SR)
    const gr = buildGraph(ac)
    const L = createLayers(ac, gr.amb, gr.sfx)
    const st = { speed: 0, alt: 0, flying: false, boosting: false, diving: false, tether: false, ...s }
    L.update(st, 0, 3.7)
    const b = await ac.startRendering()
    out.push({ name: 'layer:' + k, ...measure(b, SR * 3, SR * 5) })
  }
  return out
}

async function renderMusic() {
  const out = []
  for (const [k, I, N] of [['calm', 0.1, 0], ['mid', 0.5, 0], ['intense', 1, 0], ['night', 0.5, 1]]) {
    const dur = 60, ac = new OfflineAudioContext(2, SR * dur, SR)
    const gr = buildGraph(ac)
    const mu = createMusic(ac, gr.music, gr.mSend, 0)
    mu.setMood(I, N, 0)
    for (let t = 0; t < dur; t += 0.1) mu.tick(t)
    const t0 = performance.now()
    const b = await ac.startRendering()
    const ms = performance.now() - t0
    out.push({ name: 'music:' + k, ...measure(b, SR * 8), ms: Math.round(ms), x_realtime: +(dur * 1000 / ms).toFixed(1) })
  }
  return out
}

// 60 s worst-case session through the real master chain: music, wind, flight loops and a dense cue schedule.
// Reports the max master peak and the loudest 1 s RMS window.
async function renderBusy() {
  const dur = 60, ac = new OfflineAudioContext(2, SR * dur, SR)
  const gr = buildGraph(ac)
  const mu = createMusic(ac, gr.music, gr.mSend, 0)
  mu.setMood(0.9, 0, 0)
  for (let t = 0; t < dur; t += 0.1) mu.tick(t)
  const L = createLayers(ac, gr.amb, gr.sfx)
  for (let t = 0; t < dur - 0.25; t += 0.25) {
    const ph = t % 20, flying = ph > 8 && ph < 16
    L.update({ speed: 70 + 40 * Math.sin(t * 0.4), alt: 150, flying, boosting: flying && ph > 11, diving: ph > 16, tether: !flying && ph < 8 }, t, t)
  }
  // loops connect and disconnect at once, not on the timeline: end on a flying, tethered frame so both stay in the render
  L.update({ speed: 70, alt: 150, flying: true, boosting: false, diving: false, tether: true }, dur - 0.25, dur - 0.25)
  const sched = [[0.55, 'cast', {}], [0.55, 'attach', { speed: 70 }], [1.7, 'release', { speed: 90, quality: 1, gain: 1 }], [2.6, 'perfect', {}], [2.5, 'bolt', {}],
    [2.5, 'thunder', { dist: 0.2, power: 1, gain: 1.4 }], [6, 'slam', { power: 1 }], [6, 'land', { speed: 60, hard: true }], [3.1, 'ring', { index: 3, total: 8 }],
    [4.3, 'zip', {}], [4.3, 'zipArrive', {}], [5.2, 'jumpBlast', {}], [7, 'boostStart', {}], [3.7, 'bonk', { speed: 70 }], [9, 'apple', {}]]
  let n = 0
  for (const [every, name, o] of sched) for (let t = 1 + (n++ * 0.37) % every; t < dur - 1; t += every) voice(ac, gr, name, o, t)
  const b = await ac.startRendering()
  let peak = 0, win = -180
  const d0 = b.getChannelData(0), d1 = b.getChannelData(1)
  for (let w = 0; w + SR <= b.length; w += SR / 2) {
    let sum = 0
    for (let i = w; i < w + SR; i++) { const a = Math.abs(d0[i]), c = Math.abs(d1[i]); if (a > peak) peak = a; if (c > peak) peak = c; sum += d0[i] * d0[i] + d1[i] * d1[i] }
    win = Math.max(win, db(Math.sqrt(sum / (2 * SR))))
  }
  return { name: 'busy60', peak: db(peak), maxRms1s: win, rms: measure(b).rms }
}

export async function runReport() {
  const report = { sfx: [], layers: [], music: [], busy: null, done: false }
  const t0 = performance.now()
  try {
    for (const name of Object.keys(SFX)) report.sfx.push(await renderSfx(name))
    report.layers = await renderLayers()
    report.music = await renderMusic()
    report.busy = await renderBusy()
  } catch (e) { report.error = String((e && e.stack) || e); console.error(e) }
  report.total_ms = Math.round(performance.now() - t0)
  report.done = true
  return report
}

export async function setup({ camera, events }) {
  const audio = createAudio({ camera })
  player.speed = 0; player.flatSpeed = 0; player.grounded = false
  game.screen = 'play'

  // ---- UI ----
  const css = document.createElement('style')
  css.textContent = `
  #at{position:fixed;left:10px;top:10px;width:330px;max-height:94vh;overflow:auto;background:rgba(14,12,22,.82);color:#ece6d6;font:12px/1.3 'Alegreya Sans',sans-serif;padding:10px;border:1px solid #c9a24a55;border-radius:6px;z-index:50;backdrop-filter:blur(6px)}
  #at h4{margin:8px 0 4px;font:700 11px Cinzel,serif;letter-spacing:.12em;color:#e3c070;text-transform:uppercase}
  #at button{background:#2a2540;color:#ece6d6;border:1px solid #c9a24a66;border-radius:4px;padding:3px 7px;margin:2px;cursor:pointer;font:inherit}
  #at button:hover{background:#4a3f70}#at label{display:inline-block;margin:2px 8px 2px 0}
  #ar{position:fixed;right:10px;top:10px;width:520px;max-height:94vh;overflow:auto;background:rgba(14,12,22,.82);color:#cfe;font:11px/1.25 monospace;padding:8px;border:1px solid #c9a24a55;border-radius:6px;z-index:50;white-space:pre}
  #ar .bad{color:#ff7a6a}#ar .ok{color:#9fdc9f}`
  document.head.appendChild(css)
  const panel = document.createElement('div'); panel.id = 'at'
  const res = document.createElement('div'); res.id = 'ar'; res.textContent = 'offline render: starting...'
  document.body.append(panel, res)
  const add = (html) => panel.insertAdjacentHTML('beforeend', html)
  const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { audio.unlock(); fn() }; panel.appendChild(b) }

  add('<b>THOR audio test</b> &nbsp;<span id="as">click to unlock</span>')
  add('<h4>Gameplay events</h4>')
  const V = (x, y, z) => ({ x, y, z })
  const EV = [
    ['cast', { from: V(0, 0, 0), to: V(30, 40, -40) }], ['attach', { anchor: V(-40, 60, -30), speed: 55 }], ['release', { quality: 0.7, grade: 'great', speed: 70 }],
    ['perfect', { speed: 90 }], ['jump', {}], ['land', { speed: 25, hard: false }], ['land', { speed: 70, hard: true }, 'land hard'], ['slam', { power: 1 }],
    ['flyStart', {}], ['boostStart', {}], ['glideStart', {}], ['diveStart', {}], ['zip', {}], ['bolt', { to: V(200, 0, -300) }, 'bolt far'], ['bolt', { to: V(20, 0, -20) }, 'bolt near'],
    ['nearMiss', { speed: 80 }], ['stormEmpty', {}], ['stormRestored', {}], ['stormFull', {}],
    ['ring', { index: 0, total: 8, pos: V(40, 0, 0) }, 'ring 0'], ['ring', { index: 4, total: 8, pos: V(-40, 0, 0) }, 'ring 4'], ['ring', { index: 7, total: 8, pos: V(0, 0, -40) }, 'ring last'],
    ['trialStart', {}], ['trialFinish', { medal: 'bronze' }, 'finish bronze'], ['trialFinish', { medal: 'silver' }, 'finish silver'], ['trialFinish', { medal: 'gold' }, 'finish gold'],
    ['apple', {}], ['rune', {}], ['beacon', {}], ['saga', { combo: 3 }], ['respawn', {}], ['uiClick', {}], ['uiHover', {}],
  ]
  for (const [n, d, label] of EV) btn(label || n, () => events.emit(n, d))
  add('<h4>Raw sounds</h4>')
  for (const n of ['footstep', 'thunder', 'tick']) btn(n, () => audio.play(n, n === 'thunder' ? { dist: 0.5, power: 0.9 } : {}))
  btn('go tick', () => audio.play('tick', { go: true }))

  add('<h4>Simulated player</h4>')
  const slider = (label, min, max, val, fn) => {
    const l = document.createElement('label'); l.textContent = label + ' '
    const s = document.createElement('input'); s.type = 'range'; s.min = min; s.max = max; s.step = (max - min) / 100; s.value = val
    s.oninput = () => fn(+s.value); l.appendChild(s); panel.appendChild(l); panel.appendChild(document.createElement('br'))
  }
  slider('speed m/s', 0, 120, 0, (v) => { player.speed = v; player.flatSpeed = v * 0.9 })
  slider('flow', 0, 1, 0, (v) => { player.flow = v })
  slider('altitude', 0, 800, 100, (v) => { player.altitude = v })
  const chk = (label, fn) => {
    const l = document.createElement('label'); const c = document.createElement('input'); c.type = 'checkbox'
    c.onchange = () => { audio.unlock(); fn(c.checked) }; l.append(c, ' ' + label); panel.appendChild(l)
  }
  chk('grounded', (v) => { player.grounded = v })
  chk('tether', (v) => { player.anchor = v ? V(0, 80, -40) : null })
  chk('flying', (v) => { player.flying = v })
  chk('boosting', (v) => { player.boosting = v })
  chk('diving', (v) => { player.diving = v })
  add('<br>')
  btn('trial: countdown 3s', () => { game.trial = { state: 'countdown', countdown: 3, time: 0 }; const t0 = performance.now(); const iv = setInterval(() => { const left = 3 - (performance.now() - t0) / 1000; if (left <= 0) { game.trial.state = 'running'; clearInterval(iv) } else game.trial.countdown = left }, 50) })
  btn('trial: end', () => { game.trial = null })
  btn('dusk', () => { game.timeOfDay = 'dusk' }); btn('night', () => { game.timeOfDay = 'night' })
  btn('mute toggle', () => audio.setMuted(!audio.muted))
  slider('master', 0, 1, 0.8, (v) => audio.setVolumes({ master: v }))
  slider('music', 0, 1, 0.55, (v) => audio.setVolumes({ music: v }))
  slider('sfx', 0, 1, 0.85, (v) => audio.setVolumes({ sfx: v }))

  // ---- offline verification ----
  window.__audioReport = { done: false }
  runReport().then((report) => {
    window.__audioReport = report
    const bad = (r) => r.nan || r.peak > -0.8
    let txt = 'SFX            raw    mix    rms   trim->suggest   ms\n'
    for (const r of report.sfx) txt += `<span class="${bad(r) ? 'bad' : 'ok'}">${r.name.padEnd(14)} ${String(r.rawPeak).padStart(5)} ${String(r.peak).padStart(6)} ${String(r.rms).padStart(6)}  ${r.g}->${r.suggest}  ${r.ms}${r.nan ? ' NaN!' : ''}</span>\n`
    txt += '\nLAYERS (peak rms)\n'
    for (const r of report.layers) txt += `${r.name.padEnd(16)} ${f1(r.peak)} ${f1(r.rms)}${r.nan ? ' NaN!' : ''}\n`
    txt += '\nMUSIC (peak rms, x realtime)\n'
    for (const r of report.music) txt += `${r.name.padEnd(14)} ${f1(r.peak)} ${f1(r.rms)}  x${r.x_realtime}${r.nan ? ' NaN!' : ''}\n`
    res.innerHTML = txt
    console.log('AUDIO_REPORT done in ' + report.total_ms + ' ms')
  })

  const stat = document.getElementById('as')
  let hooked = false
  window.__audioLoad = { avg: 0, peak: 0, under: 0 }
  return {
    update(dt, time) {
      audio.update(dt, time, camera)
      const ac = audio.context
      if (!ac) return
      if (!hooked && ac.renderCapacity) { // audio-thread load meter (Chrome)
        hooked = true
        ac.renderCapacity.addEventListener('update', (e) => { window.__audioLoad = { avg: +e.averageLoad.toFixed(3), peak: +e.peakLoad.toFixed(3), under: e.underrunRatio } })
        ac.renderCapacity.start({ updateInterval: 1 })
      }
      stat.textContent = ac.state + (audio.muted ? ' (muted)' : '') + ' load ' + (window.__audioLoad.avg * 100).toFixed(1) + '%'
    },
  }
}
