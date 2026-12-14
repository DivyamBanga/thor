// Control surface for Thor, used by objectives, UI and the game glue. The physics module replaces
// respawn/teleport with real implementations at startup; storm helpers are complete here.
import { player } from './state.js'
import { events } from '../core/events.js'

export const api = {
  // Add storm charge (clamped). Returns the amount actually added.
  addStorm(amount, reason = '') {
    const before = player.storm
    player.storm = Math.min(player.stormMax, player.storm + amount)
    if (player.stormLocked && player.storm >= player.stormMax * 0.15) {
      player.stormLocked = false
      events.emit('stormRestored', { reason })
    }
    if (before < player.stormMax && player.storm >= player.stormMax) events.emit('stormFull', { reason })
    return player.storm - before
  },
  // Spend storm charge. Returns false (and spends nothing) if there is not enough.
  spendStorm(amount) {
    if (player.stormLocked || player.storm < amount) return false
    player.storm -= amount
    return true
  },
  setCheckpoint(pos, yaw = player.facing) {
    player.checkpoint.copy(pos)
    player.checkpointYaw = yaw
  },
  respawn() {},
  teleport(pos, yaw) {
    player.pos.copy(pos)
    player.prevPos.copy(pos)
    player.renderPos.copy(pos)
    player.vel.set(0, 0, 0)
    player.warps++
    if (yaw !== undefined) player.facing = player.lookYaw = yaw
  },
}
