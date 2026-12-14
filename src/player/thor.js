// THOR character: model, procedural animation, verlet cape and Mjolnir.
// createThor(ctx) -> { root, update(dt, time, camera), getHand(side, out), getHammerHead(out), getChest(out), setVisible(bool) }
// Reads src/player/state.js every rendered frame. Pure procedural rigid-bone rig (no skinning): every bone
// owns one merged mesh, all sharing one world material (1 draw call per bone).
import * as THREE from 'three'
import { GeoBuilder, resolveStyle } from '../world/builder.js'
import { KIND, worldMaterial } from '../render/materials.js'
import { U } from '../render/uniforms.js'
import { player } from './state.js'
import { events } from '../core/events.js'

const TAU = Math.PI * 2
const PI = Math.PI
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const lerp = (a, b, t) => a + (b - a) * t
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt)
const wrapPi = (a) => a - TAU * Math.floor((a + PI) / TAU)
const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

// ------------------------------------------------------------------ palette (sRGB hex)
const C = {
  skin: '#c58c6c', skinD: '#a8725a', lip: '#9a5a48',
  tunic: '#173068', tunicD: '#10204c',
  iron: '#2b3552', ironL: '#3a4766', steel: '#6b7a99', ironD: '#1c2236',
  gold: '#d6a940', goldD: '#a47a2a',
  leather: '#4a2d1a', leatherD: '#2f1b10', leatherL: '#6c4528',
  fur: '#6d717b', furD: '#4a4d57', furL: '#8f939c',
  cape: '#7a1712', capeD: '#5a0f0c', trim: '#c9a13a',
  hair: '#94501f', hairL: '#c7843a', hairD: '#6e3512', beard: '#8a4519', beardL: '#b5692a',
  trouser: '#38354a', wrap: '#6a573a', boot: '#3a2315', bootL: '#5a3a20',
  rune: '#bfe4ff', eyeW: '#c9c4b8', iris: '#4a90d8',
}
const sk = (c, kind = KIND.PLAIN, o = {}) => ({ color: c, kind, ...o })
const SKIN = sk(C.skin, KIND.PLAIN, { rough: 0.58 })
const SKIND = sk(C.skinD, KIND.PLAIN, { rough: 0.62 })
const CLOTH = sk(C.tunic, KIND.CLOTH, { rough: 0.9 })
const CLOTHD = sk(C.tunicD, KIND.CLOTH, { rough: 0.9 })
const IRON = sk(C.iron, KIND.IRON, { rough: 0.42 })
const IRONL = sk(C.ironL, KIND.IRON, { rough: 0.36 })
const STEEL = sk(C.steel, KIND.IRON, { rough: 0.3 })
const IROND = sk(C.ironD, KIND.IRON, { rough: 0.5 })
const GOLD = sk(C.gold, KIND.GOLD, { rough: 0.3 })
const GOLDD = sk(C.goldD, KIND.GOLD, { rough: 0.38 })
const LEATH = sk(C.leather, KIND.PLAIN, { rough: 0.55 })
const LEATHD = sk(C.leatherD, KIND.PLAIN, { rough: 0.6 })
const LEATHL = sk(C.leatherL, KIND.PLAIN, { rough: 0.5 })
const FUR = sk(C.fur, KIND.PLAIN, { rough: 0.95, jitter: 0.1 })
const FURD = sk(C.furD, KIND.PLAIN, { rough: 0.95, jitter: 0.08 })
const FURL = sk(C.furL, KIND.PLAIN, { rough: 0.95, jitter: 0.08 })
const HAIR = sk(C.hair, KIND.PLAIN, { rough: 0.55 })
const HAIRL = sk(C.hairL, KIND.PLAIN, { rough: 0.5 })
const HAIRD = sk(C.hairD, KIND.PLAIN, { rough: 0.6 })
const BEARD = sk(C.beard, KIND.PLAIN, { rough: 0.6 })
const TROUSER = sk(C.trouser, KIND.CLOTH, { rough: 0.9 })
const WRAP = sk(C.wrap, KIND.CLOTH, { rough: 0.92 })
const BOOT = sk(C.boot, KIND.PLAIN, { rough: 0.5 })
const BOOTL = sk(C.bootL, KIND.PLAIN, { rough: 0.5 })
const RUNE = sk(C.rune, KIND.RUNE, { rough: 0.4 })

// Rest-pose joint positions (absolute, feet at y = 0, facing -z, +x = Thor's right).
const J = {
  pelvis: [0, 0.97, 0], spine: [0, 1.08, 0], chest: [0, 1.25, 0], neck: [0, 1.57, 0], head: [0, 1.70, 0],
  hairA: [0, 1.795, 0.115], hairB: [0, 1.585, 0.27],
}
for (const [n, sx] of [['L', -1], ['R', 1]]) {
  J['sh' + n] = [sx * 0.37, 1.50, 0]; J['el' + n] = [sx * 0.37, 1.16, 0]
  J['hip' + n] = [sx * 0.14, 0.95, 0]; J['kn' + n] = [sx * 0.135, 0.48, 0]; J['an' + n] = [sx * 0.13, 0.09, 0]
}
const ARM_UP = 0.34, ARM_LO = 0.37 // upper arm and forearm-to-grip lengths (IK)

// ------------------------------------------------------------------ geometry helpers
function mkb(name) { return new GeoBuilder(name, { capacity: 4096 }) }

// Smooth (Catmull-Rom) lookup in a table of rows [y, a, b, ...]
function crTable(tbl) {
  const n = tbl.length
  return (y, k) => {
    if (y <= tbl[0][0]) return tbl[0][k]
    if (y >= tbl[n - 1][0]) return tbl[n - 1][k]
    let i = 0
    while (y > tbl[i + 1][0]) i++
    const t = (y - tbl[i][0]) / (tbl[i + 1][0] - tbl[i][0])
    const p0 = tbl[Math.max(0, i - 1)][k], p1 = tbl[i][k], p2 = tbl[i + 1][k], p3 = tbl[Math.min(n - 1, i + 2)][k]
    const t2 = t * t, t3 = t2 * t
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  }
}
// torso half-widths [y, rx, rz]
const TORSO = crTable([[0.9, 0.2, 0.15], [1.0, 0.205, 0.155], [1.08, 0.215, 0.162], [1.18, 0.24, 0.176], [1.28, 0.295, 0.196],
  [1.38, 0.345, 0.212], [1.46, 0.358, 0.206], [1.52, 0.33, 0.186], [1.58, 0.19, 0.135], [1.64, 0.085, 0.085]])

const _a = [0, 0, 0], _b = [0, 0, 0], _c = [0, 0, 0], _d = [0, 0, 0], _e = [0, 0, 0]
// Parametric surface loft with finite-difference normals. fn(u, v, out[3]) must be defined slightly
// outside [0,1] (periodic in u). center(p, out) gives the axis point used to orient normals outward.
function loft(b, fn, nu, nv, style, o = {}) {
  const s = resolveStyle(style)
  const e = 1e-3
  const cen = o.center || ((p, out) => { out[0] = 0; out[1] = p[1]; out[2] = 0 })
  const diff = (p, q, out) => { out[0] = p[0] - q[0]; out[1] = p[1] - q[1]; out[2] = p[2] - q[2] }
  const cross = (p, q, out) => { out[0] = p[1] * q[2] - p[2] * q[1]; out[1] = p[2] * q[0] - p[0] * q[2]; out[2] = p[0] * q[1] - p[1] * q[0] }
  let sign = 1
  {
    const P = [0, 0, 0], A = [0, 0, 0], B = [0, 0, 0], Cc = [0, 0, 0], D = [0, 0, 0], du = [0, 0, 0], dv = [0, 0, 0], n = [0, 0, 0], ce = [0, 0, 0]
    fn(0.27, 0.5, P); fn(0.27 + e, 0.5, A); fn(0.27 - e, 0.5, B); fn(0.27, 0.5 + e, Cc); fn(0.27, 0.5 - e, D)
    diff(A, B, du); diff(Cc, D, dv); cross(du, dv, n); cen(P, ce)
    sign = n[0] * (P[0] - ce[0]) + n[1] * (P[1] - ce[1]) + n[2] * (P[2] - ce[2]) >= 0 ? 1 : -1
  }
  b.grid(nu, nv, (i, j) => {
    const u = i / nu, v = j / nv
    // one-sided at the v edges: profile curves (pow etc.) are only defined on 0..1
    fn(u, v, _a); fn(u + e, v, _b); fn(u - e, v, _c); fn(u, Math.min(1, v + e), _d); fn(u, Math.max(0, v - e), _e)
    const du = [_b[0] - _c[0], _b[1] - _c[1], _b[2] - _c[2]], dv = [_d[0] - _e[0], _d[1] - _e[1], _d[2] - _e[2]]
    let nx = (du[1] * dv[2] - du[2] * dv[1]) * sign, ny = (du[2] * dv[0] - du[0] * dv[2]) * sign, nz = (du[0] * dv[1] - du[1] * dv[0]) * sign
    let l = Math.hypot(nx, ny, nz)
    if (l < 1e-12) { const ce = [0, 0, 0]; cen(_a, ce); nx = _a[0] - ce[0]; ny = _a[1] - ce[1]; nz = _a[2] - ce[2]; l = Math.hypot(nx, ny, nz) || 1 }
    const t = o.tint ? o.tint(u, v, i, j) : 1
    return {
      x: _a[0], y: _a[1], z: _a[2], nx: nx / l, ny: ny / l, nz: nz / l,
      r: s.r * t, g: s.g * t, b: s.b * t, kind: s.kind, glow: s.glow, ao: o.ao ? o.ao(u, v) : s.ao, rough: s.rough,
    }
  }, { style, collide: false })
}

function torsoLoft(b, y0, y1, extra, style, o = {}) {
  const ex = typeof extra === 'function' ? extra : () => extra
  loft(b, (u, v, out) => {
    const y = lerp(y0, y1, v), t = u * TAU, e = ex(v)
    out[0] = (TORSO(y, 1) + e) * Math.sin(t); out[1] = y; out[2] = -(TORSO(y, 2) + e) * Math.cos(t)
  }, o.nu || 28, o.nv || 6, style, o)
}

// closed interlaced rim (two phase-shifted wavy tubes) hugging the torso at height y
function weaveRim(b, y, extra, amp, waves, r, style, cx = 0) {
  const n = waves * 6
  for (let k = 0; k < 2; k++) {
    const pts = []
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * TAU
      const yy = y + amp * Math.sin(waves * t + k * PI)
      pts.push([cx + (TORSO(y, 1) + extra) * Math.sin(t), yy, -(TORSO(y, 2) + extra) * Math.cos(t)])
    }
    b.tube(pts, r, 4, style)
  }
}
function ring(b, cx, cy, cz, R, r, segs, style, yaw = 0, pitch = 0, roll = 0, sy = 1) {
  segs = Math.max(8, Math.round(segs * 0.7))
  const pts = []
  for (let i = 0; i <= segs; i++) { const t = (i / segs) * TAU; pts.push([Math.cos(t) * R, Math.sin(t) * R * sy, 0]) }
  b.push(cx, cy, cz, yaw, pitch, roll)
  b.tube(pts, r, 4, style)
  b.pop()
}
// horizontal ring around the Y axis
function hring(b, cx, y, cz, R, r, style, segs = 16, sx = 1, sz = 1) {
  segs = Math.max(8, Math.round(segs * 0.75))
  const pts = []
  for (let i = 0; i <= segs; i++) { const t = (i / segs) * TAU; pts.push([cx + Math.cos(t) * R * sx, y, cz + Math.sin(t) * R * sz]) }
  b.tube(pts, r, 4, style)
}
// plaited braid: a dark core with alternating slanted bars (a chevron plait), a gold band at each end
function braid(b, p0, p1, n, r, style, ringStyle, style2) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], L = Math.hypot(dx, dy, dz) || 1
  const ux = dx / L, uy = dy / L, uz = dz / L
  let lx = uy * 1 - uz * 0, ly = uz * 0 - ux * 1, lz = 0 // lateral = dir x z
  const ll = Math.hypot(lx, ly, lz) || 1; lx /= ll; ly /= ll; lz /= ll
  const core = []
  for (let i = 0; i <= 4; i++) { const t = i / 4; core.push([lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t), lerp(p0[2], p1[2], t)]) }
  b.tube(core, [r * 0.62, r * 0.7, r * 0.7, r * 0.62, r * 0.4], 5, style2 || style)
  const st = L / n
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, s = i % 2 ? -1 : 1
    const cx = lerp(p0[0], p1[0], t), cy = lerp(p0[1], p1[1], t), cz = lerp(p0[2], p1[2], t)
    const w = r * (1 - 0.5 * t * t) // braids taper towards the tip
    b.beam([cx - s * lx * w * 0.7 - ux * st * 0.5, cy - s * ly * w * 0.7 - uy * st * 0.5, cz - s * lz * w * 0.7 - uz * st * 0.5],
      [cx + s * lx * w * 0.7 + ux * st * 0.5, cy + s * ly * w * 0.7 + uy * st * 0.5, cz + s * lz * w * 0.7 + uz * st * 0.5], st * 0.95, w * 1.25, i % 3 === 0 ? (style2 || style) : style)
  }
  if (ringStyle) { hring(b, p1[0], p1[1] + 0.008, p1[2], r * 0.9, 0.0045, ringStyle, 8); hring(b, lerp(p0[0], p1[0], 0.06), lerp(p0[1], p1[1], 0.06), lerp(p0[2], p1[2], 0.06), r * 1.05, 0.004, ringStyle, 8) }
}
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const sideName = ['L', 'R']
const SX = [-1, 1]

