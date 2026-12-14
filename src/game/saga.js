// SAGA: the style score. Listens to physics/objective events, awards points, grows a combo multiplier
// for tricks chained within CHAIN_WINDOW seconds, and resets after resting on the ground.
import { player } from '../player/state.js'
import { game } from './state.js'
import { events } from '../core/events.js'
import { store } from '../core/storage.js'

const CHAIN_WINDOW = 3 // seconds between tricks to keep the chain alive
const GROUND_RESET = 1.5 // seconds resting on the ground ends the chain
const MULT_STEP = 0.25
const MULT_MAX = 6
const GRADE_POINTS = { perfect: 300, great: 180, good: 90 }

export function createSaga() {
  const S = game.saga
  S.best = store.get('sagaBest', 0) || 0
  S.timer = 0
  let groundTime = 0
  let perfectChain = 0
  let airMark = 0
  let speedTimer = 0
  let nearCooldown = 0

  function bank() {
    if (S.chain > S.best) { S.best = S.chain; store.set('sagaBest', S.best) }
    S.combo = 0
    S.multiplier = 1
    S.chain = 0
    S.timer = 0
  }

  // base points, scaled by the multiplier that this trick itself earns
  function award(name, base) {
    S.combo += 1
    S.multiplier = Math.min(MULT_MAX, 1 + (S.combo - 1) * MULT_STEP)
    const points = Math.round(base * S.multiplier)
    S.score += points
    S.chain += points
    S.last = name
    S.timer = CHAIN_WINDOW
    if (S.chain > S.best) S.best = S.chain
    events.emit('saga', { name, points, combo: S.combo, multiplier: S.multiplier })
  }

  const offs = [
    events.on('release', (d) => {
      const base = GRADE_POINTS[d.grade]
      if (!base) { perfectChain = 0; return }
      if (d.grade === 'perfect') {
        perfectChain++
        const bonus = Math.min(5, perfectChain - 1) * 100
        award(perfectChain > 1 ? `Perfect Chain x${perfectChain}` : 'Perfect Release', base + bonus)
      } else {
        perfectChain = 0
        award(d.grade === 'great' ? 'Great Release' : 'Good Release', base)
      }
    }),
    events.on('nearMiss', (d) => {
      if (nearCooldown > 0) return
      nearCooldown = 0.35
      award('Near Miss', 30 + Math.min(100, Math.max(0, (d.speed || 0) - 30)) * 0.6)
    }),
    events.on('slam', (d) => award('Thunder Slam', 120 + Math.max(0, Math.min(1, d.power || 0)) * 480)),
    events.on('ring', () => award('Rune Ring', 60)),
    events.on('apple', () => award("Idunn's Gift", 100)),
    events.on('rune', () => award('Runestone Read', 80)),
    events.on('beacon', (d) => award(d.by === 'bolt' ? 'Beacon Strike' : 'Beacon Touch', d.by === 'bolt' ? 500 : 200)),
  ]

  function update(dt) {
    nearCooldown -= dt
    // chain decay
    if (S.combo > 0) {
      S.timer -= dt
      if (S.timer <= 0) bank()
    }
    // resting on the ground ends the chain
    if (player.grounded && player.speed < 12) {
      groundTime += dt
      if (groundTime > GROUND_RESET && S.combo > 0) bank()
    } else groundTime = 0
    // long air time
    const at = player.airTime || 0
    if (at < 1) airMark = 0
    else {
      const m = Math.floor(at / 5)
      if (m > airMark) { airMark = m; award('Sky Walker', 120 + (m - 1) * 40) }
    }
    // sustained speed
    if (player.speed >= 70) {
      speedTimer += dt
      if (speedTimer >= 2.5) {
        speedTimer = 0
        award(player.speed >= 100 ? 'Storm Velocity' : 'Thunder Speed', 80 + Math.min(80, (player.speed - 70) * 2))
      }
    } else speedTimer = Math.max(0, speedTimer - dt)
  }

  function reset() {
    S.score = 0; S.combo = 0; S.multiplier = 1; S.chain = 0; S.last = ''; S.best = 0; S.timer = 0
    perfectChain = 0
    store.set('sagaBest', 0)
  }

  return { update, reset, award, dispose() { offs.forEach((f) => f()) } }
}
