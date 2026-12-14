// NATURE: the living plateau. Norse spruce and pine stands, white birches in golden autumn, oaks and ash,
// rowan and orchard apples, the red-gold grove of Glasir, wind-bent pines on the cliff lips, plus
// instanced grass, wildflowers, ferns, bushes, mossy boulders and fallen leaves.
// Trees are baked into a handful of template geometries and instanced (with per-instance tint) in
// spatial cells; ground cover is instanced in cells that hide themselves when the camera is far away.
import * as THREE from 'three'
import { KIND, worldMaterial } from '../render/materials.js'
import { Noise } from '../core/noise.js'
import { clamp, smoothstep, lerp } from '../core/math.js'
import {
  LANDMARKS, ROADS, KEEP_CLEAR, groundHeight, roadDistance, riverDistance, islandRadius, insideDistance,
} from './layout.js'

const TAU = Math.PI * 2
const NZ = new Noise('nature')
const C = (h) => new THREE.Color(h)

// ----------------------------------------------------------------------------------------------
// Template geometry helpers (all write through GeoBuilder.grid so every vertex carries its own colour)
// ----------------------------------------------------------------------------------------------

// Lumpy ellipsoid: leaf clumps, bushes, boulders. Normals blend toward the canopy centre (soft painterly shading).
// Canopy lobes also take p.tufts (small satellite lobes that break the silhouette), p.alt ({lo,hi}: a second
// colour family blended in by noise), p.dark (interior darkening) and p.cr (crown radius for that).
const hash1 = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
function blob(b, cx, cy, cz, rx, ry, rz, p) {
  const segs = p.segs ?? 7, rings = p.rings ?? 3, seed = p.seed ?? 0, bump = p.bump ?? 0.16
  const kind = p.kind ?? KIND.LEAF, cc = p.cc, w = p.soft ?? (p.alt ? 0.82 : 0.55)
  const tint = p.tint ?? 1, alt = p.alt, dark = p.dark ?? 0, cr = p.cr ?? Math.max(rx, rz) * 2.4
  b.grid(segs, rings, (i, j) => {
    const th = (i / segs) * TAU, ph = (j / rings) * Math.PI
    const sr = Math.sin(ph), uy = Math.cos(ph), ux = Math.cos(th) * sr, uz = Math.sin(th) * sr
    const k = 1 + bump * sr * (Math.sin(th * 2 + seed * 3.1 + ph * 1.3) * 0.6 + Math.cos(ph * 3 + seed * 1.7 + th) * 0.4)
    const x = cx + ux * rx * k, y = cy + uy * ry * k, z = cz + uz * rz * k
    let nx = ux / rx, ny = uy / ry, nz = uz / rz
    let l = Math.hypot(nx, ny, nz) || 1
    nx /= l; ny /= l; nz /= l
    let sh = 1
    if (cc) {
      const ax = x - cc[0], ay = y - cc[1], az = z - cc[2]
      l = Math.hypot(ax, ay, az) || 1
      nx = nx * (1 - w) + (ax / l) * w; ny = ny * (1 - w) + (ay / l) * w; nz = nz * (1 - w) + (az / l) * w
      const l2 = Math.hypot(nx, ny, nz) || 1
      nx /= l2; ny /= l2; nz /= l2
      if (dark) sh = 1 - dark * (1 - smoothstep(0.15, 0.95, l / cr))
    }
    const t = clamp(0.5 + 0.55 * ny + 0.18 * Math.sin(th * 3 + seed + j * 1.7), 0, 1)
    let lo = p.lo, hi = p.hi
    if (alt) {
      const m = smoothstep(0.3, 0.6, 0.5 + 0.7 * NZ.n3(x * 0.32 + seed, y * 0.32, z * 0.32))
      lo = { r: lerp(lo.r, alt.lo.r, m), g: lerp(lo.g, alt.lo.g, m), b: lerp(lo.b, alt.lo.b, m) }
      hi = { r: lerp(hi.r, alt.hi.r, m), g: lerp(hi.g, alt.hi.g, m), b: lerp(hi.b, alt.hi.b, m) }
    }
    let r = lerp(lo.r, hi.r, t), g = lerp(lo.g, hi.g, t), bl = lerp(lo.b, hi.b, t)
    if (p.moss) {
      const m = smoothstep(0.3, 0.75, ny) * 0.85
      r = lerp(r, p.moss.r, m); g = lerp(g, p.moss.g, m); bl = lerp(bl, p.moss.b, m)
    }
    if (alt) sh *= 0.62 + 0.42 * smoothstep(-0.7, 0.5, ny) // shaded underside, sunlit top
    const ao = lerp(p.ao0 ?? 0.5, 1, smoothstep(-0.75, 0.55, ny))
    const gl = (p.glow ?? 0) * (alt ? 0.55 + 0.9 * t : 1)
    return { x, y, z, nx, ny, nz, r: r * tint * sh, g: g * tint * sh, b: bl * tint * sh, kind, glow: gl, ao: ao * (0.65 + 0.35 * sh), rough: p.rough ?? 0.8 }
  })
  // satellite tufts on the silhouette: overlapping lobes of different sizes
  for (let q = 0; q < (p.tufts ?? 0); q++) {
    const a = hash1(seed * 7.3 + q * 3.1) * TAU, e = 0.15 + 0.85 * hash1(seed * 3.7 + q * 5.9)
    const sy = Math.sqrt(1 - e * e) * (hash1(seed + q * 1.3) < 0.3 ? -0.5 : 1)
    const tr = Math.max(rx, rz) * (0.28 + 0.22 * hash1(seed * 1.9 + q * 2.3))
    blob(b, cx + Math.cos(a) * e * rx * 0.92, cy + sy * ry * 0.85, cz + Math.sin(a) * e * rz * 0.92, tr, tr * 0.85, tr,
      { ...p, tufts: 0, segs: 6, rings: 3, seed: seed + q * 1.7 + 11, bump: 0.2 })
  }
}

// Drooping, jagged spruce bough skirt around the Y axis (apex at y+h, tips at y).
function skirt(b, y, rad, h, p) {
  const n = 10, rot = p.rot ?? 0
  const nl = Math.hypot(h, rad * 0.9)
  b.grid(n, 2, (i, j) => {
    const th = (i / n) * TAU + rot
    const alt = i % 2 === 0 ? 1 : 0.72
    const c = Math.cos(th), s = Math.sin(th)
    let r, yy, t
    if (j === 0) { r = 0.03 * rad; yy = y + h; t = 0 }
    else if (j === 1) { r = rad * 0.58 * (0.92 + 0.08 * alt); yy = y + h * 0.42; t = 0.4 }
    else { r = rad * alt; yy = alt === 1 ? y - 0.06 * h : y + 0.1 * h; t = alt === 1 ? 1 : 0.65 }
    const u = p.ao * (j === 0 ? 0.5 : j === 1 ? 0.78 : 1)
    return {
      x: c * r + (p.ox ?? 0), y: yy, z: s * r + (p.oz ?? 0), nx: (c * h) / nl, ny: (rad * 0.9) / nl, nz: (s * h) / nl,
      r: lerp(p.lo.r, p.hi.r, t), g: lerp(p.lo.g, p.hi.g, t), b: lerp(p.lo.b, p.hi.b, t),
      kind: KIND.LEAF, glow: 0, ao: u, rough: 0.85,
    }
  })
}

const bark = (color, extra = {}) => ({ color, kind: KIND.WOOD, aoLow: 0.5, jitter: 0.08, rough: 0.92, ...extra })

// ----------------------------------------------------------------------------------------------
// Tree templates. Each returns { geo, h (reference height), tr (trunk radius), cr (crown radius), topX }
// ----------------------------------------------------------------------------------------------
function geoOf(b) { const g = b.toGeometry(); g.name = b.name; return g }
function finish(b, o) { return { geo: geoOf(b), ...o } }

function makeSpruce(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const H = 28, L = o.layers
  b.tube([[0, -0.8, 0], [0, 0, 0], [0, H * 0.5, 0], [0, H * 0.97, 0]], [0.85, 0.62, 0.4, 0.06], 5, bark('#3e3027'))
  const rr = ctx.rng(name)
  for (let i = 0; i < L; i++) {
    const t = i / (L - 1)
    const y = H * (0.15 + 0.74 * t)
    const rad = H * o.width * Math.pow(1 - t, 0.85) + 0.7
    const h = H * 0.2 * (1 - 0.4 * t) + 1.2
    skirt(b, y, rad, h, { lo: o.lo, hi: o.hi, rot: rr.range(0, 1), ao: 0.72 + 0.28 * t, ox: (rr.next() - 0.5) * 0.3, oz: (rr.next() - 0.5) * 0.3 })
  }
  skirt(b, H * 0.9, 0.9, H * 0.1, { lo: o.lo, hi: o.hi, ao: 1 })
  return finish(b, { h: H, tr: 0.75, cr: H * o.width })
}

function makePine(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const H = 24, s = o.seed
  const pts = [[0, -0.8, 0], [0.5 * s, 5, 0.2], [-0.6 * s, 11, 0.5], [0.2 * s, 17, -0.3], [0.3, H * 0.93, 0]]
  b.tube(pts.slice(0, 3), [0.8, 0.6, 0.45], 7, bark('#4a382c'))
  b.tube(pts.slice(2), [0.45, 0.34, 0.14], 7, bark('#8a6446', { aoLow: 0.8 }))
  const lo = o.lo, hi = o.hi, cc = [0, H * 0.82, 0]
  const cr = ctx.rng(name)
  const crown = []
  for (let i = 0; i < 9; i++) {
    const a = cr.range(0, TAU), d = i === 0 ? 0 : cr.range(1.8, 4.6), y = H * (0.66 + 0.34 * (i === 0 ? 1 : cr.next()))
    crown.push([Math.cos(a) * d + 0.3, y, Math.sin(a) * d, cr.range(2.4, 3.5), cr.range(1.1, 1.6)])
  }
  crown.forEach(([x, y, z, rx, ry], i) => {
    if (i > 0 && i < 6) b.rod([pts[3][0] * 0.7, H * 0.66, pts[3][2] * 0.7], [x, y - 0.6, z], 0.24, 0.1, 5, bark('#6a4430'))
    blob(b, x, y, z, rx, ry, rx * 0.95, { lo, hi, cc, seed: i + s, bump: 0.25, segs: 7, rings: 3, ao0: 0.45, soft: 0.4 })
  })
  return finish(b, { h: H, tr: 0.7, cr: 5 })
}

