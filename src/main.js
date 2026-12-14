// THOR — Skies of Asgard. Boot: renderer -> sky/light -> world -> game loop.
import './style.css'
import '@fontsource/cinzel/500.css'
import '@fontsource/cinzel/700.css'
import '@fontsource/cinzel/900.css'
import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import '@fontsource/alegreya-sans/700.css'
import '@fontsource/noto-sans-runic/400.css'
import * as THREE from 'three'
import { createRenderer } from './render/renderer.js'
import { createPost } from './render/post.js'
import { createLighting } from './render/lighting.js'
import { createSky, createEnvironment } from './render/sky.js'
import { U, applyPreset } from './render/uniforms.js'
import { loadSurfaceTextures } from './render/textures.js'
import { createContext, buildWorld } from './world/index.js'
import { VIEWS, START } from './world/layout.js'
import { Input } from './core/input.js'
import { events } from './core/events.js'
import { store } from './core/storage.js'

const params = new URLSearchParams(location.search)
const canvas = document.getElementById('c')
const BOOT_MSG = {
  terrain: 'Raising the island…', clouds: 'Gathering the clouds…', wall: 'Building the great wall…',
  city: 'Raising the city of Asgard…', valhalla: 'Roofing Valhalla with shields…', landmarks: 'Setting Hliðskjálf…',
  bilskirnir: 'Building Bilskirnir…', nature: 'Planting the groves…', water: 'Pouring the rivers…',
  bifrost: 'Kindling the Bifröst…', yggdrasil: 'Growing Yggdrasil…', isles: 'Scattering the sky-isles…',
  storm: 'Brewing the storm…', batching: 'Binding the stones…', collision: 'Weighing the world…', done: 'Waking the storm…',
}
const bootBar = document.querySelector('#boot .boot-bar i')
const bootMsg = document.querySelector('#boot .boot-msg')

function fatal(msg) {
  bootMsg.textContent = msg
  bootMsg.style.color = '#ff9a7a'
}

