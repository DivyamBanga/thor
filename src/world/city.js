// The city of Asgard: lots along the roads, towers every ~80 m, halls, stave halls, keeps, colonnades,
// arcades, squares with gods and fountains, skyways and boulevard braziers. All deterministic.
import { KIND } from '../render/materials.js'
import { LANDMARKS, ROADS, WALL, groundHeight, roadDistance, isClear, insideDistance, riverDistance } from './layout.js'

const K = KIND
const PI = Math.PI

// ---------------------------------------------------------------------------------------------
// palette
// ---------------------------------------------------------------------------------------------
export const COL = {
  limeL: '#cdb89a', limeD: '#b9a07c', pale: '#e2d5bd', marble: '#e6dccb',
  timber: '#4a3426', timberD: '#3a2a20', ochre: '#8e3b24', verdi: '#5f8f7a', gold: '#d4a447',
  slate: '#4d5a6e', shingle: '#5a4632', turf: '#5b6b2f', iron: '#3b3b40',
}
const BANNERS = ['#8e3b24', '#7a1f1a', '#2d4a6b', '#3e5b3a', '#d8c9a4', '#6e2f4a']
const SHIELDS = ['#8e3b24', '#c9a14a', '#2d4a6b', '#d8c9a4', '#3e5b3a', '#7a1f1a', '#1f1f24']

// district identity from the air: noble = verdigris copper + gold leaf, east (thrud) = deep red tile, west = slate blue + turf,
// craft = charcoal slate + rust, market = festive mix
const PALS = {
  noble: { wall: ['#e0d2b4', '#d6c4a4', '#e8dcc4'], timber: '#4a3426', roofs: [['#5f9c86', K.SHINGLE], ['#6fb09a', K.SHINGLE], ['#4f8f7a', K.SHINGLE], ['#3f6f8f', K.SHINGLE]], lit: 0.5, gold: 0.7, ban: ['#2d4a6b', '#d8c9a4', '#c9a14a', '#3f6f8f'], pen: '#2d5f8f', gilt: 0.55 },
  thrud: { wall: ['#b49a7c', '#a8957c', '#bfa07c'], timber: '#3a2a20', roofs: [['#983a2a', K.SHINGLE], ['#842c22', K.SHINGLE], ['#a64a2e', K.SHINGLE], ['#4d5a6e', K.SHINGLE]], lit: 0.4, gold: 0.15, ban: ['#a82a1f', '#7a1f1a', '#c9742a', '#2b2b30'], pen: '#b02a1c', gilt: 0.12 },
  west: { wall: ['#c4ab84', '#d2bd9a', '#b69e7a'], timber: '#4a3426', roofs: [['#5b6b2f', K.TURF], ['#4f6f9a', K.SHINGLE], ['#5b6b2f', K.TURF], ['#3f5f8a', K.SHINGLE]], lit: 0.5, gold: 0.15, ban: ['#3e7a4a', '#d8c9a4', '#2d4a6b'], pen: '#3e8a4e', gilt: 0.1 },
  craft: { wall: ['#a39280', '#8f8274', '#b09f88'], timber: '#3a2a20', roofs: [['#3a3f4c', K.SHINGLE], ['#515a66', K.SHINGLE], ['#a4552e', K.SHINGLE], ['#2f2a2c', K.SHINGLE]], lit: 0.65, gold: 0.1, ban: ['#c9742a', '#2b2b30', '#c9a14a'], pen: '#d0762a', gilt: 0.1 },
  market: { wall: ['#d6c1a0', '#c4ab84', '#e0cfae'], timber: '#4a3426', roofs: [['#b4462e', K.SHINGLE], ['#3f6f9a', K.SHINGLE], ['#5f9c86', K.SHINGLE], ['#c08a3a', K.SHINGLE]], lit: 0.55, gold: 0.35, ban: BANNERS, pen: '#7a2f6a', gilt: 0.3 },
  mid: { wall: ['#cdb89a', '#b9a07c', '#a99272'], timber: '#4a3426', roofs: [['#7a5a3a', K.SHINGLE], ['#4d6a8e', K.SHINGLE], ['#5b6b2f', K.TURF], ['#5f9c86', K.SHINGLE], ['#9a3a28', K.SHINGLE]], lit: 0.5, gold: 0.25, ban: BANNERS, pen: '#2d5f8f', gilt: 0.2 },
}
const DISTRICTS = [
  { id: 'noble', x: 60, z: -340, r: 400 },
  { id: 'thrud', x: 430, z: 210, r: 360 },
  { id: 'west', x: -440, z: 240, r: 360 },
  { id: 'craft', x: -430, z: -270, r: 300 },
  { id: 'market', x: 0, z: 40, r: 250 },
]
export function districtAt(x, z) {
  let best = 'mid', bs = 0.04
  for (const d of DISTRICTS) {
    const s = 1 - Math.hypot(x - d.x, z - d.z) / d.r
    if (s > bs) { bs = s; best = d.id }
  }
  return best
}

// ---------------------------------------------------------------------------------------------
// shared drawing helpers (also used by wall.js)
// ---------------------------------------------------------------------------------------------
export function pushAll(g, ...a) { g.B.push(...a); g.F.push(...a); g.K.push(...a) }
export function popAll(g) { g.B.pop(); g.F.pop(); g.K.pop() }

export function dragonHead(b, s, st) {
  b.push(0, 0, 0, 0, 0, 0, s, s, s)
  b.tube([[0, 0, 0], [0, 0.8, 0.3], [0, 1.5, 1.0], [0, 1.7, 2.0], [0, 1.45, 2.9]], [0.38, 0.34, 0.3, 0.3, 0.2], 6, st, { capEnd: true })
  b.box(0, 1.1, 2.7, 0.3, 0.2, 1.3, st)
  b.rod([0, 1.8, 1.7], [0, 3.1, 0.8], 0.12, 0.02, 4, st)
  b.rod([0, 1.75, 1.3], [0, 2.7, 0.1], 0.1, 0.02, 4, st)
  b.pop()
}
// X of two carved boards with dragon heads, in the plane across the ridge (z,y)
export function crossedGable(b, x, y, z, s, st, yaw = 0) {
  b.push(x, y, z, yaw)
  b.rod([0, 0, -1.4 * s], [0, 3.1 * s, 1.4 * s], 0.2 * s, 0.17 * s, 5, st)
  b.rod([0, 0, 1.4 * s], [0, 3.1 * s, -1.4 * s], 0.2 * s, 0.17 * s, 5, st)
  b.push(0, 3.1 * s, 1.4 * s, 0); dragonHead(b, 0.8 * s, st); b.pop()
  b.push(0, 3.1 * s, -1.4 * s, PI); dragonHead(b, 0.8 * s, st); b.pop()
  b.pop()
}
export function finial(b, x, y, z, h, st) {
  b.rod([x, y, z], [x, y + h, z], 0.22, 0.05, 5, st)
  b.sphere(x, y + h * 0.35, z, 0.55, 0.55, 0.55, 8, 6, st)
  b.box(x, y + h * 0.78, z, 0.08, 1.1, 1.3, st)
}
// swallow-tailed pennant on a thin pole above a finial; streams along +x so the skyline reads as one wind
export function pennant(g, x, y, z, len, h, col) {
  const { F, K: KB } = g
  F.rod([x, y, z], [x, y + len * 0.55, z], 0.13, 0.07, 4, { kind: K.GOLD, color: COL.gold })
  const top = y + len * 0.55 - 0.3, st = { kind: K.CLOTH, color: col, jitter: 0.05 }, N = 3
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N
    const d0 = -t0 * t0 * h * 0.5, d1 = -t1 * t1 * h * 0.5, h0 = h * (1 - t0 * 0.55), h1 = h * (1 - t1 * 0.55)
    KB.quad([x + len * t0, top + d0 - h0, z], [x + len * t1, top + d1 - h1, z], [x + len * t1, top + d1, z], [x + len * t0, top + d0, z], st)
  }
  KB.quad([x, top - h * 0.12, z], [x + len, top - h * 0.5 - h * 0.06, z], [x + len, top - h * 0.5, z], [x, top, z], { kind: K.CLOTH, color: '#d9ac48' })
}
export function winGlow(F, x, y, w, h, z, lit, glow = 1.25) {
  F.quad([x - w / 2 - 0.18, y - 0.18, z], [x + w / 2 + 0.18, y - 0.18, z], [x + w / 2 + 0.18, y + h + 0.18, z], [x - w / 2 - 0.18, y + h + 0.18, z], { kind: K.WOOD, color: '#2a1d16' })
  const zz = z + 0.05
  F.quad([x - w / 2, y, zz], [x + w / 2, y, zz], [x + w / 2, y + h, zz], [x - w / 2, y + h, zz],
    lit ? { kind: K.PLAIN, color: '#ffb35c', glow } : { kind: K.PLAIN, color: '#1b1a22', rough: 0.3 })
}
export function banner(g, x, y, z, w, h, col, gold = true) {
  const { F, K: KB } = g
  F.rod([x - w / 2 - 0.5, y + h, z], [x + w / 2 + 0.5, y + h, z], 0.14, 0.14, 5, { kind: K.WOOD, color: COL.timberD })
  const t = h * 0.18
  KB.quad([x - w / 2, y + t, z], [x + w / 2, y + t, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z], { kind: K.CLOTH, color: col, jitter: 0.06 })
  KB.tri([x - w / 2, y + t, z], [x - w / 2, y, z], [x, y + t, z], { kind: K.CLOTH, color: col })
  KB.tri([x, y + t, z], [x + w / 2, y, z], [x + w / 2, y + t, z], { kind: K.CLOTH, color: col })
  if (gold) {
    const gc = '#c99a3a', zz = z + 0.03, cy = y + h * 0.58, d = w * 0.3
    KB.quad([x - d, cy, zz], [x, cy - d * 1.2, zz], [x + d, cy, zz], [x, cy + d * 1.2, zz], { kind: K.CLOTH, color: gc })
    KB.quad([x - w * 0.46, y + h * 0.9, zz], [x + w * 0.46, y + h * 0.9, zz], [x + w * 0.46, y + h * 0.95, zz], [x - w * 0.46, y + h * 0.95, zz], { kind: K.CLOTH, color: gc })
  }
}
// a window / slit quad on a round tower at angle a (local frame, origin = axis)
export function radialQuad(b, rad, a, y, w, h, st) {
  const nx = Math.cos(a), nz = Math.sin(a), rx = Math.sin(a), rz = -Math.cos(a)
  const cx = nx * rad, cz = nz * rad
  b.quad([cx - rx * w / 2, y, cz - rz * w / 2], [cx + rx * w / 2, y, cz + rz * w / 2], [cx + rx * w / 2, y + h, cz + rz * w / 2], [cx - rx * w / 2, y + h, cz - rz * w / 2], st)
}
// shingled bell roof on a lathe: base radius rr (eave), height h
// gold ribs and bands (no collision) so the cone reads as a crafted roof instead of a flat dark cone
const goldTrim = { kind: K.GOLD, color: COL.gold, collide: false }
export function bellRoof(b, x, y0, z, rr, h, st, segs = 16) {
  const P = [[rr * 1.14, y0 - 0.5], [rr * 1.0, y0 + h * 0.06], [rr * 0.78, y0 + h * 0.3], [rr * 0.5, y0 + h * 0.58], [rr * 0.22, y0 + h * 0.84], [0, y0 + h]]
  b.lathe(x, z, P, segs, st)
  const lerp = (i, t) => [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]
  const o = 0.1 + rr * 0.012
  for (const [i, t0, t1] of [[0, 0.35, 0.75], [2, 0.45, 0.6]]) {
    const a = lerp(i, t0), c = lerp(i, t1)
    b.lathe(x, z, [[a[0] + o, a[1]], [c[0] + o, c[1]]], segs, goldTrim)
  }
  const nr = rr > 2.4 ? 8 : 6
  for (let k = 0; k < nr; k++) {
    const an = (k + 0.5) / nr * PI * 2, ca = Math.cos(an), sa = Math.sin(an)
    b.tube([0, 1, 2, 3, 4].map((i) => [x + ca * (P[i][0] + o), P[i][1] + 0.05, z + sa * (P[i][0] + o)]).concat([[x, y0 + h - 0.1, z]]), 0.11 + rr * 0.025, 3, goldTrim)
  }
}
// roof with a curved (dished) ridge along local x. y = wall top, rise = ridge height above y.
export function curvedRoof(b, W, D, y, rise, sag, st, o = {}) {
  const ov = o.ov ?? 1.3, ovE = o.ovE ?? 1.1, N = o.n ?? 8
  const hd = D / 2 + ov, drop = ov * (rise / (D / 2))
  const under = o.under ?? { kind: K.WOOD, color: COL.timberD }
  const len = W + 2 * ovE
  const ry = (t) => y + rise + sag * (2 * t - 1) * (2 * t - 1)
  let pt = 0, px = -W / 2 - ovE
  for (let i = 1; i <= N; i++) {
    const t = i / N, x = -W / 2 - ovE + len * t
    const r0 = ry(pt), r1 = ry(t), e = y - drop
    b.quad([px, e, hd], [x, e, hd], [x, r1, 0], [px, r0, 0], st)
    b.quad([x, e, -hd], [px, e, -hd], [px, r0, 0], [x, r1, 0], st)
    if (!o.noUnder) {
      b.quad([px, e - 0.35, hd], [px, r0 - 0.35, 0], [x, r1 - 0.35, 0], [x, e - 0.35, hd], under)
      b.quad([x, e - 0.35, -hd], [x, r1 - 0.35, 0], [px, r0 - 0.35, 0], [px, e - 0.35, -hd], under)
    }
    pt = t; px = x
  }
  // gable ends
  const tl = ovE / len, rl = ry(tl), rr = ry(1 - tl)
  if (o.gables !== false) {
    const gs = o.gableStyle ?? { kind: K.WOOD, color: COL.timber, jitter: 0.1 }
    b.tri([-W / 2, y, -D / 2], [-W / 2, y, D / 2], [-W / 2, rl, 0], gs)
    b.tri([W / 2, y, D / 2], [W / 2, y, -D / 2], [W / 2, rr, 0], gs)
  }
  // ridge beam
  const pts = []
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([-W / 2 - ovE + len * t, ry(t) + 0.15, 0]) }
  b.tube(pts, o.ridge ? 0.62 : 0.42, 5, o.ridge ?? { kind: K.WOOD, color: COL.timberD }, { capEnd: true })
  return { left: [-W / 2 - ovE, ry(0)], right: [W / 2 + ovE, ry(1)], mid: ry(0.5) }
}