// Wind-bent coastal pine: the trunk arcs toward +x (local), placed so +x faces the void.
function makeWindPine(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const H = 15
  const pts = [[0, -0.9, 0], [0.9, 3, 0.1], [3.0, 6.8, 0.4], [5.6, 9.8, 0.1], [8.0, 11.6, 0.4]]
  b.tube(pts, [1.0, 0.78, 0.55, 0.38, 0.18], 7, bark('#5a3a2a'))
  const cc = [6.2, 10.6, 0.2]
  ;[[8.2, 12.1, 0.4, 3.6, 2.1], [5.4, 10.6, 1.8, 3.0, 1.8], [4.2, 8.9, -1.6, 2.6, 1.5], [10.2, 11.1, -0.9, 2.5, 1.5], [2.4, 6.6, 1.6, 2.0, 1.2]].forEach(([x, y, z, rx, ry], i) => {
    blob(b, x, y, z, rx, ry, rx * 0.9, { lo: o.lo, hi: o.hi, cc, seed: i * 1.7 + 3, bump: 0.25, segs: 8, rings: 3, ao0: 0.45, soft: 0.35 })
  })
  return finish(b, { h: H, tr: 0.9, cr: 4, topX: 8.0, topY: 12.6 })
}

function makeOak(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const r = ctx.rng(name), H = 16
  b.tube([[0, -0.8, 0], [0.3, 2, 0], [-0.2, 4.6, 0.2]], [1.5, 1.05, 0.75], 8, bark('#4a3426', { aoLow: 0.4 }))
  const cc = [0, 10.4, 0]
  const n = 5
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + r.range(0, 0.6), len = r.range(4, 5.8)
    const from = [0, 3.9 + r.range(0, 0.6), 0], to = [Math.cos(a) * len, 8 + r.range(0, 1.6), Math.sin(a) * len]
    b.rod(from, to, 0.6, 0.26, 6, bark('#473224'))
    const rx = r.range(4.4, 5.4)
    blob(b, to[0], to[1] + 2.2, to[2], rx, rx * 0.74, rx, { lo: o.lo, hi: o.hi, alt: o.alt, cc, seed: k * 2.3 + o.seed, bump: 0.2, ao0: 0.4, glow: o.glow, segs: 9, rings: 4, tufts: 2, dark: 0.32, cr: 9 })
  }
  blob(b, 0, 11.6, 0, 6.2, 4.3, 6.2, { lo: o.lo, hi: o.hi, alt: o.alt, cc, seed: o.seed, bump: 0.18, ao0: 0.55, glow: o.glow, segs: 10, rings: 4, tufts: 3, dark: 0.3, cr: 9 })
  blob(b, 0.5, 7.2, -0.3, 4.2, 2.6, 4.4, { lo: o.lo, hi: o.hi, alt: o.alt, cc, seed: o.seed + 9, bump: 0.18, ao0: 0.3, glow: o.glow, tufts: 1, dark: 0.4, cr: 9 })
  return finish(b, { h: H + 1, tr: 1.2, cr: 8 })
}

function makeAsh(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const H = 22
  b.tube([[0, -0.8, 0], [0, 6, 0], [0.3, 12, 0]], [0.85, 0.58, 0.38], 7, bark('#5a4a3c'))
  const cc = [0.3, 14.5, 0]
  ;[[0.2, 15.2, 0, 4.4, 5.0], [2.7, 11.8, 1.1, 3.4, 3.4], [-2.6, 12.5, -1.0, 3.3, 3.6], [0.4, 19.6, 0.2, 3.1, 3.4], [1.6, 16.4, -2.4, 3.0, 3.2], [-1.8, 16.8, 2.2, 3.0, 3.1]].forEach(([x, y, z, rx, ry], i) => {
    if (i > 0 && i < 3) b.rod([0.2, 8.5, 0], [x * 0.7, y - 1.5, z * 0.7], 0.3, 0.16, 5, bark('#5a4a3c'))
    blob(b, x, y, z, rx, ry, rx, { lo: o.lo, hi: o.hi, alt: o.alt, cc, seed: i * 1.9 + o.seed, bump: 0.2, ao0: 0.4 + 0.04 * i, segs: 9, rings: 4, tufts: 2, dark: 0.3, cr: 9 })
  })
  return finish(b, { h: H, tr: 0.8, cr: 5.5 })
}

function makeBirch(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const H = 13, s = o.seed
  const pts = [[0, -0.6, 0], [0.2 * s, 2.4, 0.1], [-0.3 * s, 5, 0.2], [0.3 * s, 7.6, -0.2], [0, 10.2, 0.1], [0.2, 12.2, 0]]
  const tones = ['#dcd6c6', '#b9b3a4', '#e3ddcd', '#aaa496', '#d8d2c2']
  for (let i = 0; i < 5; i++) {
    const ra = [0.34, 0.31, 0.28, 0.24, 0.2, 0.1]
    b.tube([pts[i], pts[i + 1]], [ra[i], ra[i + 1]], 6, bark(tones[i], { aoLow: i === 0 ? 0.55 : 1, jitter: 0.04 }))
  }
  const cc = [0, 9, 0]
  ;[[0.3, 11.4, 0, 1.9, 2.3], [1.9, 9.4, 0.9, 1.7, 2.1], [-1.9, 9.8, -0.8, 1.7, 2.1], [0.4, 7.6, -1.7, 1.5, 1.9], [-0.6, 7.2, 1.7, 1.5, 1.9], [1.5, 11.2, -1.4, 1.5, 1.8], [-1.4, 11.6, 1.3, 1.5, 1.8], [2.5, 7.6, 1.2, 1.3, 1.6], [-2.5, 8.2, 0.2, 1.3, 1.6]].forEach(([x, y, z, rx, ry], i) => {
    if (i > 0 && i < 6) b.rod([pts[3][0], 6.5 + i * 0.3, pts[3][2]], [x * 0.6, y - 1.2, z * 0.6], 0.12, 0.07, 4, bark('#8a7a66', { aoLow: 1 }))
    blob(b, x, y, z, rx, ry, rx, { lo: o.lo, hi: o.hi, alt: o.alt, cc, seed: i * 2.1 + s, bump: 0.24, ao0: 0.45, glow: o.glow * 0.75, segs: 9, rings: 4, tufts: 2, dark: 0.4, cr: 5 })
  })
  return finish(b, { h: H, tr: 0.34, cr: 3.5 })
}

function makeRowan(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  b.tube([[0, -0.5, 0], [0.2, 1.4, 0.1], [-0.1, 3, 0]], [0.38, 0.26, 0.16], 6, bark('#5a4a40'))
  const cc = [0, 5.3, 0]
  const lo = C('#7e2c1a'), hi = C('#d4742c')
  ;[[0, 6.2, 0, 2.9, 2.2], [1.8, 4.6, 0.7, 2.1, 1.7], [-1.7, 4.8, -0.8, 2.1, 1.7], [0.2, 4.4, -1.8, 1.8, 1.5]].forEach(([x, y, z, rx, ry], i) => {
    blob(b, x, y, z, rx, ry, rx, { lo, hi, alt: { lo: C('#a8381a'), hi: C('#f08a30') }, cc, seed: i * 1.3, bump: 0.22, ao0: 0.45, glow: 0.12, segs: 8, tufts: 2, dark: 0.3, cr: 4.5 })
  })
  const red = C('#a8201a'), red2 = C('#e04a28')
  ;[[1.2, 6.2, 2.0], [-1.6, 5.9, 1.6], [2.4, 4.4, 1.6], [-2.2, 4.6, -1.2], [0.4, 7.4, 1.4], [1.6, 4.0, -2.0]].forEach(([x, y, z], i) => {
    blob(b, x, y, z, 0.55, 0.42, 0.55, { lo: red, hi: red2, segs: 5, rings: 2, seed: i, bump: 0.1, glow: 0.35, ao0: 0.9 })
  })
  return finish(b, { h: 8.5, tr: 0.3, cr: 3 })
}

function makeApple(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  b.tube([[0, -0.4, 0], [0.2, 1.0, 0.1], [0, 2.2, 0]], [0.5, 0.36, 0.26], 6, bark('#4a3a30'))
  const cc = [0, 3.8, 0]
  const lo = C('#3c5a22'), hi = C('#7d9a38')
  ;[[0, 4.6, 0, 3.4, 2.2], [2.2, 3.5, 0.8, 2.4, 1.7], [-2.1, 3.6, -0.7, 2.4, 1.7], [0.3, 3.4, -2.2, 2.1, 1.5]].forEach(([x, y, z, rx, ry], i) => {
    blob(b, x, y, z, rx, ry, rx, { lo, hi, alt: { lo: C('#4e5c1e'), hi: C('#a2b046') }, cc, seed: i * 1.7 + 4, bump: 0.2, ao0: 0.4, segs: 8, tufts: 2, dark: 0.3, cr: 5 })
  })
  const f1 = C('#b02a1c'), f2 = C('#e2a636')
  ;[[1.8, 3.0, 1.9], [-2.0, 3.2, 1.2], [2.8, 3.5, -0.8], [-1.0, 3.0, -2.2], [0.4, 3.0, 2.4], [-2.9, 3.6, -0.5]].forEach(([x, y, z], i) => {
    blob(b, x, y, z, 0.38, 0.36, 0.38, { lo: i % 2 ? f1 : f2, hi: i % 2 ? f2 : f1, segs: 4, rings: 2, seed: i, bump: 0.05, glow: 0.2, ao0: 0.9 })
  })
  return finish(b, { h: 6.8, tr: 0.35, cr: 3.5 })
}

