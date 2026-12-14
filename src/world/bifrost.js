// BIFRÖST: the burning rainbow bridge from the south gate to Himinbjörg, and Himinbjörg itself,
// Heimdall's watch-fortress on a floating crag with Gjallarhorn at the top of its tower.
import * as THREE from 'three'
import { BIFROST, HIMINBJORG } from './layout.js'
import { KIND } from '../render/materials.js'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { Noise } from '../core/noise.js'
import { lerp, smoothstep, clamp } from '../core/math.js'

const V3 = THREE.Vector3
const lin = (hex) => new THREE.Color(hex)

// pale pearl-prism tints for the ribs and lamps (the saturated spectrum lives only in the road's edge shimmer)
const SPEC = ['#ffe2b0', '#ffd0d8', '#d4e0ff', '#c8ffe4', '#ffe2b0']

// ---------------------------------------------------------------------------------------------
// Bridge shader: a broad luminous road, white-gold core, prismatic edge, pearly hull.
// ---------------------------------------------------------------------------------------------
const BRIDGE_VS = /* glsl */ `
  attribute vec3 bd;
  varying vec3 vBd; varying vec3 vWp; varying vec3 vN;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz; vBd = bd; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`
const BRIDGE_FS = /* glsl */ `
  ${UNIFORMS_GLSL}
  ${NOISE_GLSL}
  ${SKY_GLSL}
  varying vec3 vBd; varying vec3 vWp; varying vec3 vN;
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vWp);
    float a = abs(vBd.x);
    float l = vBd.z;
    float flow = fbm2(vec2(l * 0.03 - uTime * 0.5, vBd.x * 2.4 + uTime * 0.08));
    float flow2 = vnoise2(vec2(l * 0.22 - uTime * 2.2, vBd.x * 7.0));
    float top = smoothstep(0.3, 0.75, N.y);
    float fr = pow(1.0 - abs(dot(N, V)), 2.2);
    // prismatic shimmer: an iridescent hue that drifts along the road and across it
    float hueT = l * 0.012 - uTime * 0.25 + a * 1.6 + flow * 0.5;
    vec3 prism = 0.5 + 0.5 * cos(6.2831 * (hueT + vec3(0.0, 0.33, 0.67)));
    prism = mix(vec3(dot(prism, vec3(0.333))), prism, 0.8);
    // light pulses racing along the bridge
    float pulse = pow(0.5 + 0.5 * sin(l * 0.045 - uTime * 3.0), 7.0);
    float streak = pow(abs(sin(vBd.x * 21.0 + flow * 5.0 + uTime * 0.4)), 24.0);
    vec2 cell = floor(vec2(l * 0.8, vBd.x * 16.0));
    float h = hash12(cell);
    vec2 cf = fract(vec2(l * 0.7, vBd.x * 14.0)) - 0.5;
    float spark = step(0.95, h) * smoothstep(0.22, 0.0, length(cf)) * pow(max(0.0, sin(uTime * (2.0 + h * 5.0) + h * 80.0)), 6.0);
    // the road: warm opal paving, gold lane lines, a gold curb, a prismatic edge and a blazing white-gold core
    float core = smoothstep(0.2, 0.0, a);
    float lane = smoothstep(0.035, 0.0, abs(a - 0.5));
    float curb = smoothstep(0.78, 0.84, a) * smoothstep(0.9, 0.86, a);
    float edge = smoothstep(0.88, 0.97, a);
    float joint = smoothstep(0.05, 0.0, abs(fract(l / 9.0) - 0.5) - 0.44);
    vec3 road = mix(vec3(1.0, 0.82, 0.58), prism, 0.28 * smoothstep(0.3, 0.9, a)) * (0.5 + 0.22 * flow2 + 0.15 * flow);
    road *= 1.0 - 0.35 * joint;
    vec3 topCol = road + vec3(1.0, 0.72, 0.28) * (lane * 1.3 + curb * 1.1)
      + vec3(1.0, 0.82, 0.5) * core * (2.4 + 1.8 * pulse + 0.8 * flow)
      + prism * edge * 2.8 + vec3(1.0, 0.9, 0.7) * (streak * 0.14 + spark * 2.2 + pulse * 0.25 * (1.0 - a));
    // hull: pearly crystal, brighter at grazing angles
    float depth = vBd.y;
    float facet = pow(abs(sin(l * 0.35 + vBd.x * 5.0)), 16.0);
    vec3 hullBase = mix(vec3(1.0, 0.8, 0.6), prism, 0.55 + 0.3 * depth);
    vec3 hullCol = hullBase * (0.1 + 0.9 * fr + 0.3 * pulse * (1.0 - depth)) + hullBase * facet * 0.3 * (1.0 - depth * 0.6);
    vec3 col = mix(hullCol, topCol, top);
    float alpha = mix(0.24 + 0.6 * fr, 0.97, top);
    // distant stretches of the bridge keep their blaze through the haze
    col *= 1.0 + 1.1 * smoothstep(250.0, 1600.0, length(vWp - cameraPosition));
    col = atmosphere(col, vWp, cameraPosition);
    gl_FragColor = vec4(col, alpha);
  }`

const HAZE_VS = /* glsl */ `
  attribute vec3 bd;
  varying vec3 vBd; varying vec3 vWp;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz; vBd = bd;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`
const HAZE_FS = /* glsl */ `
  ${UNIFORMS_GLSL}
  ${NOISE_GLSL}
  varying vec3 vBd; varying vec3 vWp;
  void main() {
    float d = length(vWp - cameraPosition);
    float near = smoothstep(60.0, 400.0, d); // never fog the player standing on the deck
    float flow = fbm2(vec2(vBd.z * 0.02 - uTime * 0.4, vWp.y * 0.05));
    float pulse = pow(0.5 + 0.5 * sin(vBd.z * 0.045 - uTime * 3.0), 5.0);
    float k = vBd.x * near * (0.45 + 0.7 * flow) * (0.7 + 0.6 * pulse) * (1.0 + 2.2 * smoothstep(300.0, 1600.0, d));
    gl_FragColor = vec4(vec3(1.0, 0.72, 0.38) * 1.8, k);
  }`

// Range ribbon: a camera-facing prismatic halo whose width grows with distance, so the road still reads as a
// broad shimmering rainbow band from the city (the flat road foreshortens to a wire at grazing angles).
const RIB_VS = /* glsl */ `
  attribute vec3 tg; attribute vec3 sd; attribute vec2 rb;
  varying float vU; varying float vL; varying float vD;
  void main() {
    vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
    vec3 toCam = cameraPosition - wp;
    float d = length(toCam);
    vec3 c = cross(tg, toCam / d);
    float lc = length(c);
    vec3 s = normalize(mix(sd, c / max(lc, 1e-4) * (dot(c, sd) >= 0.0 ? 1.0 : -1.0), smoothstep(0.08, 0.4, lc)));
    float hw = max(HALF_W * 1.1, d * 0.05);
    vU = rb.x; vL = rb.y; vD = d;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp + s * rb.x * hw, 1.0);
  }`
const RIB_FS = /* glsl */ `
  ${UNIFORMS_GLSL}
  ${NOISE_GLSL}
  varying float vU; varying float vL; varying float vD;
  void main() {
    float a = abs(vU);
    float far = smoothstep(220.0, 800.0, vD);
    float flow = fbm2(vec2(vL * 0.02 - uTime * 0.4, a * 3.0));
    float pulse = pow(0.5 + 0.5 * sin(vL * 0.045 - uTime * 3.0), 5.0);
    float hue = a * 1.1 - vL * 0.003 + uTime * 0.04 + flow * 0.25;
    vec3 prism = 0.5 + 0.5 * cos(6.2831 * (hue + vec3(0.0, 0.33, 0.67)));
    float body = smoothstep(1.0, 0.05, a);
    float core = exp(-a * a * 20.0);
    float band = smoothstep(0.1, 0.4, a) * (0.7 + 0.5 * flow);
    vec3 col = vec3(1.0, 0.82, 0.5) * core * (1.1 + 1.2 * pulse) + prism * band * 2.6;
    float k = far * (0.6 + 0.4 * flow);
    gl_FragColor = vec4(col, body * k);
  }`