// ---------------------------------------------------------------------------------------------
// facade pieces on the local +z face of a building centred at the origin (floor at y = 0)
// ---------------------------------------------------------------------------------------------
function facade(g, len, H, z, o, r) {
  const { B, F } = g
  const n = Math.max(1, Math.round(len / (o.bay ?? 4.6))), step = len / n
  const post = { kind: K.WOOD, color: o.post, jitter: 0.1 }
  if (o.posts !== false) for (let i = 0; i <= n; i++) F.box(-len / 2 + i * step, H / 2, z + 0.1, 0.6, H, 0.45, post)
  for (const y of o.rows) {
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + (i + 0.5) * step
      if (Math.abs(x - (o.skipX ?? 1e9)) < (o.skipW ?? 0)) continue
      winGlow(F, x, y, o.ww ?? 1.1, o.wh ?? 1.7, z + 0.04, r.chance(o.lit))
    }
  }
  if (o.course != null) F.box(0, o.course, z + 0.2, len + 0.6, 0.5, 0.55, { kind: K.STONE, color: o.stone, jitter: 0.06 })
  if (o.shields != null) {
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + (i + 0.5) * step
      F.rod([x, o.shields, z + 0.05], [x, o.shields, z + 0.4], 0.85, 0.85, 8, { kind: K.SHIELD, color: r.pick(SHIELDS) }, { capTop: true })
    }
  }
}
function allFaces(g, W, D, H, o, r, skipFront = false) {
  for (let k = 0; k < 4; k++) {
    if (k === 0 && skipFront) continue
    pushAll(g, 0, 0, 0, k * PI / 2)
    facade(g, k % 2 ? D : W, H, (k % 2 ? W : D) / 2, k === 0 ? o : { ...o, skipW: 0, shields: null }, r)
    popAll(g)
  }
}
function portal(g, x, w, h, z, pal, roof) {
  const { B, F } = g
  F.box(x, h / 2, z + 0.1, w, h, 0.4, { kind: K.WOOD, color: '#1d130e' })
  for (let i = 0; i < 3; i++) F.box(x, 0.9 + i * (h - 1.2) / 2.2, z + 0.35, w - 0.2, 0.22, 0.12, { kind: K.IRON, color: '#2a2a2e' })
  for (const s of [-1, 1]) {
    F.box(x + s * (w / 2 + 0.55), h / 2 + 0.5, z + 0.5, 0.95, h + 1.0, 0.9, { kind: K.WOOD, color: pal.timber })
    F.box(x + s * (w / 2 + 0.55), h / 2 + 0.5, z + 0.98, 0.5, h + 0.5, 0.1, { kind: K.RUNE, color: '#9a7a3c', glow: 0.5 })
  }
  F.box(x, h + 0.7, z + 0.55, w + 2.6, 1.0, 1.0, { kind: K.GOLD, color: COL.gold, glow: 0.05 })
  B.box(x, 0.2, z + 1.8, w + 3, 0.4, 3.6, { kind: K.STONE, color: COL.limeD })
  B.box(x, 0.55, z + 2.6, w + 3.8, 0.3, 1.8, { kind: K.STONE, color: COL.limeD })
  if (roof) B.gableRoof(x, h + 1.6, z + 1.6, w + 3.2, 3.6, 1.8, roof, { overhang: 0.5 })
}

// ---------------------------------------------------------------------------------------------
// building archetypes. Local frame: centre of footprint, floor y = 0, facade on +z.
// ---------------------------------------------------------------------------------------------
const goldLeaf = { kind: K.SHINGLE, color: '#d9aa45', jitter: 0.04 }
const gildRidge = { kind: K.GOLD, color: COL.gold }
function roofStyle(s, r) {
  if (s.goldRoof) return goldLeaf
  const [c, kind] = s.roof
  return { kind, color: c, jitter: 0.08 }
}
const stoneSt = (s, extra) => ({ kind: s.marble ? K.MARBLE : K.STONE, color: s.wallc, jitter: 0.07, aoLow: 0.5, ...extra })
const timberSt = (s) => ({ kind: K.WOOD, color: s.pal.timber, jitter: 0.1, aoLow: 0.55 })
const trimGold = { kind: K.GOLD, color: COL.gold }

function longhall(g, s, r) {
  const { B, F } = g, { W, D, H, pal } = s
  B.box(0, 0.9, 0, W + 0.5, 1.8, D + 0.5, stoneSt(s, { color: COL.limeD }))
  B.box(0, 1.8 + (H - 1.8) / 2, 0, W, H - 1.8, D, s.stoneWalls ? stoneSt(s) : timberSt(s), { bottom: false })
  const roof = roofStyle(s, r)
  const rise = D * 0.46, sag = D * 0.13
  const info = curvedRoof(B, W, D, H, rise, sag, roof, { ov: 1.5, ovE: 1.4, n: Math.max(6, Math.round(W / 6)), ridge: s.gilt ? gildRidge : undefined })
  allFaces(g, W, D, H, { bay: 4.5, post: pal.timber, rows: [3.2], lit: s.lit, ww: 1.0, wh: 1.5, stone: COL.limeL, course: 1.9, shields: s.shields ? H - 1.4 : null, skipX: s.px, skipW: 3.5 }, r)
  portal(g, s.px, 3.2, 4.4, D / 2, pal, roof)
  const gst = { kind: K.WOOD, color: COL.timberD }
  crossedGable(F, info.left[0], info.left[1] + 0.3, 0, 1.15, gst)
  crossedGable(F, info.right[0], info.right[1] + 0.3, 0, 1.15, gst, PI)
  // smoke louvre on the ridge
  B.box(0, H + rise + 0.8, 0, 4.5, 1.6, 2.2, { kind: K.WOOD, color: COL.timberD })
  B.gableRoof(0, H + rise + 1.6, 0, 3.2, 5.2, 1.6, roof, { overhang: 0.4 })
  if (s.smith) { F.box(W * 0.28, H + rise * 0.5, -D * 0.2, 2.4, rise + 5, 2.4, { kind: K.STONE, color: '#6a6058' }); F.box(W * 0.28, H + rise + 2.6, -D * 0.2, 1.4, 0.2, 1.4, { kind: K.PLAIN, color: '#ff8a3a', glow: 2.2 }) }
  s.top = H + rise + sag; s.eave = H
}

function staveHall(g, s, r) {
  const { B, F } = g, { W, D, pal } = s
  const roof = roofStyle(s, r), wallst = { kind: K.SHINGLE, color: s.pal.timber, jitter: 0.1 }
  const h0 = 7
  B.box(0, 0.8, 0, W + 0.6, 1.6, D + 0.6, stoneSt(s, { color: COL.limeD }))
  B.box(0, 1.6 + (h0 - 1.6) / 2, 0, W, h0 - 1.6, D, timberSt(s), { bottom: false })
  // svalgang gallery ring
  const Wo = W + 5.4, Do = D + 5.4
  shedRing(B, W, D, Wo, Do, h0 - 1.6, h0 + 1.3, roof)
  const nx = Math.max(2, Math.round(Wo / 3.6)), nz = Math.max(2, Math.round(Do / 3.6))
  for (let i = 0; i <= nx; i++) for (const sz of [-1, 1]) if (!(sz === 1 && Math.abs(-Wo / 2 + i * Wo / nx) < 3.2)) F.box(-Wo / 2 + i * Wo / nx, (h0 - 1.6) / 2, sz * Do / 2, 0.45, h0 - 1.6, 0.45, { kind: K.WOOD, color: COL.timberD })
  for (let i = 1; i < nz; i++) for (const sx of [-1, 1]) F.box(sx * Wo / 2, (h0 - 1.6) / 2, -Do / 2 + i * Do / nz, 0.45, h0 - 1.6, 0.45, { kind: K.WOOD, color: COL.timberD })
  F.box(0, h0 - 1.7, Do / 2, Wo, 0.5, 0.6, { kind: K.WOOD, color: COL.timberD })
  facade(g, W, h0, D / 2 + 0.05, { post: pal.timber, rows: [2.4], lit: s.lit, ww: 1, wh: 1.3, bay: 5, skipX: 0, skipW: 3, posts: false }, r)
  portal(g, 0, 3.4, 4.2, D / 2, pal, null)
  // tiers
  let y = h0 + 1.0, w = W - 2, d = D - 2
  const gst = { kind: K.WOOD, color: COL.timberD }
  const tiers = s.tiers
  let topRidge = y
  for (let t = 0; t < tiers; t++) {
    const ht = 6.5 + (t === 0 ? 1 : 0), rise = w * 0.7
    const yb = t === 0 ? y - 1.3 : y
    B.box(0, yb + ht / 2, 0, w, ht, d, wallst, { bottom: false })
    allFaces(g, w, d, yb + ht, { post: pal.timber, rows: [yb + 1.6], lit: s.lit, ww: 0.9, wh: 1.4, bay: 5, posts: false, skipW: 0 }, r)
    F.box(0, yb + ht + 0.2, 0, w + 0.8, 0.5, d + 0.8, { kind: K.WOOD, color: COL.timberD })
    B.push(0, yb + ht, 0, PI / 2)
    const info = curvedRoof(B, d, w, 0, rise, 0.8 + t * 0.2, roof, { ov: 1.8, ovE: 1.8, n: Math.max(4, Math.round(d / 7)), ridge: s.gilt ? gildRidge : undefined })
    B.pop()
    // after yaw PI/2 local x -> world -z, so left end is +z (front)
    crossedGable(F, 0, yb + ht + info.left[1] + 0.3, d / 2 + 1.8, 1.0 - t * 0.05, gst, PI / 2)
    crossedGable(F, 0, yb + ht + info.right[1] + 0.3, -d / 2 - 1.8, 1.0 - t * 0.05, gst, PI / 2)
    topRidge = yb + ht + rise
    y = yb + ht + rise * 4.2 / w - 0.4
    w -= 4.2; d -= 4.2
    if (w < 6 || d < 6) break
  }
  y = topRidge
  // roof spire on the top ridge
  const topY = y + 0.2
  B.cylinder(0, topY - 0.5, 0, 1.9, 1.7, 3.2, 8, { kind: K.SHINGLE, color: s.pal.timber })
  bellRoof(B, 0, topY + 2.7, 0, 1.9, 7.5, roof, 8)
  finial(F, 0, topY + 10, 0, 4.5, trimGold)
  if (s.pennon) pennant(g, 0, topY + 14.3, 0, 11, 4, pal.pen)
  s.top = topY + 14; s.eave = h0
}

