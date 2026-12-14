// Small math helpers shared by movement, camera and effects.
import * as THREE from 'three'

export const TAU = Math.PI * 2
export const DEG = Math.PI / 180

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
export const saturate = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const lerp = (a, b, t) => a + (b - a) * t
export const invLerp = (a, b, x) => (b === a ? 0 : (x - a) / (b - a))
export const remap = (x, a, b, c, d) => c + (d - c) * saturate(invLerp(a, b, x))
export const smoothstep = (a, b, x) => {
  const t = saturate((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const smootherstep = (a, b, x) => {
  const t = saturate((x - a) / (b - a))
  return t * t * t * (t * (t * 6 - 15) + 10)
}

// Frame-rate independent exponential smoothing: approach target with a half-life in seconds.
export const damp = (a, b, halfLife, dt) => b + (a - b) * Math.pow(2, -dt / Math.max(1e-5, halfLife))
// Same, using a rate (1/s): fraction kept per second = exp(-rate).
export const dampRate = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt)

export function dampVec3(v, target, halfLife, dt) {
  const k = 1 - Math.pow(2, -dt / Math.max(1e-5, halfLife))
  v.x += (target.x - v.x) * k
  v.y += (target.y - v.y) * k
  v.z += (target.z - v.z) * k
  return v
}

export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU
  if (a < 0) a += TAU
  return a - Math.PI
}
export const dampAngle = (a, b, halfLife, dt) => a + wrapAngle(b - a) * (1 - Math.pow(2, -dt / Math.max(1e-5, halfLife)))

export const moveTowards = (a, b, maxDelta) => (Math.abs(b - a) <= maxDelta ? b : a + Math.sign(b - a) * maxDelta)

// Critically damped spring (value + velocity) for snappy-but-smooth motion.
export class Spring {
  constructor(value = 0, frequency = 4, damping = 1) {
    this.value = value
    this.velocity = 0
    this.target = value
    this.frequency = frequency
    this.damping = damping
  }
  update(dt) {
    const w = this.frequency * TAU
    const z = this.damping
    // semi-implicit Euler, sub-stepped for stability
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      const a = -2 * z * w * this.velocity - w * w * (this.value - this.target)
      this.velocity += a * h
      this.value += this.velocity * h
    }
    return this.value
  }
}

export class Spring3 {
  constructor(frequency = 4, damping = 1) {
    this.value = new THREE.Vector3()
    this.velocity = new THREE.Vector3()
    this.target = new THREE.Vector3()
    this.frequency = frequency
    this.damping = damping
  }
  snap(v) {
    this.value.copy(v)
    this.target.copy(v)
    this.velocity.set(0, 0, 0)
  }
  update(dt) {
    const w = this.frequency * TAU
    const z = this.damping
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      const ax = -2 * z * w * this.velocity.x - w * w * (this.value.x - this.target.x)
      const ay = -2 * z * w * this.velocity.y - w * w * (this.value.y - this.target.y)
      const az = -2 * z * w * this.velocity.z - w * w * (this.value.z - this.target.z)
      this.velocity.x += ax * h; this.velocity.y += ay * h; this.velocity.z += az * h
      this.value.x += this.velocity.x * h; this.value.y += this.velocity.y * h; this.value.z += this.velocity.z * h
    }
    return this.value
  }
}

// Project v onto the plane with normal n (n must be unit length).
export function projectOnPlane(v, n, out = v) {
  const d = v.dot(n)
  return out.copy(v).addScaledVector(n, -d)
}

// Rotate vector `from` towards `to` by at most maxAngle radians (both unit vectors).
const _axis = new THREE.Vector3()
const _q = new THREE.Quaternion()
export function rotateTowards(from, to, maxAngle, out = from) {
  const d = clamp(from.dot(to), -1, 1)
  const ang = Math.acos(d)
  if (ang <= maxAngle || ang < 1e-6) return out.copy(to)
  _axis.crossVectors(from, to)
  if (_axis.lengthSq() < 1e-10) {
    // opposite vectors: pick any perpendicular axis
    _axis.set(0, 1, 0).cross(from)
    if (_axis.lengthSq() < 1e-10) _axis.set(1, 0, 0)
  }
  _axis.normalize()
  _q.setFromAxisAngle(_axis, maxAngle)
  return out.copy(from).applyQuaternion(_q)
}

export const hash11 = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453
  return x - Math.floor(x)
}