const GLASIR_PAL = [
  ['#7a4c0c', '#d4901a'], ['#8a5c10', '#e4ac2e'], ['#6e2c0e', '#d4802a'], ['#5a1a10', '#c24c1c'], ['#8c6a14', '#ecbc46'], ['#82580e', '#dca028'],
  ['#6a140e', '#d6442a'], ['#7a1e0c', '#e0602a'], // crimson and scarlet: lobes blend with a second pick, so reds need the numbers to survive
].map(([a, b]) => [C(a), C(b)])

// The ancient trees of Glasir: gnarled twisting trunk, buttress roots, long limbs, red-gold crowns.
function makeGlasir(ctx, name, o) {
  const b = ctx.builder(name, { collide: false })
  const r = ctx.rng(name)
  const H = o.H, tr = o.tr, ph = o.seed
  const N = 9, pts = [], rad = []
  const amp = 0.055 * H
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1)
    pts.push([Math.sin(t * 5 + ph) * amp * 2 * t, -0.8 + t * (H * 0.58 + 0.8), Math.cos(t * 4.1 + ph * 1.7) * amp * 1.6 * t])
    rad.push(tr * (1.15 - 0.55 * t) + tr * 0.5 * Math.exp(-t * 9) + tr * 0.09 * Math.sin(t * 19 + ph))
  }
  const trunkStyle = bark('#5c4838', { aoLow: 0.35, jitter: 0.1 })
  b.tube(pts, rad, 9, trunkStyle)
  for (let k = 0; k < o.roots; k++) {
    const a = (k / o.roots) * TAU + r.range(0, 0.5)
    const len = tr * r.range(2.6, 4)
    b.rod([Math.cos(a) * tr * 0.4, 1.5 + tr * 0.4, Math.sin(a) * tr * 0.4], [Math.cos(a) * len, -0.7, Math.sin(a) * len], tr * 0.5, tr * 0.12, 6, trunkStyle)
  }
  const cc = [0, H * 0.7, 0]
  const glow = o.glow
  const bs = o.bs
  const pal = () => r.pick(GLASIR_PAL)
  const ar = ctx.rng(name + '-alt') // own stream so limb layout stays put
  const altOf = () => { const [lo, hi] = ar.pick(GLASIR_PAL); return { lo, hi } }
  for (let l = 0; l < o.limbs; l++) {
    const a = (l / o.limbs) * TAU + r.range(0, 0.5)
    const si = Math.min(N - 1, Math.round((0.62 + 0.32 * r.next()) * (N - 1)))
    const s0 = pts[si]
    const len = H * r.range(0.3, 0.46), rise = H * r.range(0.14, 0.27)
    const e = [s0[0] + Math.cos(a) * len, s0[1] + rise, s0[2] + Math.sin(a) * len]
    const m = [s0[0] + Math.cos(a) * len * 0.5, s0[1] + rise * 0.3, s0[2] + Math.sin(a) * len * 0.5]
    b.tube([s0, m, e], [tr * 0.55, tr * 0.34, tr * 0.14], 6, trunkStyle)
    const [lo, hi] = pal()
    const rx = H * 0.17 * bs * r.range(0.85, 1.15)
    blob(b, e[0], e[1] + rx * 0.4, e[2], rx, rx * 0.75, rx, { lo, hi, alt: altOf(), cc, seed: l * 2.3 + ph, bump: 0.24, ao0: 0.35, glow, segs: 10, rings: 4, tufts: 3, dark: 0.4, cr: H * 0.4 })
    const sat = o.sats
    for (let q = 0; q < sat; q++) {
      const f = r.next() < 0.6 ? [lo, hi] : pal()
      const phi = r.range(0, TAU), sd = rx * r.range(0.9, 1.5), rs = rx * r.range(0.5, 0.75)
      const along = r.range(-0.35, 0.15)
      blob(b, e[0] + Math.cos(phi) * sd + Math.cos(a) * len * along, e[1] + rx * r.range(-0.2, 0.9), e[2] + Math.sin(phi) * sd + Math.sin(a) * len * along, rs, rs * 0.75, rs,
        { lo: f[0], hi: f[1], alt: altOf(), cc, seed: l * 1.7 + q * 3.1, bump: 0.26, ao0: 0.35, glow, segs: 8, rings: 3, tufts: 1, dark: 0.4, cr: H * 0.4 })
    }
  }
  const top = pts[N - 1], [lo, hi] = pal()
  blob(b, top[0], top[1] + H * 0.14, top[2], H * 0.2 * bs, H * 0.15 * bs, H * 0.2 * bs, { lo, hi, alt: altOf(), cc, seed: ph + 7, bump: 0.22, ao0: 0.5, glow, segs: 10, rings: 4, tufts: 4, dark: 0.3, cr: H * 0.4 })
  for (let q = 0; q < o.sats; q++) {
    const f = pal(), phi = r.range(0, TAU), sd = H * 0.17 * bs * r.range(0.4, 1.0), rs = H * 0.1 * bs * r.range(0.8, 1.2)
    blob(b, top[0] + Math.cos(phi) * sd, top[1] + H * r.range(0.04, 0.24), top[2] + Math.sin(phi) * sd, rs, rs * 0.75, rs, { lo: f[0], hi: f[1], alt: altOf(), cc, seed: q * 2.9, bump: 0.24, ao0: 0.4, glow, segs: 8, rings: 3, tufts: 1, dark: 0.3, cr: H * 0.4 })
  }
  return finish(b, { h: H * 1.02, tr, cr: H * 0.42 })
}

// ----------------------------------------------------------------------------------------------
// Ground cover geometry
// ----------------------------------------------------------------------------------------------
function makeGrass(ctx, name) {
  // a soft tuft: nine curved, tapering blades of two segments each (the tip bends over under its own weight)
  const b = ctx.builder(name, { collide: false })
  const lo = C('#4a6224'), hi = C('#c2bd5c')
  const r = ctx.rng(name)
  const blades = 9
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * TAU + r.range(0, 0.6)
    const h = r.range(0.4, 0.95), lean = r.range(0.14, 0.4), bw = r.range(0.07, 0.12), tone = r.range(0.85, 1.12)
    const c = Math.cos(a), s = Math.sin(a), rr = r.range(0.03, 0.26), ox = c * rr, oz = s * rr
    b.grid(1, 2, (i, j) => {
      const side = i === 0 ? -1 : 1
      const t = j / 2
      const w = bw * (j === 0 ? 1 : j === 1 ? 0.72 : 0.08)
      const out = lean * t * t * 1.6 // curve outward as it rises
      return {
        x: ox + c * out - s * w * side, y: h * (t - 0.12 * t * t * lean * 2), z: oz + s * out + c * w * side,
        nx: c * (0.25 + 0.4 * t), ny: 0.9 - 0.3 * t, nz: s * (0.25 + 0.4 * t),
        r: lerp(lo.r, hi.r, t) * tone, g: lerp(lo.g, hi.g, t) * tone, b: lerp(lo.b, hi.b, t) * tone,
        kind: KIND.PLAIN, glow: 0, ao: j === 0 ? 0.38 : j === 1 ? 0.75 : 1, rough: 0.9,
      }
    })
  }
  return geoOf(b)
}

function makeFern(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  const lo = C('#2f4a1c'), hi = C('#7a9a38')
  const n = 7
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + 0.3 * k
    const c = Math.cos(a), s = Math.sin(a)
    const len = 0.9 + 0.25 * Math.sin(k * 2.3)
    b.grid(1, 2, (i, j) => {
      const side = i === 0 ? -1 : 1
      const t = j / 2
      const reach = len * (t === 0 ? 0.05 : t === 0.5 ? 0.55 : 1)
      const rise = t === 0 ? 0.05 : t === 0.5 ? 0.55 + 0.1 * Math.sin(k) : 0.5
      const w = (t === 0 ? 0.04 : t === 0.5 ? 0.24 : 0.02) * side
      return {
        x: c * reach - s * w, y: rise, z: s * reach + c * w, nx: c * 0.3, ny: 0.92, nz: s * 0.3,
        r: lerp(lo.r, hi.r, t), g: lerp(lo.g, hi.g, t), b: lerp(lo.b, hi.b, t), kind: KIND.LEAF, glow: 0, ao: t === 0 ? 0.4 : 0.55 + 0.45 * t, rough: 0.8,
      }
    })
  }
  return geoOf(b)
}

function makeFlowers(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  const r = ctx.rng(name)
    for (let k = 0; k < 4; k++) {
    const x = r.range(-0.35, 0.35), z = r.range(-0.35, 0.35), h = r.range(0.3, 0.5), w = r.range(0.11, 0.17)
    const a = r.range(0, Math.PI)
    b.grid(1, 1, (i, j) => ({ x: x + (i === 0 ? -0.018 : 0.018), y: h * j, z, nx: 0, ny: 1, nz: 0, r: 0.1, g: 0.2, b: 0.05, kind: KIND.PLAIN, glow: 0, ao: 0.4 + 0.6 * j, rough: 0.8 }))
    for (let q = 0; q < 2; q++) {
      const aa = a + q * Math.PI / 2, c = Math.cos(aa), s = Math.sin(aa)
      b.grid(1, 1, (i, j) => {
        const side = i === 0 ? -1 : 1
        return {
          x: x + c * w * side, y: h + w * 0.2 * j, z: z + s * w * side, nx: 0, ny: 1, nz: 0, r: 1.6, g: 1.6, b: 1.6,
          kind: KIND.PLAIN, glow: 0.12, ao: 1, rough: 0.7,
        }
      })
    }
  }
  return geoOf(b)
}

