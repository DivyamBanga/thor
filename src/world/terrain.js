// The citadel island: meadows, fields, paved roads and plazas on the plateau; the carved river bed;
// the layered strata cliffs with ledges, overhangs and caves; hanging rock spurs, stalactites and roots;
// and a handful of detached sea-stacks. Also exports the river model and bridge crossings that
// water.js shares so both modules agree on where the Thund runs.
import { ISLAND, RIVER, ROADS, LANDMARKS, islandRadius, insideDistance, groundHeight, roadDistance, riverDistance, isClear } from './layout.js'
import { KIND } from '../render/materials.js'
import { Noise } from '../core/noise.js'
import { clamp, smoothstep, lerp } from '../core/math.js'
import * as THREE from 'three'

const N = new Noise('terrain-colour')
const CN = new Noise('cliffs')
const lin = (hex) => new THREE.Color(hex) // sRGB hex -> linear
const ss = smoothstep
const TAU = Math.PI * 2

// ---------------------------------------------------------------------------------------------
// Shared: springs that feed the smaller waterfalls (angle on the coast, y of the spring mouth)
// ---------------------------------------------------------------------------------------------
export const FALLS = [
  { name: 'Silverthread', theta: -2.45, y: 232, w: 11 },
  { name: 'Skuld\'s Veil', theta: -0.58, y: 205, w: 14 },
  { name: 'Hearth Spring', theta: 0.2, y: 246, w: 9 },
  { name: 'Gjöll Rill', theta: 1.18, y: 190, w: 12 },
  { name: 'Wolfstream', theta: 2.95, y: 222, w: 10 },
]
export const GREAT_FALL = { theta: RIVER.fallTheta, w: 20 }

// ---------------------------------------------------------------------------------------------
// The river model: smoothed centreline, a flowing water level and nearest-point queries
// ---------------------------------------------------------------------------------------------
let _river = null
export function riverModel() {
  if (_river) return _river
  const th = RIVER.fallTheta, cr = islandRadius(th)
  const pts = RIVER.points.map((p) => [p[0], p[1]])
  pts.push([Math.cos(th) * (cr - 38), Math.sin(th) * (cr - 38)], [Math.cos(th) * cr, Math.sin(th) * cr])
  // round the corners with short quadratic curves
  const rounded = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const P = pts[i - 1], V = pts[i], Q = pts[i + 1]
    const l1 = Math.hypot(V[0] - P[0], V[1] - P[1]), l2 = Math.hypot(Q[0] - V[0], Q[1] - V[1])
    const k1 = Math.min(40, l1 * 0.45) / l1, k2 = Math.min(40, l2 * 0.45) / l2
    const a = [V[0] + (P[0] - V[0]) * k1, V[1] + (P[1] - V[1]) * k1]
    const b = [V[0] + (Q[0] - V[0]) * k2, V[1] + (Q[1] - V[1]) * k2]
    for (let t = 0; t <= 8; t++) {
      const u = t / 8, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u
      rounded.push([a[0] * w0 + V[0] * w1 + b[0] * w2, a[1] * w0 + V[1] * w1 + b[1] * w2])
    }
  }
  rounded.push(pts[pts.length - 1])
  // resample every ~3 m
  const STEP = 3
  const X = [], Z = [], S = []
  let acc = 0
  X.push(rounded[0][0]); Z.push(rounded[0][1]); S.push(0)
  let carry = STEP
  for (let i = 1; i < rounded.length; i++) {
    const a = rounded[i - 1], b = rounded[i]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    let d = carry
    while (d <= len) {
      const t = d / len
      X.push(a[0] + (b[0] - a[0]) * t); Z.push(a[1] + (b[1] - a[1]) * t)
      acc += STEP; S.push(acc)
      d += STEP
    }
    carry = d - len
  }
  const n = X.length
  const TX = new Float32Array(n), TZ = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1)
    const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1
    TX[i] = dx / l; TZ[i] = dz / l
  }
  const g = new Float32Array(n)
  for (let i = 0; i < n; i++) { const h = groundHeight(X[i], Z[i]); g[i] = isFinite(h) ? h : ISLAND.plateau }
  // water level: low envelope of the ground, smoothed, always below the banks, falling toward the lip
  const blur = (arr, r) => { const o = new Float32Array(arr.length); for (let i = 0; i < arr.length; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(arr.length - 1, i + r); k++) { s += arr[k]; c++ } o[i] = s / c } return o }
  const gl = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = groundHeight(X[i] - TZ[i] * 16, Z[i] + TX[i] * 16), b = groundHeight(X[i] + TZ[i] * 16, Z[i] - TX[i] * 16)
    gl[i] = 0.5 * (g[i] + Math.min(isFinite(a) ? a : g[i], isFinite(b) ? b : g[i]))
  }
  let y = blur(blur(gl, 9), 9)
  const total = S[n - 1]
  for (let i = 0; i < n; i++) y[i] -= 2.2 + 3.0 * (1 - ss(0, 140, total - S[i]))
  for (let i = 0; i < n; i++) y[i] = Math.min(y[i], g[i] - 1.5)
  y = blur(y, 4)
  const model = {
    n, X, Z, S, TX, TZ, Y: y, G: g, total,
    // nearest centreline point: { d, i, t, y, s, side }
    nearest(x, z) {
      let best = 1e9, bi = 0, bt = 0
      for (let i = 0; i < n - 1; i++) {
        const abx = X[i + 1] - X[i], abz = Z[i + 1] - Z[i]
        const t = clamp(((x - X[i]) * abx + (z - Z[i]) * abz) / (abx * abx + abz * abz), 0, 1)
        const dx = x - X[i] - abx * t, dz = z - Z[i] - abz * t
        const d2 = dx * dx + dz * dz
        if (d2 < best) { best = d2; bi = i; bt = t }
      }
      const i = bi, t = bt
      const px = X[i] + (X[i + 1] - X[i]) * t, pz = Z[i] + (Z[i + 1] - Z[i]) * t
      const side = (x - px) * -TZ[i] + (z - pz) * TX[i] // left of flow positive
      return { d: Math.sqrt(best), i, t, y: y[i] + (y[i + 1] - y[i]) * t, s: S[i] + (S[i + 1] - S[i]) * t, side }
    },
    lip: { x: X[n - 1], z: Z[n - 1], y: y[n - 1] },
    source: { x: X[0], z: Z[0], y: y[0] },
  }
  _river = model
  return model
}

// Ground with the river bed (and the spring pool) carved in. Pure function of the layout.
export function carvedGround(x, z, g = groundHeight(x, z), out = null) {
  if (!isFinite(g)) return g
  let y = g, rd = 99
  if (riverDistance(x, z) < 26) {
    const R = riverModel()
    const q = R.nearest(x, z)
    rd = q.d - RIVER.width / 2
    // low banks are raised into levees so the water always sits below its banks
    const gE = g < q.y + 1.9 ? lerp(g, q.y + 1.9, ss(7, 1.5, rd)) : g
    const w = ss(10, -3, rd)
    y = Math.min(gE, gE - (gE - (q.y - 3.2)) * w)
    if (out) { out.rd = rd; out.wy = q.y }
  }
  return y
}

// Spring pool at the river source
export const POOL_R = 15
export function poolInfo() {
  const R = riverModel()
  return { x: R.source.x - 6, z: R.source.z + 3, r: POOL_R, y: R.source.y }
}
function poolCarve(x, z, y, g) {
  const p = poolInfo()
  const d = Math.hypot(x - p.x, z - p.z)
  if (d > p.r + 9) return y
  const w = ss(p.r + 9, p.r - 3, d)
  return Math.min(y, g - (g - (p.y - 3.0)) * w)
}
export function terrainY(x, z) {
  const g = groundHeight(x, z)
  if (!isFinite(g)) return g
  return poolCarve(x, z, carvedGround(x, z, g), g)
}

