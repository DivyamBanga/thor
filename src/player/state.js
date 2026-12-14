// The single source of truth for Thor's simulation state. The physics (src/player/*) writes it
// every fixed tick; the model, FX, audio, camera and UI only READ it.
import * as THREE from 'three'

export const MODES = ['ground', 'air', 'glide', 'swing', 'tumble']

export const player = {
  // kinematics (metres, m/s). pos = point between the feet.
  pos: new THREE.Vector3(),
  prevPos: new THREE.Vector3(), // previous tick, for render interpolation
  renderPos: new THREE.Vector3(), // interpolated position for this rendered frame
  vel: new THREE.Vector3(), // velocity through the air (a glider also rides `wind`)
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
  release: { quality: 0, grade: '', time: -10 }, // last release: grade 'perfect'|'great'|'good'|'early'|'late'|'weak'
  casting: 0, // 0..1 while the hammer is in flight toward the anchor (cast animation)
  castTarget: new THREE.Vector3(),

  // glide
  gliding: false,
  glideBlend: 0, // 0..1 smoothed for animation
  stall: 0, // 0..1 too slow to glide (the nose drops)
  bank: 0, // -1..1 roll for animation (turning)
  wind: new THREE.Vector3(), // the air's own motion here (updrafts lift a glider)

  // crash tumble
  tumbleSpin: 0, // radians rolled since the crash
  tumbleAxis: new THREE.Vector3(1, 0, 0), // horizontal axis the body rolls about

  // misc
  hammerOut: false, // hammer is away from the hand (thrown/hooked)
  hammerPos: new THREE.Vector3(), // world position of the hammer head when away
  airTime: 0,
  landImpact: 0, // 0..1 set on landing, decays (for squash/shake)
  checkpoint: new THREE.Vector3(),
  checkpointYaw: 0,
  warps: 0, // bumped by every teleport, so views snap instead of tweening across the jump
  frozen: false, // true during title / countdowns
  preview: null, // THREE.Vector3: the anchor a swing would hook right now (the HUD shows a marker), or null
}