// ------------------------------------------------------------------ the parts
function buildHead() {
  const b = mkb('thor-head')
  // skull, jaw, cheekbones
  b.sphere(0, 1.875, 0.012, 0.104, 0.128, 0.12, 12, 8, SKIN)
  b.sphere(0, 1.795, -0.03, 0.084, 0.07, 0.092, 12, 8, SKIN)
  b.sphere(0, 1.76, -0.07, 0.04, 0.032, 0.04, 8, 6, SKIN)
  for (const sx of SX) {
    b.sphere(sx * 0.062, 1.848, -0.07, 0.04, 0.03, 0.036, 8, 6, SKIN)
    b.sphere(sx * 0.103, 1.872, 0.016, 0.014, 0.033, 0.022, 8, 6, SKIND) // ear
    // eye socket shading, white, iris, pupil, brow
    b.sphere(sx * 0.042, 1.886, -0.098, 0.03, 0.022, 0.018, 8, 6, sk('#8c5a46', KIND.PLAIN, { rough: 0.7 }))
    b.sphere(sx * 0.042, 1.888, -0.108, 0.018, 0.0115, 0.012, 8, 6, sk(C.eyeW, KIND.PLAIN, { rough: 0.3 }))
    b.sphere(sx * 0.042, 1.888, -0.1165, 0.0088, 0.0088, 0.0045, 8, 6, sk(C.iris, KIND.PLAIN, { rough: 0.2 }))
    b.sphere(sx * 0.042, 1.888, -0.1202, 0.0042, 0.0042, 0.002, 6, 4, sk('#06080e', KIND.PLAIN, { rough: 0.2 }))
    b.push(sx * 0.044, 1.915, -0.113, 0, 0, sx * 0.2)
    b.box(0, 0, 0, 0.062, 0.015, 0.02, HAIRD)
    b.pop()
    b.sphere(sx * 0.03, 1.835, -0.128, 0.012, 0.011, 0.014, 6, 4, SKIN) // nostril wing
  }
  b.sphere(0, 1.908, -0.098, 0.092, 0.02, 0.038, 10, 4, SKIND) // brow ridge
  b.sphere(0, 1.862, -0.119, 0.016, 0.038, 0.026, 8, 6, SKIN) // nose bridge
  b.sphere(0, 1.836, -0.14, 0.02, 0.017, 0.024, 8, 6, SKIN) // nose tip
  // mouth
  b.box(0, 1.803, -0.118, 0.034, 0.006, 0.012, sk(C.lip, KIND.PLAIN, { rough: 0.5 }))
  // beard: jaw mass, chin point, sideburns and moustache
  b.sphere(0, 1.76, -0.04, 0.108, 0.07, 0.098, 12, 8, BEARD)
  for (const sx of SX) b.sphere(sx * 0.088, 1.815, -0.012, 0.02, 0.05, 0.05, 6, 6, BEARD)
  b.lathe(0, -0.09, [[0.002, 1.5], [0.012, 1.55], [0.03, 1.6], [0.052, 1.66], [0.07, 1.72], [0.06, 1.76]], 10, BEARD)
  b.sphere(0, 1.66, -0.1, 0.045, 0.08, 0.034, 8, 6, sk(C.beardL, KIND.PLAIN, { rough: 0.6 }))
  for (const sx of SX) {
    b.tube([[sx * 0.008, 1.822, -0.126], [sx * 0.04, 1.812, -0.118], [sx * 0.078, 1.786, -0.098], [sx * 0.098, 1.76, -0.075]], [0.015, 0.014, 0.011, 0.006], 6, sk(C.beardL, KIND.PLAIN, { rough: 0.6 }))
    braid(b, [sx * 0.042, 1.7, -0.118], [sx * 0.046, 1.5, -0.112], 9, 0.017, BEARD, IRONL)
  }
  // hair cap with a receding hairline, strands via radius ripple
  const cy = 1.886
  loft(b, (u, v, out) => {
    const t = u * TAU
    const side = (1 - Math.cos(t)) / 2 // 0 front .. 1 back
    const phiMax = lerp(1.08, 2.25, side * side * (3 - 2 * side)) + 0.2 * Math.sin(t) * Math.sin(t) * (1 - side) * 0.9
    const ph = v * phiMax
    const rip = 1 + 0.012 * Math.sin(t * 17 + ph * 5)
    const R = 1.075 * rip
    out[0] = 0.108 * R * Math.sin(ph) * Math.sin(t)
    out[1] = cy + 0.136 * R * Math.cos(ph) + (ph > 1.6 ? -0.008 * (ph - 1.6) : 0)
    out[2] = 0.018 - 0.128 * R * Math.sin(ph) * Math.cos(t) * (1 + 0.1 * side)
  }, 22, 8, HAIR, {
    center: (p, out) => { out[0] = 0; out[1] = cy; out[2] = 0.015 },
    tint: (u, v) => 0.82 + 0.3 * v + 0.12 * Math.sin(u * TAU * 21),
    ao: (u, v) => 0.7 + 0.3 * (1 - v),
  })
  // swept-back locks along the cap, gathered at the tie
  for (let k = 0; k < 10; k++) {
    const tk = (k < 5 ? -1 : 1) * [0.5, 0.95, 1.4, 1.9, 2.5][k % 5], sg = Math.sign(tk)
    const pts = []
    for (let i = 0; i <= 7; i++) {
      const s = i / 7, t = tk + (sg * PI - tk) * Math.pow(s, 1.4), ph = lerp(0.98, 2.2, s)
      const side = (1 - Math.cos(t)) / 2, R = 1.075 * 1.03
      pts.push([0.108 * R * Math.sin(ph) * Math.sin(t), cy + 0.136 * R * Math.cos(ph) + (ph > 1.6 ? -0.008 * (ph - 1.6) : 0), 0.018 - 0.128 * R * Math.sin(ph) * Math.cos(t) * (1 + 0.1 * side)])
    }
    b.tube(pts, [0.006, 0.009, 0.01, 0.01, 0.0095, 0.0085, 0.007, 0.006], 5, k % 2 ? HAIRL : HAIR)
  }
  // iron circlet with a gold stud
  const cpts = []
  for (let i = 0; i <= 28; i++) { const t = (i / 28) * TAU; cpts.push([0.114 * Math.sin(t), 1.945 + (Math.cos(t) < -0.2 ? 0 : 0.004), 0.016 - 0.128 * Math.cos(t)]) }
  b.tube(cpts, 0.0065, 5, IRONL)
  b.sphere(0, 1.947, -0.1135, 0.0105, 0.0105, 0.007, 6, 4, GOLD)
  return b
}

function buildNeck() {
  const b = mkb('thor-neck')
  b.cylinder(0, 1.5, 0, 0.088, 0.071, 0.26, 10, SKIN, { capTop: false })
  return b
}

function buildHairA() { // ponytail, upper half: a fan of locks gathered at the tie
  const b = mkb('thor-hairA')
  for (let k = 0; k < 7; k++) {
    const fx = (k - 3) * 0.026, m = 1 - Math.abs(k - 3) / 5, st = k % 3 === 0 ? HAIRL : k % 3 === 1 ? HAIR : HAIRD
    b.tube([[fx * 0.2, 1.8, 0.12], [fx * 0.55, 1.75, 0.19], [fx * 0.9, 1.67, 0.245 + 0.01 * (1 - m)], [fx, 1.585, 0.275 + 0.015 * (1 - m)]],
      [0.022 * m + 0.012, 0.028 * m + 0.014, 0.03 * m + 0.012, 0.028 * m + 0.01], 5, st)
  }
  hring(b, 0, 1.775, 0.138, 0.055, 0.0085, GOLD, 12)
  b.sphere(0, 1.775, 0.195, 0.013, 0.013, 0.01, 6, 4, GOLD)
  for (const sx of SX) { // two side braids from the temples back to the tie
    braid(b, [sx * 0.098, 1.84, 0.02], [sx * 0.07, 1.76, 0.125], 5, 0.013, HAIRL, null, HAIRD)
    braid(b, [sx * 0.07, 1.76, 0.14], [sx * 0.07, 1.6, 0.27], 6, 0.015, HAIRL, null, HAIRD)
  }
  return b
}
function buildHairB() { // ponytail, lower half: the locks fall free, two plaits hang over them
  const b = mkb('thor-hairB')
  for (let k = 0; k < 7; k++) {
    const fx = (k - 3) * 0.026, m = 1 - Math.abs(k - 3) / 5, st = k % 3 === 0 ? HAIRL : k % 3 === 1 ? HAIR : HAIRD
    const yEnd = 1.2 - 0.06 * hash(k * 5.3 + 1) - 0.03 * (1 - m), z0 = 0.275 + 0.015 * (1 - m)
    b.tube([[fx, 1.585, z0], [fx * 1.2, 1.47, z0 + 0.022], [fx * 1.4, 1.34, z0 + 0.018], [fx * 1.5, yEnd, z0 + 0.008]],
      [0.028 * m + 0.01, 0.03 * m + 0.011, 0.02 * m + 0.008, 0.002], 5, st)
  }
  for (const sx of SX) {
    braid(b, [sx * 0.07, 1.6, 0.3], [sx * 0.085, 1.16, 0.345], 14, 0.0185, HAIRL, GOLD, HAIRD)
    b.sphere(sx * 0.085, 1.145, 0.345, 0.012, 0.018, 0.012, 6, 4, GOLD)
  }
  hring(b, 0, 1.5, 0.3, 0.075, 0.0075, GOLD, 12)
  return b
}

// one lamellar scale: a small curved plate on the torso at angle t hanging from yTop. Its lower edge flares
// out so rows overlap like shingles; ao darkens the tucked top edge, tint varies each plate.
function scalePlate(b, t, yTop, w, h, lift, style, tint) {
  const s = resolveStyle(style)
  b.grid(2, 2, (i, j) => {
    const jj = j / 2, y = yTop - jj * h
    const a = t + (i / 2 - 0.5) * w * (1 - 0.3 * jj * jj * jj) // tapered, rounded tip
    const e = 0.008 + lift * (0.25 + 0.75 * jj) + (i === 1 ? 0.004 : 0)
    const rx = TORSO(y, 1) + e, rz = TORSO(y, 2) + e
    const sn = Math.sin(a), cs = Math.cos(a)
    let nx = sn / rx, nz = -cs / rz
    const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl
    const up = 1.6 * lift / h, ln = Math.hypot(1, up)
    const k = tint * (0.8 + 0.2 * jj)
    return {
      x: rx * sn, y, z: -rz * cs, nx: nx / ln, ny: up / ln, nz: nz / ln,
      r: s.r * k, g: s.g * k, b: s.b * k, kind: s.kind, glow: s.glow, ao: 0.5 + 0.5 * Math.min(1, jj * 1.6 + 0.1), rough: s.rough,
    }
  }, { style, collide: false })
}

// pectoral plate on one side: u runs from the sternum outward, v top to bottom
function pecFn(sx) {
  return (u, v, out) => {
    const t = sx * lerp(0.1, 1.02, u)
    const yt = 1.505 - 0.02 * u, yb = 1.275 + 0.07 * u
    const y = lerp(yt, yb, v)
    const uu = clamp(u, 0, 1)
    const e = 0.012 + 0.03 * Math.pow(Math.sin(PI * (0.12 + 0.8 * uu)), 0.8) * (1 - 0.45 * v) + 0.02 * v * v * v
    out[0] = (TORSO(y, 1) + e) * Math.sin(t); out[1] = y; out[2] = -(TORSO(y, 2) + e) * Math.cos(t)
  }
}

// blued-iron lamellar cuirass: pectoral plates with a sternum ridge, overlapping scale rows on the back, sides
// and belly, shoulder lames under the mantle. rows with mid y < splitY go to `low` (spine bone), others to `high`
function buildCuirass(low, high, splitY) {
  // belly: five staggered rows right down to the belt
  const nb = 30, stepB = TAU / nb
  for (let r = 0; r < 5; r++) {
    const yTop = 1.285 - r * 0.034
    for (let k = 0; k < nb; k++) {
      const t = (k + (r % 2 ? 0.5 : 0)) * stepB
      scalePlate(yTop - 0.018 < splitY ? low : high, t, yTop, stepB * 1.3, 0.058, 0.017, r % 2 ? IRONL : STEEL, 0.62 + 0.34 * hash(r * 61 + k * 7.3))
    }
  }
  // upper back and sides (the front is the breastplate)
  const nc = 30
  for (let r = 0; r < 7; r++) {
    const yTop = 1.505 - r * 0.034
    for (let k = 0; k < nc; k++) {
      const t = (k + (r % 2 ? 0.5 : 0)) * stepB
      const f = Math.abs(wrapPi(t))
      if (f < 1.0 + 0.03 * r) continue
      scalePlate(yTop - 0.018 < splitY ? low : high, t, yTop, stepB * 1.3, 0.058, 0.017, r % 2 ? IRONL : STEEL, 0.62 + 0.34 * hash(r * 17 + k * 3.1 + 40))
    }
  }
  // breastplate
  for (const sx of SX) {
    const fn = pecFn(sx)
    loft(high, fn, 12, 7, STEEL, {
      center: (p, out) => { out[0] = 0; out[1] = p[1]; out[2] = 0 },
      tint: (u, v) => 0.62 + 0.55 * Math.pow(Math.sin(PI * clamp(u * 1.1, 0, 1)), 2) * (1 - v * 0.55),
      ao: (u, v) => 0.65 + 0.35 * (1 - v) * 0.5 + 0.18,
    })
    // gold edging along the outer and lower rims, rivets on the face
    const lo = [], ou = []
    for (let i = 0; i <= 8; i++) { const u = i / 8; fn(u, 1.0, _a); lo.push([_a[0] + sx * 0.004 * 0, _a[1] - 0.002, _a[2] - 0.003]) }
    for (let i = 0; i <= 5; i++) { const v = i / 5; fn(1.0, v, _a); ou.push([_a[0], _a[1], _a[2] - 0.003]) }
    high.tube(lo, 0.0055, 4, GOLD)
    high.tube(ou, 0.0045, 4, GOLDD)
    for (const [u, v] of [[0.3, 0.2], [0.62, 0.16], [0.88, 0.3], [0.5, 0.78]]) { fn(u, v, _a); high.sphere(_a[0], _a[1], _a[2] - 0.004, 0.0085, 0.0085, 0.006, 6, 4, GOLD) }
    // engraved knot line across the chest
    const kn = []
    for (let i = 0; i <= 10; i++) { const u = 0.1 + i * 0.075; fn(u, 0.5 + 0.12 * Math.sin(i * 1.3), _a); kn.push([_a[0], _a[1], _a[2] - 0.0035]) }
    high.tube(kn, 0.0028, 4, GOLDD)
  }
  // sternum ridge: a raised spine down the centre with gold edges
  const rid = [], rig = []
  for (let i = 0; i <= 7; i++) {
    const y = lerp(1.505, 1.2, i / 7), e = 0.036 - 0.02 * (i / 7)
    rid.push([0, y, -(TORSO(y, 2) + e)]); rig.push([0, y, -(TORSO(y, 2) + e + 0.01)])
  }
  high.tube(rid, [0.008, 0.013, 0.014, 0.013, 0.012, 0.011, 0.009, 0.004], 6, STEEL)
  high.tube(rig.slice(0, 6), 0.0045, 4, GOLD)
  // shoulder lames: arched plates over each shoulder, tucked under the fur mantle
  for (const sx of SX) {
    for (let k = 0; k < 3; k++) {
      const th0 = -0.55 + 0.5 * k, th1 = 0.95 + 0.38 * k, R = 0.104 + 0.009 * k
      loft(high, (u, v, out) => {
        const th = lerp(th0, th1, v), zz = (u - 0.5) * 2
        const zw = 0.105 * (1 - 0.18 * v) - 0.005 * k
        out[0] = sx * (0.37 + R * Math.sin(th)); out[1] = 1.43 + R * Math.cos(th) * (1 - 0.08 * zz * zz) - 0.02 * zz * zz; out[2] = zz * zw * (1 + 0.1 * Math.cos(th))
      }, 6, 6, k % 2 ? IRONL : IRON, {
        center: (p, out) => { out[0] = sx * 0.37; out[1] = 1.43; out[2] = 0 },
        tint: (u, v) => 0.82 + 0.2 * v, ao: (u, v) => 0.55 + 0.45 * v,
      })
      // gold edge on each lame
      const ed = []
      for (let i = 0; i <= 6; i++) { const zz = (i / 3) - 1, zw = 0.105 * (1 - 0.18) - 0.005 * k; ed.push([sx * (0.37 + (R + 0.003) * Math.sin(th1)), 1.43 + (R + 0.003) * Math.cos(th1) * (1 - 0.08 * zz * zz) - 0.02 * zz * zz, zz * zw * (1 + 0.1 * Math.cos(th1))]) }
      high.tube(ed, 0.0038, 4, k === 2 ? GOLD : GOLDD)
    }
  }
}

