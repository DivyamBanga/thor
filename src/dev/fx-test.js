// FX dev harness: ?test=fx  [&fx=tether|crash|bonk|speed|perfect|land|getup|catch|pickup|glide|updraft|all]
// A mock Thor (2 m capsule) + a scripted fake player on Iðavöllr, third-person camera 5.5 m behind.
// window.__fxTest.fire(name) / .mode(name) let screenshot scripts trigger effects deterministically.
import { player } from '../player/state.js'
import { groundHeight } from '../world/layout.js'
import { createFX } from '../fx/fx.js'

export async function setup({ THREE, scene, camera, ctx, post, events, renderer }) {
  const params = new URLSearchParams(location.search)
  let mode = params.get('fx') || 'all'
  const X0 = -40, Z0 = 520
  const gy = (x, z) => { const g = groundHeight(x, z); return isFinite(g) ? g : 300 }

  // ---- mock Thor ----
  const root = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.35, 1.4, 6, 12),
    new THREE.MeshStandardMaterial({ color: '#7a2a24', roughness: 0.7, metalness: 0.1 }),
  )
  body.position.y = 1.05
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshStandardMaterial({ color: '#d8b090' }))
  head.position.y = 2.0
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.5), new THREE.MeshStandardMaterial({ color: '#9aa4b0', metalness: 0.9, roughness: 0.35 }))
  root.add(body, head, hammer)
  scene.add(root)

  const A = new THREE.Vector3()
  const thor = {
    getHand(side, out) {
      const fa = player.facing
      const rxn = Math.cos(fa), rzn = -Math.sin(fa)
      const s = side === 'R' ? 1 : -1
      out.set(player.renderPos.x + rxn * 0.5 * s, player.renderPos.y + 1.35, player.renderPos.z + rzn * 0.5 * s)
      if (player.anchor || player.casting > 0) {
        A.copy(player.anchor || player.hammerPos).sub(player.renderPos).normalize()
        out.set(player.renderPos.x + A.x * 0.7, player.renderPos.y + 1.5 + A.y * 0.7, player.renderPos.z + A.z * 0.7)
      }
      return out
    },
    getHammerHead(out) {
      if (player.hammerOut) return out.copy(player.hammerPos)
      return this.getHand('R', out).add(A.set(0, 0.1, -0.3))
    },
    getChest(out) { return out.set(player.renderPos.x, player.renderPos.y + 1.3, player.renderPos.z) },
  }

  const fx = createFX({ ctx, thor, post, camera })

  // ---- player init ----
  const P = player
  P.pos.set(X0, gy(X0, Z0), Z0)
  P.renderPos.copy(P.pos)
  P.facing = 0
  const prev = new THREE.Vector3().copy(P.pos)
  const anchorPt = new THREE.Vector3()
  const camDir = new THREE.Vector3(0, 0, -1)
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3()
  const camTarget = new THREE.Vector3()
  let camInit = false

  function reset() {
    P.pos.set(X0, gy(X0, Z0), Z0)
    prev.copy(P.pos)
    P.vel.set(0, 0, 0)
    P.anchor = null; P.casting = 0; P.hammerOut = false
    P.gliding = false; P.glideBlend = 0; P.stall = 0; P.tumbleSpin = 0
    P.wind.set(0, 0, 0)
    P.grounded = true
    P.mode = 'ground'
    P.frozen = false
    camInit = false
  }
  reset()

  function ahead(dist, side = 0) {
    const x = P.renderPos.x + side, z = P.renderPos.z - dist
    return tmp2.set(x, gy(x, z), z)
  }

  // ---- one-shot triggers ----
  const fires = {
    crash() { events.emit('crash', { pos: ahead(11, 2).clone(), speed: 60, normal: new THREE.Vector3(0, 1, 0) }) },
    bonk() { events.emit('bonk', { pos: ahead(6, 1).clone().add(tmp.set(0, 1, 0)), speed: 45, normal: new THREE.Vector3(0, 0, 1) }) },
    getUp() { events.emit('getUp', { pos: P.renderPos.clone() }) },
    catch() { events.emit('hammerCatch', { pos: thor.getHand('R', new THREE.Vector3()), power: 0.8 }) },
    perfect() { events.emit('perfect', { speed: 60 }) },
    land() { events.emit('land', { pos: ahead(4).clone(), speed: 30, hard: true }) },
    ring() { events.emit('ring', { index: 1, total: 5, split: 0, pos: ahead(9).add(tmp.set(0, 2.5, 0)).clone() }) },
    apple() { events.emit('apple', { id: 1, count: 1, total: 30 }) },
    attach() { events.emit('attach', { anchor: anchorPt.clone(), normal: new THREE.Vector3(0, -1, 0), hand: 'R', speed: 30 }) },
  }

  // ---- continuous modes ----
  let t0 = 0, loopT = 0
  const sched = {} // name -> next fire time
  function every(name, period, off = 0.6, fn = fires[name]) {
    if (sched[name] === undefined) sched[name] = t0 + off
    if (loopT >= sched[name]) { fn(); sched[name] += period }
  }

  function applyMode(m) {
    mode = m
    for (const k in sched) delete sched[k]
    reset()
    t0 = loopT
    P.hand = 'R'
    if (m === 'tether') {
      anchorPt.set(P.pos.x + 8, P.pos.y + 70, P.pos.z - 70)
      P.anchor = anchorPt; P.mode = 'swing'; P.grounded = false
      P.pos.y += 25; P.renderPos.copy(P.pos)
    }
  }
  applyMode(mode)

  function stateUpdate(dt) {
    const T = loopT - t0
    P.grounded = P.grounded && true
    switch (mode) {
      case 'tether': {
        P.vel.set(0, 0, -30); P.speed = 30; P.flatSpeed = 30
        every('attach', 3, 0.4)
        P.pos.z = Z0; P.pos.x = X0
        break
      }
      case 'idle': break
      case 'crash': every('crash', 3); break
      case 'bonk': every('bonk', 2.5); break
      case 'getup': every('getUp', 2); break
      case 'catch': every('catch', 1.5); break
      case 'perfect': every('perfect', 2); break
      case 'land': every('land', 2.2); break
      case 'pickup': {
        every('ring', 4, 0.5); every('apple', 4, 2.5)
        break
      }
      case 'speed': case 'glide': case 'updraft': {
        const cyc = T % 6
        if (cyc < dt * 1.5) { P.pos.set(X0, gy(X0, Z0) + 160, Z0); prev.copy(P.pos); camInit = false }
        P.grounded = false
        if (mode === 'speed') { P.mode = 'air'; P.vel.set(0, -2, -95) }
        if (mode === 'glide') { P.mode = 'glide'; P.gliding = true; P.glideBlend = 1; P.vel.set(0, -8, -34) }
        if (mode === 'updraft') { P.mode = 'glide'; P.gliding = true; P.glideBlend = 1; P.vel.set(0, 1, -28); P.wind.set(0, 9, 0) }
        P.speed = P.vel.length(); P.flatSpeed = Math.hypot(P.vel.x, P.vel.z)
        P.pos.addScaledVector(P.vel, dt)
        break
      }
      default: allScript(T, dt)
    }
  }

  // full scripted run
  const hv = new THREE.Vector3()
  let phase = -1
  function allScript(T0, dt) {
    const T = T0 % 16
    const ground = gy(P.pos.x, P.pos.z)
    const ph = T < 2 ? 0 : T < 2.45 ? 1 : T < 2.75 ? 2 : T < 6.35 ? 3 : T < 9.4 ? 4 : T < 11.0 ? 5 : 6
    if (T0 < 0.05 || (phase === 6 && ph === 0)) { reset(); P.hand = 'R' }
    const enter = ph !== phase
    phase = ph
    P.speed = P.vel.length()
    P.flatSpeed = Math.hypot(P.vel.x, P.vel.z)
    if (ph === 0) {
      P.mode = 'ground'; P.grounded = true
      P.vel.set(0, 0, -(8 + 6 * Math.min(1, T / 1.2)))
      P.pos.addScaledVector(P.vel, dt); P.pos.y = ground
    } else if (ph === 1) {
      if (enter) { events.emit('jump', { pos: P.pos.clone() }); P.grounded = false; P.mode = 'air' }
      P.vel.set(0, 66 * (1 - (T - 2) / 0.45), -14)
      P.pos.addScaledVector(P.vel, dt)
      P.pos.y = Math.min(P.pos.y, ground + 34)
    } else if (ph === 2) {
      if (enter) {
        anchorPt.set(P.pos.x, P.pos.y + 100, P.pos.z - 72)
        events.emit('cast', { from: thor.getHand('R', hv).clone(), to: anchorPt.clone() })
        P.hammerOut = true
      }
      const k = (T - 2.45) / 0.3
      P.casting = Math.min(0.999, k)
      thor.getHand('R', hv)
      P.hammerPos.lerpVectors(hv, anchorPt, k)
      P.vel.set(0, 0, -14); P.pos.addScaledVector(P.vel, dt)
    } else if (ph === 3) {
      if (enter) {
        P.casting = 0
        P.anchor = anchorPt; P.mode = 'swing'; P.hammerPos.copy(anchorPt)
        events.emit('attach', { anchor: anchorPt.clone(), normal: new THREE.Vector3(0, -1, 0), hand: 'R', speed: 14 })
        P.swingR = P.pos.distanceTo(anchorPt)
        P.swingTh0 = Math.atan2(P.pos.z - anchorPt.z, anchorPt.y - P.pos.y)
      }
      const k = (T - 2.75) / 3.6
      const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, k)) // 0..1
      const th = P.swingTh0 + (-0.95 - P.swingTh0) * e
      P.pos.set(anchorPt.x, anchorPt.y - P.swingR * Math.cos(th), anchorPt.z + P.swingR * Math.sin(th))
      P.pos.y = Math.max(P.pos.y, ground + 3)
      if (dt > 0) P.vel.copy(P.pos).sub(prev).multiplyScalar(1 / dt)
    } else if (ph === 4) {
      if (enter) {
        P.anchor = null; P.hammerOut = false; P.mode = 'air'
        events.emit('release', { quality: 0.95, grade: 'perfect', speed: P.speed, vel: P.vel.clone() })
        events.emit('perfect', { speed: P.speed })
      }
      if (T > 6.5 && !P.gliding) { P.gliding = true; P.glideBlend = 1; P.mode = 'glide'; events.emit('glideStart', { pos: P.pos.clone() }) }
      if (T > 7.5) P.wind.set(0, 8, 0)
      const sp = Math.min(70, Math.max(P.speed, 40) + 8 * dt)
      P.vel.setLength(sp)
      P.vel.y += (0.0 - P.vel.y) * Math.min(1, dt * 1.2)
      P.pos.addScaledVector(P.vel, dt)
    } else if (ph === 5) {
      if (enter) { P.mode = 'air'; P.gliding = false; P.glideBlend = 0; P.wind.set(0, 0, 0); P.vel.set(0, -30, -26) }
      P.vel.y = Math.max(-80, P.vel.y - 60 * dt)
      P.pos.addScaledVector(P.vel, dt)
      if (P.pos.y <= ground) {
        P.pos.y = ground
        const sp = P.vel.length()
        P.mode = 'tumble'; P.grounded = true; P.vel.set(0, 0, 0)
        events.emit('crash', { pos: P.pos.clone(), speed: sp, normal: new THREE.Vector3(0, 1, 0) })
        phase = 6
        t0 = loopT - 11.0 // jump to the rest phase
      }
    } else {
      P.grounded = true; P.vel.set(0, 0, 0); P.pos.y = ground
      if (T > 12.4 && P.mode === 'tumble') { P.mode = 'ground'; events.emit('getUp', { pos: P.pos.clone() }) }
      if (T > 13.2) { phase = 6; t0 = loopT - 0.0; reset() }
    }
  }

  let ftime = 0, hold = false, fireT = 0
  window.__fxTest = {
    fire(n) { if (fires[n]) { fireT = ftime; fires[n]() } },
    age: () => ftime - fireT,
    nowT: () => ftime,
    hold(v) { hold = v },
    mode: applyMode,
    fx, thor, player,
  }

  return {
    update(dt) {
      if (hold) dt = 0
      ftime += dt
      const time = ftime
      loopT = time
      prev.copy(P.pos)
      if (dt > 0) stateUpdate(dt)
      P.renderPos.copy(P.pos)
      if (P.vel.lengthSq() > 1) {
        hv.copy(P.vel); hv.y = 0
        if (hv.lengthSq() > 1) P.facing = Math.atan2(-hv.x, -hv.z)
      }
      root.position.copy(P.renderPos)
      root.rotation.y = P.facing
      hammer.position.set(0.4, 1.1, -0.1)
      hammer.visible = !P.hammerOut

      // third-person camera ~5.5 m behind
      tmp.copy(P.vel); tmp.y *= 0.35
      if (tmp.lengthSq() > 4) { tmp.normalize(); camDir.lerp(tmp, Math.min(1, dt * 4)).normalize() }
      else camDir.lerp(tmp.set(0, 0, -1), Math.min(1, dt * 2)).normalize()
      tmp.copy(P.renderPos).addScaledVector(camDir, -5.5); tmp.y += 1.9
      if (!camInit) { camera.position.copy(tmp); camInit = true }
      else camera.position.lerp(tmp, 1 - Math.exp(-dt * 10))
      camTarget.copy(P.renderPos).addScaledVector(camDir, 6); camTarget.y += 1.6 + (params.has('look') ? +params.get('look') : 0)
      camera.lookAt(camTarget)
      camera.updateMatrixWorld(true)

      fx.update(dt, time, camera)
    },
  }
}
