// The floating isles of Asgard and the giant chains that bind them to the citadel.
// Every isle: a turf/rock top, a layered rocky bowl tapering into hanging spikes, roots and falls,
// plus a hand-designed feature (stone circle, forge, longhouse, watchtower, sky longship ...).
import * as THREE from 'three'
import { ISLES, CHAINS, ISLAND, islandRadius } from './layout.js'
import { KIND } from '../render/materials.js'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { Noise } from '../core/noise.js'
import { smoothstep, clamp, lerp } from '../core/math.js'

const ss = smoothstep
const pmod = (a, n) => ((a % n) + n) % n
const TAU = Math.PI * 2
const lin = (hex) => new THREE.Color(hex)
const mix = (a, b, t) => a.clone().lerp(b, t)

// ---------------------------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------------------------
const C = {
  lime: '#cdb89a', sand: '#b9a07c', sandD: '#9a8466', timber: '#4a3426', timberD: '#3a2a20', timberL: '#6a4a32',
  ochre: '#8e3b24', verd: '#5f8f7a', gold: '#d4a447', goldD: '#a8802f', slate: '#4d5a6e', shingle: '#5a4632', turf: '#5b6b2f',
  iron: '#2c2d33', ironL: '#4a4b54', cream: '#d9c9a3', blue: '#35527a', red: '#a3382a', ember: '#ff7a2a', rune: '#7fd8ff',
}
const rockCols = ['#9a8672', '#8a7a68', '#a08c74', '#7c6c5c', '#6a5e54'].map(lin)
const STRATA = ['#b9a285', '#8a7662', '#cdb894', '#5f5249', '#a88b69', '#9a6a4e', '#4f4640', '#d0bd9a', '#7d6a58'].map(lin)
const rockDeep = lin('#3d3a48'), rockMid = lin('#625448'), mossC = lin('#566a2c'), turfA = lin('#5d6b2c'), turfB = lin('#7c8036'), turfC = lin('#4a6a2a')

// ---------------------------------------------------------------------------------------------
// Per-isle configuration (silhouette, palette, underside kind)
// ---------------------------------------------------------------------------------------------
const CFG = {
  rune: { bowl: 0.8, spikes: [{ ox: 0.05, oz: 0.0, len: 3.1, rad: 0.42, lean: [0.2, 0.1] }, { ox: -0.3, oz: 0.25, len: 1.5, rad: 0.2, lean: [-0.1, 0.2] }], crystals: 14, roots: 5, hill: 1.6 },
  smithy: { bowl: 0.75, spikes: [{ ox: -0.3, oz: 0.0, len: 2.1, rad: 0.36, lean: [-0.2, 0.1] }, { ox: 0.32, oz: 0.12, len: 3.0, rad: 0.3, lean: [0.15, -0.1] }], hill: 1.2, ember: true, turfy: 0.15, roots: 3 },
  shards: { bowl: 0.6, spikes: [{ ox: 0, oz: 0, len: 3.6, rad: 0.4, lean: [0.1, 0.1] }, { ox: 0.3, oz: -0.2, len: 2.6, rad: 0.22, lean: [0.3, 0.0] }, { ox: -0.25, oz: 0.3, len: 2.9, rad: 0.2, lean: [-0.3, 0.1] }], hill: 3.2, turfy: 0.0, crystals: 22 },
  meadow: { bowl: 0.62, spikes: [{ ox: 0.05, oz: 0, len: 1.9, rad: 0.5, lean: [0.1, 0.0] }, { ox: -0.4, oz: 0.2, len: 1.1, rad: 0.25, lean: [-0.1, 0.1] }], hill: 3.6, roots: 12, wrap: true },
  watch: { bowl: 1.1, spikes: [{ ox: 0, oz: 0, len: 4.6, rad: 0.5, lean: [0.1, -0.1] }], hill: 1.0, turfy: 0.3, roots: 3 },
  falls: { bowl: 0.55, spikes: [{ ox: -0.3, oz: 0.0, len: 1.6, rad: 0.3, lean: [0, 0] }, { ox: 0.25, oz: 0.25, len: 2.1, rad: 0.33, lean: [0.1, 0] }, { ox: 0.1, oz: -0.4, len: 1.2, rad: 0.2, lean: [0, -0.1] }], hill: 2.2, roots: 6 },
  raven: { bowl: 1.6, spikes: [{ ox: 0, oz: 0, len: 6.0, rad: 0.42, lean: [-0.15, 0.1] }], hill: 1.0, turfy: 0.0 },
  urd: { bowl: 0.7, spikes: [{ ox: 0.0, oz: 0.0, len: 2.4, rad: 0.45, lean: [0.1, 0.2] }, { ox: 0.3, oz: -0.2, len: 1.4, rad: 0.22, lean: [0.2, 0] }], hill: 1.4, roots: 10, glowDrips: true },
  mimir: { bowl: 0.8, spikes: [{ ox: -0.2, oz: 0, len: 2.6, rad: 0.3, lean: [-0.1, 0.1] }, { ox: 0.3, oz: 0.1, len: 2.0, rad: 0.28, lean: [0.1, 0] }], hill: 2.0, roots: 12, turfy: 0.4 },
  perch: { bowl: 1.5, spikes: [{ ox: 0, oz: 0, len: 5.0, rad: 0.45, lean: [0.1, 0.1] }], hill: 0.6, turfy: 0.0 },
  long: { bowl: 0.55, spikes: [{ ox: -0.5, oz: 0, len: 1.1, rad: 0.3, lean: [0, 0] }, { ox: 0.0, oz: 0, len: 1.6, rad: 0.28, lean: [0, 0] }, { ox: 0.5, oz: 0, len: 0.9, rad: 0.24, lean: [0, 0] }], hill: 4.0, stretch: [0.6, 1.45, 0.62], roots: 5 },
  arch: { bowl: 0.8, spikes: [{ ox: -0.15, oz: 0, len: 2.6, rad: 0.36, lean: [0, 0.1] }, { ox: 0.35, oz: 0.1, len: 1.7, rad: 0.2, lean: [0.2, 0] }], hill: 2.0, turfy: 0.2, rockArch: true },
  anvil: { bowl: 0.9, spikes: [{ ox: 0, oz: 0, len: 3.2, rad: 0.5, lean: [0, 0] }, { ox: 0.3, oz: 0.25, len: 1.6, rad: 0.2, lean: [0.2, 0.1] }], hill: 2.5, turfy: 0.0, dark: true },
  ship: { bowl: 0.6, spikes: [{ ox: 0.0, oz: 0, len: 2.4, rad: 0.42, lean: [0.1, 0.1] }, { ox: -0.4, oz: 0.2, len: 1.2, rad: 0.2, lean: [0, 0] }], hill: 2.0, roots: 4 },
  twins: { bowl: 0.8, spikes: [{ ox: -0.35, oz: 0, len: 3.4, rad: 0.3, lean: [-0.1, 0] }, { ox: 0.35, oz: 0.05, len: 2.6, rad: 0.3, lean: [0.1, 0] }], hill: 1.6, turfy: 0.3, roots: 4 },
}

// ---------------------------------------------------------------------------------------------
// Generic surfaces
// ---------------------------------------------------------------------------------------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3()

// A closed ring-lofted surface: u around (counter-clockwise from above), v along. normals outward.
// center(v) -> [x,y,z]; radius(i, v, th) -> r (or [r, dy]); shade(i, v, p, nrm) -> {r,g,b,kind,ao,glow,rough}
function ringSurface(b, { A, V, center, radius, shade, collide = true, up = false }) {
  const cols = A + 1
  const P = new Float32Array(cols * (V + 1) * 3)
  const Cn = []
  for (let j = 0; j <= V; j++) {
    const v = j / V, c = center(v)
    Cn.push(c)
    for (let i = 0; i <= A; i++) {
      const th = (i % A) / A * TAU
      const rr = radius(i % A, v, th)
      const r = Array.isArray(rr) ? rr[0] : rr, dy = Array.isArray(rr) ? rr[1] : 0
      const k = (j * cols + i) * 3
      P[k] = c[0] + Math.cos(th) * r; P[k + 1] = c[1] + dy; P[k + 2] = c[2] + Math.sin(th) * r
    }
  }
  const sgn = up ? -1 : 1
  gridT(b, A, V, (i, j) => {
    const k = (j * cols + i) * 3
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1
    const j0 = Math.max(0, j - 1), j1 = Math.min(V, j + 1)
    const ka = (j * cols + i0) * 3, kb = (j * cols + i1) * 3, kc = (j0 * cols + i) * 3, kd = (j1 * cols + i) * 3
    _a.set(P[kb] - P[ka], P[kb + 1] - P[ka + 1], P[kb + 2] - P[ka + 2])
    _b.set(P[kd] - P[kc], P[kd + 1] - P[kc + 1], P[kd + 2] - P[kc + 2])
    _n.crossVectors(_a, _b)
    if (_n.lengthSq() < 1e-10) _n.set(0, -sgn, 0)
    _n.normalize().multiplyScalar(sgn)
    const s = shade(i % A, j / V, [P[k], P[k + 1], P[k + 2]], _n)
    return { x: P[k], y: P[k + 1], z: P[k + 2], nx: _n.x, ny: _n.y, nz: _n.z, r: s.r, g: s.g, b: s.b, kind: s.kind, ao: s.ao, glow: s.glow || 0, rough: s.rough }
  }, { collide, style: {} })
  return P
}

const _col = new THREE.Color()
const _p = new THREE.Vector3(), _q = new THREE.Vector3()
// GeoBuilder.grid ignores the transform stack, so bake it here
function gridT(b, nx, nz, fn, opts) {
  const m = b.matrix, nm = b.normalStack[b.normalStack.length - 1]
  return b.grid(nx, nz, (i, j) => {
    const v = fn(i, j)
    _p.set(v.x, v.y, v.z).applyMatrix4(m)
    _q.set(v.nx, v.ny, v.nz).applyMatrix3(nm).normalize()
    v.x = _p.x; v.y = _p.y; v.z = _p.z; v.nx = _q.x; v.ny = _q.y; v.nz = _q.z
    return v
  }, opts)
}
const out = (c, kind, ao = 1, rough = 0.9, glow = 0) => ({ r: c.r, g: c.g, b: c.b, kind, ao, rough, glow })

// ---------------------------------------------------------------------------------------------
// Isle model
// ---------------------------------------------------------------------------------------------
class Isle {
  constructor(def) {
    Object.assign(this, def)
    this.cfg = CFG[def.id] || {}
    this.N = new Noise('isle-' + def.id)
    this.stretch = this.cfg.stretch || null
  }
  rr(th) {
    const c = Math.cos(th), s = Math.sin(th), N = this.N
    let f = 1 + 0.1 * N.n2(c * 1.3 + 3, s * 1.3) + 0.045 * N.n2(c * 3.3 + 9, s * 3.3 - 4)
    let R = this.r * f
    if (this.stretch) {
      const [ang, ka, kb] = this.stretch
      const a = this.r * ka, bb = this.r * kb, phi = th - ang
      R = (a * bb / Math.hypot(bb * Math.cos(phi), a * Math.sin(phi))) * f
    }
    return R
  }
  // height of the top surface at world (x,z)
  ground(x, z) {
    const lx = x - this.x, lz = z - this.z, d = Math.hypot(lx, lz), th = Math.atan2(lz, lx)
    const R = this.rr(th), u = d / R
    const N = this.N, cf = this.cfg
    const amp = cf.hill ?? 2
    let h = this.top
    h += amp * (0.55 * N.fbm2(lx * 0.02 + 5, lz * 0.02, 3) + 0.25 * N.n2(lx * 0.07, lz * 0.07 + 3)) * (1 - ss(0.62, 0.95, u)) * ss(0.1, 0.5, u)
    if (cf.shape) h += cf.shape(this, lx, lz, u, th)
    h += 0.8 * ss(0.62, 0.86, u) * (1 - ss(0.9, 1.0, u)) // a low rim bank
    h -= 2.6 * Math.pow(ss(0.9, 1.0, u), 1.4)
    return h
  }
  rimPoint(th, inset = 1) { const R = this.rr(th) * inset; return [this.x + Math.cos(th) * R, this.z + Math.sin(th) * R] }
}

