// Deterministic random numbers so Asgard is built the same way on every load.

export function hashString(s) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// mulberry32: tiny, fast, good enough for procedural placement.
export class Rng {
  constructor(seed = 1) {
    this.s = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0
  }
  next() {
    let t = (this.s += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a, b) { return a + (b - a) * this.next() }
  int(a, b) { return Math.floor(this.range(a, b + 1)) }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)] }
  chance(p) { return this.next() < p }
  sign() { return this.next() < 0.5 ? -1 : 1 }
  // Roughly normal, mean 0, sd 1.
  gauss() {
    let u = 0, v = 0
    while (u === 0) u = this.next()
    while (v === 0) v = this.next()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }
  fork(label) { return new Rng((this.s ^ hashString(String(label))) >>> 0) }
}
