// Thor's movement: a fixed 1/60 s simulation with five modes: ground, air, glide, swing, tumble.
// Rapier's kinematic character controller resolves the body against the world (slopes, steps,
// sliding along walls). The forces are ours: gravity, quadratic air drag, a glide polar that
// trades height for speed and stalls when slow, rising winds that lift a glider, Mjölnir's
// tether (src/player/tether.js), and hard impacts that bounce Thor and send him tumbling.
import * as THREE from 'three'
import { player } from './state.js'
import { api, teleportState } from './api.js'
import { events } from '../core/events.js'
import { clamp, smoothstep, wrapAngle } from '../core/math.js'
import { Tether, newSwing, swingTick, gradeRelease, G } from './tether.js'
import { BOUNDS, START } from '../world/layout.js'
import { GROUP, groups } from '../physics/rapier.js'

const RADIUS = 0.42
const HALF = 0.62 // capsule half segment: the body is 2.08 m tall
const OFFSET = 0.03 // the controller's skin gap
const CENTER = HALF + RADIUS + OFFSET // feet -> capsule centre
const CHEST = 1.3
const STEP = 1 / 60

// Tuning (metres, seconds)
export const TUNE = {
  // ground: momentum above run speed bleeds slowly, slopes speed you up or slow you down
  run: 13.5, accel: 52, brake: 44, overBrake: 11, slope: 0.35,
  jumpV: 12.5, jumpCut: 0.55, coyote: 0.12, buffer: 0.15,
  // air: drag a = -k v|v| (terminal ~75 m/s); steering bends the course, it never brakes
  airDrag: 0.0042, airHop: 8, airCarry: 16, airLean: 12, airTurn: 0.85,
  // glide: stall below 12 m/s; looking level settles at ~28 m/s, 8 degrees down. Drag is parasitic (k v^2)
  // plus induced (c cos^2 / v^2: holding Thor up costs more the slower he flies), so the flattest glide
  // is at ~18 m/s, slow flight sinks more and fast flight pays for its speed with height
  glideDrag: 0.0036, glideInduced: 400, glideSlope: 0.14, glideStall: 12, glideLat: 34, glideBrake: 2.8, glideMax: 95,
  swingMax: 62,
  // impacts (speed into the surface, m/s)
  softLand: 14, heavyLand: 21, crash: 33, bonk: 19,
  fallRespawn: -40, ceiling: 2300,
}

const UP = new THREE.Vector3(0, 1, 0)
const DOWN = new THREE.Vector3(0, -1, 0)
const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _a = new THREE.Vector3()
const _d = new THREE.Vector3()
const _chest = new THREE.Vector3()
const _floorN = new THREE.Vector3()
const _wallN = new THREE.Vector3()
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), faceIndex: 0 }
const _desired = { x: 0, y: 0, z: 0 }
const _moved = { x: 0, y: 0, z: 0 }
const _next = { x: 0, y: 0, z: 0 }

