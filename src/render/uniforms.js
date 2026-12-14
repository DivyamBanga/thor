// Shared uniforms: every Asgard material reads the same objects, so a time-of-day change
// or a lightning flash updates the whole world with no per-material work.
import * as THREE from 'three'

const v3 = (x, y, z) => new THREE.Vector3(x, y, z)
const c = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k) // hex is sRGB, converted to linear by THREE.Color

export const U = {
  uTime: { value: 0 },
  // raymarch step counts for the cloud relief shaders: uniforms, so D3D keeps real loops instead
  // of unrolling every heightfield call (which made those shaders take seconds to compile)
  uMarchN: { value: 9 },
  uRefineN: { value: 4 },
  uShadowN: { value: 4 },
  uNormN: { value: 3 },
  uBoltN: { value: 5 },
  uSunDir: { value: v3(-0.8587, 0.1717, 0.483).normalize() },
  uSunColor: { value: c('#ffc27a', 3.2) },
  uZenith: { value: c('#1d2c66', 0.9) },
  uHorizon: { value: c('#ffb15c', 1.15) },
  uHorizonFar: { value: c('#9a7fb0', 0.9) },
  uGround: { value: c('#5a4a7a', 0.7) },
  uSkyAmbient: { value: c('#7f8fc0', 0.55) },
  uFogDensity: { value: 0.00021 },
  uFogHeight: { value: 520 },
  uFogTint: { value: c('#ffffff', 1) },
  uWind: { value: new THREE.Vector2(0.6, 0.2) },
  uFlash: { value: 0 }, // lightning flash 0..1+
  uFlashPos: { value: v3(0, 400, 0) },
  uGlowScale: { value: 1 },
  uNight: { value: 0 },
  uAurora: { value: 0.55 },
  uDetail: { value: 1 }, // procedural detail strength, lowered on weak GPUs
  uStormPower: { value: 0 }, // Thor's charge 0..1 (rises with speed), used by runes and hammer glow
}

// Time-of-day presets. Values are artistic and tuned for AgX tone mapping.
export const PRESETS = {
  dusk: {
    name: 'Golden Dusk',
    sunDir: v3(-0.8587, 0.1717, 0.483),
    sunColor: ['#ffbf74', 3.9],
    zenith: ['#1c2a63', 0.95],
    horizon: ['#ffb05a', 1.25],
    horizonFar: ['#b08aa8', 0.95],
    ground: ['#625377', 0.8],
    skyAmbient: ['#8492c4', 0.5],
    hemiSky: ['#8fa0d8', 0.75],
    hemiGround: ['#6b4a3a', 0.45],
    fogDensity: 0.0002,
    aurora: 0.45,
    night: 0,
    exposure: 1.0,
  },
  night: {
    name: 'Aurora Night',
    sunDir: v3(0.35, 0.42, -0.84), // moon
    sunColor: ['#9fb8ff', 0.9],
    zenith: ['#060a1c', 1.0],
    horizon: ['#1d3b5c', 0.8],
    horizonFar: ['#14203f', 0.8],
    ground: ['#101a35', 0.8],
    skyAmbient: ['#3a5590', 0.45],
    hemiSky: ['#4c66b0', 0.7],
    hemiGround: ['#1a1a2a', 0.3],
    fogDensity: 0.00016,
    aurora: 1.0,
    night: 1,
    exposure: 1.25,
  },
  dawn: {
    name: 'Silver Dawn',
    sunDir: v3(0.82, 0.24, 0.52),
    sunColor: ['#ffe0b8', 3.6],
    zenith: ['#3d5fa8', 1.0],
    horizon: ['#ffd2a0', 1.2],
    horizonFar: ['#9fb4d8', 1.0],
    ground: ['#8090b8', 0.85],
    skyAmbient: ['#a8b8e0', 0.7],
    hemiSky: ['#b0c4f0', 1.0],
    hemiGround: ['#6a5a4a', 0.55],
    fogDensity: 0.00024,
    aurora: 0.0,
    night: 0,
    exposure: 0.95,
  },
}

export function applyPreset(name, lights) {
  const p = PRESETS[name] || PRESETS.dusk
  U.uSunDir.value.copy(p.sunDir).normalize()
  U.uSunColor.value.copy(c(...p.sunColor))
  U.uZenith.value.copy(c(...p.zenith))
  U.uHorizon.value.copy(c(...p.horizon))
  U.uHorizonFar.value.copy(c(...p.horizonFar))
  U.uGround.value.copy(c(...p.ground))
  U.uSkyAmbient.value.copy(c(...p.skyAmbient))
  U.uFogDensity.value = p.fogDensity
  U.uAurora.value = p.aurora
  U.uNight.value = p.night
  if (lights) lights.applyPreset(p)
  return p
}
