// VALHALLA, the hall of the slain, and VALGRIND, the sacred gate. Also exports small carving helpers
// (dragon heads, spears, braziers, stairs, eagle, wolf) that landmarks.js reuses.
import * as THREE from 'three'
import { LANDMARKS, groundHeight } from './layout.js'
import { KIND } from '../render/materials.js'
import { Noise } from '../core/noise.js'
import { Rng } from '../core/rng.js'
import { clamp, smoothstep, lerp } from '../core/math.js'

export const C = {
  stone: '#cdb89a', stone2: '#b9a07c', stoneDark: '#8f7e66', timber: '#4a3426', timber2: '#3a2a20',
  ochre: '#8e3b24', verd: '#5f8f7a', gold: '#d4a447', goldDeep: '#a9772a', slate: '#4d5a6e', shingle: '#5a4632', turf: '#5b6b2f',
  iron: '#3b3d45', bone: '#e6dcc4', fire: '#ff9a3c', fireHot: '#ffd27a', marble: '#ece6d8',
}
export const st = (color, kind = KIND.PLAIN, o = {}) => ({ color, kind, ...o })
const NO = { collide: false }

// ---------------------------------------------------------------------------------------------
// shared carving helpers (local frame: +z forward, +y up, x lateral)
// ---------------------------------------------------------------------------------------------
export function dragonHead(B, x, y, z, yaw, pitch, s, wood = C.timber2, accent = C.gold) {
  const w = st(wood, KIND.WOOD, { collide: false, jitter: 0.06 })
  const g = st(accent, KIND.GOLD, NO)
  B.push(x, y, z, yaw, pitch, 0, s, s, s)
  B.box(0, 0, 0, 1.9, 1.7, 3.2, w)
  B.push(0, 0.35, 3.6, 0, -0.18, 0)
  B.box(0, 0, 0, 1.4, 1.1, 3.4, w)
  B.box(0, 0.6, 1.3, 1.0, 0.35, 0.9, g)
  B.pop()
  B.push(0, -0.95, 3.0, 0, 0.12, 0)
  B.box(0, 0, 0, 1.2, 0.5, 3.6, w)
  B.pop()
  for (const sx of [-1, 1]) {
    B.sphere(sx * 0.98, 0.45, 1.0, 0.18, 0.28, 0.3, 6, 4, st('#ffb347', KIND.PLAIN, { glow: 2.2, collide: false }))
    B.rod([sx * 0.55, 0.9, -0.5], [sx * 1.35, 2.7, -3.0], 0.38, 0.06, 5, g)
    B.rod([sx * 0.55, 0.3, -0.8], [sx * 1.5, 0.1, -3.4], 0.28, 0.05, 5, w)
    for (let k = 0; k < 4; k++) B.cylinder(sx * 0.5, -0.4, 2.4 + k * 0.85, 0.12, 0, 0.5, 4, st(C.bone, KIND.PLAIN, NO), { capTop: false })
  }
  B.box(0, 1.05, -0.2, 0.5, 0.5, 2.2, g)
  B.pop()
}

// A row of glowing rune glyphs on a vertical panel. Local frame: panel faces +z at (x,y,z) rotated by yaw.
export function runeRow(B, x, y, z, yaw, n, pitch, h, seed, glow = 1.6, color = '#ffd98a') {
  const r = new Rng(seed)
  const g = st(color, KIND.RUNE, { glow, collide: false })
  B.push(x, y, z, yaw)
  for (let i = 0; i < n; i++) {
    const gx = (i - (n - 1) / 2) * pitch
    B.box(gx, 0, 0, h * 0.11, h, 0.12, g)
    const k = r.int(1, 3)
    for (let j = 0; j < k; j++) {
      const y1 = r.range(-0.4, 0.35) * h, dir = r.sign()
      B.beam([gx, y1, 0], [gx + dir * h * 0.32, y1 + h * r.range(0.15, 0.32), 0], h * 0.1, 0.12, g)
    }
  }
  B.pop()
}

export function spear(B, a, b, tip = 1.9, shaft = C.timber2, head = C.gold, r = 0.17) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
  const l = Math.hypot(dx, dy, dz) || 1
  B.rod(a, b, r, r * 0.9, 4, st(shaft, KIND.WOOD, NO), { capTop: false })
  B.rod(b, [b[0] + dx / l * tip, b[1] + dy / l * tip, b[2] + dz / l * tip], Math.max(0.3, r * 1.4), 0.0, 4, st(head, KIND.GOLD, NO), { capTop: false }) // the head never narrower than a thick shaft
}

export function brazier(B, x, y, z, s = 1, fire = true) {
  B.push(x, y, z, 0, 0, 0, s, s, s)
  B.cylinder(0, 0, 0, 1.15, 0.8, 2.2, 8, st(C.stone2, KIND.STONE, { aoLow: 0.6 }))
  B.lathe(0, 0, [[0.6, 2.1], [1.5, 2.5], [1.55, 3.3], [1.3, 3.3], [1.2, 2.7], [0.0, 2.65]], 10, st(C.iron, KIND.IRON, NO))
  if (fire) {
    // a bed of coals; the fire itself is a living flame (world/flames.js)
    B.cylinder(0, 2.68, 0, 1.22, 0.7, 0.52, 8, st(C.fire, KIND.PLAIN, { glow: 2.2, collide: false }))
    B.flame(0, 2.95, 0, 0.95)
  }
  B.pop()
}

// Steps descending outward from an edge. (ex,ez) = centre of the edge, (dx,dz) outward unit vector.
export function stairs(B, ex, ez, dx, dz, width, yTop, yBot, depth, style) {
  const n = Math.max(1, Math.round((yTop - yBot) / 0.36))
  const r = (yTop - yBot) / n
  const d = depth / n
  B.push(ex, 0, ez, Math.atan2(dx, dz))
  for (let k = 1; k <= n; k++) {
    const top = yTop - k * r
    B.box(0, (top + yBot - 1.5) / 2, (k - 0.5) * d, width, top - yBot + 1.5, d, style, { bottom: false })
  }
  B.pop()
}