// ---------------------------------------------------------------------------------------------
// Bridges where roads cross the river
// ---------------------------------------------------------------------------------------------
let _bridges = null
export function findBridges() {
  if (_bridges) return _bridges
  const R = riverModel()
  const out = []
  const cross = (road, a, b) => {
    // intersect segment a-b with the river polyline samples (every 6th sample)
    const abx = b[0] - a[0], abz = b[1] - a[1]
    for (let i = 0; i < R.n - 6; i += 6) {
      const cx = R.X[i + 6] - R.X[i], cz = R.Z[i + 6] - R.Z[i]
      const den = abx * cz - abz * cx
      if (Math.abs(den) < 1e-6) continue
      const t = ((R.X[i] - a[0]) * cz - (R.Z[i] - a[1]) * cx) / den
      const u = ((R.X[i] - a[0]) * abz - (R.Z[i] - a[1]) * abx) / den
      if (t < 0 || t > 1 || u < 0 || u > 1) continue
      const x = a[0] + abx * t, z = a[1] + abz * t
      const l = Math.hypot(abx, abz)
      out.push({ road, x, z, dx: abx / l, dz: abz / l })
    }
  }
  for (const road of ROADS) {
    const p = road.points
    const nseg = road.loop ? p.length : p.length - 1
    for (let i = 0; i < nseg; i++) cross(road, p[i], p[(i + 1) % p.length])
  }
  // merge duplicates, then size each bridge from the actual bank positions
  const res = []
  for (const c of out) {
    if (res.some((r) => r.road === c.road && Math.hypot(r.x0 - c.x, r.z0 - c.z) < 30)) continue
    // walk along the road both ways until clear of the corridor
    const rdAt = (t) => R.nearest(c.x + c.dx * t, c.z + c.dz * t).d - RIVER.width / 2
    let t0 = 0, t1 = 0
    while (t0 > -90 && rdAt(t0) < 8) t0 -= 1
    while (t1 < 90 && rdAt(t1) < 8) t1 += 1
    t0 -= 5; t1 += 5
    const half = (t1 - t0) / 2, mid = (t0 + t1) / 2
    const x = c.x + c.dx * mid, z = c.z + c.dz * mid
    if (insideDistance(x, z) < 30 || half > 80) continue
    const ax = x - c.dx * half, az = z - c.dz * half, bx = x + c.dx * half, bz = z + c.dz * half
    const yA = groundHeight(ax, az), yB = groundHeight(bx, bz)
    if (!isFinite(yA) || !isFinite(yB)) continue
    res.push({ road: c.road, name: c.road.name, x, z, x0: c.x, z0: c.z, dx: c.dx, dz: c.dz, half, width: c.road.width, yA, yB, wy: R.nearest(c.x, c.z).y })
  }
  _bridges = res
  return res
}
export function inBridge(x, z, pad = 0) {
  for (const b of findBridges()) {
    const ax = (x - b.x) * b.dx + (z - b.z) * b.dz
    const ac = -(x - b.x) * b.dz + (z - b.z) * b.dx
    if (Math.abs(ax) < b.half + pad && Math.abs(ac) < b.width / 2 + 4) return true
  }
  return false
}

