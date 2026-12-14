// Post-processing: speed effect (radial blur + chromatic fringe + shockwave) -> bloom -> AgX
// tone mapping -> colour grade (split tone, grain, flashes) -> vignette -> SMAA.
import * as THREE from 'three'
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, SMAAEffect, SMAAPreset, EdgeDetectionMode, Effect, EffectAttribute, BlendFunction,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'

const SPEED_FRAG = /* glsl */ `
uniform float uSpeed;
uniform float uCA;
uniform vec2 uCenter;
uniform vec4 uShock; // xy centre (uv), z radius (uv units, aspect corrected), w strength
uniform float uAspect;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 suv = uv;
  // shockwave ring: refract the image outward around a ring
  if (uShock.w > 0.001) {
    vec2 sd = (uv - uShock.xy) * vec2(uAspect, 1.0);
    float sdist = length(sd);
    float ring = (sdist - uShock.z);
    float k = exp(-ring * ring * 900.0) * uShock.w;
    suv -= (sd / max(sdist, 1e-4)) * vec2(1.0 / uAspect, 1.0) * k * 0.035;
  }
  vec2 d = suv - uCenter;
  float r = length(d * vec2(uAspect, 1.0));
  if (uSpeed < 0.003 && uCA < 0.0002) {
    outputColor = (uShock.w > 0.001) ? texture2D(inputBuffer, suv) : inputColor;
    return;
  }
  // squared falloff keeps the centre sharp; strengths are ~30% below the old values
  float edge = smoothstep(0.28, 1.0, r);
  edge *= edge;
  float strength = uSpeed * edge;
  float ca = uCA * 0.7 * (0.15 + edge);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 9; i++) {
    float t = float(i) / 8.0;
    float s = 1.0 - strength * 0.07 * t;
    float w = 1.0 - t * 0.55;
    acc.r += texture2D(inputBuffer, uCenter + d * (s + ca)).r * w;
    acc.g += texture2D(inputBuffer, uCenter + d * s).g * w;
    acc.b += texture2D(inputBuffer, uCenter + d * (s - ca)).b * w;
    wsum += w;
  }
  outputColor = vec4(acc / wsum, inputColor.a);
}
`

class SpeedEffect extends Effect {
  constructor() {
    super('SpeedEffect', SPEED_FRAG, {
      attributes: EffectAttribute.CONVOLUTION,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ['uSpeed', new THREE.Uniform(0)],
        ['uCA', new THREE.Uniform(0)],
        ['uCenter', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
        ['uShock', new THREE.Uniform(new THREE.Vector4(0.5, 0.5, 0, 0))],
        ['uAspect', new THREE.Uniform(1)],
      ]),
    })
  }
}

const GRADE_FRAG = /* glsl */ `
uniform float uSat;
uniform float uContrast;
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform float uGrain;
uniform vec3 uFlashColor;
uniform float uFlash;
uniform float uDesat;      // storm empty: drain colour
uniform float uStormEdge;  // charged: electric edge glow
uniform float uDamage;
uniform float uFade;       // fade to black (respawn, transitions)
uniform float uTimeG;

float gHash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, 0.0);
  vec3 s = pow(c, vec3(1.0 / 2.2));
  float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
  float sat = uSat * (1.0 - uDesat * 0.55);
  s = mix(vec3(l), s, sat);
  s = (s - 0.5) * uContrast + 0.5;
  s += uShadowTint * (1.0 - smoothstep(0.0, 0.55, l)) + uHighTint * smoothstep(0.45, 1.0, l);
  // lightning flash: bleach toward the flash colour
  s = mix(s, s * 0.6 + uFlashColor, clamp(uFlash, 0.0, 1.0) * 0.55);
  vec2 q = uv - 0.5;
  float rr = dot(q, q);
  // storm charge: electric blue rim
  s += vec3(0.25, 0.55, 1.0) * uStormEdge * smoothstep(0.12, 0.5, rr) * 0.35;
  s = mix(s, vec3(0.6, 0.05, 0.02), uDamage * smoothstep(0.05, 0.45, rr) * 0.6);
  // film grain, luminance-weighted (more in mid tones)
  float g = gHash(uv * vec2(1920.0, 1080.0) + fract(uTimeG * 7.13) * 431.0) - 0.5;
  s += g * uGrain * (0.4 + 0.6 * (1.0 - abs(l - 0.5) * 2.0));
  s *= 1.0 - uFade;
  outputColor = vec4(pow(max(s, 0.0), vec3(2.2)), inputColor.a);
}
`

