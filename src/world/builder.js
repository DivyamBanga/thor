// GeoBuilder: a CPU geometry accumulator for Asgard. Every primitive is written straight into
// growable typed arrays with a per-vertex style (albedo, surface kind, glow, AO, roughness), so a
// whole district becomes a handful of draw calls. Primitives can also emit collision triangles.
import * as THREE from 'three'
import { KIND, KIND_ROUGH } from '../render/materials.js'

const _m = new THREE.Matrix4()
const _n = new THREE.Matrix3()
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _d = new THREE.Vector3()
const _e = new THREE.Vector3()
const _f = new THREE.Vector3()
const _col = new THREE.Color()
const UP = new THREE.Vector3(0, 1, 0)

// Living flames registered by any builder, in world space: x, y, z, size per flame. world/flames.js
// turns them into one batch of animated billboards after the modules have built.
export const FLAMES = []

class Grow {
  constructor(n, Type = Float32Array) { this.a = new Type(n); this.n = 0; this.Type = Type }
  reserve(k) {
    if (this.n + k > this.a.length) {
      let len = this.a.length * 2
      while (len < this.n + k) len *= 2
      const b = new this.Type(len); b.set(this.a); this.a = b
    }
  }
  view() { return this.a.subarray(0, this.n) }
}

// Resolve a style into numbers once per primitive.
export function resolveStyle(s) {
  if (s == null) s = {}
  if (typeof s === 'number' || typeof s === 'string' || Array.isArray(s) || s.isColor) s = { color: s }
  const kind = s.kind ?? KIND.PLAIN
  if (s.color == null) _col.set(0xffffff)
  else if (Array.isArray(s.color)) _col.setRGB(s.color[0], s.color[1], s.color[2])
  else _col.set(s.color)
  return {
    r: _col.r, g: _col.g, b: _col.b,
    kind,
    glow: s.glow ?? 0,
    ao: s.ao ?? 1,
    rough: s.rough ?? KIND_ROUGH[kind] ?? 0.8,
    collide: s.collide ?? true,
    aoLow: s.aoLow ?? null, // AO multiplier at the bottom of the primitive (contact darkening)
    jitter: s.jitter ?? 0, // random albedo variation per primitive
  }
}

export class GeoBuilder {
  constructor(name = 'geo', { collision = null, capacity = 1 << 14 } = {}) {
    this.name = name
    this.pos = new Grow(capacity * 3)
    this.nor = new Grow(capacity * 3)
    this.col = new Grow(capacity * 3)
    this.surf = new Grow(capacity * 4)
    this.idx = new Grow(capacity * 3, Uint32Array)
    this.vcount = 0
    this.collision = collision // CollisionWorld or null
    this.stack = [new THREE.Matrix4()]
    this.normalStack = [new THREE.Matrix3()]
    this.flip = [false]
    this.yawStack = [0] // quarter-turn fraction (-0.5..0.5) of the current frame's yaw, packed into surf.x
    this._style = null
    this._yRange = [0, 1]
    this.seed = 1
  }

  get matrix() { return this.stack[this.stack.length - 1] }

  // A living flame whose base sits at this local point. size 1 is a ~3.6 m tall brazier fire.
  flame(x, y, z, size = 1) {
    _v.set(x, y, z).applyMatrix4(this.matrix)
    const e = this.matrix.elements
    FLAMES.push(_v.x, _v.y, _v.z, size * Math.hypot(e[4], e[5], e[6]))
    return this
  }

