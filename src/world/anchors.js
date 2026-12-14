// Anchor proxies: simplified shapes that world modules register so the hammer tether knows what it
// can latch onto. The swing picker samples ideal points on these shapes (like swing city's face
// sampling), then confirms line of sight against the real collision BVH.
//
// Shapes
//   box(cx, cy, cz, w, h, d, yaw)  walls, buildings, tower shafts (cy = centre height)
//   cylinder(x, y0, z, r, h)       round towers, columns, trunks
//   segment(a, b, r)               beams, branches, bridge undersides, chains (latch underneath)
//   point(x, y, z)                 spire tips, rings, isolated hooks
export const SHAPE = { BOX: 0, CYL: 1, SEG: 2, PT: 3 }

export class Anchors {
  constructor(cell = 48) {
    this.cell = cell
    this.items = []
    this.grid = new Map()
    this._stamp = 0
    this._marks = null
  }

  _key(ix, iz) { return ix * 73856093 ^ iz * 19349663 }

  _insert(idx, minx, minz, maxx, maxz) {
    const c = this.cell
    const x0 = Math.floor(minx / c), x1 = Math.floor(maxx / c)
    const z0 = Math.floor(minz / c), z1 = Math.floor(maxz / c)
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = this._key(ix, iz)
        let arr = this.grid.get(k)
        if (!arr) { arr = []; this.grid.set(k, arr) }
        arr.push(idx)
      }
    }
  }

  box(cx, cy, cz, w, h, d, yaw = 0) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const item = { type: SHAPE.BOX, cx, cy, cz, hw: w / 2, hh: h / 2, hd: d / 2, yaw, cos, sin }
    const idx = this.items.push(item) - 1
    const ex = Math.abs(cos) * w / 2 + Math.abs(sin) * d / 2
    const ez = Math.abs(sin) * w / 2 + Math.abs(cos) * d / 2
    this._insert(idx, cx - ex, cz - ez, cx + ex, cz + ez)
    return item
  }

  cylinder(x, y0, z, r, h) {
    const item = { type: SHAPE.CYL, x, z, y0, y1: y0 + h, r }
    const idx = this.items.push(item) - 1
    this._insert(idx, x - r, z - r, x + r, z + r)
    return item
  }

  // Long segments are split so the spatial grid stays tight.
  segment(a, b, r = 0.6, maxLen = 40) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
    const len = Math.hypot(dx, dy, dz)
    const n = Math.max(1, Math.ceil(len / maxLen))
    let last = null
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n
      const p = [a[0] + dx * t0, a[1] + dy * t0, a[2] + dz * t0]
      const q = [a[0] + dx * t1, a[1] + dy * t1, a[2] + dz * t1]
      const item = { type: SHAPE.SEG, ax: p[0], ay: p[1], az: p[2], bx: q[0], by: q[1], bz: q[2], r }
      const idx = this.items.push(item) - 1
      this._insert(idx, Math.min(p[0], q[0]) - r, Math.min(p[2], q[2]) - r, Math.max(p[0], q[0]) + r, Math.max(p[2], q[2]) + r)
      last = item
    }
    return last
  }

  // A polyline of segments (e.g. a branch or a bridge edge)
  path(points, r = 0.6) {
    for (let i = 0; i < points.length - 1; i++) this.segment(points[i], points[i + 1], r)
  }

  point(x, y, z, r = 1) {
    const item = { type: SHAPE.PT, x, y, z, r }
    const idx = this.items.push(item) - 1
    this._insert(idx, x - r, z - r, x + r, z + r)
    return item
  }

  // Collect unique items whose cells overlap a circle in xz. Returns a reused array.
  query(x, z, radius, out = []) {
    out.length = 0
    if (!this._marks || this._marks.length < this.items.length) this._marks = new Uint32Array(Math.max(1024, this.items.length * 2))
    const stamp = ++this._stamp
    const c = this.cell
    const x0 = Math.floor((x - radius) / c), x1 = Math.floor((x + radius) / c)
    const z0 = Math.floor((z - radius) / c), z1 = Math.floor((z + radius) / c)
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const arr = this.grid.get(this._key(ix, iz))
        if (!arr) continue
        for (let i = 0; i < arr.length; i++) {
          const idx = arr[i]
          if (this._marks[idx] === stamp) continue
          this._marks[idx] = stamp
          out.push(this.items[idx])
        }
      }
    }
    return out
  }

  get count() { return this.items.length }
}
