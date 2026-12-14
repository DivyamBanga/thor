// Mjölnir's storm tether. Anchor picking is a scored candidate search over the anchor proxies the
// world registered (after swing city's hooks.pick: ideal forward/lateral/height targets that grow
// with speed, steep lines preferred, hands alternate, never the same anchor twice), refined by line
// of sight and a 1.3 s forecast. The swing itself is a one-way velocity constraint with asymmetric
// line gravity (the speed engine), a fading pump, and graded releases (early = forward, late = up).
import * as THREE from 'three'
import { SHAPE } from '../world/anchors.js'
import { clamp, smoothstep } from '../core/math.js'

export const G = 23.5

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _d = new THREE.Vector3()
const _v = new THREE.Vector3()
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), faceIndex: 0 }

class Candidate {
  constructor() { this.p = new THREE.Vector3(); this.n = new THREE.Vector3(); this.cost = 0 }
}

export class Tether {
  constructor(collision, anchors) {
    this.collision = collision
    this.anchors = anchors
    this.pool = Array.from({ length: 512 }, () => new Candidate())
    this.count = 0
    this.list = []
    this.near = []
    this.last = new THREE.Vector3(1e9, 1e9, 1e9)
  }

  _push(x, y, z, nx, nz, penalty, ctx) {
    if (this.count >= this.pool.length) return
    // hard rejects and cost (swing city hooks.offer)
    const dx = x - ctx.ox, dy = y - ctx.oy, dz = z - ctx.oz
    const dist2 = dx * dx + dy * dy + dz * dz
    if (dist2 < 49 || dist2 > ctx.reach * ctx.reach) return
    if (y < ctx.floor) return
    const ahead = dx * ctx.cx + dz * ctx.cz
    const across = dx * ctx.rx + dz * ctx.rz
    if (ahead < -9) return
    if (ctx.cruise > 0 && dy < ctx.cruise * Math.max(12, Math.abs(across) * 0.49)) return
    const horiz = Math.hypot(ahead, across)
    const sq = (v) => v * v
    let cost = penalty
      + sq((ahead - ctx.run) / 14) + sq((Math.abs(across) - ctx.width) / 11) + sq((dy - ctx.lift) / 22)
      + sq(Math.max(0, 24 - dy) / 9)
      + sq(Math.max(0, 7 - ahead) / 6) + sq(Math.max(0, 5 - Math.abs(across)) / 4)
      + sq(Math.max(0, horiz - dy * 1.1) / 16)
      + (across * ctx.side < 0 ? 0.35 : 0)
    const lx = x - this.last.x, ly = y - this.last.y, lz = z - this.last.z
    cost += 3 * Math.max(0, 1 - (lx * lx + ly * ly + lz * lz) / 144)
    const c = this.pool[this.count++]
    c.p.set(x, y, z)
    c.n.set(nx, 0, nz)
    c.cost = cost
    c.across = across
  }