async function main() {
  const gl2 = document.createElement('canvas').getContext('webgl2')
  if (!gl2) return fatal('This realm needs WebGL 2. Please try a recent Chrome, Edge, Firefox or Safari.')

  const R = createRenderer(canvas)
  const renderer = R.renderer
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 30000)
  camera.position.set(...VIEWS.overview[0])
  camera.lookAt(...VIEWS.overview[1])
  scene.add(camera)

  const sky = createSky()
  scene.add(sky)
  const lights = createLighting(scene, renderer, R.tier)
  const env = createEnvironment(renderer)
  let timeName = params.get('time') || store.get('time', 'dusk')
  let preset = applyPreset(timeName, lights)
  scene.environment = env.update()
  scene.environmentIntensity = 0.55
  renderer.toneMappingExposure = preset.exposure
  U.uDetail.value = R.tier.detail
  // cloud raymarch loop counts per tier (uniforms: no recompile). norm must stay 3: normals need all three height samples
  const cl = R.tier.cloud
  U.uMarchN.value = cl.march; U.uRefineN.value = cl.refine; U.uShadowN.value = cl.shadow; U.uNormN.value = cl.norm; U.uBoltN.value = cl.bolt

  const post = createPost(renderer, scene, camera, R.tier)
  R.onResize.push((w, h) => {
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    post.setSize(w, h)
  })
  R.resize()

  const input = new Input(canvas)

  // three keys programs on the bound target's colour space: the scene draws into the composer's
  // linear buffer, so compile against it (on the canvas we would build sRGB twins nobody uses)
  async function prewarm() {
    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(post.composer.inputBuffer)
    try { await renderer.compileAsync(scene, camera) } finally { renderer.setRenderTarget(prev) }
  }

  // ---- build the world ----
  const ctx = createContext({ scene, renderer, tier: R.tier, camera })
  // baked surface detail textures decode while the world builds
  const texLoad = loadSurfaceTextures(renderer, { size: R.tier.name === 'low' ? 512 : 1024 })
  const bootT0 = performance.now()
  const bootLog = (what) => console.info(`[boot] ${what} ${Math.round(performance.now() - bootT0)} ms`)
  await buildWorld(ctx, (p, name) => {
    bootBar.style.width = `${Math.round(p * 92)}%`
    bootMsg.textContent = BOOT_MSG[name] || `Raising ${name}…`
  })

  await texLoad
  lights.collectCasters(scene)

  if (params.has('anchors')) showAnchors(ctx)

  // shader prewarm so the first seconds of flight do not hitch
  bootLog('world')
  // shader compilation gives no progress: ease the bar toward the end so it never looks frozen
  bootMsg.textContent = 'Kindling the runes…'
  let creep = 92
  const creepTimer = setInterval(() => { creep += (99.5 - creep) * 0.06; bootBar.style.width = `${creep.toFixed(1)}%` }, 120)
  try { await prewarm() } catch (e) { console.warn('compileAsync', e) }
  clearInterval(creepTimer)
  bootLog('compile')
  bootBar.style.width = '100%'

  // ---- dev harness: ?test=name loads src/dev/name-test.js (owned by its module author) ----
  const harnesses = import.meta.env.DEV ? import.meta.glob('./dev/*-test.js') : {}
  let harness = null
  const testName = params.get('test')
  if (testName && harnesses[`./dev/${testName}-test.js`]) {
    const mod = await harnesses[`./dev/${testName}-test.js`]()
    harness = await mod.setup({ THREE, scene, camera, renderer, ctx, post, input, U, lights, events, store, R })
  }

  // ---- the game (unless a debug mode was requested) ----
  const debug = { fly: params.has('fly'), yaw: 0, pitch: 0, speed: 60 }
  const view = params.get('view')
  if (!view && !debug.fly && !harness) {
    const { createGame } = await import('./game/game.js')
    const g = await createGame({ R, renderer, scene, camera, post, lights, env, ctx, input, timeName })
    bootLog('game')
    try { await prewarm() } catch { /* ignore */ }
    bootLog('compile2')
    g.start()
    const bootEl = document.getElementById('boot')
    bootMsg.textContent = BOOT_MSG.done
    bootEl.classList.add('done')
    setTimeout(() => bootEl.remove(), 1200)
    window.__thor = {
      THREE, scene, camera, renderer, U, ctx, R, post, lights, input, game: g, VIEWS,
      ready: true,
      setView: () => false,
      stats: () => ({ fps: R.fps().toFixed(1), scale: R.scale.toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, tier: R.tier.name }),
    }
    return
  }
  function setView(name) {
    const v = VIEWS[name]
    if (!v) return false
    camera.position.set(...v[0])
    camera.lookAt(...v[1])
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ')
    debug.yaw = e.y; debug.pitch = e.x
    return true
  }
  if (view) setView(view)
  else if (debug.fly) { camera.position.set(START.x, START.y + 4, START.z + 14); debug.yaw = START.yaw }

  canvas.addEventListener('click', () => { if (debug.fly) input.requestLock() })
  events.on('key', (code) => {
    if (code === 'KeyN') {
      const order = ['dusk', 'night', 'dawn']
      timeName = order[(order.indexOf(timeName) + 1) % order.length]
      preset = applyPreset(timeName, lights)
      scene.environment = env.update()
      renderer.toneMappingExposure = preset.exposure
      store.set('time', timeName)
    }
  })

  const fwd = new THREE.Vector3(), right = new THREE.Vector3()
  function updateDebugFly(dt) {
    const look = input.consumeLook(dt)
    debug.yaw -= look.dx
    debug.pitch = THREE.MathUtils.clamp(debug.pitch - look.dy, -1.5, 1.5)
    camera.quaternion.setFromEuler(new THREE.Euler(debug.pitch, debug.yaw, 0, 'YXZ'))
    camera.getWorldDirection(fwd)
    right.crossVectors(fwd, camera.up).normalize()
    const sp = debug.speed * (input.keysDown.has('ShiftLeft') ? 6 : 1)
    camera.position.addScaledVector(fwd, input.move.y * sp * dt)
    camera.position.addScaledVector(right, input.move.x * sp * dt)
    if (input.down('jump')) camera.position.y += sp * dt
    if (input.keysDown.has('KeyC')) camera.position.y -= sp * dt
  }

  // ---- loop ----
  let last = performance.now()
  let time = 0
  const focus = new THREE.Vector3()
  function frame(now) {
    requestAnimationFrame(frame)
    const dtMs = now - last
    last = now
    const dt = Math.min(0.1, dtMs / 1000)
    time += dt
    R.govern(dtMs)
    input.update()
    if (debug.fly) updateDebugFly(dt)
    U.uTime.value = time
    if (harness && harness.update) harness.update(dt, time)
    for (const fn of ctx.updates) fn(dt, time, camera)
    focus.copy(camera.position)
    const ground = ctx.collision.groundBelow(focus, 2000)
    lights.update(focus, camera, isFinite(ground) ? camera.position.y - ground : 600, 0)
    post.update(dt, time)
    renderer.info.reset()
    post.render(dt)
  }
  requestAnimationFrame(frame)
  document.getElementById('boot').classList.add('done')

  // handle for tools and the screenshot script
  window.__thor = {
    THREE, scene, camera, renderer, U, ctx, R, post, lights, input, setView, VIEWS,
    ready: true,
    stats: () => ({ fps: R.fps().toFixed(1), scale: R.scale.toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, tier: R.tier.name, geometries: renderer.info.memory.geometries, programs: renderer.info.programs?.length }),
  }
}

