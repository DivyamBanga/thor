// Generative adaptive Nordic ambient (D minor). Layers: drone pad, formant choir pads on Dm-Bb-F-C,
// frame drum / taiko heartbeat, occasional lur horn calls in open fifths, bowed tagelharpa drone.
// Driven by tick(now) which schedules events a short lookahead into the future (works offline too).
import { rr, mtof, clamp01, lerp, tone, noise, noiseBuf } from './dsp.js'
import { hornCall } from './sfx.js'

const CHORDS = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]] // Dm Bb F C
const VOWELS = [[700, 1100], [450, 800], [320, 870], [600, 1040], [400, 1500]]
const HORN_CALLS = [
  [[50, 0, 2.4]],
  [[50, 0, 1.2], [53, 1.5, 2.6]],
  [[45, 0, 1.6], [50, 2.0, 1.4], [48, 3.8, 2.8]],
  [[53, 0, 1.4], [52, 1.7, 2.8]],
]
const sm = (p, v, now, tc) => p.setTargetAtTime(v, now, tc)

export function createMusic(ac, out, send, t0 = 0) {
  const tone_ = ac.createBiquadFilter(); tone_.type = 'lowpass'; tone_.frequency.value = 9000; tone_.Q.value = 0.5
  const bus = ac.createGain(); bus.gain.value = 1
  bus.connect(tone_); tone_.connect(out)
  const sendG = ac.createGain(); sendG.gain.value = 1.0
  tone_.connect(sendG); sendG.connect(send)
  const padBus = ac.createGain(); padBus.gain.value = 1; padBus.connect(bus)
  const drumBus = ac.createGain(); drumBus.gain.value = 0.75; drumBus.connect(bus)

  let I = 0.15, N = 0 // intensity, night
  let Ieff = 0.15

  // ---- drone: D2 + A2 saws, slow filter LFO ----
  const droneG = ac.createGain(); droneG.gain.value = 0.0001; droneG.connect(bus)
  const droneLp = ac.createBiquadFilter(); droneLp.type = 'lowpass'; droneLp.frequency.value = 260; droneLp.Q.value = 1.2
  droneLp.connect(droneG)
  const dLfo = ac.createOscillator(), dLfoG = ac.createGain()
  dLfo.frequency.value = 0.045; dLfoG.gain.value = 90
  dLfo.connect(dLfoG); dLfoG.connect(droneLp.frequency); dLfo.start(t0)
  for (const [f, det, lv] of [[73.42, -5, 0.5], [73.42, 5, 0.5], [110, -4, 0.28], [110, 5, 0.28], [36.71, 0, 0.5]]) {
    const o = ac.createOscillator(); o.type = f < 40 ? 'sine' : 'sawtooth'
    o.frequency.value = f; o.detune.value = det
    const g = ac.createGain(); g.gain.value = lv
    o.connect(g); g.connect(droneLp); o.start(t0)
  }

  // ---- tagelharpa: bowed drone with resonant body, slow swells, wandering glides ----
  const bowG = ac.createGain(); bowG.gain.value = 0.0001; bowG.connect(bus)
  const bowLp = ac.createBiquadFilter(); bowLp.type = 'lowpass'; bowLp.frequency.value = 1500; bowLp.Q.value = 1.5
  const bowBp = ac.createBiquadFilter(); bowBp.type = 'bandpass'; bowBp.frequency.value = 1050; bowBp.Q.value = 3.5
  const bowMix = ac.createGain(); bowMix.gain.value = 0.7
  bowLp.connect(bowMix); const bpG = ac.createGain(); bpG.gain.value = 1.2; bowBp.connect(bpG); bpG.connect(bowMix); bowMix.connect(bowG)
  const bowOsc = []
  const bowVib = ac.createOscillator(), bowVibG = ac.createGain()
  bowVib.frequency.value = 5.3; bowVibG.gain.value = 7; bowVib.connect(bowVibG); bowVib.start(t0)
  for (const det of [-4, 4]) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(50); o.detune.value = det
    bowVibG.connect(o.detune)
    const g = ac.createGain(); g.gain.value = 0.5
    o.connect(g); g.connect(bowLp); g.connect(bowBp); o.start(t0)
    bowOsc.push(o)
  }
  const bowNs = ac.createBufferSource(); bowNs.buffer = noiseBuf(ac, 'pink'); bowNs.loop = true
  const bowNf = ac.createBiquadFilter(); bowNf.type = 'bandpass'; bowNf.frequency.value = 2400; bowNf.Q.value = 1.4
  const bowNg = ac.createGain(); bowNg.gain.value = 0.16
  bowNs.connect(bowNf); bowNf.connect(bowNg); bowNg.connect(bowLp); bowNs.start(t0, Math.random() * 6)
  const BOW_NOTES = [50, 45, 48, 53, 52, 57]
  let nextBowGlide = t0 + rr(8, 14)

  // ---- scheduling state ----
  let chordIdx = (Math.random() * 4) | 0
  let nextChord = t0 + 0.2
  let step = 0, stepTime = t0 + 0.6
  let nextHorn = t0 + rr(14, 26)
  let started = false

  function playChord(t, notes, dur) {
    const end = t + dur
    const vA = VOWELS[(Math.random() * VOWELS.length) | 0]
    const vB = VOWELS[(Math.random() * VOWELS.length) | 0]
    const vib = ac.createOscillator(), vibG = ac.createGain()
    vib.frequency.value = rr(4.4, 5.4); vibG.gain.value = 6
    vib.connect(vibG); vib.start(t); vib.stop(end + 9)
    const chord = notes.slice()
    if (Math.random() < 0.3) chord[1 + ((Math.random() * 2) | 0)] += 2 // colour tone (add9 / sus2)
    for (const n of chord) {
      const ng = ac.createGain()
      ng.gain.setValueAtTime(0.0001, t)
      ng.gain.setTargetAtTime(0.1 * (n < 52 ? 1.1 : 1), t, 1.15)
      ng.gain.setTargetAtTime(0.0001, end, 1.5)
      ng.connect(padBus)
      const sum = ac.createGain(); sum.gain.value = 0.5
      const b1 = ac.createBiquadFilter(), b2 = ac.createBiquadFilter()
      b1.type = b2.type = 'bandpass'; b1.Q.value = 5; b2.Q.value = 6
      b1.frequency.setValueAtTime(vA[0], t); b1.frequency.setTargetAtTime(vB[0], t + dur * 0.4, 2.2)
      b2.frequency.setValueAtTime(vA[1], t); b2.frequency.setTargetAtTime(vB[1], t + dur * 0.4, 2.2)
      const g2 = ac.createGain(); g2.gain.value = 0.7
      sum.connect(b1); sum.connect(b2); b1.connect(ng); b2.connect(g2); g2.connect(ng)
      const dry = ac.createGain(); dry.gain.value = 0.18; sum.connect(dry); dry.connect(ng) // keep some body
      const f = mtof(n)
      for (const det of [-8, 8]) {
        const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det
        vibG.connect(o.detune)
        o.connect(sum); o.start(t); o.stop(end + 9)
      }
    }
  }

  function drum(t, kind, vel) {
    if (kind === 'taiko') {
      const o = tone(ac, drumBus, t, { f: 84, f2: 40, glide: 0.28, d: 1.3, g: 0.8 * vel, a: 0.002 })
      tone(ac, drumBus, t, { f: 58, f2: 38, glide: 0.2, d: 0.9, g: 0.4 * vel, a: 0.002 })
      noise(ac, drumBus, t, { type: 'bandpass', f: 700, q: 0.9, a: 0.001, d: 0.07, g: 0.35 * vel })
    } else {
      tone(ac, drumBus, t, { f: rr(170, 190), f2: 80, glide: 0.1, d: 0.35, g: 0.5 * vel, a: 0.002 })
      noise(ac, drumBus, t, { type: 'bandpass', f: 1800, q: 0.9, a: 0.001, d: 0.06, g: 0.2 * vel })
    }
  }
  // step thresholds (16 sixteenths per bar): [intensity needed, kind, velocity]
  const PAT = [[0.1, 'taiko', 1], 0, 0, [0.2, 'frame', 0.45], 0, 0, [0.45, 'frame', 0.5], 0,
    [0.3, 'taiko', 0.8], 0, [0.5, 'frame', 0.55], [0.9, 'frame', 0.4], [0.62, 'taiko', 0.85], 0, [0.72, 'frame', 0.6], [0.82, 'frame', 0.5]]

  return {
    bus, get intensity() { return Ieff },
    // intensity 0..1, night 0..1
    setMood(intensity, night, now) {
      I = intensity; N = night
      Ieff = I * (1 - 0.4 * N)
      sm(tone_.frequency, lerp(9000, 3000, N), now, 1.5)
      sm(droneG.gain, lerp(0.17, 0.12, N) * (0.8 + 0.35 * Ieff), now, 1.5)
      sm(droneLp.frequency, 230 + 280 * Ieff - 60 * N, now, 2)
      sm(padBus.gain, lerp(1, 0.75, N) * (0.75 + 0.45 * Ieff), now, 2)
      sm(drumBus.gain, lerp(0.75, 0.45, N), now, 2)
    },
    tick(now) {
      if (!started) { started = true }
      // chord changes every 8-12 s
      while (nextChord < now + 1.2) {
        const dur = rr(8, 12)
        playChord(nextChord, CHORDS[chordIdx % 4], dur)
        chordIdx++; nextChord += dur
      }
      // drums
      const bpm = (50 + 38 * Ieff) * (1 - 0.1 * N)
      const sd = 60 / bpm / 4
      while (stepTime < now + 0.35) {
        const p = PAT[step % 16]
        if (p && Ieff > 0.08) {
          const pr = clamp01((Ieff - p[0]) * 5 + 0.25)
          if (Math.random() < pr * 0.88) drum(stepTime + rr(-0.006, 0.006), p[1], p[2] * rr(0.8, 1.1) * (0.5 + 0.5 * clamp01(Ieff * 1.6)))
        }
        step++; stepTime += sd
        if (step % 16 === 0 && Math.random() < 0.18) step += 4 * ((Math.random() * 3) | 0) // shift the pattern now and then
      }
      // lur horn calls
      if (now > nextHorn) {
        const call = HORN_CALLS[(Math.random() * HORN_CALLS.length) | 0]
        hornCall(ac, bus, now + 0.15, call, lerp(0.075, 0.05, N), lerp(1, 0.7, N))
        nextHorn = now + rr(28, 70) * (1.3 - 0.6 * Ieff) * (1 + 0.5 * N)
      }
      // tagelharpa: swells in and out, wanders between notes
      const amp = Math.pow((0.5 + 0.5 * Math.sin(now * 0.37 + 1)) * (0.5 + 0.5 * Math.sin(now * 0.58)), 1.2)
      sm(bowG.gain, (0.012 + 0.11 * amp) * (0.75 + 0.5 * Ieff) * lerp(1, 0.75, N), now, 0.6)
      sm(bowLp.frequency, 900 + 1500 * amp + 600 * Ieff, now, 0.6)
      if (now > nextBowGlide) {
        const nt = BOW_NOTES[(Math.random() * BOW_NOTES.length) | 0]
        for (const o of bowOsc) sm(o.frequency, mtof(nt), now, 0.3)
        nextBowGlide = now + rr(9, 22)
      }
    },
  }
}