function buildSpine() {
  const b = mkb('thor-spine')
  torsoLoft(b, 0.98, 1.27, 0, CLOTH, { nu: 26, nv: 4 })
  return b
}

function buildChest(spineB) {
  const b = mkb('thor-chest')
  torsoLoft(b, 1.2, 1.64, 0, CLOTH, { nu: 24, nv: 6 })
  buildCuirass(spineB, b, 1.25)
  // baldric (leather strap) with a gold buckle and a rune stud
  const pts = []
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, y = lerp(1.50, 1.13, t), x = lerp(0.2, -0.2, t)
    const rx = TORSO(y, 1) + 0.056, rz = TORSO(y, 2) + 0.056
    pts.push([x, y, -rz * Math.sqrt(Math.max(0.05, 1 - (x / rx) * (x / rx)))])
  }
  for (let i = 0; i < 8; i++) b.beam(pts[i], pts[i + 1], 0.055, 0.016, LEATH)
  b.box(pts[4][0], pts[4][1], pts[4][2] - 0.008, 0.062, 0.07, 0.016, GOLD)
  b.box(pts[4][0], pts[4][1], pts[4][2] - 0.017, 0.03, 0.036, 0.008, IRON)
  b.sphere(pts[4][0], pts[4][1], pts[4][2] - 0.022, 0.011, 0.011, 0.006, 6, 4, RUNE)
  for (const i of [1, 7]) b.sphere(pts[i][0], pts[i][1], pts[i][2] - 0.01, 0.01, 0.01, 0.006, 6, 4, GOLD)
  // brooches pinning the cape + chain
  for (const sx of SX) {
    const bx = sx * 0.285, by = 1.48, bz = -0.128
    b.sphere(bx, by, bz, 0.046, 0.046, 0.014, 14, 6, GOLD)
    ring(b, bx, by, bz - 0.006, 0.046, 0.0065, 18, GOLDD)
    ring(b, bx, by, bz - 0.012, 0.028, 0.004, 14, GOLD)
    b.sphere(bx, by, bz - 0.017, 0.015, 0.015, 0.009, 8, 4, sk('#2d6fd0', KIND.PLAIN, { rough: 0.15 }))
  }
  const ch = []
  for (let i = 0; i <= 10; i++) { const t = i / 10; ch.push([lerp(-0.265, 0.265, t), 1.48 - 0.07 * Math.sin(t * PI), -0.134 - 0.01 * Math.sin(t * PI)]) }
  b.tube(ch, 0.0055, 4, GOLD)
  for (let i = 1; i < 10; i += 2) b.sphere(ch[i][0], ch[i][1], ch[i][2], 0.008, 0.008, 0.008, 5, 4, GOLDD)
  // leather laced collar of the tunic
  hring(b, 0, 1.585, 0, 0.086, 0.011, LEATH, 14, 1, 0.95)
  // wolf-grey fur mantle: a draped, lumpy stole with a ragged hem (one loft, no spikes)
  loft(b, (u, v, out) => {
    const t = u * TAU, sn = Math.sin(t), cs = Math.cos(t)
    const k = Math.pow(v, 0.55)
    const rx = lerp(0.125, 0.425, k), rz = lerp(0.112, 0.285, k)
    const lock = Math.abs(Math.sin(t * 12 + 0.8 * Math.sin(t * 5)))
    const hem = v > 0.82 ? (v - 0.82) / 0.18 : 0
    const fr = Math.pow(Math.max(0, cs), 2.2) // open at the front so the breastplate shows; longer over the shoulders and back
    const y = 1.665 - 0.19 * Math.pow(v, 1.5) * (1 - 0.7 * fr) - 0.05 * hem * lock - 0.04 * Math.max(0, -cs) * v
    const bump = 1 + (0.05 * Math.sin(t * 31 + v * 8) + 0.03 * Math.sin(t * 17 - v * 5)) * v
    out[0] = rx * sn * bump; out[1] = y; out[2] = -rz * cs * bump + 0.015
  }, 64, 8, FUR, {
    center: (p, out) => { out[0] = 0; out[1] = 1.4; out[2] = 0.01 },
    tint: (u, v) => 0.62 + 0.62 * (0.5 + 0.5 * Math.sin(u * TAU * 37 + v * 2.2)) * (0.6 + 0.4 * Math.sin(u * TAU * 11 + 1)),
    ao: (u, v) => 0.55 + 0.45 * Math.min(1, v * 1.5),
  })
  return b
}

function buildPelvis() {
  const b = mkb('thor-pelvis')
  b.sphere(0, 0.93, 0, 0.215, 0.115, 0.16, 12, 6, TROUSER)
  // short blue tunic skirt and leather pteruges
  b.push(0, 0, 0, 0, 0, 0, 1.2, 1, 0.84)
  b.lathe(0, 0, [[0.255, 0.8], [0.25, 0.86], [0.225, 0.94], [0.198, 1.0]], 20, CLOTH)
  b.pop()
  // Megingjord: wide belt
  torsoLoft(b, 0.965, 1.115, (v) => 0.02 + 0.008 * Math.sin(v * PI), LEATHD, { nu: 36, nv: 4 })
  weaveRim(b, 1.12, 0.03, 0.006, 7, 0.0055, GOLDD)
  // gold knotwork plates with glowing runes
  const plates = 9
  for (let k = 0; k < plates; k++) {
    const t = (k / plates) * TAU, big = k === 0
    const rx = TORSO(1.04, 1) + 0.036, rz = TORSO(1.04, 2) + 0.036
    const x = rx * Math.sin(t), z = -rz * Math.cos(t)
    b.push(x, 1.04, z, -t, 0, 0)
    const w = big ? 0.13 : 0.082, h = big ? 0.125 : 0.1
    b.box(0, 0, -0.004, w, h, 0.018, GOLD)
    b.box(0, 0, -0.012, w * 0.74, h * 0.74, 0.01, GOLDD)
    ring(b, 0, 0, -0.019, big ? 0.043 : 0.029, 0.0042, 14, GOLD)
    // rune glyph (thorn-like): vertical stave + two bars
    const s = big ? 1.25 : 0.9
    b.box(-0.006 * s, 0, -0.021, 0.0085 * s, 0.05 * s, 0.006, RUNE)
    b.push(0.008 * s, 0.012 * s, -0.021, 0, 0, -0.75)
    b.box(0, 0, 0, 0.0085 * s, 0.034 * s, 0.006, RUNE)
    b.pop()
    b.push(0.008 * s, -0.012 * s, -0.021, 0, 0, 0.75)
    b.box(0, 0, 0, 0.0085 * s, 0.034 * s, 0.006, RUNE)
    b.pop()
    if (big) { for (const sx of SX) b.sphere(sx * 0.052, 0, -0.016, 0.009, 0.009, 0.006, 6, 4, GOLD) }
    b.pop()
    // interlaced knot between this plate and the next: three linked rings and a stud
    const tn = t + PI / plates
    b.push((TORSO(1.04, 1) + 0.034) * Math.sin(tn), 1.04, -(TORSO(1.04, 2) + 0.034) * Math.cos(tn), -tn, 0, 0)
    for (let q = -1; q <= 1; q++) ring(b, q * 0.014, q === 0 ? 0.008 : -0.006, -0.004, 0.017, 0.0032, 10, q === 0 ? GOLD : GOLDD, 0, 0.5 * q)
    b.sphere(0, -0.04, -0.006, 0.007, 0.007, 0.005, 5, 4, GOLD)
    b.pop()
  }
  // pteruges tabs
  const tabs = 14
  for (let k = 0; k < tabs; k++) {
    const t = ((k + 0.5) / tabs) * TAU
    const rx = TORSO(0.97, 1) + 0.026, rz = TORSO(0.97, 2) + 0.02
    b.push(rx * Math.sin(t), 0.965, -rz * Math.cos(t), -t, 0.16, 0)
    b.box(0, -0.1, -0.006, 0.083, 0.2, 0.011, k % 2 ? LEATH : LEATHL)
    b.box(0, -0.205, -0.006, 0.083, 0.012, 0.013, GOLDD)
    b.pop()
  }
  return b
}

function buildUpperArm(side) {
  const b = mkb('thor-upperArm' + sideName[side])
  const sx = SX[side], x = sx * 0.37
  b.lathe(x, 0, [[0.064, 1.16], [0.074, 1.24], [0.092, 1.34], [0.097, 1.42], [0.09, 1.49], [0.05, 1.54]], 12, CLOTH)
  b.sphere(x, 1.465, 0, 0.092, 0.09, 0.092, 10, 6, CLOTH)
  // gold armband with knot ring
  b.lathe(x, 0, [[0.093, 1.305], [0.099, 1.315], [0.099, 1.355], [0.093, 1.365]], 14, GOLD)
  hring(b, x, 1.335, 0, 0.101, 0.006, GOLDD, 14)
  hring(b, x, 1.2, 0, 0.074, 0.005, LEATH, 12)
  return b
}

function buildForearm(side) {
  const b = mkb('thor-forearm' + sideName[side])
  const sx = SX[side], x = sx * 0.37
  b.sphere(x, 1.16, 0, 0.066, 0.066, 0.066, 8, 6, CLOTH)
  b.lathe(x, 0, [[0.06, 0.98], [0.063, 1.06], [0.066, 1.13], [0.064, 1.16]], 12, CLOTH)
  // iron bracer with gold rings (Jarngreipr forearm)
  b.lathe(x, 0, [[0.062, 0.86], [0.07, 0.9], [0.073, 0.95], [0.069, 1.0], [0.064, 1.03]], 14, IRON)
  hring(b, x, 1.02, 0, 0.068, 0.0065, GOLD, 14)
  hring(b, x, 0.945, 0, 0.074, 0.005, GOLDD, 14)
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * TAU + 0.4
    b.box(x + Math.cos(t) * 0.073, 0.975, Math.sin(t) * 0.073, 0.014, 0.05, 0.012, IRONL)
  }
  // gauntlet cuff, flared
  b.lathe(x, 0, [[0.086, 0.82], [0.088, 0.85], [0.078, 0.88], [0.064, 0.895]], 14, IRON)
  hring(b, x, 0.822, 0, 0.087, 0.006, GOLD, 14)
  // chunky fist: block, knuckle plates, finger bars wrapped round the grip axis (z)
  b.box(x, 0.79, 0, 0.1, 0.092, 0.108, IRON)
  b.box(x + sx * 0.012, 0.842, 0, 0.082, 0.02, 0.1, IRONL)
  for (let i = 0; i < 4; i++) {
    const z = -0.04 + i * 0.027
    b.box(x + sx * 0.05, 0.795, z, 0.02, 0.07, 0.024, IRONL)
  }
  b.sphere(x - sx * 0.02, 0.775, -0.063, 0.024, 0.024, 0.02, 6, 4, IRONL) // thumb
  b.box(x, 0.74, 0, 0.09, 0.012, 0.1, GOLDD)
  return b
}

function buildThigh(side) {
  const b = mkb('thor-thigh' + sideName[side])
  const x = SX[side] * 0.14
  b.lathe(x, 0, [[0.075, 0.45], [0.09, 0.55], [0.11, 0.68], [0.125, 0.82], [0.13, 0.93], [0.1, 1.0]], 14, TROUSER)
  b.sphere(x, 0.95, 0, 0.115, 0.1, 0.115, 10, 6, TROUSER)
  b.sphere(x, 0.485, 0, 0.08, 0.075, 0.082, 8, 6, TROUSER)
  hring(b, x, 0.7, 0, 0.116, 0.006, LEATH, 14)
  return b
}

function buildShin(side) {
  const b = mkb('thor-shin' + sideName[side])
  const x = SX[side] * 0.135
  b.lathe(x, 0, [[0.058, 0.3], [0.066, 0.36], [0.08, 0.44], [0.082, 0.485]], 12, TROUSER)
  // leg wraps: tan wool bands + spiral thong
  b.lathe(x, 0, [[0.07, 0.2], [0.074, 0.24], [0.073, 0.32], [0.068, 0.4], [0.072, 0.41]], 12, WRAP)
  for (let k = 0; k < 2; k++) {
    const pts = []
    for (let i = 0; i <= 20; i++) { const t = i / 20, a = t * TAU * 1.6 + k * PI; pts.push([x + Math.cos(a) * 0.076, lerp(0.2, 0.41, t), Math.sin(a) * 0.076]) }
    b.tube(pts, 0.0048, 4, LEATH)
  }
  // boot shaft with folded cuff
  b.lathe(x, 0, [[0.066, 0.09], [0.075, 0.14], [0.072, 0.2], [0.076, 0.235]], 12, BOOT)
  b.lathe(x, 0, [[0.076, 0.205], [0.088, 0.215], [0.089, 0.24], [0.079, 0.25]], 12, BOOTL)
  b.sphere(x, 0.09, 0, 0.066, 0.05, 0.07, 8, 6, BOOT)
  return b
}

