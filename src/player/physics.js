// Thor's movement: a fixed 1/60 s simulation. Modes: ground, air, swing, fly, glide, dive, zip,
// slam. Swinging follows swing city's model (src/player/tether.js); flight is energy based
// (climbing costs speed, diving earns it) and spends the storm meter, which skilful play refills.
import * as THREE from 'three'
import { player } from './state.js'
import { api } from './api.js'
import { events } from '../core/events.js'
import { clamp, smoothstep } from '../core/math.js'
import { Tether, newSwing, swingTick, gradeRelease, G } from './tether.js'
import { BOUNDS, START } from '../world/layout.js'

const RADIUS = 0.42
const SEG0 = 0.45 // capsule segment bottom (above feet)
const SEG1 = 1.68 // capsule segment top
const CHEST = 1.3
const STEP = 1 / 60

// Tuning (metres, seconds)
export const TUNE = {
  jog: 11, run: 15, sprint: 26,
  accel: 60, sprintAccel: 90,
  jumpV: 15.5, jumpKick: 3,
  coyote: 0.11, buffer: 0.14,
  airHop: 9, airCarry: 17, airLean: 13, airTurn: 0.8,
  swingPace: 35, swingFlow: 25,
  flyThrust: 38, flyTerm: 44, boostThrust: 82, boostTerm: 80, flyGravity: 0.55,
  flyDrain: 7.7, boostDrain: 11.5, hoverDrain: 3.5, // ~13 s of cruise (570 m) or ~5.4 s of boost per tank
  diveGravity: 2.15, terminal: 108, diveTerminal: 112,
  zipReach: 90, zipCharges: 2, zipWait: 0.85,
  boltCost: 25, boltRange: 450,
  softCeiling: 900, hardCeiling: 2300,
}

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _n = new THREE.Vector3()
const _chest = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _fwd3 = new THREE.Vector3()
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), faceIndex: 0 }
const _cap = { normal: new THREE.Vector3(), ground: false, maxUp: -1, count: 0, normals: Array.from({ length: 6 }, () => new THREE.Vector3()) }
const _crease = new THREE.Vector3()
const _slide = new THREE.Vector3()
const _moveStart = new THREE.Vector3()

// Clip velocity against every touched plane. Iterating handles obtuse corners; a crease the
// iteration cannot settle is slid along (cross of the two planes); a true corner stops.
function clipVelocity(v, planes, count) {
  for (let it = 0; it < 3; it++) {
    let any = false
    for (let i = 0; i < count; i++) {
      const into = v.dot(planes[i])
      if (into < -1e-5) { v.addScaledVector(planes[i], -into); any = true }
    }
    if (!any) return
  }
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
    _crease.crossVectors(planes[i], planes[j])
    const l = _crease.length()
    if (l < 1e-3) continue
    _crease.divideScalar(l)
    _slide.copy(_crease).multiplyScalar(v.dot(_crease))
    let ok = true
    for (let k = 0; k < count; k++) if (_slide.dot(planes[k]) < -1e-4) { ok = false; break }
    if (ok) { v.copy(_slide); return }
  }
  v.set(0, 0, 0)
}
const _segA = new THREE.Vector3()
const _segB = new THREE.Vector3()
const DOWN = new THREE.Vector3(0, -1, 0)

