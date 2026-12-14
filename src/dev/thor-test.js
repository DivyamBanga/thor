// Dev harness for the Thor character: ?test=thor  [&pose=<mode>] [&cam=0..4] [&storm=0..100] [&dist=5] [&ts=0.1 slow motion] [&x=&z= spot]
// Cycles through every gameplay mode (3 s each) by writing the player state and emitting events.
import { createThor } from '../player/thor.js'
import { player } from '../player/state.js'
import { groundHeight } from '../world/layout.js'
import { events } from '../core/events.js'

const MODES = ['idle', 'walk', 'run', 'sprint', 'jump', 'cast', 'swing', 'release', 'hover', 'fly', 'boost', 'glide', 'dive', 'zip', 'slam', 'catch']
const DUR = 3
const PI_ = Math.PI

export async function setup({ THREE, scene, camera, ctx }) {
  const params = new URLSearchParams(location.search)
  const poseParam = params.get('pose')
  const camParam = params.get('cam')
  const dist = parseFloat(params.get('dist') || '5')
  const stormParam = parseFloat(params.get('storm') || '100')
  const tyParam = parseFloat(params.get('ty') || '0.05')
  const dyParam = params.get('dy')
  const ts = parseFloat(params.get('ts') || '1') // time scale for catching fast moments in stills
  let sim = 0
  const tFix = params.get('t') != null ? parseFloat(params.get('t')) : null // freeze the mode clock for stills

  const thor = createThor(ctx)
  window.__thorChar = thor
  // a flat, lit, building-free paved plaza (override with &x= &z=)
  const X0 = parseFloat(params.get('x') || '56'), Z0 = parseFloat(params.get('z') || '20')
  const gy = (x, z) => { const h = groundHeight(x, z); return isFinite(h) ? h : 300 }
  const G0 = gy(X0, Z0)

  const v = new THREE.Vector3(), chest = new THREE.Vector3(), anchor = new THREE.Vector3(), tmp = new THREE.Vector3()
  const hammerPos = player.hammerPos, castTarget = player.castTarget
  let lastMode = '', modeT0 = 0, handToggle = 0
  let released = false
  const rel0 = { p: new THREE.Vector3(), v: new THREE.Vector3() }

  function resetFlags() {
    player.anchor = null; player.casting = 0; player.hammerOut = false; player.flying = false; player.boosting = false
    player.diving = false; player.gliding = false; player.zipTarget = null; player.slamCharge = 0; player.landImpact = 0
    player.grounded = true; player.mode = 'ground'; player.swingPhase = 0; player.bank = 0; player.altitude = 0
    player.move.set(0, 0)
  }

  function setKin(x, y, z, vx, vy, vz, facing) {
    player.pos.set(x, y, z); player.renderPos.set(x, y, z); player.prevPos.set(x, y, z)
    player.vel.set(vx, vy, vz)
    player.speed = Math.hypot(vx, vy, vz); player.flatSpeed = Math.hypot(vx, vz)
    if (facing !== undefined) player.facing = player.lookYaw = facing
  }
  // move on a circle of radius R around (X0, Z0) at speed s, counter-clockwise from above
  function circle(t, s, R, y, vy = 0) {
    const w = s / R, th = t * w
    const x = X0 + R * Math.cos(th) - R, z = Z0 + R * Math.sin(th)
    if (y === G0) y = gy(x, z)
    const vx = -s * Math.sin(th), vz = s * Math.cos(th)
    setKin(x, y, z, vx, vy, vz, Math.atan2(-vx, -vz))
    return th
  }

  const scripts = {
    idle(t) { setKin(X0, G0, Z0, 0, 0, 0, 0.3); player.landImpact = 0 },
    walk(t) { const R = 12; circle(t, 2.2, R, G0) },
    run(t) { circle(t, 6.5, 16, G0); player.grounded = true },
    sprint(t) { circle(t, 13, 30, G0) },
    jump(t, k) {
      const p = t % 2.6, vy0 = 9.5, g = 22
      const fl = 2 * vy0 / g
      if (p < fl) {
        const y = vy0 * p - 0.5 * g * p * p
        setKin(X0 + 6 * p - 8, G0 + y, Z0, 6, vy0 - g * p, 0, -Math.PI / 2)
        player.mode = 'air'; player.grounded = false; player.altitude = y
        player.facing = -Math.PI / 2
        if (k !== 'frozen') player.landImpact = 0
      } else {
        setKin(X0 + 6 * fl - 8, G0, Z0, 0, 0, 0, -Math.PI / 2)
        player.landImpact = Math.max(0, 1 - (p - fl) * 1.6)
        player.mode = 'ground'
      }
    },
    cast(t) {
      setKin(X0, G0, Z0, 0, 0, 0, 0)
      const p = t % 3
      anchor.set(X0 + 4, G0 + 24, Z0 - 22)
      player.castTarget.copy(anchor)
      thor.getHand('R', v)
      if (p < 0.8) {
        const k = p / 0.8
        player.casting = k; player.hammerOut = true
        hammerPos.lerpVectors(v, anchor, Math.min(1, k * 1.0))
        hammerPos.y += 0.0
      } else if (p < 1.6) {
        player.casting = 0; player.hammerOut = true; hammerPos.copy(anchor)
      } else { player.casting = 0; player.hammerOut = false }
    },
    // short throw and return, for the hammer arc and the catch recoil
    catch(t) {
      setKin(X0, G0, Z0, 0, 0, 0, 0.3)
      const p = t % 2
      anchor.set(X0 + 3, G0 + 5, Z0 - 8)
      player.castTarget.copy(anchor)
      player.casting = 0; player.hammerOut = p < 0.7
      if (p < 0.7) hammerPos.copy(anchor)
    },
    swing(t) {
      const p = t % 3
      if (p < 0.02 && lastSwingP > 2.9) handToggle ^= 1
      lastSwingP = p
      const A = anchor.set(X0, G0 + 30, Z0 - 6)
      const L = 26
      const th0 = -0.55, th1 = 1.0
      const k = p / 3
      const th = th0 + (th1 - th0) * k
      const thd = (th1 - th0) / 3 * (0.6 + 1.1 * Math.sin(Math.PI * k)) // varying speed
      const x = A.x, z = A.z - L * Math.sin(th), y = A.y - L * Math.cos(th)
      const sp = L * thd * 1.8
      const vz = -sp * Math.cos(th), vy = sp * Math.sin(th)
      setKin(x, y, z, 0, vy, vz, 0)
      player.mode = 'swing'; player.grounded = false; player.altitude = y - G0
      player.anchor = player.anchor || new THREE.Vector3(); player.anchor.copy(A)
      player.anchorNormal.set(0, -1, 0)
      player.hand = handToggle ? 'L' : 'R'
      player.swingPhase = Math.max(-1, Math.min(1, th / 1.0))
      player.hammerOut = true; hammerPos.copy(A)
      player.casting = p < 0.35 ? p / 0.35 : 0
      if (p < 0.35) {
        thor.getHand(player.hand, v)
        hammerPos.lerpVectors(v, A, p / 0.35)
        player.castTarget.copy(A)
      }
    },
    release(t) {
      const p = t % 3
      if (p < 0.5) {
        released = false
        scripts.swing(p + 1.6)
        player.casting = 0
        player.hammerOut = true
        if (!rel0.p.lengthSq()) rel0.p.set(0, 0, 0)
        rel0.p.copy(player.renderPos); rel0.v.copy(player.vel)
      } else {
        resetFlags()
        if (!released) {
          released = true
          player.release.quality = 0.95; player.release.grade = 'perfect'; player.release.time = performance.now() / 1000
          rel0.v.multiplyScalar(1.3)
          events.emit('release', { quality: 0.95, grade: 'perfect', speed: rel0.v.length(), vel: rel0.v })
        }
        const q = p - 0.5
        const g = 24
        setKin(rel0.p.x + rel0.v.x * q, rel0.p.y + rel0.v.y * q - 0.5 * g * q * q, rel0.p.z + rel0.v.z * q, rel0.v.x, rel0.v.y - g * q, rel0.v.z, 0)
        player.mode = 'air'; player.grounded = false; player.altitude = 40
        player.hammerOut = q < 0.12
        if (player.hammerOut) hammerPos.copy(anchor)
      }
    },
    hover(t) {
      const y = G0 + 14 + Math.sin(t * 1.3) * 0.4
      setKin(X0, y, Z0, Math.sin(t * 0.9) * 0.6, 0, Math.cos(t * 0.7) * 0.5, 0.4)
      player.flying = true; player.mode = 'fly'; player.grounded = false; player.altitude = 14
    },
    fly(t) { circle(t, 24, 45, G0 + 28, Math.sin(t * 0.8) * 3); player.flying = true; player.mode = 'fly'; player.grounded = false; player.altitude = 28 },
    boost(t) { circle(t, 48, 90, G0 + 28); player.flying = true; player.boosting = true; player.mode = 'fly'; player.grounded = false; player.altitude = 28 },
    glide(t) { circle(t, 22, 50, G0 + 40 - (t % 3) * 8, -8); player.gliding = true; player.mode = 'glide'; player.grounded = false; player.altitude = 30 },
    dive(t) {
      const p = t % 3
      if (p < 1.8) {
        const y = Math.max(G0 + 0.5, G0 + 80 - 42 * p - 8 * p * p)
        setKin(X0, y, Z0 + 12 * p, 0, -42 - 16 * p, 12, Math.PI)
        player.diving = true; player.mode = 'dive'; player.grounded = false; player.altitude = y - G0
        player.slamCharge = Math.min(1, p / 1.5)
        player.hammerOut = false
      } else {
        setKin(X0, G0, Z0 + 12 * 1.8, 0, 0, 0, Math.PI)
        player.mode = 'slam'; player.modeTime = p - 1.8; player.altitude = 0
        player.landImpact = Math.max(0, 1 - (p - 1.8) * 1.5)
      }
    },
    zip(t) {
      const p = t % 1.2
      const dir = new THREE.Vector3(0, 0.25, -1).normalize()
      setKin(X0 + 0, G0 + 20 + p * 30 * 0.25, Z0 - p * 30, 0, 7.5, -30, 0)
      player.zipTarget = player.zipTarget || new THREE.Vector3()
      player.zipTarget.set(X0, G0 + 24, Z0 - 40)
      player.hammerOut = true; hammerPos.copy(player.zipTarget)
      player.mode = 'zip'; player.grounded = false; player.altitude = 20
      void dir
    },
    slam(t) {
      setKin(X0, G0, Z0, 0, 0, 0, 0)
      player.mode = 'slam'; player.modeTime = Math.min(0.42, (t % 2) * 0.5)
      player.landImpact = 0.4
      player.hammerOut = false
    },
  }
  let lastSwingP = 0

  function updateCamera(t) {
    thor.getChest(chest)
    let off, dy, d = dist
    if (camParam == null) { off = t * 0.35; dy = 1.2 + Math.sin(t * 0.3) * 0.6 }
    else {
      const c = parseInt(camParam, 10)
      if (c === 0) { off = 0; dy = 1.3 } // the game camera: behind and slightly above
      else if (c === 1) { off = Math.PI / 2; dy = 0.3; d = dist * 0.8 }
      else if (c === 2) { off = Math.PI; dy = 0.6; d = dist * 0.85 }
      else if (c === 4) { off = PI_ - 0.7; dy = 0.5; d = dist * 0.8 } // front three-quarter
      else { off = -0.75; dy = 1.3; d = dist * 0.65 }
    }
    const a = player.facing + off
    if (dyParam != null) dy = parseFloat(dyParam)
    camera.position.set(chest.x + Math.sin(a) * d, chest.y + dy, chest.z + Math.cos(a) * d)
    camera.lookAt(chest.x, chest.y + tyParam, chest.z)
  }

  let frame = 0
  return {
    update(dt, time) {
      if (ts !== 1) { dt *= ts; sim += dt; time = sim }
      window.__thorSim = time
      const idx = poseParam ? Math.max(0, MODES.indexOf(poseParam)) : Math.floor(Math.max(0, time) / DUR) % MODES.length
      const name = MODES[idx]
      if (name !== lastMode) { lastMode = name; modeT0 = time; resetFlags(); player.hammerOut = false; released = false; player.storm = stormParam }
      const t = tFix != null ? tFix : poseParam ? time : time - modeT0
      player.storm = stormParam
      window.__thorT = time
      player.stormMax = 100
      player.modeTime = t
      if (typeof scripts[name] !== "function") { console.error("thor-test: bad mode", name, idx, time); return }
      scripts[name](t)
      player.hammerPos = hammerPos
      const t0 = performance.now()
      thor.update(dt, time, camera)
      const ms = performance.now() - t0
      const B = (window.__thorBench = window.__thorBench || { n: 0, sum: 0, max: 0 })
      if (frame > 30) { B.n++; B.sum += ms; if (ms > B.max) B.max = ms }
      updateCamera(time)
      if (frame++ === 5) window.__thorStats = { mode: name }
    },
  }
}
