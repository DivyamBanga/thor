// Unified input: keyboard + mouse (pointer lock), gamepad (standard mapping) and touch.
// Actions are latched: a tap shorter than one physics tick still registers once via take().
import { events } from './events.js'
import { store } from './storage.js'

export const ACTIONS = ['swing', 'jump', 'dive', 'boost', 'zip', 'bolt', 'reset', 'pause', 'mute', 'hud', 'time', 'map', 'confirm', 'back']

const KEYMAP = {
  Space: 'jump',
  ShiftLeft: 'boost', ShiftRight: 'boost',
  KeyE: 'swing',
  KeyQ: 'zip',
  KeyF: 'bolt',
  KeyC: 'dive', ControlLeft: 'dive', ControlRight: 'dive',
  KeyR: 'reset',
  Escape: 'pause', KeyP: 'pause',
  KeyM: 'mute',
  KeyH: 'hud',
  KeyN: 'time',
  Tab: 'map',
  Enter: 'confirm', NumpadEnter: 'confirm',
  Backspace: 'back',
}
const MOVE_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
}
// Gamepad standard mapping
const PADMAP = { 0: 'jump', 1: 'dive', 2: 'zip', 3: 'bolt', 5: 'swing', 7: 'swing', 6: 'boost', 10: 'boost', 9: 'pause', 8: 'map', 13: 'reset', 12: 'time' }
const PAD_DEAD = 0.16

export class Input {
  constructor(canvas) {
    this.canvas = canvas
    this.src = { kb: {}, mouse: {}, pad: {}, touch: {} }
    this.latch = {}
    this.released = {}
    this.keysDown = new Set()
    this.move = { x: 0, y: 0 }
    this.mouseDX = 0
    this.mouseDY = 0
    this.touchDX = 0
    this.touchDY = 0
    this.padLook = { x: 0, y: 0 }
    this.padMove = { x: 0, y: 0 }
    this.touchMove = { x: 0, y: 0 }
    this.padPrev = {}
    this.analog = { swing: 0, boost: 0 }
    this.locked = false
    this.device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'kbm'
    this.enabled = true
    this.menuMode = false // set by the glue outside play: D-pad navigates menus instead of time/respawn
    this.wantLock = false
    this.settings = {
      sensitivity: store.get('sensitivity', 1),
      invertY: store.get('invertY', false),
      padSensitivity: store.get('padSensitivity', 1),
    }
    this._listeners()
  }

  setSetting(k, v) { this.settings[k] = v; store.set(k, v) }

  _setDevice(d) {
    if (this.device !== d) { this.device = d; events.emit('device', d) }
  }

  _press(source, name) {
    if (!this.src[source][name]) {
      this.src[source][name] = true
      this.latch[name] = true
      events.emit('input', name)
    }
  }
  _release(source, name) {
    if (this.src[source][name]) {
      this.src[source][name] = false
      if (!this.down(name)) this.released[name] = true
    }
  }

  down(name) {
    const s = this.src
    return !!(s.kb[name] || s.mouse[name] || s.pad[name] || s.touch[name])
  }
  take(name) {
    const v = !!this.latch[name]
    this.latch[name] = false
    return v
  }
  peek(name) { return !!this.latch[name] }
  takeReleased(name) {
    const v = !!this.released[name]
    this.released[name] = false
    return v
  }
  clearLatches() {
    for (const k in this.latch) this.latch[k] = false
    for (const k in this.released) this.released[k] = false
  }
  releaseAll() {
    for (const s of Object.values(this.src)) for (const k in s) s[k] = false
    this.keysDown.clear()
    this.touchMove.x = this.touchMove.y = 0
  }

