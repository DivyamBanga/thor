// Pooled GPU-driven draw calls: particles, strips, discs, debris. Nothing allocates after creation.
import * as THREE from 'three'
import { particleMaterial, stripMaterial, discMaterial, debrisMaterial } from './shaders.js'

const rnd = Math.random

function quadGeometry() {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2))
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3)) // unused, keeps three happy
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

// Generic instanced ring buffer with an interleaved attribute block.
function instanced(geo, cap, stride, layout) {
  const data = new Float32Array(cap * stride)
  const buf = new THREE.InstancedInterleavedBuffer(data, stride, 1)
  buf.setUsage(THREE.DynamicDrawUsage)
  for (const [name, off] of layout) geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, off))
  return { data, buf }
}

function ringState(cap, stride, geo, buf, data) {
  const s = { cap, cursor: 0, hi: 0, dmin: 1e9, dmax: -1, data }
  s.next = () => {
    const i = s.cursor
    s.cursor = (s.cursor + 1) % cap
    if (i + 1 > s.hi) s.hi = i + 1
    if (i < s.dmin) s.dmin = i
    if (i > s.dmax) s.dmax = i
    return i * stride
  }
  s.flush = () => {
    if (s.dmax < 0) return
    buf.clearUpdateRanges()
    buf.addUpdateRange(s.dmin * stride, (s.dmax - s.dmin + 1) * stride)
    buf.needsUpdate = true
    s.dmin = 1e9; s.dmax = -1
    geo.instanceCount = s.hi
  }
  return s
}

// ---------------------------------------------------------------------------------------------
export function createParticles(scene, shared, cap, depthTest = true) {
  const geo = quadGeometry()
  const STRIDE = 24
  const { data, buf } = instanced(geo, cap, STRIDE, [['aA', 0], ['aB', 4], ['aC', 8], ['aD', 12], ['aE', 16], ['aF', 20]])
  const ring = ringState(cap, STRIDE, geo, buf, data)
  geo.instanceCount = 0
  const mesh = new THREE.Mesh(geo, particleMaterial(shared))
  mesh.material.depthTest = depthTest
  mesh.frustumCulled = false
  mesh.renderOrder = depthTest ? 20 : 23
  mesh.name = depthTest ? 'fx-particles' : 'fx-glow'
  scene.add(mesh)
  // clear: everything starts dead
  for (let i = 0; i < cap; i++) data[i * STRIDE + 3] = -1e4

  let now = 0
  return {
    mesh,
    setNow(t) { now = t },
    // x y z | vx vy vz | life | size0 size1 | gravity drag | r g b intensity | stretch camRel fadePow twinkle | fadeIn mix
    spawn(x, y, z, vx, vy, vz, life, s0, s1, grav, drag, r, g, b, inten, stretch = 0, camRel = 0, fadePow = 1, twinkle = 0, fadeIn = 0.02, dust = 0, gy = -1e5) {
      const o = ring.next(), d = data
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now
      d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life
      d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = grav; d[o + 11] = drag
      d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = inten
      d[o + 16] = stretch; d[o + 17] = camRel; d[o + 18] = fadePow; d[o + 19] = twinkle
      d[o + 20] = fadeIn; d[o + 21] = rnd(); d[o + 22] = dust; d[o + 23] = gy
    },
    flush: ring.flush,
    dispose() { scene.remove(mesh); geo.dispose(); mesh.material.dispose() },
  }
}

// ---------------------------------------------------------------------------------------------
export function createDiscs(scene, shared, cap, depthTest = true) {
  const geo = quadGeometry()
  const STRIDE = 16
  const { data, buf } = instanced(geo, cap, STRIDE, [['aA', 0], ['aB', 4], ['aC', 8], ['aD', 12]])
  const ring = ringState(cap, STRIDE, geo, buf, data)
  geo.instanceCount = 0
  for (let i = 0; i < cap; i++) data[i * STRIDE + 3] = -1e4
  const mesh = new THREE.Mesh(geo, discMaterial(shared))
  mesh.material.depthTest = depthTest
  mesh.frustumCulled = false
  mesh.renderOrder = depthTest ? 19 : 22
  mesh.name = 'fx-discs'
  scene.add(mesh)
  let now = 0
  return {
    mesh,
    setNow(t) { now = t },
    // type 0 ring (thick = relative thickness ~0.08..0.2), 1 flash, 2 scorch
    spawn(x, y, z, nx, ny, nz, life, s0, s1, type, thick, r, g, b, inten) {
      const o = ring.next(), d = data
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now
      d[o + 4] = nx; d[o + 5] = ny; d[o + 6] = nz; d[o + 7] = life
      d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = type; d[o + 11] = thick
      d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = inten
    },
    flush: ring.flush,
    dispose() { scene.remove(mesh); geo.dispose(); mesh.material.dispose() },
  }
}

