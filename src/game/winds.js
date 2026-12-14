// WINDS: rising columns of air. A gliding Thor rides them up (the physics asks windAt() every tick);
// falling or running, he barely feels them. They stand beside Hliðskjálf so the high seat can be
// reached again, under the storm over Bilskirnir, under the East Bough of Yggdrasil and beside its
// trunk, under every small storm cloud, on the citadel side of the high sky-isles and along the
// island's rim. A spiral of pale streaks rising up each column shows where the air lifts.
import * as THREE from 'three'
import * as L from '../world/layout.js'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL } from '../render/glsl.js'

const FADE_IN = 40 // metres over which a column strengthens above its base
const FADE_OUT = 90 // and weakens below its top

export function defineWinds(ctx) {
  const list = []
  const add = (x, z, r, y0, y1, w, name) => list.push({ x, z, r, y0, y1, w, name })

  // Hliðskjálf: a chimney of air on the city side of the spire, up past the prow
  const H = L.LANDMARKS.hlidskjalf
  const top = H.pad + H.height
  add(H.x + Math.cos(L.START.prow) * 112, H.z + Math.sin(L.START.prow) * 112, 40, H.pad - 30, top + 55, 27, "Odin's Wind")

  // the storm over Thor's hall: a broad vortex that reaches down to the forecourt
  add(L.THOR_STORM.x, L.THOR_STORM.z, 190, 290, 840, 26, 'Eye of the Storm')

  // Yggdrasil: under the East Bough's tip (which arches over the city) and beside the trunk
  const Y = L.YGGDRASIL, east = Y.boughs[0]
  add(east.end[0] - 12, east.end[2] + 14, 42, 335, east.end[1] + 40, 31, 'Bough Wind')
  {
    const dx = -Y.x, dz = -Y.z, d = Math.hypot(dx, dz)
    add(Y.x + (dx / d) * 300, Y.z + (dz / d) * 300, 55, 150, Y.crownBase + 80, 30, 'Root Wind')
  }

  // under each small storm cloud
  for (const p of ctx.pois) {
    if (p.type !== 'storm-cloud') continue
    add(p.x, p.z, Math.max(34, (p.r || 50) * 0.75), p.y - 290, p.y + 15, 22, 'Thunderhead')
  }

  // the high sky-isles: on the side facing the citadel
  for (const it of L.ISLES) {
    if (it.top < 300) continue
    const d = Math.hypot(it.x, it.z) || 1
    const k = (it.r + 30) / d
    add(it.x - it.x * k, it.z - it.z * k, 32, it.top - 260, it.top + 70, 24, it.name)
  }

  // the rim: cliffs throw the sea wind upward
  for (let i = 0; i < 8; i++) {
    const th = (i / 8) * Math.PI * 2 + 0.35
    const r = L.islandRadius(th) + 45
    add(Math.cos(th) * r, Math.sin(th) * r, 36, 40, L.ISLAND.plateau + 90, 24, 'Cliff Wind')
  }
  return list
}