  // Push a transform. Accepts a Matrix4 or (x,y,z,yaw,pitch,roll,sx,sy,sz)
  push(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1) {
    if (x && x.isMatrix4) _m.copy(x)
    else {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'))
      _m.compose(_v.set(x, y, z), q, _v2.set(sx, sy, sz))
    }
    const top = new THREE.Matrix4().multiplyMatrices(this.matrix, _m)
    this.stack.push(top)
    this.normalStack.push(new THREE.Matrix3().getNormalMatrix(top))
    this.flip.push(top.determinant() < 0)
    // yaw of the local frame about Y: surface textures are laid out in it (see KIND detail in materials.js).
    // Frames are box-symmetric, so only the fraction of a quarter turn matters.
    const e = top.elements
    const fyaw = Math.hypot(e[0], e[2]) >= Math.hypot(e[8], e[10]) ? Math.atan2(-e[2], e[0]) : Math.atan2(e[8], e[10])
    const q = fyaw / (Math.PI / 2)
    this.yawStack.push(q - Math.floor(q + 0.5))
    return this
  }
  pop() { if (this.stack.length > 1) { this.stack.pop(); this.normalStack.pop(); this.flip.pop(); this.yawStack.pop() } return this }

  // ---- low-level vertex writing ----
  _begin(style, yMin = 0, yMax = 1) {
    this._style = resolveStyle(style)
    this._yRange[0] = yMin; this._yRange[1] = yMax
    if (this._style.jitter) {
      const j = 1 + (this._rand() - 0.5) * 2 * this._style.jitter
      this._style.r *= j; this._style.g *= j; this._style.b *= j
    }
    return this._style
  }
  _rand() { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646 }

  // Add a vertex given LOCAL position and LOCAL normal (transformed by the stack).
  _vert(px, py, pz, nx, ny, nz, aoMul = 1) {
    const s = this._style
    _v.set(px, py, pz).applyMatrix4(this.matrix)
    _v2.set(nx, ny, nz).applyMatrix3(this.normalStack[this.normalStack.length - 1]).normalize()
    this.pos.reserve(3); this.nor.reserve(3); this.col.reserve(3); this.surf.reserve(4)
    const p = this.pos.a, n = this.nor.a, c = this.col.a, su = this.surf.a
    let i = this.pos.n
    p[i] = _v.x; p[i + 1] = _v.y; p[i + 2] = _v.z
    n[i] = _v2.x; n[i + 1] = _v2.y; n[i + 2] = _v2.z
    c[i] = s.r; c[i + 1] = s.g; c[i + 2] = s.b
    this.pos.n += 3; this.nor.n += 3; this.col.n += 3
    let ao = s.ao * aoMul
    if (s.aoLow != null) {
      const t = this._yRange[1] > this._yRange[0] ? (py - this._yRange[0]) / (this._yRange[1] - this._yRange[0]) : 1
      ao *= s.aoLow + (1 - s.aoLow) * Math.min(1, Math.max(0, t * 1.6))
    }
    const j = this.surf.n
    su[j] = s.kind + 0.4 * this.yawStack[this.yawStack.length - 1]; su[j + 1] = s.glow; su[j + 2] = ao; su[j + 3] = s.rough
    this.surf.n += 4
    return this.vcount++
  }
  _tri(a, b, c) {
    this.idx.reserve(3)
    const ix = this.idx.a
    if (this.flip[this.flip.length - 1]) { ix[this.idx.n++] = a; ix[this.idx.n++] = c; ix[this.idx.n++] = b }
    else { ix[this.idx.n++] = a; ix[this.idx.n++] = b; ix[this.idx.n++] = c }
    if (this.collision && this._style.collide) {
      const P = this.pos.a
      this.collision.addTriangle(P[a * 3], P[a * 3 + 1], P[a * 3 + 2], P[b * 3], P[b * 3 + 1], P[b * 3 + 2], P[c * 3], P[c * 3 + 1], P[c * 3 + 2])
    }
  }

  // ---- primitives (all in local space of the current transform) ----

