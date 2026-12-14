// Objectives dev harness: ?test=objectives
//   &obj=ring|apple|start   camera on a visual (&d=<metres>, &i=<index>)
//   (no obj)  scripted fake player: races 'thunder', collects every golden apple and
//             prints PASS/FAIL lines to the console ([objectives-test]).
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { createObjectives } from '../game/objectives.js'

export async function setup({ THREE, camera, ctx, events, store }) {
  const params = new URLSearchParams(location.search)
  const mode = params.get('obj') || 'auto'
  const d = parseFloat(params.get('d') || '0')
  const idx = parseInt(params.get('i') || '0', 10)
  const log = (...a) => console.info('[objectives-test]', ...a)
  const results = []
  const check = (name, ok, extra = '') => { results.push(ok); log(ok ? 'PASS' : 'FAIL', name, extra) }

  game.screen = 'play'
  for (const k of ['trials', 'apples']) store.remove(k)
  const t0 = performance.now()
  const obj = createObjectives(ctx)
  log(`createObjectives ${(performance.now() - t0).toFixed(0)} ms; apples ${obj.collect.apples.list.length}`)
  for (const r of obj.trials.routes) log(`route ${r.id}: ${r.rings.length} rings, ${Math.round(r.length)} m, medals`, JSON.stringify(r.medals), `start ${r.startPos.toArray().map(Math.round)}`)
  window.__objTest = { obj, player, game }
  {
    const c = ctx.collision, p = new THREE.Vector3()
    const hit = (x, y, z, r) => { p.set(x, y, z); return c.overlapsSphere(p, r) }
    const A = obj.collect.apples.list
    log('apples inside geometry:', A.filter((a) => hit(a.x, a.y, a.z, 0.9)).length)
    log('apple heights', A.map((a) => `${Math.round(a.x)},${Math.round(a.y)},${Math.round(a.z)}`).join(' '))
    for (const r of obj.trials.routes) log(`route ${r.id} rings pushed >0:`, r.rings.filter((q) => hit(q.c.x, q.c.y, q.c.z, 12)).length, 'still overlapping')
  }

  const counts = { ring: 0, trialFinish: 0, apple: 0, toast: 0, trialStart: 0 }
  for (const k of Object.keys(counts)) events.on(k, () => { counts[k]++ })

  player.pos.set(0, 400, 0); player.prevPos.copy(player.pos); player.renderPos.copy(player.pos)
  const v = new THREE.Vector3(), tgt = new THREE.Vector3()
  const look = (from, to) => { camera.position.copy(from); camera.lookAt(to) }

  // ---- visual modes ----
  let view = null
  if (mode === 'ring') {
    obj.startTrial(obj.trials.routes[idx].id)
    const r = obj.trials.routes[idx]
    const ring = r.rings[0]
    view = () => {
      v.copy(ring.c).addScaledVector(ring.n, -(d || 60)).add(new THREE.Vector3(+(params.get('lat') || 22), +(params.get('up') || 6), 0))
      look(v, ring.c)
    }
  } else if (mode === 'start') {
    const r = obj.trials.routes[idx]
    view = () => { v.copy(r.startPos).add(tgt.set(Math.sin(1) * (d || 30), 8, Math.cos(1) * (d || 30))); look(v, tgt.copy(r.startPos).setY(r.startPos.y + 4)) }
  } else if (mode === 'apple') {
    const a = obj.collect.apples.list[idx]
    view = () => { v.set(a.x + (d || 9), a.y + 2, a.z + (d || 9) * 0.6); look(v, tgt.set(a.x, a.y, a.z)) }
  }

  // ---- automated flow ----
  const steps = []
  const route = obj.trials.routes[0]
  let path = null, seg = 0
  const flyPos = new THREE.Vector3()
  steps.push({
    name: 'race',
    enter() {
      obj.startTrial(route.id)
      path = [route.startPos.clone().setY(route.startPos.y + 1.2), ...route.rings.map((r) => r.c.clone().addScaledVector(r.n, 0))]
      // overshoot the last ring so the sweep crosses its plane
      const last = route.rings[route.rings.length - 1]
      path.push(last.c.clone().addScaledVector(last.n, 40))
      seg = 1
      flyPos.copy(path[0])
      this.t = 0
      this.ringsBefore = counts.ring
    },
    run(dt) {
      this.t += dt
      if (game.trial && game.trial.state === 'countdown') { flyPos.copy(path[0]); return false }
      if (!game.trial) { check('trial exists', false); return true }
      if (seg >= path.length) {
        check('rings detected', counts.ring - this.ringsBefore === route.rings.length, `${counts.ring - this.ringsBefore}/${route.rings.length}`)
        check('trialFinish fired', counts.trialFinish === 1)
        const t = game.trial
        log('trial result', t.state, t.time.toFixed(2), 'medal', t.medal, 'splits', t.splits.length, 'best saved', JSON.stringify(store.get('trials')?.[route.id]?.best))
        return true
      }
      const speed = 70
      let step = speed * dt
      while (step > 0 && seg < path.length) {
        tgt.copy(path[seg]).sub(flyPos)
        const l = tgt.length()
        if (l <= step) { flyPos.copy(path[seg]); step -= l; seg++ } else { flyPos.addScaledVector(tgt, step / l); step = 0 }
      }
      player.prevPos.copy(player.pos); player.pos.copy(flyPos); player.vel.copy(tgt).setLength(speed)
      player.speed = speed
      return false
    },
  })
  steps.push({
    name: 'apples',
    run() {
      const list = obj.collect.apples.list
      check('apples placed', list.length === game.collect.applesTotal && list.length > 0, `${list.length}`)
      for (const a of list) { player.pos.set(a.x, a.y - 1, a.z); player.prevPos.copy(player.pos); obj.update(0.016, 1, camera) }
      check('apples collected', game.collect.apples === list.length && counts.apple === list.length, `${game.collect.apples}/${list.length}`)
      check('apples saved', (store.get('apples') || []).length === list.length)
      return true
    },
  })
  steps.push({
    name: 'persist+reset',
    run() {
      check('trial finished', !!game.trial && game.trial.state === 'finished', `trial ${game.trial && game.trial.state}`)
      const ok = results.every(Boolean)
      log(ok ? 'ALL PASS' : 'SOME FAILED', `${results.filter(Boolean).length}/${results.length}`)
      obj.resetProgress()
      check('reset works', game.collect.apples === 0 && (store.get('apples') || []).length === 0)
      return true
    },
  })
  let si = -1, entered = false, frames = 0, tot = 0, maxMs = 0, done = false
  window.__objTest.dbg = () => ({ frames, si, entered, done })
  return {
    update(dt, time) {
      const t = performance.now()
      obj.update(dt, time, camera)
      const ms = performance.now() - t
      tot += ms; frames++; if (ms > maxMs && frames > 5) maxMs = ms
      if (frames === 240) log(`objectives.update avg ${(tot / frames).toFixed(3)} ms, max ${maxMs.toFixed(2)} ms`)
      if (view) { view(); return }
      if (mode !== 'auto' || done) return
      if (frames < 30) return // let shaders compile
      if (si < 0) si = 0
      const s = steps[si]
      if (!s) { done = true; return }
      if (!entered) { entered = true; if (s.enter) s.enter() }
      if (s.run(dt)) { si++; entered = false }
      look(v.set(-140, 760, 140), tgt.set(-210, 640, -40))
    },
  }
}
