// One-shot sound effects. Each entry: fn(ac, out, t, o) schedules the sound starting at time t into `out`.
//   g = trim, wet = reverb send, cd = min seconds between plays, dur = voice lifetime estimate,
//   pri = 2 never dropped / 1 normal / 0 dropped first when busy.
import { rr, clamp01, mtof, penta, tone, noise, noiseBuf, whoosh, bell, horn } from './dsp.js'

function crackles(ac, out, t, n, span, g = 0.15, f = 2800) {
  for (let i = 0; i < n; i++) {
    noise(ac, out, t + Math.random() * span, { type: 'highpass', f: f * rr(0.8, 1.6), a: 0.0006, d: rr(0.006, 0.02), g: g * rr(0.4, 1) })
  }
}

function thunder(ac, out, t, { dist = 0.3, power = 1 } = {}) {
  const k = power * (1 - 0.45 * dist)
  const cut = 720 - 520 * dist
  const n = 4 + ((Math.random() * 3) | 0)
  let bt = t
  for (let i = 0; i < n; i++) {
    const d = rr(1.6, 3.4) * (1 + dist * 0.5)
    const fc = cut * rr(0.7, 1.3)
    noise(ac, out, bt, { kind: i % 2 ? 'pink' : 'brown', a: rr(0.03, 0.18), d, g: k * 1.3 * Math.pow(0.8, i) * rr(0.7, 1), type: 'lowpass', f: fc, f2: fc * 0.28, sweep: d, q: 0.8 })
    bt += rr(0.18, 0.7)
  }
  noise(ac, out, t, { kind: 'brown', a: 0.12, d: 4.2 + dist * 1.2, g: k * 1.6, type: 'lowpass', f: 150, f2: 55, sweep: 4.5, q: 0.7 })
  tone(ac, out, t + 0.05, { f: rr(46, 62), f2: 32, glide: 3, a: 0.2, d: 3.6, g: k * 0.45 })
}

function hornCall(ac, out, t, seq, g, bright = 1) {
  for (const [lo, at, dur] of seq) {
    horn(ac, out, t + at, { f: mtof(lo), dur, g, bright })
    horn(ac, out, t + at + 0.04, { f: mtof(lo + 7), dur: dur * 0.96, g: g * 0.75, bright })
  }
}

