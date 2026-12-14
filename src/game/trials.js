// TRIALS: five timed rune-ring races. Carved stone rings with gold inlay and living runes, a
// 3-2-1 countdown, splits, medals and persistent bests. Ring passes use a swept segment test
// (last frame position -> this frame) against the ring disc, with a generous margin.
import * as THREE from 'three'
import { player } from '../player/state.js'
import { api } from '../player/api.js'
import { game } from './state.js'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { KIND } from '../render/materials.js'
import { GeoBuilder } from '../world/builder.js'
import * as L from '../world/layout.js'
import { glowMaterial, GLSL_HEAD } from './collectibles.js'

// ---- tuning -------------------------------------------------------------------------------------
export const RING_RADIUS = 13 // clear opening
const HIT_MARGIN = 3 // swept test accepts passes up to RING_RADIUS + HIT_MARGIN from the centre
const MEDAL_SPEED = { gold: 55, silver: 42, bronze: 30 } // average m/s along the route (a route may carry its own `speed`)
const RING_STORM = 26 // tuned so a ring pays for ~80 m of boosting or 130 m of cruising, double that cost above the soft ceiling
const START_TRIGGER = 9 // radius of the start rune circle trigger
const POOL = 5

const gnd = (x, z) => { const h = L.groundHeight(x, z); return Number.isFinite(h) ? h : L.ISLAND.plateau }
const G = (x, dy, z) => [x, gnd(x, z) + dy, z]
// inward funnel around (cx, cz) from the point (sx, sz): constant ring spacing, so no ring is behind the start
function funnel(cx, cz, sx, sz, r1, space, n, dir, y0, y1) {
  const r0 = Math.hypot(sx - cx, sz - cz), out = []
  let a = Math.atan2(sz - cz, sx - cx)
  for (let k = 1; k <= n; k++) {
    const r = r0 + (r1 - r0) * (k / n)
    a += dir * space / r
    out.push([cx + Math.cos(a) * r, y0 + (y1 - y0) * (k - 1) / (n - 1), cz + Math.sin(a) * r])
  }
  return out
}

