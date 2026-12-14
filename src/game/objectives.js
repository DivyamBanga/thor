// OBJECTIVES: the meta game. Owns Trials, Golden Apples, Runestones, Beacons, storm clouds and the
// Saga style score, and feeds the HUD (game.markers / game.objective / game.collect / game.trials).
import { player } from '../player/state.js'
import { api } from '../player/api.js'
import { game } from './state.js'
import { store } from '../core/storage.js'
import { createFx, createCollectibles, APPLES_TOTAL, BEACONS_TOTAL } from './collectibles.js'
import { createTrials } from './trials.js'
import { createSaga } from './saga.js'

const MAX_MARKERS = 48
const NEAR_APPLES = 3

export function createObjectives(ctx) {
  const fx = createFx(ctx.scene)
  const collect = createCollectibles(ctx, fx)
  const trials = createTrials(ctx, fx, collect.placement)
  const saga = createSaga()
  const clouds = ctx.pois.filter((p) => p.type === 'storm-cloud')

  // preallocated marker records: no allocations while playing
  const pool = []
  for (let i = 0; i < MAX_MARKERS; i++) pool.push({ id: '', type: '', x: 0, y: 0, z: 0, label: '', active: false })
  const objective = { text: '', x: 0, y: 0, z: 0 }
  game.objective = objective
  let used = 0, markerT = 0
  const near = new Array(NEAR_APPLES).fill(null)
  const nearD = new Array(NEAR_APPLES).fill(0)

  function mk(id, type, x, y, z, label, active) {
    if (used >= MAX_MARKERS) return null
    const m = pool[used++]
    m.id = id; m.type = type; m.x = x; m.y = y; m.z = z; m.label = label; m.active = active
    return m
  }

  function nearest(list, test) {
    let best = null, bd = Infinity
    for (const it of list) {
      if (!test(it)) continue
      const d = (it.x - player.pos.x) ** 2 + (it.z - player.pos.z) ** 2
      if (d < bd) { bd = d; best = it }
    }
    return best
  }
  const isApple = (a) => !a.collected
  const isRune = (s) => !s.revealed
  const isBeacon = (b) => !b.lit

  function rebuildMarkers() {
    used = 0
    const running = trials.active
    for (const r of trials.routes) mk('trial-' + r.id, 'trial', r.startPos.x, r.startPos.y, r.startPos.z, r.name, !running)
    const ring = trials.nextRing()
    if (ring) mk('ring', 'ring', ring.x, ring.y, ring.z, 'Next ring', true)
    // nearest few uncollected apples
    near.fill(null); nearD.fill(Infinity)
    for (const a of collect.apples.list) {
      if (a.collected) continue
      const d = (a.x - player.pos.x) ** 2 + (a.y - player.pos.y) ** 2 + (a.z - player.pos.z) ** 2
      for (let i = 0; i < NEAR_APPLES; i++) {
        if (d < nearD[i]) {
          for (let j = NEAR_APPLES - 1; j > i; j--) { near[j] = near[j - 1]; nearD[j] = nearD[j - 1] }
          near[i] = a; nearD[i] = d
          break
        }
      }
    }
    for (const a of near) if (a) mk(a.id, 'apple', a.x, a.y, a.z, "Idunn's apple", false)
    for (const b of collect.beacons.list) if (!b.lit) mk(b.id, 'beacon', b.cx, b.cy, b.cz, 'Unlit beacon', false)
    for (const s of collect.runes.stones) if (!s.revealed) mk(s.id, 'rune', s.x, s.y + 2, s.z, 'Runestone', false)
    game.markers.length = used
    for (let i = 0; i < used; i++) game.markers[i] = pool[i]

    // objective line
    const t = game.trial
    if (t && t.state === 'running' && ring) {
      objective.text = `Ring ${t.index + 1} / ${t.total}  -  ${t.name}`
      objective.x = ring.x; objective.y = ring.y; objective.z = ring.z
      return
    }
    if (t && t.state === 'countdown') { objective.text = `${t.name}: get ready`; return }
    const C = game.collect
    const fr = [
      ['b', C.beacons / C.beaconsTotal], ['a', C.apples / C.applesTotal], ['r', C.runes / C.runesTotal],
    ].sort((p, q) => p[1] - q[1])
    for (const [k, f] of fr) {
      if (f >= 1) continue
      let target = null
      if (k === 'b') { target = nearest(collect.beacons.list, isBeacon); if (target) { objective.text = `Light the beacons ${C.beacons}/${C.beaconsTotal}`; objective.x = target.cx; objective.y = target.cy; objective.z = target.cz } }
      else if (k === 'a') { target = nearest(collect.apples.list, isApple); if (target) { objective.text = `Gather Idunn's apples ${C.apples}/${C.applesTotal}`; objective.x = target.x; objective.y = target.y; objective.z = target.z } }
      else { target = nearest(collect.runes.stones, isRune); if (target) { objective.text = `Read the runestones ${C.runes}/${C.runesTotal}`; objective.x = target.x; objective.y = target.y + 2; objective.z = target.z } }
      if (target) return
    }
    const unplayed = trials.routes.find((r) => !r.rec)
    if (unplayed) {
      objective.text = `Race: ${unplayed.name}`
      objective.x = unplayed.startPos.x; objective.y = unplayed.startPos.y; objective.z = unplayed.startPos.z
    } else {
      objective.text = 'All of Asgard is yours. Fly free.'
      objective.x = player.pos.x; objective.y = player.pos.y; objective.z = player.pos.z
    }
  }

  function update(dt, time, camera) {
    trials.update(dt, time)
    collect.update(dt, time, camera)
    saga.update(dt)
    // storm clouds recharge Thor
    for (const c of clouds) {
      const dx = player.pos.x - c.x, dy = player.pos.y - c.y, dz = player.pos.z - c.z
      const r = c.r || 60
      if (dx * dx + dy * dy + dz * dz < r * r) api.addStorm(30 * dt, 'cloud')
    }
    markerT -= dt
    if (markerT <= 0) { markerT = 0.2; rebuildMarkers() }
    fx.update(dt)
  }

  function resetProgress() {
    trials.reset()
    collect.reset()
    saga.reset()
    for (const k of ['trials', 'apples', 'runes', 'beacons', 'sagaBest']) store.remove(k)
    markerT = 0
  }

  game.collect.applesTotal = collect.apples.list.length || APPLES_TOTAL
  game.collect.beaconsTotal = collect.beacons.list.length || BEACONS_TOTAL
  rebuildMarkers()

  return {
    update,
    startTrial: (id) => trials.startTrial(id),
    quitTrial: () => trials.quitTrial(),
    resetProgress,
    // exposed for tools and tests
    trials, collect, saga, fx,
  }
}