function makeLeafLitter(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  b.grid(1, 1, (i, j) => ({
    x: (i === 0 ? -0.2 : 0.2), y: 0, z: (j === 0 ? -0.14 : 0.14) * (i === 0 ? 0.6 : 1), nx: 0, ny: 1, nz: 0,
    r: 1, g: 1, b: 1, kind: KIND.PLAIN, glow: 0.4, ao: 0.3, rough: 0.8,
  }))
  return geoOf(b)
}

function makeBush(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  const lo = C('#2c421a'), hi = C('#6f8c34')
  blob(b, 0, 0.55, 0, 1.0, 0.7, 1.0, { lo, hi, cc: [0, 0.2, 0], seed: 3, bump: 0.22, segs: 6, rings: 3, ao0: 0.4, soft: 0.5 })
  blob(b, 0.55, 0.4, 0.3, 0.6, 0.45, 0.6, { lo, hi, cc: [0, 0.2, 0], seed: 5, bump: 0.2, segs: 5, rings: 2, ao0: 0.4, soft: 0.5 })
  return geoOf(b)
}

function makeBoulder(ctx, name) {
  const b = ctx.builder(name, { collide: false })
  blob(b, 0, 0.35, 0, 1.0, 0.72, 0.9, {
    lo: C('#6c6558'), hi: C('#a39a86'), moss: C('#4a5c2a'), kind: KIND.ROCK, seed: 2, bump: 0.3, segs: 7, rings: 4, ao0: 0.4, soft: 0, rough: 0.92,
  })
  return geoOf(b)
}

// Distant LOD stand-ins: one tiny geometry per tree class, shared by every variant of that class.
function makeLods(ctx) {
  const mk = (name, H, fn) => { const b = ctx.builder(name, { collide: false }); fn(b, H); return { geo: geoOf(b), h: H } }
  const spruce = mk('lod-spruce', 28, (b, H) => {
    const lo = C('#25402b'), hi = C('#436f3a')
    ;[[0.1, 0.2, 0.44], [0.36, 0.15, 0.4], [0.62, 0.095, 0.36]].forEach(([y, w, h], i) => skirt(b, H * y, H * w, H * h, { lo, hi, ao: 0.7 + 0.15 * i, rot: i }))
  })
  const pine = mk('lod-pine', 24, (b, H) => {
    b.rod([0, -0.5, 0], [0, H * 0.88, 0], 0.9, 0.45, 5, bark('#5a4030'))
    blob(b, 0, H * 0.84, 0, 5.4, 3.4, 5.4, { lo: C('#26432f'), hi: C('#527d4a'), cc: [0, H * 0.7, 0], segs: 7, rings: 3, ao0: 0.5, soft: 0.4 })
    blob(b, 2.6, H * 0.68, 1.2, 3.4, 2.2, 3.4, { lo: C('#26432f'), hi: C('#527d4a'), cc: [0, H * 0.7, 0], segs: 6, rings: 2, ao0: 0.5, soft: 0.4 })
  })
  const broad = (name, lo, hi, rx) => mk(name, 18, (b, H) => {
    b.rod([0, -0.6, 0], [0, H * 0.45, 0], 0.9, 0.5, 5, bark('#4e3a2c'))
    blob(b, 0, H * 0.62, 0, rx, H * 0.3, rx, { lo, hi, cc: [0, H * 0.5, 0], segs: 7, rings: 3, ao0: 0.45, soft: 0.5 })
  })
  return {
    spruce, pine,
    green: broad('lod-green', C('#3a5424'), C('#7d8f38'), 6.2),
    gold: broad('lod-gold', C('#b9801e'), C('#eebd42'), 5.2),
  }
}