// ---------------------------------------------------------------------------------------------
export function createDebris(scene, shared, cap) {
  const base = new THREE.IcosahedronGeometry(1, 0)
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', base.getAttribute('position'))
  const STRIDE = 16
  const { data, buf } = instanced(geo, cap, STRIDE, [['aA', 0], ['aB', 4], ['aC', 8], ['aD', 12]])
  const ring = ringState(cap, STRIDE, geo, buf, data)
  geo.instanceCount = 0
  for (let i = 0; i < cap; i++) data[i * STRIDE + 3] = -1e4
  const mesh = new THREE.Mesh(geo, debrisMaterial(shared))
  mesh.frustumCulled = false
  mesh.name = 'fx-debris'
  mesh.castShadow = false
  scene.add(mesh)
  let now = 0
  return {
    mesh,
    setNow(t) { now = t },
    spawn(x, y, z, vx, vy, vz, life, size, groundY, heat) {
      const o = ring.next(), d = data
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now
      d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life
      d[o + 8] = size; d[o + 9] = (rnd() - 0.5) * 18; d[o + 10] = rnd(); d[o + 11] = 0.55 + rnd() * 0.6
      d[o + 12] = groundY; d[o + 13] = heat; d[o + 14] = 0; d[o + 15] = 0
    },
    flush: ring.flush,
    dispose() { scene.remove(mesh); geo.dispose(); mesh.material.dispose() },
  }
}

// ---------------------------------------------------------------------------------------------
// Strips: nSlots polylines of `cap` points each (unused tail points collapse onto the last one).
// Write points with pt(); call flush() once per frame.
export function createStrips(scene, shared, nSlots, cap) {
  const nv = nSlots * cap * 2
  const STRIDE = 10
  const vdata = new Float32Array(nv * STRIDE)
  const vbuf = new THREE.InterleavedBuffer(vdata, STRIDE)
  vbuf.setUsage(THREE.DynamicDrawUsage)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.InterleavedBufferAttribute(vbuf, 3, 0))
  geo.setAttribute('aTan', new THREE.InterleavedBufferAttribute(vbuf, 3, 3))
  geo.setAttribute('aData', new THREE.InterleavedBufferAttribute(vbuf, 4, 6))
  const idx = new Uint16Array(nSlots * (cap - 1) * 6)
  let k = 0
  for (let s = 0; s < nSlots; s++) {
    for (let i = 0; i < cap - 1; i++) {
      const a = (s * cap + i) * 2
      idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + 2
      idx[k++] = a + 1; idx[k++] = a + 3; idx[k++] = a + 2
    }
  }
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  const mesh = new THREE.Mesh(geo, stripMaterial(shared))
  mesh.frustumCulled = false
  mesh.renderOrder = 21
  mesh.name = 'fx-strips'
  scene.add(mesh)

  const sp = new Float32Array(nSlots * cap * 3)
  const sw = new Float32Array(nSlots * cap)
  const si = new Float32Array(nSlots * cap)
  const sh = new Float32Array(nSlots * cap)
  const sn = new Uint8Array(nSlots)
  const used = new Uint8Array(nSlots) // 0 free, 1 in use
  const dirty = new Uint8Array(nSlots) // 1: needs rewrite
  let anyDirty = false

  const api = {
    mesh, cap, sp, sw, si, sh, sn,
    acquire(from, to) {
      for (let i = from; i < to; i++) if (!used[i]) { used[i] = 1; return i }
      return -1
    },
    reserve(i) { used[i] = 1 },
    release(i) { used[i] = 0; if (sn[i] > 0) { sn[i] = 0; dirty[i] = 1; anyDirty = true } },
    setN(i, n) { if (n > 0 || sn[i] > 0) { dirty[i] = 1; anyDirty = true } sn[i] = n },
    pt(slot, i, x, y, z, w, inten, hot) {
      const j = slot * cap + i
      sp[j * 3] = x; sp[j * 3 + 1] = y; sp[j * 3 + 2] = z
      sw[j] = w; si[j] = inten; sh[j] = hot
    },
    flush() {
      if (!anyDirty) return
      for (let s = 0; s < nSlots; s++) {
        if (!dirty[s]) continue
        const n = sn[s]
        // a slot stays dirty while it is in use (it animates); released slots are cleared once
        dirty[s] = n > 0 ? 1 : 0
        let px = 0, py = 1, pz = 0
        for (let i = 0; i < cap; i++) {
          const j0 = s * cap + i
          let a = i < n ? i : n - 1
          const live = n > 0
          if (!live) a = 0
          const ja = s * cap + a
          const jp = s * cap + (a > 0 ? a - 1 : 0)
          const jn = s * cap + (a < n - 1 ? a + 1 : (a > 0 ? a : 0))
          let tx = sp[jn * 3] - sp[jp * 3], ty = sp[jn * 3 + 1] - sp[jp * 3 + 1], tz = sp[jn * 3 + 2] - sp[jp * 3 + 2]
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz)
          if (tl > 1e-6) { tx /= tl; ty /= tl; tz /= tl; px = tx; py = ty; pz = tz } else { tx = px; ty = py; tz = pz }
          const tail = i >= n
          const w = live && !tail ? sw[ja] : 0
          const I = live && !tail ? si[ja] : 0
          const x = live ? sp[ja * 3] : 0, y = live ? sp[ja * 3 + 1] : 0, z = live ? sp[ja * 3 + 2] : 0
          const hot = live ? sh[ja] : 0
          for (let side = -1; side <= 1; side += 2) {
            const o = ((j0 * 2) + (side < 0 ? 0 : 1)) * STRIDE
            vdata[o] = x; vdata[o + 1] = y; vdata[o + 2] = z
            vdata[o + 3] = tx; vdata[o + 4] = ty; vdata[o + 5] = tz
            vdata[o + 6] = side; vdata[o + 7] = w; vdata[o + 8] = I; vdata[o + 9] = hot
          }
        }
      }
      vbuf.needsUpdate = true
      anyDirty = false
      for (let s = 0; s < nSlots; s++) if (dirty[s]) { anyDirty = true; break }
    },
    dispose() { scene.remove(mesh); geo.dispose(); mesh.material.dispose() },
  }
  return api
}
