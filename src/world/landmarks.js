// LANDMARKS: Hliðskjálf (Odin's high seat), Glaðsheimr (council of the gods), Breiðablik (Baldr's
// shining hall), the Forges of Iðavöllr and the Thingstead. One builder, everything deterministic.
import * as THREE from 'three'
import { LANDMARKS, ROADS, roadDistance, groundHeight, START } from './layout.js'
import { KIND } from '../render/materials.js'
import { Noise } from '../core/noise.js'
import { clamp, smoothstep, lerp } from '../core/math.js'
import { C, st, dragonHead, brazier, stairs, spear, runeRow } from './valhalla.js'

const NO = { collide: false }
const TAU = Math.PI * 2
const archCache = new Map()
function archGeo(w, h) {
  const k = w + 'x' + h
  if (!archCache.has(k)) {
    const sh = new THREE.Shape()
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.absarc(0, h, w / 2, 0, Math.PI, false); sh.lineTo(-w / 2, 0)
    archCache.set(k, new THREE.ShapeGeometry(sh, 7))
  }
  return archCache.get(k)
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0)
function arch(B, w, h, style, x, y, z, yaw) {
  _q.setFromAxisAngle(_up, yaw)
  _m.compose(_p.set(x, y, z), _q, _one)
  B.geometry(archGeo(w, h), style, _m)
}
// outward yaw for a point at angle a around a centre (local +z points away from the centre)
const outYaw = (a) => Math.PI / 2 - a

function closedTube(B, pts, r, segs, style) {
  B.tube(pts.concat([pts[0], pts[1]]), r, segs, style)
}
function ringPts(cx, y, cz, r, n, fy) {
  const pts = []
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; pts.push([cx + Math.cos(a) * r, fy ? fy(a) : y, cz + Math.sin(a) * r]) }
  return pts
}
function rail(B, X, y, Z, r, n, h, postStyle, barStyle) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU
    B.box(X + Math.cos(a) * r, y + h / 2, Z + Math.sin(a) * r, 0.45, h, 0.45, postStyle)
  }
  closedTube(B, ringPts(X, y + h, Z, r, n), 0.28, 5, barStyle)
}
// A pagoda-like roof skirt (lathe) with an underside, eave at (rOut, y), meeting rIn at y + h.
function skirt(B, X, Z, y, rOut, rIn, h, segs, top, under) {
  const pr = []
  for (let k = 0; k <= 8; k++) {
    const t = k / 8
    pr.push([lerp(rOut, rIn, t), y + h * Math.pow(t, 1.55) + 0.5 * Math.pow(1 - t, 6)])
  }
  B.lathe(X, Z, pr, segs, top)
  const pu = pr.map(([r, yy]) => [Math.max(0.1, r - 0.4), yy - 1.1]).reverse()
  B.lathe(X, Z, pu, segs, under)
}
// chamfered block (octagonal prism): w x d footprint with corners cut by c, from y0 up h
function bev(B, cx, y0, cz, w, d, h, c, style, opts) {
  const x = w / 2, z = d / 2
  B.prism([[-x + c, -z], [x - c, -z], [x, -z + c], [x, z - c], [x - c, z], [-x + c, z], [-x, z - c], [-x, -z + c]].map(([px, pz]) => [cx + px, cz + pz]), y0, y0 + h, style, opts)
}
// frustum with a rectangular section (half sizes w0,d0 at y0 shrinking to w1,d1 at y0+h)
function frust(B, cx, y0, cz, w0, d0, w1, d1, h, style) {
  const y1 = y0 + h, c = (x, y, z) => [cx + x, y, cz + z]
  B.quad(c(-w0, y0, d0), c(w0, y0, d0), c(w1, y1, d1), c(-w1, y1, d1), style)
  B.quad(c(w0, y0, -d0), c(-w0, y0, -d0), c(-w1, y1, -d1), c(w1, y1, -d1), style)
  B.quad(c(w0, y0, d0), c(w0, y0, -d0), c(w1, y1, -d1), c(w1, y1, d1), style)
  B.quad(c(-w0, y0, -d0), c(-w0, y0, d0), c(-w1, y1, d1), c(-w1, y1, -d1), style)
  B.quad(c(-w1, y1, d1), c(w1, y1, d1), c(w1, y1, -d1), c(-w1, y1, -d1), style)
}
// carved knotwork band facing local +z: dark ground, gilt rails, alternating gilt lozenges and dark inlay links
function knot(B, x, y, z, yaw, len, h, gold, dark) {
  B.push(x, y, z, yaw)
  B.box(0, 0, 0, len, h, 0.1, dark)
  for (const sy of [-1, 1]) B.box(0, sy * h * 0.44, 0.02, len, h * 0.12, 0.14, gold)
  const n = Math.max(1, Math.round(len / (h * 1.5)))
  for (let i = 0; i < n; i++) {
    const cx = ((i + 0.5) / n - 0.5) * len
    B.push(cx, 0, 0.03, 0, 0, Math.PI / 4)
    B.box(0, 0, 0, h * 0.52, h * 0.52, 0.12, gold)
    B.box(0, 0, 0.03, h * 0.26, h * 0.26, 0.12, dark)
    B.pop()
    if (i < n - 1) B.box(cx + len / n / 2, 0, 0.03, len / n * 0.3, h * 0.14, 0.12, gold)
  }
  B.pop()
}
// the same band wound round a round plinth
function knotRing(B, cx, y, cz, r, n, h, gold, dark) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, w = TAU * r / n * 1.02
    B.boxYaw(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, 0.22, h, w, -a, i % 2 ? gold : dark)
  }
}
function raven(B, x, y, z, yaw, s, base = true) {
  const gold = st(C.gold, KIND.GOLD, NO)
  const body = st('#23242f', KIND.PLAIN, { jitter: 0.03, rough: 0.35, collide: false })
  const wing = st('#2f3243', KIND.PLAIN, { jitter: 0.05, rough: 0.3, collide: false })
  const beak = st('#121218', KIND.IRON, NO)
  B.push(x, base ? y : y - 1.0 * s, z, yaw, 0, 0, s, s, s)
  if (base) {
    B.cylinder(0, 0, 0, 1.2, 1.0, 1.7, 8, st(C.stone2, KIND.STONE, { aoLow: 0.6 }))
    B.cylinder(0, 1.55, 0, 1.3, 1.3, 0.3, 8, gold)
  }
  const y0 = base ? 1.85 : 1.0
  // torso leaning forward, deep chest, tapering to the tail
  B.push(0, y0, 0, 0, -0.42, 0)
  B.sphere(0, 1.15, 0.1, 0.62, 0.62, 1.25, 12, 8, body)
  B.sphere(0, 1.0, -0.9, 0.45, 0.42, 0.95, 10, 6, body)
  B.sphere(0, 0.85, 0.95, 0.5, 0.5, 0.65, 10, 6, body) // chest
  B.pop()
  // shaggy throat and neck
  B.sphere(0, y0 + 1.65, 1.0, 0.42, 0.62, 0.5, 8, 6, body)
  // head and heavy bill
  B.sphere(0, y0 + 2.2, 1.25, 0.46, 0.46, 0.56, 10, 8, body)
  B.rod([0, y0 + 2.2, 1.6], [0, y0 + 1.95, 2.7], 0.34, 0.04, 6, beak)
  B.rod([0, y0 + 2.12, 1.7], [0, y0 + 1.82, 2.6], 0.2, 0.03, 5, beak)
  for (const sx of [-1, 1]) {
    B.sphere(sx * 0.3, y0 + 2.4, 1.45, 0.1, 0.1, 0.1, 4, 3, st('#ffb347', KIND.PLAIN, { glow: 2.2, collide: false }))
    // folded wings laid along the flanks, long primaries crossing over the tail
    B.push(sx * 0.62, y0 + 1.0, -0.35, 0, -0.18, sx * -0.16)
    B.sphere(0, 0, 0, 0.2, 0.62, 1.7, 8, 6, wing)
    B.sphere(0, -0.15, -1.2, 0.17, 0.3, 1.4, 6, 4, wing)
    B.pop()
    // legs and feet gripping the perch
    B.rod([sx * 0.3, y0 + 0.5, 0.1], [sx * 0.3, y0 - 0.05, 0.2], 0.1, 0.08, 4, beak)
    B.box(sx * 0.3, y0 - 0.1, 0.5, 0.12, 0.1, 0.8, beak)
  }
  // fanned tail
  B.beam([0, y0 + 0.75, -1.5], [0, y0 + 0.15, -3.8], 1.0, 0.14, body)
  B.beam([0, y0 + 0.7, -1.5], [0.55, y0 + 0.1, -3.7], 0.5, 0.1, wing)
  B.beam([0, y0 + 0.7, -1.5], [-0.55, y0 + 0.1, -3.7], 0.5, 0.1, wing)
  B.pop()
}

export async function build(ctx) {
  const B = ctx.builder('landmarks')
  await hlidskjalf(ctx, B)
  await ctx.yield()
  await gladsheim(ctx, B)
  await ctx.yield()
  await breidablik(ctx, B)
  await ctx.yield()
  await forge(ctx, B)
  await ctx.yield()
  await thingstead(ctx, B)
  idavoll(ctx, B)
  console.info('[landmarks] tris', B.triangleCount)
  ctx.addBuilder(B, { chunk: 240 })
}