// ----------------------------------------------------------------------------------------------
export async function build(ctx) {
  const T0 = performance.now()
  const F = ctx.tier.foliage
  const treeKeep = F >= 1 ? 1 : 0.55 + 0.45 * F
  const gcKeep = Math.min(1, F)
  const { anchors, collision, pois } = ctx
  const GL = LANDMARKS.glasir, IDV = LANDMARKS.idavoll

  // ---------- materials ----------
  const plantMat = worldMaterial({
    name: 'plants',
    side: THREE.DoubleSide,
    bend: /* glsl */ `
    {
      float w = clamp((vSurfIn.z - 0.35) * 1.55, 0.0, 1.0); w *= w;
      float ph = dot(wpRest.xz, vec2(0.21, 0.17));
      float g = sin(uTime * 1.7 + ph) * 0.65 + sin(uTime * 3.1 + ph * 1.9) * 0.35;
      wp.x += g * 0.17 * w * (0.6 + 0.5 * uWind.x);
      wp.z += cos(uTime * 1.3 + ph * 1.2) * 0.1 * w;
    }`,
  })
  // grass: the plant sway plus a distance fade. Blades shrink to nothing with distance and a hash thins them
  // out first, so the lawn dissolves into the turf texture instead of popping at the cull distance
  const grassMat = worldMaterial({
    name: 'grass',
    side: THREE.DoubleSide,
    bend: /* glsl */ `
    {
      vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float dc = distance(root, cameraPosition);
      float keep = step(hash12(root.xz * 7.13), 1.0 - 0.65 * smoothstep(18.0, 80.0, dc));
      float fade = (1.0 - smoothstep(48.0, 82.0, dc)) * keep;
      float w = clamp((vSurfIn.z - 0.35) * 1.55, 0.0, 1.0); w *= w;
      float ph = dot(wpRest.xz, vec2(0.21, 0.17));
      float g = sin(uTime * 1.7 + ph) * 0.65 + sin(uTime * 3.1 + ph * 1.9) * 0.35;
      wp.x += g * 0.17 * w * (0.6 + 0.5 * uWind.x);
      wp.z += cos(uTime * 1.3 + ph * 1.2) * 0.1 * w;
      wp = mix(root, wp, fade);
    }`,
  })
  const foliage = ctx.materials.foliage
  const world = ctx.materials.world

  // ---------- templates ----------
  const T = {}
  const mixLo = (a, b) => ({ lo: C(a), hi: C(b) })
  T.spruce = [
    makeSpruce(ctx, 'spruce-a', { layers: 7, width: 0.15, ...mixLo('#223a28', '#44703a') }),
    makeSpruce(ctx, 'spruce-b', { layers: 6, width: 0.2, ...mixLo('#26422c', '#4c7a3c') }),
  ]
  T.pine = [
    makePine(ctx, 'pine-a', { seed: 1, ...mixLo('#243f33', '#4f7a48') }),
    makePine(ctx, 'pine-b', { seed: -1.2, ...mixLo('#28463a', '#5a8450') }),
  ]
  T.wind = [makeWindPine(ctx, 'wind-a', mixLo('#26432f', '#58804a')), makeWindPine(ctx, 'wind-b', mixLo('#2a4634', '#4f7a48'))]
  T.oak = [
    makeOak(ctx, 'oak-a', { seed: 1, glow: 0.04, alt: { lo: C('#3e4a1a'), hi: C('#a2a238') }, ...mixLo('#33481f', '#7a8c32') }),
    makeOak(ctx, 'oak-b', { seed: 5, glow: 0.04, alt: { lo: C('#2a4a2a'), hi: C('#6e9a42') }, ...mixLo('#3a4a22', '#82903a') }),
  ]
  T.ash = [makeAsh(ctx, 'ash-a', { seed: 2, alt: { lo: C('#4a5a28'), hi: C('#b2b448') }, ...mixLo('#43602f', '#8da24a') })]
  T.birch = [makeBirch(ctx, 'birch-a', { seed: 1, glow: 0.16, alt: { lo: C('#a23a16'), hi: C('#dc621e') }, ...mixLo('#a8701a', '#e4a826') }), makeBirch(ctx, 'birch-b', { seed: -1.4, glow: 0.16, alt: { lo: C('#8a2a14'), hi: C('#d4501e') }, ...mixLo('#b07a1c', '#e8b434') })]
  T.rowan = [makeRowan(ctx, 'rowan')]
  T.apple = [makeApple(ctx, 'apple')]
  T.glasir = [
    makeGlasir(ctx, 'glasir-a', { H: 24, tr: 1.5, limbs: 5, roots: 6, bs: 1, sats: 6, glow: 0.3, seed: 0.7 }),
    makeGlasir(ctx, 'glasir-b', { H: 24, tr: 1.6, limbs: 6, roots: 7, bs: 1.05, sats: 5, glow: 0.34, seed: 2.9 }),
    makeGlasir(ctx, 'glasir-c', { H: 24, tr: 1.4, limbs: 5, roots: 6, bs: 0.95, sats: 6, glow: 0.28, seed: 5.1 }),
  ]
  T.giant = [makeGlasir(ctx, 'glasir-giant', { H: 44, tr: 3.4, limbs: 9, roots: 10, bs: 1.2, sats: 9, glow: 0.36, seed: 1.9 })]
  const LODS = makeLods(ctx)
  const lodOf = { spruce: 'spruce', pine: 'pine', wind: 'pine', oak: 'green', ash: 'green', apple: 'green', birch: 'gold', rowan: 'gold' }
  await ctx.yield()

  const grassGeo = makeGrass(ctx, 'grass'), fernGeo = makeFern(ctx, 'fern'), flowerGeo = makeFlowers(ctx, 'flowers')
  const litterGeo = makeLeafLitter(ctx, 'litter'), bushGeo = makeBush(ctx, 'bush'), boulderGeo = makeBoulder(ctx, 'boulder')

  // ---------- instance storage ----------
  const store = new Map() // geo -> { geo, mat, cast, list:[x,y,z,s,yaw,lean,r,g,b], dist }
  const bucket = (geo, mat, cast, dist = 0) => {
    let s = store.get(geo)
    if (!s) { s = { geo, mat, cast, dist, list: [] }; store.set(geo, s) }
    return s.list
  }
  for (const [sp, group] of Object.entries(T)) for (const v of group) { bucket(v.geo, foliage, true); store.get(v.geo).v = v; store.get(v.geo).lod = lodOf[sp] || null }

  const treeList = [] // { x, z, h, cr, sp }
  const grid = new Map()
  const gk = (ix, iz) => ix * 7919 + iz
  function free(x, z, rad) {
    const ix = Math.floor(x / 24), iz = Math.floor(z / 24)
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
      const arr = grid.get(gk(ix + a, iz + c))
      if (!arr) continue
      for (const t of arr) if (Math.hypot(t.x - x, t.z - z) < (t.r + rad) * 0.72) return false
    }
    return true
  }
  function claim(x, z, rad) {
    const k = gk(Math.floor(x / 24), Math.floor(z / 24))
    let arr = grid.get(k)
    if (!arr) { arr = []; grid.set(k, arr) }
    arr.push({ x, z, r: rad })
  }

  // footprints of everything built before nature (city, wall, landmarks, bridges): trees keep off them
  const fpGrid = new Map()
  {
    const fk = (ix, iz) => ix * 7919 + iz
    for (const it of anchors.items) {
      let rec = null, ex, ez, cx, cz, yLo
      if (it.type === 0) {
        ex = Math.abs(it.cos) * it.hw + Math.abs(it.sin) * it.hd; ez = Math.abs(it.sin) * it.hw + Math.abs(it.cos) * it.hd
        cx = it.cx; cz = it.cz; yLo = it.cy - it.hh
        rec = { box: it }
      } else if (it.type === 1 && it.r > 2.5) {
        ex = ez = it.r; cx = it.x; cz = it.z; yLo = it.y0
        rec = { cyl: it }
      } else continue
      const g0 = groundHeight(cx, cz)
      if (!isFinite(g0) || yLo > g0 + 28) continue // skyways and rooftops far above the ground
      for (let ix = Math.floor((cx - ex) / 24); ix <= Math.floor((cx + ex) / 24); ix++) {
        for (let iz = Math.floor((cz - ez) / 24); iz <= Math.floor((cz + ez) / 24); iz++) {
          const k = fk(ix, iz)
          let arr = fpGrid.get(k)
          if (!arr) { arr = []; fpGrid.set(k, arr) }
          arr.push(rec)
        }
      }
    }
  }
  function blocked(x, z, pad) {
    const arr = fpGrid.get(Math.floor(x / 24) * 7919 + Math.floor(z / 24))
    if (!arr) return false
    for (const r of arr) {
      if (r.cyl) { if (Math.hypot(x - r.cyl.x, z - r.cyl.z) < r.cyl.r + pad) return true; continue }
      const b = r.box
      const dx = x - b.cx, dz = z - b.cz
      const lx = dx * b.cos + dz * b.sin, lz = -dx * b.sin + dz * b.cos
      if (Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad) return true
    }
    return false
  }

  // placement tests
  const keepClear = (x, z, margin = 0, glasirOk = false) => {
    for (const k of KEEP_CLEAR) {
      if (glasirOk && k.x === GL.x && k.z === GL.z) continue
      if (Math.hypot(x - k.x, z - k.z) < k.r + margin) return false
    }
    return true
  }
  const treeOk = (x, z, margin = 0, glasirOk = false) => keepClear(x, z, margin, glasirOk) && riverDistance(x, z) > 10 + margin && roadDistance(x, z) > 3.5 + margin * 0.5 && insideDistance(x, z) > 4


  const appleCandidates = []
  const treeR = ctx.rng('nature-trees')
  const TINT = {
    spruce: () => { const v = 0.82 + 0.3 * treeR.next(); return treeR.chance(0.25) ? [v * 0.8, v * 1.02, v * 1.12] : [v, v * (0.94 + 0.12 * treeR.next()), v * (0.9 + 0.2 * treeR.next())] },
    pine: () => { const v = 0.85 + 0.25 * treeR.next(); return [v, v, v * 0.96] },
    wind: () => [0.9 + 0.2 * treeR.next(), 0.95, 0.9],
    oak: () => { const q = treeR.next(); return q < 0.55 ? [1, 1, 1] : q < 0.8 ? [0.9, 1.0, 0.7] : q < 0.93 ? [1.5, 0.85, 0.45] : [1.25, 0.95, 0.6] },
    ash: () => (treeR.chance(0.35) ? [1.35, 1.1, 0.55] : [1.0, 1.05 + 0.1 * treeR.next(), 0.8]),
    birch: () => { const q = treeR.next(); return q < 0.6 ? [1, 1, 1] : q < 0.85 ? [1.12, 0.82, 0.62] : [0.8, 1.05, 0.65] },
    rowan: () => [1, 0.9 + 0.2 * treeR.next(), 0.85],
    apple: () => [0.9 + 0.2 * treeR.next(), 1, 0.85 + 0.2 * treeR.next()],
    glasir: () => { const v = 0.92 + 0.16 * treeR.next(); return [v, v, v] },
    giant: () => [1, 1, 1],
  }
  let placed = 0

  // Place one tree. sp = species key, h = height in metres. Returns the record or null.
  function plant(sp, x, z, h, o = {}) {
    const y = groundHeight(x, z)
    if (!isFinite(y)) return null
    const v = o.variant ?? treeR.pick(T[sp])
    const s = h / v.h
    const yaw = o.yaw ?? treeR.range(0, TAU)
    const lean = o.lean ?? treeR.range(-0.04, 0.04)
    const t = o.tint ?? TINT[sp]()
    const list = store.get(v.geo).list
    list.push(x, y - 0.25, z, s, yaw, lean, t[0], t[1], t[2])
    claim(x, z, v.cr * s)
    placed++
    const rec = { x, z, y, h, cr: v.cr * s, sp }
    treeList.push(rec)
    // collision on trunks that Thor could hit, anchors on anything tall
    const tr = v.tr * s
    if (h >= 9 && tr > 0.3) collision.addBox(x, y + Math.min(h * 0.5, 11), z, tr * 2.2, Math.min(h * 0.5, 11) * 2, tr * 2.2, yaw)
    if (h >= 15) {
      const tx = (v.topX ?? 0) * s, ty = (v.topY ?? v.h) * s
      anchors.cylinder(x, y - 0.2, z, Math.max(0.5, tr * 0.95), h * 0.72)
      anchors.point(x + Math.cos(yaw) * tx, y + ty * 0.96, z - Math.sin(yaw) * tx, 1.5)
    }
    return rec
  }

  function tryPlant(sp, x, z, h, o = {}) {
    if (!(o.force || treeR.next() < treeKeep)) return null
    const v = o.variant ?? treeR.pick(T[sp])
    const rad = (v.cr * h) / v.h
    if (!o.force && (!treeOk(x, z, 1.5) || blocked(x, z, 2 + Math.min(rad * 0.45, 5)) || !free(x, z, rad * (o.tight ?? 1)))) return null
    return plant(sp, x, z, h, { ...o, variant: v })
  }

  // ====================================================================================
  // 1. GLASIR: the finest grove in Asgard
  // ====================================================================================
  const gr = ctx.rng('nature-glasir')
  const glasirTrees = []
  {
    const g = plant('giant', GL.x, GL.z, 46, { variant: T.giant[0], yaw: 0.6, lean: 0, tint: [1, 1, 1] })
    glasirTrees.push(g)
    const count = 11
    for (let k = 0; k < count; k++) {
      const a = -Math.PI / 2 + ((k + 0.5) / count) * TAU
      const rad = 37 + gr.range(-3, 3)
      const x = GL.x + Math.cos(a) * rad, z = GL.z + Math.sin(a) * rad
      glasirTrees.push(plant('glasir', x, z, gr.range(21, 28), { variant: T.glasir[k % 3], yaw: gr.range(0, TAU), lean: gr.range(-0.03, 0.03) }))
    }
    // outer rank: younger red-gold trees and golden birches, keeping the north-south processional lane open
    for (let k = 0; k < 15; k++) {
      const a = (k / 15) * TAU + 0.2
      const rad = 54 + gr.range(-4, 5)
      const x = GL.x + Math.cos(a) * rad, z = GL.z + Math.sin(a) * rad
      if (Math.abs(x - GL.x) < 11 && Math.abs(z - GL.z) > 0) continue
      if (!free(x, z, 5) || roadDistance(x, z) < 6) continue
      if (k % 3 === 0) glasirTrees.push(plant('glasir', x, z, gr.range(15, 19), { variant: T.glasir[(k + 1) % 3] }))
      else plant('birch', x, z, gr.range(11, 14.5), { variant: T.birch[k % 2], tint: [1.05, 0.95, 0.8] })
    }
  }
  const glasirRec = glasirTrees.filter(Boolean)

  // ====================================================================================
  // 2. Avenues along roads, plaza rings
  // ====================================================================================
  const AVENUE = {
    'Valgrind Way': ['birch', 'rowan'], 'Thunder Road': ['oak', 'ash'], 'Council Way': ['ash', 'birch'], 'Bifröst Way': ['oak', 'ash'],
    'West Way': ['birch', 'oak'], 'Allfather Stair': ['rowan', 'birch'], 'Shining Road': ['birch', 'rowan'], 'Smiths Road': ['spruce', 'oak'],
    'East Way': ['ash', 'oak'], 'North Way': ['spruce', 'pine'], 'Ring Road': ['oak', 'ash', 'birch'],
  }
  const HT = { oak: [13, 18], ash: [17, 25], birch: [12, 17], rowan: [6.5, 9], spruce: [20, 30], pine: [18, 26], apple: [5, 7.5], wind: [11, 20] }
  const hOf = (sp, rr = treeR) => lerp(HT[sp][0], HT[sp][1], rr.next())
  const ar = ctx.rng('nature-avenue')
  for (const road of ROADS) {
    const pool = AVENUE[road.name] || ['oak']
    const pts = road.points, n = road.loop ? pts.length : pts.length - 1
    const spacing = road.loop ? 52 : 28
    let carry = ar.range(0, spacing)
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz)
      const ux = dx / len, uz = dz / len
      for (let d = carry; d < len; d += spacing) {
        for (const side of [-1, 1]) {
          if (road.loop && side > 0 && ar.chance(0.5)) continue
          const off = road.width / 2 + 6 + ar.range(0, 2.2)
          const x = a[0] + ux * d + -uz * off * side + ar.range(-1.5, 1.5), z = a[1] + uz * d + ux * off * side + ar.range(-1.5, 1.5)
          const sp = pool[Math.floor(((d / spacing + i) % pool.length + pool.length) % pool.length)]
          const rec = tryPlant(sp, x, z, hOf(sp, ar))
          if (rec && rec.h > 15 && ar.chance(0.06)) appleCandidates.push(rec)
        }
      }
      carry = (carry + Math.ceil((len - carry) / spacing) * spacing) - len
      if (carry < 0) carry = 0
    }
  }
  await ctx.yield()

  // ====================================================================================
  // 3. Orchards around Idavoll
  // ====================================================================================
  const orr = ctx.rng('nature-orchard')
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * TAU + 0.35
    const dist = IDV.radius + 38 + orr.range(0, 22)
    const cx = IDV.x + Math.cos(a) * dist, cz = IDV.z + Math.sin(a) * dist
    const rows = orr.int(4, 6), cols = orr.int(5, 8), sp = 8.5
    const cs = Math.cos(a + Math.PI / 2), sn = Math.sin(a + Math.PI / 2)
    for (let rIdx = 0; rIdx < rows; rIdx++) for (let c = 0; c < cols; c++) {
      const lx = (c - cols / 2) * sp, lz = (rIdx - rows / 2) * sp
      const x = cx + cs * lx + Math.cos(a) * lz + orr.range(-0.5, 0.5), z = cz + sn * lx + Math.sin(a) * lz + orr.range(-0.5, 0.5)
      const sp2 = (rIdx + c) % 5 === 0 ? 'rowan' : 'apple'
      tryPlant(sp2, x, z, sp2 === 'apple' ? orr.range(5, 7.2) : orr.range(6.5, 8.5), { tight: 0.8 })
    }
  }

  // ====================================================================================
  // 4. Dense pine and spruce stands near the wall (north and west), sparse woods elsewhere
  // ====================================================================================
  const sr = ctx.rng('nature-stands')
  const standDensity = (x, z) => {
    const th = Math.atan2(z, x), ins = insideDistance(x, z)
    const wN = smoothstep(0.55, 0.92, Math.cos(th + Math.PI / 2)), wW = smoothstep(0.45, 0.92, -Math.cos(th))
    const wE = 0.16 * smoothstep(0.7, 0.97, Math.cos(th + 0.5)), wS = 0.18 * smoothstep(0.75, 0.98, Math.cos(th - 1.9))
    const w = Math.max(wN, wW, wE, wS)
    const sIn = smoothstep(46, 70, ins) * (1 - smoothstep(120, 240, ins))
    return w * sIn * clamp(0.62 + 1.7 * NZ.fbm2(x * 0.011 + 5, z * 0.011 - 3, 3), 0, 1.3)
  }
  const gridStep = 7.4
  for (let gx = -700; gx < 700; gx += gridStep) {
    for (let gz = -700; gz < 700; gz += gridStep) {
      const x = gx + sr.range(0, gridStep), z = gz + sr.range(0, gridStep)
      if (insideDistance(x, z) < 46) continue
      const d = standDensity(x, z)
      if (d < 0.05 || sr.next() > d * 1.2) continue
      const q = sr.next()
      const sp = q < 0.68 ? 'spruce' : q < 0.88 ? 'pine' : 'birch'
      const h = sp === 'birch' ? sr.range(10, 14) : sp === 'pine' ? sr.range(17, 27) : 17 + 24 * Math.pow(sr.next(), 1.4) * (0.55 + 0.45 * Math.min(1, d))
      tryPlant(sp, x, z, h, { tight: 0.55 })
    }
  }
  await ctx.yield()

  // ====================================================================================
  // 5. Parks and groves of broadleaf trees
  // ====================================================================================
  const pr = ctx.rng('nature-parks')
  let parks = 0
  for (let tries = 0; tries < 900 && parks < 26; tries++) {
    const a = pr.range(0, TAU), rr = Math.sqrt(pr.next()) * 560
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr
    if (!keepClear(cx, cz, 34) || roadDistance(cx, cz) < 16 || riverDistance(cx, cz) < 22 || insideDistance(cx, cz) < 70) continue
    if (NZ.fbm2(cx * 0.009 + 40, cz * 0.009, 2) < -0.05) continue
    parks++
    const rad = pr.range(22, 42), n = Math.floor(pr.range(9, 20))
    const pool = pr.pick([['oak', 'ash', 'birch'], ['birch', 'rowan', 'birch', 'oak'], ['ash', 'oak', 'rowan'], ['oak', 'oak', 'ash']])
    for (let k = 0; k < n; k++) {
      const ang = pr.range(0, TAU), dd = rad * Math.sqrt(pr.next())
      const sp = pr.pick(pool)
      const rec = tryPlant(sp, cx + Math.cos(ang) * dd, cz + Math.sin(ang) * dd, hOf(sp, pr), { tight: 0.7 })
      if (rec && (sp === 'oak' || sp === 'ash') && pr.chance(0.1)) appleCandidates.push(rec)
    }
  }

  // ====================================================================================
  // 6. Cliff-lip trees leaning out over the void
  // ====================================================================================
  const cr = ctx.rng('nature-cliff')
  const gates = ['southGate', 'westGate', 'eastGate', 'northGate'].map((k) => LANDMARKS[k])
  const cliffTrees = []
  for (let th = 0; th < TAU; th += 0.0045 * (0.7 + 0.9 * cr.next()) * 1.0) {
    if (cr.next() > 0.3) continue
    const R = islandRadius(th) - cr.range(5, 22)
    const x = Math.cos(th) * R, z = Math.sin(th) * R
    if (gates.some((g) => Math.hypot(g.x - x, g.z - z) < 62) || roadDistance(x, z) < 8 || riverDistance(x, z) < 20) continue
    if (cr.chance(0.28)) {
      const rec = tryPlant('birch', x, z, cr.range(9, 13), { lean: cr.range(0.12, 0.28), yaw: -th, tight: 0.7 })
      if (rec) cliffTrees.push(rec)
    } else {
      const rec = tryPlant('wind', x, z, cr.range(11, 24), { yaw: -th + cr.range(-0.3, 0.3), lean: 0, tight: 0.8 })
      if (rec) cliffTrees.push(rec)
    }
  }
  await ctx.yield()

  // ====================================================================================
  // Ground cover
  // ====================================================================================
  const gcr = ctx.rng('nature-ground')
  const grassL = bucket(grassGeo, grassMat, false, 86)
  const flowerL = bucket(flowerGeo, plantMat, false, 90)
  const fernL = bucket(fernGeo, plantMat, false, 150)
  const bushL = bucket(bushGeo, plantMat, false, 200)
  const litterL = bucket(litterGeo, plantMat, false, 100)
  const boulderL = bucket(boulderGeo, world, true, 0)

  const pushI = (list, x, y, z, s, yaw, t) => { list.push(x, y, z, s, yaw, 0, t[0], t[1], t[2]) }
  const flowerCols = [C('#f1ece0'), C('#f0c43a'), C('#8e6cc0'), C('#d4452e'), C('#5f82d8'), C('#f2f0e8')].map((c) => [c.r, c.g, c.b])
  // coarse masks (8 m) so the dense scatter below stays cheap
  const MS = 8, R0 = 744, MN = Math.ceil((2 * R0) / MS)
  const mH = new Float32Array((MN + 1) * (MN + 1)), mRoad = new Float32Array((MN + 1) * (MN + 1)), mRiver = new Float32Array((MN + 1) * (MN + 1)), mIn = new Float32Array((MN + 1) * (MN + 1))
  for (let j = 0; j <= MN; j++) {
    for (let i = 0; i <= MN; i++) {
      const x = -R0 + i * MS, z = -R0 + j * MS, k = j * (MN + 1) + i
      const ins = insideDistance(x, z)
      mIn[k] = ins
      mH[k] = ins < -1.5 ? NaN : groundHeight(x, z)
      mRoad[k] = roadDistance(x, z)
      mRiver[k] = riverDistance(x, z)
    }
    if (j % 40 === 0) await ctx.yield()
  }
  const hAt = (x, z) => {
    const fx = (x + R0) / MS, fz = (z + R0) / MS
    const i = Math.floor(fx), j = Math.floor(fz)
    if (i < 0 || j < 0 || i >= MN || j >= MN) return NaN
    const k = j * (MN + 1) + i, tx = fx - i, tz = fz - j
    return lerp(lerp(mH[k], mH[k + 1], tx), lerp(mH[k + MN + 1], mH[k + MN + 2], tx), tz)
  }
  const groundOk = (x, z) => {
    const k = Math.round((z + R0) / MS) * (MN + 1) + Math.round((x + R0) / MS)
    if (mIn[k] < 16 && insideDistance(x, z) < 1.5) return false
    if (mRoad[k] < 11 && roadDistance(x, z) < 2) return false
    if (mRiver[k] < 16 && riverDistance(x, z) < 2) return false
    return keepClear(x, z, 0, true)
  }
  const cell = 3.4
  for (let gx = -R0; gx < R0; gx += cell) {
    for (let gz = -R0; gz < R0; gz += cell) {
      const x = gx + gcr.range(0, cell), z = gz + gcr.range(0, cell)
      const y = hAt(x, z)
      if (!isFinite(y)) continue
      if (!groundOk(x, z)) continue
      const mn = NZ.fbm2(x * 0.012 + 11, z * 0.012 - 5, 3)
      const dI = Math.hypot(x - IDV.x, z - IDV.z)
      const gold = 1 - smoothstep(120, 330, dI)
      let d = clamp(0.5 + 1.2 * mn + 0.5 * gold, 0.1, 1.5)
      const ins = mIn[Math.round((z + R0) / MS) * (MN + 1) + Math.round((x + R0) / MS)]
      if (ins < 22) d *= 0.6
      const hd = Math.hypot(x - LANDMARKS.hlidskjalf.x, z - LANDMARKS.hlidskjalf.z)
      if (hd < 240 && hd > 70) {
        const sl = Math.abs(hAt(x + 3, z) - y) + Math.abs(hAt(x, z + 3) - y)
        if (sl > 2.6) continue
      }
      let n = d * 5.6 * gcKeep
      n = Math.floor(n) + (gcr.next() < n - Math.floor(n) ? 1 : 0)
      for (let k = 0; k < n; k++) {
        const px = x + gcr.range(-1.2, 1.2), pz = z + gcr.range(-1.2, 1.2)
        const gt = clamp(gold * 0.9 + 0.35 * NZ.n2(px * 0.03, pz * 0.03), 0, 1)
        const v = 0.85 + 0.3 * gcr.next()
        pushI(grassL, px, y - 0.05, pz, gcr.range(1.1, 1.9) * (0.8 + 0.4 * d), gcr.range(0, TAU), [v * lerp(1, 1.55, gt), v * lerp(1, 1.15, gt), v * lerp(1, 0.6, gt)])
      }
      const fp = (0.03 + 0.5 * Math.max(0, mn - 0.02)) * gcKeep * 0.55
      if (gcr.next() < fp) {
        const patch = Math.floor(((NZ.n2(x * 0.035 + 3, z * 0.035 - 8) + 1) * 0.5) * flowerCols.length * 0.999)
        const fc = flowerCols[(patch + (gcr.next() < 0.15 ? 1 : 0)) % flowerCols.length]
        pushI(flowerL, x, y - 0.04, z, gcr.range(0.9, 1.5), gcr.range(0, TAU), fc)
      }
    }
  }
  await ctx.yield()

  // understory: ferns and bushes under and around trees
  const ur = ctx.rng('nature-understory')
  for (const t of treeList) {
    if (t.h < 8) continue
    const broad = t.sp === 'oak' || t.sp === 'ash' || t.sp === 'birch' || t.sp === 'glasir' || t.sp === 'giant'
    const nf = Math.floor((t.sp === 'spruce' ? 2.4 : 1.7) * gcKeep * ur.next() * 2)
    for (let k = 0; k < nf; k++) {
      const a = ur.range(0, TAU), dd = t.cr * ur.range(0.25, 0.95) + 1
      const px = t.x + Math.cos(a) * dd, pz = t.z + Math.sin(a) * dd
      if (!keepClear(px, pz, 0, true) || roadDistance(px, pz) < 2.5 || riverDistance(px, pz) < 3) continue
      const v = 0.8 + 0.4 * ur.next()
      pushI(fernL, px, groundHeight(px, pz) - 0.03, pz, ur.range(0.8, 1.5), ur.range(0, TAU), [v * 0.95, v, v * 0.8])
    }
    if (broad && ur.next() < 0.4 * gcKeep) {
      const a = ur.range(0, TAU), dd = t.cr * ur.range(0.7, 1.3) + 1.5
      const px = t.x + Math.cos(a) * dd, pz = t.z + Math.sin(a) * dd
      if (keepClear(px, pz, 0, true) && roadDistance(px, pz) > 3 && riverDistance(px, pz) > 3) {
        const v = 0.8 + 0.4 * ur.next()
        pushI(bushL, px, groundHeight(px, pz) - 0.1, pz, ur.range(0.9, 1.7), ur.range(0, TAU), [v, v, v * 0.85])
      }
    }
  }
  // extra bushes + a thick undergrowth ring in Glasir
  for (let k = 0; k < 90 * gcKeep; k++) {
    const a = ur.range(0, TAU), dd = ur.range(18, 66)
    const px = GL.x + Math.cos(a) * dd, pz = GL.z + Math.sin(a) * dd
    if (Math.abs(px - GL.x) < 9 || roadDistance(px, pz) < 3 || !free(px, pz, 1)) continue
    const hot = ur.next()
    pushI(bushL, px, groundHeight(px, pz) - 0.1, pz, ur.range(0.9, 1.6), ur.range(0, TAU), hot < 0.55 ? [1.35, 0.95, 0.5] : [0.95, 1, 0.8])
  }
  // forest-floor ferns in the stands
  for (let k = 0; k < 900 * gcKeep; k++) {
    const t = treeList[Math.floor(ur.next() * treeList.length)]
    if (!t || t.sp !== 'spruce') continue
    const a = ur.range(0, TAU), dd = t.cr * ur.range(0.2, 1.1)
    const px = t.x + Math.cos(a) * dd, pz = t.z + Math.sin(a) * dd
    if (!keepClear(px, pz, 0, true) || roadDistance(px, pz) < 2.5) continue
    pushI(fernL, px, groundHeight(px, pz) - 0.03, pz, ur.range(0.8, 1.5), ur.range(0, TAU), [0.85, 0.95, 0.75])
  }

  // Glasir: a carpet of fallen red-gold leaves
  const carpet = ctx.builder('glasir-carpet', { collide: false })
  const cA = C('#e0a62c'), cB = C('#b0431a'), cC = C('#f0c850'), cEdge = C('#6d6e2a')
  function leafBed(x, z, R, seed) {
    const S = 24, RG = 4
    carpet.grid(S, RG, (i, j) => {
      const th = (i / S) * TAU, t = j / RG
      const edge = 1 + 0.26 * Math.sin(th * 3 + seed) + 0.14 * Math.sin(th * 7 + seed * 2.1)
      const rr = R * t * edge
      const px = x + Math.cos(th) * rr, pz = z + Math.sin(th) * rr
      const n = NZ.n2(px * 0.12, pz * 0.12) * 0.5 + 0.5
      let cr0 = lerp(cA.r, cB.r, n * 0.7), cg = lerp(cA.g, cB.g, n * 0.7), cb = lerp(cA.b, cB.b, n * 0.7)
      cr0 = lerp(cr0, cC.r, (1 - t) * 0.3); cg = lerp(cg, cC.g, (1 - t) * 0.3); cb = lerp(cb, cC.b, (1 - t) * 0.3)
      const e = smoothstep(0.3, 1, t)
      cr0 = lerp(cr0, cEdge.r, e); cg = lerp(cg, cEdge.g, e); cb = lerp(cb, cEdge.b, e)
      return { x: px, y: groundHeight(px, pz) + 0.16, z: pz, nx: 0, ny: 1, nz: 0, r: cr0, g: cg, b: cb, kind: KIND.LEAF, glow: 0.16 * (1 - e), ao: lerp(0.9, 0.7, e), rough: 0.85 }
    })
  }
  for (const g of glasirRec) leafBed(g.x, g.z, g.h * 0.62, g.x * 0.37)
  const lr = ctx.rng('nature-litter')
  for (let k = 0; k < 2600 * gcKeep; k++) {
    const a = lr.range(0, TAU), dd = 66 * Math.pow(lr.next(), 0.7)
    const px = GL.x + Math.cos(a) * dd, pz = GL.z + Math.sin(a) * dd
    if (roadDistance(px, pz) < 1.2) continue
    const q = lr.next()
    const t = q < 0.45 ? [1.6, 1.15, 0.35] : q < 0.8 ? [1.7, 0.7, 0.22] : [1.9, 1.5, 0.55]
    pushI(litterL, px, groundHeight(px, pz) + 0.2, pz, lr.range(0.8, 1.7), lr.range(0, TAU), t)
  }
  // scattered litter under autumn birches and rowans
  for (const t of treeList) {
    if (t.sp !== 'birch' && t.sp !== 'rowan') continue
    for (let k = 0; k < 14 * gcKeep; k++) {
      const a = lr.range(0, TAU), dd = t.cr * Math.sqrt(lr.next()) * 1.1
      const px = t.x + Math.cos(a) * dd, pz = t.z + Math.sin(a) * dd
      if (roadDistance(px, pz) < 1.5) continue
      pushI(litterL, px, groundHeight(px, pz) + 0.12, pz, lr.range(0.7, 1.3), lr.range(0, TAU), [1.7, 1.1, 0.35])
    }
  }

  // mossy boulders: singles and clusters, many near the cliff lip and the forest
  const br = ctx.rng('nature-boulders')
  for (let k = 0; k < 130; k++) {
    const a = br.range(0, TAU), rr = Math.sqrt(br.next()) * 640
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr
    if (!treeOk(cx, cz, 2) || insideDistance(cx, cz) < 8) continue
    const m = br.int(1, 4)
    for (let q = 0; q < m; q++) {
      const px = cx + br.range(-6, 6), pz = cz + br.range(-6, 6)
      if (!keepClear(px, pz, 0) || roadDistance(px, pz) < 3 || riverDistance(px, pz) < 4) continue
      const s = br.range(0.6, 2.2) * (q === 0 ? 1.4 : 1)
      const y = groundHeight(px, pz)
      if (!isFinite(y)) continue
      const yaw = br.range(0, TAU)
      pushI(boulderL, px, y - 0.15 * s, pz, s, yaw, [0.9 + 0.2 * br.next(), 0.9 + 0.2 * br.next(), 0.9 + 0.15 * br.next()])
      if (s > 1.6) collision.addBox(px, y + 0.35 * s, pz, s * 1.5, s * 1.1, s * 1.4, yaw)
    }
  }

  // ====================================================================================
  // Flush instances into InstancedMeshes
  // ====================================================================================
  const cullers = []
  const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), ql = new THREE.Quaternion()
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), mat = new THREE.Matrix4(), col = new THREE.Color()
  const jit = new THREE.Vector3(), AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1)
  let totalTris = 0, meshCount = 0
  const LOD_HI = 320
  // build one InstancedMesh from instance records L[idx..] (stride 9); k scales instance size
  // per-tree shape jitter, shared by the hi meshes and their far LODs so trees don't pop in width at the swap
  const jitter = (L, i) => jit.set(0.9 + 0.2 * hash1(i * 0.37 + L[i]), 0.96 + 0.08 * hash1(i * 0.91 + L[i + 2]), 0.9 + 0.2 * hash1(i * 0.53 + L[i + 1]))
  function emit(geo, mat0, cast, L, idxs, k, cull) {
    const mesh = new THREE.InstancedMesh(geo, mat0, idxs.length)
    for (let n = 0; n < idxs.length; n++) {
      const i = idxs[n]
      qy.setFromAxisAngle(AX_Y, L[i + 4])
      ql.setFromAxisAngle(AX_Z, -L[i + 5])
      q.copy(qy).multiply(ql)
      pos.set(L[i], L[i + 1], L[i + 2])
      scl.setScalar(L[i + 3] * (typeof k === 'function' ? k(i) : k))
      if (cast) scl.multiply(jitter(L, i))
      mat.compose(pos, q, scl)
      mesh.setMatrixAt(n, mat)
      col.setRGB(L[i + 6], L[i + 7], L[i + 8], THREE.LinearSRGBColorSpace)
      mesh.setColorAt(n, col)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
    mesh.castShadow = cast
    mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    mesh.name = 'nature'
    mesh.computeBoundingSphere()
    ctx.add(mesh)
    totalTris += (geo.index.count / 3) * idxs.length
    meshCount++
    if (cull) {
      const c = mesh.boundingSphere.center
      mesh.userData.cull = { cx: c.x, cy: c.y, cz: c.z, r: mesh.boundingSphere.radius, mode: cull.mode, max: cull.max }
      cullers.push(mesh)
    }
    return mesh
  }
  const loBuckets = new Map() // lodKey|cell -> { L: [], idx: [] , ks: [] }
  for (const s of store.values()) {
    const L = s.list
    if (!L.length) continue
    const cellSize = s.dist ? 192 : 320
    const buckets = new Map()
    for (let i = 0; i < L.length; i += 9) {
      const key = Math.floor(L[i] / cellSize) * 1000 + Math.floor(L[i + 2] / cellSize)
      let a = buckets.get(key)
      if (!a) { a = []; buckets.set(key, a) }
      a.push(i)
    }
    for (const [key, arr] of buckets) {
      if (s.dist) emit(s.geo, s.mat, s.cast, L, arr, 1, { mode: 0, max: s.dist })
      else if (s.lod) {
        emit(s.geo, s.mat, s.cast, L, arr, 1, { mode: 1, max: LOD_HI })
        const lk = s.lod + '|' + key
        let e = loBuckets.get(lk)
        if (!e) { e = { lod: s.lod, items: [] }; loBuckets.set(lk, e) }
        const kk = s.v.h / LODS[s.lod].h
        for (const i of arr) e.items.push([L, i, kk])
      } else emit(s.geo, s.mat, s.cast, L, arr, 1, null)
    }
  }
  for (const e of loBuckets.values()) {
    const n = e.items.length
    const mesh = new THREE.InstancedMesh(LODS[e.lod].geo, foliage, n)
    for (let m = 0; m < n; m++) {
      const [L, i, kk] = e.items[m]
      qy.setFromAxisAngle(AX_Y, L[i + 4]); ql.setFromAxisAngle(AX_Z, -L[i + 5]); q.copy(qy).multiply(ql)
      pos.set(L[i], L[i + 1], L[i + 2]); scl.setScalar(L[i + 3] * kk).multiply(jitter(L, i)); mat.compose(pos, q, scl)
      mesh.setMatrixAt(m, mat)
      col.setRGB(L[i + 6], L[i + 7], L[i + 8], THREE.LinearSRGBColorSpace)
      mesh.setColorAt(m, col)
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'nature-lod'
    mesh.computeBoundingSphere()
    ctx.add(mesh)
    const c = mesh.boundingSphere.center
    mesh.userData.cull = { cx: c.x, cy: c.y, cz: c.z, r: mesh.boundingSphere.radius, mode: 2, max: LOD_HI }
    cullers.push(mesh)
    meshCount++
  }
  // hi cells are chosen by cell-centre distance so a cell is either fully detailed or fully simple
  ctx.onUpdate((dt, time, camera) => {
    const p = camera.position
    for (let i = 0; i < cullers.length; i++) {
      const c = cullers[i].userData.cull
      const dx = p.x - c.cx, dy = p.y - c.cy, dz = p.z - c.cz
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const near = d < c.max + c.r * 0.35
      cullers[i].visible = c.mode === 0 ? d - c.r < c.max : c.mode === 1 ? near : !near
    }
  })

  // ground-colour carpets, trees' leaf beds
  ctx.addBuilder(carpet, { material: 'world', castShadow: false, chunk: 0 })

  // ====================================================================================
  // POIs
  // ====================================================================================
  const apr = ctx.rng('nature-apples')
  const pushApple = (t, f = 0.86) => pois.push({ type: 'apple-spot', x: t.x, y: t.y + t.h * f, z: t.z, source: 'nature' })
  pushApple(glasirRec[0], 0.9)
  for (const k of [2, 5, 8]) if (glasirRec[k]) pushApple(glasirRec[k], 0.84)
  appleCandidates.sort(() => apr.next() - 0.5)
  for (const t of appleCandidates.slice(0, 7)) pushApple(t, 0.85)
  const bigCliff = cliffTrees.filter((t) => t.h > 17)
  for (let k = 0; k < Math.min(3, bigCliff.length); k++) pushApple(bigCliff[Math.floor((k + 0.5) * bigCliff.length / 3)], 0.8)

  // ====================================================================================
  // Views
  // ====================================================================================
  const V = ctx.layout.VIEWS
  const gy = groundHeight(GL.x, GL.z)
  V.glasir = [[GL.x + 30, gy + 16, GL.z + 92], [GL.x - 4, gy + 22, GL.z - 40]]
  // meadow view: stand in the open grass with trees 20-45 m away
  let cam = { x: -120, z: 160, s: -1e9 }
  const vr = ctx.rng('nature-view')
  for (let k = 0; k < 600; k++) {
    const a = vr.range(0, TAU), rr = Math.sqrt(vr.next()) * 520
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr
    if (!groundOk(x, z) || roadDistance(x, z) < 14 || standDensity(x, z) > 0.02 || insideDistance(x, z) < 100) continue
    let dmin = 1e9, near = 0
    for (const t of treeList) {
      const d = Math.hypot(t.x - x, t.z - z)
      if (d - t.cr * 0.5 < dmin) dmin = d - t.cr * 0.5
      if (d < 90 && t.h > 10) near++
    }
    const mn = NZ.fbm2(x * 0.012 + 11, z * 0.012 - 5, 3)
    const sc = (dmin > 14 ? 0 : -50) + mn * 40 + Math.min(near, 8) * 4 - Math.abs(dmin - 30) * 0.5
    if (sc > cam.s) cam = { x, z, s: sc }
  }
  let tx = 0, tz = 0, tn = 0
  for (const t of treeList) if (Math.hypot(t.x - cam.x, t.z - cam.z) < 110 && t.h > 12) { tx += t.x; tz += t.z; tn++ }
  const dir = tn ? Math.atan2(tz / tn - cam.z, tx / tn - cam.x) : Math.PI
  const my = groundHeight(cam.x, cam.z)
  V.meadow = [[cam.x, my + 2.3, cam.z], [cam.x + Math.cos(dir) * 70, my + 9, cam.z + Math.sin(dir) * 70]]
  // orchard view: the densest apple block, seen from the side
  const apples = treeList.filter((t) => t.sp === 'apple')
  let ob = null, obn = -1
  for (const t of apples) {
    let n = 0
    for (const u of apples) if (Math.hypot(u.x - t.x, u.z - t.z) < 30) n++
    if (n > obn) { obn = n; ob = t }
  }
  if (ob) {
    const oa = Math.atan2(ob.z - IDV.z, ob.x - IDV.x)
    V.orchard = [[ob.x + Math.cos(oa) * 44, ob.y + 20, ob.z + Math.sin(oa) * 44], [ob.x, ob.y + 1, ob.z]]
  }
  const cells = new Map()
  for (const t of treeList) {
    if (t.sp !== 'spruce') continue
    const key = Math.floor(t.x / 40) * 1000 + Math.floor(t.z / 40)
    const e = cells.get(key) || { n: 0, x: 0, z: 0, y: 0 }
    e.n++; e.x += t.x; e.z += t.z; e.y += t.y
    cells.set(key, e)
  }
  let bestCell = null
  for (const e of cells.values()) if (!bestCell || e.n > bestCell.n) bestCell = e
  if (bestCell) {
    const fx = bestCell.x / bestCell.n, fz = bestCell.z / bestCell.n, fy = bestCell.y / bestCell.n
    const ang = Math.atan2(fz, fx)
    V.forest = [[fx - Math.cos(ang) * 120, fy + 85, fz - Math.sin(ang) * 120 + 30], [fx, fy + 12, fz]]
  } else V.forest = [[-300, 420, -450], [-300, 330, -520]]

  ctx.info.nature = { trees: placed, instancedTris: totalTris, meshes: meshCount }
  console.info(`[nature] ${Math.round(performance.now() - T0)} ms, trees ${placed}, instanced meshes ${meshCount}, potential tris ${Math.round(totalTris)}, anchors+ ${anchors.count}`)
}