  // origin: chest position; vel: velocity; course: flat unit heading; pitch: camera pitch (+up)
  // Returns the best candidate { p, n, across } or null.
  pick(origin, vel, course, pitch, opts = {}) {
    const flat = Math.hypot(vel.x, vel.z)
    const speed = Math.min(50, flat)
    const pc = clamp(Math.sin(pitch) + 0.07, -0.85, 0.85)
    const power = opts.power ? 1 : 0
    const ctx = this._ctx || (this._ctx = {})
    ctx.ox = origin.x; ctx.oy = origin.y; ctx.oz = origin.z
    ctx.cx = course.x; ctx.cz = course.z
    ctx.rx = -course.z; ctx.rz = course.x // right of course
    ctx.run = 19 + 0.5 * speed - 5 * pc + power * 3
    ctx.width = 6 + 0.04 * speed - 2 * pc
    ctx.lift = 31 + 0.2 * speed + 18 * pc + power * 5
    ctx.reach = 100 + 0.4 * speed
    ctx.floor = origin.y + 4
    ctx.side = opts.lastHand === 'R' ? -1 : 1 // prefer the other hand this time
    // fast rising flight: demand clearly higher anchors so a cast never yanks Thor down
    ctx.cruise = vel.y > 8 && flat > 30 ? smoothstep(8, 20, vel.y) * 0.6 : 0
    this.count = 0

    const items = this.anchors.query(origin.x, origin.z, ctx.reach, this.near)
    // ideal flat point ahead and its two lateral variants
    const ix = origin.x + course.x * ctx.run, iz = origin.z + course.z * ctx.run
    const wy = clamp(origin.y + ctx.lift, -1e9, 1e9)
    for (let k = 0; k < items.length; k++) {
      const it = items[k]
      if (it.type === SHAPE.BOX) this._box(it, ix, iz, wy, ctx, course)
      else if (it.type === SHAPE.CYL) this._cyl(it, wy, ctx)
      else if (it.type === SHAPE.SEG) this._seg(it, ix, iz, wy, ctx)
      else this._push(it.x, it.y, it.z, 0, 0, 0.2, ctx)
    }
    if (this.count === 0) return null

    // sort by cost, refine the best 14 with line of sight and a forecast
    const list = this.list
    list.length = 0
    for (let i = 0; i < this.count; i++) list.push(this.pool[i])
    list.sort((a, b) => a.cost - b.cost)
    let best = null
    const n = Math.min(14, list.length)
    const next = _d.copy(origin).addScaledVector(vel, 0.21)
    next.y -= 0.5
    for (let i = 0; i < n; i++) {
      const c = list[i]
      if (best && c.cost >= best.cost) break // costs only grow from here
      if (!this.collision.clear(origin, c.p, 0.9)) continue
      if (!this.collision.clear(next, c.p, 0.9)) c.cost += 5
      if (!opts.quick) c.cost += this.forecast(origin, vel, course, c.p)
      if (!best || c.cost < best.cost) best = c
    }
    return best
  }

  // Box: sample each vertical face that faces the player (two projected points + edges),
  // at the ideal height clamped to the face, plus a roof-lip candidate.
  _box(it, ix, iz, wy, ctx, course) {
    const { cx, cy, cz, hw, hh, hd, cos, sin } = it
    const top = cy + hh, bottom = cy - hh
    const lip = Math.min(1.2, hh * 0.3)
    // player in box local space
    const px = ctx.ox - cx, pz = ctx.oz - cz
    const lpx = px * cos - pz * sin, lpz = px * sin + pz * cos
    const lix0 = ix - cx, liz0 = iz - cz
    const lix = lix0 * cos - liz0 * sin, liz = lix0 * sin + liz0 * cos
    // faces: +x, -x, +z, -z in local space
    for (let f = 0; f < 4; f++) {
      let nx = 0, nz = 0, ext, off
      if (f === 0) { nx = 1; ext = hd; off = hw } else if (f === 1) { nx = -1; ext = hd; off = hw } else if (f === 2) { nz = 1; ext = hw; off = hd } else { nz = -1; ext = hw; off = hd }
      // facing the player?
      const facing = (nx ? lpx * nx : lpz * nz) - off
      if (facing < 0.5) continue
      // world normal
      const wnx = nx * cos + nz * sin, wnz = -nx * sin + nz * cos
      const approach = Math.max(0, -(wnx * ctx.cx + wnz * ctx.cz))
      const penalty = approach > 0.35 ? approach * approach * 1.4 + 2.8 : 0
      const margin = Math.min(0.8, ext * 0.4)
      // projected ideal along the face, plus lateral variants and both edges
      const along = nx ? liz : lix
      const width = ctx.width
      const samples = [along - width * 0.7, along + width * 0.7, -ext + margin, ext - margin]
      const y0 = clamp(wy, bottom + lip, top - lip)
      for (let s = 0; s < samples.length; s++) {
        const t = clamp(samples[s], -ext + margin, ext - margin)
        const lx = nx ? nx * (off + 0.3) : t
        const lz = nx ? t : nz * (off + 0.3)
        const wx = cx + lx * cos + lz * sin, wz = cz - lx * sin + lz * cos
        this._push(wx, y0, wz, wnx, wnz, penalty, ctx)
        if (s < 2) this._push(wx, top - 0.5, wz, wnx, wnz, penalty + 0.25, ctx)
      }
    }
  }