// ---------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------
export async function build(ctx) {
  const { anchors } = ctx
  const rng = ctx.rng('terrain')
  const A = ctx.tier.name === 'low' ? 360 : 440 // angular segments
  const R = ctx.tier.name === 'low' ? 90 : 112 // radial rings on the top
  const cosT = new Float32Array(A + 1), sinT = new Float32Array(A + 1)
  const coast = new Float32Array(A + 1)
  for (let i = 0; i <= A; i++) {
    const th = (i / A) * TAU
    cosT[i] = Math.cos(th); sinT[i] = Math.sin(th)
    coast[i] = islandRadius(th)
  }
  ctx.layout.VIEWS.pillars = [[-1180, 330, -190], [-1010, 230, -560]]
  ctx.layout.VIEWS.archStack = [[-760, 260, 330], [-1020, 250, 270]]
  const model = riverModel()
  const bridges = findBridges()
  const pool = poolInfo()

  // ---- cliff gullies where the waterfalls run (angular weight per column) ----
  const fallList = [{ theta: GREAT_FALL.theta, w: 34 }, ...FALLS.map((f) => ({ theta: f.theta, w: f.w * 2.2 }))]
  const gully = new Float32Array(A + 1)
  for (let i = 0; i <= A; i++) {
    let gsum = 0
    for (const f of fallList) {
      let dt = Math.abs(((i / A) * TAU - f.theta) % TAU)
      if (dt > Math.PI) dt = TAU - dt
      const m = dt * coast[i]
      gsum += Math.exp(-((m / f.w) ** 2))
    }
    gully[i] = Math.min(1, gsum)
  }

  // ---------------- plateau top ----------------
  const grass = lin('#5d6b2c'), grassB = lin('#7c7a33'), lush = lin('#4a6a2a'), moss = lin('#3f5226')
  const gold = lin('#a8893a'), path = lin('#a39880'), plaza = lin('#a89d88'), rock = lin('#7a6c5e'), dirt = lin('#6b5638')
  const wet = lin('#5a4e3a'), gravel = lin('#8c7e66')
  const flowerCols = [lin('#c9a92f'), lin('#d8d0b4'), lin('#7c5b9e'), lin('#b0472f')]
  const wheat = [lin('#b8943a'), lin('#c9a645'), lin('#a98a30'), lin('#93893a'), lin('#c0a04a')]
  const hedge = lin('#3b5226')
  const P = new Float32Array((A + 1) * (R + 1) * 3)
  const RD = new Float32Array((A + 1) * (R + 1)).fill(99)
  const WY = new Float32Array((A + 1) * (R + 1))
  const tmpO = { rd: 99, wy: 0 }
  for (let j = 0; j <= R; j++) {
    const t = Math.pow(j / R, 0.92)
    for (let i = 0; i <= A; i++) {
      const r = t * coast[i]
      const x = cosT[i] * r, z = sinT[i] * r
      let g = groundHeight(x, z)
      if (!isFinite(g)) g = ISLAND.plateau
      tmpO.rd = 99
      let y = carvedGround(x, z, g, tmpO)
      y = poolCarve(x, z, y, g)
      const inside = coast[i] - r
      // rocky lip: the rim breaks up and droops, except where the river pours over
      if (inside < 16) {
        const riverW = ss(10, -3, tmpO.rd)
        const lipW = ss(16, 0, inside) * (1 - riverW)
        y += lipW * (CN.n2(x * 0.08, z * 0.08) * 1.6 - 1.4 * ss(6, 0, inside))
      }
      const k = (j * (A + 1) + i) * 3
      P[k] = x; P[k + 1] = y; P[k + 2] = z
      RD[j * (A + 1) + i] = tmpO.rd; WY[j * (A + 1) + i] = tmpO.wy
    }
    if (j % 14 === 0) await ctx.yield()
  }
  const idv = LANDMARKS.idavoll
  const top = ctx.builder('terrain-top')
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), nrm = new THREE.Vector3()
  const col = new THREE.Color(), tc = new THREE.Color()
  const fieldRot = 0.32, fc = Math.cos(fieldRot), fs = Math.sin(fieldRot)
  const hash2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }
  top.grid(A, R, (i, j) => {
    const k = (j * (A + 1) + i) * 3
    const x = P[k], y = P[k + 1], z = P[k + 2]
    const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1
    const j0 = Math.max(0, j - 1), j1 = Math.min(R, j + 1)
    const ka = (j * (A + 1) + i0) * 3, kb = (j * (A + 1) + i1) * 3
    const kc = (j0 * (A + 1) + i) * 3, kd = (j1 * (A + 1) + i) * 3
    tmpA.set(P[kb] - P[ka], P[kb + 1] - P[ka + 1], P[kb + 2] - P[ka + 2])
    tmpB.set(P[kd] - P[kc], P[kd + 1] - P[kc + 1], P[kd + 2] - P[kc + 2])
    if (j === 0) nrm.set(0, 1, 0)
    else { nrm.crossVectors(tmpA, tmpB).normalize(); if (nrm.y < 0) nrm.negate() }
    const slope = 1 - nrm.y
    const idx = j * (A + 1) + i
    const inside = coast[i] - Math.hypot(x, z)
    // meadow colour
    const n1 = N.fbm2(x * 0.012, z * 0.012, 3), n2 = N.n2(x * 0.06, z * 0.06), n3 = N.n2(x * 0.19 + 5, z * 0.19)
    col.copy(grass).lerp(grassB, clamp(0.5 + n1 * 0.9, 0, 1))
    col.lerp(lush, clamp(N.fbm2(x * 0.006 + 40, z * 0.006, 2) * 1.4 + 0.1, 0, 0.7))
    col.lerp(moss, clamp(-n1 * 1.2 - 0.1, 0, 0.6))
    col.multiplyScalar(0.92 + 0.12 * n3)
    let kind = KIND.TURF, rough = 0.95
    const dI = Math.hypot(x - idv.x, z - idv.z)
    const fieldMask = ss(idv.radius * 0.98, idv.radius * 0.62, dI)
    const road = roadDistance(x, z)
    const rd = RD[idx]
    // wildflower drifts
    if (fieldMask < 0.5 && slope < 0.2) {
      const fl = ss(0.5, 0.82, N.n2(x * 0.04 + 9, z * 0.04 - 3)) * (0.55 + 0.45 * n3)
      if (fl > 0.02) {
        const pick = N.n2(x * 0.017 + 50, z * 0.017 + 11)
        tc.copy(flowerCols[pick < -0.3 ? 0 : pick < 0.05 ? 1 : pick < 0.4 ? 2 : 3])
        col.lerp(tc, fl * 0.4)
      }
    }
    // Iðavöllr: strips of golden field divided by hedgerows
    if (fieldMask > 0.02) {
      const u = x * fc + z * fs, v = -x * fs + z * fc
      const su = u / 38, sv = v / 150
      const fi = Math.floor(su), fj = Math.floor(sv)
      const h = hash2(fi, fj)
      tc.copy(wheat[Math.floor(h * wheat.length) % wheat.length])
      tc.multiplyScalar(0.85 + 0.3 * N.n2(u * 0.35 + fi, v * 0.04))
      const furrow = 0.94 + 0.08 * Math.sin(u * 1.9 + fi)
      tc.multiplyScalar(furrow)
      const edge = Math.min(su - fi, fi + 1 - su) * 38
      const hedgeMask = 1 - ss(0.8, 2.6, edge)
      tc.lerp(hedge, hedgeMask * 0.85)
      col.lerp(tc, fieldMask * (h > 0.86 ? 0.35 : 0.88))
    }
    // river banks: gravel and wet earth, brown shallows
    if (rd < 9) {
      const wl = y - WY[idx]
      col.lerp(gravel, ss(9, 3, rd) * 0.55)
      col.lerp(wet, ss(1.2, -0.5, wl) * 0.85)
    }
    // roads: packed earth under the paving and worn shoulders
    if (road < 1.2) {
      col.lerp(path, ss(1.2, -1.5, road))
      if (road < 0) { kind = KIND.STONE; rough = 0.8 }
    } else if (road < 5) col.lerp(dirt, (1 - ss(1.2, 5, road)) * 0.55)
    // rock on slopes
    if (slope > 0.22) { col.lerp(rock, ss(0.22, 0.42, slope)); if (slope > 0.34) kind = KIND.ROCK }
    // the rim lip is bare rock
    if (inside < 7) { col.lerp(rock, ss(7, 1, inside) * 0.8); if (inside < 3) kind = KIND.ROCK }
    let ao = 1
    if (rd < 4) ao = 0.75 + 0.25 * ss(-2, 4, rd)
    if (inside < 6) ao *= 0.8
    return { x, y, z, nx: nrm.x, ny: nrm.y, nz: nrm.z, r: col.r, g: col.g, b: col.b, kind, ao, rough }
  })
  ctx.addBuilder(top, { chunk: 240, castShadow: false })
  await ctx.yield()

  const rimY = new Float32Array(A + 1)
  for (let i = 0; i <= A; i++) rimY[i] = P[(R * (A + 1) + i) * 3 + 1]

  // ---------------- roads, plazas ----------------
  buildPaving(ctx)
  await ctx.yield()

  // ---------------- the cliffs: layered strata ----------------
  const shape = (d) => 1 - 0.06 * ss(0, 120, d) - 0.94 * Math.pow(ss(80, 950, d), 0.85)
  const recBody = (i, y) => {
    const c = cosT[i], s = sinT[i]
    const dd = Math.max(0, 300 - y)
    const sh = shape(dd)
    const big = CN.n3(c * 5 + 1.7, s * 5, y * 0.003)
    const buttress = Math.pow(Math.max(0, big), 1.15) * (60 + 90 * ss(0, 500, dd))
    const gul = Math.min(0, big) * 46
    const rib = CN.n3(c * 13 + 8, s * 13, y * 0.006)
    const mid = (Math.pow(1 - Math.sqrt(rib * rib + 0.03), 2) - 0.45) * 40
    const fine = (1 - Math.sqrt(CN.n3(c * 36 + 3, s * 36, y * 0.014) ** 2 + 0.03)) * 14
    const crag = (1 - Math.sqrt(CN.n3(c * 85, s * 85 + 4, y * 0.03) ** 2 + 0.04)) * 5
    const lumps = CN.n3(c * 3.1, s * 3.1 + 9, y * 0.005) * 30
    const fade = clamp((rimY[i] - y) / 22, 0, 1)
    const tipFade = 1 - 0.92 * ss(600, 950, dd)
    const off = (buttress + gul + mid + fine + crag + lumps) * fade * (0.35 + 0.65 * sh) * tipFade
    return Math.max(2.5 + 6 * (1 - ss(700, 950, dd)), coast[i] * sh + off)
  }
  // strata
  const srng = ctx.rng('strata')
  const Y = [null], HL = [], OUT = []
  let yy = 288
  while (yy > -75) {
    Y.push(yy)
    const thick = srng.chance(0.28)
    yy -= thick ? srng.range(28, 52) : srng.range(7, 19)
  }
  const K = Y.length
  for (let k = 0; k < K; k++) {
    HL.push(srng.range(1.6, 4.6))
    OUT.push(srng.chance(0.3) ? srng.range(0.8, 2.2) : srng.range(4, 16))
  }
  const palette = ['#b9a285', '#8a7662', '#cdb894', '#5f5249', '#a88b69', '#9a6a4e', '#4f4640', '#d0bd9a', '#7d6a58'].map(lin)
  const stratCol = []
  for (let k = 0; k < K; k++) stratCol.push(palette[srng.int(0, palette.length - 1)])
  const caves = []
  for (let n = 0; n < 9; n++) caves.push({ k: srng.int(3, Math.min(K - 3, 16)), th: srng.range(0, TAU), w: srng.range(14, 26), depth: srng.range(18, 34) })
  const caveAt = (i, k) => {
    let v = 0
    for (const c of caves) {
      if (c.k !== k) continue
      let dt = Math.abs((i / A) * TAU - c.th); if (dt > Math.PI) dt = TAU - dt
      v = Math.max(v, Math.exp(-((dt * coast[i] / c.w) ** 2)))
    }
    return v
  }
  const caveDepth = (k) => { for (const c of caves) if (c.k === k) return c.depth; return 0 }

  const cliff = ctx.builder('terrain-cliffs')
  const body = strataSolid(cliff, {
    A, cx: 0, cz: 0, cosT, sinT,
    ring0Y: rimY, ring0R: coast, Y, HL,
    wob: (i, k) => 4.5 * CN.n3(cosT[i] * 2.4 + k * 1.3, sinT[i] * 2.4, k * 0.9),
    rec: (i, y) => recBody(i, y),
    out: (i, k) => {
      const n = CN.n3(cosT[i] * 7 + k * 2.1, sinT[i] * 7 - k, 4.1 + k * 0.7)
      let o = OUT[k] * ss(-0.35, 0.35, n) + 0.4
      o *= 1 - 0.93 * gully[i]
      return o
    },
    cut: (i, k) => 0.6 + OUT[k] * 0.14 + caveAt(i, k) * caveDepth(k) + gully[i] * 4,
    cave: (i, k) => caveAt(i, k),
    mid: true,
    deepY: (() => { const a = []; let y = -110; while (y > ISLAND.underside + 10) { a.push(y); y -= 36 + (-y) * 0.04 } a.push(ISLAND.underside); return a })(),
    deepR: (i, y) => recBody(i, y),
    shade: (face, i, y, k, t, ctxv) => {
      const c = ctxv.col
      const dd = Math.max(0, 300 - y)
      const sc = stratCol[Math.min(k, K - 1)]
      const x = cosT[i] * 100, z = sinT[i] * 100
      const streak = N.n2(i * 0.9 + k * 3.1, y * 0.01)
      let ao = 1, kind = KIND.ROCK, rough = 0.92
      const cave = face === 'slab' ? caveAt(i, k) : 0
      c.copy(sc).multiplyScalar(0.88 + 0.22 * streak)
      c.lerp(rockSlate, 0.25 * clamp(N.fbm2(i * 0.2, y * 0.02, 2) + 0.4, 0, 1))
      if (face === 'top') {
        // ledge tops: turf and moss, a strip of earth at the lip
        c.lerp(mossC, 0.55 + 0.3 * streak).lerp(lin('#6a5a3a'), 0.25 * (1 - t))
        kind = KIND.TURF; rough = 0.95; ao = lerp(0.65, 1, t)
        if (dd > 330) { c.lerp(sc, 0.7); kind = KIND.ROCK }
      } else if (face === 'lip') {
        c.multiplyScalar(1.12); ao = 1
      } else if (face === 'under') {
        c.multiplyScalar(0.5); ao = 0.35
      } else if (face === 'slab') {
        ao = lerp(0.4, 0.88, t)
        c.multiplyScalar(lerp(0.78, 0.98, t))
        if (gully[i] > 0.2) { c.lerp(wetRock, gully[i] * 0.7); ao *= 0.9 }
        // mossy seeps beneath ledges
        c.lerp(mossC, 0.35 * clamp(N.n2(i * 0.5 + k, y * 0.08) + 0.1, 0, 1) * (1 - t) * 1.2)
        c.multiplyScalar(1 - cave * 0.78); ao *= 1 - cave * 0.6
      } else { // deep
        ao = lerp(0.7, 0.35, ss(0, 700, dd))
        c.multiplyScalar(0.9)
      }
      // weathering: vertical water streaks, hairline cracks, and stained crevices so strata read as stone, not wax
      const streakV = N.n2(i * 2.6 + k * 1.7, y * 0.006)
      const crack = 1 - ss(0.0, 0.07, Math.abs(N.n2(i * 0.31 + k * 4.3, y * 0.05)))
      const grit = N.n2(i * 3.1 + 11, y * 0.35)
      if (face === 'slab') {
        c.multiplyScalar(0.86 + 0.28 * streakV * streakV * 2 + 0.1 * grit)
        c.lerp(rockSlate, 0.18 * ss(0.1, 0.5, streakV))
        ao *= 1 - 0.5 * crack
        ao *= 0.8 + 0.2 * ss(0.0, 0.15, t) // crevice darkness hugging the underside above
        rough = 0.82 + 0.16 * grit
      } else if (face === 'lip') {
        c.multiplyScalar(0.95 + 0.12 * grit); ao = 0.8 + 0.2 * grit // less tape-like edge highlight
      } else if (face === 'under') { ao *= 0.75 + 0.25 * grit }
      // colder, darker toward the cloud sea
      c.lerp(rockDeep, ss(180, 800, dd) * 0.85)
      // the cloud sea writes its real relief depth, so rock in the top 9 m below SEA_TOP shows in valleys: melt it into cloud
      const melt = 1 - ss(24, 46, y)
      if (melt > 0) { c.lerp(cloudMist, melt * 0.85); ao = lerp(ao, 1, melt); rough = 1 }
      void x; void z
      // faint self-light so the cliffs keep their shape in moonlight (invisible at dusk)
      return { r: c.r, g: c.g, b: c.b, kind, ao, rough, glow: 0.05 }
    },
  })
  ctx.addBuilder(cliff, { chunk: 260, castShadow: true })
  await ctx.yield()

  // sampler for placing things on the cliff face
  const cliffAt = (theta, y) => {
    let a = theta % TAU; if (a < 0) a += TAU
    const i = Math.round((a / TAU) * A) % (A + 1)
    const rows = body.rows
    let lo = 0, hi = rows.length - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m].y[i] > y) lo = m; else hi = m }
    const y0 = rows[lo].y[i], y1 = rows[hi].y[i]
    const t = y0 === y1 ? 0 : clamp((y0 - y) / (y0 - y1), 0, 1)
    const r = lerp(rows[lo].r[i], rows[hi].r[i], t)
    return { r, i, cx: cosT[i], cz: sinT[i], x: cosT[i] * r, z: sinT[i] * r }
  }
  ctx.info.cliffAt = cliffAt

  // ---------------- rim and overhang anchors ----------------
  const rim = []
  for (let i = 0; i <= A; i += 4) rim.push([cosT[i] * (coast[i] - 1), rimY[i] - 1.5, sinT[i] * (coast[i] - 1)])
  anchors.path(rim, 1.5)
  // lip undersides of the big overhangs: segments to hook beneath
  {
    const rows = body.rows
    for (let k = 1; k < K; k += 2) {
      const jb = body.rowIndex(k, 'b')
      if (jb < 0) continue
      let prev = null
      for (let i = 0; i <= A; i += 6) {
        const r = rows[jb].r[i], yb = rows[jb].y[i] - 0.6
        const big = body.lipOut[k][i] > 3.2
        const p = [cosT[i] * (r - 0.5), yb, sinT[i] * (r - 0.5)]
        if (prev && big && yb < 270) anchors.segment(prev, p, 1.8)
        prev = big ? p : null
      }
    }
  }
  await ctx.yield()

  // ---------------- hanging spurs, stalactites, roots ----------------
  const detail = ctx.builder('terrain-rockwork')
  const rockCols = ['#8a7a68', '#7a6a5c', '#9a8672', '#6a5e54'].map(lin)
  const spurRng = ctx.rng('spurs')
  const spurs = []
  for (let n = 0; n < 46; n++) {
    const th = (n + spurRng.range(0.1, 0.9)) / 46 * TAU
    const yb = spurRng.range(-10, 250)
    const cp = cliffAt(th, yb)
    const len = spurRng.range(34, 120) * (yb < 80 ? 1.2 : 1)
    const baseR = spurRng.range(6, 17)
    const out = spurRng.range(0.12, 0.35)
    const bx = cp.x - cp.cx * baseR * 0.5, bz = cp.z - cp.cz * baseR * 0.5
    const tip = [bx + cp.cx * len * out, yb - len, bz + cp.cz * len * out]
    spurs.push({ base: [bx, yb, bz], tip, baseR })
    hangingSpur(detail, [bx, yb, bz], tip, baseR, spurRng, rockCols)
    // anchors under the spur (a hook along the lower body and at the tip)
    anchors.segment([bx, yb - len * 0.3, bz].map((v, q) => lerp(v, tip[q], 0.2)), tip, Math.max(2, baseR * 0.25))
    anchors.point(tip[0], tip[1], tip[2], 2)
    if (n % 3 === 0) anchors.segment([bx, yb, bz], [bx + cp.cx * len * out * 0.5, yb - len * 0.45, bz + cp.cz * len * out * 0.5], baseR * 0.55)
    if (n % 4 === 0 && yb > 100) ctx.pois.push({ type: 'apple-spot', x: bx + cp.cx * 3, y: yb + 2, z: bz + cp.cz * 3, note: 'ledge on a hanging spur' })
  }
  // stalactite clusters beneath ledges
  {
    const srng2 = ctx.rng('stalactites')
    for (let n = 0; n < 150; n++) {
      const k = srng2.int(1, K - 3)
      const i = srng2.int(0, A - 1)
      const jb = body.rowIndex(k, 'b'), jc = body.rowIndex(k, 'c')
      if (jb < 0 || body.lipOut[k][i] < 2) continue
      const th = (i / A) * TAU
      const cnt = srng2.int(3, 6)
      for (let q = 0; q < cnt; q++) {
        const t = srng2.range(0.15, 0.9)
        const rows = body.rows
        const yb = lerp(rows[jb].y[i], rows[jc].y[i], t)
        const rr = lerp(rows[jb].r[i], rows[jc].r[i], t)
        const ang = th + srng2.range(-0.02, 0.02)
        const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr
        const len = srng2.range(3, 16) * (1 + (HL[k] > 3 ? 0.3 : 0))
        const c0 = rockCols[srng2.int(0, rockCols.length - 1)]
        detail.rod([x, yb + 1, z], [x + srng2.range(-0.6, 0.6), yb - len, z + srng2.range(-0.6, 0.6)], srng2.range(0.6, 2.0), 0.05, 5, { color: c0, kind: KIND.ROCK, ao: 0.5, jitter: 0.1, collide: false })
      }
    }
  }
  // weathered boulders and fluted ribs on the cliff faces: break the straight strata edges and add
  // silhouette depth. Render-only (collide false): the surface to stand on is the slab beneath them.
  await scatterChunks(ctx, detail, body, { rng: ctx.rng('cliff-chunks'), count: ctx.tier.name === 'low' ? 700 : 1700, cols: stratCol, minY: 40, A, cx: 0, cz: 0 })
  // dangling roots near the rim
  {
    const rr = ctx.rng('roots')
    const rootStyle = { color: lin('#3a2a20'), kind: KIND.WOOD, ao: 0.7, jitter: 0.15, collide: false }
    const rootMoss = { color: lin('#3f5226'), kind: KIND.TURF, ao: 0.8, collide: false }
    for (let n = 0; n < 64; n++) {
      const th = rr.range(0, TAU)
      const iA = Math.round((th / TAU) * A) % (A + 1)
      const len = rr.range(18, 70)
      const pts = []
      let y = rimY[iA] - 0.8
      const wob = rr.range(0, 10)
      let ang = th
      for (let s = 0; y > rimY[iA] - len; s++) {
        const cp = cliffAt(ang, y)
        const rad = Math.max(2, cp.r + 0.5 + 0.6 * Math.sin(s * 0.9 + wob))
        pts.push([Math.cos(ang) * rad, y, Math.sin(ang) * rad])
        y -= rr.range(2.5, 4.2)
        ang += rr.range(-0.0016, 0.0016)
      }
      if (pts.length < 3) continue
      const r0 = rr.range(0.5, 1.4)
      detail.tube(pts, (t) => r0 * (1 - t * 0.92) + 0.04, 5, n % 3 === 0 ? rootMoss : rootStyle)
      if (n % 5 === 0) anchors.path(pts.filter((_, q) => q % 2 === 0), 0.9)
    }
  }
  ctx.addBuilder(detail, { chunk: 220, castShadow: true })
  await ctx.yield()

  // ---------------- boulders and outcrops on the plateau ----------------
  scatterRocks(ctx, coast, A)
  await ctx.yield()

  // ---------------- detached sea-stacks ----------------
  buildPillars(ctx)

  ctx.info.coast = coast
  ctx.info.rimY = rimY
  ctx.info.terrainAngular = A
  ctx.info.river = model
  ctx.info.bridges = bridges
  ctx.info.terrainY = terrainY
  ctx.info.pool = pool
  ctx.info.falls = [{ ...GREAT_FALL, name: 'Great Fall' }, ...FALLS]
}

