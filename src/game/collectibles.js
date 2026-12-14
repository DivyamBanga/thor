// COLLECTIBLES: 30 Golden Apples of Idunn, each under a pillar of light, plus the shared glow fields
// (far halos and cylindrical-billboard beams) used by the trials too.
// Placement is deterministic: gameplay POIs first (when the world modules provide them), then
// designed fallbacks derived from layout.js and raycasts. Every apple must be reachable on foot,
// by gliding down from a high point, or by riding a wind up first.
import * as THREE from 'three'
import { player } from '../player/state.js'
import { game } from './state.js'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { Rng } from '../core/rng.js'
import { U } from '../render/uniforms.js'
import { KIND } from '../render/materials.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { GeoBuilder } from '../world/builder.js'
import * as L from '../world/layout.js'
import { defineWinds } from './winds.js'

export const APPLES_TOTAL = 30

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

export function createFx(scene) {
  return {
    halo: new HaloField(scene, 128),
    beams: new CylField(scene, 64, BEAM_FRAG, 31),
    update(dt) { this.halo.update(dt); this.beams.flush() },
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
// High places a glider can start from: the high seat, Bifröst's crest and the top of every wind
// (a glider rides a column to ~20 m under its top). From there the glide loses ~1 m per 6.5 m.
function launchPoints(ctx) {
  const pts = [{ x: L.START.x, y: L.START.y, z: L.START.z }]
  let crest = L.BIFROST.points[0]
  for (const p of L.BIFROST.points) if (p[1] > crest[1]) crest = p
  pts.push({ x: crest[0], y: crest[1], z: crest[2] })
  for (const w of defineWinds(ctx)) pts.push({ x: w.x, y: w.y1 - 20, z: w.z })
  return pts
}

function placeApples(ctx, P) {
  const out = []
  const launch = launchPoints(ctx)
  const reachable = (x, y, z) => launch.some((p) => y <= p.y - 0.16 * Math.hypot(x - p.x, z - p.z))
  const near = (x, y, z, d) => out.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - z) ** 2 < d * d)
  const add = (x, y, z, minD = 40) => {
    if (out.length >= APPLES_TOTAL || near(x, y, z, minD) || !reachable(x, y, z)) return false
    const ly = P.lift(x, y, z, 1.4, 6)
    out.push({ id: rid('a', x, ly, z), x, y: ly, z })
    return true
  }
  // 1. POIs from world modules
  const pois = ctx.pois.filter((p) => p.type === 'apple-spot' && reachable(p.x, p.y + 2.2, p.z))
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
    () => { const s = P.surf(L.HIMINBJORG.x + 40, L.HIMINBJORG.z - 30, L.HIMINBJORG.top + 60, 120); return Number.isFinite(s) ? [L.HIMINBJORG.x + 40, s + 2.4, L.HIMINBJORG.z - 30] : null },
    () => { const p = L.BIFROST.points[3]; return [p[0] + 18, p[1] + 14, p[2]] },
    () => { const p = L.BIFROST.points[5]; return [p[0] - 16, p[1] - 30, p[2]] },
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
    a.halo = a.collected ? null : fx.halo.alloc()
    a.beam = a.collected ? null : fx.beams.alloc()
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
        // a pillar of light marks it from across the realm
        fx.beams.set(a.beam, a.x, a.y + 1, a.z, 2.2, 170, 0.5, 0.36, 0.1)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
  }

  function collect(a) {
    a.collected = true
    a.pop = 0
    collected++
    fx.halo.release(a.halo)
    a.halo = null
    fx.beams.release(a.beam)
    a.beam = null
    fx.halo.pop(a.x, a.y, a.z, 7, 1.0, 0.75, 0.25, 0.8)
    save()
    game.collect.apples = collected
    events.emit('apple', { id: a.id, count: collected, total: n, pos: pos.set(a.x, a.y, a.z) })
  }

  function reset() {
    for (const a of list) {
      a.collected = false; a.pop = 0
      if (a.halo == null) a.halo = fx.halo.alloc()
      if (a.beam == null) a.beam = fx.beams.alloc()
    }
    collected = 0
    save()
    game.collect.apples = 0
  }

  game.collect.apples = collected
  game.collect.applesTotal = n
  return { list, update, reset, get count() { return collected } }
}

export function createCollectibles(ctx, fx) {
  const P = makePlacement(ctx)
  const apples = createApples(ctx, fx, P)
  return {
    apples, placement: P,
    update(dt, time) { apples.update(dt, time) },
    reset() { apples.reset() },
  }
}