const SPARK_VS = /* glsl */ `
  uniform float uTime;
  attribute vec4 seed; // x: phase, y: speed, z: size, w: hue
  varying vec3 vCol; varying float vA;
  vec3 hue(float h) {
    vec3 k = vec3(1.0, 2.0 / 3.0, 1.0 / 3.0);
    vec3 p = abs(fract(h + k) * 6.0 - 3.0);
    return clamp(p - 1.0, 0.0, 1.0);
  }
  void main() {
    float t = fract(uTime * seed.y * 0.05 + seed.x);
    vec3 p = position + vec3(0.0, t * 16.0, 0.0);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vec4 mv = viewMatrix * wp;
    gl_Position = projectionMatrix * mv;
    float tw = 0.5 + 0.5 * sin(uTime * (3.0 + seed.y * 6.0) + seed.x * 40.0);
    gl_PointSize = clamp(seed.z * (420.0 / max(-mv.z, 1.0)), 1.5, 22.0);
    vCol = mix(hue(seed.w), vec3(1.0), 0.45) * (1.4 + 2.5 * tw);
    vA = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.7, 1.0, t));
  }`
const SPARK_FS = /* glsl */ `
  varying vec3 vCol; varying float vA;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d);
    float core = smoothstep(0.5, 0.0, r);
    float cross = smoothstep(0.08, 0.0, min(abs(d.x), abs(d.y))) * smoothstep(0.5, 0.1, r);
    float a = (core * core + cross * 0.8) * vA;
    gl_FragColor = vec4(vCol * a, a);
  }`

export async function build(ctx) {
  await buildBridge(ctx)
  await ctx.yield()
  await buildHiminbjorg(ctx)
}