export function createPhysics({ collision, anchors, input, getAim }) {
  const tether = new Tether(collision, anchors)
  const sw = newSwing()
  const st = {
    time: 0,
    grace: 0, buffer: 0, recast: 0, retry: 0, autoRecast: -1,
    flyArm: 0, jumpHeldSinceGround: false,
    releaseAge: 10, releaseQuality: 0,
    follow: { active: false, t: 0, span: 0.15, pull: 0, kick: 0, axis: new THREE.Vector3() },
    pinned: 0,
    zipCharges: TUNE.zipCharges, zipWait: 0, zipTime: 0, zipDur: 0, zipDir: new THREE.Vector3(), zipPace: 0, zipTarget: new THREE.Vector3(), zipPoint: false,
    slamTime: 0, catchAge: 10, landLock: 0,
    tickN: 0, nearCheck: 0, nearEmit: 0, lastFlat: 0, lastHeading: 0, groundY: -Infinity,
    wasGrounded: false, lastAir: 0, losTick: 0, hover: false, castT: 0,
    boostWas: false, diveWas: false, flyWas: false, glideWas: false,
    failStart: -1, failLast: -9, failEmit: -9, groundAhead: -Infinity,
  }
  player.checkpoint.set(START.x, START.y, START.z)
  player.checkpointYaw = START.yaw

  // ------------------------------------------------------------------ helpers
  const course = new THREE.Vector3(0, 0, -1)
  const heading = new THREE.Vector3(0, 0, -1)
  let steer = 0

  // mode changes emit the edge events, so every path (cast from flight, zip, storm empty...)
  // reports consistently to audio/FX/UI
  function setMode(m) {
    const old = player.mode
    if (old === m) return
    const pos = player.pos.clone()
    if (old === 'fly') events.emit('flyStop', { pos })
    if (old === 'dive') events.emit('diveStop', { pos })
    player.mode = m
    player.modeTime = 0
    if (m === 'fly') events.emit('flyStart', { pos })
    else if (m === 'dive') events.emit('diveStart', { pos })
    else if (m === 'glide') events.emit('glideStart', { pos })
  }
  function chest(out = _chest) { return out.set(player.pos.x, player.pos.y + CHEST, player.pos.z) }

  function readHeading() {
    const yaw = player.lookYaw
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
    const rx = Math.cos(yaw), rz = -Math.sin(yaw)
    const mx = player.move.x, my = player.move.y
    let ix = rx * mx + fx * my, iz = rz * mx + fz * my
    const l = Math.hypot(ix, iz)
    steer = Math.min(1, l)
    if (l > 0.05) { heading.set(ix / l, 0, iz / l) } else heading.set(fx, 0, fz)
  }
  function camForward(out) {
    const yaw = player.lookYaw, pitch = player.lookPitch
    return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
  }

  function flatSpeed() { return Math.hypot(player.vel.x, player.vel.z) }

  // ------------------------------------------------------------------ swing
  function tryAttach(power) {
    const c = chest()
    // course: velocity direction when coasting, the stick when steering
    const flat = flatSpeed()
    if (steer <= 0.05 && flat >= 3) course.set(player.vel.x / flat, 0, player.vel.z / flat)
    else if (steer < 0.5 && flat >= 3) {
      course.set(player.vel.x / flat, 0, player.vel.z / flat).lerp(heading, 0.28).normalize()
    } else course.copy(heading)
    const opts = { power, lastHand: player.hand }
    let best = tether.pick(c, player.vel, course, player.lookPitch, opts)
    if (!best && flat < 8) { // (the ground grip adds a 6 m/s hop to the probe)
      // boxed in (wall or alcove): nothing ahead is reachable, so try the camera's way, then behind and the sides
      const yaw = player.lookYaw
      for (let k = 0; k < 4 && !best; k++) {
        const a = yaw + (k === 0 ? 0 : k === 1 ? Math.PI : k === 2 ? 1.57 : -1.57)
        course.set(-Math.sin(a), 0, -Math.cos(a))
        best = tether.pick(c, player.vel, course, player.lookPitch, opts)
      }
    }
    if (!best) {
      // a cast that keeps failing says so after 0.3 s (fx/audio listen for 'castFail')
      // (a gap in the attempts, e.g. a cast gated by a dive or zip, restarts the clock)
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
    st.zipCharges = TUNE.zipCharges
    st.autoRecast = -1
    setMode('swing')
    events.emit('cast', { from: c.clone(), to: point.clone() })
    events.emit('attach', { anchor: point.clone(), normal: normal.clone(), hand: player.hand, speed })
  }

  function release(manual, extraUp = 0) {
    if (!sw.active) return
    const c = chest()
    const powered = input.down('boost')
    const r = gradeRelease(sw, player.vel, c, manual, powered)
    sw.active = false
    player.anchor = null
    player.hammerOut = false
    player.casting = 0
    // follow-through: spread pull + kick over ~9 ticks
    const f = st.follow
    f.active = r.pull > 0 || r.kick > 0
    f.t = 0; f.span = r.span; f.pull = r.pull; f.kick = r.kick
    st.releaseAge = 0
    st.releaseQuality = r.quality
    // flow: rises with clean releases, falls with sloppy ones
    const gain = (r.quality - 0.42) * 0.46
    player.flow = gain > 0 ? Math.max(player.flow, Math.min(manual ? 1 : 0.35, player.flow + gain)) : Math.max(0, player.flow + gain)
    if (extraUp) {
      player.vel.y = Math.max(6, player.vel.y + extraUp)
      player.vel.addScaledVector(heading, 2)
    }
    player.release.quality = r.quality
    player.release.grade = r.grade
    player.release.time = st.time
    // storm charge for skill
    if (r.grade === 'perfect') api.addStorm(14, 'perfect')
    else if (r.grade === 'great') api.addStorm(8, 'great')
    else if (r.grade === 'good') api.addStorm(3, 'good')
    st.recast = manual ? 0.18 : 0.05
    if (!manual) st.autoRecast = coast()
    setMode('air')
    const speed = player.vel.length()
    events.emit('release', { quality: r.quality, grade: r.grade, speed, vel: player.vel.clone(), manual })
    if (r.grade === 'perfect') events.emit('perfect', { speed })
  }

  // wait before an automatic re-cast: let the upswing finish, catch on the way down
  function coast() {
    const rise = Math.max(0, player.vel.y)
    return clamp(rise / G * 0.85, 0.12, 1.2)
  }

  // ------------------------------------------------------------------ actions
  function tryZip() {
    if (st.zipCharges <= 0 || st.zipWait > 0 || player.mode === 'zip') return
    const c = chest()
    camForward(_fwd3)
    const d = collision.raycast(c, _fwd3, TUNE.zipReach, _hit)
    if (sw.active) release(false)
    st.zipCharges--
    st.zipWait = TUNE.zipWait
    st.zipTime = 0
    const speed = player.vel.length()
    if (d !== Infinity && d > 6) {
      st.zipPoint = true
      st.zipPace = clamp(Math.max(speed, 40) + 8, 48, 80)
      st.zipTarget.copy(_hit.point).addScaledVector(_hit.normal, 1.6)
      st.zipDir.subVectors(st.zipTarget, c).normalize()
      st.zipDur = Math.min(0.75, (d - 2) / st.zipPace + 0.08)
      player.zipTarget = st.zipTarget
      player.hammerPos.copy(_hit.point)
    } else {
      st.zipPoint = false
      _fwd3.y = clamp(_fwd3.y, -0.35, 0.35)
      st.zipDir.copy(_fwd3).normalize()
      st.zipPace = clamp(Math.max(36, speed) + 6, 0, 66)
      st.zipDur = 0.3
      st.zipTarget.copy(c).addScaledVector(st.zipDir, st.zipPace * 0.3)
      player.zipTarget = st.zipTarget
      player.hammerPos.copy(st.zipTarget)
    }
    player.hammerOut = true
    setMode('zip')
    events.emit('zip', { from: c.clone(), to: st.zipTarget.clone(), point: st.zipPoint })
  }

  function tryBolt() {
    if (!api.spendStorm(TUNE.boltCost)) { events.emit('boltFail', {}); return }
    const aim = getAim()
    const d = collision.raycast(aim.origin, aim.dir, TUNE.boltRange, _hit)
    const hit = d !== Infinity
    const to = hit ? _hit.point.clone() : aim.origin.clone().addScaledVector(aim.dir, 320)
    const from = to.clone().add(_a.set((Math.sin(st.time * 7.1) * 40), 260, Math.cos(st.time * 5.3) * 40))
    events.emit('bolt', { from, to, hit, normal: hit ? _hit.normal.clone() : new THREE.Vector3(0, 1, 0) })
    events.emit('shake', { amount: 0.35, duration: 0.35 })
    // thunder leap: a strike just below Thor blasts him upward
    if (hit) {
      const c = chest()
      const dist = c.distanceTo(to)
      if (dist < 20 && to.y < c.y - 0.5) {
        if (sw.active) release(false)
        _a.subVectors(c, to).normalize()
        const k = 1 - dist / 20
        player.vel.addScaledVector(_a, 26 * k + 8)
        player.vel.y = Math.max(player.vel.y, 16 + 10 * k)
        player.grounded = false
        setMode('air')
        events.emit('jump', { pos: player.pos.clone(), blast: true })
      }
    }
  }

  function respawn() {
    if (sw.active) { sw.active = false; player.anchor = null }
    api.teleport(player.checkpoint, player.checkpointYaw)
    player.vel.set(0, 0, 0)
    player.flow = 0
    player.hammerOut = false
    player.zipTarget = null
    st.follow.active = false
    setMode('air')
    events.emit('respawn', { pos: player.pos.clone() })
  }
  api.respawn = respawn

  // ------------------------------------------------------------------ the tick
  function tick(dt = STEP) {
    st.time += dt
    st.tickN++
    player.prevPos.copy(player.pos)
    player.modeTime += dt
    const v = player.vel
    if (player.frozen) {
      v.set(0, 0, 0)
      player.speed = 0
      input.take('jump'); input.take('zip'); input.take('bolt'); input.take('swing'); input.take('reset')
      // held near the ground (a trial countdown puts Thor just above its start): stand on it, ready,
      // instead of hanging in the falling pose
      if (player.mode !== 'ground' && st.tickN % 6 === 0) {
        _a.set(player.pos.x, player.pos.y + 0.5, player.pos.z)
        const gy = collision.groundBelow(_a, 2.6)
        if (isFinite(gy)) {
          player.pos.y = gy
          player.prevPos.copy(player.pos)
          player.grounded = true
          setMode('ground')
        }
      }
      return
    }
    player.move.set(input.move.x, input.move.y)
    readHeading()

    // timers
    st.releaseAge += dt
    st.catchAge += dt
    st.recast -= dt
    st.retry -= dt
    st.zipWait -= dt
    st.landLock -= dt
    st.grace = player.grounded ? TUNE.coyote : st.grace - dt
    if (input.take('jump')) st.buffer = TUNE.buffer
    else st.buffer -= dt
    const jumpHeld = input.down('jump')
    // latched presses count as held for one tick, so a tap shorter than a tick is never lost
    const swingHeld = input.take('swing') || input.down('swing')
    const diveHeld = input.take('dive') || input.down('dive')
    const boostHeld = input.down('boost')
    if (input.take('reset')) { respawn(); return }
    if (input.take('bolt')) tryBolt()
    if (input.take('zip')) tryZip()

    let mode = player.mode
    const airborne = !player.grounded

    // ---------------- mode transitions from input
    if (mode === 'slam') {
      st.slamTime -= dt
      v.set(0, Math.min(0, v.y), 0)
      if (st.slamTime <= 0) setMode('ground')
      if (st.buffer > 0) { // slam jump
        st.buffer = 0
        v.y = TUNE.jumpV * 1.35
        v.addScaledVector(heading, 6 * steer)
        player.grounded = false
        setMode('air')
        events.emit('jump', { pos: player.pos.clone(), slam: true })
      }
      mode = player.mode
    }

    if (mode === 'swing') {
      if (!swingHeld) release(true)
      else if (st.buffer > 0) { st.buffer = 0; release(true, 6) }
      else if (diveHeld) { release(false) }
      mode = player.mode
    }

    // swing cast: hold to keep trying; a hold after an automatic release chains recasts
    if (st.autoRecast > 0) st.autoRecast -= dt
    if (!swingHeld) { st.autoRecast = -1; st.failStart = -1 }
    if (mode !== 'swing' && mode !== 'zip' && mode !== 'slam' && swingHeld && st.recast <= 0 && st.retry <= 0 && !diveHeld && st.autoRecast <= 0) {
      if (player.grounded || st.grace > 0) {
        // grip jump from the ground straight into a swing
        if (!tryAttachFromGround(boostHeld)) st.retry = 0.065
      } else if (!tryAttach(boostHeld)) st.retry = 0.065
      mode = player.mode
    }

    if (mode === 'ground' || (mode === 'air' && st.grace > 0)) {
      if (st.buffer > 0 && st.grace > 0) {
        st.buffer = 0
        st.grace = 0
        const sprinting = boostHeld && flatSpeed() > TUNE.run
        v.y = TUNE.jumpV + (sprinting ? 2.5 : 0)
        v.addScaledVector(heading, TUNE.jumpKick * steer)
        player.grounded = false
        st.flyArm = 0.22
        st.jumpHeldSinceGround = true
        setMode('air')
        events.emit('jump', { pos: player.pos.clone() })
        mode = 'air'
      }
    }

    if (mode === 'air' || mode === 'fly' || mode === 'glide' || mode === 'dive') {
      // flight on/off
      if (!jumpHeld) st.jumpHeldSinceGround = false
      st.flyArm -= dt
      const freshPress = st.buffer > 0 && st.grace <= 0
      const wantFly = jumpHeld && (freshPress || mode === 'fly' || mode === 'glide' || (st.jumpHeldSinceGround && st.flyArm <= 0))
      if (diveHeld && mode !== 'dive') {
        setMode('dive')
        v.y = Math.min(v.y, -4)
      } else if (!diveHeld && mode === 'dive') {
        setMode('air')
      }
      mode = player.mode
      if (mode !== 'dive') {
        if (wantFly) {
          if (freshPress) st.buffer = 0
          if (player.stormLocked || player.storm <= 0.5) {
            if (mode !== 'glide') setMode('glide')
          } else if (mode !== 'fly') setMode('fly')
        } else if (mode === 'fly' || mode === 'glide') {
          setMode('air')
        }
      }
      mode = player.mode
    }

    // ---------------- per-mode dynamics
    player.flying = mode === 'fly'
    player.gliding = mode === 'glide'
    player.diving = mode === 'dive'
    player.boosting = mode === 'fly' && boostHeld && !player.stormLocked

    if (mode === 'ground') groundMove(dt, boostHeld)
    else if (mode === 'swing') swingMove(dt, boostHeld)
    else if (mode === 'fly') flyMove(dt, boostHeld)
    else if (mode === 'glide') glideMove(dt)
    else if (mode === 'dive') diveMove(dt)
    else if (mode === 'zip') zipMove(dt)
    else if (mode === 'air') airMove(dt)

    // boost/dive edge events
    if (player.boosting && !st.boostWas) events.emit('boostStart', { pos: player.pos.clone(), speed: v.length() })
    if (!player.boosting && st.boostWas) events.emit('boostStop', { pos: player.pos.clone() })
    st.boostWas = player.boosting

    // ---------------- environment forces
    // the charged cloud sea buoys Thor back up and recharges the storm
    if (player.pos.y < 30) {
      const k = smoothstep(30, -60, player.pos.y)
      v.y += 70 * k * dt
      if (v.y < -40 * (1 - k)) v.y += (Math.abs(v.y) * 2.5 * k) * dt
      v.x *= 1 - 0.8 * k * dt
      v.z *= 1 - 0.8 * k * dt
      if (k > 0.2) api.addStorm(22 * dt, 'clouds')
    }
    if (player.pos.y < -260) { respawn(); return }
    // ceilings
    if (player.pos.y > TUNE.hardCeiling) v.y -= (player.pos.y - TUNE.hardCeiling) * 3 * dt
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

    // ---------------- integrate with collision
    moveAndCollide(dt)

    // ---------------- storm economy
    const high = player.pos.y > TUNE.softCeiling ? 2 : 1
    if (player.flying) {
      const hover = player.vel.length() < 6
      let drain = hover ? TUNE.hoverDrain : TUNE.flyDrain
      if (player.boosting) drain += TUNE.boostDrain
      player.storm = Math.max(0, player.storm - drain * high * dt)
      if (player.storm <= 0) {
        player.stormLocked = true
        events.emit('stormEmpty', {})
        setMode(input.down('jump') ? 'glide' : 'air')
      }
    } else if (player.grounded) {
      // resting recharges slowly (after a beat): skill recharges fastest
      api.addStorm(7 * smoothstep(0.4, 1.2, player.modeTime) * dt, 'ground')
    } else if (player.mode === 'swing') api.addStorm((2 + 4 * smoothstep(20, 50, player.vel.length())) * dt, 'swing')
    if (player.diving && player.vel.length() > 50) api.addStorm(5 * dt, 'dive')

    // flow decay
    if (player.grounded) player.flow = Math.max(0, player.flow - dt * 1.6)
    else if (!sw.active && st.releaseAge > 3.2 && !player.flying) player.flow = Math.max(0, player.flow - dt * 0.22)

    // near misses: skimming surfaces at speed
    st.nearCheck -= dt
    st.nearEmit -= dt
    if (st.nearCheck <= 0 && !player.grounded) {
      st.nearCheck = 0.1
      const speed = player.vel.length()
      if (speed > 40) {
        const d = collision.closest(chest(), 8)
        if (d < 8 && d > 0.6) {
          api.addStorm(6 * 0.1 * (1 + (8 - d) / 8), 'near')
          if (st.nearEmit <= 0) { st.nearEmit = 0.7; events.emit('nearMiss', { pos: player.pos.clone(), dist: d, speed }) }
        }
      }
    }

    // ---------------- derived state for animation, camera, UI
    const flat = flatSpeed()
    player.speed = v.length()
    player.flatSpeed = flat
    st.lastFlat = flat
    if (player.grounded) player.airTime = 0
    else player.airTime += dt
    // facing follows travel (fast in the air), stick on the ground
    let want = player.facing
    if (player.mode === 'ground') { if (flat > 0.6) want = Math.atan2(-v.x, -v.z) }
    else if (flat > 2) want = Math.atan2(-v.x, -v.z)
    else if (player.mode === 'fly') want = player.lookYaw
    let dYaw = want - player.facing
    while (dYaw > Math.PI) dYaw -= Math.PI * 2
    while (dYaw < -Math.PI) dYaw += Math.PI * 2
    const turn = clamp(dYaw * (1 - Math.exp(-(player.mode === 'ground' ? 14 : 23) * dt)), -14 * dt, 14 * dt)
    player.facing += turn
    // bank from turn rate
    const yawRate = turn / dt
    player.bank += (clamp(-yawRate / 2.2, -1, 1) * smoothstep(5, 25, flat) - player.bank) * (1 - Math.exp(-6 * dt))
    const flyT = player.flying || player.gliding ? 1 : 0
    player.flyBlend += (flyT - player.flyBlend) * (1 - Math.exp(-6 * dt))
    player.slamCharge = player.diving ? smoothstep(20, 70, -v.y) : Math.max(0, player.slamCharge - dt * 3)
    player.landImpact = Math.max(0, player.landImpact - dt * 2.2)
    if (player.casting > 0) {
      st.castT += dt
      player.casting = Math.max(0, 1 - st.castT / 0.11)
      const c = chest()
      _a.copy(c).y += 0.9
      player.hammerPos.lerpVectors(_a, sw.active ? sw.anchor : player.castTarget, 1 - player.casting)
    } else if (sw.active) player.hammerPos.copy(sw.anchor)
    if (sw.active) { player.ropeLength = sw.length; player.swingTime += dt }

    // altitude, previews (a few times per second)
    if (st.tickN % 4 === 0) {
      _a.copy(player.pos); _a.y += 0.5
      const gy = collision.groundBelow(_a, 2500)
      st.groundY = gy
      player.altitude = isFinite(gy) ? player.pos.y - gy : Infinity
      st.groundAhead = gy
      if (sw.active) {
        _a.set(player.pos.x + player.vel.x * 0.6, player.pos.y + 0.5, player.pos.z + player.vel.z * 0.6)
        st.groundAhead = Math.max(gy, collision.groundBelow(_a, 300))
      }
    }
    if (st.tickN % 6 === 0) updatePreviews()
  }

  function tryAttachFromGround(power) {
    // look for an anchor from a point slightly above, then hop into it
    const saveY = player.pos.y
    player.pos.y += 2
    const vSave = _w.copy(player.vel)
    player.vel.addScaledVector(heading, 6)
    player.vel.y = 12
    const ok = tryAttach(power)
    player.pos.y = saveY
    if (!ok) { player.vel.copy(vSave); return false }
    sw.length = chest().distanceTo(sw.anchor) // true rope length, the pop comes from vel.y below
    player.ropeLength = sw.length
    player.vel.y = 16
    player.grounded = false
    st.grace = 0
    events.emit('jump', { pos: player.pos.clone(), grip: true })
    return true
  }

  function updatePreviews() {
    if (!sw.active && player.mode !== 'zip') {
      const c = chest()
      const flat = flatSpeed()
      if (steer <= 0.05 && flat >= 3) course.set(player.vel.x / flat, 0, player.vel.z / flat)
      else course.copy(heading)
      const best = tether.pick(c, player.vel, course, player.lookPitch, { quick: true, lastHand: player.hand })
      if (best) { player.preview = player.preview || new THREE.Vector3(); player.preview.copy(best.p) } else player.preview = null
    } else player.preview = null
    if (player.storm >= TUNE.boltCost && !player.stormLocked) {
      const aim = getAim()
      const d = collision.raycast(aim.origin, aim.dir, TUNE.boltRange, _hit)
      if (d !== Infinity) { player.boltTarget = player.boltTarget || new THREE.Vector3(); player.boltTarget.copy(_hit.point) } else player.boltTarget = null
    } else player.boltTarget = null
  }

  // ------------------------------------------------------------------ mode dynamics
  function groundMove(dt, boostHeld) {
    const v = player.vel
    const flat = flatSpeed()
    const target = steer < 0.05 ? 0 : (boostHeld ? TUNE.sprint : steer > 0.7 ? TUNE.run : TUNE.jog) * Math.min(1, steer * 1.2)
    const tx = heading.x * target, tz = heading.z * target
    const dx = tx - v.x, dz = tz - v.z
    const dl = Math.hypot(dx, dz)
    let acc = target > flat ? (boostHeld ? TUNE.sprintAccel : TUNE.accel) : Math.max(44, Math.min(146, 8.3 * flat))
    if (st.landLock > 0) acc *= 0.4
    if (dl > 1e-4) {
      const k = Math.min(dl, acc * dt) / dl
      v.x += dx * k; v.z += dz * k
    }
    // stick to the ground (slopes): a small downward bias; collision snaps us
    v.y = Math.min(v.y, 0) - 4 * dt
    // walked off a ledge
    if (!player.grounded) setMode('air')
  }

  function airMove(dt) {
    const v = player.vel
    // gravity, with a float at the apex after a good release
    const hang = st.releaseAge < 2.4 ? st.releaseQuality * (1 - smoothstep(1.5, 7.5, Math.abs(v.y))) : 0
    applyGravity(dt, G * (1 - 0.5 * hang), TUNE.terminal)
    airSteer(dt)
    followThrough(dt)
    capSpeeds(dt, false)
  }

  function swingMove(dt, powered) {
    const v = player.vel
    const c = chest()
    // free-fall gravity first (line gravity is added on top inside swingTick)
    v.y -= G * dt
    const inp = swingInput(c, powered)
    const keep = swingTick(sw, player, c, dt, inp)
    // occlusion check (every 3 ticks)
    st.losTick++
    let blocked = false
    if (st.losTick % 3 === 0) blocked = !collision.clear(c, sw.anchor, 1.2)
    v.multiplyScalar(1 - dt * 0.025)
    capSpeeds(dt, true)
    if (!keep || blocked) release(false)
  }

  const swIn = { course: new THREE.Vector3(), heading: new THREE.Vector3(), steer: 0, powered: false, pitch: 0, urgency: 0, low: 0, hazard: 0, clearance: 100, wallAhead: false }
  function swingInput(c, powered) {
    const v = player.vel
    swIn.course.copy(course)
    if (steer > 0.05) swIn.course.copy(heading)
    swIn.heading.copy(heading)
    swIn.steer = steer
    swIn.powered = powered
    swIn.pitch = player.lookPitch
    // floor proximity: the bottom of the arc vs the ground below
    const groundY = isFinite(st.groundY) ? st.groundY : -1e9
    const clearance = player.pos.y - groundY
    // the arc bottom is judged against the highest ground under the path ~0.6 s ahead, not just under the feet
    const pathY = Math.max(groundY, st.groundAhead)
    swIn.clearance = clearance
    const bottom = sw.anchor.y - sw.length - CHEST
    swIn.low = 1 - smoothstep(4.6, 12, bottom - pathY)
    swIn.urgency = v.y < -1 ? 1 - smoothstep(0.25, 1.2, clearance / -v.y) : 0
    // hazard: an obstacle along the path within ~0.45 s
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

  function flyMove(dt, boostHeld) {
    const v = player.vel
    camForward(_fwd3)
    // the stick bends the course left/right; back = air brake
    if (Math.abs(player.move.x) > 0.05) {
      const yaw = -player.move.x * 0.9
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const nx = _fwd3.x * c + _fwd3.z * s, nz = -_fwd3.x * s + _fwd3.z * c
      _fwd3.x = nx; _fwd3.z = nz
    }
    const brake = player.move.y < -0.3
    let speed = v.length()
    const dir = speed > 0.5 ? _v.copy(v).divideScalar(speed) : _v.copy(_fwd3)
    // turn toward the look direction, tighter when slow
    const wmax = Math.min(3.2, 100 / Math.max(speed, 1)) * (boostHeld ? 0.85 : 1)
    const ang = dir.angleTo(_fwd3)
    if (ang > 1e-4) {
      const t = Math.min(1, (wmax * dt) / ang)
      dir.lerp(_fwd3, t).normalize()
    }
    const boost = boostHeld && !player.stormLocked
    // no stick and no boost: let go of the throttle and settle into a hover (cheap storm drain)
    const hoverNow = steer < 0.05 && !boost && player.modeTime > 0.45
    const thrust = brake || hoverNow ? 0 : boost ? TUNE.boostThrust : TUNE.flyThrust
    const term = boost ? TUNE.boostTerm : TUNE.flyTerm
    const drag = (thrust > 0 ? thrust : TUNE.flyThrust) / (term * term) * speed * speed
    speed += (thrust - drag - G * TUNE.flyGravity * dir.y) * dt
    if (brake) speed -= 40 * dt
    else if (hoverNow) speed -= 32 * dt
    speed = clamp(speed, 0, 125)
    v.copy(dir).multiplyScalar(speed)
    // hover: settle and bob gently when slow
    if (speed < 4) {
      v.multiplyScalar(0.9)
      v.y += Math.sin(st.time * 2.1) * 0.6 * dt
    }
    st.follow.active = false
  }

  function glideMove(dt) {
    const v = player.vel
    // look direction pitched down by the glide angle: a level look sinks ~4 m/s at ~28 m/s,
    // looking down trades height for speed, looking up trades speed for height (no free climb)
    const p = clamp(player.lookPitch - 0.15, -1.3, 0.8)
    _fwd3.set(-Math.sin(player.lookYaw) * Math.cos(p), Math.sin(p), -Math.cos(player.lookYaw) * Math.cos(p))
    let speed = v.length()
    // near stall the climb fades out so speed cannot run out
    if (_fwd3.y > -0.15) _fwd3.y = -0.15 + (_fwd3.y + 0.15) * smoothstep(16, 24, speed)
    _fwd3.normalize()
    const dir = speed > 0.5 ? _v.copy(v).divideScalar(speed) : _v.copy(_fwd3)
    const wmax = Math.min(1.8, 60 / Math.max(speed, 1))
    const ang = dir.angleTo(_fwd3)
    if (ang > 1e-4) dir.lerp(_fwd3, Math.min(1, (wmax * dt) / ang)).normalize()
    // glide polar: the slope sets the speed (sin 0.15 -> ~28 m/s, steeper dives go faster)
    const pull = -G * 0.6 * dir.y
    const drag = 0.00268 * speed * speed
    speed = clamp(speed + (pull - drag) * dt, 14, 110)
    v.copy(dir).multiplyScalar(speed)
    st.follow.active = false
    // recovered enough storm: back to flight if still holding jump
    if (!player.stormLocked && input.down('jump')) setMode('fly')
  }

  function diveMove(dt) {
    const v = player.vel
    applyGravity(dt, G * TUNE.diveGravity, TUNE.diveTerminal)
    // aimed dive: when looking down, bend the plunge toward the look direction
    camForward(_fwd3)
    const speed = v.length()
    if (player.lookPitch < -0.3 && speed > 1) {
      const dir = _v.copy(v).divideScalar(speed)
      const ang = dir.angleTo(_fwd3)
      if (ang > 1e-4) {
        dir.lerp(_fwd3, Math.min(1, (1.6 * dt) / ang)).normalize()
        v.copy(dir).multiplyScalar(speed)
      }
    } else airSteer(dt)
    capSpeeds(dt, false, true)
  }

  function zipMove(dt) {
    const v = player.vel
    st.zipTime += dt
    if (st.zipPoint) {
      const c = chest()
      _a.subVectors(st.zipTarget, c)
      const d = _a.length()
      if (d > 1e-3) st.zipDir.copy(_a).divideScalar(d)
      v.copy(st.zipDir).multiplyScalar(st.zipPace)
      if (d < st.zipPace * dt * 1.2 || st.zipTime > st.zipDur + 0.3) {
        // arrive: pop up over the lip and keep most of the speed
        v.copy(st.zipDir).multiplyScalar(st.zipPace * 0.55)
        v.y = Math.max(v.y, 11)
        endZip()
      }
    } else {
      const burst = st.zipPace * (1 + 0.32 * Math.sin(Math.PI * st.zipTime / 0.3))
      const k = 1 - Math.exp(-26 * dt)
      v.x += (st.zipDir.x * burst - v.x) * k
      v.z += (st.zipDir.z * burst - v.z) * k
      v.y += clamp(st.zipDir.y * burst + 2.5 - v.y, -240 * dt, 300 * dt)
      if (st.zipTime >= st.zipDur) endZip()
    }
  }
  function endZip() {
    player.hammerOut = false
    player.zipTarget = null
    st.releaseAge = 0
    st.releaseQuality = 0.45
    setMode('air')
    events.emit('zipArrive', { pos: player.pos.clone() })
  }

  function applyGravity(dt, g, terminal) {
    const v = player.vel
    const drag = v.y < -29 ? clamp((v.y * v.y - 900) / (terminal * terminal - 900), 0, 1) : 0
    v.y -= dt * g * (1 - drag)
    v.multiplyScalar(1 - dt * 0.025)
  }

  // air control bends the course (never brakes) above ~17 m/s; direct control when slow
  function airSteer(dt) {
    const v = player.vel
    if (steer < 0.05) return
    const flat = flatSpeed()
    const carry = smoothstep(TUNE.airHop, TUNE.airCarry, flat)
    if (carry > 0 && flat > 0.5) {
      const rate = Math.min(TUNE.airTurn, TUNE.airLean / flat) * steer * carry * dt
      const cur = Math.atan2(v.x, v.z), want = Math.atan2(heading.x, heading.z)
      let ang = want - cur
      while (ang > Math.PI) ang -= Math.PI * 2
      while (ang < -Math.PI) ang += Math.PI * 2
      const yaw = clamp(ang, -rate, rate)
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const nx = v.x * c + v.z * s, nz = -v.x * s + v.z * c
      v.x = nx; v.z = nz
      const dot = (v.x * heading.x + v.z * heading.z)
      if (dot > 0.7 * flat && flat < 21) {
        const add = Math.min(21 - flat, 19 * dt * steer * carry)
        v.x += heading.x * add; v.z += heading.z * add
      }
    }
    if (carry < 1) {
      const cruise = Math.max(12, flat)
      _a.set(heading.x * cruise - v.x, 0, heading.z * cruise - v.z)
      const l = _a.length()
      const maxD = dt * steer * (1 - carry) * 40
      if (l > maxD) _a.multiplyScalar(maxD / l)
      v.x += _a.x; v.z += _a.z
    }
  }

  // release follow-through: pitch the velocity up by `pull` and add `kick` over the span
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
      // rotate up around the horizontal axis perpendicular to the flat velocity
      const flat = flatSpeed()
      if (flat > 1e-3 && f.pull > 0) {
        const angNow = Math.atan2(v.y, flat)
        const angNew = angNow + f.pull * share
        const sp = speed
        const hx = v.x / flat, hz = v.z / flat
        v.set(hx * Math.cos(angNew) * sp, Math.sin(angNew) * sp, hz * Math.cos(angNew) * sp)
      }
      if (f.kick > 0) v.multiplyScalar((speed + f.kick * share) / speed)
    }
    if (f.t >= f.span) f.active = false
  }

  function capSpeeds(dt, onLine, dive = false) {
    const v = player.vel
    const flat = flatSpeed()
    const powered = input.down('boost')
    const limit = dive ? 57 : TUNE.swingPace + TUNE.swingFlow * player.flow + (powered && onLine ? 4 : 0)
    if (flat > limit) {
      const retention = st.catchAge < 5 && sw.catchSpeed > 55 ? 2.4 : 8
      const most = Math.max(limit, st.lastFlat - retention * dt)
      if (flat > most) { const k = most / flat; v.x *= k; v.z *= k }
    }
    if (v.length() > 114) v.setLength(114)
    st.lastFlat = Math.hypot(v.x, v.z)
  }

  // ------------------------------------------------------------------ collision
  function moveAndCollide(dt) {
    const v = player.vel
    const disp = v.length() * dt
    const n = clamp(Math.ceil(disp / 0.35), 1, 12)
    const wasGrounded = player.grounded
    const preVy = v.y
    const preSpeed = v.length()
    let ground = false
    let hitWall = 0
    _moveStart.copy(player.pos)
    for (let i = 0; i < n; i++) {
      player.pos.addScaledVector(v, dt / n)
      _segA.set(player.pos.x, player.pos.y + SEG0, player.pos.z)
      _segB.set(player.pos.x, player.pos.y + SEG1, player.pos.z)
      const c = collision.resolveCapsule(_segA, _segB, RADIUS, _cap)
      if (c > 0) {
        player.pos.set(_segA.x, _segA.y - SEG0, _segA.z)
        let headBump = false
        for (let k = 0; k < _cap.count; k++) {
          const nrm = _cap.normals[k]
          const into = v.dot(nrm)
          if (into < 0 && Math.abs(nrm.y) < 0.5) hitWall = Math.max(hitWall, -into)
          if (nrm.y < -0.6) headBump = true
        }
        clipVelocity(v, _cap.normals, _cap.count)
        if (_cap.maxUp > 0.6) ground = true
        if (headBump && sw.active) release(false) // head bump ends a swing
      }
    }
    // pinned while swinging (the line drags Thor into geometry): let go instead of grinding
    if (sw.active && preSpeed > 8 && player.pos.distanceTo(_moveStart) < 0.25 * preSpeed * dt) {
      st.pinned += dt
      if (st.pinned > 0.2) { st.pinned = 0; release(false) }
    } else st.pinned = Math.max(0, st.pinned - dt)
    // ground probe + snap when walking
    _a.set(player.pos.x, player.pos.y + 0.6, player.pos.z)
    const snap = wasGrounded && player.mode === 'ground' ? 0.9 : 0.7
    const d = collision.raycast(_a, DOWN, 0.6 + snap, _hit)
    if (d !== Infinity && _hit.normal.y > 0.6 && v.y <= 0.5) {
      const gy = _a.y - d
      if (player.pos.y - gy < (wasGrounded ? snap : 0.12) + 0.02) {
        player.pos.y = gy
        ground = true
        player.groundNormal.copy(_hit.normal)
      }
    }
    const landing = ground && !wasGrounded
    // fast flight skims along the ground instead of landing
    const canLand = !(player.mode === 'swing' || player.mode === 'zip' || (player.mode === 'fly' && v.length() > 18))
    player.grounded = ground && canLand
    if (player.mode === 'swing' && ground && v.y <= 0) {
      // touched down while swinging: let go
      release(false)
      player.grounded = true
    }
    if (player.grounded) {
      if (v.y < 0) v.y = 0
      if (landing || player.mode !== 'ground' && player.mode !== 'slam') land(-Math.min(preVy, 0), preSpeed)
    }
    // a hard airborne hit on a wall turns part of the lost speed into a scramble up the face: Thor
    // keeps moving up and over (or up the rope) instead of dying flat against the stone
    const m = player.mode
    if (hitWall > 12 && !player.grounded && (m === 'swing' || m === 'air' || m === 'glide' || m === 'fly')) {
      const kick = Math.min(26, (hitWall - 8) * 0.6)
      v.y = Math.max(v.y, Math.min(32, Math.max(v.y, 0) + kick))
    }
    if (hitWall > 30) {
      events.emit('shake', { amount: Math.min(0.6, hitWall / 90), duration: 0.25 })
      events.emit('bonk', { pos: player.pos.clone(), speed: hitWall })
    }
  }

  function land(impact, speed) {
    const was = player.mode
    st.zipCharges = TUNE.zipCharges
    if (was === 'dive' && impact > 22) {
      const power = smoothstep(22, 100, impact)
      player.vel.set(player.vel.x * 0.2, 0, player.vel.z * 0.2)
      st.slamTime = 0.34
      setMode('slam')
      api.addStorm(10, 'slam')
      events.emit('slam', { pos: player.pos.clone(), power }) // fx.js adds the power-scaled shake
      player.landImpact = 1
      return
    }
    setMode('ground')
    const hard = impact > 26
    player.landImpact = Math.max(player.landImpact, smoothstep(6, 40, impact))
    st.landLock = hard ? 0.3 : impact > 12 ? 0.15 : 0
    // keep some momentum, bleed the rest
    const flat = flatSpeed()
    if (flat > TUNE.sprint) { const k = Math.max(TUNE.sprint, flat * 0.75) / flat; player.vel.x *= k; player.vel.z *= k }
    if (impact > 4) events.emit('land', { pos: player.pos.clone(), speed: impact, hard })
    if (hard) events.emit('shake', { amount: Math.min(0.5, impact / 90), duration: 0.3 })
  }

  return {
    tick,
    respawn,
    tether,
    swing: sw,
    get zipCharges() { return st.zipCharges },
    teleport(pos, yaw) { api.teleport(pos, yaw); setMode('air') },
  }
}