// ---- the five routes ------------------------------------------------------------------------------
function defineRoutes() {
  const H = L.LANDMARKS.hlidskjalf
  const routes = []

  // 1. The First Thunder: down Hlidskjalf's crag in a spiral, then through the towers to the Thingstead
  routes.push({
    id: 'thunder', name: 'The First Thunder', speed: { gold: 62, silver: 46, bronze: 32 }, // medal speeds are ~85/62/42% of what a perfect-aim boosting bot averages (73 m/s here)
    desc: "Leap from Odin's high seat and carve down through the city of towers to the Thingstead.",
    start: { x: H.x, z: H.z, y: L.START.y, snap: 6 },
    rings: [
      ...funnel(0, 40, H.x, H.z, 75, 85, 8, -1, 705, 390),
    ],
  })

  // 2. Bifrost Run: weave over and under the burning bridge to Himinbjorg
  {
    const curve = new THREE.CatmullRomCurve3(L.BIFROST.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal')
    const len = curve.getLength()
    const pattern = [26, 26, 26, -32, -32, -32, 26, 26, 26, -32, -32, -32, 26, 26, 26, -32, 26, 30] // over/under in runs of three: no ring-to-ring pitch reversals
    const rings = []
    const n = 18
    let side = 1
    const p = new THREE.Vector3(), q = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const u = (70 + (i / (n - 1)) * (len - 140)) / len
      curve.getPointAt(u, p); curve.getPointAt(Math.min(1, u + 0.01), q)
      const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1
      const dy = pattern[i % pattern.length]
      // crossing from over to under the deck means passing round its edge: park the pair beside it
      const lo = i > 0 && pattern[(i - 1) % pattern.length] * dy < 0, hi = i < n - 1 && pattern[(i + 1) % pattern.length] * dy < 0
      if (hi && !lo) side = Math.abs(side)
      const lat = lo || hi ? side * 34 : 10 + Math.sin(i * 0.9) * 6
      rings.push({ pos: [p.x + (-dz / l) * lat, p.y + dy, p.z + (dx / l) * lat], push: dy < 0 ? -1 : 1 })
    }
    routes.push({
      id: 'bifrost', name: 'Bifrost Run', speed: { gold: 58, silver: 43, bronze: 30 }, // bot: 68
      desc: 'From the gate, weave over and under the burning bridge all the way to Himinbjorg.',
      start: { x: 0, z: 668, y: 308, snap: 14 },
      rings,
    })
  }

  // 3. Roots and Boughs: glide down to the first root arch, loop its tail, spiral up the air beside the
  // World-Ash and come home along the East Bough. Ring spacing stays near 80-100 m so every ring's storm
  // refill pays for the flight to the next one, even on the climb.
  {
    const Y = L.YGGDRASIL, R0 = Y.roots[0]
    const hd = Math.hypot(R0.to[0] - Y.x, R0.to[1] - Y.z)
    const wx = (R0.to[0] - Y.x) / hd, wz = (R0.to[1] - Y.z) / hd // along the root
    const ux = wz, uz = -wx // across it, toward the city
    const at = (s, a, y) => [Y.x + s * ux + a * wx, y, Y.z + s * uz + a * wz]
    const cs = 45, ca = 0.7 * hd // the arch: ring just under the root's span
    const R = 375, A = ca + R // the approach and the loop round the tail share one circle about (cs, A)
    const st = { s: -236, a: 1618, y: 313 } // start in root coordinates
    const rings = []
    const n1 = 5, n2 = 8, total = n1 + n2 + 1, yArch = 80
    const e0 = { s: cs - R, a: A }
    const yAt = (i) => st.y + (yArch - st.y) * (i / total)
    for (let k = 1; k <= n1; k++) { const f = k / (n1 + 1); rings.push(at(st.s + (e0.s - st.s) * f, st.a + (e0.a - st.a) * f, yAt(k))) }
    for (let j = 0; j < n2; j++) { const f = Math.PI + (j * Math.PI) / 16; rings.push(at(cs + Math.cos(f) * R, A + Math.sin(f) * R, yAt(n1 + j + 1))) }
    // the arch ring is the first of the loop about the tail
    for (let j = 0; j <= 8; j++) { const f = 1.5 * Math.PI + (j * Math.PI) / 16; rings.push(at(cs + Math.cos(f) * R, A + Math.sin(f) * R, yArch + 6 * j)) }
    // helix up the open air east of the tail, two turns. Flight drains twice as fast above the soft
    // ceiling (900 m), so the upper laps and the bough use tighter spacing to keep each ring's refill ahead
    const R2 = 150, hs = cs + R, N1 = 17, N2 = 12, sw2 = (N2 * 58) / R2, sw1 = 4 * Math.PI - sw2
    for (let k = 1; k <= N1 + N2; k++) {
      const f = Math.PI - (k <= N1 ? (k / N1) * sw1 : sw1 + ((k - N1) / N2) * sw2)
      const y = k <= N1 ? 130 + 750 * (k / N1) : 880 + 405 * ((k - N1) / N2)
      rings.push(at(hs + R2 + Math.cos(f) * R2, A + Math.sin(f) * R2, y))
    }
    for (let k = 0; k <= 13; k++) rings.push({ bough: 0.575 + k * 0.0304 })
    routes.push({
      id: 'roots', name: 'Roots and Boughs', speed: { gold: 55, silver: 41, bronze: 28 }, // bot: 64
      desc: 'Glide under the root arch, spiral up beside the World-Ash and race home along the East Bough.',
      start: { x: -650, z: 16, y: 320, snap: 14 },
      rings,
    })
  }

  // 4. Falls of Asgard: down the great river fall, skim the cliffs, loop the isle and climb back
  {
    const rings = [
      G(-228, 34, 258), G(-232, 34, 360), G(-300, 34, 460), [-390, 385, 538], // a rock stands on the rim: clear it
      [-462, 385, 606], [-505, 300, 655], [-535, 200, 700], [-555, 120, 745], [-560, 60, 800],
    ]
    const I = L.ISLES.find((s) => s.id === 'rune')
    // the loop starts due east of the isle, where its tangent matches the dive's heading out of the fall
    for (let k = 0; k < 9; k++) {
      const a = k * 0.62
      rings.push([I.x + Math.cos(a) * 175, 96 + k * 34, I.z + Math.sin(a) * 175])
    }
    rings.push([-505, 372, 712], [-400, 372, 690], [-320, 382, 670], [-240, 392, 650])
    routes.push({
      id: 'falls', name: 'Falls of Asgard', speed: { gold: 46, silver: 34, bronze: 24 }, // bot: 54
      desc: 'Follow the river over the rim, dive the great waterfall and skim the cliffs, spiral the Isle of Runes and climb home.',
      start: { x: -296, z: 128, y: 318, snap: 12 },
      rings,
    })
  }

  // 5. Eye of the Storm: spiral up through the vortex above Bilskirnir, then dive back through the towers
  {
    const S = L.THOR_STORM
    const rings = funnel(S.x, S.z, 268, 140, 150, 80, 10, 1, 385, 780)
    // the spiral ends heading west: plunge straight back to the Thingstead
    const e = rings[rings.length - 1]
    for (let k = 1; k <= 4; k++) rings.push([e[0] + (5 - e[0]) * (k / 4), e[1] + (370 - e[1]) * [0.1, 0.4, 0.72, 1][k - 1], e[2] + (44 - e[2]) * (k / 4)])
    routes.push({
      id: 'storm', name: 'Eye of the Storm', speed: { gold: 64, silver: 48, bronze: 32 }, // bot: 75
      desc: "Spiral up the vortex over Thor's hall, then plunge back through the towers of the city.",
      start: { x: 268, z: 140, y: 322, snap: 12 },
      rings,
    })
  }
  return routes
}