// ---------------------------------------------------------------------------------------------
async function buildBridge(ctx) {
  const { anchors, collision } = ctx
  const curve = new THREE.CatmullRomCurve3(BIFROST.points.map((p) => new V3(p[0], p[1], p[2])), false, 'centripetal')
  const total = curve.getLength()
  const HW = BIFROST.width / 2
  const step = 6
  const n = Math.ceil(total / step)
  const frames = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const p = curve.getPointAt(u)
    const t = curve.getTangentAt(u)
    const side = new V3(0, 1, 0).cross(t).normalize()
    const up = t.clone().cross(side).normalize()
    frames.push({ p, t, side, up, l: u * total })
  }
  const frameAt = (l) => frames[clamp(Math.round(l / (total / n)), 0, n)]
  const place = (f, s, y, out = new V3()) => out.copy(f.p).addScaledVector(f.side, s).addScaledVector(f.up, y)
  ctx.info.bifrost = { curve, total, frames }

  // ---- hull cross-section (loop from the keel, up the right side, across the top, down the left) ----
  const KW = HW / 13 // the cross-section below was drawn for a 26 m road
  const half = [[0, -7], [4, -6.1], [8.5, -4.2], [11.8, -2.2], [13.3, -0.6], [13.6, 0.5], [12.2, 0.12], [8, 0.1], [4, 0.28], [0, 0.4]].map(([q, y]) => [q * KW, y])
  const loop = half.map((p) => p.slice())
  for (let i = half.length - 2; i >= 0; i--) loop.push([-half[i][0], half[i][1]])
  const m = loop.length
  const prof = loop.map((q, k) => {
    const a = loop[k === 0 ? m - 2 : k - 1], b = loop[k === m - 1 ? 1 : k + 1]
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1
    return { s: q[0], y: q[1], nx: ty / l, ny: -tx / l, depth: clamp(-q[1] / 7, 0, 1) }
  })
  const vcount = (n + 1) * m
  const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), bd = new Float32Array(vcount * 3)
  const tmp = new V3()
  for (let j = 0; j <= n; j++) {
    const f = frames[j]
    for (let k = 0; k < m; k++) {
      const q = prof[k], o = (j * m + k) * 3
      place(f, q.s, q.y, tmp)
      pos[o] = tmp.x; pos[o + 1] = tmp.y; pos[o + 2] = tmp.z
      tmp.set(0, 0, 0).addScaledVector(f.side, q.nx).addScaledVector(f.up, q.ny).normalize()
      nor[o] = tmp.x; nor[o + 1] = tmp.y; nor[o + 2] = tmp.z
      bd[o] = q.s / HW; bd[o + 1] = q.depth; bd[o + 2] = f.l
    }
  }
  const idx = new Uint32Array(n * (m - 1) * 6)
  let ii = 0
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < m - 1; k++) {
      const a = j * m + k, b = a + 1, c = a + m, d = c + 1
      idx[ii++] = a; idx[ii++] = b; idx[ii++] = d
      idx[ii++] = a; idx[ii++] = d; idx[ii++] = c
    }
  }
  // check the winding against the normals on a top-surface triangle and flip if needed
  {
    const k = 14, j = Math.floor(n / 2), a = j * m + k, b = a + 1, d = a + m + 1
    const e1 = new V3(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2])
    const e2 = new V3(pos[d * 3] - pos[a * 3], pos[d * 3 + 1] - pos[a * 3 + 1], pos[d * 3 + 2] - pos[a * 3 + 2])
    const g = e1.cross(e2)
    if (g.dot(new V3(nor[a * 3], nor[a * 3 + 1], nor[a * 3 + 2])) < 0) {
      for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  geo.setAttribute('bd', new THREE.BufferAttribute(bd, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeBoundingSphere()
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: BRIDGE_VS,
    fragmentShader: BRIDGE_FS,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  })
  const hull = new THREE.Mesh(geo, mat)
  hull.name = 'bifrost-hull'
  hull.frustumCulled = false
  hull.renderOrder = 5
  ctx.add(hull)

  // ---- soft additive haze hugging the road so the bridge blooms at range ----
  {
    const sec = Array.from({ length: 9 }, (_, i) => { const q = (i / 8) * 5.2 - 2.6; return [q, 0.3 + 14 * Math.exp(-(q * q) / 1.2), 0.7 * Math.pow(1 - Math.abs(q) / 2.6, 2)] })
    const hn = Math.ceil(total / 24), hm = sec.length
    const hp = new Float32Array((hn + 1) * hm * 3), hb = new Float32Array((hn + 1) * hm * 3)
    for (let j = 0; j <= hn; j++) {
      const f = frameAt((j / hn) * total)
      for (let k = 0; k < hm; k++) {
        place(f, sec[k][0] * HW, sec[k][1], tmp)
        const o = (j * hm + k) * 3
        hp[o] = tmp.x; hp[o + 1] = tmp.y; hp[o + 2] = tmp.z
        hb[o] = sec[k][2]; hb[o + 2] = f.l
      }
    }
    const hi = []
    for (let j = 0; j < hn; j++) for (let k = 0; k < hm - 1; k++) {
      const a = j * hm + k, b = a + 1, c = a + hm, d = c + 1
      hi.push(a, b, d, a, d, c)
    }
    const hg = new THREE.BufferGeometry()
    hg.setAttribute('position', new THREE.BufferAttribute(hp, 3))
    hg.setAttribute('bd', new THREE.BufferAttribute(hb, 3))
    hg.setIndex(hi)
    hg.computeBoundingSphere()
    const haze = new THREE.Mesh(hg, new THREE.ShaderMaterial({
      uniforms: { ...U }, vertexShader: HAZE_VS, fragmentShader: HAZE_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }))
    haze.name = 'bifrost-haze'
    haze.frustumCulled = false
    haze.renderOrder = 6
    ctx.add(haze)
  }

  {
    const rn = frames.length, rp = new Float32Array(rn * 2 * 3), rt = new Float32Array(rn * 2 * 3), rs = new Float32Array(rn * 2 * 3), rbv = new Float32Array(rn * 2 * 2)
    for (let j = 0; j < rn; j++) {
      const f = frames[j]
      place(f, 0, 2.5, tmp)
      for (let k = 0; k < 2; k++) {
        const v = j * 2 + k
        rp.set([tmp.x, tmp.y, tmp.z], v * 3); rt.set([f.t.x, f.t.y, f.t.z], v * 3); rs.set([f.side.x, f.side.y, f.side.z], v * 3)
        rbv[v * 2] = k ? 1 : -1; rbv[v * 2 + 1] = f.l
      }
    }
    const ri = []
    for (let j = 0; j < rn - 1; j++) { const a = j * 2; ri.push(a, a + 1, a + 3, a, a + 3, a + 2) }
    const rg = new THREE.BufferGeometry()
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3))
    rg.setAttribute('tg', new THREE.BufferAttribute(rt, 3))
    rg.setAttribute('sd', new THREE.BufferAttribute(rs, 3))
    rg.setAttribute('rb', new THREE.BufferAttribute(rbv, 2))
    rg.setIndex(ri)
    rg.computeBoundingSphere()
    const ribbon = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      uniforms: { ...U }, vertexShader: RIB_VS.replace('HALF_W', HW.toFixed(2)), fragmentShader: RIB_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }))
    ribbon.name = 'bifrost-ribbon'
    ribbon.frustumCulled = false
    ribbon.renderOrder = 6
    ctx.add(ribbon)
  }

  // ---- invisible solid deck + hull (collision only) ----
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
    collision.addTriangle(pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], pos[c], pos[c + 1], pos[c + 2])
  }

  // ---- pearl ribs, lamps, filament arches and pylons ----
  const cr = ctx.builder('bifrost-crystal', { collide: false })
  const gold = '#d4a447'
  const rng = ctx.rng('bifrost')
  const keel = []
  const specAt = (l) => {
    const x = ((l / 260) % 1) * (SPEC.length - 1)
    const i = Math.floor(x)
    return lin(SPEC[i]).lerp(lin(SPEC[(i + 1) % SPEC.length]), x - i)
  }
  const tmp2 = new V3()
  for (let l = 30; l < total - 20; l += 40) {
    const f = frameAt(l)
    const depth = 20
    const col = specAt(l)
    const arc = []
    const K = 12
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI
      const s = HW * 0.98 * Math.cos(a)
      const y = -1.2 - depth * (1 - Math.pow(Math.abs(Math.cos(a)), 1.5))
      arc.push(place(f, s, y).toArray())
    }
    // dim pearl: at range these sub-pixel loops bloomed into a scribble under the deck
    cr.tube(arc, (t) => 0.22 + 0.3 * Math.sin(t * Math.PI), 5, { color: col, glow: 0.22, collide: false })
    // coarse anchor path along the rib
    const ap = []
    for (let k = 0; k <= K; k += 2) ap.push(arc[k])
    anchors.path(ap, 1.4)
    keel.push(place(f, 0, -1.2 - depth).toArray())
  }
  // the keel is only a grapple route now (the glowing wire along it read as a cheap cable)
  anchors.path(keel, 1.8)
  // edge rails (anchors under the lip) and glowing lamp posts on the deck
  for (const sgn of [-1, 1]) {
    const edge = []
    for (let l = 0; l <= total; l += 20) edge.push(place(frameAt(l), sgn * (HW + 0.2), -2.2).toArray())
    anchors.path(edge, 1.5)
  }
  for (let l = 6; l < total; l += 18) {
    const f = frameAt(l)
    for (const sgn of [-1, 1]) {
      const b = place(f, sgn * (HW - 0.5), 0.4)
      cr.cylinder(b.x, b.y, b.z, 0.3, 0.14, 3.4, 4, { color: specAt(l), glow: 1.0, collide: false }, { phase: Math.PI / 4 })
    }
  }
  // thin filaments of light arch over the deck between marble pylons: Thor can swing along them
  const py = ctx.builder('bifrost-pylons')
  let archIdx = 0
  for (let l = 90; l < total - 60; l += 160) {
    const f = frameAt(l)
    const rise = 30 + (archIdx % 3) * 5
    const pts = []
    const K = 14
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI
      pts.push(place(f, (HW + 1.2) * Math.cos(a), 0.6 + rise * Math.pow(Math.sin(a), 0.78)).toArray())
    }
    cr.tube(pts, (t) => 0.2 + 0.25 * Math.sin(t * Math.PI), 5, { color: specAt(l * 3), glow: 1.5, collide: false })
    anchors.path(pts.filter((_, k) => k % 2 === 0), 1.5)
    for (const sgn of [-1, 1]) {
      const b = place(f, sgn * (HW + 4), 0)
      const x = b.x, z = b.z, y0 = b.y - 6
      py.cylinder(x, y0, z, 4.6, 3.9, 7, 8, { color: '#b9a07c', kind: KIND.STONE, aoLow: 0.5, jitter: 0.05 })
      py.cylinder(x, y0 + 7, z, 3.4, 2.6, 36, 8, { color: '#e2d6bc', kind: KIND.MARBLE, aoLow: 0.7, jitter: 0.04 })
      for (const h of [14, 24, 33]) py.cylinder(x, y0 + h, z, 3.5, 3.5, 1.0, 8, { color: gold, kind: KIND.GOLD })
      py.cylinder(x, y0 + 43, z, 4.2, 2.8, 2.4, 8, { color: gold, kind: KIND.GOLD })
      py.cylinder(x, y0 + 45.4, z, 2.2, 0, 9, 6, { color: lin('#ffe2a8'), glow: 3.0, collide: false })
      anchors.cylinder(x, y0, z, 4, 45)
    }
    archIdx++
  }
  ctx.addBuilder(py, { material: 'world' })
  ctx.addBuilder(cr, { material: 'world', castShadow: false, receiveShadow: false })

  // ---- bridge-head pylons at the south gate end ----
  const st = ctx.builder('bifrost-head')
  const f0 = frames[0]
  for (const sgn of [-1, 1]) {
    const b = place(f0, sgn * (HW + 5), 0)
    const x = b.x, z = b.z - 6, y0 = b.y - 5
    st.cylinder(x, y0, z, 6.5, 5, 7, 8, { color: '#b9a07c', kind: KIND.STONE, aoLow: 0.5, jitter: 0.05 })
    st.cylinder(x, y0 + 7, z, 4.6, 3.2, 38, 8, { color: '#e2d6bc', kind: KIND.MARBLE, aoLow: 0.7, jitter: 0.04 })
    for (let k = 0; k < 3; k++) st.cylinder(x, y0 + 14 + k * 11, z, 3.9 - k * 0.4, 3.9 - k * 0.4, 1.6, 8, { color: '#8e3b24', kind: KIND.PAINT })
    st.cylinder(x, y0 + 45, z, 5.4, 3.6, 2.4, 8, { color: gold, kind: KIND.GOLD })
    st.cylinder(x, y0 + 47.4, z, 3.0, 0, 9, 6, { color: lin('#ffd890'), glow: 2.4, collide: false })
    anchors.cylinder(x, y0, z, 5, 47)
  }
  {
    // a gilded gate arch spans the road between the head pylons
    const pts = []
    for (let k = 0; k <= 18; k++) {
      const a = (k / 18) * Math.PI
      const q = place(f0, (HW + 5) * Math.cos(a), 0)
      pts.push([q.x, f0.p.y + 38 + 16 * Math.pow(Math.sin(a), 0.7), q.z - 6])
    }
    st.tube(pts, 1.0, 6, { color: gold, kind: KIND.GOLD })
    st.tube(pts.map(([x, y, z]) => [x, y - 3, z]), 0.35, 5, { color: lin('#ffe2a8'), glow: 1.8, collide: false })
    anchors.path(pts, 1.5)
  }
  ctx.addBuilder(st, { material: 'world' })

  // ---- sparkles drifting up off the bridge ----
  {
    const N = 1400 * Math.min(1, ctx.tier.particles ?? 1)
    const P = new Float32Array(N * 3), S = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) {
      const f = frameAt(rng.range(0, total))
      const q = place(f, rng.range(-HW - 4, HW + 4), rng.range(-9, 2))
      P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z
      S[i * 4] = rng.next(); S[i * 4 + 1] = rng.range(0.5, 1.4); S[i * 4 + 2] = rng.range(0.7, 2.2); S[i * 4 + 3] = rng.next()
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(P, 3))
    g.setAttribute('seed', new THREE.BufferAttribute(S, 4))
    g.boundingSphere = new THREE.Sphere(new V3(300, 400, 1600), 1700)
    const sm = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const pts = new THREE.Points(g, sm)
    pts.frustumCulled = false
    pts.renderOrder = 6
    ctx.add(pts)
  }

  // ---- views ----
  const L = (u, dy = 0) => curve.getPointAt(u).add(new V3(0, dy, 0))
  const eye1 = L(0.6, 9), tg1 = new V3(HIMINBJORG.x, HIMINBJORG.top + 110, HIMINBJORG.z)
  ctx.layout.VIEWS.bifrostDeck = [eye1.toArray(), tg1.toArray()]
  const pu = curve.getPointAt(0.4), tu = curve.getTangentAt(0.4)
  const eye2 = pu.clone().addScaledVector(tu, -70).add(new V3(18, -48, 0))
  const tg2 = pu.clone().addScaledVector(tu, 60).add(new V3(0, -6, 0))
  ctx.layout.VIEWS.bifrostUnder = [eye2.toArray(), tg2.toArray()]
}

