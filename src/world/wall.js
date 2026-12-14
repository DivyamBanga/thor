// The great rim wall of Asgard: crenellated wall walk, buttresses, towers every ~115 m, four grand
// gates, the water gate where the river leaves the island, and the giant mason's unfinished section.
import { KIND } from '../render/materials.js'
import { WALL, LANDMARKS, RIVER, islandRadius, wallPoint, groundHeight } from './layout.js'
import { COL, pushAll, popAll, dragonHead, crossedGable, finial, banner, radialQuad, bellRoof, curvedRoof, winGlow } from './city.js'

const K = KIND
const PI = Math.PI
const SHIELDS = ['#8e3b24', '#c9a14a', '#2d4a6b', '#d8c9a4', '#3e5b3a', '#7a1f1a']
const WALLC = '#b9a07c', PLINTH = '#8f7b5f', FLAG = '#a89d88'
const gold = { kind: K.GOLD, color: COL.gold }
const wood = (c = COL.timberD) => ({ kind: K.WOOD, color: c, jitter: 0.08 })
const lumber = { kind: K.WOOD, color: '#8a6a46', jitter: 0.12 } // fresh scaffolding timber

export async function build(ctx) {
  const rng = ctx.rng('wall')
  const B = ctx.builder('wall'), F = ctx.builder('wall-fx', { collide: false }), KB = ctx.builder('wall-cloth', { collide: false })
  const g = { B, F, K: KB }
  const { anchors, pois } = ctx
  const NS = 720
  const thOf = (i) => -PI + (i * 2 * PI) / NS
  const idxOf = (t) => { let u = (t + PI) / (2 * PI); u -= Math.floor(u); return u * NS }

  // ---- samples along the wall centre line ----
  const X = new Float32Array(NS + 1), Z = new Float32Array(NS + 1), OX = new Float32Array(NS + 1), OZ = new Float32Array(NS + 1)
  const TX = new Float32Array(NS + 1), TZ = new Float32Array(NS + 1), GM = new Float32Array(NS + 1), GX = new Float32Array(NS + 1), GN = new Float32Array(NS + 1)
  for (let i = 0; i <= NS; i++) {
    const [x, z] = wallPoint(thOf(i))
    X[i] = x; Z[i] = z
  }
  for (let i = 0; i <= NS; i++) {
    const a = Math.max(0, i - 1), b = Math.min(NS, i + 1)
    let tx = X[b] - X[a], tz = Z[b] - Z[a]
    if (i === 0 || i === NS) { tx = X[1] - X[NS - 1]; tz = Z[1] - Z[NS - 1] }
    const l = Math.hypot(tx, tz); tx /= l; tz /= l
    TX[i] = tx; TZ[i] = tz; OX[i] = tz; OZ[i] = -tx
    let mn = 1e9, mx = -1e9, sum = 0
    for (const o of [-9, -4, 0, 4, 9]) {
      const h = groundHeight(X[i] + OX[i] * o, Z[i] + OZ[i] * o)
      mn = Math.min(mn, h); mx = Math.max(mx, h); sum += h
    }
    GM[i] = sum / 5; GX[i] = mx; GN[i] = mn
  }
  const T = new Float32Array(NS + 1), BT = new Float32Array(NS + 1), PL = new Float32Array(NS + 1)
  for (let i = 0; i <= NS; i++) {
    let s = 0, n = 0
    for (let k = -6; k <= 6; k++) { s += GM[(i + k + NS) % NS]; n++ }
    T[i] = Math.max(s / n + WALL.height, GX[i] + WALL.height - 6)
    BT[i] = GN[i] - 7
    PL[i] = GM[i] + 6
  }
  T[NS] = T[0]

  // ---- plan: gates, water gate, gap ----
  const gates = [
    { id: 'south', lm: LANDMARKS.southGate, grand: true },
    { id: 'west', lm: LANDMARKS.westGate },
    { id: 'east', lm: LANDMARKS.eastGate },
    { id: 'north', lm: LANDMARKS.northGate },
  ].map((gt) => {
    const theta = Math.atan2(gt.lm.z, gt.lm.x)
    const [x, z] = wallPoint(theta)
    let gy = 0, n = 0
    for (let k = -2; k <= 2; k++) { gy += groundHeight(x + Math.cos(theta) * k * 8, z + Math.sin(theta) * k * 8); n++ }
    return { ...gt, theta, x, z, gy: gy / n, yaw: PI / 2 - theta, skip: gt.grand ? 46 : 38 }
  })
  // where the river crosses the wall
  let wgT = RIVER.fallTheta, wgPos = wallPoint(wgT), wgDir = [-0.84, 0.54]
  {
    const P = RIVER.points
    outer: for (let i = P.length - 2; i >= 0; i--) {
      for (let k = 20; k >= 0; k--) {
        const t = k / 20, x = P[i][0] + (P[i + 1][0] - P[i][0]) * t, z = P[i][1] + (P[i + 1][1] - P[i][1]) * t
        const th = Math.atan2(z, x), [wx, wz] = wallPoint(th)
        if (Math.hypot(x, z) < Math.hypot(wx, wz)) {
          wgT = th; wgPos = [x, z]
          const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz)
          wgDir = [dx / l, dz / l]
          break outer
        }
      }
    }
  }
  const water = { theta: wgT, x: wgPos[0], z: wgPos[1], yaw: Math.atan2(wgDir[0], wgDir[1]), skip: 38 }
  let wgy = 0
  for (let k = -2; k <= 2; k++) wgy += groundHeight(water.x + wgDir[0] * k * 8, water.z + wgDir[1] * k * 8)
  water.gy = wgy / 5
  const gapC = LANDMARKS.wallGap.theta, gapH = LANDMARKS.wallGap.span / 2
  const gapLo = Math.floor(idxOf(gapC - gapH)), gapHi = Math.ceil(idxOf(gapC + gapH))
  const skipRanges = []
  for (const gt of gates) skipRanges.push([idxOf(gt.theta), gt.skip / (islandRadius(gt.theta) - WALL.inset) * NS / (2 * PI)])
  skipRanges.push([idxOf(water.theta), water.skip / (islandRadius(water.theta) - WALL.inset) * NS / (2 * PI)])
  const skipSeg = (i) => {
    const m = i + 0.5
    if (m > gapLo && m < gapHi) return true
    for (const [c, h] of skipRanges) { let d = Math.abs(m - c); d = Math.min(d, NS - d); if (d < h) return true }
    return false
  }

  // ---- wall strips ----
  const P = (k, o, y) => [X[k] + OX[k] * o, y, Z[k] + OZ[k] * o]
  const Q = (a, b, c, d, hx, hy, hz, st) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    if (nx * hx + ny * hy + nz * hz < 0) B.quad(a, d, c, b, st); else B.quad(a, b, c, d, st)
  }
  const stW = (c = WALLC) => ({ kind: K.STONE, color: c, jitter: 0.09 })
  let merlonAcc = 0
  const strip = (i) => {
    const j = i + 1, jj = j % NS
    const hx = (OX[i] + OX[jj]) / 2, hz = (OZ[i] + OZ[jj]) / 2
    const ti = T[i], tj = T[jj]
    const o = 7, op = 7.9, ow = 6.3
    // outer plinth
    Q(P(i, 8.4, BT[i]), P(jj, 8.4, BT[jj]), P(jj, o, PL[jj]), P(i, o, PL[i]), hx, 0.3, hz, { kind: K.STONE, color: PLINTH, jitter: 0.05, aoLow: 0.5 })
    // outer main face up to the corbel
    Q(P(i, o, PL[i]), P(jj, o, PL[jj]), P(jj, o, tj - 3.4), P(i, o, ti - 3.4), hx, 0, hz, { kind: K.STONE, color: WALLC, jitter: 0.05, aoLow: 0.35 })
    // corbel (stepped out under the parapet)
    Q(P(i, o, ti - 3.4), P(jj, o, tj - 3.4), P(jj, op, tj - 2.3), P(i, op, ti - 2.3), hx, -1, hz, stW('#a6906f'))
    Q(P(i, op, ti - 2.3), P(jj, op, tj - 2.3), P(jj, op, tj + 1.3), P(i, op, ti + 1.3), hx, 0, hz, stW('#c3ad8a'))
    Q(P(i, op, ti + 1.3), P(jj, op, tj + 1.3), P(jj, ow, tj + 1.3), P(i, ow, ti + 1.3), 0, 1, 0, stW('#c3ad8a'))
    Q(P(i, ow, ti), P(jj, ow, tj), P(jj, ow, tj + 1.3), P(i, ow, ti + 1.3), -hx, 0, -hz, stW(WALLC))
    // painted ochre frieze under the corbel
    {
      const a = P(i, 7.04, ti - 6.4), b = P(jj, 7.04, tj - 6.4), c = P(jj, 7.04, tj - 5.0), d = P(i, 7.04, ti - 5.0)
      const nx = hx, nz = hz
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
      const dot = (uy * vz - uz * vy) * nx + (ux * vy - uy * vx) * nz
      const st = { kind: K.PAINT, color: '#8e3b24', jitter: 0.05 }
      if (dot < 0) F.quad(a, d, c, b, st); else F.quad(a, b, c, d, st)
    }
    // wall walk
    Q(P(i, ow, ti), P(jj, ow, tj), P(jj, -6.2, tj), P(i, -6.2, ti), 0, 1, 0, { kind: K.STONE, color: FLAG, jitter: 0.04 })
    // inner low parapet and inner face
    Q(P(i, -6.2, ti), P(jj, -6.2, tj), P(jj, -6.2, tj + 0.9), P(i, -6.2, ti + 0.9), hx, 0, hz, stW(WALLC))
    Q(P(i, -6.2, ti + 0.9), P(jj, -6.2, tj + 0.9), P(jj, -7, tj + 0.9), P(i, -7, ti + 0.9), 0, 1, 0, stW('#c3ad8a'))
    Q(P(i, -7, BT[i]), P(jj, -7, BT[jj]), P(jj, -7, tj + 0.9), P(i, -7, ti + 0.9), -hx, 0, -hz, { kind: K.STONE, color: '#c0aa88', jitter: 0.05, aoLow: 0.4 })
  }
  const cap = (i, dir) => {
    // end face of a wall run, dir = +1 faces toward increasing index
    const tx = TX[i] * dir, tz = TZ[i] * dir
    Q(P(i, -7, BT[i]), P(i, 7, BT[i]), P(i, 7, T[i] + 1.3), P(i, -7, T[i] + 1.3), tx, 0, tz, { kind: K.STONE, color: '#9d8868', jitter: 0.1 })
  }
  for (let i = 0; i < NS; i++) {
    if (skipSeg(i)) continue
    strip(i)
    // merlons on the outer parapet
    const len = Math.hypot(X[i + 1] - X[i], Z[i + 1] - Z[i])
    merlonAcc += len
    if (merlonAcc >= 4.5) {
      merlonAcc = 0
      const yaw = Math.atan2(TX[i], TZ[i])
      B.push(X[i] + OX[i] * 7.1, T[i] + 1.3, Z[i] + OZ[i] * 7.1, yaw)
      B.box(0, 1.0, 0, 1.5, 2.0, 2.5, stW('#c3ad8a'), { bottom: false })
      B.pop()
    }
  }
  // end faces of the unfinished gap
  cap(gapHi, -1)
  cap(gapLo, 1)

  // buttresses, shields, slits, braziers, banners along the outer face
  let accM = 0, accA = 9.5, acc = 0, accS = 0, accB = 0, accBan = 0, nb = 0, nshield = 0
  for (let i = 0; i < NS; i++) {
    if (skipSeg(i)) continue
    const len = Math.hypot(X[i + 1] - X[i], Z[i + 1] - Z[i])
    acc += len; accS += len; accB += len; accBan += len
    const yawO = Math.atan2(OX[i], OZ[i])
    if (acc >= 19) {
      acc = 0; nb++
      const t0 = BT[i], th = T[i] - t0
      B.push(X[i] + OX[i] * 7, t0, Z[i] + OZ[i] * 7, yawO)
      B.box(0, th * 0.25, 2.2, 3.4, th * 0.5, 4.4, stW('#a6906f'))
      B.box(0, th * 0.5 + th * 0.12, 1.5, 3.0, th * 0.24, 3.0, stW('#b09a78'))
      B.box(0, th * 0.74 + th * 0.1, 0.9, 2.6, th * 0.2, 1.8, stW('#b9a07c'))
      B.pop()
    }
    accM += len
    if (accM >= 3.2) {
      accM = 0
      F.push(X[i] + OX[i] * 7.4, T[i] - 3.4, Z[i] + OZ[i] * 7.4, Math.atan2(TX[i], TZ[i]))
      F.box(0, 0, 0, 1.0, 1.4, 1.5, stW('#8f7a5c'))
      F.pop()
    }
    accA += len
    if (accA >= 19) {
      accA = 0
      const y0 = GM[i] + 8, y1 = T[i] - 11
      const wA = 6.5, st = { kind: K.STONE, color: '#85704f', jitter: 0.05, aoLow: 0.3 }
      F.push(X[i] + OX[i] * 7.04, 0, Z[i] + OZ[i] * 7.04, yawO)
      F.quad([-wA / 2, y0, 0], [wA / 2, y0, 0], [wA / 2, y1, 0], [-wA / 2, y1, 0], st)
      for (let k = 0; k < 6; k++) {
        const a0 = PI * k / 6, a1 = PI * (k + 1) / 6
        F.tri([Math.cos(a0) * wA / 2, y1 + Math.sin(a0) * wA / 2, 0], [Math.cos(a1) * wA / 2, y1 + Math.sin(a1) * wA / 2, 0], [0, y1, 0], st)
      }
      F.pop()
      F.push(X[i] - OX[i] * 7.04, 0, Z[i] - OZ[i] * 7.04, yawO + PI)
      F.quad([-wA / 2, y0, 0], [wA / 2, y0, 0], [wA / 2, y1, 0], [-wA / 2, y1, 0], st)
      for (let k = 0; k < 6; k++) {
        const a0 = PI * k / 6, a1 = PI * (k + 1) / 6
        F.tri([Math.cos(a0) * wA / 2, y1 + Math.sin(a0) * wA / 2, 0], [Math.cos(a1) * wA / 2, y1 + Math.sin(a1) * wA / 2, 0], [0, y1, 0], st)
      }
      F.pop()
    }
    if (accS >= 38) {
      accS = 0
      const yy = T[i] - 8.5
      for (const k of [-1, 1]) {
        const cx = X[i] + OX[i] * 7.05 + TX[i] * 4.8 * k, cz = Z[i] + OZ[i] * 7.05 + TZ[i] * 4.8 * k
        F.rod([cx, yy, cz], [cx + OX[i] * 0.45, yy, cz + OZ[i] * 0.45], 1.15, 1.15, 8, { kind: K.SHIELD, color: rng.pick(SHIELDS) }, { capTop: true })
        nshield++
      }
      // arrow slit with a dusk glow
      const sx = X[i] + OX[i] * 7.05, sz = Z[i] + OZ[i] * 7.05
      F.push(sx, 0, sz, yawO)
      const lit = rng.chance(0.5)
      F.quad([-0.45, T[i] - 22, 0.02], [0.45, T[i] - 22, 0.02], [0.45, T[i] - 18.5, 0.02], [-0.45, T[i] - 18.5, 0.02], { kind: K.PLAIN, color: '#15151c' })
      if (lit) F.quad([-0.3, T[i] - 21.6, 0.06], [0.3, T[i] - 21.6, 0.06], [0.3, T[i] - 18.9, 0.06], [-0.3, T[i] - 18.9, 0.06], { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 })
      F.pop()
    }
    if (accB >= 58) {
      accB = 0
      // wall-walk brazier
      const bx = X[i] - OX[i] * 4.5, bz = Z[i] - OZ[i] * 4.5, by = T[i]
      F.cylinder(bx, by, bz, 0.5, 0.35, 2.4, 6, { kind: K.IRON, color: '#2a2a2e' })
      F.cylinder(bx, by + 2.3, bz, 1.1, 0.6, 0.8, 8, { kind: K.IRON, color: '#2a2a2e' }, { capTop: true })
      F.sphere(bx, by + 3.05, bz, 0.8, 0.35, 0.8, 6, 4, { kind: K.PLAIN, color: '#ff9a40', glow: 2.4 })
      F.flame(bx, by + 3.1, bz, 0.55)
    }
    if (accBan >= 76) {
      accBan = 0
      pushAll(g, X[i] + OX[i] * 7.5, T[i] - 6, Z[i] + OZ[i] * 7.5, Math.atan2(OX[i], OZ[i]))
      banner(g, 0, -12, 0.3, 3.4, 14, rng.pick(['#8e3b24', '#2d4a6b', '#7a1f1a', '#d8c9a4']), true)
      popAll(g)
    }
  }
  await ctx.yield()

  // wall box anchors every ~25 m
  for (let i = 0; i < NS; i += 4) {
    let ok = true
    for (let k = 0; k < 4; k++) if (skipSeg((i + k) % NS)) ok = false
    if (!ok) continue
    const j = Math.min(NS, i + 4)
    const cx = (X[i] + X[j]) / 2, cz = (Z[i] + Z[j]) / 2
    const len = Math.hypot(X[j] - X[i], Z[j] - Z[i])
    const tx = (X[j] - X[i]) / len, tz = (Z[j] - Z[i]) / len
    const top = (T[i] + T[j]) / 2 + 1.3, bot = Math.min(BT[i], BT[j])
    anchors.box(cx, (top + bot) / 2, cz, len, top - bot, 14, Math.atan2(-tz, tx))
  }

  // ---- towers ----
  // cumulative arc length
  const cum = [0]
  for (let i = 1; i <= NS; i++) cum.push(cum[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]))
  const Ltot = cum[NS]
  const nT = Math.round(Ltot / WALL.towerEvery)
  const towerAt = (s) => { let i = 0; while (i < NS && cum[i + 1] < s) i++; return i }
  const awayFromSpecial = (i) => {
    for (const [c, h] of skipRanges) { let d = Math.abs(i - c); d = Math.min(d, NS - d); if (d < h + 9) return false }
    if (i > gapLo - 9 && i < gapHi + 9) return false
    return true
  }
  const towers = []
  for (let k = 0; k < nT; k++) {
    const i = towerAt((k + 0.5) * Ltot / nT)
    if (!awayFromSpecial(i)) continue
    towers.push({ i, k })
  }
  // choose 9 well-spread beacon towers
  const beaconIdx = new Set()
  {
    const want = 9
    for (let b = 0; b < want; b++) {
      const target = (b + 0.5) * NS / want
      let best = -1, bd = 1e9
      towers.forEach((t, n) => { let d = Math.abs(t.i - target); d = Math.min(d, NS - d); if (d < bd && !beaconIdx.has(n)) { bd = d; best = n } })
      if (best >= 0) beaconIdx.add(best)
    }
  }
  const roofCols = ['#4d5a6e', '#3a3f4c', '#5f8f7a', '#5a4632']
  const brazier = (x, y, z, s = 1) => {
    F.cylinder(x, y, z, 0.7 * s, 0.5 * s, 2.0 * s, 8, { kind: K.IRON, color: '#2a2a2e' })
    F.lathe(x, z, [[0.5 * s, y + 2 * s], [1.9 * s, y + 3.4 * s], [2.2 * s, y + 4.1 * s], [1.6 * s, y + 3.9 * s], [0, y + 3.2 * s]], 10, { kind: K.IRON, color: '#2a2a2e' })
    F.sphere(x, y + 3.75 * s, z, 1.6 * s, 0.5 * s, 1.6 * s, 8, 4, { kind: K.PLAIN, color: '#ff8d36', glow: 2.6 })
    F.flame(x, y + 3.85 * s, z, 1.05 * s)
  }
  const tierRoof = (x, y0, z, rr, st, hmul = 1) => {
    const h1 = rr * 0.45 * hmul + 2.5, rTop = rr * 0.42
    B.lathe(x, z, [[rr * 1.24, y0 + 0.9], [rr * 1.13, y0], [rr * 0.95, y0 + h1 * 0.12], [rr * 0.75, y0 + h1 * 0.45], [rTop * 1.15, y0 + h1 * 0.9], [rTop, y0 + h1]], 16, st, { capTop: true })
    // gold eave band and ribs to match the bell roof above: bare, the flared cone read as a flat dark cone
    const gt = { kind: K.GOLD, color: COL.gold }, o = 0.12 + rr * 0.01
    const R = [[rr * 1.13, y0], [rr * 0.95, y0 + h1 * 0.12], [rr * 0.75, y0 + h1 * 0.45], [rTop * 1.15, y0 + h1 * 0.9]]
    F.lathe(x, z, [[rr * 1.12 + o, y0 + h1 * 0.015], [rr * 1.0 + o, y0 + h1 * 0.08]], 16, gt)
    for (let k = 0; k < 8; k++) {
      const an = (k + 0.5) / 8 * PI * 2, ca = Math.cos(an), sa = Math.sin(an)
      F.tube(R.map(([r, y]) => [x + ca * (r + o), y + 0.05, z + sa * (r + o)]), 0.12 + rr * 0.02, 3, gt)
    }
    F.cylinder(x, y0 - 0.1, z, rr * 1.2, rr * 1.2, 0.1, 16, wood(), { capBottom: true, capTop: false })
    for (let a = 0; a < 4; a++) {
      const ang = a * PI / 2 + 0.7
      F.push(x + Math.cos(ang) * rr * 0.98, y0 + 0.2, z + Math.sin(ang) * rr * 0.98, PI / 2 - ang)
      dragonHead(F, 0.8 + rr * 0.03, wood('#5a3e2a'))
      F.pop()
    }
    const hd = 3.5 + rr * 0.12
    B.cylinder(x, y0 + h1, z, rTop, rTop, hd, 10, { kind: K.WOOD, color: COL.timber, jitter: 0.1 }, { capTop: true })
    F.cylinder(x, y0 + h1 + 0.8, z, rTop + 0.15, rTop + 0.15, hd - 1.8, 10, { kind: K.RUNE, color: '#9a7a3c', glow: 0.9 })
    const y2 = y0 + h1 + hd, h2 = rr * 0.8 + 3, rr2 = rTop * 1.7
    bellRoof(B, x, y2, z, rr2, h2, st, 12)
    for (let a = 0; a < 4; a++) {
      const ang = a * PI / 2 + 1.3
      F.push(x + Math.cos(ang) * rr2 * 0.85, y2 + 0.2, z + Math.sin(ang) * rr2 * 0.85, PI / 2 - ang)
      dragonHead(F, 0.55 + rr * 0.02, wood('#5a3e2a'))
      F.pop()
    }
    finial(F, x, y2 + h2 - 0.3, z, 6, gold)
    return y2 + h2 + 6
  }
  const wallTower = (t, n) => {
    const i = t.i, x = X[i], z = Z[i], round = t.k % 2 === 0
    const gy = GM[i], base = GN[i] - 9
    const H = WALL.towerHeight, Ht = gy + H
    const beacon = beaconIdx.has(n)
    const rcol = roofCols[(t.k >> 1) % roofCols.length]
    const roofSt = { kind: K.SHINGLE, color: rcol, jitter: 0.06 }
    const stone = { kind: K.STONE, color: '#b09a78', jitter: 0.06, aoLow: 0.4 }
    const R = 12.5
    if (round) {
      const prof = [[R * 1.4, base], [R * 1.4, gy + 2], [R * 1.22, gy + 5], [R * 1.06, gy + 14], [R, gy + 45], [R * 0.97, Ht - 5]]
      B.lathe(x, z, prof, 20, stone)
      for (let k = 1; k <= 3; k++) { const y = gy + 14 + k * 15; F.cylinder(x, y, z, R * 1.03, R * 1.03, 1.0, 20, { kind: K.STONE, color: COL.limeL }) }
      for (let k = 0; k < 3; k++) {
        const a = Math.atan2(OZ[i], OX[i]) + (k - 1) * 0.75
        for (const y of [Ht - 22, Ht - 36]) {
          F.push(x, 0, z, 0)
          radialQuad(F, R * 1.0 + 0.1, a, y, 0.9, 2.8, { kind: K.PLAIN, color: '#15151c' })
          if (rng.chance(0.45)) radialQuad(F, R * 1.0 + 0.16, a, y + 0.2, 0.6, 2.4, { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 })
          F.pop()
        }
      }
      const gr = R * 1.5
      B.lathe(x, z, [[R * 0.97, Ht - 5], [gr * 0.9, Ht - 3.4], [gr, Ht - 2.6], [gr, Ht - 0.3], [gr + 0.3, Ht]], 20, stone, { capTop: true })
      B.cylinder(x, Ht, z, gr, gr, 1.3, 20, stone, { capTop: false })
      for (let m = 0; m < 12; m++) {
        const a = m / 12 * PI * 2
        B.push(x + Math.cos(a) * gr, Ht + 1.3, z + Math.sin(a) * gr, -a)
        B.box(0, 0.9, 0, 1.4, 1.8, 2.2, stone)
        B.pop()
      }
      if (beacon) {
        for (let m = 0; m < 8; m++) {
          const a = m / 8 * PI * 2 + 0.2
          const px = x + Math.cos(a) * R * 1.15, pz = z + Math.sin(a) * R * 1.15
          B.cylinder(px, Ht + 1.3, pz, 0.6, 0.55, 10, 7, wood(COL.timber))
          F.box(px, Ht + 11.5, pz, 1.4, 0.5, 1.4, gold)
        }
        B.cylinder(x, Ht + 11.2, z, R * 1.28, R * 1.28, 0.8, 16, wood())
        const topY = tierRoof(x, Ht + 11.9, z, R * 1.2, roofSt, 0.8)
        brazier(x, Ht + 1.3, z, 1.2)
        pois.push({ type: 'beacon-spot', x, y: Ht + 1.4, z, tower: n })
        anchors.point(x, topY, z, 2)
      } else {
        const hb = 8, rb = R * 0.82
        B.cylinder(x, Ht, z, rb, rb, hb, 16, { kind: K.WOOD, color: COL.timber, jitter: 0.1 }, { capTop: true })
        for (let m = 0; m < 8; m++) { const a = m / 8 * PI * 2 + 0.2; F.push(x, 0, z, 0); radialQuad(F, rb + 0.1, a, Ht + 2, 1.1, 3.8, { kind: K.PLAIN, color: '#ffb35c', glow: 1.2 }); F.pop() }
        F.cylinder(x, Ht + hb - 1.2, z, rb + 0.3, rb + 0.3, 0.9, 16, gold)
        const topY = tierRoof(x, Ht + hb + 0.4, z, gr * 0.98, roofSt, 1.2)
        anchors.point(x, topY, z, 2)
      }
      anchors.cylinder(x, gy - 4, z, R, H + 4)
      anchors.cylinder(x, Ht - 2.6, z, R * 1.5, 2.6)
    } else {
      // square tower with a batter and a timber hoarding
      const S = 25
      B.push(x, 0, z, Math.atan2(OX[i], OZ[i]))
      F.push(x, 0, z, Math.atan2(OX[i], OZ[i]))
      B.box(0, (base + gy + 3) / 2, 0, S + 5, gy + 3 - base, S + 5, stone)
      B.box(0, (gy + 3 + gy + 12) / 2, 0, S + 2.6, 9, S + 2.6, stone, { bottom: false })
      B.box(0, (gy + 12 + Ht - 3) / 2, 0, S, Ht - 3 - gy - 12, S, { kind: K.STONE, color: '#b09a78', jitter: 0.06 }, { bottom: false })
      B.box(0, Ht - 1.5, 0, S + 3.6, 3, S + 3.6, stW('#a6906f'))
      for (let f = 0; f < 4; f++) {
        B.push(0, 0, 0, f * PI / 2)
        for (let m = 0; m < 6; m++) B.box(-S / 2 - 1.8 + 0.9 + m * (S + 3.6 - 1.8) / 5, Ht + 1.0, S / 2 + 1.8 - 0.8, 1.8, 2.0, 1.6, stW('#c3ad8a'), { bottom: false })
        for (const y of [Ht - 20, Ht - 34]) {
          for (const sx of [-5, 0, 5]) {
            F.quad([sx - 0.5, y, S / 2 + 0.05], [sx + 0.5, y, S / 2 + 0.05], [sx + 0.5, y + 3, S / 2 + 0.05], [sx - 0.5, y + 3, S / 2 + 0.05], { kind: K.PLAIN, color: '#15151c' })
            if (rng.chance(0.4)) F.quad([sx - 0.3, y + 0.2, S / 2 + 0.1], [sx + 0.3, y + 0.2, S / 2 + 0.1], [sx + 0.3, y + 2.7, S / 2 + 0.1], [sx - 0.3, y + 2.7, S / 2 + 0.1], { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 })
          }
        }
        F.box(S / 2 + 0.1, (gy + 20 + Ht) / 2, S / 2 + 0.1, 1.4, Ht - gy - 20, 1.4, stW('#c3ad8a'))
        B.pop()
      }
      if (beacon) {
        for (const px of [-9, 0, 9]) for (const pz of [-9, 0, 9]) {
          if (px === 0 && pz === 0) continue
          B.cylinder(px, Ht + 1, pz, 0.6, 0.55, 10, 7, wood(COL.timber))
        }
        B.box(0, Ht + 11.2, 0, 26, 0.9, 26, wood())
        const rh = 18
        B.hipRoof(0, Ht + 11.7, 0, 25, 25, rh, roofSt, { overhang: 1.8, ridge: 0 })
        finial(F, 0, Ht + 11.7 + rh - 0.5, 0, 6, gold)
        for (let a = 0; a < 4; a++) { F.push(0, Ht + 11.2, 0, a * PI / 2 + PI / 4); F.push(0, 0, 19.5, 0); dragonHead(F, 1.3, wood()); F.pop(); F.pop() }
        brazier(0, Ht + 1, 0, 1.2)
        anchors.point(x, Ht + 11.7 + rh + 5, z, 2)
      } else {
        B.box(0, Ht + 4, 0, S - 2, 8, S - 2, { kind: K.WOOD, color: COL.timber, jitter: 0.1 })
        F.box(0, Ht + 0.3, 0, S + 0.4, 0.8, S + 0.4, wood())
        for (let f = 0; f < 4; f++) { F.push(0, 0, 0, f * PI / 2); for (const sx of [-5, 5]) winGlow(F, sx, Ht + 2.5, 1.6, 3, S / 2 - 1 + 0.02, true, 1.2); F.pop() }
        const rh = 20
        B.hipRoof(0, Ht + 8, 0, S - 2, S - 2, rh, roofSt, { overhang: 2.2 })
        finial(F, 0, Ht + 8 + rh - 0.5, 0, 6, gold)
        for (let a = 0; a < 4; a++) { F.push(0, Ht + 8, 0, a * PI / 2 + PI / 4); F.push(0, 0, 17.5, 0); dragonHead(F, 1.2, wood()); F.pop(); F.pop() }
        anchors.point(x, Ht + 8 + rh + 5, z, 2)
      }
      B.pop(); F.pop()
      anchors.box(x, (base + Ht) / 2, z, S, Ht - base, S, Math.atan2(OX[i], OZ[i]))
      anchors.box(x, Ht - 1.5, z, S + 3.6, 3, S + 3.6, Math.atan2(OX[i], OZ[i]))
      if (beacon) pois.push({ type: 'beacon-spot', x, y: Ht + 1.4, z, tower: n })
    }
  }
  towers.forEach((t, n) => wallTower(t, n))
  await ctx.yield()

  // ---- gatehouses ----
  const blockDecor = (Wb, Hb, Dg, Wp) => {
    for (const sz of [-1, 1]) {
      F.box(0, Hb - 5.2, sz * (Dg / 2 + 0.12), Wb - 1.5, 1.7, 0.3, { kind: K.PAINT, color: '#8e3b24', jitter: 0.04 })
      F.box(0, Hb - 8.2, sz * (Dg / 2 + 0.2), Wb, 0.7, 0.5, stW('#c3ad8a'))
      for (let m = 0; m < 22; m++) {
        const x = -Wb / 2 + 1.4 + m * (Wb - 2.8) / 21
        F.box(x, Hb - 2.2, sz * (Dg / 2 + 0.5), 1.0, 1.5, 1.1, stW('#8f7a5c'))
      }
      for (const sx of [-1, 1]) {
        F.box(sx * (Wb / 2 + 0.3), Hb / 2, sz * (Dg / 2 - 1.5), 1.6, Hb, 3.2, stW('#a6906f'))
        for (const k of [1, 2]) {
          const px = sx * (Wp / 2 + (Wb / 2 - Wp / 2) * k / 3)
          F.rod([px, Hb - 14, sz * (Dg / 2 + 0.1)], [px, Hb - 14, sz * (Dg / 2 + 0.5)], 1.7, 1.7, 10, { kind: K.SHIELD, color: SHIELDS[(k + (sx > 0 ? 2 : 0)) % SHIELDS.length] }, { capTop: true })
        }
      }
    }
  }
  const archBeams = (cx, ys, R, z, depthTh, st, segs = 14) => {
    for (let k = 0; k < segs; k++) {
      const a0 = PI * k / segs, a1 = PI * (k + 1) / segs, rr = R + 0.9
      F.beam([cx + Math.cos(a0) * rr, ys + Math.sin(a0) * rr, z], [cx + Math.cos(a1) * rr, ys + Math.sin(a1) * rr, z], depthTh, 1.8, st)
    }
  }
  const W2 = (gt, x, y, z) => { const c = Math.cos(gt.yaw), s = Math.sin(gt.yaw); return [gt.x + x * c + z * s, gt.gy + y, gt.z - x * s + z * c] }
  const gatehouse = (gt) => {
    const grand = gt.grand
    const Wp = grand ? 30 : 24, Wb = grand ? 64 : 52, Hb = grand ? 60 : WALL.height + 3, Dg = grand ? 32 : 26
    const R = Wp / 2, ys = grand ? 27 : 15, fd = 12
    pushAll(g, gt.x, gt.gy, gt.z, gt.yaw)
    // front-face polygon with a semicircular arch cut-out, extruded along z
    const poly = [[-Wb / 2, fd], [-Wb / 2, -Hb], [Wb / 2, -Hb], [Wb / 2, fd], [Wp / 2, fd], [Wp / 2, -ys]]
    for (let k = 1; k < 16; k++) { const a = k / 16 * PI; poly.push([Math.cos(a) * R, -(ys + Math.sin(a) * R)]) }
    poly.push([-Wp / 2, -ys], [-Wp / 2, fd])
    B.push(0, 0, -Dg / 2, 0, PI / 2, 0)
    B.prism(poly, 0, Dg, { kind: K.STONE, color: '#b6a07e', jitter: 0.05, aoLow: 0.3 }, { capTop: true, capBottom: true })
    B.pop()
    blockDecor(Wb, Hb, Dg, Wp)
    // archivolt front and back
    for (const sz of [-1, 1]) archBeams(0, ys, R, sz * (Dg / 2 + 0.3), 1.0, gold)
    // pilaster strips with rune glow beside the arch
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      F.box(sx * (Wp / 2 + 2.2), Hb / 2, sz * (Dg / 2 + 0.2), 1.6, Hb - 4, 0.5, { kind: K.RUNE, color: '#9a7a3c', glow: 0.8 })
    }
    if (grand) {
      for (const sz of [-1, 1]) {
        F.box(0, ys + R + 4.2, sz * (Dg / 2 + 0.25), Wp + 9, 2.6, 0.5, { kind: K.RUNE, color: '#9a7a3c', glow: 0.9 })
        F.push(0, ys + R + 12, sz * (Dg / 2 + 0.3), sz > 0 ? 0 : PI)
        F.rod([0, 0, 0], [0, 0, 0.6], 5.2, 5.2, 16, { kind: K.SHIELD, color: '#c9a14a' }, { capTop: true })
        F.rod([0, 0, 0.5], [0, 0, 0.9], 1.6, 1.4, 12, gold, { capTop: true })
        F.pop()
        for (const sx of [-1, 1]) F.box(sx * (Wp / 2 + 6.5), (ys + R + Hb) / 2 - 8, sz * (Dg / 2 + 0.25), 1.0, 14, 0.4, gold)
      }
    }
    // crenellated roof of the block
    for (const sz of [-1, 1]) for (let m = 0; m < 14; m++) {
      const x = -Wb / 2 + 2 + m * (Wb - 4) / 13
      if (Math.abs(x) < Wb / 2 - 15) continue
      B.box(x, Hb + 1.0, sz * (Dg / 2 - 0.8), 2.0, 2.0, 1.6, stW('#c3ad8a'), { bottom: false })
    }
    // gate hall above the passage
    const hw = Wb - 22, hh = grand ? 16 : 11, hd = Dg - 6
    B.box(0, Hb + hh / 2, 0, hw, hh, hd, { kind: K.WOOD, color: COL.timber, jitter: 0.1 }, { bottom: false })
    F.box(0, Hb + 0.4, 0, hw + 1.2, 0.8, hd + 1.2, wood())
    for (const sz of [-1, 1]) for (let m = 0; m < (grand ? 6 : 4); m++) {
      const x = -hw / 2 + (m + 0.5) * hw / (grand ? 6 : 4)
      F.push(0, 0, 0, sz > 0 ? 0 : PI)
      winGlow(F, sz > 0 ? x : -x, Hb + 3.5, 1.4, 2.6, hd / 2 + 0.02, true, 1.3)
      F.pop()
    }
    const roofSt = { kind: K.SHINGLE, color: grand ? '#5f8f7a' : '#3a3f4c', jitter: 0.05 }
    const info = curvedRoof(B, hw, hd, Hb + hh, hd * 0.55, hd * 0.12, roofSt, { ov: 2.2, ovE: 2.0, n: 8 })
    crossedGable(F, info.left[0], info.left[1] + 0.3, 0, 1.7, wood())
    crossedGable(F, info.right[0], info.right[1] + 0.3, 0, 1.7, wood(), PI)
    // shield row across the front of the hall
    for (const sz of [-1, 1]) for (let m = 0; m < (grand ? 9 : 7); m++) {
      const x = -hw / 2 + 2.2 + m * (hw - 4.4) / ((grand ? 9 : 7) - 1)
      F.rod([x, Hb + hh - 2.2, sz * (hd / 2 + 0.05)], [x, Hb + hh - 2.2, sz * (hd / 2 + 0.55)], 1.5, 1.5, 10, { kind: K.SHIELD, color: SHIELDS[m % SHIELDS.length] }, { capTop: true })
    }
    popAll(g)
    // flanking towers
    const tr = grand ? 17 : 13.5, th = grand ? 110 : 94, off = Wb / 2 + (grand ? 7 : 4)
    for (const sx of [-1, 1]) {
      const [wx, wy, wz] = W2(gt, sx * off, 0, 0)
      gateTower(gt, wx, wz, tr, th, sx)
    }
    // door and portcullis details
    pushAll(g, gt.x, gt.gy, gt.z, gt.yaw)
    if (grand) {
      // two golden leaves swung back against the passage walls
      for (const sx of [-1, 1]) {
        const hx = sx * (Wp / 2 - 0.4), hz = Dg / 2 - 1.2, L = 14, a = 13 * PI / 180
        const dx = -sx * Math.sin(a), dz = -Math.cos(a)
        const cx = hx + dx * L / 2, cz = hz + dz * L / 2
        B.push(cx, 0, cz, Math.atan2(dx, dz))
        B.box(0, 15, 0, 1.2, 30, L, { kind: K.GOLD, color: COL.gold, jitter: 0.04 })
        for (const y of [4, 12, 20, 27]) F.box(0, y, 0, 1.6, 0.9, L - 0.4, { kind: K.IRON, color: '#2a2a2e' })
        for (const s2 of [-1, 1]) F.box(s2 * 0.65, 15, 0, 0.12, 26, 0.9, { kind: K.RUNE, color: '#b08a3c', glow: 0.9 })
        for (let m = 0; m < 5; m++) F.sphere(0.7, 4 + m * 5.5, 0, 0.35, 0.35, 0.35, 5, 4, gold)
        B.pop()
      }
    } else {
      // raised iron portcullis
      for (let m = 0; m < 12; m++) {
        const x = -Wp / 2 + 1 + m * (Wp - 2) / 11
        const top = ys + Math.sqrt(Math.max(0, R * R - x * x)) - 0.2
        F.box(x, top - 3.2, 0, 0.35, 6.4, 0.35, { kind: K.IRON, color: '#2a2a2e' })
      }
      F.box(0, ys + 3, 0, Wp - 2, 0.5, 0.5, { kind: K.IRON, color: '#2a2a2e' })
    }
    // hanging lanterns in the passage
    for (const zz of [-Dg / 4, Dg / 4]) {
      F.rod([0, ys + R - 0.4, zz], [0, ys + R - 3, zz], 0.1, 0.1, 4, { kind: K.IRON, color: '#2a2a2e' })
      F.sphere(0, ys + R - 3.8, zz, 0.7, 0.9, 0.7, 6, 5, { kind: K.PLAIN, color: '#ffa84a', glow: 2.4 })
    }
    popAll(g)
    // anchors
    for (const sx of [-1, 1]) {
      const p = W2(gt, sx * (Wp / 2 + (Wb - Wp) / 4), Hb / 2, 0)
      anchors.box(p[0], p[1], p[2], (Wb - Wp) / 2, Hb, Dg, gt.yaw)
    }
    const lintel = W2(gt, 0, (ys + R + Hb) / 2, 0)
    anchors.box(lintel[0], lintel[1], lintel[2], Wp, Hb - ys - R, Dg, gt.yaw)
    const hall = W2(gt, 0, Hb + hh / 2, 0)
    anchors.box(hall[0], hall[1], hall[2], hw, hh, hd, gt.yaw)
    const arch = []
    for (let k = 0; k <= 8; k++) { const a = PI * k / 8; arch.push(W2(gt, Math.cos(a) * (R + 0.9), ys + Math.sin(a) * (R + 0.9), Dg / 2 + 0.4)) }
    anchors.path(arch, 1.2)
    ctx.info['gate_' + gt.id] = { x: gt.x, z: gt.z, y: gt.gy, yaw: gt.yaw, passage: Wp }
  }
  const gateTower = (gt, x, z, R, H, side) => {
    const gy = groundHeight(x, z), base = gy - 12, Ht = gt.gy + H
    const stone = { kind: K.STONE, color: '#b09a78', jitter: 0.06, aoLow: 0.4 }
    const prof = [[R * 1.4, base], [R * 1.4, gy + 2], [R * 1.22, gy + 6], [R * 1.07, gy + 20], [R, gy + 60], [R * 0.97, Ht - 5]]
    B.lathe(x, z, prof, 24, stone)
    for (let k = 1; k <= 5; k++) F.cylinder(x, gy + 10 + k * (H - 24) / 5, z, R * 1.05, R * 1.05, 1.2, 24, { kind: K.STONE, color: COL.limeL })
    for (let k = 0; k < 8; k++) {
      const a = Math.atan2(gt.z - z, gt.x - x) + 2.2 + k * 0.18 + side
      const y = gy + 14 + k * (H - 40) / 7
      F.push(x, 0, z, 0)
      radialQuad(F, R * 1.0 + 0.2, a, y, 1.0, 3.0, { kind: K.PLAIN, color: '#15151c' })
      if (k % 2 === 0) radialQuad(F, R * 1.0 + 0.26, a, y + 0.2, 0.7, 2.6, { kind: K.PLAIN, color: '#ffb35c', glow: 1.3 })
      F.pop()
    }
    // gold rune band
    F.cylinder(x, Ht - 22, z, R * 1.03, R * 1.03, 2.0, 24, { kind: K.RUNE, color: '#9a7a3c', glow: 1.1 })
    const gr = R * 1.5
    B.lathe(x, z, [[R * 0.97, Ht - 5], [gr * 0.9, Ht - 3.4], [gr, Ht - 2.6], [gr, Ht - 0.3], [gr + 0.3, Ht]], 24, stone, { capTop: true })
    B.cylinder(x, Ht, z, gr, gr, 1.3, 24, stone, { capTop: false })
    for (let m = 0; m < 14; m++) {
      const a = m / 14 * PI * 2
      B.push(x + Math.cos(a) * gr, Ht + 1.3, z + Math.sin(a) * gr, -a)
      B.box(0, 0.9, 0, 1.6, 1.8, 2.4, stone)
      B.pop()
    }
    const hb = 9, rb = R * 0.82
    B.cylinder(x, Ht, z, rb, rb, hb, 18, { kind: K.WOOD, color: COL.timber, jitter: 0.1 }, { capTop: true })
    for (let m = 0; m < 8; m++) { const a = m / 8 * PI * 2 + 0.2; F.push(x, 0, z, 0); radialQuad(F, rb + 0.1, a, Ht + 2, 1.3, 4.6, { kind: K.PLAIN, color: '#ffb35c', glow: 1.4 }); F.pop() }
    F.cylinder(x, Ht + hb - 1.2, z, rb + 0.3, rb + 0.3, 1.0, 18, gold)
    const roofSt = { kind: K.SHINGLE, color: gt.grand ? '#5f8f7a' : '#4d5a6e', jitter: 0.05 }
    const topY = tierRoof(x, Ht + hb + 0.4, z, gr * 0.98, roofSt, 1.5)
    // long banners down the tower
    for (let k = 0; k < 2; k++) {
      const a = Math.atan2(gt.z - z, gt.x - x) + (k ? 0.5 : -0.5) + (side > 0 ? 3.14 : 0)
      pushAll(g, x, 0, z, PI / 2 - a)
      banner(g, 0, Ht - 54, R * 1.0 + 1.0, 4.4, 20, gt.grand ? '#7a1f1a' : rng.pick(['#8e3b24', '#2d4a6b']), true)
      popAll(g)
    }
    anchors.cylinder(x, gy - 6, z, R, H + 6)
    anchors.cylinder(x, Ht - 2.6, z, gr, 2.6)
    anchors.point(x, topY, z, 2)
    if (gt.grand) {
      pois.push({ type: 'apple-spot', x, y: Ht + 1.4, z, gate: gt.id })
    }
  }
  for (const gt of gates) gatehouse(gt)
  await ctx.yield()

  // ---- water gate ----
  {
    const wg = { x: water.x, z: water.z, gy: water.gy, yaw: water.yaw }
    const Wp = 25, Wb = 60, Hb = WALL.height + 2, Dg = 26, R = Wp / 2, ys = 9, fd = 14
    pushAll(g, wg.x, wg.gy, wg.z, wg.yaw)
    const poly = [[-Wb / 2, fd], [-Wb / 2, -Hb], [Wb / 2, -Hb], [Wb / 2, fd], [Wp / 2, fd], [Wp / 2, -ys]]
    for (let k = 1; k < 16; k++) { const a = k / 16 * PI; poly.push([Math.cos(a) * R, -(ys + Math.sin(a) * R)]) }
    poly.push([-Wp / 2, -ys], [-Wp / 2, fd])
    B.push(0, 0, -Dg / 2, 0, PI / 2, 0)
    B.prism(poly, 0, Dg, { kind: K.STONE, color: '#a7916f', jitter: 0.05, aoLow: 0.3 }, { capTop: true, capBottom: true })
    B.pop()
    blockDecor(Wb, Hb, Dg, Wp)
    for (const sz of [-1, 1]) archBeams(0, ys, R, sz * (Dg / 2 + 0.3), 1.0, { kind: K.STONE, color: COL.limeL })
    for (const sz of [-1, 1]) {
      // keystone dragon heads
      F.push(0, ys + R + 1.5, sz * (Dg / 2 + 0.6), sz > 0 ? 0 : PI)
      dragonHead(F, 1.6, { kind: K.STONE, color: COL.limeL })
      F.pop()
    }
    for (let m = 0; m < 12; m++) {
      const x = -Wp / 2 + 1 + m * (Wp - 2) / 11
      const top = ys + Math.sqrt(Math.max(0, R * R - x * x)) - 0.2
      F.box(x, top - 3.8, 0, 0.35, 7.6, 0.35, { kind: K.IRON, color: '#2a2a2e' })
    }
    for (const sz of [-1, 1]) for (let m = 0; m < 12; m++) {
      const x = -Wb / 2 + 2 + m * (Wb - 4) / 11
      if (Math.abs(x) < Wp / 2 - 4) continue
      B.box(x, Hb + 1.0, sz * (Dg / 2 - 0.8), 2.0, 2.0, 1.6, stW('#c3ad8a'), { bottom: false })
    }
    // small gatehouse roof with dragon finials
    const hw = Wb - 26, hh = 9, hd = Dg - 8
    B.box(0, Hb + hh / 2, 0, hw, hh, hd, { kind: K.WOOD, color: COL.timber, jitter: 0.1 }, { bottom: false })
    const info = curvedRoof(B, hw, hd, Hb + hh, hd * 0.55, hd * 0.1, { kind: K.SHINGLE, color: '#4d5a6e', jitter: 0.06 }, { ov: 2.0, ovE: 1.8, n: 6 })
    crossedGable(F, info.left[0], info.left[1] + 0.3, 0, 1.5, wood())
    crossedGable(F, info.right[0], info.right[1] + 0.3, 0, 1.5, wood(), PI)
    for (const sz of [-1, 1]) winGlow(F, 0, Hb + 3, 1.6, 2.8, 0, true)
    // gold-lit lanterns over the water
    for (const sx of [-1, 1]) {
      F.rod([sx * (Wp / 2 - 0.2), ys + 8, Dg / 2 - 0.5], [sx * (Wp / 2 - 0.2), ys + 11, Dg / 2 - 0.5], 0.12, 0.12, 4, { kind: K.IRON, color: '#2a2a2e' })
      F.sphere(sx * (Wp / 2 - 0.2), ys + 11.8, Dg / 2 - 0.5, 0.8, 1.0, 0.8, 6, 5, { kind: K.PLAIN, color: '#ffa84a', glow: 2.4 })
    }
    popAll(g)
    for (const sx of [-1, 1]) {
      const p = W2(wg, sx * (Wp / 2 + (Wb - Wp) / 4), Hb / 2, 0)
      anchors.box(p[0], p[1], p[2], (Wb - Wp) / 2, Hb, Dg, wg.yaw)
    }
    const lintel = W2(wg, 0, (ys + R + Hb) / 2, 0)
    anchors.box(lintel[0], lintel[1], lintel[2], Wp, Hb - ys - R, Dg, wg.yaw)
    const arch = []
    for (let k = 0; k <= 8; k++) { const a = PI * k / 8; arch.push(W2(wg, Math.cos(a) * (R + 0.9), ys + Math.sin(a) * (R + 0.9), Dg / 2 + 0.4)) }
    anchors.path(arch, 1.2)
    ctx.info.waterGate = { x: wg.x, z: wg.z, y: wg.gy, yaw: wg.yaw, span: Wp }
    ctx.layout.VIEWS.waterGate = [W2(wg, 40, 36, 80), W2(wg, 0, 18, 0)]
  }

  // ---- the unfinished wall ----
  {
    const ci = Math.round(idxOf(gapC))
    const gx = X[ci], gz = Z[ci], th = gapC
    const gyy = GM[ci]
    const frame = { x: gx, z: gz, gy: gyy, yaw: PI / 2 - th }
    // local +x = decreasing theta. A side (lower theta) is at +x
    const lenA = Math.hypot(X[gapLo] - gx, Z[gapLo] - gz), lenB = Math.hypot(X[gapHi] - gx, Z[gapHi] - gz)
    const xa = lenA, xb = -lenB // boundary positions along local x
    const R2 = ctx.rng('wallgap')
    pushAll(g, gx, gyy, gz, frame.yaw)
    // groundwork: foundation slabs, rising toward the finished ends
    let x = xb + 0.5
    while (x < xa - 6) {
      const len = R2.range(6, 12), k = (x - xb) / (xa - xb)
      const h = k > 0.55 ? R2.range(3, 6) : 0.4 + R2.range(0, 1.5)
      B.box(x + len / 2, h / 2 - 3, 0, len - 0.4, h + 6, 14, { kind: K.STONE, color: '#9c8868', jitter: 0.12, aoLow: 0.3 })
      x += len
    }
    // stepped courses on the lower-theta wall end (nearly built), as a ramp of courses
    const steps = [[1, 36], [2, 29], [3, 22], [4, 16], [5, 10], [6, 5]]
    for (const [n, h] of steps) {
      const w = 5
      B.box(xb + (n - 0.5) * w + 0.2, (h - 6) / 2 + 0, 0, w - 0.3, h + 6, 14 - n * 0.2, { kind: K.STONE, color: n % 2 ? '#a99272' : '#b6a07e', jitter: 0.1, aoLow: 0.3 })
    }
    // finished end of the wall at +x: raw face with half-set blocks on top
    for (let m = 0; m < 3; m++) B.box(xa - 5 - m * 4.4, 43 + 2, (m - 1) * 3.6, 4, 4, 5, { kind: K.STONE, color: '#c9b595', jitter: 0.08 })
    // scaffolding against the +x end face
    const px = [xa - 2.5, xa - 8, xa - 13.5], pz = [-8.5, -3, 3, 8.5], levels = 7, lvlH = 7
    for (const a of px) for (const b of pz) B.beam([a, -4, b], [a, levels * lvlH, b], 0.7, 0.7, lumber)
    for (let l = 1; l <= levels; l++) {
      const y = l * lvlH
      B.box((px[0] + px[2]) / 2, y, 0, px[0] - px[2] + 1.6, 0.35, 19.5, lumber)
      for (const b of pz) B.beam([px[0], y - 0.5, b], [px[2], y - 0.5, b], 0.5, 0.5, lumber)
      for (const a of px) B.beam([a, y - 0.5, pz[0]], [a, y - 0.5, pz[3]], 0.5, 0.5, lumber)
      if (l < levels) {
        F.beam([px[0], y, pz[0]], [px[2], y + lvlH, pz[0]], 0.35, 0.35, lumber)
        F.beam([px[2], y, pz[3]], [px[0], y + lvlH, pz[3]], 0.35, 0.35, lumber)
        F.beam([px[2], y, pz[0]], [px[2], y + lvlH, pz[3]], 0.35, 0.35, lumber)
        // ladder
        F.beam([px[2] - 0.2, y, pz[1]], [px[2] - 0.2, y + lvlH, pz[1] + 1], 0.3, 0.3, lumber)
      }
    }
    // second scaffold on the stepped end
    const qx = [xb + 8, xb + 14, xb + 20]
    for (const a of qx) for (const b of [-8, 8]) B.beam([a, -3, b], [a, 40, b], 0.7, 0.7, lumber)
    for (let l = 1; l <= 5; l++) {
      B.box(qx[1], l * 7, 0, qx[2] - qx[0] + 1.6, 0.35, 18, lumber)
      F.beam([qx[0], l * 7, -8], [qx[2], l * 7 + 7, -8], 0.35, 0.35, lumber)
    }
    // timber cranes with treadwheels, one hoisting a giant block
    const crane = (cx, cz, face, loaded) => {
      B.push(cx, 0, cz, face)
      F.push(cx, 0, cz, face)
      const mh = 52, hw = 2.4
      for (const a of [-hw, hw]) for (const b of [-hw, hw]) B.beam([a, -3, b], [a * 0.55, mh, b * 0.55], 0.75, 0.75, lumber)
      for (let l = 1; l <= 7; l++) {
        const y = l * mh / 7.6, w = hw * (1 - 0.45 * y / mh)
        for (const [a, b, c, d] of [[-w, -w, w, -w], [w, -w, w, w], [w, w, -w, w], [-w, w, -w, -w]]) F.beam([a, y, b], [c, y, d], 0.4, 0.4, lumber)
        F.beam([-w, y, -w], [w * 0.85, y + mh / 7.6, w * 0.85], 0.3, 0.3, lumber)
        F.beam([w, y, -w], [-w * 0.85, y + mh / 7.6, w * 0.85], 0.3, 0.3, lumber)
      }
      // jib (toward +x) and counter jib with ballast
      B.beam([-14, mh, 0], [34, mh + 2, 0], 1.0, 1.2, lumber)
      F.beam([-14, mh - 1.6, 0], [34, mh + 0.4, 0], 0.5, 0.6, lumber)
      F.beam([0, mh + 9, 0], [34, mh + 2, 0], 0.35, 0.35, lumber)
      F.beam([0, mh + 9, 0], [-14, mh, 0], 0.35, 0.35, lumber)
      F.beam([0, mh, 0], [0, mh + 9, 0], 0.7, 0.7, lumber)
      B.box(-12, mh - 3, 0, 6, 5, 5, { kind: K.STONE, color: '#9c8868', jitter: 0.1 })
      F.sphere(0, mh + 10, 0, 0.7, 0.7, 0.7, 6, 5, gold)
      // hoist rope and load
      F.rod([30, mh, 0], [30, mh - 28, 0], 0.18, 0.18, 4, { kind: K.CLOTH, color: '#8a7a5a' })
      if (loaded) {
        B.box(30, mh - 33, 0, 10, 6, 6, { kind: K.STONE, color: '#bba98a', jitter: 0.06 })
        for (const sx of [-4, 4]) F.rod([30, mh - 28, 0], [30 + sx, mh - 30.5, 0], 0.12, 0.12, 4, { kind: K.CLOTH, color: '#8a7a5a' })
      }
      // treadwheel at the base
      F.push(-9, 7, 0, 0, 0, 0)
      for (const sz of [-3, 3]) {
        F.push(0, 0, sz, 0, PI / 2, 0)
        F.cylinder(0, 0, 0, 6, 6, 0.7, 14, wood('#6a4a30'), { capTop: false })
        F.pop()
      }
      for (let m = 0; m < 8; m++) { const a = m * PI / 4; F.beam([0, 0, 0], [Math.cos(a) * 6, Math.sin(a) * 6, 0], 0.5, 0.5, lumber) }
      for (let m = 0; m < 14; m++) { const a = m * PI * 2 / 14; F.beam([Math.cos(a) * 6, Math.sin(a) * 6, -3], [Math.cos(a) * 6, Math.sin(a) * 6, 3], 0.5, 0.5, lumber) }
      F.pop()
      F.pop(); B.pop()
    }
    crane(-2, -6, -0.4, true)
    crane(xb + 30, 14, 0.5 + PI, false)
    // giant blocks lying around
    const blocks = []
    for (let m = 0; m < 16; m++) {
      const bx = R2.range(xb + 8, xa - 16), bz = R2.range(-34, 34)
      if (Math.abs(bz) < 9 && Math.abs(bx - 0) < 22) continue
      const w = R2.range(7, 13), h = R2.range(4, 7), d = R2.range(5, 8)
      blocks.push([bx, bz, w, h, d, R2.range(0, PI), R2.range(-0.07, 0.07)])
    }
    for (const [bx, bz, w, h, d, yaw, tilt] of blocks) {
      B.push(bx, 0, bz, yaw, 0, tilt)
      B.box(0, h / 2 - 0.6, 0, w, h, d, { kind: K.STONE, color: R2.pick(['#a99272', '#b6a07e', '#9c8868', '#c2ae8c']), jitter: 0.1, aoLow: 0.3 })
      // dressed (worked) top face and tool marks
      F.box(0, h - 0.5, 0, w * 0.82, 0.12, d * 0.8, { kind: K.STONE, color: '#d2c0a0', jitter: 0.04 })
      B.pop()
      anchors.box(bx, h / 2, bz, w, h, d, yaw)
    }
    // stacked pair
    B.box(-6, 4.4, 24, 12, 5, 7, { kind: K.STONE, color: '#b6a07e', jitter: 0.1 })
    B.boxYaw(-5, 9.7, 24, 10, 5.5, 6, 0.3, { kind: K.STONE, color: '#a99272', jitter: 0.1 })
    anchors.box(-5.5, 7, 24, 12, 14, 8, 0.1)
    // timber rollers and sledge
    for (let m = 0; m < 5; m++) B.cylinder(10 + m * 3.5, 0, -22, 0.7, 0.7, 12, 7, lumber)
    B.push(-20, 0.2, -20, 0.2); B.box(0, 1, 0, 16, 1.2, 9, lumber); B.pop()
    // the giant's tools: a wedge-chisel and a monumental mallet
    F.beam([-28, 12, -12], [-28, 3, -12], 1.2, 2.4, { kind: K.IRON, color: '#2a2a2e' })
    B.beam([14, 0.9, 26], [38, 0.9, 30], 1.0, 1.0, lumber)
    B.box(40, 2.6, 30.6, 5, 5, 5, { kind: K.IRON, color: '#33333a' })
    // wall courses already stacked beside the stair of stubs
    for (let m = 0; m < 6; m++) B.box(xb + 38 + m * 3.5, 1.4, -12 + (m % 2) * 3, 3.2, 2.8, 5, { kind: K.STONE, color: '#c9b595', jitter: 0.08 })
    pois.push({ type: 'apple-spot', x: gx, y: gyy + 56, z: gz, gap: true })
    popAll(g)
    // anchors for the stubs and scaffolds (box proxies in world space)
    const WL = (lx, ly, lz) => { const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw); return [gx + lx * c + lz * s, gyy + ly, gz - lx * s + lz * c] }
    for (const [n, h] of steps) { const p = WL(xb + (n - 0.5) * 5 + 0.2, h / 2, 0); anchors.box(p[0], p[1], p[2], 5, h, 14, frame.yaw) }
    const sp = WL((px[0] + px[2]) / 2, 25, 0); anchors.box(sp[0], sp[1], sp[2], px[0] - px[2] + 1, 50, 19, frame.yaw)
    const sp2 = WL(qx[1], 20, 0); anchors.box(sp2[0], sp2[1], sp2[2], 13, 40, 17, frame.yaw)
    for (const [cx, cz] of [[-2, -6], [xb + 30, 14]]) { const p = WL(cx, 26, cz); anchors.cylinder(p[0], p[1] - 26, p[2], 3.4, 56) }
    {
      const a = WL(-16, 54, -6), b = WL(32, 56, -6)
      anchors.segment(a, b, 1.2)
    }
    ctx.layout.VIEWS.wallGap = [WL(-30, 70, 130), WL(0, 22, 0)]
    ctx.layout.VIEWS.wallGapOut = [WL(40, 70, -120), WL(0, 30, 0)] // above the plank walkway, not under it
  }

  // ---- views and outputs ----
  {
    const s = gates[0]
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
    const W = (x, y, z) => [s.x + x * c + z * sn, s.gy + y, s.z - x * sn + z * c]
    ctx.layout.VIEWS.southGate = [W(70, 60, 230), W(0, 52, 0)]
    ctx.layout.VIEWS.southGateInner = [W(0, 70, -170), W(0, 38, 0)]
    ctx.layout.VIEWS.wallRun = [W(-130, 118, 90), W(-30, 44, -150)]
  }

  {
    const bp = pois.find((q) => q.type === 'beacon-spot' && q.tower !== undefined)
    if (bp) ctx.layout.VIEWS.beacon = [[bp.x * 0.93 + 30, bp.y + 22, bp.z * 0.93 + 30], [bp.x, bp.y + 2, bp.z]]
  }
  ctx.addBuilder(B, { chunk: 260 })
  ctx.addBuilder(F, { chunk: 260, castShadow: false })
  ctx.addBuilder(KB, { material: 'foliage', chunk: 260, castShadow: false })
  ctx.info.wall = { gates: gates.map((q) => ({ id: q.id, x: q.x, z: q.z, y: q.gy })), towers: towers.length, beacons: beaconIdx.size }
  console.info(`[wall] towers ${towers.length} beacons ${beaconIdx.size} nb ${nb} shields ${nshield} tris ${B.triangleCount + F.triangleCount + KB.triangleCount}`)
}
