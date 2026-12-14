// OBJECTIVES: the meta game. Owns the Trials and Idunn's Golden Apples and feeds the HUD
// (game.markers / game.objective / game.collect / game.trials).
import { game } from './state.js'
import { store } from '../core/storage.js'
import { createFx, createCollectibles, APPLES_TOTAL } from './collectibles.js'
import { createTrials } from './trials.js'

const MAX_MARKERS = 8

export function createObjectives(ctx) {
  const fx = createFx(ctx.scene)
  const collect = createCollectibles(ctx, fx)
  const trials = createTrials(ctx, fx, collect.placement)

  // preallocated marker records: no allocations while playing
  const pool = []
  for (let i = 0; i < MAX_MARKERS; i++) pool.push({ id: '', type: '', x: 0, y: 0, z: 0, label: '', active: false })
  const objective = { text: '', x: 0, y: 0, z: 0 }
  game.objective = null
  let used = 0, markerT = 0

  function mk(id, type, x, y, z, label, active) {
    if (used >= MAX_MARKERS) return null
    const m = pool[used++]
    m.id = id; m.type = type; m.x = x; m.y = y; m.z = z; m.label = label; m.active = active
    return m
  }

  // during a trial the HUD points at the next ring; otherwise the world's light pillars guide
  function rebuildMarkers() {
    used = 0
    const ring = trials.nextRing()
    if (ring) mk('ring', 'ring', ring.x, ring.y, ring.z, 'Next ring', true)
    game.markers.length = used
    for (let i = 0; i < used; i++) game.markers[i] = pool[i]

    const t = game.trial
    if (t && t.state === 'running' && ring) {
      objective.text = `Ring ${t.index + 1} / ${t.total}  -  ${t.name}`
      objective.x = ring.x; objective.y = ring.y; objective.z = ring.z
      game.objective = objective
    } else if (t && t.state === 'countdown') {
      objective.text = `${t.name}: get ready`
      game.objective = objective
    } else game.objective = null
  }

  function update(dt, time) {
    trials.update(dt, time)
    collect.update(dt, time)
    markerT -= dt
    if (markerT <= 0) { markerT = 0.2; rebuildMarkers() }
    fx.update(dt)
  }

  function resetProgress() {
    trials.reset()
    collect.reset()
    for (const k of ['trials', 'apples']) store.remove(k)
    markerT = 0
  }

  game.collect.applesTotal = collect.apples.list.length || APPLES_TOTAL
  rebuildMarkers()

  return {
    update,
    startTrial: (id) => trials.startTrial(id),
    quitTrial: () => trials.quitTrial(),
    resetProgress,
    // exposed for tools and tests
    trials, collect, fx,
  }
}