// ---------------------------------------------------------------------------------------------
// Himinbjörg
// ---------------------------------------------------------------------------------------------
async function buildHiminbjorg(ctx) {
  const { anchors, pois } = ctx
  const H = HIMINBJORG
  const cx = H.x, cz = H.z, y0 = H.top
  const N = new Noise('himinbjorg')
  const coastR = (th) => H.radius * (1 + 0.1 * N.fbm2(Math.cos(th) * 1.6 + 3, Math.sin(th) * 1.6 - 1, 3) + 0.04 * Math.sin(th * 4 + 1))

  // landing: where the bridge deck reaches the crag
  const bc = ctx.info.bifrost.curve
  let landU = 0.95
  for (let u = 0.9; u <= 1; u += 0.001) { const p = bc.getPointAt(u); if (Math.hypot(p.x - cx, p.z - cz) < 140) { landU = u; break } }
  const gateP = bc.getPointAt(landU), gateT = bc.getTangentAt(landU)
  const gateYaw = Math.atan2(-gateT.z, gateT.x) // local x along the gate line direction
  const endP = bc.getPointAt(1)
  const topY = (x, z) => {
    const d = Math.hypot(x - cx, z - cz)
    const lift = 1.6 * smoothstep(50, 0, Math.hypot(x - endP.x, z - endP.z))
    return y0 + 1.5 * (1 - smoothstep(0, 140, d)) + lift + 0.4 * N.n2(x * 0.05, z * 0.05)
  }

  // ---------------- the crag ----------------
  const rock = ctx.builder('himinbjorg-rock')
  const A = 112, RT = 26, LEV = 44, bottom = -380
  const rockA = lin('#8a7a68'), rockB = lin('#5e5248'), rockC = lin('#a39078'), rockDeep = lin('#3e3a40'), mossC = lin('#4c5a2c')
  const turfA = lin('#5d6b2c'), turfB = lin('#7c7a33'), plazaC = lin('#a89d88')
  const col = new THREE.Color()
  const nrm = new V3(), ta = new V3(), tb = new V3()
  // top disc
  const TP = new Float32Array((A + 1) * (RT + 1) * 3)
  for (let j = 0; j <= RT; j++) for (let i = 0; i <= A; i++) {
    const th = (i / A) * Math.PI * 2, r = Math.pow(j / RT, 0.9) * coastR(th)
    const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r
    const k = (j * (A + 1) + i) * 3
    TP[k] = x; TP[k + 1] = topY(x, z); TP[k + 2] = z
  }
  rock.grid(A, RT, (i, j) => {
    const k = (j * (A + 1) + i) * 3
    const x = TP[k], y = TP[k + 1], z = TP[k + 2]
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1, j0 = Math.max(0, j - 1), j1 = Math.min(RT, j + 1)
    const ka = (j * (A + 1) + i0) * 3, kb = (j * (A + 1) + i1) * 3, kc = (j0 * (A + 1) + i) * 3, kd = (j1 * (A + 1) + i) * 3
    ta.set(TP[kb] - TP[ka], TP[kb + 1] - TP[ka + 1], TP[kb + 2] - TP[ka + 2])
    tb.set(TP[kd] - TP[kc], TP[kd + 1] - TP[kc + 1], TP[kd + 2] - TP[kc + 2])
    if (j === 0) nrm.set(0, 1, 0); else { nrm.crossVectors(ta, tb).normalize(); if (nrm.y < 0) nrm.negate() }
    const d = Math.hypot(x - cx, z - cz)
    const n1 = N.fbm2(x * 0.03, z * 0.03, 3)
    col.copy(turfA).lerp(turfB, clamp(0.5 + n1, 0, 1))
    let kind = KIND.TURF
    if (d < 100 || Math.hypot(x - endP.x, z - endP.z) < 55) { col.copy(plazaC).multiplyScalar(0.92 + 0.1 * n1); kind = KIND.STONE }
    return { x, y, z, nx: nrm.x, ny: nrm.y, nz: nrm.z, r: col.r, g: col.g, b: col.b, kind, ao: j >= RT - 1 ? 0.8 : 1, rough: 0.9 }
  })
  // cliff + hanging underside
  const CP = new Float32Array((A + 1) * (LEV + 1) * 3)
  for (let j = 0; j <= LEV; j++) {
    const v = j / LEV
    for (let i = 0; i <= A; i++) {
      const th = (i / A) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th)
      const kTop = (RT * (A + 1) + i) * 3
      const ry = TP[kTop + 1]
      const y = lerp(ry, bottom, Math.pow(v, 1.05))
      const depth = ry - y
      let shape = 1 - 0.32 * smoothstep(0, 260, depth) - 0.66 * smoothstep(120, ry - bottom, depth)
      shape = Math.pow(Math.max(0, shape), 0.8)
      const ridges = (1 - Math.abs(N.n3(c * 9, s * 9, y * 0.012))) * 38 + (1 - Math.abs(N.n3(c * 24, s * 24, y * 0.03))) * 12
      const strata = Math.sin(y * 0.24 + N.n3(c * 6, s * 6, y * 0.03) * 2.5) * 2.4
      const lumps = N.fbm2(c * 2.2 + y * 0.005, s * 2.2 - y * 0.007, 3) * 40
      let r = coastR(th) * shape + (j === 0 ? 0 : (ridges + strata + lumps) * Math.min(1, depth / 14))
      if (j === 0) r = coastR(th)
      r = Math.max(3 * (1 - v), r)
      const k = (j * (A + 1) + i) * 3
      CP[k] = cx + c * r; CP[k + 1] = y; CP[k + 2] = cz + s * r
    }
  }
  rock.grid(A, LEV, (i, j) => {
    const k = (j * (A + 1) + i) * 3
    const x = CP[k], y = CP[k + 1], z = CP[k + 2]
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1, j0 = Math.max(0, j - 1), j1 = Math.min(LEV, j + 1)
    const ka = (j * (A + 1) + i0) * 3, kb = (j * (A + 1) + i1) * 3, kc = (j0 * (A + 1) + i) * 3, kd = (j1 * (A + 1) + i) * 3
    ta.set(CP[kb] - CP[ka], CP[kb + 1] - CP[ka + 1], CP[kb + 2] - CP[ka + 2])
    tb.set(CP[kd] - CP[kc], CP[kd + 1] - CP[kc + 1], CP[kd + 2] - CP[kc + 2])
    nrm.crossVectors(tb, ta).normalize()
    if (nrm.x * (x - cx) + nrm.z * (z - cz) < 0 && j < LEV - 2) nrm.negate()
    const v = j / LEV
    const band = N.n2(y * 0.05, 3.7) * 0.5 + 0.5
    col.copy(rockA).lerp(rockC, band * 0.6).lerp(rockB, clamp(N.fbm2(x * 0.02, y * 0.03, 2) + 0.2, 0, 1) * 0.6)
    col.lerp(rockDeep, smoothstep(0.25, 0.9, v))
    if (nrm.y > 0.45) col.lerp(mossC, smoothstep(0.45, 0.75, nrm.y) * 0.8)
    return { x, y, z, nx: nrm.x, ny: nrm.y, nz: nrm.z, r: col.r, g: col.g, b: col.b, kind: KIND.ROCK, ao: lerp(1, 0.55, smoothstep(0, 0.7, v)), rough: 0.92 }
  })
  ctx.addBuilder(rock, { material: 'world', chunk: 260 })
  // rim anchors
  {
    const rim = []
    for (let i = 0; i <= A; i += 4) rim.push([CP[i * 3], CP[i * 3 + 1] - 1.5, CP[i * 3 + 2]])
    anchors.path(rim, 1.5)
  }
  await ctx.yield()

  // ---------------- the fortress ----------------
  const b = ctx.builder('himinbjorg-fort')
  const stone = '#c2a883', stoneB = '#a88d68', wood = '#4a3426', woodD = '#3a2a20', ochre = '#8e3b24', slate = '#4d5a6e', shingleW = '#5a4632', gold = '#d4a447', verd = '#5f8f7a'
  const glowWin = lin('#ffb25a')

  // frustum (four flat faces), w/d at bottom and top
  const frustum = (x, y, z, w0, d0, w1, d1, h, style) => {
    const y1 = y + h
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    // faces: +z, +x, -z, -x
    const P = (sx, sz, top) => [x + sx * (top ? w1 : w0) / 2, top ? y1 : y, z + sz * (top ? d1 : d0) / 2]
    b.quad(P(-1, 1, 0), P(1, 1, 0), P(1, 1, 1), P(-1, 1, 1), style)
    b.quad(P(1, 1, 0), P(1, -1, 0), P(1, -1, 1), P(1, 1, 1), style)
    b.quad(P(1, -1, 0), P(-1, -1, 0), P(-1, -1, 1), P(1, -1, 1), style)
    b.quad(P(-1, -1, 0), P(-1, 1, 0), P(-1, 1, 1), P(-1, -1, 1), style)
    void c
  }
  const topCap = (x, y, z, w, d, style) => b.quad([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2], style)

  // crossed carved finials with dragon-head tips
  const finial = (x, y, z, yaw, size = 1) => {
    b.push(x, y, z, yaw)
    b.beam([-2.6 * size, 0, 0], [2.6 * size, 2.8 * size, 0], 0.45 * size, 0.45 * size, { color: woodD, kind: KIND.WOOD, collide: false })
    b.beam([2.6 * size, 0, 0], [-2.6 * size, 2.8 * size, 0], 0.45 * size, 0.45 * size, { color: woodD, kind: KIND.WOOD, collide: false })
    for (const sx of [-1, 1]) {
      b.sphere(sx * 2.6 * size, 2.9 * size, 0, 0.5 * size, 0.55 * size, 0.7 * size, 6, 4, { color: gold, kind: KIND.GOLD, collide: false })
      b.beam([sx * 2.6 * size, 2.8 * size, 0], [sx * 2.1 * size, 3.6 * size, 0], 0.18 * size, 0.18 * size, { color: gold, kind: KIND.GOLD, collide: false })
    }
    b.cylinder(0, 0, 0, 0.3 * size, 0.18 * size, 4.5 * size, 5, { color: gold, kind: KIND.GOLD, collide: false })
    b.pop()
  }
  // a roof pyramid (frustum) with dark shingles and a gold ridge cap
  const roofFrustum = (x, y, z, w0, w1, h, style) => {
    frustum(x, y, z, w0, w0, w1, w1, h, style)
    topCap(x, y + h, z, w1, w1, style)
  }
  // round gold-and-ochre shield on a wall face (normal direction n)
  const shield = (x, y, z, nx, nz, r, ci) => {
    const cols = [ochre, gold, '#2f4a6a', '#d8c9a0', ochre, '#3f6b4f']
    b.rod([x, y, z], [x + nx * 0.5, y, z + nz * 0.5], r, r, 10, { color: cols[ci % cols.length], kind: KIND.PAINT, collide: false })
    b.rod([x + nx * 0.5, y, z + nz * 0.5], [x + nx * 0.8, y, z + nz * 0.8], r * 0.28, r * 0.2, 6, { color: gold, kind: KIND.GOLD, collide: false })
  }

  const bx = cx, bz = cz, base = y0 + 1.5
  // plinth steps
  b.box(bx, base + 2, bz, 72, 4, 72, { color: stoneB, kind: KIND.STONE, aoLow: 0.5, jitter: 0.04 })
  b.box(bx, base + 6, bz, 62, 4, 62, { color: stone, kind: KIND.STONE, jitter: 0.04 })
  const sy0 = base + 8
  // lower shaft (ashlar, tapering) + corner buttresses
  frustum(bx, sy0, bz, 46, 46, 34, 34, 52, { color: stone, kind: KIND.STONE, aoLow: 0.6, jitter: 0.03 })
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.box(bx + sx * 22, sy0 + 12, bz + sz * 22, 7, 24, 7, { color: stoneB, kind: KIND.STONE, aoLow: 0.5 })
    b.box(bx + sx * 21, sy0 + 27, bz + sz * 21, 6, 8, 6, { color: stoneB, kind: KIND.STONE, aoLow: 0.6 })
    b.cylinder(bx + sx * 22, sy0 + 24, bz + sz * 22, 3.6, 0, 8, 4, { color: slate, kind: KIND.SHINGLE }, { phase: Math.PI / 4 })
  }
  // painted trim bands
  for (const [yy, w] of [[sy0 + 16, 41], [sy0 + 36, 37.5], [sy0 + 51, 34.4]]) {
    b.box(bx, yy, bz, w, 1.6, w, { color: ochre, kind: KIND.PAINT, jitter: 0.04 })
  }
  // glowing lit windows (narrow arched slits)
  for (const yy of [sy0 + 10, sy0 + 26, sy0 + 42]) {
    const w = lerp(46, 34, (yy - sy0) / 52) / 2
    for (const sgn of [-1, 1]) for (const off of [-8, 8]) {
      b.box(bx + off, yy, bz + sgn * (w + 0.1), 2.0, 6, 0.4, { color: glowWin, glow: 1.3, collide: false })
      b.box(bx + sgn * (w + 0.1), yy, bz + off, 0.4, 6, 2.0, { color: glowWin, glow: 1.3, collide: false })
    }
  }
  // lower gallery (timber) with shields
  const g1 = sy0 + 52
  b.box(bx, g1 + 0.8, bz, 44, 1.8, 44, { color: wood, kind: KIND.WOOD, jitter: 0.05 })
  for (let k = 0; k < 4; k++) {
    const yaw = (k * Math.PI) / 2
    b.push(bx, g1, bz, yaw)
    b.box(0, 3.6, 21.5, 44, 1.4, 0.8, { color: woodD, kind: KIND.WOOD, collide: false })
    for (let i = -10; i <= 10; i++) b.box(i * 2.1, 2.4, 21.5, 0.5, 3.2, 0.5, { color: woodD, kind: KIND.WOOD, collide: false })
    for (let i = -4; i <= 4; i++) shield(i * 5, 1.9, 22.1, 0, 1, 1.45, i + k)
    b.beam([-21, -0.4, 21], [-17, 1.2, 21], 0.8, 0.8, { color: woodD, kind: KIND.WOOD, collide: false })
    b.pop()
  }
  // stave tiers: four stepped timber stages with flared shingle skirts, like a giant Urnes stave church
  const tS = g1 + 1.8
  const tw = [36, 28.5, 22, 16], TH = 12, RH = 16
  const tierY = []
  let yc = tS
  for (let k = 0; k < 4; k++) {
    const w = tw[k], wn = k < 3 ? tw[k + 1] : 8
    tierY.push(yc)
    b.box(bx, yc + 0.6, bz, w + 3, 1.2, w + 3, { color: woodD, kind: KIND.WOOD })
    b.box(bx, yc + 1.2 + (TH - 1.2) / 2, bz, w, TH - 1.2, w, { color: wood, kind: KIND.WOOD, aoLow: 0.7, jitter: 0.05 })
    // painted ochre corner posts and a carved frieze band
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(bx + sx * w / 2, yc + TH / 2 + 0.6, bz + sz * w / 2, 1.8, TH, 1.8, { color: ochre, kind: KIND.PAINT })
    b.box(bx, yc + TH - 1.4, bz, w + 0.8, 1.6, w + 0.8, { color: ochre, kind: KIND.PAINT })
    b.box(bx, yc + TH - 3.0, bz, w + 0.5, 0.7, w + 0.5, { color: gold, kind: KIND.GOLD, collide: false })
    // lit slit windows
    for (const sgn of [-1, 1]) for (const off of [-w * 0.22, w * 0.22]) {
      b.box(bx + off, yc + 6, bz + sgn * (w / 2 + 0.1), 2.2, 5, 0.4, { color: glowWin, glow: 1.5, collide: false })
      b.box(bx + sgn * (w / 2 + 0.1), yc + 6, bz + off, 0.4, 5, 2.2, { color: glowWin, glow: 1.5, collide: false })
    }
    // shingle skirt (flared) with a ridge cap
    // steep stave-church roof: narrow eaves, high pitch, a cross-gable with crossed dragon horns on every face
    const roofSt = { color: k % 2 ? slate : shingleW, kind: KIND.SHINGLE, jitter: 0.06 }
    const RH2 = RH + 2
    roofFrustum(bx, yc + TH, bz, w + 5, wn + 0.5, RH2, roofSt)
    const rb = (w + 5) / 2 - 1.2
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      // dragon-head beam ends poking from the corner eaves
      b.beam([bx + sx * (rb - 3), yc + TH + 0.6, bz + sz * (rb - 3)], [bx + sx * (rb + 1.6), yc + TH + 2.4, bz + sz * (rb + 1.6)], 0.9, 0.9, { color: woodD, kind: KIND.WOOD, collide: false })
      b.sphere(bx + sx * (rb + 1.8), yc + TH + 2.8, bz + sz * (rb + 1.8), 0.8, 0.8, 1.0, 6, 4, { color: gold, kind: KIND.GOLD, collide: false })
    }
    const gw = w * 0.42, gh = gw * 0.95
    for (let q = 0; q < 4; q++) {
      b.push(bx, yc + TH, bz, (q * Math.PI) / 2)
      b.gableRoof(0, 0.4, w * 0.22, gw, w * 0.95, gh, roofSt, { overhang: 0.8, endOverhang: 0.6, gableStyle: { color: woodD, kind: KIND.WOOD } })
      b.box(0, 3.2, w / 2 + 1.4, gw * 0.55, 3.6, 0.5, { color: glowWin, glow: 1.2, collide: false })
      finial(0, gh + 0.2, w / 2 + 1.1, 0, 1.25 - k * 0.15)
      b.pop()
    }
    for (let q = 0; q < 4; q++) {
      b.push(bx, yc, bz, (q * Math.PI) / 2)
      for (let i = -1; i <= 1; i++) shield(i * w * 0.27, TH * 0.45, w / 2 + 0.6, 0, 1, 1.3 - k * 0.1, i + q + k)
      b.pop()
    }
    anchors.box(bx, yc + TH / 2, bz, w, TH, w, 0)
    anchors.box(bx, yc + TH + RH / 2, bz, w + 6, RH, w + 6, 0)
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) anchors.point(bx + sx * rb, yc + TH + 2, bz + sz * rb, 2.5)
    yc += TH + RH
  }
  const topY2 = yc
  // Heimdall's horn gallery on top (open platform, braziers, Gjallarhorn)
  b.box(bx, topY2 + 0.6, bz, 28, 1.4, 28, { color: wood, kind: KIND.WOOD, jitter: 0.04 })
  b.box(bx, topY2 - 0.4, bz, 10, 1.2, 10, { color: stoneB, kind: KIND.STONE })
  for (let k = 0; k < 4; k++) {
    b.push(bx, topY2 + 1.3, bz, (k * Math.PI) / 2)
    b.box(0, 1.8, 13.4, 28, 0.7, 0.7, { color: woodD, kind: KIND.WOOD, collide: false })
    for (let i = -6; i <= 6; i++) b.box(i * 2.2, 0.9, 13.4, 0.45, 1.8, 0.45, { color: woodD, kind: KIND.WOOD, collide: false })
    b.cylinder(-13.4, 0, 13.4, 0.5, 0.4, 5.6, 6, { color: woodD, kind: KIND.WOOD, collide: false })
    b.sphere(-13.4, 5.9, 13.4, 0.55, 0.7, 0.55, 6, 4, { color: gold, kind: KIND.GOLD, collide: false })
    b.pop()
  }
  const platY = topY2 + 1.3
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    b.beam([bx + sx * 5, topY2 - 9, bz + sz * 5], [bx + sx * 12.5, topY2 + 0.2, bz + sz * 12.5], 1.1, 1.1, { color: woodD, kind: KIND.WOOD, collide: false })
  }
  // Gjallarhorn: a huge banded golden horn on a carved cradle, bell aimed over the bridge at Asgard
  {
    const dirX = -0.26, dirZ = -0.96 // horizontal direction the bell faces (north, toward Asgard)
    const hp = []
    const radii = []
    const NP = 28
    const R = 30, sweep = 1.25
    const o = new V3(bx - dirX * 11, platY + 6.2, bz - dirZ * 11)
    for (let k = 0; k <= NP; k++) {
      const t = k / NP, a = t * sweep
      const fwd = R * Math.sin(a), up = R * (1 - Math.cos(a))
      hp.push([o.x + dirX * fwd, o.y + up, o.z + dirZ * fwd])
      radii.push(0.7 + 0.45 * t + 6.4 * Math.pow(t, 3.2))
    }
    b.tube(hp, radii, 14, { color: '#e0a830', kind: KIND.GOLD, rough: 0.3, glow: 0.12, collide: false })
    // dark-bronze bands and bell rim
    for (const k of [4, 9, 14, 18, 22, 26]) {
      const p = hp[k], q = hp[k + 1], r = radii[k]
      b.rod([p[0], p[1], p[2]], [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], r * 1.12, r * 1.12, 14, { color: '#6a4a24', kind: KIND.GOLD, collide: false })
    }
    const pe = hp[NP], pd = hp[NP - 1]
    b.rod([pe[0], pe[1], pe[2]], [pe[0] + (pe[0] - pd[0]) * 0.35, pe[1] + (pe[1] - pd[1]) * 0.35, pe[2] + (pe[2] - pd[2]) * 0.35], radii[NP] * 1.08, radii[NP] * 1.2, 14, { color: gold, kind: KIND.GOLD, collide: false })
    b.sphere(hp[0][0] - dirX * 0.5, hp[0][1], hp[0][2] - dirZ * 0.5, 0.9, 0.9, 0.9, 8, 6, { color: gold, kind: KIND.GOLD, collide: false })
    // cradle: two forked carved posts
    for (const k of [7, 17]) {
      const p = hp[k], r = radii[k]
      for (const sgn of [-1, 1]) {
        const sx = -dirZ * sgn * (r + 1.8), sz = dirX * sgn * (r + 1.8)
        b.beam([p[0] + sx * 2.2, platY, p[2] + sz * 2.2], [p[0] + sx * 0.4, p[1] - r * 0.4, p[2] + sz * 0.4], 1.1, 1.1, { color: woodD, kind: KIND.WOOD, collide: false })
        b.sphere(p[0] + sx * 0.4, p[1] - r * 0.3, p[2] + sz * 0.4, 0.9, 0.9, 0.9, 6, 4, { color: gold, kind: KIND.GOLD, collide: false })
      }
    }
  }
  // brazier(s) and the beacon
  const brazier = (x, y, z, s = 1, glow = 3) => {
    b.cylinder(x, y, z, 0.5 * s, 0.4 * s, 2.2 * s, 6, { color: '#2e2a28', kind: KIND.IRON, collide: false })
    b.cylinder(x, y + 2.2 * s, z, 1.2 * s, 2.0 * s, 1.0 * s, 8, { color: '#3a3532', kind: KIND.IRON, collide: false })
    b.cylinder(x, y + 2.95 * s, z, 1.85 * s, 1.1 * s, 0.4 * s, 8, { color: lin('#ff9a3a'), glow, collide: false })
    b.flame(x, y + 3.2 * s, z, 1.35 * s)
  }
  const beaconPos = [bx + 10, platY, bz - 10]
  brazier(beaconPos[0], beaconPos[1], beaconPos[2], 1.4)
  brazier(bx - 10, platY, bz + 10, 1.0, 2.4)
  pois.push({ type: 'beacon-spot', x: beaconPos[0], y: beaconPos[1] + 5, z: beaconPos[2], name: 'Himinbjörg watch beacon' })
  pois.push({ type: 'perch', x: bx, y: platY + 24, z: bz - 2 })
  // central spire above the roof for the cradle's backing mast
  b.cylinder(bx, topY2 + 1.3, bz + 11.5, 0.9, 0.5, 14, 6, { color: woodD, kind: KIND.WOOD, collide: false })
  b.cylinder(bx, topY2 + 15.3, bz + 11.5, 0.5, 0, 6, 5, { color: gold, kind: KIND.GOLD, collide: false })

  // tower anchors
  anchors.box(bx, base + 2, bz, 72, 4, 72, 0)
  anchors.box(bx, sy0 + 26, bz, 40, 52, 40, 0)
  anchors.box(bx, topY2, bz, 28, 2, 28, 0)
  anchors.point(bx, topY2 + 22, bz - 12, 4)
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) anchors.cylinder(bx + sx * 22, sy0, bz + sz * 22, 3.6, 28)
  anchors.path([[bx - 22, g1, bz - 22], [bx + 22, g1, bz - 22], [bx + 22, g1, bz + 22], [bx - 22, g1, bz + 22], [bx - 22, g1, bz - 22]], 1.2)

  // ---------------- curtain wall, towers, gatehouse ----------------
  const wallR = (th) => coastR(th) - 14
  const gateTh = Math.atan2(gateP.z - cz, gateP.x - cx)
  const NW = 40
  const wpts = []
  for (let i = 0; i < NW; i++) { const th = (i / NW) * Math.PI * 2; wpts.push({ th, x: cx + Math.cos(th) * wallR(th), z: cz + Math.sin(th) * wallR(th) }) }
  const angDiff = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)))
  const WH = 22
  const rng = ctx.rng('himinbjorg')
  for (let i = 0; i < NW; i++) {
    const p = wpts[i], q = wpts[(i + 1) % NW]
    const mth = p.th + Math.PI / NW
    if (angDiff(mth, gateTh) < 0.26) continue // the gate opening
    const gy = Math.max(topY(p.x, p.z), topY(q.x, q.z))
    const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz)
    const yaw = Math.atan2(-dz, dx)
    const mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2
    b.boxYaw(mx, gy + WH / 2 - 1, mz, len + 0.6, WH, 8, yaw, { color: stone, kind: KIND.STONE, aoLow: 0.5, jitter: 0.04 })
    b.boxYaw(mx, gy + WH + 0.3, mz, len + 0.6, 1.0, 9.4, yaw, { color: stoneB, kind: KIND.STONE })
    b.push(mx, gy + WH + 0.8, mz, yaw)
    const nM = Math.floor(len / 4.4)
    for (let k = 0; k < nM; k++) b.box(-len / 2 + (k + 0.5) * (len / nM), 1.0, -4.1, 2.2, 2.2, 1.2, { color: stoneB, kind: KIND.STONE, collide: false })
    b.pop()
    anchors.segment([p.x, gy + WH + 0.5, p.z], [q.x, gy + WH + 0.5, q.z], 3)
  }
  for (let i = 0; i < NW; i += 5) {
    const p = wpts[i]
    if (angDiff(p.th, gateTh) < 0.34) continue
    const gy = topY(p.x, p.z)
    b.cylinder(p.x, gy - 2, p.z, 10.5, 9, WH + 16, 12, { color: stone, kind: KIND.STONE, aoLow: 0.5, jitter: 0.04 })
    b.cylinder(p.x, gy + WH + 4, p.z, 10.2, 10.2, 1.4, 12, { color: ochre, kind: KIND.PAINT })
    b.cylinder(p.x, gy + WH + 14, p.z, 11.6, 10, 2.0, 12, { color: wood, kind: KIND.WOOD })
    b.cylinder(p.x, gy + WH + 16, p.z, 12.0, 0.8, 15, 12, { color: slate, kind: KIND.SHINGLE, jitter: 0.05 })
    b.cylinder(p.x, gy + WH + 31, p.z, 0.5, 0.2, 5, 5, { color: gold, kind: KIND.GOLD, collide: false })
    b.sphere(p.x, gy + WH + 36.4, p.z, 0.9, 1.1, 0.9, 6, 4, { color: gold, kind: KIND.GOLD, collide: false })
    const ox = Math.cos(p.th), oz = Math.sin(p.th)
    b.box(p.x + ox * 9.2, gy + WH + 9, p.z + oz * 9.2, 0.5, 4.5, 2.0, { color: glowWin, glow: 1.3, collide: false })
    shield(p.x + ox * 9.6, gy + 11, p.z + oz * 9.6, ox, oz, 2.0, i)
    anchors.cylinder(p.x, gy - 2, p.z, 10, WH + 34)
    anchors.point(p.x, gy + WH + 36, p.z, 2)
  }
  // gatehouse straddling the bridge landing
  {
    const gy = Math.max(topY(gateP.x, gateP.z), gateP.y - 3)
    b.push(gateP.x, gy, gateP.z, gateYaw)
    const off = 27
    for (const sgn of [-1, 1]) {
      // local +x runs along the gate line; the bridge runs along local z... (gateYaw uses tangent as +x), so towers sit at +-z
      b.box(0, 24, sgn * off, 18, 48, 20, { color: stone, kind: KIND.STONE, aoLow: 0.5, jitter: 0.03 })
      b.box(0, 49, sgn * off, 22, 2.4, 24, { color: wood, kind: KIND.WOOD })
      b.box(0, 21, sgn * off, 19, 1.6, 21, { color: ochre, kind: KIND.PAINT })
      b.box(0, 38, sgn * off, 19, 1.6, 21, { color: ochre, kind: KIND.PAINT })
      roofFrustumLocal(b, 0, 50.2, sgn * off, 24, 6, 14, { color: slate, kind: KIND.SHINGLE, jitter: 0.04 })
      for (const hx of [-1, 1]) shield(hx * 9.6, 14, sgn * off - sgn * 0, hx, 0, 2.2, hx + sgn)
      b.box(0, 30, sgn * (off - 10.1), 5, 6, 0.4, { color: glowWin, glow: 1.4, collide: false })
      b.cylinder(0, 64, sgn * off, 0.5, 0.2, 6, 5, { color: gold, kind: KIND.GOLD, collide: false })
      for (const [fx, fz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) finial(fx * 11.2, 49.4, sgn * off + fz * 11.2, Math.atan2(fx, fz) + Math.PI / 2, 1.3)
      b.box(0, 43.5, sgn * (off - 10.4), 12, 1.2, 0.6, { color: gold, kind: KIND.GOLD, collide: false })
    }
    // lintel with carved timber gable and gold boss
    b.box(0, 40, 0, 12, 7, 2 * (off - 10), { color: wood, kind: KIND.WOOD, jitter: 0.04 })
    b.box(0, 45, 0, 8, 3, 2 * (off - 10) + 4, { color: woodD, kind: KIND.WOOD })
    b.box(0, 36.3, 0, 12.4, 0.8, 2 * (off - 10) + 0.8, { color: ochre, kind: KIND.PAINT })
    b.rod([0, 38, -13], [0.0 + 0.8, 38, -13], 3.4, 3.4, 12, { color: gold, kind: KIND.GOLD, collide: false })
    b.pop()
    // helper boxes in world coordinates for the two towers' anchors
    const cs = Math.cos(gateYaw), sn = Math.sin(gateYaw)
    for (const sgn of [-1, 1]) {
      const lx = 0, lz = sgn * off
      anchors.box(gateP.x + lx * cs + lz * sn, gy + 24, gateP.z - lx * sn + lz * cs, 18, 48, 20, gateYaw)
      anchors.point(gateP.x + lz * sn, gy + 64, gateP.z + lz * cs, 2)
    }
    anchors.box(gateP.x, gy + 42, gateP.z, 12, 7, 34, gateYaw)
  }

  // ---------------- inner buildings: Heimdall's hall and watch-houses ----------------
  const longhouse = (x, z, yaw, w, d, h, roofCol) => {
    const gy = topY(x, z)
    b.push(x, gy, z, yaw)
    b.box(0, 2.2, 0, w + 3, 4.4, d + 3, { color: stoneB, kind: KIND.STONE, aoLow: 0.5 })
    b.box(0, 4.4 + h / 2, 0, w, h, d, { color: wood, kind: KIND.WOOD, aoLow: 0.5, jitter: 0.05 })
    for (let i = -Math.floor(d / 10); i <= Math.floor(d / 10); i++) for (const sx of [-1, 1]) b.box(sx * (w / 2 + 0.2), 4.4 + h / 2, i * 8, 0.7, h, 0.7, { color: ochre, kind: KIND.PAINT, collide: false })
    b.gableRoof(0, 4.4 + h, 0, w, d, w * 0.5, { color: roofCol, kind: KIND.SHINGLE, jitter: 0.04 }, { overhang: 2.2, endOverhang: 2.6, gableStyle: { color: woodD, kind: KIND.WOOD } })
    for (const sz of [-1, 1]) finial(0, 4.4 + h + w * 0.5 + 0.2, sz * (d / 2 + 2.2), sz > 0 ? 0 : Math.PI, 1.5)
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) b.box(sx * (w / 2 + 0.05), 4.4 + h * 0.55, (i - 1) * 12, 0.4, 3.2, 3.0, { color: glowWin, glow: 1.2, collide: false })
    b.pop()
    const cs = Math.cos(yaw), sn = Math.sin(yaw)
    anchors.box(x, gy + 4.4 + h / 2, z, w, h + 4.4, d, yaw)
    anchors.point(x, gy + 4.4 + h + w * 0.5 + 4, z, 2)
    void cs; void sn
  }
  longhouse(cx + 62, cz + 40, 0.5, 18, 54, 12, shingleW)
  longhouse(cx - 66, cz + 10, -0.35, 16, 40, 11, slate)
  longhouse(cx - 12, cz + 76, 0.15, 15, 34, 10, shingleW)
  // gold-capped standing stones and banners along the approach
  for (let i = 0; i < 6; i++) {
    const th = gateTh + (i - 2.5) * 0.12
    const rr = 90
    const x = cx + Math.cos(th) * rr, z = cz + Math.sin(th) * rr, gy = topY(x, z)
    b.box(x, gy + 5, z, 3, 10, 1.6, { color: '#7a7466', kind: KIND.ROCK, aoLow: 0.5, collide: true })
    b.box(x, gy + 10.5, z, 3.2, 1.2, 1.8, { color: gold, kind: KIND.GOLD, collide: false })
    b.box(x, gy + 5.5, z + 0.9, 1.6, 6, 0.2, { color: lin('#d9c070'), glow: 0.8, kind: KIND.RUNE, collide: false })
    anchors.cylinder(x, gy, z, 1.6, 11)
  }
  ctx.addBuilder(b, { material: 'world' })

  // ---------------- a cloth banner set (foliage material sways it) ----------------
  const bn = ctx.builder('himinbjorg-banners', { collide: false })
  const bannerCols = [ochre, '#2f4a6a', '#d8c9a0', '#3f6b4f']
  for (let i = 0; i < 10; i++) {
    const th = (i / 10) * Math.PI * 2 + 0.2
    const x = cx + Math.cos(th) * (wallR(th) - 6), z = cz + Math.sin(th) * (wallR(th) - 6)
    if (angDiff(th, gateTh) < 0.3) continue
    const gy = topY(x, z) + WH
    bn.cylinder(x, gy, z, 0.35, 0.25, 22, 5, { color: woodD, kind: KIND.WOOD, collide: false })
    bn.quad([x, gy + 20, z], [x, gy + 9, z], [x + Math.cos(th + 1.57) * 6, gy + 9.6, z + Math.sin(th + 1.57) * 6], [x + Math.cos(th + 1.57) * 6, gy + 20, z + Math.sin(th + 1.57) * 6], { color: bannerCols[i % 4], kind: KIND.CLOTH, collide: false })
    bn.quad([x, gy + 20, z], [x + Math.cos(th + 1.57) * 6, gy + 20, z + Math.sin(th + 1.57) * 6, ], [x + Math.cos(th + 1.57) * 6, gy + 9.6, z + Math.sin(th + 1.57) * 6], [x, gy + 9, z], { color: bannerCols[i % 4], kind: KIND.CLOTH, collide: false })
    anchors.point(x, gy + 22, z, 1.5)
  }
  ctx.addBuilder(bn, { material: 'foliage', castShadow: false })

  // ---------------- views ----------------
  ctx.layout.VIEWS.himinbjorg = [[cx - 330, y0 + 150, cz - 420], [cx, y0 + 80, cz]]
  ctx.layout.VIEWS.himinbjorgGate = [gateP.clone().addScaledVector(gateT, -75).add(new V3(0, 14, 0)).toArray(), gateP.clone().addScaledVector(gateT, 40).add(new V3(0, 34, 0)).toArray()]
  ctx.layout.VIEWS.himinbjorgTop = [[cx + 40, y0 + 200, cz - 70], [cx, y0 + 180, cz - 8]]
  void rng
}

// roof frustum in local space (gate towers): same helper as above but self-contained
function roofFrustumLocal(b, x, y, z, w0, w1, h, style) {
  const P = (sx, sz, top) => [x + sx * (top ? w1 : w0) / 2, top ? y + h : y, z + sz * (top ? w1 : w0) / 2]
  b.quad(P(-1, 1, 0), P(1, 1, 0), P(1, 1, 1), P(-1, 1, 1), style)
  b.quad(P(1, 1, 0), P(1, -1, 0), P(1, -1, 1), P(1, 1, 1), style)
  b.quad(P(1, -1, 0), P(-1, -1, 0), P(-1, -1, 1), P(1, -1, 1), style)
  b.quad(P(-1, -1, 0), P(-1, 1, 0), P(-1, 1, 1), P(-1, -1, 1), style)
  b.quad([x - w1 / 2, y + h, z + w1 / 2], [x + w1 / 2, y + h, z + w1 / 2], [x + w1 / 2, y + h, z - w1 / 2], [x - w1 / 2, y + h, z - w1 / 2], style)
}
