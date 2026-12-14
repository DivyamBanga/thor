// Small Web Audio synthesis toolkit shared by the sfx, layers and music modules.
// Every helper takes (ac, out, t, opts): works with AudioContext and OfflineAudioContext alike.
export const rr = (a, b) => a + Math.random() * (b - a)
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const lerp = (a, b, t) => a + (b - a) * t
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)
export const PENTA = [0, 2, 4, 7, 9] // major pentatonic semitones (D E F# A B from D)
export const penta = (i) => PENTA[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)

// ---- reusable noise buffers (one set per context; loop seamlessly) ----
const cache = new WeakMap()
export function noiseBuf(ac, kind = 'white') {
  let m = cache.get(ac)
  if (!m) { m = {}; cache.set(ac, m) }
  if (m[kind]) return m[kind]
  const len = Math.floor(ac.sampleRate * 8)
  const N = 4096
  const x = new Float32Array(len + N)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0
  for (let i = 0; i < x.length; i++) {
    const w = Math.random() * 2 - 1
    if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926
    } else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; x[i] = last }
    else x[i] = w
  }
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const d = buf.getChannelData(0)
  let e = 0
  for (let i = 0; i < len; i++) {
    d[i] = i < N ? x[i] * (i / N) + x[len + i] * (1 - i / N) : x[i]
    e += d[i] * d[i]
  }
  const k = 0.3 / Math.sqrt(e / len) // normalise to RMS 0.3
  for (let i = 0; i < len; i++) { const v = d[i] * k; d[i] = v > 1 ? 1 : v < -1 ? -1 : v }
  m[kind] = buf
  return buf
}

// stereo exponentially decaying, progressively darker impulse response
export function makeImpulse(ac, dur = 2.8, seconds60 = 2.8) {
  const sr = ac.sampleRate, len = Math.floor(sr * dur)
  const buf = ac.createBuffer(2, len, sr)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let lp = 0
    for (let i = 0; i < len; i++) {
      const t = i / sr
      const a = lerp(0.6, 0.05, Math.min(1, t / dur))
      lp += a * ((Math.random() * 2 - 1) - lp)
      const fade = Math.min(1, t / 0.02)
      d[i] = lp * Math.exp(-t * 6.908 / seconds60) * fade * 1.9
    }
  }
  return buf
}

function env(p, t, a, peak, d) {
  p.setValueAtTime(0.0001, t)
  p.linearRampToValueAtTime(peak, t + Math.max(0.0005, a))
  p.exponentialRampToValueAtTime(0.0001, t + a + d)
}

// oscillator one-shot. f2 = glide target (exponential over `glide`). lp = optional lowpass.
export function tone(ac, out, t, { type = 'sine', f = 440, f2, glide = 0.1, a = 0.004, d = 0.3, g = 0.3, det = 0, lp, q = 0.7 }) {
  const o = ac.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, t)
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + glide)
  if (det) o.detune.value = det
  const gn = ac.createGain()
  env(gn.gain, t, a, g, d)
  if (lp) {
    const bq = ac.createBiquadFilter()
    bq.type = 'lowpass'; bq.frequency.value = lp; bq.Q.value = q
    o.connect(bq); bq.connect(gn)
  } else o.connect(gn)
  gn.connect(out)
  o.start(t); o.stop(t + a + d + 0.03)
  return gn
}

// filtered noise one-shot. f2 = filter sweep target over `sweep` seconds.
export function noise(ac, out, t, { kind = 'white', a = 0.004, d = 0.3, g = 0.3, type = 'lowpass', f = 1000, f2, sweep, q = 0.7 }) {
  const s = ac.createBufferSource()
  s.buffer = noiseBuf(ac, kind)
  s.loop = true
  const gn = ac.createGain()
  env(gn.gain, t, a, g, d)
  if (type === 'none') s.connect(gn)
  else {
    const bq = ac.createBiquadFilter()
    bq.type = type; bq.Q.value = q
    bq.frequency.setValueAtTime(f, t)
    if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t + (sweep || a + d))
    s.connect(bq); bq.connect(gn)
  }
  gn.connect(out)
  s.start(t, Math.random() * 6); s.stop(t + a + d + 0.03)
  return gn
}

// swooshing band of noise with a swelling envelope
export function whoosh(ac, out, t, { f = 500, f2 = 2500, d = 0.4, g = 0.4, q = 1, kind = 'white', swell = 0.38 }) {
  return noise(ac, out, t, { kind, a: d * swell, d: d * (1 - swell), g, type: 'bandpass', f, f2, sweep: d, q })
}

// struck bell: triangle + sine x2 + sine x3.01 partials
export function bell(ac, out, t, f, { g = 0.2, d = 1.3, bright = 1 } = {}) {
  tone(ac, out, t, { type: 'triangle', f, d, g })
  tone(ac, out, t, { type: 'sine', f: f * 2, d: d * 0.7, g: g * 0.4 * bright })
  tone(ac, out, t, { type: 'sine', f: f * 3.01, d: d * 0.4, g: g * 0.18 * bright })
}

// brass-like lur horn note
export function horn(ac, out, t, { f = 146.8, dur = 1.5, g = 0.15, att = 0.22, rel = 0.7, bright = 1 }) {
  const end = t + dur + rel
  const gn = ac.createGain()
  gn.gain.setValueAtTime(0.0001, t)
  gn.gain.linearRampToValueAtTime(g, t + att)
  gn.gain.setValueAtTime(g, t + dur)
  gn.gain.exponentialRampToValueAtTime(0.0001, end)
  const lp = ac.createBiquadFilter()
  lp.type = 'lowpass'; lp.Q.value = 2
  lp.frequency.setValueAtTime(f * 1.7, t)
  lp.frequency.linearRampToValueAtTime(f * 5 * bright, t + att + dur * 0.25)
  lp.frequency.linearRampToValueAtTime(f * 2.4, end)
  lp.connect(gn); gn.connect(out)
  const vib = ac.createOscillator(), vg = ac.createGain()
  vib.frequency.value = rr(4.8, 5.6)
  vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(8, t + 0.8)
  vib.connect(vg)
  const parts = [['sawtooth', 1, -7, 1], ['sawtooth', 1, 7, 1], ['sine', 0.5, 0, 0.9], ['square', 1, 0, 0.18]]
  for (const [type, m, det, lv] of parts) {
    const o = ac.createOscillator(), l = ac.createGain()
    o.type = type; o.frequency.value = f * m; o.detune.value = det
    l.gain.value = lv * 0.38
    vg.connect(o.detune)
    o.connect(l); l.connect(lp)
    o.start(t); o.stop(end + 0.05)
  }
  vib.start(t); vib.stop(end + 0.05)
}