function buildFoot(side) {
  const b = mkb('thor-foot' + sideName[side])
  const x = SX[side] * 0.13
  b.sphere(x, 0.075, -0.045, 0.062, 0.055, 0.115, 10, 6, BOOT)
  b.sphere(x, 0.05, -0.17, 0.056, 0.042, 0.08, 10, 6, BOOT)
  b.box(x, 0.016, -0.075, 0.1, 0.034, 0.3, LEATHD)
  b.sphere(x, 0.03, -0.225, 0.052, 0.026, 0.04, 8, 4, LEATHD)
  b.box(x, 0.02, 0.058, 0.09, 0.04, 0.07, LEATHD)
  b.push(x, 0.07, -0.13, 0, 0.35, 0)
  b.box(0, 0.0, 0, 0.07, 0.01, 0.1, BOOTL)
  b.pop()
  return b
}

// ------------------------------------------------------------------ Mjolnir (origin = grip centre, handle along +Y, head at y ~ 0.25)
const HEAD_Y = 0.255
function buildMjolnir() {
  const b = mkb('mjolnir')
  // leather-wrapped handle: core + spiral wraps, iron pommel and a wrist strap loop
  b.cylinder(0, -0.165, 0, 0.0185, 0.0185, 0.33, 10, LEATH)
  const sp = []
  for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * TAU * 4.5; sp.push([Math.cos(a) * 0.0195, lerp(-0.14, 0.14, t), Math.sin(a) * 0.0195]) }
  b.tube(sp, 0.0042, 4, LEATHL)
  b.lathe(0, 0, [[0.012, -0.215], [0.026, -0.205], [0.03, -0.185], [0.022, -0.165], [0.02, -0.15]], 12, IRON)
  hring(b, 0, -0.17, 0, 0.0245, 0.0045, GOLD, 12)
  b.lathe(0, 0, [[0.021, 0.14], [0.026, 0.15], [0.026, 0.165]], 10, IRON)
  ring(b, 0, -0.27, 0, 0.06, 0.0075, 16, LEATH, 0, 0, 0, 1.15)
  b.sphere(0, -0.218, 0, 0.012, 0.01, 0.012, 6, 4, GOLD)
  // squared head: 0.36 long (x), ~0.2 x 0.2 section, bevelled, waisted
  const rows = [[-0.18, 0.78], [-0.175, 0.92], [-0.162, 1.0], [-0.13, 0.99], [-0.09, 0.9], [-0.045, 0.86], [0, 0.85], [0.045, 0.86], [0.09, 0.9], [0.13, 0.99], [0.162, 1.0], [0.175, 0.92], [0.18, 0.78]]
  const rowTab = crTable(rows.map(([x, s]) => [x, s]))
  const HY = HEAD_Y, hw = 0.1
  const sq = (t, p) => { const c = Math.cos(t), s = Math.sin(t); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / p), Math.sign(s) * Math.pow(Math.abs(s), 2 / p)] }
  loft(b, (u, v, out) => {
    const x = lerp(-0.18, 0.18, v), s = rowTab(x, 1)
    const [a, c] = sq(u * TAU, 7)
    out[0] = x; out[1] = HY + a * hw * s; out[2] = c * hw * s
  }, 32, 14, IRONL, {
    center: (p, out) => { out[0] = p[0]; out[1] = HY; out[2] = 0 },
    tint: (u, v) => 0.85 + 0.25 * (0.5 + 0.5 * Math.sin(u * TAU * 2 + 0.6)),
    ao: (u, v) => 0.6 + 0.4 * Math.sin(clamp(v, 0, 1) * PI),
  })
  // end faces
  for (const sx of SX) {
    loft(b, (u, v, out) => {
      const [a, c] = sq(u * TAU, 7), s = 0.78 * (1 - v)
      out[0] = sx * (0.18 + 0.004 * v); out[1] = HY + a * hw * s; out[2] = c * hw * s
    }, 16, 2, STEEL, { center: (p, out) => { out[0] = 0; out[1] = HY; out[2] = 0 } })
    // gold knotwork bands (rounded-square rings, two interlaced)
    for (const bx of [0.108, 0.088]) {
      const pts = []
      for (let i = 0; i <= 32; i++) {
        const t = (i / 32) * TAU, [a, c] = sq(t, 7)
        const wob = 0.0045 * Math.sin(t * 6 + (bx > 0.1 ? 0 : PI))
        pts.push([sx * (bx + wob), HY + a * (hw * 0.93 + 0.006), c * (hw * 0.93 + 0.006)])
      }
      b.tube(pts, 0.0055, 4, GOLD)
    }
    b.tube([[sx * 0.1, HY + 0.06, 0.098], [sx * 0.1, HY, 0.104], [sx * 0.1, HY - 0.06, 0.098]], 0.003, 4, GOLDD)
  }
  // glowing rune channels on both broad faces (z = +-) and the top
  const rune = (kind, x, y, z, dz, s) => {
    b.push(x, y, z, 0, 0, 0)
    const w = 0.0055 * s, t = 0.003
    const bar = (cx, cy, len, rot) => { b.push(cx, cy, dz * 0.0006, 0, 0, rot); b.box(0, 0, 0, w, len, t, RUNE); b.pop() }
    if (kind === 0) { bar(0, 0, 0.05 * s, 0); bar(0.012 * s, 0.011 * s, 0.034 * s, -0.8); bar(0.012 * s, -0.011 * s, 0.034 * s, 0.8) } // thurisaz-like
    else if (kind === 1) { bar(0, 0, 0.05 * s, 0); bar(-0.012 * s, 0.017 * s, 0.032 * s, 0.8); bar(0.012 * s, 0.017 * s, 0.032 * s, -0.8) } // tiwaz
    else if (kind === 2) { bar(0, 0, 0.05 * s, 0); bar(0.011 * s, 0.014 * s, 0.032 * s, -0.7); bar(0.011 * s, -0.003 * s, 0.032 * s, 0.7) } // fehu-like
    else { bar(0, 0, 0.05 * s, 0); bar(-0.011 * s, 0.01 * s, 0.03 * s, 0.9); bar(0.011 * s, 0.01 * s, 0.03 * s, -0.9); bar(0, -0.014 * s, 0.026 * s, 1.57) }
    b.pop()
  }
  for (const dz of [-1, 1]) {
    const z = dz * (hw * 0.97 + 0.0012)
    b.box(0, HY, dz * (hw * 0.972 + 0.0012), 0.2, 0.0045, 0.0032, RUNE) // channel line under runes
    for (let i = 0; i < 5; i++) { rune(i % 4, (i - 2) * 0.037 * dz, HY + 0.0, z + dz * 0.0015, dz, 1.0) }
  }
  b.box(0, HY + hw * 0.985, 0, 0.22, 0.0032, 0.011, RUNE)
  return b
}

function buildGlowEyes() {
  const g = new THREE.SphereGeometry(1, 8, 6)
  return g
}

// ------------------------------------------------------------------ materials
const FRAG = /* glsl */ `
  if (kind == 3) { so.metal = 0.9; so.rough = 0.28; }
  else if (kind == 4) { so.metal = 0.72; }
  else if (kind == 9) {
    float pls = 0.82 + 0.18 * sin(uTime * 3.0 + vWorldPos.x * 6.0 + vWorldPos.y * 4.0);
    so.glow = pls * (0.4 + 1.9 * uStormPower);
  }
`

// ------------------------------------------------------------------ verlet cape
const CAPE = { cols: 8, rows: 11, len: 1.32, dc: 17, dr: 18 }
const CAPE_U = [0, 0.022, 0.042, 0.1, 0.18, 0.26, 0.34, 0.42, 0.5, 0.58, 0.66, 0.74, 0.82, 0.9, 0.958, 0.978, 1]
const CAPE_V = [0, 0.03, 0.08, 0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.63, 0.7, 0.77, 0.84, 0.9, 0.945, 0.965, 1]

function crWeights(f, out) {
  const f2 = f * f, f3 = f2 * f
  out[0] = 0.5 * (-f3 + 2 * f2 - f)
  out[1] = 0.5 * (3 * f3 - 5 * f2 + 2)
  out[2] = 0.5 * (-3 * f3 + 4 * f2 + f)
  out[3] = 0.5 * (f3 - f2)
}