function roundTower(g, s, r) {
  const { B, F } = g, { R, H, pal } = s
  const stone = stoneSt(s)
  const prof = [[R * 1.55, -10], [R * 1.55, 1.2], [R * 1.34, 3.2], [R * 1.12, 8], [R * 1.02, H * 0.4], [R * 0.98, H * 0.85], [R * 0.98, H - 4.5]]
  const rAt = (y) => {
    for (let i = 0; i < prof.length - 1; i++) if (y <= prof[i + 1][1]) { const t = (y - prof[i][1]) / (prof[i + 1][1] - prof[i][1]); return prof[i][0] + (prof[i + 1][0] - prof[i][0]) * Math.max(0, t) }
    return R * 0.98
  }
  const H1 = s.timberTop ? Math.round(H * 0.66) : H
  if (s.timberTop) { prof.length = 0; prof.push([R * 1.55, -10], [R * 1.55, 1.2], [R * 1.34, 3.2], [R * 1.12, 8], [R * 1.04, H1 * 0.5], [R * 1.0, H1]) }
  B.lathe(0, 0, prof, 20, stone)
  if (s.timberTop) {
    // dark shingled timber upper stage on a corbelled ring
    B.lathe(0, 0, [[R * 1.0, H1], [R * 1.28, H1 + 1.4], [R * 1.3, H1 + 2.2], [R * 1.05, H1 + 2.4]], 20, { kind: K.WOOD, color: COL.timberD })
    B.lathe(0, 0, [[R * 1.12, H1 + 2.2], [R * 1.1, H - 4.5]], 20, { kind: K.SHINGLE, color: pal.timber, jitter: 0.1 })
    F.cylinder(0, H1 + 6, 0, R * 1.14, R * 1.14, 0.7, 20, { kind: K.WOOD, color: COL.timberD })
    for (let k = 0; k < 6; k++) {
      const a = k * PI / 3 + s.rot
      radialQuad(F, R * 1.15, a, H1 + 8, 1.2, 2.4, { kind: K.WOOD, color: '#2a1d16' })
      radialQuad(F, R * 1.17, a, H1 + 8.1, 0.8, 2.1, r.chance(s.lit + 0.3) ? { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 } : { kind: K.PLAIN, color: '#15151c' })
    }
    prof.push([R * 1.1, H - 4.5])
  }
  const nb = Math.max(2, Math.round(H1 / 24))
  for (let k = 1; k <= nb; k++) {
    const y = (H1 - 8) * k / (nb + 1) + 6
    F.cylinder(0, y, 0, rAt(y) + 0.35, rAt(y) + 0.35, 1.0, 20, { kind: K.STONE, color: COL.limeL, jitter: 0.05 })
  }
  // slit windows, spiral stagger
  const rows = Math.max(3, Math.floor(H1 / 9))
  for (let k = 0; k < rows; k++) {
    const y = 10 + k * (H1 - 22) / rows
    for (let q = 0; q < 2; q++) {
      const a = k * 1.9 + q * PI + s.rot
      const lit = r.chance(s.lit)
      radialQuad(F, rAt(y) + 0.12, a, y, 1.0, 2.6, { kind: K.WOOD, color: '#2a1d16' })
      radialQuad(F, rAt(y) + 0.2, a, y + 0.15, 0.65, 2.3, lit ? { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 } : { kind: K.PLAIN, color: '#15151c' })
    }
  }
  // gallery
  const gr = R * 1.62
  B.lathe(0, 0, [[rAt(H - 4.5), H - 4.5], [gr * 0.92, H - 3.2], [gr, H - 2.6], [gr, H - 0.2], [gr + 0.3, H]], 20, stone, { capTop: true })
  B.cylinder(0, H, 0, gr, gr, 1.2, 20, stone, { capTop: false })
  const nm = 10
  for (let i = 0; i < nm; i++) {
    const a = (i / nm) * PI * 2
    B.push(Math.cos(a) * gr, H + 1.2, Math.sin(a) * gr, -a)
    B.box(0, 0.9, 0, 1.5, 1.8, 2.0, stone)
    B.pop()
  }
  // belfry
  const hb = 5.5 + R * 0.55, rb = R * 0.8
  B.cylinder(0, H, 0, rb, rb, hb, 16, { kind: K.WOOD, color: pal.timber, jitter: 0.1 }, { capTop: true })
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + 0.2
    radialQuad(F, rb + 0.1, a, H + 1.6, 1.4, hb - 3, { kind: K.WOOD, color: '#241812' })
    radialQuad(F, rb + 0.16, a, H + 1.9, 1.0, hb - 3.6, { kind: K.PLAIN, color: '#ffb35c', glow: s.beacon ? 2 : 1.2 })
  }
  F.cylinder(0, H + hb - 1.2, 0, rb + 0.3, rb + 0.3, 0.9, 16, { kind: K.GOLD, color: COL.gold })
  const roofSt = s.roofSt
  const dst = { kind: K.WOOD, color: COL.timberD }
  // tiered stave-style roofs: wide flared lower roof with dragon heads, small drum, upper cone
  const rr1 = gr * 1.0, h1 = R * 0.75 + 3, rTop = rr1 * 0.4
  const y1 = H + hb + 0.4
  F.cylinder(0, H + hb - 0.2, 0, gr * 1.0, gr * 1.0, 0.6, 16, dst)
  B.lathe(0, 0, [[rr1 * 1.24, y1 + 0.9], [rr1 * 1.13, y1], [rr1 * 0.95, y1 + h1 * 0.12], [rr1 * 0.75, y1 + h1 * 0.45], [rTop * 1.15, y1 + h1 * 0.9], [rTop, y1 + h1]], 16, roofSt, { capTop: true })
  F.cylinder(0, y1 - 0.1, 0, rr1 * 1.2, rr1 * 1.2, 0.1, 16, dst, { capBottom: true, capTop: false })
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2 + s.rot * 0.2 + 0.4
    F.push(Math.cos(a) * rr1 * 0.98, y1 + 0.2, Math.sin(a) * rr1 * 0.98, PI / 2 - a)
    dragonHead(F, 0.8 + R * 0.04, { kind: K.WOOD, color: '#5a3e2a' })
    F.pop()
  }
  const hd2 = 3.2 + R * 0.3
  B.cylinder(0, y1 + h1, 0, rTop, rTop, hd2, 10, { kind: K.WOOD, color: pal.timber, jitter: 0.1 }, { capTop: true })
  F.cylinder(0, y1 + h1 + 0.6, 0, rTop + 0.15, rTop + 0.15, hd2 - 1.6, 10, { kind: K.RUNE, color: '#9a7a3c', glow: 0.9 })
  const y2 = y1 + h1 + hd2, h2 = R * 0.9 + 4, rr2 = rTop * 1.7
  bellRoof(B, 0, y2, 0, rr2, h2, roofSt, 12)
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2 + s.rot * 0.2 + 1.1
    F.push(Math.cos(a) * rr2 * 0.85, y2 + 0.2, Math.sin(a) * rr2 * 0.85, PI / 2 - a)
    dragonHead(F, 0.55 + R * 0.02, { kind: K.WOOD, color: '#5a3e2a' })
    F.pop()
  }
  finial(F, 0, y2 + h2 - 0.3, 0, 4.5 + R * 0.3, trimGold)
  if (s.pennon) pennant(g, 0, y2 + h2 + 4.2 + R * 0.3, 0, 12 + R * 0.5, 4.2, pal.pen)
  const rh = y2 + h2 - (H + hb)
  // hanging banners
  const nbn = r.int(1, 3)
  for (let i = 0; i < nbn; i++) {
    const a = r.range(0, PI * 2), yb = H - r.range(14, 24)
    pushAll(g, 0, 0, 0, PI / 2 - a)
    banner(g, 0, yb, rAt(yb) + 0.9, 3.0, 12, r.pick(pal.ban), r.chance(pal.gold + 0.3))
    popAll(g)
  }
  s.top = H + hb + rh + 5 + R * 0.3
}