// =============================================================================================
// HLIÐSKJÁLF
// =============================================================================================
async function hlidskjalf(ctx, B) {
  const L = LANDMARKS.hlidskjalf
  const { anchors, pois } = ctx
  const X = L.x, Z = L.z, y0 = L.pad, TOP = y0 + L.height
  const V = ctx.layout.VIEWS
  { const ca = Math.cos(START.prow), sa = Math.sin(START.prow); V.hlidskjalfTop = [[X - ca * 7, TOP + 6, Z - sa * 7], [X + ca * 140, TOP - 80, Z + sa * 140]] } // over the crown, out along the prow
  V.hlidskjalfThrone = [[X + 4, TOP + 3.0, Z + 8], [X - 9, TOP + 3.5, Z - 6]]
  { const ca = Math.cos(START.prow), sa = Math.sin(START.prow); V.hlidskjalfGate = [[X + ca * 34 - sa * 7, TOP + 7, Z + sa * 34 + ca * 7], [X + ca * 21, TOP + 8, Z + sa * 21]] }
  V.hlidskjalfFar = [[X + 420, y0 + 230, Z + 520], [X, y0 + 190, Z]]
  V.hlidskjalfMid = [[X + 150, y0 + 130, Z + 190], [X, y0 + 190, Z]]

  const stone = st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.03 })
  const stone2 = st(C.stone2, KIND.STONE, { aoLow: 0.6, jitter: 0.04 })
  const cap = st('#d9c8a6', KIND.STONE, { aoLow: 0.8 })
  const timber = st(C.timber, KIND.WOOD, { aoLow: 0.7, jitter: 0.05 })
  const timber2 = st(C.timber2, KIND.WOOD, NO)
  const gold = st(C.gold, KIND.GOLD, NO)
  const goldS = st(C.gold, KIND.GOLD, {})
  const ochre = st(C.ochre, KIND.PAINT, { collide: false, jitter: 0.04 })
  const runeBand = st('#ffd98a', KIND.RUNE, { glow: 1.3, collide: false })
  const winG = st('#ffb860', KIND.PLAIN, { glow: 2.0, collide: false })
  const winFrame = st(C.timber2, KIND.WOOD, NO)

  // ---- plinths and stone base ----
  B.cylinder(X, y0 - 5, Z, 62, 60, 11, 24, stone, { capTop: true })
  B.cylinder(X, y0 + 5.8, Z, 60.8, 60.8, 0.4, 24, cap, { capTop: true })
  B.cylinder(X, y0 + 5, Z, 54, 52, 7.2, 24, stone, { capTop: true })
  B.cylinder(X, y0 + 11.8, Z, 53, 53, 0.4, 24, cap, { capTop: true })
  B.cylinder(X, y0 + 11, Z, 46, 31, 54, 20, stone, { capTop: false })
  for (const [dx, dz, w] of [[1, 0, 20], [-1, 0, 14], [0, 1, 14], [0, -1, 14]]) {
    stairs(B, X + dx * 52, Z + dz * 52, dx, dz, w, y0 + 12, y0 + 6, 8, stone)
    stairs(B, X + dx * 60, Z + dz * 60, dx, dz, w + 6, y0 + 6, y0, 18, stone)
  }
  // entrance porches with glowing arches on the cardinal faces
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, yaw = outYaw(a)
    B.push(X, 0, Z, yaw)
    B.box(0, y0 + 20, 41, 17, 16, 9, stone2, { bottom: false })
    B.box(0, y0 + 28.4, 41, 19, 1.0, 11, gold)
    arch(B, 8.0, 10, st('#ff9a3c', KIND.PLAIN, { glow: 1.5, collide: false }), 0, y0 + 12, 45.6, 0)
    arch(B, 5.6, 8.2, st('#ffe2a0', KIND.PLAIN, { glow: 2.4, collide: false }), 0, y0 + 12.2, 45.7, 0)
    for (const sx of [-1, 1]) dragonHead(B, sx * 6.5, y0 + 28.5, 45.5, 0, 0.1, 1.3)
    B.pop()
    anchors.box(X + Math.cos(a) * 41, y0 + 20, Z + Math.sin(a) * 41, k % 2 ? 17 : 9, 16, k % 2 ? 9 : 17, 0)
  }
  // great buttresses (stepped, gilded caps)
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * Math.PI / 4, yaw = outYaw(a)
    B.push(X, 0, Z, yaw)
    B.box(0, y0 + 20, 42, 9, 18, 13, stone2, { bottom: false })
    B.box(0, y0 + 40, 37.5, 7, 22, 9, stone, { bottom: false })
    B.box(0, y0 + 60, 33.5, 5.4, 18, 6, stone2, { bottom: false })
    B.box(0, y0 + 69.4, 33.5, 6.4, 1.2, 7, gold)
    B.cylinder(0, y0 + 70, 33.5, 1.2, 0, 5, 6, gold, { capTop: false })
    B.pop()
    const bx = X + Math.cos(a) * 36, bz = Z + Math.sin(a) * 36
    anchors.cylinder(bx, y0 + 10, bz, 5.5, 50)
  }
  // ---- ring platform 1 ----
  const ring1 = y0 + 64
  B.cylinder(X, ring1 - 3, Z, 47, 47, 3, 24, stone2, { capTop: true })
  B.cylinder(X, ring1 - 8, Z, 33, 47, 5, 24, stone, { capTop: false })
  B.cylinder(X, ring1 - 0.4, Z, 48, 48, 0.8, 24, cap, { capTop: true })
  rail(B, X, ring1, Z, 46.5, 32, 1.2, stone2, gold)
  anchors.cylinder(X, ring1 - 3, Z, 46, 4)
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; dragonHead(B, X + Math.cos(a) * 47.5, ring1 - 1, Z + Math.sin(a) * 47.5, outYaw(a), 0.2, 1.7) }
  // ---- stone shaft ----
  const bTop = y0 + 124
  B.cylinder(X, ring1, Z, 30, 23.5, bTop - ring1, 16, stone, { capTop: false })
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + Math.PI / 8, rr = 27
    B.push(X + Math.cos(a) * rr, 0, Z + Math.sin(a) * rr, outYaw(a))
    B.box(0, ring1 + 28, 0, 3.0, 56, 2.2, stone2, { bottom: false })
    arch(B, 2.8, 8, winG, 0, ring1 + 16 - k % 2 * 4, 1.3, 0)
    arch(B, 2.8, 8, winG, 0, ring1 + 40 + k % 2 * 4, 1.3, 0)
    B.pop()
  }
  for (const f of [0.28, 0.52, 0.78]) { const yy = ring1 + (bTop - ring1) * f, rr = lerp(30, 23.5, f); B.cylinder(X, yy, Z, rr + 0.5, rr + 0.5, 1.6, 16, runeBand, { capTop: false }) }
  anchors.cylinder(X, ring1, Z, 24, bTop - ring1)
  // ---- ring platform 2 (beacon balcony) ----
  B.cylinder(X, bTop - 12, Z, 23.5, 38, 9, 20, stone, { capTop: false })
  B.cylinder(X, bTop - 3, Z, 38, 38, 3, 20, stone2, { capTop: true })
  B.cylinder(X, bTop - 0.4, Z, 39, 39, 0.8, 20, cap, { capTop: true })
  rail(B, X, bTop, Z, 37.6, 28, 1.2, stone2, gold)
  anchors.cylinder(X, bTop - 3, Z, 38, 4)
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; dragonHead(B, X + Math.cos(a) * 38.5, bTop - 2, Z + Math.sin(a) * 38.5, outYaw(a), 0.2, 1.6) }
  brazier(B, X + 33, bTop, Z + 8, 1.5)
  brazier(B, X - 33, bTop, Z - 8, 1.5)
  pois.push({ type: 'beacon-spot', x: X + 28, y: bTop + 3.3, z: Z - 20 })
  brazier(B, X + 28, bTop, Z - 20, 1.7, false)
  pois.push({ type: 'apple-spot', x: X - 30, y: bTop + 1, z: Z + 18 })

  // ---- stave tiers ----
  const tiers = [
    { rs: 21.5, H: 32, re: 34, hs: 17, roof: C.slate },
    { rs: 17.5, H: 28, re: 29.5, hs: 15, roof: C.shingle },
    { rs: 14.5, H: 24, re: 25.5, hs: 14, roof: C.slate },
    { rs: 12, H: 22, re: 22, hs: 12, roof: C.shingle },
    { rs: 10, H: 20, re: 19, hs: 10, roof: C.slate },
  ]
  let y = bTop
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i], nextR = i + 1 < tiers.length ? tiers[i + 1].rs : 8.6
    const yt = y + t.H
    B.cylinder(X, y, Z, t.rs, t.rs - 0.8, t.H, 12, timber, { capTop: false })
    B.cylinder(X, y, Z, t.rs + 0.5, t.rs + 0.5, 1.6, 12, ochre, { capTop: false })
    B.cylinder(X, yt - 2.4, Z, t.rs - 0.3, t.rs - 0.3, 1.8, 12, ochre, { capTop: false })
    B.cylinder(X, yt - 0.9, Z, t.rs + 0.1, t.rs + 0.1, 0.4, 12, gold, { capTop: false })
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4 + Math.PI / 8
      B.push(X + Math.cos(a) * (t.rs - 0.4), 0, Z + Math.sin(a) * (t.rs - 0.4), outYaw(a))
      B.box(0, y + t.H / 2, 0, 1.3, t.H, 1.2, timber2)
      B.pop()
      const a2 = k * Math.PI / 4
      const rr = t.rs - 0.3
      arch(B, 2.2, t.H * 0.34, winFrame, X + Math.cos(a2) * (rr + 0.12), y + t.H * 0.32, Z + Math.sin(a2) * (rr + 0.12), outYaw(a2))
      arch(B, 1.5, t.H * 0.3, winG, X + Math.cos(a2) * (rr + 0.2), y + t.H * 0.33, Z + Math.sin(a2) * (rr + 0.2), outYaw(a2))
    }
    const skirtTop = yt + t.hs
    skirt(B, X, Z, yt - 1.5, t.re, nextR + 4.4, t.hs + 1.5, 24, st(t.roof, KIND.SHINGLE, { jitter: 0.06, aoLow: 0.8 }), timber2)
    // gallery deck at the top of the skirt
    B.cylinder(X, skirtTop - 1.2, Z, nextR + 4.9, nextR + 4.9, 1.2, 16, stone2, { capTop: true })
    rail(B, X, skirtTop, Z, nextR + 4.5, 20, 1.2, timber2, gold)
    anchors.cylinder(X, y, Z, t.rs, t.H)
    anchors.cylinder(X, skirtTop - 1.2, Z, nextR + 5, 1.4)
    const eave = ringPts(X, yt - 1.2, Z, t.re, 12)
    eave.push(eave[0])
    anchors.path(eave, 1.2)
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4
      dragonHead(B, X + Math.cos(a) * (t.re + 1.0), yt - 0.4, Z + Math.sin(a) * (t.re + 1.0), outYaw(a), -0.3, 2.9 - i * 0.28)
      B.sphere(X + Math.cos(a + Math.PI / 8) * t.re, yt - 0.6, Z + Math.sin(a + Math.PI / 8) * t.re, 0.9, 0.9, 0.9, 6, 4, gold)
    }
    y = skirtTop
    if (i === 1) pois.push({ type: 'apple-spot', x: X + 9, y: y + 1, z: Z - 14 })
  }
  // ---- neck, bowl, crown deck ----
  const neckTop = y0 + 340
  B.cylinder(X, y, Z, 8.6, 8.4, neckTop - y, 14, stone, { capTop: false })
  for (let k = 0; k < 4; k++) {
    const yy = y + 4 + k * ((neckTop - y - 8) / 3)
    B.cylinder(X, yy, Z, 9.3, 9.3, 1.4, 14, gold, { capTop: false })
    B.cylinder(X, yy + 1.4, Z, 8.9, 8.9, 1.8, 14, runeBand, { capTop: false })
  }
  anchors.cylinder(X, y, Z, 9, neckTop - y)
  const bowl = [[8.4, neckTop], [10, neckTop + 6], [13, neckTop + 17], [14.6, neckTop + 27], [14.4, TOP - 1.6]]
  B.lathe(X, Z, bowl, 24, st('#a99577', KIND.STONE, { aoLow: 0.6 }))
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU
    B.tube(bowl.map(([r, yy]) => [X + Math.cos(a) * (r + 0.35), yy, Z + Math.sin(a) * (r + 0.35)]), 0.5, 5, gold)
  }
  B.cylinder(X, TOP - 4, Z, 13.6, 14.8, 2.6, 24, gold, { capTop: false })
  B.cylinder(X, TOP - 3.4, Z, 15.4, 15.4, 0.6, 24, gold, { capTop: false })
  // the platform itself: top surface exactly at TOP (walkable)
  B.cylinder(X, TOP - 1.6, Z, 13.8, 13.8, 1.6, 24, st('#dccaa6', KIND.STONE, { jitter: 0.03 }), { capTop: true })
  B.cylinder(X, TOP - 0.03, Z, 12.0, 12.0, 0.03, 24, st('#d4aa58', KIND.PAINT, NO), { capTop: true })
  B.cylinder(X, TOP - 0.02, Z, 11.5, 11.5, 0.03, 24, st('#dccaa6', KIND.STONE, NO), { capTop: true })
  B.cylinder(X, TOP - 0.01, Z, 8.9, 8.9, 0.03, 24, st('#d4aa58', KIND.PAINT, NO), { capTop: true })
  B.cylinder(X, TOP + 0.0, Z, 8.5, 8.5, 0.03, 24, st('#d6c19a', KIND.STONE, NO), { capTop: true })
  for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; B.boxYaw(X + Math.cos(a) * 10.2, TOP + 0.04, Z + Math.sin(a) * 10.2, 0.5, 0.04, 1.3, -a, st('#e8b860', KIND.RUNE, { glow: 0.2, collide: false })) }
  // low parapet, open where the prow leaves the crown
  for (let k = 0; k < 32; k++) {
    const a = ((k + 0.5) / 32) * TAU
    if (Math.abs(Math.atan2(Math.sin(a - START.prow), Math.cos(a - START.prow))) < 0.58) continue
    B.boxYaw(X + Math.cos(a) * 13.2, TOP + 0.6, Z + Math.sin(a) * 13.2, 0.7, 1.2, 2.7, -a, st(C.stone2, KIND.STONE, { jitter: 0.04 }))
    B.boxYaw(X + Math.cos(a) * 13.2, TOP + 1.3, Z + Math.sin(a) * 13.2, 0.95, 0.25, 2.8, -a, gold)
  }
  // the prow: a gilded stone tongue over the drop, the player's first look at Asgard
  {
    const a = START.prow, ca = Math.cos(a), sa = Math.sin(a)
    const at = (r, s = 0) => [X + ca * r - sa * s, Z + sa * r + ca * s]
    const deck = st('#dccaa6', KIND.STONE, { jitter: 0.03 })
    const inlay = st('#d4aa58', KIND.GOLD, NO)
    const slab = st('#8c7f93', KIND.STONE, NO)
    const glyph = st('#ffd98a', KIND.RUNE, { glow: 0.55, collide: false })
    const W = 6.2, plinthInk = st('#2a1a14', KIND.PAINT, NO)
    let [px, pz] = at(17.4)
    B.boxYaw(px, TOP - 0.8, pz, 10.8, 1.6, W, -a, deck)
    // inlaid panel with a gold frame, a rune-ticked spine and a sun medallion at the tip
    ;[px, pz] = at(17.6)
    B.boxYaw(px, TOP + 0.01, pz, 9.0, 0.03, 4.2, -a, slab)
    for (const s of [-2.1, 2.1]) { const [ex, ez] = at(17.6, s); B.boxYaw(ex, TOP + 0.03, ez, 9.0, 0.03, 0.2, -a, inlay) }
    for (const r of [13.1, 22.1]) { const [ex, ez] = at(r); B.boxYaw(ex, TOP + 0.03, ez, 0.2, 0.03, 4.2, -a, inlay) }
    for (const s of [-1.05, 1.05]) { const [ex, ez] = at(17.6, s); B.boxYaw(ex, TOP + 0.04, ez, 8.6, 0.03, 0.1, -a, glyph) }
    for (let i = 0; i < 7; i++) {
      const r = 14.2 + i * 1.15
      for (const s of [-1.6, 1.6]) {
        const [ex, ez] = at(r, s)
        B.boxYaw(ex, TOP + 0.05, ez, 0.75, 0.03, 0.09, -a, glyph)
        const [bx, bz] = at(r + (i % 2 ? 0.15 : -0.15), s)
        B.boxYaw(bx, TOP + 0.05, bz, 0.42, 0.03, 0.08, -a + (i % 2 ? 0.8 : -0.8), glyph)
      }
    }
    ;[px, pz] = at(19.6)
    B.cylinder(px, TOP + 0.02, pz, 1.5, 1.5, 0.04, 16, inlay, { capTop: true })
    B.cylinder(px, TOP + 0.05, pz, 1.2, 1.2, 0.04, 16, slab, { capTop: true })
    B.cylinder(px, TOP + 0.08, pz, 0.7, 0.7, 0.04, 12, glyph, { capTop: true })
    for (let k = 0; k < 8; k++) B.boxYaw(px + Math.cos(k * Math.PI / 4) * 1.35, TOP + 0.08, pz + Math.sin(k * Math.PI / 4) * 1.35, 0.5, 0.04, 0.14, -k * Math.PI / 4, inlay)
    // carved border: alternating gilded and stone dentils along both edges
    for (const side of [-1, 1]) {
      const [ex, ez] = at(17.4, side * (W / 2 - 0.12))
      B.boxYaw(ex, TOP - 0.15, ez, 10.8, 0.3, 0.24, -a, gold)
      for (let i = 0; i < 11; i++) {
        const [dx, dz] = at(12.6 + i * 1.0, side * (W / 2 - 0.12))
        B.boxYaw(dx, TOP - 0.55, dz, 0.5, 0.5, 0.3, -a, i % 2 ? gold : stone2)
      }
    }
    // worked stone edge: a low gilt-studded kerb along the lip and a knotwork frieze down each flank
    for (const side of [-1, 1]) {
      const [ex, ez] = at(17.4, side * (W / 2 - 0.2))
      B.boxYaw(ex, TOP + 0.1, ez, 10.8, 0.2, 0.4, -a, st('#cdb995', KIND.STONE, NO))
      for (let i = 0; i < 6; i++) { const [sx2, sz2] = at(12.9 + i * 1.9, side * (W / 2 - 0.2)); B.boxYaw(sx2, TOP + 0.23, sz2, 0.26, 0.08, 0.5, -a, gold) }
      const [fx, fz] = at(17.4, side * (W / 2 + 0.01))
      knot(B, fx, TOP - 1.18, fz, side > 0 ? -a : -a + Math.PI, 10.2, 0.55, gold, plinthInk)
    }
    // stepped corbels under the deck, shrinking toward the tip
    for (let k = 0; k < 3; k++) {
      const len = 8.4 - k * 2.6
      ;[px, pz] = at(12.6 + len / 2)
      B.boxYaw(px, TOP - 2.1 - k * 1.2, pz, len, 1.2, 5.2 - k * 1.2, -a, st(C.stone2, KIND.STONE, { jitter: 0.04 }))
    }
    ;[px, pz] = at(22.7)
    B.boxYaw(px, TOP - 0.8, pz, 0.6, 1.7, W + 0.2, -a, gold)
    // braziers flank the tip, low so they frame the view instead of blocking it
    for (const s of [-2.5, 2.5]) { const [bx, bz] = at(22.0, s); brazier(B, bx, TOP, bz, 0.5) }
    // the Gate of the High Seat: slim carved posts, a rune-hung lintel, ravens on top; the first swing of the game
    const gx = X + ca * 21.4, gz = Z + sa * 21.4
    const lat = (s) => [gx - sa * s, gz + ca * s]
    const GS = 3.0, PH = 14.6
    for (const s of [-GS, GS]) {
      const [qx, qz] = lat(s)
      // carved plinth: stepped chamfered tiers, knotwork on all four faces, gilt coping, flared shaft foot
      bev(B, qx, TOP, qz, 1.25, 1.25, 0.3, 0.3, stone2)
      bev(B, qx, TOP + 0.3, qz, 0.94, 0.94, 0.64, 0.22, stone)
      bev(B, qx, TOP + 0.94, qz, 1.14, 1.14, 0.2, 0.28, gold)
      for (const [fx, fz] of [[ca, sa], [-ca, -sa], [-sa, ca], [sa, -ca]]) knot(B, qx + fx * 0.48, TOP + 0.62, qz + fz * 0.48, Math.atan2(fx, fz), 0.7, 0.42, gold, plinthInk)
      B.cylinder(qx, TOP + 1.14, qz, 0.42, 0.26, 0.34, 8, gold, { capTop: false })
      B.cylinder(qx, TOP + 1.2, qz, 0.24, 0.17, PH - 1.2, 8, timber, { capTop: true })
      // rune bands and gold collars up the shaft
      for (let h = 3; h < PH - 1; h += 3) {
        B.cylinder(qx, TOP + h, qz, 0.31, 0.31, 0.2, 8, gold)
        B.cylinder(qx, TOP + h + 0.5, qz, 0.28, 0.28, 0.45, 8, runeBand)
      }
      // two interlaced strands of knotwork wound around the shaft
      for (const ph of [0, Math.PI]) {
        const pts = []
        for (let i = 0; i <= 56; i++) {
          const t = i / 56, an = t * 7 * Math.PI + ph
          pts.push([qx + Math.cos(an) * 0.3, TOP + 2.2 + t * (PH - 3.8), qz + Math.sin(an) * 0.3])
        }
        B.tube(pts, 0.055, 4, gold)
      }
      B.cylinder(qx, TOP + PH - 0.25, qz, 0.5, 0.4, 0.5, 8, gold, { capTop: true })
      raven(B, qx, TOP + PH + 0.25, qz, outYaw(a), 0.55, false)
    }
    // crossbeam, hanging rune plate and the arch above it
    const [mx, mz] = lat(0)
    B.boxYaw(mx, TOP + PH - 1.2, mz, 0.5, 0.5, GS * 2, -a, timber2)
    B.boxYaw(mx, TOP + PH - 0.9, mz, 0.6, 0.18, GS * 2 + 0.4, -a, gold)
    B.boxYaw(mx, TOP + PH - 2.8, mz, 0.16, 2.2, 2.2, -a, st('#e8b860', KIND.RUNE, { glow: 0.45, collide: false }))
    B.boxYaw(mx, TOP + PH - 2.8, mz, 0.2, 2.5, 0.2, -a, gold)
    B.boxYaw(mx, TOP + PH - 2.8, mz, 0.2, 0.2, 2.5, -a, gold)
    const arc = []
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, s = -GS - 0.3 + (GS * 2 + 0.6) * t
      const [qx, qz] = lat(s)
      arc.push([qx, TOP + PH + 0.4 + Math.sin(t * Math.PI) * 3.0, qz])
    }
    B.tube(arc, 0.3, 6, gold)
    B.tube(arc.map(([x, y, z]) => [x, y - 0.7, z]), 0.12, 5, runeBand)
    anchors.path(arc, 0.5)
    dragonHead(B, X + ca * 23.0, TOP - 2.7, Z + sa * 23.0, outYaw(a), -0.1, 1.0, C.timber2, C.gold)
  }
  // four gilded finial masts at the cardinal points with dragon heads and spear tips
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2
    const px = X + Math.cos(a) * 13.2, pz = Z + Math.sin(a) * 13.2
    B.cylinder(px, TOP, pz, 0.65, 0.5, 15, 8, timber)
    B.cylinder(px, TOP + 14.8, pz, 0.9, 0.9, 0.5, 8, gold, { capTop: true })
    B.rod([px, TOP + 15, pz], [px, TOP + 21.5, pz], 0.3, 0.0, 6, gold, { capTop: false })
    dragonHead(B, px + Math.cos(a) * 1.3, TOP + 12.5, pz + Math.sin(a) * 1.3, outYaw(a), 0.3, 1.5)
    anchors.point(px, TOP + 20, pz, 2)
    anchors.cylinder(px, TOP, pz, 0.8, 15)
  }
  // flared underside gilded corbels (visible from below)
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU
    B.sphere(X + Math.cos(a) * 14.6, TOP - 5.5, Z + Math.sin(a) * 14.6, 0.9, 1.4, 0.9, 6, 4, gold)
  }
  // ---- crown pageantry: sun-wheel inlay, braziers, banners on the masts, dragon prows under the lip ----
  {
    const Cb = ctx.builder('hlid-cloth', { collide: false })
    B.cylinder(X, TOP + 0.04, Z, 5.4, 5.4, 0.03, 32, st('#d4a447', KIND.GOLD, NO), { capTop: true })
    B.cylinder(X, TOP + 0.06, Z, 4.9, 4.9, 0.03, 32, st('#c9b48c', KIND.STONE, NO), { capTop: true })
    B.cylinder(X, TOP + 0.08, Z, 3.0, 3.0, 0.03, 24, st('#ffd98a', KIND.RUNE, { glow: 0.8, collide: false }), { capTop: true })
    B.cylinder(X, TOP + 0.1, Z, 2.5, 2.5, 0.03, 24, st('#c9b48c', KIND.STONE, NO), { capTop: true })
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU
      B.boxYaw(X + Math.cos(a) * 3.9, TOP + 0.1, Z + Math.sin(a) * 3.9, 2.4, 0.04, 0.35, -a, st('#d4a447', KIND.GOLD, NO))
    }
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 - 0.3 // clear of the prow
      brazier(B, X + Math.cos(a) * 10.4, TOP, Z + Math.sin(a) * 10.4, 0.95)
    }
    const cols = ['#8e3b24', '#2d4a6b', '#8e3b24', '#2d4a6b']
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2
      const px = X + Math.cos(a) * 13.2, pz = Z + Math.sin(a) * 13.2
      Cb.push(px, TOP + 13.4, pz, outYaw(a))
      B.push(px, TOP + 13.4, pz, outYaw(a))
      B.rod([-2.4, 0, 0.3], [2.4, 0, 0.3], 0.16, 0.16, 5, gold)
      const w = 2.2, h = 12
      Cb.quad([-w, 0, 0.4], [w, 0, 0.4], [w, -h, 0.4], [0, -h + 2.6, 0.4], { kind: KIND.CLOTH, color: cols[k], jitter: 0.05 })
      Cb.tri([-w, 0, 0.4], [0, -h + 2.6, 0.4], [-w, -h, 0.4], { kind: KIND.CLOTH, color: cols[k], jitter: 0.05 })
      Cb.quad([-w * 0.4, -h * 0.32, 0.44], [0, -h * 0.32 - 2.4, 0.44], [w * 0.4, -h * 0.32, 0.44], [0, -h * 0.32 + 2.4, 0.44], { kind: KIND.CLOTH, color: '#d4a447' })
      Cb.quad([-w, -0.3, 0.44], [w, -0.3, 0.44], [w, -1.2, 0.44], [-w, -1.2, 0.44], { kind: KIND.CLOTH, color: '#d4a447' })
      B.pop(); Cb.pop()
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + Math.PI / 8
      dragonHead(B, X + Math.cos(a) * 14.7, TOP - 6.4, Z + Math.sin(a) * 14.7, outYaw(a), -0.05, 1.6, C.timber2, C.gold)
    }
    B.cylinder(X, TOP - 11, Z, 14.5, 14.5, 1.8, 24, st('#ffd98a', KIND.RUNE, { glow: 1.1, collide: false }), { capTop: false })
    ctx.addBuilder(Cb, { material: 'foliage', chunk: 0, castShadow: false })
  }
  // ---- Odin's high seat and the ravens Huginn and Muninn ----
  {
    const ta = Math.atan2(-0.59, -0.8) // northwest rim
    const tx = X + Math.cos(ta) * 8.6, tz = Z + Math.sin(ta) * 8.6
    const yaw = outYaw(ta) + Math.PI // faces the centre
    B.push(tx, TOP, tz, yaw, 0, 0, 1.25, 1.25, 1.25)
    B.cylinder(0, 0, 0, 5.2, 5.2, 0.5, 16, stone2, { capTop: true })
    B.cylinder(0, 0.5, 0, 4.4, 4.4, 0.5, 16, cap, { capTop: true })
    B.cylinder(0, 0.5, 0, 4.5, 4.5, 0.16, 16, gold, { capTop: false })
    B.box(0, 2.0, 0, 3.4, 1.6, 3.0, st(C.stone, KIND.STONE, { jitter: 0.03 }))
    B.box(0, 3.0, 0, 3.6, 0.5, 3.2, st(C.ochre, KIND.PAINT, NO))
    B.box(0, 3.5, 0.1, 2.8, 0.4, 2.6, st('#a84a2e', KIND.CLOTH, NO))
    B.box(0, 6.0, -1.3, 3.6, 7.0, 0.8, st(C.timber, KIND.WOOD, {}))
    B.box(0, 6.0, -0.88, 3.0, 6.2, 0.1, st('#e8b860', KIND.RUNE, { glow: 0.45, collide: false }))
    B.box(0, 9.6, -1.3, 4.2, 0.6, 1.0, gold)
    for (const sx of [-1, 1]) {
      B.box(sx * 2.0, 3.6, 0.1, 0.6, 1.0, 2.8, gold)
      B.sphere(sx * 2.0, 4.2, 1.5, 0.55, 0.55, 0.7, 6, 4, gold)
      B.cylinder(sx * 2.15, 0, -1.7, 0.38, 0.3, 10.5, 6, timber, { capTop: true })
      B.cylinder(sx * 2.15, 0, 1.6, 0.34, 0.3, 7.5, 6, timber, { capTop: true })
      dragonHead(B, sx * 2.2, 9.8, -1.3, 0, 0.4, 0.95)
    }
    B.gableRoof(0, 10.5, -0.2, 5.0, 4.4, 2.8, st(C.slate, KIND.SHINGLE, { collide: false }), { overhang: 0.8, gables: true, gableStyle: st(C.timber2, KIND.WOOD, NO) })
    B.pop()
    const rx = (lat) => tx + Math.cos(yaw) * lat, rz = (lat) => tz - Math.sin(yaw) * lat
    raven(B, rx(8.0), TOP, rz(8.0), yaw + 0.5, 1.7)
    raven(B, rx(-8.0), TOP, rz(-8.0), yaw - 0.5, 1.7)
    anchors.point(tx, TOP + 14, tz, 2)
  }
  anchors.cylinder(X, TOP - 3, Z, 14, 3)
  pois.push({ type: 'apple-spot', x: X, y: TOP + 6, z: Z + 40 })
}