export function createPhysics({ collision, anchors, input, rapier, getWind }) {
  const { RAPIER, world } = rapier
  const tether = new Tether(collision, anchors)
  const sw = newSwing()

  // ---- Rapier body: a kinematic capsule moved by the character controller
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
    .setTranslation(START.x, START.y + CENTER, START.z))
  // the body touches the world and shoves props; the controller below only steers around the world
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS)
    .setCollisionGroups(groups(GROUP.THOR, GROUP.WORLD | GROUP.PROP)), body)
  const kcc = world.createCharacterController(OFFSET)
  kcc.setUp({ x: 0, y: 1, z: 0 })
  kcc.setSlideEnabled(true)
  kcc.enableAutostep(0.55, 0.25, false)
  kcc.enableSnapToGround(0.6)
  kcc.setMaxSlopeClimbAngle((52 * Math.PI) / 180)
  kcc.setMinSlopeSlideAngle((47 * Math.PI) / 180)
  const FILTER = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
  const FILTER_GROUPS = groups(GROUP.THOR, GROUP.WORLD)

  const st = {
    time: 0, tickN: 0,
    grace: 0, buffer: 0, recast: 0, retry: 0, autoRecast: -1,
    rise: false, cut: false, jumpAge: 10,
    releaseAge: 10, releaseQuality: 0,
    follow: { active: false, t: 0, span: 0.15, pull: 0, kick: 0 },
    pinned: 0, catchAge: 10, landLock: 0, castT: 0,
    tumbleT: 0, tumbleMin: 0.8, glideLock: 0, braking: false, lifted: false,
    failStart: -1, failLast: -9, failEmit: -9,
    groundY: -Infinity, groundAhead: -Infinity, lastFlat: 0,
    safe: new THREE.Vector3(START.x, START.y, START.z), safeYaw: START.yaw,
  }
  player.checkpoint.set(START.x, START.y, START.z)
  player.checkpointYaw = START.yaw

  // ------------------------------------------------------------------ helpers
  const course = new THREE.Vector3(0, 0, -1)
  const heading = new THREE.Vector3(0, 0, -1)
  let steer = 0

  // mode changes emit the edge events, so audio, FX and UI hear about every path into a mode
  function setMode(m) {
    const old = player.mode
    if (old === m) return
    player.mode = m
    player.modeTime = 0
    if (old === 'glide') events.emit('glideStop', { pos: player.pos.clone() })
    if (m === 'glide') events.emit('glideStart', { pos: player.pos.clone(), speed: player.vel.length() })
  }
  function chest(out = _chest) { return out.set(player.pos.x, player.pos.y + CHEST, player.pos.z) }
  function flatSpeed() { return Math.hypot(player.vel.x, player.vel.z) }

  function readHeading() {
    const yaw = player.lookYaw
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
    const rx = Math.cos(yaw), rz = -Math.sin(yaw)
    const mx = player.move.x, my = player.move.y
    const ix = rx * mx + fx * my, iz = rz * mx + fz * my
    const l = Math.hypot(ix, iz)
    steer = Math.min(1, l)
    if (l > 0.05) heading.set(ix / l, 0, iz / l)
    else heading.set(fx, 0, fz)
  }

  // ------------------------------------------------------------------ the swing
  function tryAttach() {
    const c = chest()
    // course: the velocity when coasting, the stick when steering
    const flat = flatSpeed()
    if (steer <= 0.05 && flat >= 3) course.set(player.vel.x / flat, 0, player.vel.z / flat)
    else if (steer < 0.5 && flat >= 3) course.set(player.vel.x / flat, 0, player.vel.z / flat).lerp(heading, 0.28).normalize()
    else course.copy(heading)
    const opts = { lastHand: player.hand }
    let best = tether.pick(c, player.vel, course, player.lookPitch, opts)
    if (!best && flat < 8) {
      // boxed in: nothing ahead is reachable, so try the camera's way, then behind and the sides
      const yaw = player.lookYaw
      for (let k = 0; k < 4 && !best; k++) {
        const a = yaw + (k === 0 ? 0 : k === 1 ? Math.PI : k === 2 ? 1.57 : -1.57)
        course.set(-Math.sin(a), 0, -Math.cos(a))
        best = tether.pick(c, player.vel, course, player.lookPitch, opts)
      }
    }
    if (!best) {
      // a cast that keeps failing says so after 0.3 s (audio clicks, the HUD shakes the reticle)
      if (st.failStart < 0 || st.time - st.failLast > 0.2) st.failStart = st.time
      st.failLast = st.time
      if (st.time - st.failStart > 0.3 && st.time - st.failEmit > 0.9) {
        st.failEmit = st.time
        events.emit('castFail', { pos: player.pos.clone() })
      }
      return false
    }
    st.failStart = -1
    attach(best.p, best.n, best.across)
    return true
  }

  function tryAttachFromGround() {
    // look for an anchor from a point slightly above, then hop into it
    const saveY = player.pos.y
    player.pos.y += 2
    const vSave = _w.copy(player.vel)
    player.vel.addScaledVector(heading, 6)
    player.vel.y = 12
    const ok = tryAttach()
    player.pos.y = saveY
    if (!ok) { player.vel.copy(vSave); return false }
    sw.length = chest().distanceTo(sw.anchor)
    player.ropeLength = sw.length
    player.vel.y = 16
    player.grounded = false
    st.grace = 0
    events.emit('jump', { pos: player.pos.clone(), grip: true })
    return true
  }

  function attach(point, normal, across) {
    const c = chest()
    sw.active = true
    sw.anchor.copy(point)
    sw.normal.copy(normal)
    sw.length = c.distanceTo(point)
    sw.age = 0
    sw.tension = 0
    sw.peak = 0
    sw.back = false
    const speed = player.vel.length()
    sw.fast = smoothstep(51, 80, speed)
    sw.catchSpeed = speed
    st.catchAge = 0
    tether.last.copy(point)
    player.hand = across > 0 ? 'R' : 'L'
    player.anchor = sw.anchor
    player.anchorNormal.copy(normal)
    player.ropeLength = sw.length
    player.swingTime = 0
    player.casting = 1
    player.castTarget.copy(point)
    player.hammerOut = true
    player.hammerPos.copy(c).y += 0.9
    st.castT = 0
    st.autoRecast = -1
    st.rise = false
    setMode('swing')
    events.emit('cast', { from: c.clone(), to: point.clone() })
    events.emit('attach', { anchor: point.clone(), normal: normal.clone(), hand: player.hand, speed })
  }

  function release(manual, extraUp = 0) {
    if (!sw.active) return
    const c = chest()
    const r = gradeRelease(sw, player.vel, c, manual)
    sw.active = false
    player.anchor = null
    player.hammerOut = false
    player.casting = 0
    // follow-through: the pull and kick are spread over ~9 ticks
    const f = st.follow
    f.active = r.pull > 0 || r.kick > 0
    f.t = 0; f.span = r.span; f.pull = r.pull; f.kick = r.kick
    st.releaseAge = 0
    st.releaseQuality = r.quality
    if (extraUp) {
      player.vel.y = Math.max(6, player.vel.y + extraUp)
      player.vel.addScaledVector(heading, 2)
      st.rise = true // a held jump opens the glide at the top of the pop, not on the way up
    }
    player.release.quality = r.quality
    player.release.grade = r.grade
    player.release.time = st.time
    st.recast = manual ? 0.18 : 0.05
    if (!manual) st.autoRecast = coast()
    setMode('air')
    events.emit('release', { quality: r.quality, grade: r.grade, speed: player.vel.length(), vel: player.vel.clone(), manual })
    if (r.grade === 'perfect') events.emit('perfect', { speed: player.vel.length() })
  }

  // wait before an automatic re-cast: let the upswing finish, catch on the way down
  function coast() {
    return clamp((Math.max(0, player.vel.y) / G) * 0.85, 0.12, 1.2)
  }

  function jump() {
    const v = player.vel
    st.buffer = 0
    st.grace = 0
    v.y = TUNE.jumpV
    v.addScaledVector(heading, 2.5 * steer)
    player.grounded = false
    st.rise = true
    st.cut = true
    st.jumpAge = 0
    setMode('air')
    events.emit('jump', { pos: player.pos.clone() })
  }

  // ------------------------------------------------------------------ respawn / teleport
  function placeBody() {
    _next.x = player.pos.x; _next.y = player.pos.y + CENTER; _next.z = player.pos.z
    body.setTranslation(_next, true)
    body.setNextKinematicTranslation(_next)
    world.propagateModifiedBodyPositionsToColliders() // the next controller query must start here, not where Thor was
  }
  function teleport(pos, yaw) {
    if (sw.active) { sw.active = false; player.anchor = null }
    teleportState(pos, yaw)
    player.hammerOut = false
    st.follow.active = false
    placeBody()
    setMode('air')
  }
  // R and the menu: back to the checkpoint (the high seat, or a trial's start)
  function respawn() {
    teleport(player.checkpoint, player.checkpointYaw)
    events.emit('respawn', { pos: player.pos.clone() })
  }
  // fell into the cloud sea: back to the last solid ground Thor stood on
  function rescue() {
    teleport(st.safe, st.safeYaw)
    events.emit('respawn', { pos: player.pos.clone(), fell: true })
  }
  api.respawn = respawn
  api.teleport = teleport

  // ------------------------------------------------------------------ the tick
  function tick(dt = STEP) {
    st.time += dt
    st.tickN++
    player.prevPos.copy(player.pos)
    player.modeTime += dt
    const v = player.vel
    if (player.frozen) { frozenTick(); world.step(); return }
    player.move.set(input.move.x, input.move.y)
    readHeading()

    // timers
    st.releaseAge += dt
    st.catchAge += dt
    st.recast -= dt
    st.retry -= dt
    st.landLock -= dt
    st.glideLock -= dt
    st.jumpAge += dt
    st.grace = player.grounded ? TUNE.coyote : st.grace - dt
    if (input.take('jump')) st.buffer = TUNE.buffer
    else st.buffer -= dt
    const jumpHeld = input.down('jump')
    // a latched press counts as held for one tick, so a tap shorter than a tick still casts
    const swingHeld = input.take('swing') || input.down('swing')
    if (input.take('reset')) { respawn(); return }
    getWind(player.pos, player.wind)

    let mode = player.mode

    // tumbling: no control until Thor has rolled out of it (in the air a held jump opens the glide)
    if (mode === 'tumble') {
      st.tumbleT += dt
      if (st.tumbleT > st.tumbleMin) {
        if (player.grounded && (flatSpeed() < 3.5 || st.tumbleT > 2.6)) {
          setMode('ground')
          st.landLock = 0.32
          events.emit('getUp', { pos: player.pos.clone() })
        } else if (!player.grounded && (jumpHeld || st.tumbleT > 1.4)) setMode(jumpHeld ? 'glide' : 'air')
      }
      mode = player.mode
    }

    if (mode === 'swing') {
      if (!swingHeld) release(true)
      else if (st.buffer > 0) { st.buffer = 0; release(true, 6) }
      mode = player.mode
    }

    // cast: hold to keep trying; a hold after an automatic release chains recasts
    if (st.autoRecast > 0) st.autoRecast -= dt
    if (!swingHeld) { st.autoRecast = -1; st.failStart = -1 }
    if (mode !== 'swing' && mode !== 'tumble' && swingHeld && st.recast <= 0 && st.retry <= 0 && st.autoRecast <= 0) {
      if (player.grounded || st.grace > 0) { if (!tryAttachFromGround()) st.retry = 0.065 }
      else if (!tryAttach()) st.retry = 0.065
      mode = player.mode
    }

    // jump (with coyote time and a press buffer)
    if ((mode === 'ground' || mode === 'air') && st.buffer > 0 && st.grace > 0 && st.landLock < 0.12) {
      jump()
      mode = 'air'
    }
    // a short tap makes a short hop
    if (st.cut && !jumpHeld && v.y > 0 && st.jumpAge < 0.3) { v.y *= TUNE.jumpCut; st.cut = false }
    if (v.y <= 3) { st.rise = false; st.cut = false }

    // glide: hold jump in the air. A held jump opens it at the top; a fresh press opens it at once
    if (mode === 'air' || mode === 'glide') {
      const fresh = st.buffer > 0 && st.grace <= 0
      const want = jumpHeld && st.glideLock <= 0 && (fresh || mode === 'glide' || !st.rise)
      if (want && mode === 'air') { if (fresh) st.buffer = 0; setMode('glide') }
      else if (!want && mode === 'glide') setMode('air')
      mode = player.mode
    }

    // ---------------- per-mode forces
    player.gliding = mode === 'glide'
    if (mode === 'ground') groundMove(dt)
    else if (mode === 'air') airMove(dt)
    else if (mode === 'glide') glideMove(dt)
    else if (mode === 'swing') swingMove(dt)
    else if (mode === 'tumble') tumbleMove(dt)

    // ---------------- the edges of the world
    if (player.pos.y > TUNE.ceiling) v.y -= (player.pos.y - TUNE.ceiling) * 3 * dt
    // horizontal boundary: an invisible headwind
    const r = Math.hypot(player.pos.x, player.pos.z)
    if (r > BOUNDS.radius - 400) {
      const ox = player.pos.x / r, oz = player.pos.z / r
      const out = v.x * ox + v.z * oz
      const room = BOUNDS.radius - r
      const allowed = room > 0 ? Math.sqrt(2 * 54 * room) : 0
      if (out > allowed) { v.x -= ox * (out - allowed); v.z -= oz * (out - allowed) }
      if (room < 0) { v.x -= ox * 20 * dt; v.z -= oz * 20 * dt }
    }

    moveAndCollide(dt)
    world.step()
    if (player.pos.y < TUNE.fallRespawn) { rescue(); return }

    // ---------------- derived state for animation, camera and UI
    const flat = flatSpeed()
    player.speed = v.length()
    player.flatSpeed = flat
    st.lastFlat = flat
    if (player.grounded) player.airTime = 0
    else player.airTime += dt
    // facing follows travel (quickly in the air), the stick on the ground; tumbling keeps it
    let want = player.facing
    if (mode === 'ground') { if (flat > 0.6) want = Math.atan2(-v.x, -v.z) }
    else if (mode !== 'tumble' && flat > 2) want = Math.atan2(-v.x, -v.z)
    let dYaw = want - player.facing
    while (dYaw > Math.PI) dYaw -= Math.PI * 2
    while (dYaw < -Math.PI) dYaw += Math.PI * 2
    const turn = clamp(dYaw * (1 - Math.exp(-(mode === 'ground' ? 14 : 20) * dt)), -14 * dt, 14 * dt)
    player.facing += turn
    // bank from the turn rate (gliders lean hard into turns)
    const bankK = mode === 'glide' ? 1.6 : 2.2
    player.bank += (clamp(-(turn / dt) / bankK, -1, 1) * smoothstep(5, 25, flat) - player.bank) * (1 - Math.exp(-6 * dt))
    const glideT = mode === 'glide' ? 1 : 0
    player.glideBlend += (glideT - player.glideBlend) * (1 - Math.exp(-7 * dt))
    player.landImpact = Math.max(0, player.landImpact - dt * 2.2)
    if (mode === 'tumble') {
      // roll about the axis across the slide; slows as Thor scrapes to a stop
      const spin = clamp(player.speed / 1.6, player.grounded ? 0.5 : 3, 13)
      player.tumbleSpin += spin * dt
    }
    if (player.casting > 0) {
      st.castT += dt
      player.casting = Math.max(0, 1 - st.castT / 0.11)
      const c = chest()
      _a.copy(c).y += 0.9
      player.hammerPos.lerpVectors(_a, sw.active ? sw.anchor : player.castTarget, 1 - player.casting)
    } else if (sw.active) player.hammerPos.copy(sw.anchor)
    if (sw.active) { player.ropeLength = sw.length; player.swingTime += dt }

    // altitude and the swing preview, a few times a second
    if (st.tickN % 4 === 0) {
      _a.copy(player.pos); _a.y += 0.5
      const gy = collision.groundBelow(_a, 2500)
      st.groundY = gy
      player.altitude = isFinite(gy) ? player.pos.y - gy : Infinity
      st.groundAhead = gy
      if (sw.active) {
        _a.set(player.pos.x + v.x * 0.6, player.pos.y + 0.5, player.pos.z + v.z * 0.6)
        st.groundAhead = Math.max(gy, collision.groundBelow(_a, 300))
      }
    }
    if (st.tickN % 6 === 0) updatePreview()
    // remember solid, level ground for a rescue from the cloud sea
    if (mode === 'ground' && player.grounded && player.modeTime > 0.6 && player.groundNormal.y > 0.85 && st.tickN % 15 === 0) {
      st.safe.copy(player.pos)
      st.safeYaw = player.facing
    }
  }

  // held on the title screen or a trial countdown: stand on whatever is below
  function frozenTick() {
    player.vel.set(0, 0, 0)
    player.speed = 0
    input.take('jump'); input.take('swing'); input.take('reset')
    if (player.mode !== 'ground' && st.tickN % 6 === 0) {
      _a.set(player.pos.x, player.pos.y + 0.5, player.pos.z)
      const gy = collision.groundBelow(_a, 2.6)
      if (isFinite(gy)) {
        player.pos.y = gy
        player.prevPos.copy(player.pos)
        player.grounded = true
        placeBody()
        setMode('ground')
      }
    }
  }

  function updatePreview() {
    if (!sw.active && player.mode !== 'tumble') {
      const c = chest()
      const flat = flatSpeed()
      if (steer <= 0.05 && flat >= 3) course.set(player.vel.x / flat, 0, player.vel.z / flat)
      else course.copy(heading)
      const best = tether.pick(c, player.vel, course, player.lookPitch, { quick: true, lastHand: player.hand })
      if (best) { player.preview = player.preview || new THREE.Vector3(); player.preview.copy(best.p) } else player.preview = null
    } else player.preview = null
  }

  // ------------------------------------------------------------------ mode forces
  function groundMove(dt) {
    const v = player.vel
    const flat = flatSpeed()
    const lock = st.landLock > 0 ? 0.35 : 1
    const target = TUNE.run * Math.min(1, steer * 1.15)
    if (flat > TUNE.run + 0.5 && steer > 0.05) {
      // carrying momentum from a landing or a swing: steer it, and let the ground bleed it off
      rotateFlat(v, heading, Math.min(4.5, 70 / flat) * steer * lock * dt)
      const k = Math.max(TUNE.run, flat - TUNE.overBrake * dt) / flat
      v.x *= k; v.z *= k
    } else {
      const tx = heading.x * target, tz = heading.z * target
      const dx = tx - v.x, dz = tz - v.z
      const dl = Math.hypot(dx, dz)
      const acc = (target > flat ? TUNE.accel : TUNE.brake) * lock
      if (dl > 1e-4) { const k = Math.min(dl, acc * dt) / dl; v.x += dx * k; v.z += dz * k }
    }
    // slopes: gravity along the ground speeds Thor downhill and slows him uphill
    const n = player.groundNormal
    if (n.y < 0.985) {
      v.x += G * n.y * n.x * TUNE.slope * dt
      v.z += G * n.y * n.z * TUNE.slope * dt
    }
    v.y = 0
  }

  function airMove(dt) {
    const v = player.vel
    // a float at the top of the arc after a clean release
    const hang = st.releaseAge < 2.4 ? st.releaseQuality * (1 - smoothstep(1.5, 7.5, Math.abs(v.y))) : 0
    v.y -= G * (1 - 0.5 * hang) * dt
    drag(dt, TUNE.airDrag)
    airSteer(dt)
    followThrough(dt)
  }

  function glideMove(dt) {
    const v = player.vel
    // the course: where Thor looks, tipped down by the glide slope. W dives, S flares the cape
    // (more drag, nose up) to slow down; A/D turn the view (camera.js), and so the course
    const brake = player.move.y < -0.3
    if (brake !== st.braking) { st.braking = brake; if (brake) events.emit('glideBrake') }
    // rising air under the cape (the HUD teaches it, audio and FX answer it)
    const lift = player.wind.y
    if (!st.lifted && lift > 4) { st.lifted = true; events.emit('updraft', { strength: lift }) }
    else if (st.lifted && lift < 2) st.lifted = false
    const yaw = player.lookYaw
    let pitch = player.lookPitch - TUNE.glideSlope - Math.max(0, player.move.y) * 0.4 + (brake ? 0.1 : 0)
    pitch = clamp(pitch, -1.4, 0.75)
    _d.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
    let speed = v.length()
    // stall: too slow to fly, so the nose drops until the air holds Thor again
    const stall = 1 - smoothstep(TUNE.glideStall * 0.55, TUNE.glideStall, speed)
    if (stall > 0) { _d.y += (-0.62 - _d.y) * stall; _d.normalize() }
    player.stall = stall
    // turn toward the course: more authority with speed, limited by how hard the cape can pull.
    // Heading and pitch turn separately, so a U-turn stays level (a straight blend toward a course
    // behind Thor would swing him through a dive)
    const dir = speed > 0.5 ? _v.copy(v).divideScalar(speed) : _v.copy(_d)
    const wmax = Math.min(2.4, TUNE.glideLat / Math.max(speed, 6)) * (0.4 + 0.6 * (1 - stall))
    const yaw0 = Math.atan2(-dir.x, -dir.z), pit0 = Math.asin(clamp(dir.y, -1, 1))
    const pit1 = Math.asin(clamp(_d.y, -1, 1))
    const dYaw = wrapAngle(Math.atan2(-_d.x, -_d.z) - yaw0), dPit = pit1 - pit0
    const ang = Math.hypot(dYaw * Math.cos(pit0), dPit)
    let rate = 0
    if (ang > 1e-4) {
      const k = Math.min(1, (wmax * dt) / ang)
      const yaw = yaw0 + dYaw * k, pit = pit0 + dPit * k
      dir.set(-Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit))
      rate = (ang * k) / dt
    }
    // speed: gravity along the path, air drag (parasitic and induced), and the cost of pulling hard
    const k = TUNE.glideDrag * (brake ? TUNE.glideBrake : 1)
    // (a stalled cape holds nothing up, so it pays no induced drag: Thor falls, gains speed and recovers)
    const induced = TUNE.glideInduced * (1 - dir.y * dir.y) * (1 - stall) / Math.max(speed * speed, 36)
    speed += (-G * dir.y - k * speed * speed - induced - 0.06 * rate * speed) * dt
    speed = clamp(speed, 3, TUNE.glideMax)
    v.copy(dir).multiplyScalar(speed)
    st.follow.active = false
  }

  function swingMove(dt) {
    const v = player.vel
    const c = chest()
    v.y -= G * dt // free fall first; the line's own gravity is added inside swingTick
    const keep = swingTick(sw, player, c, dt, swingInput(c))
    // occlusion check (every 3 ticks)
    let blocked = false
    if (st.tickN % 3 === 0) blocked = !collision.clear(c, sw.anchor, 1.2)
    v.multiplyScalar(1 - dt * 0.025)
    if (v.lengthSq() > TUNE.swingMax * TUNE.swingMax) v.setLength(TUNE.swingMax)
    if (!keep || blocked) release(false)
  }

  const swIn = { course: new THREE.Vector3(), heading: new THREE.Vector3(), steer: 0, pitch: 0, urgency: 0, low: 0, hazard: 0, clearance: 100, wallAhead: false }
  function swingInput(c) {
    const v = player.vel
    swIn.course.copy(steer > 0.05 ? heading : course)
    swIn.heading.copy(heading)
    swIn.steer = steer
    swIn.pitch = player.lookPitch
    // floor proximity: the bottom of the arc against the highest ground under the path ~0.6 s ahead
    const groundY = isFinite(st.groundY) ? st.groundY : -1e9
    const clearance = player.pos.y - groundY
    const pathY = Math.max(groundY, st.groundAhead)
    swIn.clearance = clearance
    const bottom = sw.anchor.y - sw.length - CHEST
    swIn.low = 1 - smoothstep(4.6, 12, bottom - pathY)
    swIn.urgency = v.y < -1 ? 1 - smoothstep(0.25, 1.2, clearance / -v.y) : 0
    // hazard: something in the way within ~0.45 s
    const speed = v.length()
    swIn.hazard = 0
    swIn.wallAhead = false
    if (speed > 8 && st.tickN % 2 === 0) {
      _v.copy(v).divideScalar(speed)
      const look = Math.max(5, speed * 0.45)
      const d = collision.raycast(c, _v, look)
      if (d !== Infinity) {
        swIn.hazard = 1 - d / look
        swIn.wallAhead = d < clamp(0.16 * speed, 5, 14)
      }
    }
    return swIn
  }

  function tumbleMove(dt) {
    const v = player.vel
    v.y -= G * dt
    drag(dt, TUNE.airDrag)
    if (player.grounded) {
      // scraping along the ground
      const flat = flatSpeed()
      if (flat > 1e-3) { const k = Math.max(0, flat - 16 * dt) / flat; v.x *= k; v.z *= k }
    }
  }

  // quadratic drag against the air (which may itself be rising)
  function drag(dt, k) {
    const v = player.vel, w = player.wind
    const rx = v.x - w.x, ry = v.y - w.y, rz = v.z - w.z
    const s = Math.hypot(rx, ry, rz)
    const f = k * s * dt
    v.x -= rx * f; v.y -= ry * f; v.z -= rz * f
  }

  function rotateFlat(v, toward, maxAng) {
    const cur = Math.atan2(v.x, v.z), want = Math.atan2(toward.x, toward.z)
    let ang = want - cur
    while (ang > Math.PI) ang -= Math.PI * 2
    while (ang < -Math.PI) ang += Math.PI * 2
    const yaw = clamp(ang, -maxAng, maxAng)
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const nx = v.x * c + v.z * s, nz = -v.x * s + v.z * c
    v.x = nx; v.z = nz
  }

  // air control bends the course (never brakes) above ~16 m/s; direct control when slow
  function airSteer(dt) {
    const v = player.vel
    if (steer < 0.05) return
    const flat = flatSpeed()
    const carry = smoothstep(TUNE.airHop, TUNE.airCarry, flat)
    if (carry > 0 && flat > 0.5) {
      rotateFlat(v, heading, Math.min(TUNE.airTurn, TUNE.airLean / flat) * steer * carry * dt)
      const dot = v.x * heading.x + v.z * heading.z
      if (dot > 0.7 * flat && flat < 19) {
        const add = Math.min(19 - flat, 16 * dt * steer * carry)
        v.x += heading.x * add; v.z += heading.z * add
      }
    }
    if (carry < 1) {
      const cruise = Math.max(10, flat)
      _a.set(heading.x * cruise - v.x, 0, heading.z * cruise - v.z)
      const l = _a.length()
      const maxD = dt * steer * (1 - carry) * 36
      if (l > maxD) _a.multiplyScalar(maxD / l)
      v.x += _a.x; v.z += _a.z
    }
  }

  // release follow-through: pitch the velocity up by `pull` and add `kick`, spread over the span
  function followThrough(dt) {
    const f = st.follow
    if (!f.active) return
    const v = player.vel
    const a0 = 1 - f.t / f.span
    f.t = Math.min(f.span, f.t + dt)
    const a1 = 1 - f.t / f.span
    const share = (a0 * a0 - a1 * a1) * 1.5 - 0.5 * (a0 * a0 * a0 - a1 * a1 * a1)
    const speed = v.length()
    if (speed > 1e-3) {
      const flat = flatSpeed()
      if (flat > 1e-3 && f.pull > 0) {
        const angNew = Math.atan2(v.y, flat) + f.pull * share
        const hx = v.x / flat, hz = v.z / flat
        v.set(hx * Math.cos(angNew) * speed, Math.sin(angNew) * speed, hz * Math.cos(angNew) * speed)
      }
      if (f.kick > 0) v.multiplyScalar((speed + f.kick * share) / speed)
    }
    if (f.t >= f.span) f.active = false
  }

  // ------------------------------------------------------------------ collision (Rapier)
  function moveAndCollide(dt) {
    const v = player.vel
    const mode = player.mode
    const wasGrounded = player.grounded
    // a glider rides the air it is in: rising wind lifts the whole body
    const ride = mode === 'glide' ? 1 : 0, w = player.wind
    _desired.x = (v.x + w.x * ride) * dt
    _desired.y = (v.y + w.y * ride) * dt - (mode === 'ground' ? 0.04 : 0)
    _desired.z = (v.z + w.z * ride) * dt
    kcc.computeColliderMovement(collider, _desired, FILTER, FILTER_GROUPS)
    kcc.computedMovement(_moved)
    player.pos.x += _moved.x
    player.pos.y += _moved.y
    player.pos.z += _moved.z
    _next.x = player.pos.x; _next.y = player.pos.y + CENTER; _next.z = player.pos.z
    body.setNextKinematicTranslation(_next)

    // contacts: remove the velocity into each surface, remembering the hardest floor and wall hits
    let floor = 0, wall = 0, ceiling = false
    const count = kcc.numComputedCollisions()
    for (let i = 0; i < count; i++) {
      const c = kcc.computedCollision(i)
      if (!c) continue
      const nx = c.normal1.x, ny = c.normal1.y, nz = c.normal1.z // the obstacle's outward normal
      const into = -(v.x * nx + v.y * ny + v.z * nz)
      if (ny > 0.6) { if (into > floor) { floor = into; _floorN.set(nx, ny, nz) } }
      else if (ny < -0.5) ceiling = true
      else if (into > wall) { wall = into; _wallN.set(nx, ny, nz) }
      if (into > 0) {
        // tumbling bodies bounce a little; everything else slides
        const back = mode === 'tumble' && into > 5 ? 1.3 : 1
        v.x += nx * into * back; v.y += ny * into * back; v.z += nz * into * back
      }
    }

    // pinned while swinging (the line drags Thor into geometry): let go instead of grinding
    const want = Math.hypot(_desired.x, _desired.y, _desired.z), got = Math.hypot(_moved.x, _moved.y, _moved.z)
    if (sw.active && want > 0.12 && got < 0.25 * want) {
      st.pinned += dt
      if (st.pinned > 0.2) { st.pinned = 0; release(false) }
    } else st.pinned = Math.max(0, st.pinned - dt)
    if (ceiling && sw.active) release(false)

    // ground: the controller's verdict, unless Thor is leaving it
    const grounded = kcc.computedGrounded() && v.y <= 1.5
    if (grounded) {
      _a.set(player.pos.x, player.pos.y + 0.6, player.pos.z)
      if (collision.raycast(_a, DOWN, 1.6, _hit) !== Infinity && _hit.normal.y > 0.5) player.groundNormal.copy(_hit.normal)
      else if (floor > 0) player.groundNormal.copy(_floorN)
      else player.groundNormal.copy(UP)
    }
    player.grounded = grounded

    const m = player.mode
    if (grounded) {
      if (m === 'swing') release(false) // touched down while swinging: let go
      if (v.y < 0) v.y = 0
      if (m === 'air' || m === 'glide' || m === 'swing') land(floor)
    } else if (m === 'ground') {
      setMode('air') // walked off a ledge
      st.rise = false
    }
    if (player.mode === 'tumble') return // a crash landing this tick already decided what happens
    // a hard hit on a wall: bounce off and tumble
    if (!player.grounded && wall >= TUNE.bonk && (m === 'air' || m === 'glide' || m === 'swing')) bonk(wall, _wallN)
    // a glider that runs into something slowly loses the air: the cape folds and Thor drops
    else if (m === 'glide' && !player.grounded && (wall > 5 || got < 0.3 * want)) { setMode('air'); st.glideLock = 0.45 }
    else if (m === 'ground' && wall > 9) events.emit('shake', { amount: 0.12, duration: 0.15 })
  }

  function land(impact) {
    if (impact >= TUNE.crash) { crash(impact, _floorN.y > 0.6 ? _floorN : UP); return }
    setMode('ground')
    st.follow.active = false // a release's follow-through ends on the ground, not in the next jump
    const flat = flatSpeed()
    player.landImpact = Math.max(player.landImpact, smoothstep(5, TUNE.crash, impact))
    if (impact >= TUNE.heavyLand) {
      // a braced, heavy landing: a roll when moving, a crouch when not
      st.landLock = flat > 9 ? 0.18 : 0.36
      if (flat > 9) { const k = 0.86; player.vel.x *= k; player.vel.z *= k }
      events.emit('land', { pos: player.pos.clone(), speed: impact, hard: true, roll: flat > 9 })
      events.emit('shake', { amount: Math.min(0.45, impact / 80), duration: 0.3 })
    } else {
      st.landLock = impact > TUNE.softLand ? 0.1 : 0
      if (impact > 4) events.emit('land', { pos: player.pos.clone(), speed: impact, hard: false })
    }
  }

  function startTumble(impact, n, min) {
    if (sw.active) release(false)
    setMode('tumble')
    st.tumbleT = 0
    st.tumbleMin = min
    st.glideLock = min * 0.6
    st.follow.active = false
    player.tumbleSpin = 0
    player.tumbleAxis.crossVectors(UP, _a.copy(player.vel).setY(0).normalize())
    if (player.tumbleAxis.lengthSq() < 1e-4) player.tumbleAxis.set(1, 0, 0)
    else player.tumbleAxis.normalize()
    player.vel.addScaledVector(n, Math.min(impact * 0.28, 8)) // a thud and a short bounce, not a rubber ball
  }

  // the ground came too fast: bounce, then tumble and slide
  function crash(impact, n) {
    startTumble(impact, n, 0.75 + Math.min(0.6, impact / 110))
    player.vel.x *= 0.8; player.vel.z *= 0.8
    player.grounded = false
    player.landImpact = 1
    events.emit('crash', { pos: player.pos.clone(), speed: impact, normal: n.clone() })
    events.emit('shake', { amount: Math.min(0.85, impact / 65), duration: 0.45 })
  }

  // a wall at speed: rebound with what is left, spinning
  function bonk(impact, n) {
    // keep a share of the speed along the wall, lose the rest
    const along = _a.copy(player.vel).addScaledVector(n, -player.vel.dot(n))
    player.vel.copy(along.multiplyScalar(0.55))
    startTumble(impact, n, 0.4 + Math.min(0.4, impact / 120))
    events.emit('bonk', { pos: player.pos.clone(), speed: impact, normal: n.clone() })
    events.emit('shake', { amount: Math.min(0.6, impact / 80), duration: 0.3 })
  }

  return {
    tick,
    respawn,
    rescue,
    teleport,
    tether,
    swing: sw,
    body,
    collider,
    get safePos() { return st.safe },
  }
}
