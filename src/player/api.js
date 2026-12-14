// Control surface for Thor, used by objectives, UI and the game glue. The physics module replaces
// respawn and teleport with its real implementations at startup (they also move the Rapier body).
import { player } from './state.js'

export const api = {
  setCheckpoint(pos, yaw = player.facing) {
    player.checkpoint.copy(pos)
    player.checkpointYaw = yaw
  },
  respawn() {},
  // replaced by the physics at startup (it also moves the Rapier body)
  teleport(pos, yaw) { teleportState(pos, yaw) },
}

// Move Thor's state only. physics.teleport() calls this and then places the Rapier body.
export function teleportState(pos, yaw) {
  player.pos.copy(pos)
  player.prevPos.copy(pos)
  player.renderPos.copy(pos)
  player.vel.set(0, 0, 0)
  player.warps++
  if (yaw !== undefined) player.facing = player.lookYaw = yaw
}