  requestLock() {
    if (this.device === 'touch' || document.pointerLockElement === this.canvas) return
    this.wantLock = true
    // the plain retry covers browsers without unadjustedMovement; it rejects too when Chrome rate-limits
    // re-locks (fast Esc), so swallow that as well: the 'lockerror' hint tells the player to click
    const retry = () => {
      try { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}) } catch { /* ignore */ }
    }
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true })
      if (p && p.catch) p.catch(retry)
    } catch {
      retry()
    }
  }
  exitLock() {
    this.wantLock = false
    if (document.pointerLockElement) document.exitPointerLock()
  }

  _listeners() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return
      this._setDevice('kbm')
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Backspace') e.preventDefault()
      if (e.repeat) return
      this.keysDown.add(e.code)
      const a = KEYMAP[e.code]
      if (a) this._press('kb', a)
      events.emit('key', e.code)
    })
    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code)
      const a = KEYMAP[e.code]
      if (a) this._release('kb', a)
    })
    window.addEventListener('blur', () => this.releaseAll())
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll() })

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('mousedown', (e) => {
      if (e.target !== this.canvas && !this.locked) return
      this._setDevice('kbm')
      if (e.button === 0) this._press('mouse', 'swing')
      else if (e.button === 2) this._press('mouse', 'zip')
      else if (e.button === 1) { e.preventDefault(); this._press('mouse', 'bolt') }
    })
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._release('mouse', 'swing')
      else if (e.button === 2) this._release('mouse', 'zip')
      else if (e.button === 1) this._release('mouse', 'bolt')
    })
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return
      // Chrome occasionally reports a huge jump right after locking: clamp it
      const dx = Math.max(-300, Math.min(300, e.movementX || 0))
      const dy = Math.max(-300, Math.min(300, e.movementY || 0))
      this.mouseDX += dx
      this.mouseDY += dy
    })
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked
      this.locked = document.pointerLockElement === this.canvas
      if (was && !this.locked) {
        this.src.mouse.swing = false; this.src.mouse.zip = false; this.src.mouse.bolt = false
        events.emit('unlock')
      }
      if (this.locked) events.emit('lock')
    })
    document.addEventListener('pointerlockerror', () => events.emit('lockerror'))

    // Touch: left half = movement stick, right half = look drag. Buttons bind via bindTouchButton.
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 }
    this.lookTouch = { id: null, x: 0, y: 0 }
    const el = this.canvas
    el.addEventListener('touchstart', (e) => {
      this._setDevice('touch')
      for (const t of e.changedTouches) {
        if (t.clientX < window.innerWidth * 0.42 && this.stick.id == null) {
          this.stick.id = t.identifier; this.stick.ox = t.clientX; this.stick.oy = t.clientY
          this.stick.x = t.clientX; this.stick.y = t.clientY
          events.emit('stick', { active: true, ox: t.clientX, oy: t.clientY, x: 0, y: 0 })
        } else if (this.lookTouch.id == null) {
          this.lookTouch.id = t.identifier; this.lookTouch.x = t.clientX; this.lookTouch.y = t.clientY
        }
      }
      e.preventDefault()
    }, { passive: false })
    el.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.stick.id) {
          const R = 60
          let dx = (t.clientX - this.stick.ox) / R, dy = (t.clientY - this.stick.oy) / R
          const l = Math.hypot(dx, dy)
          if (l > 1) {
            // drag the origin so the stick follows the thumb
            this.stick.ox += (t.clientX - this.stick.ox) * (1 - 1 / l)
            this.stick.oy += (t.clientY - this.stick.oy) * (1 - 1 / l)
            dx /= l; dy /= l
          }
          this.touchMove.x = dx; this.touchMove.y = -dy
          events.emit('stick', { active: true, ox: this.stick.ox, oy: this.stick.oy, x: dx, y: dy })
        } else if (t.identifier === this.lookTouch.id) {
          this.touchDX += t.clientX - this.lookTouch.x
          this.touchDY += t.clientY - this.lookTouch.y
          this.lookTouch.x = t.clientX; this.lookTouch.y = t.clientY
        }
      }
      e.preventDefault()
    }, { passive: false })
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.stick.id) {
          this.stick.id = null; this.touchMove.x = 0; this.touchMove.y = 0
          events.emit('stick', { active: false })
        } else if (t.identifier === this.lookTouch.id) this.lookTouch.id = null
      }
    }
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
  }

  bindTouchButton(el, name) {
    const down = (e) => { e.preventDefault(); e.stopPropagation(); this._setDevice('touch'); this._press('touch', name); el.classList.add('down') }
    const up = (e) => { e.preventDefault(); this._release('touch', name); el.classList.remove('down') }
    el.addEventListener('touchstart', down, { passive: false })
    el.addEventListener('touchend', up, { passive: false })
    el.addEventListener('touchcancel', up, { passive: false })
    el.addEventListener('mousedown', down)
    el.addEventListener('mouseup', up)
    el.addEventListener('mouseleave', up)
  }

  // Poll gamepads and rebuild the move vector. Call once per rendered frame.
  update() {
    // keyboard move
    let kx = 0, ky = 0
    for (const code of this.keysDown) {
      const m = MOVE_KEYS[code]
      if (m) { kx += m[0]; ky += m[1] }
    }
    kx = Math.max(-1, Math.min(1, kx)); ky = Math.max(-1, Math.min(1, ky))
    const kl = Math.hypot(kx, ky)
    if (kl > 1) { kx /= kl; ky /= kl }

    // gamepad
    this.padMove.x = this.padMove.y = 0
    this.padLook.x = this.padLook.y = 0
    this.analog.swing = this.analog.boost = 0
    const pads = navigator.getGamepads ? navigator.getGamepads() : []
    for (const gp of pads) {
      if (!gp || !gp.connected) continue
      const ax = gp.axes
      const dz = (x, y) => {
        const l = Math.hypot(x, y)
        if (l < PAD_DEAD) return [0, 0]
        const m = Math.min(1, (l - PAD_DEAD) / (1 - PAD_DEAD))
        return [(x / l) * m, (y / l) * m]
      }
      const [mx, my] = dz(ax[0] || 0, ax[1] || 0)
      const [lx, ly] = dz(ax[2] || 0, ax[3] || 0)
      if (mx || my || lx || ly) this._setDevice('pad')
      this.padMove.x += mx; this.padMove.y += -my
      this.padLook.x += lx; this.padLook.y += ly
      const btn = gp.buttons
      for (let i = 0; i < btn.length; i++) {
        const b = btn[i]
        const val = typeof b === 'object' ? b.value : b
        const pressed = typeof b === 'object' ? (b.pressed || b.value > 0.35) : b > 0.35
        const name = PADMAP[i]
        if (i === 7) this.analog.swing = Math.max(this.analog.swing, val)
        if (i === 6) this.analog.boost = Math.max(this.analog.boost, val)
        if (!name) continue
        const key = gp.index + ':' + i
        // release still runs in menu mode so a button held across a screen change cannot stay stuck
        if (pressed && !this.padPrev[key]) { this._setDevice('pad'); if (!(this.menuMode && i >= 12 && i <= 15)) this._press('pad', name) }
        if (!pressed && this.padPrev[key]) {
          // only release the action if no other pad button maps to it and is held
          let other = false
          for (let j = 0; j < btn.length; j++) if (j !== i && PADMAP[j] === name && btn[j] && (btn[j].pressed || btn[j].value > 0.35)) other = true
          if (!other) this._release('pad', name)
        }
        this.padPrev[key] = pressed
      }
      if (this.menuMode) {
        const dp = (i) => (btn[i] && btn[i].pressed ? 1 : 0)
        const ddx = dp(15) - dp(14), ddy = dp(12) - dp(13)
        if (ddx || ddy) this._setDevice('pad')
        this.padMove.x += ddx; this.padMove.y += ddy
      }
      // A doubles as confirm, B as back in menus
      const a = btn[0] && btn[0].pressed, bb = btn[1] && btn[1].pressed
      if (a && !this.padPrev['c' + gp.index]) this.latch.confirm = true
      if (bb && !this.padPrev['b' + gp.index]) this.latch.back = true
      this.padPrev['c' + gp.index] = a
      this.padPrev['b' + gp.index] = bb
    }

    let x = kx + this.padMove.x + this.touchMove.x
    let y = ky + this.padMove.y + this.touchMove.y
    const l = Math.hypot(x, y)
    if (l > 1) { x /= l; y /= l }
    this.move.x = x; this.move.y = y
  }

  // Returns the look delta in radians for this frame and resets the accumulators.
  consumeLook(dt) {
    const s = this.settings.sensitivity
    const inv = this.settings.invertY ? -1 : 1
    let dx = this.mouseDX * 0.0021 * s
    let dy = this.mouseDY * 0.0021 * s * inv
    // touch drag
    dx += this.touchDX * 0.0058 * s
    dy += this.touchDY * 0.0058 * s * inv
    // gamepad: response curve and rate
    const ps = this.settings.padSensitivity
    const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.7)
    dx += curve(this.padLook.x) * 3.4 * ps * dt
    dy += curve(this.padLook.y) * 2.3 * ps * dt * inv
    this.mouseDX = this.mouseDY = 0
    this.touchDX = this.touchDY = 0
    return { dx, dy, pad: Math.hypot(this.padLook.x, this.padLook.y) }
  }

  get looking() {
    return this.padLook.x !== 0 || this.padLook.y !== 0 || this.lookTouch.id != null
  }
}
