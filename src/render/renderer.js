// WebGL renderer, quality tiers and a dynamic-resolution governor that keeps frame time on target.
import * as THREE from 'three'
import { store } from '../core/storage.js'

export function detectTier(renderer) {
  const forced = new URLSearchParams(location.search).get('quality') || store.get('quality', 'auto')
  if (forced && forced !== 'auto') return forced
  const gl = renderer.getContext()
  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const name = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || ''
  const coarse = matchMedia('(pointer:coarse)').matches
  const mem = navigator.deviceMemory || 8
  if (/swiftshader|software|llvmpipe/i.test(name)) return 'low'
  if (coarse || mem <= 4 || /mali|adreno|powervr/i.test(name)) return 'low'
  // Apple silicon Macs (Safari reports just "Apple GPU"; phones were caught by the coarse pointer above)
  if (/apple|intel|uhd|iris|arc\(tm\) [0-9]{3}v|radeon\(tm\) graphics|vega [0-9] /i.test(name)) return 'medium'
  return 'high'
}

export const TIERS = {
  high: { maxPixels: 3.0e6, minScale: 0.6, shadowSize: 2048, shadowEvery: 1, smaa: true, bloomLevels: 6, detail: 1, particles: 1, foliage: 1, ao: { radius: 4, falloff: 1.0, intensity: 8, samples: 12, denoiseSamples: 6, denoiseRadius: 10, halfRes: false }, cloud: { march: 9, refine: 4, shadow: 4, norm: 3, bolt: 5 } },
  medium: { maxPixels: 2.1e6, minScale: 0.55, shadowSize: 2048, shadowEvery: 2, smaa: true, bloomLevels: 5, detail: 0.85, particles: 0.7, foliage: 0.7, ao: { radius: 4, falloff: 1.0, intensity: 8, samples: 10, denoiseSamples: 6, denoiseRadius: 8, halfRes: true }, cloud: { march: 8, refine: 3, shadow: 4, norm: 3, bolt: 4 } },
  low: { maxPixels: 1.0e6, minScale: 0.5, shadowSize: 1024, shadowEvery: 3, smaa: false, bloomLevels: 4, detail: 0.5, particles: 0.4, foliage: 0.45, ao: { radius: 4, falloff: 1.0, intensity: 7, samples: 6, denoiseSamples: 4, denoiseRadius: 6, halfRes: true }, cloud: { march: 6, refine: 2, shadow: 2, norm: 3, bolt: 3 } },
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    // with a float depth target: no z-fighting across a 5 km world. ?noreverse tests the path that
    // browsers without EXT_clip_control (Safari) take
    reversedDepthBuffer: !new URLSearchParams(location.search).has('noreverse'),
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.info.autoReset = false
  const tierName = detectTier(renderer)
  const tier = { name: tierName, ...(TIERS[tierName] || TIERS.medium) }

  const state = {
    renderer,
    tier,
    scale: 1, // dynamic resolution multiplier
    baseRatio: 1,
    width: 1,
    height: 1,
    onResize: [],
  }

  function nominalRatio(w, h) {
    return Math.min(window.devicePixelRatio || 1, Math.sqrt(tier.maxPixels / Math.max(1, w * h)))
  }

  state.resize = () => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight)
    state.width = w; state.height = h
    state.baseRatio = nominalRatio(w, h)
    const ratio = state.baseRatio * state.scale
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    for (const fn of state.onResize) fn(w, h, ratio)
  }

  // Governor: lower resolution first when frames run long, recover slowly when there is headroom.
  const gov = { avg: 16.7, good: 0, bad: 0, cooldown: 2, peakFps: 60 }
  state.govern = (dtMs) => {
    if (dtMs > 250) return // tab switch or hitch
    gov.avg = gov.avg * 0.94 + dtMs * 0.06
    gov.cooldown -= dtMs / 1000
    if (gov.cooldown > 0) return
    const fps = 1000 / gov.avg
    if (fps > gov.peakFps) gov.peakFps = Math.min(240, fps)
    const target = Math.min(58, gov.peakFps * 0.92)
    if (fps < target - 4 && state.scale > tier.minScale) {
      gov.bad++
      if (gov.bad > 20) {
        state.scale = Math.max(tier.minScale, state.scale * Math.max(0.82, Math.sqrt(fps / 60)))
        gov.bad = 0; gov.good = 0; gov.cooldown = 1.2
        state.resize()
      }
    } else if (fps > Math.min(59, gov.peakFps * 0.97) && state.scale < 1) {
      gov.good++
      gov.bad = 0
      if (gov.good > 150) {
        state.scale = Math.min(1, state.scale + 0.08)
        gov.good = 0; gov.cooldown = 2.5
        state.resize()
      }
    } else {
      gov.bad = Math.max(0, gov.bad - 1)
    }
  }
  state.fps = () => 1000 / gov.avg

  window.addEventListener('resize', state.resize)
  return state
}
