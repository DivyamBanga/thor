// Rapier, the physics engine. The solid world becomes one static trimesh (the same triangles the
// three-mesh-bvh CollisionWorld keeps for fast ray queries), Thor is a kinematic character
// controller, and loose props are dynamic bodies he can knock about. One gravity for everything.
import RAPIER from '@dimforge/rapier3d-simd-compat'

export const GRAVITY = 23.5
export const STEP = 1 / 60

// Interaction groups: (memberships << 16) | filter
export const GROUP = {
  WORLD: 0x0001,
  THOR: 0x0002,
  PROP: 0x0004,
}
export const groups = (member, filter) => (member << 16) | filter

let initP = null
// Start fetching/compiling the WASM early (it overlaps the world build).
export function initRapier() {
  if (!initP) initP = RAPIER.init().then(() => RAPIER)
  return initP
}

export async function createRapier(collision) {
  await initRapier()
  const t0 = performance.now()
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 })
  world.timestep = STEP
  const geo = collision.geometry
  let index = geo.index.array
  if (!(index instanceof Uint32Array)) index = Uint32Array.from(index)
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(geo.attributes.position.array, index)
      .setFriction(0.9)
      .setRestitution(0.05)
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
    ground,
  )
  console.info(`[physics] rapier world: ${collision.triangleCount} triangles in ${Math.round(performance.now() - t0)} ms`)
  return { RAPIER, world }
}