// =============================================================================================
// GLAÐSHEIMR: the council hall, a gilded peristyle under a crown of carved timber
// =============================================================================================
async function gladsheim(ctx, B) {
  const L = LANDMARKS.gladsheim
  const { anchors, pois } = ctx
  const X = L.x, Z = L.z, y0 = L.pad
  ctx.layout.VIEWS.gladsheim = [[X - 120, y0 + 52, Z + 110], [X, y0 + 34, Z]]
  ctx.layout.VIEWS.gladsheimInside = [[X - 8, y0 + 16, Z + 40], [X, y0 + 12, Z - 14]]
  ctx.layout.VIEWS.gladsheimThrone = [[X + 7, y0 + 13.5, Z - 8], [X - 1, y0 + 14.5, Z - 24]]
  const stone = st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.03 })
  const capS = st('#d9c8a6', KIND.STONE, { aoLow: 0.8 })
  const gold = st('#d9a843', KIND.GOLD, { jitter: 0.03 })
  const goldN = st('#d9a843', KIND.GOLD, NO)
  const timber = st(C.timber2, KIND.WOOD, { jitter: 0.05, collide: false })
  const T = [[62, y0 + 2.5], [56, y0 + 5], [50, y0 + 7.5]]
  const F = y0 + 7.5
  let yb = y0 - 4
  for (const [r, top] of T) {
    B.cylinder(X, yb, Z, r, r - 0.4, top - yb, 32, stone, { capTop: true })
    B.cylinder(X, top - 0.2, Z, r + 0.5, r + 0.5, 0.4, 32, capS, { capTop: true })
    yb = top - 1
  }
  for (const [dx, dz, w] of [[-0.93, 0.37, 26], [1, 0, 16], [0, 1, 16], [0, -1, 16]]) {
    const len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len
    stairs(B, X + ux * 49.5, Z + uz * 49.5, ux, uz, w, y0 + 7.5, y0 + 5, 6, stone)
    stairs(B, X + ux * 55.5, Z + uz * 55.5, ux, uz, w + 4, y0 + 5, y0 + 2.5, 6, stone)
    stairs(B, X + ux * 61.5, Z + uz * 61.5, ux, uz, w + 8, y0 + 2.5, y0, 7, stone)
  }
  // inlaid floor
  B.cylinder(X, F - 0.1, Z, 38, 38, 0.15, 32, st('#e8dcc0', KIND.MARBLE, NO), { capTop: true })
  B.cylinder(X, F, Z, 34.5, 34.5, 0.1, 32, st('#d9a843', KIND.GOLD, NO), { capTop: true })
  B.cylinder(X, F + 0.05, Z, 33.4, 33.4, 0.1, 32, st('#e8dcc0', KIND.MARBLE, NO), { capTop: true })
  B.cylinder(X, F + 0.1, Z, 28, 28, 0.1, 32, st('#ffd98a', KIND.RUNE, { glow: 0.9, collide: false }), { capTop: true })
  B.cylinder(X, F + 0.15, Z, 27.2, 27.2, 0.1, 32, st('#e8dcc0', KIND.MARBLE, NO), { capTop: true })
  // colonnade of 26 gilded columns
  const NC = 26, RC = 39, CH = 28
  const colTop = F + CH
  for (let i = 0; i < NC; i++) {
    const a = (i / NC) * TAU, cx = X + Math.cos(a) * RC, cz = Z + Math.sin(a) * RC
    B.cylinder(cx, F, cz, 2.2, 2.0, 1.2, 10, capS, { capTop: true })
    B.cylinder(cx, F + 1.2, cz, 1.7, 1.35, CH - 4.2, 12, gold, { capTop: false })
    B.cylinder(cx, F + 1.2, cz, 1.8, 1.8, 1.0, 12, st(C.ochre, KIND.PAINT, NO), { capTop: false })
    B.cylinder(cx, colTop - 3.0, cz, 1.35, 2.5, 2.4, 12, goldN, { capTop: true })
    B.box(cx, colTop - 0.4, cz, 5.2, 0.8, 5.2, capS)
    anchors.cylinder(cx, F, cz, 2, CH)
    // architrave segments
    const ch = 2 * RC * Math.sin(Math.PI / NC) * 1.03
    const am = a + Math.PI / NC
    B.boxYaw(X + Math.cos(am) * (RC + 0.3), colTop + 1.9, Z + Math.sin(am) * (RC + 0.3), 3.6, 3.2, ch, -am, st(C.ochre, KIND.PAINT, { jitter: 0.04 }))
    B.boxYaw(X + Math.cos(am) * (RC + 2.1), colTop + 1.9, Z + Math.sin(am) * (RC + 2.1), 0.4, 1.4, ch * 0.9, -am, st('#ffd98a', KIND.RUNE, { glow: 1.2, collide: false }))
    B.boxYaw(X + Math.cos(am) * (RC + 0.4), colTop + 3.8, Z + Math.sin(am) * (RC + 0.4), 4.2, 0.8, ch, -am, goldN)
  }
  anchors.path(ringPts(X, colTop + 4, Z, RC + 1, 26).concat([[X + RC + 1, colTop + 4, Z]]), 2)
  // crown of carved timber ribs rising to a gilded finial
  const APEX = colTop + 40
  const ribPt = (a, t) => {
    const r = (RC - 1) * Math.pow(1 - t, 1.15)
    const yy = colTop + 4 + (APEX - colTop - 4) * Math.sin(t * Math.PI / 2) ** 1.25
    return [X + Math.cos(a) * r, yy, Z + Math.sin(a) * r]
  }
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * TAU + Math.PI / 26 * 0
    const pts = []
    for (let j = 0; j <= 14; j++) pts.push(ribPt(a, j / 14))
    B.tube(pts, (j) => 1.25 - 0.7 * j, 6, k % 2 ? timber : st('#5a3a28', KIND.WOOD, NO))
    if (k % 2 === 0) anchors.path(pts.filter((_, j) => j % 3 === 0 || j === 14), 0.9)
    // gold collar where the rib lands on the architrave
    B.sphere(pts[0][0], pts[0][1] + 0.5, pts[0][2], 1.7, 1.7, 1.7, 6, 4, goldN)
    if (k % 2 === 0) dragonHead(B, X + Math.cos(a) * (RC + 3.2), colTop + 5.2, Z + Math.sin(a) * (RC + 3.2), outYaw(a), -0.35, 1.9)
  }
  for (const t of [0.18, 0.34, 0.5]) {
    const pts = []
    for (let k = 0; k < 26; k++) pts.push(ribPt((k / 26) * TAU, t))
    closedTube(B, pts, 0.55, 5, goldN)
  }
  {
    const pr = []
    for (let j = 0; j <= 8; j++) { const p = ribPt(0, 0.5 + (j / 8) * 0.5); pr.push([Math.hypot(p[0] - X, p[2] - Z) + 0.3, p[1]]) }
    B.lathe(X, Z, pr.slice().reverse(), 26, st('#e6b84e', KIND.SHIELD, { glow: 0.25, collide: false }))
  }
  B.sphere(X, APEX + 1.5, Z, 3.0, 3.0, 3.0, 10, 8, gold)
  B.rod([X, APEX + 3, Z], [X, APEX + 24, Z], 1.1, 0.0, 8, gold, { capTop: false })
  for (let k = 0; k < 13; k++) { // 13 pennant spears
    const a = (k / 13) * TAU
    spear(B, [X + Math.cos(a) * 2, APEX + 3, Z + Math.sin(a) * 2], [X + Math.cos(a) * 9, APEX + 15, Z + Math.sin(a) * 9], 3, C.timber2, C.gold, 0.3)
  }
  anchors.point(X, APEX + 24, Z, 3)
  anchors.cylinder(X, APEX - 6, Z, 3, 26)
  pois.push({ type: 'apple-spot', x: X, y: APEX + 12, z: Z + 10 })
  // 13 high seats in a ring: carved crested backs, beast-headed arms, footstool and step; the chief seat is gilded
  const backG = new THREE.ExtrudeGeometry(new THREE.Shape([[-1.9, 0], [1.9, 0], [1.9, 5.2], [1.3, 5.9], [1.3, 7.5], [0.5, 8.1], [0, 9.9], [-0.5, 8.1], [-1.3, 7.5], [-1.3, 5.9], [-1.9, 5.2]].map(([x, y]) => new THREE.Vector2(x, y))),
    { depth: 0.7, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 1, curveSegments: 1 })
  backG.translate(0, 0, -0.35)
  const walnut = '#6a4128', ink = st('#2a1a14', KIND.PAINT, NO)
  const cushion = st('#a84a2e', KIND.CLOTH, NO), runeG = st('#ffd98a', KIND.RUNE, { glow: 1.4, collide: false })
  const lampG = st('#ffb85a', KIND.PLAIN, { glow: 2.2, collide: false })
  for (let k = 0; k < 13; k++) {
    const a = (k / 13) * TAU - Math.PI / 2
    const big = k === 0
    const s = big ? 1.5 : 1.0
    const frame = big ? goldN : st(walnut, KIND.WOOD, { jitter: 0.04, collide: false })
    const trim = st('#e0b04a', KIND.GOLD, { jitter: 0.04, collide: false })
    B.push(X + Math.cos(a) * 24, F, Z + Math.sin(a) * 24, outYaw(a) + Math.PI, 0, 0, s, s, s)
    // stepped plinth and footstool
    bev(B, 0, 0, 0, 7.0, 5.8, 0.55, 0.45, st(C.stone2, KIND.STONE, { aoLow: 0.5 }))
    bev(B, 0, 0.55, -0.4, 5.8, 4.6, 0.45, 0.4, capS)
    bev(B, 0, 1.0, -0.4, 5.9, 4.7, 0.1, 0.4, goldN)
    bev(B, 0, 0.55, 2.4, 2.8, 1.0, 0.5, 0.25, frame)
    B.box(0, 1.07, 2.4, 2.2, 0.1, 0.7, cushion)
    // seat block, cushion, carved front
    bev(B, 0, 1.1, -0.3, 3.5, 3.1, 1.5, 0.4, frame)
    knot(B, 0, 1.85, 1.28, 0, 2.7, 0.7, goldN, ink)
    for (const sy of [1.12, 2.55]) bev(B, 0, sy - 0.04, -0.3, 3.7, 3.3, 0.1, 0.42, trim)
    bev(B, 0, 2.6, -0.3, 2.9, 2.6, 0.3, 0.3, cushion)
    // arms ending in beast heads
    for (const sx of [-1, 1]) {
      bev(B, sx * 1.95, 2.6, -0.3, 0.7, 2.7, 0.8, 0.2, frame)
      B.box(sx * 1.95, 3.42, -0.3, 0.85, 0.1, 2.85, trim)
      dragonHead(B, sx * 1.95, 3.1, 1.3, sx * 0.12, 0.1, 0.3, big ? C.gold : walnut, C.gold)
    }
    // tall back: stepped crown, knotwork band, rune glyphs, crest
    _m.compose(_p.set(0, 2.3, -1.95), _q.identity(), _one.set(1, 0.85, 1)); B.geometry(backG, frame, _m); _one.set(1, 1, 1)
    knot(B, 0, 4.1, -1.43, 0, 2.9, 0.6, goldN, ink)
    knot(B, 0, 8.1, -1.43, 0, 1.9, 0.45, goldN, ink)
    runeRow(B, 0, 6.3, -1.42, 0, 3, 0.62, 1.1, 'th' + k, 2.4)
    knot(B, 0, 4.9, -2.47, Math.PI, 3.0, 0.7, goldN, ink)
    B.push(0, 7.0, -2.48, 0, Math.PI / 2); B.cylinder(0, 0, 0, 1.0, 1.0, 0.1, 14, trim, { capTop: true }); B.cylinder(0, -0.02, 0, 0.55, 0.55, 0.1, 10, ink, { capTop: true }); B.pop()
    B.sphere(0, 11.15, -1.95, 0.5, 0.5, 0.5, 6, 4, lampG) // an amber lamp-orb crest: the seats still read at night
    B.rod([0, 11.4, -1.95], [0, 13.0, -1.95], 0.25, 0.0, 5, goldN, { capTop: false })
    for (const sx of [-1, 1]) {
      if (!big) { B.rod([sx * 2.15, 2.3, -1.95], [sx * 2.15, 8.9, -1.95], 0.3, 0.26, 6, frame); B.rod([sx * 2.15, 8.8, -1.95], [sx * 2.15, 10.4, -1.95], 0.3, 0.0, 6, goldN, { capTop: false }) }
      B.sphere(sx * 2.15, 3.6, -1.95, 0.4, 0.4, 0.4, 6, 4, goldN)
    }
    if (big) {
      for (const sx of [-1, 1]) { bev(B, sx * 2.4, 0.6, -2.0, 0.7, 0.7, 10.6, 0.15, frame); B.box(sx * 2.4, 5.0, -1.64, 0.5, 0.9, 0.1, runeG); dragonHead(B, sx * 2.4, 11.4, -1.4, 0, 0.3, 0.9) }
      B.gableRoof(0, 11, -0.8, 6.6, 4.4, 3.2, st(C.gold, KIND.GOLD, NO), { overhang: 0.8 })
    }
    B.pop()
  }
  // central hearth
  brazier(B, X, F, Z, 3.0)
  B.cylinder(X, F, Z, 5.4, 5.4, 0.5, 16, st(C.stone2, KIND.STONE, NO), { capTop: true })
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; brazier(B, X + Math.cos(a) * 46, y0 + 7.5 * 0 + 5, Z + Math.sin(a) * 46, 1.2) }
  anchors.cylinder(X, y0, Z, 52, 8)
}