// Eagle with spread wings facing local +z (a gold relief), span ~ 2*len.
export function eagle(B, x, y, z, yaw, s, len = 15) {
  const dark = st('#5a4632', KIND.GOLD, { collide: false, jitter: 0.08 })
  const gold = st(C.gold, KIND.GOLD, { collide: false, jitter: 0.06 })
  const deep = st(C.goldDeep, KIND.GOLD, { collide: false })
  B.push(x, y, z, yaw, 0, 0, s, s, s)
  B.sphere(0, 0, 0, 2.0, 5.0, 1.5, 8, 6, gold)
  B.sphere(0, 5.6, 0.6, 1.2, 1.3, 1.2, 8, 6, gold)
  B.rod([0, 5.5, 1.3], [0, 4.5, 3.4], 0.7, 0.0, 6, st('#e8c26a', KIND.GOLD, NO), { capTop: false })
  for (const sx of [-1, 1]) {
    B.sphere(sx * 0.7, 5.9, 1.4, 0.25, 0.25, 0.25, 5, 4, st('#ff9a3c', KIND.PLAIN, { glow: 2.5, collide: false }))
    // wings: two layers of feathers fanning out from the shoulder
    for (let layer = 0; layer < 2; layer++) {
      const n = layer ? 7 : 9
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        const ang = lerp(0.55, -1.05, t) // up .. down (rad from horizontal)
        const L = (layer ? len * 0.62 : len) * (0.78 + 0.22 * Math.sin(t * 2.6 + 0.5)) * (1 - 0.1 * t)
        const sh = [sx * 1.6, 3.2 - (layer ? 0.6 : 0), layer ? 0.5 : 0.1]
        const tip = [sx * (1.6 + Math.cos(ang) * L), sh[1] + Math.sin(ang) * L, sh[2] - 0.2 * layer]
        B.beam(sh, tip, 2.3 - 0.4 * layer, 0.35, layer ? gold : (i % 2 ? dark : deep))
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.22
    B.beam([0, -3.5, 0], [Math.sin(a) * 6.5, -3.5 - Math.cos(a) * 6.5, 0], 1.7, 0.35, i % 2 ? dark : deep)
  }
  for (const sx of [-1, 1]) B.rod([sx * 0.8, -4.2, 0.5], [sx * 1.2, -7.4, 1.4], 0.35, 0.2, 5, deep)
  B.pop()
}

// Wolf head in relief facing local +z. Dark iron with bone teeth, amber eyes, gold collar.
export function wolfHead(B, x, y, z, yaw, s) {
  const fur = st('#4b4a52', KIND.IRON, { collide: false, jitter: 0.08 })
  const dark = st('#2f2f36', KIND.IRON, NO)
  const bone = st(C.bone, KIND.PLAIN, NO)
  B.push(x, y, z, yaw, 0, 0, s, s, s)
  B.sphere(0, 0, 0, 3.6, 3.3, 4.2, 10, 7, fur)
  B.push(0, -0.5, 3.0, 0, 0.08, 0, 1, 0.62, 1)
  B.rod([0, 0, 0], [0, 0, 6.2], 2.3, 1.0, 8, fur, { capTop: true })
  B.pop()
  B.sphere(0, -0.1, 9.2, 0.95, 0.75, 0.9, 6, 5, dark)
  // lower jaw, open
  B.rod([0, -2.0, 1.2], [0, -4.1, 7.0], 1.7, 0.7, 8, dark)
  for (const sx of [-1, 1]) {
    B.sphere(sx * 2.0, 1.1, 3.0, 0.5, 0.38, 0.6, 6, 4, st('#ffb030', KIND.PLAIN, { glow: 2.6, collide: false }))
    B.rod([sx * 1.7, 2.7, -0.3], [sx * 2.9, 6.4, -1.4], 1.05, 0.0, 5, fur, { capTop: false })
    for (let k = 0; k < 5; k++) {
      B.cylinder(sx * (1.55 - k * 0.12), -1.5, 2.2 + k * 1.2, 0.3, 0, 1.15 - (k === 1 ? 0 : 0.35), 4, bone, { capTop: false })
      B.cylinder(sx * (1.0 - k * 0.05), -3.0, 2.4 + k * 1.0, 0.24, 0, -0.9, 4, bone, { capTop: false })
    }
    for (let k = 0; k < 6; k++) { // neck ruff spikes
      const a = 0.4 + k * 0.5
      B.rod([sx * 2.2, Math.sin(a) * 2.0 - 1.0, -2.2], [sx * (3.4 + k * 0.2), Math.sin(a) * 4.2 - 1.2, -5.0 - k * 0.4], 0.75, 0.0, 4, fur, { capTop: false })
    }
  }
  B.pop()
}

// ---------------------------------------------------------------------------------------------
// VALHALLA
// ---------------------------------------------------------------------------------------------
export async function build(ctx) {
  const { anchors, pois } = ctx
  const V = LANDMARKS.valhalla
  const cx = V.x, cz = V.z, y0 = V.pad
  const rng = ctx.rng('valhalla')
  const N = new Noise('valhalla')
  const B = ctx.builder('valhalla')

  // ------- levels -------
  const T = [
    { hx: 166, hz: 62, top: y0 + 2.5 },
    { hx: 158, hz: 55, top: y0 + 5 },
    { hx: 150, hz: 49, top: y0 + 7.5 },
  ]
  const F = T[2].top
  const WALL_H = 30, HALL_HX = 140, HALL_HZ = 37, ROOF_HX = 147, HALF = 46

  ctx.layout.VIEWS.valhallaFront = [[-40, y0 + 52, cz + 190], [cx + 20, y0 + 56, cz]]
  ctx.layout.VIEWS.valhallaRoof = [[cx - 70, F + 102, cz + 62], [cx + 25, F + 92, cz - 10]]
  ctx.layout.VIEWS.valhallaWest = [[cx - 250, F + 40, cz + 90], [cx - 140, F + 55, cz]]
  ctx.layout.VIEWS.valgrind = [[60, 345, -140], [60, 372, -196]]

  // ------- platform -------
  const stoneP = st(C.stone, KIND.STONE, { aoLow: 0.55, jitter: 0.04 })
  const capP = st('#d9c8a6', KIND.STONE, { aoLow: 0.8 })
  let yb = y0 - 4
  for (const t of T) {
    B.box(cx, (yb + t.top) / 2 - 0.2, cz, t.hx * 2, t.top - yb - 0.4, t.hz * 2, stoneP)
    B.box(cx, t.top - 0.2, cz, t.hx * 2 + 0.8, 0.4, t.hz * 2 + 0.8, capP)
    yb = t.top - 1
  }
  // grand stairs on all sides
  const flights = (dx, dz, centres, widths) => {
    for (let ti = 2; ti >= 0; ti--) {
      const t = T[ti], nt = T[ti - 1]
      const yBot = nt ? nt.top : y0
      const gap = nt ? (dx ? t.hx - 0 : t.hz - 0) : 0
      void gap
      const depth = ti === 0 ? 6.5 : dx ? T[ti].hx === 150 ? 8 : 8 : (ti === 2 ? 6 : 7)
      for (let c = 0; c < centres.length; c++) {
        const w = widths[c] - (2 - ti) * 3
        const ex = cx + (dx ? dx * t.hx : centres[c]), ez = cz + (dx ? centres[c] : dz * t.hz)
        stairs(B, ex, ez, dx, dz, w, t.top, yBot, depth, st(C.stone, KIND.STONE, { aoLow: 0.6 }))
      }
    }
  }
  flights(0, 1, [0, -90, 90], [46, 14, 14])
  flights(0, -1, [0, -90, 90], [40, 12, 12])
  flights(-1, 0, [0], [34])
  flights(1, 0, [0], [34])
  await ctx.yield()

  // braziers on the platform edges and flanking stairs
  const bz = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bz.push([cx + sx * 146, F, cz + sz * 45], [cx + sx * 162, T[0].top, cz + sz * 58])
  for (const x of [-62, -26, 26, 62]) bz.push([cx + x, F, cz + 47], [cx + x, F, cz - 47])
  for (const sz of [-1, 1]) for (const x of [-26, 26]) bz.push([cx + sz * 150 * 0 + x * 0 + (sz * 148), F, cz + x * 0.55])
  for (const [x, y, z] of bz) {
    brazier(B, x, y, z, 1.5)
    anchors.cylinder(x, y, z, 1.6, 7)
  }
  // low ring of rune-lit bollards along the lowest tier
  for (let i = -15; i <= 15; i++) {
    for (const sz of [-1, 1]) {
      if (Math.abs(i * 10) < 30 && sz > 0) continue
      B.cylinder(cx + i * 10.3, T[0].top, cz + sz * 60.5, 0.9, 0.7, 1.6, 6, st(C.stone2, KIND.STONE, NO), { capTop: true })
      B.box(cx + i * 10.3, T[0].top + 1.5, cz + sz * 60.5, 0.5, 0.35, 0.5, st('#ffcf80', KIND.RUNE, { glow: 1.6, collide: false }))
    }
  }

  // ------- walls -------
  const stoneW = st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.03 })
  const timberW = st(C.timber, KIND.WOOD, { aoLow: 0.8, jitter: 0.04 })
  B.box(cx, F + 7, cz, HALL_HX * 2, 14, HALL_HZ * 2, stoneW, { bottom: false })
  B.box(cx, F + 22, cz, HALL_HX * 2 - 1.6, 16, HALL_HZ * 2 - 1.4, timberW)
  B.box(cx, F + 14.3, cz, HALL_HX * 2 + 1.2, 0.9, HALL_HZ * 2 + 2.4, st('#d9c8a6', KIND.STONE, NO))
  B.box(cx, F + 30.2, cz, HALL_HX * 2 + 0.4, 0.8, HALL_HZ * 2 + 0.6, st(C.timber2, KIND.WOOD, NO))
  anchors.box(cx, F + 15, cz, HALL_HX * 2, 30, HALL_HZ * 2, 0)

  // rune frieze + shields on the timber zone
  const runeS = st('#ffd98a', KIND.RUNE, { glow: 1.1, collide: false })
  const shieldCols = ['#8e3b24', '#d8c9a8', '#2f3d55', '#b07a2a', '#4a6a58', '#8e3b24', '#c9b27a']
  for (const sd of [-1, 1]) {
    const zf = cz + sd * (HALL_HZ - 0.3)
    B.box(cx, F + 27.4, zf + sd * 0.2, HALL_HX * 2 - 2, 1.5, 0.3, runeS)
    B.box(cx, F + 15.8, zf + sd * 0.2, HALL_HX * 2 - 2, 0.9, 0.3, st(C.gold, KIND.GOLD, NO))
    for (let k = 0; k < 85; k++) {
      const x = cx - HALL_HX + 2.6 + k * 3.28
      B.push(x, F + 21.4 + ((k % 2) ? 0.0 : 0.0), zf + sd * 0.1, sd > 0 ? 0 : Math.PI, Math.PI / 2, 0)
      B.cylinder(0, 0, 0, 1.45, 1.45, 0.3, 12, st(shieldCols[(k * 5 + (sd > 0 ? 1 : 3)) % shieldCols.length], KIND.PAINT, NO), { capTop: true })
      B.cylinder(0, 0.25, 0, 1.5, 1.35, 0.14, 12, st(C.gold, KIND.GOLD, NO), { capTop: false })
      B.cylinder(0, 0.3, 0, 0.55, 0.15, 0.45, 8, st(C.gold, KIND.GOLD, NO))
      B.pop()
    }
  }

  // doors: tall arched openings with warm glowing interiors
  const arch = (w, h) => {
    const sh = new THREE.Shape()
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.absarc(0, h, w / 2, 0, Math.PI, false); sh.lineTo(-w / 2, 0)
    return new THREE.ShapeGeometry(sh, 7)
  }
  const aFrame = arch(6.6, 9.6), aOut = arch(5.0, 8.6), aIn = arch(3.8, 7.6)
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
  const place = (g, style, x, y, z, yaw) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    mat.compose(pv.set(x, y, z), q, one)
    B.geometry(g, style, mat)
  }
  const frameS = st(C.timber2, KIND.WOOD, NO), goldS = st(C.gold, KIND.GOLD, NO)
  const glowOut = st('#ff9a3c', KIND.PLAIN, { glow: 1.5, collide: false })
  const glowIn = st('#ffd58a', KIND.PLAIN, { glow: 2.2, collide: false })
  const NDOOR = 30, PITCH = (HALL_HX * 2) / NDOOR
  for (const sd of [-1, 1]) {
    const yaw = sd > 0 ? 0 : Math.PI
    const zw = cz + sd * HALL_HZ
    for (let i = 0; i < NDOOR; i++) {
      const x = cx - HALL_HX + PITCH * (i + 0.5)
      place(aFrame, frameS, x, F, zw + sd * 0.1, yaw)
      place(aOut, glowOut, x, F, zw + sd * 0.16, yaw)
      place(aIn, glowIn, x, F + 0.2, zw + sd * 0.2, yaw)
      B.box(x, F + 0.2, zw + sd * 0.9, 5.8, 0.4, 1.8, st(C.stone2, KIND.STONE, NO))
    }
    // piers, pilasters and stepped buttresses between the doors
    for (let j = 0; j <= NDOOR; j++) {
      const x = cx - HALL_HX + PITCH * j
      if (j % 3 === 0) {
        B.box(x, F + 7, zw + sd * 2.4, 4.4, 14, 4.8, st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.05 }), { bottom: false })
        B.box(x, F + 15.5, zw + sd * 1.9, 3.4, 17, 3.8, st(C.stone2, KIND.STONE, { aoLow: 0.7, jitter: 0.05 }), { bottom: false })
        B.box(x, F + 24.4, zw + sd * 1.6, 3.0, 1.0, 3.3, goldS)
        B.box(x, F + 24.9, zw + sd * 1.6, 2.2, 0.8, 2.5, st(C.stone2, KIND.STONE, NO))
        if (j > 0 && j < NDOOR) anchors.box(x, F + 12, zw + sd * 2, 4.4, 24, 4.8, 0)
      } else {
        B.box(x, F + 7, zw + sd * 0.7, 1.6, 14, 1.6, st(C.stone2, KIND.STONE, { aoLow: 0.6 }), { bottom: false })
        B.box(x, F + 14.9, zw + sd * 0.9, 2.2, 0.6, 2.0, goldS)
      }
    }
  }
  await ctx.yield()

  // ------- roof (curved, gold shield thatch) -------
  const ridgeY = (x) => { const d = (x - cx) / 150; return F + 85 + 6 * d * d }
  const eaveY = (x) => { const d = (x - cx) / 150; return F + 25.5 + 3.4 * d * d }
  const prof = (x, u) => {
    const t = clamp(u / HALF, 0, 1)
    const g = 1 - Math.pow(1 - t, 1.3)
    const r = ridgeY(x), e = eaveY(x)
    return r - (r - e) * g + 1.8 * smoothstep(0.85, 1, t)
  }
  const NX = 98, NJ = 18
  const goldA = new THREE.Color(C.gold)
  const col = new THREE.Color()
  const roofVert = (down) => (i, j) => {
    const x = cx - ROOF_HX + (i / NX) * ROOF_HX * 2
    const s = (j - NJ) / NJ
    const u = Math.abs(s) * HALF
    const z = cz + s * HALF
    const y = prof(x, u) - (down ? 1.8 : 0)
    const e = 0.4
    const dydx = (prof(x + e, u) - prof(x - e, u)) / (2 * e)
    const dydz = (prof(x, Math.min(HALF, u + e)) - prof(x, Math.max(0, u - e))) / (Math.min(HALF, u + e) - Math.max(0, u - e)) * (s < 0 ? -1 : 1)
    let nx = -dydx, ny = 1, nz = -dydz
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl
    if (down) { col.set(C.timber2); return { x, y, z, nx: -nx, ny: -ny, nz: -nz, r: col.r, g: col.g, b: col.b, kind: KIND.WOOD, ao: 0.5, rough: 0.8 } }
    const n = N.fbm2(x * 0.03, z * 0.05, 3)
    col.set('#8a6430').multiplyScalar(0.85 + 0.3 * (0.5 + n))
    col.lerp(new THREE.Color('#a56a2e'), clamp(0.3 - n * 0.9, 0, 0.45) * 0.5)
    return { x, y, z, nx, ny, nz, r: col.r, g: col.g, b: col.b, kind: KIND.SHIELD, glow: 0.03, ao: 0.55 + 0.45 * smoothstep(0, 0.2, 1 - Math.abs(s) * 0.0) * (0.78 + 0.22 * smoothstep(0.05, 0.6, Math.abs(s)) + 0.0), rough: 0.35 }
  }
  B.grid(NX, NJ * 2, roofVert(false), { collide: true })
  // real overlapping round shields in staggered rows (arc-length spaced down each slope)
  {
    const tones = ['#e6b84e', '#cf9d3c', '#d8b255', '#bf8a30', '#e0a844']
    const R = 1.95, DX = 3.5, DS = 2.15
    for (const sd of [-1, 1]) {
      // arc length table along the profile at the mid-section
      const tbl = [[0, 0]]
      let acc = 0
      for (let k = 1; k <= 200; k++) {
        const u0 = ((k - 1) / 200) * HALF, u1 = (k / 200) * HALF
        acc += Math.hypot(u1 - u0, prof(cx, u1) - prof(cx, u0))
        tbl.push([u1, acc])
      }
      const uAt = (a) => { for (let k = 1; k < tbl.length; k++) if (tbl[k][1] >= a) { const f = (a - tbl[k - 1][1]) / (tbl[k][1] - tbl[k - 1][1] || 1); return lerp(tbl[k - 1][0], tbl[k][0], f) } return HALF }
      const rows = Math.floor((acc - 1.5) / DS)
      for (let r = 1; r <= rows; r++) {
        const u = uAt(r * DS + 0.6)
        const off = (r % 2) * DX * 0.5
        for (let x = cx - ROOF_HX + 2 + off; x < cx + ROOF_HX - 1.5; x += DX) {
          const y = prof(x, u)
          const e = 0.5
          const dyu = (prof(x, Math.min(HALF, u + e)) - prof(x, Math.max(0, u - e))) / (Math.min(HALF, u + e) - Math.max(0, u - e))
          const th = Math.atan2(dyu * sd * -1 * -1, 1) // slope angle for this side
          // normal (0, 1, -dyu*sd) normalised; rotation about X of +y toward +z by angle a gives (0,cos a,sin a)
          const a = Math.atan2(-dyu * sd, 1) - sd * 0.12
          void th
          const st2 = st(tones[Math.floor(N.n2(x * 0.31, r * 1.7 + sd) * 2.4 + 2.5) % 5], KIND.GOLD, { collide: false, glow: 0.16, jitter: 0.05, aoLow: 0.7, rough: 0.5 })
          B.push(x, y + 0.1, cz + sd * u, 0, a, 0)
          B.cylinder(0, 0, 0, R, 0.18, 0.55, 8, st2, { capTop: false })
          B.pop()
        }
      }
    }
  }
  B.grid(NX, NJ * 2, roofVert(true), { collide: false })
  // gable infill walls and bargeboards
  for (const e of [-1, 1]) {
    const xe = cx + e * HALL_HX
    const gstyle = st(C.timber, KIND.WOOD, { aoLow: 0.7, jitter: 0.03 })
    const zs = []
    for (let k = 0; k <= 18; k++) zs.push(-HALL_HZ + (k / 18) * HALL_HZ * 2)
    for (let k = 0; k < 18; k++) {
      const ya = prof(xe, Math.abs(zs[k])) - 1.8, yb2 = prof(xe, Math.abs(zs[k + 1])) - 1.8
      const a = [xe, F + 14, cz + zs[k]], b = [xe, F + 14, cz + zs[k + 1]]
      const c2 = [xe, yb2, cz + zs[k + 1]], d = [xe, ya, cz + zs[k]]
      if (e > 0) B.quad(b, a, d, c2, gstyle)
      else B.quad(a, b, c2, d, gstyle)
    }
    // stone lower gable
    B.box(xe + e * 0.3, F + 7, cz, 1.6, 14, HALL_HZ * 2, stoneW, { bottom: false })
    B.box(xe + e * 0.3, F + 14.3, cz, 2.4, 0.9, HALL_HZ * 2 + 2.4, st('#d9c8a6', KIND.STONE, NO))
    // bargeboards: carved beams along the rake, crossing above the apex
    const xb = cx + e * (ROOF_HX + 0.2)
    const pts = [], ptsR = []
    for (let k = 0; k <= 16; k++) {
      const u = HALF - (k / 16) * HALF
      pts.push([xb, prof(cx + e * ROOF_HX, u) - 0.9, cz - u])
      ptsR.push([xb, prof(cx + e * ROOF_HX, u) - 0.9, cz + u])
    }
    const apex = ridgeY(cx + e * ROOF_HX)
    const wood = st(C.timber2, KIND.WOOD, { collide: false, jitter: 0.05 })
    for (const sd of [-1, 1]) {
      const base = sd < 0 ? pts : ptsR
      const ext = []
      for (let k = 1; k <= 8; k++) ext.push([xb, apex - 0.9 + k * 3.6 + k * k * 0.05, cz - sd * k * 2.1])
      const full = base.slice(0, -1).concat([[xb, apex - 0.9, cz]], ext)
      B.tube(full, 1.15, 6, wood, { capEnd: true })
      for (let k = 0; k < full.length; k += 3) B.sphere(full[k][0], full[k][1], full[k][2], 1.5, 1.5, 1.5, 6, 4, goldS)
      const tip = full[full.length - 1]
      dragonHead(B, tip[0], tip[1] + 1.2, tip[2], e > 0 ? Math.PI / 2 + 0 : -Math.PI / 2, 0, 1.7)
      // dragon head at eaves, looking down and out
      const eaveP = base[0]
      dragonHead(B, eaveP[0] + e * 1.5, eaveP[1] - 0.4, eaveP[2] + sd * 3.0, sd > 0 ? 0 : Math.PI, 0.35, 1.5)
      anchors.segment([xb, apex, cz], [tip[0], tip[1], tip[2]], 1.3)
      anchors.point(tip[0], tip[1] + 2, tip[2], 2)
    }
    // chevron bands parallel to the rake, painted and gilded
    const bands = [[4, 2.6, C.ochre, KIND.PAINT, 0], [7.4, 0.9, C.gold, KIND.GOLD, 0], [9.8, 0.7, '#ffd98a', KIND.RUNE, 1.4], [13.5, 2.2, C.ochre, KIND.PAINT, 0], [16.6, 0.8, C.gold, KIND.GOLD, 0]]
    for (const [d, w, colr, kind, gl] of bands) {
      const bs = st(colr, kind, { glow: gl, collide: false })
      for (let k = 0; k < 24; k++) {
        const ua = -HALL_HZ + 1 + (k / 24) * (HALL_HZ * 2 - 2), ub = -HALL_HZ + 1 + ((k + 1) / 24) * (HALL_HZ * 2 - 2)
        const ya = prof(xe, Math.abs(ua)) - 1.8 - d, yb3 = prof(xe, Math.abs(ub)) - 1.8 - d
        if (ya < F + 17 || yb3 < F + 17) continue
        B.beam([xe + e * 0.25, ya, cz + ua], [xe + e * 0.25, yb3, cz + ub], w, 0.3, bs, new THREE.Vector3(e, 0, 0))
      }
    }
    // ridge end cap
    B.sphere(cx + e * (ROOF_HX - 0.5), apex + 1.2, cz, 2.6, 2.6, 2.6, 8, 6, goldS)
  }

  // eave fascia + ridge beam
  const goldRing = st(C.gold, KIND.GOLD, NO)
  const wood2 = st(C.timber2, KIND.WOOD, NO)
  for (const sd of [-1, 1]) {
    const pts = []
    for (let i = 0; i <= 40; i++) { const x = cx - ROOF_HX + (i / 40) * ROOF_HX * 2; pts.push([x, prof(x, HALF) - 1.0, cz + sd * HALF]) }
    B.tube(pts, 1.0, 6, wood2)
    for (let i = 0; i <= 40; i += 4) B.sphere(pts[i][0], pts[i][1], pts[i][2], 1.25, 1.25, 1.25, 6, 4, goldRing)
    anchors.path(pts.filter((_, i) => i % 4 === 0), 1.4)
  }
  const ridgePts = []
  for (let i = 0; i <= 49; i++) { const x = cx - ROOF_HX + (i / 49) * ROOF_HX * 2; ridgePts.push([x, ridgeY(x) + 0.8, cz]) }
  B.tube(ridgePts, 1.9, 8, st(C.gold, KIND.GOLD, { jitter: 0.04 }))
  anchors.path(ridgePts.filter((_, i) => i % 3 === 0), 2.2)
  // roof body proxy for anchors
  anchors.box(cx, F + 70, cz, 290, 30, 22, 0)
  anchors.box(cx, F + 46, cz, 290, 24, 66, 0)

  // rafters of spears along the eaves, crossed spears along the ridge
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 160; i++) {
      const x = cx - ROOF_HX + 2.5 + i * 1.82
      const ua = 40, ub = 50.5
      const ya = prof(x, ua) - 2.3
      B.rod([x, ya, cz + sd * ua], [x, ya + 1.9 + (i % 2) * 0.6, cz + sd * ub], 0.2, 0.17, 4, st(C.timber2, KIND.WOOD, NO), { capTop: false })
      B.rod([x, ya + 1.9 + (i % 2) * 0.6, cz + sd * ub], [x, ya + 2.35 + (i % 2) * 0.6, cz + sd * (ub + 2.2)], 0.34, 0.0, 4, st(C.gold, KIND.GOLD, NO), { capTop: false })
    }
  }
  // 13 bold pairs, not 25 thin ones: packed tighter, the crossings merged into a garden trellis.
  // None between the legs of the hart and the goat that stand on the ridge
  const HART_X = cx - 28, GOAT_X = cx + 52
  for (let i = 0; i < 13; i++) {
    const x = cx - ROOF_HX + 6 + i * 23.8
    if ((x > HART_X - 17 && x < HART_X + 9) || (x > GOAT_X - 12 && x < GOAT_X + 9)) continue
    const y = ridgeY(x) + 1.2
    for (const sd of [-1, 1]) {
      const a = [x, y - 0.5, cz - sd * 4.0], b = [x, y + 15.5, cz + sd * 10.0]
      spear(B, a, b, 5.2, C.timber2, C.gold, 0.6)
    }
    anchors.point(x, y + 15, cz + 10, 1.5); anchors.point(x, y + 15, cz - 10, 1.5)
  }
  await ctx.yield()

  // ------- west gable: great door, wolf, eagle, crossed finials; east gable: sun disc -------
  const doorG = arch(14, 13), doorG2 = arch(11.5, 11.5), doorG3 = arch(9, 10)
  // (arch shapes live in the xy plane; for the gables we rotate them to the yz plane)
  const gate = (e, g, style, dz = 0) => place(g, style, cx + e * (HALL_HX + 0.9 + dz), F, cz, e > 0 ? Math.PI / 2 : -Math.PI / 2)
  for (const e of [-1, 1]) {
    gate(e, arch(18, 14), frameS, 0.05)
    gate(e, doorG, st('#ff9a3c', KIND.PLAIN, { glow: 1.4, collide: false }), 0.25)
    gate(e, doorG2, st('#ffc062', KIND.PLAIN, { glow: 2.0, collide: false }), 0.35)
    gate(e, doorG3, st('#ffe2a0', KIND.PLAIN, { glow: 2.6, collide: false }), 0.45)
    for (const sz of [-1, 1]) { // door posts with dragon heads
      B.box(cx + e * (HALL_HX + 2.0), F + 10, cz + sz * 10.5, 2.4, 20, 2.4, st(C.timber2, KIND.WOOD, { aoLow: 0.7 }))
      B.box(cx + e * (HALL_HX + 2.0), F + 20.5, cz + sz * 10.5, 3.2, 1.2, 3.2, goldS)
      dragonHead(B, cx + e * (HALL_HX + 3.2), F + 22.5, cz + sz * 10.5, e > 0 ? Math.PI / 2 : -Math.PI / 2, 0.15, 1.6)
      brazier(B, cx + e * (HALL_HX + 8), F, cz + sz * 19, 1.4)
    }
    B.box(cx + e * (HALL_HX + 1.8), F + 15.6, cz, 3.0, 1.4, 25, goldS)
    B.box(cx + e * (HALL_HX + 2.0), F + 17.3, cz, 2.0, 1.6, 24, st('#ffd98a', KIND.RUNE, { glow: 1.2, collide: false }))
  }
  // west: wolf over the door, eagle above it
  wolfHead(B, cx - HALL_HX - 6.5, F + 29, cz, -Math.PI / 2, 2.3)
  {
    const hx = cx - HALL_HX - 1.0, hy = F + 58
    B.push(hx, hy, cz, -Math.PI / 2, Math.PI / 2, 0)
    B.cylinder(0, 0, 0, 21, 21, 0.5, 36, st(C.ochre, KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 0.4, 0, 19.2, 19.2, 0.3, 36, st('#2a2f45', KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 0.6, 0, 17.4, 17.4, 0.3, 36, st(C.gold, KIND.GOLD, NO), { capTop: true })
    B.cylinder(0, 0.8, 0, 16.6, 16.6, 0.3, 36, st(C.timber2, KIND.WOOD, NO), { capTop: true })
    B.pop()
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2
      B.push(hx - 0.6, hy + Math.sin(a) * 19.8, cz + Math.cos(a) * 19.8, -Math.PI / 2, 0, 0)
      B.box(0, 0, 0, 0.5, 1.5, 0.9, st('#ffd98a', KIND.RUNE, { glow: 1.6, collide: false }))
      B.pop()
    }
  }
  eagle(B, cx - HALL_HX - 2.4, F + 59, cz, -Math.PI / 2, 2.0, 14)
  anchors.point(cx - HALL_HX - 8, F + 30, cz, 4)
  anchors.point(cx - HALL_HX - 2, F + 60, cz - 20, 2)
  anchors.point(cx - HALL_HX - 2, F + 60, cz + 20, 2)
  // east: a great sun-wheel shield with a glowing rune ring
  {
    const xs = cx + HALL_HX + 1.4, ys = F + 46
    B.push(xs, ys, cz, Math.PI / 2, Math.PI / 2, 0)
    B.cylinder(0, 0, 0, 14, 14, 0.9, 28, st(C.ochre, KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 0.8, 0, 12.2, 12.2, 0.4, 28, st('#d8c9a8', KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 1.1, 0, 10.2, 10.2, 0.4, 28, st('#2f3d55', KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 1.4, 0, 8.4, 8.4, 0.4, 28, st('#ffd98a', KIND.RUNE, { glow: 1.1, collide: false }), { capTop: true })
    B.cylinder(0, 1.7, 0, 7.2, 7.2, 0.5, 28, st(C.ochre, KIND.PAINT, NO), { capTop: true })
    B.cylinder(0, 0.7, 0, 14.3, 14.3, 1.2, 28, st(C.gold, KIND.GOLD, NO), { capTop: false })
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2
      B.beam([Math.cos(a) * 2, 2.4, Math.sin(a) * 2], [Math.cos(a) * 13, 2.4, Math.sin(a) * 13], 1.2, 0.6, goldS)
    }
    B.cylinder(0, 2.2, 0, 4.0, 1.5, 3.0, 16, st(C.gold, KIND.GOLD, NO), { capTop: true })
    B.cylinder(0, 5.1, 0, 1.4, 0, 3.5, 8, goldS, { capTop: false })
    B.pop()
    anchors.point(xs + 3, ys + 15, cz, 3)
    anchors.point(xs + 3, ys - 15, cz, 3)
    for (const sz of [-1, 1]) dragonHead(B, cx + HALL_HX + 4.5, F + 30, cz + sz * 17, Math.PI / 2, 0.3, 1.8)
  }
  await ctx.yield()

  // ------- ridge sculptures: the hart Eikthyrnir and the goat Heidrun -------
  hart(B, HART_X, ridgeY(HART_X) + 1.5, cz, Math.PI / 2, 2.2)
  goat(B, GOAT_X, ridgeY(GOAT_X) + 1.5, cz, Math.PI / 2, 2.0)
  anchors.point(cx - 28 + 20, ridgeY(cx - 28) + 62, cz, 3)
  anchors.point(cx - 28 + 12, ridgeY(cx - 28) + 70, cz - 6, 2)
  anchors.point(cx - 28 + 12, ridgeY(cx - 28) + 70, cz + 6, 2)
  anchors.cylinder(cx - 28, ridgeY(cx - 28), cz, 6, 45)
  anchors.cylinder(cx + 52, ridgeY(cx + 52), cz, 6, 34)
  anchors.point(cx + 52 + 24, ridgeY(cx + 52) + 52, cz, 3)
  pois.push({ type: 'apple-spot', x: cx - 28, y: ridgeY(cx - 28) + 46, z: cz })
  pois.push({ type: 'apple-spot', x: cx + 52, y: ridgeY(cx + 52) + 62, z: cz })
  pois.push({ type: 'apple-spot', x: cx + ROOF_HX * 0.6, y: ridgeY(cx + ROOF_HX * 0.6) + 14, z: cz })
  pois.push({ type: 'apple-spot', x: cx, y: F + 0.5, z: cz + 62 })
  pois.push({ type: 'beacon-spot', x: cx - HALL_HX - 2, y: F + 94, z: cz })

  console.info('[valhalla] hall tris', B.triangleCount)
  ctx.addBuilder(B, { chunk: 260 })

  // ---------------------------------------------------------------------------------------
  // VALGRIND: the ancient sacred gate
  // ---------------------------------------------------------------------------------------
  const G = LANDMARKS.valgrind
  const GB = ctx.builder('valgrind')
  const gy = G.pad
  const gx = G.x, gz = G.z
  const PH = 62, PX = 15.5, PW = 8
  const rockS = st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.04 })
  const darkS = st('#a99577', KIND.STONE, { aoLow: 0.6, jitter: 0.04 })
  const runeG = st('#ffd98a', KIND.RUNE, { glow: 1.5, collide: false })
  const ironS = st(C.iron, KIND.IRON, { collide: true })
  // stepped plinth
  GB.box(gx, gy + 0.6, gz, 50, 2.4, 14, rockS)
  GB.box(gx, gy + 2.2, gz, 46, 1.2, 12, st('#d9c8a6', KIND.STONE, NO))
  stairs(GB, gx, gz - 7, 0, -1, 24, gy + 2.8, gy - 0.4, 3.4, rockS)
  stairs(GB, gx, gz + 7, 0, 1, 24, gy + 2.8, gy - 0.4, 3.4, rockS)
  for (const sx of [-1, 1]) {
    const px = gx + sx * PX
    // pillar: tapered carved shaft with banded sections
    GB.box(px, gy + 5.2, gz, PW + 2, 5, PW + 2, darkS)
    GB.cylinder(px, gy + 7.7, gz, PW * 0.62, PW * 0.52, PH - 10, 12, st(C.stone, KIND.STONE, { aoLow: 0.5, jitter: 0.03 }))
    GB.box(px, gy + 7.7 + (PH - 10) / 2, gz, PW * 0.95, PH - 10, PW * 0.95, rockS, { top: false, bottom: false })
    for (let k = 0; k < 4; k++) {
      const yy = gy + 12 + k * 11
      GB.box(px, yy, gz, PW + 1.2, 1.5, PW + 1.2, st(C.stone2, KIND.STONE, NO))
      GB.box(px, yy + 1.4, gz, PW + 0.4, 1.2, PW + 0.4, st(C.gold, KIND.GOLD, NO))
      for (const [ax, az, yw] of [[1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, 1, 0], [0, -1, Math.PI]]) {
        const off = PW * 0.5 + 0.08
        GB.box(px + ax * off, yy + 6.6, gz + az * off, ax ? 0.4 : 4.4, 8.0, az ? 0.4 : 4.4, st('#6c5a48', KIND.STONE, NO))
        runeRow(GB, px + ax * (off + 0.25), yy + 8.6, gz + az * (off + 0.25), yw, 1, 0, 1.8, 'vg' + k + ax + az, 1.7)
        runeRow(GB, px + ax * (off + 0.25), yy + 6.2, gz + az * (off + 0.25), yw, 2, 1.6, 1.8, 'vh' + k + ax + az, 1.7)
        runeRow(GB, px + ax * (off + 0.25), yy + 3.9, gz + az * (off + 0.25), yw, 2, 1.6, 1.8, 'vi' + k + ax + az, 1.7)
      }
    }
    // capital with beasts
    GB.box(px, gy + PH - 2.2, gz, PW + 3, 2.4, PW + 3, darkS)
    GB.box(px, gy + PH - 0.6, gz, PW + 4.4, 1.2, PW + 4.4, st(C.gold, KIND.GOLD, NO))
    for (const [ax, az, yw] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]]) {
      dragonHead(GB, px + ax * (PW / 2 + 2.4), gy + PH - 3.5, gz + az * (PW / 2 + 2.4), yw, 0.25, 1.9, C.timber2, C.gold)
    }
    GB.cylinder(px, gy + PH, gz, 3.0, 2.2, 3.2, 8, st(C.gold, KIND.GOLD, NO), { capTop: true })
    GB.cylinder(px, gy + PH + 3.2, gz, 1.6, 0.0, 6.5, 8, st(C.gold, KIND.GOLD, NO), { capTop: false })
    anchors.cylinder(px, gy, gz, PW * 0.6, PH)
    anchors.point(px, gy + PH + 8, gz, 2)
    // wall-mounted braziers
    brazier(GB, px + sx * 7, gy + 2.8, gz + 3.5, 1.4)
    brazier(GB, px + sx * 7, gy + 2.8, gz - 3.5, 1.4)
  }
  // lintel with runes
  const lw = PX * 2 + PW + 6
  GB.box(gx, gy + PH + 3.4, gz, lw, 8, 9, rockS)
  GB.box(gx, gy + PH - 0.2, gz, lw - 4, 1.6, 9.6, st(C.gold, KIND.GOLD, NO))
  GB.box(gx, gy + PH + 9.0, gz, lw - 6, 1.6, 10, st(C.gold, KIND.GOLD, NO))
  GB.box(gx, gy + PH + 10.2, gz, lw - 10, 1.4, 8, darkS)
  for (const sd of [-1, 1]) {
    GB.box(gx, gy + PH + 3.8, gz + sd * 4.55, lw - 10, 5.0, 0.3, st('#5a4838', KIND.STONE, NO))
    runeRow(GB, gx, gy + PH + 3.8, gz + sd * 4.78, sd > 0 ? 0 : Math.PI, 17, 3.4, 2.6, 'lintel' + sd, 1.8)
    GB.box(gx, gy + PH + 1.0, gz + sd * 4.7, lw - 6, 0.5, 0.2, st(C.gold, KIND.GOLD, NO))
    GB.box(gx, gy + PH + 6.6, gz + sd * 4.7, lw - 6, 0.5, 0.2, st(C.gold, KIND.GOLD, NO))
  }
  // a crown of crossed spears and a gold sun on the lintel
  GB.cylinder(gx, gy + PH + 11, gz, 4.5, 4.5, 1.0, 20, st(C.gold, KIND.GOLD, NO), { capTop: true })
  for (let k = -3; k <= 3; k++) spear(GB, [gx + k * 5, gy + PH + 11, gz], [gx + k * 7, gy + PH + 25 - Math.abs(k) * 1.6, gz], 3.0, C.timber2, C.gold, 0.32)
  anchors.box(gx, gy + PH + 3.4, gz, lw, 8, 9, 0)
  anchors.box(gx, gy + PH + 13, gz, 30, 14, 4, 0)
  // raised iron portcullis: heavy bars with spikes
  for (let k = -4; k <= 4; k++) {
    const x = gx + k * 2.9
    GB.cylinder(x, gy + PH - 14, gz, 0.55, 0.55, 14, 6, ironS, { capTop: false })
    GB.cylinder(x, gy + PH - 17, gz, 0.0, 0.55, 3, 6, ironS, { capTop: false, capBottom: false })
  }
  for (const yy of [-5, -10]) GB.box(gx, gy + PH + yy, gz, 26, 0.8, 1.0, ironS)
  GB.box(gx, gy + PH - 2, gz, 26, 2.4, 1.6, ironS)
  // rune stone to read, and the low curb around Glasir
  {
    const rx = gx + 22, rz = gz + 14
    GB.box(rx, gy + 2.0, rz, 3.4, 4.0, 1.2, st(C.stone2, KIND.STONE, { aoLow: 0.5 }))
    GB.box(rx, gy + 2.2, rz + 0.62, 2.2, 2.8, 0.1, runeG)
    pois.push({ type: 'rune-spot', x: rx, y: gy, z: rz + 2 })
    pois.push({ type: 'rune-spot', x: gx - 24, y: gy, z: gz - 30 })
    GB.box(gx - 24, gy + 2.0, gz - 30, 3.2, 4.0, 1.2, st(C.stone2, KIND.STONE, { aoLow: 0.5 }))
    GB.box(gx - 24, gy + 2.2, gz - 30 + 0.62, 2.0, 2.6, 0.1, runeG)
  }
  const Gl = LANDMARKS.glasir
  {
    const rr = 63
    const seg = 96
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2
      const am = (a0 + a1) / 2
      const mx = Gl.x + Math.cos(am) * rr, mz = Gl.z + Math.sin(am) * rr
      if (Math.hypot(mx - gx, mz - gz) < 24) continue
      const gh = groundHeight(mx, mz)
      if (!isFinite(gh)) continue
      GB.boxYaw(mx, gh + 0.35, mz, 2.6, 1.3, (2 * Math.PI * rr) / seg + 0.15, -am, st(i % 7 === 0 ? '#d4c4a2' : C.stone2, KIND.STONE, { aoLow: 0.5, jitter: 0.06 }))
    }
  }
  console.info('[valgrind] tris', GB.triangleCount)
  ctx.addBuilder(GB, { chunk: 260 })
}