// ---- ring stone (local +Y is the axis of the ring) -------------------------------------------------
function ringStoneGeometry() {
  const b = new GeoBuilder('trial-ring', { collision: null })
  const Ri = RING_RADIUS, Ro = RING_RADIUS + 3.2, H = 1.6, c = 0.45
  const stone = { color: '#3b3844', kind: KIND.STONE, rough: 0.8, aoLow: 0.7, collide: false }
  const stoneHi = { ...stone, color: '#4a4652' }
  const gold = { color: '#d8a935', kind: KIND.GOLD, rough: 0.3, collide: false }
  const rune = { color: '#25222c', kind: KIND.STONE, rough: 0.7, collide: false }
  const S = 72
  // body faces (normals outward): outer, inner, front (+y), back (-y) and four chamfers
  b.lathe(0, 0, [[Ro, -H + c], [Ro, H - c]], S, stone)
  b.lathe(0, 0, [[Ri, H - c], [Ri, -H + c]], S, stone)
  b.lathe(0, 0, [[Ro - c, H], [Ri + c, H]], S, stoneHi)
  b.lathe(0, 0, [[Ri + c, -H], [Ro - c, -H]], S, stoneHi)
  b.lathe(0, 0, [[Ro, H - c], [Ro - c, H]], S, stoneHi)
  b.lathe(0, 0, [[Ri + c, H], [Ri, H - c]], S, stoneHi)
  b.lathe(0, 0, [[Ri, -H + c], [Ri + c, -H]], S, stoneHi)
  b.lathe(0, 0, [[Ro - c, -H], [Ro, -H + c]], S, stoneHi)
  // carved rune band on both faces, bordered by gold inlay
  b.lathe(0, 0, [[Ro - 0.9, H + 0.03], [Ri + 0.9, H + 0.03]], S, rune)
  b.lathe(0, 0, [[Ri + 0.9, -H - 0.03], [Ro - 0.9, -H - 0.03]], S, rune)
  for (const rr of [Ri + 0.55, Ro - 0.55]) {
    b.lathe(0, 0, [[rr + 0.14, H + 0.05], [rr - 0.14, H + 0.05]], S, gold)
    b.lathe(0, 0, [[rr - 0.14, -H - 0.05], [rr + 0.14, -H - 0.05]], S, gold)
  }
  // gold girdle on the outer rim and bosses
  b.lathe(0, 0, [[Ro + 0.08, -0.32], [Ro + 0.08, 0.32]], S, gold)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    b.sphere(Math.cos(a) * (Ro + 0.1), 0, Math.sin(a) * (Ro + 0.1), 0.85, 0.85, 0.85, 10, 6, gold)
  }
  // inner lip studs
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2
    b.sphere(Math.cos(a) * (Ri - 0.02), H - 0.05, Math.sin(a) * (Ri - 0.02), 0.28, 0.28, 0.28, 6, 4, gold)
    b.sphere(Math.cos(a) * (Ri - 0.02), -H + 0.05, Math.sin(a) * (Ri - 0.02), 0.28, 0.28, 0.28, 6, 4, gold)
  }
  return b.toGeometry()
}

const GLYPH_GLSL = /* glsl */ `
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float glyph(vec2 p, float id) {
  float d = sdSeg(p, vec2(0.5, 0.12), vec2(0.5, 0.88));
  float h1 = hash11(id * 1.7 + 0.3), h2 = hash11(id * 3.1 + 1.9), h3 = hash11(id * 5.3 + 4.1);
  float y1 = mix(0.5, 0.88, h1);
  float sx = h2 > 0.5 ? 1.0 : -1.0;
  d = min(d, sdSeg(p, vec2(0.5, y1), vec2(0.5 + sx * 0.3, y1 - 0.2 - 0.12 * h3)));
  if (h3 > 0.35) { float y2 = mix(0.2, 0.5, h2); d = min(d, sdSeg(p, vec2(0.5, y2), vec2(0.5 - sx * 0.3, y2 + 0.2))); }
  return smoothstep(0.075, 0.03, d);
}
`

// lining (kind 0), veil disc (1) and face inlay bands (2) in one geometry
function ringGlowGeometry() {
  const P = [], U = [], V = [], K = [], I = []
  let base = 0
  const Ri = RING_RADIUS, H = 1.6
  const S = 96
  function strip(y0, y1, r0, r1, kind, rows = 1) {
    // generic revolve strip from (r0,y0) to (r1,y1) with `rows` subdivisions
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, r = r0 + (r1 - r0) * t, y = y0 + (y1 - y0) * t
      for (let i = 0; i <= S; i++) {
        const a = (i / S) * Math.PI * 2
        P.push(Math.cos(a) * r, y, Math.sin(a) * r); U.push(i / S); V.push(t); K.push(kind)
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < S; i++) {
      const a = base + j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1
      I.push(a, c, d, a, d, b)
    }
    base += (rows + 1) * (S + 1)
  }
  strip(-H + 0.15, H - 0.15, Ri - 0.06, Ri - 0.06, 0, 1)
  strip(0, 0, 0.0, Ri - 0.1, 1, 8)
  for (const s of [1, -1]) {
    strip(s * (H + 0.07), s * (H + 0.07), Ri + 0.41, Ri + 0.69, 2, 1)
    strip(s * (H + 0.07), s * (H + 0.07), Ri + 2.51, Ri + 2.79, 2, 1)
    strip(s * (H + 0.06), s * (H + 0.06), Ri + 0.9, Ri + 2.3, 3, 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('aU', new THREE.Float32BufferAttribute(U, 1))
  g.setAttribute('aV', new THREE.Float32BufferAttribute(V, 1))
  g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1))
  g.setIndex(I)
  return g
}

