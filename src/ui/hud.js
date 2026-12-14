// In-game HUD: storm meter, speed/altitude, compass, saga popups, objective, reticles, tutorial
// hints and the trial HUD (countdown, timer, rings, split delta).
import * as THREE from 'three'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { h, setText, fmtTime, renderHint } from './util.js'

const DEG = Math.PI / 180
const TAU = Math.PI * 2
const COMPASS_SPAN = 150 * DEG // visible arc across the ribbon
const MK = {
  trial: ['ᛏ', '#8fd3ff'], apple: ['ᚠ', '#ffd36a'], rune: ['ᚱ', '#e8c36a'],
  beacon: ['ᚲ', '#ff8a3c'], objective: ['ᛟ', '#fff1c1'], default: ['ᛞ', '#fff1c1'],
}
const STEPS = [
  { text: 'Hold {swing} to swing', when: () => true, done: 'attach' },
  { text: 'Release near the bottom of the arc for a perfect release', when: () => player.mode === 'swing', done: 'release' },
  { text: 'Hold {jump} in the air to fly. Steer to soar, stop steering to hover', when: () => !player.grounded && player.mode !== 'swing', done: 'flyStart' },
  { text: '{boost} to boost', when: () => player.flying, done: 'boostStart' },
  { text: '{dive} to dive and slam', when: () => !player.grounded && player.altitude > 25, done: 'slam' },
  { text: '{bolt} to call lightning', when: () => true, done: 'bolt' },
  { text: '{zip} to zip', when: () => !player.grounded, done: 'zip' },
]

