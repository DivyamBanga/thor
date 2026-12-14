// Third-person camera rig (after swing city's sprung boom): yaw/pitch belong to the player, while
// boom length, FOV, roll and a few eye-only offsets follow smoothed "flight", "quick", "rush" and
// "plunge" scalars. The boom collides with a sphere cast and pulls in fast, pushes out slowly.
import * as THREE from 'three'
import { player } from './state.js'
import { events } from '../core/events.js'
import { clamp, smoothstep } from '../core/math.js'

const approach = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt)
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a }

const _fwd = new THREE.Vector3()
const _right = new THREE.Vector3()
const _want = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3() }
const _euler = new THREE.Euler(0, 0, 0, 'YXZ')

export function createRig(camera, collision, post) {
  const rig = {
    yaw: 0,
    pitch: -0.12,
    arm: 6,
    fov: 55,
    roll: 0,
    lead: 0.45,
    flight: 0, quick: 0, rush: 0, plunge: 0, grab: 0, sag: 0, ease: 0, sinceRelease: 10,
    yawRest: 10, pitchRest: 10,
    pivot: new THREE.Vector3(),
    trauma: 0,
    shock: 0,
    fovMul: 1,
    reduceMotion: false,
    locked: false,
    tip: 0,
    drop: 0,
    time: 0,
    aim: { origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) },
  }

  events.on('shake', ({ amount = 0.3 } = {}) => { rig.trauma = Math.min(1, rig.trauma + amount) })
  events.on('attach', ({ speed = 0 } = {}) => { rig.grab = Math.max(rig.grab, smoothstep(12, 44, speed)) })
  events.on('land', ({ speed = 0 } = {}) => { rig.shock = Math.min(0.22, speed * 0.006) })
  events.on('slam', ({ power = 0.5 } = {}) => { rig.shock = 0.3 + 0.2 * power })
  events.on('zip', () => { rig.grab = Math.max(rig.grab, 1) })
  events.on('release', () => { rig.sinceRelease = 0 })

  rig.applyLook = (look, steering) => {
    if (look.dx !== 0) { rig.yaw -= look.dx; rig.yawRest = 0 }
    if (look.dy !== 0) { rig.pitch -= look.dy; rig.pitchRest = 0 }
    if (steering) rig.yawRest = Math.min(rig.yawRest, 0.2)
    rig.pitch = clamp(rig.pitch, -1.35, 1.3)
    rig.yaw = wrap(rig.yaw)
    player.lookYaw = rig.yaw
    player.lookPitch = rig.pitch
  }

  rig.snap = () => {
    rig.pivot.copy(player.renderPos).y += 1.7
    rig.arm = 6
  }

  rig.update = (dt, { steering = false } = {}) => {
    rig.time += dt
    rig.yawRest += dt
    rig.pitchRest += dt
    const v = player.vel
    const speed = player.speed
    const aerial = !player.grounded
    const mode = player.mode

    // ---- mood scalars
    const power = aerial ? smoothstep(4, 21, speed) : 0
    const flightT = aerial ? 0.23 + 0.77 * power : 0
    rig.flight = approach(rig.flight, flightT, flightT > rig.flight ? 5.7 : 4.6, dt)
    rig.quick = approach(rig.quick, smoothstep(3.4, 39, speed), 6, dt)
    const rushT = aerial ? smoothstep(35, 108, speed) : 0
    rig.rush = approach(rig.rush, rushT, rushT > rig.rush ? 4.2 : 3.35, dt)
    const alt = isFinite(player.altitude) ? player.altitude : 400
    const plungeT = smoothstep(14, 73, -v.y) * smoothstep(7, 96, alt)
    rig.plunge = approach(rig.plunge, plungeT, plungeT > rig.plunge ? 5.75 : 4.6, dt)
    rig.grab = approach(rig.grab, 0, 7, dt)
    // crest relief: hanging at the top of a released arc draws the lens in a touch
    rig.sinceRelease += dt
    const easeT = mode === 'air' && rig.sinceRelease < 2 ? smoothstep(7, 0, Math.abs(v.y)) * smoothstep(8, 20, player.flatSpeed) : 0
    rig.ease = approach(rig.ease, easeT, easeT > rig.ease ? 3.4 : 5.2, dt)
    const sagT = mode === 'swing' ? smoothstep(22, 50, speed) * (1 - smoothstep(0.3, 0.72, Math.abs(v.y) / Math.max(1, speed))) : 0
    rig.sag = approach(rig.sag, sagT, sagT > rig.sag ? 6.6 : 3.1, dt)

    // ---- auto-yaw: follow the travel direction when coasting hands-free (not in powered flight,
    // where the look direction IS the steering)
    if (aerial && mode !== 'fly' && mode !== 'glide' && !steering) {
      const flat = player.flatSpeed
      const guide = smoothstep(0.56, 1.45, rig.yawRest) * smoothstep(5, 15, flat)
      if (guide > 0) {
        const turn = wrap(Math.atan2(-v.x, -v.z) - rig.yaw)
        rig.yaw = wrap(rig.yaw + clamp(turn * 1.85, -1.42, 1.42) * guide * dt)
      }
    }
    // auto-pitch for gamepad/touch players (mouse players own their pitch)
    if (aerial && !rig.locked && mode !== 'fly' && mode !== 'glide') {
      const drop = clamp(-v.y / 29, -0.78, 1)
      const angle = -(0.18 + 0.3 * drop) + 0.12
      const k = smoothstep(0.36, 1.18, rig.pitchRest) * rig.flight
      const target = clamp(angle, -1.0, 0.35)
      const adj = approach(rig.pitch, target, 3.9 * k, dt) - rig.pitch
      rig.pitch += clamp(adj, -1.84 * dt, 1.68 * dt)
    } else if (!aerial && !rig.locked && rig.pitchRest > 1.5) {
      rig.pitch = approach(rig.pitch, clamp(rig.pitch, -0.55, 0.12), 3, dt) // -0.55 keeps START.pitch's view of the city
    }
    player.lookYaw = rig.yaw
    player.lookPitch = rig.pitch

    // eye-only tip: look a little down the plunge
    const tipT = -0.22 * rig.plunge * (mode === 'dive' ? 1 : 0.5)
    rig.tip = approach(rig.tip, tipT, 4, dt)

    // ---- pivot (head height, lowered in flight), lightly smoothed
    rig.shock = approach(rig.shock, 0, 12, dt)
    _want.copy(player.renderPos)
    _want.y += 1.78 - 0.28 * rig.flight - rig.shock - 0.22 * rig.sag
    const rate = 30 + 25 * rig.rush
    rig.pivot.lerp(_want, 1 - Math.exp(-rate * dt))
    if (rig.pivot.distanceToSquared(_want) > 400) rig.pivot.copy(_want)

    // ---- boom length
    const base = 6.0
    let wantArm = base + 1.9 * rig.flight + 0.35 * rig.quick + 0.6 * rig.sag + 0.9 * rig.rush - 1.6 * rig.rush * rig.plunge
    wantArm -= 0.5 * rig.ease
    if (mode === 'ground' && speed < 2) wantArm -= 0.6
    const leadT = player.grounded ? 0.45 : clamp(player.bank * -0.5, -0.6, 0.6) * rig.flight
    rig.lead = approach(rig.lead, leadT, 7, dt)

    // ---- FOV
    const fovT = (55 + 6.5 * rig.flight + 6 * rig.quick + 13 * rig.rush + 2.6 * rig.grab + 3 * rig.sag - 4.8 * rig.ease) * rig.fovMul
    rig.fov = approach(rig.fov, clamp(fovT, 40, 105), 8, dt)
    if (Math.abs(camera.fov - rig.fov) > 1e-4) { camera.fov = rig.fov; camera.updateProjectionMatrix() }

    // ---- roll: bank with turns, toward the gripping hand on hard catches
    const rollT = clamp(player.bank * 0.11 * rig.flight + (mode === 'swing' ? (player.hand === 'R' ? -1 : 1) * 0.04 * rig.grab : 0), -0.14, 0.14)
    rig.roll = approach(rig.roll, rollT, 6.1, dt)

    // ---- place the eye, with collision
    const pitch = clamp(rig.pitch + rig.tip, -1.45, 1.4)
    _right.set(Math.cos(rig.yaw), 0, -Math.sin(rig.yaw))
    // looking up swings the boom down behind Thor: keep the eye above the floor by orbiting less
    // while still looking at the full pitch (Thor drops toward the bottom of the frame instead of
    // the boom folding under him)
    let dropT = 0
    if (pitch > 0.1 && collision.bvh) {
      const g = collision.groundBelow(rig.pivot, 8)
      if (isFinite(g)) {
        const sinMax = (rig.pivot.y - g - 0.8) / Math.max(1, wantArm)
        // Thor sits `drop` radians below the centre of the view: capped so he never leaves the frame
        if (sinMax < Math.sin(pitch)) dropT = Math.min(0.3, pitch - Math.asin(clamp(sinMax, -0.2, 1)))
      }
    }
    rig.drop = approach(rig.drop, dropT, dropT > rig.drop ? 14 : 7, dt)
    const place = pitch - rig.drop
    _fwd.set(-Math.sin(rig.yaw) * Math.cos(place), Math.sin(place), -Math.cos(rig.yaw) * Math.cos(place))
    _want.copy(rig.pivot).addScaledVector(_fwd, -wantArm).addScaledVector(_right, rig.lead)
    const dist = rig.pivot.distanceTo(_want)
    let allowed = wantArm
    if (collision.bvh && dist > 0.01) {
      const t = collision.sphereCast(rig.pivot, _want, 0.32, _hit, 18)
      if (t < 1) allowed = Math.max(0.6, t * wantArm - 0.15)
    }
    // pull in fast, push out slowly
    const dArm = allowed - rig.arm
    const inward = 30 + 20 * rig.flight
    rig.arm += clamp(dArm * 24, -inward, 7 + 6 * rig.flight) * dt
    if (rig.arm > allowed) rig.arm = Math.max(allowed, rig.arm - inward * dt * 2)
    rig.arm = Math.max(0.6, rig.arm)
    const k = rig.arm / Math.max(0.01, wantArm)
    camera.position.copy(rig.pivot).addScaledVector(_fwd, -rig.arm).addScaledVector(_right, rig.lead * k)

    // ---- shake (trauma²), never when motion is reduced
    rig.trauma = Math.max(0, rig.trauma - dt * 1.4)
    let sx = 0, sy = 0, sr = 0
    if (!rig.reduceMotion && rig.trauma > 0) {
      const t2 = rig.trauma * rig.trauma, tt = rig.time
      sx = (Math.sin(tt * 37.1) + Math.sin(tt * 61.7 + 1.3) * 0.5) * 0.022 * t2
      sy = (Math.sin(tt * 43.3 + 2.1) + Math.sin(tt * 71.9) * 0.5) * 0.022 * t2
      sr = Math.sin(tt * 29.3 + 0.7) * 0.02 * t2
      camera.position.y += Math.sin(tt * 53.3) * 0.12 * t2
    }
    _euler.set(pitch + sy, rig.yaw + sx, rig.roll + sr, 'YXZ')
    camera.quaternion.setFromEuler(_euler)
    camera.updateMatrixWorld()

    // aim ray for lightning (from the eye through the screen centre)
    rig.aim.origin.copy(camera.position)
    camera.getWorldDirection(rig.aim.dir)

    // ---- speed post effects
    if (post) {
      const m = rig.reduceMotion ? 0 : 1
      // keep the centre readable: streaks live at the edges and never smear the whole frame
      post.speed.get('uSpeed').value = clamp(rig.rush * 0.55 + (player.boosting ? 0.1 : 0) + rig.plunge * 0.15, 0, 0.7) * m
      post.speed.get('uCA').value = (0.0006 + 0.0028 * rig.rush + 0.0015 * rig.grab) * m * smoothstep(15, 50, speed)
    }
  }

  return rig
}
