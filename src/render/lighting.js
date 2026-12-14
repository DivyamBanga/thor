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
const _o = new THREE.Vector3()
const ORIGIN = new THREE.Vector3(0, 0, 0)
const UPV = new THREE.Vector3(0, 1, 0)

export function createLighting(scene, renderer, tier) {
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(tier.shadowSize, tier.shadowSize)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.3
  sun.shadow.radius = 3
  sun.shadow.blurSamples = 12
  const cam = sun.shadow.camera
  cam.near = 1
  cam.far = 4000
  scene.add(sun)
  scene.add(sun.target)

  const hemi = new THREE.HemisphereLight(0xbcd0ff, 0x3a2a20, 0.6)
  scene.add(hemi)

  // casters beyond ~80% of the shadow extent cover a few texels but redraw at full detail: drop them.
  // spheres are in world space (chunks and nature cells have identity matrices)
  const casters = []

  const state = {
    sun, hemi, casters,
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
    // call once after the world is built; Thor and effects added later are not collected
    collectCasters(root) {
      casters.length = 0
      root.updateMatrixWorld(true) // runs before the first render: matrices may not be current yet
      root.traverse((o) => {
        if (!o.isMesh || !o.castShadow) return
        let bs
        if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); bs = o.boundingSphere }
        else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); bs = o.geometry.boundingSphere }
        casters.push({ o, c: bs.center.clone().applyMatrix4(o.matrixWorld), r: bs.radius })
      })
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
        // texels grow with the extent: a tight bias near the player keeps contact shadows attached
        // (the old constant 0.6 m floated them off their casters), a wider one far out avoids acne
        sun.shadow.normalBias = THREE.MathUtils.clamp(state.extent * 0.0026, 0.26, 1.2)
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
      if (state.frame % 4 === 0) {
        // distance across the light, not straight-line: the box runs ~800 m sunward, and at a low sun
        // a tall tower far toward the sun still shades the ground Thor stands on
        const R = state.extent * 0.8
        for (const k of casters) {
          _o.subVectors(k.c, _c)
          const along = _o.dot(dir)
          const d = Math.sqrt(Math.max(0, _o.lengthSq() - along * along)) - k.r
          // hysteresis so a chunk on the border does not flicker
          if (d > R) k.o.castShadow = false
          else if (d < R * 0.92) k.o.castShadow = true
        }
      }
      sun.target.updateMatrixWorld()
      sun.updateMatrixWorld()
    },
  }
  return state
}
