// BILSKIRNIR: Thor's own hall in Thrudvangar, the greatest of halls (540 rooms).
// An original tiered stave-hall complex: a five-tier central hall of dark timber under slate and
// shingle skirts, four stave towers, side halls, covered galleries, a forecourt with the goats
// Tanngrisnir and Tanngnjostr, iron lightning-rod spires with glowing tips, glowing storm-rune bands.
//
// Everything is modelled in a LOCAL frame (x right, z toward the forecourt/road, y absolute world
// height) and pushed onto the world with one yaw rotation so the front faces Thunder Road.
import * as THREE from 'three'
import { KIND } from '../render/materials.js'
import { LANDMARKS, groundHeight } from './layout.js'

const C = LANDMARKS.bilskirnir
const PAD = C.pad
// local +z maps to world direction f = (-0.928, -0.371): yaw = atan2(fx, fz)
const FX = -100 / Math.hypot(100, 40), FZ = -40 / Math.hypot(100, 40)
const THETA = Math.atan2(FX, FZ)
const COS = Math.cos(THETA), SIN = Math.sin(THETA)

// local -> world
const W = (x, y, z) => [C.x + x * COS + z * SIN, y, C.z - x * SIN + z * COS]

// palette (sRGB hex; THREE.Color converts to linear)
const COL = {
  lime: '#cdb89a', sand: '#b9a07c', timber: '#3a2a20', timberL: '#4a3426', red: '#8e3b24',
  verd: '#5f8f7a', gold: '#d4a447', slate: '#4d5a6e', slateD: '#3d485a', shingle: '#5a4632', turf: '#5b6b2f',
  iron: '#2b2d33', bronze: '#7a5a2a', rune: '#6fc4ff', fire: '#ff8a2a', win: '#ffb35c',
}

const sty = (color, kind, o = {}) => ({ color, kind, ...o })