function makeCape(capeMat) {
  const { cols, rows, dc, dr } = CAPE
  const N = cols * rows
  const widthAt = (r) => lerp(0.62, 1.0, Math.pow(r / (rows - 1), 0.85))
  const rowDy = CAPE.len / (rows - 1)
  const P = new Float32Array(N * 3), Q = new Float32Array(N * 3)
  const pinNow = new Float32Array(cols * 3), pinPrev = new Float32Array(cols * 3)
  const anchor = new Float32Array(N * 3) // soft anchors for rows 1..2 (world)
  const pinLocal = new Float32Array(cols * 3)
  const anchorLocal = new Float32Array(N * 3)
  for (let c = 0; c < cols; c++) {
    const x = (c / (cols - 1) - 0.5) * 0.68
    const zc = -0.07 + 0.27 * Math.sqrt(Math.max(0, 1 - (x / 0.34) * (x / 0.34)))
    pinLocal[c * 3] = x; pinLocal[c * 3 + 1] = 0.245; pinLocal[c * 3 + 2] = zc
    for (let r = 0; r < 3; r++) {
      const w = widthAt(r) / 0.62 * 0.68
      anchorLocal[(r * cols + c) * 3] = (c / (cols - 1) - 0.5) * w
      anchorLocal[(r * cols + c) * 3 + 1] = 0.245 - r * rowDy * 0.93
      anchorLocal[(r * cols + c) * 3 + 2] = zc + 0.03 * r
    }
  }
  // constraints
  const cons = []
  const idx = (c, r) => r * cols + c
  const restPos = (c, r) => [(c / (cols - 1) - 0.5) * widthAt(r), -r * rowDy]
  const addCon = (c0, r0, c1, r1, k) => {
    if (c1 >= cols || r1 >= rows) return
    const a = restPos(c0, r0), b = restPos(c1, r1)
    cons.push([idx(c0, r0), idx(c1, r1), Math.hypot(a[0] - b[0], a[1] - b[1]), k])
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    addCon(c, r, c + 1, r, 1); addCon(c, r, c, r + 1, 1)
    addCon(c, r, c + 1, r + 1, 0.55)
    if (c > 0) addCon(c, r, c - 1, r + 1, 0.55)
    addCon(c, r, c, r + 2, 0.3); addCon(c, r, c + 2, r, 0.25)
  }
  const nc = cons.length
  const cA = new Int32Array(nc), cB = new Int32Array(nc), cL = new Float32Array(nc), cK = new Float32Array(nc)
  cons.forEach((k, i) => { cA[i] = k[0]; cB[i] = k[1]; cL[i] = k[2]; cK[i] = k[3] })

  // dense render mesh (Catmull-Rom over the simulated grid)
  const DN = dc * dr
  const dPos = new Float32Array(DN * 3), dNor = new Float32Array(DN * 3), dCol = new Float32Array(DN * 3), dSurf = new Float32Array(DN * 4)
  const ci = new Int32Array(DN * 4), cw = new Float32Array(DN * 4), ri = new Int32Array(DN * 4), rw = new Float32Array(DN * 4)
  const wtmp = [0, 0, 0, 0]
  const cCape = new THREE.Color(C.cape), cDark = new THREE.Color(C.capeD), cTrim = new THREE.Color(C.trim), cTmp = new THREE.Color()
  for (let j = 0; j < dr; j++) for (let i = 0; i < dc; i++) {
    const d = j * dc + i
    const uu = CAPE_U[i], vv = CAPE_V[j]
    let f = uu * (cols - 1), i0 = Math.min(Math.floor(f), cols - 2); f -= i0
    crWeights(f, wtmp)
    for (let k = 0; k < 4; k++) { ci[d * 4 + k] = clamp(i0 - 1 + k, 0, cols - 1); cw[d * 4 + k] = wtmp[k] }
    f = vv * (rows - 1); i0 = Math.min(Math.floor(f), rows - 2); f -= i0
    crWeights(f, wtmp)
    for (let k = 0; k < 4; k++) { ri[d * 4 + k] = clamp(i0 - 1 + k, 0, rows - 1); rw[d * 4 + k] = wtmp[k] }
    // colour: crimson wool, darker inner line, gold trim on the sides and hem
    const edge = Math.min(uu, 1 - uu)
    let trim = (edge < 0.03 ? 1 : 0) + (vv > 0.955 ? 1 : 0)
    let dark = (edge > 0.03 && edge < 0.05 ? 1 : 0) + (vv > 0.93 && vv < 0.955 ? 1 : 0)
    trim = Math.min(1, trim)
    cTmp.copy(cCape).lerp(cDark, clamp(dark * 0.8 + 0.35 * vv * vv + 0.12 * Math.sin(uu * 17), 0, 1)).lerp(cTrim, trim)
    dCol[d * 3] = cTmp.r; dCol[d * 3 + 1] = cTmp.g; dCol[d * 3 + 2] = cTmp.b
    dSurf[d * 4] = KIND.CLOTH; dSurf[d * 4 + 1] = 0; dSurf[d * 4 + 2] = 0.55 + 0.45 * Math.min(1, vv * 2.5 + 0.2); dSurf[d * 4 + 3] = trim > 0.5 ? 0.5 : 0.86
  }
  const index = []
  for (let j = 0; j < dr - 1; j++) for (let i = 0; i < dc - 1; i++) {
    const a = j * dc + i, b = a + 1, c = a + dc, d = c + 1
    index.push(a, c, b, b, c, d)
  }
  const geo = new THREE.BufferGeometry()
  const pa = new THREE.BufferAttribute(dPos, 3); pa.setUsage(THREE.DynamicDrawUsage)
  const na = new THREE.BufferAttribute(dNor, 3); na.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', pa); geo.setAttribute('normal', na)
  geo.setAttribute('color', new THREE.BufferAttribute(dCol, 3)); geo.setAttribute('surf', new THREE.BufferAttribute(dSurf, 4))
  geo.setIndex(index)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
  const mesh = new THREE.Mesh(geo, capeMat)
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false

  // collision capsules (world space, rebuilt each frame): ax ay az bx by bz r
  const NCAP = 10
  const cap = new Float32Array(NCAP * 7)
  const nrm = new Float32Array(N * 3)
  const last = new THREE.Vector3()
  let needReset = true
  const v = new THREE.Vector3()

  function worldPins(chest) {
    const m = chest.matrixWorld
    for (let c = 0; c < cols; c++) {
      v.set(pinLocal[c * 3], pinLocal[c * 3 + 1], pinLocal[c * 3 + 2]).applyMatrix4(m)
      pinNow[c * 3] = v.x; pinNow[c * 3 + 1] = v.y; pinNow[c * 3 + 2] = v.z
    }
    for (let k = cols; k < 3 * cols; k++) {
      v.set(anchorLocal[k * 3], anchorLocal[k * 3 + 1], anchorLocal[k * 3 + 2]).applyMatrix4(m)
      anchor[k * 3] = v.x; anchor[k * 3 + 1] = v.y; anchor[k * 3 + 2] = v.z
    }
  }
  function setCap(i, bone, ax, ay, az, bx, by, bz, r) {
    const m = bone.matrixWorld
    v.set(ax, ay, az).applyMatrix4(m); cap[i * 7] = v.x; cap[i * 7 + 1] = v.y; cap[i * 7 + 2] = v.z
    v.set(bx, by, bz).applyMatrix4(m); cap[i * 7 + 3] = v.x; cap[i * 7 + 4] = v.y; cap[i * 7 + 5] = v.z
    cap[i * 7 + 6] = r
  }

  function reset(chest) {
    // lay the cape out along the body (chest frame), so it starts clear of the torso in any pose
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = idx(c, r) * 3
      const x = (c / (cols - 1) - 0.5) * widthAt(r) / 0.62 * 0.68
      v.set(x, 0.245 - r * rowDy * 0.97, pinLocal[c * 3 + 2] + 0.045 + 0.01 * r).applyMatrix4(chest.matrixWorld)
      P[i] = v.x; P[i + 1] = v.y; P[i + 2] = v.z
      Q[i] = P[i]; Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2]
    }
    for (let k = 0; k < cols * 3; k++) pinPrev[k] = pinNow[k]
  }

  const G = 7.2
  const wind = [0, 0, 0]
  function step(dt, time, chest, rootPos, groundY, windX, windY, windZ, spd) {
    worldPins(chest)
    if (needReset || rootPos.distanceToSquared(last) > 64) { reset(chest); needReset = false } else {
      const dx = rootPos.x - last.x, dy = rootPos.y - last.y, dz = rootPos.z - last.z
      for (let i = 0; i < N; i++) { P[i * 3] += dx; P[i * 3 + 1] += dy; P[i * 3 + 2] += dz; Q[i * 3] += dx; Q[i * 3 + 1] += dy; Q[i * 3 + 2] += dz }
      for (let k = 0; k < cols; k++) { pinPrev[k * 3] += dx; pinPrev[k * 3 + 1] += dy; pinPrev[k * 3 + 2] += dz }
    }
    last.copy(rootPos)
    const steps = 3, h = Math.min(dt, 1 / 30) / steps
    if (h <= 0) return
    const turb = 0.5 + 0.06 * Math.min(spd, 60)
    for (let s = 0; s < steps; s++) {
      const f = (s + 1) / steps
      // normals for aerodynamic force
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r), cl = idx(Math.max(0, c - 1), r), cr = idx(Math.min(cols - 1, c + 1), r)
        const ru = idx(c, Math.max(0, r - 1)), rd = idx(c, Math.min(rows - 1, r + 1))
        const ux = P[cr * 3] - P[cl * 3], uy = P[cr * 3 + 1] - P[cl * 3 + 1], uz = P[cr * 3 + 2] - P[cl * 3 + 2]
        const vx = P[rd * 3] - P[ru * 3], vy = P[rd * 3 + 1] - P[ru * 3 + 1], vz = P[rd * 3 + 2] - P[ru * 3 + 2]
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
        const l = Math.hypot(nx, ny, nz) || 1
        nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l
      }
      const t = time + s * h
      for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r) * 3
        const px = P[i], py = P[i + 1], pz = P[i + 2]
        const vx = (px - Q[i]) / h, vy = (py - Q[i + 1]) / h, vz = (pz - Q[i + 2]) / h
        const ph = r * 0.9 + c * 1.7
        const rx = windX + turb * Math.sin(t * 4.3 + ph) - vx
        const ry = windY + 0.35 * turb * Math.sin(t * 3.7 + ph * 1.3) - vy
        const rz = windZ + turb * Math.cos(t * 5.1 + ph * 0.8) - vz
        const dn = rx * nrm[i] + ry * nrm[i + 1] + rz * nrm[i + 2]
        let ax = 3.2 * dn * nrm[i] + 0.55 * rx, ay = -G + 3.2 * dn * nrm[i + 1] + 0.55 * ry, az = 3.2 * dn * nrm[i + 2] + 0.55 * rz
        const al = Math.hypot(ax, ay, az)
        if (al > 140) { const k = 140 / al; ax *= k; ay *= k; az *= k }
        Q[i] = px; Q[i + 1] = py; Q[i + 2] = pz
        P[i] = px + vx * h * 0.997 + ax * h * h
        P[i + 1] = py + vy * h * 0.997 + ay * h * h
        P[i + 2] = pz + vz * h * 0.997 + az * h * h
      }
      // pins
      for (let c = 0; c < cols; c++) {
        const i = idx(c, 0) * 3
        P[i] = lerp(pinPrev[c * 3], pinNow[c * 3], f); P[i + 1] = lerp(pinPrev[c * 3 + 1], pinNow[c * 3 + 1], f); P[i + 2] = lerp(pinPrev[c * 3 + 2], pinNow[c * 3 + 2], f)
        Q[i] = P[i]; Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2]
      }
      // constraints
      for (let it = 0; it < 5; it++) {
        for (let k = 0; k < nc; k++) {
          const a = cA[k] * 3, b = cB[k] * 3
          const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2]
          const d = Math.hypot(dx, dy, dz) || 1e-6
          const diff = (d - cL[k]) / d * cK[k]
          const wa = a < cols * 3 ? 0 : 1, wb = b < cols * 3 ? 0 : 1
          const ws = wa + wb
          if (ws === 0) continue
          const fa = wa / ws * diff, fb = wb / ws * diff
          P[a] += dx * fa; P[a + 1] += dy * fa; P[a + 2] += dz * fa
          P[b] -= dx * fb; P[b + 1] -= dy * fb; P[b + 2] -= dz * fb
        }
        // soft anchors under the mantle (rows 1 and 2)
        if (it === 0) for (let r = 1; r < 3; r++) {
          const kk = r === 1 ? 0.3 : 0.1
          for (let c = 0; c < cols; c++) {
            const i = idx(c, r) * 3
            P[i] += (anchor[i] - P[i]) * kk; P[i + 1] += (anchor[i + 1] - P[i + 1]) * kk; P[i + 2] += (anchor[i + 2] - P[i + 2]) * kk
          }
        }
        // body collision + ground
        for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = idx(c, r) * 3
          let px = P[i], py = P[i + 1], pz = P[i + 2]
          for (let q = 0; q < NCAP; q++) {
            const o = q * 7
            const ax = cap[o], ay = cap[o + 1], az = cap[o + 2]
            const bx = cap[o + 3] - ax, by = cap[o + 4] - ay, bz = cap[o + 5] - az
            let tt = ((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / (bx * bx + by * by + bz * bz + 1e-9)
            tt = tt < 0 ? 0 : tt > 1 ? 1 : tt
            const qx = px - (ax + bx * tt), qy = py - (ay + by * tt), qz = pz - (az + bz * tt)
            const rr = cap[o + 6] + 0.014, d2 = qx * qx + qy * qy + qz * qz
            if (d2 < rr * rr) {
              const d = Math.sqrt(d2) || 1e-6, k = rr / d
              px = ax + bx * tt + qx * k; py = ay + by * tt + qy * k; pz = az + bz * tt + qz * k
            }
          }
          if (py < groundY) py = groundY
          P[i] = px; P[i + 1] = py; P[i + 2] = pz
        }
      }
    }
    for (let k = 0; k < cols * 3; k++) pinPrev[k] = pinNow[k]
    void wind
  }

  function updateMesh() {
    for (let d = 0; d < DN; d++) {
      let x = 0, y = 0, z = 0
      for (let a = 0; a < 4; a++) {
        const wr = rw[d * 4 + a], rb = ri[d * 4 + a] * cols
        for (let b = 0; b < 4; b++) {
          const w = wr * cw[d * 4 + b], i = (rb + ci[d * 4 + b]) * 3
          x += P[i] * w; y += P[i + 1] * w; z += P[i + 2] * w
        }
      }
      dPos[d * 3] = x; dPos[d * 3 + 1] = y; dPos[d * 3 + 2] = z
    }
    for (let j = 0; j < dr; j++) for (let i = 0; i < dc; i++) {
      const d = j * dc + i
      const l = (j * dc + Math.max(0, i - 1)) * 3, rt = (j * dc + Math.min(dc - 1, i + 1)) * 3
      const u = (Math.max(0, j - 1) * dc + i) * 3, dn = (Math.min(dr - 1, j + 1) * dc + i) * 3
      const ux = dPos[rt] - dPos[l], uy = dPos[rt + 1] - dPos[l + 1], uz = dPos[rt + 2] - dPos[l + 2]
      const vx = dPos[dn] - dPos[u], vy = dPos[dn + 1] - dPos[u + 1], vz = dPos[dn + 2] - dPos[u + 2]
      // outward (away from the body) = cross(down, right)
      let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux
      const ln = Math.hypot(nx, ny, nz) || 1
      dNor[d * 3] = nx / ln; dNor[d * 3 + 1] = ny / ln; dNor[d * 3 + 2] = nz / ln
    }
    pa.needsUpdate = true; na.needsUpdate = true
  }

  return { mesh, step, updateMesh, setCap, reset: () => { needReset = true }, NCAP, P }
}

// ------------------------------------------------------------------ pose channels
const CH = {
  PELY: 0, PELX: 1, PELYAW: 2, PELZ: 3, SPX: 4, SPY: 5, SPZ: 6, CHX: 7, CHY: 8, CHZ: 9, NKX: 10, NKY: 11, HDX: 12, HDY: 13, HDZ: 14,
  ARM0: 15, ARM1: 18, // a (forward swing), b (abduction), r (reach fraction) per side
  LEG0: 21, LEG1: 25, // thigh swing, thigh abduction, knee flex, foot pitch per side
  HOLD: 29, TILT: 30, ROLL: 31, PIVOT: 32, TWIST: 33, LIFT: 34,
}
const NCH = 35
const ARM = [CH.ARM0, CH.ARM1], LEG = [CH.LEG0, CH.LEG1]
const ST = { ground: 0, air: 1, swing: 2, fly: 3, glide: 4, dive: 5, zip: 6, slam: 7 }
const NST = 8
// hammer holds weight the heading to the velocity direction
const ST_VEL = [0, 0.25, 1, 1, 1, 1, 1, 0]

function restPose(P) {
  P.fill(0)
  for (let s = 0; s < 2; s++) { P[ARM[s]] = 0.04; P[ARM[s] + 1] = 0.1; P[ARM[s] + 2] = 0.97 }
}
function setArm(P, s, a, b, r) { P[ARM[s]] = a; P[ARM[s] + 1] = b; P[ARM[s] + 2] = r }
function setLeg(P, s, th, out, flex, foot) { const o = LEG[s]; P[o] = th; P[o + 1] = out; P[o + 2] = flex; P[o + 3] = foot }
// symmetric crouch that keeps the feet planted: adds to the legs and lowers the pelvis
function crouch(P, drop) {
  if (drop <= 0.0005) return
  const t = Math.acos(clamp(1 - drop / 0.9, -1, 1))
  P[CH.PELY] -= drop
  for (let s = 0; s < 2; s++) { P[LEG[s]] += t; P[LEG[s] + 2] += 2 * t; P[LEG[s] + 3] += t }
}

