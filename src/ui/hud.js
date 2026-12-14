// In-game HUD, kept lean: Idunn's apples, speed and height, the swing reticle, a pointer to the next
// trial ring, the trial HUD (countdown, timer, rings, split delta) and a few first-time hints.
import * as THREE from 'three'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { h, setText, fmtTime, renderHint } from './util.js'

const STEPS = [
  { text: 'Hold {jump} in the air to glide', when: () => player.mode === 'air' && player.airTime > 0.45, done: 'glideStart' },
  { text: 'Look where you want to fly. {glideBrake} flares the cape to slow down', when: () => player.mode === 'glide' && player.modeTime > 1.2, done: 'glideBrake' },
  { text: 'Hold {swing} to throw Mjölnir and swing', when: () => !!player.preview, done: 'attach' },
  { text: 'Let go near the bottom of the arc for a perfect release', when: () => player.mode === 'swing', done: 'release' },
  { text: 'Glide into rising air to climb', when: () => player.mode === 'glide' && player.wind.y > 3, done: 'updraft' },
]

export function createHud(ui) {
  const { camera } = ui
  const root = h('div', 'hud')
  ui.root.append(root)

  let W = window.innerWidth, H = window.innerHeight

  // ------------------------------------------------------------------ trial hud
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
  // the next trial ring: on screen a gold diamond, off screen an arrow on the edge pointing at it
  const ringMk = h('div', 'ringmk')
  ringMk.innerHTML = `<svg viewBox="-20 -20 40 40" fill="none"><path class="rm-dia" d="M0-11L11 0 0 11-11 0z" stroke="#ffd36a" stroke-width="2"/><path class="rm-arrow" d="M-7-9L9 0-7 9-3 0z" fill="#ffd36a"/></svg>`
  const ringDist = h('span', 'rm-d')
  ringMk.append(ringDist)

  // ------------------------------------------------------------------ apples, speed
  const apples = h('div', 'apples')
  const apIcon = h('span', 'ap-icon')
  apIcon.innerHTML = `<svg viewBox="-12 -12 24 24"><path d="M0-5C-4-9-10-6-9 1-8 7-4 10 0 8 4 10 8 7 9 1 10-6 4-9 0-5z" fill="#e9a21a" stroke="#ffe3a0" stroke-width="1.2"/><path d="M0-5C0-8 1-10 3-11" stroke="#6b4a22" stroke-width="1.6" fill="none"/><path d="M1-8C4-11 8-10 8-7 5-6 3-6 1-8z" fill="#8fcf4a"/></svg>`
  const apNum = h('span', 'ap-num', '0')
  const apTot = h('span', 'ap-tot', '/ 30')
  apples.append(apIcon, apNum, apTot)

  const speed = h('div', 'speed')
  const spNum = h('span', 'sp-num', '0')
  const spUnit = h('span', 'sp-unit', 'm/s')
  const spBar = h('i', 'sp-bar')
  const spAlt = h('div', 'sp-alt')
  speed.append(spNum, spUnit, spBar, spAlt)

  const hint = h('div', 'hint')

  root.append(trial, countdown, cross, retA, ringMk, hint, apples, speed)

  // ------------------------------------------------------------------ events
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
  let appleT = 0
  events.on('apple', () => { appleT = 2.5; apples.classList.remove('bump'); void apples.offsetWidth; apples.classList.add('bump') })

  // ------------------------------------------------------------------ tutorial
  // (stored under a new key: the old flight tutorial's progress does not carry over)
  const tutDone = store.get('tutGlide', [])
  const markDone = (i) => { if (!tutDone[i]) { tutDone[i] = true; store.set('tutGlide', tutDone.slice()); if (i === curStep && shown) { hideHint(true); cool = 0 } } }
  STEPS.forEach((s, i) => events.on(s.done, () => markDone(i)))
  let curStep = -1, shown = false, wait = 0, shownT = 0, cool = 0
  const tries = [] // hints that were shown twice without the move being done stop nagging, so they cannot stall the rest
  // the first undone step whose situation is happening now; a visible hint keeps its step
  // while its situation lasts (and for a short read at least)
  function nextStep() {
    if (shown && (shownT < 2.5 || STEPS[curStep].when())) return curStep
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
  function resetTutorial() { tutDone.length = 0; store.set('tutGlide', []); curStep = -1; wait = 0; tries.length = 0 }
  ui.resetTutorial = resetTutorial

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
  const stA = { x: 0, y: 0 }

  // the ring pointer: inside a margin it sits on the ring, otherwise it rides the screen edge
  const stR = { x: -1, y: -1, a: 0, off: null }
  function pointRing(m) {
    if (!m) { ringMk.classList.remove('on'); return }
    ringMk.classList.add('on')
    v.set(m.x, m.y, m.z).applyMatrix4(camera.matrixWorldInverse)
    const behind = v.z > -0.3
    let x, y
    if (!behind) {
      v.applyMatrix4(camera.projectionMatrix)
      x = v.x; y = v.y
    } else { x = -v.x; y = -v.y } // behind: point the way to turn
    const M = 0.86
    let off = behind || Math.abs(x) > M || Math.abs(y) > M
    if (off) {
      const k = M / Math.max(Math.abs(x), Math.abs(y), 1e-4)
      x *= k; y *= k
    }
    const sx = (x * 0.5 + 0.5) * W, sy = (-y * 0.5 + 0.5) * H
    const a = Math.atan2(-y, x)
    if (off !== stR.off) { stR.off = off; ringMk.classList.toggle('off', off) }
    if (Math.abs(sx - stR.x) > 0.3 || Math.abs(sy - stR.y) > 0.3 || Math.abs(a - stR.a) > 0.01) {
      stR.x = sx; stR.y = sy; stR.a = a
      ringMk.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`
      ringMk.style.setProperty('--a', off ? a.toFixed(3) + 'rad' : '0rad')
    }
    const d = Math.round(Math.hypot(m.x - player.renderPos.x, m.y - player.renderPos.y, m.z - player.renderPos.z))
    setText(ringDist, d + ' m')
  }

  let cdLast = -1, goT = 0, lastState = ''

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
      camera.updateMatrixWorld()

      // ---- trial
      const tr = game.trial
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
      const mk = game.markers
      pointRing(tr && tr.state === 'running' && mk && mk.length ? mk[0] : null)

      // ---- crosshair + swing reticle
      cross.classList.toggle('swing', player.mode === 'swing')
      cross.classList.toggle('hot', !!player.preview)
      if (player.preview) project(player.preview, retA, stA); else retA.classList.remove('on')

      // ---- apples: always during the first minute and after a pickup, then quietly faded
      const C = game.collect
      setText(apNum, String(C.apples))
      setText(apTot, '/ ' + C.applesTotal)
      appleT = Math.max(0, appleT - dt)
      apples.classList.toggle('dim', appleT <= 0 && game.time > 60)

      // ---- speed / altitude
      const sp = player.speed || 0
      setText(spNum, String(Math.round(sp)))
      spBar.style.transform = `scaleX(${Math.min(1, sp / 90).toFixed(3)})`
      spNum.classList.toggle('fast', sp > 45)
      const alt = isFinite(player.altitude) ? Math.max(0, Math.round(player.altitude)) : null
      setText(spAlt, alt == null ? 'OVER THE VOID' : 'HEIGHT  ' + alt + ' m')

      // ---- tutorial hints
      const cs = nextStep()
      if (cs !== curStep) { curStep = cs; if (shown) hideHint(false); wait = -0.5 }
      if (cs < 0 || player.frozen || tr) {
        if (shown) hideHint(false)
      } else if (!shown) {
        if (cool > 0) cool -= dt
        else { wait += dt; if (wait > (cs === 0 ? 0.2 : 1.2)) showHint() }
      } else {
        shownT += dt
        if (shownT > 11) { hideHint(false); cool = 22 }
      }
    },
  }
}
