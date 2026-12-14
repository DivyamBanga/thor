// COLLECTIBLES: 30 Golden Apples of Idunn, 12 carved Runestones, 9 Beacons, plus the shared glow
// fields (far halos and cylindrical-billboard beams / flames) used by the trials too.
// Placement is deterministic: gameplay POIs first (when the world modules provide them), then
// designed fallbacks derived from layout.js and raycasts, so the counts are always met.
import * as THREE from 'three'
import { player } from '../player/state.js'
import { api } from '../player/api.js'
import { game } from './state.js'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { Rng } from '../core/rng.js'
import { U } from '../render/uniforms.js'
import { KIND } from '../render/materials.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { GeoBuilder } from '../world/builder.js'
import * as L from '../world/layout.js'
import { RUNESTONES } from './lore.js'

export const APPLES_TOTAL = 30
export const BEACONS_TOTAL = 9

const GLSL_HEAD = UNIFORMS_GLSL + NOISE_GLSL + SKY_GLSL + /* glsl */ `
// fraction of light that survives the haze between the camera and wp (for additive glow)
float transmit(vec3 wp) {
  return clamp(atmosphere(vec3(1.0), wp, cameraPosition).r - atmosphere(vec3(0.0), wp, cameraPosition).r, 0.0, 1.0);
}
`

// additive "one-one" blending so shaders output premultiplied light
export function glowMaterial(parameters) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    ...parameters,
    uniforms: Object.assign({}, U, parameters.uniforms || {}),
  })
}
export { GLSL_HEAD }