// Scatter rock chunks over the slab faces of a strataSolid body (cx, cz = its axis).
async function scatterChunks(ctx, b, body, { rng, count, cols, minY = -1e9, A, cx, cz, rScale = 1 }) {
  const variants = chunkVariants(6)
  const rows = body.rows
  const K = cols.length
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpE = new THREE.Euler()
  for (let n = 0; n < count; n++) {
    const k = rng.int(1, K - 2)
    const jc = body.rowIndex(k, 'c'), jd = body.rowIndex(k, 'd')
    if (jc < 0 || jd < 0) continue
    const i = rng.int(0, A - 1)
    const jf = rng.range(0, jd - jc)
    const j0 = jc + Math.min(jd - jc - 1, Math.floor(jf)), f = jf - Math.floor(jf)
    const y = lerp(rows[j0].y[i], rows[j0 + 1].y[i], f), r = lerp(rows[j0].r[i], rows[j0 + 1].r[i], f)
    if (y < minY) continue // the cloud sea swallows the foot of the cliffs
    const rib = rng.chance(0.5) // tall fluted ribs and squat boulders
    const size = (2.6 + Math.pow(rng.next(), 1.8) * 9) * rScale
    const th = (i / A) * TAU + rng.range(-0.004, 0.004) / rScale
    const rr = r + size * 0.22
    tmpP.set(cx + Math.cos(th) * rr, y, cz + Math.sin(th) * rr)
    tmpE.set(rib ? rng.range(-0.12, 0.12) : rng.range(-0.5, 0.5), -th + rng.range(-0.6, 0.6), rib ? rng.range(-0.12, 0.12) : rng.range(-0.5, 0.5), 'YXZ')
    tmpQ.setFromEuler(tmpE)
    if (rib) tmpS.set(size * rng.range(0.45, 0.8), size * rng.range(1.6, 3.2), size * rng.range(0.7, 1.2))
    else tmpS.set(size * rng.range(0.8, 1.3), size * rng.range(0.5, 0.9), size * rng.range(0.8, 1.3))
    tmpM.compose(tmpP, tmpQ, tmpS)
    const c = cols[k].clone().multiplyScalar(rng.range(0.62, 0.95))
    c.lerp(rockSlate, 0.2 * rng.next())
    c.lerp(rockDeep, ss(180, 800, Math.max(0, 300 - y)) * 0.85)
    b.geometry(variants[rng.int(0, variants.length - 1)], { color: [c.r, c.g, c.b], kind: KIND.ROCK, ao: 0.82, rough: 0.95, collide: false, jitter: 0.05 }, tmpM)
    if (n % 400 === 399) await ctx.yield()
  }
}