  _cyl(it, wy, ctx) {
    const ang = Math.atan2(ctx.oz - it.z, ctx.ox - it.x)
    const y0 = clamp(wy, it.y0 + 1.5, it.y1 - 0.6)
    for (let k = -1; k <= 1; k++) {
      const a = ang + k * 0.6
      const nx = Math.cos(a), nz = Math.sin(a)
      this._push(it.x + nx * (it.r + 0.3), y0, it.z + nz * (it.r + 0.3), nx, nz, 0, ctx)
    }
    this._push(it.x + Math.cos(ang) * (it.r * 0.8), it.y1 - 0.4, it.z + Math.sin(ang) * (it.r * 0.8), Math.cos(ang), Math.sin(ang), 0.3, ctx)
  }

  _seg(it, ix, iz, wy, ctx) {
    // closest point on the segment to the ideal point, hooked underneath
    const abx = it.bx - it.ax, aby = it.by - it.ay, abz = it.bz - it.az
    const L2 = abx * abx + aby * aby + abz * abz || 1
    for (let k = 0; k < 2; k++) {
      const tx = k === 0 ? ix : ctx.ox, ty = wy, tz = k === 0 ? iz : ctx.oz
      const t = clamp(((tx - it.ax) * abx + (ty - it.ay) * aby + (tz - it.az) * abz) / L2, 0, 1)
      this._push(it.ax + abx * t, it.ay + aby * t - it.r - 0.2, it.az + abz * t, 0, 0, k === 0 ? 0 : 0.6, ctx)
    }
  }

  // Simulate the swing for 7 x 0.19 s and charge for collisions and lost momentum.
  forecast(origin, vel, course, anchor) {
    const p = _a.copy(origin)
    const v = _b.copy(vel)
    const len = p.distanceTo(anchor)
    const speed0 = Math.hypot(vel.x, vel.z)
    let cost = 0
    const dt = 0.19
    for (let i = 0; i < 7; i++) {
      v.y -= G * dt
      const flat = Math.hypot(v.x, v.z)
      const drive = flat < 20 ? 10 : 5
      v.x += course.x * drive * dt
      v.z += course.z * drive * dt
      // rope: remove outward radial velocity when taut, plus a reel/bend toward the anchor
      _c.subVectors(anchor, p)
      const dist = _c.length()
      _c.divideScalar(dist || 1)
      const radial = v.dot(_c)
      if (dist >= len * 0.97 && radial < 0) v.addScaledVector(_c, -radial)
      const bend = Math.min(i === 0 ? 12 : 30, Math.max(0, _c.y * 2) * 10)
      v.addScaledVector(_c, bend * dt)
      const step = v.length() * dt
      if (step > 1e-3) {
        _v.copy(v).divideScalar(step / dt)
        const d = this.collision.raycast(p, _v, step + 0.5)
        if (d !== Infinity) { cost += 15 * (1 - 0.114 * i); break }
      }
      p.addScaledVector(v, dt)
      if ((i === 1 || i === 3) && !this.collision.clear(p, anchor, 1.0)) cost += i === 1 ? 3 : 1.5
    }
    const forward = v.x * course.x + v.z * course.z
    cost += Math.pow(Math.max(0, speed0 * 0.96 - forward) / 18, 2) + Math.pow(Math.max(0, origin.y - p.y) / 7, 2)
    return cost
  }
}

// ---------------------------------------------------------------------------------------------
// Swing constraint state + per-tick update. `sw` is owned by the physics; `pl` is the player.
// ---------------------------------------------------------------------------------------------
export function newSwing() {
  return {
    active: false,
    anchor: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    length: 10,
    age: 0,
    fast: 0, // set at the catch
    tension: 0,
    peak: 0,
    catchSpeed: 0,
    back: false,
  }
}

