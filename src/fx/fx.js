// THOR FX: tether, crash shockwaves, glide trails, rising air, speed streaks and pickup bursts.
// Six draw calls (particles, glow flares, strips, ground discs, air discs, debris), all pooled and GPU-animated.
//
//   const fx = createFX({ ctx, thor, post, camera })   // once, after the world is built
//   fx.update(dt, time, camera)                          // every rendered frame
//
// Reads `player` (renderPos, vel, speed, mode, anchor, casting, hammerPos, hand, wind ...) and listens
// to cast/attach/perfect/jump/land/crash/bonk/getUp/ring/apple. Owns U.uFlash and U.uFlashPos.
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
const R_RING = 1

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

  // ================= dynamic strip records =================
  const rType = new Uint8Array(NSLOTS)
  const rT0 = new Float32Array(NSLOTS), rLife = new Float32Array(NSLOTS)
  const rP0 = new Float32Array(NSLOTS), rP1 = new Float32Array(NSLOTS), rP2 = new Float32Array(NSLOTS)
  const rAux = new Float32Array(NSLOTS * 8)
  let dynLive = 0

  function newRec(type, life) {
    const s = strips.acquire(DYN0, NSLOTS)
    if (s < 0) return -1
    rType[s] = type; rT0[s] = now; rLife[s] = life
    dynLive++
    return s
  }
  function endRec(s) {
    rType[s] = 0
    strips.release(s)
    dynLive--
  }

  // ================= crash: Thor hits the ground too fast =================
  let lastCrash = -10
  function crash(pos, speed, normal) {
    const x = pos.x, y = pos.y, z = pos.z
    const pw = clamp(((speed || 33) - 25) / 45, 0.2, 1)
    const R = 8 + 16 * pw
    lastCrash = now
    if (normal && normal.y > 0.3) gN.copy(normal)
    else groundNormal(x, y, z)
    const gx = gN.x, gy_ = gN.y, gz = gN.z, lf = 0.25 + 0.02 * R
    discs.spawn(x + gx * lf, y + gy_ * lf, z + gz * lf, gx, gy_, gz, 0.7, 2, R, 0, 1.0, 0.85, 0.72, 0.55, 1.2)
    discs.spawn(x + gx * 0.1, y + gy_ * 0.1, z + gz * 0.1, gx, gy_, gz, 8, 1.8 + 1.2 * pw, 1.8 + 1.2 * pw, 2, 0, 1, 1, 1, 1)
    blob(x, y + 1.0, z, 0.22, 1.5, 4 + 3 * pw, 1, 0.85, 0.6, 1.4)
    for (let i = 0, c = nq(28 + 24 * pw); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(4, 12 + 12 * pw)
      dust(x + Math.cos(a) * 0.8, y + 0.35, z + Math.sin(a) * 0.8, Math.cos(a) * sp, rr(0.4, 3.2), Math.sin(a) * sp, rr(1.1, 2.2), rr(0.7, 1.1), rr(2.2, 3.6 + 1.6 * pw), 0.38)
    }
    for (let i = 0, c = nq(18 + 16 * pw); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(6, 20 + 10 * pw)
      spark(x, y + 0.3, z, Math.cos(a) * sp, rr(3, 12), Math.sin(a) * sp, rr(0.25, 0.6), rr(0.04, 0.08), true)
    }
    const nd = Math.round(12 + 16 * pw)
    for (let i = 0; i < nd; i++) {
      const a = rnd() * 6.2832, sp = rr(4, 11 + 10 * pw)
      debris.spawn(x + Math.cos(a), y + 0.4, z + Math.sin(a), Math.cos(a) * sp, rr(6, 12 + 8 * pw), Math.sin(a) * sp, rr(2.4, 3.4), rr(0.06, 0.14 + 0.12 * pw), y, 1.3)
    }
    for (let k = 0; k < 2; k++) {
      const s = newRec(R_RING, k ? 0.5 : 0.75)
      if (s < 0) break
      rP0[s] = gx; rP1[s] = gy_; rP2[s] = gz
      rAux[s * 8] = x; rAux[s * 8 + 1] = y; rAux[s * 8 + 2] = z; rAux[s * 8 + 3] = k ? R * 0.6 : R; rAux[s * 8 + 4] = k
      strips.setN(s, 39)
    }
    kickFlash(0.2 + 0.25 * pw, x, y + 3, z)
    if (post && post.triggerShock) {
      if (screenOf(x, y + 1, z)) post.triggerShock(V.x * 0.5 + 0.5, V.y * 0.5 + 0.5, 0.3 + 0.4 * pw)
      else post.triggerShock(0.5, 0.35, 0.2)
    }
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

  // ================= bursts: perfect / land / pickups =================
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

  function land(pos, speed, hard) {
    if (now - lastCrash < 0.15) return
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

  // ================= record update =================
  function updateRecords() {
    if (dynLive <= 0) return
    for (let s = DYN0; s < NSLOTS; s++) {
      const type = rType[s]
      if (!type) continue
      const age = now - rT0[s]
      if (age > rLife[s]) { endRec(s); continue }
      const b = s * CAP
      if (type === R_RING) {
        const a = s * 8, k = age / rLife[s]
        const e = 1 - Math.pow(1 - k, 3)
        const r = rAux[a + 3] * (0.04 + 0.96 * e)
        const gx = rP0[s], gy = rP1[s], gz = rP2[s], inner = rAux[a + 4] > 0
        const lift = 0.5 + 0.04 * r
        const inten = (inner ? 1.0 : 1.7) * Math.pow(1 - k, 1.3)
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
  mkRib(RIB0 + 1, 0.5, 0.05, 1.3, 0, 4) // left hand (wingtip): short, or it runs back into the camera
  mkRib(RIB0 + 2, 0.5, 0.05, 1.3, 0, 4) // right hand (wingtip)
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
    const air = player.mode === 'glide' || player.mode === 'air'
    const hammerOn = air && player.speed > 32
    const tips = player.mode === 'glide' && player.speed > 20
    if (hammerOn || ribs[0].n > 0) thor.getHammerHead(H)
    ribPush(ribs[0], H.x, H.y, H.z, hammerOn)
    for (let k = 0; k < 2; k++) {
      const r = ribs[1 + k]
      if (tips || r.n > 0) thor.getHand(k === 0 ? 'L' : 'R', H)
      ribPush(r, H.x, H.y, H.z, tips)
    }
    if (hammerOn && player.speed > 50) {
      sparkAcc += dt * 30 * Q
      thor.getHammerHead(H)
      while (sparkAcc >= 1) {
        sparkAcc -= 1
        rdir()
        spark(H.x, H.y, H.z, player.vel.x * 0.1 + rx * 3, player.vel.y * 0.1 + ry * 3, player.vel.z * 0.1 + rz * 3, rr(0.2, 0.45), 0.045, rnd() < 0.6, 6)
      }
    }
  }

  // ================= speed streaks, motes, rising air, steps =================
  let windAcc = 0, moteAcc = 0, stepAcc = 0, stepSide = 1, liftAcc = 0, glideAcc = 0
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

    // rising air: pale motes streaming up past Thor, faster in stronger lift
    const wy = player.wind.y
    if (wy > 2 && !frozen) {
      liftAcc += dt * (12 + 3 * wy) * Q
      if (liftAcc > 40) liftAcc = 40
      const rp = player.renderPos
      while (liftAcc >= 1) {
        liftAcc -= 1
        const a = rnd() * 6.2832, r = rr(2, 16)
        P(rp.x + Math.cos(a) * r, rp.y + rr(-14, 6), rp.z + Math.sin(a) * r, player.wind.x * 0.5, wy * rr(0.9, 1.4), player.wind.z * 0.5, rr(0.9, 1.6), rr(0.03, 0.06), 0.02, 0, 0.3,
          0.85, 0.9, 1, rr(0.5, 1.1), 0.06, 1, 0.8, 0, 0.05)
      }
    } else liftAcc = 0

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
  on('crash', (d) => d && d.pos && crash(d.pos, d.speed, d.normal))
  on('perfect', () => perfect())
  on('land', (d) => d && d.pos && land(d.pos, d.speed, d.hard))
  on('getUp', (d) => {
    if (!d || !d.pos) return
    for (let i = 0, c = nq(8); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(1, 3)
      dust(d.pos.x, d.pos.y + 0.1, d.pos.z, Math.cos(a) * sp, rr(0.2, 0.8), Math.sin(a) * sp, rr(0.6, 1.1), 0.35, 1.4, 0.3)
    }
  })
  on('jump', (d) => {
    if (!d || !d.pos || d.blast || d.grip) return // mid-air / on a wall: no ground puff
    for (let i = 0, c = nq(6); i < c; i++) {
      const a = rnd() * 6.2832, sp = rr(1.5, 3.5)
      dust(d.pos.x, d.pos.y + 0.1, d.pos.z, Math.cos(a) * sp, rr(0.2, 1), Math.sin(a) * sp, rr(0.5, 0.9), 0.3, 1.2, 0.3)
    }
  })
  on('bonk', (d) => {
    if (!d || !d.pos) return
    const n = Math.min(1, d.speed / 50)
    for (let i = 0, c = nq(8 + 14 * n); i < c; i++) {
      rdir()
      dust(d.pos.x + rx * 0.5, d.pos.y + 1 + ry * 0.5, d.pos.z + rz * 0.5, rx * 4, rr(0.2, 1.6), rz * 4, rr(0.5, 1.0), 0.3, 1.4, 0.35)
      if (i < 3 + 6 * n) spark(d.pos.x, d.pos.y + 1, d.pos.z, rx * 7, ry * 5 + 1, rz * 7, rr(0.15, 0.35), 0.045, true, 14)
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
  on('ring', (d) => {
    if (d && d.pos) {
      const sp = player.speed
      V.set(player.vel.x, player.vel.y, player.vel.z)
      if (sp > 5) V.multiplyScalar(1 / sp)
      pickup(d.pos.x, d.pos.y, d.pos.z, false, false, sp > 5 ? V : null)
    } else pickupAtThor(false, false)
  })
  on('apple', (d) => { if (d && d.pos) pickup(d.pos.x, d.pos.y, d.pos.z, true, false, null); else pickupAtThor(true, false) })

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