// Jagged low-poly rock lumps (unit size, flat shaded) used to roughen cliff faces
function chunkVariants(n) {
  const out = []
  for (let v = 0; v < n; v++) {
    const g = new THREE.IcosahedronGeometry(1, 1)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      const f = 0.72 + 0.5 * (CN.n3(x * 1.7 + v * 5.3, y * 1.7, z * 1.7) * 0.5 + 0.5) + 0.12 * CN.n3(x * 4.1, y * 4.1 + v, z * 4.1)
      p.setXYZ(i, x * f, y * f, z * f)
    }
    g.computeVertexNormals()
    out.push(g)
  }
  return out
}

const rockSlate = lin('#4d4a55')
const mossC = lin('#566a2c')
const wetRock = lin('#3a3a3c')
const rockDeep = lin('#3b3a44')
const cloudMist = lin('#a8a3b0')

// ---------------------------------------------------------------------------------------------
// A body of revolution made of rock strata with ledges, overhangs and recesses. Emitted as separate
// face bands (ledge top / lip / underside / recessed slab) so every ledge edge stays crisp.
// ---------------------------------------------------------------------------------------------
function strataSolid(b, c) {
  const { A, cx, cz, cosT, sinT } = c
  const K = c.Y.length
  const topY = [c.ring0Y]
  for (let k = 1; k < K; k++) {
    topY[k] = new Float32Array(A + 1)
    for (let i = 0; i <= A; i++) topY[k][i] = Math.min(c.Y[k] + c.wob(i, k), topY[k - 1][i] - c.HL[k - 1] - 0.9 - 5)
  }
  const lipOut = [new Float32Array(A + 1)]
  const Rlip = [c.ring0R]
  for (let k = 1; k < K; k++) {
    Rlip[k] = new Float32Array(A + 1); lipOut[k] = new Float32Array(A + 1)
    for (let i = 0; i <= A; i++) {
      const o = c.out(i, k)
      lipOut[k][i] = o
      Rlip[k][i] = c.rec(i, topY[k][i]) + o
    }
  }
  const rows = []
  const rowIdx = [] // per stratum: {a,b,c,m,d}
  const mk = () => ({ y: new Float32Array(A + 1), r: new Float32Array(A + 1) })
  const bands = []
  let lastRow = -1
  for (let k = 0; k < K; k++) {
    const idx = {}
    if (k === 0) { rows.push({ y: c.ring0Y, r: c.ring0R }); idx.a = 0 } else { const a = mk(); rows.push(a); idx.a = rows.length - 1 }
    const a = rows[idx.a], bb = mk(), cc = mk(), mm = mk(), m2 = mk(), dd = mk()
    for (let i = 0; i <= A; i++) {
      if (k > 0) { a.y[i] = topY[k][i]; a.r[i] = Rlip[k][i] }
      bb.y[i] = a.y[i] - c.HL[k]; bb.r[i] = a.r[i] - 0.7
      cc.y[i] = bb.y[i] - 0.9
      cc.r[i] = Math.max(2, c.rec(i, cc.y[i]) - c.cut(i, k))
      const last = k === K - 1
      dd.y[i] = last ? cc.y[i] - 16 : topY[k + 1][i] + 0.4
      let rd = c.rec(i, dd.y[i]) + (cc.y[i] - dd.y[i]) * (c.slope ?? 0.04) * (0.4 + 1.2 * ss(-0.4, 0.6, CN.n2(i * 0.05, k * 2.7)))
      if (!last) rd = Math.min(rd, Rlip[k + 1][i] - 0.8)
      dd.r[i] = Math.max(2, rd)
      mm.y[i] = cc.y[i] + (dd.y[i] - cc.y[i]) * 0.36
      mm.r[i] = lerp(cc.r[i], dd.r[i], 0.36) + CN.n2(i * 0.47 + 5, k * 1.9) * (c.crag ?? 2.4) + c.cave(i, k) * -2 + (c.crag ? 0 : 1) * (CN.n2(i * 1.9 + k, 3) * 2.2 - Math.abs(CN.n2(i * 0.9 + k * 3.3, 7)) * 7)
      m2.y[i] = cc.y[i] + (dd.y[i] - cc.y[i]) * 0.7
      m2.r[i] = lerp(cc.r[i], dd.r[i], 0.7) + CN.n2(i * 0.53 + 9, k * 2.3) * (c.crag ?? 2.4) * 1.3 + (c.crag ? 0 : 1) * (CN.n2(i * 2.3 + 5, k * 1.3) * 2.6 - Math.abs(CN.n2(i * 1.1 + k * 2.1, 2)) * 6)
    }
    if (k > 0) bands.push({ face: 'top', j0: lastRow, j1: idx.a, k })
    rows.push(bb); idx.b = rows.length - 1
    rows.push(cc); idx.c = rows.length - 1
    if (c.mid) { rows.push(mm); idx.m = rows.length - 1; rows.push(m2); idx.m2 = rows.length - 1 }
    rows.push(dd); idx.d = rows.length - 1
    bands.push({ face: 'lip', j0: idx.a, j1: idx.b, k })
    bands.push({ face: 'under', j0: idx.b, j1: idx.c, k })
    bands.push({ face: 'slab', j0: idx.c, j1: idx.d, k })
    lastRow = idx.d
    rowIdx.push(idx)
  }
  // deep taper
  const dj0 = lastRow
  for (const y of c.deepY) {
    const r = mk()
    for (let i = 0; i <= A; i++) { r.y[i] = Math.min(y, rows[lastRow].y[i] - 3); r.r[i] = Math.max(2, c.deepR(i, r.y[i])) }
    rows.push(r)
  }
  bands.push({ face: 'deep', j0: dj0, j1: rows.length - 1, k: K - 1 })

  const pos = (j, i, out) => {
    const rw = rows[j]
    const ln = c.lean ? c.lean(rw.y[i]) : null
    out.set(cx + cosT[i] * rw.r[i] + (ln ? ln[0] : 0), rw.y[i], cz + sinT[i] * rw.r[i] + (ln ? ln[1] : 0))
    return out
  }
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), pd = new THREE.Vector3()
  const nn = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3()
  const colv = new THREE.Color()
  for (const band of bands) {
    const nR = band.j1 - band.j0
    const shade = c.shade
    b.grid(A, nR, (i, jj) => {
      const j = band.j0 + jj
      const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1
      pos(j, i, pa)
      pos(j, i0, pb); pos(j, i1, pc)
      t1.subVectors(pc, pb)
      const jm = Math.max(band.j0, j - 1), jp = Math.min(band.j1, j + 1)
      pos(jm, i, pb); pos(jp, i, pc)
      t2.subVectors(pc, pb)
      nn.crossVectors(t2, t1)
      if (nn.lengthSq() < 1e-12) nn.set(0, 1, 0)
      nn.normalize()
      const rx = pa.x - cx, rz = pa.z - cz
      if (band.face === 'top') { if (nn.y < 0) nn.negate() }
      else if (band.face === 'under') { if (nn.y > 0) nn.negate() }
      else if (nn.x * rx + nn.z * rz < 0) nn.negate()
      const t = nR > 0 ? jj / nR : 0
      const sh = shade(band.face, i, pa.y, band.k, t, { col: colv })
      void pd
      return { x: pa.x, y: pa.y, z: pa.z, nx: nn.x, ny: nn.y, nz: nn.z, r: sh.r, g: sh.g, b: sh.b, kind: sh.kind, ao: sh.ao, rough: sh.rough, glow: sh.glow }
    })
  }
  return {
    rows, bands, lipOut,
    rowIndex: (k, which) => (rowIdx[k] && rowIdx[k][which] !== undefined ? rowIdx[k][which] : -1),
  }
}

