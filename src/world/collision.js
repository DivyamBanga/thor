// CollisionWorld: one BVH over every solid triangle in Asgard. Gives raycasts (hammer throws,
// line of sight), sphere sweeps (camera, fast flight) and capsule push-out (Thor's body).
import * as THREE from 'three'
import { MeshBVH, CENTER } from 'three-mesh-bvh'

const _ray = new THREE.Ray()
const _box = new THREE.Box3()
const _seg = new THREE.Line3()
const _p1 = new THREE.Vector3()
const _p2 = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _start = new THREE.Vector3()
const _sphere = new THREE.Sphere()
const _closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }

export class CollisionWorld {
  constructor() {
    this.data = new Float32Array(1 << 20)
    this.n = 0
    this.bvh = null
    this.geometry = null
    this.surfaceTags = [] // optional per-triangle tag ranges [startTri, endTri, tag]
    this._tagStart = 0
    this._tag = 0
  }

  get triangleCount() { return this.n / 9 }

  _reserve(k) {
    if (this.n + k > this.data.length) {
      let len = this.data.length * 2
      while (len < this.n + k) len *= 2
      const b = new Float32Array(len); b.set(this.data.subarray(0, this.n)); this.data = b
    }
  }

  addTriangle(ax, ay, az, bx, by, bz, cx, cy, cz) {
    this._reserve(9)
    const d = this.data
    let i = this.n
    d[i++] = ax; d[i++] = ay; d[i++] = az
    d[i++] = bx; d[i++] = by; d[i++] = bz
    d[i++] = cx; d[i++] = cy; d[i++] = cz
    this.n = i
  }

