// THOR FX: tether, lightning bolts, slam shockwaves, speed streaks, trails and pickup bursts.
// Six draw calls (particles, glow flares, strips, ground discs, air discs, debris), all pooled and GPU-animated.
//
//   const fx = createFX({ ctx, thor, post, camera })   // once, after the world is built
//   fx.update(dt, time, camera)                          // every rendered frame
//
// Reads `player` (renderPos, vel, speed, mode, anchor, casting, hammerPos, hand, storm, slamCharge ...)
// and listens to cast/attach/perfect/jump/land/slam/boostStart/bolt/zip/nearMiss/stormFull/
// ring/apple/rune/beacon. Emits 'shake' on slams. Owns U.uFlash and U.uFlashPos.
import * as THREE from 'three'
import { U } from '../render/uniforms.js'
import { events } from '../core/events.js'
import { player } from '../player/state.js'
import { createShared } from './shaders.js'
import { createParticles, createDiscs, createDebris, createStrips } from './pools.js'

const rnd = Math.random
const rr = (a, b) => a + (b - a) * rnd()
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const tri = () => rnd() + rnd() - 1

const CAP = 40 // points per strip slot
const NSLOTS = 48
const TETHER0 = 0, RIB0 = 3, DYN0 = 8
const TN = 24 // tether points per strand

// record types (dynamic strip slots)
const R_BOLT = 1, R_FORK = 2, R_ARC = 3, R_CRACKLE = 4, R_ZIP = 5, R_CHARGE = 6, R_RING = 7

let rx = 0, ry = 0, rz = 0
function rdir() {
  let l
  do { rx = rnd() * 2 - 1; ry = rnd() * 2 - 1; rz = rnd() * 2 - 1; l = rx * rx + ry * ry + rz * rz } while (l > 1 || l < 1e-4)
  l = Math.sqrt(l); rx /= l; ry /= l; rz /= l
}