// =============================================================================================
// BREIÐABLIK: pale marble and gold, colonnades, slender towers
// =============================================================================================
async function breidablik(ctx, B) {
  const L = LANDMARKS.breidablik
  const { anchors, pois } = ctx
  const X = L.x, Z = L.z, y0 = L.pad
  const yaw = Math.atan2(0.51, -0.86) // local +z faces the Shining Road
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const W = (lx, lz) => [X + lx * cy + lz * sy, Z - lx * sy + lz * cy]
  const v1 = W(-60, 130), v2 = W(34, 96)
  ctx.layout.VIEWS.breidablik = [[v1[0], y0 + 46, v1[1]], [X, y0 + 26, Z]]
  ctx.layout.VIEWS.breidablikClose = [[v2[0], y0 + 14, v2[1]], [X, y0 + 16, Z]]
  const mar = st(C.marble, KIND.MARBLE, { glow: 0.1, aoLow: 0.6, jitter: 0.015 })
  const marN = st(C.marble, KIND.MARBLE, { glow: 0.1, collide: false })
  const mar2 = st('#d9d3c4', KIND.MARBLE, { glow: 0.06, aoLow: 0.7 })
  const gold = st('#e0b04a', KIND.GOLD, { glow: 0.25 })
  const goldN = st('#e0b04a', KIND.GOLD, { glow: 0.25, collide: false })
  const glowW = st('#ffe9b8', KIND.PLAIN, { glow: 1.6, collide: false })
  const glowO = st('#ffc870', KIND.PLAIN, { glow: 1.2, collide: false })
  const F = y0 + 4.5
  B.push(X, 0, Z, yaw)
  // stylobate and stairs
  let yb = y0 - 3
  for (const [hx, hz, top] of [[36, 52, y0 + 1.5], [34, 50, y0 + 3], [32, 48, y0 + 4.5]]) {
    B.box(0, (yb + top) / 2, 0, hx * 2, top - yb, hz * 2, mar2, { bottom: false })
    B.box(0, top - 0.15, 0, hx * 2 + 0.6, 0.3, hz * 2 + 0.6, marN)
    yb = top - 1
  }
  stairs(B, 0, 48, 0, 1, 30, F, y0, 16, mar)
  stairs(B, 0, -48, 0, -1, 18, F, y0, 14, mar)
  stairs(B, 32, 0, 1, 0, 16, F, y0, 14, mar)
  stairs(B, -32, 0, -1, 0, 16, F, y0, 14, mar)
  // cella
  B.box(0, F + 12, 0, 34, 24, 66, mar, { bottom: false })
  for (const sz of [-1, 1]) arch(B, 9, 14, glowO, 0, F, sz * 33.1, sz > 0 ? 0 : Math.PI)
  for (const sz of [-1, 1]) arch(B, 5.6, 11.5, glowW, 0, F + 0.1, sz * 33.2, sz > 0 ? 0 : Math.PI)
  for (const sx of [-1, 1]) for (let k = 0; k < 7; k++) {
    arch(B, 3.4, 8.5, glowO, sx * 17.1, F + 5, -27 + k * 9, sx > 0 ? Math.PI / 2 : -Math.PI / 2)
    B.box(sx * 17.2, F + 20.5, -27 + k * 9, 0.3, 0.6, 5.2, goldN)
  }
  B.box(0, F + 23.6, 0, 35, 0.8, 67, gold)
  // peristyle
  const colH = 22
  const cols = []
  for (let k = 0; k < 9; k++) for (const sz of [-1, 1]) cols.push([-24 + k * 6, sz * 42])
  for (let k = 1; k < 12; k++) for (const sx of [-1, 1]) cols.push([sx * 24, -42 + k * 7])
  for (const [cx, cz] of cols) {
    B.box(cx, F + 0.4, cz, 3.2, 0.8, 3.2, mar2)
    B.cylinder(cx, F + 0.8, cz, 1.3, 1.05, colH - 2.6, 10, mar, { capTop: false })
    B.cylinder(cx, F + colH - 1.8, cz, 1.05, 1.9, 1.8, 10, gold, { capTop: true })
    B.box(cx, F + colH - 0.4, cz, 4.4, 0.8, 4.4, mar2)
    B.cylinder(cx, F + 0.8, cz, 1.4, 1.4, 0.5, 10, goldN, { capTop: false })
  }
  for (const a of [[-24, -42], [24, -42], [-24, 42], [24, 42], [0, 42], [0, -42]]) { const w = W(a[0], a[1]); anchors.cylinder(w[0], F, w[1], 1.6, colH) }
  // entablature, roof, pediments
  for (const sz of [-1, 1]) {
    B.box(0, F + colH + 2.0, sz * 42, 54, 3.2, 4.6, mar)
    B.box(0, F + colH + 2.0, sz * 44.4, 54.4, 1.2, 0.3, st('#ffd98a', KIND.RUNE, { glow: 0.8, collide: false }))
    B.box(0, F + colH + 3.8, sz * 42, 55, 0.5, 5.2, gold)
  }
  for (const sx of [-1, 1]) {
    B.box(sx * 24, F + colH + 2.0, 0, 4.6, 3.2, 88, mar)
    B.box(sx * 24, F + colH + 3.8, 0, 5.2, 0.5, 89, gold)
  }
  const roofY = F + colH + 4.0
  B.gableRoof(0, roofY, 0, 56, 90, 15, st('#f0c860', KIND.GOLD, { glow: 0.4, jitter: 0.03, rough: 0.5 }), { overhang: 2.2, endOverhang: 1.4, gables: true, gableStyle: mar, thickness: 0.9, underStyle: mar2 })
  B.cylinder(0, roofY + 15, 0, 0, 0, 0, 3, goldN)
  B.beam([0, roofY + 15.3, -46], [0, roofY + 15.3, 46], 1.4, 1.2, gold)
  for (const sz of [-1, 1]) {
    // sunburst on the pediment
    B.push(0, roofY + 6, sz * 45.2, sz > 0 ? 0 : Math.PI)
    B.cylinder(0, 0, 0, 3.2, 3.2, 0.5, 20, gold, { capTop: false })
    B.push(0, 0, 0, 0, Math.PI / 2, 0)
    B.cylinder(0, 0, 0, 3.2, 3.2, 0.6, 20, gold, { capTop: true })
    B.pop()
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU
      B.beam([Math.cos(a) * 4, Math.sin(a) * 4, 0.3], [Math.cos(a) * (k % 2 ? 7 : 9.5), Math.sin(a) * (k % 2 ? 7 : 9.5) * 0.8, 0.3], 0.5, 0.3, goldN)
    }
    B.pop()
    for (const sd of [-1, 1]) {
      const pts = [[sd * 29, roofY - 2.6, sz * 46.8], [sd * 20, roofY + 3.2, sz * 46.8], [sd * 10, roofY + 9.4, sz * 46.8], [0, roofY + 15.2, sz * 46.8], [-sd * 4, roofY + 19.6, sz * 46.8], [-sd * 8, roofY + 24.6, sz * 46.8]]
      B.tube(pts, 0.75, 6, gold, { capEnd: true })
      B.sphere(...pts[5], 1.3, 1.3, 1.3, 8, 6, glowW)
      B.sphere(...pts[0], 1.5, 1.5, 1.5, 8, 6, glowW)
    }
  }
  anchors.segment([...W(0, -46).slice(0, 1), roofY + 15, W(0, -46)[1]], [W(0, 46)[0], roofY + 15, W(0, 46)[1]], 1.6)
  anchors.box(X, F + colH + 8, Z, 56, 16, 90, yaw)
  B.pop()
  // four slender marble sun-obelisks crowned with gilded spears
  for (const [lx, lz] of [[-46, -34], [46, -34], [-46, 34], [46, 34]]) {
    const [tx, tz] = W(lx, lz)
    B.push(tx, 0, tz, yaw)
    B.box(0, y0 + 2, 0, 11, 6, 11, mar2, { bottom: false })
    B.box(0, y0 + 4.2, 0, 11.8, 0.8, 11.8, gold)
    let yy = y0 + 4.6
    for (let k = 0; k < 5; k++) {
      const w = 7.4 - k * 0.95
      B.box(0, yy + 7, 0, w, 14, w, mar, { bottom: false })
      for (let f = 0; f < 4; f++) {
        const a = f * Math.PI / 2
        arch(B, 1.3, 5.2, glowO, Math.sin(a) * (w / 2 + 0.1), yy + 4.5, Math.cos(a) * (w / 2 + 0.1), a)
      }
      B.box(0, yy + 14.2, 0, w + 0.9, 1.0, w + 0.9, gold)
      yy += 14.6
    }
    const topY = yy
    B.box(0, topY + 0.6, 0, 7.6, 1.2, 7.6, gold)
    B.hipRoof(0, topY + 1.2, 0, 4.6, 4.6, 9, st('#f0c860', KIND.GOLD, { glow: 0.35 }), { overhang: 0.6 })
    B.sphere(0, topY + 12.2, 0, 1.8, 1.8, 1.8, 8, 6, glowW)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU
      spear(B, [Math.cos(a) * 1.5, topY + 11.5, Math.sin(a) * 1.5], [Math.cos(a) * 6.5, topY + 18.5, Math.sin(a) * 6.5], 2.4, '#e0b04a', '#f0c860', 0.28)
    }
    B.rod([0, topY + 13.5, 0], [0, topY + 24, 0], 0.5, 0.0, 6, goldN, { capTop: false })
    B.pop()
    anchors.cylinder(tx, y0, tz, 4.6, yy - y0)
    anchors.point(tx, topY + 24, tz, 2)
    anchors.point(tx, topY + 8, tz, 3)
    pois.push({ type: 'apple-spot', x: tx, y: topY + 14, z: tz })
  }
  // avenue of light columns leading to the stairs
  for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) {
    const [ax, az] = W(sx * 15, 66 + k * 5.5)
    B.cylinder(ax, y0, az, 1.1, 0.8, 15, 10, mar, { capTop: true })
    B.cylinder(ax, y0 + 15, az, 0.9, 1.4, 1.3, 10, goldN, { capTop: true })
    B.sphere(ax, y0 + 17.4, az, 1.5, 1.5, 1.5, 8, 6, glowW)
    if (k % 2 === 0) anchors.cylinder(ax, y0, az, 1.2, 17)
  }
  // low marble steps and braziers by the front stair
  for (const sx of [-1, 1]) { const [bx, bz] = W(sx * 18, 49); brazier(B, bx, F, bz, 1.3) }
  const [px, pz] = W(0, 60)
  pois.push({ type: 'apple-spot', x: px, y: y0 + 1, z: pz })
}