  // Collision-only oriented box (centre, full sizes, yaw about Y).
  addBox(cx, cy, cz, w, h, d, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const P = []
    for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) {
      const lx = x * w / 2, lz = z * d / 2
      P.push([cx + lx * c + lz * s, cy + y * h / 2, cz - lx * s + lz * c])
    }
    const F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]]
    for (const [a, b, cc, dd] of F) {
      this.addTriangle(...P[a], ...P[b], ...P[cc])
      this.addTriangle(...P[a], ...P[cc], ...P[dd])
    }
  }

  // Bake a BufferGeometry (optionally transformed) into the collision soup.
  addGeometry(geo, matrix = null) {
    const pos = geo.attributes.position
    const idx = geo.index
    const v = (i, out) => { out.fromBufferAttribute(pos, i); if (matrix) out.applyMatrix4(matrix); return out }
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3()
    const count = idx ? idx.count : pos.count
    for (let i = 0; i < count; i += 3) {
      const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2
      v(a, A); v(b, B); v(c, C)
      this.addTriangle(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z)
    }
  }

  build() {
    const pos = this.data.slice(0, this.n)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    // MeshBVH wants an index
    const tri = this.n / 9
    const index = tri * 3 > 65535 ? new Uint32Array(tri * 3) : new Uint16Array(tri * 3)
    for (let i = 0; i < index.length; i++) index[i] = i
    g.setIndex(new THREE.BufferAttribute(index, 1))
    this.geometry = g
    this.bvh = new MeshBVH(g, { strategy: CENTER, maxLeafSize: 8, setBoundingBox: true })
    this.data = null
    return this
  }

  // First hit along a ray. Returns distance (Infinity if none) and fills out {point, normal}.
  raycast(origin, dir, far = 1e5, out = null) {
    if (!this.bvh) return Infinity
    _ray.origin.copy(origin); _ray.direction.copy(dir)
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, far)
    if (!hit) return Infinity
    if (out) {
      out.point.copy(hit.point)
      if (hit.face) {
        out.normal.copy(hit.face.normal)
        if (out.normal.dot(dir) > 0) out.normal.negate()
      }
      out.faceIndex = hit.faceIndex
    }
    return hit.distance
  }

  // Line of sight between two points (true if clear).
  clear(a, b, pad = 0.05) {
    _dir.subVectors(b, a)
    const len = _dir.length()
    if (len < 1e-4) return true
    _dir.divideScalar(len)
    return this.raycast(a, _dir, Math.max(0, len - pad)) === Infinity
  }

  // Closest surface point within maxDist. Returns distance or Infinity; fills out.point / out.normal(approx)
  closest(p, maxDist = 50, out = null) {
    if (!this.bvh) return Infinity
    const r = this.bvh.closestPointToPoint(p, _closest, 0, maxDist)
    if (!r) return Infinity
    if (out) {
      out.point.copy(_closest.point)
      if (out.normal) {
        out.normal.subVectors(p, _closest.point)
        const l = out.normal.length()
        if (l > 1e-6) out.normal.divideScalar(l); else out.normal.set(0, 1, 0)
      }
    }
    return _closest.distance
  }

  // Swept sphere from a to b by conservative advancement. Returns fraction t in [0,1] of first
  // contact (1 if clear) and fills out.point/out.normal at contact.
  sphereCast(a, b, radius, out = null, maxIter = 24) {
    if (!this.bvh) return 1
    _dir.subVectors(b, a)
    const len = _dir.length()
    if (len < 1e-6) return 1
    _dir.divideScalar(len)
    let t = 0
    _start.copy(a)
    for (let i = 0; i < maxIter; i++) {
      const remain = len - t
      const d = this.bvh.closestPointToPoint(_start, _closest, 0, remain + radius + 0.5) ? _closest.distance : Infinity
      if (d <= radius + 0.01) {
        if (out) {
          out.point.copy(_closest.point)
          out.normal.subVectors(_start, _closest.point)
          const l = out.normal.length()
          if (l > 1e-6) out.normal.divideScalar(l); else out.normal.copy(_dir).negate()
        }
        return Math.max(0, t / len)
      }
      if (d === Infinity) return 1
      const step = Math.max(0.02, d - radius)
      t += step
      if (t >= len) return 1
      _start.copy(a).addScaledVector(_dir, t)
    }
    return t / len
  }

  // Push a capsule (segment start->end, radius) out of all geometry. Modifies start/end in place.
  // Returns number of contacts; fills contact info into out { normal (averaged), ground (bool), maxUp }
  // out.normals (optional array of Vector3) receives up to 6 distinct contact normals, so a caller
  // can clip velocity against every plane it touches (corners and creases), not just the average.
  resolveCapsule(start, end, radius, out = null) {
    if (!this.bvh) return 0
    _seg.start.copy(start); _seg.end.copy(end)
    let contacts = 0
    let nx = 0, ny = 0, nz = 0, maxUp = -1
    const planes = out && out.normals
    let np = 0
    for (let iter = 0; iter < 3; iter++) {
      _box.makeEmpty(); _box.expandByPoint(_seg.start); _box.expandByPoint(_seg.end)
      _box.min.addScalar(-radius); _box.max.addScalar(radius)
      let moved = false
      this.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri) => {
          const dist = tri.closestPointToSegment(_seg, _p1, _p2)
          if (dist < radius) {
            const depth = radius - dist
            _tmp.subVectors(_p2, _p1)
            const l = _tmp.length()
            if (l > 1e-6) _tmp.divideScalar(l)
            else { tri.getNormal(_tmp) }
            _seg.start.addScaledVector(_tmp, depth)
            _seg.end.addScaledVector(_tmp, depth)
            nx += _tmp.x * depth; ny += _tmp.y * depth; nz += _tmp.z * depth
            if (_tmp.y > maxUp) maxUp = _tmp.y
            if (planes && np < planes.length) {
              let dup = false
              for (let k = 0; k < np; k++) if (planes[k].dot(_tmp) > 0.985) { dup = true; break }
              if (!dup) planes[np++].copy(_tmp)
            }
            contacts++
            moved = true
          }
          return false
        },
      })
      if (!moved) break
    }
    if (out) {
      const l = Math.hypot(nx, ny, nz)
      if (l > 1e-6) out.normal.set(nx / l, ny / l, nz / l); else out.normal.set(0, 0, 0)
      out.maxUp = maxUp
      out.ground = maxUp > 0.55
      out.count = np
    }
    start.copy(_seg.start); end.copy(_seg.end)
    return contacts
  }

  // Quick overlap test of a sphere.
  overlapsSphere(c, r) {
    if (!this.bvh) return false
    _sphere.center.copy(c); _sphere.radius = r
    return this.bvh.intersectsSphere(_sphere)
  }

  // Height of the first surface below p (within maxDrop). Returns y or -Infinity.
  groundBelow(p, maxDrop = 500, outNormal = null) {
    _dir.set(0, -1, 0)
    const hit = { point: _p1, normal: outNormal || _p2, faceIndex: 0 }
    const d = this.raycast(p, _dir, maxDrop, hit)
    return d === Infinity ? -Infinity : p.y - d
  }
}