function makeGlowMaterial() {
  return glowMaterial({
    side: THREE.DoubleSide,
    uniforms: { uInt: { value: 0 }, uVeil: { value: 0 }, uPass: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aU; attribute float aV; attribute float aK;
      varying float vU; varying float vV; varying float vK; varying vec3 vWP;
      void main() {
        vU = aU; vV = aV; vK = aK;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: GLSL_HEAD + GLYPH_GLSL + /* glsl */ `
      uniform float uInt; uniform float uVeil; uniform float uPass; uniform float uSeed;
      varying float vU; varying float vV; varying float vK; varying vec3 vWP;
      void main() {
        float I = uInt + uPass * 5.0;
        vec3 col = vec3(0.0);
        if (vK < 0.5) {
          float u = vU * 28.0;
          float gl = glyph(vec2(fract(u), vV), floor(u) + uSeed * 31.0);
          float chase = pow(0.5 + 0.5 * sin(vU * 12.566 - uTime * 3.2 + uSeed * 9.0), 5.0);
          float edge = smoothstep(0.08, 0.0, vV) + smoothstep(0.92, 1.0, vV);
          col = vec3(1.0, 0.72, 0.3) * gl * (1.7 + chase * 3.2) + vec3(0.55, 0.82, 1.0) * edge * (0.9 + chase * 1.8);
        } else if (vK < 1.5) {
          float r = vV;
          float sw = vnoise2(vec2(vU * 8.0 + uTime * 0.6, r * 5.0 - uTime * 0.9 + uSeed));
          col = (vec3(0.4, 0.68, 1.0) * pow(r, 4.0) * 0.32 + vec3(1.0, 0.8, 0.5) * sw * 0.05 * r) * uVeil;
        } else if (vK < 2.5) {
          float chase = pow(0.5 + 0.5 * sin(vU * 18.85 + uTime * 2.0), 4.0);
          col = vec3(1.0, 0.78, 0.35) * (0.9 + chase * 2.4);
        } else {
          float u = vU * 44.0;
          float gl = glyph(vec2(fract(u), vV), floor(u) * 1.0 + uSeed * 17.0 + 50.0);
          float chase = pow(0.5 + 0.5 * sin(vU * 6.283 * 3.0 - uTime * 2.4 + uSeed * 5.0), 3.0);
          col = vec3(1.0, 0.7, 0.28) * gl * (1.2 + chase * 2.6);
        }
        gl_FragColor = vec4(col * I * mix(1.0, transmit(vWP), 0.7), 1.0);
      }`,
  })
}

// start rune circle (instanced): a glowing glyph wall (kind 0) and a rune disc on the floor (kind 1)
function startMarkerMesh(scene, n) {
  const P = [], A = [], B = [], K = [], I = []
  let base = 0
  const S = 72
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= S; i++) {
    const a = (i / S) * Math.PI * 2
    P.push(Math.cos(a), j, Math.sin(a)); A.push(i / S); B.push(j); K.push(0)
  }
  for (let i = 0; i < S; i++) { const a = base + i, b = a + 1, c = a + S + 1, d = c + 1; I.push(a, c, d, a, d, b) }
  base += 2 * (S + 1)
  for (let j = 0; j <= 6; j++) for (let i = 0; i <= S; i++) {
    const a = (i / S) * Math.PI * 2, r = j / 6
    P.push(Math.cos(a) * r, 0.03, Math.sin(a) * r); A.push(i / S); B.push(r); K.push(1)
  }
  for (let j = 0; j < 6; j++) for (let i = 0; i < S; i++) {
    const a = base + j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; I.push(a, c, d, a, d, b)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('aU', new THREE.Float32BufferAttribute(A, 1))
  g.setAttribute('aV', new THREE.Float32BufferAttribute(B, 1))
  g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1))
  g.setIndex(I)
  const aArm = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage)
  const aSeed = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
  g.setAttribute('aArm', aArm)
  g.setAttribute('aSeed', aSeed)
  const mat = glowMaterial({
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aU; attribute float aV; attribute float aK; attribute float aArm; attribute float aSeed;
      varying float vU; varying float vV; varying float vK; varying float vArm; varying float vSeed; varying vec3 vWP;
      varying float vWall;
      void main() {
        vU = aU; vV = aV; vK = aK; vArm = aArm; vSeed = aSeed;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        // the glyph wall fades away as the camera comes near or inside it (it would fill the screen)
        vec3 c0 = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float rad = length((modelMatrix * instanceMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vWall = smoothstep(1.3, 2.6, length(cameraPosition.xz - c0.xz) / max(rad, 0.1));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: GLSL_HEAD + GLYPH_GLSL + /* glsl */ `
      varying float vU; varying float vV; varying float vK; varying float vArm; varying float vSeed; varying vec3 vWP;
      varying float vWall;
      void main() {
        vec3 col = vec3(0.0);
        float pulse = 0.8 + 0.2 * sin(uTime * 2.4 + vSeed * 6.0);
        if (vK < 0.5) {
          float rows = 3.0;
          float u = vU * 18.0, v = vV * rows - uTime * 0.25;
          float gl = glyph(vec2(fract(u), fract(v)), floor(u) + floor(v) * 7.0 + vSeed * 40.0);
          float fade = smoothstep(0.0, 0.12, vV) * (1.0 - smoothstep(0.5, 1.0, vV));
          float scan = pow(0.5 + 0.5 * sin(vV * 9.0 - uTime * 2.2), 3.0);
          col = (vec3(1.0, 0.72, 0.3) * gl * 3.0 + vec3(0.5, 0.78, 1.0) * 0.12 * (1.0 - vV) * (0.6 + scan)) * fade * vWall;
        } else {
          float r = vV;
          float rim = smoothstep(0.06, 0.0, abs(r - 0.96)) * 2.5 + smoothstep(0.04, 0.0, abs(r - 0.7)) * 1.6;
          float a = vU + uTime * 0.04;
          float ticks = smoothstep(0.42, 0.5, abs(fract(a * 36.0) - 0.5)) * smoothstep(0.62, 0.7, r) * smoothstep(0.94, 0.88, r);
          float cell = floor(vU * 14.0);
          vec2 gp = vec2(fract(vU * 14.0), (r - 0.74) / 0.18);
          float gl = (gp.y > 0.0 && gp.y < 1.0) ? glyph(gp, cell + vSeed * 20.0) : 0.0;
          float core = pow(max(0.0, 1.0 - r / 0.66), 2.0) * 0.9;
          col = vec3(1.0, 0.76, 0.34) * (rim + ticks * 1.4 + gl * 2.6) + vec3(0.5, 0.78, 1.0) * core;
        }
        gl_FragColor = vec4(col * pulse * vArm * transmit(vWP), 1.0);
      }`,
  })
  const mesh = new THREE.InstancedMesh(g, mat, n)
  mesh.frustumCulled = false
  mesh.renderOrder = 13
  scene.add(mesh)
  return { mesh, aArm, aSeed }
}

const fmt = (t) => {
  const m = Math.floor(t / 60), s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}

// bump when routes are re-laid: a record set on another layout no longer counts
const ROUTES_V = 2

export function createTrials(ctx, fx, P) {
  const routes = defineRoutes()
  const saved = store.get('trials', {}) || {}
  const hasBVH = !!ctx.collision.bvh
  const v = new THREE.Vector3()

  // a ring just above the East Bough at fraction t of its length: the bough meanders, so find its
  // real spine by sweeping rays across it
  const down = new THREE.Vector3(0, -1, 0), ro = new THREE.Vector3()
  function boughRing(t) {
    const Y = L.YGGDRASIL, b = Y.boughs[0]
    const x = Y.x + (b.end[0] - Y.x) * t, z = Y.z + (b.end[2] - Y.z) * t, y = b.from + (b.end[1] - b.from) * t + b.sag * Math.sin(Math.PI * t)
    const l = Math.hypot(b.end[0] - Y.x, b.end[2] - Y.z), px = -(b.end[2] - Y.z) / l, pz = (b.end[0] - Y.x) / l
    let top = y + 34, off = 0
    if (hasBVH) {
      const hit = (o) => { const d = ctx.collision.raycast(ro.set(x + px * o, y + 200, z + pz * o), down, 400); return Number.isFinite(d) ? y + 200 - d : -1e9 }
      let seed = null, gap = 70 // the hit nearest the expected height is the spine, not a side branch
      for (let o = -150; o <= 150; o += 10) { const g = Math.abs(hit(o) - y); if (g < gap) { gap = g; seed = o } }
      if (seed != null) {
        top = -1e9
        for (let o = seed - 30; o <= seed + 30; o += 10) { const h = hit(o); if (Math.abs(h - y) < 70 && h > top) { top = h; off = o } }
      }
    }
    return [x + px * off, top + 120, z + pz * off] // the bough is wrapped in leaf masses about 100 m deep: ride above them
  }

  // ---- resolve routes: start spots, ring pushing, normals, length, medals ----
  for (const r of routes) {
    // start spot: surface near the hint
    let sy = r.start.y
    const s = P.surf(r.start.x, r.start.z, r.start.y + r.start.snap + 30, 80 + r.start.snap)
    if (Number.isFinite(s) && Math.abs(s - r.start.y) < 60) sy = s
    else { const g = P.gh(r.start.x, r.start.z); if (g != null && r.start.y < g + 40 && r.id !== 'thunder') sy = g }
    r.startPos = new THREE.Vector3(r.start.x, sy, r.start.z)
    r.rings = r.rings.map((e) => {
      const pos = Array.isArray(e) ? e : e.bough != null ? boughRing(e.bough) : e.pos
      const push = Array.isArray(e) || e.push == null ? 1 : e.push
      v.set(pos[0], pos[1], pos[2])
      if (hasBVH) {
        let moved = 0
        while (moved < 80 && ctx.collision.overlapsSphere(v, 12)) { v.y += 4 * push; moved += 4 }
      }
      return { c: v.clone(), n: new THREE.Vector3(), push }
    })
    const k = r.rings.length
    for (let i = 0; i < k; i++) {
      const prev = i === 0 ? r.startPos : r.rings[i - 1].c
      const next = i === k - 1 ? r.rings[i].c : r.rings[i + 1].c
      const from = i === 0 ? prev : r.rings[i - 1].c
      r.rings[i].n.subVectors(next, from)
      if (i === k - 1) r.rings[i].n.subVectors(r.rings[i].c, prev)
      if (r.rings[i].n.lengthSq() < 1e-6) r.rings[i].n.set(0, 0, -1)
      r.rings[i].n.normalize()
    }
    let len = 0, last = r.startPos
    for (const ring of r.rings) { len += last.distanceTo(ring.c); last = ring.c }
    r.length = len
    const sp = r.speed || MEDAL_SPEED
    r.medals = {
      gold: +(len / sp.gold).toFixed(1),
      silver: +(len / sp.silver).toFixed(1),
      bronze: +(len / sp.bronze).toFixed(1),
    }
    r.yaw = Math.atan2(-(r.rings[0].c.x - r.startPos.x), -(r.rings[0].c.z - r.startPos.z))
    // and the pitch that frames ring 0 from the start (the default respawn view looks 29 degrees down)
    const rise = r.rings[0].c.y - (r.startPos.y + 3), run = Math.hypot(r.rings[0].c.x - r.startPos.x, r.rings[0].c.z - r.startPos.z)
    r.pitch = Math.max(-0.5, Math.min(0.6, Math.atan2(rise, run)))
    r.rec = saved[r.id] && saved[r.id].v === ROUTES_V ? saved[r.id] : null
    r.arm = player.pos.distanceTo(r.startPos) > 30
    r.armT = 0
  }
  const byId = new Map(routes.map((r) => [r.id, r]))
  const medalFor = (r, t) => (t <= r.medals.gold ? 'gold' : t <= r.medals.silver ? 'silver' : t <= r.medals.bronze ? 'bronze' : null)

  function syncList() {
    game.trials.length = 0
    for (const r of routes) {
      game.trials.push({
        id: r.id, name: r.name, desc: r.desc, best: r.rec ? r.rec.best : null,
        medal: r.rec ? medalFor(r, r.rec.best) : null, unlocked: true,
        length: Math.round(r.length), rings: r.rings.length, medals: r.medals,
      })
    }
  }
  syncList()

  // ---- visuals ----
  const stoneGeo = ringStoneGeometry()
  const glowGeo = ringGlowGeometry()
  const slots = []
  for (let i = 0; i < POOL; i++) {
    const group = new THREE.Group()
    const stone = new THREE.Mesh(stoneGeo, ctx.materials.world)
    stone.castShadow = false
    const mat = makeGlowMaterial()
    const glow = new THREE.Mesh(glowGeo, mat)
    glow.frustumCulled = false
    glow.renderOrder = 14
    group.add(stone, glow)
    group.visible = false
    ctx.scene.add(group)
    slots.push({ group, mat, ring: -1, int: 0, flash: 0, halo: fx.halo.alloc(), beam: fx.beams.alloc() })
  }
  const markers = startMarkerMesh(ctx.scene, routes.length)
  const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), s3 = new THREE.Vector3()
  routes.forEach((r, i) => {
    s3.set(7.5, 9, 7.5)
    m4.compose(r.startPos.clone().setY(r.startPos.y + 0.12), q0, s3)
    markers.mesh.setMatrixAt(i, m4)
    markers.aSeed.array[i] = i * 0.173 + 0.07
    r.mk = { halo: fx.halo.alloc(), beam: fx.beams.alloc(), arm: 1 }
  })
  markers.mesh.instanceMatrix.needsUpdate = true
  markers.aSeed.needsUpdate = true

  // ---- state ----
  const T = {
    route: null, state: 'idle', cd: 0, cdN: 4, time: 0, idx: 0, finishedFor: 0,
    last: new THREE.Vector3(), haveLast: false, froze: false, prevCheckpoint: new THREE.Vector3(), prevYaw: 0,
  }
  const q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0)

  function assignSlot(slot, r, idx) {
    const ring = r.rings[idx]
    slot.ring = idx
    slot.route = r
    slot.group.position.copy(ring.c)
    q.setFromUnitVectors(UP, ring.n)
    slot.group.quaternion.copy(q)
    slot.group.scale.setScalar(1)
    slot.mat.uniforms.uSeed.value = (idx * 0.37) % 1
    slot.flash = 0
    slot.int = 0
  }

  function updateRings(dt) {
    const r = T.route
    if (!r) {
      for (const slot of slots) hideSlot(slot, dt)
      return
    }
    const cur = T.state === 'finished' ? r.rings.length : T.idx
    // assign rings cur-1 .. cur+2 into their slots
    for (let idx = Math.max(0, cur - 1); idx <= Math.min(r.rings.length - 1, cur + 2); idx++) {
      const slot = slots[idx % POOL]
      if (slot.ring !== idx || slot.route !== r) assignSlot(slot, r, idx)
    }
    for (const slot of slots) {
      if (slot.ring < 0 || slot.route !== r) { hideSlot(slot, dt); continue }
      const rel = slot.ring - cur
      let target = 0
      if (rel === 0) target = 1
      else if (rel === 1) target = 0.38
      else if (rel === 2) target = 0.14
      if (rel < 0 && rel >= -1 && slot.flash > 0) {
        slot.flash = Math.max(0, slot.flash - dt / 0.9)
        slot.group.scale.setScalar(1 + 0.22 * (1 - slot.flash))
      } else if (rel < 0) slot.flash = 0
      slot.int += (target - slot.int) * Math.min(1, dt * 5)
      const U = slot.mat.uniforms
      const pulse = rel === 0 ? 0.88 + 0.12 * Math.sin(T.pulseT * 4.2) : 1
      U.uInt.value = slot.int * pulse
      U.uVeil.value = rel === 0 ? slot.int : 0
      U.uPass.value = slot.flash * slot.flash
      const vis = slot.int > 0.012 || slot.flash > 0.001
      slot.group.visible = vis
      const c = r.rings[slot.ring].c
      if (vis) {
        const wing = slot.int * pulse
        fx.halo.set(slot.halo, c.x, c.y, c.z, rel === 0 ? 11 : 6, 1.1 * wing + slot.flash * 3, 0.78 * wing + slot.flash * 2.2, 0.36 * wing + slot.flash)
        if (rel === 0) fx.beams.set(slot.beam, c.x, c.y, c.z, 7, 1100, 1.7 * pulse, 1.25 * pulse, 0.7 * pulse)
        else if (rel === 1) fx.beams.set(slot.beam, c.x, c.y, c.z, 5, 420, 0.5, 0.38, 0.24)
        else fx.beams.set(slot.beam, c.x, c.y, c.z, 0, 0, 0, 0, 0)
      } else {
        fx.halo.set(slot.halo, 0, 0, 0, 0, 0, 0, 0)
        fx.beams.set(slot.beam, 0, 0, 0, 0, 0, 0, 0, 0)
      }
    }
  }
  function hideSlot(slot, dt) {
    if (slot.flash > 0) slot.flash = Math.max(0, slot.flash - dt / 0.9)
    slot.int += (0 - slot.int) * Math.min(1, dt * 6)
    const vis = slot.int > 0.012 || slot.flash > 0.001
    slot.mat.uniforms.uInt.value = slot.int
    slot.mat.uniforms.uVeil.value = 0
    slot.mat.uniforms.uPass.value = slot.flash * slot.flash
    slot.group.visible = vis
    if (!vis) {
      slot.ring = -1
      fx.halo.set(slot.halo, 0, 0, 0, 0, 0, 0, 0)
      fx.beams.set(slot.beam, 0, 0, 0, 0, 0, 0, 0, 0)
    }
  }
  T.pulseT = 0

  // ---- trial control ----
  function startTrial(id) {
    const r = byId.get(id)
    if (!r) return
    if (T.route && T.state !== 'idle') releaseHold()
    T.route = r
    T.state = 'countdown'
    T.cd = 3.999
    T.cdN = 4
    T.time = 0
    T.idx = 0
    T.finishedFor = 0
    for (const s of slots) { s.ring = -1; s.route = null; s.int = 0; s.flash = 0 }
    T.prevCheckpoint.copy(player.checkpoint); T.prevYaw = player.checkpointYaw
    v.copy(r.startPos); v.y += 1.2
    api.teleport(v, r.yaw)
    api.setCheckpoint(v, r.yaw)
    player.frozen = true
    T.froze = true
    T.last.copy(player.pos); T.haveLast = true
    game.trial = {
      id: r.id, name: r.name, state: 'countdown', countdown: 3, time: 0, index: 0, total: r.rings.length, splits: [], pitch: r.pitch,
      best: r.rec ? r.rec.best : null, medal: null, medals: r.medals, delta: null, newBest: false, bestSplits: r.rec ? r.rec.splits : null,
    }
    for (const rr of routes) rr.arm = false
  }
  function releaseHold() {
    if (T.froze) { player.frozen = false; T.froze = false }
  }
  function quitTrial() {
    releaseHold()
    if (T.route && T.state !== 'finished') api.setCheckpoint(T.prevCheckpoint, T.prevYaw)
    T.route = null
    T.state = 'idle'
    game.trial = null
    for (const r of routes) r.arm = false
  }
  function ringPassed(r, ring) {
    const idx = T.idx
    const split = T.time
    const bs = game.trial.bestSplits
    const delta = bs && bs[idx] != null ? split - bs[idx] : null
    game.trial.splits.push(split)
    game.trial.delta = delta
    api.addStorm(RING_STORM, 'ring')
    const slot = slots[idx % POOL]
    if (slot.ring === idx) slot.flash = 1
    fx.halo.pop(ring.c.x, ring.c.y, ring.c.z, 34, 1.0, 0.76, 0.34, 0.8)
    T.idx++
    game.trial.index = T.idx
    events.emit('ring', { index: T.idx, total: r.rings.length, split, delta, pos: ring.c })
    if (T.idx >= r.rings.length) finish(r)
  }
  function finish(r) {
    T.state = 'finished'
    T.finishedFor = 0
    const t = T.time
    const medal = medalFor(r, t)
    const prev = r.rec ? r.rec.best : null
    const newBest = prev == null || t < prev
    if (newBest) {
      r.rec = { best: t, splits: game.trial.splits.slice(), v: ROUTES_V }
      saved[r.id] = r.rec
      store.set('trials', saved)
    }
    api.setCheckpoint(T.prevCheckpoint, T.prevYaw)
    Object.assign(game.trial, { state: 'finished', time: t, medal, best: r.rec.best, newBest })
    syncList()
    events.emit('trialFinish', { id: r.id, name: r.name, time: t, medal, best: r.rec.best, newBest })
  }

  const offRespawn = events.on('respawn', () => {
    if (T.route && (T.state === 'running' || T.state === 'countdown')) {
      const id = T.route.id
      startTrial(id)
      events.emit('toast', { title: 'Trial restarted', text: T.route.name, kind: 'trial' })
    }
  })

  const PAUSED = new Set(['pause', 'results', 'journal', 'settings', 'map', 'title'])
  function update(dt, time) {
    T.pulseT = time
    const paused = PAUSED.has(game.screen)
    const px = player.pos.x, py = player.pos.y, pz = player.pos.z

    // start circles: availability, arming and entry
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i]
      const dx = px - r.startPos.x, dz = pz - r.startPos.z, dy = py - r.startPos.y
      const horiz = Math.hypot(dx, dz)
      if (T.state === 'idle' || T.state === 'finished') {
        if (!r.arm && (horiz > START_TRIGGER + 14 || Math.abs(dy) > 45)) r.arm = true
        if (r.arm && !paused && horiz < START_TRIGGER && dy > -4 && dy < 30 && T.state === 'idle') startTrial(r.id)
      }
      const target = r.arm && T.state === 'idle' ? 1 : 0.28
      r.mk.arm += (target - r.mk.arm) * Math.min(1, dt * 4)
      markers.aArm.array[i] = r.mk.arm
      const w = 0.8 + 0.2 * Math.sin(time * 2.2 + i)
      const cy = r.startPos.y + 3
      fx.halo.set(r.mk.halo, r.startPos.x, cy, r.startPos.z, 9, 1.0 * r.mk.arm * w, 0.74 * r.mk.arm * w, 0.34 * r.mk.arm * w)
      fx.beams.set(r.mk.beam, r.startPos.x, r.startPos.y, r.startPos.z, 5, 380 * (0.3 + 0.7 * r.mk.arm), 1.0 * r.mk.arm, 0.72 * r.mk.arm, 0.38 * r.mk.arm)
    }
    markers.aArm.needsUpdate = true

    if (T.state === 'countdown' && !paused) {
      T.cd -= dt
      const n = Math.max(0, Math.ceil(T.cd))
      if (n !== T.cdN) { T.cdN = n; events.emit('trialCountdown', { n, id: T.route.id }) }
      game.trial.countdown = Math.max(0, T.cd)
      player.frozen = true // the glue's resume() clears it on startTrial, so re-assert while counting down
      T.froze = true
      // hold position even if the physics ignores `frozen`
      v.copy(T.route.startPos); v.y += 1.2
      if (player.pos.distanceToSquared(v) > 9) api.teleport(v)
      T.last.copy(player.pos)
      if (T.cd <= 0) {
        T.state = 'running'
        T.time = 0
        game.trial.state = 'running'
        game.trial.countdown = 0
        releaseHold()
        events.emit('trialStart', { id: T.route.id, name: T.route.name, time: 0, medal: null, best: T.route.rec ? T.route.rec.best : null, newBest: false })
      }
    } else if (T.state === 'running' && !paused) {
      T.time += dt
      game.trial.time = T.time
      const r = T.route
      if (T.haveLast && T.last.distanceToSquared(player.pos) < 300 * 300) {
        const ring = r.rings[T.idx]
        const d0 = (T.last.x - ring.c.x) * ring.n.x + (T.last.y - ring.c.y) * ring.n.y + (T.last.z - ring.c.z) * ring.n.z
        const d1 = (px - ring.c.x) * ring.n.x + (py - ring.c.y) * ring.n.y + (pz - ring.c.z) * ring.n.z
        if (d0 !== d1 && ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0))) {
          const t = d0 / (d0 - d1)
          const hx = T.last.x + (px - T.last.x) * t - ring.c.x
          const hy = T.last.y + (py - T.last.y) * t - ring.c.y
          const hz = T.last.z + (pz - T.last.z) * t - ring.c.z
          const R = RING_RADIUS + HIT_MARGIN
          if (hx * hx + hy * hy + hz * hz <= R * R) ringPassed(r, ring)
        }
      }
      T.last.copy(player.pos)
      T.haveLast = true
      if (T.state === 'running' && T.time > r.medals.bronze * 4 + 30) {
        events.emit('toast', { title: 'Trial abandoned', text: 'Too slow, thunder-bearer.', kind: 'trial' })
        quitTrial()
      }
    } else if (T.state === 'finished') {
      T.finishedFor += dt
      if (T.finishedFor > 20 && game.screen === 'play') { T.route = null; T.state = 'idle'; game.trial = null }
    }
    updateRings(dt)
  }

  function reset() {
    quitTrial()
    for (const k of Object.keys(saved)) delete saved[k]
    store.set('trials', {})
    for (const r of routes) r.rec = null
    syncList()
  }

  return {
    routes, update, startTrial, quitTrial, reset,
    get active() { return T.state === 'countdown' || T.state === 'running' },
    // world position of the next ring (or null)
    nextRing() { return T.route && T.state === 'running' && T.idx < T.route.rings.length ? T.route.rings[T.idx].c : null },
    get state() { return T.state },
    dispose() { offRespawn() },
  }
}