// four-sided frustum roof with flat faces (wLo at y, wHi at y + h), outward-facing quads
function frustum(b, y, wLo, wHi, h, st) {
  const a = wLo / 2, c = wHi / 2, t = y + h
  b.quad([-a, y, a], [a, y, a], [c, t, c], [-c, t, c], st)
  b.quad([a, y, -a], [-a, y, -a], [-c, t, -c], [c, t, -c], st)
  b.quad([a, y, a], [a, y, -a], [c, t, -c], [c, t, c], st)
  b.quad([-a, y, -a], [-a, y, a], [-c, t, c], [-c, t, -c], st)
}
// square stave-stone watch tower: battered masonry shaft, corbelled timber hoarding, kicked-eave roof with
// dragon heads, then a small lantern stage under a spire. (Borgund / Heddal silhouette, not a pagoda.)
function squareTower(g, s, r) {
  const { B, F } = g, { hw, H, pal } = s
  const stone = stoneSt(s), dark = { kind: K.WOOD, color: COL.timberD }, tim = { kind: K.SHINGLE, color: pal.timber, jitter: 0.1 }
  const W = hw * 2
  B.box(0, 1.1, 0, W + 3.4, 2.2, W + 3.4, stoneSt(s, { color: COL.limeD }))
  B.box(0, 3.0, 0, W + 1.8, 1.6, W + 1.8, stoneSt(s, { color: COL.limeD }))
  B.box(0, 3.8 + (H - 3.8) / 2, 0, W, H - 3.8, W, stone, { bottom: false })
  const nc = Math.max(2, Math.round(H / 22))
  for (let k = 1; k <= nc; k++) F.box(0, 3.8 + (H - 8) * k / (nc + 1), 0, W + 1.0, 0.9, W + 1.0, { kind: K.STONE, color: COL.limeL, jitter: 0.05 })
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.box(sx * (hw + 0.1), 3.8 + (H - 12) / 2, sz * (hw + 0.1), 1.8, H - 12, 1.8, stoneSt(s, { color: COL.limeL }))
    F.box(sx * (hw + 0.1), H - 8.5, sz * (hw + 0.1), 2.3, 1.0, 2.3, trimGold)
  }
  const rows = Math.max(2, Math.floor((H - 14) / 11))
  for (let k = 0; k < 4; k++) {
    pushAll(g, 0, 0, 0, k * PI / 2)
    for (let q = 0; q < rows; q++) {
      const y = 11 + q * (H - 24) / Math.max(1, rows - 1 || 1)
      winGlow(F, 0, y, 1.1, 3.0, hw + 0.04, r.chance(s.lit))
      if (hw > 8) for (const sx of [-1, 1]) winGlow(F, sx * hw * 0.5, y + 1.5, 0.9, 2.4, hw + 0.04, r.chance(s.lit))
    }
    if (k === 0) { F.box(0, 2.2 + 3.1, hw + 0.2, 3.4, 6.2, 0.5, { kind: K.WOOD, color: '#1d130e' }); F.box(0, 5.5, hw + 0.4, 4.2, 0.7, 0.8, trimGold) }
    if (r.chance(0.5)) banner(g, 0, H - 30, hw + 0.8, 2.6, 11, r.pick(pal.ban), r.chance(pal.gold + 0.3))
    popAll(g)
  }
  // corbelled timber hoarding
  const hs = 9, Wt = W + 3.2
  B.box(0, H + 0.6, 0, W + 4.4, 1.2, W + 4.4, dark)
  F.box(0, H + 1.3, 0, W + 3.9, 0.5, W + 3.9, stone)
  B.box(0, H + 1.2 + hs / 2, 0, Wt, hs, Wt, tim, { bottom: false })
  for (let k = 0; k < 4; k++) {
    pushAll(g, 0, 0, 0, k * PI / 2)
    const nw = Math.max(2, Math.round(Wt / 5))
    for (let i = 0; i < nw; i++) {
      const x = -Wt / 2 + (i + 0.5) * Wt / nw
      winGlow(F, x, H + 4.2, 1.2, 3.8, Wt / 2 + 0.04, r.chance(s.lit + 0.25), 1.5)
    }
    for (let i = 0; i <= nw; i++) F.box(-Wt / 2 + i * Wt / nw, H + 1.2 + hs / 2, Wt / 2 + 0.1, 0.55, hs, 0.5, dark)
    popAll(g)
  }
  F.box(0, H + 1.2 + hs + 0.4, 0, Wt + 1.0, 0.8, Wt + 1.0, trimGold)
  // kicked-eave roof: shallow flare then steep spire
  const yr = H + 1.2 + hs + 0.8, we = Wt + 4.6, wm = Wt * 0.62, h1 = Wt * 0.3, h2 = Wt * 0.95
  B.box(0, yr - 0.2, 0, we, 0.5, we, dark)
  frustum(B, yr, we, wm, h1, s.roofSt)
  frustum(B, yr + h1, wm, wm * 0.34, h2 * 0.5, s.roofSt)
  for (let k = 0; k < 4; k++) {
    const a = PI / 4 + k * PI / 2
    F.push(Math.cos(a) * we * 0.7, yr + 0.3, Math.sin(a) * we * 0.7, PI / 2 - a)
    dragonHead(F, 1.0 + hw * 0.08, dark)
    F.pop()
  }
  // lantern stage and needle roof
  const yl = yr + h1 + h2 * 0.5 - 0.5, wl = wm * 0.34 * 1.4
  B.box(0, yl + 2.2, 0, wl, 4.4, wl, tim)
  for (let k = 0; k < 4; k++) { pushAll(g, 0, 0, 0, k * PI / 2); winGlow(F, 0, yl + 0.9, 1.2, 2.4, wl / 2 + 0.04, true, s.beacon ? 2 : 1.4); popAll(g) }
  frustum(B, yl + 4.4, wl * 1.5, 0.05, wl * 2.0, s.roofSt)
  finial(F, 0, yl + 4.4 + wl * 2.0 - 0.4, 0, 4.0 + hw * 0.25, trimGold)
  if (s.pennon) pennant(g, 0, yl + 4.4 + wl * 2.0 + 3.6 + hw * 0.25, 0, 11, 4, pal.pen)
  for (const [y0, wa, wb, hh] of [[yr, we, wm, h1], [yr + h1, wm, wm * 0.34, h2 * 0.5], [yl + 4.4, wl * 1.5, 0.05, wl * 2.0]]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) F.tube([[sx * wa / 2 * 1.01, y0, sz * wa / 2 * 1.01], [sx * wb / 2 * 1.01, y0 + hh, sz * wb / 2 * 1.01]], 0.3, 4, goldTrim)
  }
  s.eave = H + 1.2 + hs; s.top = yl + 4.4 + wl * 2.0 + 4 + hw * 0.25
}

function shedRing(B, W, D, Wo, Do, yo, yi, style) {
  for (let k = 0; k < 4; k++) {
    B.push(0, 0, 0, k * PI / 2)
    const L = k % 2 ? Do : Wo, T = k % 2 ? Wo : Do, Li = k % 2 ? D : W, Ti = k % 2 ? W : D
    B.quad([-L / 2, yo, T / 2], [L / 2, yo, T / 2], [Li / 2, yi, Ti / 2], [-Li / 2, yi, Ti / 2], style)
    B.pop()
  }
}

function keep(g, s, r) {
  const { B, F } = g, { H, pal } = s
  const roof = roofStyle(s, r)
  const tall = H > 40
  const h1 = tall ? Math.round(H * 0.56) : H
  const W = s.W, D = s.D
  const W2 = tall ? W * 0.76 : W, D2 = tall ? D * 0.76 : D
  const stone = stoneSt(s)
  B.box(0, 1.5, 0, W + 2.6, 3, D + 2.6, stoneSt(s, { color: COL.limeD }))
  B.box(0, h1 / 2, 0, W, h1, D, stone)
  const rows = (a, b) => { const o = []; for (let y = a; y < b; y += 13) o.push(y); return o }
  allFaces(g, W, D, h1, { post: s.wallc, posts: false, rows: rows(8, h1 - 6), lit: s.lit, ww: 1.5, wh: 3.0, bay: 7, course: 5, stone: COL.limeL, skipX: 0, skipW: 3 }, r, false)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    F.box(sx * (W / 2), h1 / 2, sz * (D / 2), 3.0, h1, 3.0, { kind: K.STONE, color: COL.limeL, jitter: 0.05 })
    F.box(sx * (W / 2), h1 + 0.4, sz * (D / 2), 3.8, 0.8, 3.8, trimGold)
  }
  portal(g, 0, 3.8, 5.4, D / 2, pal, roof)
  let top = h1
  if (tall) {
    // timber gallery ring on a shed roof between the two stages
    F.box(0, h1 + 0.4, 0, W + 4, 0.8, D + 4, { kind: K.WOOD, color: COL.timberD })
    shedRing(B, W2 + 1, D2 + 1, W + 4.4, D + 4.4, h1 + 0.4, h1 + 5.5, roof)
    B.box(0, h1 + 2.8 + (H - h1) / 2, 0, W2, H - h1 - 2.8, D2, stone, { bottom: false })
    B.box(0, h1 + 3, 0, W2 + 0.4, 6, D2 + 0.4, stone)
    allFaces(g, W2, D2, H, { post: s.wallc, posts: false, rows: rows(h1 + 8, H - 6), lit: s.lit, ww: 1.4, wh: 2.8, bay: 6.5, skipW: 0 }, r)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) F.box(sx * (W2 / 2), (h1 + 6 + H) / 2, sz * (D2 / 2), 2.4, H - h1 - 6, 2.4, { kind: K.STONE, color: COL.limeL, jitter: 0.05 })
    top = H
  }
  const Wt = W2, Dt = D2
  // timber hoarding
  B.box(0, top + 2.2, 0, Wt + 3, 4.4, Dt + 3, { kind: K.WOOD, color: pal.timber, jitter: 0.1 })
  F.box(0, top + 0.1, 0, Wt + 3.6, 0.8, Dt + 3.6, { kind: K.WOOD, color: COL.timberD })
  for (let k = 0; k < 4; k++) {
    pushAll(g, 0, 0, 0, k * PI / 2)
    const L = k % 2 ? Dt : Wt, T = (k % 2 ? Wt : Dt) / 2 + 1.55
    const n = Math.max(2, Math.round(L / 5.5))
    for (let i = 0; i < n; i++) winGlow(F, -L / 2 + (i + 0.5) * L / n, top + 1.2, 1.4, 1.8, T + 0.02, r.chance(s.lit + 0.2))
    popAll(g)
  }
  const rise = Wt * 0.55
  B.hipRoof(0, top + 4.4, 0, Wt + 3, Dt + 3, rise, roof, { overhang: 1.6, ridge: Math.max(1, (Dt - Wt) / 2 + Wt * 0.18) })
  if (s.gilt) {
    const rg = Math.max(1, (Dt - Wt) / 2 + Wt * 0.18)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) F.tube([[sx * (Wt / 2 + 3.1), top + 3.7, sz * (Dt / 2 + 3.1)], [0, top + 4.5 + rise, sz * rg]], 0.4, 4, gildRidge)
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (Wt / 2 + 0.4), z = sz * (Dt / 2 + 0.4)
    B.cylinder(x, top - 4, z, 3.0, 2.8, 11, 10, stone, { capTop: true })
    B.hipRoof(x, top + 7, z, 6.2, 6.2, 5.5, roof, { overhang: 1.0 })
    finial(F, x, top + 12.2, z, 3.2, trimGold)
  }
  const bn = r.pick(pal.ban)
  for (const sx of [-1, 1]) banner(g, sx * W * 0.3, 7, D / 2 + 0.3, 3.4, Math.min(16, h1 * 0.5), bn, true)
  finial(F, 0, top + 4.4 + rise - 0.5, 0, 5.5, trimGold)
  pennant(g, 0, top + 4.4 + rise + 5, 0, 15, 5, pal.pen)
  s.top = top + 4.4 + rise; s.eave = top
}

