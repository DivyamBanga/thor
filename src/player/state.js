// The single source of truth for Thor's simulation state. The physics (src/player/*) writes it
// every fixed tick; the model, FX, audio, camera and UI only READ it.
import * as THREE from 'three'

export const MODES = ['ground', 'air', 'swing', 'fly', 'glide', 'dive', 'zip', 'slam', 'wall']

export const player = {
  // kinematics (metres, m/s). pos = point between the feet.
  pos: new THREE.Vector3(),
  prevPos: new THREE.Vector3(), // previous tick, for render interpolation
  renderPos: new THREE.Vector3(), // interpolated position for this rendered frame
  vel: new THREE.Vector3(),
  speed: 0, // |vel|
  flatSpeed: 0, // horizontal speed
  facing: 0, // body yaw (radians, 0 = looking toward -z, positive = turn left / counter-clockwise from above)
  lookYaw: 0, // camera yaw
  lookPitch: 0, // camera pitch (positive = looking up)

  // state machine
  mode: 'air', // one of MODES
  modeTime: 0, // seconds in the current mode
  grounded: false,
  groundNormal: new THREE.Vector3(0, 1, 0),
  altitude: 0, // height above the surface below (Infinity over the void)
  move: new THREE.Vector2(), // stick / WASD this tick (x right, y forward)

  // swing tether (Mjölnir thrown and hooked)
  anchor: null, // THREE.Vector3 while swinging, else null
  anchorNormal: new THREE.Vector3(), // surface normal at the anchor (for sparks)
  ropeLength: 0,
  hand: 'R', // which hand holds the strap: 'L' | 'R' (alternates per swing)
  swingPhase: 0, // -1..1: where in the arc (-1 back, 0 bottom, 1 front)
  swingTime: 0,
  release: { quality: 0, grade: '', time: -10 }, // last release: grade 'perfect'|'great'|'good'|'early'|'late'
  casting: 0, // 0..1 while the hammer is in flight toward the anchor (cast animation)
  castTarget: new THREE.Vector3(),

  // flight
  flying: false,
  boosting: false,
  diving: false,
  gliding: false, // storm empty: falling with a glide
  flyBlend: 0, // 0..1 smoothed for animation
  bank: 0, // -1..1 roll for animation (turning)
  zipTarget: null, // THREE.Vector3 during a hammer zip

  // storm meter (resource for flight and lightning)
  storm: 100,
  stormMax: 100,
  stormLocked: false, // emptied: flight unavailable until it recovers to 15%
  flow: 0, // 0..1 momentum/flow (rises with clean releases, decays on the ground)

  // misc
  slamCharge: 0, // 0..1 while diving toward the ground
  hammerOut: false, // hammer is away from the hand (thrown/hooked/zip)
  hammerPos: new THREE.Vector3(), // world position of the hammer head when away
  airTime: 0,
  landImpact: 0, // 0..1 set on landing, decays (for squash/shake)
  checkpoint: new THREE.Vector3(),
  warps: 0, // bumped by every teleport, so views snap instead of tweening across the jump
  frozen: false, // true during title / cutscenes
  preview: null, // THREE.Vector3: the anchor a swing would hook right now (UI shows a marker), or null
  boltTarget: null, // THREE.Vector3: where a lightning bolt would strike right now, or null
  checkpointYaw: 0,
}