export function createFX({ ctx, thor, post, camera }) {
  const scene = ctx.scene
  const Q = (ctx.tier && ctx.tier.particles) || 1
  const nq = (k) => Math.max(1, Math.round(k * Q))
  const shared = createShared()
  const parts = createParticles(scene, shared, 3600)
  const glow = createParticles(scene, shared, 640, false) // flares / glows: no depth test so terrain never slices them
  const discs = createDiscs(scene, shared, 64)
  const air = createDiscs(scene, shared, 32, false) // camera-facing bursts, never hidden by terrain
  const debris = createDebris(scene, shared, 96)
  const strips = createStrips(scene, shared, NSLOTS, CAP)
  for (let i = 0; i < DYN0; i++) strips.reserve(i)
  const P = parts.spawn

  let now = 0
  let cam = camera

  // ---- scratch ----
  const H = new THREE.Vector3(), CH = new THREE.Vector3(), V = new THREE.Vector3()
  const sx = strips.sp, sw = strips.sw, si = strips.si, sh = strips.sh

  // palettes: ice-blue glow, white core, hot gold
  const ICE = [0.55, 0.82, 1.0], WHT = [0.9, 0.96, 1.0], GLD = [1.0, 0.7, 0.26]

  // ================= particle presets =================
  function spark(x, y, z, vx, vy, vz, life, size, gold, grav = 18) {
    const c = gold ? GLD : ICE
    P(x, y, z, vx, vy, vz, life, size, size * 0.35, grav, 0.5, c[0], c[1], c[2], gold ? 3.4 : 3.8, 0.032, 0, 1.1, 0, 0.003)
  }
  function ember(x, y, z, vx, vy, vz, life, size) {
    P(x, y, z, vx, vy, vz, life, size, size * 0.25, 5, 0.8, 1.0, 0.4, 0.1, 2.6, 0, 0, 0.8, 0.5, 0.01)
  }
  function blob(x, y, z, life, s0, s1, r, g, b, inten) {
    glow.spawn(x, y, z, 0, 0, 0, life, s0, s1, 0, 0.02, r, g, b, inten, 0, 0, 1.6, 0, 0.003)
  }
  function dust(x, y, z, vx, vy, vz, life, s0, s1, inten, tone = 1) {
    P(x, y + s0 * 0.8, z, vx, vy, vz, life, s0, s1, -0.5, 2.4, 0.78 * tone, 0.64 * tone, 0.52 * tone, inten, 0, 0, 1, 0, 0.06, 1, y)
  }

  // ================= flash (world lighting) =================
  let flash = 0
  const flashPos = U.uFlashPos.value
  function kickFlash(v, x, y, z) {
    if (v >= flash * 0.6) flashPos.set(x, y, z)
    if (v > flash) flash = v
  }

  // ================= helpers =================
  // midpoint displacement into a Float32Array (default: the strip slot's own points)
  function genLine(slot, lvl, ax, ay, az, bx, by, bz, ratio, dst, base) {
    const arr = dst || sx
    const b0 = base !== undefined ? base : slot * CAP * 3
    const n = (1 << lvl) + 1
    arr[b0] = ax; arr[b0 + 1] = ay; arr[b0 + 2] = az
    const e = b0 + (n - 1) * 3
    arr[e] = bx; arr[e + 1] = by; arr[e + 2] = bz
    let dx = bx - ax, dy = by - ay, dz = bz - az
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
    dx /= len; dy /= len; dz /= len
    let ux = -dz, uy = 0, uz = dx
    let ul = Math.sqrt(ux * ux + uz * uz)
    if (ul < 1e-3) { ux = 1; uz = 0; ul = 1 }
    ux /= ul; uz /= ul
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux
    for (let step = n - 1; step > 1; step >>= 1) {
      const half = step >> 1
      const segLen = len * step / (n - 1)
      const A = ratio * segLen * (0.4 + 0.6 * Math.min(1, 28 / segLen))
      for (let i = 0; i < n - 1; i += step) {
        const a = b0 + i * 3, c = b0 + (i + step) * 3, m = b0 + (i + half) * 3
        const r1 = tri() * A, r2 = tri() * A
        arr[m] = (arr[a] + arr[c]) * 0.5 + ux * r1 + vx * r2
        arr[m + 1] = (arr[a + 1] + arr[c + 1]) * 0.5 + uy * r1 + vy * r2
        arr[m + 2] = (arr[a + 2] + arr[c + 2]) * 0.5 + uz * r1 + vz * r2
      }
    }
    return n
  }

  // projects to ndc in V; false when behind the camera
  function screenOf(x, y, z) {
    V.set(x, y, z).applyMatrix4(cam.matrixWorldInverse)
    if (V.z > -1) return false
    V.applyMatrix4(cam.projectionMatrix)
    return true
  }

  const gN = new THREE.Vector3(0, 1, 0)
  function groundNormal(x, y, z) {
    gN.set(0, 1, 0)
    if (ctx.collision && ctx.collision.groundBelow) {
      H.set(x, y + 3, z)
      ctx.collision.groundBelow(H, 14, gN)
      if (gN.y < 0.3) gN.set(0, 1, 0)
    }
    return gN
  }

  function groundAt(x, y, z) {
    if (ctx.collision && ctx.collision.groundBelow) {
      H.set(x, y + 3, z)
      const g = ctx.collision.groundBelow(H, 14)
      if (g !== -Infinity) return g
    }
    return y
  }

  // ================= dynamic strip records =================
  const rType = new Uint8Array(NSLOTS)
  const rT0 = new Float32Array(NSLOTS), rLife = new Float32Array(NSLOTS)
  const rP0 = new Float32Array(NSLOTS), rP1 = new Float32Array(NSLOTS), rP2 = new Float32Array(NSLOTS)
  const rNext = new Float32Array(NSLOTS), rKick = new Uint8Array(NSLOTS), rN = new Uint8Array(NSLOTS)
  const rBase = new Float32Array(NSLOTS * CAP * 3) // base polyline (crackles / charge arcs)
  const rAux = new Float32Array(NSLOTS * 8)
  let dynLive = 0

  function newRec(type, life) {
    const s = strips.acquire(DYN0, NSLOTS)
    if (s < 0) return -1
    rType[s] = type; rT0[s] = now; rLife[s] = life; rKick[s] = 0; rNext[s] = 0
    dynLive++
    return s
  }
  function endRec(s) {
    rType[s] = 0
    strips.release(s)
    dynLive--
  }

  // ================= bolt =================
  function boltEnv(a) {
    let e = Math.exp(-a * 17)
    if (a > 0.07) e = Math.max(e, 0.6 * Math.exp(-(a - 0.07) * 22))
    if (a > 0.15) e = Math.max(e, 0.95 * Math.exp(-(a - 0.15) * 15))
    if (a > 0.27) e = Math.max(e, 0.5 * Math.exp(-(a - 0.27) * 13))
    if (a < 0.42) e = Math.max(e, 0.2 * (1 - a / 0.42))
    return e
  }

  // main channel + forks; returns the main slot (or -1). quiet = no world-flash kicks.
  function makeBolt(ax, ay, az, tx, ty, tz, lvl, forkCount, width, quiet) {
    const main = newRec(R_BOLT, 0.55)
    if (main < 0) return -1
    const n = genLine(main, lvl, ax, ay, az, tx, ty, tz, 0.17)
    rN[main] = n; rP2[main] = width; rP1[main] = quiet ? 1 : 0
    strips.setN(main, n)
    const m0 = main * CAP * 3
    const span = Math.sqrt((ax - tx) * (ax - tx) + (ay - ty) * (ay - ty) + (az - tz) * (az - tz))
    for (let f = 0; f < forkCount; f++) {
      const s = newRec(R_FORK, 0.5)
      if (s < 0) break
      const bi = f % 2 ? 2 + ((rnd() * (n - 7)) | 0) : Math.floor(n * 0.45) + ((rnd() * (n * 0.45 - 2)) | 0)
      const px = sx[m0 + bi * 3], py = sx[m0 + bi * 3 + 1], pz = sx[m0 + bi * 3 + 2]
      const ang = rnd() * 6.2832
      const len = Math.min(rr(22, 85), span * 0.4) * (1.15 - bi / (n + 8))
      const fn = genLine(s, 3, px, py, pz, px + Math.cos(ang) * len * 0.8, py - len * rr(0.25, 0.75), pz + Math.sin(ang) * len * 0.8, 0.2)
      strips.setN(s, fn); rN[s] = fn
      rP0[s] = (bi / (n - 1)) * 0.05
      rP1[s] = rr(0.45, 0.95)
      rP2[s] = width * rr(0.45, 0.8)
    }
    return main
  }

  function fireBolt(from, to, hit, normal) {
    if (!to) return
    const tx = to.x, ty = to.y, tz = to.z
    const lean = from ? 0.06 : 0
    const skyY = ty + 330 + rnd() * 60
    const ax = tx + rr(-22, 22) + (from ? (from.x - tx) * lean : 0)
    const az = tz + rr(-22, 22) + (from ? (from.z - tz) * lean : 0)
    const main = makeBolt(ax, skyY, az, tx, ty, tz, 5, 8 + ((rnd() * 3) | 0), 3.4, false)
    if (main < 0) return
    const m0 = main * CAP * 3
    if (from) {
      const s = newRec(R_ARC, 0.4)
      if (s >= 0) {
        let bi = 12
        const target = from.y + 50
        for (let i = 0; i < 33; i++) if (sx[m0 + i * 3 + 1] < target) { bi = i; break }
        const fn = genLine(s, 4, from.x, from.y, from.z, sx[m0 + bi * 3], sx[m0 + bi * 3 + 1], sx[m0 + bi * 3 + 2], 0.14)
        strips.setN(s, fn); rN[s] = fn; rP2[s] = 0.32
      }
    }
    kickFlash(1.0, tx, ty + 12, tz)
    if (hit) impact(tx, ty, tz, normal ? normal.x : 0, normal ? normal.y : 1, normal ? normal.z : 0)
    else blob(tx, ty, tz, 0.3, 4, 10, 0.6, 0.8, 1, 3)
  }

  function impact(x, y, z, nx, ny, nz) {
    blob(x + nx, y + ny, z + nz, 0.3, 5, 13, 0.55, 0.78, 1.0, 3.2)
    blob(x + nx, y + ny, z + nz, 0.22, 1.8, 4.5, 1, 1, 1, 6)
    for (let i = 0, c = nq(70); i < c; i++) {
      rdir()
      if (rx * nx + ry * ny + rz * nz < 0) { rx = -rx; ry = -ry; rz = -rz }
      const sp = rr(8, 34)
      spark(x, y + 0.1, z, (rx + nx * 0.6) * sp, (ry + ny * 0.6) * sp, (rz + nz * 0.6) * sp, rr(0.35, 0.9), rr(0.05, 0.11), rnd() < 0.4)
    }
    for (let i = 0, c = nq(40); i < c; i++) {
      rdir()
      ember(x + nx * 0.2, y + 0.2, z + nz * 0.2, rx * 5 + nx * 3, Math.abs(ry) * 9 + 2, rz * 5 + nz * 3, rr(1.0, 2.6), rr(0.06, 0.13))
    }
    for (let i = 0, c = nq(14); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(3, 9)
      dust(x + Math.cos(a), y + 0.3, z + Math.sin(a), Math.cos(a) * sp, rr(0.5, 3), Math.sin(a) * sp, rr(0.9, 1.7), rr(1.0, 2.0), rr(3, 6), 0.4)
    }
    for (let i = 0; i < 8; i++) {
      const a = rnd() * 6.2832, sp = rr(5, 14)
      debris.spawn(x, y + 0.3, z, Math.cos(a) * sp, rr(7, 16), Math.sin(a) * sp, rr(2.2, 3.2), rr(0.04, 0.11), y, 1.6)
    }
    const o = 0.1
    discs.spawn(x + nx * o, y + ny * o, z + nz * o, nx, ny, nz, 0.3, 5, 5, 1, 0, 0.5, 0.75, 1, 0.8)
    discs.spawn(x + nx * o, y + ny * o, z + nz * o, nx, ny, nz, 0.55, 2.5, 17, 0, 0.8, 0.7, 0.9, 1, 2.6)
    discs.spawn(x + nx * o, y + ny * o, z + nz * o, nx, ny, nz, 7.5, 1.8 + rnd() * 0.5, 1.8, 2, 0, 1, 1, 1, 1)
  }

  // ================= slam =================
  let lastSlam = -10
  function slam(pos, power) {
    const x = pos.x, y = pos.y, z = pos.z
    const pw = clamp(power === undefined ? 0.7 : power, 0.15, 1)
    const R = 12 + 22 * pw
    lastSlam = now
    groundNormal(x, y, z)
    const gx = gN.x, gy_ = gN.y, gz = gN.z, lf = 0.25 + 0.02 * R
    discs.spawn(x + gx * lf, y + gy_ * lf, z + gz * lf, gx, gy_, gz, 0.7, 2, R, 0, 1.0, 0.5, 0.78, 1, 2.0)
    discs.spawn(x + gx * lf, y + gy_ * lf, z + gz * lf, gx, gy_, gz, 0.45, 1.5, R * 0.62, 0, 0.7, 1, 0.85, 0.6, 1.4)
    discs.spawn(x + gx * lf, y + gy_ * lf, z + gz * lf, gx, gy_, gz, 0.3, R * 0.22, R * 0.22, 1, 0, 0.5, 0.75, 1, 0.6)
    discs.spawn(x + gx * 0.1, y + gy_ * 0.1, z + gz * 0.1, gx, gy_, gz, 8, 2.2 + 1.2 * pw, 2.2 + 1.2 * pw, 2, 0, 1, 1, 1, 1)
    blob(x, y + 1.2, z, 0.3, 3, 7 + 5 * pw, 0.6, 0.82, 1, 2.0)
    blob(x, y + 1.0, z, 0.18, 1.2, 3.5, 1, 1, 1, 4)
    for (let i = 0, c = nq(22 + 16 * pw); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(5, 14 + 12 * pw)
      dust(x + Math.cos(a) * 0.8, y + 0.35, z + Math.sin(a) * 0.8, Math.cos(a) * sp, rr(0.3, 2.6), Math.sin(a) * sp, rr(1.0, 2.0), rr(0.6, 1.0), rr(1.8, 3.2 + 1.2 * pw), 0.3)
    }
    for (let i = 0, c = nq(40 + 30 * pw); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(10, 32 + 12 * pw)
      spark(x, y + 0.3, z, Math.cos(a) * sp, rr(3, 16), Math.sin(a) * sp, rr(0.35, 0.8), rr(0.05, 0.1), rnd() < 0.35)
    }
    for (let i = 0, c = nq(16); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(3, 10)
      ember(x, y + 0.4, z, Math.cos(a) * sp, rr(6, 15), Math.sin(a) * sp, rr(1.2, 2.4), rr(0.07, 0.14))
    }
    const nd = Math.round(14 + 14 * pw)
    for (let i = 0; i < nd; i++) {
      const a = rnd() * 6.2832, sp = rr(5, 13 + 12 * pw)
      debris.spawn(x + Math.cos(a), y + 0.4, z + Math.sin(a), Math.cos(a) * sp, rr(8, 14 + 10 * pw), Math.sin(a) * sp, rr(2.6, 3.6), rr(0.06, 0.16 + 0.12 * pw), y, 1.3)
    }
    for (let k = 0; k < 2; k++) {
      const s = newRec(R_RING, k ? 0.5 : 0.75)
      if (s < 0) break
      rP0[s] = gx; rP1[s] = gy_; rP2[s] = gz
      rAux[s * 8] = x; rAux[s * 8 + 1] = y; rAux[s * 8 + 2] = z; rAux[s * 8 + 3] = k ? R * 0.6 : R; rAux[s * 8 + 4] = k
      rN[s] = 39; strips.setN(s, 39)
    }
    const nc = Math.round(6 + 4 * pw)
    for (let i = 0; i < nc; i++) {
      const s = newRec(R_CRACKLE, 0.34)
      if (s < 0) break
      const a = (i / nc) * 6.2832 + rr(-0.25, 0.25)
      const len = rr(0.55, 1.0) * R * 0.8
      const n = 16
      const b0 = s * CAP * 3
      const dx = Math.cos(a), dz = Math.sin(a)
      for (let k = 0; k < n; k++) {
        const t = k / (n - 1), d = 0.8 + t * len
        const px = x + dx * d, pz = z + dz * d
        rBase[b0 + k * 3] = px
        rBase[b0 + k * 3 + 1] = groundAt(px, y, pz) + 0.35
        rBase[b0 + k * 3 + 2] = pz
      }
      rN[s] = n; rP0[s] = dx; rP1[s] = dz; rP2[s] = 0.5 + 0.7 * pw
      strips.setN(s, n)
    }
    makeBolt(x + rr(-3, 3), y + 55 + 55 * pw, z + rr(-3, 3), x, y + 0.3, z, 4, 3, 0.7 + 0.4 * pw, true)
    kickFlash(0.45 + 0.45 * pw, x, y + 3, z)
    events.emit('shake', { amount: 0.35 + 0.65 * pw, duration: 0.45 + 0.35 * pw })
    if (post && post.triggerShock) {
      if (screenOf(x, y + 1, z)) post.triggerShock(V.x * 0.5 + 0.5, V.y * 0.5 + 0.5, 0.45 + 0.55 * pw)
      else post.triggerShock(0.5, 0.35, 0.3)
    }
  }

  // ================= zip / hammer yank =================
  function zip(from, to) {
    if (!from || !to) return
    const s = newRec(R_ZIP, 0.22)
    if (s < 0) return
    rAux[s * 8] = from.x; rAux[s * 8 + 1] = from.y; rAux[s * 8 + 2] = from.z
    rAux[s * 8 + 3] = to.x; rAux[s * 8 + 4] = to.y; rAux[s * 8 + 5] = to.z
    rN[s] = 17; strips.setN(s, 17)
    for (let i = 0, c = nq(14); i < c; i++) {
      rdir()
      spark(to.x, to.y, to.z, rx * 12, ry * 12 + 3, rz * 12, rr(0.25, 0.5), 0.06, rnd() < 0.3)
    }
    blob(to.x, to.y, to.z, 0.2, 1.5, 3.5, 0.6, 0.85, 1, 3)
  }

  // ================= attach / cast =================
  function attach(anchor, normal) {
    if (!anchor) return
    const nx = normal ? normal.x : 0, ny = normal ? normal.y : 1, nz = normal ? normal.z : 0
    const x = anchor.x, y = anchor.y, z = anchor.z
    blob(x, y, z, 0.25, 1.4, 4, 0.6, 0.85, 1, 3.5)
    blob(x, y, z, 0.15, 0.5, 1.5, 1, 1, 1, 6)
    for (let i = 0, c = nq(46); i < c; i++) {
      rdir()
      if (rx * nx + ry * ny + rz * nz < 0) { rx = -rx; ry = -ry; rz = -rz }
      const sp = rr(5, 22)
      spark(x, y, z, (rx + nx * 0.5) * sp, (ry + ny * 0.5) * sp, (rz + nz * 0.5) * sp, rr(0.25, 0.65), rr(0.04, 0.09), rnd() < 0.3, 14)
    }
    discs.spawn(x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, nx, ny, nz, 0.4, 0.8, 3.5, 0, 0.3, 0.55, 0.8, 1, 2.0)
    kickFlash(0.14, x, y, z)
  }

  function castBurst(from) {
    if (!from) return
    for (let i = 0, c = nq(10); i < c; i++) {
      rdir()
      spark(from.x, from.y, from.z, rx * 7, ry * 7, rz * 7, rr(0.15, 0.35), 0.045, rnd() < 0.25, 8)
    }
    blob(from.x, from.y, from.z, 0.14, 0.5, 1.3, 0.7, 0.9, 1, 3)
  }

  // ================= bursts: perfect / boom / land / pickups =================
  function perfect() {
    thor.getChest(CH)
    const x = CH.x, y = CH.y, z = CH.z
    V.copy(cam.position).sub(CH)
    const vl = V.length() || 1
    const nx = V.x / vl, ny = V.y / vl, nz = V.z / vl
    let ux = -nz, uy = 0, uz = nx
    const ul = Math.hypot(ux, uz) || 1
    ux /= ul; uz /= ul
    const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux
    blob(x, y, z, 0.28, 1.2, 4.2, 0.7, 0.88, 1, 1.4)
    blob(x, y, z, 0.18, 0.6, 2.0, 1, 0.95, 0.8, 3)
    for (let i = 0, c = nq(40); i < c; i++) {
      const a = (i / c) * 6.2832 + rr(-0.08, 0.08), sp = rr(14, 36)
      const dx = Math.cos(a), dy = Math.sin(a)
      const gold = i % 3 === 0
      P(x, y, z, (ux * dx + wx * dy) * sp, (uy * dx + wy * dy) * sp, (uz * dx + wz * dy) * sp, rr(0.3, 0.55), 0.05, 0.02, 0, 3.2,
        gold ? 1 : 0.55, gold ? 0.78 : 0.85, gold ? 0.35 : 1, 3.6, 0.045, 0, 1, 0, 0.003)
    }
    air.spawn(x, y, z, nx, ny, nz, 0.6, 0.8, 6.5, 0, 0.4, 1, 0.85, 0.55, 2.6)
    air.spawn(x, y, z, nx, ny, nz, 0.42, 0.6, 4.2, 0, 0.3, 0.5, 0.8, 1, 2.2)
    air.spawn(x, y, z, nx, ny, nz, 0.25, 4.5, 4.5, 1, 0, 0.7, 0.85, 1, 0.4)
  }

  function boom() {
    thor.getChest(CH)
    const sp = Math.max(player.speed, 1)
    const inv = 1 / sp
    const nx = player.vel.x * inv, ny = player.vel.y * inv, nz = player.vel.z * inv
    const k = clamp((sp - 50) / 70, 0, 1)
    air.spawn(CH.x, CH.y, CH.z, nx, ny, nz, 0.5, 1.2, 14 + 8 * k, 0, 0.6, 0.8, 0.92, 1, 3.0)
    air.spawn(CH.x - nx * 1.5, CH.y - ny * 1.5, CH.z - nz * 1.5, nx, ny, nz, 0.7, 1.5, 22 + 10 * k, 0, 0.8, 0.45, 0.72, 1, 1.8)
    blob(CH.x, CH.y, CH.z, 0.25, 2, 6, 0.8, 0.92, 1, 2.6)
    for (let i = 0, c = nq(30); i < c; i++) {
      rdir()
      const dd = rx * nx + ry * ny + rz * nz
      rx -= nx * dd; ry -= ny * dd; rz -= nz * dd
      const l = Math.hypot(rx, ry, rz) || 1
      const s = rr(10, 26)
      P(CH.x, CH.y, CH.z, rx / l * s - nx * 6, ry / l * s - ny * 6, rz / l * s - nz * 6, rr(0.25, 0.5), 0.045, 0.02, 0, 2.6, 0.7, 0.88, 1, 2.6, 0.05, 0, 1, 0, 0.003)
    }
  }

  function land(pos, speed, hard) {
    if (now - lastSlam < 0.15) return
    const k = clamp(((speed || 10) - 6) / 40, 0.15, 1)
    const n = nq((hard ? 24 : 9) + 16 * k)
    const x = pos.x, y = pos.y, z = pos.z
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832 + rr(-0.2, 0.2), sp = rr(2, 4 + 9 * k)
      dust(x + Math.cos(a) * 0.4, y + 0.2, z + Math.sin(a) * 0.4, Math.cos(a) * sp, rr(0.2, 1.6), Math.sin(a) * sp, rr(0.7, 1.4), rr(0.5, 0.9), rr(1.6, 2.8 + 2 * k), 0.4 + 0.15 * k)
    }
    if (hard) {
      for (let i = 0, c = nq(12); i < c; i++) {
        const a = rnd() * 6.2832, sp = rr(4, 11)
        spark(x, y + 0.2, z, Math.cos(a) * sp, rr(2, 7), Math.sin(a) * sp, rr(0.25, 0.5), 0.05, rnd() < 0.5)
      }
      discs.spawn(x, y + 0.1, z, 0, 1, 0, 0.4, 1, 4 + 5 * k, 0, 0.5, 0.5, 0.78, 1, 1.6)
    }
  }

  function pickup(x, y, z, gold, big, facing) {
    const c0 = gold ? GLD : ICE
    const n = nq(big ? 90 : 46)
    blob(x, y, z, 0.35, 1.0, big ? 6 : 3.5, c0[0], c0[1], c0[2], 1.6)
    blob(x, y, z, 0.2, 0.4, 1.6, 1, 1, 1, 2.6)
    for (let i = 0; i < n; i++) {
      rdir()
      const sp = rr(3, big ? 16 : 10)
      const g = gold || i % 4 === 0
      P(x, y, z, rx * sp, ry * sp + 2, rz * sp, rr(0.5, 1.3), rr(0.05, 0.1), 0.02, 3, 1.6,
        g ? 1 : 0.55, g ? 0.75 : 0.85, g ? 0.3 : 1, 3.4, 0.03, 0, 1, 0.6, 0.004)
    }
    for (let i = 0, c = nq(gold ? 18 : 8); i < c; i++) {
      rdir()
      P(x + rx * 0.6, y + ry * 0.4, z + rz * 0.6, 0, rr(1.5, 4), 0, rr(0.8, 1.7), 0.09, 0.02, -1, 1, c0[0], c0[1], c0[2], 2.6, 0, 0, 0.8, 0.8, 0.05)
    }
    if (facing) air.spawn(x, y, z, facing.x, facing.y, facing.z, 0.6, 0.6, big ? 10 : 6, 0, 0.4, c0[0], c0[1], c0[2], 2.0)
    air.spawn(x, y, z, 0, 1, 0, 0.7, 0.6, big ? 9 : 5, 0, 0.4, c0[0], c0[1], c0[2], 1.7)
    if (big) kickFlash(0.35, x, y, z)
  }

  function pickupAtThor(gold, big) {
    thor.getChest(CH)
    pickup(CH.x, CH.y + 0.2, CH.z, gold, big, null)
  }

  function nearMiss(pos, speed) {
    if (!pos) return
    const sp = Math.max(speed || player.speed, 20)
    const inv = 1 / Math.max(player.speed, 1e-3)
    const dx = player.vel.x * inv, dy = player.vel.y * inv, dz = player.vel.z * inv
    for (let i = 0, c = nq(10); i < c; i++) {
      rdir()
      spark(pos.x + rx * 0.5, pos.y + ry * 0.5, pos.z + rz * 0.5, -dx * sp * 0.15 + rx * 6, -dy * sp * 0.15 + ry * 6 + 1, -dz * sp * 0.15 + rz * 6, rr(0.2, 0.45), 0.04, rnd() < 0.3, 10)
    }
    for (let i = 0, c = nq(10); i < c; i++) {
      rdir()
      P(pos.x + rx * 1.2, pos.y + ry * 1.2, pos.z + rz * 1.2, 0, 0, 0, rr(0.2, 0.4), 0.035, 0.03, 0, 0, 0.8, 0.92, 1, 1.8, 0.07, 1, 1, 0, 0.003)
    }
  }

  // ================= storm charge-up =================
  let chargeT = -1
  function stormFull() {
    chargeT = 0
    for (let i = 0; i < 3; i++) {
      const s = newRec(R_CHARGE, 0.95)
      if (s >= 0) { rN[s] = 9; strips.setN(s, 9) }
    }
  }
  function updateCharge(dt) {
    if (chargeT < 0) return
    const prev = chargeT
    chargeT += dt
    thor.getChest(CH)
    const k = chargeT / 0.9
    if (k < 1) {
      for (let i = 0, c = Math.round(dt * 150 * Q) + (rnd() < 0.5 ? 1 : 0); i < c; i++) {
        rdir()
        const R0 = rr(2.2, 3.4) * (1.1 - 0.5 * k)
        P(CH.x + rx * R0, CH.y + ry * R0 * 0.8, CH.z + rz * R0, -rx * R0 / 0.28, -ry * R0 * 0.8 / 0.28, -rz * R0 / 0.28, 0.28, 0.06, 0.02, 0, 0, 0.55, 0.82, 1, 3, 0.035, 0, 0.6, 0, 0.003)
      }
      blob(CH.x, CH.y, CH.z, 0.05, 0.7 + 1.0 * k, 0.7 + 1.2 * k, 0.5, 0.78, 1, 0.4 + 1.2 * k)
    } else if (prev < 0.9) {
      blob(CH.x, CH.y, CH.z, 0.3, 1.5, 5, 0.7, 0.9, 1, 2.2)
      for (let i = 0, c = nq(46); i < c; i++) {
        rdir()
        const sp = rr(8, 22)
        spark(CH.x, CH.y, CH.z, rx * sp, ry * sp, rz * sp, rr(0.3, 0.65), 0.05, rnd() < 0.4, 6)
      }
      V.copy(cam.position).sub(CH).normalize()
      air.spawn(CH.x, CH.y, CH.z, 0, 1, 0, 0.6, 0.8, 7, 0, 0.4, 0.55, 0.8, 1, 2.6)
      air.spawn(CH.x, CH.y, CH.z, V.x, V.y, V.z, 0.5, 0.8, 6, 0, 0.35, 1, 0.85, 0.5, 2.4)
      kickFlash(0.3, CH.x, CH.y, CH.z)
    }
    if (chargeT > 1.1) chargeT = -1
  }

  // ================= record update =================
  function updateRecords() {
    if (dynLive <= 0) return
    for (let s = DYN0; s < NSLOTS; s++) {
      const type = rType[s]
      if (!type) continue
      const age = now - rT0[s]
      if (age > rLife[s]) { endRec(s); continue }
      const n = rN[s], b = s * CAP, b3 = b * 3
      if (type === R_BOLT || type === R_FORK || type === R_ARC) {
        let env = boltEnv(age)
        const w0 = rP2[s]
        let str = 1
        if (type === R_BOLT && !rP1[s]) {
          const k = rKick[s]
          const e3 = b3 + (n - 1) * 3
          if (age > 0.07 && !(k & 1)) { rKick[s] |= 1; kickFlash(0.6, sx[e3], sx[e3 + 1] + 12, sx[e3 + 2]) }
          if (age > 0.15 && !(k & 2)) { rKick[s] |= 2; kickFlash(0.85, sx[e3], sx[e3 + 1] + 12, sx[e3 + 2]) }
          if (age > 0.27 && !(k & 4)) { rKick[s] |= 4; kickFlash(0.45, sx[e3], sx[e3 + 1] + 12, sx[e3 + 2]) }
        } else if (type === R_FORK) {
          str = rP1[s]
          env *= Math.exp(-age * 2.6)
        } else env *= 0.9
        const wp = w0 * (0.9 + 0.35 * env)
        const lead = type === R_FORK ? (age - rP0[s]) / 0.06 : age / 0.05
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1)
          const g = clamp((lead - f) * 5, 0, 1)
          let w, I
          if (type === R_BOLT) { w = wp * (0.55 + 0.45 * f) * (0.8 + 0.2 * Math.sin(i * 1.7 + 3.0)); I = env * 3.0 * g }
          else if (type === R_FORK) { w = wp * (1 - f * 0.9); I = env * str * 2.3 * g }
          else { w = wp * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(f * 1.2, 1))); I = env * 1.8 * g }
          sw[b + i] = w; si[b + i] = I; sh[b + i] = 0
        }
      } else if (type === R_CRACKLE) {
        if (now >= rNext[s]) {
          rNext[s] = now + 0.06
          const dx = rP0[s], dz = rP1[s], amp = rP2[s]
          for (let i = 0; i < n; i++) {
            const f = i / (n - 1)
            const jj = i === 0 ? 0 : tri() * amp * (0.3 + f)
            sx[b3 + i * 3] = rBase[b3 + i * 3] - dz * jj
            sx[b3 + i * 3 + 1] = rBase[b3 + i * 3 + 1] + Math.abs(tri()) * 0.45
            sx[b3 + i * 3 + 2] = rBase[b3 + i * 3 + 2] + dx * jj
          }
        }
        const env = Math.pow(1 - age / rLife[s], 1.4) * (0.75 + 0.25 * Math.sin(age * 90 + s))
        const lead = age / 0.1
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1)
          const g = clamp((lead - f) * 4, 0, 1)
          sw[b + i] = 0.2 * (1 - f * 0.65); si[b + i] = env * 1.7 * g * (1 - 0.4 * f); sh[b + i] = 0
        }
      } else if (type === R_RING) {
        const a = s * 8, k = age / rLife[s]
        const e = 1 - Math.pow(1 - k, 3)
        const r = rAux[a + 3] * (0.04 + 0.96 * e)
        const gx = rP0[s], gy = rP1[s], gz = rP2[s], inner = rAux[a + 4] > 0
        const lift = 0.5 + 0.04 * r
        const inten = (inner ? 1.4 : 2.4) * Math.pow(1 - k, 1.3)
        const w = (inner ? 0.28 : 0.5) * (1 - 0.6 * k)
        for (let i = 0; i < 39; i++) {
          const ang = (i % 38) / 38 * 6.2832
          const dx = Math.cos(ang) * r, dz = Math.sin(ang) * r
          const j = b + i
          sx[j * 3] = rAux[a] + dx
          sx[j * 3 + 1] = rAux[a + 1] - (gx * dx + gz * dz) / gy + lift
          sx[j * 3 + 2] = rAux[a + 2] + dz
          sw[j] = w; si[j] = inten * (0.8 + 0.2 * Math.sin(ang * 9 + age * 40)); sh[j] = inner ? 0.5 : 0
        }
      } else if (type === R_ZIP) {
        if (now >= rNext[s]) {
          rNext[s] = now + 0.04
          const a = s * 8
          genLine(s, 4, rAux[a], rAux[a + 1], rAux[a + 2], rAux[a + 3], rAux[a + 4], rAux[a + 5], 0.07)
        }
        const env = Math.pow(1 - age / rLife[s], 1.5)
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1)
          sw[b + i] = 0.2 * (0.5 + 0.5 * Math.sin(Math.PI * f)); si[b + i] = env * 2.4; sh[b + i] = 0
        }
      } else if (type === R_CHARGE) {
        thor.getChest(CH)
        if (now >= rNext[s]) {
          rNext[s] = now + 0.045
          rdir(); const ax = rx, ay = ry, az = rz
          rdir()
          const R0 = 1.15
          genLine(s, 3, ax * R0, ay * R0, az * R0, rx * R0 * 1.4, ry * R0 * 1.4, rz * R0 * 1.4, 0.18, rBase, b3)
        }
        const k = clamp(age / 0.9, 0, 1)
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1)
          sx[b3 + i * 3] = CH.x + rBase[b3 + i * 3]
          sx[b3 + i * 3 + 1] = CH.y + rBase[b3 + i * 3 + 1] * 0.9
          sx[b3 + i * 3 + 2] = CH.z + rBase[b3 + i * 3 + 2]
          sw[b + i] = 0.09 * Math.sin(Math.PI * f) + 0.01
          si[b + i] = (0.6 + 2.4 * k) * (rnd() < 0.08 ? 0.3 : 1) * (age > 0.9 ? 0 : 1)
          sh[b + i] = 0
        }
      }
    }
  }

  // ================= tether =================
  const tOff = new Float32Array(3 * TN * 2)
  const tCoarse = new Float32Array(3 * 8 * 2)
  let tNext = 0, tAmt = 0, tAct = false, tex = 0, tey = 0, tez = 0, tSpark = 0
  function updateTether(dt) {
    let has = false
    if (player.casting > 0 && player.hammerPos) { tex = player.hammerPos.x; tey = player.hammerPos.y; tez = player.hammerPos.z; has = true }
    else if (player.anchor) { tex = player.anchor.x; tey = player.anchor.y; tez = player.anchor.z; has = true }
    else if (player.zipTarget) { tex = player.zipTarget.x; tey = player.zipTarget.y; tez = player.zipTarget.z; has = true }
    if (has) tAmt = Math.min(1, tAmt + dt * 14)
    else tAmt = Math.max(0, tAmt - dt * 8)
    if (tAmt <= 0.001) {
      if (tAct) { for (let s = 0; s < 3; s++) strips.setN(TETHER0 + s, 0); tAct = false }
      return
    }
    tAct = true
    thor.getHand(player.hand, H)
    const hx = H.x, hy = H.y, hz = H.z
    let dx = tex - hx, dy = tey - hy, dz = tez - hz
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
    dx /= len; dy /= len; dz /= len
    let ux = -dz, uz = dx
    const ul = Math.hypot(ux, uz)
    if (ul < 1e-3) { ux = 1; uz = 0 } else { ux /= ul; uz /= ul }
    const vx = dy * uz, vy = dz * ux - dx * uz, vz = -dy * ux
    if (now >= tNext) {
      tNext = now + 0.05
      for (let k = 0; k < tCoarse.length; k++) tCoarse[k] = tri() * 2
      for (let s = 0; s < 3; s++) for (let i = 0; i < TN; i++) {
        const c = i / 3, c0 = c | 0, f = c - c0
        for (let a = 0; a < 2; a++) {
          const v0 = tCoarse[(s * 8 + c0) * 2 + a], v1 = tCoarse[(s * 8 + Math.min(c0 + 1, 7)) * 2 + a]
          tOff[(s * TN + i) * 2 + a] = v0 + (v1 - v0) * f + tri() * 0.9
        }
      }
    }
    const taut = clamp(player.speed / 45, 0, 1)
    const sag = clamp(len * 0.011, 0.04, 1.6) * (1 - 0.8 * taut) * (player.casting > 0 ? 1.5 : 1)
    const baseAmp = 0.06 + Math.min(len * 0.0022, 0.3)
    const pulse = now * 9
    for (let s = 0; s < 3; s++) {
      const amp = baseAmp * (s === 0 ? 1 : s === 1 ? 2.0 : 1.6)
      const ws = s === 0 ? 1 : s === 1 ? 0.5 : 0.42
      const is = s === 0 ? 1 : 0.7
      for (let i = 0; i < TN; i++) {
        const t = i / (TN - 1)
        const env = Math.pow(Math.sin(Math.PI * t), 0.65)
        const ou = tOff[(s * TN + i) * 2] * amp * env, ov = tOff[(s * TN + i) * 2 + 1] * amp * env
        let hu = 0, hv = 0
        if (s > 0) { const ang = t * 7 + now * 13 + s * 2.1; const r = 0.1 * env * (1 + len * 0.004); hu = Math.cos(ang) * r; hv = Math.sin(ang) * r }
        const ds = sag * 4 * t * (1 - t)
        const x = hx + dx * len * t + (ou + hu) * ux + (ov + hv) * vx
        const y = hy + dy * len * t + (ov + hv) * vy - ds
        const z = hz + dz * len * t + (ou + hu) * uz + (ov + hv) * vz
        const w = (0.2 - 0.12 * Math.pow(t, 0.5)) * ws * (i === 0 ? 0.55 : 1) * (0.85 + 0.15 * tAmt)
        const wave = Math.max(0, Math.sin(t * len * 0.3 - pulse * (s + 1)))
        const I = (2.3 + 1.7 * Math.pow(wave, 6) + 0.5 * Math.sin(now * 40 + i * 1.3 + s * 2)) * is * tAmt * (1 + 1.2 * Math.max(0, 1 - t * 6) + 0.8 * Math.max(0, t * 8 - 7))
        strips.pt(TETHER0 + s, i, x, y, z, w, I, 0)
      }
      strips.setN(TETHER0 + s, TN)
    }
    blob(hx, hy, hz, 0.06, 0.3, 0.25, 0.6, 0.85, 1, 1.0 * tAmt)
    blob(tex, tey, tez, 0.06, 0.9 + rnd() * 0.4, 0.8, 0.6, 0.85, 1, 1.7 * tAmt)
    tSpark += dt * 34 * Q
    while (tSpark >= 1) {
      tSpark -= 1
      const j = TETHER0 * CAP + ((rnd() * (TN - 1)) | 0)
      rdir()
      spark(sx[j * 3], sx[j * 3 + 1], sx[j * 3 + 2], rx * 4, ry * 4, rz * 4, rr(0.12, 0.3), 0.035, rnd() < 0.2, 9)
    }
  }

  // ================= ribbons =================
  const NR = 34
  const ribs = []
  // maxLen caps a trail in metres: at flight speeds a time-based trail would string through the camera
  function mkRib(slot, life, w0, inten, jitter, maxLen) {
    ribs.push({ slot, life, w0, inten, jitter, maxLen, buf: new Float32Array(NR * 4), n: 0, last: -10, act: false })
  }
  mkRib(RIB0, 0.55, 0.2, 2.3, 0, 9) // hammer
  mkRib(RIB0 + 1, 0.36, 0.06, 2.8, 0.16, 4.5) // left hand
  mkRib(RIB0 + 2, 0.36, 0.06, 2.8, 0.16, 4.5) // right hand
  mkRib(RIB0 + 3, 0.32, 0.075, 2.4, 0.12, 3.5) // left foot
  mkRib(RIB0 + 4, 0.32, 0.075, 2.4, 0.12, 3.5) // right foot
  function ribPush(r, x, y, z, on) {
    const b = r.buf
    if (on) {
      if (r.n > 0 && (Math.abs(b[0] - x) + Math.abs(b[1] - y) + Math.abs(b[2] - z)) > 60) r.n = 0
      if (now - r.last > 0.15) r.n = 0
      b.copyWithin(4, 0, (NR - 1) * 4)
      const j = r.jitter
      b[0] = x + (j ? tri() * j : 0); b[1] = y + (j ? tri() * j : 0); b[2] = z + (j ? tri() * j : 0); b[3] = now
      if (r.n < NR) r.n++
      r.last = now
    }
    let n = 0
    while (n < r.n && now - b[n * 4 + 3] < r.life) n++
    r.n = n
    // drawn length: also cut where the trail passes maxLen metres
    let draw = n, run = 0
    for (let i = 1; i < n; i++) {
      run += Math.hypot(b[i * 4] - b[i * 4 - 4], b[i * 4 + 1] - b[i * 4 - 3], b[i * 4 + 2] - b[i * 4 - 2])
      if (run > r.maxLen) { draw = i + 1; break }
    }
    n = draw
    if (n < 2) { if (r.act) { strips.setN(r.slot, 0); r.act = false } return }
    r.act = true
    const isHammer = r.slot === RIB0
    let acc = 0
    for (let i = 0; i < n; i++) {
      if (i > 0) acc += Math.hypot(b[i * 4] - b[i * 4 - 4], b[i * 4 + 1] - b[i * 4 - 3], b[i * 4 + 2] - b[i * 4 - 2])
      const fade = Math.max(0, Math.min(1 - (now - b[i * 4 + 3]) / r.life, 1 - acc / r.maxLen))
      const hot = isHammer ? 0.55 * fade * fade : (rnd() < 0.04 ? 1 : 0)
      strips.pt(r.slot, i, b[i * 4], b[i * 4 + 1], b[i * 4 + 2], r.w0 * Math.pow(fade, 0.8) * (i === 0 ? 0.6 : 1), r.inten * fade * fade * (r.jitter ? (0.7 + 0.3 * rnd()) : 1), hot)
    }
    strips.setN(r.slot, n)
  }
  let sparkAcc = 0
  function updateRibbons(dt) {
    const flyish = player.flying || player.boosting || player.mode === 'fly' || player.mode === 'dive' || player.mode === 'zip'
    const hammerOn = flyish && player.speed > 22
    const electric = player.storm > 50 && player.speed > 55 && !player.grounded
    if (hammerOn || ribs[0].n > 0) thor.getHammerHead(H)
    ribPush(ribs[0], H.x, H.y, H.z, hammerOn)
    for (let k = 0; k < 2; k++) {
      const r = ribs[1 + k]
      if (electric || r.n > 0) thor.getHand(k === 0 ? 'L' : 'R', H)
      ribPush(r, H.x, H.y, H.z, electric)
    }
    const rp = player.renderPos
    const fa = player.facing, cr = Math.cos(fa), sr = -Math.sin(fa)
    const feetOn = electric && flyish
    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? -1 : 1
      ribPush(ribs[3 + k], rp.x + cr * 0.15 * sgn, rp.y + 0.12, rp.z + sr * 0.15 * sgn, feetOn)
    }
    if (hammerOn && player.speed > 45) {
      sparkAcc += dt * 40 * Q
      thor.getHammerHead(H)
      while (sparkAcc >= 1) {
        sparkAcc -= 1
        rdir()
        spark(H.x, H.y, H.z, player.vel.x * 0.1 + rx * 3, player.vel.y * 0.1 + ry * 3, player.vel.z * 0.1 + rz * 3, rr(0.2, 0.45), 0.045, rnd() < 0.6, 6)
      }
    }
  }

  // ================= speed streaks, motes, auras, steps =================
  let windAcc = 0, moteAcc = 0, stepAcc = 0, stepSide = 1, auraAcc = 0, glideAcc = 0
  function updateAtmosphere(dt) {
    const sp = player.speed
    const frozen = player.frozen
    const cp = cam.position
    if (sp > 40 && !frozen) {
      const k = clamp((sp - 40) / 80, 0, 1)
      windAcc += dt * (30 + 380 * k) * Q
      const inv = 1 / sp
      const vx = player.vel.x * inv, vy = player.vel.y * inv, vz = player.vel.z * inv
      let ux = -vz, uz = vx
      const ul = Math.hypot(ux, uz) || 1
      ux /= ul; uz /= ul
      const wx = vy * uz, wy = vz * ux - vx * uz, wz = -vy * ux
      if (windAcc > 80) windAcc = 80
      while (windAcc >= 1) {
        windAcc -= 1
        const d = rr(5, 30 + 22 * k)
        const rad = d * 0.3 + rr(1.2, 3 + 12 * rnd() * rnd()) // keeps the centre of the screen clear
        const a = rnd() * 6.2832, ca = Math.cos(a) * rad, sa = Math.sin(a) * rad
        const life = Math.min(0.75, (d - 2) / sp * 0.9)
        if (life < 0.08) continue
        const gold = rnd() < 0.05
        const c = gold ? GLD : WHT
        P(cp.x + vx * d + ux * ca + wx * sa, cp.y + vy * d + wy * sa, cp.z + vz * d + uz * ca + wz * sa, 0, 0, 0, life, rr(0.02, 0.05) * (1 + k), 0.015, 0, 0,
          c[0], c[1], c[2], (0.8 + 1.4 * k) * (gold ? 1.5 : 1), 0.05 + 0.03 * k, 1, 0.7, 0, 0.05)
      }
    } else windAcc = 0

    if (!frozen) {
      moteAcc += dt * 14 * Q * (1 - 0.7 * clamp(sp / 70, 0, 1))
      if (moteAcc > 20) moteAcc = 20
      while (moteAcc >= 1) {
        moteAcc -= 1
        rdir()
        const r = rr(4, 28)
        const gold = rnd() < 0.55
        P(cp.x + rx * r, cp.y + ry * r * 0.7, cp.z + rz * r, U.uWind.value.x * 0.7 + rr(-0.3, 0.3), rr(-0.1, 0.35), U.uWind.value.y * 0.7 + rr(-0.3, 0.3), rr(3, 5.5), rr(0.035, 0.08), 0.02, 0, 0.1,
          gold ? 1 : 0.55, 0.8, gold ? 0.5 : 1, rr(0.35, 0.8), 0, 0, 0.6, 0.35, 0.8)
      }
    }

    if (player.grounded && player.mode === 'ground' && player.flatSpeed > 8) {
      stepAcc += dt * player.flatSpeed / 2.6
      if (stepAcc > 3) stepAcc = 3
      while (stepAcc >= 1) {
        stepAcc -= 1
        stepSide = -stepSide
        const fa = player.facing, cr = Math.cos(fa), sr = -Math.sin(fa)
        const fx = -Math.sin(fa), fz = -Math.cos(fa)
        const rp = player.renderPos
        const k = clamp(player.flatSpeed / 22, 0.3, 1.2)
        for (let i = 0; i < 2; i++) {
          dust(rp.x + cr * 0.15 * stepSide, rp.y + 0.08, rp.z + sr * 0.15 * stepSide,
            -fx * 1.5 * k + rr(-0.6, 0.6) + cr * stepSide * 0.5, rr(0.4, 1.2), -fz * 1.5 * k + rr(-0.6, 0.6) + sr * stepSide * 0.5,
            rr(0.5, 0.9), rr(0.12, 0.2), rr(0.45, 0.8) * k + 0.2, 0.3 * k)
        }
      }
    } else stepAcc = 0.6

    if (player.mode === 'dive' || player.diving) {
      const c = clamp(player.slamCharge, 0, 1)
      thor.getChest(CH)
      auraAcc += dt * (45 + 200 * c) * Q
      if (auraAcc > 60) auraAcc = 60
      const inv = 1 / Math.max(sp, 1)
      const dx = player.vel.x * inv, dy = player.vel.y * inv, dz = player.vel.z * inv
      let ux = -dz, uz = dx
      const ul = Math.hypot(ux, uz) || 1
      ux /= ul; uz /= ul
      const wx = dy * uz, wy = dz * ux - dx * uz, wz = -dy * ux
      while (auraAcc >= 1) {
        auraAcc -= 1
        const a = rnd() * 6.2832, rad = rr(0.35, 0.95 + 0.4 * c)
        const ca = Math.cos(a) * rad, sa = Math.sin(a) * rad
        const al = rr(-1.4, 1.2)
        const col = c > 0.6 && rnd() < 0.3 * c ? GLD : ICE
        P(CH.x + ux * ca + wx * sa + dx * al, CH.y + wy * sa + dy * al, CH.z + uz * ca + wz * sa + dz * al,
          // nearly keeps pace with Thor so it reads as a sheath around him, not a column trailing through the view
          player.vel.x * 0.97, player.vel.y * 0.97, player.vel.z * 0.97, rr(0.12, 0.26), rr(0.03, 0.06), 0.015, 0, 1.0,
          col[0], col[1], col[2], 1.6 + 1.8 * c, 0.05, 1, 1, 0, 0.004)
      }
      // glow draws without depth test, over Thor's chest: keep it a small charged core, not a ball hiding him
      blob(CH.x, CH.y, CH.z, 0.05, 0.4 + 0.5 * c, 0.4 + 0.5 * c, 0.4 + 0.5 * c, 0.7, 1, 0.12 + 0.45 * c)
    } else auraAcc = 0

    if (player.mode === 'glide' || player.gliding) {
      glideAcc += dt * 40 * Q
      if (glideAcc > 20) glideAcc = 20
      while (glideAcc >= 1) {
        glideAcc -= 1
        thor.getHand(rnd() < 0.5 ? 'L' : 'R', H)
        P(H.x, H.y, H.z, player.vel.x * 0.4, player.vel.y * 0.4, player.vel.z * 0.4, rr(0.4, 0.75), 0.035, 0.015, 0, 1.2,
          0.65, 0.85, 1, rr(0.7, 1.4), 0.08, 1, 1, 0, 0.05)
      }
    } else glideAcc = 0
  }

  // ================= events =================
  const offs = []
  const on = (name, fn) => offs.push(events.on(name, fn))
  on('cast', (d) => castBurst(d && d.from))
  on('attach', (d) => attach(d && d.anchor, d && d.normal))
  on('bolt', (d) => d && fireBolt(d.from, d.to, d.hit, d.normal))
  on('slam', (d) => d && d.pos && slam(d.pos, d.power))
  on('perfect', () => perfect())
  on('boostStart', () => { if (player.speed > 60) boom() })
  on('land', (d) => d && d.pos && land(d.pos, d.speed, d.hard))
  on('jump', (d) => {
    if (!d || !d.pos || d.blast || d.grip) return // mid-air / on a wall: no ground puff
    for (let i = 0, c = nq(6); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(1.5, 3.5)
      dust(d.pos.x, d.pos.y + 0.1, d.pos.z, Math.cos(a) * sp, rr(0.2, 1), Math.sin(a) * sp, rr(0.5, 0.9), 0.3, 1.2, 0.3)
    }
  })
  on('zip', (d) => d && zip(d.from, d.to))
  on('boltFail', () => {
    thor.getHand('R', H)
    for (let i = 0, c = nq(5); i < c; i++) {
      rdir()
      spark(H.x, H.y, H.z, rx * 2.5, Math.abs(ry) * 2 + 0.5, rz * 2.5, rr(0.1, 0.22), 0.03, false, 14)
    }
  })
  on('bonk', (d) => {
    if (!d || !d.pos) return
    const n = Math.min(1, d.speed / 70)
    for (let i = 0, c = nq(4 + 6 * n); i < c; i++) {
      rdir()
      dust(d.pos.x + rx * 0.5, d.pos.y + 1 + ry * 0.5, d.pos.z + rz * 0.5, rx * 3, rr(0.2, 1.2), rz * 3, rr(0.4, 0.8), 0.25, 1, 0.3)
      if (n > 0.5 && i < 3) spark(d.pos.x, d.pos.y + 1, d.pos.z, rx * 6, ry * 4 + 1, rz * 6, rr(0.15, 0.3), 0.04, false, 14)
    }
  })
  // Mjolnir smacking back into the fist (thor.js 'hammerCatch'): a small crackle of ice-blue sparks
  on('hammerCatch', (d) => {
    if (!d || !d.pos) return
    for (let i = 0, c = nq(2 + 4 * (d.power || 0.6)); i < c; i++) {
      rdir()
      spark(d.pos.x, d.pos.y, d.pos.z, rx * 3, Math.abs(ry) * 2 + 0.4, rz * 3, rr(0.08, 0.18), 0.025, false, 14)
    }
  })
  on('nearMiss', (d) => d && nearMiss(d.pos, d.speed))
  on('stormFull', () => stormFull())
  on('ring', (d) => {
    if (d && d.pos) {
      const sp = player.speed
      V.set(player.vel.x, player.vel.y, player.vel.z)
      if (sp > 5) V.multiplyScalar(1 / sp)
      pickup(d.pos.x, d.pos.y, d.pos.z, false, false, sp > 5 ? V : null)
    } else pickupAtThor(false, false)
  })
  on('apple', (d) => { if (d && d.pos) pickup(d.pos.x, d.pos.y, d.pos.z, true, false, null); else pickupAtThor(true, false) })
  on('rune', (d) => { if (d && d.pos) pickup(d.pos.x, d.pos.y, d.pos.z, false, true, null); else pickupAtThor(false, true) })
  on('beacon', (d) => { if (d && d.pos) pickup(d.pos.x, d.pos.y, d.pos.z, true, true, null); else pickupAtThor(true, true) })

  // ================= frame =================
  const rawSize = new THREE.Vector2()
  return {
    update(dt, time, camera_) {
      if (camera_) cam = camera_
      now = time
      parts.setNow(now); glow.setNow(now); discs.setNow(now); air.setNow(now); debris.setNow(now)
      shared.uNow.value = now
      shared.uCamVel.value.copy(player.vel)
      ctx.renderer.getDrawingBufferSize(rawSize)
      shared.uRes.value.copy(rawSize)

      updateTether(dt)
      updateRibbons(dt)
      updateAtmosphere(dt)
      updateCharge(dt)
      updateRecords()

      if (flash > 0.002) flash *= Math.exp(-dt * 7.5)
      else flash = 0
      U.uFlash.value = flash

      strips.flush()
      parts.flush()
      glow.flush()
      discs.flush()
      air.flush()
      debris.flush()
    },
    dispose() {
      for (const o of offs) o()
      parts.dispose(); glow.dispose(); discs.dispose(); air.dispose(); debris.dispose(); strips.dispose()
      U.uFlash.value = 0
    },
  }
}