function colonnade(g, s, r) {
  const { B, F } = g, { W, D, pal } = s
  const H = s.H, roof = roofStyle(s, r)
  for (let i = 0; i < 3; i++) B.box(0, 0.4 + i * 0.5, 0, W + 4 - i * 1.6, 0.8 + i * 0.0, D + 4 - i * 1.6, stoneSt(s, { color: COL.limeD }), { bottom: i === 0 })
  B.box(0, 1.5 + H / 2, 0, W - 7, H, D - 7, s.marble ? stoneSt(s) : { kind: K.PAINT, color: s.wallc, jitter: 0.06 })
  const y0 = 1.5
  const pil = (x, z) => {
    B.cylinder(x, y0, z, 0.85, 0.65, H, 9, { kind: K.WOOD, color: pal.timber, jitter: 0.12 })
    F.cylinder(x, y0 + 4.5, z, 0.74, 0.74, 0.7, 9, { kind: K.RUNE, color: '#9a7a3c', glow: 0.7 })
    F.cylinder(x, y0, z, 1.05, 1.05, 0.8, 9, { kind: K.STONE, color: COL.limeL })
    F.box(x, y0 + H + 0.35, z, 2.0, 0.7, 2.0, trimGold)
  }
  const nx = Math.max(3, Math.round((W - 3) / 5)), nz = Math.max(3, Math.round((D - 3) / 5))
  for (let i = 0; i <= nx; i++) for (const sz of [-1, 1]) pil(-W / 2 + 1.5 + i * (W - 3) / nx, sz * (D / 2 - 1.5))
  for (let i = 1; i < nz; i++) for (const sx of [-1, 1]) pil(sx * (W / 2 - 1.5), -D / 2 + 1.5 + i * (D - 3) / nz)
  const yb = y0 + H + 0.7
  B.box(0, yb + 0.5, D / 2 - 1.5, W - 1, 1.0, 1.6, { kind: K.WOOD, color: COL.timberD })
  B.box(0, yb + 0.5, -D / 2 + 1.5, W - 1, 1.0, 1.6, { kind: K.WOOD, color: COL.timberD })
  B.box(W / 2 - 1.5, yb + 0.5, 0, 1.6, 1.0, D - 3, { kind: K.WOOD, color: COL.timberD })
  B.box(-W / 2 + 1.5, yb + 0.5, 0, 1.6, 1.0, D - 3, { kind: K.WOOD, color: COL.timberD })
  F.box(0, yb + 1.15, D / 2 - 1.2, W - 0.5, 0.3, 0.5, trimGold)
  const rise = D * 0.3, sag = 1.2
  const info = curvedRoof(B, W - 2, D - 2, yb + 1, rise, sag, roof, { ov: 1.6, ovE: 1.4, n: Math.max(5, Math.round(W / 7)) })
  const gst = { kind: K.WOOD, color: COL.timberD }
  crossedGable(F, info.left[0], info.left[1] + 0.3, 0, 1.1, gst)
  crossedGable(F, info.right[0], info.right[1] + 0.3, 0, 1.1, gst, PI)
  for (const sx of [-1, 1]) banner(g, sx * W * 0.22, y0 + 2, D / 2 - 3.6, 2.6, 9, r.pick(pal.ban), true)
  facade(g, W - 7, H - 3, D / 2 - 3.5, { post: pal.timber, rows: [y0 + 3], lit: s.lit, ww: 1.2, wh: 2.4, bay: 6, posts: false }, r)
  s.top = yb + 1 + rise + sag; s.eave = yb
}

function arcade(g, s, r) {
  const { B, F, K: KB } = g, { W, pal } = s
  const H = 7.5, roof = roofStyle(s, r)
  const Dt = s.D
  const D = Dt - 7.5
  pushAll(g, 0, 0, -3.75, 0)
  B.box(0, 0.5, 0, W + 0.4, 1, D + 0.4, stoneSt(s, { color: COL.limeD }))
  B.box(0, 1 + (H - 1) / 2, 0, W, H - 1, D, s.stoneWalls ? stoneSt(s) : timberSt(s), { bottom: false })
  const info = curvedRoof(B, W, D, H, D * 0.38, D * 0.08, roof, { ov: 1.2, ovE: 1.2, n: Math.max(5, Math.round(W / 6)) })
  const gst = { kind: K.WOOD, color: COL.timberD }
  crossedGable(F, info.left[0], info.left[1] + 0.3, 0, 0.9, gst)
  crossedGable(F, info.right[0], info.right[1] + 0.3, 0, 0.9, gst, PI)
  // front colonnade + lean-to roof
  const z0 = D / 2 + 3.6, n = Math.max(3, Math.round(W / 4.4))
  for (let i = 0; i <= n; i++) {
    const x = -W / 2 + i * W / n
    B.cylinder(x, 0, z0, 0.42, 0.38, 5.2, 7, { kind: K.WOOD, color: pal.timber, jitter: 0.12 }, { capTop: true })
    F.box(x, 5.4, z0, 0.9, 0.35, 0.9, trimGold)
    F.beam([x, 4.2, z0], [x, 5.2, z0 - 1.5], 0.3, 0.3, { kind: K.WOOD, color: COL.timberD })
  }
  B.box(0, 5.55, z0, W + 0.6, 0.5, 0.8, { kind: K.WOOD, color: COL.timberD })
  B.quad([-W / 2 - 0.4, 5.9, z0 + 0.9], [W / 2 + 0.4, 5.9, z0 + 0.9], [W / 2 + 0.4, 7.2, D / 2], [-W / 2 - 0.4, 7.2, D / 2], roof)
  // awnings between posts
  for (let i = 0; i < n; i++) if (r.chance(0.6)) {
    const x0 = -W / 2 + i * W / n, x1 = x0 + W / n
    const c = r.pick(['#8e3b24', '#d8c9a4', '#2d4a6b', '#c9a14a'])
    KB.quad([x0 + 0.2, 4.0, z0 + 0.1], [x1 - 0.2, 4.0, z0 + 0.1], [x1 - 0.2, 4.9, D / 2 + 0.3], [x0 + 0.2, 4.9, D / 2 + 0.3], { kind: K.CLOTH, color: c })
    // wares glow
    if (r.chance(0.5)) F.box((x0 + x1) / 2, 0.9, D / 2 + 1.2, 1.8, 1.8, 0.9, { kind: K.WOOD, color: '#6a4a30', jitter: 0.2 })
  }
  allFaces(g, W, D, H, { post: pal.timber, rows: [4.2], lit: s.lit, ww: 1.0, wh: 1.2, bay: 4.4, skipW: 0, posts: false }, r, true)
  portal(g, r.range(-W * 0.2, W * 0.2), 2.8, 3.6, D / 2, pal, null)
  popAll(g)
  s.top = H + D * 0.46; s.eave = H
}

function house(g, s, r) {
  const { B, F } = g, { W, D, H, pal } = s
  const roof = roofStyle(s, r)
  B.box(0, 0.6, 0, W + 0.4, 1.2, D + 0.4, stoneSt(s, { color: COL.limeD }))
  B.box(0, 1.2 + (H - 1.2) / 2, 0, W, H - 1.2, D, s.stoneWalls ? stoneSt(s) : timberSt(s), { bottom: false })
  const rise = D * 0.5
  const info = curvedRoof(B, W, D, H, rise, rise * 0.1, roof, { ov: 1.1, ovE: 0.9, n: 4, noUnder: roof.kind === K.TURF })
  allFaces(g, W, D, H, { post: pal.timber, rows: [2.2], lit: s.lit, ww: 0.9, wh: 1.2, bay: 4, skipX: 0, skipW: 1.8, posts: false }, r)
  portal(g, 0, 2.2, 3.1, D / 2, pal, null)
  if (r.chance(0.5)) { F.box(-W * 0.3, H + rise * 0.7, -D * 0.1, 1.3, rise + 2.4, 1.3, { kind: K.STONE, color: '#6a6058' }) }
  if (r.chance(0.35)) crossedGable(F, info.right[0], info.right[1] + 0.2, 0, 0.6, { kind: K.WOOD, color: COL.timberD }, PI)
  s.top = H + rise * 1.1; s.eave = H
}

function terrace(g, s, r) {
  const { B, F } = g, { W, D, pal } = s
  for (let i = 0; i < 3; i++) {
    const w = W - i * 7, d = D - i * 5
    B.box(0, 0.9 + i * 1.8, 0, w, 1.8, d, stoneSt(s, { color: i ? COL.limeL : COL.limeD }), { bottom: i === 0 })
    const sw = Math.min(12, w * 0.4), tread = i === 0 ? 0.9 : 0.6
    for (let k = 0; k < 4; k++) B.box(0, i * 1.8 + (k + 1) * 0.45 / 2, d / 2 + (3.5 - k) * tread, sw, (k + 1) * 0.45, tread, stoneSt(s, { color: COL.limeL }))
    for (const sx of [-1, 1]) F.box(sx * (w / 2 - 0.4), i * 1.8 + 2.3, d / 2 - 0.4, 0.8, 1.0, 0.8, trimGold)
  }
  const yt = 5.4, pw = W - 18, pd = D - 14
  const nc = Math.max(4, Math.round(pw / 5))
  for (let i = 0; i < nc; i++) for (const sz of [-1, 1]) {
    const x = -pw / 2 + i * pw / (nc - 1), z = sz * pd / 2
    B.cylinder(x, yt, z, 0.7, 0.6, 9, 8, { kind: K.WOOD, color: pal.timber, jitter: 0.1 })
    F.box(x, yt + 9.3, z, 1.6, 0.6, 1.6, trimGold)
  }
  B.box(0, yt + 10.2, 0, pw + 2.4, 1.2, pd + 2.4, { kind: K.WOOD, color: COL.timberD })
  const roof = roofStyle(s, r)
  const info = curvedRoof(B, pw + 1.5, pd + 1.5, yt + 10.8, 6.5, 1.0, roof, { ov: 1.4, n: 5 })
  const gst = { kind: K.WOOD, color: COL.timberD }
  crossedGable(F, info.left[0], info.left[1] + 0.2, 0, 1.0, gst)
  crossedGable(F, info.right[0], info.right[1] + 0.2, 0, 1.0, gst, PI)
  F.sphere(0, yt + 1.4, 0, 1.0, 1.0, 1.0, 6, 5, { kind: K.PLAIN, color: '#ff9a40', glow: 2.2 })
  s.top = yt + 10.8 + 8; s.eave = yt + 10
}