  // Flat quad from 4 corners (counter-clockwise when seen from the front).
  quad(a, b, c, d, style) {
    this._begin(style, Math.min(a[1], b[1], c[1], d[1]), Math.max(a[1], b[1], c[1], d[1]))
    _a.set(...a); _b.set(...b); _c.set(...c)
    _e.subVectors(_b, _a); _f.subVectors(_c, _a); _e.cross(_f).normalize()
    const i0 = this._vert(a[0], a[1], a[2], _e.x, _e.y, _e.z)
    const i1 = this._vert(b[0], b[1], b[2], _e.x, _e.y, _e.z)
    const i2 = this._vert(c[0], c[1], c[2], _e.x, _e.y, _e.z)
    const i3 = this._vert(d[0], d[1], d[2], _e.x, _e.y, _e.z)
    this._tri(i0, i1, i2); this._tri(i0, i2, i3)
    return this
  }
  tri(a, b, c, style) {
    this._begin(style, Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1]))
    _a.set(...a); _b.set(...b); _c.set(...c)
    _e.subVectors(_b, _a); _f.subVectors(_c, _a); _e.cross(_f).normalize()
    const i0 = this._vert(a[0], a[1], a[2], _e.x, _e.y, _e.z)
    const i1 = this._vert(b[0], b[1], b[2], _e.x, _e.y, _e.z)
    const i2 = this._vert(c[0], c[1], c[2], _e.x, _e.y, _e.z)
    this._tri(i0, i1, i2)
    return this
  }

  // Axis-aligned box centred at (cx,cy,cz) with full sizes w,h,d. opts: {top:false,bottom:false} to skip faces.
  box(cx, cy, cz, w, h, d, style, opts = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2
    this._begin(style, y0, y1)
    const F = (ax, ay, az, bx, by, bz, cx_, cy_, cz_, dx, dy, dz, nx, ny, nz) => {
      const i0 = this._vert(ax, ay, az, nx, ny, nz), i1 = this._vert(bx, by, bz, nx, ny, nz)
      const i2 = this._vert(cx_, cy_, cz_, nx, ny, nz), i3 = this._vert(dx, dy, dz, nx, ny, nz)
      this._tri(i0, i1, i2); this._tri(i0, i2, i3)
    }
    F(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1) // +z
    F(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1) // -z
    F(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0) // +x
    F(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0) // -x
    if (opts.top !== false) F(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0)
    if (opts.bottom !== false) F(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0)
    return this
  }

  // Box rotated about Y around its centre.
  boxYaw(cx, cy, cz, w, h, d, yaw, style, opts) {
    this.push(cx, cy, cz, yaw)
    this.box(0, 0, 0, w, h, d, style, opts)
    return this.pop()
  }

  // Oriented beam between two points with cross-section w (side) x d (up).
  beam(a, b, w, d, style, up = UP) {
    _a.set(...a); _b.set(...b)
    const len = _a.distanceTo(_b)
    if (len < 1e-5) return this
    const dir = _c.subVectors(_b, _a).divideScalar(len)
    const upv = Math.abs(dir.dot(up)) > 0.98 ? _d.set(1, 0, 0) : _d.copy(up)
    const side = _e.crossVectors(upv, dir).normalize()
    const u = _f.crossVectors(dir, side).normalize()
    const m = new THREE.Matrix4().makeBasis(side, u, dir)
    m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
    this.push(m)
    this.box(0, 0, 0, w, d, len, style)
    return this.pop()
  }

  // Vertical tapered cylinder (or cone/frustum). y0 is the base, h the height.
  cylinder(x, y0, z, r0, r1, h, segs, style, opts = {}) {
    const st = this._begin(style, y0, y0 + h)
    const capTop = opts.capTop ?? r1 > 0, capBottom = opts.capBottom ?? false
    const phase = opts.phase ?? 0
    const slope = (r0 - r1) / Math.max(1e-5, h)
    const nyS = slope / Math.sqrt(1 + slope * slope), nrS = 1 / Math.sqrt(1 + slope * slope)
    const base = this.vcount
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2 + phase
      const cs = Math.cos(t), sn = Math.sin(t)
      this._vert(x + cs * r0, y0, z + sn * r0, cs * nrS, nyS, sn * nrS)
      this._vert(x + cs * r1, y0 + h, z + sn * r1, cs * nrS, nyS, sn * nrS)
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3
      this._tri(a, b, d); this._tri(a, d, c)
    }
    if (capTop && r1 > 0) this._disc(x, y0 + h, z, r1, segs, 1, phase)
    if (capBottom && r0 > 0) this._disc(x, y0, z, r0, segs, -1, phase)
    void st
    return this
  }
  _disc(x, y, z, r, segs, ny, phase = 0) {
    const c = this._vert(x, y, z, 0, ny, 0)
    const base = this.vcount
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2 + phase
      this._vert(x + Math.cos(t) * r, y, z + Math.sin(t) * r, 0, ny, 0)
    }
    for (let i = 0; i < segs; i++) {
      if (ny > 0) this._tri(c, base + i + 1, base + i)
      else this._tri(c, base + i, base + i + 1)
    }
  }

  // Cylinder between two arbitrary points.
  rod(a, b, r0, r1, segs, style, opts) {
    _a.set(...a); _b.set(...b)
    const len = _a.distanceTo(_b)
    if (len < 1e-5) return this
    const q = new THREE.Quaternion().setFromUnitVectors(UP, _c.subVectors(_b, _a).normalize())
    this.push(new THREE.Matrix4().compose(_a, q, _v2.set(1, 1, 1)))
    this.cylinder(0, 0, 0, r0, r1, len, segs, style, opts)
    return this.pop()
  }

  // Ellipsoid / sphere. Optional hemisphere via opts.top (only upper half).
  sphere(x, y, z, rx, ry, rz, segs, rings, style, opts = {}) {
    this._begin(style, y - ry, y + ry)
    const base = this.vcount
    const r0 = opts.top ? Math.floor(rings / 2) : 0
    for (let j = r0; j <= rings; j++) {
      const v = j / rings, phi = v * Math.PI
      const sy = Math.cos(phi), sr = Math.sin(phi)
      for (let i = 0; i <= segs; i++) {
        const t = (i / segs) * Math.PI * 2
        const nx = Math.cos(t) * sr, nz = Math.sin(t) * sr
        this._vert(x + nx * rx, y - sy * ry, z + nz * rz, nx / rx, -sy / ry, nz / rz)
      }
    }
    const rowsN = rings - r0
    for (let j = 0; j < rowsN; j++) {
      for (let i = 0; i < segs; i++) {
        const a = base + j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1
        this._tri(a, d, b); this._tri(a, c, d)
      }
    }
    return this
  }

  // Lathe around Y: profile is [[r, y], ...] from bottom to top.
  lathe(x, z, profile, segs, style, opts = {}) {
    const ys = profile.map((p) => p[1])
    this._begin(style, Math.min(...ys), Math.max(...ys))
    const base = this.vcount
    const n = profile.length
    const phase = opts.phase ?? 0
    for (let j = 0; j < n; j++) {
      const [r, y] = profile[j]
      const p0 = profile[Math.max(0, j - 1)], p1 = profile[Math.min(n - 1, j + 1)]
      let dr = p1[0] - p0[0], dy = p1[1] - p0[1]
      const l = Math.hypot(dr, dy) || 1
      const nr = dy / l, ny = -dr / l
      for (let i = 0; i <= segs; i++) {
        const t = (i / segs) * Math.PI * 2 + phase
        const cs = Math.cos(t), sn = Math.sin(t)
        this._vert(x + cs * r, y, z + sn * r, cs * nr, ny, sn * nr)
      }
    }
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < segs; i++) {
        const a = base + j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1
        this._tri(a, c, d); this._tri(a, d, b)
      }
    }
    if (opts.capTop && profile[n - 1][0] > 0) this._disc(x, profile[n - 1][1], z, profile[n - 1][0], segs, 1, phase)
    return this
  }

  // Vertical prism from a 2D polygon (x,z pairs, counter-clockwise seen from above).
  prism(points, y0, y1, style, opts = {}) {
    this._begin(style, y0, y1)
    const n = points.length
    let area = 0
    for (let i = 0; i < n; i++) { const p = points[i], q = points[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1] }
    const neg = area < 0
    for (let i = 0; i < n; i++) {
      const [ax, az] = points[i], [bx, bz] = points[(i + 1) % n]
      const ex = bx - ax, ez = bz - az, l = Math.hypot(ex, ez) || 1
      const nx = neg ? -ez / l : ez / l, nz = neg ? ex / l : -ex / l
      const i0 = this._vert(ax, y0, az, nx, 0, nz), i1 = this._vert(bx, y0, bz, nx, 0, nz)
      const i2 = this._vert(bx, y1, bz, nx, 0, nz), i3 = this._vert(ax, y1, az, nx, 0, nz)
      if (neg) { this._tri(i0, i1, i2); this._tri(i0, i2, i3) } else { this._tri(i0, i2, i1); this._tri(i0, i3, i2) }
    }
    if (opts.capTop !== false) this._poly(points, y1, 1)
    if (opts.capBottom) this._poly(points, y0, -1)
    return this
  }
  _poly(points, y, ny) {
    const tris = THREE.ShapeUtils.triangulateShape(points.map((p) => new THREE.Vector2(p[0], p[1])), [])
    const base = this.vcount
    for (const p of points) this._vert(p[0], y, p[1], 0, ny, 0)
    for (const t of tris) {
      // orient each triangle so its geometric normal points along ny
      const a = points[t[0]], b = points[t[1]], c = points[t[2]]
      // normal.y of (b-a)x(c-a) in x,y,z with y constant: (bz-az)(cx-ax) - (bx-ax)(cz-az)
      const cy = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])
      if ((cy > 0) === (ny > 0)) this._tri(base + t[0], base + t[1], base + t[2])
      else this._tri(base + t[0], base + t[2], base + t[1])
    }
  }

  // Gabled roof over a w (x) by d (z) footprint, ridge along z, eaves at y, ridge at y+h.
  // opts.overhang extends eaves; opts.gables false to skip end triangles; opts.thickness for slab roofs.
  gableRoof(cx, y, cz, w, d, h, style, opts = {}) {
    const o = opts.overhang ?? 0.6
    const hw = w / 2 + o, hd = d / 2 + (opts.endOverhang ?? o)
    const yE = y - o * (h / (w / 2)) // eave drops with the pitch
    const ridge = [cx, y + h, cz]
    void ridge
    this.quad([cx - hw, yE, cz + hd], [cx, y + h, cz + hd], [cx, y + h, cz - hd], [cx - hw, yE, cz - hd], style)
    this.quad([cx + hw, yE, cz - hd], [cx, y + h, cz - hd], [cx, y + h, cz + hd], [cx + hw, yE, cz + hd], style)
    if (opts.thickness) {
      const t = opts.thickness
      // underside
      this.quad([cx - hw, yE - t, cz - hd], [cx, y + h - t, cz - hd], [cx, y + h - t, cz + hd], [cx - hw, yE - t, cz + hd], opts.underStyle || style)
      this.quad([cx + hw, yE - t, cz + hd], [cx, y + h - t, cz + hd], [cx, y + h - t, cz - hd], [cx + hw, yE - t, cz - hd], opts.underStyle || style)
    }
    if (opts.gables !== false) {
      const gs = opts.gableStyle || style
      const ww = w / 2
      this.tri([cx - ww, y, cz + d / 2], [cx + ww, y, cz + d / 2], [cx, y + h, cz + d / 2], gs)
      this.tri([cx + ww, y, cz - d / 2], [cx - ww, y, cz - d / 2], [cx, y + h, cz - d / 2], gs)
    }
    return this
  }

  // Pyramid / hip roof: square or rectangular base to an apex (or a short ridge).
  hipRoof(cx, y, cz, w, d, h, style, opts = {}) {
    const o = opts.overhang ?? 0.5
    const hw = w / 2 + o, hd = d / 2 + o
    const yE = y - o * 0.5
    const r = opts.ridge ?? 0 // half-length of ridge along z
    const A = [cx - hw, yE, cz + hd], B = [cx + hw, yE, cz + hd], C = [cx + hw, yE, cz - hd], D = [cx - hw, yE, cz - hd]
    const P = [cx, y + h, cz + r], Q = [cx, y + h, cz - r]
    if (r > 0) {
      this.tri(A, B, P, style); this.tri(C, D, Q, style)
      this.quad(B, C, Q, P, style); this.quad(D, A, P, Q, style)
    } else {
      this.tri(A, B, P, style); this.tri(B, C, P, style); this.tri(C, D, P, style); this.tri(D, A, P, style)
    }
    return this
  }

  // Tube along a polyline of [x,y,z] points, radius per point or constant.
  tube(points, radius, segs, style, opts = {}) {
    const n = points.length
    if (n < 2) return this
    const ys = points.map((p) => p[1])
    this._begin(style, Math.min(...ys), Math.max(...ys))
    const base = this.vcount
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), prevN = new THREE.Vector3()
    for (let j = 0; j < n; j++) {
      const p = points[j]
      const pa = points[Math.max(0, j - 1)], pb = points[Math.min(n - 1, j + 1)]
      T.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]).normalize()
      if (j === 0) {
        N.set(0, 1, 0); if (Math.abs(T.dot(N)) > 0.95) N.set(1, 0, 0)
        N.sub(_v.copy(T).multiplyScalar(N.dot(T))).normalize()
      } else {
        // parallel transport
        N.copy(prevN).sub(_v.copy(T).multiplyScalar(prevN.dot(T))).normalize()
      }
      prevN.copy(N)
      B.crossVectors(N, T)
      const r = Array.isArray(radius) ? radius[j] : typeof radius === 'function' ? radius(j / (n - 1)) : radius
      for (let i = 0; i <= segs; i++) {
        const t = (i / segs) * Math.PI * 2
        const cs = Math.cos(t), sn = Math.sin(t)
        const nx = N.x * cs + B.x * sn, ny = N.y * cs + B.y * sn, nz = N.z * cs + B.z * sn
        this._vert(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz)
      }
    }
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < segs; i++) {
        const a = base + j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1
        this._tri(a, c, d); this._tri(a, d, b)
      }
    }
    if (opts.capEnd) {
      const r = Array.isArray(radius) ? radius[n - 1] : typeof radius === 'function' ? radius(1) : radius
      if (r > 0.001) {
        const p = points[n - 1]
        const c = this._vert(p[0], p[1], p[2], T.x, T.y, T.z)
        const ringStart = base + (n - 1) * (segs + 1)
        for (let i = 0; i < segs; i++) this._tri(c, ringStart + i + 1, ringStart + i)
      }
    }
    return this
  }

  // Bake any THREE.BufferGeometry (non-indexed or indexed) with one style.
  geometry(geo, style, matrix = null) {
    const pos = geo.attributes.position, nor = geo.attributes.normal
    let ymin = Infinity, ymax = -Infinity
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < ymin) ymin = y; if (y > ymax) ymax = y }
    if (matrix) this.push(matrix)
    this._begin(style, ymin, ymax)
    const base = this.vcount
    for (let i = 0; i < pos.count; i++) {
      this._vert(pos.getX(i), pos.getY(i), pos.getZ(i), nor ? nor.getX(i) : 0, nor ? nor.getY(i) : 1, nor ? nor.getZ(i) : 0)
    }
    if (geo.index) {
      const ix = geo.index.array
      for (let i = 0; i < ix.length; i += 3) this._tri(base + ix[i], base + ix[i + 1], base + ix[i + 2])
    } else {
      for (let i = 0; i < pos.count; i += 3) this._tri(base + i, base + i + 1, base + i + 2)
    }
    if (matrix) this.pop()
    return this
  }

  // Raw grid helper for heightfields: fn(i,j) -> {x,y,z,nx,ny,nz,r,g,b,kind,ao,glow,rough}
  grid(nx, nz, fn, opts = {}) {
    const base = this.vcount
    this._style = resolveStyle(opts.style || {})
    const collide = opts.collide ?? true
    const cols = nx + 1
    const P = this.pos, N = this.nor, C = this.col, S = this.surf
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const v = fn(i, j)
        P.reserve(3); N.reserve(3); C.reserve(3); S.reserve(4)
        let k = P.n
        P.a[k] = v.x; P.a[k + 1] = v.y; P.a[k + 2] = v.z
        N.a[k] = v.nx; N.a[k + 1] = v.ny; N.a[k + 2] = v.nz
        C.a[k] = v.r; C.a[k + 1] = v.g; C.a[k + 2] = v.b
        P.n += 3; N.n += 3; C.n += 3
        const s = S.n
        S.a[s] = v.kind ?? 0; S.a[s + 1] = v.glow ?? 0; S.a[s + 2] = v.ao ?? 1; S.a[s + 3] = v.rough ?? 0.9
        S.n += 4
        this.vcount++
      }
    }
    const saved = this._style.collide
    this._style.collide = collide
    // Orient triangles to agree with the supplied vertex normals (checked on a middle cell),
    // unless opts.flip forces a winding.
    let flip = opts.flip
    if (flip === undefined) {
      const Pa = this.pos.a, Na = this.nor.a
      const ci = Math.floor(nx / 2), cj = Math.floor(nz / 2)
      const a = base + cj * cols + ci, c = a + cols, d = c + 1
      const ax = Pa[a * 3], ay = Pa[a * 3 + 1], az = Pa[a * 3 + 2]
      const ux = Pa[c * 3] - ax, uy = Pa[c * 3 + 1] - ay, uz = Pa[c * 3 + 2] - az
      const vx = Pa[d * 3] - ax, vy = Pa[d * 3 + 1] - ay, vz = Pa[d * 3 + 2] - az
      const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx
      flip = gx * Na[a * 3] + gy * Na[a * 3 + 1] + gz * Na[a * 3 + 2] < 0
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = base + j * cols + i, b = a + 1, c = a + cols, d = c + 1
        if (opts.skip && opts.skip(i, j)) continue
        if (flip) { this._tri(a, d, c); this._tri(a, b, d) } else { this._tri(a, c, d); this._tri(a, d, b) }
      }
    }
    this._style.collide = saved
    return this
  }

  get triangleCount() { return this.idx.n / 3 }

  // Concatenate builders (same material) into one, for batching many small builders into a few
  // spatial chunks. Collision is not copied (each builder already emitted its own).
  static merge(name, list) {
    let nv = 0, ni = 0
    for (const b of list) { nv += b.vcount; ni += b.idx.n }
    const m = new GeoBuilder(name, { capacity: 16 })
    m.pos.reserve(nv * 3); m.nor.reserve(nv * 3); m.col.reserve(nv * 3); m.surf.reserve(nv * 4); m.idx.reserve(ni)
    let v0 = 0
    for (const b of list) {
      b._sanitize()
      m.pos.a.set(b.pos.view(), v0 * 3)
      m.nor.a.set(b.nor.view(), v0 * 3)
      m.col.a.set(b.col.view(), v0 * 3)
      m.surf.a.set(b.surf.view(), v0 * 4)
      const src = b.idx.view(), dst = m.idx.a, o = m.idx.n
      for (let i = 0; i < src.length; i++) dst[o + i] = src[i] + v0
      m.idx.n += src.length
      v0 += b.vcount
    }
    m.pos.n = nv * 3; m.nor.n = nv * 3; m.col.n = nv * 3; m.surf.n = nv * 4
    m.vcount = nv
    return m
  }

  // Replace NaN / zero-length normals (degenerate lofts, cone tips): one NaN normal shades to a
  // NaN pixel, and bloom spreads that into a black square.
  _sanitize() {
    const N = this.nor.a, n = this.vcount * 3
    let bad = 0
    for (let i = 0; i < n; i += 3) {
      const x = N[i], y = N[i + 1], z = N[i + 2]
      const l = Math.sqrt(x * x + y * y + z * z)
      if (!(l > 1e-6)) { N[i] = 0; N[i + 1] = 1; N[i + 2] = 0; bad++ }
      else if (Math.abs(l - 1) > 1e-3) { N[i] = x / l; N[i + 1] = y / l; N[i + 2] = z / l }
    }
    if (bad) console.warn(`[builder:${this.name}] fixed ${bad} degenerate normals`)
  }

  toGeometry() {
    this._sanitize()
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.view().slice(), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.view().slice(), 3))
    g.setAttribute('color', new THREE.BufferAttribute(this.col.view().slice(), 3))
    g.setAttribute('surf', new THREE.BufferAttribute(this.surf.view().slice(), 4))
    const ix = this.idx.view()
    g.setIndex(new THREE.BufferAttribute(this.vcount > 65535 ? ix.slice() : Uint16Array.from(ix), 1))
    g.computeBoundingSphere(); g.computeBoundingBox()
    return g
  }

  // Split triangles into a grid of cells (by centroid) so each mesh can be frustum culled.
  // Typed arrays + a counting sort: batching merges millions of vertices, so no per-vertex pushes.
  toChunkedGeometries(cell = 180) {
    this._sanitize()
    const P = this.pos.a, N = this.nor.a, C = this.col.a, S = this.surf.a, I = this.idx.view()
    const triCount = I.length / 3
    const bucketOf = new Int32Array(triCount)
    const ids = new Map()
    const counts = []
    for (let t = 0; t < triCount; t++) {
      const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3
      const cx = (P[a] + P[b] + P[c]) / 3, cz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3
      const key = Math.floor(cx / cell) * 100000 + Math.floor(cz / cell)
      let id = ids.get(key)
      if (id === undefined) { id = counts.length; ids.set(key, id); counts.push(0) }
      bucketOf[t] = id
      counts[id]++
    }
    const nb = counts.length
    const start = new Int32Array(nb + 1)
    for (let k = 0; k < nb; k++) start[k + 1] = start[k] + counts[k]
    const order = new Int32Array(triCount)
    const fill = start.slice(0, nb)
    for (let t = 0; t < triCount; t++) order[fill[bucketOf[t]]++] = t
    const stamp = new Int32Array(this.vcount)
    const remap = new Int32Array(this.vcount)
    const verts = new Int32Array(this.vcount)
    const out = []
    for (let k = 0; k < nb; k++) {
      const t0 = start[k], t1 = start[k + 1], mark = k + 1
      let nv = 0
      for (let q = t0; q < t1; q++) {
        const t = order[q] * 3
        for (let j = 0; j < 3; j++) {
          const v = I[t + j]
          if (stamp[v] !== mark) { stamp[v] = mark; remap[v] = nv; verts[nv++] = v }
        }
      }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), surf = new Float32Array(nv * 4)
      for (let n = 0; n < nv; n++) {
        const v3 = verts[n] * 3, v4 = verts[n] * 4, o3 = n * 3, o4 = n * 4
        pos[o3] = P[v3]; pos[o3 + 1] = P[v3 + 1]; pos[o3 + 2] = P[v3 + 2]
        nor[o3] = N[v3]; nor[o3 + 1] = N[v3 + 1]; nor[o3 + 2] = N[v3 + 2]
        col[o3] = C[v3]; col[o3 + 1] = C[v3 + 1]; col[o3 + 2] = C[v3 + 2]
        surf[o4] = S[v4]; surf[o4 + 1] = S[v4 + 1]; surf[o4 + 2] = S[v4 + 2]; surf[o4 + 3] = S[v4 + 3]
      }
      const idx = nv > 65535 ? new Uint32Array((t1 - t0) * 3) : new Uint16Array((t1 - t0) * 3)
      let w = 0
      for (let q = t0; q < t1; q++) {
        const t = order[q] * 3
        idx[w++] = remap[I[t]]; idx[w++] = remap[I[t + 1]]; idx[w++] = remap[I[t + 2]]
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      g.setAttribute('surf', new THREE.BufferAttribute(surf, 4))
      g.setIndex(new THREE.BufferAttribute(idx, 1))
      g.computeBoundingSphere(); g.computeBoundingBox()
      out.push(g)
    }
    return out
  }
}