class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', GRADE_FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ['uSat', new THREE.Uniform(1.12)],
        ['uContrast', new THREE.Uniform(1.07)],
        ['uShadowTint', new THREE.Uniform(new THREE.Vector3(-0.012, 0.0, 0.028))],
        ['uHighTint', new THREE.Uniform(new THREE.Vector3(0.022, 0.008, -0.018))],
        ['uGrain', new THREE.Uniform(0.035)],
        ['uFlashColor', new THREE.Uniform(new THREE.Vector3(0.55, 0.62, 0.8))],
        ['uFlash', new THREE.Uniform(0)],
        ['uDesat', new THREE.Uniform(0)],
        ['uStormEdge', new THREE.Uniform(0)],
        ['uDamage', new THREE.Uniform(0)],
        ['uFade', new THREE.Uniform(0)],
        ['uTimeG', new THREE.Uniform(0)],
      ]),
    })
  }
}

export function createPost(renderer, scene, camera, tier) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 })
  // Reversed-Z only pays off with a floating point depth attachment (DEPTH_COMPONENT32F).
  if (renderer.capabilities.reversedDepthBuffer) {
    composer.inputBuffer.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType)
  }
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  // Ambient occlusion (N8AO). It reads the float reversed-Z depth of the composer's input buffer and
  // multiplies contact darkening into the linear HDR colour before bloom and tone mapping.
  const params = new URLSearchParams(location.search)
  let ao = null
  if (tier.ao && params.get('ao') !== '0') {
    ao = new N8AOPostPass(scene, camera, 1, 1)
    ao.setDepthTexture(composer.inputBuffer.depthTexture)
    const c = ao.configuration
    c.aoRadius = tier.ao.radius
    c.distanceFalloff = tier.ao.falloff
    c.intensity = tier.ao.intensity
    c.aoSamples = tier.ao.samples
    c.denoiseSamples = tier.ao.denoiseSamples
    c.denoiseRadius = tier.ao.denoiseRadius
    c.denoiseIterations = 1
    c.halfRes = tier.ao.halfRes
    c.gammaCorrection = false
    c.screenSpaceRadius = false
    if (params.has('aodebug')) c.renderMode = +params.get('aodebug')
    composer.addPass(ao)
  }
  const speed = new SpeedEffect()
  const bloom = new BloomEffect({
    blendFunction: BlendFunction.ADD,
    mipmapBlur: true,
    luminanceThreshold: 0.82,
    luminanceSmoothing: 0.25,
    intensity: 0.85,
    radius: 0.72,
    levels: tier.bloomLevels,
  })
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX })
  const grade = new GradeEffect()
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.52 })

  const main = new EffectPass(camera, speed, bloom, tone, grade, vignette)
  composer.addPass(main)
  let smaaPass = null
  if (tier.smaa) {
    const smaa = new SMAAEffect({ preset: SMAAPreset.MEDIUM, edgeDetectionMode: EdgeDetectionMode.COLOR })
    smaaPass = new EffectPass(camera, smaa)
    composer.addPass(smaaPass)
  }

  const S = speed.uniforms, G = grade.uniforms
  const state = {
    composer,
    bloom,
    ao,
    speed: S,
    grade: G,
    exposure: 1,
    setSize(w, h) {
      composer.setSize(w, h, false)
      S.get('uAspect').value = w / h
    },
    setCamera(cam) {
      renderPass.mainCamera = cam
      main.mainCamera = cam
      if (smaaPass) smaaPass.mainCamera = cam
    },
    // shockwave: screen uv centre, strength
    shock: { t: 1, x: 0.5, y: 0.5, power: 0 },
    triggerShock(x, y, power = 1) {
      state.shock.t = 0; state.shock.x = x; state.shock.y = y; state.shock.power = power
    },
    update(dt, time) {
      G.get('uTimeG').value = time
      const sh = state.shock
      if (sh.t < 1) {
        sh.t = Math.min(1, sh.t + dt * 1.6)
        S.get('uShock').value.set(sh.x, sh.y, sh.t * 0.9, (1 - sh.t) * (1 - sh.t) * sh.power)
      } else S.get('uShock').value.w = 0
    },
    render(dt) { composer.render(dt) },
  }
  return state
}