// ---------------------------------------------------------------------------------------------
// statues, fountains, squares, lamp posts
// ---------------------------------------------------------------------------------------------
function statue(g, x, y, z, yaw, kind, r) {
  const { B, F } = g
  pushAll(g, x, y, z, yaw)
  const mar = { kind: K.MARBLE, color: '#e9dfcc', jitter: 0.03 }, gold = trimGold
  for (let i = 0; i < 3; i++) B.box(0, 0.5 + i * 1.0, 0, 9 - i * 1.6, 1.0, 9 - i * 1.6, { kind: K.STONE, color: COL.limeL, aoLow: 0.5 })
  B.box(0, 5.2, 0, 4.2, 4.4, 4.2, { kind: K.STONE, color: COL.limeD, aoLow: 0.6 })
  F.box(0, 5.5, 2.12, 2.4, 1.6, 0.1, { kind: K.RUNE, color: '#9a7a3c', glow: 0.6 })
  const y0 = 7.4
  B.lathe(0, 0, [[1.9, y0], [1.7, y0 + 3], [1.55, y0 + 6], [1.9, y0 + 8.4], [2.3, y0 + 9.6], [1.4, y0 + 10.6]], 10, mar)
  B.sphere(0, y0 + 11.7, 0, 0.95, 1.1, 0.95, 8, 6, mar)
  const arm = (a, b) => B.rod(a, b, 0.4, 0.34, 6, mar)
  if (kind === 'thor') {
    B.cylinder(0, y0 + 12.3, 0, 1.05, 0.5, 1.2, 8, gold, { capTop: true })
    arm([1.9, y0 + 9, 0], [3.4, y0 + 12.4, 0.6])
    B.box(3.4, y0 + 14.6, 0.6, 1.8, 1.4, 1.2, gold)
    B.rod([3.4, y0 + 11.2, 0.6], [3.4, y0 + 14.6, 0.6], 0.17, 0.17, 5, { kind: K.WOOD, color: COL.timberD })
    arm([-1.9, y0 + 9, 0], [-2.4, y0 + 7, 1.2])
    B.box(0, y0 + 9.4, -2.0, 4.6, 6.4, 0.2, { kind: K.CLOTH, color: COL.ochre })
  } else if (kind === 'odin') {
    B.lathe(0, 0, [[1.8, y0 + 12.0], [1.5, y0 + 12.5], [0.2, y0 + 14.5]], 8, { kind: K.PAINT, color: '#2d4a6b' })
    arm([2.0, y0 + 9, 0], [3.0, y0 + 8, 1.0])
    B.rod([3.0, y0 - 1, 1.0], [3.0, y0 + 17.5, 1.0], 0.15, 0.1, 5, { kind: K.WOOD, color: COL.timberD })
    B.cylinder(3.0, y0 + 17.5, 1.0, 0.35, 0.0, 1.8, 5, gold)
    arm([-2.0, y0 + 9, 0], [-3.0, y0 + 10.4, 0.8])
    B.sphere(-3.1, y0 + 11.1, 0.8, 0.45, 0.35, 0.6, 6, 5, { kind: K.IRON, color: '#222226' }) // raven
    B.box(0, y0 + 9.5, -1.9, 4.0, 7.0, 0.2, { kind: K.CLOTH, color: '#2d4a6b' })
  } else {
    // shieldmaiden / valkyrie with spear and round shield, winged helm
    B.cylinder(0, y0 + 12.4, 0, 1.0, 0.4, 1.0, 8, gold, { capTop: true })
    B.box(1.2, y0 + 13.4, 0, 0.15, 1.6, 1.4, gold); B.box(-1.2, y0 + 13.4, 0, 0.15, 1.6, 1.4, gold)
    arm([1.9, y0 + 9, 0], [2.6, y0 + 8.6, 1.2]); B.rod([2.6, y0 - 1, 1.2], [2.6, y0 + 16, 1.2], 0.15, 0.1, 5, { kind: K.WOOD, color: COL.timberD })
    arm([-1.9, y0 + 9, 0], [-2.7, y0 + 8.4, 1.0])
    B.rod([-2.9, y0 + 8.4, 1.0], [-3.2, y0 + 8.4, 1.15], 1.9, 1.9, 12, { kind: K.SHIELD, color: r.pick(SHIELDS) }, { capTop: true })
  }
  popAll(g)
}

function fountain(g, x, y, z) {
  const { B, F } = g
  pushAll(g, x, y, z, 0)
  const st = { kind: K.MARBLE, color: '#ddd2bd', aoLow: 0.5 }
  B.cylinder(0, -2, 0, 9.4, 9.0, 3.6, 16, st, { capTop: true })
  F.cylinder(0, 1.55, 0, 8.4, 8.4, 0.05, 16, { kind: K.PLAIN, color: '#6fb6c2', glow: 0.25, rough: 0.1, collide: false }, { capTop: true })
  B.lathe(0, 0, [[1.4, 1.5], [1.0, 4], [0.9, 7], [3.6, 8.2], [4.4, 9.0], [3.6, 9.4], [0.2, 9.0]], 12, st)
  B.lathe(0, 0, [[0.6, 9], [0.5, 12], [2.0, 12.8], [2.4, 13.5], [0.2, 13.6]], 10, st)
  F.rod([0, 13.4, 0], [0, 16.2, 0], 0.4, 0.15, 6, { kind: K.GOLD, color: COL.gold })
  F.cylinder(0, 13.4, 0, 0.2, 0.05, 2.8, 6, { kind: K.PLAIN, color: '#a9e0ea', glow: 0.5 })
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2
    F.rod([Math.cos(a) * 4.0, 9.2, Math.sin(a) * 4.0], [Math.cos(a) * 6.4, 6.4, Math.sin(a) * 6.4], 0.12, 0.08, 4, { kind: K.PLAIN, color: '#a9e0ea', glow: 0.4 })
  }
  popAll(g)
}

// district-coloured plaza paving: concentric rings, marble spokes and planted beds. Flat, thin, non-colliding.
const SQCOL = { noble: ['#e4dac4', '#35597a', ['#6a9a3a', '#c9a14a']], thrud: ['#cdb09a', '#9a3224', ['#a8421f', '#9a6a22']], west: ['#cfc5aa', '#3f5f85', ['#5f8a2f', '#7a9a34']], craft: ['#b3aa9b', '#c9742a', ['#7a8a3a', '#9a6a22']], market: ['#e2d3b4', '#7a2f6a', ['#6a9a3a', '#a8421f']], mid: ['#d5c8ae', '#2d5f8f', ['#5f8a2f', '#9a6a22']] }
function paving(g, x, gh, z, rad, dn, rr) {
  const { F, K: KB } = g, [base, acc, leaves] = SQCOL[dn]
  const disc = (r, h, st) => F.cylinder(x, gh + 0.3, z, r, r, h, 24, st, { capTop: true, capBottom: false })
  disc(rad - 4.6, 0.08, { kind: K.STONE, color: base })
  disc(rad - 6.2, 0.11, { kind: K.MARBLE, color: '#ece3d0' })
  disc(rad - 7.8, 0.14, { kind: K.STONE, color: acc })
  disc(rad - 8.8, 0.17, { kind: K.MARBLE, color: '#e4dac4' })
  const y = gh + 0.5
  for (let k = 0; k < 8; k++) {
    const a = k * PI / 4, ux = Math.cos(a), uz = Math.sin(a), px = -uz * 0.7, pz = ux * 0.7
    const r0 = 9, r1 = rad - 4.8
    F.quad([x + ux * r0 - px, y, z + uz * r0 - pz], [x + ux * r1 - px, y, z + uz * r1 - pz], [x + ux * r1 + px, y, z + uz * r1 + pz], [x + ux * r0 + px, y, z + uz * r0 + pz], { kind: K.MARBLE, color: '#efe6d2' })
    F.quad([x + ux * r0 + px, y, z + uz * r0 + pz], [x + ux * r1 + px, y, z + uz * r1 + pz], [x + ux * r1 - px, y, z + uz * r1 - pz], [x + ux * r0 - px, y, z + uz * r0 - pz], { kind: K.MARBLE, color: '#efe6d2' })
    const b = a + PI / 8, bx = x + Math.cos(b) * rad * 0.62, bz = z + Math.sin(b) * rad * 0.62
    F.cylinder(bx, gh + 0.3, bz, 2.7, 2.7, 0.9, 10, { kind: K.STONE, color: COL.limeL }, { capTop: true, capBottom: false })
    F.cylinder(bx, gh + 0.3, bz, 2.3, 2.3, 1.05, 10, { kind: K.TURF, color: '#5f7a2f' }, { capTop: true, capBottom: false })
    F.rod([bx, gh + 1.3, bz], [bx, gh + 4.4, bz], 0.28, 0.2, 5, { kind: K.WOOD, color: COL.timberD })
    KB.sphere(bx, gh + 5.8, bz, 1.9, 1.7, 1.9, 8, 6, { kind: K.LEAF, color: leaves[rr.next() < 0.7 ? 0 : 1], jitter: 0.1 })
  }
}

function carvedPillar(g, x, y, z, h) {
  const { B, F } = g
  B.cylinder(x, y, z, 1.7, 1.2, h, 10, { kind: K.WOOD, color: COL.timber, jitter: 0.1 })
  for (let k = 0; k < 6; k++) F.cylinder(x, y + 3 + k * (h - 7) / 5, z, 1.35, 1.35, 0.9, 10, { kind: K.RUNE, color: '#9a7a3c', glow: 0.8 })
  F.cylinder(x, y, z, 2.2, 2.2, 1.2, 10, { kind: K.STONE, color: COL.limeL })
  F.sphere(x, y + h + 0.6, z, 1.4, 1.2, 1.4, 8, 6, trimGold)
}

function lampPost(g, x, y, z) {
  const { B, F } = g
  F.cylinder(x, y, z, 0.38, 0.28, 5.2, 6, { kind: K.WOOD, color: COL.timberD })
  F.cylinder(x, y, z, 0.6, 0.5, 0.9, 6, { kind: K.STONE, color: COL.limeD })
  F.cylinder(x, y + 5.0, z, 0.9, 0.45, 0.7, 7, { kind: K.IRON, color: '#2a2a2e' }, { capTop: true })
  F.sphere(x, y + 5.68, z, 0.62, 0.3, 0.62, 6, 4, { kind: K.PLAIN, color: '#ff9a40', glow: 2.4 })
  F.flame(x, y + 5.7, z, 0.42)
}

// ---------------------------------------------------------------------------------------------
// placement
// ---------------------------------------------------------------------------------------------
class Grid {
  constructor(cell = 48) { this.cell = cell; this.map = new Map(); this.all = [] }
  key(ix, iz) { return ix * 7919 + iz * 104729 }
  add(o) {
    this.all.push(o)
    const c = this.cell, e = Math.hypot(o.hw, o.hd)
    for (let ix = Math.floor((o.x - e) / c); ix <= Math.floor((o.x + e) / c); ix++) for (let iz = Math.floor((o.z - e) / c); iz <= Math.floor((o.z + e) / c); iz++) {
      const k = this.key(ix, iz); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(o)
    }
  }
  near(x, z, rad, fn) {
    const c = this.cell
    for (let ix = Math.floor((x - rad) / c); ix <= Math.floor((x + rad) / c); ix++) for (let iz = Math.floor((z - rad) / c); iz <= Math.floor((z + rad) / c); iz++) {
      const a = this.map.get(this.key(ix, iz)); if (!a) continue
      for (const o of a) if (fn(o)) return true
    }
    return false
  }
}
function obb(x, z, yaw, w, d) { return { x, z, hw: w / 2, hd: d / 2, c: Math.cos(yaw), s: Math.sin(yaw) } }
function obbHit(a, b, m) {
  const dx = b.x - a.x, dz = b.z - a.z
  const axes = [[a.c, -a.s], [a.s, a.c], [b.c, -b.s], [b.s, b.c]]
  for (const [nx, nz] of axes) {
    const dist = Math.abs(dx * nx + dz * nz)
    const ra = a.hw * Math.abs(a.c * nx - a.s * nz) + a.hd * Math.abs(a.s * nx + a.c * nz)
    const rb = b.hw * Math.abs(b.c * nx - b.s * nz) + b.hd * Math.abs(b.s * nx + b.c * nz)
    if (dist >= ra + rb + m) return false
  }
  return true
}

const ROADLINES = ROADS.map((rd) => {
  const pts = rd.loop ? [...rd.points, rd.points[0]] : rd.points
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return { name: rd.name, width: rd.width, pts, cum, len: cum[cum.length - 1], loop: !!rd.loop }
})
function roadAt(rl, s) {
  s = Math.max(0, Math.min(rl.len, s))
  let i = 1
  while (i < rl.cum.length - 1 && rl.cum[i] < s) i++
  const a = rl.pts[i - 1], b = rl.pts[i], t = (s - rl.cum[i - 1]) / Math.max(1e-6, rl.cum[i] - rl.cum[i - 1])
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz)
  return { x: a[0] + dx * t, z: a[1] + dz * t, tx: dx / l, tz: dz / l }
}
// nearest point on any road centreline: returns {d (to centreline), px, pz, half}
function nearestRoad(x, z) {
  let best = { d: 1e9 }
  for (const rl of ROADLINES) {
    for (let i = 0; i < rl.pts.length - 1; i++) {
      const a = rl.pts[i], b = rl.pts[i + 1], abx = b[0] - a[0], abz = b[1] - a[1]
      const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz)))
      const px = a[0] + abx * t, pz = a[1] + abz * t, d = Math.hypot(x - px, z - pz)
      if (d < best.d) best = { d, px, pz, half: rl.width / 2 }
    }
  }
  return best
}