export function createWinds(ctx) {
  const list = defineWinds(ctx)
  // coarse grid for the per-tick lookup
  const CELL = 200
  const grid = new Map()
  const key = (ix, iz) => ix * 7919 + iz
  for (const w of list) {
    for (let ix = Math.floor((w.x - w.r) / CELL); ix <= Math.floor((w.x + w.r) / CELL); ix++) {
      for (let iz = Math.floor((w.z - w.r) / CELL); iz <= Math.floor((w.z + w.r) / CELL); iz++) {
        const k = key(ix, iz)
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(w)
      }
    }
  }
  const empty = []

  // the air's velocity at p: up the column, with a gentle pull toward its middle
  function windAt(p, out) {
    out.set(0, 0, 0)
    const cell = grid.get(key(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) || empty
    for (let i = 0; i < cell.length; i++) {
      const w = cell[i]
      if (p.y < w.y0 || p.y > w.y1) continue
      const dx = p.x - w.x, dz = p.z - w.z
      const d2 = dx * dx + dz * dz
      if (d2 > w.r * w.r) continue
      const q = 1 - d2 / (w.r * w.r)
      const f = q * (2 - q) // broad and even across the middle, soft at the rim
      const g = Math.min(1, (p.y - w.y0) / FADE_IN) * Math.min(1, (w.y1 - p.y) / FADE_OUT)
      const s = f * g
      out.y += w.w * s
      const d = Math.sqrt(d2)
      if (d > 1) { out.x -= (dx / d) * 4 * s; out.z -= (dz / d) * 4 * s }
    }
    return out
  }

  const mesh = buildColumns(ctx, list)
  return { list, windAt, mesh }
}

// One merged mesh: an open cylinder per column, drawn with rising spiral streaks (additive).
function buildColumns(ctx, list) {
  const SEG = 32
  const pos = [], col = [], uv = [], hh = [], idx = []
  for (const w of list) {
    const base = pos.length / 3
    const h = w.y1 - w.y0
    for (let j = 0; j <= 1; j++) {
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2
        pos.push(w.x + Math.cos(a) * w.r * 0.82, j ? w.y1 : w.y0, w.z + Math.sin(a) * w.r * 0.82)
        col.push(w.x, w.z, w.r, w.w)
        uv.push(i / SEG, j * h)
        hh.push(h)
      }
    }
    for (let i = 0; i < SEG; i++) {
      const a = base + i, b = base + i + 1, c = base + SEG + 1 + i, d = base + SEG + 2 + i
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 4))
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeBoundingSphere()

  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: /* glsl */ `
      attribute vec4 aCol;
      attribute float aH;
      varying vec2 vUv;
      varying vec4 vCol;
      varying vec3 vWp;
      varying float vH;
      void main() {
        vUv = uv;
        vCol = aCol;
        vH = aH;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      varying vec2 vUv;
      varying vec4 vCol;
      varying vec3 vWp;
      varying float vH;
      void main() {
        float r = vCol.z, speed = vCol.w;
        float around = vUv.x * 6.2831853 * r; // metres around the column
        float y = vUv.y;                     // metres up the column
        // a few long ribbons wind up around the column like a barber pole, climbing as the air rises
        float n = max(3.0, floor(6.2831853 * r / 70.0 + 0.5)); // ribbons around
        float turn = 6.2831853 * r * 1.2;                     // metres of height per full turn
        float u = vUv.x - y / turn + uTime * speed * 0.6 / turn;
        float id = floor(u * n);
        float across = (fract(u * n) - 0.5) * 6.2831853 * r / n; // metres from the ribbon's centre line
        float streak = exp(-pow(across / 0.8, 2.0));
        // each ribbon breaks into long wisps that travel with the air
        float along = y * 0.011 - uTime * speed * 0.009 + hash11(id) * 9.0;
        streak *= smoothstep(0.3, 0.75, vnoise2(vec2(id * 2.7, along)));
        // soft ends; fade when the eye is inside the column (FX particles take over), far away,
        // and on the silhouette, where the dashes would bunch up into a solid edge
        float ends = smoothstep(0.0, 60.0, y) * smoothstep(0.0, 110.0, vH - y);
        vec3 toEye = cameraPosition - vWp;
        float dist = length(toEye);
        float facing = abs(dot(normalize(vec3(vWp.x - vCol.x, 0.0, vWp.z - vCol.y)), toEye / dist));
        float inside = smoothstep(r * 0.6, r * 2.2, length(cameraPosition.xz - vCol.xy));
        float far = 1.0 - smoothstep(2500.0, 4200.0, dist);
        vec3 c = mix(vec3(1.0, 0.9, 0.72), vec3(0.75, 0.88, 1.0), uNight);
        // a faint glowing body (thickest through the middle, like a shaft of light) carries the dashes
        float body = facing * facing * (0.45 + 0.55 * vnoise2(vec2(around * 0.04, y * 0.012 - uTime * speed * 0.012)));
        float a = (streak * smoothstep(0.15, 0.6, facing) * 0.5 + 0.07 * body) * ends * inside * far;
        // fade with the haze like everything else (additive: dim toward nothing)
        float fog = exp(-uFogDensity * dist * 0.75);
        gl_FragColor = vec4(c * a * fog, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.name = 'winds'
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  ctx.scene.add(mesh)
  return mesh
}