export function createHud(ui) {
  const { camera } = ui
  const root = h('div', 'hud')
  ui.root.append(root)

  let W = window.innerWidth, H = window.innerHeight

  // ------------------------------------------------------------------ compass
  const compass = h('div', 'compass')
  const ticksWrap = h('div', 'compass-ticks')
  const markWrap = h('div', 'compass-marks')
  const ticks = []
  for (let i = 0; i < 24; i++) {
    if (i % 6 === 0) continue
    const t = h('i', 'tick' + (i % 3 === 0 ? ' major' : ''))
    t._b = i * 15 * DEG
    t._x = 1e9
    ticksWrap.append(t)
    ticks.push(t)
  }
  const cards = []
  ;[['N', 'ᚾ'], ['E', 'ᛖ'], ['S', 'ᛋ'], ['W', 'ᚹ']].forEach(([l, r], i) => {
    const c = h('div', 'card' + (i === 0 ? ' north' : ''))
    c.append(h('span', 'r', r), h('span', 'l', l))
    c._b = i * 90 * DEG
    c._x = 1e9
    markWrap.append(c)
    cards.push(c)
  })
  const heading = h('div', 'compass-heading', '000')
  compass.append(ticksWrap, h('div', 'compass-line'), markWrap, heading)
  const markEls = []

  // ------------------------------------------------------------------ objective + trial hud
  const objective = h('div', 'objective')
  const objText = h('span', 'o-text')
  const objDist = h('span', 'o-dist')
  objective.append(h('span', 'o-rune', 'ᛟ'), objText, objDist)

  const trial = h('div', 'trialhud')
  const trName = h('div', 'tr-name')
  const trTime = h('div', 'tr-time', '0:00.00')
  const trRow = h('div', 'tr-row')
  const trRings = h('span', 'tr-rings')
  const trDelta = h('span', 'tr-delta')
  const trBest = h('span', 'tr-best')
  trRow.append(trRings, trDelta, trBest)
  trial.append(trName, trTime, trRow)
  const countdown = h('div', 'countdown')
  const cdNum = h('span', 'cd-num')
  countdown.append(cdNum)

  // ------------------------------------------------------------------ crosshair + reticles
  const cross = h('div', 'crosshair')
  cross.innerHTML = '<i class="cx-dot"></i><i class="cx-t t0"></i><i class="cx-t t1"></i><i class="cx-t t2"></i><i class="cx-t t3"></i>'
  const retA = h('div', 'reticle anchor')
  retA.innerHTML = `<svg viewBox="-32 -32 64 64" fill="none"><g class="ret-spin"><circle r="17" stroke="#8fd3ff" stroke-width="1.6" stroke-dasharray="6 5.2"/></g><circle r="9" stroke="#fff1c1" stroke-opacity=".9" stroke-width="1.3"/><circle r="2.6" fill="#fff"/><path d="M0-30V-22M0 30V22M-30 0H-22M30 0H22" stroke="#8fd3ff" stroke-width="2" stroke-linecap="round"/></svg>`
  const retB = h('div', 'reticle bolt')
  retB.innerHTML = `<svg viewBox="-32 -32 64 64" fill="none"><g class="ret-spin rev"><path d="M0-24L24 0 0 24-24 0z" stroke="#ff8a3c" stroke-width="1.8" stroke-dasharray="9 5"/></g><path d="M3-13L-6 1H0L-3 13 7-2H1z" fill="#ffe3a8" stroke="#ff8a3c" stroke-width="1" stroke-linejoin="round"/></svg>`

  // ------------------------------------------------------------------ storm meter
  const storm = h('div', 'storm')
  const sTrack = h('div', 'storm-track')
  const sTrail = h('div', 'storm-trail')
  const sFill = h('div', 'storm-fill')
  const sRunes = h('div', 'storm-runes', 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ')
  const sNotch = h('i', 'storm-notch')
  const sFx = document.createElement('canvas')
  sFx.className = 'storm-fx'
  sFx.width = 640; sFx.height = 56
  const sCrack = h('div', 'storm-crack')
  sCrack.innerHTML = `<svg viewBox="0 0 400 24" preserveAspectRatio="none" fill="none" stroke="#06070c" stroke-width="1.6" stroke-linejoin="round"><path d="M92 0l7 7-5 4 9 6-4 4 7 3M205 0l-6 8 6 4-7 5 5 7M300 0l5 6-6 4 8 5-3 9"/><path d="M92 0l7 7-5 4 9 6-4 4 7 3M205 0l-6 8 6 4-7 5 5 7M300 0l5 6-6 4 8 5-3 9" stroke="#8fd3ff" stroke-opacity=".25" stroke-width=".7"/></svg>`
  sTrack.append(sRunes, sTrail, sFill, sFx, sNotch, sCrack)
  const sCap = h('div', 'storm-cap', 'ᚦ')
  const sLabel = h('div', 'storm-label')
  const sLabelT = h('span', '', 'STORM')
  const sLabelV = h('span', 'storm-val', '100')
  sLabel.append(sLabelT, sLabelV)
  const sBar = h('div', 'storm-bar')
  sBar.append(sCap, sTrack)
  storm.append(sLabel, sBar)
  const fxg = sFx.getContext('2d')

  // ------------------------------------------------------------------ speed / altitude / saga
  const speed = h('div', 'speed')
  const spNum = h('span', 'sp-num', '0')
  const spUnit = h('span', 'sp-unit', 'm/s')
  const spBar = h('i', 'sp-bar')
  const spAlt = h('div', 'sp-alt')
  speed.append(spNum, spUnit, spBar, spAlt)

  const sagaBox = h('div', 'saga')
  const sgLabel = h('span', 'sg-label', 'SAGA')
  const sgScore = h('span', 'sg-score', '0')
  const sgMult = h('span', 'sg-mult', '×1')
  sagaBox.append(sgLabel, sgScore, sgMult)
  const sagaPops = h('div', 'saga-pops')

  const hint = h('div', 'hint')

  root.append(compass, objective, trial, countdown, cross, retA, retB, sagaPops, hint, storm, speed, sagaBox)

  // ------------------------------------------------------------------ events
  events.on('saga', (e) => {
    if (!e) return
    const p = h('div', 'saga-pop')
    const nm = h('span', 'sp-name', String(e.name || '').toUpperCase())
    p.append(nm)
    if (e.multiplier > 1) p.append(h('span', 'sp-mult', '×' + e.multiplier))
    if (e.points) p.append(h('span', 'sp-pts', '+' + Math.round(e.points).toLocaleString()))
    sagaPops.prepend(p)
    while (sagaPops.children.length > 4) sagaPops.lastChild.remove()
    setTimeout(() => p.remove(), 2400)
    sagaBox.classList.remove('bump'); void sagaBox.offsetWidth; sagaBox.classList.add('bump')
  })

  let ringCount = 0
  let deltaT = 0
  events.on('trialStart', () => { ringCount = 0; deltaT = 0 })
  events.on('ring', (e) => {
    if (!e) return
    ringCount = Math.max(ringCount, e.index || 0)
    const tr = game.trial
    if (tr && tr.best > 0 && e.total > 0) {
      const passed = Math.max(1, e.index || ringCount)
      const bs = tr.bestSplits
      const ref = bs && bs[passed - 1] != null ? bs[passed - 1] : tr.best * (passed / e.total)
      const d = (tr.time || 0) - ref
      trDelta.textContent = (d <= 0 ? '−' : '+') + Math.abs(d).toFixed(2) + ' s'
      trDelta.className = 'tr-delta ' + (d <= 0 ? 'good' : 'bad')
      deltaT = 2.6
    }
  })

  // ------------------------------------------------------------------ tutorial
  const tutDone = store.get('tutDone', [])
  const markDone = (i) => { if (!tutDone[i]) { tutDone[i] = true; store.set('tutDone', tutDone.slice()); if (i === curStep && shown) { hideHint(true); cool = 0 } } }
  STEPS.forEach((s, i) => events.on(s.done, () => markDone(i)))
  let curStep = -1, shown = false, wait = 0, shownT = 0, cool = 0
  const tries = [] // hints that were shown twice without the move being done stop nagging, so they cannot stall the rest
  // the first undone step whose situation is happening now; a visible hint keeps its step
  function nextStep() {
    if (shown) return curStep
    for (let i = 0; i < STEPS.length; i++) if (!tutDone[i] && (tries[i] || 0) < 2 && STEPS[i].when()) return i
    return -1
  }
  function showHint() {
    shown = true; shownT = 0; tries[curStep] = (tries[curStep] || 0) + 1
    renderHint(hint, STEPS[curStep].text, ui.device)
    hint.classList.remove('ok'); hint.classList.add('show')
  }
  function hideHint(ok) {
    shown = false; wait = -1.2
    hint.classList.toggle('ok', !!ok)
    hint.classList.remove('show')
  }
  ui.onDevice.push(() => { if (shown && curStep >= 0) renderHint(hint, STEPS[curStep].text, ui.device) })
  function resetTutorial() { tutDone.length = 0; store.set('tutDone', []); curStep = -1; wait = 0; tries.length = 0 }
  ui.resetTutorial = resetTutorial

  // an empty bolt is a no-op in physics: flash the bar and say why, at most every 3 s
  let denyT = 0
  sTrack.addEventListener('animationend', (e) => { if (e.animationName === 'stormDeny') sTrack.classList.remove('denied') })
  events.on('boltFail', () => {
    sTrack.classList.remove('denied'); void sTrack.offsetWidth; sTrack.classList.add('denied')
    const now = performance.now()
    if (now - denyT > 3000) { denyT = now; events.emit('toast', { title: 'Not enough storm', text: 'Skim, dive and swing to recharge', kind: 'warn' }) }
  })

  // ------------------------------------------------------------------ per-frame
  const v = new THREE.Vector3()
  function project(p, el, st) {
    v.copy(p).applyMatrix4(camera.matrixWorldInverse)
    if (v.z > -0.3) { el.classList.remove('on'); return }
    v.applyMatrix4(camera.projectionMatrix)
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H
    if (x < -40 || x > W + 40 || y < -40 || y > H + 40) { el.classList.remove('on'); return }
    el.classList.add('on')
    if (Math.abs(x - st.x) > 0.2 || Math.abs(y - st.y) > 0.2) {
      st.x = x; st.y = y
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
    }
  }
  const stA = { x: 0, y: 0 }, stB = { x: 0, y: 0 }

  let ds = 100, ts = 100, trailHold = 0
  let cls = ''
  let lastFill = -1, lastTrail = -1
  let boltT = 0
  const bolts = [new Float32Array(24), new Float32Array(24), new Float32Array(24)]
  function regenBolts(w, hh) {
    for (const b of bolts) {
      let x = Math.random() * w
      const dir = Math.random() < 0.5 ? -1 : 1
      for (let i = 0; i < 12; i++) {
        b[i * 2] = x
        b[i * 2 + 1] = i === 0 ? 0 : i === 11 ? hh : 4 + Math.random() * (hh - 8)
        x += dir * (6 + Math.random() * 26)
      }
    }
  }
  const tipGrad = (c) => {
    const g = fxg.createRadialGradient(0, 0, 0, 0, 0, sFx.height * 0.95)
    g.addColorStop(0, c); g.addColorStop(1, 'rgba(143,211,255,0)')
    return g
  }
  const tipNorm = tipGrad('rgba(230,248,255,0.85)')
  const tipLow = tipGrad('rgba(255,170,90,0.85)')
  function drawFx(t, frac, full, low) {
    const w = sFx.width, hh = sFx.height
    fxg.clearRect(0, 0, w, hh)
    const fw = frac * w
    if (fw < 4) return
    // living edge at the tip
    const f = 0.65 + 0.35 * Math.sin(t * 31) * Math.sin(t * 17.3)
    fxg.save()
    fxg.translate(fw, hh / 2)
    fxg.globalAlpha = f
    fxg.fillStyle = low ? tipLow : tipNorm
    fxg.fillRect(-hh, -hh / 2, hh * 2, hh)
    fxg.restore()
    if (full) {
      if (t - boltT > 0.07) { boltT = t; regenBolts(w, hh) }
      fxg.globalCompositeOperation = 'lighter'
      fxg.lineJoin = 'round'
      fxg.shadowColor = '#8fd3ff'; fxg.shadowBlur = 10
      for (let k = 0; k < bolts.length; k++) {
        const b = bolts[k]
        fxg.strokeStyle = `rgba(225,245,255,${0.55 + 0.4 * Math.random()})`
        fxg.lineWidth = 1.6
        fxg.beginPath()
        fxg.moveTo(Math.min(fw, Math.max(0, b[0])), b[1])
        for (let i = 1; i < 12; i++) fxg.lineTo(Math.min(fw, Math.max(0, b[i * 2])), b[i * 2 + 1])
        fxg.stroke()
      }
      fxg.shadowBlur = 0
      fxg.globalCompositeOperation = 'source-over'
    }
  }

  let cdLast = -1, goT = 0, lastState = ''
  let sx = -1, saltLast = '', hdLast = ''
  let frame = 0

  function resize() {
    W = window.innerWidth; H = window.innerHeight
  }
  window.addEventListener('resize', resize)

  return {
    el: root,
    update(dt, time, on) {
      dt = Math.max(0, Math.min(dt, 0.1))
      root.classList.toggle('show', on)
      if (!on) return
      frame++

      // ---- compass
      camera.updateMatrixWorld()
      const me = camera.matrixWorld.elements
      const hd = Math.atan2(-me[8], me[10])
      const cw = compass.clientWidth || 600
      const pxr = cw / COMPASS_SPAN
      const half = cw * 0.5
      for (let i = 0; i < ticks.length; i++) {
        const t = ticks[i]
        let d = t._b - hd; d = Math.atan2(Math.sin(d), Math.cos(d))
        const x = d * pxr
        if (Math.abs(x - t._x) > 0.25) { t._x = x; t.style.transform = `translate3d(${x.toFixed(1)}px,0,0)` }
      }
      for (let i = 0; i < 4; i++) {
        const t = cards[i]
        let d = t._b - hd; d = Math.atan2(Math.sin(d), Math.cos(d))
        const x = d * pxr
        if (Math.abs(x - t._x) > 0.25) { t._x = x; t.style.transform = `translate3d(${x.toFixed(1)}px,0,0)` }
      }
      let deg = Math.round(((hd % TAU) + TAU) % TAU / DEG) % 360
      const hs = String(deg).padStart(3, '0')
      if (hs !== hdLast) { hdLast = hs; heading.textContent = hs }

      // markers (+ objective as a pseudo marker)
      const mk = game.markers || []
      const obj = game.objective
      const n = mk.length + (obj && obj.x != null ? 1 : 0)
      const pp = player.renderPos
      for (let i = 0; i < Math.max(n, markEls.length); i++) {
        let el = markEls[i]
        if (i >= n) { if (el && el._on) { el._on = false; el.style.display = 'none' } continue }
        const m = i < mk.length ? mk[i] : { type: 'objective', x: obj.x, z: obj.z, label: obj.text, active: true }
        if (!el) {
          el = h('div', 'cm')
          el._g = h('span', 'cm-g'); el._d = h('span', 'cm-d')
          el.append(el._g, el._d)
          markWrap.append(el)
          markEls[i] = el
          el._x = 1e9
        }
        if (!el._on) { el._on = true; el.style.display = '' }
        const kind = MK[m.type] || MK.default
        if (el._k !== m.type) { el._k = m.type; setText(el._g, kind[0]); el.style.setProperty('--c', kind[1]) }
        const dx = m.x - pp.x, dz = m.z - pp.z
        const b = Math.atan2(dx, -dz)
        let d = b - hd; d = Math.atan2(Math.sin(d), Math.cos(d))
        const edge = half - 16
        let x = d * pxr
        const off = Math.abs(x) > edge
        if (off) x = x > 0 ? edge : -edge
        if (Math.abs(x - el._x) > 0.25) { el._x = x; el.style.transform = `translate3d(${x.toFixed(1)}px,0,0)` }
        const dist = Math.round(Math.hypot(dx, dz))
        const ds2 = dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : dist + ' m'
        let showD = !off && Math.abs(x) < cw * 0.36
        if (showD) for (let j = 0; j < i; j++) { const o = markEls[j]; if (o && o._on && o._lab && Math.abs(o._x - x) < cw * 0.13) { showD = false; break } }
        el._lab = showD
        setText(el._d, showD ? (Math.abs(d) < 0.1 && m.label ? m.label + '  ·  ' + ds2 : ds2) : '')
        const cl = 'cm' + (m.active === false ? ' dim' : '') + (off ? ' off' : '') + (m.type === 'objective' ? ' obj' : '')
        if (el._cl !== cl) { el._cl = cl; el.className = cl }
      }

      // ---- objective / trial
      const tr = game.trial
      const showObj = !tr && obj && obj.text
      objective.classList.toggle('show', !!showObj)
      if (showObj) {
        setText(objText, obj.text)
        if (obj.x != null) {
          const dd = Math.round(Math.hypot(obj.x - pp.x, obj.z - pp.z))
          setText(objDist, dd + ' m')
        } else setText(objDist, '')
      }
      trial.classList.toggle('show', !!tr && tr.state !== 'countdown')
      if (tr) {
        if (tr.state !== lastState) { lastState = tr.state; if (tr.state === 'running') goT = 1.0 }
        setText(trName, (tr.name || 'Trial').toUpperCase())
        setText(trTime, fmtTime(tr.state === 'countdown' ? 0 : tr.time))
        setText(trRings, 'RINGS  ' + Math.max(ringCount, tr.splits ? tr.splits.length : 0) + ' / ' + (tr.total || 0))
        setText(trBest, tr.best > 0 ? 'BEST  ' + fmtTime(tr.best) : 'FIRST RUN')
        deltaT = Math.max(0, deltaT - dt)
        trDelta.classList.toggle('show', deltaT > 0)
        // countdown
        if (tr.state === 'countdown') {
          const n2 = Math.max(1, Math.ceil(tr.countdown))
          if (n2 !== cdLast) {
            cdLast = n2
            cdNum.textContent = String(n2)
            cdNum.classList.remove('pop'); void cdNum.offsetWidth; cdNum.classList.add('pop')
          }
          countdown.classList.add('show')
          cdNum.classList.remove('go')
        } else if (tr.state === 'finished') {
          if (cdLast !== -2) {
            cdLast = -2
            cdNum.textContent = 'FINISH'
            cdNum.classList.remove('pop'); void cdNum.offsetWidth; cdNum.classList.add('pop', 'go')
          }
          countdown.classList.add('show')
        } else if (goT > 0) {
          if (cdLast !== 0) {
            cdLast = 0
            cdNum.textContent = 'GO'
            cdNum.classList.remove('pop'); void cdNum.offsetWidth; cdNum.classList.add('pop', 'go')
          }
          goT -= dt
          countdown.classList.add('show')
        } else countdown.classList.remove('show')
      } else {
        lastState = ''; cdLast = -1; goT = 0
        countdown.classList.remove('show')
      }

      // ---- crosshair + reticles
      cross.classList.toggle('swing', player.mode === 'swing')
      cross.classList.toggle('hot', !!player.preview)
      if (player.preview) project(player.preview, retA, stA); else retA.classList.remove('on')
      if (player.boltTarget) project(player.boltTarget, retB, stB); else retB.classList.remove('on')

      // ---- storm meter
      const max = player.stormMax || 100
      const sv = Math.max(0, Math.min(max, player.storm))
      ds += (sv - ds) * (1 - Math.exp(-14 * dt))
      if (sv >= ts) { ts = sv; trailHold = 0 } else { trailHold += dt; if (trailHold > 0.35) ts += (sv - ts) * (1 - Math.exp(-3.2 * dt)) }
      const frac = ds / max
      const fillS = (frac * 100).toFixed(1)
      if (fillS !== lastFill) { lastFill = fillS; sFill.style.width = fillS + '%' }
      const trailS = ((ts / max) * 100).toFixed(1)
      if (trailS !== lastTrail) { lastTrail = trailS; sTrail.style.width = trailS + '%' }
      const locked = !!player.stormLocked
      const full = sv >= max * 0.995 && !locked
      const low = !locked && sv < max * 0.22
      const c = (locked ? 'locked ' : '') + (full ? 'full ' : '') + (low ? 'low ' : '')
      if (c !== cls) { cls = c; storm.className = 'storm show ' + c }
      setText(sLabelV, locked ? 'DEPLETED' : String(Math.round(sv)))
      if ((frame & 1) === 0) drawFx(time, frac, full, low)

      // ---- speed / altitude
      const sp = player.speed || 0
      setText(spNum, String(Math.round(sp)))
      spBar.style.transform = `scaleX(${Math.min(1, sp / 110).toFixed(3)})`
      spNum.classList.toggle('fast', sp > 55)
      const alt = Math.max(0, Math.round(pp.y))
      setText(spAlt, 'ALT  ' + alt + ' m')

      // ---- saga score
      const sg = game.saga
      const sc = sg ? sg.score : 0
      if (sc !== sx) {
        sx = sc
        sgScore.textContent = sc.toLocaleString()
      }
      const mult = sg && sg.multiplier > 1
      setText(sgMult, '×' + (sg ? sg.multiplier : 1))
      sagaBox.classList.toggle('active', !!(sg && sg.combo > 0) || !!mult)
      sagaBox.classList.toggle('show', sc > 0 || !!(sg && sg.combo > 0))

      // ---- tutorial hints
      const cs = nextStep()
      if (cs !== curStep) { curStep = cs; if (shown) hideHint(false); wait = -0.5 }
      if (cs < 0 || player.frozen || tr) {
        if (shown) hideHint(false)
      } else if (!shown) {
        if (cool > 0) cool -= dt
        else { wait += dt; if (wait > (cs === 0 ? 1.5 : 2.6)) showHint() }
      } else {
        shownT += dt
        if (shownT > 11) { hideHint(false); cool = 22 }
      }
    },
  }
}
