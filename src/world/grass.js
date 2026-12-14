// Meadow grass that follows the camera: one instanced mesh of tufts whose positions are computed in the
// vertex shader from gl_InstanceID. The shader walks a jittered grid of world cells around the camera,
// reads the ground height and a "turf allowed" mask from a small baked texture, and shrinks and thins
// the tufts with distance, so the lawn dissolves instead of popping. No per-frame CPU work except one
// uniform write; nothing grows on roads, plazas, the river banks, steep rock or the keep-clear zones.
import * as THREE from 'three'
import { KEEP_CLEAR, LANDMARKS, insideDistance, roadDistance, riverDistance } from './layout.js'
import { worldMaterial, KIND } from '../render/materials.js'

const CELL = 0.78 // metres between tuft cells
const R0 = 764, TS = 3, TN = Math.ceil((2 * R0) / TS) + 1 // bake grid: 3 m texels over the plateau
const H_BASE = 250 // heights are stored relative to this (half float precision)

export async function build(ctx) {
  const F = ctx.tier.foliage
  const N = F >= 1 ? 100 : F >= 0.6 ? 86 : 62 // grid cells per side
  const R = (N * CELL) / 2 * 0.96 // fade radius
  const terrainY = ctx.info.terrainY
  if (!terrainY) return
  const squares = ctx.info.citySquares || []
  // Glasir's grove and the open plain of Iðavöllr are meadow: everything else in KEEP_CLEAR has its own ground
  const meadow = (q) => (q.x === LANDMARKS.glasir.x && q.z === LANDMARKS.glasir.z) || (q.x === LANDMARKS.idavoll.x && q.z === LANDMARKS.idavoll.z)

  // ---- bake height + turf mask ----
  const data = new Uint16Array(TN * TN * 4)
  const H = (v) => THREE.DataUtils.toHalfFloat(v)
  const hs = new Float32Array(TN * TN)
  for (let j = 0; j < TN; j++) {
    for (let i = 0; i < TN; i++) {
      const x = -R0 + i * TS, z = -R0 + j * TS
      const y = insideDistance(x, z) > 0 ? terrainY(x, z) : NaN
      hs[j * TN + i] = isFinite(y) ? y : H_BASE
    }
    if (j % 60 === 0) await ctx.yield()
  }
  for (let j = 0; j < TN; j++) {
    for (let i = 0; i < TN; i++) {
      const k = j * TN + i
      const x = -R0 + i * TS, z = -R0 + j * TS
      let ok = insideDistance(x, z) > 3 && hs[k] !== H_BASE
      if (ok) {
        const sl = (Math.abs(hs[Math.min(TN * TN - 1, k + 1)] - hs[k]) + Math.abs(hs[Math.min(TN * TN - 1, k + TN)] - hs[k])) / TS
        ok = sl < 0.7 && roadDistance(x, z) > 1.8 && riverDistance(x, z) > 3.5
      }
      if (ok) for (const q of KEEP_CLEAR) { if (meadow(q)) continue; if (Math.hypot(x - q.x, z - q.z) < q.r) { ok = false; break } }
      if (ok) for (const q of squares) if (Math.hypot(x - q.x, z - q.z) < q.r + 2) { ok = false; break }
      data[k * 4] = H(hs[k] - H_BASE)
      data[k * 4 + 1] = H(ok ? 1 : 0)
      data[k * 4 + 3] = H(1)
    }
    if (j % 60 === 0) await ctx.yield()
  }
  const tex = new THREE.DataTexture(data, TN, TN, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.needsUpdate = true

  // ---- the tuft: six curved, tapering blades of two segments ----
  const b = ctx.builder('grass-field', { collide: false })
  const lo = new THREE.Color('#3d5e1e'), hi = new THREE.Color('#a4b24a')
  const r = ctx.rng('grass-field')
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + r.range(0, 0.7)
    const h = r.range(0.35, 0.8), lean = r.range(0.1, 0.34), bw = r.range(0.05, 0.085), tone = r.range(0.85, 1.12)
    const c = Math.cos(a), s = Math.sin(a), rr = r.range(0.02, 0.22), ox = c * rr, oz = s * rr
    b.grid(1, 2, (i, j) => {
      const side = i === 0 ? -1 : 1, t = j / 2
      const w = bw * (j === 0 ? 1 : j === 1 ? 0.7 : 0.08), out = lean * t * t * 1.6
      return {
        x: ox + c * out - s * w * side, y: h * (t - 0.1 * t * t * lean * 2), z: oz + s * out + c * w * side,
        nx: c * (0.25 + 0.4 * t), ny: 0.9 - 0.3 * t, nz: s * (0.25 + 0.4 * t),
        r: (lo.r + (hi.r - lo.r) * t) * tone, g: (lo.g + (hi.g - lo.g) * t) * tone, b: (lo.b + (hi.b - lo.b) * t) * tone,
        kind: KIND.PLAIN, glow: 0, ao: j === 0 ? 0.4 : j === 1 ? 0.75 : 1, rough: 0.9,
      }
    })
  }
  const geo = b.toGeometry()

  const uniforms = {
    uGrassTex: { value: tex },
    uGrassCenter: { value: new THREE.Vector2() },
  }
  const mat = worldMaterial({
    name: 'grass-field',
    side: THREE.DoubleSide,
    bend: /* glsl */ `
    {
      const int GN = ${N};
      const float GCELL = ${CELL.toFixed(3)};
      const float GR = ${R.toFixed(2)};
      ivec2 gij = ivec2(gl_InstanceID % GN, gl_InstanceID / GN);
      vec2 cellW = floor(uGrassCenter / GCELL) + vec2(gij - GN / 2);
      vec2 h2 = hash22(cellW * 1.37 + 5.1);
      vec2 root2 = (cellW + h2) * GCELL;
      float dc = length(root2 - cameraPosition.xz);
      vec2 guv = (root2 - vec2(-${R0.toFixed(1)})) / ${(TN - 1) * TS}.0;
      vec4 gt = textureLod(uGrassTex, guv, 0.0);
      float mask = step(0.0, guv.x) * step(guv.x, 1.0) * step(0.0, guv.y) * step(guv.y, 1.0) * smoothstep(0.55, 0.8, gt.g);
      float keepP = hash12(cellW + 19.7);
      float thin = 1.0 - 0.7 * smoothstep(GR * 0.3, GR * 0.95, dc);
      float sc = (1.0 - smoothstep(GR * 0.6, GR, dc)) * step(keepP, thin) * mask;
      float gs = sc * (0.7 + 0.6 * hash12(cellW + 3.3));
      float yaw = hash12(cellW + 11.1) * 6.2831853;
      float cy = cos(yaw), sy = sin(yaw);
      vec3 lp = wpRest;
      lp = vec3(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
      float sw = clamp((vSurfIn.z - 0.35) * 1.55, 0.0, 1.0); sw *= sw;
      float ph = dot(root2, vec2(0.21, 0.17));
      float g = sin(uTime * 1.7 + ph) * 0.65 + sin(uTime * 3.1 + ph * 1.9) * 0.35;
      lp.x += g * 0.17 * sw * (0.6 + 0.5 * uWind.x);
      lp.z += cos(uTime * 1.3 + ph * 1.2) * 0.1 * sw;
      wp = vec3(root2.x, gt.r + ${H_BASE.toFixed(1)} - 0.05, root2.y) + lp * gs;
      // meadow colour drifts: greener in the wet low patches, strawy on the dry ones
      float dry = smoothstep(0.45, 0.8, vnoise2(root2 * 0.045));
      vColor.rgb *= mix(vec3(0.95, 1.1, 0.85), vec3(1.4, 1.15, 0.65), dry) * (0.9 + 0.2 * hash12(cellW));
    }`,
  })
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform sampler2D uGrassTex;
uniform vec2 uGrassCenter;`)
  }
  const mesh = new THREE.InstancedMesh(geo, mat, N * N)
  const m = mesh.instanceMatrix.array
  for (let i = 0; i < N * N; i++) { const o = i * 16; m[o] = m[o + 5] = m[o + 10] = m[o + 15] = 1 }
  mesh.instanceMatrix.needsUpdate = true
  mesh.frustumCulled = false
  mesh.castShadow = false
  mesh.receiveShadow = true
  mesh.name = 'grass-field'
  ctx.add(mesh)
  ctx.onUpdate((dt, time, camera) => { uniforms.uGrassCenter.value.set(camera.position.x, camera.position.z) })
  console.info(`[grass] field ${N}x${N} cells, ${(geo.index.count / 3 * N * N / 1000).toFixed(0)}k tris, radius ${R.toFixed(0)} m`)
}
