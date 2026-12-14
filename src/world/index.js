// World assembly. Each module in MODULES exports `async build(ctx)` and only touches the scene
// through ctx, so modules can be developed (and filtered with ?only=) independently.
import * as THREE from 'three'
import { GeoBuilder, FLAMES } from './builder.js'
import { buildFlames } from './flames.js'
import { CollisionWorld } from './collision.js'
import { Anchors } from './anchors.js'
import * as layout from './layout.js'
import { worldMaterial } from '../render/materials.js'
import { Rng } from '../core/rng.js'

// Order matters only for the progress bar; modules are independent.
export const MODULES = [
  ['terrain', () => import('./terrain.js')],
  ['clouds', () => import('./clouds.js')],
  ['wall', () => import('./wall.js')],
  ['city', () => import('./city.js')],
  ['valhalla', () => import('./valhalla.js')],
  ['landmarks', () => import('./landmarks.js')],
  ['bilskirnir', () => import('./bilskirnir.js')],
  ['nature', () => import('./nature.js')],
  ['grass', () => import('./grass.js')], // camera-following meadow grass (needs terrain, city)
  ['water', () => import('./water.js')],
  ['bifrost', () => import('./bifrost.js')],
  ['yggdrasil', () => import('./yggdrasil.js')],
  ['isles', () => import('./isles.js')],
  ['storm', () => import('./storm.js')],
  ['arena', () => import('./arena.js')], // dev only: builds nothing unless ?arena
]

// Wind sway for leaves (KIND.LEAF = 12) and cloth (KIND.CLOTH = 8); other kinds stay rigid.
const SWAY = /* glsl */ `
  {
    int k = int(vSurfIn.x + 0.5);
    if (k == 12 || k == 8) {
      float amp = k == 12 ? 0.22 : 0.35;
      float ph = dot(wpRest.xz, vec2(0.07, 0.05));
      wp.x += (sin(uTime * 1.9 + ph) * 0.7 + sin(uTime * 3.7 + ph * 2.3) * 0.3) * amp * (0.6 + 0.4 * uWind.x);
      wp.z += (cos(uTime * 1.5 + ph * 1.3) * 0.6 + sin(uTime * 4.3 + ph * 1.7) * 0.25) * amp * 0.7;
      wp.y += sin(uTime * 2.6 + ph * 3.1) * amp * 0.25;
    }
  }`

export function createMaterials() {
  return {
    world: worldMaterial({ name: 'world' }),
    // double-sided with wind sway: leaves, banners, cloth, grass cards
    foliage: worldMaterial({ name: 'foliage', bend: SWAY, side: THREE.DoubleSide }),
    // cheap: no procedural detail (distant isles, tiny props)
    plain: worldMaterial({ name: 'plain', noDetail: true }),
  }
}

export function createContext({ scene, renderer, tier, camera }) {
  const collision = new CollisionWorld()
  const anchors = new Anchors()
  const materials = createMaterials()
  const updates = []
  const meshes = []
  const batches = new Map() // material|cast|recv -> builders awaiting merge
  const ctx = {
    THREE,
    scene,
    renderer,
    camera,
    tier,
    layout,
    collision,
    anchors,
    materials,
    pois: [], // { type, x, y, z, ...data } for gameplay: 'apple', 'runestone', 'beacon', 'storm', 'checkpoint'
    info: {}, // modules may publish data for others (e.g. river polyline)
    rng: (label) => new Rng(label),
    // New geometry builder. collide: emit collision triangles (default true).
    builder(name, { collide = true } = {}) {
      return new GeoBuilder(name, { collision: collide ? collision : null })
    },
    // Turn a builder into meshes (chunked for frustum culling) and add them to the scene.
    // During buildWorld, builders using a shared material (by name) on the scene are batched:
    // all of them are merged per (material, shadow flags) and re-chunked on one coarse grid at
    // the end, so dozens of small builders cost a few draw calls instead of hundreds.
    addBuilder(b, { material = 'world', chunk = 220, castShadow = true, receiveShadow = true, renderOrder = 0, parent = scene } = {}) {
      if (b.triangleCount === 0) return []
      if (ctx.batching && typeof material === 'string' && renderOrder === 0 && parent === scene) {
        const key = `${material}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`
        let e = batches.get(key)
        if (!e) batches.set(key, (e = { material, castShadow, receiveShadow, list: [] }))
        e.list.push(b)
        return []
      }
      const mat = typeof material === 'string' ? materials[material] : material
      const geos = chunk ? b.toChunkedGeometries(chunk) : [b.toGeometry()]
      const out = []
      for (const g of geos) {
        const m = new THREE.Mesh(g, mat)
        m.name = b.name
        m.castShadow = castShadow
        m.receiveShadow = receiveShadow
        m.renderOrder = renderOrder
        m.matrixAutoUpdate = false
        m.updateMatrix()
        parent.add(m)
        meshes.push(m)
        out.push(m)
      }
      return out
    },
    batching: false,
    // Merge and add every batched builder (called once by buildWorld).
    flushBatches(cell = 420) {
      ctx.batching = false
      for (const e of batches.values()) {
        const merged = GeoBuilder.merge(`${e.material}${e.castShadow ? '' : '-nocast'}${e.receiveShadow ? '' : '-norecv'}`, e.list)
        e.list.length = 0
        ctx.addBuilder(merged, { material: e.material, chunk: cell, castShadow: e.castShadow, receiveShadow: e.receiveShadow })
      }
      batches.clear()
    },
    add(obj) { scene.add(obj); return obj },
    // Per-frame callback: fn(dt, time, camera)
    onUpdate(fn) { updates.push(fn) },
    // Let the browser breathe during long builds (keeps the loading bar animating)
    yield() { return new Promise((r) => setTimeout(r, 0)) },
    updates,
    meshes,
  }
  return ctx
}

export async function buildWorld(ctx, onProgress = () => {}) {
  const only = new URLSearchParams(location.search).get('only')
  const filter = only ? new Set(only.split(',')) : null
  const list = MODULES.filter(([name]) => !filter || filter.has(name))
  const times = {}
  ctx.batching = true
  FLAMES.length = 0
  for (let i = 0; i < list.length; i++) {
    const [name, load] = list[i]
    onProgress(i / list.length, name)
    const t0 = performance.now()
    try {
      const mod = await load()
      await mod.build(ctx)
    } catch (e) {
      console.error(`[world] module "${name}" failed`, e)
    }
    times[name] = Math.round(performance.now() - t0)
    await ctx.yield()
  }
  onProgress(0.95, 'batching')
  await ctx.yield()
  let t1 = performance.now()
  buildFlames(ctx)
  ctx.flushBatches()
  times.batch = Math.round(performance.now() - t1)
  onProgress(0.97, 'collision')
  await ctx.yield()
  const t0 = performance.now()
  ctx.collision.build()
  times.collision = Math.round(performance.now() - t0)
  onProgress(1, 'done')
  console.info('[world] build ms ' + JSON.stringify(times) + ' collision tris ' + ctx.collision.geometry.index.count / 3 + ' anchors ' + ctx.anchors.count)
  return times
}