// ---------------------------------------------------------------------------------------------
// Water materials: lakes/pools and waterfall ribbons
// ---------------------------------------------------------------------------------------------
function lakeMaterial({ deep = '#1d3f58', shallow = '#3f8a96', glow = null, glowAmt = 0, cx = 0, cz = 0, rad = 30 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uDeep: { value: lin(deep) }, uShallow: { value: lin(shallow) }, uGlowCol: { value: lin(glow || '#000000') }, uGlowAmt: { value: glowAmt }, uPool: { value: new THREE.Vector3(cx, cz, rad) } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${SKY_GLSL}
      uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uGlowCol; uniform float uGlowAmt; uniform vec3 uPool;
      varying vec3 vWp;
      void main() {
        vec3 V = normalize(cameraPosition - vWp);
        vec2 p = vWp.xz; float t = uTime;
        float e = 0.22;
        vec2 g = vec2(vnoise2(p * 0.12 + vec2(t * 0.05, t * 0.03)) - vnoise2(p * 0.12 + vec2(7.0 - t * 0.04, t * 0.04)),
                      vnoise2(p * 0.3 + vec2(-t * 0.07, 3.0)) - vnoise2(p * 0.3 + vec2(11.0, t * 0.06)));
        vec3 n = normalize(vec3(g.x * e, 1.0, g.y * e));
        float fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
        vec3 R = reflect(-V, n); R.y = abs(R.y);
        vec3 refl = skyColor(R);
        float dpt = 0.5 + 0.5 * vnoise2(p * 0.12);
        vec3 col = mix(uDeep, uShallow, dpt * 0.6);
        float d = length(p - uPool.xy) / uPool.z;
        float gl = uGlowAmt * (1.0 - smoothstep(0.0, 1.05, d)) * (0.75 + 0.25 * sin(t * 1.3 + d * 7.0) + 0.2 * vnoise2(p * 0.3 + t * 0.2));
        col = col + uGlowCol * gl;
        col = mix(col, refl, fr);
        col = atmosphere(col, vWp, cameraPosition);
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
}

function fallMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vWp; varying vec3 vC;
      void main() { vC = color; vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${SKY_GLSL}
      varying vec3 vWp; varying vec3 vC;
      void main() {
        float u = vC.x, v = vC.y, w = vC.z;
        float edge = smoothstep(0.0, 0.22, u) * smoothstep(1.0, 0.78, u);
        float s1 = vnoise2(vec2(u * w * 0.8, vWp.y * 0.07 + uTime * 2.6));
        float s2 = vnoise2(vec2(u * w * 2.1 + 5.0, vWp.y * 0.16 + uTime * 3.9));
        float streak = 0.25 + 0.75 * (s1 * 0.6 + s2 * 0.5);
        float a = edge * streak * smoothstep(0.0, 0.04, v) * (1.0 - smoothstep(0.55, 1.0, v) * 0.85);
        vec3 col = mix(vec3(0.55, 0.72, 0.85), vec3(1.0, 0.97, 0.92), streak * 0.8 + 0.2 * (1.0 - v));
        col = atmosphere(col, vWp, cameraPosition);
        gl_FragColor = vec4(col, a * 0.82);
      }`,
  })
}

// ---------------------------------------------------------------------------------------------
// Shared drawing context: a stack of local frames over several builders
// ---------------------------------------------------------------------------------------------
function makeG(ctx) {
  const G = {
    ctx,
    S: ctx.builder('isles-solid'),
    T: ctx.builder('isles-trim', { collide: false }),
    F: ctx.builder('isles-foliage', { collide: false }),
    Wt: ctx.builder('isles-water', { collide: false }),
    Fl: ctx.builder('isles-falls', { collide: false }),
    o: { x: 0, y: 0, z: 0, yaw: 0, s: 1 },
    stack: [],
    rng: null,
  }
  const all = () => [G.S, G.T, G.F, G.Wt, G.Fl]
  G.place = (x, y, z, yaw, fn, sc = 1) => {
    for (const b of all()) b.push(x, y, z, yaw, 0, 0, sc, sc, sc)
    const o = G.o, c = Math.cos(o.yaw), s = Math.sin(o.yaw)
    G.stack.push(o)
    G.o = { x: o.x + (x * c + z * s) * o.s, y: o.y + y * o.s, z: o.z + (-x * s + z * c) * o.s, yaw: o.yaw + yaw, s: o.s * sc }
    fn()
    G.o = G.stack.pop()
    for (const b of all()) b.pop()
  }
  // local -> world
  G.w = (lx, ly, lz) => {
    const o = G.o, c = Math.cos(o.yaw), s = Math.sin(o.yaw)
    return [o.x + (lx * c + lz * s) * o.s, o.y + ly * o.s, o.z + (-lx * s + lz * c) * o.s]
  }
  G.abox = (lx, ly, lz, w, h, d, yaw = 0) => { const p = G.w(lx, ly, lz), k = G.o.s; ctx.anchors.box(p[0], p[1], p[2], w * k, h * k, d * k, G.o.yaw + yaw) }
  G.acyl = (lx, ly0, lz, r, h) => { const p = G.w(lx, ly0, lz), k = G.o.s; ctx.anchors.cylinder(p[0], p[1], p[2], r * k, h * k) }
  G.aseg = (a, b, r = 0.8) => ctx.anchors.segment(G.w(...a), G.w(...b), r * G.o.s)
  G.apath = (pts, r = 0.8) => ctx.anchors.path(pts.map((p) => G.w(...p)), r * G.o.s)
  G.apt = (lx, ly, lz, r = 1.2) => { const p = G.w(lx, ly, lz); ctx.anchors.point(p[0], p[1], p[2], r) }
  G.poi = (type, lx, ly, lz, extra = {}) => { const p = G.w(lx, ly, lz); ctx.pois.push({ type, x: p[0], y: p[1], z: p[2], ...extra }) }
  return G
}

// ---------------------------------------------------------------------------------------------
// Structure vocabulary
// ---------------------------------------------------------------------------------------------
const st = (color, kind = KIND.STONE, extra = {}) => ({ color, kind, ...extra })

// A roof with swept-up ends and curved ridgeline (ridge along z). Eaves at y, ridge at y+h.
function curvedRoof(b, cx, y, cz, w, d, h, style, { overhang = 0.9, lift = 1.8, under = null, n = 8 } = {}) {
  const hw = w / 2 + overhang, hd = d / 2 + overhang
  const slope = h / (w / 2)
  const yEave = y - overhang * slope
  const prof = (s) => Math.pow(Math.abs(s), 2.6) * lift
  for (let k = 0; k < n; k++) {
    const s0 = 1 - (2 * k) / n, s1 = 1 - (2 * (k + 1)) / n
    const z0 = cz + s0 * hd, z1 = cz + s1 * hd
    const e0 = yEave + prof(s0) * 0.8, e1 = yEave + prof(s1) * 0.8, r0 = y + h + prof(s0), r1 = y + h + prof(s1)
    b.quad([cx - hw, e0, z0], [cx, r0, z0], [cx, r1, z1], [cx - hw, e1, z1], style)
    b.quad([cx + hw, e1, z1], [cx, r1, z1], [cx, r0, z0], [cx + hw, e0, z0], style)
    if (under) {
      const t = 0.35
      b.quad([cx - hw, e1 - t, z1], [cx, r1 - t, z1], [cx, r0 - t, z0], [cx - hw, e0 - t, z0], under)
      b.quad([cx + hw, e0 - t, z0], [cx, r0 - t, z0], [cx, r1 - t, z1], [cx + hw, e1 - t, z1], under)
    }
  }
  return { ridgeY: (z) => y + h + prof((z - cz) / hd), hd, hw, yEave }
}

// crossed gable finials ending in carved dragon heads (in the x-y plane at z)
function gableFinial(T, x, y, z, s, dirZ, style, gold) {
  for (const sx of [-1, 1]) {
    const a = [x - sx * 0.2 * s, y - 0.2 * s, z], bb = [x + sx * 2.1 * s, y + 3.6 * s, z + dirZ * 0.4 * s]
    T.rod(a, bb, 0.2 * s, 0.1 * s, 5, style)
    // dragon head: snout pointing outward and slightly down
    const hd = [bb[0] + sx * 0.5 * s, bb[1] + 0.3 * s, bb[2]]
    T.rod(bb, hd, 0.2 * s, 0.14 * s, 5, style)
    T.rod(hd, [hd[0] + sx * 0.7 * s, hd[1] - 0.2 * s, hd[2]], 0.14 * s, 0.05 * s, 5, style)
    T.sphere(hd[0], hd[1] + 0.05 * s, hd[2] + dirZ * 0.12 * s, 0.1 * s, 0.1 * s, 0.1 * s, 5, 4, { color: gold, kind: KIND.GOLD, glow: 0.3 })
  }
  T.rod([x, y - 0.4 * s, z], [x, y + 2.3 * s, z], 0.16 * s, 0.07 * s, 5, style)
}

// A Viking longhouse: plinth, timber walls with posts, curved shingled roof, crossed finials, shields.
function longhouse(G, { len = 30, wid = 12, wallH = 5, roofH = 7, roof = C.shingle, roofKind = KIND.SHINGLE, wall = C.timberD, post = C.timber, door = true, shields = true, anchorsOn = true, lift = 2 } = {}) {
  const { S, T } = G
  const hl = len / 2, hw = wid / 2
  S.box(0, 0.7, 0, wid + 1.2, 1.4, len + 1.2, { color: C.sandD, kind: KIND.STONE, aoLow: 0.5, jitter: 0.06 })
  S.box(0, 1.4 + wallH / 2, 0, wid, wallH, len, { color: wall, kind: KIND.WOOD, aoLow: 0.55, jitter: 0.06 })
  // horizontal tie beams + vertical posts
  T.box(0, 1.4 + wallH, 0, wid + 0.4, 0.5, len + 0.4, { color: post, kind: KIND.WOOD })
  T.box(0, 1.5, 0, wid + 0.3, 0.45, len + 0.3, { color: post, kind: KIND.WOOD })
  const np = Math.max(2, Math.round(len / 3.2))
  for (let i = 0; i <= np; i++) {
    const z = -hl + (len * i) / np
    for (const sx of [-1, 1]) T.box(sx * (hw + 0.1), 1.4 + wallH / 2, z, 0.5, wallH, 0.5, { color: post, kind: KIND.WOOD, jitter: 0.1 })
  }
  for (const sz of [-1, 1]) for (let i = 0; i <= 3; i++) T.box(-hw + (wid * i) / 3, 1.4 + wallH / 2, sz * (hl + 0.1), 0.5, wallH, 0.5, { color: post, kind: KIND.WOOD })
  // windows at dusk
  for (let i = 0; i < np; i++) {
    const z = -hl + (len * (i + 0.5)) / np
    for (const sx of [-1, 1]) T.box(sx * (hw + 0.12), 1.4 + wallH * 0.62, z, 0.2, 1.1, 0.8, { color: '#ffb868', kind: KIND.PLAIN, glow: 1.6 })
  }
  const R = curvedRoof(S, 0, 1.4 + wallH, 0, wid, len, roofH, { color: roof, kind: roofKind, jitter: 0.05 }, { overhang: 1.1, lift, under: { color: C.timberD, kind: KIND.WOOD } })
  // gable boards
  for (const sz of [-1, 1]) {
    S.tri([-hw, 1.4 + wallH, sz * hl], [hw, 1.4 + wallH, sz * hl], [0, 1.4 + wallH + roofH + 0, sz * hl], { color: wall, kind: KIND.WOOD })
    S.tri([hw, 1.4 + wallH, -sz * hl], [-hw, 1.4 + wallH, -sz * hl], [0, 1.4 + wallH + roofH + 0, -sz * hl], { color: wall, kind: KIND.WOOD })
  }
  // ridge beam
  const ry = 1.4 + wallH + roofH
  const pts = []
  for (let i = 0; i <= 10; i++) { const z = -hl - 1 + ((len + 2) * i) / 10; pts.push([0, R.ridgeY(z) + 0.15, z]) }
  T.tube(pts, 0.38, 5, { color: C.timber, kind: KIND.WOOD })
  for (const sz of [-1, 1]) gableFinial(T, 0, R.ridgeY(sz * (hl + 1.1)) - 0.2, sz * (hl + 1.1), 1.0 + wid / 40, sz, { color: C.timber, kind: KIND.WOOD }, C.gold)
  // smoke louvre
  T.box(0, ry + 1.2, len * 0.12, 1.6, 1.2, 2.4, { color: C.timber, kind: KIND.WOOD })
  S.hipRoof(0, ry + 1.8, len * 0.12, 1.8, 2.6, 1.0, { color: roof, kind: roofKind }, { overhang: 0.3 })
  // doors
  if (door) {
    for (const sz of [-1, 1]) {
      T.box(0, 1.4 + 1.9, sz * (hl + 0.15), 3.2, 3.8, 0.35, { color: C.timberL, kind: KIND.WOOD })
      T.box(0, 1.4 + 2.0, sz * (hl + 0.22), 2.4, 3.4, 0.25, { color: '#2a1a12', kind: KIND.WOOD, glow: 0.15 })
      T.box(-1.8, 1.4 + 2.0, sz * (hl + 0.3), 0.35, 4.4, 0.35, { color: C.gold, kind: KIND.GOLD })
      T.box(1.8, 1.4 + 2.0, sz * (hl + 0.3), 0.35, 4.4, 0.35, { color: C.gold, kind: KIND.GOLD })
      T.box(0, 1.4 + 4.0, sz * (hl + 0.3), 4.0, 0.35, 0.35, { color: C.gold, kind: KIND.GOLD })
    }
    S.box(0, 0.25, hl + 2.2, 4.5, 0.5, 3.2, { color: C.sand, kind: KIND.STONE })
    S.box(0, 0.25, -hl - 2.2, 4.5, 0.5, 3.2, { color: C.sand, kind: KIND.STONE })
  }
  if (shields) {
    const cols = [C.ochre, C.gold, C.blue, C.cream, C.red]
    const ns = Math.max(4, Math.round(len / 2.2))
    for (let i = 0; i < ns; i++) {
      const z = -hl + 1.2 + ((len - 2.4) * i) / (ns - 1)
      for (const sx of [-1, 1]) {
        const c = cols[(i + (sx > 0 ? 2 : 0)) % cols.length]
        T.rod([sx * (hw + 0.45), 1.4 + wallH * 0.38, z], [sx * (hw + 0.7), 1.4 + wallH * 0.38, z], 0.78, 0.78, 9, { color: c, kind: c === C.gold ? KIND.GOLD : KIND.PAINT }, { capTop: true, capBottom: true })
      }
    }
  }
  if (anchorsOn) {
    G.abox(0, 1.4 + wallH / 2, 0, wid + 1, wallH + 3, len + 1)
    G.aseg([0, ry + 1, -hl - 1], [0, ry + 1, hl + 1], 1.0)
    G.apt(0, ry + 5.5, hl + 1.1, 1.5); G.apt(0, ry + 5.5, -hl - 1.1, 1.5)
  }
  return { top: ry + 2 }
}

// A tall tapered runestone with carved glowing runes on its front face (+z).
function runestone(G, { h = 12, w = 3.2, t = 1.5, glow = 1.4, col = '#a39784', yaw = 0, lean = 0, rng }) {
  const { S, T } = G
  G.place(0, 0, 0, yaw, () => {
    const r = rng
    const top = [-w * 0.5, -t * 0.4], pts = []
    // an irregular tapering slab
    const poly = [[-w / 2, -t / 2], [w / 2, -t / 2], [w / 2 - 0.1, t / 2], [-w / 2 + 0.1, t / 2]]
    S.prism(poly, 0, h * 0.7, { color: col, kind: KIND.STONE, aoLow: 0.5, jitter: 0.05 })
    const poly2 = [[-w * 0.46, -t * 0.46], [w * 0.5 - 0.1, -t * 0.4], [w * 0.28, t * 0.45], [-w * 0.3, t * 0.4]]
    S.prism(poly2, h * 0.7 - 0.05, h * 0.96, { color: col, kind: KIND.STONE, jitter: 0.05 })
    S.tri([-w * 0.3, h * 0.96, t * 0.4], [w * 0.28, h * 0.96, t * 0.45], [w * 0.0, h * 1.0 + 0.5, 0.3], { color: col, kind: KIND.STONE })
    S.tri([w * 0.5 - 0.1, h * 0.96, -t * 0.4], [-w * 0.46, h * 0.96, -t * 0.46], [w * 0.0, h * 1.0 + 0.5, 0.3], { color: col, kind: KIND.STONE })
    void top; void pts
    // runic bands
    const f = t / 2 + 0.06
    G.abox(0, h / 2, 0, w, h, t)
    T.box(0, h * 0.82, f, w * 0.62, 0.18, 0.12, { color: C.rune, kind: KIND.RUNE, glow })
    T.box(0, h * 0.28, f, w * 0.62, 0.18, 0.12, { color: C.rune, kind: KIND.RUNE, glow })
    T.box(0, h * 0.55, f, 0.2, h * 0.5, 0.12, { color: C.rune, kind: KIND.RUNE, glow })
    for (let i = 0; i < 6; i++) {
      const y = h * (0.32 + 0.09 * i)
      const s = r.sign()
      T.beam([-0.5 * w * 0.3, y, f + 0.03], [0.5 * w * 0.3, y + s * 0.35 + 0.2, f + 0.03], 0.16, 0.12, { color: C.rune, kind: KIND.RUNE, glow })
      T.beam([0, y + 0.1, f + 0.03], [(r.next() - 0.5) * w * 0.5, y + 0.55, f + 0.03], 0.14, 0.1, { color: C.rune, kind: KIND.RUNE, glow })
    }
  })
}

// Dragon/serpent head carved on a post, pointing +x
function dragonHead(T, x, y, z, s, style, gold = C.gold) {
  T.rod([x, y, z], [x + 1.4 * s, y + 0.5 * s, z], 0.38 * s, 0.3 * s, 6, style)
  T.rod([x + 1.3 * s, y + 0.5 * s, z], [x + 2.4 * s, y + 0.3 * s, z], 0.3 * s, 0.1 * s, 6, style)
  T.rod([x + 1.0 * s, y + 0.75 * s, z - 0.15 * s], [x + 0.2 * s, y + 1.8 * s, z - 0.2 * s], 0.1 * s, 0.03 * s, 4, style)
  T.rod([x + 1.0 * s, y + 0.75 * s, z + 0.15 * s], [x + 0.2 * s, y + 1.8 * s, z + 0.2 * s], 0.1 * s, 0.03 * s, 4, style)
  T.sphere(x + 1.35 * s, y + 0.75 * s, z - 0.2 * s, 0.1 * s, 0.1 * s, 0.1 * s, 5, 4, { color: gold, kind: KIND.GOLD, glow: 0.8 })
  T.sphere(x + 1.35 * s, y + 0.75 * s, z + 0.2 * s, 0.1 * s, 0.1 * s, 0.1 * s, 5, 4, { color: gold, kind: KIND.GOLD, glow: 0.8 })
}

// Tiered stave-church tower in the manner of Borgund and Heddal: a stone plinth, steep overlapping shingle
// roofs that dwarf the walls, gallery skirts, gable ridges with dragon heads, and a gold-vaned spire.
function staveTower(G, { w = 14, tiers = 4, tierH = 9, taper = 0.78, roofH = 5, base = 0, wall = C.timberD, roof = C.shingle, spireH = 14, glow = 1.4, anchorsOn = true, stone = 0 } = {}) {
  const { S, T } = G
  let y = base, cw = w
  if (stone > 8) { masonryBase(G, cw, stone, glow); y += stone + 1.4; cw -= 1 }
  else if (stone > 0) {
    S.box(0, y + stone / 2, 0, cw + 4, stone, cw + 4, { color: C.lime, kind: KIND.STONE, aoLow: 0.45, jitter: 0.05 })
    S.box(0, y + stone + 0.5, 0, cw + 2.6, 1.0, cw + 2.6, { color: C.sand, kind: KIND.STONE })
    y += stone + 1
  }
  const timber = { color: C.timber, kind: KIND.WOOD }
  for (let k = 0; k < tiers; k++) {
    const wh = tierH * (k === 0 ? 0.62 : 0.5)
    S.box(0, y + wh / 2, 0, cw, wh, cw, { color: wall, kind: KIND.WOOD, aoLow: k === 0 ? 0.5 : 0.75, jitter: 0.05 })
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) T.box(sx * cw / 2, y + wh / 2, sz * cw / 2, 0.8, wh, 0.8, timber)
    // arcaded stave gallery: a low shingled skirt roof around the tier
    const gw = cw + (k === 0 ? 5 : 3.4)
    S.hipRoof(0, y + wh * 0.5, 0, gw - 1.6, gw - 1.6, wh * 0.45, { color: roof, kind: KIND.SHINGLE, jitter: 0.05 }, { overhang: 0.8 })
    for (let i = 0; i <= 5; i++) {
      const q = -gw / 2 + 0.6 + ((gw - 1.2) * i) / 5
      for (const sg of [-1, 1]) {
        T.box(q, y + wh * 0.2, sg * (gw / 2 - 0.4), 0.3, wh * 0.4, 0.3, timber)
        T.box(sg * (gw / 2 - 0.4), y + wh * 0.2, q, 0.3, wh * 0.4, 0.3, timber)
      }
    }
    for (const sg of [-1, 1]) {
      T.box(0, y + wh * 0.72, sg * (cw / 2 + 0.1), 1.2, 1.8, 0.2, { color: '#ffb868', kind: KIND.PLAIN, glow })
      T.box(sg * (cw / 2 + 0.1), y + wh * 0.72, 0, 0.2, 1.8, 1.2, { color: '#ffb868', kind: KIND.PLAIN, glow })
    }
    // the great roof: steep, with tall eaves and a swept finial at each corner
    const rh = Math.max(roofH, cw * 0.62) * (k === tiers - 1 ? 1.25 : 1)
    S.hipRoof(0, y + wh, 0, cw, cw, rh, { color: roof, kind: KIND.SHINGLE, jitter: 0.05 }, { overhang: 1.9 })
    const e = cw / 2 + 1.9
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      T.rod([sx * e, y + wh - 0.9, sz * e], [sx * (e + 1.4), y + wh + 1.6, sz * (e + 1.4)], 0.22, 0.08, 5, timber)
    }
    for (const sg of [-1, 1]) {
      // cross-gable on each axis carrying a carved dragon head
      T.beam([0, y + wh + rh * 0.34, sg * (cw / 2 + 0.9)], [0, y + wh - 0.3, sg * (cw / 2 + 2.0)], 0.5, 0.5, timber)
      T.beam([sg * (cw / 2 + 0.9), y + wh + rh * 0.34, 0], [sg * (cw / 2 + 2.0), y + wh - 0.3, 0], 0.5, 0.5, timber)
      T.sphere(0, y + wh + rh * 0.4, sg * (cw / 2 + 0.9), 0.4, 0.4, 0.4, 5, 4, { color: C.gold, kind: KIND.GOLD })
    }
    if (anchorsOn) G.abox(0, y + (wh + rh * 0.5) / 2, 0, gw, wh + rh * 0.55, gw)
    y += wh + rh * 0.62
    cw *= taper
  }
  const top = y
  if (spireH > 0) {
    T.rod([0, top - 1, 0], [0, top + spireH, 0], 0.5, 0.14, 6, timber)
    T.sphere(0, top + spireH * 0.38, 0, 0.9, 0.9, 0.9, 6, 5, { color: C.gold, kind: KIND.GOLD })
    T.rod([0, top + spireH, 0], [0, top + spireH + 3.2, 0], 0.14, 0.02, 5, { color: C.gold, kind: KIND.GOLD })
    T.box(0, top + spireH - 1.6, 0, 4.2, 0.12, 0.12, { color: C.gold, kind: KIND.GOLD })
    T.box(0, top + spireH - 1.6, 0, 0.12, 0.12, 4.2, { color: C.gold, kind: KIND.GOLD })
    if (anchorsOn) { G.aseg([0, top, 0], [0, top + spireH, 0], 0.8); G.apt(0, top + spireH + 3, 0, 1.6) }
  }
  return { top: top + spireH, y }
}

// Iron brazier with fire glow
function brazier(G, x, y, z, s = 1, glow = 2.6) {
  const { S, T } = G
  S.cylinder(x, y, z, 0.28 * s, 0.2 * s, 1.4 * s, 6, { color: C.iron, kind: KIND.IRON })
  S.cylinder(x, y + 1.3 * s, z, 0.5 * s, 0.9 * s, 0.7 * s, 8, { color: C.iron, kind: KIND.IRON, aoLow: 0.7 }, { capTop: false })
  T.sphere(x, y + 2.05 * s, z, 0.75 * s, 0.32 * s, 0.75 * s, 7, 4, { color: C.ember, kind: KIND.PLAIN, glow }, { top: true })
  T.flame(x, y + 2.1 * s, z, 0.5 * s)
}

// Banner on a pole: cloth quad on the foliage builder
function banner(G, x, y, z, { h = 14, bw = 3.2, bh = 7, col = C.ochre, trim = C.gold, yaw = 0, flag = false } = {}) {
  const { S, T, F } = G
  T.rod([x, y, z], [x, y + h, z], 0.22, 0.12, 6, { color: C.timber, kind: KIND.WOOD })
  T.sphere(x, y + h + 0.3, z, 0.34, 0.34, 0.34, 6, 5, { color: trim, kind: KIND.GOLD })
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const P = (lx, ly) => [x + lx * c, y + ly, z - lx * s]
  const y1 = y + h - 0.6
  T.beam([x, y1, z], [x + c * bw, y1, z - s * bw], 0.18, 0.18, { color: C.timber, kind: KIND.WOOD })
  const lo = y1 - y
  if (flag) {
    const a = P(0, lo), bq = P(bw * 1.6, lo - bh * 0.35), cq = P(0, lo - bh * 0.7)
    F.tri(a, bq, cq, { color: col, kind: KIND.CLOTH }); F.tri(a, cq, bq, { color: col, kind: KIND.CLOTH })
  } else {
    const a = P(0, lo), b2 = P(bw, lo), c2 = P(bw, lo - bh), d2 = P(bw * 0.5, lo - bh * 0.82), e2 = P(0, lo - bh)
    F.quad(a, e2, d2, b2, { color: col, kind: KIND.CLOTH })
    F.tri(b2, d2, c2, { color: col, kind: KIND.CLOTH })
    F.quad(a, b2, d2, e2, { color: col, kind: KIND.CLOTH }); F.tri(b2, c2, d2, { color: col, kind: KIND.CLOTH })
    // gold motif
    const m = P(bw * 0.5, lo - bh * 0.4)
    F.sphere(m[0], m[1], m[2], 0.5, 0.5, 0.15, 6, 4, { color: trim, kind: KIND.GOLD })
  }
  void S
}

const cloudMist = lin('#a8a3b0')
const DARKSTRATA = ['#3b3943', '#4a4650', '#2f2e37', '#58525a', '#44404a', '#34323b'].map(lin)
function strataColor(pal, bandF, out_) {
  const band = Math.floor(bandF)
  out_.copy(pal[pmod(band * 5 + 3, pal.length)])
  return bandF - band < 0.1 ? 0.62 : 1
}

// A craggy, terraced rock column rising from y0 by h (radius r at the base, tapering). Returns the ring positions fn.
function rockPillar(S, N, { cx, cz, y0, h, r, taper = 0.55, flare = 0.25, seed = 0, A = 14, V = 22, pal = STRATA, lean = [0, 0], moss = true, tipR = 0.4 }) {
  const center = (v) => [cx + lean[0] * h * v * v + Math.sin(v * 3 + seed) * r * 0.08, y0 + h * v, cz + lean[1] * h * v * v + Math.cos(v * 2.3 + seed) * r * 0.08]
  ringSurface(S, {
    A, V, up: true,
    center,
    radius: (i, v, th) => {
      const c = Math.cos(th), sn = Math.sin(th)
      const saw = (v * 11 + 1.2 * N.n2(c * 1.4 + seed, sn * 1.4)) % 1
      const ledge = 0.09 * (saw < 0.8 ? saw / 0.8 : (1 - saw) / 0.2)
      const ridge = (1 - Math.abs(N.n3(c * 2.4 + seed, sn * 2.4, v * 1.8))) * 0.2 + (1 - Math.abs(N.n3(c * 5.5 + 3, sn * 5.5, v * 4.5))) * 0.08
      const body = (1 - taper * v) * (1 + flare * Math.pow(1 - v, 5)) * (1 - 0.25 * ss(0.85, 1, v))
      return Math.max(tipR, r * body * (1 + ridge - 0.12 + 0.18 * N.n3(c * 1.3 + 7, sn * 1.3, v * 2.0) + ledge))
    },
    shade: (i, v) => {
      const bandF = v * 9 + 1.4 * N.n2(i * 0.4 + seed, 3)
      const k = strataColor(pal, bandF, _col)
      _col.multiplyScalar((0.85 + 0.25 * N.n2(i * 0.9, v * 8)) * k)
      if (moss && v > 0.93) { _col.lerp(mossC, 0.8); return out(_col, KIND.TURF, 0.9, 0.95) }
      return out(_col, KIND.ROCK, lerp(0.55, 1, v), 0.92)
    },
  })
  return center
}

// A craggy rock tube along a polyline (natural arches, bridges of stone)
function rockTube(S, N, pts, rfn, { A = 12, seed = 0, pal = STRATA } = {}) {
  const n = pts.length
  const Tn = new THREE.Vector3(), Nn = new THREE.Vector3(), Bn = new THREE.Vector3(), prev = new THREE.Vector3(), tmp = new THREE.Vector3()
  const frames = []
  for (let j = 0; j < n; j++) {
    const pa = pts[Math.max(0, j - 1)], pb = pts[Math.min(n - 1, j + 1)]
    Tn.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]).normalize()
    if (j === 0) { Nn.set(0, 0, 1); Nn.sub(tmp.copy(Tn).multiplyScalar(Nn.dot(Tn))).normalize() }
    else Nn.copy(prev).sub(tmp.copy(Tn).multiplyScalar(prev.dot(Tn))).normalize()
    prev.copy(Nn)
    Bn.crossVectors(Nn, Tn)
    frames.push([Nn.x, Nn.y, Nn.z, Bn.x, Bn.y, Bn.z])
  }
  const cols = A + 1
  const P = new Float32Array(cols * n * 3)
  for (let j = 0; j < n; j++) {
    const t = j / (n - 1), f = frames[j]
    for (let i = 0; i <= A; i++) {
      const th = ((i % A) / A) * TAU, c = Math.cos(th), sn = Math.sin(th)
      const r = rfn(t, th, i % A)
      const k = (j * cols + i) * 3
      P[k] = pts[j][0] + (f[0] * c + f[3] * sn) * r; P[k + 1] = pts[j][1] + (f[1] * c + f[4] * sn) * r; P[k + 2] = pts[j][2] + (f[2] * c + f[5] * sn) * r
    }
  }
  gridT(S, A, n - 1, (i, j) => {
    const k = (j * cols + i) * 3
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1
    const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1)
    const ka = (j * cols + i0) * 3, kb = (j * cols + i1) * 3, kc = (j0 * cols + i) * 3, kd = (j1 * cols + i) * 3
    _a.set(P[kb] - P[ka], P[kb + 1] - P[ka + 1], P[kb + 2] - P[ka + 2]); _b.set(P[kd] - P[kc], P[kd + 1] - P[kc + 1], P[kd + 2] - P[kc + 2])
    _n.crossVectors(_a, _b).normalize()
    // outward: away from the axis point
    const px = P[k] - pts[j][0], py = P[k + 1] - pts[j][1], pz = P[k + 2] - pts[j][2]
    if (_n.x * px + _n.y * py + _n.z * pz < 0) _n.negate()
    const t = j / (n - 1)
    const bandF = (Math.abs(P[k + 1]) * 0.09) + 1.3 * N.n2(i * 0.5 + seed, t * 3)
    const kk = strataColor(pal, bandF, _col)
    _col.multiplyScalar((0.85 + 0.25 * N.n2(i * 0.9 + seed, t * 8)) * kk)
    return { x: P[k], y: P[k + 1], z: P[k + 2], nx: _n.x, ny: _n.y, nz: _n.z, r: _col.r, g: _col.g, b: _col.b, kind: KIND.ROCK, ao: lerp(0.6, 1, Math.min(1, _n.y * 0.5 + 0.6)), rough: 0.92 }
  }, { collide: true })
}

// A battered masonry tower base with pilasters, string courses, slit windows, a gold-banded door and crenels
function masonryBase(G, w, h, glow = 1.2) {
  const { S, T } = G
  const stone = { color: C.lime, kind: KIND.STONE, aoLow: 0.4, jitter: 0.05 }
  S.cylinder(0, 0, 0, (w * 0.5 + 2.6) * 1.414, (w * 0.5 + 0.2) * 1.414, h, 4, stone, { phase: Math.PI / 4 })
  S.box(0, 0.8, 0, w + 7, 1.6, w + 7, { color: C.sandD, kind: KIND.STONE, aoLow: 0.5 })
  S.box(0, 2.0, 0, w + 5, 1.2, w + 5, { color: C.sand, kind: KIND.STONE })
  const rr = (y) => w * 0.5 + 0.2 + (2.4 * (1 - y / h))
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (let k = 0; k < 3; k++) { const y = 2 + k * (h * 0.3); const r0 = rr(y + 3) + 0.4; S.box(sx * r0, y + h * 0.15, sz * r0, 2.6 - k * 0.4, h * 0.3, 2.6 - k * 0.4, { color: C.sand, kind: KIND.STONE, aoLow: 0.3 }) }
  }
  for (let k = 1; k <= 4; k++) { const y = (h * k) / 5, r0 = rr(y) + 0.5; T.box(0, y, 0, r0 * 2 + 0.8, 0.9, r0 * 2 + 0.8, { color: C.lime, kind: KIND.STONE }) }
  for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) {
    const y = h * (0.28 + k * 0.22), r0 = rr(y) + 0.1
    T.box((k - 1) * 3.4, y, sg * r0, 0.8, 3.2, 0.3, { color: '#ffb868', kind: KIND.PLAIN, glow })
    T.box(sg * r0, y, (k - 1) * 3.4, 0.3, 3.2, 0.8, { color: '#ffb868', kind: KIND.PLAIN, glow })
  }
  const dr = rr(0) + 0.1
  T.box(0, 4.6, dr + 0.6, 5.0, 8.4, 0.5, { color: '#2a1a12', kind: KIND.WOOD })
  T.box(-2.9, 5, dr + 0.8, 0.5, 9, 0.6, { color: C.gold, kind: KIND.GOLD }); T.box(2.9, 5, dr + 0.8, 0.5, 9, 0.6, { color: C.gold, kind: KIND.GOLD }); T.box(0, 9.3, dr + 0.8, 6.4, 0.6, 0.6, { color: C.gold, kind: KIND.GOLD })
  for (let k = 0; k < 6; k++) S.box(0, -0.3 - k * 0.35 + 1.4, dr + 2.4 + k * 0.7, 6, 0.4, 0.9, { color: C.sand, kind: KIND.STONE })
  const top = h
  S.box(0, top + 0.6, 0, w + 3.4, 1.4, w + 3.4, { color: C.sand, kind: KIND.STONE })
  for (let i = 0; i < 6; i++) {
    const q = -w / 2 - 1 + ((w + 2) * i) / 5
    for (const sg of [-1, 1]) { S.box(q, top + 2.0, sg * (w / 2 + 1.5), 1.6, 1.6, 1.4, { color: C.lime, kind: KIND.STONE }); S.box(sg * (w / 2 + 1.5), top + 2.0, q, 1.4, 1.6, 1.6, { color: C.lime, kind: KIND.STONE }) }
  }
  G.abox(0, h / 2, 0, w + 5, h, w + 5)
}

// A lumpy foliage blob (cauliflower canopy piece)
function leafBlob(F, x, y, z, rx, ry, col, N, seed) {
  const top = col.clone().multiplyScalar(1.25), bot = col.clone().multiplyScalar(0.62)
  ringSurface(F, {
    A: 8, V: 5, collide: false,
    center: (v) => [x, y + ry * Math.cos(Math.PI * v), z],
    radius: (i, v, th) => Math.max(0.05, rx * Math.sin(Math.PI * v) * (1 + 0.3 * N.n3(Math.cos(th) * 1.7 + seed, Math.sin(th) * 1.7, v * 2.4))),
    shade: (i, v) => { _col.copy(bot).lerp(top, Math.pow(1 - v, 0.8)); return out(_col, KIND.LEAF, lerp(0.55, 1, 1 - v), 0.8) },
  })
}

// Quad / tri whose winding is chosen so the normal faces away from `centre`
function oQuad(b, p, q, r, s_, centre, style) {
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const mx = (p[0] + r[0]) / 2 - centre[0], my = (p[1] + r[1]) / 2 - centre[1], mz = (p[2] + r[2]) / 2 - centre[2]
  if (nx * mx + ny * my + nz * mz >= 0) b.quad(p, q, r, s_, style); else b.quad(s_, r, q, p, style)
}
function oTri(b, p, q, r, centre, style) {
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const mx = (p[0] + q[0] + r[0]) / 3 - centre[0], my = (p[1] + q[1] + r[1]) / 3 - centre[1], mz = (p[2] + q[2] + r[2]) / 3 - centre[2]
  if (nx * mx + ny * my + nz * mz >= 0) b.tri(p, q, r, style); else b.tri(p, r, q, style)
}

// Boulders and outcrops scattered over an isle top
function scatterRocks(G, isle, ctx, n, umin = 0.35, umax = 0.97) {
  const { S } = G
  const rng = ctx.rng('rocks-' + isle.id)
  const N = isle.N
  const tmp = new THREE.Color()
  for (let k = 0; k < n; k++) {
    const th = rng.range(0, TAU), u = lerp(umin, umax, Math.pow(rng.next(), 0.7))
    const R = isle.rr(th) * u
    const x = isle.x + Math.cos(th) * R, z = isle.z + Math.sin(th) * R
    const y = isle.ground(x, z)
    const rx = rng.range(1.2, 4.2) * (isle.r / 90 + 0.4), ry = rx * rng.range(0.5, 0.9)
    const base = rockCols[rng.int(0, rockCols.length - 1)]
    const sd = rng.range(0, 40)
    ringSurface(S, {
      A: 7, V: 5,
      center: (v) => [x, y + ry * 0.55 + ry * Math.cos(Math.PI * v), z],
      radius: (i, v, th2) => Math.max(0.05, rx * Math.sin(Math.PI * v) * (1 + 0.35 * N.n3(Math.cos(th2) * 2 + sd, Math.sin(th2) * 2, v * 3))),
      shade: (i, v) => { tmp.copy(base).multiplyScalar(0.55 + 0.3 * (1 - v)); return out(tmp, KIND.ROCK, lerp(0.5, 1, 1 - v), 0.9) },
    })
  }
}

// Shrub clumps and hedges
function scatterShrubs(G, isle, ctx, n, cols) {
  const { F } = G
  const rng = ctx.rng('shrubs-' + isle.id)
  const cs = cols.map(lin)
  for (let k = 0; k < n; k++) {
    const th = rng.range(0, TAU), u = rng.range(0.45, 0.93)
    const R = isle.rr(th) * u
    const cx = isle.x + Math.cos(th) * R, cz = isle.z + Math.sin(th) * R
    const m = rng.int(2, 4)
    for (let q = 0; q < m; q++) {
      const x = cx + rng.range(-3, 3), z = cz + rng.range(-3, 3), y = isle.ground(x, z)
      const r = rng.range(1.4, 2.8)
      const base = cs[rng.int(0, cs.length - 1)]
      ringSurface(F, {
        A: 6, V: 4, collide: false,
        center: (v) => [x, y + r * 0.2 + r * 0.9 * Math.cos(Math.PI * v), z],
        radius: (i, v) => Math.max(0.05, r * Math.sin(Math.PI * v) * (1 + 0.2 * Math.sin(i * 2.3 + k))),
        shade: (i, v) => { _col.copy(base).multiplyScalar(0.7 + 0.5 * (1 - v)); return out(_col, KIND.LEAF, lerp(0.55, 1, 1 - v), 0.8) },
      })
    }
  }
}

// Great tree: buttressed trunk, boughs, billowing canopy of leaf blobs. Returns canopy info.
function greatTree(G, { H = 30, R0 = 3.4, spread = 22, rng, leaf = ['#4f6f2b', '#657f2f', '#7c8a34', '#8c8a30'], boughs = 6, crown = 26, seed = 0 }) {
  const { S, T, F } = G
  const N = new Noise('tree' + seed)
  const bark = lin('#4a3a2c'), barkL = lin('#6a5440')
  ringSurface(S, {
    A: 14, V: 14, up: true,
    center: (v) => [Math.sin(v * 3 + seed) * 0.8 * v, H * v * 0.62, Math.cos(v * 2.4 + seed) * 0.8 * v],
    radius: (i, v, th) => R0 * (1 - 0.5 * v) * (1 + 0.6 * Math.pow(Math.max(0, Math.cos(5 * th + seed)), 2) * Math.pow(1 - v, 3)) * (1 + 0.1 * N.n2(i * 0.9, v * 4)),
    shade: (i, v) => { _col.copy(bark).lerp(barkL, 0.5 * N.n2(i * 0.7, v * 5) + 0.3); return out(_col, KIND.WOOD, lerp(0.6, 1, v), 0.9) },
  })
  const top = H * 0.62
  const leaves = []
  for (let k = 0; k < boughs; k++) {
    const a = (k / boughs) * TAU + rng.range(-0.3, 0.3)
    const up = rng.range(0.35, 0.8), len = spread * rng.range(0.6, 1.0)
    const y0 = top * rng.range(0.6, 0.95)
    const pts = []
    for (let s = 0; s <= 6; s++) {
      const t = s / 6
      pts.push([Math.cos(a) * len * t * 0.95, y0 + len * up * Math.pow(t, 0.9) * 0.6 + Math.sin(t * 3 + k) * 1.2, Math.sin(a) * len * t * 0.95])
    }
    T.tube(pts, (t) => (R0 * 0.38) * (1 - t * 0.8) + 0.12, 6, { color: bark, kind: KIND.WOOD })
    G.apath(pts.slice(1), 1.4)
    const e = pts[pts.length - 1]
    leaves.push(e)
    // mid-bough twigs
    const m = pts[4]
    leaves.push([m[0] + Math.cos(a + 1.2) * 5, m[1] + 3, m[2] + Math.sin(a + 1.2) * 5])
  }
  leaves.push([0, top + 4, 0], [1.5, top + 9, -1])
  const cols = leaf.map(lin)
  const nb = crown > 20 ? 3 : 2
  for (const p of leaves) {
    for (let q = 0; q < nb; q++) {
      const rx = rng.range(5.5, 9) * crown / 26, ry = rx * rng.range(0.6, 0.8)
      const c = cols[rng.int(0, cols.length - 1)]
      leafBlob(F, p[0] + rng.range(-5, 5) * crown / 26, p[1] + rng.range(-1.5, 4.5) * crown / 26, p[2] + rng.range(-5, 5) * crown / 26, rx, ry, c, N, rng.range(0, 30))
    }
  }
  return { top, leaves }
}

// Waterfall ribbon from (x,y,z) pouring over an edge in direction (dx,dz), with a drop and width.
function waterfall(G, x, y, z, dx, dz, width, drop, out0 = 3) {
  const { Fl } = G
  const px = -dz, pz = dx, nu = 6, nv = 18
  gridT(Fl, nu, nv, (i, j) => {
    const u = i / nu, v = j / nv
    const fall = v * v * drop // starts shallow then falls
    const lx = (u - 0.5) * width * (1 + 0.5 * v)
    const o = out0 * Math.min(1, v * 3.5) + v * 1.2
    return { x: x + dx * o + px * lx, y: y - fall + (v < 0.12 ? v * 3 : 0.35), z: z + dz * o + pz * lx, nx: dx, ny: 0, nz: dz, r: u, g: v, b: width }
  }, { collide: false })
}

// ---------------------------------------------------------------------------------------------
// Isle bodies
// ---------------------------------------------------------------------------------------------
function buildTop(G, isle, tint) {
  const { S } = G
  const A = isle.stretch ? 84 : 68, R = 16
  const P = new Float32Array((A + 1) * (R + 1) * 3)
  const cf = isle.cfg
  for (let j = 0; j <= R; j++) {
    const t = Math.pow(j / R, 0.9)
    for (let i = 0; i <= A; i++) {
      const th = ((i % A) / A) * TAU
      const rr = isle.rr(th) * t
      const x = isle.x + Math.cos(th) * rr, z = isle.z + Math.sin(th) * rr
      const k = (j * (A + 1) + i) * 3
      P[k] = x; P[k + 1] = isle.ground(x, z); P[k + 2] = z
    }
  }
  const N = isle.N
  gridT(S, A, R, (i, j) => {
    const k = (j * (A + 1) + i) * 3
    const x = P[k], y = P[k + 1], z = P[k + 2]
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1
    const j0 = Math.max(0, j - 1), j1 = Math.min(R, j + 1)
    const ka = (j * (A + 1) + i0) * 3, kb = (j * (A + 1) + i1) * 3, kc = (j0 * (A + 1) + i) * 3, kd = (j1 * (A + 1) + i) * 3
    _a.set(P[kb] - P[ka], P[kb + 1] - P[ka + 1], P[kb + 2] - P[ka + 2])
    _b.set(P[kd] - P[kc], P[kd + 1] - P[kc + 1], P[kd + 2] - P[kc + 2])
    _n.crossVectors(_a, _b).normalize()
    if (j === 0) _n.set(0, 1, 0)
    if (_n.y < 0) _n.negate()
    const lx = x - isle.x, lz = z - isle.z
    const u = Math.hypot(lx, lz) / isle.rr(Math.atan2(lz, lx))
    const slope = 1 - _n.y
    const n1 = N.fbm2(x * 0.012, z * 0.012, 3), n3 = N.n2(x * 0.17 + 5, z * 0.17)
    _col.copy(turfA).lerp(turfB, clamp(0.5 + n1 * 1.2, 0, 1)).lerp(turfC, clamp(N.fbm2(x * 0.006 + 40, z * 0.006, 2) + 0.2, 0, 0.7))
    _col.multiplyScalar(0.92 + 0.14 * n3)
    let kind = KIND.TURF, rough = 0.95, ao = 1
    const rockiness = clamp(Math.max(ss(0.18, 0.4, slope), ss(0.93, 1.0, u)) + (cf.turfy === 0 ? 0.9 : 0), 0, 1)
    if (rockiness > 0.2) {
      _col.lerp(rockCols[(i + j) % rockCols.length], rockiness * 0.85)
      if (rockiness > 0.45) { kind = slope > 0.2 || u > 0.95 ? KIND.ROCK : KIND.PLAIN; if (kind === KIND.PLAIN) { _col.multiplyScalar(0.9 + 0.14 * N.fbm2(x * 0.02, z * 0.02, 2) + 0.05 * n3); rough = 0.92 } }
    }
    if (u > 0.92) ao *= 0.8
    const tk = tint ? tint(x, y, z, u, _col, slope) : null
    if (tk) { if (tk.kind != null) kind = tk.kind; if (tk.ao != null) ao *= tk.ao; if (tk.rough != null) rough = tk.rough }
    return { x, y, z, nx: _n.x, ny: _n.y, nz: _n.z, r: _col.r, g: _col.g, b: _col.b, kind, ao, rough }
  }, { collide: true })
  return P
}

function buildUnderside(G, isle, ctx) {
  const { S, T } = G
  const cf = isle.cfg, N = isle.N, r = isle.r
  const A = isle.stretch ? 84 : 68
  const depth = r * (cf.bowl ?? 0.8)
  const rim = new Float32Array(A)
  for (let i = 0; i < A; i++) { const th = (i / A) * TAU; const [x, z] = isle.rimPoint(th); rim[i] = isle.ground(x, z) }
  const dark = cf.dark ? 0.55 : 1
  const bowlBottomY = isle.top - 4 - depth
  const bowlY = (v) => isle.top - 4 - depth * v
  const bowl = ringSurface(S, {
    A, V: 18,
    center: (v) => [isle.x, isle.top - 4 - depth * v, isle.z],
    radius: (i, v, th) => {
      const R = isle.rr(th)
      const prof = 0.3 + 0.7 * Math.pow(Math.max(0, 1 - Math.pow(v, 1.6)), 0.78)
      const c = Math.cos(th), s = Math.sin(th)
      const strat = (v * 7 + 1.4 * N.n2(c * 1.5 + 4, s * 1.5)) % 1
      const ledge = 0.05 * (strat < 0.82 ? strat / 0.82 : (1 - strat) / 0.18) * (1 - v * 0.6)
      const big = 0.14 * N.n3(c * 1.7, s * 1.7, v * 2.6) + 0.06 * N.n3(c * 4.3 + 7, s * 4.3, v * 6)
      const buttress = 0.1 * Math.max(0, N.n3(c * 2.5 + 11, s * 2.5, v * 1.2)) * v
      const ridge = (1 - Math.abs(N.n3(c * 2.6 + 3, s * 2.6, v * 1.7))) * 0.1 + (1 - Math.abs(N.n3(c * 6 + 8, s * 6, v * 4))) * 0.045
      const gate = ss(0, 0.3, v)
      const rad = R * (prof * (1 + (big + buttress + ridge - 0.07) * gate) + ledge * prof * gate)
      // lip: pull the first rows to the top surface height
      const y = isle.top - 4 - depth * v
      const lipY = rim[i] - 0.5
      const dy = (lipY - (isle.top - 4)) * (1 - ss(0, 0.16, v))
      return [Math.max(2, rad), dy]
    },
    shade: (i, v, p, n) => {
      const th = (i / A) * TAU
      const bandF = v * 9 + 1.6 * N.n2(Math.cos(th) * 1.3 + 2, Math.sin(th) * 1.3)
      const band = Math.floor(bandF)
      _col.copy((cf.dark ? DARKSTRATA : STRATA)[pmod(band * 5 + 3 + isle.id.length, (cf.dark ? DARKSTRATA : STRATA).length)])
      const streak = N.n2(i * 0.8, v * 9)
      _col.multiplyScalar((0.85 + 0.22 * streak) * dark * (bandF - band < 0.1 ? 0.62 : 1))
      _col.lerp(rockMid, ss(0.3, 0.95, v) * 0.45)
      _col.lerp(rockDeep, ss(0.55, 1, v) * 0.55)
      let kind = KIND.ROCK, ao = lerp(0.85, 0.5, v)
      // turf drapes over the lip and moss clings below it
      const moss = (cf.turfy === 0 ? 0 : 1) * (1 - ss(0, 0.07, v))
      if (moss > 0) { _col.lerp(mossC, moss * 0.9); if (v < 0.07) kind = KIND.TURF }
      // rugged stone: dark crevices where a stratum steps in, hairline cracks, grit and staining
      const fr = bandF - band
      const grit = N.n2(i * 2.9 + 3, v * 41)
      const crack = 1 - ss(0, 0.06, Math.abs(N.n2(i * 0.37 + 9, v * 14)))
      ao *= (fr < 0.12 ? 0.55 : 0.8 + 0.2 * ss(0.1, 0.5, fr)) * (1 - 0.45 * crack)
      _col.multiplyScalar(0.9 + 0.2 * grit).lerp(rockDeep, 0.25 * ss(0.2, 0.6, N.n2(i * 0.5, v * 5 + 7)) * (kind === KIND.ROCK ? 1 : 0))
      const melt = 1 - ss(24, 46, bowlY(v))
      if (melt > 0) { _col.lerp(cloudMist, melt * 0.85); ao = lerp(ao, 1, melt) }
      void th
      return out(_col, kind, ao, 0.78 + 0.2 * grit)
    },
  })
  // stalactite points hanging from the strata steps (decor only, no collision)
  {
    const srng = ctx.rng('stala-' + isle.id), cols = A + 1
    const n = Math.round(Math.min(26, 8 + r * 0.12) * ctx.tier.foliage)
    for (let q = 0; q < n; q++) {
      const j = srng.int(3, 11), i = srng.int(0, A - 1), k = (j * cols + i) * 3
      const len = srng.range(0.04, 0.1) * r + 2
      const col = (cf.dark ? DARKSTRATA : STRATA)[srng.int(0, 5)].clone().multiplyScalar(0.6)
      T.rod([bowl[k], bowl[k + 1] + 0.8, bowl[k + 2]], [bowl[k] + srng.range(-0.5, 0.5), bowl[k + 1] - len, bowl[k + 2] + srng.range(-0.5, 0.5)], srng.range(0.35, 0.9) + len * 0.04, 0.04, 5, { color: [col.r, col.g, col.b], kind: KIND.ROCK, ao: 0.5, jitter: 0.1, collide: false })
    }
  }
  // spikes
  const sp = cf.spikes || []
  const rng = ctx.rng('spike-' + isle.id)
  sp.forEach((s, idx) => {
    const y0 = bowlBottomY + depth * 0.45, len = s.len * r, rad0 = s.rad * r
    const bx = isle.x + s.ox * r, bz = isle.z + s.oz * r
    const seed = rng.range(0, 50)
    const SN = new Noise('spike-' + isle.id + idx)
    const center = (v) => [bx + s.lean[0] * len * Math.pow(v, 1.6) + Math.sin(v * 4 + seed) * rad0 * 0.1, y0 - len * v, bz + s.lean[1] * len * Math.pow(v, 1.6) + Math.cos(v * 3.4 + seed) * rad0 * 0.1]
    ringSurface(S, {
      A: 14, V: 18,
      center,
      radius: (i, v, th) => {
        const c = Math.cos(th), sn = Math.sin(th)
        const body = Math.pow(Math.max(0, 1 - v), 0.82) * (1 + 0.1 * Math.sin(v * 6 + seed))
        const jag = 1 + 0.3 * SN.n3(c * 1.6, sn * 1.6, v * 3.2) + 0.12 * Math.sin(th * 3 + seed + v * 5) + 0.22 * (1 - Math.abs(SN.n3(c * 3.1 + 5, sn * 3.1, v * 2.2))) - 0.12
        return Math.max(0.3, rad0 * body * jag + 0.3)
      },
      shade: (i, v) => {
        const bandF = v * 7 + 1.5 * SN.n2(i * 0.5, 3), band = Math.floor(bandF)
        _col.copy((cf.dark ? DARKSTRATA : STRATA)[pmod(band * 4 + idx * 3 + 1, (cf.dark ? DARKSTRATA : STRATA).length)]).multiplyScalar((0.8 + 0.2 * SN.n2(i * 0.9, v * 8)) * dark * (bandF - band < 0.1 ? 0.65 : 1))
        _col.lerp(rockMid, 0.35 + 0.3 * v).lerp(rockDeep, ss(0.3, 1, v) * 0.7)
        const melt = 1 - ss(24, 46, y0 - len * v)
        if (melt > 0) _col.lerp(cloudMist, melt * 0.85)
        return out(_col, KIND.ROCK, lerp(0.7, 0.45, v) * (0.7 + 0.3 * ss(0.1, 0.5, (bandF - band))) + 0.3 * melt, 0.8 + 0.15 * SN.n2(i * 3, v * 30))
      },
    })
    // swing anchors: hooks under the bowl and down the spike
    const tipY = y0 - len
    ctx.anchors.segment([center(0)[0], y0, center(0)[2]], [center(1)[0], tipY + 4, center(1)[2]], Math.max(2, rad0 * 0.3))
    ctx.anchors.segment([center(0.3)[0], center(0.3)[1], center(0.3)[2]], [center(0.8)[0], center(0.8)[1], center(0.8)[2]], Math.max(1.6, rad0 * 0.2))
    ctx.anchors.point(center(1)[0], tipY + 3, center(1)[2], 2)
  })
  // rim anchors: a hook beneath the lip and one on the bowl
  const ring = [], ring2 = []
  for (let i = 0; i <= A; i += 3) {
    const th = (i / A) * TAU, [x, z] = isle.rimPoint(th, 0.95)
    ring.push([x, rim[i % A] - 3.5, z])
    const [x2, z2] = isle.rimPoint(th, 0.78)
    ring2.push([x2, isle.top - 4 - depth * 0.33, z2])
  }
  ctx.anchors.path(ring, 2.2)
  ctx.anchors.path(ring2, 2.4)
  return { depth, rim }
}

// Dangling roots under the lip, vine-like, mostly decoration (a few as anchors)
function buildRoots(G, isle, ctx) {
  const { T } = G
  const n = Math.round((isle.cfg.roots ?? 0) * ctx.tier.foliage)
  if (!n) return
  const rng = ctx.rng('roots-' + isle.id)
  const rootStyle = { color: lin('#3a2a20'), kind: KIND.WOOD, ao: 0.7, jitter: 0.15 }
  const moss = { color: lin('#3f5226'), kind: KIND.TURF, ao: 0.8 }
  for (let k = 0; k < n; k++) {
    const th = rng.range(0, TAU)
    const R = isle.rr(th)
    const len = rng.range(18, 60) * (isle.r / 90)
    const pts = []
    let ang = th
    for (let s = 0; s < 9; s++) {
      const t = s / 8
      const v = t * 0.5
      const prof = 0.3 + 0.7 * Math.pow(Math.max(0, 1 - Math.pow(v, 1.6)), 0.78)
      const rad = R * prof * (1.0 + 0.03) + 0.4 + Math.sin(s * 1.3 + k) * 0.5
      const depth = isle.r * (isle.cfg.bowl ?? 0.8)
      const y = isle.top - 4 - Math.min(depth * v * 1.2, len * t) + (s === 0 ? 2 : 0)
      pts.push([isle.x + Math.cos(ang) * rad, y - (t > 0.6 ? (t - 0.6) * len * 0.8 : 0), isle.z + Math.sin(ang) * rad])
      ang += rng.range(-0.01, 0.01)
    }
    const r0 = rng.range(0.5, 1.5)
    T.tube(pts, (t) => r0 * (1 - t * 0.9) + 0.05, 5, k % 3 === 0 ? moss : rootStyle)
    if (k % 3 === 0) ctx.anchors.path(pts.filter((_, q) => q % 2 === 0), 1.0)
  }
}

// Crystal shards on a rocky cap: prism spears with glow
function crystals(G, isle, ctx, n, colCore, glow, spread = 0.7) {
  const { S, T } = G
  const rng = ctx.rng('crystals-' + isle.id)
  for (let k = 0; k < n; k++) {
    const th = rng.range(0, TAU), d = isle.id === 'shards' ? Math.sqrt(rng.next()) * isle.r * spread : isle.r * rng.range(0.6, 0.88)
    const x = isle.x + Math.cos(th) * d, z = isle.z + Math.sin(th) * d
    const y = isle.ground(x, z)
    const h = rng.range(4, 14), w = rng.range(0.9, 2.2)
    const tx = rng.range(-0.25, 0.25) * h, tz = rng.range(-0.25, 0.25) * h
    const base = []
    for (let q = 0; q < 6; q++) { const a = (q / 6) * TAU; base.push([x + Math.cos(a) * w, y - 0.5, z + Math.sin(a) * w]) }
    const cen = [x + tx * 0.3, y + h * 0.4, z + tz * 0.3]
    const cst = { color: colCore, kind: KIND.PLAIN, glow, ao: 0.9 }
    for (let q = 0; q < 6; q++) {
      const p = base[q], p2 = base[(q + 1) % 6]
      const m1 = [p[0] * 0.6 + (x + tx) * 0.4, y + h * 0.78, p[2] * 0.6 + (z + tz) * 0.4], m2 = [p2[0] * 0.6 + (x + tx) * 0.4, y + h * 0.78, p2[2] * 0.6 + (z + tz) * 0.4]
      oQuad(T, p, p2, m2, m1, cen, cst)
      oTri(T, m1, m2, [x + tx, y + h, z + tz], cen, { ...cst, glow: glow * 1.2 })
    }
    if (h > 8) ctx.anchors.point(x + tx, y + h, z + tz, 1.2)
  }
  void S
}

// ---------------------------------------------------------------------------------------------
// Features (@@FEATURES)
// ---------------------------------------------------------------------------------------------
const FEATURES = {}
// ---- helpers for water discs and flat rings ----
function waterDisc(G, lakes, opts, cx, y, cz, r, segs = 36) {
  const b = G.ctx.builder('isles-lake', { collide: false })
  gridT(b, segs, 4, (i, j) => {
    const th = (i / segs) * TAU, rr = (j / 4) * r
    return { x: cx + Math.cos(th) * rr, y, z: cz + Math.sin(th) * rr, nx: 0, ny: 1, nz: 0, r: 1, g: 1, b: 1 }
  }, { collide: false })
  lakes.push({ b, mat: lakeMaterial({ cx, cz, rad: r, ...opts }) })
}
// flat glowing ring on the ground (local coords), facing up
function groundRing(T, x, y, z, r0, r1, style, segs = 48) {
  T.lathe(x, z, [[r1, y], [r0, y]], segs, style)
}
const dirTo = (isle, tx, tz) => Math.atan2(tz - isle.z, tx - isle.x)
const faceYaw = (a) => Math.atan2(-Math.cos(a), -Math.sin(a)) // yaw so local +z faces the origin from angle a

// ---- ISLE OF RUNES ----
FEATURES.rune = {
  prepare(isle) {
    const toMain = dirTo(isle, 0, 0)
    isle.cfg.toMain = toMain
    const sand = lin('#b9a07c'), lime = lin('#cdb89a')
    return {
      tint: (x, y, z, u, col) => {
        const lx = x - isle.x, lz = z - isle.z, d = Math.hypot(lx, lz)
        const al = lx * Math.cos(toMain) + lz * Math.sin(toMain), pe = Math.abs(-lx * Math.sin(toMain) + lz * Math.cos(toMain))
        if (d < 42) { col.lerp(lime, ss(42, 33, d) * 0.85); if (d < 38) return { kind: KIND.STONE, rough: 0.82 } }
        if (al > 30 && pe < 4.5) { col.lerp(sand, 0.9); return { kind: KIND.STONE, rough: 0.85 } }
        return null
      },
    }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng
    const gy = isle.ground(isle.x, isle.z)
    const toMain = isle.cfg.toMain
    G.place(isle.x, gy, isle.z, 0, () => {
      const stoneCol = ['#a39784', '#9a8f7c', '#b0a38c', '#8f8576']
      // the great ring: nine tall runestones facing inward
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU + 0.2
        const R = 33 + rng.range(-1.5, 1.5)
        const x = Math.cos(a) * R, z = Math.sin(a) * R
        const y = isle.ground(isle.x + x, isle.z + z) - gy
        G.place(x, y, z, 0, () => runestone(G, { h: rng.range(15, 21), w: rng.range(4, 5.2), t: rng.range(1.7, 2.3), yaw: faceYaw(a), col: stoneCol[k % 4], rng, glow: 1.6 }))
      }
      // outer ring of lesser stones
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * TAU + 0.5, R = 52 + rng.range(-3, 3)
        const x = Math.cos(a) * R, z = Math.sin(a) * R
        const y = isle.ground(isle.x + x, isle.z + z) - gy
        G.place(x, y, z, 0, () => runestone(G, { h: rng.range(6, 10), w: rng.range(2.2, 3), t: 1.3, yaw: faceYaw(a) + rng.range(-0.3, 0.3), col: stoneCol[k % 4], rng, glow: 1.0 }))
      }
      // heart: altar and a tall world-pillar with a golden cap
      S.cylinder(0, 0, 0, 9.5, 8.6, 1.0, 20, { color: C.lime, kind: KIND.STONE, aoLow: 0.5 })
      S.cylinder(0, 1.0, 0, 7.4, 6.8, 0.9, 20, { color: C.sand, kind: KIND.STONE })
      S.cylinder(0, 1.9, 0, 5.8, 5.4, 0.8, 20, { color: C.lime, kind: KIND.MARBLE })
      groundRing(T, 0, 2.72, 0, 3.6, 4.1, st(C.rune, KIND.RUNE, { glow: 1.8 }), 40)
      groundRing(T, 0, 1.94, 0, 8.4, 8.9, st(C.rune, KIND.RUNE, { glow: 1.6 }), 48)
      groundRing(T, 0, 0.1, 0, 18.8, 19.6, st(C.rune, KIND.RUNE, { glow: 1.4 }), 64)
      groundRing(T, 0, 0.09, 0, 28.6, 29.3, st(C.rune, KIND.RUNE, { glow: 1.2 }), 72)
      // radial spokes of runes
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU + 0.2 + TAU / 18
        T.beam([Math.cos(a) * 9.5, 0.1, Math.sin(a) * 9.5], [Math.cos(a) * 28.6, 0.1, Math.sin(a) * 28.6], 0.5, 0.06, st(C.rune, KIND.RUNE, { glow: 1.2 }))
      }
      G.place(0, 2.7, 0, 0.4, () => {
        const w = 5
        const poly = [[-w / 2, -w / 2], [w / 2, -w / 2], [w * 0.38, w / 2], [-w * 0.38, w / 2]]
        S.prism(poly, 0, 22, { color: '#a89c88', kind: KIND.STONE, aoLow: 0.5, jitter: 0.04 })
        const poly2 = [[-w * 0.34, -w * 0.34], [w * 0.34, -w * 0.34], [w * 0.26, w * 0.34], [-w * 0.26, w * 0.34]]
        S.prism(poly2, 21.9, 27, { color: '#a89c88', kind: KIND.STONE })
        S.hipRoof(0, 27, 0, w * 0.6, w * 0.6, 3.6, { color: C.gold, kind: KIND.GOLD }, { overhang: 0.2 })
        for (const sd of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          for (let q = 0; q < 5; q++) T.box(sd[0] * (w * 0.4 + 0.1) + (sd[1] ? (q - 2) * 0.8 : 0), 4 + q * 3.6, sd[1] * (w * 0.4 + 0.1) + (sd[0] ? (q - 2) * 0.8 : 0), sd[0] ? 0.12 : 0.5, 1.3, sd[1] ? 0.12 : 0.5, st(C.rune, KIND.RUNE, { glow: 1.8 }))
        }
        G.acyl(0, 0, 0, 3, 28); G.apt(0, 31, 0, 1.6)
      })
      // trilithon gate toward the main island
      G.place(Math.cos(toMain) * 44, isle.ground(isle.x + Math.cos(toMain) * 44, isle.z + Math.sin(toMain) * 44) - gy, Math.sin(toMain) * 44, -toMain + Math.PI / 2, () => {
        for (const sx of [-1, 1]) {
          S.box(sx * 5.2, 6.5, 0, 3.4, 13, 3.0, { color: '#a39784', kind: KIND.STONE, aoLow: 0.5, jitter: 0.05 })
          T.box(sx * 5.2, 5, 1.55, 1.8, 7, 0.12, st(C.rune, KIND.RUNE, { glow: 1.5 }))
        }
        S.box(0, 14.2, 0, 15.4, 2.6, 3.4, { color: '#b0a38c', kind: KIND.STONE, jitter: 0.05 })
        T.box(0, 14.2, 1.75, 11, 0.5, 0.12, st(C.rune, KIND.RUNE, { glow: 1.7 }))
        G.abox(0, 8, 0, 15.4, 16, 3.4)
        brazier(G, -9, 0, 3, 1.2); brazier(G, 9, 0, 3, 1.2)
      })
      for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.8; brazier(G, Math.cos(a) * 21, 0, Math.sin(a) * 21, 1.3) }
      G.poi('rune-spot', 0, 2.8, 0, { name: 'Runestone of the Ring' })
      G.poi('apple-spot', Math.cos(0.2) * 33, 20, Math.sin(0.2) * 33, { note: 'atop the tallest runestone' })
    })
  },
}

// ---- WORLD-ROOT WELL: URÐARBRUNNR ----
FEATURES.urd = {
  prepare(isle) {
    const yg = dirTo(isle, -1550, -1350)
    isle.cfg.toTree = yg
    isle.cfg.shape = (is, lx, lz, u) => -3.6 * (1 - ss(10, 27, Math.hypot(lx, lz))) // a basin for the well
    const lime = lin('#cdb89a')
    return {
      tint: (x, y, z, u, col) => {
        const d = Math.hypot(x - isle.x, z - isle.z)
        if (d < 36) { col.lerp(lime, ss(36, 26, d) * 0.7); if (d < 31) return { kind: KIND.STONE, rough: 0.8 } }
        return null
      },
    }
  },
  build(isle, ctx, G, lakes) {
    const { S, T, F } = G, rng = G.rng
    const gy = isle.top
    const wy = isle.ground(isle.x, isle.z) - 1.2
    G.place(isle.x, gy, isle.z, 0, () => {
      const y0 = wy - gy
      // well rim: a stone ring with steps
      for (let i = 0; i < 3; i++) {
        S.lathe(0, 0, [[24 + i * 2.4, y0 + 0.8 + i * 0.3 - 0.4], [24 + i * 2.4, y0 + 1.4 - i * 0.0 + i * 0.2], [21 - i * 0.0 + i * 2.4, y0 + 1.4 + i * 0.2]], 48, { color: i % 2 ? C.sand : C.lime, kind: KIND.STONE, aoLow: 0.5 })
      }
      S.lathe(0, 0, [[22, y0 - 1.5], [22, y0 + 3.3], [20.2, y0 + 3.3], [20.2, y0 - 1.5]], 48, { color: C.lime, kind: KIND.STONE, aoLow: 0.4, jitter: 0.04 })
      // runic band around the rim
      T.lathe(0, 0, [[22.08, y0 + 2.0], [22.08, y0 + 2.5]], 64, st(C.rune, KIND.RUNE, { glow: 1.6 }))
      waterDisc(G, lakes, { deep: '#13506a', shallow: '#46b4b0', glow: '#7ff0e0', glowAmt: 1.15 }, isle.x, gy + y0 + 1.7, isle.z, 20.3)
      // the three Norns: hooded standing figures of stone around the well
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + 1.1
        const x = Math.cos(a) * 27.5, z = Math.sin(a) * 27.5
        const gyk = isle.ground(isle.x + x, isle.z + z) - gy
        G.place(x, gyk, z, 0, () => {
          S.lathe(0, 0, [[2.4, 0], [2.4, 1.2], [1.5, 1.6], [1.55, 7], [1.1, 9.2], [1.55, 10.6], [0.9, 12.2], [0.2, 13]], 10, { color: '#b2a58e', kind: KIND.STONE, aoLow: 0.4 })
          T.box(0, 6.5, 0, 0.9, 5, 0.05, st(C.rune, KIND.RUNE, { glow: 1.2 }))
          T.rod([0, 13, 0], [0, 15.5, 0], 0.08, 0.04, 4, st(C.gold, KIND.GOLD))
          G.acyl(0, 0, 0, 1.8, 13)
        })
      }
      // the Norns' hall: a longhouse with a small stave tower, set back from the well
      const ha = isle.cfg.toTree + Math.PI * 0.9
      const hx = Math.cos(ha) * 58, hz = Math.sin(ha) * 58
      const hy = isle.ground(isle.x + hx, isle.z + hz) - gy
      G.place(hx, hy, hz, ha + Math.PI / 2 + 0.0, () => {
        longhouse(G, { len: 34, wid: 13, wallH: 5.6, roofH: 8, roof: '#4d5a6e', shields: true, lift: 2.4 })
        G.place(0, 0, 21, 0, () => staveTower(G, { w: 8, tiers: 3, tierH: 6.5, taper: 0.8, roofH: 4, base: 0, spireH: 9, stone: 1, anchorsOn: true }))
      })
      // roots of the World Tree: a vaulted dome of three great roots over the well, and roots running off toward Yggdrasil
      const ta = isle.cfg.toTree
      const rootStyle = { color: '#4a3a2c', kind: KIND.WOOD, jitter: 0.1 }
      const moss = { color: '#566a2c', kind: KIND.TURF }
      const apex = [0, y0 + 50, 0]
      for (let k = 0; k < 4; k++) {
        const a0 = ta + (k / 4) * TAU + 0.4
        const pts = []
        for (let s = 0; s <= 16; s++) {
          const t = s / 16
          const rr = 40 * Math.pow(1 - t, 1.25)
          const ang = a0 + 0.8 * t
          const gx = Math.cos(a0) * 40, gz = Math.sin(a0) * 40
          const g0 = isle.ground(isle.x + gx, isle.z + gz) - gy - 2
          pts.push([Math.cos(ang) * rr, g0 + (apex[1] - g0) * Math.pow(Math.sin(t * Math.PI / 2), 1.1) + 1.2 * Math.sin(t * 13 + k), Math.sin(ang) * rr])
        }
        S.tube(pts, (t) => 8.0 * (1 - t * 0.62) + 1.4, 9, k % 2 ? rootStyle : { ...rootStyle, color: '#5a4636' })
        T.tube(pts.slice(2, 10).map((p) => [p[0], p[1] + 5.2, p[2]]), 1.6, 5, moss)
        G.apath(pts.slice(1), 2.6)
      }
      S.sphere(0, apex[1] + 0.5, 0, 8.5, 6, 8.5, 10, 7, { color: '#5a4636', kind: KIND.WOOD })
      T.sphere(0, apex[1] - 6.8, 0, 2.2, 3.4, 2.2, 6, 5, { color: '#8ff5e5', kind: KIND.PLAIN, glow: 2.0 })
      G.apt(0, apex[1] + 4, 0, 2)
      for (let k = 0; k < 3; k++) {
        const a = ta + (k - 1) * 0.28
        const pts = []
        const Rr = isle.rr(a)
        const gR = isle.ground(isle.x + Math.cos(a) * Rr * 0.97, isle.z + Math.sin(a) * Rr * 0.97) - gy
        for (let s = 0; s <= 22; s++) {
          const rr = 34 + s * 7.5
          const inside = rr < Rr * 0.97
          const gnd = inside ? isle.ground(isle.x + Math.cos(a) * rr, isle.z + Math.sin(a) * rr) - gy : gR - Math.pow((rr - Rr * 0.97) / 14, 1.35) * 8
          pts.push([Math.cos(a) * rr + Math.sin(a) * 7 * (k - 1) * (rr / 150), gnd + 1.4 + 0.5 * Math.sin(rr * 0.12 + k), Math.sin(a) * rr - Math.cos(a) * 7 * (k - 1) * (rr / 150)])
        }
        const r0 = 3.4 - k * 0.3
        S.tube(pts, (t) => r0 * (1 - t * 0.55) + 0.6, 8, rootStyle)
        G.apath(pts.filter((_, q) => q % 2 === 0), 2.0)
      }
      // a tall silver-leaf ash sapling beside the hall
      G.place(Math.cos(ha + 0.9) * 62, isle.ground(isle.x + Math.cos(ha + 0.9) * 62, isle.z + Math.sin(ha + 0.9) * 62) - gy, Math.sin(ha + 0.9) * 62, 0, () => {
        const tr = greatTree(G, { H: 38, R0: 3.2, spread: 18, rng, leaf: ['#6f8a58', '#86a070', '#9ab27e', '#7a9a64'], boughs: 5, crown: 24, seed: 3 })
        G.poi('apple-spot', tr.leaves[2][0], tr.leaves[2][1] + 1, tr.leaves[2][2], { note: 'on a bough of the ash' })
      })
      for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + 0.2; brazier(G, Math.cos(a) * 35.5, isle.ground(isle.x + Math.cos(a) * 35.5, isle.z + Math.sin(a) * 35.5) - gy, Math.sin(a) * 35.5, 1.1, 2.2) }
      G.poi('apple-spot', Math.cos(1.1) * 27.5, 15, Math.sin(1.1) * 27.5, { note: 'crown of a Norn statue' })
    })
    // glowing droplets hanging below the isle
    const dr = ctx.rng('urd-drips')
    for (let k = 0; k < 14; k++) {
      const th = dr.range(0, TAU), R = isle.r * dr.range(0.2, 0.6)
      const x = isle.x + Math.cos(th) * R, z = isle.z + Math.sin(th) * R
      T.sphere(x, isle.top - 4 - isle.r * 0.55 - dr.range(0, 20), z, 0.5, 0.9, 0.5, 5, 4, { color: '#8ff5e5', kind: KIND.PLAIN, glow: 1.8 })
    }
  },
}

// ---- SHIP ROCK ----
function longship(G, { L = 46 } = {}) {
  const { S, T, F } = G
  const yr = (e) => 1.3 + 5.6 * Math.pow(e, 3.0)
  const dep = (e) => 3.5 * (1 - Math.pow(e, 1.7))
  const hwf = (e) => 3.5 * Math.pow(Math.max(0, 1 - Math.pow(e, 2.3)), 0.55) + 0.08
  const NS = 36, NP = 16
  const hullPt = (s, k, inset) => {
    const e = Math.abs(2 * s - 1)
    const phi = -Math.PI / 2 + (k / NP) * Math.PI
    const hw = Math.max(0.05, hwf(e) - inset)
    return [(s - 0.5) * L, yr(e) - Math.max(0, dep(e) - inset * 0.4) * Math.pow(Math.cos(phi), 1.3) - inset * 0.0, hw * Math.sin(phi)]
  }
  const plank = [lin('#6a4a32'), lin('#5a3e2a'), lin('#7a5638'), lin('#5a3e2a')]
  const ochre = lin(C.ochre), cream = lin(C.cream)
  for (const inner of [false, true]) {
    const inset = inner ? 0.28 : 0
    gridT(S, NS, NP, (i, k) => {
      const s = i / NS
      const p = hullPt(s, k, inset)
      const e = Math.abs(2 * s - 1)
      const pa = hullPt(Math.max(0, s - 0.02), k, inset), pb = hullPt(Math.min(1, s + 0.02), k, inset)
      const pc = hullPt(s, Math.max(0, k - 1), inset), pd = hullPt(s, Math.min(NP, k + 1), inset)
      _a.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]); _b.set(pd[0] - pc[0], pd[1] - pc[1], pd[2] - pc[2])
      _n.crossVectors(_a, _b)
      if (_n.lengthSq() < 1e-9) _n.set(0, -1, 0)
      _n.normalize()
      const ref = [p[0], p[1] - (inner ? -1 : 1) * 0, p[2]]
      const cy = yr(e) - dep(e) * 0.4
      const out = (p[2] * _n.z + (p[1] - cy) * _n.y) // positive if pointing away from centre axis
      if ((out < 0) !== inner) _n.negate()
      void ref
      const row = k
      if (inner) _col.copy(plank[1]).multiplyScalar(0.8); else {
        _col.copy(plank[row % 4])
        if (row >= NP - 2 || row <= 1) _col.copy(ochre)
        else if (row % 5 === 2) _col.copy(cream).multiplyScalar(0.7)
      }
      _col.multiplyScalar(0.92 + 0.14 * ((i * 7 + k * 3) % 5) / 5)
      return { x: p[0], y: p[1], z: p[2], nx: _n.x, ny: _n.y, nz: _n.z, r: _col.r, g: _col.g, b: _col.b, kind: KIND.WOOD, ao: inner ? 0.7 : 0.9, rough: 0.8 }
    }, { collide: true })
  }
  // deck following the sheer
  gridT(S, NS, 1, (i, j) => {
    const s = i / NS, e = Math.abs(2 * s - 1)
    const dy = yr(e) - 1.5
    const d = dep(e)
    const w = d < 1.5 ? hwf(e) - 0.3 : Math.max(0.1, hwf(e) * Math.sin(Math.acos(Math.pow(1.5 / d, 1 / 1.3))) - 0.1)
    _col.copy(plank[2]).multiplyScalar(0.8 + 0.2 * ((i % 2)))
    return { x: (s - 0.5) * L, y: dy, z: (j ? 1 : -1) * w, nx: 0, ny: 1, nz: 0, r: _col.r, g: _col.g, b: _col.b, kind: KIND.WOOD, ao: 0.9, rough: 0.8 }
  }, { collide: true })
  // gunwale and stem/stern posts
  for (const sg of [-1, 1]) {
    const pts = []
    for (let i = 0; i <= NS; i++) { const s = i / NS; const p = hullPt(s, sg > 0 ? NP : 0, 0); pts.push([p[0], p[1] + 0.1, p[2]]) }
    T.tube(pts, 0.26, 5, { color: C.timber, kind: KIND.WOOD })
    // shields hung along the rail
    for (let i = 0; i < 13; i++) {
      const s = 0.14 + (i / 12) * 0.72
      const p = hullPt(s, sg > 0 ? NP : 0, 0)
      const c = [C.ochre, C.gold, C.blue, C.cream][i % 4]
      T.rod([p[0], p[1] - 0.55, p[2] + sg * 0.12], [p[0], p[1] - 0.55, p[2] + sg * 0.34], 0.78, 0.78, 10, st(c, c === C.gold ? KIND.GOLD : KIND.PAINT), { capTop: true, capBottom: true })
      T.sphere(p[0], p[1] - 0.55, p[2] + sg * 0.4, 0.2, 0.2, 0.12, 5, 4, st(C.goldD, KIND.GOLD))
    }
    // oars out through ports
    for (let i = 0; i < 9; i++) {
      const s = 0.22 + (i / 8) * 0.56
      const p = hullPt(s, sg > 0 ? NP : 0, 0)
      T.rod([p[0] - 0.4, p[1] - 0.2, p[2] - sg * 2.6], [p[0] + 0.9, p[1] - 6.4, p[2] + sg * 6.2], 0.1, 0.1, 4, st('#8a6a48', KIND.WOOD))
      T.beam([p[0] + 0.9, p[1] - 6.4, p[2] + sg * 6.2], [p[0] + 1.1, p[1] - 8.2, p[2] + sg * 7.4], 0.55, 0.12, st('#8a6a48', KIND.WOOD))
    }
  }
  // dragon prow
  const bow = hullPt(1, NP / 2, 0), stern = hullPt(0, NP / 2, 0)
  const neck = []
  for (let i = 0; i <= 12; i++) { const t = i / 12; neck.push([bow[0] + 0.2 + Math.sin(t * 1.7) * 2.6, bow[1] + 0.5 + t * 4.2 + Math.sin(t * 2.6) * 0.5, 0]) }
  S.tube(neck, (t) => 0.5 - t * 0.14, 6, { color: C.timber, kind: KIND.WOOD })
  const nh = neck[neck.length - 1]
  T.rod([nh[0] - 0.2, nh[1] - 0.1, 0], [nh[0] + 2.1, nh[1] + 0.2, 0], 0.5, 0.36, 7, st(C.gold, KIND.GOLD))
  T.rod([nh[0] + 1.9, nh[1] + 0.25, 0], [nh[0] + 3.5, nh[1] - 0.2, 0], 0.36, 0.14, 7, st(C.gold, KIND.GOLD))
  T.rod([nh[0] + 1.8, nh[1] - 0.2, 0], [nh[0] + 3.1, nh[1] - 0.75, 0], 0.22, 0.08, 6, st(C.gold, KIND.GOLD))
  for (const sg of [-1, 1]) {
    T.rod([nh[0] + 0.9, nh[1] + 0.5, sg * 0.3], [nh[0] - 0.5, nh[1] + 1.8, sg * 0.5], 0.14, 0.04, 5, st(C.gold, KIND.GOLD))
    T.sphere(nh[0] + 1.6, nh[1] + 0.45, sg * 0.34, 0.14, 0.14, 0.1, 5, 4, { color: '#fff1c0', kind: KIND.PLAIN, glow: 2.2 })
  }
  // stern curl
  const curl = []
  for (let i = 0; i <= 14; i++) { const t = i / 14, a = t * 4.2; curl.push([stern[0] - 0.2 - Math.sin(a) * 1.5 + t * 0.5, stern[1] + 0.4 + (1 - Math.cos(a)) * 1.3 + t * 2.6, 0]) }
  S.tube(curl, (t) => 0.4 - t * 0.2, 6, { color: C.timber, kind: KIND.WOOD })
  // mast, yard, striped sail, rigging
  S.cylinder(1.5, -1.5, 0, 0.55, 0.38, 29, 8, { color: '#6a4a32', kind: KIND.WOOD })
  const yardY = 21.5, yw = 15
  T.rod([1.5, yardY, -yw / 2], [1.5, yardY, yw / 2], 0.3, 0.3, 6, st('#6a4a32', KIND.WOOD))
  T.sphere(1.5, 27.8, 0, 0.55, 0.55, 0.55, 6, 5, st(C.gold, KIND.GOLD))
  const SH = 14
  gridT(F, 10, 8, (i, j) => {
    const u = i / 10, v = j / 8
    const z = (u - 0.5) * yw * (1 - 0.1 * v)
    const bulge = Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.1 + 0.1) * Math.PI) * 1.9
    const y = yardY - v * SH
    const band = Math.floor(u * 7) % 2 === 0
    _col.copy(band ? ochre : cream).multiplyScalar(0.92)
    return { x: 1.5 + bulge + 0.2, y, z, nx: 1, ny: 0, nz: 0, r: _col.r, g: _col.g, b: _col.b, kind: KIND.CLOTH, ao: 0.95, rough: 0.85 }
  }, { collide: false })
  gridT(F, 10, 8, (i, j) => {
    const u = i / 10, v = j / 8
    const z = (u - 0.5) * yw * (1 - 0.1 * v)
    const bulge = Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.1 + 0.1) * Math.PI) * 1.9
    const band = Math.floor(u * 7) % 2 === 0
    _col.copy(band ? ochre : cream).multiplyScalar(0.82)
    return { x: 1.5 + bulge, y: yardY - v * SH, z, nx: -1, ny: 0, nz: 0, r: _col.r, g: _col.g, b: _col.b, kind: KIND.CLOTH, ao: 0.95, rough: 0.85 }
  }, { collide: false })
  const rope = st('#3a2a20', KIND.WOOD)
  T.rod([1.5, 27.5, 0], [bow[0] - 1, bow[1] + 1.5, 0], 0.09, 0.09, 4, rope)
  T.rod([1.5, 27.5, 0], [stern[0] + 1, stern[1] + 1.5, 0], 0.09, 0.09, 4, rope)
  for (const sg of [-1, 1]) T.rod([1.5, 25, 0], [-1.5, 0.8, sg * 3.4], 0.07, 0.07, 4, rope)
  // thwarts, chests, barrels, a tent aft
  for (let i = 0; i < 8; i++) { const x = -L * 0.3 + i * 4.2; if (Math.abs(x - 1.5) > 1) T.box(x, -0.4, 0, 0.5, 0.25, hwf(Math.abs(x / L * 2)) * 1.5, st('#7a5638', KIND.WOOD)) }
  for (let i = 0; i < 5; i++) T.cylinder(-10 + (i % 3) * 1.1, -1.4, -1.4 + Math.floor(i / 3) * 1.2, 0.5, 0.5, 1.1, 8, st('#6a4a32', KIND.WOOD))
  T.box(-12, -1.0, 1.4, 1.6, 0.9, 0.9, st(C.timberL, KIND.WOOD)); T.box(8, -1.0, -1.6, 1.4, 0.9, 0.9, st(C.timberL, KIND.WOOD))
  S.gableRoof(-15.5, -0.6, 0, 4.4, 5.8, 2.6, st('#7a6a5a', KIND.CLOTH), { overhang: 0.2 })
  // lanterns
  for (const x of [bow[0] - 1.2, stern[0] + 1.2]) { T.box(x, 4.6, 0, 0.5, 0.7, 0.5, { color: '#ffc070', kind: KIND.PLAIN, glow: 2.4 }) }
  // anchors
  G.abox(0, -0.6, 0, L * 0.9, 6, 7)
  G.acyl(1.5, -1.5, 0, 0.8, 29)
  G.aseg([1.5, yardY, -yw / 2], [1.5, yardY, yw / 2], 0.9)
  G.apt(nh[0] + 3, nh[1], 0, 2); G.apt(curl[curl.length - 1][0], curl[curl.length - 1][1], 0, 2)
  G.aseg([1.5, 27.5, 0], [bow[0] - 1, bow[1] + 1.5, 0], 0.5); G.aseg([1.5, 27.5, 0], [stern[0] + 1, stern[1] + 1.5, 0], 0.5)
  return { bow, stern }
}

FEATURES.ship = {
  prepare(isle) {
    isle.cfg.toMain = dirTo(isle, 0, 0)
    const lime = lin('#a89d88')
    return {
      tint: (x, y, z, u, col) => {
        const lx = x - isle.x, lz = z - isle.z
        const a = isle.cfg.toMain
        const al = lx * Math.cos(a) + lz * Math.sin(a), pe = -lx * Math.sin(a) + lz * Math.cos(a)
        if (al > 38 && Math.abs(pe) < 14) { col.lerp(lime, 0.9); return { kind: KIND.STONE } }
        return null
      },
    }
  },
  build(isle, ctx, G) {
    const { S, T, F } = G, rng = G.rng
    const a = isle.cfg.toMain
    const gy = isle.top
    const rx = Math.cos(a), rz = Math.sin(a)
    const R = isle.rr(a)
    // quay: a stone landing at the rim
    G.place(isle.x, gy, isle.z, 0, () => {
      const ex = rx * (R - 6), ez = rz * (R - 6)
      G.place(ex, isle.ground(isle.x + ex, isle.z + ez) - gy, ez, -a + Math.PI / 2, () => {
        S.box(0, 0.5, 0, 22, 1.0, 16, { color: C.lime, kind: KIND.STONE, aoLow: 0.5 })
        for (const sx of [-1, 1]) {
          S.box(sx * 9.5, 3, -6, 2.4, 5.2, 2.4, { color: C.sand, kind: KIND.STONE })
          brazier(G, sx * 9.5, 5.6, -6, 0.9, 2.4)
          S.cylinder(sx * 6.5, 1, 6.5, 0.7, 0.55, 1.6, 8, { color: C.timber, kind: KIND.WOOD }) // mooring bollards
          S.cylinder(sx * 6.5, 2.6, 6.5, 0.9, 0.9, 0.3, 8, { color: C.iron, kind: KIND.IRON })
        }
        G.abox(0, 4, -6, 22, 8, 2.6)
      })
      // boathouse and the harbourmaster's hall
      const bx = rx * (R - 38) + Math.sin(a) * 26, bz = rz * (R - 38) - Math.cos(a) * 26
      G.place(bx, isle.ground(isle.x + bx, isle.z + bz) - gy, bz, -a + Math.PI / 2, () => longhouse(G, { len: 32, wid: 12, wallH: 5, roofH: 7, roof: C.shingle, lift: 2.2 }))
      const cx = rx * (R - 40) - Math.sin(a) * 28, cz = rz * (R - 40) + Math.cos(a) * 28
      G.place(cx, isle.ground(isle.x + cx, isle.z + cz) - gy, cz, 0, () => staveTower(G, { w: 11, tiers: 4, tierH: 8, taper: 0.8, roofH: 4.8, spireH: 12, stone: 2 }))
      // crates, barrels and drying nets near the quay
      for (let k = 0; k < 14; k++) {
        const t = rng.range(-9, 9), u = rng.range(R - 24, R - 12)
        const x = rx * u - rz * t, z = rz * u + rx * t
        const y = isle.ground(isle.x + x, isle.z + z) - gy
        if (k % 2) S.box(x, y + 0.7, z, 1.6, 1.4, 1.6, { color: C.timberL, kind: KIND.WOOD, jitter: 0.1 })
        else S.cylinder(x, y, z, 0.8, 0.8, 1.5, 8, { color: C.timber, kind: KIND.WOOD, jitter: 0.1 })
      }
      G.poi('apple-spot', rx * (R - 40) - Math.sin(a) * 28, 40, rz * (R - 40) + Math.cos(a) * 28, { note: 'stave tower roof' })
    })
    // the longship, moored just off the rim, parallel to the shore
    const sd = R + 36
    const sx = isle.x + rx * sd, sz = isle.z + rz * sd
    const deckY = isle.top + 5
    const SK = 1.3
    G.place(sx, deckY, sz, faceYaw(a), () => longship(G, { L: 48 }), SK)
    // mooring ropes and a gangplank
    const bol = [rx * (R - 6) + rz * 6.5, rz * (R - 6) - rx * 6.5], bol2 = [rx * (R - 6) - rz * 6.5, rz * (R - 6) + rx * 6.5]
    const gyq = isle.ground(isle.x + rx * (R - 6), isle.z + rz * (R - 6))
    for (const b of [bol, bol2]) {
      const p0 = [isle.x + b[0], gyq + 2.4, isle.z + b[1]]
      const p1 = [sx + (b[0] > 0 ? 1 : -1) * 4, deckY + 2.2 * SK, sz + (b[1] > 0 ? 1 : -1) * 4]
      const pts = []
      for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t) - 2.2 * 4 * t * (1 - t), lerp(p0[2], p1[2], t)]) }
      T.tube(pts, 0.14, 4, st('#4a3a2c', KIND.WOOD))
    }
    T.beam([isle.x + rx * (R - 8), gyq + 1.3, isle.z + rz * (R - 8)], [sx - rx * 5.5, deckY + 0.2, sz - rz * 5.5], 2.4, 0.3, st(C.timberL, KIND.WOOD))
  },
}

// ---- shared small helpers for the remaining isles ----
const lg = (isle) => (x, z) => isle.ground(isle.x + x, isle.z + z) - isle.top
const ringPos = (k, n, R, off = 0) => { const a = (k / n) * TAU + off; return [Math.cos(a) * R, Math.sin(a) * R, a] }

function rockShard(S, T, x, y, z, h, w, tx, tz, col, glowCol, sides = 5, seed = 0) {
  const base = [], mid = []
  const rot = seed * 1.7
  for (let q = 0; q < sides; q++) {
    const a = (q / sides) * TAU + rot, rr = w * (0.8 + 0.35 * Math.sin(q * 2.1 + seed))
    base.push([x + Math.cos(a) * rr, y - 1.5, z + Math.sin(a) * rr])
    mid.push([x + Math.cos(a) * rr * 0.72 + tx * 0.62, y + h * 0.62, z + Math.sin(a) * rr * 0.72 + tz * 0.62])
  }
  const tip = [x + tx, y + h, z + tz]
  const cen = [x + tx * 0.3, y + h * 0.4, z + tz * 0.3]
  const style = { color: col, kind: KIND.ROCK, aoLow: 0.5, jitter: 0.06 }
  for (let q = 0; q < sides; q++) {
    const q2 = (q + 1) % sides
    oQuad(S, base[q], base[q2], mid[q2], mid[q], cen, style)
    oTri(S, mid[q], mid[q2], tip, cen, { color: col, kind: KIND.ROCK, jitter: 0.05 })
  }
  if (glowCol && T) {
    T.beam([(base[0][0] + base[1][0]) / 2, y + h * 0.1, (base[0][2] + base[1][2]) / 2], [(mid[0][0] + mid[1][0]) / 2, y + h * 0.6, (mid[0][2] + mid[1][2]) / 2], 0.35, 0.2, { color: glowCol, kind: KIND.PLAIN, glow: 1.6 })
  }
  return tip
}

// Raven: body, head, beak, wings (spread or folded), tail
function raven(T, x, y, z, yaw, s, spread = false) {
  T.push(x, y, z, yaw)
  const blk = { color: '#14151c', kind: KIND.PLAIN, rough: 0.5 }
  T.sphere(0, 0, 0, 0.55 * s, 0.4 * s, 0.9 * s, 6, 5, blk)
  T.sphere(0, 0.28 * s, 0.95 * s, 0.26 * s, 0.26 * s, 0.3 * s, 5, 4, blk)
  T.rod([0, 0.26 * s, 1.15 * s], [0, 0.14 * s, 1.65 * s], 0.11 * s, 0.02 * s, 4, blk)
  T.tri([-0.2 * s, 0, -0.7 * s], [0.2 * s, 0, -0.7 * s], [0, -0.1 * s, -1.9 * s], blk); T.tri([0.2 * s, 0, -0.7 * s], [-0.2 * s, 0, -0.7 * s], [0, -0.1 * s, -1.9 * s], blk)
  for (const sg of [-1, 1]) {
    if (spread) {
      const a = [sg * 0.3 * s, 0.1 * s, 0.4 * s], b = [sg * 3.2 * s, 0.7 * s, 0.1 * s], c = [sg * 2.9 * s, 0.4 * s, -1.2 * s], d = [sg * 0.3 * s, 0.1 * s, -0.7 * s]
      T.quad(a, b, c, d, blk); T.quad(d, c, b, a, blk)
    } else {
      const a = [sg * 0.4 * s, 0.2 * s, 0.5 * s], b = [sg * 0.55 * s, 0.1 * s, -1.4 * s], c = [sg * 0.2 * s, 0.1 * s, -1.4 * s]
      T.tri(a, b, c, blk); T.tri(c, b, a, blk)
    }
  }
  T.sphere(0.12 * s, 0.34 * s, 1.1 * s, 0.05 * s, 0.05 * s, 0.05 * s, 4, 3, { color: '#ffd080', kind: KIND.PLAIN, glow: 1.5 })
  T.pop()
}

// ---- SINDRI'S ANVIL ----
FEATURES.smithy = {
  prepare(isle) {
    const dirt = lin('#4a3f38'), cinder = lin('#2e2826')
    return {
      tint: (x, y, z, u, col) => {
        const lx = x - isle.x, lz = z - isle.z
        const d = Math.hypot(lx, lz)
        if (d < 62) { col.lerp(dirt, ss(62, 38, d) * 0.9); if (d < 52) { col.lerp(cinder, 0.5); return { kind: KIND.ROCK, rough: 0.9, ao: 0.9 } } }
        return null
      },
    }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0.3, () => {
      // the great forge hall: heavy megalithic masonry under a slate roof, three chimneys
      G.place(-18, L(-18, -10), -10, 0, () => {
        const len = 52, wid = 24, wh = 11
        S.box(0, 1.2, 0, wid + 3, 2.4, len + 3, { color: C.sandD, kind: KIND.STONE, aoLow: 0.5 })
        S.box(0, 2.4 + wh / 2, 0, wid, wh, len, { color: '#a89678', kind: KIND.STONE, aoLow: 0.55, jitter: 0.05 })
        for (let i = 0; i <= 6; i++) for (const sx of [-1, 1]) S.box(sx * (wid / 2 + 0.5), 2.4 + wh / 2, -len / 2 + (len * i) / 6, 2.2, wh + 1, 2.2, { color: C.lime, kind: KIND.STONE, aoLow: 0.4 })
        for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) T.box(sx * (wid / 2 + 0.15), 2.4 + wh * 0.55, -len / 2 + len / 12 + (len * i) / 6, 0.3, 3.2, 3.4, { color: '#ff9a40', kind: KIND.PLAIN, glow: 2.0 })
        for (const sz of [-1, 1]) { T.box(0, 2.4 + 3.2, sz * (len / 2 + 0.2), 8, 6.4, 0.4, { color: '#ff7a2a', kind: KIND.PLAIN, glow: 2.6 }); T.box(0, 2.4 + 6.9, sz * (len / 2 + 0.4), 10.5, 0.9, 0.8, { color: C.iron, kind: KIND.IRON }) }
        const R = curvedRoof(S, 0, 2.4 + wh, 0, wid, len, 9, { color: '#4d5a6e', kind: KIND.SHINGLE, jitter: 0.06 }, { overhang: 1.6, lift: 2.8, under: { color: '#2a2a30', kind: KIND.STONE } })
        for (const sz of [-1, 1]) { S.tri([-wid / 2, 2.4 + wh, sz * len / 2], [wid / 2, 2.4 + wh, sz * len / 2], [0, 2.4 + wh + 9, sz * len / 2], { color: '#a89678', kind: KIND.STONE }); S.tri([wid / 2, 2.4 + wh, -sz * len / 2], [-wid / 2, 2.4 + wh, -sz * len / 2], [0, 2.4 + wh + 9, -sz * len / 2], { color: '#a89678', kind: KIND.STONE }) }
        const ridge = []
        for (let i = 0; i <= 10; i++) { const z = -len / 2 - 1.5 + ((len + 3) * i) / 10; ridge.push([0, R.ridgeY(z) + 0.2, z]) }
        T.tube(ridge, 0.5, 5, { color: C.iron, kind: KIND.IRON })
        for (const sz of [-1, 1]) gableFinial(T, 0, R.ridgeY(sz * (len / 2 + 1.6)) - 0.2, sz * (len / 2 + 1.6), 1.6, sz, { color: C.iron, kind: KIND.IRON }, C.gold)
        for (let k = 0; k < 3; k++) {
          const cz = -16 + k * 16, cx = k === 1 ? 4 : -3
          const ch = 36 + k * 4
          S.cylinder(cx, 2.4 + wh + 3, cz, 6.4 * 1.414, 4.0 * 1.414, ch + 3 - 5.2, 4, { color: '#6d6358', kind: KIND.STONE, aoLow: 0.2, jitter: 0.05 }, { phase: Math.PI / 4 })
          S.box(cx, 2.4 + wh + 9 + ch - 5.2, cz, 9.4, 2.4, 9.4, { color: C.sandD, kind: KIND.STONE })
          S.box(cx, 2.4 + wh + 9 + ch - 3.6, cz, 8.6, 1.4, 8.6, { color: '#4a4036', kind: KIND.STONE })
          T.box(cx, 2.4 + wh + 9 + ch - 2.7, cz, 6.4, 0.5, 6.4, { color: '#ff7a2a', kind: KIND.PLAIN, glow: 3.0 })
          for (const bnd of [0.3, 0.6]) T.cylinder(cx, 2.4 + wh + 9 + ch * bnd - 6, cz, (6.4 - bnd * 2.4 * 0.5) * 1.414 + 0.3, (6.4 - bnd * 2.4 * 0.5) * 1.414 + 0.3, 0.9, 4, { color: C.gold, kind: KIND.GOLD }, { phase: Math.PI / 4 })
          G.abox(cx, 2.4 + wh + 9 + ch / 2 - 6, cz, 6.4, ch, 6.4)
          G.apt(cx, 2.4 + wh + 9 + ch - 3, cz, 2)
          if (k === 2) G.poi('beacon-spot', cx, 2.4 + wh + 9 + ch - 2, cz, { name: 'Chimney of Sindri' })
        }
        G.abox(0, 2.4 + wh / 2, 0, wid + 4, wh + 9, len + 4)
        G.aseg([0, 2.4 + wh + 9, -len / 2 - 1], [0, 2.4 + wh + 9, len / 2 + 1], 1.2)
      })
      // the giant anvil on its stone plinth
      G.place(38, L(38, 14), 14, 0.9, () => {
        S.box(0, 2, 0, 30, 4, 18, { color: C.sandD, kind: KIND.STONE, aoLow: 0.5 })
        S.box(0, 4.8, 0, 24, 1.6, 13, { color: C.lime, kind: KIND.STONE })
        const iron = { color: '#34353d', kind: KIND.IRON, jitter: 0.06 }
        S.box(0, 7.4, 0, 14, 5, 6.4, iron)
        S.box(0, 11.4, 0, 18, 3.6, 8.6, { color: '#3e3f48', kind: KIND.IRON })
        S.box(0, 13.4, 0, 30, 1.2, 9.6, { color: '#5a5c66', kind: KIND.IRON, rough: 0.3 })
        T.rod([-12, 12, 0], [-24, 12.8, 0], 3.4, 0.5, 9, { color: '#4a4b54', kind: KIND.IRON })
        T.box(2, 14.4, 0, 9, 1.2, 3.2, { color: '#ff7a2a', kind: KIND.PLAIN, glow: 3.0 })
        T.box(2, 14.5, 0, 6, 0.4, 2.2, { color: '#ffd080', kind: KIND.PLAIN, glow: 3.4 })
        G.abox(0, 9, 0, 30, 14, 10)
        G.apt(-24, 12.8, 0, 2); G.apt(14, 15, 0, 2)
        G.poi('apple-spot', -20, 13.8, 0, { note: 'horn of the great anvil' })
        S.rod([8, 4.4, 9.5], [8, 22, 11], 0.8, 0.6, 8, { color: C.timberL, kind: KIND.WOOD })
        S.box(8, 23.6, 11.5, 6.4, 4.2, 4.2, { color: '#3e3f48', kind: KIND.IRON })
        T.box(8, 23.6, 11.5, 6.6, 0.5, 4.4, { color: C.gold, kind: KIND.GOLD })
      })
      for (let k = 0; k < 6; k++) {
        const x = 20 + (k % 3) * 5, z = -34 + Math.floor(k / 3) * 5, y = L(x, z)
        for (let r = 0; r < 4; r++) S.box(x, y + 0.5 + r * 1.0, z, 4.2 - r * 0.5, 1.0, 2.4, { color: r % 2 ? '#8a6a3a' : C.goldD, kind: KIND.GOLD, jitter: 0.1 })
      }
      for (let k = 0; k < 5; k++) { const a = rng.range(0, TAU), d = rng.range(36, 54), x = Math.cos(a) * d, z = Math.sin(a) * d; S.sphere(x, L(x, z) + 0.5, z, rng.range(3, 6), rng.range(1.5, 3), rng.range(3, 6), 8, 5, { color: '#2a2628', kind: KIND.ROCK, ao: 0.8 }, { top: true }) }
      G.place(-48, L(-48, 22), 22, 0.3, () => {
        for (const sx of [-1, 1]) S.box(sx * 7, 11, 0, 1.4, 22, 1.4, { color: C.timber, kind: KIND.WOOD })
        S.box(0, 22.5, 0, 16, 1.4, 1.6, { color: C.timber, kind: KIND.WOOD })
        T.rod([0, 22, 0], [0, 10, 0], 0.18, 0.18, 4, { color: C.iron, kind: KIND.IRON })
        T.box(0, 9, 0, 1.6, 1.6, 1.6, { color: C.iron, kind: KIND.IRON })
        G.abox(0, 11, 0, 16, 23, 2)
      })
      for (let k = 0; k < 6; k++) { const [x, z] = ringPos(k, 6, 60, 0.2); brazier(G, x, L(x, z), z, 1.3, 2.8) }
    })
  },
}

// ---- VÍGRÍÐR SHARDS ----
FEATURES.shards = {
  prepare() {
    const slate = lin('#2e3448')
    return { tint: (x, y, z, u, col) => { col.lerp(slate, 0.75); return { kind: KIND.PLAIN, rough: 0.9 } } }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      const cols = ['#3a4560', '#46506c', '#2f3850', '#56607c', '#3c4a6a'].map(lin)
      for (let k = 0; k < 20; k++) {
        const a = rng.range(0, TAU), d = k === 0 ? 0 : Math.sqrt(rng.next()) * 46
        const x = Math.cos(a) * d, z = Math.sin(a) * d
        const h = k === 0 ? 74 : k < 5 ? rng.range(32, 52) : rng.range(8, 26)
        const w = k === 0 ? 7.5 : k < 5 ? rng.range(3.5, 5.5) : rng.range(1.6, 3.4)
        const lean = k === 0 ? 0.12 : rng.range(0.1, 0.35)
        const lx = Math.cos(a + 0.7) * h * lean, lz = Math.sin(a + 0.7) * h * lean
        const y = L(x, z)
        const tip = rockShard(S, T, x, y, z, h, w, lx, lz, cols[k % cols.length], k % 3 === 0 ? '#9fd0ff' : null, 5 + (k % 2), k)
        if (h > 20) { G.apt(tip[0], tip[1] - 1, tip[2], 1.4); G.aseg([x, y + 2, z], [tip[0], tip[1] - 2, tip[2]], w * 0.4) }
        if (k === 2 || k === 3) G.poi('apple-spot', tip[0], tip[1] - 6, tip[2], { note: 'high on a shard' })
      }
      for (let k = 0; k < 18; k++) {
        const a = rng.range(0, TAU), d = rng.range(10, 54), x = Math.cos(a) * d, z = Math.sin(a) * d
        rockShard(S, null, x, L(x, z), z, rng.range(2, 6), rng.range(1, 2.2), rng.range(-1.5, 1.5), rng.range(-1.5, 1.5), cols[k % 5], null, 5, k + 30)
      }
    })
  },
}

// ---- HEIÐRÚN'S MEADOW ----
FEATURES.meadow = {
  prepare(isle) {
    const flowers = ['#c9a92f', '#d8d0b4', '#9a6bbf', '#c0472f'].map(lin), dirt = lin('#8a7550')
    return {
      tint: (x, y, z, u, col) => {
        const n = isle.N.n2(x * 0.05 + 9, z * 0.05 - 3), m = isle.N.n2(x * 0.17, z * 0.17 + 5)
        if (n > 0.25 && u < 0.85) col.lerp(flowers[Math.floor((m * 0.5 + 0.5) * 4) % 4], 0.35 * ss(0.25, 0.6, n))
        const lx = x - isle.x, lz = z - isle.z
        if (Math.hypot(lx - 8, lz - 52) < 14) col.lerp(dirt, 0.5)
        return null
      },
    }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      G.place(-28, L(-28, -14), -14, 0, () => {
        const tr = greatTree(G, { H: 66, R0: 5.2, spread: 34, rng, boughs: 8, crown: 36, leaf: ['#4f6f2b', '#657f2f', '#7c8a34', '#a08a2c'], seed: 1 })
        S.cylinder(0, -2, 0, 6.5, 5.5, 3, 12, { color: '#4a3a2c', kind: KIND.WOOD })
        G.poi('apple-spot', tr.leaves[4][0], tr.leaves[4][1] + 2, tr.leaves[4][2], { note: 'bough of the meadow ash' })
        G.poi('apple-spot', tr.leaves[9][0], tr.leaves[9][1] + 2, tr.leaves[9][2], { note: 'high bough' })
      })
      G.place(34, L(34, 20), 20, 0.5, () => longhouse(G, { len: 44, wid: 15, wallH: 6, roofH: 9, roof: '#5a4632', lift: 2.8 }))
      G.place(52, L(52, -26), -26, -0.3, () => staveTower(G, { w: 9, tiers: 3, tierH: 7, taper: 0.8, roofH: 4.5, spireH: 9, stone: 1.5 }))
      G.place(8, L(8, 52), 52, 0, () => {
        for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; S.box(Math.cos(a) * 9, 0.9, Math.sin(a) * 9, 0.4, 1.8, 0.4, { color: C.timber, kind: KIND.WOOD }); T.beam([Math.cos(a) * 9, 1.5, Math.sin(a) * 9], [Math.cos(a + TAU / 16) * 9, 1.5, Math.sin(a + TAU / 16) * 9], 0.2, 0.2, { color: C.timberL, kind: KIND.WOOD }) }
        S.sphere(0, 1.6, 0, 1.4, 0.8, 0.6, 7, 5, { color: C.gold, kind: KIND.GOLD }); S.sphere(1.5, 2.2, 0, 0.45, 0.45, 0.4, 6, 4, { color: C.gold, kind: KIND.GOLD })
        T.rod([1.7, 2.5, 0.2], [1.2, 3.4, 0.4], 0.07, 0.02, 4, st(C.gold, KIND.GOLD)); T.rod([1.7, 2.5, -0.2], [1.2, 3.4, -0.4], 0.07, 0.02, 4, st(C.gold, KIND.GOLD))
        for (const [x, z] of [[-0.8, 0.3], [-0.8, -0.3], [0.7, 0.3], [0.7, -0.3]]) T.rod([x, 1.1, z], [x, 0.0, z], 0.1, 0.07, 4, st(C.gold, KIND.GOLD))
      })
      for (let k = 0; k < 9; k++) {
        const a = rng.range(0, TAU), d = rng.range(58, 100), x = Math.cos(a) * d, z = Math.sin(a) * d
        if (Math.hypot(x - 34, z - 20) < 34) continue
        G.place(x, L(x, z), z, 0, () => greatTree(G, { H: rng.range(14, 22), R0: 1.4, spread: 8, rng, boughs: 4, crown: 12, leaf: ['#5f7a2c', '#7c8a34', '#8c8a30', '#a79a3a'], seed: 10 + k }))
      }
      for (let k = 0; k < 24; k++) {
        const [x, z] = ringPos(k, 24, 104 + 4 * Math.sin(k), 0.1)
        G.F.sphere(x, L(x, z) + 0.8, z, 3.2, 1.8, 3.2, 7, 5, { color: '#4b6a2b', kind: KIND.LEAF, ao: 0.8, jitter: 0.1 })
      }
      G.place(-60, L(-60, 40), 40, 0.4, () => runestone(G, { h: 9, w: 2.6, t: 1.4, col: '#a39784', rng, glow: 1.1 }))
    })
  },
}

// ---- WATCH ROCK ----
FEATURES.watch = {
  prepare() { return { tint: () => null } },
  build(isle, ctx, G) {
    const { S, T } = G, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0.2, () => {
      const info = staveTower(G, { w: 17, tiers: 4, tierH: 11, taper: 0.8, roofH: 6, base: 0, spireH: 0, stone: 36, glow: 1.6 })
      const top = info.top
      S.cylinder(0, top - 3, 0, 1.2, 1.2, 6, 8, { color: C.timber, kind: KIND.WOOD })
      S.cylinder(0, top + 3, 0, 4.4, 2.4, 3.4, 12, { color: C.iron, kind: KIND.IRON }, { capTop: false })
      T.cylinder(0, top + 6.2, 0, 3.8, 3.8, 0.5, 12, { color: C.gold, kind: KIND.GOLD })
      T.sphere(0, top + 7.0, 0, 3.4, 2.2, 3.4, 9, 6, { color: '#ff7a2a', kind: KIND.PLAIN, glow: 2.6 }, { top: true })
      T.cylinder(0, top + 6.8, 0, 2.4, 0, 5.2, 8, { color: '#ffd080', kind: KIND.PLAIN, glow: 2.4 })
      G.poi('beacon-spot', 0, top + 6.6, 0, { name: 'Watch Rock Beacon' })
      G.apt(0, top + 9, 0, 2.5)
      G.place(-32, L(-32, 12), 12, 1.0, () => longhouse(G, { len: 24, wid: 10, wallH: 4.6, roofH: 6, roof: C.slate, lift: 1.8 }))
      for (let k = 0; k < 6; k++) { const [x, z] = ringPos(k, 6, 24, 0.5); brazier(G, x, L(x, z), z, 1.2, 2.4) }
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + 0.4, x = Math.cos(a) * 45, z = Math.sin(a) * 45
        banner(G, x, L(x, z), z, { h: 16, bw: 3.6, bh: 8, col: k % 2 ? C.ochre : C.blue, yaw: a })
      }
      G.poi('apple-spot', 0, 38, 12, { note: 'stone gallery of the watchtower' })
    })
  },
}

// ---- ISLE OF FALLS ----
FEATURES.falls = {
  prepare(isle) {
    const falls = [0.6, 1.9, 3.2, 4.3, 5.4].map((a, k) => a + 0.12 * k)
    isle.cfg.fallAngles = falls
    isle.cfg.lake = { x: 4, z: -6, r: 46 }
    isle.cfg.shape = (is, lx, lz, u, th) => {
      const lk = isle.cfg.lake
      const dl = Math.hypot(lx - lk.x, lz - lk.z)
      let h = -3.4 * (1 - ss(lk.r * 0.78, lk.r * 1.25, dl))
      h += 2.2 * ss(lk.r * 1.1, lk.r * 1.5, dl) * (1 - ss(0.7, 1.0, u))
      const d = Math.hypot(lx, lz)
      for (const a of falls) {
        let dth = Math.abs(th - a); if (dth > Math.PI) dth = TAU - dth
        const perp = d * Math.sin(Math.min(dth, 1.2))
        if (dth < 1.0 && d > lk.r * 0.8) h -= 3.0 * Math.exp(-((perp / 5) ** 2)) * ss(lk.r * 0.8, lk.r * 1.1, d)
      }
      return h
    }
    const sand = lin('#b9a77f')
    return {
      tint: (x, y, z, u, col) => {
        const lk = isle.cfg.lake, dl = Math.hypot(x - isle.x - lk.x, z - isle.z - lk.z)
        if (dl < lk.r * 1.12) col.lerp(sand, ss(lk.r * 1.12, lk.r * 0.9, dl) * 0.8)
        return null
      },
    }
  },
  build(isle, ctx, G, lakes) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    const lk = isle.cfg.lake
    const wy = isle.top - 1.9
    waterDisc(G, lakes, { deep: '#1f4a63', shallow: '#4aa0a8' }, isle.x + lk.x, wy, isle.z + lk.z, lk.r * 1.02, 44)
    isle.cfg.fallAngles.forEach((a, k) => {
      const Rr = isle.rr(a)
      const b = ctx.builder('isles-lake', { collide: false })
      const pts = []
      const d0 = lk.r * 0.9
      for (let s = 0; s <= 14; s++) { const d = d0 + (Rr * 0.985 - d0) * (s / 14); pts.push([isle.x + Math.cos(a) * d, isle.z + Math.sin(a) * d]) }
      gridT(b, 14, 1, (i, j) => {
        const p = pts[i], x = p[0], z = p[1]
        const hw = (j ? 1 : -1) * (3.4 + 0.5 * Math.sin(i))
        const gx = x - Math.sin(a) * hw, gz = z + Math.cos(a) * hw
        const y = Math.min(wy + 0.1, isle.ground(x, z) + 0.9)
        return { x: gx, y, z: gz, nx: 0, ny: 1, nz: 0, r: 1, g: 1, b: 1 }
      }, { collide: false })
      lakes.push({ b, mat: lakeMaterial({ deep: '#2a5c70', shallow: '#5ab0b4', cx: 0, cz: 0, rad: 1 }) })
      const p = pts[14]
      const gy = isle.ground(p[0], p[1])
      waterfall(G, p[0], Math.min(wy, gy + 1.2), p[1], Math.cos(a), Math.sin(a), 8 + (k % 3) * 2, 150 + k * 20, 2)
      T.sphere(p[0] + Math.cos(a) * 3, Math.min(wy, gy + 1.2) - 2, p[1] + Math.sin(a) * 3, 4, 2, 4, 6, 4, { color: '#8a7a68', kind: KIND.ROCK })
    })
    G.place(isle.x, isle.top, isle.z, 0, () => {
      G.place(lk.x, wy - isle.top + 0.2, lk.z - lk.r - 20, 0, () => longhouse(G, { len: 30, wid: 12, wallH: 5, roofH: 7, roof: C.shingle, lift: 2.2 }))
      G.place(lk.x + lk.r * 0.9, wy - isle.top + 0.3, lk.z + 6, 0, () => {
        S.box(-6, 0, 0, 16, 0.6, 3.4, { color: C.timberL, kind: KIND.WOOD })
        for (let i = 0; i < 6; i++) S.box(-12 + i * 3, -1.5, i % 2 ? 1.5 : -1.5, 0.5, 3.2, 0.5, { color: C.timber, kind: KIND.WOOD })
        brazier(G, 1.4, 0, 0, 0.9, 2.2)
        G.poi('apple-spot', -6, 4, 0, { note: 'jetty over the lake' })
      })
      for (let k = 0; k < 10; k++) {
        const a = rng.range(0, TAU), d = rng.range(60, 100), x = lk.x + Math.cos(a) * d, z = lk.z + Math.sin(a) * d
        if (Math.hypot(x, z) > isle.rr(Math.atan2(z, x)) * 0.86) continue
        if (Math.hypot(x - lk.x, z - lk.z - (-lk.r - 20)) < 26) continue
        G.place(x, L(x, z), z, 0, () => greatTree(G, { H: rng.range(16, 28), R0: 1.6, spread: 10, rng, boughs: 4, crown: 14, leaf: ['#4f6f2b', '#657f2f', '#7c8a34'], seed: 20 + k }))
      }
      for (let k = 0; k < 5; k++) { const a = k * 1.3 + 0.2, x = lk.x + Math.cos(a) * 62, z = lk.z + Math.sin(a) * 62; G.place(x, L(x, z), z, a, () => runestone(G, { h: 7, w: 2.4, t: 1.2, col: '#a39784', rng, glow: 0.9 })) }
    })
  },
}

// ---- RAVEN SPIRE ----
FEATURES.raven = {
  prepare() { return { tint: () => null } },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      const NS = new Noise('needle')
      const nb = [14, 0]
      rockPillar(S, NS, { cx: nb[0], cz: nb[1], y0: L(nb[0], nb[1]) - 3, h: 91, r: 11, taper: 0.93, flare: 0.5, seed: 2, A: 12, V: 26, lean: [0.06, 0.04], moss: false, tipR: 0.5 })
      G.acyl(nb[0], L(nb[0], nb[1]), nb[1], 7, 84)
      G.apt(nb[0] + 3, L(nb[0], nb[1]) + 86, nb[1], 2)
      const ty = L(nb[0], nb[1]) + 70
      S.cylinder(nb[0] + 3, ty, nb[1], 6, 4, 1.2, 9, { color: C.timber, kind: KIND.WOOD })
      for (let k = 0; k < 7; k++) { const a = rng.range(0, TAU), d = rng.range(1, 5); raven(T, nb[0] + 3 + Math.cos(a) * d, ty + 1.5, nb[1] + Math.sin(a) * d, rng.range(0, TAU), 1.0) }
      G.place(-14, L(-14, 4), 4, -0.4, () => {
        staveTower(G, { w: 11, tiers: 3, tierH: 7, taper: 0.8, roofH: 4.5, spireH: 9, stone: 1.6, glow: 1.8 })
        for (const sx of [-1, 1]) {
          S.cylinder(sx * 11, 0, 8, 1.8, 1.4, 7, 8, { color: C.lime, kind: KIND.STONE, aoLow: 0.4 })
          raven(S, sx * 11, 8.6, 8, sx * 0.5 + 0.3, 2.2)
          T.box(sx * 11, 3, 9.7, 0.2, 3, 1.0, st(C.rune, KIND.RUNE, { glow: 1.4 }))
          G.acyl(sx * 11, 0, 8, 2, 7)
        }
        brazier(G, 0, 0, 12, 1.2, 2.4)
      })
      for (let k = 0; k < 4; k++) { const [x, z] = ringPos(k, 4, 38, 0.7); G.place(x, L(x, z), z, 0, () => { runestone(G, { h: 6, w: 2, t: 1.1, yaw: faceYaw(Math.atan2(z, x)), col: '#a39784', rng, glow: 1.0 }) }) }
      for (let k = 0; k < 9; k++) {
        const a = k * 0.7, R = 32 + k * 5, y = 40 + (k % 4) * 9
        raven(T, Math.cos(a) * R, y, Math.sin(a) * R, -a + Math.PI / 2, 1.6, true)
      }
      G.poi('apple-spot', nb[0] + 3, ty + 3, nb[1], { note: 'raven nest' })
    })
  },
}

// ---- MÍMISBRUNNR ----
FEATURES.mimir = {
  prepare(isle) {
    isle.cfg.shape = (is, lx, lz) => -3.0 * (1 - ss(8, 24, Math.hypot(lx, lz + 6)))
    const slate = lin('#6a6a72')
    return { tint: (x, y, z, u, col) => { const d = Math.hypot(x - isle.x, z - isle.z - 6); if (d < 32) { col.lerp(slate, ss(32, 20, d) * 0.7); if (d < 28) return { kind: KIND.STONE, rough: 0.8 } } return null } }
  },
  build(isle, ctx, G, lakes) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    const px = 0, pz = -6
    const wy = isle.top - 2.0
    waterDisc(G, lakes, { deep: '#04101a', shallow: '#0d2c3e', glow: '#3a7ad0', glowAmt: 0.35 }, isle.x + px, wy, isle.z + pz, 18.5, 40)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      const y0 = wy - isle.top
      S.lathe(px, pz, [[19.5, y0 - 2], [19.5, y0 + 2.2], [17.4, y0 + 2.2], [17.4, y0 - 2]], 40, { color: '#8d8a86', kind: KIND.STONE, aoLow: 0.4, jitter: 0.05 })
      S.lathe(px, pz, [[22, y0 - 0.5], [22, y0 + 1.1], [19.5, y0 + 1.1]], 40, { color: '#a39f98', kind: KIND.STONE })
      T.lathe(px, pz, [[19.55, y0 + 1.3], [19.55, y0 + 1.7]], 56, st('#6fb0ff', KIND.RUNE, { glow: 1.1 }))
      G.place(px, L(px, pz - 26), pz - 26, 0, () => {
        S.box(0, 3, 0, 34, 6, 18, { color: '#7a7570', kind: KIND.STONE, aoLow: 0.5 })
        const hy = 6 + 12
        const stone = { color: '#97908a', kind: KIND.STONE, aoLow: 0.2, jitter: 0.03 }
        S.sphere(0, hy, 0, 9.2, 12.4, 9.0, 14, 10, stone)
        S.box(0, hy + 2.2, 7.8, 15, 2.6, 3.6, { color: '#8a837c', kind: KIND.STONE })
        S.box(0, hy - 1.2, 8.8, 3.6, 8.4, 3.8, stone)
        S.sphere(0, hy - 5.2, 8.4, 2.6, 1.8, 2.4, 8, 6, stone)
        for (const sx of [-1, 1]) {
          S.sphere(sx * 4.2, hy + 0.2, 8.6, 2.6, 1.4, 1.5, 8, 6, { color: '#6c665f', kind: KIND.STONE })
          T.sphere(sx * 4.2, hy + 0.1, 9.5, 1.5, 0.9, 0.6, 7, 5, { color: '#7ab6ff', kind: KIND.PLAIN, glow: 2.2 })
          S.sphere(sx * 6.4, hy - 5.8, 6.4, 3.2, 3.0, 2.6, 8, 6, stone)
          S.sphere(sx * 9.0, hy, 0, 1.8, 3.6, 2.6, 7, 5, stone)
        }
        for (let k = 0; k < 9; k++) {
          const sx = (k - 4) * 1.9, len = 14 - Math.abs(k - 4) * 1.5
          S.rod([sx, hy - 8, 6 + Math.abs(k - 4) * -0.3], [sx * 1.15, hy - 8 - len, 10.5], 1.5, 0.6, 7, { color: '#8d8680', kind: KIND.STONE })
        }
        T.beam([-9, hy + 5.5, 4], [9, hy + 5.5, 4], 0.7, 0.7, st(C.rune, KIND.RUNE, { glow: 1.8 }))
        G.acyl(0, 0, 0, 12, hy + 12)
        G.apt(0, hy + 13.5, 0, 3)
        G.poi('apple-spot', 0, hy + 13, 0, { note: 'crown of Mimir' })
      })
      G.place(-40, L(-40, 8), 8, 0, () => {
        S.cylinder(0, -1, 0, 2.2, 1.4, 22, 8, { color: '#3a2e28', kind: KIND.WOOD })
        for (let k = 0; k < 6; k++) {
          const a = k * 1.1, e = [Math.cos(a) * 14, 22 + k * 2 + 6, Math.sin(a) * 14]
          T.tube([[0, 14 + k * 1.2, 0], [e[0] * 0.5, e[1] - 3, e[2] * 0.5], e], (t) => 0.9 * (1 - t) + 0.12, 5, { color: '#3a2e28', kind: KIND.WOOD })
          G.aseg([0, 14 + k * 1.2, 0], e, 1.0)
        }
        G.acyl(0, 0, 0, 2.2, 22)
      })
      for (let k = 0; k < 6; k++) { const [x, z, a] = ringPos(k, 6, 38, 0.3); G.place(x, L(x, z + pz), z + pz, 0, () => runestone(G, { h: 8, w: 2.6, t: 1.3, yaw: faceYaw(a), col: '#8f8b86', rng, glow: 0.9 })) }
      for (let k = 0; k < 5; k++) { const [x, z] = ringPos(k, 5, 25, 0.1); brazier(G, x, L(x, z + pz), z + pz, 1.0, 1.6) }
    })
  },
}

// ---- VALKYRIE PERCH ----
FEATURES.perch = {
  prepare() { return { tint: () => null } },
  build(isle, ctx, G) {
    const { S, T } = G, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      const info = staveTower(G, { w: 10, tiers: 5, tierH: 10, taper: 0.84, roofH: 5, base: 0, spireH: 0, stone: 14, glow: 1.6 })
      const top = info.top
      S.cylinder(0, top - 2.6, 0, 2.4, 9.5, 2.6, 14, { color: C.timberD, kind: KIND.WOOD })
      S.cylinder(0, top - 0.1, 0, 9.5, 9.5, 0.8, 16, { color: C.timberL, kind: KIND.WOOD }, { capBottom: true })
      for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; T.box(Math.cos(a) * 9.2, top + 0.9, Math.sin(a) * 9.2, 0.3, 1.6, 0.3, st(C.gold, KIND.GOLD)) }
      T.tube(Array.from({ length: 33 }, (_, i) => [Math.cos((i / 32) * TAU) * 9.2, top + 1.6, Math.sin((i / 32) * TAU) * 9.2]), 0.18, 5, st(C.gold, KIND.GOLD))
      T.sphere(0, top + 1.4, 0, 1.6, 0.8, 1.6, 7, 5, { color: '#ffd9a0', kind: KIND.GOLD, glow: 1.2 })
      G.poi('perch', 0, top + 1.2, 0, { name: 'Valkyrie Perch' })
      G.apt(0, top + 6, 0, 2.5)
      G.apath(Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * TAU) * 9.4, top - 1.2, Math.sin((i / 8) * TAU) * 9.4]), 1.6)
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.3; banner(G, Math.cos(a) * 9, top + 0.4, Math.sin(a) * 9, { h: 11 + (k % 2) * 4, bw: 4, bh: 10, col: [C.ochre, C.blue, C.cream][k % 3], yaw: a + 1.4 }) }
      for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.8; banner(G, Math.cos(a) * 30, L(Math.cos(a) * 30, Math.sin(a) * 30), Math.sin(a) * 30, { h: 22, bw: 5, bh: 14, col: k % 2 ? C.red : C.verd, yaw: a, flag: k % 2 === 1 }) }
      for (let k = 0; k < 5; k++) { const [x, z] = ringPos(k, 5, 22, 0.6); brazier(G, x, L(x, z), z, 1.2, 2.2) }
      G.poi('apple-spot', 0, 36, 22, { note: 'gallery of the perch' })
    })
  },
}

// ---- LONG ISLE ----
FEATURES.long = {
  prepare(isle) {
    const worn = lin('#9a8a6c')
    return { tint: (x, y, z, u, col) => { const lx = x - isle.x, lz = z - isle.z; const al = lx * Math.cos(0.6) + lz * Math.sin(0.6), pe = -lx * Math.sin(0.6) + lz * Math.cos(0.6); if (Math.abs(pe) < 5 && Math.abs(al) < 160) { col.lerp(worn, 0.55); return { kind: KIND.STONE, rough: 0.85 } } return null } }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng
    const cs = Math.cos(0.6), sn = Math.sin(0.6)
    const gy = (x, z) => isle.ground(isle.x + x * cs + z * sn, isle.z - x * sn + z * cs) - isle.top
    G.place(isle.x, isle.top, isle.z, 0.6, () => {
      const hallAt = (cx, len, wid) => {
        G.place(cx, gy(cx, 0), 0, 0, () => {
          S.box(0, 0.6, 0, len + 2, 1.2, wid + 2, { color: C.sandD, kind: KIND.STONE, aoLow: 0.5 })
          const seg = 7
          for (let i = 0; i < seg; i++) for (const sz of [-1, 1]) {
            const h = rng.range(3, 14) * (rng.chance(0.2) ? 0.3 : 1)
            S.box(-len / 2 + (len * (i + 0.5)) / seg, 1.2 + h / 2, sz * wid / 2, len / seg - 0.2, h, 1.6, { color: '#a89678', kind: KIND.STONE, aoLow: 0.4, jitter: 0.06 })
          }
          for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const h = rng.range(2, 8); S.box(sx * len / 2, 1.2 + h / 2, -wid / 2 + (wid * (i + 0.5)) / 3, 1.6, h, wid / 3 - 0.2, { color: '#a89678', kind: KIND.STONE, aoLow: 0.4, jitter: 0.06 }) }
          for (let i = 0; i < 4; i++) { const x = -len / 2 + 4 + i * (len - 8) / 3; T.beam([x, 9, -wid / 2], [x, 15.5, 0], 0.7, 0.7, { color: C.timberD, kind: KIND.WOOD }); T.beam([x, 15.5, 0], [x, 9.5, wid / 2], 0.7, 0.7, { color: C.timberD, kind: KIND.WOOD }); if (i !== 1) T.beam([x, 9.4, -wid / 2], [x, 9.4, wid / 2], 0.5, 0.5, { color: C.timberD, kind: KIND.WOOD }) }
          T.beam([-len / 2 + 4, 15.6, 0], [len / 2 - 6, 15.6, 0], 0.7, 0.7, { color: C.timberD, kind: KIND.WOOD })
          G.abox(0, 5, 0, len + 2, 12, wid + 2)
          G.aseg([-len / 2 + 4, 15.4, 0], [len / 2 - 6, 15.4, 0], 1.0)
          for (let q = 0; q < 3; q++) brazier(G, -len * 0.25 + q * len * 0.25, 1.2, 0, 1.0, 1.6)
        })
      }
      hallAt(-100, 54, 21); hallAt(18, 78, 27); hallAt(128, 44, 19)
      for (let k = 0; k < 9; k++) {
        const x = -45 + k * 7, z = -14, y = gy(x, z)
        const h = rng.chance(0.4) ? rng.range(4, 9) : 18
        G.place(x, y, z, 0, () => {
          S.cylinder(0, 0, 0, 1.7, 1.4, h, 10, { color: C.lime, kind: KIND.MARBLE, aoLow: 0.3 })
          S.cylinder(0, 0, 0, 2.5, 2.5, 1.1, 10, { color: C.sand, kind: KIND.STONE })
          if (h > 12) { S.box(0, h + 0.7, 0, 3.6, 1.4, 3.6, { color: C.lime, kind: KIND.STONE }); G.acyl(0, 0, 0, 2, h + 1.4); G.apt(0, h + 2, 0, 1.5) }
        })
      }
      G.place(60, gy(60, 30), 30, 0, () => {
        S.box(-9, 19, 0, 6.4, 38, 6.4, { color: '#a89678', kind: KIND.STONE, aoLow: 0.4, jitter: 0.04 })
        S.box(-9, 39, 0, 8.4, 2.4, 8.4, { color: C.lime, kind: KIND.STONE })
        S.box(9, 8, 0, 6.4, 16, 6.4, { color: '#a89678', kind: KIND.STONE, aoLow: 0.4 })
        S.box(-9, 6, 0, 8.6, 1.6, 8.6, { color: C.sandD, kind: KIND.STONE })
        S.boxYaw(10, 2.2, 9, 20, 3.6, 5, 0.45, { color: '#b0a08a', kind: KIND.STONE, jitter: 0.04 })
        T.box(-9, 30, 3.25, 1.6, 10, 0.2, st(C.rune, KIND.RUNE, { glow: 1.2 }))
        G.abox(-9, 19, 0, 7, 38, 7); G.abox(9, 8, 0, 7, 16, 7)
        G.apt(-9, 41, 0, 2)
        G.poi('apple-spot', -9, 42, 0, { note: 'pier of the broken gate' })
      })
      for (let k = 0; k < 10; k++) { const x = rng.range(-150, 160), z = rng.range(-22, 22); G.place(x, gy(x, z), z, rng.range(0, TAU), () => { if (rng.chance(0.5)) runestone(G, { h: rng.range(4, 8), w: 2.2, t: 1.2, col: '#a39784', rng, glow: 0.7 }); else S.boxYaw(0, 0.8, 0, rng.range(3, 6), 1.6, rng.range(1.4, 2.4), 0, { color: '#a89678', kind: KIND.STONE }) }) }
    })
  },
}

// ---- SHARD ARCH ----
FEATURES.arch = {
  prepare() { return { tint: () => null } },
  build(isle, ctx, G) {
    const { S, T } = G, L = lg(isle)
    const NS = new Noise('arch')
    G.place(isle.x, isle.top, isle.z, 0.4, () => {
      const span = 32, hgt = 62
      const pts = []
      for (let i = 0; i <= 30; i++) { const t = i / 30, a = t * Math.PI; pts.push([Math.cos(a) * span, L(0, 0) - 6 + Math.pow(Math.sin(a), 0.85) * hgt, Math.sin(a * 3) * 2]) }
      rockTube(S, NS, pts, (t, th, i) => {
        const c = Math.cos(th), sn = Math.sin(th)
        const ridge = (1 - Math.abs(NS.n3(c * 2.2 + t * 6, sn * 2.2, t * 3))) * 0.22 + (1 - Math.abs(NS.n3(c * 5 + 4, sn * 5 + t * 9, 2))) * 0.08
        return (8.5 * (1 - 0.4 * Math.sin(t * Math.PI)) + 2.0) * (0.88 + ridge + 0.2 * NS.n3(c * 1.2, sn * 1.2, t * 4))
      }, { A: 14, seed: 4 })
      for (const sx of [-1, 1]) for (let q = 0; q < 4; q++) {
        const bx = sx * span + (q - 1.5) * 7 * sx, bz = (q % 2 ? 6 : -6)
        rockPillar(S, NS, { cx: bx, cz: bz, y0: L(bx, bz) - 2, h: 8 + q * 3, r: 5, taper: 0.7, flare: 0.3, seed: q + sx * 3, A: 9, V: 8, moss: true, tipR: 1.5 })
      }
      G.apath(pts.filter((_, i) => i % 2 === 0).map((p) => [p[0], p[1] - 9, p[2]]), 3.0)
      G.apt(0, hgt + 10, 0, 3)
      G.poi('apple-spot', 0, hgt + 12, 0, { note: 'crown of the arch' })
      G.place(0, L(0, 0), 8, 0, () => staveTower(G, { w: 9, tiers: 3, tierH: 6.5, taper: 0.82, roofH: 4.2, spireH: 8, stone: 1.5 }))
      for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.5; banner(G, Math.cos(a) * 40, L(Math.cos(a) * 40, Math.sin(a) * 40), Math.sin(a) * 40, { h: 15, bw: 3.2, bh: 8, col: [C.verd, C.ochre, C.blue][k], yaw: a }) }
      for (let k = 0; k < 5; k++) { const [x, z] = ringPos(k, 5, 30, 0.3); brazier(G, x, L(x, z), z, 1.1, 2.2) }
    })
  },
}

// ---- STORM ANVIL ----
FEATURES.anvil = {
  prepare() {
    const dark = lin('#3a3840')
    return { tint: (x, y, z, u, col) => { col.lerp(dark, 0.6); return { kind: KIND.ROCK, rough: 0.8 } } }
  },
  build(isle, ctx, G) {
    const { S, T } = G, rng = G.rng, L = lg(isle)
    G.place(isle.x, isle.top, isle.z, 0, () => {
      const cols = ['#3b3943', '#46444e', '#2f2e37', '#52505a'].map(lin)
      for (let k = 0; k < 70; k++) {
        const a = rng.range(0, TAU), d = Math.sqrt(rng.next()) * 62
        const x = Math.round(Math.cos(a) * d / 5.2) * 5.2 + (Math.round(Math.sin(a) * d / 9) % 2) * 2.6, z = Math.round(Math.sin(a) * d / 4.5) * 4.5
        const y = L(x, z)
        const h = rng.range(3, 20) * (1 - ss(40, 70, Math.hypot(x, z)) * 0.7) + (Math.hypot(x, z) < 20 ? rng.range(4, 14) : 0)
        const r = 2.9 + rng.range(-0.2, 0.2)
        const poly = []
        for (let q = 0; q < 6; q++) { const aa = (q / 6) * TAU + 0.52; poly.push([x + Math.cos(aa) * r, z + Math.sin(aa) * r]) }
        S.prism(poly, y - 2, y + h, { color: cols[k % 4], kind: KIND.ROCK, aoLow: 0.5, jitter: 0.05 })
        if (h > 12) G.apt(x, y + h, z, 1.4)
      }
      S.cylinder(0, 0, 0, 13, 11, 3.2, 12, { color: '#5a5862', kind: KIND.STONE, aoLow: 0.4 })
      S.cylinder(0, 3.2, 0, 9, 8, 2.0, 12, { color: '#6a6870', kind: KIND.STONE })
      T.lathe(0, 0, [[8.6, 5.25], [7.6, 5.25]], 36, st(C.rune, KIND.RUNE, { glow: 1.8 }))
      S.cylinder(0, 5.2, 0, 3.2, 1.8, 1.4, 10, { color: C.iron, kind: KIND.IRON })
      T.sphere(0, 6.9, 0, 2.6, 1.8, 2.6, 8, 6, { color: '#7fb0ff', kind: KIND.PLAIN, glow: 2.6 }, { top: true })
      G.poi('beacon-spot', 0, 6.8, 0, { name: 'Stormbreak Beacon' })
      G.acyl(0, 0, 0, 12, 7)
      const rods = []
      for (let k = 0; k < 7; k++) {
        const [x, z] = k === 0 ? [0, 0.01] : ringPos(k - 1, 6, 36, 0.3)
        const h = k === 0 ? 76 : 44 + (k % 3) * 9
        const y = L(x, z)
        S.cylinder(x, y - 2, z, 3.0, 2.2, 5, 8, { color: '#5a5862', kind: KIND.STONE })
        S.rod([x, y, z], [x, y + h, z], 0.9, 0.22, 8, { color: C.iron, kind: KIND.IRON })
        for (let q = 0; q < 6; q++) T.cylinder(x, y + h * (0.12 + q * 0.13), z, 1.25 - q * 0.1, 1.25 - q * 0.1, 0.7, 8, { color: C.verd, kind: KIND.IRON, rough: 0.4 })
        T.rod([x, y + h, z], [x, y + h + 7, z], 0.2, 0.04, 5, { color: '#cfe0ff', kind: KIND.PLAIN, glow: 2.6 })
        T.sphere(x, y + h + 0.4, z, 0.8, 0.8, 0.8, 6, 4, { color: '#7fb0ff', kind: KIND.PLAIN, glow: 2.4 })
        G.aseg([x, y + 2, z], [x, y + h, z], 1.0); G.apt(x, y + h + 6, z, 1.6)
        rods.push([x, y + h * 0.78, z])
        if (k === 0) G.poi('apple-spot', x + 1.5, y + h * 0.5, z, { note: 'central rod' })
      }
      for (let k = 1; k < 7; k++) {
        const a = rods[k], b = rods[k % 6 + 1], pts = []
        for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t) - 9 * 4 * t * (1 - t), lerp(a[2], b[2], t)]) }
        T.tube(pts, 0.14, 4, { color: C.iron, kind: KIND.IRON })
        G.apath(pts, 0.8)
      }
    })
  },
}

// ---- TWIN PILLARS ----
FEATURES.twins = {
  prepare() { return { tint: () => null } },
  build(isle, ctx, G) {
    const { S, T } = G, L = lg(isle)
    const NS = new Noise('twins')
    const P = [{ x: -24, z: 0, h: 74, r: 13 }, { x: 24, z: 4, h: 60, r: 12 }]
    G.place(isle.x, isle.top, isle.z, 0, () => {
      P.forEach((p, idx) => {
        const y0 = L(p.x, p.z) - 3
        rockPillar(S, NS, { cx: p.x, cz: p.z, y0, h: p.h + 3, r: p.r, taper: 0.42, flare: 0.5, seed: idx * 5 + 1, A: 14, V: 24, moss: true, tipR: p.r * 0.7 })
        const ty = y0 + p.h + 3
        S.cylinder(p.x + 0.5, ty - 1.2, p.z, p.r * 0.72, p.r * 0.7, 2.4, 14, { color: '#5b6b2f', kind: KIND.TURF })
        G.place(p.x + 0.5, ty + 1.2, p.z, 0, () => staveTower(G, { w: idx ? 6 : 7, tiers: 2, tierH: 6, taper: 0.8, roofH: 3.6, spireH: 7, stone: 1 }))
        G.acyl(p.x, y0, p.z, p.r * 0.7, p.h + 3)
        brazier(G, p.x + 7, ty + 1.2, p.z + 3, 0.9, 2.2)
      })
      const pa = [P[0].x + 9, L(P[0].x, 0) - 3 + 50, P[0].z + 0.5]
      const pb = [P[1].x - 8.6, L(P[1].x, 0) - 3 + 50, P[1].z + 0.5]
      const n = 22, plankPts = []
      for (let i = 0; i <= n; i++) { const t = i / n; plankPts.push([lerp(pa[0], pb[0], t), lerp(pa[1], pb[1], t) - 3.2 * 4 * t * (1 - t), lerp(pa[2], pb[2], t)]) }
      for (let i = 0; i < n; i++) S.beam(plankPts[i], plankPts[i + 1], 4.4, 0.35, { color: i % 2 ? C.timberL : '#7a5638', kind: KIND.WOOD, jitter: 0.1 })
      for (const sz of [-2.3, 2.3]) {
        T.tube(plankPts.map((p) => [p[0], p[1] + 1.4, p[2] + sz]), 0.14, 4, { color: '#6a5a44', kind: KIND.WOOD })
        T.tube(plankPts.map((p) => [p[0], p[1] + 0.3, p[2] + sz]), 0.1, 4, { color: '#6a5a44', kind: KIND.WOOD })
        for (let i = 0; i <= n; i += 2) T.rod([plankPts[i][0], plankPts[i][1], plankPts[i][2] + sz], [plankPts[i][0], plankPts[i][1] + 1.4, plankPts[i][2] + sz], 0.1, 0.1, 4, { color: C.timber, kind: KIND.WOOD })
      }
      G.apath(plankPts, 2.6)
      G.poi('apple-spot', (pa[0] + pb[0]) / 2, plankPts[11][1] + 2.5, (pa[2] + pb[2]) / 2, { note: 'on the rope bridge' })
      G.place(0, L(0, 36), 36, 0, () => longhouse(G, { len: 22, wid: 9, wallH: 4.4, roofH: 5.6, roof: '#5a4632', lift: 1.6 }))
      for (let k = 0; k < 4; k++) { const [x, z] = ringPos(k, 4, 44, 1.0); brazier(G, x, L(x, z), z, 1.1, 2.0) }
    })
  },
}

// @@FEATURE_BODIES

// ---------------------------------------------------------------------------------------------
// Chains
// ---------------------------------------------------------------------------------------------
// A single chain link template: a stadium loop in the x-z plane, long axis along z
function linkLoop() {
  const L = 6.2, W = 3.4, rad = W / 2, half = (L - W) / 2
  const pts = []
  const n = 3
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; pts.push([Math.cos(a) * rad, 0, half + Math.sin(a) * rad]) }
  for (let i = 0; i <= n; i++) { const a = Math.PI + (i / n) * Math.PI; pts.push([Math.cos(a) * rad, 0, -half + Math.sin(a) * rad]) }
  pts.push(pts[0])
  return pts
}

function chainEnds(isles, spec, ctx) {
  const resolve = (name, other) => {
    if (name.startsWith('main:')) {
      const th = parseFloat(name.slice(5))
      const y = ISLAND.plateau - 30
      let r = islandRadius(th) - 2
      const ca = ctx.info.cliffAt
      if (ca) { const cp = ca(th, y); if (cp && isFinite(cp.r)) r = cp.r + 0.5 }
      return { p: [Math.cos(th) * r, y, Math.sin(th) * r], dirOut: [Math.cos(th), Math.sin(th)], main: true, th }
    }
    const isle = isles.find((i) => i.id === name)
    const th = Math.atan2(other[1] - isle.z, other[0] - isle.x)
    const R = isle.rr(th) * 0.92
    const x = isle.x + Math.cos(th) * R, z = isle.z + Math.sin(th) * R
    return { p: [x, isle.ground(x, z) - 4.5, z], dirOut: [Math.cos(th), Math.sin(th)], isle, th }
  }
  // each end needs the other's rough position first
  const guess = (name) => {
    if (name.startsWith('main:')) { const th = parseFloat(name.slice(5)); const r = islandRadius(th); return [Math.cos(th) * r, Math.sin(th) * r] }
    const isle = isles.find((i) => i.id === name); return [isle.x, isle.z]
  }
  return [resolve(spec.from, guess(spec.to)), resolve(spec.to, guess(spec.from))]
}

function buildChains(ctx, G, isles) {
  const CH = ctx.builder('isles-chain', { collide: false })
  const COL = ctx.builder('isles-chaincol', { collide: true }) // collision only, never added to the scene
  const HW = ctx.builder('isles-chainhw', { collide: true })
  const link = linkLoop()
  const iron = { color: '#34353d', kind: KIND.IRON, jitter: 0.12 }
  const ironB = { color: '#4a4640', kind: KIND.IRON, jitter: 0.12 }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qa = new THREE.Quaternion()
  const Tn = new THREE.Vector3(), Up = new THREE.Vector3(0, 1, 0), Sd = new THREE.Vector3(), Uu = new THREE.Vector3(), Pp = new THREE.Vector3()
  CHAINS.forEach((spec, ci) => {
    const [e0, e1] = chainEnds(isles, spec, ctx)
    const A = e0.p, B = e1.p
    const span = Math.hypot(B[0] - A[0], B[2] - A[2])
    const sag = span * 0.085 + 6
    const N = 160
    const pts = []
    for (let i = 0; i <= N; i++) { const t = i / N; pts.push([lerp(A[0], B[0], t), lerp(A[1], B[1], t) - sag * 4 * t * (1 - t), lerp(A[2], B[2], t)]) }
    // arc lengths
    const cum = [0]
    for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]))
    const total = cum[N], pitch = 4.8
    const nLinks = Math.floor((total - 4) / pitch)
    const at = (s, out) => {
      let i = 1
      while (i < N && cum[i] < s) i++
      const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1])
      out[0] = lerp(pts[i - 1][0], pts[i][0], t); out[1] = lerp(pts[i - 1][1], pts[i][1], t); out[2] = lerp(pts[i - 1][2], pts[i][2], t)
      return out
    }
    const pa = [0, 0, 0], pb = [0, 0, 0], pc = [0, 0, 0]
    const rv = ctx.rng('chain' + ci)
    for (let k = 0; k < nLinks; k++) {
      const s = 2 + k * pitch + (total - 4 - nLinks * pitch) / 2 + pitch * 0.5
      at(s, pa); at(Math.max(0, s - 1.5), pb); at(Math.min(total, s + 1.5), pc)
      Tn.set(pc[0] - pb[0], pc[1] - pb[1], pc[2] - pb[2]).normalize()
      Sd.crossVectors(Up, Tn).normalize()
      Uu.crossVectors(Tn, Sd).normalize()
      // alternate links by 90 degrees about the tangent
      const flat = k % 2 === 0
      const bx = flat ? Sd : Uu, by = flat ? Uu : Sd.clone().negate()
      m.makeBasis(bx, by, Tn).setPosition(pa[0], pa[1], pa[2])
      CH.push(m)
      CH.tube(link, 0.56, 5, k % 7 === 3 ? ironB : iron)
      CH.pop()
    }
    // collision proxy and hardware at the ends
    COL.tube(pts.filter((_, i) => i % 4 === 0).concat([pts[N]]), 1.7, 5, iron)
    for (const e of [e0, e1]) {
      const p = e.p
      const out = e.dirOut
      HW.push(p[0], p[1], p[2], Math.atan2(out[0], out[1]))
      HW.box(0, 0, 0.6, 9, 9, 2.4, { color: '#3a3a42', kind: KIND.IRON, aoLow: 0.6 })
      HW.box(0, 0, 2.0, 5.5, 5.5, 1.2, { color: '#4a4b54', kind: KIND.IRON })
      for (const sx of [-3.4, 3.4]) for (const sy of [-3.4, 3.4]) CH.sphere(sx, sy, 1.9, 0.55, 0.55, 0.55, 5, 4, { color: C.goldD, kind: KIND.GOLD })
      HW.pop()
      if (!e.main) {
        // bracketed into the isle rock: a stone buttress carrying the iron plate
        HW.push(p[0], p[1], p[2], Math.atan2(out[0], out[1]))
        HW.box(0, -1.5, -1.8, 12, 12, 4, { color: '#8a7a68', kind: KIND.ROCK, aoLow: 0.5 })
        HW.pop()
      }
    }
    // anchors: hooks along the chain, tether catches underneath
    const ap = []
    for (let s = 0; s <= total; s += 22) { at(s, pa); ap.push([pa[0], pa[1] - 0.8, pa[2]]) }
    ap.push([B[0], B[1] - 0.8, B[2]])
    ctx.anchors.path(ap, 2.6)
    ctx.info.chains = ctx.info.chains || []
    ctx.info.chains.push({ from: spec.from, to: spec.to, pts: ap })
  })
  ctx.addBuilder(CH, { chunk: 240, castShadow: true })
  ctx.addBuilder(HW, { chunk: 240 })
}


// ---------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------
export async function build(ctx) {
  const G = makeG(ctx)
  const isles = ISLES.map((d) => new Isle(d))
  ctx.info.isles = isles
  const lakes = []
  for (const isle of isles) {
    const feat = FEATURES[isle.id]
    const spec = feat && feat.prepare ? feat.prepare(isle, ctx, G) : {}
    buildTop(G, isle, spec && spec.tint)
    buildUnderside(G, isle, ctx)
    buildRoots(G, isle, ctx)
    scatterRocks(G, isle, ctx, Math.round(10 + isle.r * 0.2))
    if (isle.cfg.turfy !== 0) scatterShrubs(G, isle, ctx, Math.round(6 + isle.r * 0.1), ['#4b6a2b', '#5f7a2c', '#6f7f30', '#8a8a34', '#7a5a2c'])
    if (isle.cfg.crystals) crystals(G, isle, ctx, Math.round(isle.cfg.crystals), lin(isle.id === 'shards' ? '#6fa0e0' : '#4fb8e8'), isle.id === 'shards' ? 0.5 : 0.8, isle.id === 'shards' ? 0.8 : 0.5)
    // rim path on the top surface for the walkable edge
    const edge = []
    for (let i = 0; i <= 48; i += 2) { const th = (i / 48) * TAU, [x, z] = isle.rimPoint(th, 0.97); edge.push([x, isle.ground(x, z) - 0.5, z]) }
    ctx.anchors.path(edge, 1.6)
    G.rng = ctx.rng('feature-' + isle.id)
    if (feat && feat.build) feat.build(isle, ctx, G, lakes)
    await ctx.yield()
  }
  buildChains(ctx, G, isles)
  // meshes
  ctx.addBuilder(G.S, { chunk: 260 })
  ctx.addBuilder(G.T, { chunk: 260, castShadow: true })
  ctx.addBuilder(G.F, { material: 'foliage', chunk: 260, castShadow: false })
  for (const lk of lakes) ctx.addBuilder(lk.b, { material: lk.mat, chunk: 0, castShadow: false, receiveShadow: false })
  ctx.addBuilder(G.Wt, { material: lakeMaterial(), chunk: 0, castShadow: false, receiveShadow: false })
  ctx.addBuilder(G.Fl, { material: fallMaterial(), chunk: 0, castShadow: false, receiveShadow: false, renderOrder: 3 })
  // views
  const V = ctx.layout.VIEWS
  V.isleRunes = [[-575, 478, 1000], [-650, 436, 905]]
  V.isleShip = [[884, 356, 862], [850, 322, 944]]
  V.isleUrd = [[-1090, 335, -810], [-1180, 285, -930]]
  for (const i of isles) V['isle_' + i.id] = [[i.x - 1.1 * i.r, i.top + 0.55 * i.r + 20, i.z + 1.6 * i.r], [i.x, i.top + 12, i.z]]
  V.chains = [[610, 430, -560], [372, 400, -790]]
  V.islesFar = [[250, 760, 330], [-700, 400, 1000]]
  const tri = (b) => Math.round(b.triangleCount / 1000) + 'k'
}