// =============================================================================================
// FORGES OF IÐAVÖLLR: dwarf-built halls, chimneys, giant anvil
// =============================================================================================
async function forge(ctx, B) {
  const L = LANDMARKS.forge
  const { anchors, pois } = ctx
  const X = L.x, Z = L.z, y0 = L.pad
  ctx.layout.VIEWS.forge = [[X + 110, y0 + 46, Z + 120], [X, y0 + 22, Z - 20]]
  ctx.layout.VIEWS.forgeHearth = [[X + 2, y0 + 12, Z + 34], [X - 24, y0 + 10, Z + 8]]
  ctx.layout.VIEWS.forgeClose = [[X + 22, y0 + 10, Z + 52], [X, y0 + 6, Z - 10]]
  const rng = ctx.rng('forge')
  const rock = st('#7a6c5e', KIND.STONE, { aoLow: 0.35, jitter: 0.06 })
  const rockD = st('#5f544a', KIND.STONE, { aoLow: 0.35, jitter: 0.06 })
  const soot = st('#2d2a29', KIND.STONE, { aoLow: 0.5, jitter: 0.05 })
  const sootN = st('#2d2a29', KIND.STONE, { collide: false })
  const iron = st('#34353c', KIND.IRON, { jitter: 0.05 })
  const ironN = st('#34353c', KIND.IRON, { collide: false })
  const slate = st(C.slate, KIND.SHINGLE, { jitter: 0.06, aoLow: 0.8 })
  const turf = st(C.turf, KIND.TURF, { jitter: 0.05 })
  const timber = st(C.timber2, KIND.WOOD, { jitter: 0.05 })
  const fireO = st('#ff6a1a', KIND.PLAIN, { glow: 2.8, collide: false })
  const fireY = st('#ffc060', KIND.PLAIN, { glow: 3.2, collide: false })
  const ember = st('#ff5a14', KIND.PLAIN, { glow: 2.2, collide: false })

  // forecourt: dark cobbles and soot
  B.cylinder(X, y0 - 0.1, Z, 62, 62, 0.5, 32, st('#8f8272', KIND.STONE, { jitter: 0.03, aoLow: 0.9 }), { capTop: true })
  B.cylinder(X, y0 + 0.35, Z - 2, 34, 34, 0.08, 28, st('#7a6e63', KIND.STONE, NO), { capTop: true })
  B.cylinder(X, y0 + 0.4, Z + 2, 24, 24, 0.08, 24, st('#675c54', KIND.STONE, NO), { capTop: true })
  B.cylinder(X, y0 + 0.45, Z + 6, 14, 14, 0.08, 20, st('#554b45', KIND.STONE, NO), { capTop: true })

  const hall = (hx, hz, len, wid, wallH, roofH, yw, roofStyle, nm) => {
    B.push(hx, y0, hz, yw)
    B.box(0, wallH / 2 - 0.3, 0, wid, wallH + 0.6, len, rock, { bottom: false })
    // soot-darkened upper wall and base
    B.box(0, wallH - 1.6, 0, wid + 0.5, 3.2, len + 0.5, rockD)
    B.box(0, 0.8, 0, wid + 1.6, 1.6, len + 1.6, soot)
    B.gableRoof(0, wallH, 0, wid, len, roofH, roofStyle, { overhang: 1.6, endOverhang: 1.6, thickness: 0.7, underStyle: timber, gables: true, gableStyle: rock })
    B.beam([0, wallH + roofH + 0.3, -len / 2 - 1.5], [0, wallH + roofH + 0.3, len / 2 + 1.5], 0.9, 0.9, st('#3a3a42', KIND.IRON, NO))
    // timber studs
    for (let k = -3; k <= 3; k++) {
      B.box(wid / 2 + 0.2, wallH / 2, k * len / 7, 0.7, wallH, 0.7, timber)
      B.box(-wid / 2 - 0.2, wallH / 2, k * len / 7, 0.7, wallH, 0.7, timber)
    }
    // furnace mouths in the gable end
    const nm2 = nm
    for (let k = 0; k < nm2; k++) {
      const fx = (k - (nm2 - 1) / 2) * (wid / nm2) * 0.95
      B.box(fx, 4.7, len / 2 + 0.7, 6.4, 8.4, 1.6, soot)
      arch(B, 5.4, 5.9, st('#6a5c4e', KIND.STONE, NO), fx, 0.1, len / 2 + 1.51, 0)
      B.box(fx, 8.5, len / 2 + 1.62, 0.9, 1.1, 0.35, st(C.gold, KIND.GOLD, NO))
      arch(B, 4.6, 5.8, st('#2a1410', KIND.PLAIN, NO), fx, 0.2, len / 2 + 1.55, 0)
      arch(B, 3.8, 5.0, fireO, fx, 0.3, len / 2 + 1.6, 0)
      arch(B, 2.2, 3.4, fireY, fx, 0.4, len / 2 + 1.65, 0)
      B.box(fx, 5.4, len / 2 + 1.2, 6.8, 0.8, 0.8, iron)
      B.sphere(fx, 0.7, len / 2 + 3.4, 2.2, 0.8, 1.6, 6, 4, st('#ff8a30', KIND.PLAIN, { glow: 1.2, collide: false }))
      // soot streak above the mouth
      B.box(fx, 11.5, len / 2 + 0.1, 4.0, 7.0, 0.12, sootN)
    }
    B.pop()
  }
  const chimney = (cx, cz, base, h, r0, r1) => {
    B.cylinder(cx, base, cz, r0 + 1.2, r0 + 0.6, 4, 10, rock, { capTop: false })
    B.cylinder(cx, base + 4, cz, r0, r1, h, 10, rock, { capTop: false })
    const dark = st('#34302e', KIND.STONE, NO)
    B.cylinder(cx, base + h * 0.72, cz, r0 * 0.92 - (r0 - r1) * 0.7, r1 + 0.1, h * 0.28 + 4, 10, dark, { capTop: false })
    for (let k = 1; k < 4; k++) { const yy = base + 4 + h * k * 0.22, rr = lerp(r0, r1, k * 0.22); B.cylinder(cx, yy, cz, rr + 0.45, rr + 0.45, 0.9, 10, iron, { capTop: false }) }
    const yt = base + 4 + h
    B.lathe(cx, cz, [[r1, yt - 2], [r1 + 1.2, yt + 0.4], [r1 + 1.6, yt + 2.2], [r1 + 0.6, yt + 2.2]], 10, st('#2b2927', KIND.STONE, NO))
    B.cylinder(cx, yt + 1.4, cz, r1 + 0.1, r1 + 0.1, 0.3, 10, fireO, { capTop: true })
    B.cylinder(cx, yt + 1.4, cz, r1 * 0.55, 0.2, 5.0, 8, st('#ff7a20', KIND.PLAIN, { glow: 2.6, collide: false }), { capTop: false })
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; B.box(cx + Math.cos(a) * (r1 + 1.4), yt - 1.5, cz + Math.sin(a) * (r1 + 1.4), 0.4, 3.4, 0.4, ember) }
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; B.boxYaw(cx + Math.cos(a) * (r0 + 0.1), base + 4 + h * 0.22, cz + Math.sin(a) * (r0 + 0.1), 1.0, h * 0.44, 1.3, -a, rock) }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; B.boxYaw(cx + Math.cos(a) * (r1 + 1.15), yt + 2.6, cz + Math.sin(a) * (r1 + 1.15), 0.9, 1.1, 1.3, -a, st('#2b2927', KIND.STONE, NO)) }
    anchors.cylinder(cx, base, cz, r0 + 0.5, h + 6)
    anchors.point(cx, yt + 4, cz, 2)
  }
  // main forge hall (north), two side halls
  hall(X, Z - 44, 50, 34, 17, 13, 0, slate, 3)
  hall(X - 52, Z - 6, 34, 24, 13, 9, -Math.PI / 2 + 0.0, turf, 2)
  hall(X + 52, Z - 6, 34, 24, 13, 9, Math.PI / 2, turf, 2)
  anchors.box(X, y0 + 15, Z - 44, 36, 30, 52, 0)
  anchors.box(X - 52, y0 + 11, Z - 6, 36, 22, 26, 0)
  anchors.box(X + 52, y0 + 11, Z - 6, 36, 22, 26, 0)
  chimney(X - 10, Z - 54, y0 + 28, 50, 4.4, 3.2)
  chimney(X + 12, Z - 58, y0 + 28, 36, 4.0, 3.0)
  chimney(X - 58, Z + 4, y0 + 18, 42, 3.6, 2.8)
  chimney(X + 58, Z + 4, y0 + 18, 34, 3.4, 2.6)
  // two round smelting towers with fire mouths at the base and glowing crowns
  for (const sx of [-1, 1]) {
    const tx = X + sx * 28, tz = Z - 74
    B.cylinder(tx, y0, tz, 11, 7.5, 62, 14, rock, { capTop: false })
    B.cylinder(tx, y0 + 38, tz, 9.6, 7.6, 24, 14, st('#3a3633', KIND.STONE, NO), { capTop: false })
    for (let k = 0; k < 4; k++) B.cylinder(tx, y0 + 10 + k * 14, tz, 10.6 - k * 1.1, 10.6 - k * 1.1, 1.1, 14, iron, { capTop: false })
    B.lathe(tx, tz, [[7.5, y0 + 60], [9.4, y0 + 63], [10.6, y0 + 67], [9.0, y0 + 67.6]], 14, sootN)
    B.cylinder(tx, y0 + 66.4, tz, 9.0, 9.0, 0.4, 14, fireO, { capTop: true })
    B.cylinder(tx, y0 + 66.6, tz, 5, 0.5, 8, 10, st('#ff8a2a', KIND.PLAIN, { glow: 2.8, collide: false }), { capTop: false })
    for (let k = 0; k < 3; k++) { const a = (k - 1) * 0.5 + Math.PI / 2; arch(B, 3.6, 5.0, fireO, tx + Math.cos(a) * 10.4, y0 + 1.0, tz + Math.sin(a) * 10.4, outYaw(a)) ; arch(B, 2.2, 3.2, fireY, tx + Math.cos(a) * 10.5, y0 + 1.2, tz + Math.sin(a) * 10.5, outYaw(a)) }
    anchors.cylinder(tx, y0, tz, 9, 66)
    anchors.point(tx, y0 + 76, tz, 2)
    pois.push({ type: 'apple-spot', x: tx, y: y0 + 68, z: tz })
  }
  // the giant anvil: horn, face, waisted body and foot on a banded timber stump
  {
    const ax = X, az = Z + 8
    const steel = st('#3d3e46', KIND.IRON, { jitter: 0.03 })
    const faceS = st('#70737f', KIND.IRON, { rough: 0.25 })
    const stump = st('#4a3322', KIND.WOOD, { jitter: 0.05, aoLow: 0.5 })
    const gilt = st(C.gold, KIND.GOLD, NO), ink = st('#1f1a18', KIND.PAINT, NO)
    B.push(ax, y0, az, 0.35)
    B.cylinder(0, 0, 0, 6.6, 5.6, 5.0, 12, stump, { capTop: true })
    for (const h of [0.8, 4.0]) { const r = lerp(6.6, 5.6, h / 5) + 0.15; B.cylinder(0, h, 0, r, r, 0.5, 12, ironN, { capTop: false }) }
    for (let k = 0; k < 6; k++) { const an = k * 1.05 + 0.3; B.rod([Math.cos(an) * 5.4, 2.2, Math.sin(an) * 5.4], [Math.cos(an) * 8.2, 0.0, Math.sin(an) * 8.2], 1.1, 0.4, 5, stump) }
    bev(B, 0, 5.0, 0, 13, 7.6, 1.3, 0.9, iron)
    knot(B, 0, 5.65, 3.82, 0, 10.6, 0.9, gilt, ink)
    frust(B, 0, 6.3, 0, 3.4, 2.5, 2.4, 2.0, 2.2, steel)
    frust(B, 0, 8.5, 0, 2.4, 2.0, 4.6, 2.9, 1.9, steel)
    bev(B, 0, 10.4, 0, 14, 6.4, 1.8, 0.8, steel)
    bev(B, 0, 12.2, 0, 13.6, 5.8, 0.3, 0.4, faceS)
    B.tube([[6.5, 11.4, 0], [10, 11.0, 0], [14.5, 10.9, 0], [18.5, 11.6, 0], [21.5, 13.0, 0]], (t) => 2.6 * Math.pow(1 - t, 0.8) + 0.2, 8, steel)
    bev(B, -8.2, 10.8, 0, 3.6, 4.4, 1.4, 0.6, steel)
    B.box(-4.5, 12.52, 0.9, 0.9, 0.06, 0.9, ink); B.box(-8.2, 12.22, 0, 0.7, 0.06, 0.7, ink)
    B.box(0, 12.56, 0, 12, 0.08, 3.2, st('#ff8a40', KIND.PLAIN, { glow: 1.4, collide: false }))
    B.box(-1.5, 12.95, 0.5, 7, 0.9, 2.2, st('#ff7a30', KIND.PLAIN, { glow: 2.2, collide: false })) // hot ingot
    B.pop()
    // the great hammer leaning on the court: shaped head, banded grip
    B.push(ax - 12, y0, az + 12, -0.5, 0, 0.35)
    B.tube([[0, 0, 0], [0.12, 6, 0], [0, 12, 0], [-0.1, 17, 0]], (t) => 0.8 - 0.2 * t, 6, timber)
    for (const h of [1.2, 3.2]) B.cylinder(0, h, 0, 0.95, 0.95, 0.5, 8, ironN, { capTop: false })
    bev(B, 0, 15.5, 0, 9.4, 4.4, 4.2, 0.8, iron)
    bev(B, -4.9, 15.8, 0, 1.0, 5.0, 3.6, 0.3, steel)
    B.rod([4.6, 17.6, 0], [7.0, 17.6, 0], 2.0, 0.9, 8, iron)
    B.pop()
    anchors.box(ax, y0 + 8, az, 24, 16, 10, 0.35)
    anchors.point(ax - 12, y0 + 20, az + 12, 2)
  }
  // the stone hearth: ember bed, carved hood and tall flue, bellows on a stand, tool rack, quench trough
  {
    const hx = X - 24, hz = Z + 8
    const gilt = st(C.gold, KIND.GOLD, NO), ink = st('#1f1a18', KIND.PAINT, NO)
    B.push(hx, y0, hz, Math.PI / 2)
    bev(B, 0, 0, 0, 13, 10, 4.2, 0.9, rockD)
    bev(B, 0, 4.2, 0, 13.6, 10.6, 0.5, 0.4, st('#8a7d6e', KIND.STONE, { jitter: 0.03 }))
    bev(B, 0, 4.7, 0.6, 9.8, 6.6, 0.3, 0.7, st('#2a1410', KIND.STONE, NO))
    bev(B, 0, 5.0, 0.6, 8.8, 5.6, 0.35, 0.6, ember)
    bev(B, 0, 5.3, 0.6, 5.0, 3.2, 0.05, 0.5, st('#ffb040', KIND.PLAIN, { glow: 2.8, collide: false }))
    B.flame(-1.7, 5.35, 0.6, 1.2); B.flame(1.9, 5.35, 0.9, 1.0)
    bev(B, 0, 4.6, -3.9, 12.4, 2.4, 12.4, 0.5, rock)
    for (const sx of [-1, 1]) { bev(B, sx * 5.7, 4.7, 3.5, 1.7, 1.7, 5.7, 0.4, rock); bev(B, sx * 5.7, 6.2, 3.5, 2.1, 2.1, 0.5, 0.4, gilt) }
    bev(B, 0, 10.4, -0.4, 13.2, 9.8, 1.4, 0.5, rock)
    knot(B, 0, 11.1, 4.52, 0, 11, 0.9, gilt, ink)
    frust(B, 0, 11.8, -0.4, 6.3, 4.8, 2.0, 1.6, 5.2, rock)
    bev(B, 0, 17, -0.4, 3.8, 3.4, 13, 0.6, rock)
    for (const y of [20, 25]) bev(B, 0, y, -0.4, 4.4, 4.0, 0.6, 0.6, iron)
    bev(B, 0, 30, -0.4, 5.4, 5.0, 1.0, 0.8, sootN)
    B.box(0, 31.2, -0.4, 4.2, 0.3, 3.8, st('#ff8a40', KIND.PLAIN, { glow: 1.6, collide: false }))
    runeRow(B, 0, 8.2, -2.55, 0, 3, 1.6, 1.3, 'hearth', 1.6, '#ff9a3c')
    anchors.cylinder(hx, y0, hz, 6, 31)
    // bellows on a stand, nozzle into the fire
    B.push(12.2, 4.4, 0.6, -Math.PI / 2)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(sx * 1.4, -2.2, sz * 2.4, 0.7, 4.4, 0.7, timber)
    B.box(0, -3.4, 0, 3.4, 0.5, 0.5, timber)
    bev(B, 0, 0, 0, 3.4, 6.6, 0.4, 0.15, timber)
    frust(B, 0, 0.4, -0.4, 1.5, 3.0, 1.2, 1.0, 1.7, st('#6a4a34', KIND.CLOTH, NO))
    B.push(0, 2.1, 3.0, 0, 0.28, 0); B.box(0, 0.2, -3.3, 3.4, 0.4, 6.6, timber); B.pop()
    B.rod([0, 1.0, 3.0], [0, 1.1, 8.0], 0.75, 0.4, 8, ironN)
    B.rod([0, 3.4, -3.0], [0, 7.0, -4.8], 0.35, 0.3, 5, timber); B.sphere(0, 7.2, -4.9, 0.6, 0.6, 0.6, 6, 4, ironN)
    B.pop()
    // tool rack
    B.push(-10.5, 0, 0, Math.PI / 2)
    for (const sx of [-1, 1]) B.box(sx * 3.6, 4.75, 0, 0.7, 9.5, 0.7, timber)
    B.box(0, 9.3, 0, 8, 0.7, 0.8, timber)
    for (const y of [8.0, 5.0]) B.box(0, y, 0.55, 7.4, 0.35, 0.35, ironN)
    for (let k = 0; k < 6; k++) {
      const x = -3.0 + k * 1.2
      if (k % 3 === 0) { B.rod([x, 7.9, 0.9], [x - 0.35, 3.8, 1.0], 0.18, 0.12, 4, ironN); B.rod([x + 0.5, 7.9, 0.9], [x + 0.85, 3.8, 1.0], 0.18, 0.12, 4, ironN) }
      else if (k % 3 === 1) { B.rod([x, 7.9, 0.9], [x, 3.2, 0.9], 0.2, 0.18, 4, timber); bev(B, x, 2.4, 0.9, 1.5, 1.1, 1.1, 0.3, iron) }
      else { B.rod([x, 4.9, 0.9], [x, 1.6, 0.9], 0.2, 0.08, 4, ironN); B.sphere(x, 1.5, 0.9, 0.16, 0.16, 0.16, 4, 3, st('#ff7a20', KIND.PLAIN, { glow: 1.8, collide: false })) }
    }
    B.pop()
    B.pop()
    // quench trough with a half-quenched blade
    B.push(X + 14, y0, Z - 5, -0.3)
    for (const sx of [-1, 1]) bev(B, sx * 5.6, 0, 0, 2.2, 4.6, 1.0, 0.5, rockD)
    B.box(0, 1.8, 0, 15, 0.4, 5.6, timber)
    for (const sz of [-1, 1]) B.box(0, 2.9, sz * 2.55, 15, 2.2, 0.5, timber)
    for (const sx of [-1, 1]) B.box(sx * 7.25, 2.9, 0, 0.5, 2.2, 5.6, timber)
    for (const x of [-5.5, 0, 5.5]) B.box(x, 2.95, 0, 0.45, 2.45, 5.85, iron)
    B.box(0, 3.7, 0, 14.2, 0.1, 4.6, st('#35546e', KIND.PLAIN, { rough: 0.05, collide: false }))
    B.beam([4.5, 5.6, -0.4], [-2.5, 3.6, 0.2], 0.7, 0.25, st('#ff7a30', KIND.PLAIN, { glow: 1.8, collide: false }))
    B.pop()
  }
  // timber gantry crane with chain and bucket
  {
    const gx = X + 30, gz = Z + 20
    for (const sx of [-1, 1]) { B.cylinder(gx + sx * 7, y0, gz, 1.1, 0.8, 30, 6, timber); B.beam([gx + sx * 7, y0 + 9, gz + 8], [gx + sx * 7, y0 + 24, gz], 0.7, 0.7, timber); B.beam([gx + sx * 7, y0 + 9, gz - 8], [gx + sx * 7, y0 + 24, gz], 0.7, 0.7, timber) }
    B.beam([gx - 9, y0 + 30, gz], [gx + 9, y0 + 30, gz], 1.4, 1.4, timber)
    B.rod([gx, y0 + 29.5, gz], [gx, y0 + 12, gz], 0.22, 0.22, 5, iron, { capTop: false })
    B.box(gx, y0 + 10, gz, 3, 3, 3, iron)
    B.sphere(gx, y0 + 12.5, gz, 0.6, 0.6, 0.6, 6, 4, ironN)
    anchors.segment([gx - 9, y0 + 30, gz], [gx + 9, y0 + 30, gz], 1.4)
    anchors.cylinder(gx - 7, y0, gz, 1.2, 30)
    anchors.cylinder(gx + 7, y0, gz, 1.2, 30)
    anchors.point(gx, y0 + 10, gz, 2)
  }
  // slag heaps with glowing cracks, ore carts, barrels
  for (let k = 0; k < 14; k++) {
    const a = rng.range(0, TAU), d = rng.range(36, 58)
    const px = X + Math.cos(a) * d, pz = Z + Math.sin(a) * d + 6
    if (Math.hypot(px - X, pz - (Z + 8)) < 22) continue
    const r = rng.range(2.5, 6)
    B.sphere(px, y0, pz, r * 1.2, r * 0.8, r * 1.1, 7, 5, st('#2f2c2d', KIND.ROCK, { jitter: 0.1, collide: true, aoLow: 0.5 }), { top: true })
    if (k % 3 === 0) B.box(px + r * 0.3, y0 + r * 0.55, pz, r * 0.8, 0.25, 0.35, st('#ff6a1a', KIND.PLAIN, { glow: 2, collide: false }))
  }
  for (let k = 0; k < 3; k++) {
    const cx = X - 26 + k * 6, cz = Z + 40 + k * 3
    B.push(cx, y0, cz, rng.range(-0.5, 0.5))
    B.box(0, 1.6, 0, 3.6, 1.8, 2.4, timber)
    B.box(0, 2.7, 0, 3.2, 0.5, 2.0, st('#4a4040', KIND.ROCK, NO))
    for (const sx of [-1, 1]) B.cylinder(sx * 1.3, 0.6, 1.2, 0.6, 0.6, 0.3, 8, iron, { capTop: true })
    B.pop()
  }
  brazier(B, X - 14, y0, Z + 36, 1.4)
  brazier(B, X + 14, y0, Z + 36, 1.4)
  pois.push({ type: 'apple-spot', x: X + 4, y: y0 + 20, z: Z - 44 })
}