// ------------------------------------------------------------------ the character
export function createThor(ctx) {
  const scene = ctx.scene
  const root = new THREE.Group()
  root.name = 'thor'
  root.matrixWorldAutoUpdate = false
  const figure = new THREE.Object3D(); figure.name = 'thor-figure'
  root.add(figure)

  const mat = worldMaterial({ name: 'thor', noDetail: true, fragExtra: FRAG })
  const capeMat = worldMaterial({ name: 'thor-cape', noDetail: true, side: THREE.DoubleSide, fragExtra: FRAG })

  // ---- skeleton
  const rig = new THREE.Object3D(); rig.name = 'rig'; figure.add(rig)
  const abs = {}
  const bones = {}
  function bone(name, parent, pos, builder) {
    const o = new THREE.Object3D(); o.name = name
    const pa = parent === rig ? J.chest : (parent && abs[parent.name]) || [0, 0, 0]
    abs[name] = pos
    o.position.set(pos[0] - pa[0], pos[1] - pa[1], pos[2] - pa[2])
    parent.add(o)
    if (builder) {
      const g = builder.toGeometry()
      g.translate(-pos[0], -pos[1], -pos[2])
      g.computeBoundingSphere()
      const m = new THREE.Mesh(g, mat)
      m.castShadow = true; m.receiveShadow = true; m.name = name + '-mesh'
      o.add(m)
    }
    bones[name] = o
    return o
  }
  const spineB = buildSpine()
  const chestB = buildChest(spineB)
  const pelvis = bone('pelvis', rig, J.pelvis, buildPelvis())
  const spine = bone('spine', pelvis, J.spine, spineB)
  const chest = bone('chest', spine, J.chest, chestB)
  const neck = bone('neck', chest, J.neck, buildNeck())
  const head = bone('head', neck, J.head, buildHead())
  const hairA = bone('hairA', head, J.hairA, buildHairA())
  const hairB = bone('hairB', hairA, J.hairB, buildHairB())
  const upper = [], fore = [], grip = [], thigh = [], shin = [], foot = []
  for (let s = 0; s < 2; s++) {
    const n = sideName[s]
    upper[s] = bone('upperArm' + n, chest, J['sh' + n], buildUpperArm(s))
    fore[s] = bone('forearm' + n, upper[s], J['el' + n], buildForearm(s))
    grip[s] = new THREE.Object3D(); grip[s].position.set(0, -ARM_LO, 0); fore[s].add(grip[s])
    thigh[s] = bone('thigh' + n, pelvis, J['hip' + n], buildThigh(s))
    shin[s] = bone('shin' + n, thigh[s], J['kn' + n], buildShin(s))
    foot[s] = bone('foot' + n, shin[s], J['an' + n], buildFoot(s))
    thigh[s].rotation.order = 'XZY'
  }
  for (const o of [pelvis, spine, chest, neck, head]) o.rotation.order = 'YXZ'

  // storm eyes (additive-looking unlit ellipsoids on the irises)
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1), transparent: true, opacity: 0.95, depthWrite: false, toneMapped: true })
  const eyeGeo = buildGlowEyes()
  const eyes = []
  for (let s = 0; s < 2; s++) {
    const m = new THREE.Mesh(eyeGeo, eyeMat)
    m.position.set(SX[s] * 0.042 - 0, 1.888 - J.head[1], -0.1205 - J.head[2])
    m.scale.set(0.0072, 0.0062, 0.002)
    m.renderOrder = 3
    head.add(m); eyes.push(m)
  }
  eyeMat.color.setRGB(0.2, 0.3, 0.4)

  // ---- Mjolnir
  const hammer = new THREE.Group(); hammer.name = 'mjolnir'
  const hgeo = buildMjolnir().toGeometry()
  const hmesh = new THREE.Mesh(hgeo, mat)
  hmesh.castShadow = true; hmesh.receiveShadow = true
  hammer.add(hmesh)
  root.add(hammer)

  // ---- cape
  const cape = makeCape(capeMat)
  root.add(cape.mesh)
  scene.add(root)

  // ---- scratch objects (no per-frame allocation)
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3()
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qRig = new THREE.Quaternion()
  const m4 = new THREE.Matrix4(), m4b = new THREE.Matrix4(), invChest = new THREE.Matrix4()
  const sc = new THREE.Vector3()
  const AXY = new THREE.Vector3(0, 1, 0), AXX = new THREE.Vector3(1, 0, 0), AXZ = new THREE.Vector3(0, 0, 1)

  // hammer holds (relative to the forearm frame: -Y runs to the fist)
  const basisQ = (hy, hx, out) => {
    const y = new THREE.Vector3(...hy).normalize(), x = new THREE.Vector3(...hx).normalize()
    const z = new THREE.Vector3().crossVectors(x, y).normalize()
    x.crossVectors(y, z)
    return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
  }
  const carryQ = basisQ([0, -1, -0.28], [0, 0, -1], new THREE.Quaternion())
  const alongQ = basisQ([0.0, -1, -0.12], [1, 0, 0], new THREE.Quaternion())
  const holdQ = new THREE.Quaternion()

  // ---- animation state
  const poses = []
  for (let i = 0; i < NST; i++) poses.push(new Float32Array(NCH))
  const F = new Float32Array(NCH)
  const stW = new Float32Array(NST); stW[ST.air] = 1
  const stE = new Float32Array(NST)
  let curState = ST.air, firstFrame = true
  const fs = {
    phase: 0, cycle: 2, gaitB: 0, runF: 0, lean: 0, accF: 0, av: 0, sq: 0, heading: 0, tilt: 0, roll: 0, twist: 0,
    yawRate: 0, prevHeading: 0, hoverW: 1, boostW: 0, glowEye: 0, stormP: 0,
    catchT: 9, catchC: 0, catchPow: 1, catchSide: 1,
    swingTilt: 0, swingRoll: 0, kick: 0, velTilt: 0, castHold: 0, castSide: 1,
    flipT: 9, flipKind: 0, flipCount: 0, lastRel: player.release.time, tuckW: 0, lookYaw: 0, lookPitch: 0,
  }
  const prevVel = new THREE.Vector3(), lastPos = new THREE.Vector3(), prevRoot = new THREE.Vector3()
  const ovW = [0, 0], ovKind = [0, 0], ovTgt = [0, 0]
  const OV = { NONE: 0, ANCHOR: 1, CAST: 2, ZIP: 3, SLAM: 4, TWO: 5 }
  // hammer flight state
  const ham = { mode: 'held', t: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), last: false, home: 1, swirl: 1, warps: 0, bow: new THREE.Vector3() }
  const hh = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() } // currently held transform
  const hairD = [new THREE.Vector3(0, -1, 0.2).normalize(), new THREE.Vector3(0, -1, 0.2).normalize()]
  const hairV = [new THREE.Vector3(), new THREE.Vector3()]
  const tgtDir = new THREE.Vector3()
  let visUser = true, visCam = true

  const polePos = [new THREE.Vector3(-0.5, -0.55, 0.7), new THREE.Vector3(0.5, -0.55, 0.7)]
  const shoulderC = [new THREE.Vector3(-0.37, 0.25, 0), new THREE.Vector3(0.37, 0.25, 0)]
  const tgtC = new THREE.Vector3()

  // ------------------------------------------------------------- pose generators
  function poseGround(P) {
    restPose(P)
    const gb = fs.gaitB, rf = fs.runF, ph = fs.phase, t = fs._time
    const A = clamp(fs.cycle / (TAU * 0.93), 0, 0.95) * gb
    const k0 = (0.08 + 0.2 * rf) * gb
    const K = lerp(0.7, 1.3, rf)
    const sPh = Math.sin(TAU * ph)
    const bob = 0.93 * (1 - Math.cos(A * sPh)) + 0.9 * (1 - Math.cos(k0 * 0.5)) + 0.014 * rf * Math.cos(2 * TAU * ph) * gb
    P[CH.PELY] = -bob
    for (let s = 0; s < 2; s++) {
      const p = ph + (s ? 0.5 : 0)
      const sn = Math.sin(TAU * p), th = A * sn
      const sw = Math.max(0, Math.sin(TAU * (p - 0.75))) * gb
      const flex = k0 + K * sw
      const thigh = th + k0 * 0.5 + 0.04 * rf * sw
      const absFoot = -0.55 * sw - 0.5 * Math.max(0, -sn) * (1 - sw) * gb
      setLeg(P, s, thigh, 0.025 + 0.02 * (1 - gb), flex, absFoot - (thigh - flex))
    }
    // idle: breathing, weight shift
    const ib = 1 - gb
    const breath = Math.sin(t * 1.7)
    const shift = Math.sin(t * 0.52)
    P[CH.CHX] += -0.012 * breath * ib
    P[CH.SPX] += -0.006 * breath * ib
    P[CH.PELZ] += 0.03 * shift * ib
    P[CH.SPZ] += -0.02 * shift * ib
    P[CH.CHZ] += -0.012 * shift * ib
    P[CH.LIFT] += 0.004 * breath * ib
    P[LEG[0] + 2] += Math.max(0, shift) * 0.1 * ib
    P[LEG[1] + 2] += Math.max(0, -shift) * 0.1 * ib
    // torso: twist against the hips, lean into acceleration
    P[CH.PELYAW] = -0.1 * sPh * gb * (0.5 + rf)
    P[CH.SPY] = 0.1 * sPh * gb * (0.5 + rf)
    P[CH.CHY] = 0.1 * sPh * gb * (0.5 + rf)
    P[CH.PELZ] += 0.025 * sPh * gb
    P[CH.TILT] = fs.lean * 0.6
    P[CH.SPX] += -fs.lean * 0.35
    P[CH.CHX] += -fs.lean * 0.15
    P[CH.NKX] = fs.lean * 0.5; P[CH.HDX] = fs.lean * 0.4
    // arms: counter-swing, hammer arm calmer
    const armA = (0.3 + 0.62 * rf) * gb
    const rA = lerp(0.97, lerp(0.9, 0.6, rf), gb)
    const bb = 0.1 + 0.16 * rf
    setArm(P, 0, 0.04 - armA * sPh, bb, rA)
    setArm(P, 1, 0.12 + armA * 0.62 * sPh, bb + 0.06, rA + 0.01)
    // landing squash
    const sq = fs.sq
    crouch(P, sq * 0.34)
    P[CH.SPX] += -sq * 0.5; P[CH.CHX] += -sq * 0.2; P[CH.NKX] += sq * 0.5
    P[ARM[0] + 1] += sq * 0.6; P[ARM[1] + 1] += sq * 0.6; P[ARM[0]] += sq * 0.3; P[ARM[1]] += sq * 0.3
    P[CH.HOLD] = 0
    P[CH.PIVOT] = 0
  }

  function poseAir(P) {
    restPose(P)
    const rise = sstep(-0.15, 0.5, fs.av), fall = 1 - rise
    const fwd = clamp(fs.flatNow / 10, 0, 1)
    // rising: knees tucked, arms up and out; falling: limbs spread for balance
    setLeg(P, 0, lerp(0.35, 1.05, rise) + 0.2 * fwd, lerp(0.16, 0.08, rise), lerp(0.35, 1.45, rise), lerp(-0.4, -0.5, rise))
    setLeg(P, 1, lerp(-0.3, 0.55, rise) - 0.15 * fwd, lerp(0.22, 0.1, rise), lerp(0.28, 1.1, rise), lerp(-0.6, -0.5, rise))
    setArm(P, 0, lerp(0.35, 1.05, rise), lerp(0.95, 0.5, rise), 0.93)
    setArm(P, 1, lerp(0.25, 0.9, rise), lerp(0.85, 0.4, rise), 0.93)
    P[CH.TILT] = 0.1 + 0.014 * fs.flatNow
    P[CH.SPX] = -0.08 * rise; P[CH.CHX] = 0.05 * fall
    P[CH.NKX] = 0.1; P[CH.HDX] = 0.08 + 0.18 * fall
    P[CH.PIVOT] = 0.2
    P[CH.HOLD] = 0.3
    P[CH.ROLL] = 0
    P[CH.PELZ] = 0.05 * Math.sin(fs._time * 2.1)
  }

  function poseSwing(P) {
    restPose(P)
    const sp = player.swingPhase, k = fs.kick
    const tuck = sstep(0.35, 0.95, sp)
    const trail = lerp(-0.42, 0.25, tuck)
    for (let s = 0; s < 2; s++) {
      const off = s ? 0.07 : -0.05
      setLeg(P, s, trail + k * 1.35 + off, 0.06 + 0.04 * s, lerp(0.95 - 0.55 * tuck + 0.5 * tuck, 0.12, k), -0.75 + 0.5 * k)
    }
    const strap = player.hand === 'L' ? 0 : 1, other = 1 - strap
    setArm(P, strap, 3.0, 0.15, 0.98)
    setArm(P, other, lerp(-0.35, 0.5, k) + 0.2 * sp, 0.65 + 0.25 * k, 0.94)
    P[CH.SPX] = 0.12 * k + 0.05; P[CH.CHX] = 0.08 * k
    P[CH.NKX] = 0.15; P[CH.HDX] = 0.2 - 0.15 * k
    P[CH.CHZ] = (strap ? 0.06 : -0.06)
    P[CH.TILT] = fs.swingTilt
    P[CH.ROLL] = fs.swingRoll
    P[CH.PIVOT] = 1
    P[CH.HOLD] = 0
  }

  function poseFly(P) {
    restPose(P)
    const hov = fs.hoverW, cru = 1 - hov, bst = fs.boostW
    const bobT = fs._time
    // hover: upright, weightless, relaxed limbs
    const hv = Math.sin(bobT * 2.1)
    setLeg(P, 0, 0.12 + 0.05 * hv, 0.1, 0.4 + 0.1 * hv, -0.65)
    setLeg(P, 1, -0.1 - 0.05 * hv, 0.14, 0.3 - 0.05 * hv, -0.7)
    setArm(P, 0, lerp(0.25 + 0.06 * hv, 0.2 - 0.3 * bst, cru), lerp(0.55, 0.1, cru), 0.93)
    setArm(P, 1, lerp(0.55 + 0.05 * hv, 3.05, cru), lerp(0.4, 0.07 + 0.03 * (1 - bst), cru), 0.985)
    // cruise: legs together, pointed
    for (let s = 0; s < 2; s++) {
      const o = LEG[s]
      P[o] = lerp(P[o], -0.04 - 0.06 * bst, cru); P[o + 1] = lerp(P[o + 1], 0.01, cru)
      P[o + 2] = lerp(P[o + 2], 0.1 + 0.12 * s, cru); P[o + 3] = lerp(P[o + 3], -0.95, cru)
    }
    P[CH.TILT] = lerp(0.14, fs.velTilt + 0.05 * bst, cru)
    P[CH.CHX] = 0.18 * cru; P[CH.SPX] = 0.1 * cru * (1 - 0.5 * bst)
    P[CH.NKX] = 0.5 * cru * (1 - 0.4 * bst); P[CH.HDX] = 0.5 * cru * (1 - 0.4 * bst)
    P[CH.PIVOT] = 1
    P[CH.HOLD] = lerp(0.2, 1, cru)
    P[CH.LIFT] = 0.045 * Math.sin(bobT * 2.1 + 1) * hov
  }

  function poseGlide(P) {
    restPose(P)
    const t = fs._time, fl = Math.sin(t * 2.6) * 0.05
    setArm(P, 0, -0.18 + fl, 1.52, 0.99)
    setArm(P, 1, -0.18 - fl, 1.52, 0.99)
    setLeg(P, 0, -0.18, 0.2, 0.25, -0.8)
    setLeg(P, 1, -0.28, 0.2, 0.3, -0.8)
    P[CH.TILT] = clamp(fs.velTilt, 1.7, 2.1)
    P[CH.CHX] = 0.22; P[CH.SPX] = 0.12
    P[CH.NKX] = 0.55; P[CH.HDX] = 0.5
    P[CH.PIVOT] = 1; P[CH.HOLD] = 0.1
  }

  function poseDive(P) {
    restPose(P)
    setArm(P, 0, 3.05, -0.02, 0.995)
    setArm(P, 1, 3.05, 0.02, 0.995)
    setLeg(P, 0, -0.03, 0.0, 0.08, -1.0)
    setLeg(P, 1, -0.03, 0.0, 0.14, -1.0)
    P[CH.TILT] = clamp(fs.velTilt, 0.2, PI - 0.04)
    P[CH.CHX] = 0.12; P[CH.NKX] = 0.35; P[CH.HDX] = 0.3
    P[CH.PIVOT] = 1; P[CH.HOLD] = 1
    P[CH.TWIST] = 0
  }

  function poseZip(P) {
    restPose(P)
    setArm(P, 1, 3.0, 0.15, 0.995)
    setArm(P, 0, -0.5, 0.45, 0.95)
    setLeg(P, 0, -0.5, 0.05, 0.6, -0.8)
    setLeg(P, 1, -0.3, 0.1, 0.35, -0.8)
    P[CH.TILT] = clamp(fs.velTilt * 0.92, 0.3, 2.6)
    P[CH.SPX] = 0.1; P[CH.CHX] = 0.12
    P[CH.NKX] = 0.4; P[CH.HDX] = 0.4
    P[CH.PIVOT] = 1; P[CH.HOLD] = 1
  }

  function poseSlam(P) {
    restPose(P)
    const t = player.modeTime
    const drop = 0.5 + 0.12 * Math.exp(-t * 9) - 0.12 * sstep(0.3, 0.5, t) + 0.0
    crouch(P, drop)
    setLeg(P, 0, P[LEG[0]] - 0.15, 0.2, P[LEG[0] + 2] + 0.1, P[LEG[0] + 3])
    setLeg(P, 1, P[LEG[1]] + 0.35, 0.16, P[LEG[1] + 2] - 0.3, P[LEG[1] + 3])
    P[CH.SPX] = -0.7; P[CH.CHX] = -0.3; P[CH.NKX] = 0.55; P[CH.HDX] = 0.55
    P[CH.TILT] = 0.12
    setArm(P, 0, -0.5, 1.0, 0.95)
    setArm(P, 1, 0.9, 0.2, 0.97)
    P[CH.HOLD] = 1
    P[CH.PIVOT] = 0
  }

  const POSE_FN = [poseGround, poseAir, poseSwing, poseFly, poseGlide, poseDive, poseZip, poseSlam]
  const tuckPose = new Float32Array(NCH)
  restPose(tuckPose)
  for (let s = 0; s < 2; s++) { setLeg(tuckPose, s, 1.5, 0.12, 2.3, -0.4); setArm(tuckPose, s, 1.0, 0.25, 0.7) }
  tuckPose[CH.SPX] = -0.5; tuckPose[CH.CHX] = -0.3; tuckPose[CH.NKX] = 0.3

  function pickState() {
    const m = player.mode
    if (m === 'slam') return ST.slam
    if (m === 'zip' || player.zipTarget) return ST.zip
    if (m === 'swing' && player.anchor) return ST.swing
    if (m === 'dive' || player.diving) return ST.dive
    if (m === 'glide' || player.gliding) return ST.glide
    if (m === 'fly' || player.flying) return ST.fly
    if (m === 'ground' || (player.grounded && m !== 'wall')) return ST.ground
    return ST.air
  }

  // two-bone IK in chest space: places the upper arm and forearm so the grip reaches T
  function solveArm(s, T) {
    const S = shoulderC[s]
    v1.copy(T).sub(S)
    let d = v1.length()
    const maxD = (ARM_UP + ARM_LO) * 0.9995, minD = 0.14
    if (d < 1e-5) { v1.set(0, -1, 0); d = minD }
    v1.multiplyScalar(1 / d) // u
    d = clamp(d, minD, maxD)
    const cb = clamp((ARM_UP * ARM_UP + d * d - ARM_LO * ARM_LO) / (2 * ARM_UP * d), -1, 1)
    const beta = Math.acos(cb), sb = Math.sin(beta)
    const cg = clamp((ARM_UP * ARM_UP + ARM_LO * ARM_LO - d * d) / (2 * ARM_UP * ARM_LO), -1, 1)
    const flex = PI - Math.acos(cg)
    // pole: component of the pole vector perpendicular to u
    v2.copy(polePos[s])
    v2.addScaledVector(v1, -v2.dot(v1))
    if (v2.lengthSq() < 1e-6) v2.set(0, 0, 1).addScaledVector(v1, -v1.z)
    v2.normalize() // p
    v3.copy(v1).multiplyScalar(cb).addScaledVector(v2, sb) // upperDir
    v4.copy(v1).multiplyScalar(sb).addScaledVector(v2, -cb) // bendDir (toward the target side)
    // basis: Y' = -upperDir, Z' = -bendDir, X' = Y' x Z'
    const yv = v3.negate(), zv = v4.negate()
    sc.crossVectors(yv, zv)
    m4.makeBasis(sc, yv, zv)
    upper[s].quaternion.setFromRotationMatrix(m4)
    fore[s].rotation.set(flex, 0, 0)
    fs.flex[s] = flex
  }
  fs.flex = [0, 0]
  fs.flatNow = 0
  fs._time = 0

  const _handW = new THREE.Vector3()
  function gripWorld(s, out) { return out.setFromMatrixPosition(grip[s].matrixWorld) }

  // ------------------------------------------------------------- update
  function update(dt, time, camera) {
    dt = clamp(dt, 0, 0.05)
    fs._time = time
    const rp = player.renderPos, vel = player.vel
    const spd = player.speed || vel.length(), flat = player.flatSpeed || Math.hypot(vel.x, vel.z)
    fs.flatNow = flat

    if (firstFrame) { prevRoot.copy(rp); prevVel.copy(vel); fs.heading = player.facing; fs.prevHeading = player.facing; fs.lastRel = player.release.time }

    // ---- state selection and slewed weights
    const target = pickState()
    if (firstFrame) { stW.fill(0); stW[target] = 1; curState = target }
    if (target !== curState) curState = target
    for (let i = 0; i < NST; i++) {
      const tau = i === ST.ground || i === ST.slam ? 0.11 : i === ST.air ? 0.14 : 0.2
      const want = i === target ? 1 : 0
      const dw = dt / (want ? tau : 0.18)
      stW[i] += clamp(want - stW[i], -dw, dw)
    }
    let wsum = 0
    for (let i = 0; i < NST; i++) { const w = stW[i]; stE[i] = w * w * (3 - 2 * w); wsum += stE[i] }
    if (wsum < 1e-4) { stE[target] = 1; wsum = 1 }

    // ---- derived values
    const forwardX = -Math.sin(fs.heading), forwardZ = -Math.cos(fs.heading)
    const accF = dt > 0 ? ((vel.x - prevVel.x) * forwardX + (vel.z - prevVel.z) * forwardZ) / dt : 0
    fs.accF = damp(fs.accF, clamp(accF, -30, 30), 8, dt)
    prevVel.copy(vel)
    fs.runF = damp(fs.runF, sstep(2.6, 6.8, flat), 6, dt)
    fs.gaitB = damp(fs.gaitB, sstep(0.15, 1.0, flat) * (player.grounded || target === ST.ground ? 1 : 0), 9, dt)
    fs.cycle = 1.4 + 0.27 * flat
    if (target === ST.ground && flat > 0.1) fs.phase = (fs.phase + (flat * dt) / fs.cycle) % 1
    const leanT = clamp(0.02 + 0.011 * flat + clamp(fs.accF * 0.006, -0.1, 0.16), -0.12, 0.34)
    fs.lean = damp(fs.lean, leanT * sstep(0.2, 1, flat) + (flat < 0.4 ? 0 : 0), 7, dt)
    const avT = clamp(vel.y / 9, -1, 1)
    fs.av = damp(fs.av, avT, 8, dt)
    fs.sq = damp(fs.sq, clamp(player.landImpact, 0, 1), player.landImpact > fs.sq ? 28 : 7, dt)
    fs.velTilt = spd > 1.5 ? Math.acos(clamp(vel.y / spd, -1, 1)) : 0.1
    fs.hoverW = damp(fs.hoverW, 1 - sstep(5, 13, spd), 6, dt)
    fs.boostW = damp(fs.boostW, player.boosting ? 1 : 0, 6, dt)
    // kick near the bottom of the swing arc
    fs.kick = Math.exp(-Math.pow(player.swingPhase / 0.34, 2))

    // ---- hammer-hand bookkeeping, release flips
    if (player.release.time !== fs.lastRel) {
      fs.lastRel = player.release.time
      const g = player.release.grade
      if ((g === 'perfect' || g === 'great') && !firstFrame && target !== ST.ground) { fs.flipT = 0; fs.flipKind = fs.flipCount++ % 2 }
    }
    let flipAng = 0, corkAng = 0, tuck = 0
    if (fs.flipT < 0.62) {
      fs.flipT += dt
      const e = ease(fs.flipT / 0.6)
      if (fs.flipKind === 0) flipAng = TAU * e; else corkAng = TAU * e
      tuck = Math.sin(clamp(fs.flipT / 0.6, 0, 1) * PI) * (fs.flipKind === 0 ? 1 : 0.35)
    }
    fs.tuckW = tuck

    // ---- evaluate and blend the poses
    F.fill(0)
    for (let i = 0; i < NST; i++) {
      const w = stE[i] / wsum
      if (w < 1e-3) continue
      const P = poses[i]
      POSE_FN[i](P)
      for (let k = 0; k < NCH; k++) F[k] += P[k] * w
    }
    if (fs.tuckW > 0.001) for (let k = 0; k < NCH; k++) if (k !== CH.TILT && k !== CH.PIVOT) F[k] = lerp(F[k], tuckPose[k], fs.tuckW * (k >= CH.ARM0 && k < CH.HOLD ? 0.6 : 0.9))

    // catch recoil: a damped kick that peaks the instant the hammer lands in the fist
    fs.catchT += dt
    fs.catchC = fs.catchT < 0.6 ? Math.exp(-8 * fs.catchT) * Math.cos(17 * fs.catchT) * fs.catchPow : 0
    F[CH.CHX] -= 0.09 * fs.catchC

    // head follows the camera a little while grounded or hovering
    const calm = stE[ST.ground] / wsum + 0.6 * (stE[ST.air] / wsum) + stE[ST.fly] / wsum * fs.hoverW
    const rel = wrapPi(player.lookYaw - fs.heading)
    fs.lookYaw = damp(fs.lookYaw, clamp(rel, -1.0, 1.0) * calm, 7, dt)
    fs.lookPitch = damp(fs.lookPitch, clamp(player.lookPitch, -0.6, 0.6) * calm, 7, dt)
    F[CH.NKY] += fs.lookYaw * 0.45; F[CH.HDY] += fs.lookYaw * 0.4
    F[CH.NKX] += fs.lookPitch * 0.3; F[CH.HDX] += fs.lookPitch * 0.35

    // ---- heading, tilt, roll
    let wv = 0
    for (let i = 0; i < NST; i++) wv += (stE[i] / wsum) * ST_VEL[i]
    wv *= sstep(1.5, 5, flat)
    const vhx = flat > 0.01 ? vel.x / flat : -Math.sin(player.facing), vhz = flat > 0.01 ? vel.z / flat : -Math.cos(player.facing)
    const fx = -Math.sin(player.facing), fz = -Math.cos(player.facing)
    const hx = lerp(fx, vhx, wv), hz = lerp(fz, vhz, wv)
    const hTarget = Math.atan2(-hx, -hz)
    const prevH = fs.heading
    fs.heading = hTarget === hTarget && (hx * hx + hz * hz) > 1e-4 ? fs.heading + wrapPi(hTarget - fs.heading) * (1 - Math.exp(-16 * dt)) : fs.heading
    const yr = dt > 0 ? wrapPi(fs.heading - prevH) / dt : 0
    fs.yawRate = damp(fs.yawRate, clamp(yr, -6, 6), 8, dt)

    // swing geometry: hang from the hand, lean along the rope
    if (player.anchor && stE[ST.swing] > 0.001) {
      const A = player.anchor
      v1.set(A.x - rp.x, A.y - (rp.y + 1.25), A.z - rp.z)
      const L = v1.length() || 1
      v1.multiplyScalar(1 / L)
      const hfx = -Math.sin(fs.heading), hfz = -Math.cos(fs.heading)
      const fwd = v1.x * hfx + v1.z * hfz
      const rgt = v1.x * Math.cos(fs.heading) - v1.z * Math.sin(fs.heading)
      fs.swingTilt = clamp(Math.atan2(fwd, Math.max(v1.y, 0.05)) * 0.9 + 0.1, -0.7, 1.35)
      fs.swingRoll = clamp(Math.atan2(-rgt, Math.max(v1.y, 0.05)) * 0.8, -0.8, 0.8)
    }
    const bankG = (0.65 * (stE[ST.fly] + stE[ST.glide]) + 0.3 * (stE[ST.ground] + stE[ST.air]) + 0.25 * (stE[ST.dive] + stE[ST.zip])) / wsum
    const bankPhys = Math.atan(fs.yawRate * Math.max(flat, 2) / 9.81) * bankG
    F[CH.ROLL] += bankPhys

    fs.tilt = damp(fs.tilt, F[CH.TILT], 14, dt)
    fs.roll = damp(fs.roll, F[CH.ROLL], 10, dt)
    fs.twist = damp(fs.twist, F[CH.TWIST], 10, dt)

    // ---- rig: orientation about the pivot (feet on the ground, chest in flight)
    qRig.setFromEuler(m4e(fs.heading, -(fs.tilt + flipAng), fs.roll))
    if (fs.twist + corkAng !== 0) { q1.setFromAxisAngle(AXY, fs.twist + corkAng); qRig.multiply(q1) }
    const pivotY = clamp(F[CH.PIVOT], 0, 1) * 1.25
    v1.set(0, 1.25 - pivotY, 0).applyQuaternion(qRig)
    figure.position.copy(rp)
    rig.position.set(0, pivotY + v1.y + F[CH.LIFT], 0)
    rig.position.x = v1.x; rig.position.z = v1.z
    rig.quaternion.copy(qRig)

    pelvis.position.set(0, J.pelvis[1] - J.chest[1] + F[CH.PELY], 0)
    pelvis.rotation.set(F[CH.PELX], F[CH.PELYAW], F[CH.PELZ])
    spine.rotation.set(F[CH.SPX], F[CH.SPY], F[CH.SPZ])
    chest.rotation.set(F[CH.CHX], F[CH.CHY], F[CH.CHZ])
    neck.rotation.set(F[CH.NKX], F[CH.NKY], 0)
    head.rotation.set(F[CH.HDX], F[CH.HDY], F[CH.HDZ])
    for (let s = 0; s < 2; s++) {
      const o = LEG[s], sx = SX[s]
      thigh[s].rotation.set(F[o], 0, sx * F[o + 1])
      shin[s].rotation.set(-F[o + 2], 0, 0)
      foot[s].rotation.set(F[o + 3], 0, 0)
    }
    figure.updateMatrixWorld(true)

    // ---- arm overrides (IK toward world targets) and FK targets
    const strapSide = player.hand === 'L' ? 0 : 1
    if (player.casting > 0) fs.castHold = 0.4; else fs.castHold = Math.max(0, fs.castHold - dt)
    const castActive = player.casting > 0 || fs.castHold > 0
    ovTgt[0] = 0; ovTgt[1] = 0
    if (target === ST.swing) { ovTgt[strapSide] = 1; ovKind[strapSide] = OV.ANCHOR }
    if (castActive && target !== ST.slam && target !== ST.zip) { ovTgt[strapSide] = 1; ovKind[strapSide] = OV.CAST }
    if (target === ST.zip) { ovTgt[1] = 1; ovKind[1] = OV.ZIP }
    if (target === ST.slam) { ovTgt[1] = 1; ovKind[1] = OV.SLAM }
    if (target === ST.dive) { const w = sstep(0.12, 0.5, player.slamCharge); if (w > ovTgt[0]) { ovTgt[0] = w; ovKind[0] = OV.TWO } }
    invChest.copy(chest.matrixWorld).invert()
    for (let si = 0; si < 2; si++) {
      const s = 1 - si // right arm first (the left may reach for its grip)
      const rate = ovTgt[s] > ovW[s] ? 1 / 0.1 : 1 / 0.2
      ovW[s] += clamp(ovTgt[s] - ovW[s], -rate * dt, rate * dt)
      // FK target
      const o = ARM[s], a = F[o], b = F[o + 1], r = F[o + 2], sx = SX[s]
      const cb = Math.cos(b)
      v1.set(sx * Math.sin(b), -Math.cos(a) * cb, -Math.sin(a) * cb)
      tgtC.copy(shoulderC[s]).addScaledVector(v1, r * (ARM_UP + ARM_LO))
      if (ovW[s] > 0.001) {
        const k = ovKind[s]
        const reach = 0.985 * (ARM_UP + ARM_LO)
        let have = false
        if (k === OV.ANCHOR && player.anchor) v2.copy(player.anchor), have = true
        else if (k === OV.ZIP && player.zipTarget) v2.copy(player.zipTarget), have = true
        else if (k === OV.CAST) {
          v2.copy(player.castTarget); have = true
        }
        if (have) {
          v2.applyMatrix4(invChest).sub(shoulderC[s])
          if (v2.lengthSq() > 1e-6) {
            v2.normalize()
            if (k === OV.CAST) {
              const u = sstep(0, 0.16, player.casting > 0 ? player.casting : 1)
              // cocked overhead and back, then thrown at the target
              v3.set(sx * 0.35, 0.8, 0.45).normalize()
              v2.lerp(v3, 1 - u).normalize()
            }
            v1.copy(v2).multiplyScalar(reach).add(shoulderC[s])
            tgtC.lerp(v1, ovW[s])
          }
        } else if (k === OV.SLAM) {
          v2.set(-Math.sin(player.facing) * 0.6, 0.4, -Math.cos(player.facing) * 0.6).add(rp).applyMatrix4(invChest)
          tgtC.lerp(v2, ovW[s])
        } else if (k === OV.TWO) {
          gripWorld(1, v2).applyMatrix4(invChest)
          tgtC.lerp(v2, ovW[s])
        }
      }
      if (fs.catchC !== 0 && s === fs.catchSide) { // hand yanked back and down by the returning hammer
        tgtC.z += 0.17 * fs.catchC; tgtC.y -= 0.1 * fs.catchC; tgtC.x -= sx * 0.04 * fs.catchC
      }
      solveArm(s, tgtC)
      upper[s].updateMatrixWorld(true)
    }

    // ---- hair springs (ponytail and braids lag behind the head)
    head.matrixWorld.decompose(v1, q1, sc)
    q2.copy(q1).invert()
    tgtDir.set(-vel.x * 0.035, -1 - vel.y * 0.02, -vel.z * 0.035)
    if (tgtDir.lengthSq() < 0.01) tgtDir.set(0, -1, 0)
    tgtDir.normalize()
    for (let i = 0; i < 2; i++) {
      const k = i === 0 ? 150 : 90
      hairV[i].addScaledVector(v3.copy(tgtDir).sub(hairD[i]), k * dt)
      hairV[i].multiplyScalar(Math.exp(-(i === 0 ? 11 : 8) * dt))
      hairD[i].addScaledVector(hairV[i], dt).normalize()
    }
    v3.copy(hairD[0]).applyQuaternion(q2)
    v4.set(0, -1, 0.14).normalize()
    hairA.quaternion.setFromUnitVectors(v4, v3)
    hairA.updateMatrixWorld(true)
    hairA.matrixWorld.decompose(v1, q3, sc)
    q3.invert()
    v3.copy(hairD[1]).applyQuaternion(q3)
    hairB.quaternion.setFromUnitVectors(v4.set(0, -1, 0.02).normalize(), v3)
    hairB.updateMatrixWorld(true)

    // ---- Mjolnir
    placeHammer(dt, rp, target)

    // ---- cape
    capeColliders()
    const altOk = isFinite(player.altitude) && player.altitude >= 0
    const grounded = player.grounded || (altOk && player.altitude < 1.5)
    const groundY = grounded ? rp.y - (altOk && !player.grounded ? player.altitude : 0) + 0.03 : -1e9
    cape.step(dt, time, chest, rp, groundY, -vel.x + U.uWind.value.x * 1.5, -vel.y, -vel.z + U.uWind.value.y * 1.5, spd)
    cape.updateMesh()

    // ---- glow
    const sp = clamp(player.storm / Math.max(1, player.stormMax), 0, 1)
    fs.stormP = damp(fs.stormP, sp, 6, dt)
    U.uStormPower.value = fs.stormP
    const eyeT = sstep(0.68, 0.85, sp)
    fs.glowEye = damp(fs.glowEye, eyeT, 5, dt)
    const g = fs.glowEye
    eyeMat.color.setRGB(0.3 + 0.35 * g, 0.55 + 0.65 * g, 0.9 + 0.8 * g)
    eyeMat.opacity = 0.08 + 0.92 * g
    eyes[0].visible = eyes[1].visible = g > 0.02

    // hide when the camera is inside him
    if (camera) {
      v1.setFromMatrixPosition(chest.matrixWorld)
      const hide = camera.position.distanceToSquared(v1) < 0.55 * 0.55
      if (hide === visCam) { visCam = !hide; root.visible = visUser && visCam }
    }
    firstFrame = false
  }

  const eul = new THREE.Euler(0, 0, 0, 'YXZ')
  function m4e(y, x, z) { eul.set(x, y, z, 'YXZ'); return eul }

  function capeColliders() {
    // torso, thighs, shins, arms (cape stays outside the body)
    cape.setCap(0, pelvis, 0, -0.02, 0.0, 0, 0.16, 0.0, 0.255)
    cape.setCap(1, chest, 0, -0.14, 0.0, 0, 0.2, 0.0, 0.215)
    for (let s = 0; s < 2; s++) {
      cape.setCap(2 + s, thigh[s], 0, -0.02, 0.0, 0, -0.42, 0.0, 0.118)
      cape.setCap(4 + s, shin[s], 0, -0.02, 0.0, 0, -0.38, 0.0, 0.085)
      cape.setCap(6 + s, upper[s], 0, -0.02, 0, 0, -0.32, 0.0, 0.105)
      cape.setCap(8 + s, fore[s], 0, 0, 0, 0, -0.3, 0.0, 0.085)
    }
  }

  // ------------------------------------------------------------- hammer placement
  const _hp = new THREE.Vector3()
  function placeHammer(dt, rp, target) {
    const side = player.casting > 0 && player.hand === 'L' ? 0 : 1
    // currently held transform (hand grip + hold rotation)
    gripWorld(side, hh.pos)
    fore[side].matrixWorld.decompose(v1, q1, sc)
    // hold: carry (head hangs, compensating arm pitch) <-> along the arm
    const pitch = Math.atan2(-fs.dirZ(side), -fs.dirY(side))
    q2.setFromAxisAngle(AXX, -pitch * 0.7 * (1 - clamp(F[CH.HOLD], 0, 1)))
    holdQ.copy(q2).multiply(carryQ)
    holdQ.slerp(alongQ, clamp(F[CH.HOLD], 0, 1))
    hh.quat.copy(q1).multiply(holdQ)

    const out = player.hammerOut
    if (firstFrame) { ham.last = out; ham.t = 1; ham.warps = player.warps }
    if (out !== ham.last) {
      ham.last = out
      ham.t = 0
      ham.fromPos.copy(ham.pos); ham.fromQuat.copy(ham.quat)
      ham.mode = out ? 'out' : 'ret'
      if (!out) {
        ham.swirl = -ham.swirl // alternate the bow side each return
        // the bow's side is fixed for the whole flight (from the moving hand it would flip as the hand passed overhead)
        ham.bow.subVectors(hh.pos, ham.fromPos).cross(AXY)
        if (ham.bow.lengthSq() < 1e-6) ham.bow.set(1, 0, 0)
        ham.bow.normalize()
      }
    }
    // a teleport (respawn, trial start) puts the hammer straight back in the fist: no flight across the map, no catch
    if (player.warps !== ham.warps) { ham.warps = player.warps; if (!out) ham.mode = 'held' }
    ham.t += dt
    if (out) {
      // thrown / hooked: target pose of the hammer
      const hp = player.hammerPos
      if (player.casting > 0) {
        v2.set(player.castTarget.x - rp.x, player.castTarget.y - (rp.y + 1.25), player.castTarget.z - rp.z)
      } else v2.set(hp.x - rp.x, hp.y - (rp.y + 1.25), hp.z - rp.z)
      if (v2.lengthSq() < 1e-4) v2.set(0, 1, 0)
      v2.normalize() // handle axis = away from Thor
      // orientation: Y = v2; X horizontal-ish
      v3.crossVectors(AXY, v2); if (v3.lengthSq() < 1e-4) v3.set(1, 0, 0); v3.normalize() // X
      v4.crossVectors(v2, v3) // Z (v3 x v2 = Z, sign irrelevant for symmetric hammer)
      m4.makeBasis(v3, v2, v4)
      q3.setFromRotationMatrix(m4)
      if (player.casting > 0) {
        const spin = TAU * 3.0 * Math.pow(1 - clamp(player.casting, 0, 1), 1.4)
        q1.setFromAxisAngle(AXX, spin)
        q3.multiply(q1)
      } else if (player.anchorNormal && player.anchor) {
        // head pressed into the surface: strike face (x) toward -normal when attached
        v1.copy(player.anchorNormal)
        if (v1.lengthSq() > 0.5) {
          v3.copy(v1).negate()
          v3.addScaledVector(v2, -v3.dot(v2))
          if (v3.lengthSq() > 0.05) {
            v3.normalize(); v4.crossVectors(v2, v3)
            m4.makeBasis(v3, v2, v4); q3.setFromRotationMatrix(m4)
          }
        }
      }
      // head centre -> hammer origin
      v1.set(0, HEAD_Y, 0).applyQuaternion(q3)
      _hp.set(hp.x - v1.x, hp.y - v1.y, hp.z - v1.z)
      const k = ease(ham.t / 0.07)
      if (k < 1) { ham.pos.lerpVectors(ham.fromPos, _hp, k); ham.quat.slerpQuaternions(ham.fromQuat, q3, k) }
      else { ham.pos.copy(_hp); ham.quat.copy(q3) }
    } else {
      if (ham.mode === 'ret') {
        // fly home along a curve to the (moving) hand, tumbling end over end, and slap into the fist
        const dist = ham.fromPos.distanceTo(hh.pos)
        const k = clamp(ham.t / (0.22 + 0.14 * clamp(dist / 60, 0, 1)), 0, 1)
        if (k < 1) {
          const kk = k * (0.3 + 0.7 * k), a = clamp(dist * 0.2, 0.4, 8)
          v2.copy(ham.bow).multiplyScalar(a * ham.swirl) // sideways bow, mirrored per throw
          v2.y += a * 0.45
          const w0 = (1 - kk) * (1 - kk), w1 = 2 * (1 - kk) * kk, w2 = kk * kk
          ham.pos.set(
            ham.fromPos.x * w0 + ((ham.fromPos.x + hh.pos.x) * 0.5 + v2.x) * w1 + hh.pos.x * w2,
            ham.fromPos.y * w0 + ((ham.fromPos.y + hh.pos.y) * 0.5 + v2.y) * w1 + hh.pos.y * w2,
            ham.fromPos.z * w0 + ((ham.fromPos.z + hh.pos.z) * 0.5 + v2.z) * w1 + hh.pos.z * w2)
          ham.quat.slerpQuaternions(ham.fromQuat, hh.quat, ease(k))
          q1.setFromAxisAngle(AXX, -TAU * 2.5 * (1 - k) * (1 - k))
          ham.quat.multiply(q1)
        } else {
          ham.mode = 'held'
          ham.pos.copy(hh.pos); ham.quat.copy(hh.quat)
          fs.catchT = 0; fs.catchSide = side
          fs.catchPow = clamp(0.6 + dist / 50, 0.6, 1)
          events.emit('hammerCatch', { pos: hh.pos.clone(), side: side ? 'R' : 'L', power: fs.catchPow })
        }
      } else { ham.pos.copy(hh.pos); ham.quat.copy(hh.quat) }
    }
    hammer.position.copy(ham.pos)
    hammer.quaternion.copy(ham.quat)
    hammer.updateMatrixWorld(true)
  }
  // forearm -Y axis expressed in the chest frame (carry compensation)
  fs.dirY = (s) => { v1.set(0, -1, 0).applyQuaternion(fore[s].quaternion).applyQuaternion(upper[s].quaternion); return v1.y }
  fs.dirZ = (s) => { v1.set(0, -1, 0).applyQuaternion(fore[s].quaternion).applyQuaternion(upper[s].quaternion); return v1.z }

  // initial placement so getters work before the first update
  figure.position.copy(player.renderPos)
  figure.updateMatrixWorld(true)

  return {
    root,
    update,
    getHand(side, out) {
      gripWorld(side === 'L' ? 0 : 1, out)
      return out
    },
    getHammerHead(out) {
      return out.set(0, HEAD_Y, 0).applyMatrix4(hammer.matrixWorld)
    },
    getChest(out) {
      return out.set(0, 0.05, -0.02).applyMatrix4(chest.matrixWorld)
    },
    setVisible(b) { visUser = !!b; root.visible = visUser && visCam },
    _dbg: { cape, fs, foot },
  }
}