// A flat-shaded crag hanging from the cliff: a tapering, ridged cone of rock.
function hangingSpur(b, base, tip, baseR, rng, cols) {
  const SEG = 10, RING = 9
  const ax = tip[0] - base[0], ay = tip[1] - base[1], az = tip[2] - base[2]
  const len = Math.hypot(ax, ay, az)
  const ux = ax / len, uy = ay / len, uz = az / len
  // two perpendicular axes
  let sx = -uz, sy = 0, sz = ux
  const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl
  const vx = uy * sz - uz * sy, vy = uz * sx - ux * sz, vz = ux * sy - uy * sx
  const seed = rng.range(0, 100)
  const pts = []
  for (let r = 0; r <= RING; r++) {
    const t = r / RING
    const rad = baseR * Math.pow(1 - t, 0.85) * (1 + 0.25 * Math.sin(t * 9 + seed)) + 0.35
    const cxp = base[0] + ax * t + Math.sin(t * 5 + seed) * baseR * 0.12
    const cyp = base[1] + ay * t
    const czp = base[2] + az * t + Math.cos(t * 4 + seed) * baseR * 0.12
    const row = []
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * TAU
      const rough = 1 + 0.34 * CN.n3(Math.cos(a) * 1.5 + seed, Math.sin(a) * 1.5, t * 3.2) + 0.2 * Math.sin(a * 3 + seed + t * 4)
      const rr = rad * rough
      row.push([cxp + (sx * Math.cos(a) + vx * Math.sin(a)) * rr, cyp + (sy * Math.cos(a) + vy * Math.sin(a)) * rr, czp + (sz * Math.cos(a) + vz * Math.sin(a)) * rr])
    }
    pts.push(row)
  }
  const mid = [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, (base[2] + tip[2]) / 2]
  const tmp = new THREE.Color()
  for (let r = 0; r < RING; r++) {
    const band = Math.floor(r / 2) % 2
    for (let s = 0; s < SEG; s++) {
      const s1 = (s + 1) % SEG
      const base0 = cols[(s + r) % cols.length]
      tmp.copy(base0).multiplyScalar(band ? 0.85 : 1.08)
      tmp.lerp(rockDeep, ss(0.3, 1, r / RING) * 0.5)
      const st = { color: [tmp.r, tmp.g, tmp.b], kind: KIND.ROCK, ao: lerp(0.55, 0.9, 1 - r / RING), jitter: 0.07 }
      const p00 = pts[r][s], p01 = pts[r][s1], p10 = pts[r + 1][s], p11 = pts[r + 1][s1]
      orientedQuad(b, p00, p01, p11, p10, mid, st)
    }
  }
}

// Quad whose winding is chosen so the normal faces away from `centre`.
function orientedQuad(b, p, q, r, s, centre, style) {
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const mx = (p[0] + r[0]) / 2 - centre[0], my = (p[1] + r[1]) / 2 - centre[1], mz = (p[2] + r[2]) / 2 - centre[2]
  if (nx * mx + ny * my + nz * mz >= 0) b.quad(p, q, r, s, style)
  else b.quad(s, r, q, p, style)
}
function orientedTri(b, p, q, r, centre, style) {
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const mx = (p[0] + q[0] + r[0]) / 3 - centre[0], my = (p[1] + q[1] + r[1]) / 3 - centre[1], mz = (p[2] + q[2] + r[2]) / 3 - centre[2]
  if (nx * mx + ny * my + nz * mz >= 0) b.tri(p, q, r, style)
  else b.tri(p, r, q, style)
}

// ---------------------------------------------------------------------------------------------
// Roads (paved ribbons with kerbs) and plazas
// ---------------------------------------------------------------------------------------------
const TRUNC = [
  { x: LANDMARKS.thingstead.x, z: LANDMARKS.thingstead.z, r: 52 },
  { x: LANDMARKS.gladsheim.x, z: LANDMARKS.gladsheim.z, r: 42 },
  { x: LANDMARKS.bilskirnir.x, z: LANDMARKS.bilskirnir.z, r: 56 },
  { x: LANDMARKS.breidablik.x, z: LANDMARKS.breidablik.z, r: 38 },
  { x: LANDMARKS.forge.x, z: LANDMARKS.forge.z, r: 46 },
  { x: LANDMARKS.hlidskjalf.x, z: LANDMARKS.hlidskjalf.z, r: 50 },
]
function otherRoadDist(x, z, skip) {
  let best = Infinity
  ROADS.forEach((road, ri) => {
    if (ri === skip) return
    const p = road.points
    const n = road.loop ? p.length : p.length - 1
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % p.length]
      const abx = b[0] - a[0], abz = b[1] - a[1]
      const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz), 0, 1)
      const d = Math.hypot(x - a[0] - abx * t, z - a[1] - abz * t) - road.width / 2
      if (d < best) best = d
    }
  })
  return best
}

function buildPaving(ctx) {
  const pave = ctx.builder('terrain-paving')
  const kerb = ctx.builder('terrain-kerbs', { collide: false })
  const plaza = lin('#a89d88'), cEdge = lin('#8d8372'), cMid = lin('#b3a791'), cCtr = lin('#bdb199'), cKerb = lin('#cdb89a'), cKerbS = lin('#a59578')
  const tmp = new THREE.Color()
  ROADS.forEach((road, ri) => {
    const p = road.points, n = p.length, loop = !!road.loop
    const hw = road.width / 2
    const samples = []
    const segs = loop ? n : n - 1
    for (let i = 0; i < segs; i++) {
      const a = p[i], b = p[(i + 1) % n]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const steps = Math.max(1, Math.ceil(len / 5))
      for (let s = 0; s < steps; s++) { const t = s / steps; samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) }
    }
    if (!loop) samples.push([p[n - 1][0], p[n - 1][1]])
    const M = samples.length
    const lift = 0.16 + 0.012 * ri
    // per sample frame
    const fr = []
    for (let i = 0; i < M; i++) {
      const a = samples[loop ? (i - 1 + M) % M : Math.max(0, i - 1)], b = samples[loop ? (i + 1) % M : Math.min(M - 1, i + 1)]
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l
      const c = samples[i]
      const p0 = samples[loop ? (i - 1 + M) % M : Math.max(0, i - 1)]
      let sx = c[0] - p0[0], sz = c[1] - p0[1]; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl
      const miter = 1 / Math.max(0.75, tx * sx + tz * sz)
      const nx = -tz, nz = tx
      const x = c[0], z = c[1]
      const gl = groundHeight(x + nx * hw, z + nz * hw), gr = groundHeight(x - nx * hw, z - nz * hw), gc = groundHeight(x, z)
      let ok = isFinite(gl) && isFinite(gr) && isFinite(gc) && insideDistance(x, z) > 6 && !inBridge(x, z, 1.5)
      if (ok) for (const T of TRUNC) if (Math.hypot(x - T.x, z - T.z) < T.r) { ok = false; break }
      const other = ok ? otherRoadDist(x, z, ri) : 0
      fr.push({ x, z, nx, nz, miter, gl, gr, gc, ok, other })
    }
    // runs
    let run = []
    const flush = () => {
      if (run.length >= 2) emitRun(run)
      run = []
    }
    const emitRun = (rn) => {
      const nx = rn.length - 1
      const offs = [-hw, -(hw - 1.1), 0, hw - 1.1, hw]
      pave.grid(nx, 4, (i, j) => {
        const f = rn[i]
        const o = offs[j] * f.miter
        const t = (offs[j] + hw) / (2 * hw)
        const yL = lerp(f.gr, f.gl, t) // left is +n
        const crown = 0.14 * (1 - (offs[j] / hw) ** 2)
        const y = lerp(yL, f.gc, 0.5 * (1 - Math.abs(offs[j] / hw))) + lift + crown
        const edge = (j === 0 || j === 4) && f.other > 0.5
        tmp.copy(edge ? cEdge : j === 1 || j === 3 ? cMid : cCtr)
        if (j === 2) tmp.multiplyScalar(1.03)
        tmp.multiplyScalar(0.94 + 0.12 * N.n2(f.x * 0.13 + j, f.z * 0.13))
        return { x: f.x + f.nx * o, y, z: f.z + f.nz * o, nx: 0, ny: 1, nz: 0, r: tmp.r, g: tmp.g, b: tmp.b, kind: KIND.STONE, ao: 1, rough: 0.8 }
      })
      // kerbs
      for (const side of [1, -1]) {
        let kr = []
        const flushK = () => { if (kr.length >= 2) emitKerb(kr, side); kr = [] }
        for (const f of rn) { if (f.other > 1.5) kr.push(f); else flushK() }
        flushK()
      }
    }
    const emitKerb = (rn, side) => {
      const nx = rn.length - 1
      const prof = [[1.15, -0.08, 0.9, 0.2], [1.0, 0.3, 0.55, 0.7], [0.15, 0.3, -0.35, 0.9], [0.0, 0.0, -0.9, 0.2]] // [lateral beyond hw, up, nlat, nup]
      kerb.grid(nx, 3, (i, j) => {
        const f = rn[i]
        const pr = prof[j]
        const o = (hw + pr[0]) * f.miter * side
        const yG = lerp(f.gr, f.gl, side > 0 ? 1 : 0)
        const l = Math.hypot(pr[2], pr[3])
        const nl = pr[2] / l * side, nu = pr[3] / l
        const st = j === 0 || j === 3 ? cKerbS : cKerb
        return { x: f.x + f.nx * o, y: yG + lift + pr[1] + (j === 0 ? -0.1 : 0), z: f.z + f.nz * o, nx: f.nx * nl, ny: nu, nz: f.nz * nl, r: st.r, g: st.g, b: st.b, kind: KIND.STONE, ao: 0.95, rough: 0.8 }
      })
    }
    for (let i = 0; i < M + (loop ? 1 : 0); i++) {
      const f = fr[i % M]
      if (f.ok) run.push(f); else flush()
    }
    flush()
  })
  ctx.addBuilder(pave, { chunk: 220, castShadow: false })
  ctx.addBuilder(kerb, { chunk: 220, castShadow: false })

  // plazas: flagstone aprons around each landmark, as cells of a signed-distance field
  const plz = ctx.builder('terrain-plazas')
  const L = LANDMARKS
  const discs = [
    [L.hlidskjalf.x, L.hlidskjalf.z, 72, 90], [L.gladsheim.x, L.gladsheim.z, 73, 90], [L.bilskirnir.x, L.bilskirnir.z, 122, 142],
    [L.breidablik.x, L.breidablik.z, 72, 88], [L.forge.x, L.forge.z, 92, 108], [L.valgrind.x, L.valgrind.z, 30, 48],
  ]
  const cells = (sdf, x0, z0, x1, z1, lo, hi, cs = 3.5) => {
    const nxs = Math.ceil((x1 - x0) / cs), nzs = Math.ceil((z1 - z0) / cs)
    const H = new Float32Array((nxs + 1) * (nzs + 1))
    for (let j = 0; j <= nzs; j++) for (let i = 0; i <= nxs; i++) H[j * (nxs + 1) + i] = groundHeight(x0 + i * cs, z0 + j * cs)
    for (let j = 0; j < nzs; j++) {
      for (let i = 0; i < nxs; i++) {
        const cx = x0 + (i + 0.5) * cs, cz = z0 + (j + 0.5) * cs
        const d = sdf(cx, cz)
        if (d < lo || d > hi) continue
        const h00 = H[j * (nxs + 1) + i], h10 = H[j * (nxs + 1) + i + 1], h01 = H[(j + 1) * (nxs + 1) + i], h11 = H[(j + 1) * (nxs + 1) + i + 1]
        if (!isFinite(h00 + h10 + h01 + h11) || inBridge(cx, cz, 0)) continue
        if (riverDistance(cx, cz) < 3) continue
        const e = Math.min(d - lo, hi - d)
        const u = e < 1.4
        tmp.copy(u ? lin('#8f8573') : plaza).multiplyScalar(0.96 + 0.08 * hash(Math.floor(cx / 7), Math.floor(cz / 7)))
        const xa = x0 + i * cs, za = z0 + j * cs
        const y0 = 0.1
        plz.quad([xa, h00 + y0, za], [xa, h01 + y0, za + cs], [xa + cs, h11 + y0, za + cs], [xa + cs, h10 + y0, za], { color: [tmp.r, tmp.g, tmp.b], kind: KIND.STONE, ao: 1, rough: 0.78, collide: true })
      }
    }
  }
  for (const [x, z, r0, r1] of discs) cells((px, pz) => Math.hypot(px - x, pz - z), x - r1, z - r1, x + r1, z + r1, r0, r1)
  // Valhalla: a stadium-shaped forecourt around the long hall
  const v = L.valhalla
  const ax = v.x - 120, bx = v.x + 120
  cells((px, pz) => Math.hypot(px - clamp(px, ax, bx), pz - v.z), ax - 70, v.z - 70, bx + 70, v.z + 70, 50, 66)
  ctx.addBuilder(plz, { chunk: 240, castShadow: false })
}
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }

// ---------------------------------------------------------------------------------------------
// Boulders and rocky outcrops
// ---------------------------------------------------------------------------------------------
function scatterRocks(ctx, coast, A) {
  const rng = ctx.rng('boulders')
  const b = ctx.builder('terrain-boulders')
  const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position
  const nv = ico.count
  const BN = new Noise('boulders')
  const base = [lin('#8a7b6a'), lin('#776a5c'), lin('#9b8a74'), lin('#6c6258')]
  const mossc = lin('#566a2c')
  const tmp = new THREE.Color()
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const place = (x, z, s, kindSeed) => {
    const gy = groundHeight(x, z)
    if (!isFinite(gy)) return false
    const y = terrainY(x, z)
    const sx = s * rng.range(0.8, 1.5), sy = s * rng.range(0.55, 1.0), sz = s * rng.range(0.8, 1.5)
    const yaw = rng.range(0, TAU), cy = Math.cos(yaw), sy2 = Math.sin(yaw)
    const bc = base[rng.int(0, base.length - 1)]
    const seed = rng.range(0, 100) + kindSeed
    const centre = [x, y + sy * 0.2, z]
    const flat = (ux, uy, uz, out) => {
      const nse = 1 + 0.3 * BN.n3(ux * 1.7 + seed, uy * 1.7, uz * 1.7) + 0.12 * BN.n3(ux * 4.1, uy * 4.1 + seed, uz * 4.1)
      let px = ux * nse, py = uy * nse, pz = uz * nse
      if (py < -0.35) py = -0.35 - (py + 0.35) * 0.1
      const lx = px * sx, lz = pz * sz
      out.set(x + lx * cy + lz * sy2, y + py * sy + sy * 0.2, z - lx * sy2 + lz * cy)
    }
    for (let q = 0; q < nv; q += 3) {
      for (let c = 0; c < 3; c++) flat(ico.getX(q + c), ico.getY(q + c), ico.getZ(q + c), v[c])
      const ny = (() => { const ux = v[1].x - v[0].x, uy = v[1].y - v[0].y, uz = v[1].z - v[0].z, wx = v[2].x - v[0].x, wy = v[2].y - v[0].y, wz = v[2].z - v[0].z; const nx = uy * wz - uz * wy, nyy = uz * wx - ux * wz, nz = ux * wy - uy * wx; return nyy / (Math.hypot(nx, nyy, nz) || 1) })()
      tmp.copy(bc).multiplyScalar(0.9 + 0.2 * BN.n2(v[0].x * 0.5, v[0].z * 0.5))
      if (Math.abs(ny) > 0.5) tmp.lerp(mossc, ss(0.5, 0.85, Math.abs(ny)) * 0.7)
      orientedTri(b, [v[0].x, v[0].y, v[0].z], [v[1].x, v[1].y, v[1].z], [v[2].x, v[2].y, v[2].z], centre, { color: [tmp.r, tmp.g, tmp.b], kind: KIND.ROCK, ao: 0.9, collide: s > 1.6, jitter: 0.05 })
    }
    return true
  }
  const ok = (x, z, margin) => isFinite(groundHeight(x, z)) && roadDistance(x, z) > 7 && !inBridge(x, z, 12) && Math.hypot(x - poolInfo().x, z - poolInfo().z) > 26 && (margin == null || isClear(x, z, margin))
  let placed = 0
  const cluster = (cx, cz, n, spread, sMin, sMax) => {
    for (let q = 0; q < n; q++) {
      const a = rng.range(0, TAU), d = Math.abs(rng.gauss()) * spread
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d
      if (!ok(x, z, null)) continue
      place(x, z, rng.range(sMin, sMax) * (q === 0 ? 1.6 : 1), placed * 3.7)
      placed++
    }
  }
  // outside the wall: a ragged rocky lip
  for (let n = 0; n < 70; n++) {
    const th = rng.range(0, TAU), i = Math.round((th / TAU) * A) % (A + 1)
    const d = rng.range(5, 22)
    const x = Math.cos(th) * (coast[i] - d), z = Math.sin(th) * (coast[i] - d)
    if (riverDistance(x, z) < 20) continue
    cluster(x, z, rng.int(2, 5), 5, 1.2, 3.6)
  }
  // river banks
  const R = riverModel()
  for (let n = 0; n < 46; n++) {
    const i = rng.int(0, R.n - 1)
    const side = rng.sign()
    const off = side * rng.range(RIVER.width / 2 + 5, RIVER.width / 2 + 11)
    const x = R.X[i] + -R.TZ[i] * off, z = R.Z[i] + R.TX[i] * off
    if (inBridge(x, z, 14)) continue
    cluster(x, z, rng.int(1, 3), 3, 0.8, 2.6)
  }
  // rocky knolls in the meadows (kept off the city's land)
  let tries = 0
  while (tries++ < 500 && placed < 330) {
    const th = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 690
    const x = Math.cos(th) * r, z = Math.sin(th) * r
    if (N.n2(x * 0.008 + 2, z * 0.008) < 0.35) continue
    if (!isClear(x, z, 14) || !ok(x, z, null)) continue
    cluster(x, z, rng.int(2, 6), 6, 1.0, 4.2)
  }
  ctx.addBuilder(b, { chunk: 220, castShadow: true })
}

