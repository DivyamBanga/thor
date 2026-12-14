// Continuous layers: wind (3 noise bands), electric flight roar, tether hum. All run as long as
// the context lives; update() only moves AudioParams (cheap, no allocation).
import { noiseBuf, clamp01 } from './dsp.js'

function loopNoise(ac, kind) {
  const s = ac.createBufferSource()
  s.buffer = noiseBuf(ac, kind)
  s.loop = true
  s.start(0, Math.random() * 6)
  return s
}
function chain(ac, src, type, f, q, out, pan = 0) {
  const bq = ac.createBiquadFilter()
  bq.type = type; bq.frequency.value = f; bq.Q.value = q
  const g = ac.createGain(); g.gain.value = 0
  src.connect(bq); bq.connect(g)
  if (pan) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out) } else g.connect(out)
  return { bq, g }
}
const sm = (p, v, now, tc) => p.setTargetAtTime(v, now, tc)

// st: { speed, alt (m above surface), gliding, tether (bool) }
export function createLayers(ac, ambOut, sfxOut) {
  const rumble = chain(ac, loopNoise(ac, 'brown'), 'lowpass', 120, 0.7, ambOut)
  const midL = chain(ac, loopNoise(ac, 'pink'), 'bandpass', 500, 0.6, ambOut, -0.55)
  const midR = chain(ac, loopNoise(ac, 'pink'), 'bandpass', 560, 0.6, ambOut, 0.55)
  const whistA = chain(ac, loopNoise(ac, 'white'), 'bandpass', 1800, 9, ambOut, -0.25)
  const whistB = chain(ac, loopNoise(ac, 'white'), 'bandpass', 2400, 7, ambOut, 0.3)

  // glide: air over the cape, a band of pink noise with a flutter that quickens with speed
  const fly = ac.createGain(); fly.gain.value = 0 // connected to sfxOut only while active (idle layers cost nothing)
  let flyOn = false, flyOffAt = 0, humOn = false, humOffAt = 0
  const flutter = ac.createGain(); flutter.gain.value = 0.7
  flutter.connect(fly)
  const flutLfo = ac.createOscillator(), flutDepth = ac.createGain()
  flutLfo.frequency.value = 8; flutDepth.gain.value = 0.25
  flutLfo.connect(flutDepth); flutDepth.connect(flutter.gain); flutLfo.start()
  const flyNoise = chain(ac, loopNoise(ac, 'pink'), 'bandpass', 800, 1.1, flutter)
  flyNoise.g.gain.value = 0.9
  const flyLow = chain(ac, loopNoise(ac, 'brown'), 'lowpass', 220, 0.7, flutter)
  flyLow.g.gain.value = 0.8

  // tether hum: buzzing saw pair with 50-ish Hz amplitude modulation and a singing partial
  const hum = ac.createGain(); hum.gain.value = 0
  const humLp = ac.createBiquadFilter(); humLp.type = 'lowpass'; humLp.frequency.value = 600; humLp.Q.value = 3
  humLp.connect(hum)
  const am = ac.createGain(); am.gain.value = 0.55; am.connect(humLp)
  const amLfo = ac.createOscillator(), amDepth = ac.createGain()
  amLfo.frequency.value = 53; amDepth.gain.value = 0.4; amLfo.connect(amDepth); amDepth.connect(am.gain); amLfo.start()
  const humOsc = [['sawtooth', 1, -6, 0.3], ['sawtooth', 1.003, 6, 0.3], ['sine', 6, 0, 0.05]].map(([type, m, det, lv]) => {
    const o = ac.createOscillator(); o.type = type; o.frequency.value = 90 * m; o.detune.value = det
    const g = ac.createGain(); g.gain.value = lv
    o.connect(g); g.connect(am); o.start()
    return { o, m }
  })
  const humNoise = chain(ac, loopNoise(ac, 'white'), 'bandpass', 3200, 2, hum)
  humNoise.g.gain.value = 0.25

  return {
    // time: seconds for gusting; dt unused apart from smoothing choices
    update(st, now, time) {
      const sn = clamp01(st.speed / 120)
      const af = clamp01(st.alt / 300)
      const g1 = 0.5 + 0.5 * Math.sin(time * 0.31 + 1.3) * Math.sin(time * 0.173)
      const g2 = 0.5 + 0.5 * Math.sin(time * 0.47 + 0.4)
      const g3 = 0.5 + 0.5 * Math.sin(time * 0.23 + 2.2) * Math.sin(time * 0.61)
      const sn15 = Math.pow(sn, 1.5), sn13 = Math.pow(sn, 1.3)
      sm(rumble.g.gain, (0.02 + 0.04 * af + 0.5 * sn15) * (0.8 + 0.25 * g1), now, 0.25)
      sm(rumble.bq.frequency, 90 + 260 * sn, now, 0.3)
      const mid = (0.012 + 0.03 * g2 + 0.025 * af * g1 + 0.26 * sn13) * (1 + 0.25 * g2)
      sm(midL.g.gain, mid, now, 0.25); sm(midR.g.gain, mid * (0.9 + 0.2 * g1), now, 0.25)
      const mf = 380 + 1500 * sn + 200 * g2
      sm(midL.bq.frequency, mf, now, 0.3); sm(midR.bq.frequency, mf * 1.12, now, 0.3)
      const ws = clamp01((sn - 0.2) / 0.8)
      const wh = 0.004 * af * g3 + 0.14 * ws * ws * (0.7 + 0.3 * g3) * (0.85 + 0.35 * af)
      sm(whistA.g.gain, wh, now, 0.2); sm(whistB.g.gain, wh * 0.6, now, 0.2)
      const wf = 1500 + 2300 * sn + 350 * g3
      sm(whistA.bq.frequency, wf, now, 0.25); sm(whistB.bq.frequency, wf * 1.31, now, 0.25)

      // glide wind: the sustained loop stays under the cast/release cues
      const fl = st.gliding ? 1 : 0
      if (fl) { if (!flyOn) { fly.connect(sfxOut); flyOn = true } flyOffAt = now + 2.4 }
      else if (flyOn && now > flyOffAt) { fly.disconnect(); flyOn = false }
      sm(fly.gain, fl * (0.1 + 0.14 * sn), now, fl ? 0.25 : 0.4)
      sm(flyNoise.bq.frequency, 600 + st.speed * 18, now, 0.2)
      sm(flutLfo.frequency, 6 + st.speed * 0.22, now, 0.3)
      sm(flutDepth.gain, 0.15 + 0.35 * sn, now, 0.3)

      // tether hum
      const th = st.tether ? 1 : 0
      if (th) { if (!humOn) { hum.connect(sfxOut); humOn = true } humOffAt = now + 1 }
      else if (humOn && now > humOffAt) { hum.disconnect(); humOn = false }
      sm(hum.gain, th * (0.1 + 0.12 * sn), now, th ? 0.1 : 0.12)
      const hf = 82 + st.speed * 1.5
      for (const h of humOsc) sm(h.o.frequency, hf * h.m, now, 0.1)
      sm(humLp.frequency, 450 + st.speed * 9, now, 0.15)
      sm(amLfo.frequency, 46 + st.speed * 0.3, now, 0.2)
    },
  }
}