export async function build(ctx) {
  const { anchors, pois } = ctx
  const rng = ctx.rng('bilskirnir')
  const V = ctx.layout.VIEWS
  const b = ctx.builder('bilskirnir')
  const cloth = ctx.builder('bilskirnir-cloth', { collide: false })
  b.push(C.x, 0, C.z, THETA)
  cloth.push(C.x, 0, C.z, THETA)

  const v3 = (x, y, z) => new THREE.Vector3(x, y, z)
  const _n = new THREE.Vector3()
  // quad whose normal points up (or down)
  function qUp(bld, a, bb, c, d, style, up = true) {
    _n.subVectors(v3(...bb), v3(...a)).cross(v3(...c).sub(v3(...a)))
    if ((_n.y < 0) === up) bld.quad(a, d, c, bb, style)
    else bld.quad(a, bb, c, d, style)
  }

  // -------- anchors helpers (local -> world) --------
  const aBox = (x, y0, z, w, h, d) => anchors.box(...W(x, y0 + h / 2, z).map((v, i) => v), w, h, d, THETA)
  const aCyl = (x, y0, z, r, h) => { const p = W(x, y0, z); anchors.cylinder(p[0], p[1], p[2], r, h) }
  const aSeg = (p, q, r = 0.8) => anchors.segment(W(...p), W(...q), r)
  const aPt = (x, y, z, r = 1.2) => { const p = W(x, y, z); anchors.point(p[0], p[1], p[2], r) }

  // -------- roofs --------
  // Skirt roof: rectangular rings from an outer eave rising to an inner wall; concave profile, corners swept up.
  function skirt(cx, cz, yEave, wO, dO, yTop, wI, dI, st, under, o = {}) {
    const R = o.rings ?? 4, p = o.p ?? 1.3, sweep = (o.sweep ?? 2.2) * 0.33
    const nx = Math.max(2, Math.round(wO / 8)), nz = Math.max(2, Math.round(dO / 8))
    const ring = (t) => {
      const hw = wO / 2 + (wI / 2 - wO / 2) * t, hd = dO / 2 + (dI / 2 - dO / 2) * t
      const y0 = yEave + (yTop - yEave) * Math.pow(t, p)
      const pts = []
      const add = (x, z, u) => pts.push([cx + x, y0 + sweep * Math.pow(Math.abs(u), 2.6) * (1 - t), cz + z])
      for (let i = 0; i < nx; i++) { const u = 1 - (2 * i) / nx; add(u * hw, hd, u) } // front, +x -> -x
      for (let i = 0; i < nz; i++) { const u = 1 - (2 * i) / nz; add(-hw, u * hd, u) } // left, +z -> -z
      for (let i = 0; i < nx; i++) { const u = -1 + (2 * i) / nx; add(u * hw, -hd, u) } // back, -x -> +x
      for (let i = 0; i < nz; i++) { const u = -1 + (2 * i) / nz; add(hw, u * hd, u) } // right, -z -> +z
      return pts
    }
    const rings = []
    for (let i = 0; i <= R; i++) rings.push(ring(i / R))
    const M = rings[0].length
    for (let i = 0; i < R; i++) {
      for (let k = 0; k < M; k++) {
        const k1 = (k + 1) % M
        qUp(b, rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k], st)
      }
    }
    // underside (coarse) so the roof is solid from below
    const d = 0.9
    const lo = (pt) => [pt[0], pt[1] - d, pt[2]]
    for (let i = 0; i < R; i += 2) {
      const i2 = Math.min(R, i + 2)
      for (let k = 0; k < M; k++) {
        const k1 = (k + 1) % M
        qUp(b, lo(rings[i][k]), lo(rings[i][k1]), lo(rings[i2][k1]), lo(rings[i2][k]), under, false)
      }
    }
    // fascia
    for (let k = 0; k < M; k++) {
      const k1 = (k + 1) % M
      const a = rings[0][k], c = rings[0][k1]
      b.quad([a[0], a[1] - d, a[2]], [c[0], c[1] - d, c[2]], [c[0], c[1], c[2]], [a[0], a[1], a[2]], sty('#2c2019', KIND.WOOD, { collide: false }))
      b.quad([c[0], c[1] - d, c[2]], [a[0], a[1] - d, a[2]], [a[0], a[1], a[2]], [c[0], c[1], c[2]], sty('#2c2019', KIND.WOOD, { collide: false }))
    }
    // hip beams at the four corners
    const cornerIdx = [0, nx, nx + nz, 2 * nx + nz]
    for (const ci of cornerIdx) {
      const a = rings[0][ci], c = rings[R][ci]
      b.beam([a[0], a[1] + 0.3, a[2]], [c[0], c[1] + 0.3, c[2]], 0.9, 0.8, sty('#2c2019', KIND.WOOD, { collide: false }))
    }
    return rings
  }

  // Curved gable roof (ridge along local z). Concave pitch, ridge and eaves swept up toward the ends.
  function gable(cx, y, cz, w, d, h, st, under, o = {}) {
    const ov = o.ov ?? 2.5, eo = o.eo ?? 2.4, sweep = o.sweep ?? Math.max(1.5, h * 0.14)
    const hw = w / 2 + ov, hd = d / 2 + eo
    const nT = 4, nZ = o.nz ?? 16
    const P = (s, t, v) => [cx + s * hw * (1 - t), y - ov * 0.45 + (h + ov * 0.45) * Math.pow(t, 1.25) + sweep * Math.pow(Math.abs(v), 2.4) * (1 - 0.55 * t), cz + v * hd]
    for (const s of [1, -1]) {
      for (let i = 0; i < nT; i++) {
        for (let j = 0; j < nZ; j++) {
          const v0 = -1 + (2 * j) / nZ, v1 = -1 + (2 * (j + 1)) / nZ
          qUp(b, P(s, i / nT, v0), P(s, (i + 1) / nT, v0), P(s, (i + 1) / nT, v1), P(s, i / nT, v1), st)
        }
      }
      for (let i = 0; i < nT; i += 2) {
        for (let j = 0; j < nZ; j += 2) {
          const v0 = -1 + (2 * j) / nZ, v1 = -1 + (2 * (j + 2)) / nZ
          const lo = (p) => [p[0], p[1] - 0.9, p[2]]
          qUp(b, lo(P(s, i / nT, v0)), lo(P(s, (i + 2) / nT, v0)), lo(P(s, (i + 2) / nT, v1)), lo(P(s, i / nT, v1)), under, false)
        }
      }
    }
    // ridge board following the curve
    const rs = sty('#2c2019', KIND.WOOD, { collide: false })
    for (let j = 0; j < nZ; j++) {
      const v0 = -1 + (2 * j) / nZ, v1 = -1 + (2 * (j + 1)) / nZ
      const a = P(1, 1, v0), c = P(1, 1, v1)
      b.beam([a[0], a[1] + 0.5, a[2]], [c[0], c[1] + 0.5, c[2]], 1.7, 1.4, rs)
    }
    // gable end walls (fan from the centre of the wall base)
    const t0 = Math.max(0, 1 - (w / 2) / hw)
    for (const zs of [1, -1]) {
      const vw = zs * (d / 2) / hd
      const pts = []
      for (let k = 0; k <= 6; k++) { const t = t0 + (1 - t0) * (k / 6); const p = P(1, t, vw); pts.push([p[0], p[1] - 0.8, p[2]]) }
      for (let k = 5; k >= 0; k--) { const t = t0 + (1 - t0) * (k / 6); const p = P(-1, t, vw); pts.push([p[0], p[1] - 0.8, p[2]]) }
      const base = [cx, y - 0.6, cz + zs * d / 2]
      for (let k = 0; k < pts.length - 1; k++) {
        const A = pts[k], B = pts[k + 1]
        const fa = [A[0], A[1], cz + zs * d / 2], fb = [B[0], B[1], cz + zs * d / 2]
        if (zs > 0) b.tri(base, fa, fb, o.gableStyle || st)
        else b.tri(base, fb, fa, o.gableStyle || st)
      }
    }
    return { P, hw, hd, ridgeY: (v) => P(1, 1, v)[1] }
  }

  // -------- ornaments --------
  const goldS = () => sty(COL.gold, KIND.GOLD, { collide: false })
  function dragonHead(x, y, z, dir, s, st) {
    // neck sweeping up and out along local x (dir = +-1), snout curling forward
    const pts = [[0, 0, 0], [0.5 * s * dir, 0.7 * s, 0], [1.3 * s * dir, 1.4 * s, 0], [2.3 * s * dir, 1.7 * s, 0], [3.2 * s * dir, 1.4 * s, 0]]
    b.push(x, y, z)
    b.tube(pts, [0.42 * s, 0.38 * s, 0.34 * s, 0.3 * s, 0.17 * s], 6, st, { capEnd: true })
    b.sphere(2.35 * s * dir, 1.95 * s, 0.28 * s, 0.14 * s, 0.14 * s, 0.1 * s, 6, 4, sty(COL.gold, KIND.GOLD, { glow: 0.3, collide: false }))
    b.beam([1.7 * s * dir, 2.2 * s, 0], [1.1 * s * dir, 3.4 * s, 0], 0.16 * s, 0.16 * s, st) // horn
    b.beam([1.9 * s * dir, 2.1 * s, 0], [1.6 * s * dir, 3.1 * s, 0], 0.14 * s, 0.14 * s, st)
    b.pop()
  }
  // crossed gable horns (Borgund style): an X of two beams above the apex with dragon heads at the tips
  function horns(cx, y, z, span, st) {
    const hh = span * 0.5
    b.beam([cx - hh, y, z], [cx + hh, y + span * 0.85, z], 0.55 * span / 7, 0.7 * span / 7, st)
    b.beam([cx + hh, y, z], [cx - hh, y + span * 0.85, z], 0.55 * span / 7, 0.7 * span / 7, st)
    const s = span / 7
    dragonHead(cx + hh, y + span * 0.85, z, 1, 0.8 * s, st)
    dragonHead(cx - hh, y + span * 0.85, z, -1, 0.8 * s, st)
    b.sphere(cx, y + span * 0.42, z, 0.55 * s, 0.55 * s, 0.55 * s, 8, 6, goldS())
  }
  const dragonSt = () => sty(COL.timber, KIND.WOOD, { collide: false })

  // vertical timber wall (stave): body, posts, bands, glowing windows
  function wall(cx, cz, y0, w, d, h, o = {}) {
    const bodyC = o.color ?? COL.timber
    b.box(cx, y0 + h / 2, cz, w, h, d, sty(bodyC, KIND.WOOD, { aoLow: 0.7, jitter: 0.05 }))
    const post = sty(COL.timberL, KIND.WOOD, { collide: false, jitter: 0.1 })
    const band = sty(COL.red, KIND.PAINT, { collide: false })
    const iron = sty(COL.iron, KIND.IRON, { collide: false })
    const win = () => sty(COL.win, KIND.PLAIN, { glow: 1.0 + rng.next() * 0.9, collide: false })
    const spacing = o.spacing ?? (w < 24 ? 5.6 : 4.4)
    const nx = Math.max(2, Math.round(w / spacing)), nz = Math.max(2, Math.round(d / spacing))
    // horizontal bands
    for (const fy of [0.08, 0.5, 0.96]) {
      b.box(cx, y0 + h * fy, cz, w + 0.9, 0.9, d + 0.9, fy === 0.5 ? iron : band)
    }
    // posts + windows on the four faces
    for (let i = 0; i <= nx; i++) {
      const x = cx - w / 2 + (w * i) / nx
      for (const zs of [1, -1]) b.box(x, y0 + h / 2, cz + zs * (d / 2 + 0.25), 0.9, h, 0.7, post)
      if (i < nx && (o.windows ?? true)) {
        const wx = x + w / nx / 2
        for (const zs of [1, -1]) {
          if (o.skipFront && zs > 0 && Math.abs(wx - cx) < o.skipFront) continue
          b.box(wx, y0 + h * 0.66, cz + zs * (d / 2 + 0.12), 1.0, h * 0.26, 0.3, win())
        }
      }
    }
    for (let j = 0; j <= nz; j++) {
      const z = cz - d / 2 + (d * j) / nz
      for (const xs of [1, -1]) b.box(cx + xs * (w / 2 + 0.25), y0 + h / 2, z, 0.7, h, 0.9, post)
      if (j < nz && (o.windows ?? true)) {
        const wz = z + d / nz / 2
        for (const xs of [1, -1]) b.box(cx + xs * (w / 2 + 0.12), y0 + h * 0.66, wz, 0.3, h * 0.26, 1.0, win())
      }
    }
    // storm-rune band (glowing)
    if (o.runes !== false) {
      const rs = sty(COL.rune, KIND.RUNE, { glow: 0.9, collide: false })
      b.box(cx, y0 + h * 0.3, cz, w + 0.5, 1.1, d + 0.5, rs)
    }
    aBoxAnchor(cx, y0, cz, w, h, d)
  }
  function aBoxAnchor(cx, y0, cz, w, h, d) { aBox(cx, y0, cz, w, h, d) }

  // a full stave stack: tiers of walls with skirt roofs and a top
  // tiers: [w, d, wallH, skirtRise, skirtOv]; top: {type: 'gable'|'spire', h}
  function stack(cx, cz, y0, tiers, top, o = {}) {
    let y = y0
    const roofSt = [sty(COL.slate, KIND.SHINGLE, { jitter: 0.08 }), sty(COL.shingle, KIND.SHINGLE, { jitter: 0.1 })]
    const under = sty(COL.timber, KIND.WOOD, { collide: false })
    const info = { tops: [] }
    for (let i = 0; i < tiers.length; i++) {
      const [w, d, wh, rise, ov] = tiers[i]
      wall(cx, cz, y, w, d, wh, { skipFront: i === 0 ? o.skipFront : 0, runes: o.runes })
      y += wh
      const next = tiers[i + 1]
      const last = i === tiers.length - 1
      if (!last) {
        const wI = next[0], dI = next[1]
        const rg = skirt(cx, cz, y - 0.5, w + ov * 2, d + ov * 2, y + rise, wI, dI, roofSt[(i + (o.flip ? 1 : 0)) % 2], under, { sweep: o.sweep })
        {
          const nx = Math.max(2, Math.round((w + ov * 2) / 8)), nz = Math.max(2, Math.round((d + ov * 2) / 8))
          for (const ci of [0, nx, nx + nz, 2 * nx + nz]) {
            const p = rg[0][ci]
            const ox = p[0] - cx, oz = p[2] - cz
            const yaw = Math.atan2(-oz, ox)
            b.push(p[0], p[1] + 0.3, p[2], yaw)
            dragonHead(0, 0, 0, 1, Math.min(2.7, 0.9 + w / 24), dragonSt())
            b.pop()
          }
        }
        aBox(cx, y - 0.5, cz, (w + wI) / 2 + ov, rise + 0.5, (d + dI) / 2 + ov)
        info.tops.push([cx, y + rise, cz])
        y += rise
      } else if (top.type === 'gable') {
        const g = gable(cx, y, cz, w, d, top.h, roofSt[0], under, { ov: ov, eo: ov * 0.95, gableStyle: sty(COL.timber, KIND.WOOD) })
        // crossed horns at both ridge ends
        const hs = Math.max(6, w * 0.5)
        for (const zs of [1, -1]) {
          const ry = g.ridgeY(zs * (d / 2 + ov * 0.9) / g.hd)
          horns(cx, ry + 1.2, cz + zs * (d / 2 + ov * 0.9), hs, dragonSt())
          aPt(cx - hs / 2, ry + 1.2 + hs * 0.85, cz + zs * (d / 2 + ov * 0.9))
          aPt(cx + hs / 2, ry + 1.2 + hs * 0.85, cz + zs * (d / 2 + ov * 0.9))
        }
        // ridge anchor along the whole roof
        aSeg([cx, y + top.h + 0.5, cz - d / 2], [cx, y + top.h + 0.5, cz + d / 2], 1.2)
        aBox(cx, y, cz, w + ov, top.h * 0.7, d + ov)
        info.apex = [cx, y + top.h, cz]
        info.roofY = y
      } else if (top.type === 'spire') {
        const r = skirt(cx, cz, y - 0.5, w + ov * 2, d + ov * 2, y + top.h, 0.7, 0.7, roofSt[(i + (o.flip ? 1 : 0)) % 2], under, { p: 1.6, rings: 5, sweep: o.sweep ?? 1.8 })
        aBox(cx, y - 0.5, cz, w * 0.6, top.h * 0.6, d * 0.6)
        info.apex = [cx, y + top.h, cz]
        void r
      }
    }
    info.top = y
    return info
  }

  // iron lightning-rod spire with a glowing tip
  function rod(x, y0, z, h, o = {}) {
    const iron = sty(COL.iron, KIND.IRON, { collide: false })
    b.cylinder(x, y0, z, 0.55 * (o.k ?? 1), 0.12 * (o.k ?? 1), h, 6, iron)
    for (let i = 1; i <= 3; i++) {
      const yy = y0 + h * (0.25 * i)
      b.cylinder(x, yy, z, 1.7 * (1 - i * 0.2) * (o.k ?? 1), 1.7 * (1 - i * 0.2) * (o.k ?? 1), 0.35, 12, sty(COL.gold, KIND.GOLD, { collide: false }))
    }
    b.sphere(x, y0 + h + 0.4, z, 0.9, 0.9, 0.9, 8, 6, sty('#bfe8ff', KIND.PLAIN, { glow: 3.2, collide: false }))
    b.sphere(x, y0 + h + 0.4, z, 1.8, 1.8, 1.8, 8, 6, sty('#7fc0ff', KIND.PLAIN, { glow: 0.9, collide: false }))
    anchors.cylinder(...W(x, y0, z), 0.6, h)
    aPt(x, y0 + h + 0.4, z, 1.6)
  }

  // bronze brazier on a stone column
  function brazier(x, z, y0, h, big = 1) {
    b.cylinder(x, y0, z, 1.9 * big, 1.4 * big, h, 10, sty(COL.sand, KIND.STONE, { aoLow: 0.5 }), { capBottom: true })
    b.cylinder(x, y0 + h, z, 2.6 * big, 2.6 * big, 0.5, 12, sty(COL.bronze, KIND.IRON, { collide: false }))
    b.lathe(x, z, [[0.8 * big, y0 + h], [2.4 * big, y0 + h + 0.8 * big], [3.1 * big, y0 + h + 2.2 * big], [2.9 * big, y0 + h + 2.5 * big]], 12, sty(COL.bronze, KIND.IRON, { collide: false, rough: 0.45 }))
    b.cylinder(x, y0 + h + 1.8 * big, z, 2.6 * big, 0.2 * big, 3.6 * big, 8, sty(COL.fire, KIND.PLAIN, { glow: 2.6, collide: false }))
    b.sphere(x, y0 + h + 3.2 * big, z, 1.2 * big, 1.9 * big, 1.2 * big, 8, 6, sty('#ffd27a', KIND.PLAIN, { glow: 3.2, collide: false }))
    aCyl(x, y0, z, 1.9 * big, h + 1.5 * big)
  }

  function shield(x, y, z, ry, r, c) {
    b.push(x, y, z, ry)
    b.push(0, 0, 0, 0, Math.PI / 2)
    b.cylinder(0, 0, 0, r, r, 0.35, 14, sty(c, KIND.PAINT, { collide: false }))
    b.pop()
    b.sphere(0, 0, 0.35, r * 0.28, r * 0.28, r * 0.2, 8, 5, goldS())
    b.pop()
  }

  // covered gallery from (x0,z0) to (x1,z1), axis-aligned, deck at y, walkable roof walk on top
  function gallery(x0, z0, x1, z1, y, wd = 7, hh = 8) {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0)
    const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0)
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    b.push(cx, 0, cz, alongX ? Math.PI / 2 : 0)
    // local: along z
    b.box(0, y + 0.4, 0, wd, 0.9, len, sty(COL.timberL, KIND.WOOD, { aoLow: 0.6 }))
    const n = Math.max(2, Math.round(len / 7))
    for (let i = 0; i <= n; i++) {
      const z = -len / 2 + (len * i) / n
      for (const xs of [-1, 1]) {
        b.box(xs * (wd / 2 - 0.3), y + hh / 2 + 0.6, z, 0.8, hh, 0.8, sty(COL.timber, KIND.WOOD, { collide: false }))
      }
      // legs down to the ground
      if (i % 2 === 0) b.box(0, (y + PAD) / 2 - 0.3, z, 1.8, y - PAD - 0.2, 1.8, sty(COL.sand, KIND.STONE, { aoLow: 0.5, collide: false }))
    }
    // low rails with shields
    const cols = [COL.red, COL.gold, COL.slate, COL.sand]
    for (const xs of [-1, 1]) {
      b.box(xs * (wd / 2 - 0.1), y + 1.5, 0, 0.5, 1.3, len, sty(COL.timberL, KIND.WOOD, { collide: false }))
      for (let i = 0; i < Math.floor(len / 2.4); i++) shield(xs * (wd / 2 + 0.15), y + 1.6, -len / 2 + 1.5 + i * 2.4, xs * Math.PI / 2, 0.95, cols[(i + (xs > 0 ? 1 : 0)) % 4])
    }
    gable(0, y + hh, 0, wd + 1, len, 3.4, sty(COL.shingle, KIND.SHINGLE, { jitter: 0.1 }), sty(COL.timber, KIND.WOOD, { collide: false }), { ov: 1.6, eo: 0.5, nz: Math.max(4, Math.round(len / 5)), sweep: 0.2 })
    b.pop()
    // anchors
    const yaw = alongX ? THETA + Math.PI / 2 : THETA
    const wc = W(cx, y + hh / 2, cz)
    anchors.box(wc[0], wc[1], wc[2], wd + 2, hh + 3, len, yaw)
    for (const xs of [-1, 1]) {
      const a = alongX ? [x0, y + hh + 3.4, cz + xs * 0] : [cx, y + hh + 3.4, z0]
      void a
    }
  }

  // ================================================================================
  // PODIUM, STAIRS, FORECOURT
  // ================================================================================
  const stone = (c = COL.lime, o = {}) => sty(c, KIND.STONE, { aoLow: 0.5, jitter: 0.05, ...o })
  const GROUND = PAD + 0.45
  // forecourt paving (flagstones) and an inlaid storm-rune ring
  b.box(0, PAD + 0.1, 96, 112, 0.9, 80, stone(COL.sand))
  aBox(0, PAD - 0.4, 96, 112, 1.0, 80)
  b.cylinder(0, GROUND, 104, 17, 17, 0.12, 40, sty(COL.rune, KIND.RUNE, { glow: 0.5, collide: false }))
  b.cylinder(0, GROUND + 0.02, 104, 15.2, 15.2, 0.2, 40, stone(COL.lime, { collide: false }))
  for (let i = 0; i < 12; i++) { // spokes
    const a = (i / 12) * Math.PI * 2
    b.beam([Math.cos(a) * 3, GROUND + 0.12, 104 + Math.sin(a) * 3], [Math.cos(a) * 16.8, GROUND + 0.12, 104 + Math.sin(a) * 16.8], 0.5, 0.1, sty(COL.rune, KIND.RUNE, { glow: 0.7, collide: false }))
  }
  b.cylinder(0, GROUND, 104, 2.2, 2.2, 1.6, 12, stone(COL.lime), { capBottom: true })
  // podium (two steps)
  b.box(0, PAD + 1.75, 2, 104, 3.5, 146, stone(COL.sand))
  aBox(0, PAD, 2, 104, 3.5, 146)
  b.box(0, PAD + 4.9, 0, 92, 2.6, 130, stone(COL.lime))
  aBox(0, PAD + 3.5, 0, 92, 2.6, 130)
  const TOP = PAD + 6.2 // 322.2
  // grand stair to the forecourt
  const nSt = 13
  for (let i = 0; i < nSt; i++) {
    const h = TOP - GROUND
    const y1 = GROUND + (h * (nSt - i)) / nSt
    b.box(0, (GROUND + y1) / 2, 65 + 1.6 * i + 0.85, 38 + i * 0.0, y1 - GROUND, 1.7, stone(COL.lime, { aoLow: 0.75 }))
  }
  // stair cheeks with carved rails
  for (const xs of [-1, 1]) {
    b.box(xs * 20.5, GROUND + 4, 76, 3.4, 8, 22, stone(COL.sand))
    aBox(xs * 20.5, GROUND, 76, 3.4, 8, 22)
  }

  // ================================================================================
  // THE GREAT HALL (five tiers)
  // ================================================================================
  const HALL = stack(0, 0, TOP, [
    [60, 88, 22, 13, 4.5],
    [44, 72, 20, 12, 3.6],
    [32, 56, 18, 11, 3.0],
    [22, 40, 16, 10, 2.6],
    [14, 26, 12, 0, 2.2],
  ], { type: 'gable', h: 18 }, { sweep: 3.0 })
  const hallTop = HALL.apex[1]
  // main storm rod: crown of the hall
  rod(0, hallTop + 0.5, 0, 40, { k: 1.4 })
  // lower ring of four rods at the ridge shoulders
  for (const [x, z] of [[-4, -8], [4, -8], [-4, 8], [4, 8]]) rod(x, hallTop - 3, z, 14, { k: 0.7 })
  // Mjolnir crest on the front of the upper tiers
  {
    const hy = TOP + 22 + 13 + 20 + 12 + 18 + 11 + 16 + 10 + 6.5
    b.push(0, hy, 13.5)
    b.box(0, 0, 0, 5.2, 3.2, 0.8, sty(COL.iron, KIND.IRON, { collide: false }))
    b.box(0, -3.6, 0, 0.9, 6.5, 0.8, sty(COL.timberL, KIND.WOOD, { collide: false }))
    b.box(0, 0, 0.35, 5.6, 3.5, 0.3, sty(COL.gold, KIND.GOLD, { collide: false }))
    b.pop()
  }

  // great porch: a projecting gabled front hall with a carved portal
  {
    const pw = 30, pd = 18, pz = 44 + pd / 2 - 0.5, ph = 20
    wall(0, pz, TOP, pw, pd, ph, { windows: false, runes: false })
    const g = gable(0, TOP + ph, pz, pw, pd, 12, sty(COL.slate, KIND.SHINGLE, { jitter: 0.08 }), sty(COL.timber, KIND.WOOD, { collide: false }), { ov: 3.2, eo: 3, sweep: 2.4, gableStyle: sty(COL.timber, KIND.WOOD) })
    const ry = g.ridgeY(1 * (pd / 2 + 3) / g.hd)
    horns(0, ry + 1.2, pz + pd / 2 + 3, 9, dragonSt())
    horns(0, g.ridgeY(-1 * (pd / 2 + 3) / g.hd) + 1.2, pz - pd / 2 - 3, 9, dragonSt())
    aBox(0, TOP + ph, pz, pw + 3, 9, pd)
    // portal: a great iron-banded double door framed by carved posts and a glowing rune arch
    const fz = pz + pd / 2 + 0.2
    b.box(0, TOP + 7.2, fz, 11, 14.4, 0.7, sty(COL.iron, KIND.WOOD, { color: '#2a1d16', collide: false }))
    for (const yy of [2.2, 6.0, 10.0, 13.0]) b.box(0, TOP + yy, fz + 0.25, 11.4, 0.55, 0.4, sty(COL.iron, KIND.IRON, { collide: false }))
    b.box(0, TOP + 7.2, fz + 0.3, 0.35, 14.4, 0.4, sty(COL.gold, KIND.GOLD, { collide: false }))
    for (const xs of [-1, 1]) {
      b.cylinder(xs * 7.6, TOP, fz + 0.3, 0.9, 0.7, 15, 8, sty(COL.timberL, KIND.WOOD, { collide: false }))
      for (let k = 0; k < 6; k++) b.box(xs * 7.6, TOP + 1.5 + k * 2.4, fz + 0.9, 0.9, 0.5, 0.2, sty(COL.rune, KIND.RUNE, { glow: 0.9, collide: false }))
      b.sphere(xs * 5.3, TOP + 6, fz + 0.7, 0.55, 0.55, 0.3, 8, 6, goldS())
      b.sphere(xs * 5.3, TOP + 8, fz + 0.7, 0.55, 0.55, 0.3, 8, 6, goldS())
    }
    // arch of runes
    for (let k = 0; k <= 14; k++) {
      const a = Math.PI * (k / 14)
      b.box(Math.cos(a) * 6.6, TOP + 14.4 + Math.sin(a) * 2.4, fz + 0.5, 1.0, 1.0, 0.4, sty(COL.rune, KIND.RUNE, { glow: 1.3, collide: false }))
    }
    // gable roundel with rune ring
    b.push(0, TOP + ph + 5.2, fz - 0.1, 0, Math.PI / 2)
    b.cylinder(0, 0, 0, 3.2, 3.2, 0.5, 20, sty(COL.gold, KIND.GOLD, { collide: false }))
    b.cylinder(0, 0.05, 0, 2.5, 2.5, 0.5, 20, sty(COL.rune, KIND.RUNE, { glow: 1.1, collide: false }))
    b.pop()
    // steps to the doors
    b.box(0, TOP + 0.3, fz + 1.5, 16, 0.6, 3, stone(COL.lime))
    for (const xs of [-1, 1]) {
      brazier(xs * 13.5, fz + 5.5, TOP, 6.5)
    }
  }
  // a second, smaller dormer porch on tier B and rear gable
  {
    const yB = TOP + 22 + 13
    const g = gable(0, yB + 20, 36, 20, 12, 9, sty(COL.shingle, KIND.SHINGLE, { jitter: 0.1 }), sty(COL.timber, KIND.WOOD, { collide: false }), { ov: 2.4, eo: 2.2, sweep: 1.8, gableStyle: sty(COL.timber, KIND.WOOD) })
    wall(0, 36, TOP + 26, 20, 12, 29, { runes: false })
    horns(0, g.ridgeY(1 * 8.2 / g.hd) + 1, 42 + 2.2, 7, dragonSt())
    aBox(0, TOP + 26, 36, 22, 29, 12)
    // rear dormer
    wall(0, -36, TOP + 26, 20, 12, 29, { runes: false })
    gable(0, yB + 20, -36, 20, 12, 9, sty(COL.shingle, KIND.SHINGLE, { jitter: 0.1 }), sty(COL.timber, KIND.WOOD, { collide: false }), { ov: 2.4, eo: 2.2, sweep: 1.8, gableStyle: sty(COL.timber, KIND.WOOD) })
    aBox(0, TOP + 26, -36, 22, 29, 12)
  }
  await ctx.yield()

  // ================================================================================
  // CORNER STAVE TOWERS
  // ================================================================================
  const towers = []
  const towerDefs = [
    { x: -66, z: -62, h: [[19, 19, 26, 12, 3.6], [14, 14, 22, 11, 3.0], [10, 10, 18, 9, 2.4], [7, 7, 12, 0, 2.0]], spire: 26, rod: 36, flip: false },
    { x: 66, z: -62, h: [[19, 19, 26, 12, 3.6], [14, 14, 22, 11, 3.0], [10, 10, 18, 9, 2.4], [7, 7, 12, 0, 2.0]], spire: 0, beacon: true, flip: true },
    { x: -68, z: 46, h: [[17, 17, 22, 10, 3.2], [12, 12, 20, 9, 2.6], [8, 8, 12, 0, 2.0]], spire: 22, rod: 28, flip: true },
    { x: 68, z: 46, h: [[17, 17, 22, 10, 3.2], [12, 12, 20, 9, 2.6], [8, 8, 12, 0, 2.0]], spire: 22, rod: 28, flip: false },
  ]
  for (const t of towerDefs) {
    const base = TOP - 2.2 // plinth is cut to the ground
    // stone plinth
    b.box(t.x, PAD + 4, t.z, t.h[0][0] + 6, 8, t.h[0][1] + 6, stone(COL.sand))
    aBox(t.x, PAD, t.z, t.h[0][0] + 6, 8, t.h[0][1] + 6)
    const y0 = PAD + 8
    void base
    if (t.beacon) {
      const info = stack(t.x, t.z, y0, t.h.slice(0, 3), { type: 'platform' }, { flip: t.flip })
      // observation platform with a ring of posts and the great beacon brazier
      const topY = info.top
      b.box(t.x, topY + 0.5, t.z, 14, 1.2, 14, sty(COL.timberL, KIND.WOOD))
      for (const [px, pz] of [[-6, -6], [6, -6], [6, 6], [-6, 6]]) {
        b.box(t.x + px, topY + 5, t.z + pz, 0.9, 9, 0.9, sty(COL.timber, KIND.WOOD, { collide: false }))
        horns(t.x + px, topY + 9.5, t.z + pz, 2.6, dragonSt())
      }
      gable(t.x, topY + 9.5, t.z, 14, 14, 4, sty(COL.shingle, KIND.SHINGLE), sty(COL.timber, KIND.WOOD, { collide: false }), { ov: 1.2, eo: 1.2, sweep: 0.5 })
      brazier(t.x, t.z, topY + 1.1, 4, 1.6)
      const bp = W(t.x, topY + 12, t.z)
      pois.push({ type: 'beacon-spot', x: bp[0], y: bp[1], z: bp[2] })
      aBox(t.x, topY, t.z, 14, 2, 14)
      towers.push({ ...t, top: topY, apex: [t.x, topY + 14, t.z] })
    } else {
      const info = stack(t.x, t.z, y0, t.h, { type: 'spire', h: t.spire }, { flip: t.flip })
      const apex = info.apex
      rod(apex[0], apex[1], apex[2], t.rod, {})
      towers.push({ ...t, apex })
    }
    // shield rows on the plinth
    for (let i = 0; i < 6; i++) {
      const cols = [COL.red, COL.gold, COL.slate, COL.sand]
      shield(t.x - (t.h[0][0] + 6) / 2 - 0.15, PAD + 4.2, t.z - 7.5 + i * 3, -Math.PI / 2, 1.2, cols[i % 4])
      shield(t.x + (t.h[0][0] + 6) / 2 + 0.15, PAD + 4.2, t.z - 7.5 + i * 3, Math.PI / 2, 1.2, cols[(i + 1) % 4])
    }
  }
  await ctx.yield()

  // ================================================================================
  // SIDE HALLS
  // ================================================================================
  const halls = [
    { x: 92, z: -6, tiers: [[26, 64, 14, 8, 3.2], [18, 46, 13, 7, 2.6], [12, 30, 10, 0, 2.2]], top: 11 },
    { x: -94, z: -58, tiers: [[22, 52, 12, 7, 3.0], [14, 36, 11, 0, 2.4]], top: 9 },
  ]
  for (const h of halls) {
    b.box(h.x, PAD + 1.5, h.z, h.tiers[0][0] + 6, 3, h.tiers[0][1] + 6, stone(COL.sand))
    aBox(h.x, PAD, h.z, h.tiers[0][0] + 6, 3, h.tiers[0][1] + 6)
    const info = stack(h.x, h.z, PAD + 3, h.tiers, { type: 'gable', h: h.top }, { flip: true, sweep: 2.0 })
    rod(h.x, info.apex[1] + 0.5, h.z, 22, { k: 0.9 })
  }
  await ctx.yield()

  // ================================================================================
  // GALLERIES
  // ================================================================================
  gallery(-66, -62, 66, -62, PAD + 22, 8, 8) // rear
  gallery(-66, -62, -66, 46, PAD + 17, 7, 7) // west side (passes beside the hall)
  gallery(66, -62, 66, 46, PAD + 17, 7, 7) // east side
  gallery(-66, 46, -31, 46, PAD + 17, 6, 6.5) // front links toward the porch
  gallery(66, 46, 31, 46, PAD + 17, 6, 6.5)
  gallery(66, -6, 80, -6, PAD + 14, 6, 6) // to the east hall
  await ctx.yield()

  // ================================================================================
  // FORECOURT: goats, braziers, pylons, banners, runestone
  // ================================================================================
  function goat(gx, gz, ry, bodyC, hornC) {
    b.push(gx, 0, gz, ry)
    const bs = (c, o = {}) => sty(c, KIND.GOLD, { aoLow: 0.5, jitter: 0.05, ...o })
    // pedestal with carved rune frieze
    b.box(0, PAD + 2.6, 0, 11, 5.2, 20, stone(COL.sand))
    b.box(0, PAD + 5.5, 0, 9.4, 1.0, 18.4, stone(COL.lime))
    b.box(0, PAD + 3.2, 0, 11.4, 0.9, 20.4, sty(COL.rune, KIND.RUNE, { glow: 0.7, collide: false }))
    aBox(0, PAD, 0, 11, 6, 20)
    const y = PAD + 6
    // body
    b.sphere(0, y + 9, 0.5, 3.5, 3.4, 6.8, 14, 10, bs(bodyC))
    b.sphere(0, y + 9.8, 5.4, 3.0, 3.1, 3.2, 12, 8, bs(bodyC))
    // haunches, shoulder hump and shaggy chest fur
    for (const xs of [-1, 1]) {
      b.sphere(xs * 2.0, y + 8.6, -3.8, 1.9, 2.5, 2.4, 10, 8, bs(bodyC))
      b.sphere(xs * 1.8, y + 10.2, 3.6, 1.8, 2.0, 2.2, 10, 8, bs(bodyC))
    }
    for (let k = 0; k < 7; k++) {
      const fy = y + 12.6 - k * 0.8, fz = 6.8 + (k % 2) * 0.6
      b.cylinder(0, fy - 1.3, fz, 0.9, 0.0, 2.2, 5, bs(bodyC, { collide: false }), { capTop: false })
      b.cylinder((k % 2 ? 1 : -1) * 1.3, y + 6.6, -2 + k * 1.4, 0.7, 0.0, 2.0, 5, bs(bodyC, { collide: false }), { capTop: false })
    }
    // legs
    for (const [lx, lz] of [[-1.9, 4.3], [1.9, 4.3], [-1.9, -4.0], [1.9, -4.0]]) {
      b.cylinder(lx, y + 0.4, lz, 0.9, 0.7, 7.6, 8, bs(bodyC))
      b.cylinder(lx, y, lz, 0.95, 0.95, 0.8, 8, sty(COL.gold, KIND.GOLD, { collide: false }))
    }
    // neck and head, turned slightly toward the avenue
    b.tube([[0, y + 11, 6.4], [0, y + 14.2, 8.2], [0, y + 16.0, 9.4]], [1.9, 1.5, 1.2], 10, bs(bodyC))
    b.sphere(0, y + 16.6, 10.6, 1.3, 1.6, 2.2, 10, 8, bs(bodyC))
    b.sphere(0, y + 15.6, 12.4, 0.8, 0.9, 1.1, 8, 6, bs(bodyC))
    b.cylinder(0, y + 12.6, 12.2, 0.25, 0.7, 2.4, 6, sty('#e8dcc0', KIND.PLAIN, { collide: false })) // beard
    for (const xs of [-1, 1]) {
      // swept-back horns
      b.tube([[xs * 0.9, y + 17.8, 9.8], [xs * 1.6, y + 20.4, 8.6], [xs * 1.9, y + 22.0, 6.2], [xs * 1.5, y + 22.4, 3.6]], [0.5, 0.42, 0.3, 0.12], 7, sty(hornC, KIND.GOLD, { collide: false }), { capEnd: true })
      b.sphere(xs * 1.05, y + 17.2, 11.3, 0.2, 0.2, 0.15, 6, 4, sty(COL.gold, KIND.GOLD, { glow: 0.8, collide: false }))
      b.sphere(xs * 1.55, y + 17.5, 9.4, 0.85, 0.35, 0.55, 6, 4, bs(bodyC, { collide: false })) // ears
    }
    // harness bands and a chariot ring
    b.cylinder(0, y + 8.0, 1.8, 3.7, 3.7, 0.6, 14, sty(COL.red, KIND.PAINT, { collide: false }))
    b.cylinder(0, y + 8.0, -1.8, 3.65, 3.65, 0.35, 14, sty(COL.gold, KIND.GOLD, { collide: false }))
    b.sphere(0, y + 12.4, -0.1, 0.9, 0.9, 0.9, 8, 6, goldS())
    b.tube([[0, y + 10, -6], [0, y + 11.5, -8], [0, y + 11, -9]], [0.8, 0.6, 0.2], 6, bs(bodyC, { collide: false }))
    b.pop()
    // anchors: body, head/horns, pedestal
    const cs = Math.cos(ry), sn = Math.sin(ry)
    const WL = (x, yy, z) => W(gx + x * cs + z * sn, yy, gz - x * sn + z * cs)
    const body = WL(0, y + 9, 0.5)
    anchors.box(body[0], body[1], body[2], 7, 7, 14, THETA + ry)
    for (const xs of [-1, 1]) {
      const h1 = WL(xs * 1.9, y + 22, 6.2)
      anchors.point(h1[0], h1[1], h1[2], 1.5)
    }
    const hd = WL(0, y + 17, 11)
    anchors.point(hd[0], hd[1], hd[2], 2)
    const apple = WL(0, y + 22.8, 4.5)
    pois.push({ type: 'apple-spot', x: apple[0], y: apple[1], z: apple[2] })
  }
  goat(-26, 104, 0.25, '#a07a3c', COL.gold) // Tanngrisnir (toothgnasher), pale
  goat(26, 104, -0.25, '#6f7f5e', COL.gold) // Tanngnjostr (toothgrinder), weathered
  void rng
  for (const [x, z] of [[-16, 80], [16, 80], [-16, 116], [16, 116], [-48, 96], [48, 96], [-48, 70], [48, 70]]) brazier(x, z, PAD + 0.5, 8)

  // storm pylons flanking the stair: tall iron masts with glowing tips and cross rings
  for (const xs of [-1, 1]) {
    const px = xs * 30, pz = 62
    b.cylinder(px, PAD, pz, 3.2, 2.4, 5, 10, stone(COL.sand), { capBottom: true })
    aBox(px, PAD, pz, 6.4, 5, 6.4)
    rod(px, PAD + 5, pz, 62, { k: 1.8 })
    for (let k = 0; k < 3; k++) {
      b.cylinder(px, PAD + 20 + k * 14, pz, 4.2 - k, 4.2 - k, 0.5, 16, sty(COL.iron, KIND.IRON, { collide: false }))
      aSeg([px - 4, PAD + 20.3 + k * 14, pz], [px + 4, PAD + 20.3 + k * 14, pz], 0.6)
    }
  }

  // banner poles with long storm-red banners (cloth builder)
  for (const [bx, bz] of [[-23, 66], [23, 66], [-42, 112], [42, 112], [-42, 82], [42, 82]]) {
    b.cylinder(bx, PAD + 0.4, bz, 0.5, 0.35, 28, 6, sty(COL.timber, KIND.WOOD, { collide: false }))
    b.sphere(bx, PAD + 28.8, bz, 0.8, 0.8, 0.8, 8, 6, goldS())
    b.beam([bx, PAD + 27, bz], [bx + 3.8, PAD + 27, bz], 0.3, 0.3, sty(COL.timber, KIND.WOOD, { collide: false }))
    cloth.quad([bx + 0.3, PAD + 26.6, bz], [bx + 3.6, PAD + 26.6, bz], [bx + 3.6, PAD + 10, bz], [bx + 0.3, PAD + 10, bz], sty(COL.red, KIND.CLOTH, { collide: false }))
    cloth.quad([bx + 3.6, PAD + 26.6, bz], [bx + 0.3, PAD + 26.6, bz], [bx + 0.3, PAD + 10, bz], [bx + 3.6, PAD + 10, bz], sty(COL.red, KIND.CLOTH, { collide: false }))
    cloth.quad([bx + 0.3, PAD + 24, bz + 0.03], [bx + 3.6, PAD + 24, bz + 0.03], [bx + 3.6, PAD + 22.8, bz + 0.03], [bx + 0.3, PAD + 22.8, bz + 0.03], sty(COL.gold, KIND.CLOTH, { collide: false }))
    cloth.quad([bx + 3.6, PAD + 24, bz - 0.03], [bx + 0.3, PAD + 24, bz - 0.03], [bx + 0.3, PAD + 22.8, bz - 0.03], [bx + 3.6, PAD + 22.8, bz - 0.03], sty(COL.gold, KIND.CLOTH, { collide: false }))
    cloth.quad([bx + 0.3, PAD + 10, bz], [bx + 3.6, PAD + 10, bz], [bx + 1.95, PAD + 7.2, bz], [bx + 1.95, PAD + 7.2, bz], sty(COL.red, KIND.CLOTH, { collide: false }))
    aCyl(bx, PAD, bz, 0.7, 28)
  }

  // a runestone in the forecourt
  {
    const rx = 36, rz = 126
    b.prism([[-1.6, -0.5], [1.6, -0.5], [1.3, 0.5], [-1.3, 0.5]], PAD + 0.4, PAD + 6.2, sty('#8a8a86', KIND.ROCK, { aoLow: 0.5 }), {})
    void rx; void rz
  }

  // ================================================================================
  // Finish
  // ================================================================================
  b.pop(); cloth.pop()
  ctx.addBuilder(b, { material: 'world', chunk: 160 })
  ctx.addBuilder(cloth, { material: 'foliage', chunk: 260, castShadow: false })

  // more apple spots on rooftops and a rune-spot on the forecourt
  for (const [x, y, z] of [[0, hallTop + 1.5, 0], [-66, towers[0].apex[1] - 22, -62], [66, towers[1].top + 12, -62], [0, TOP + 20 + 12 + 14, 36]]) {
    const p = W(x, y, z)
    pois.push({ type: 'apple-spot', x: p[0], y: p[1], z: p[2] })
  }
  { const p = W(36, PAD + 0.5, 126); pois.push({ type: 'rune-spot', x: p[0], y: p[1], z: p[2] }) }

  // views
  const vp = (x, y, z) => W(x, y, z)
  V.bilskirnir = [vp(10, 350, 175), vp(0, 395, 0)]
  V.bilskirnirAir = [vp(-120, 560, 190), vp(0, 400, -10)]
  V.bilskirnirFront = [vp(0, 336, 150), vp(0, 380, 0)]
  V.bilskirnirFar = [vp(-420, 470, 520), vp(0, 390, 0)]
  V.bilskirnirRear = [vp(120, 400, -190), vp(0, 380, 0)]
  void groundHeight; void COS; void SIN; void aSeg
}