export const SFX = {
  cast: { g: 2.223, wet: 0.12, cd: 0.05, dur: 0.8, pri: 1, fn(ac, out, t, o) {
    const pv = rr(0.92, 1.08)
    whoosh(ac, out, t, { f: rr(450, 650) * pv, f2: rr(2400, 3400) * pv, d: 0.34, g: 0.6, q: 1.1 })
    whoosh(ac, out, t + 0.02, { f: 180 * pv, f2: 800 * pv, d: 0.42, g: 0.35, q: 0.6, kind: 'pink' })
    const n = 7 + ((Math.random() * 4) | 0)
    let tt = t + 0.03
    for (let i = 0; i < n; i++) {
      noise(ac, out, tt, { type: 'bandpass', f: rr(3000, 6500), q: 5, a: 0.001, d: rr(0.03, 0.06), g: 0.28 * (1 - (i / n) * 0.6) })
      tone(ac, out, tt, { f: rr(2400, 4200), d: 0.05, g: 0.04 })
      tt += rr(0.022, 0.046)
    }
    crackles(ac, out, t, 9, 0.3, 0.2)
    tone(ac, out, t, { type: 'sawtooth', f: rr(2600, 3400) * pv, f2: 700, glide: 0.12, d: 0.14, g: 0.05, lp: 5000 })
  } },

  attach: { g: 0.491, wet: 0.18, cd: 0.05, dur: 0.8, pri: 2, fn(ac, out, t, o) {
    const k = 0.65 + 0.35 * clamp01((o.speed || 30) / 80)
    const f0 = rr(380, 470), pv = rr(0.96, 1.04)
    const P = [1, 2.76, 5.4, 8.93], D = [0.4, 0.26, 0.16, 0.09], G = [0.32, 0.22, 0.13, 0.07]
    for (let i = 0; i < 4; i++) tone(ac, out, t, { f: f0 * P[i] * pv, d: D[i], g: G[i] * k, a: 0.001 })
    noise(ac, out, t, { type: 'bandpass', f: 3200, q: 1, a: 0.0008, d: 0.03, g: 0.5 * k })
    tone(ac, out, t, { f: 150, f2: 50, glide: 0.1, d: 0.2, g: 0.6 * k })
    tone(ac, out, t + 0.01, { type: 'sawtooth', f: rr(2200, 2800), f2: 180, glide: 0.1, d: 0.17, g: 0.12 * k, lp: 4200 })
    crackles(ac, out, t + 0.01, 7, 0.2, 0.22)
  } },

  release: { g: 2.011, wet: 0.14, cd: 0.08, dur: 1.1, pri: 1, fn(ac, out, t, o) {
    const s = clamp01((o.speed || 40) / 100), pv = rr(0.94, 1.06)
    whoosh(ac, out, t, { f: (500 + s * 1700) * pv, f2: 200 + s * 150, d: 0.5 + s * 0.45, g: 0.35 + s * 0.4, q: 0.9, swell: 0.2 })
    whoosh(ac, out, t, { f: (1600 + s * 2600) * pv, f2: 700, d: 0.35 + s * 0.3, g: 0.12 + s * 0.2, q: 2.5, swell: 0.15 })
    noise(ac, out, t, { type: 'highpass', f: 3500, a: 0.001, d: 0.04, g: 0.1 })
  } },

  perfect: { g: 0.429, wet: 0.55, cd: 0.2, dur: 3.2, pri: 2, fn(ac, out, t, o) {
    const seq = [0, 1, 2, 3, 4, 5, 6]
    seq.forEach((n, i) => {
      const f = mtof(62 + penta(n))
      const last = i === seq.length - 1
      bell(ac, out, t + 0.03 + i * 0.075, f, { g: last ? 0.2 : 0.14, d: last ? 2.4 : 1.2 })
    })
    tone(ac, out, t + 0.5, { f: mtof(86), d: 1.6, g: 0.05 })
    noise(ac, out, t, { kind: 'brown', a: 0.006, d: 1.7, g: 1.1, type: 'lowpass', f: 650, f2: 90, sweep: 1.5, q: 0.8 })
    tone(ac, out, t, { f: 72, f2: 32, glide: 0.5, d: 1.5, g: 0.65 })
    noise(ac, out, t, { type: 'highpass', f: 1200, a: 0.001, d: 0.07, g: 0.28 })
  } },

  boostStart: { g: 0.48, wet: 0.2, cd: 0.2, dur: 1.2, pri: 1, fn(ac, out, t) {
    tone(ac, out, t, { f: 95, f2: 36, glide: 0.4, d: 0.7, g: 0.8 })
    whoosh(ac, out, t, { f: 250, f2: 3400, d: 0.55, g: 0.55, q: 0.9, swell: 0.5 })
    tone(ac, out, t, { type: 'sawtooth', f: 110, f2: 440, glide: 0.45, d: 0.5, g: 0.1, lp: 1800 })
    noise(ac, out, t, { kind: 'brown', d: 0.6, g: 0.7, f: 300, f2: 80, sweep: 0.6 })
    crackles(ac, out, t, 8, 0.4, 0.18)
  } },

  glideStart: { g: 4.011, wet: 0.2, cd: 0.3, dur: 1.1, pri: 0, fn(ac, out, t) {
    const s = ac.createBufferSource()
    s.buffer = noiseBuf(ac, 'white')
    s.loop = true
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.2
    bp.frequency.setValueAtTime(rr(900, 1300), t); bp.frequency.linearRampToValueAtTime(700, t + 0.8)
    const tr = ac.createGain(); tr.gain.value = 0.55
    const lfo = ac.createOscillator(), ld = ac.createGain()
    lfo.frequency.value = rr(11, 15); ld.gain.value = 0.45
    lfo.connect(ld); ld.connect(tr.gain)
    const e = ac.createGain()
    e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(0.38, t + 0.2); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.85)
    s.connect(bp); bp.connect(tr); tr.connect(e); e.connect(out)
    s.start(t, Math.random() * 6); s.stop(t + 0.9); lfo.start(t); lfo.stop(t + 0.9)
  } },

  diveStart: { g: 1.034, wet: 0.15, cd: 0.3, dur: 1.5, pri: 1, fn(ac, out, t, o) {
    const s = clamp01((o.speed || 30) / 100)
    tone(ac, out, t, { f: 500, f2: 1000 + s * 1800, glide: 0.95, a: 0.3, d: 0.8, g: 0.1 + 0.1 * s })
    tone(ac, out, t, { f: 1000, f2: 2000 + s * 3600, glide: 0.95, a: 0.3, d: 0.8, g: 0.03 + 0.03 * s })
    whoosh(ac, out, t, { f: 1200, f2: 2800 + s * 3200, d: 1.1, g: 0.4 + 0.25 * s, q: 3, swell: 0.6 })
    whoosh(ac, out, t, { f: 200, f2: 700, d: 1.0, g: 0.35, q: 0.5, swell: 0.5, kind: 'pink' })
  } },

  slam: { g: 0.6, wet: 0.35, cd: 0.2, dur: 3.2, pri: 2, fn(ac, out, t, o) {
    const p = clamp01(o.power ?? 0.7), k = 0.55 + 0.45 * p
    tone(ac, out, t, { f: 105, f2: 26, glide: 0.7, d: 1.4, g: 1.0 * k })
    tone(ac, out, t, { f: 58, f2: 30, glide: 0.5, d: 1.0, g: 0.55 * k })
    noise(ac, out, t, { a: 0.002, d: 1.4, g: 0.9 * k, f: 2800, f2: 140, sweep: 1.2, q: 0.9 })
    noise(ac, out, t, { kind: 'brown', a: 0.01, d: 2.4, g: 1.1 * k, f: 220, f2: 50, sweep: 2.2 })
    crackles(ac, out, t, 14, 0.6, 0.3)
    const n = 14 + Math.floor(p * 12)
    for (let i = 0; i < n; i++) {
      noise(ac, out, t + 0.15 + Math.pow(Math.random(), 1.5) * 1.4, { type: 'bandpass', f: rr(800, 3500), q: 3, a: 0.001, d: rr(0.03, 0.09), g: rr(0.05, 0.2) * k })
    }
  } },

  zip: { g: 1.093, wet: 0.12, cd: 0.1, dur: 0.7, pri: 1, fn(ac, out, t) {
    noise(ac, out, t, { type: 'highpass', f: 2500, a: 0.0008, d: 0.035, g: 0.6 })
    tone(ac, out, t, { f: 2600, f2: 500, glide: 0.09, d: 0.12, g: 0.2 })
    whoosh(ac, out, t + 0.01, { f: 500, f2: 4600, d: 0.36, g: 0.5, q: 1.2, swell: 0.3 })
    tone(ac, out, t, { type: 'sawtooth', f: 180, f2: 1100, glide: 0.3, d: 0.3, g: 0.07, lp: 2500 })
  } },

  bolt: { g: 0.646, wet: 0.3, cd: 0.1, dur: 1.2, pri: 2, fn(ac, out, t) {
    noise(ac, out, t, { a: 0.0008, d: 0.18, g: 1.1, type: 'highpass', f: 900 })
    noise(ac, out, t, { a: 0.0008, d: 0.06, g: 0.6, type: 'highpass', f: 3200 })
    tone(ac, out, t, { type: 'sawtooth', f: 5200, f2: 90, glide: 0.18, d: 0.24, g: 0.14, lp: 6000 })
    tone(ac, out, t, { f: 140, f2: 40, glide: 0.2, d: 0.4, g: 0.65 })
    crackles(ac, out, t + 0.02, 14, 0.5, 0.22)
  } },

  thunder: { g: 0.857, wet: 0.35, cd: 0.6, dur: 8, pri: 1, bus: 'amb', fn: thunder },

  footstep: { g: 0.318, wet: 0.05, cd: 0.1, dur: 0.3, pri: 0, fn(ac, out, t, o) {
    const k = 0.6 + 0.4 * clamp01((o.speed || 8) / 14), pv = rr(0.9, 1.12) * (o.alt ? 0.94 : 1)
    tone(ac, out, t, { f: 135 * pv, f2: 62 * pv, glide: 0.07, d: 0.13, g: 0.55 * k })
    noise(ac, out, t, { f: 1100 * pv, a: 0.002, d: 0.07, g: 0.35 * k })
    noise(ac, out, t + 0.004, { type: 'bandpass', f: rr(2400, 3600), q: 0.8, a: 0.001, d: 0.035, g: 0.1 * k })
  } },

  land: { g: 0.459, wet: 0.15, cd: 0.1, dur: 0.9, pri: 1, fn(ac, out, t, o) {
    const s = clamp01((o.speed || 15) / 60), k = 0.35 + 0.65 * s
    tone(ac, out, t, { f: 125, f2: 38, glide: 0.2, d: 0.35, g: 0.9 * k })
    noise(ac, out, t, { a: 0.002, d: 0.4, g: 0.6 * k, f: 1500, f2: 200, sweep: 0.35 })
    if (o.hard) {
      for (let i = 0; i < 6; i++) noise(ac, out, t + 0.03 + Math.random() * 0.3, { type: 'bandpass', f: rr(900, 2800), q: 3, a: 0.001, d: 0.05, g: rr(0.06, 0.16) })
      crackles(ac, out, t, 5, 0.15, 0.15)
    }
  } },

  jump: { g: 3.387, wet: 0.05, cd: 0.1, dur: 0.4, pri: 0, fn(ac, out, t) {
    whoosh(ac, out, t, { f: rr(280, 360), f2: rr(1200, 1600), d: 0.24, g: 0.3, q: 0.7, swell: 0.4 })
    noise(ac, out, t, { f: 600, a: 0.002, d: 0.05, g: 0.12 })
  } },

  jumpBlast: { g: 0.561, wet: 0.2, cd: 0.1, dur: 0.9, pri: 1, fn(ac, out, t) {
    tone(ac, out, t, { f: 120, f2: 34, glide: 0.25, d: 0.5, g: 0.9 })
    noise(ac, out, t, { a: 0.002, d: 0.45, g: 0.8, f: 2200, f2: 180, sweep: 0.4, q: 0.9 })
    whoosh(ac, out, t + 0.02, { f: 300, f2: 2600, d: 0.4, g: 0.35, q: 0.8, swell: 0.3 })
    crackles(ac, out, t, 6, 0.2, 0.2)
  } },

  jumpGrip: { g: 3.46, wet: 0.05, cd: 0.1, dur: 0.3, pri: 0, fn(ac, out, t) {
    noise(ac, out, t, { type: 'bandpass', f: 900, q: 1.2, a: 0.002, d: 0.06, g: 0.25 })
    whoosh(ac, out, t, { f: 400, f2: 1100, d: 0.14, g: 0.15, q: 0.8, swell: 0.4 })
  } },

  denied: { g: 0.9, wet: 0.05, cd: 0.12, dur: 0.25, pri: 1, fn(ac, out, t) {
    tone(ac, out, t, { f: 170, f2: 90, glide: 0.1, d: 0.12, g: 0.5 })
    noise(ac, out, t, { type: 'bandpass', f: 500, q: 1, a: 0.001, d: 0.04, g: 0.3 })
  } },

  bonk: { g: 1.423, wet: 0.1, cd: 0.15, dur: 0.6, pri: 1, fn(ac, out, t, o) {
    const k = 0.3 + 0.7 * clamp01(((o.speed || 30) - 30) / 60)
    tone(ac, out, t, { f: 90, f2: 36, glide: 0.15, d: 0.3, g: 0.9 * k })
    noise(ac, out, t, { a: 0.001, d: 0.22, g: 0.7 * k, f: 1200, f2: 150, sweep: 0.2 })
    if (k > 0.6) crackles(ac, out, t, 3, 0.1, 0.12)
  } },

  zipArrive: { g: 0.631, wet: 0.1, cd: 0.1, dur: 0.5, pri: 1, fn(ac, out, t) {
    tone(ac, out, t, { f: 140, f2: 55, glide: 0.1, d: 0.2, g: 0.7 })
    noise(ac, out, t, { a: 0.001, d: 0.12, g: 0.4, f: 2000, f2: 300, sweep: 0.1 })
    whoosh(ac, out, t, { f: 3000, f2: 600, d: 0.22, g: 0.2, q: 1, swell: 0.1 })
  } },

  // Mjolnir smacking back into the palm after a throw: a short leathery thump, a small iron ring, a crackle
  catch: { g: 0.39, wet: 0.08, cd: 0.15, dur: 0.5, pri: 0, fn(ac, out, t, o) {
    const k = 0.6 + 0.4 * clamp01(((o.power || 0.6) - 0.6) / 0.4)
    tone(ac, out, t, { f: 120, f2: 60, glide: 0.08, d: 0.12, g: 0.7 * k })
    noise(ac, out, t, { type: 'bandpass', f: 900, q: 1.2, a: 0.0008, d: 0.05, g: 0.45 * k })
    tone(ac, out, t + 0.004, { f: rr(820, 900), d: 0.16, g: 0.07 * k, a: 0.001 })
    crackles(ac, out, t + 0.01, 3, 0.08, 0.1)
  } },

  castFail: { g: 1.349, wet: 0.02, cd: 0.1, dur: 0.15, pri: 0, fn(ac, out, t) {
    noise(ac, out, t, { type: 'bandpass', f: 2200, q: 2, a: 0.0006, d: 0.015, g: 0.3 })
    tone(ac, out, t, { f: 500, f2: 380, glide: 0.04, d: 0.05, g: 0.1 })
  } },

  ring: { g: 0.988, wet: 0.5, cd: 0.05, dur: 2.8, pri: 2, fn(ac, out, t, o) {
    const i = o.index || 0
    const f = mtof(74 + penta(Math.min(i, 14)))
    bell(ac, out, t, f, { g: 0.3, d: 1.5 })
    tone(ac, out, t, { f: f * 4.02, d: 0.5, g: 0.04 })
    whoosh(ac, out, t, { f: 2000, f2: 6000, d: 0.3, g: 0.07, q: 1.5, swell: 0.3 })
    if (o.total && i === o.total - 1) {
      ;[0, 2, 4, 5].forEach((n, j) => bell(ac, out, t + 0.1 + j * 0.07, mtof(74 + penta(n + 3)), { g: 0.15, d: 2.2 }))
    }
  } },

  tick: { g: 0.963, wet: 0.2, cd: 0.1, dur: 1.5, pri: 2, fn(ac, out, t, o) {
    if (o.go) {
      bell(ac, out, t, mtof(74), { g: 0.28, d: 1.2 })
      bell(ac, out, t, mtof(81), { g: 0.2, d: 1.2 })
      tone(ac, out, t, { f: 150, f2: 55, glide: 0.2, d: 0.6, g: 0.8 })
    } else {
      tone(ac, out, t, { f: 880, type: 'triangle', d: 0.16, g: 0.3 })
      tone(ac, out, t, { f: 1760, d: 0.08, g: 0.07 })
      noise(ac, out, t, { type: 'bandpass', f: 3000, q: 2, a: 0.001, d: 0.015, g: 0.18 })
    }
  } },

  trialStart: { g: 0.775, wet: 0.5, cd: 0.5, dur: 4.5, pri: 2, fn(ac, out, t) {
    hornCall(ac, out, t + 0.02, [[50, 0, 0.95], [53, 1.15, 1.7]], 0.12)
    tone(ac, out, t + 0.02, { f: 90, f2: 40, glide: 0.3, d: 0.8, g: 0.5 })
  } },

  trialFinish: { g: 0.642, wet: 0.55, cd: 0.5, dur: 7, pri: 2, fn(ac, out, t, o) {
    const m = o.medal || 'bronze'
    const rank = m === 'gold' ? 3 : m === 'silver' ? 2 : 1
    const seq = [[50, 0, 0.45], [53, 0.55, 0.45], [57, 1.1, 0.5], [62, 1.7, 1.9]].slice(4 - Math.max(2, rank + 1))
    const off = seq[0][1]
    for (const [n, at, d] of seq) hornCall(ac, out, t + at - off, [[n, 0, d]], 0.11 + 0.01 * rank)
    tone(ac, out, t, { f: 85, f2: 38, glide: 0.3, d: 0.9, g: 0.55 })
    for (let j = 0; j < rank * 2; j++) bell(ac, out, t + 1.2 + j * 0.09, mtof(74 + penta(j + 2)), { g: 0.13, d: 1.8 })
    if (rank === 3) {
      noise(ac, out, t + 1.7, { kind: 'brown', a: 0.01, d: 2.2, g: 0.9, f: 500, f2: 80, sweep: 2 })
      crackles(ac, out, t + 1.7, 10, 0.5, 0.15)
    }
  } },

  apple: { g: 0.829, wet: 0.45, cd: 0.1, dur: 2.2, pri: 2, fn(ac, out, t) {
    const b = 86 + rr(-0.15, 0.15), s = [0, 2, 4, 7]
    for (let i = 0; i < 4; i++) bell(ac, out, t + i * 0.06, mtof(b + 0 + s[i]), { g: 0.16, d: 1.1, bright: 1.3 })
    bell(ac, out, t, mtof(74), { g: 0.15, d: 1.4 })
    noise(ac, out, t, { type: 'highpass', f: 7000, a: 0.01, d: 0.5, g: 0.06 })
  } },

  rune: { g: 0.433, wet: 0.6, cd: 0.5, dur: 6, pri: 2, fn(ac, out, t) {
    const f = 73.42
    for (const [m, g] of [[1, 0.4], [1.5, 0.22], [2, 0.18], [3, 0.08]]) tone(ac, out, t, { f: f * m, a: 1.3, d: 3.6, g })
    tone(ac, out, t, { type: 'sawtooth', f: f * 1.5, a: 1.2, d: 3.2, g: 0.08, lp: 420 })
    for (const [fa, fb, q] of [[1800, 3400, 6], [2900, 2000, 7]]) {
      noise(ac, out, t + 0.2, { type: 'bandpass', f: fa, f2: fb, sweep: 3.5, q, a: 1.5, d: 2.6, g: 0.34 })
    }
    bell(ac, out, t + 1.2, mtof(86), { g: 0.08, d: 2.2 })
  } },

  beacon: { g: 0.545, wet: 0.4, cd: 0.5, dur: 5, pri: 2, fn(ac, out, t) {
    noise(ac, out, t, { kind: 'pink', a: 0.6, d: 1.8, g: 1.0, f: 250, f2: 3000, sweep: 0.9, q: 0.8 })
    noise(ac, out, t + 0.9, { kind: 'pink', a: 0.01, d: 1.4, g: 0.45, f: 3000, f2: 500, sweep: 1.4 })
    tone(ac, out, t, { f: 72, f2: 34, glide: 0.5, d: 1.4, g: 0.8 })
    crackles(ac, out, t, 22, 2.2, 0.2, 1800)
    hornCall(ac, out, t + 0.3, [[50, 0, 1.9]], 0.12)
  } },

  stormEmpty: { g: 0.638, wet: 0.3, cd: 0.5, dur: 2.5, pri: 2, fn(ac, out, t) {
    tone(ac, out, t, { type: 'sawtooth', f: 210, f2: 34, glide: 1.4, d: 1.6, g: 0.32, lp: 1500 })
    tone(ac, out, t, { f: 110, f2: 28, glide: 1.2, d: 1.5, g: 0.5 })
    noise(ac, out, t, { d: 1.1, g: 0.5, f: 700, f2: 70, sweep: 1.1 })
    crackles(ac, out, t, 8, 0.7, 0.2)
  } },

  stormRestored: { g: 1.016, wet: 0.4, cd: 0.5, dur: 2.5, pri: 2, fn(ac, out, t) {
    tone(ac, out, t, { type: 'sawtooth', f: 85, f2: 540, glide: 0.7, a: 0.1, d: 0.7, g: 0.2, lp: 2400 })
    tone(ac, out, t, { f: 90, f2: 270, glide: 0.6, d: 0.7, g: 0.4 })
    whoosh(ac, out, t, { f: 300, f2: 4000, d: 0.7, g: 0.45, q: 1, swell: 0.7 })
    bell(ac, out, t + 0.55, mtof(86), { g: 0.2, d: 1.5 })
    bell(ac, out, t + 0.62, mtof(93), { g: 0.14, d: 1.5 })
    crackles(ac, out, t + 0.1, 10, 0.5, 0.2)
  } },

  stormFull: { g: 0.803, wet: 0.4, cd: 1, dur: 1.5, pri: 0, fn(ac, out, t) {
    bell(ac, out, t, mtof(81), { g: 0.14, d: 1.2 })
    bell(ac, out, t + 0.08, mtof(88), { g: 0.1, d: 1.2 })
  } },

  flyStart: { g: 1.982, wet: 0.2, cd: 0.3, dur: 1, pri: 1, fn(ac, out, t) {
    tone(ac, out, t, { type: 'sawtooth', f: 90, f2: 320, glide: 0.3, d: 0.45, g: 0.13, lp: 1500 })
    whoosh(ac, out, t, { f: 300, f2: 2200, d: 0.45, g: 0.38, q: 1, swell: 0.5 })
    crackles(ac, out, t, 8, 0.3, 0.2)
  } },

  nearMiss: { g: 2.923, wet: 0.1, cd: 0.4, dur: 0.6, pri: 0, fn(ac, out, t, o) {
    const s = clamp01((o.speed || 40) / 100)
    whoosh(ac, out, t, { f: 1700, f2: 800, d: 0.3, g: 0.12 + 0.2 * s, q: 1.4, swell: 0.3 })
  } },

  saga: { g: 1.007, wet: 0.45, cd: 0.15, dur: 1, pri: 0, fn(ac, out, t, o) {
    bell(ac, out, t, mtof(86 + penta((o.combo || 0) % 5)), { g: 0.1, d: 0.7 })
  } },

  respawn: { g: 1.173, wet: 0.4, cd: 0.5, dur: 1.2, pri: 1, fn(ac, out, t) {
    whoosh(ac, out, t, { f: 3000, f2: 300, d: 0.8, g: 0.35, q: 1, swell: 0.2 })
    bell(ac, out, t + 0.1, mtof(74), { g: 0.12, d: 1.2 })
  } },

  uiClick: { g: 0.545, wet: 0.12, cd: 0.03, dur: 0.2, pri: 2, bus: 'sfx', fn(ac, out, t) {
    const pv = rr(0.97, 1.04)
    tone(ac, out, t, { f: 1500 * pv, f2: 900 * pv, glide: 0.03, d: 0.07, g: 0.3 })
    noise(ac, out, t, { type: 'bandpass', f: 4000, q: 1, a: 0.0008, d: 0.012, g: 0.14 })
  } },

  uiHover: { g: 0.515, wet: 0.1, cd: 0.05, dur: 0.15, pri: 0, fn(ac, out, t) {
    tone(ac, out, t, { f: 2300 * rr(0.98, 1.03), d: 0.05, g: 0.1 })
  } },
}


export { thunder, hornCall }