// ---------------------------------------------------------------------------------------------
// The hart Eikthyrnir (verdigris bronze with gold antlers). Local +z = forward.
// ---------------------------------------------------------------------------------------------
export function hart(B, x, y, z, yaw, s) {
  const bronze = st('#6d9a84', KIND.GOLD, { jitter: 0.04 })
  const pale = st('#9bbfa8', KIND.GOLD, { jitter: 0.03, collide: false })
  const dark = st('#4c7562', KIND.GOLD, { collide: false })
  const gold = st(C.gold, KIND.GOLD, { collide: false })
  B.push(x, y, z, yaw, 0, 0, s, s, s)
  // deep chest and round haunch joined by an oval barrel that tucks up at the waist, with shoulder
  // and thigh muscles breaking the outline (three bare ellipsoids read as balloons)
  B.sphere(0, 9.9, 2.6, 2.1, 3.3, 3.5, 10, 8, bronze)
  B.sphere(0, 9.7, -4.4, 2.3, 3.1, 3.2, 10, 8, bronze)
  B.push(0, 0, 0, 0, 0, 0, 0.65, 1, 1)
  B.tube([[0, 9.7, -4.4], [0, 9.9, -2.6], [0, 10.2, -0.6], [0, 10.0, 1.0], [0, 9.9, 2.6]], [3.0, 2.7, 2.4, 2.85, 3.25], 12, bronze)
  B.pop()
  for (const sx of [-1, 1]) {
    B.push(sx * 1.5, 10.3, 2.5, 0, -0.35, 0); B.sphere(0, 0, 0, 0.85, 2.7, 1.6, 8, 6, bronze); B.pop() // shoulder
    B.push(sx * 1.65, 9.7, -5.0, 0, 0.25, 0); B.sphere(0, 0, 0, 0.95, 2.8, 2.0, 8, 6, bronze); B.pop() // thigh
  }
  B.sphere(0, 7.5, 0.4, 1.3, 1.0, 4.4, 8, 6, pale) // pale belly
  B.push(0, 9.7, 1.2, 0, Math.PI / 2, 0, 2.15, 1, 3.0); B.cylinder(0, -0.4, 0, 1, 1, 0.8, 14, gold, { capTop: false }); B.pop() // gilt harness band
  // arched neck with a shaggy ruff, wedge head, muzzle, leaf ears
  B.tube([[0, 11.4, 3.6], [0, 14.2, 5.6], [0, 17.0, 7.0]], [2.1, 1.6, 1.15], 8, bronze)
  B.sphere(0, 13.4, 4.6, 1.5, 2.2, 1.9, 8, 6, pale)
  B.sphere(0, 17.6, 8.0, 1.05, 1.05, 1.3, 8, 6, bronze)
  B.rod([0, 17.3, 8.8], [0, 16.4, 11.2], 0.95, 0.55, 8, bronze)
  B.sphere(0, 16.3, 11.3, 0.6, 0.5, 0.6, 6, 4, st(C.iron, KIND.IRON, NO))
  B.rod([0, 13.0, 3.4], [0, 11.2, 5.4], 1.1, 0.7, 6, gold) // gilt collar
  for (const sx of [-1, 1]) {
    B.sphere(sx * 0.95, 17.9, 8.6, 0.22, 0.22, 0.22, 5, 4, st('#ffb347', KIND.PLAIN, { glow: 2, collide: false }))
    B.rod([sx * 0.8, 18.2, 7.2], [sx * 2.9, 19.6, 6.4], 0.7, 0.08, 5, dark)
    // forelegs: shoulder, knee, slender cannon, gilt hoof
    B.rod([sx * 1.4, 9.2, 2.8], [sx * 1.6, 4.8, 3.2], 1.2, 0.6, 6, bronze)
    B.rod([sx * 1.6, 4.8, 3.2], [sx * 1.5, 0.7, 3.0], 0.55, 0.38, 6, bronze)
    B.cylinder(sx * 1.5, 0, 3.0, 0.45, 0.62, 0.8, 6, gold)
    // hind legs: thigh swept back to the hock, cannon forward to the hoof
    B.rod([sx * 1.7, 9.2, -4.6], [sx * 1.8, 5.0, -6.6], 1.3, 0.6, 6, bronze)
    B.rod([sx * 1.8, 5.0, -6.6], [sx * 1.6, 0.7, -5.4], 0.6, 0.38, 6, bronze)
    B.cylinder(sx * 1.6, 0, -5.4, 0.45, 0.62, 0.8, 6, gold)
    // the rack: a long beam sweeping back, brow, bez and trez tines, a crown of points
    const main = [[0.7, 18.6, 7.2], [1.8, 21.4, 6.2], [3.0, 24.6, 4.6], [4.4, 27.8, 2.6], [5.8, 30.8, 0.4], [7.0, 33.4, -2.0]]
    const R = [0.55, 0.5, 0.46, 0.42, 0.38, 0.32]
    for (let k = 0; k < main.length - 1; k++) {
      const a = main[k], b = main[k + 1]
      B.rod([sx * a[0], a[1], a[2]], [sx * b[0], b[1], b[2]], R[k], R[k + 1], 5, gold)
    }
    const tine = (from, dx, dy, dz, r) => B.rod([sx * from[0], from[1], from[2]], [sx * (from[0] + dx), from[1] + dy, from[2] + dz], r, 0.04, 4, gold, { capTop: false })
    tine(main[1], 0.4, 2.2, 3.4, 0.4) // brow tine, forward over the face
    tine(main[1], 1.6, 3.6, 2.4, 0.28)
    tine(main[2], 1.0, 3.8, 3.8, 0.4) // bez
    tine(main[2], 2.6, 2.4, 0.6, 0.26)
    tine(main[3], 1.2, 4.2, 3.0, 0.38) // trez
    tine(main[3], 2.8, 2.8, -0.8, 0.26)
    tine(main[4], 0.6, 4.0, 3.2, 0.34)
    tine(main[4], 2.4, 3.4, -1.4, 0.3)
    for (const [dx, dy, dz] of [[1.2, 3.6, 2.2], [2.4, 3.2, -0.2], [1.8, 3.0, -2.6], [0.2, 3.8, -1.2]]) tine(main[5], dx, dy, dz, 0.28) // crown
  }
  B.rod([0, 11.4, -7.2], [0, 13.0, -9.0], 1.0, 0.1, 5, pale, { capTop: false }) // short white tail
  B.pop()
}