// One tick of swinging. chest: chest position (updated by caller each tick).
// Returns false when the line should release automatically.
export function swingTick(sw, pl, chest, dt, inp) {
  const v = pl.vel
  sw.age += dt
  const toA = _a.subVectors(sw.anchor, chest)
  const dist = toA.length()
  if (dist < 1e-3) return false
  const axis = toA.divideScalar(dist)
  const speed = v.length()
  const course = inp.course
  const ahead = axis.x * course.x + axis.z * course.z // >0: anchor ahead along the course
  const powered = inp.powered
  const urgency = inp.urgency

  // line ramps taut over ~0.07-0.18 s (faster after a fast catch)
  const taut = smoothstep(0.066 - 0.056 * sw.fast, 0.18 - 0.092 * sw.fast, sw.age + 0.055 * urgency)

  // help: full on the first pass, fading well up the far side
  const help = sw.back ? 0 : 1 - smoothstep(0.38, 0.7, -ahead)
  const low = inp.low, hazard = inp.hazard

  // 1) level-approach rounding: bend a flat approach onto the arc without losing speed
  const radialIn = v.dot(axis)
  if (radialIn > 0 && speed > 6 && v.y < 0.25 * speed) {
    const k = (1 - Math.exp(-9 * dt)) * (1 - Math.max(low, hazard)) * taut
    v.addScaledVector(axis, -radialIn * k)
    const s2 = v.length()
    if (s2 > 1e-4) v.multiplyScalar(speed / s2)
  }

  // 2) asymmetric gravity on the line: heavy going down, light going up
  const heavy = v.y < 0 ? 0.6 + 0.25 * pl.flow : -0.16 * smoothstep(0, 9, v.y)
  v.y -= G * heavy * Math.max(help, 0.35) * taut * dt * (1 - low)

  // 3) pump along the tangent (strong when slow, fades above ~34 m/s)
  const radial2 = v.dot(axis)
  const tan = _b.copy(v).addScaledVector(axis, -radial2)
  const across = tan.length()
  if (across > 0.5) tan.divideScalar(across)
  else {
    tan.set(course.x, 0, course.z).addScaledVector(axis, -(course.x * axis.x + course.z * axis.z))
    const l = tan.length()
    if (l > 1e-4) tan.divideScalar(l)
  }
  const power = (powered ? 5 : 3.4) + 15 * (1 - smoothstep(13, powered ? 38 : 34, across))
  if (sw.back) v.addScaledVector(tan, 2.4 * smoothstep(1, 6, across) * taut * dt)
  else v.addScaledVector(tan, power * help * taut * dt)

  // 4) rope length: only shortens; reels harder near the floor or an obstacle
  const drive = (powered ? 3.4 : 1.8) + Math.max(0, -Math.sin(inp.pitch)) * 13
  const takeUp = Math.max(drive + (31 - drive) * low, 38 * hazard)
  const liftK = smoothstep(0.08, 0.58, axis.y)
  const reel = takeUp * liftK * smoothstep(-12, 5, ahead * dist) * taut
  sw.length = Math.max(3, dist - 0.75, Math.min(sw.length, dist) - reel * dt)

  // 5) the one-way constraint, solved against the sphere at the end of the step
  const vBefore2 = v.lengthSq()
  const rad = v.dot(axis)
  const side2 = Math.max(0, vBefore2 - rad * rad)
  const radius = Math.sqrt(Math.max(0, sw.length * sw.length - side2 * dt * dt))
  const base = Math.min(powered ? 175 : 150, 84 + side2 / dist)
  const reserve = inp.clearance > 7 ? (vBefore2 / Math.max(1, inp.clearance - 7)) : 1400
  const cap = base + sw.fast * (Math.max(260 + side2 / dist, Math.min(1400, reserve)) - base)
  const load = clamp((dist - radius) / dt - rad, 0, dt * cap) * taut
  v.addScaledVector(axis, load)

  // fast catch: feed absorbed energy back as tangential speed
  if (sw.fast > 0 && v.y < 0) {
    const work = vBefore2 - v.lengthSq()
    if (work > 0 && !inp.wallAhead) {
      const radial3 = v.dot(axis)
      const t2 = _c.copy(v).addScaledVector(axis, -radial3)
      const along = t2.length()
      if (along > 0.5) {
        const pump = Math.min(Math.sqrt(along * along + work * sw.fast * 0.93) - along, dt * (340 + 450 * urgency))
        v.addScaledVector(t2.divideScalar(along), pump)
      }
    }
  }

  // 6) steering: rotate horizontal velocity toward the stick, stronger at the loaded bottom
  if (inp.steer > 0.05 && !sw.back) {
    const flat = Math.hypot(v.x, v.z)
    if (flat > 1) {
      const hx = inp.heading.x, hz = inp.heading.z
      const cur = Math.atan2(v.x, v.z), want = Math.atan2(hx, hz)
      let ang = want - cur
      while (ang > Math.PI) ang -= Math.PI * 2
      while (ang < -Math.PI) ang += Math.PI * 2
      const dot = (v.x * hx + v.z * hz) / flat
      const capY = 1.05 + 0.75 * sw.tension + 1.4 * smoothstep(0, 0.6, -dot)
      const yaw = clamp(ang * 6, -capY, capY) * inp.steer * dt
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const nx = v.x * c + v.z * s, nz = -v.x * s + v.z * c
      v.x = nx; v.z = nz
      const lim = powered ? 28 : 22
      if (flat < lim) {
        const add = Math.min(lim - flat, 14 * inp.steer * dt)
        v.x += hx * add; v.z += hz * add
      }
    }
  }

  // tension for release grading
  const t = clamp((load / dt + reel) * 0.022, 0, 1)
  sw.tension += (t - sw.tension) * (1 - Math.exp(-12 * dt))
  if (sw.tension > sw.peak) sw.peak = sw.tension
  // a pendulum swinging back along its own line
  if (sw.age > 0.4 && ahead * dist < -6 && v.x * course.x + v.z * course.z < -2) sw.back = true

  pl.swingPhase = clamp(-ahead * 1.6, -1, 1)
  // keep running while the anchor is at least ~1 m above the chest and not too close
  return dist >= 4 && sw.anchor.y - chest.y >= 0.95
}