// ------------------------------------------------------------------------------------------------
// HaloField: instanced camera-facing soft glows that stay visible from far away.
// ------------------------------------------------------------------------------------------------
export class HaloField {
  constructor(scene, max = 112) {
    this.max = max
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage)
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aPos', this.aPos)
    g.setAttribute('aSize', this.aSize)
    g.setAttribute('aColor', this.aColor)
    g.instanceCount = max
    const mat = glowMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aPos; attribute float aSize; attribute vec3 aColor;
        varying vec2 vUv; varying vec3 vCol;
        void main() {
          vec4 mv = viewMatrix * vec4(aPos, 1.0);
          float d = max(-mv.z, 1.0);
          float s = max(aSize, d * 0.007) * step(0.001, aSize);
          float boost = aSize / max(s, 1e-3);
          vCol = aColor * mix(0.45, 1.0, clamp(boost, 0.0, 1.0)) * (0.3 + 0.7 * smoothstep(6.0, 60.0, d));
          mv.xy += position.xy * s;
          vUv = position.xy;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float soft = pow(1.0 - r, 2.6);
          float core = exp(-r * r * 38.0);
          gl_FragColor = vec4(vCol * (soft * 0.7 + core * 1.3), 1.0);
        }`,
    })
    this.mesh = new THREE.Mesh(g, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 30
    scene.add(this.mesh)
    this.free = []
    for (let i = max - 1; i >= 0; i--) this.free.push(i)
    this.dirty = false
    // transient pops
    this.pops = []
    for (let i = 0; i < 14; i++) this.pops.push({ i: this.free.pop(), t: 1, dur: 1, size: 1, r: 1, g: 1, b: 1, x: 0, y: 0, z: 0 })
  }
  alloc() { return this.free.pop() }
  release(i) { if (i == null) return; this.aSize.array[i] = 0; this.free.push(i); this.dirty = true }
  set(i, x, y, z, size, r, g, b) {
    this.aPos.array[i * 3] = x; this.aPos.array[i * 3 + 1] = y; this.aPos.array[i * 3 + 2] = z
    this.aSize.array[i] = size
    this.aColor.array[i * 3] = r; this.aColor.array[i * 3 + 1] = g; this.aColor.array[i * 3 + 2] = b
    this.dirty = true
  }
  // expanding, fading flash
  pop(x, y, z, size, r, g, b, dur = 0.7) {
    let p = null
    for (const q of this.pops) if (q.t >= q.dur) { p = q; break }
    if (!p) p = this.pops[0]
    p.t = 0; p.dur = dur; p.size = size; p.r = r; p.g = g; p.b = b; p.x = x; p.y = y; p.z = z
  }
  update(dt) {
    for (const p of this.pops) {
      if (p.t >= p.dur) { if (this.aSize.array[p.i] !== 0) { this.aSize.array[p.i] = 0; this.dirty = true } continue }
      p.t += dt
      const k = Math.min(1, p.t / p.dur)
      const a = (1 - k) * (1 - k) * 1.6
      this.set(p.i, p.x, p.y, p.z, p.size * (0.4 + 1.8 * Math.sqrt(k)), p.r * a, p.g * a, p.b * a)
    }
    if (this.dirty) {
      this.aPos.needsUpdate = this.aSize.needsUpdate = this.aColor.needsUpdate = true
      this.dirty = false
    }
  }
}

// ------------------------------------------------------------------------------------------------
// CylField: instanced cylindrical billboards standing on a base point (light pillars, flames).
// aSize = (width, height). The fragment shader decides what it draws.
// ------------------------------------------------------------------------------------------------
export class CylField {
  constructor(scene, max, fragmentShader, order = 31) {
    this.max = max
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage)
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.aPhase = new THREE.InstancedBufferAttribute(new Float32Array(max), 1)
    g.setAttribute('aPos', this.aPos)
    g.setAttribute('aSize', this.aSize)
    g.setAttribute('aColor', this.aColor)
    g.setAttribute('aPhase', this.aPhase)
    g.instanceCount = max
    const mat = glowMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aPos; attribute vec2 aSize; attribute vec3 aColor; attribute float aPhase;
        varying vec2 vUv; varying vec3 vCol; varying vec3 vWP; varying float vPh; varying float vNear;
        void main() {
          vec3 toCam = cameraPosition - aPos;
          // beams are way-markers: standing in one should not wash the screen out
          vNear = smoothstep(1.2, 4.0, length(toCam.xz) / max(aSize.x, 0.5));
          vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
          float dist = length(toCam);
          float w = max(aSize.x, dist * 0.0035) * step(0.001, aSize.y);
          vec3 wp = aPos + right * (position.x * 0.5 * w) + vec3(0.0, 1.0, 0.0) * (position.y * aSize.y);
          vUv = position.xy; vCol = aColor * mix(0.5, 1.0, clamp(aSize.x / max(w, 1e-3), 0.0, 1.0)); vWP = wp; vPh = aPhase;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: GLSL_HEAD + 'varying vec2 vUv; varying vec3 vCol; varying vec3 vWP; varying float vPh; varying float vNear;\n' + fragmentShader,
    })
    this.mesh = new THREE.Mesh(g, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
    scene.add(this.mesh)
    this.free = []
    for (let i = max - 1; i >= 0; i--) { this.free.push(i); this.aPhase.array[i] = (i * 0.6180339) % 1 }
    this.dirty = false
  }
  alloc() { return this.free.pop() }
  release(i) { if (i == null) return; this.aSize.array[i * 2] = 0; this.aSize.array[i * 2 + 1] = 0; this.free.push(i); this.dirty = true }
  set(i, x, y, z, w, h, r, g, b) {
    const p = this.aPos.array
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z
    this.aSize.array[i * 2] = w; this.aSize.array[i * 2 + 1] = h
    const c = this.aColor.array
    c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b
    this.dirty = true
  }
  flush() {
    if (!this.dirty) return
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aColor.needsUpdate = true
    this.dirty = false
  }
}

const BEAM_FRAG = /* glsl */ `
const float vBeamFade = 0.03;
void main() {
  float ax = abs(vUv.x);
  float prof = pow(1.0 - ax, 2.2) * 0.8 + exp(-ax * ax * 26.0) * 1.2;
  float fall = pow(1.0 - vUv.y, 1.5) * smoothstep(0.0, vBeamFade, vUv.y);
  float n = vnoise2(vec2(vUv.x * 3.0 + vPh * 13.0, vWP.y * 0.025 - uTime * 0.8));
  float pulse = 0.88 + 0.12 * sin(uTime * 2.1 + vPh * 6.28);
  float t = mix(1.0, transmit(vWP), 0.55);
  gl_FragColor = vec4(vCol * prof * fall * (0.65 + 0.7 * n) * pulse * t * vNear, 1.0);
}`

const FLAME_FRAG = /* glsl */ `
void main() {
  float x = vUv.x, y = vUv.y;
  float t = uTime;
  float n = fbm2(vec2(x * 1.7 + vPh * 9.0, y * 2.3 - t * 2.0));
  float n2 = vnoise2(vec2(x * 3.2 - vPh * 5.0, y * 5.0 - t * 3.6));
  float w = mix(0.9, 0.03, pow(y, 0.8));
  w *= 0.3 + 1.5 * n;
  float d = abs(x) - w;
  float body = smoothstep(0.1, -0.05, d);
  float tip = smoothstep(1.0, 0.5, y + (n2 - 0.5) * 0.45);
  float f = body * tip;
  float g = clamp(y * 1.15 + n * 0.4 - 0.08 - (1.0 - abs(x)) * 0.3, 0.0, 1.0);
  vec3 hot = vec3(1.0, 0.55, 0.12) * 1.9;
  vec3 mid = vec3(1.0, 0.26, 0.02) * 1.6;
  vec3 cool = vec3(0.85, 0.07, 0.0) * 1.1;
  vec3 c = mix(hot, mid, smoothstep(0.0, 0.4, g));
  c = mix(c, cool, smoothstep(0.45, 1.0, g));
  gl_FragColor = vec4(c * f * vCol.r * transmit(vWP), 1.0);
}`

export function createFx(scene) {
  return {
    halo: new HaloField(scene, 128),
    beams: new CylField(scene, 48, BEAM_FRAG, 31),
    flames: new CylField(scene, 12, FLAME_FRAG, 32),
    update(dt) { this.halo.update(dt); this.beams.flush(); this.flames.flush() },
  }
}

// ------------------------------------------------------------------------------------------------
// Placement helpers
// ------------------------------------------------------------------------------------------------
const _v = new THREE.Vector3()
export function makePlacement(ctx) {
  const col = ctx.collision
  const P = {
    // first surface below (x, top, z); -Infinity if none
    surf(x, z, top = 900, drop = 1600) { _v.set(x, top, z); return col.groundBelow(_v, drop) },
    // layout ground height or null
    gh(x, z) { const h = L.groundHeight(x, z); return Number.isFinite(h) ? h : null },
    free(x, y, z, r) { _v.set(x, y, z); return !col.overlapsSphere(_v, r) },
    // lift a point until a sphere of radius r no longer overlaps geometry (max `maxUp`)
    lift(x, y, z, r, maxUp = 6) {
      let up = 0
      while (up < maxUp && !P.free(x, y + up, z, r)) up += 1
      return y + up
    },
    // true ground (not a rooftop) near layout ground height
    groundY(x, z) {
      const g = P.gh(x, z)
      if (g == null) return null
      const s = P.surf(x, z, g + 400, 800)
      if (!Number.isFinite(s)) return g
      return s - g < 4 ? s : null // null: a building stands here
    },
  }
  return P
}

// farthest-point sampling (deterministic): choose up to n items spread out over the realm
function spread(items, n, seed = []) {
  const out = []
  const chosen = seed.slice()
  const pool = items.slice()
  while (out.length < n && pool.length) {
    let bi = 0, bd = -1
    for (let i = 0; i < pool.length; i++) {
      let md = Infinity
      for (const c of chosen) {
        const d = (pool[i].x - c.x) ** 2 + (pool[i].z - c.z) ** 2
        if (d < md) md = d
      }
      if (md === Infinity) md = 1e9 - i
      if (md > bd) { bd = md; bi = i }
    }
    const [it] = pool.splice(bi, 1)
    out.push(it); chosen.push(it)
  }
  return out
}

const rid = (prefix, x, y, z) => `${prefix}${Math.round(x)}_${Math.round(y)}_${Math.round(z)}`
const ang2 = (x, z) => Math.atan2(z, x)

// ================================================================================================
// APPLES
// ================================================================================================
function placeApples(ctx, P) {
  const out = []
  const near = (x, y, z, d) => out.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - z) ** 2 < d * d)
  const add = (x, y, z, minD = 40) => {
    if (out.length >= APPLES_TOTAL || near(x, y, z, minD)) return false
    const ly = P.lift(x, y, z, 1.4, 6)
    out.push({ id: rid('a', x, ly, z), x, y: ly, z })
    return true
  }
  // 1. POIs from world modules
  const pois = ctx.pois.filter((p) => p.type === 'apple-spot')
  for (const p of spread(pois, 16)) add(p.x, p.y + 2.2, p.z, 30)

  // 2. designed fallbacks, interleaved by group for variety
  const groups = []
  const g = (name, list) => groups.push({ name, list, i: 0 })

  g('ground', [
    [28, 62], [-40, 300], [70, 380], [100, -262], [330, -40], [-400, 215], [-380, -230], [-150, 150],
  ].map(([x, z]) => () => { const y = P.groundY(x, z); return y == null ? null : [x, y + 1.9, z] }))

  // rooftops found by raycasting down over the city
  const rr = new Rng('apple-roofs')
  const roofs = []
  for (let i = 0; i < 700 && roofs.length < 80; i++) {
    const a = rr.range(0, Math.PI * 2), r = rr.range(110, 620)
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    const gnd = P.gh(x, z)
    if (gnd == null || !L.isClear(x, z, 0)) continue
    const s = P.surf(x, z, gnd + 400, 800)
    if (Number.isFinite(s) && s - gnd > 16 && s - gnd < 140) roofs.push({ x, y: s + 2.4, z })
  }
  g('roof', spread(roofs, 10).map((p) => () => [p.x, p.y, p.z]))

  const wallThetas = [0.31, 1.05, 1.8, 2.55, 3.3, 4.05, 4.8, 5.55]
  g('wall', wallThetas.map((th) => () => {
    const [x, z] = L.wallPoint(th)
    const gnd = P.gh(x, z) ?? L.ISLAND.plateau
    const s = P.surf(x, z, gnd + 200, 400)
    const top = Number.isFinite(s) && s - gnd > 20 ? s : gnd + L.WALL.towerHeight
    return [x, top + 2.6, z]
  }))

  const isleIds = ['perch', 'raven', 'watch', 'meadow', 'shards', 'anvil', 'twins', 'smithy', 'arch', 'long']
  g('isle', isleIds.map((id) => () => {
    const it = L.ISLES.find((s) => s.id === id)
    if (!it) return null
    const x = it.x + it.r * 0.35, z = it.z - it.r * 0.25
    const s = P.surf(x, z, it.top + 120, 260)
    return [x, (Number.isFinite(s) ? s : it.top) + 2.4, z]
  }))

  const Y = L.YGGDRASIL, bough = Y.boughs[0]
  g('tree', [0.5, 0.78, 0.96].map((t) => () => [
    Y.x + (bough.end[0] - Y.x) * t,
    bough.from + (bough.end[1] - bough.from) * t + bough.r * 0.5 + 6,
    Y.z + (bough.end[2] - Y.z) * t,
  ]))

  g('far', [
    () => [L.LANDMARKS.hlidskjalf.x + 11, L.START.y + 3, L.LANDMARKS.hlidskjalf.z + 4],
    () => [L.HIMINBJORG.x, L.HIMINBJORG.top + L.HIMINBJORG.towerHeight + 4, L.HIMINBJORG.z],
    () => { const p = L.BIFROST.points[3]; return [p[0] + 18, p[1] + 14, p[2]] },
    () => { const p = L.BIFROST.points[5]; return [p[0] - 16, p[1] - 30, p[2]] },
    () => [Y.x + 40, L.YGGDRASIL.top - 20, Y.z],
  ])

  for (let pass = 0; pass < 12 && out.length < APPLES_TOTAL; pass++) {
    for (const gr of groups) {
      while (gr.i < gr.list.length) {
        const f = gr.list[gr.i++]
        const r = f()
        if (r && add(r[0], r[1], r[2], 45)) break
      }
      if (out.length >= APPLES_TOTAL) break
    }
  }
  // 3. last resort: seeded points over the plateau
  const fr = new Rng('apple-fill')
  for (let i = 0; i < 400 && out.length < APPLES_TOTAL; i++) {
    const a = fr.range(0, Math.PI * 2), r = fr.range(60, 600)
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    const gnd = P.gh(x, z)
    if (gnd == null) continue
    const s = P.surf(x, z, gnd + 400, 800)
    add(x, (Number.isFinite(s) ? s : gnd) + 2.4, z, 50)
  }
  return out
}

function createApples(ctx, fx, P) {
  const saved = new Set(store.get('apples', []))
  const list = placeApples(ctx, P)
  const n = list.length
  const b = new GeoBuilder('apple', { collision: null })
  const skin = { color: '#e69510', kind: KIND.GOLD, glow: 0.5, rough: 0.35, collide: false }
  b.sphere(0, 0, 0, 0.62, 0.56, 0.62, 14, 10, skin)
  b.sphere(0, 0.36, 0, 0.5, 0.32, 0.5, 10, 6, { ...skin, color: '#f2b02a', glow: 0.7 })
  b.rod([0, 0.42, 0], [0.06, 0.92, 0], 0.05, 0.035, 5, { color: '#4a3016', kind: KIND.WOOD, collide: false })
  b.push(0.2, 0.84, 0, 0.5, 0, 0.3)
  b.sphere(0.24, 0, 0, 0.34, 0.035, 0.17, 8, 4, { color: '#7bd040', kind: KIND.PLAIN, glow: 0.7, collide: false })
  b.pop()
  const mesh = new THREE.InstancedMesh(b.toGeometry(), ctx.materials.world, Math.max(1, n))
  mesh.frustumCulled = false
  mesh.castShadow = false
  mesh.receiveShadow = false
  ctx.scene.add(mesh)

  for (let i = 0; i < n; i++) {
    const a = list[i]
    a.phase = i * 1.7
    a.collected = saved.has(a.id)
    a.pop = a.collected ? 1 : 0 // 0..1 collect animation progress
    a.halo = fx.halo.alloc()
  }
  let collected = list.filter((a) => a.collected).length
  const q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4()
  const axisY = new THREE.Vector3(0, 1, 0)

  function save() { store.set('apples', list.filter((a) => a.collected).map((a) => a.id)) }

  function update(dt, time) {
    const px = player.pos.x, py = player.pos.y + 1, pz = player.pos.z
    for (let i = 0; i < n; i++) {
      const a = list[i]
      if (a.collected && a.pop >= 1) {
        sc.set(0, 0, 0); pos.set(a.x, a.y, a.z); q.identity()
        mesh.setMatrixAt(i, m4.compose(pos, q, sc))
        continue
      }
      let s = 1.35, bob = Math.sin(time * 1.5 + a.phase) * 0.32, spin = time * 1.1 + a.phase
      if (a.collected) {
        a.pop = Math.min(1, a.pop + dt / 0.4)
        s *= (1 + a.pop * 1.4) * (1 - a.pop * a.pop)
        spin += a.pop * 14
      } else {
        const dx = a.x - px, dy = a.y - py, dz = a.z - pz
        if (dx * dx + dy * dy + dz * dz < 16) collect(a)
      }
      pos.set(a.x, a.y + bob, a.z)
      q.setFromAxisAngle(axisY, spin)
      sc.set(s, s, s)
      mesh.setMatrixAt(i, m4.compose(pos, q, sc))
      if (!a.collected) {
        const pulse = 0.85 + 0.15 * Math.sin(time * 2.4 + a.phase)
        fx.halo.set(a.halo, a.x, a.y + bob, a.z, 2.6, 1.0 * pulse, 0.68 * pulse, 0.18 * pulse)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
  }

  function collect(a) {
    a.collected = true
    a.pop = 0
    collected++
    fx.halo.release(a.halo)
    fx.halo.pop(a.x, a.y, a.z, 7, 1.0, 0.75, 0.25, 0.8)
    api.addStorm(40, 'apple')
    save()
    game.collect.apples = collected
    events.emit('apple', { id: a.id, count: collected, total: n, pos: pos.set(a.x, a.y, a.z) })
  }

  function reset() {
    for (const a of list) {
      a.collected = false; a.pop = 0
      if (a.halo == null) a.halo = fx.halo.alloc()
    }
    collected = 0
    save()
    game.collect.apples = 0
  }

  game.collect.apples = collected
  game.collect.applesTotal = n
  return { list, update, reset, get count() { return collected } }
}

// ================================================================================================
// RUNESTONES
// ================================================================================================
const PLACES = {
  bilskirnir: [270, 232], forge: [-345, -215], southGate: [30, 640], westGate: [-640, 44], valhalla: [160, -150],
  idavoll: [30, 330], thingstead: [-36, -30], hlidskjalf: [-118, -128], breidablik: [-360, 330], gladsheim: [210, -180],
}
function placeStone(ctx, P, lore, taken) {
  const poiList = ctx.pois.filter((p) => p.type === 'rune-spot')
  let cx, cz, cy = null, poi = null
  if (lore.place === 'runeIsle') {
    const it = L.ISLES.find((s) => s.id === 'rune')
    cx = it.x + 38; cz = it.z + 24; cy = it.top
  } else if (lore.place === 'wallGap') {
    const [wx, wz] = L.wallPoint(L.LANDMARKS.wallGap.theta)
    const d = Math.hypot(wx, wz)
    cx = wx - (wx / d) * 26; cz = wz - (wz / d) * 26
  } else [cx, cz] = PLACES[lore.place]
  // a POI within reach of the designed place wins, unless later world geometry has covered it
  let bd = 170 * 170
  for (const p of poiList) {
    if (taken.has(p) || !P.free(p.x, p.y + 2.4, p.z, 1.5)) continue
    const d = (p.x - cx) ** 2 + (p.z - cz) ** 2
    if (d < bd) { bd = d; poi = p }
  }
  if (poi) { taken.add(poi); return { x: poi.x, y: poi.y, z: poi.z } }
  // search for an open spot around the designed place (spiral out to ~170 m)
  for (let k = 0; k < 75; k++) {
    const r = k === 0 ? 0 : 6 + k * 2.2, a = k * 2.399
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r
    let y
    if (cy != null) {
      const s = P.surf(x, z, cy + 60, 140)
      y = Number.isFinite(s) ? s : cy
      if (Math.abs(y - cy) > 6) continue
    } else {
      y = P.groundY(x, z)
      if (y == null) continue
      // prefer flat ground: compare against four neighbours
      let flat = true
      for (const [ox, oz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
        const h = P.gh(x + ox, z + oz)
        if (h == null || Math.abs(h - y) > 0.9) { flat = false; break }
      }
      if (!flat && k < 73) continue
    }
    if (!P.free(x, y + 2.4, z, 2.6)) continue
    return { x, y, z }
  }
  // last resort: the designed place, lifted clear of whatever stands there
  const y = cy ?? P.gh(cx, cz) ?? 300
  return { x: cx, y: P.lift(cx, y, cz, 1.5, 40), z: cz }
}

function stoneGeometries() {
  // body: Gotland picture-stone silhouette (tall slab, flaring shoulders, rounded crown) + rubble
  const sh = new THREE.Shape()
  sh.moveTo(-0.62, 0)
  sh.lineTo(0.62, 0)
  sh.bezierCurveTo(0.7, 0.9, 0.78, 1.8, 0.98, 2.5)
  sh.bezierCurveTo(1.18, 3.1, 1.15, 3.7, 0.5, 4.05)
  sh.bezierCurveTo(0.25, 4.2, -0.25, 4.2, -0.5, 4.05)
  sh.bezierCurveTo(-1.15, 3.7, -1.18, 3.1, -0.98, 2.5)
  sh.bezierCurveTo(-0.78, 1.8, -0.7, 0.9, -0.62, 0)
  const ex = new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 2, curveSegments: 14 })
  ex.translate(0, 0, -0.25)
  const b = new GeoBuilder('runestone', { collision: null })
  b.geometry(ex, { color: '#8c8780', kind: KIND.ROCK, ao: 1, rough: 0.88, collide: false })
  const rock = { color: '#6f6a64', kind: KIND.ROCK, rough: 0.9, collide: false }
  b.sphere(0.9, 0.0, 0.5, 0.62, 0.38, 0.5, 8, 5, rock)
  b.sphere(-0.85, 0.0, -0.35, 0.55, 0.34, 0.45, 8, 5, rock)
  b.sphere(0.2, 0.0, -0.9, 0.5, 0.3, 0.42, 8, 5, rock)
  b.sphere(-0.45, 0.0, 0.8, 0.46, 0.28, 0.4, 8, 5, rock)
  b.sphere(0, -0.05, 0, 1.25, 0.28, 1.0, 10, 4, { color: '#4f5a2c', kind: KIND.TURF, collide: false })
  const body = b.toGeometry()

  // carvings: stroke quads on both faces
  const P = [], S = [], I = []
  const Zf = 0.335
  let vbase = 0
  function stroke(pts, w, closed = false) {
    let s = 0
    const n = pts.length
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], c = pts[(i + 1) % n]
      const dx = c[0] - a[0], dy = c[1] - a[1], len = Math.hypot(dx, dy)
      if (len < 1e-5) continue
      const nx = (-dy / len) * w * 0.5, ny = (dx / len) * w * 0.5
      for (const side of [1, -1]) {
        const xs = side
        P.push((a[0] + nx) * xs, a[1] + ny, Zf * side, (a[0] - nx) * xs, a[1] - ny, Zf * side, (c[0] - nx) * xs, c[1] - ny, Zf * side, (c[0] + nx) * xs, c[1] + ny, Zf * side)
        S.push(s, s, s + len, s + len)
        I.push(vbase, vbase + 1, vbase + 2, vbase, vbase + 2, vbase + 3)
        vbase += 4
      }
      s += len
    }
  }
  // border following the silhouette (open at the base)
  const outline = sh.getPoints(22).filter((p) => p.y > 0.3).map((p) => [p.x * 0.86, 2.0 + (p.y - 2.0) * 0.92])
  stroke(outline, 0.05)
  // spiral crown
  const sp = []
  for (let i = 0; i <= 56; i++) { const t = i / 56, a = t * Math.PI * 4.6, r = 0.05 + t * 0.52; sp.push([Math.cos(a) * r, 3.2 + Math.sin(a) * r]) }
  stroke(sp, 0.05)
  // longship
  const hull = []
  for (let i = 0; i <= 16; i++) { const x = -0.62 + (i / 16) * 1.24; hull.push([x, 1.88 + 0.42 * Math.pow(Math.abs(x) / 0.62, 3.2)]) }
  stroke(hull, 0.055)
  stroke(hull.map((p) => [p[0] * 0.92, p[1] - 0.1 + 0.03]), 0.035)
  stroke([[0, 1.9], [0, 2.7]], 0.045)
  stroke([[-0.34, 2.18], [0.34, 2.18], [0.34, 2.64], [-0.34, 2.64]], 0.04, true)
  stroke([[-0.34, 2.18], [0.34, 2.64]], 0.03)
  stroke([[0.34, 2.18], [-0.34, 2.64]], 0.03)
  for (let i = 0; i < 6; i++) { const x = -0.4 + i * 0.16; stroke([[x, 1.84], [x - 0.05, 1.62]], 0.03) }
  for (let k = 0; k < 2; k++) {
    const wv = []
    for (let i = 0; i <= 18; i++) { const x = -0.66 + (i / 18) * 1.32; wv.push([x, 1.4 - k * 0.15 + Math.sin(i * 1.4 + k) * 0.045]) }
    stroke(wv, 0.035)
  }
  // rune row
  const GLYPHS = [
    [[0.5, 0, 0.5, 1], [0.5, 0.78, 0.9, 1], [0.5, 0.48, 0.9, 0.7]], // fehu
    [[0.5, 0, 0.5, 1], [0.5, 0.75, 0.88, 0.52], [0.88, 0.52, 0.5, 0.3]], // thurs
    [[0.5, 0, 0.5, 1], [0.5, 1, 0.12, 0.65], [0.5, 1, 0.88, 0.65]], // tyr
    [[0.5, 0, 0.5, 1], [0.5, 1, 0.88, 0.8], [0.88, 0.8, 0.5, 0.55], [0.5, 0.55, 0.9, 0]], // raid
    [[0.1, 0, 0.9, 1], [0.1, 1, 0.9, 0]], // gifu
    [[0.2, 0, 0.2, 1], [0.8, 0, 0.8, 1], [0.2, 0.68, 0.8, 0.34]], // hagal
    [[0.15, 0, 0.15, 1], [0.15, 1, 0.5, 0.6], [0.5, 0.6, 0.85, 1], [0.85, 1, 0.85, 0]], // mann
    [[0.5, 0, 0.5, 1], [0.5, 1, 0.88, 0.78], [0.88, 0.78, 0.5, 0.52], [0.5, 0.52, 0.88, 0.28], [0.88, 0.28, 0.5, 0]], // berk
  ]
  const row = [1, 3, 0, 2, 7, 5, 4, 6]
  for (let i = 0; i < 4; i++) {
    const gl = GLYPHS[row[i]], x0 = -0.62 + i * 0.32, y0 = 0.62
    for (const g of gl) stroke([[x0 + g[0] * 0.2, y0 + g[1] * 0.5], [x0 + g[2] * 0.2, y0 + g[3] * 0.5]], 0.04)
  }
  stroke([[-0.66, 0.5], [0.66, 0.5]], 0.035)
  stroke([[-0.68, 1.3], [0.68, 1.3]], 0.035)

  const og = new THREE.BufferGeometry()
  og.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  og.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1))
  og.setIndex(I)
  return { body, carve: og }
}

function createRunes(ctx, fx, P) {
  const saved = new Set(store.get('runes', []))
  const taken = new Set()
  const stones = RUNESTONES.map((lore, i) => {
    const p = placeStone(ctx, P, lore, taken)
    const toward = Math.atan2(-p.x, -p.z)
    return {
      ...lore, x: p.x, y: p.y, z: p.z, revealed: saved.has(lore.id), glow: saved.has(lore.id) ? 1 : 0.2,
      flash: 0, yaw: toward + (i % 3 - 1) * 0.25, scale: 1.2 + (i % 4) * 0.06, phase: i * 2.1,
      halo: fx.halo.alloc(), beam: fx.beams.alloc(),
    }
  })
  const n = stones.length
  const { body, carve } = stoneGeometries()
  const bodyMesh = new THREE.InstancedMesh(body, ctx.materials.world, n)
  bodyMesh.frustumCulled = false
  bodyMesh.castShadow = true
  bodyMesh.receiveShadow = true
  const aGlow = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage)
  const aPh = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
  carve.setAttribute('aGlow', aGlow)
  carve.setAttribute('aPh', aPh)
  const mat = glowMaterial({
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      attribute float aS; attribute float aGlow; attribute float aPh;
      varying float vS; varying float vG; varying float vP; varying vec3 vWP;
      void main() {
        vec4 p = instanceMatrix * vec4(position, 1.0);
        p = modelMatrix * p;
        vWP = p.xyz; vS = aS; vG = aGlow; vP = aPh;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: GLSL_HEAD + /* glsl */ `
      varying float vS; varying float vG; varying float vP; varying vec3 vWP;
      void main() {
        float chase = 0.75 + 0.25 * sin(uTime * 2.3 - vS * 7.0 + vP);
        vec3 c = vec3(1.0, 0.74, 0.34) * vG * chase * (1.0 + uStormPower * 0.6) * 1.9;
        gl_FragColor = vec4(c * transmit(vWP), 1.0);
      }`,
  })
  const carveMesh = new THREE.InstancedMesh(carve, mat, n)
  carveMesh.frustumCulled = false
  carveMesh.renderOrder = 12
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3()
  const axisY = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < n; i++) {
    const s = stones[i]
    q.setFromAxisAngle(axisY, s.yaw)
    pos.set(s.x, s.y - 0.3, s.z)
    sc.setScalar(s.scale)
    m4.compose(pos, q, sc)
    bodyMesh.setMatrixAt(i, m4)
    carveMesh.setMatrixAt(i, m4)
    aPh.array[i] = s.phase
  }
  ctx.scene.add(bodyMesh)
  ctx.scene.add(carveMesh)
  let count = stones.filter((s) => s.revealed).length

  function reveal(s) {
    s.revealed = true
    s.flash = 1
    count++
    store.set('runes', stones.filter((x) => x.revealed).map((x) => x.id))
    game.collect.runes = count
    fx.halo.pop(s.x, s.y + 2.4 * s.scale, s.z, 10, 1.0, 0.72, 0.32, 1.1)
    events.emit('rune', { id: s.id, count, total: n, title: s.title, verse: s.verse.join('\n'), lines: s.verse, pos: pos.set(s.x, s.y + 2, s.z) })
  }

  function update(dt, time) {
    const px = player.pos.x, py = player.pos.y, pz = player.pos.z
    for (let i = 0; i < n; i++) {
      const s = stones[i]
      if (!s.revealed) {
        const dx = s.x - px, dy = s.y + 2 - py, dz = s.z - pz
        if (dx * dx + dy * dy + dz * dz < 81) reveal(s)
      }
      if (s.flash > 0) s.flash = Math.max(0, s.flash - dt / 2.2)
      const target = s.revealed ? 1.0 : 0.2
      s.glow += (target - s.glow) * Math.min(1, dt * 3)
      aGlow.array[i] = s.glow + s.flash * 3.2
      const hy = s.y + 2.4 * s.scale
      const k = s.revealed ? 0.75 : 0.28
      const p = 0.85 + 0.15 * Math.sin(time * 1.8 + s.phase)
      fx.halo.set(s.halo, s.x, hy, s.z, s.revealed ? 4.2 : 3.2, 1.0 * k * p + s.flash * 1.5, 0.72 * k * p + s.flash, 0.34 * k * p + s.flash * 0.4)
      // a faint pillar marks unread stones
      if (s.revealed && s.beam != null) { fx.beams.release(s.beam); s.beam = null }
      else if (!s.revealed && s.beam != null) fx.beams.set(s.beam, s.x, s.y + 4, s.z, 3.0, 70, 0.28, 0.22, 0.14)
    }
    aGlow.needsUpdate = true
  }

  function reset() {
    for (const s of stones) {
      s.revealed = false; s.flash = 0
      if (s.beam == null) s.beam = fx.beams.alloc()
    }
    count = 0
    store.set('runes', [])
    game.collect.runes = 0
  }

  game.collect.runes = count
  game.collect.runesTotal = n
  return { stones, update, reset, get count() { return count } }
}

// ================================================================================================
// BEACONS
// ================================================================================================
function placeBeacons(ctx, P) {
  const out = []
  const near = (x, z, d) => out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < d * d)
  const add = (x, y, z, d = 120) => {
    if (out.length >= BEACONS_TOTAL || near(x, z, d)) return false
    out.push({ id: rid('b', x, y, z), x, y, z })
    return true
  }
  const pois = ctx.pois.filter((p) => p.type === 'beacon-spot')
  for (const p of spread(pois, BEACONS_TOTAL)) add(p.x, p.y, p.z, 60)
  // Hlidskjalf's high seat
  const crown = L.LANDMARKS.hlidskjalf
  if (out.length < BEACONS_TOTAL && !pois.some((p) => Math.hypot(p.x - crown.x, p.z - crown.z) < 120)) {
    const x = crown.x + 30, z = crown.z + 24
    const s = P.surf(x, z, L.START.y + 40, 120)
    add(x, Number.isFinite(s) ? s : L.START.y - 2, z, 60)
  }
  // wall towers
  const ths = [0.2, 0.98, 1.77, 2.55, 3.34, 4.12, 4.9, 5.7]
  for (const th of ths) {
    if (out.length >= BEACONS_TOTAL) break
    const [x, z] = L.wallPoint(th)
    const gnd = P.gh(x, z) ?? L.ISLAND.plateau
    const s = P.surf(x, z, gnd + 220, 440)
    const top = Number.isFinite(s) && s - gnd > 25 ? s : gnd + L.WALL.towerHeight
    add(x, top, z, 150)
  }
  // fill if needed
  const fr = new Rng('beacon-fill')
  for (let i = 0; i < 100 && out.length < BEACONS_TOTAL; i++) {
    const a = fr.range(0, Math.PI * 2), r = fr.range(200, 600)
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    const gnd = P.gh(x, z); if (gnd == null) continue
    const s = P.surf(x, z, gnd + 300, 600)
    add(x, Number.isFinite(s) ? s : gnd, z, 120)
  }
  return out
}

function createBeacons(ctx, fx, P) {
  const saved = new Set(store.get('beacons', []))
  const list = placeBeacons(ctx, P)
  const n = list.length
  const SC = 1.35, BOWL = 5.3 * SC
  // brazier geometry
  const b = new GeoBuilder('beacon', { collision: null })
  const stone = { color: '#5b5750', kind: KIND.STONE, rough: 0.85, aoLow: 0.5, collide: false }
  const iron = { color: '#2d2c33', kind: KIND.IRON, rough: 0.5, collide: false }
  const gold = { color: '#d9a830', kind: KIND.GOLD, rough: 0.3, collide: false }
  b.cylinder(0, 0, 0, 2.9, 2.5, 1.0, 10, stone)
  b.cylinder(0, 1.0, 0, 2.4, 2.1, 0.5, 10, { ...stone, color: '#6a665e' })
  b.cylinder(0, 1.5, 0, 1.1, 0.8, 2.4, 10, iron)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5
    b.rod([Math.cos(a) * 2.3, 1.5, Math.sin(a) * 2.3], [Math.cos(a) * 1.0, 3.9, Math.sin(a) * 1.0], 0.2, 0.14, 6, iron)
  }
  b.lathe(0, 0, [[0.8, 3.7], [1.5, 3.8], [2.35, 4.3], [2.95, 5.0], [3.15, 5.5]], 20, iron)
  b.lathe(0, 0, [[3.15, 5.5], [2.95, 5.4], [2.3, 4.5], [1.5, 4.0]], 20, { ...iron, color: '#1d1c22' })
  b.lathe(0, 0, [[3.2, 5.56], [3.2, 5.34]], 20, gold)
  b.lathe(0, 0, [[2.64, 4.78], [3.1, 5.3]], 20, { color: '#d9a455', kind: KIND.RUNE, glow: 0.6, collide: false })
  b.cylinder(0, 4.9, 0, 2.3, 2.3, 0.1, 16, { color: '#c8440f', kind: KIND.PLAIN, glow: 0.45, collide: false }) // embers
  const mesh = new THREE.InstancedMesh(b.toGeometry(), ctx.materials.world, Math.max(1, n))
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(SC, SC, SC), pv = new THREE.Vector3()
  list.forEach((s, i) => {
    s.lit = saved.has(s.id)
    s.litT = s.lit ? 1 : 0
    s.cx = s.x; s.cy = s.y + BOWL; s.cz = s.z
    s.halo = fx.halo.alloc(); s.flame = fx.flames.alloc(); s.pillar = fx.beams.alloc()
    s.phase = i * 1.37
    pv.set(s.x, s.y, s.z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.9)
    mesh.setMatrixAt(i, m4.compose(pv, q, sc))
  })
  ctx.scene.add(mesh)

  // sparks (Points): rise from lit beacons
  const SPARKS = 26
  const sg = new THREE.BufferGeometry()
  const so = new Float32Array(n * SPARKS * 3), ss = new Float32Array(n * SPARKS), sl = new Float32Array(n * SPARKS)
  for (let i = 0; i < n; i++) for (let k = 0; k < SPARKS; k++) {
    const j = i * SPARKS + k
    so[j * 3] = list[i].cx; so[j * 3 + 1] = list[i].cy; so[j * 3 + 2] = list[i].cz
    ss[j] = ((k * 0.7548776662 + i * 0.317) % 1)
  }
  sg.setAttribute('position', new THREE.BufferAttribute(so, 3))
  sg.setAttribute('aSeed', new THREE.BufferAttribute(ss, 1))
  const aLit = new THREE.BufferAttribute(sl, 1).setUsage(THREE.DynamicDrawUsage)
  sg.setAttribute('aLit', aLit)
  const sparkMat = glowMaterial({
    uniforms: { uPx: { value: 700 } },
    vertexShader: UNIFORMS_GLSL + /* glsl */ `
      attribute float aSeed; attribute float aLit; uniform float uPx;
      varying float vA;
      void main() {
        float t = fract(uTime * (0.16 + aSeed * 0.12) + aSeed * 7.3);
        float h = t * (16.0 + aSeed * 22.0);
        vec3 p = position + vec3(sin(aSeed * 40.0 + t * 5.0) * t * 5.5, h, cos(aSeed * 33.0 + t * 4.0) * t * 5.5);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = 0.32 * (1.0 - t) * aLit;
        gl_PointSize = clamp(sz * uPx / max(-mv.z, 1.0), 0.0, 14.0);
        vA = (1.0 - t) * aLit * (0.6 + 0.4 * sin(uTime * 20.0 + aSeed * 90.0));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        gl_FragColor = vec4(vec3(1.0, 0.55, 0.16) * 3.0 * vA * (1.0 - r * r), 1.0);
      }`,
  })
  const sparks = new THREE.Points(sg, sparkMat)
  sparks.frustumCulled = false
  sparks.renderOrder = 33
  ctx.scene.add(sparks)

  let count = list.filter((s) => s.lit).length
  let allLit = count === n && n > 0
  let auroraBase = null, auroraLast = null, auroraBoost = allLit ? 1 : 0

  function light(s, by) {
    if (s.lit) return
    s.lit = true
    count++
    store.set('beacons', list.filter((x) => x.lit).map((x) => x.id))
    game.collect.beacons = count
    fx.halo.pop(s.cx, s.cy, s.cz, 24, 1.0, 0.62, 0.22, 1.2)
    events.emit('shake', { amount: 0.35, duration: 0.5 })
    events.emit('beacon', { id: s.id, count, total: n, by, pos: pv.set(s.cx, s.cy, s.cz) })
    if (count === n) {
      allLit = true
      events.emit('toast', { title: 'The beacons of Asgard blaze', text: 'The citadel glows from rim to rim.', kind: 'beacon' })
    }
  }

  const off = events.on('bolt', (d) => {
    if (!d || !d.to) return
    let best = null, bd = 16 * 16
    for (const s of list) {
      if (s.lit) continue
      const dx = s.cx - d.to.x, dy = s.cy - d.to.y, dz = s.cz - d.to.z
      const dd = dx * dx + dy * dy + dz * dz
      if (dd < bd) { bd = dd; best = s }
    }
    if (best) light(best, 'bolt')
  })

  function update(dt, time, camera) {
    if (camera) sparkMat.uniforms.uPx.value = (ctx.renderer.domElement.height * 0.5) / Math.tan((camera.fov * Math.PI) / 360)
    const px = player.pos.x, py = player.pos.y + 1, pz = player.pos.z
    let sparkDirty = false
    for (let i = 0; i < n; i++) {
      const s = list[i]
      if (!s.lit && player.boosting) {
        const dx = s.cx - px, dy = s.cy - py, dz = s.cz - pz
        if (dx * dx + dy * dy + dz * dz < 36) light(s, 'touch')
      }
      const prev = s.litT
      s.litT = s.lit ? Math.min(1, s.litT + dt / 1.6) : 0
      const e = 1 - Math.pow(1 - s.litT, 3)
      if (s.litT !== prev) { for (let k = 0; k < SPARKS; k++) sl[i * SPARKS + k] = e; sparkDirty = true }
      const flick = 1 + 0.07 * Math.sin(time * 9 + s.phase) + 0.04 * Math.sin(time * 17 + s.phase * 2)
      if (e > 0.01) {
        const over = 1 + 0.5 * Math.max(0, 1 - s.litT * 4) // flash on ignition
        fx.flames.set(s.flame, s.cx, s.cy - 0.4, s.cz, 8 * e, 15 * e * flick, 1 * over, 0, 0)
        fx.beams.set(s.pillar, s.cx, s.cy + 6 * e, s.cz, 8, 1300 * e, 0.95 * e, 0.62 * e, 0.28 * e)
        fx.halo.set(s.halo, s.cx, s.cy + 5 * e, s.cz, 15 * e, 0.5 * e * flick, 0.26 * e * flick, 0.09 * e * flick)
      } else {
        fx.flames.set(s.flame, s.cx, s.cy, s.cz, 0, 0, 0, 0, 0)
        fx.beams.set(s.pillar, s.cx, s.cy, s.cz, 0, 0, 0, 0, 0)
        const em = 0.35 + 0.15 * Math.sin(time * 1.4 + s.phase)
        fx.halo.set(s.halo, s.cx, s.cy + 0.2, s.cz, 3.2, 0.9 * em, 0.28 * em, 0.07 * em)
      }
    }
    if (sparkDirty) aLit.needsUpdate = true
    // all nine lit: a little more aurora (tracks whatever the time-of-day preset wrote)
    if (allLit || auroraBoost > 0) {
      if (auroraLast == null || Math.abs(U.uAurora.value - auroraLast) > 1e-4) auroraBase = U.uAurora.value
      auroraBoost += ((allLit ? 1 : 0) - auroraBoost) * Math.min(1, dt * 0.5)
      auroraLast = Math.min(1.4, (auroraBase ?? U.uAurora.value) + 0.3 * auroraBoost)
      U.uAurora.value = auroraLast
    }
  }

  function reset() {
    for (const s of list) { s.lit = false; s.litT = 0 }
    for (let k = 0; k < sl.length; k++) sl[k] = 0
    aLit.needsUpdate = true
    count = 0
    allLit = false
    store.set('beacons', [])
    game.collect.beacons = 0
  }

  game.collect.beacons = count
  game.collect.beaconsTotal = n
  return { list, update, reset, light, get count() { return count }, dispose() { off() } }
}

export function createCollectibles(ctx, fx) {
  const P = makePlacement(ctx)
  const apples = createApples(ctx, fx, P)
  const runes = createRunes(ctx, fx, P)
  const beacons = createBeacons(ctx, fx, P)
  return {
    apples, runes, beacons, placement: P,
    update(dt, time, camera) {
      apples.update(dt, time)
      runes.update(dt, time)
      beacons.update(dt, time, camera)
    },
    reset() { apples.reset(); runes.reset(); beacons.reset() },
  }
}