// ---------------------------------------------------------------------------------------------
// The goat Heidrun (pale cream bronze, gold horns, udder of mead). Local +z = forward.
// ---------------------------------------------------------------------------------------------
export function goat(B, x, y, z, yaw, s) {
  const cream = st('#e0d3b2', KIND.GOLD, { jitter: 0.03 })
  const gold = st(C.gold, KIND.GOLD, { collide: false })
  B.push(x, y, z, yaw, 0, 0, s, s, s)
  // one stocky barrel (chest to rump, oval in section) with shoulder and haunch masses, not three balloons
  B.sphere(0, 8.2, 3.2, 2.3, 3.0, 3.0, 8, 6, cream)
  B.sphere(0, 7.9, -4.4, 2.4, 2.7, 2.8, 8, 6, cream)
  B.push(0, 0, 0, 0, 0, 0, 0.85, 1, 1)
  B.tube([[0, 7.9, -4.4], [0, 7.6, -2.2], [0, 7.5, 0.4], [0, 7.9, 2.0], [0, 8.2, 3.2]], [2.65, 2.75, 2.75, 2.85, 2.95], 12, cream)
  B.pop()
  for (const sx of [-1, 1]) {
    B.push(sx * 1.6, 8.4, 3.0, 0, -0.3, 0); B.sphere(0, 0, 0, 0.9, 2.3, 1.5, 8, 6, cream); B.pop() // shoulder
    B.push(sx * 1.7, 7.9, -4.8, 0, 0.25, 0); B.sphere(0, 0, 0, 0.95, 2.4, 1.8, 8, 6, cream); B.pop() // haunch
  }
  B.rod([0, 9, 4.0], [0, 12.6, 6.8], 1.8, 1.1, 8, cream)
  B.rod([0, 12.7, 6.6], [0, 11.6, 9.4], 1.15, 0.6, 8, cream)
  B.rod([0, 11.6, 9.0], [0, 8.8, 9.1], 0.35, 0.05, 5, cream, { capTop: false }) // beard
  B.sphere(0, 6.0, -1.2, 1.2, 1.1, 1.6, 6, 4, st('#f0e0c0', KIND.PAINT, NO))
  for (const sx of [-1, 1]) {
    B.sphere(sx * 0.8, 12.9, 7.5, 0.2, 0.2, 0.2, 5, 4, st('#ffb347', KIND.PLAIN, { glow: 2, collide: false }))
    B.rod([sx * 1.0, 13.4, 6.1], [sx * 2.8, 14.2, 5.3], 0.5, 0.1, 5, cream)
    const horn = [[0.6, 13.7, 6.2], [1.1, 16.0, 5.0], [1.6, 17.9, 2.8], [2.2, 18.8, 0.3], [2.9, 18.6, -1.7]]
    for (let k = 0; k < horn.length - 1; k++) {
      const a = horn[k], b = horn[k + 1]
      B.rod([sx * a[0], a[1], a[2]], [sx * b[0], b[1], b[2]], 0.5 - k * 0.09, 0.45 - k * 0.09, 6, gold)
    }
    for (const [lz, kz] of [[3.4, 4.0], [-4.6, -5.6]]) {
      B.rod([sx * 1.3, 6.8, lz], [sx * 1.4, 3.6, kz], 0.9, 0.5, 6, cream)
      B.rod([sx * 1.4, 3.6, kz], [sx * 1.3, 0.5, kz + (lz > 0 ? -0.3 : 0.6)], 0.45, 0.34, 6, cream)
      B.cylinder(sx * 1.3, 0, kz + (lz > 0 ? -0.3 : 0.6), 0.45, 0.55, 0.7, 6, gold)
    }
  }
  B.rod([0, 9.2, -6.5], [0, 11.6, -7.6], 0.6, 0.1, 5, cream, { capTop: false })
  B.pop()
}
