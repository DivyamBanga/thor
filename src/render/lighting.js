// Sun, sky fill and the player-following shadow frustum.
// The shadow box grows with altitude (crisp on the ground, broad when soaring over the city) and
// is snapped to shadow texels so it never shimmers as Thor moves.
import * as THREE from 'three'
import { U } from './uniforms.js'

const _fwd = new THREE.Vector3()
const _c = new THREE.Vector3()
const _ls = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _mi = new THREE.Matrix4()
const ORIGIN = new THREE.Vector3(0, 0, 0)
const UPV = new THREE.Vector3(0, 1, 0)

export function createLighting(scene, renderer, tier) {
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(tier.shadowSize, tier.shadowSize)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.6
  sun.shadow.radius = 3
  sun.shadow.blurSamples = 12
  const cam = sun.shadow.camera
  cam.near = 1
  cam.far = 4000
  scene.add(sun)
  scene.add(sun.target)

  const hemi = new THREE.HemisphereLight(0xbcd0ff, 0x3a2a20, 0.6)
  scene.add(hemi)

  const state = {
    sun, hemi,
    extent: 140,
    targetExtent: 140,
    frame: 0,
    sunIntensity: 3,
    // preset colours are ['#srgb', intensity]; the light keeps a normalised colour + intensity
    applyPreset(p) {
      sun.color.set(p.sunColor[0])
      sun.intensity = p.sunColor[1]
      state.sunIntensity = sun.intensity
      hemi.color.set(p.hemiSky[0])
      hemi.groundColor.set(p.hemiGround[0]).multiplyScalar(p.hemiGround[1] / Math.max(1e-3, p.hemiSky[1]))
      hemi.intensity = p.hemiSky[1]
    },
    // focus: point to centre shadows on (player); view: camera; height: altitude above ground
    update(focus, camera, height = 0, speed = 0) {
      state.frame++
      // quantised extent so the texel size changes rarely
      const want = THREE.MathUtils.clamp(110 + height * 0.85 + speed * 1.2, 110, 900)
      const steps = [110, 150, 210, 300, 430, 620, 900]
      let pick = steps[steps.length - 1]
      for (const s of steps) if (s >= want) { pick = s; break }
      // hysteresis: only shrink when well below the smaller step
      if (pick < state.extent && want > pick * 0.8) pick = state.extent
      state.targetExtent = pick
      if (state.targetExtent !== state.extent) {
        state.extent = state.targetExtent
        cam.left = -state.extent; cam.right = state.extent
        cam.top = state.extent; cam.bottom = -state.extent
        cam.far = 1600 + state.extent * 2
        cam.updateProjectionMatrix()
      }
      // low tiers re-render the shadow map every Nth frame (the shadow matrix stays consistent)
      sun.shadow.autoUpdate = state.frame % tier.shadowEvery === 0
      // centre ahead of the camera so the visible area gets the texels
      camera.getWorldDirection(_fwd)
      _fwd.y = 0
      if (_fwd.lengthSq() > 1e-6) _fwd.normalize()
      _c.copy(focus).addScaledVector(_fwd, state.extent * 0.45)
      // snap the centre in light space
      const dir = U.uSunDir.value
      _m.lookAt(dir, ORIGIN, UPV)
      _mi.copy(_m).invert()
      _ls.copy(_c).applyMatrix4(_mi)
      const texel = (state.extent * 2) / tier.shadowSize
      _ls.x = Math.round(_ls.x / texel) * texel
      _ls.y = Math.round(_ls.y / texel) * texel
      _ls.applyMatrix4(_m)
      sun.target.position.copy(_ls)
      sun.position.copy(_ls).addScaledVector(dir, 800 + state.extent)
      sun.target.updateMatrixWorld()
      sun.updateMatrixWorld()
    },
  }
  return state
}