// =============================================================================================
// THINGSTEAD: ring of standing stones around a colossal statue of Odin
// =============================================================================================
async function thingstead(ctx, B) {
  const L = LANDMARKS.thingstead
  const { anchors, pois } = ctx
  const X = L.x, Z = L.z, y0 = L.pad
  ctx.layout.VIEWS.thingstead = [[X - 70, y0 + 34, Z + 100], [X, y0 + 34, Z]]
  ctx.layout.VIEWS.idavoll = [[-260, 420, 560], [-20, 320, 300]]
  ctx.layout.VIEWS.thingsteadStatue = [[X + 8, y0 + 26, Z + 44], [X, y0 + 30, Z]]
  ctx.layout.VIEWS.thingsteadFar = [[X + 190, y0 + 110, Z + 260], [X, y0 + 30, Z]]
  const rng = ctx.rng('thing')
  const stone = st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.03 })
  const stone2 = st(C.stone2, KIND.STONE, { aoLow: 0.6, jitter: 0.05 })
  const cap = st('#d9c8a6', KIND.STONE, { aoLow: 0.8 })
  const gold = st(C.gold, KIND.GOLD, NO)
  const verd = st('#5f8f7a', KIND.GOLD, { jitter: 0.05 })
  const verdN = st('#5f8f7a', KIND.GOLD, { jitter: 0.05, collide: false })
  const iron = st('#22232b', KIND.IRON, NO)

  // stepped dais
  B.cylinder(X, y0 - 3, Z, 22, 21.5, 3.6, 28, stone, { capTop: true })
  B.cylinder(X, y0 - 0.5, Z, 19, 18.6, 1.4, 28, stone2, { capTop: true })
  B.cylinder(X, y0 + 0.5, Z, 16.4, 16, 1.2, 28, stone, { capTop: true })
  B.cylinder(X, y0 + 1.6, Z, 14.6, 14.4, 0.5, 28, cap, { capTop: true })
  B.cylinder(X, y0 + 2.05, Z, 13.4, 13.4, 0.1, 28, st('#ffd98a', KIND.RUNE, { glow: 0.9, collide: false }), { capTop: true })
  const PT = y0 + 2.2
  // stepped carved plinth: octagonal tiers, knotwork bands, four rune faces, gilt cornice
  const ink = st('#2a1a14', KIND.PAINT, NO), PH = Math.PI / 8
  B.cylinder(X, PT, Z, 10.6, 10.2, 1.4, 8, stone2, { capTop: true, phase: PH })
  B.cylinder(X, PT + 1.4, Z, 8.9, 7.7, 13.2, 8, stone, { capTop: true, phase: PH })
  B.cylinder(X, PT + 1.3, Z, 9.0, 9.0, 0.3, 8, gold, { capTop: false, phase: PH })
  const face = (y) => 0.924 * (8.9 - 1.2 * (y - PT - 1.4) / 13.2) + 0.04 // just proud of the tapering plinth face at height y
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, ap = 0.924 * 8.55
    knot(B, X + Math.cos(a) * face(PT + 3.2), PT + 3.2, Z + Math.sin(a) * face(PT + 3.2), outYaw(a), 5.0, 0.9, gold, ink)
    if (k % 2) dragonHead(B, X + Math.cos(a) * 7.9, PT + 11.6, Z + Math.sin(a) * 7.9, outYaw(a), 0.25, 2.0, C.timber2, C.gold)
    else {
      const px = X + Math.cos(a) * (ap - 0.25), pz = Z + Math.sin(a) * (ap - 0.25)
      B.push(px, PT + 8.3, pz, outYaw(a)); B.box(0, 0, 0.1, 4.4, 5.2, 0.14, ink); B.pop()
      runeRow(B, px + Math.cos(a) * 0.2, PT + 8.3, pz + Math.sin(a) * 0.2, outYaw(a), 2, 1.5, 2.6, 'pl' + k, 1.5)
      knot(B, X + Math.cos(a) * face(PT + 12.8), PT + 12.8, Z + Math.sin(a) * face(PT + 12.8), outYaw(a), 4.6, 0.8, gold, ink)
    }
  }
  B.cylinder(X, PT + 14.6, Z, 9.7, 9.7, 0.9, 8, stone2, { capTop: true, phase: PH })
  B.cylinder(X, PT + 15.5, Z, 9.3, 9.3, 0.9, 8, gold, { capTop: true, phase: PH })
  // Geri and Freki, guarding wolves
  for (const sx of [-1, 1]) {
    const wa = sx > 0 ? 0.25 : Math.PI - 0.25
    const wx = X + Math.cos(wa) * 13.5, wz = Z + Math.sin(wa) * 13.5 + 1
    B.push(wx, y0 + 2.1, wz, outYaw(wa), 0, 0, 2.6, 2.6, 2.6)
    B.sphere(0, 1.7, 0, 1.0, 1.1, 2.0, 8, 6, st('#4b4a52', KIND.IRON, NO))
    B.sphere(0, 1.8, -1.6, 0.9, 1.0, 1.0, 8, 6, st('#4b4a52', KIND.IRON, NO))
    B.rod([0, 2.0, 1.2], [0, 3.6, 1.8], 0.55, 0.45, 6, st('#4b4a52', KIND.IRON, NO))
    B.sphere(0, 4.0, 2.2, 0.55, 0.5, 0.8, 6, 4, st('#4b4a52', KIND.IRON, NO))
    B.rod([0, 3.9, 2.8], [0, 3.7, 3.7], 0.32, 0.1, 5, st('#2f2f36', KIND.IRON, NO))
    B.sphere(0.25, 4.3, 2.5, 0.08, 0.08, 0.08, 4, 3, st('#ffb347', KIND.PLAIN, { glow: 2.4, collide: false }))
    B.sphere(-0.25, 4.3, 2.5, 0.08, 0.08, 0.08, 4, 3, st('#ffb347', KIND.PLAIN, { glow: 2.4, collide: false }))
    for (const fx of [-0.5, 0.5]) { B.cylinder(fx, 0, 1.2, 0.2, 0.17, 1.4, 5, st('#4b4a52', KIND.IRON, NO)); B.cylinder(fx, 0, -1.2, 0.2, 0.17, 1.3, 5, st('#4b4a52', KIND.IRON, NO)) }
    B.pop()
  }
  // Odin the Wanderer: tunic, billowing cloak, broad hat, beard, spear Gungnir, two ravens
  {
    const SY = PT + 16.4
    const tunic = st('#566890', KIND.CLOTH, { jitter: 0.03 })
    const skin = st('#d9c8a6', KIND.MARBLE, NO)
    const hatN = st('#26324a', KIND.CLOTH, NO)
    const SC = 1.18
    B.push(X, SY, Z, 0.12, 0, 0, SC, SC, SC)
    B.box(0, 0.8, 1.2, 3.0, 1.6, 4.6, st('#3a2a20', KIND.WOOD, NO))
    B.box(0, 0.8, -1.2, 3.0, 1.6, 4.6, st('#3a2a20', KIND.WOOD, NO))
    // robe: flared hem, narrow waist, broad chest, with carved vertical folds
    const robe = [[5.9, 1.2], [5.5, 5], [4.5, 10.5], [4.1, 14], [4.9, 19], [4.9, 22.5]]
    B.lathe(0, 0, robe, 16, tunic)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU
      const fr = (r) => r + 0.25
      B.tube(robe.map(([r, y]) => [Math.cos(a) * fr(r), y, Math.sin(a) * fr(r)]), 0.42, 4, st('#46567a', KIND.CLOTH, NO))
    }
    B.sphere(0, 22.6, 0, 5.2, 2.6, 3.4, 12, 8, tunic)
    B.cylinder(0, 1.0, 0, 6.15, 6.0, 0.7, 16, gold, { capTop: false })
    knotRing(B, 0, 3.5, 0, 5.75, 20, 0.9, gold, st('#2a1a14', KIND.PAINT, NO))
    B.cylinder(0, 13.4, 0, 4.5, 4.4, 0.9, 16, gold, { capTop: false })
    B.box(0, 13.85, 4.5, 1.8, 1.7, 0.5, gold); B.box(0, 13.85, 4.78, 0.7, 0.7, 0.1, st('#ffd98a', KIND.RUNE, { glow: 1.4, collide: false }))
    B.sphere(0, 21.2, 3.9, 0.75, 0.75, 0.5, 8, 6, gold)
    // mantle over the shoulders
    B.sphere(0, 23.2, -0.2, 7.8, 2.9, 4.6, 12, 8, st('#3b5380', KIND.CLOTH, NO))
    // cloak: a flowing sheet behind and beside him
    const cf = (u, v) => {
      const th = u * 1.95
      const r = 3.9 + 3.6 * v + 0.5 * v * Math.sin(u * 7 + v * 5)
      return [r * Math.sin(th) * (1 + 0.55 * v), 24.4 - v * 23, -r * Math.cos(th) * 0.95 - 3 * v * v - 0.4]
    }
    const cn = (u, v, sgn) => {
      const e = 0.01, p = cf(u, v), pu = cf(u + e, v), pv = cf(u, v + e)
      const a1 = [pu[0] - p[0], pu[1] - p[1], pu[2] - p[2]], a2 = [pv[0] - p[0], pv[1] - p[1], pv[2] - p[2]]
      let nx = a1[1] * a2[2] - a1[2] * a2[1], ny = a1[2] * a2[0] - a1[0] * a2[2], nz = a1[0] * a2[1] - a1[1] * a2[0]
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
      if (nz > 0) { nx = -nx; ny = -ny; nz = -nz } // outward is toward -z
      return [nx * sgn, ny * sgn, nz * sgn]
    }
    const vc = new THREE.Color()
    for (const sgn of [1, -1]) {
      B.grid(26, 20, (i, j) => {
        const u = (i / 26) * 2 - 1, v = j / 20
        const p = cf(u, v), n = cn(u, v, sgn)
        const off = sgn < 0 ? 0.25 : 0
        vc.set(v > 0.93 ? C.gold : sgn < 0 ? '#2b3d5c' : '#3b5380').multiplyScalar(0.85 + 0.2 * Math.sin(u * 9 + v * 3) * 0.5 + 0.1)
        return { x: p[0] + n[0] * -off, y: p[1], z: p[2] + n[2] * -off, nx: n[0], ny: n[1], nz: n[2], r: vc.r, g: vc.g, b: vc.b, kind: v > 0.93 ? KIND.GOLD : KIND.CLOTH, ao: 0.6 + 0.4 * (1 - v) * 0, rough: 0.5 }
      }, { collide: sgn > 0 })
    }
    // head, hat, beard
    B.sphere(0, 28.6, 0.3, 2.9, 3.2, 3.0, 12, 8, skin)
    B.rod([0, 29.0, 3.0], [0, 27.7, 4.4], 0.6, 0.2, 6, skin)
    B.box(0, 29.9, 2.9, 4.6, 0.5, 0.7, st('#b9bcc4', KIND.MARBLE, NO))
    B.rod([0, 27.8, 1.9], [0, 18.5, 3.6], 2.6, 0.3, 10, st('#b9bcc4', KIND.MARBLE, NO))
    B.sphere(0, 26.6, 2.3, 1.4, 0.6, 1.0, 8, 6, st('#ece4d0', KIND.MARBLE, NO))
    B.sphere(1.1, 29.0, 2.5, 0.38, 0.34, 0.3, 6, 4, st('#9fd8ff', KIND.PLAIN, { glow: 2.6, collide: false }))
    B.box(-1.1, 29.1, 2.5, 1.0, 0.7, 0.3, st('#1a1a22', KIND.PLAIN, NO))
    B.box(0, 27.7, 3.4, 5.4, 0.7, 0.6, st('#b9bcc4', KIND.MARBLE, NO))
    B.push(0, 31.0, 0, 0, 0.16, 0.12)
    B.cylinder(0, 0, 0, 7.8, 6.4, 0.8, 18, hatN, { capTop: true })
    B.cylinder(0, 0.4, 0, 2.8, 2.0, 4.2, 12, hatN, { capTop: true })
    B.cylinder(0, 0.5, 0, 3.0, 3.0, 0.8, 12, gold, { capTop: false })
    B.pop()
    // arms: right hand grips the spear, left forearm carries a raven
    B.rod([6.2, 23.2, 0.2], [8.0, 18.8, 1.4], 2.1, 1.7, 8, st('#3b5380', KIND.CLOTH, NO))
    B.rod([8.0, 18.8, 1.4], [8.4, 15.4, 3.0], 1.7, 1.3, 8, st('#3b5380', KIND.CLOTH, NO))
    B.sphere(8.4, 15.0, 3.0, 1.4, 1.15, 1.15, 8, 6, st('#d9c8a6', KIND.MARBLE, NO))
    B.rod([8.4, 0.5, 3.0], [8.4, 55, 3.0], 0.7, 0.6, 8, st('#c99a3a', KIND.GOLD, NO))
    B.rod([8.4, 55, 3.0], [8.4, 62, 3.0], 1.6, 0.0, 8, gold, { capTop: false })
    B.box(8.4, 55, 3.0, 3.6, 0.5, 0.5, gold)
    for (let k = 0; k < 7; k++) B.cylinder(8.4, 10 + k * 6.5, 3.0, 1.1, 1.1, 0.7, 8, st('#ffd98a', KIND.RUNE, { glow: 1.3, collide: false }), { capTop: false })
    B.rod([-6.2, 23.2, 0.2], [-8.4, 19.4, 1.8], 2.0, 1.5, 8, st('#3b5380', KIND.CLOTH, NO))
    B.rod([-8.4, 19.4, 1.8], [-6.8, 18.8, 5.6], 1.5, 1.2, 8, st('#3b5380', KIND.CLOTH, NO))
    B.pop()
    const cs = Math.cos(0.12), sn = Math.sin(0.12)
    const L2W = (lx, ly, lz) => [X + (lx * cs + lz * sn) * SC, SY + ly * SC, Z + (-lx * sn + lz * cs) * SC]
    const r1 = L2W(-6.8, 19.8, 5.6), r2 = L2W(6.2, 26.0, -0.3)
    raven(B, r1[0], r1[1], r1[2], 0.12 + 0.5, 1.05, false)
    raven(B, r2[0], r2[1], r2[2], 0.12 - 0.9, 1.0, false)
    const sp = L2W(8.4, 0, 3.0)
    anchors.cylinder(X, y0, Z, 8, 18 + 12)
    anchors.cylinder(X, SY, Z, 5, 28 * SC)
    anchors.segment([sp[0], SY + 4, sp[2]], [sp[0], SY + 56 * SC, sp[2]], 0.9)
    anchors.point(sp[0], SY + 63 * SC, sp[2], 2)
    anchors.point(X, SY + 34 * SC, Z, 3)
    pois.push({ type: 'apple-spot', x: X, y: SY + 33 * SC, z: Z })
  }
  anchors.cylinder(X, y0, Z, 22, 4)
  // ring of standing picture stones: tapered, irregular, bevelled, with carved rune faces
  const slab = (w, h, d, r, bt = 0.35) => {
    const j = (k = 0.12) => r.range(-k, k) * w
    const pts = [[-w / 2, 0], [w / 2, 0], [w * 0.46 + j() * 0.5, h * 0.3], [w * 0.34 + j(), h * 0.62], [w * 0.26 + j(), h * 0.86], [w * 0.05 + j(), h], [-w * 0.2 + j(), h * 0.93], [-w * 0.3 + j(), h * 0.78], [-w * 0.38 + j(), h * 0.5], [-w * 0.47 + j() * 0.5, h * 0.25]]
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: true, bevelSize: bt, bevelThickness: bt, bevelSegments: 2, curveSegments: 1 })
    g.translate(0, 0, -d / 2)
    return g
  }
  const inkP = st('#2a1a14', KIND.PAINT, NO)
  let stones = 0
  for (let k = 0; k < 40 && stones < 14; k++) {
    const a = (k / 40) * TAU + 0.2
    const r = 40
    const sx = X + Math.cos(a) * r, sz = Z + Math.sin(a) * r
    if (roadDistance(sx, sz) < 9) continue
    const h = rng.range(15, 23), w = rng.range(3.6, 5.0), d = 2.6
    const yw = outYaw(a) + rng.range(-0.12, 0.12)
    _q.setFromEuler(new THREE.Euler(rng.range(-0.012, 0.012), yw, rng.range(-0.015, 0.015), 'YXZ'))
    _m.compose(_p.set(sx, y0 - 0.4, sz), _q, _one)
    B.geometry(slab(w, h, d, rng), st(rng.pick(['#bda985', '#c6b391', '#aa9877']), KIND.STONE, { aoLow: 0.5, jitter: 0.05 }), _m)
    const fz = d / 2 + 0.36
    B.push(_m)
    B.box(0, h * 0.42, fz, w * 0.52, h * 0.3, 0.12, inkP)
    runeRow(B, 0, h * 0.42, fz + 0.08, 0, 3, w * 0.14, h * 0.2, 'ts' + k, 1.6)
    knot(B, 0, h * 0.64, fz, 0, w * 0.5, 0.9, gold, inkP)
    knot(B, 0, h * 0.16, fz, 0, w * 0.8, 0.9, gold, inkP)
    knot(B, 0, h * 0.5, -fz, Math.PI, w * 0.5, 0.9, gold, inkP)
    B.pop()
    brazier(B, X + Math.cos(a + 0.09) * (r - 7), y0, Z + Math.sin(a + 0.09) * (r - 7), 1.0)
    anchors.cylinder(sx, y0, sz, 2.4, h)
    stones++
  }
  // rune stones to read
  const rr = ctx.rng('thingrunes')
  for (const [rx, rz] of [[X + 34, Z + 42], [X - 38, Z - 20], [X + 6, Z - 42]]) {
    _q.setFromEuler(new THREE.Euler(0, Math.atan2(X - rx, Z - rz), 0, 'YXZ'))
    _m.compose(_p.set(rx, y0 - 0.2, rz), _q, _one)
    B.geometry(slab(3.6, 5.6, 1.3, rr, 0.25), st(C.stone2, KIND.STONE, { aoLow: 0.5, jitter: 0.04 }), _m)
    B.push(_m)
    B.box(0, 2.7, 0.9, 2.2, 3.0, 0.1, inkP)
    runeRow(B, 0, 2.8, 0.97, 0, 2, 0.9, 1.9, 'rs' + rx, 1.8)
    knot(B, 0, 4.4, 0.9, 0, 1.8, 0.5, gold, inkP)
    B.pop()
    pois.push({ type: 'rune-spot', x: rx, y: y0, z: rz })
    anchors.cylinder(rx, y0, rz, 1.8, 5.5)
  }
}