// Grade a release and compute the follow-through (pitch-up pull and speed kick).
export function gradeRelease(sw, v, chest, manual, powered) {
  const flat = Math.hypot(v.x, v.z)
  const speed = v.length()
  const angle = Math.atan2(v.y, Math.max(1e-4, flat))
  // speed across the line (tangential)
  const axis = _a.subVectors(sw.anchor, chest).normalize()
  const radial = v.dot(axis)
  const across = Math.sqrt(Math.max(0, speed * speed - radial * radial))
  const loaded = smoothstep(0.102, 0.285, sw.age) * smoothstep(0.08, 0.54, Math.max(sw.tension, sw.peak))
    * smoothstep(13, 31, speed) * smoothstep(8, 19, across)
  const weight = loaded * smoothstep(-0.22, 0.195, angle)
  const timing = smoothstep(0.02, manual ? 0.2 : 0.34, angle) * (1 - 0.45 * smoothstep(0.8, 1.2, angle))
  const quality = loaded * timing * (manual ? 1 : 0.55)
  const rush = smoothstep(57, 97, speed)
  const limit = manual ? 0.99 - 0.246 * rush : 0.82 - 0.24 * rush
  const late = manual ? smoothstep(0.16, 0.42, angle) : 0
  const pw = powered ? 1.15 : 1
  const pull = pw * weight * clamp((limit - angle) * 0.8, 0, (manual ? 0.04 + 0.29 * late : 0.09 + 0.135 * rush) + 0.028 * rush)
  const kick = quality * (manual ? (2 + 0.1 * Math.min(speed, 60)) * (1 - 0.6 * late) : 2.5 + 0.075 * Math.min(speed, 60)) * (1 - rush)
  // grades: a perfect release is a loaded line let go just past the bottom of the arc
  let grade
  if (quality >= 0.85 && angle > 0.1 && angle < 0.62) grade = 'perfect'
  else if (quality >= 0.6) grade = 'great'
  else if (quality >= 0.35) grade = 'good'
  else grade = angle < 0.02 ? 'early' : angle > 0.8 ? 'late' : 'weak'
  return { quality, pull, kick, span: 0.145 + 0.032 * rush, grade, angle }
}