// ---------------------------------------------------------------------------------------------
// Detached sea-stacks rising from the clouds
// ---------------------------------------------------------------------------------------------
const PILLARS = [
  { x: -880, z: 520, r: 34, top: 250, name: 'Hrafnsdrangr' },
  { x: 800, z: 650, r: 42, top: 330, name: 'Bergrisi' },
  { x: -300, z: 990, r: 28, top: 190, name: 'Naglfar Stack' },
  { x: 1010, z: -190, r: 38, top: 280, name: 'Hamarr' },
  { x: -1010, z: -560, r: 46, top: 360, name: 'Jotun Spire' },
  { x: 770, z: -390, r: 30, top: 215, name: 'Stakkr' },
  { x: -390, z: -1000, r: 36, top: 310, name: 'Skuggi' },
  { x: -120, z: -910, r: 26, top: 240, name: 'Nidhoggr\'s Tooth' },
  { x: 930, z: 130, r: 33, top: 170, name: 'Grey Mother' },
  // the arch: two legs bridged by a stone lintel
  { x: -980, z: 240, r: 30, top: 300, name: 'Arch West', arch: 1 },
  { x: -1070, z: 306, r: 26, top: 290, name: 'Arch East', arch: 2 },
]
function buildPillars(ctx) {
  const b = ctx.builder('terrain-pillars')
  const prng = ctx.rng('pillars')
  const chunkRng = ctx.rng('pillar-chunks') // separate stream: never disturb the pillar layout
  const palette = ['#a08a70', '#8a7662', '#b79f80', '#76675a', '#a88b69'].map(lin)
  const A = 30
  const cosT = new Float32Array(A + 1), sinT = new Float32Array(A + 1)
  for (let i = 0; i <= A; i++) { cosT[i] = Math.cos((i / A) * TAU); sinT[i] = Math.sin((i / A) * TAU) }
  PILLARS.forEach((pl, pi) => {
    const PN = new Noise('pillar' + pi)
    const ring0Y = new Float32Array(A + 1), ring0R = new Float32Array(A + 1)

    const recAt0 = (i, yv) => {
      const flare = 1 + 1.0 * ss(80, -80, yv) + 0.12 * ss(pl.top, 150, yv)
      const waist = 1 + 0.22 * Math.sin(yv * 0.021 + pi * 2.1) + 0.12 * Math.sin(yv * 0.047 + pi)
      const n = PN.n3(cosT[i] * 2.2, sinT[i] * 2.2, yv * 0.012)
      const rid = (1 - Math.sqrt(PN.n3(cosT[i] * 5, sinT[i] * 5, yv * 0.02) ** 2 + 0.03)) * 0.2
      return pl.r * (0.82 + 0.24 * n + rid) * flare * waist
    }
    for (let i = 0; i <= A; i++) { ring0Y[i] = pl.top + PN.n3(cosT[i] * 1.5, sinT[i] * 1.5, 1) * 3; ring0R[i] = recAt0(i, pl.top) * 0.97 }
    const Y = [null]
    let y = pl.top - 14
    while (y > -40) { Y.push(y); y -= prng.range(13, 34) }
    const HL = [], OUT = []
    for (let k = 0; k < Y.length; k++) { HL.push(prng.range(1.8, 4.2)); OUT.push(prng.chance(0.3) ? prng.range(0.6, 1.8) : prng.range(2, 6)) }
    const cols = Y.map(() => palette[prng.int(0, palette.length - 1)])
    const recAt = (i, yv) => {
      const flare = 1 + 1.0 * ss(80, -80, yv) + 0.12 * ss(top0(), 150, yv)
      const waist = 1 + 0.22 * Math.sin(yv * 0.021 + pi * 2.1) + 0.12 * Math.sin(yv * 0.047 + pi)
      const n = PN.n3(cosT[i] * 2.2, sinT[i] * 2.2, yv * 0.012)
      const rid = (1 - Math.sqrt(PN.n3(cosT[i] * 5, sinT[i] * 5, yv * 0.02) ** 2 + 0.03)) * 0.2
      return pl.r * (0.82 + 0.24 * n + rid) * flare * waist
    }
    const top0 = () => pl.top
    const leanA = prng.range(0, TAU), leanK = prng.range(0.02, 0.08)
    const body = strataSolid(b, {
      A, cx: pl.x, cz: pl.z, cosT, sinT, ring0Y, ring0R, Y, HL,
      wob: (i, k) => 1.2 * PN.n3(cosT[i] * 2 + k, sinT[i] * 2, k),
      rec: (i, yv) => recAt(i, yv),
      out: (i, k) => OUT[k] * (0.3 + 0.7 * ss(-0.5, 0.4, PN.n3(cosT[i] * 4 + k, sinT[i] * 4, k * 2))) + 0.3,
      cut: (i, k) => 0.5 + OUT[k] * 0.15,
      cave: () => 0,
      lean: (yv) => [Math.cos(leanA) * leanK * (pl.top - Math.max(yv, -40)), Math.sin(leanA) * leanK * (pl.top - Math.max(yv, -40))],
      mid: false, crag: 3,
      deepY: [-110, -180],
      deepR: (i, yv) => recAt(i, yv) * 1.4,
      shade: (face, i, yv, k, t, cx) => {
        const c = cx.col
        const sc = cols[Math.min(k, cols.length - 1)]
        const stre = N.n2(i * 0.7 + k * 2.3 + pi * 9, yv * 0.015)
        c.copy(sc).multiplyScalar(0.88 + 0.2 * stre)
        let ao = 1, kind = KIND.ROCK, rough = 0.92
        if (face === 'top') { c.lerp(mossC, 0.6); kind = KIND.TURF; ao = lerp(0.65, 1, t) }
        else if (face === 'lip') c.multiplyScalar(1.1)
        else if (face === 'under') { c.multiplyScalar(0.5); ao = 0.35 }
        else if (face === 'slab') { c.multiplyScalar(lerp(0.78, 0.98, t)); ao = lerp(0.45, 0.9, t) }
        else { c.multiplyScalar(0.8); ao = 0.5 }
        c.lerp(rockDeep, ss(120, 420, pl.top - yv) * 0.7)
        return { r: c.r, g: c.g, b: c.b, kind, ao, rough }
      },
    })
    scatterChunks(ctx, b, body, { rng: chunkRng, count: 34, cols, A, cx: pl.x, cz: pl.z, rScale: 0.55 })
    // grassy crown
    b.grid(A, 2, (i, j) => {
      const r = j === 0 ? 0 : j === 1 ? ring0R[i] * 0.55 : ring0R[i]
      const yt = ring0Y[i] + (j === 0 ? 2.2 : j === 1 ? 1.4 : 0)
      const x = pl.x + cosT[i] * r, z = pl.z + sinT[i] * r
      const c = lin('#5b6b2f').lerp(lin('#6f7a35'), 0.5 + 0.5 * N.n2(i * 0.7 + pi, j))
      return { x, y: yt, z, nx: 0, ny: 1, nz: 0, r: c.r, g: c.g, b: c.b, kind: KIND.TURF, ao: 1, rough: 0.95 }
    })
    // anchors and a rock to rest on
    for (let y0 = 0; y0 < pl.top; y0 += 70) {
      const ym = Math.min(pl.top, y0 + 70) - 35
      ctx.anchors.cylinder(pl.x + Math.cos(leanA) * leanK * (pl.top - ym), y0, pl.z + Math.sin(leanA) * leanK * (pl.top - ym), pl.r * 0.72, Math.min(70, pl.top - y0))
    }
    ctx.anchors.point(pl.x, pl.top + 3, pl.z, 3)
    ctx.pois.push({ type: 'apple-spot', x: pl.x + pl.r * 0.2, y: pl.top + 2.2, z: pl.z, note: pl.name })
    ctx.pois.push({ type: 'perch', x: pl.x, y: pl.top + 1, z: pl.z, note: pl.name })
  })
  // the arch lintel
  {
    const a = PILLARS[PILLARS.length - 2], c = PILLARS[PILLARS.length - 1]
    const p0 = [a.x, a.top - 20, a.z], p1 = [c.x, c.top - 20, c.z]
    const mid = [(p0[0] + p1[0]) / 2, Math.max(a.top, c.top) + 20, (p0[2] + p1[2]) / 2]
    const pts = []
    for (let t = 0; t <= 14; t++) {
      const u = t / 14
      const w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u
      pts.push([p0[0] * w0 + mid[0] * w1 + p1[0] * w2, p0[1] * w0 + mid[1] * w1 + p1[1] * w2 + 0, p0[2] * w0 + mid[2] * w1 + p1[2] * w2])
    }
    b.tube(pts, (t) => 24 + 2.5 * Math.sin(t * 9) - 9 * Math.sin(t * Math.PI), 9, { color: lin('#8c7a66'), kind: KIND.ROCK, ao: 0.85, jitter: 0.08 })
    ctx.anchors.path(pts.map((q) => [q[0], q[1] - 10, q[2]]), 3)
  }
  ctx.addBuilder(b, { chunk: 260, castShadow: true })
}