// =============================================================================================
// IÐAVÖLLR: the open plain. Carved monoliths (tafl pieces of the gods) line Bifröst Way so the long
// crossing keeps swing anchors, with a king-stone and ring of pieces on the field.
// =============================================================================================
function idavoll(ctx, B) {
  const { anchors, pois } = ctx
  const L = LANDMARKS.idavoll
  const rng = ctx.rng('idavoll')
  const stone = (c) => st(c, KIND.STONE, { aoLow: 0.55, jitter: 0.05 })
  const gold = st(C.gold, KIND.GOLD, NO)
  const rune = st('#ffd98a', KIND.RUNE, { glow: 1.2, collide: false })
  const monolith = (x, z, h, w, yaw, king) => {
    const y0 = groundHeight(x, z)
    if (!isFinite(y0)) return
    const col = rng.pick(['#c6b391', '#bda985', '#d0bf9d'])
    B.push(x, y0, z, yaw)
    B.box(0, 0.5, 0, w * 1.9, 2.4, w * 1.9, stone('#a99272'), { bottom: false })
    B.box(0, 2.6, 0, w * 1.55, 1.6, w * 1.55, stone('#b9a07c'))
    B.box(0, 3.4 + (h * 0.4) / 2, 0, w * 1.1, h * 0.4, w * 1.1, stone(col))
    B.box(0, 3.4 + h * 0.4 + (h * 0.35) / 2, 0, w * 0.95, h * 0.35, w * 0.95, stone(col))
    B.box(0, 3.4 + h * 0.75 + (h * 0.25) / 2, 0, w * 0.8, h * 0.25, w * 0.8, stone(col))
    for (const y of [0.4, 0.75]) B.box(0, 3.4 + h * y, 0, w * 1.3, 0.9, w * 1.3, gold)
    for (let k = 0; k < 4; k++) {
      B.push(0, 0, 0, k * Math.PI / 2)
      B.box(0, 3.4 + h * 0.3, w * 0.56, w * 0.3, h * 0.2, 0.2, rune)
      B.box(0, 3.4 + h * 0.58, w * 0.49, w * 0.26, h * 0.16, 0.2, rune)
      B.pop()
    }
    const yt = 3.4 + h
    if (king) {
      B.cylinder(0, yt, 0, w * 0.55, w * 0.7, 2.2, 8, gold)
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; B.rod([Math.cos(a) * w * 0.6, yt + 2.2, Math.sin(a) * w * 0.6], [Math.cos(a) * w * 0.8, yt + 6.2, Math.sin(a) * w * 0.8], 0.45, 0.05, 5, gold) }
      B.sphere(0, yt + 4, 0, 1.0, 1.0, 1.0, 8, 6, st('#ffe2a0', KIND.PLAIN, { glow: 2.0, collide: false }))
    } else {
      B.hipRoof(0, yt, 0, w * 0.8, w * 0.8, w * 1.6, gold, { overhang: 0.25 })
    }
    B.pop()
    anchors.cylinder(x, y0, z, w * 0.75, h + 4)
    anchors.point(x, y0 + yt + (king ? 6 : w * 1.6), z, 2)
  }
  const road = ROADS.find((r) => r.name === 'Bifröst Way').points
  let side = 1, n = 0, acc = 0
  for (let i = 0; i < road.length - 1; i++) {
    const [ax, az] = road[i], [bx, bz] = road[i + 1]
    const len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len
    for (let d = 40 - acc % 40; d < len; d += 52) {
      const px = ax + tx * d, pz = az + tz * d
      if (Math.hypot(px - L.x, pz - L.z) > L.radius + 12 || pz < 120) continue
      const off = 19 + rng.range(0, 5)
      const x = px - tz * off * side, z = pz + tx * off * side
      if (roadDistance(x, z) < 8) continue
      monolith(x, z, rng.range(24, 40), rng.range(2.6, 3.4), Math.atan2(tx, tz), false)
      side = -side; n++
      if (n % 5 === 0) {
        const x2 = px + tz * off * side, z2 = pz - tx * off * side
        if (roadDistance(x2, z2) > 8) monolith(x2, z2, rng.range(24, 40), 3, Math.atan2(tx, tz), false)
      }
    }
    acc += len
  }
  // the tafl ring: a king-stone in the field with eight defenders around it
  const kx = L.x - 70, kz = L.z + 20
  if (roadDistance(kx, kz) > 30) {
    monolith(kx, kz, 46, 4.4, 0.3, true)
    pois.push({ type: 'apple-spot', x: kx, y: groundHeight(kx, kz) + 3.4 + 46 + 4, z: kz })
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + 0.2, px = kx + Math.cos(a) * 46, pz = kz + Math.sin(a) * 46
      if (roadDistance(px, pz) < 14) continue
      monolith(px, pz, 22 + (k % 2) * 6, 2.8, outYaw(a), false)
    }
  }
}