// Debug: draw every anchor proxy (boxes cyan, cylinders yellow, segments magenta, points white)
function showAnchors(ctx) {
  const pos = [], col = []
  const C = { 0: [0.2, 1, 1], 1: [1, 0.9, 0.2], 2: [1, 0.3, 1], 3: [1, 1, 1] }
  const line = (a, b, c) => { pos.push(...a, ...b); col.push(...c, ...c) }
  for (const it of ctx.anchors.items) {
    const c = C[it.type]
    if (it.type === 0) {
      const corners = []
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const lx = sx * it.hw, lz = sz * it.hd
        corners.push([it.cx + lx * it.cos + lz * it.sin, it.cz - lx * it.sin + lz * it.cos])
      }
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4]
        line([a[0], it.cy + it.hh, a[1]], [b[0], it.cy + it.hh, b[1]], c)
        line([a[0], it.cy - it.hh, a[1]], [b[0], it.cy - it.hh, b[1]], c)
        line([a[0], it.cy - it.hh, a[1]], [a[0], it.cy + it.hh, a[1]], c)
      }
    } else if (it.type === 1) {
      for (let i = 0; i < 12; i++) {
        const t0 = (i / 12) * Math.PI * 2, t1 = ((i + 1) / 12) * Math.PI * 2
        line([it.x + Math.cos(t0) * it.r, it.y1, it.z + Math.sin(t0) * it.r], [it.x + Math.cos(t1) * it.r, it.y1, it.z + Math.sin(t1) * it.r], c)
        if (i % 3 === 0) line([it.x + Math.cos(t0) * it.r, it.y0, it.z + Math.sin(t0) * it.r], [it.x + Math.cos(t0) * it.r, it.y1, it.z + Math.sin(t0) * it.r], c)
      }
    } else if (it.type === 2) line([it.ax, it.ay, it.az], [it.bx, it.by, it.bz], c)
    else { line([it.x - 2, it.y, it.z], [it.x + 2, it.y, it.z], c); line([it.x, it.y - 2, it.z], [it.x, it.y + 2, it.z], c) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.8 }))
  m.renderOrder = 999
  m.frustumCulled = false
  ctx.scene.add(m)
}

main().catch((e) => {
  console.error(e)
  fatal('Something went wrong forging the realm: ' + (e && e.message ? e.message : e))
})