export async function build(ctx) {
  const rng = ctx.rng('city')
  const B = ctx.builder('city'), F = ctx.builder('city-fx', { collide: false }), KB = ctx.builder('city-cloth', { collide: false })
  const g = { B, F, K: KB }
  const { anchors, pois } = ctx
  const grid = new Grid(48)
  const tierScale = ctx.tier.name === 'low' ? 0.7 : 1
  const items = []
  const towers = []
  const keeps = []
  const WALLCLEAR = 76

  const sampleGround = (x, z, yaw, w, d) => {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    let mn = 1e9, mx = -1e9
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const lx = u * w / 2, lz = v * d / 2
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c
      const h = groundHeight(px, pz)
      if (h < mn) mn = h; if (h > mx) mx = h
    }
    return [mn, mx]
  }
  const valid = (x, z, yaw, w, d, margin, maxSlope = 9, roadMargin = 3.5) => {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const lx = u * w / 2, lz = v * d / 2
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c
      if (insideDistance(px, pz) < WALLCLEAR) return false
      if (!isClear(px, pz, 4)) return false
      if (roadDistance(px, pz) < roadMargin) return false
    }
    const me = obb(x, z, yaw, w, d)
    if (grid.near(x, z, Math.hypot(w, d) / 2 + 60, (o) => obbHit(me, o, margin))) return false
    const [mn, mx] = sampleGround(x, z, yaw, w, d)
    return mx - mn <= maxSlope
  }
  const commit = (it) => {
    const [mn, mx] = sampleGround(it.x, it.z, it.yaw, it.W, it.D)
    it.base = mx; it.gmin = mn
    grid.add({ ...obb(it.x, it.z, it.yaw, it.W, it.D), item: it })
    items.push(it)
  }

  // ---- squares (placed first, they get statues / fountains) ----
  const squares = []
  const sqSpec = [['Valgrind Way', 0.35, 1], ['Valgrind Way', 0.7, -1], ['Thunder Road', 0.3, 1], ['Thunder Road', 0.7, -1], ['Council Way', 0.5, 1], ['West Way', 0.25, 1], ['West Way', 0.6, -1],
    ['Bifröst Way', 0.12, -1], ['Bifröst Way', 0.8, 1], ['Smiths Road', 0.5, 1], ['Shining Road', 0.5, -1], ['East Way', 0.45, 1], ['North Way', 0.4, -1], ['Ring Road', 0.05, 1], ['Ring Road', 0.3, 1], ['Ring Road', 0.55, -1], ['Ring Road', 0.8, 1]]
  for (const [nm, f, side] of sqSpec) {
    const rl = ROADLINES.find((q) => q.name === nm)
    const p = roadAt(rl, rl.len * f)
    const rad = rng.range(17, 23)
    const off = rl.width / 2 + rad + 3
    const x = p.x + -p.tz * side * off, z = p.z + p.tx * side * off
    const syaw = Math.atan2(p.tx, p.tz)
    if (!valid(x, z, syaw, rad * 2, rad * 2, 6, 8, 2)) continue
    squares.push({ x, z, r: rad, kind: squares.length % 3 === 0 ? 'fountain' : 'statue', god: ['thor', 'odin', 'val'][squares.length % 3], yaw: Math.atan2(-(p.x - x), -(p.z - z)) })
    grid.add({ ...obb(x, z, syaw, rad * 2, rad * 2) })
  }

  const pickType = (dn) => {
    const t = rng.next()
    switch (dn) {
      case 'noble': return t < 0.2 ? 'longhall' : t < 0.42 ? 'stave' : t < 0.58 ? 'keep' : t < 0.82 ? 'colonnade' : t < 0.92 ? 'terrace' : 'arcade'
      case 'thrud': return t < 0.38 ? 'longhall' : t < 0.62 ? 'stave' : t < 0.8 ? 'keep' : t < 0.92 ? 'house' : 'terrace'
      case 'west': return t < 0.5 ? 'house' : t < 0.78 ? 'longhall' : t < 0.88 ? 'stave' : t < 0.94 ? 'arcade' : 'terrace'
      case 'craft': return t < 0.34 ? 'longhall' : t < 0.66 ? 'house' : t < 0.78 ? 'keep' : t < 0.9 ? 'arcade' : 'stave'
      case 'market': return t < 0.38 ? 'arcade' : t < 0.58 ? 'longhall' : t < 0.7 ? 'colonnade' : t < 0.84 ? 'stave' : 'house'
      default: return t < 0.3 ? 'longhall' : t < 0.5 ? 'house' : t < 0.65 ? 'stave' : t < 0.78 ? 'keep' : t < 0.88 ? 'arcade' : 'colonnade'
    }
  }
  const makeItem = (type, x, z, yaw, dn) => {
    const pal = PALS[dn]
    const rs = rng.pick(pal.roofs)
    const it = { type, x, z, yaw, pal, dn, roof: rs, lit: pal.lit, wallc: rng.pick(pal.wall), marble: dn === 'noble' && rng.chance(0.5), stoneWalls: rng.chance(dn === 'thrud' ? 0.35 : dn === 'west' ? 0.1 : 0.2), shields: rng.chance(dn === 'thrud' ? 0.6 : 0.3), smith: dn === 'craft' && rng.chance(0.5) }
    switch (type) {
      case 'longhall': it.W = rng.range(34, 70); it.D = rng.range(17, 26); it.H = rng.range(8.5, 12.5); it.px = rng.range(-it.W * 0.25, it.W * 0.25); break
      case 'stave': it.W = rng.range(18, 28); it.D = rng.range(22, 36); it.tiers = rng.int(2, 4); break
      case 'keep': it.W = rng.range(20, 30); it.D = it.W + rng.range(-3, 5); it.H = rng.range(32, 70); break
      case 'colonnade': it.W = rng.range(30, 52); it.D = rng.range(20, 28); it.H = rng.range(9, 13); break
      case 'arcade': it.W = rng.range(32, 46); it.D = rng.range(13, 18) ; it.H = 7.5; break
      case 'house': it.W = rng.range(11, 17); it.D = rng.range(9, 14); it.H = rng.range(5.5, 8); break
      case 'terrace': it.W = rng.range(34, 46); it.D = rng.range(26, 36); break
    }
    if (type === 'arcade') it.D += 7.5 // lean-to colonnade extends the footprint forwards; centre shifts
    return it
  }
  // ---- towers on a jittered grid, strong skyline ----
  const CELL = 84
  for (let gx = -9; gx <= 9; gx++) for (let gz = -9; gz <= 9; gz++) {
   for (let attempt = 0; attempt < 6; attempt++) {
    const cx = (gx + 0.5) * CELL + rng.range(-34, 34), cz = (gz + 0.5) * CELL + rng.range(-34, 34)
    if (insideDistance(cx, cz) < WALLCLEAR + 16 || !isClear(cx, cz, 14)) continue
    const dn = districtAt(cx, cz), pal = PALS[dn]
    const rr = rng.range(8, 13)
    const nr = nearestRoad(cx, cz)
    let x = cx, z = cz
    // slide toward the road so towers line the streets
    if (nr.d < 90 && nr.d > nr.half + rr + 6) { const k = Math.min(0.5, (nr.d - nr.half - rr - 5) / nr.d); x += (nr.px - cx) * k; z += (nr.pz - cz) * k }
    if (!valid(x, z, 0, rr * 2.9, rr * 2.9, 6, 8, 3)) continue
    const inwall = insideDistance(x, z)
    let H = rng.range(58, 116)
    if (dn === 'noble') H = rng.range(78, 140)
    if (dn === 'west') H = rng.range(48, 96)
    if (inwall < 130) H = Math.min(H, rng.range(55, 92))
    const rs = rng.pick(pal.roofs)
    const copper = rng.chance(dn === 'noble' ? 0.5 : 0.1)
    const roofSt = copper ? { kind: K.SHINGLE, color: rng.pick(['#5f9c86', '#6fb09a', '#4f8f7a']), jitter: 0.05 } : { kind: rs[1] === K.TURF ? K.SHINGLE : rs[1], color: rs[1] === K.TURF ? COL.shingle : rs[0], jitter: 0.08 }
    const tt = rng.next()
    if (tt < 0.28) {
      const kw = rng.range(20, 30)
      if (!valid(x, z, 0, kw + 8, kw + 8, 6, 8, 3)) continue
      const it = makeItem('keep', x, z, Math.atan2(nr.px - x, nr.pz - z), dn)
      it.W = kw; it.D = kw; it.H = Math.max(46, H * 0.85); it.tall = true
      commit(it); keeps.push(it); break
    }
    if (rng.chance(dn === 'west' ? 0.62 : dn === 'thrud' ? 0.5 : dn === 'noble' ? 0.3 : 0.42)) {
      const hw = rng.range(6.5, 9.5)
      if (!valid(x, z, 0, hw * 2 + 9, hw * 2 + 9, 6, 8, 3)) continue
      const it = makeItem('stower', x, z, Math.atan2(nr.px - x, nr.pz - z), dn)
      it.W = it.D = hw * 2 + 3; it.hw = hw; it.H = Math.min(H * 0.8, rng.range(44, 80)); it.roofSt = roofSt; it.beacon = false
      commit(it); break
    }
    const it = { type: 'tower', x, z, yaw: 0, W: rr * 3.4, D: rr * 3.4, R: rr, H, pal, dn, roofSt, lit: pal.lit, rot: rng.range(0, 6), wallc: rng.pick(pal.wall), marble: dn === 'noble' && rng.chance(0.4), timberTop: tt > 0.6, beacon: false }
    commit(it); towers.push(it); break
   }
  }

  // ---- lot buildings: frontage rows along every road ----
  const frontage = (rl, side, startS, rowOff) => {
    let s = startS
    const end = rl.len - 20
    let guard = 0
    while (s < end && guard++ < 400) {
      const p0 = roadAt(rl, s)
      const dn = districtAt(p0.x, p0.z)
      const type = pickType(dn)
      const it = makeItem(type, 0, 0, 0, dn)
      const p = roadAt(rl, s + it.W / 2)
      const nxs = -p.tz * side, nzs = p.tx * side // unit normal toward the building side
      const off = rl.width / 2 + 3.5 + rng.range(0, 3) + it.D / 2 + rowOff
      it.x = p.x + nxs * off; it.z = p.z + nzs * off
      // facade (+z local) must look back at the road: local +z = (sin yaw, cos yaw) = -n
      it.yaw = Math.atan2(-nxs, -nzs)
      if (valid(it.x, it.z, it.yaw, it.W, it.D, 5.5, 8)) { commit(it); s += it.W + rng.range(4, 8) } else s += 7
    }
  }
  for (const rl of ROADLINES) {
    for (const side of [-1, 1]) frontage(rl, side, rng.range(8, 30), 0)
    await ctx.yield()
  }
  // second and third rows facing the same roads (behind row 0), then free infill that faces the nearest street
  for (let row = 1; row <= 2; row++) {
    for (const rl of ROADLINES) for (const side of [-1, 1]) frontage(rl, side, rng.range(8, 30), row * 36)
    await ctx.yield()
  }
  const cand = []
  for (let x = -640; x <= 640; x += 17) for (let z = -640; z <= 640; z += 17) {
    const jx = x + rng.range(-5, 5), jz = z + rng.range(-5, 5)
    if (insideDistance(jx, jz) < WALLCLEAR + 6) continue
    const nr = nearestRoad(jx, jz)
    if (nr.d > 140 || nr.d < nr.half + 6) continue
    cand.push([nr.d, jx, jz, nr])
  }
  cand.sort((a, b) => a[0] - b[0])
  for (const [, jx, jz, nr] of cand) {
    const dn = districtAt(jx, jz)
    let type = pickType(dn)
    if (type === 'terrace' || type === 'colonnade') type = 'house'
    const it = makeItem(type, jx, jz, Math.atan2(nr.px - jx, nr.pz - jz), dn)
    if (valid(jx, jz, it.yaw, it.W, it.D, 6, 7)) commit(it)
  }
  await ctx.yield()

  // ---- squares drawing ----
  const sqr = ctx.rng('sqfx')
  for (const sq of squares) {
    const gh = groundHeight(sq.x, sq.z)
    B.cylinder(sq.x, gh - 3, sq.z, sq.r + 0.6, sq.r + 0.6, 3.3, 20, { kind: K.STONE, color: '#a89d88', aoLow: 0.5 }, { capTop: true })
    B.cylinder(sq.x, gh - 2.2, sq.z, sq.r - 4, sq.r - 4, 2.55, 20, { kind: K.STONE, color: '#b6ab94' }, { capTop: true })
    paving(g, sq.x, gh, sq.z, sq.r, districtAt(sq.x, sq.z), sqr)
    if (sq.kind === 'fountain') fountain(g, sq.x, gh + 0.4, sq.z)
    else statue(g, sq.x, gh + 0.4, sq.z, sq.yaw, sq.god, rng)
    anchors.cylinder(sq.x, gh, sq.z, 3.5, 32)
    for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; carvedPillar(g, sq.x + Math.cos(a) * (sq.r - 2.5), gh + 0.3, sq.z + Math.sin(a) * (sq.r - 2.5), 15) ; anchors.cylinder(sq.x + Math.cos(a) * (sq.r - 2.5), gh, sq.z + Math.sin(a) * (sq.r - 2.5), 1.5, 16) }
    pois.push({ type: 'rune-spot', x: sq.x + sq.r * 0.55, y: gh + 0.5, z: sq.z, city: true })
  }

  // ---- draw buildings ----
  let count = 0
  for (const it of items) {
    const base = it.base
    const r = ctx.rng('bld' + count)
    const fx = ctx.rng('fx' + count++) // separate stream so decor never shifts the placement or apple rolls
    it.gilt = fx.chance(it.pal.gilt)
    it.pennon = fx.chance(it.dn === 'noble' ? 0.7 : 0.5)
    it.goldRoof = it.gilt && it.dn === 'noble' && it.type !== 'house' && fx.chance(0.55)
    if (it.goldRoof && it.roofSt) it.roofSt = goldLeaf
    pushAll(g, it.x, base, it.z, it.yaw)
    // foundation down to the lowest ground
    const fd = base - it.gmin + 4
    if (it.type === 'tower') {
      B.cylinder(0, -fd, 0, it.R * 1.6, it.R * 1.6, fd + 0.2, 14, { kind: K.STONE, color: COL.limeD, aoLow: 0.5 })
    } else if (it.type !== 'terrace') {
      B.box(0, -fd / 2 + 0.1, 0, it.W + 0.6, fd, it.D + 0.6, { kind: K.STONE, color: COL.limeD, aoLow: 0.4 })
    } else B.box(0, -fd / 2 + 0.1, 0, it.W, fd, it.D, { kind: K.STONE, color: COL.limeD, aoLow: 0.4 })
    switch (it.type) {
      case 'longhall': longhall(g, it, r); break
      case 'stave': staveHall(g, it, r); break
      case 'tower': roundTower(g, it, r); break
      case 'stower': squareTower(g, it, r); break
      case 'keep': keep(g, it, r); break
      case 'colonnade': colonnade(g, it, r); break
      case 'arcade': arcade(g, it, r); break
      case 'house': house(g, it, r); break
      case 'terrace': terrace(g, it, r); break
    }
    popAll(g)
    // anchors + pois
    if (it.type === 'tower') {
      anchors.cylinder(it.x, base - 2, it.z, it.R * 0.98, it.H + 2)
      anchors.cylinder(it.x, base + it.H - 2.6, it.z, it.R * 1.62, 2.6)
      anchors.point(it.x, base + it.top, it.z, 2)
      if (r.chance(0.25)) pois.push({ type: 'apple-spot', x: it.x + it.R * 1.2, y: base + it.H + 1.3, z: it.z, city: true })
    } else {
      const hh = (it.eave ?? it.H ?? 12)
      const topH = it.top ?? hh
      anchors.box(it.x, base + hh / 2, it.z, it.W, hh, it.D, it.yaw)
      if (topH > hh + 4) anchors.box(it.x, base + (hh + topH) / 2, it.z, it.W * 0.45, topH - hh, Math.min(it.D, it.W) * 0.6, it.yaw)
      if (it.type === 'stave' || it.type === 'keep' || it.type === 'stower') anchors.point(it.x, base + topH, it.z, 2)
      if (r.chance(0.12)) pois.push({ type: 'apple-spot', x: it.x, y: base + topH + 0.5, z: it.z, city: true })
    }
    if (count % 12 === 0) await ctx.yield()
  }

  // ---- skyways between towers ----
  const used = new Map()
  let skyN = 0
  for (let i = 0; i < towers.length; i++) for (let j = i + 1; j < towers.length; j++) {
    const a = towers[i], b = towers[j]
    const dd = Math.hypot(a.x - b.x, a.z - b.z)
    if (dd < 42 || dd > 96) continue
    if ((used.get(a) ?? 0) >= 2 || (used.get(b) ?? 0) >= 2) continue
    if (Math.abs(a.base - b.base) > 10) continue
    const yy = Math.min(a.H, b.H) * rng.range(0.58, 0.76) + Math.max(a.base, b.base)
    // clear of other buildings (skip towers a and b)
    let blocked = false
    for (let k = 1; k < 8 && !blocked; k++) {
      const px = a.x + (b.x - a.x) * k / 8, pz = a.z + (b.z - a.z) * k / 8
      if (grid.near(px, pz, 6, (o) => o.item && o.item !== a && o.item !== b && Math.abs(px - o.x) < o.hw + 2 && Math.abs(pz - o.z) < o.hd + 2 && obbHit(obb(px, pz, 0, 3, 3), o, 2) && o.item.base + (o.item.top ?? 40) > yy - 6)) blocked = true
    }
    if (blocked) continue
    used.set(a, (used.get(a) ?? 0) + 1); used.set(b, (used.get(b) ?? 0) + 1)
    skyN++
    const ax = a.x, az = a.z, bx = b.x, bz = b.z
    const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az)
    const mx = (ax + bx) / 2, mz = (az + bz) / 2
    const shaft = a.pal.timber
    pushAll(g, mx, yy, mz, yaw)
    const L = len - (a.R + b.R) + 2
    B.box(0, 0, 0, 5.4, 4.8, L, { kind: K.WOOD, color: shaft, jitter: 0.1 })
    B.box(0, -2.7, 0, 6.4, 0.7, L, { kind: K.WOOD, color: COL.timberD })
    const roofs = rng.pick(a.pal.roofs)
    B.gableRoof(0, 2.4, 0, 6.4, L + 1.5, 2.6, { kind: roofs[1] === K.TURF ? K.SHINGLE : roofs[1], color: roofs[1] === K.TURF ? COL.shingle : roofs[0], jitter: 0.08 }, { overhang: 0.6, gables: true })
    popAll(g)
    // underside braces and glowing windows
    pushAll(g, mx, yy, mz, yaw)
    for (const sx of [-1, 1]) {
      const nw = Math.max(2, Math.floor(L / 6))
      for (let k = 0; k < nw; k++) {
        const z = -L / 2 + (k + 0.5) * L / nw
        F.quad([sx * 2.72, -1.0, z - 0.6], [sx * 2.72, -1.0, z + 0.6], [sx * 2.72, 0.7, z + 0.6], [sx * 2.72, 0.7, z - 0.6], sx > 0 ? { kind: K.PLAIN, color: '#ffb35c', glow: 1.2 } : { kind: K.PLAIN, color: '#ffb35c', glow: 1.2 })
        F.beam([sx * 2.0, -2.9, z - L / nw * 0.5], [sx * 0.2, -4.6, z], 0.4, 0.4, { kind: K.WOOD, color: COL.timberD })
      }
    }
    popAll(g)
    anchors.box(mx, yy, mz, 5.4, 4.8, L, yaw)
    anchors.segment([ax + (bx - ax) * 0.1, yy - 2.8, az + (bz - az) * 0.1], [bx - (bx - ax) * 0.1, yy - 2.8, bz - (bz - az) * 0.1], 1.5)
  }

  // ---- boulevard braziers ----
  let lamps = 0
  for (const rl of ROADLINES) {
    if (rl.width < 14) continue
    for (let s = 14; s < rl.len - 10; s += 36) {
      const p = roadAt(rl, s)
      for (const side of [-1, 1]) {
        const off = rl.width / 2 + 1.6
        const x = p.x - p.tz * side * off, z = p.z + p.tx * side * off
        if (insideDistance(x, z) < 52 || !isClear(x, z, 0) || roadDistance(x, z) < 0.5) continue
        if (grid.near(x, z, 8, (o) => o.item && Math.abs(x - o.x) < 40 && obbHit(obb(x, z, 0, 2, 2), o, 0.5))) continue
        lampPost(g, x, groundHeight(x, z) - 0.2, z)
        lamps++
      }
    }
  }
  // shields-on-posts row skipped; banners along boulevards
  await ctx.yield()

  ctx.addBuilder(B, { chunk: 260 })
  ctx.addBuilder(F, { chunk: 260, castShadow: false })
  ctx.addBuilder(KB, { material: 'foliage', chunk: 260, castShadow: false })

  ctx.info.cityItems = items.length
  ctx.info.citySquares = squares.map((q) => ({ x: q.x, z: q.z, r: q.r })) // paved plazas (grass keeps off them)
  ctx.info.cityTowers = towers.map((t) => ({ x: t.x, z: t.z, base: t.base, H: t.H, R: t.R }))
  const tris = B.triangleCount + F.triangleCount + KB.triangleCount
  console.info(`[city] buildings ${items.length} (towers ${towers.length}) skyways ${skyN} lamps ${lamps} squares ${squares.length} tris ${tris}`)

  // ---- views ----
  ctx.layout.VIEWS.cityAir = [[160, 560, 420], [0, 330, 0]]
  {
    const rl = ROADLINES.find((q) => q.name === 'Thunder Road')
    const p0 = roadAt(rl, 75), p1 = roadAt(rl, 210)
    ctx.layout.VIEWS.streetLevel = [[p0.x, groundHeight(p0.x, p0.z) + 7, p0.z], [p1.x, groundHeight(p1.x, p1.z) + 20, p1.z]]
    const rl2 = ROADLINES.find((q) => q.name === 'Valgrind Way')
    const q0 = roadAt(rl2, 40), q1 = roadAt(rl2, 150)
    ctx.layout.VIEWS.boulevard = [[q0.x + 8, groundHeight(q0.x, q0.z) + 14, q0.z + 6], [q1.x, groundHeight(q1.x, q1.z) + 30, q1.z]]
  }
  ctx.layout.VIEWS.cityMid = [[340, 420, 360], [150, 340, 110]]
  ctx.layout.VIEWS.cityNoble = [[260, 470, -130], [60, 340, -340]]
  ctx.layout.VIEWS.cityPlaza = [[120, 400, 60], [30, 330, -40]]
}
