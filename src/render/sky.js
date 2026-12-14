// The sky dome: dusk gradient, sun, high cirrus, aurora curtains, stars and the far Jötunheim peaks.
// Also renders the environment map so gold and wet stone reflect this exact sky.
import * as THREE from 'three'
import { U } from './uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from './glsl.js'

const SKY_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
uniform float uEnvPass;
varying vec3 vDir;

float ridge(float az, float seed) {
  float h = 0.0, a = 0.5, f = 1.0;
  for (int i = 0; i < 5; i++) {
    float n = vnoise2(vec2(az * f * 3.0 + seed, seed * 1.7));
    h += a * (1.0 - abs(n * 2.0 - 1.0));
    a *= 0.5; f *= 2.1;
  }
  return h;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyGradient(dir);
  float sd = dot(dir, uSunDir);
  float g = max(sd, 0.0);
  float day = 1.0 - uNight;

  // high cirrus streaks, lit warm on the sun side
  if (dir.y > 0.0) {
    vec2 p = dir.xz / (dir.y + 0.12);
    vec2 drift = uWind * uTime * 0.004;
    float n = fbm2(p * vec2(1.1, 2.6) + drift);
    float n2 = fbm2(p * vec2(2.3, 5.0) - drift * 1.7 + 4.0);
    float wisp = smoothstep(0.48, 0.78, n * 0.75 + n2 * 0.4) * smoothstep(0.0, 0.18, dir.y) * (1.0 - smoothstep(0.55, 0.95, dir.y));
    vec3 lit = mix(uHorizonFar * 1.15, uHorizon * 1.5 + uSunColor * 0.12, pow(g, 2.0));
    lit = mix(lit, vec3(0.35, 0.42, 0.6) * 0.6, uNight * 0.8);
    col = mix(col, lit, wisp * 0.55);
  }

  // aurora curtains in the northern sky
  if (uAurora > 0.001 && dir.y > 0.01) {
    float az = atan(dir.x, -dir.z);
    float north = smoothstep(1.7, 0.2, abs(az));
    float t = uTime * 0.03;
    float e0 = 0.2 + 0.09 * sin(az * 2.3 + t * 2.0) + 0.06 * (vnoise2(vec2(az * 3.0, t)) - 0.5);
    float e = asin(clamp(dir.y, 0.0, 1.0));
    float band = exp(-pow((e - e0) * 7.0, 2.0)) ;
    float rise = smoothstep(e0 - 0.04, e0 + 0.02, e) * exp(-max(e - e0, 0.0) * 6.0);
    float streak = vnoise2(vec2(az * 70.0 + t * 8.0, e * 3.0)) * 0.6 + vnoise2(vec2(az * 23.0 - t * 5.0, 1.0)) * 0.6;
    float curtain = (band * 0.5 + rise) * (0.35 + streak) * north;
    vec3 aur = mix(vec3(0.2, 1.0, 0.55), vec3(0.15, 0.75, 0.85), smoothstep(0.0, 0.12, e - e0));
    aur = mix(aur, vec3(0.6, 0.3, 1.0), smoothstep(0.08, 0.25, e - e0));
    col += aur * curtain * uAurora * (0.35 + 0.9 * uNight) * 0.7;
  }

  // stars, stronger at night but a few already out at dusk on the dark side
  if (dir.y > 0.0) {
    vec3 sp = dir * 260.0;
    vec3 cell = floor(sp);
    float h = hash13(cell);
    float star = step(0.9975, h);
    vec3 fp = fract(sp) - 0.5;
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 4.0) + h * 40.0);
    float vis = smoothstep(0.05, 0.4, dir.y) * mix(smoothstep(0.2, -0.6, sd) * 0.35, 1.0, uNight);
    col += vec3(0.9, 0.95, 1.0) * star * smoothstep(0.32, 0.0, length(fp)) * tw * vis * 2.2;
  }

  // far Jötunheim peaks rising out of the cloud sea
  {
    float az = atan(dir.x, -dir.z);
    float r1 = ridge(az, 1.3);
    float r2 = ridge(az * 1.7, 7.9);
    float h1 = 0.004 + 0.055 * pow(r1, 2.2);
    float h2 = 0.0 + 0.032 * pow(r2, 1.8);
    float e = dir.y;
    vec3 haze = skyGradient(normalize(vec3(dir.x, 0.02, dir.z)));
    if (e < h1 && e > -0.03) {
      float snow = smoothstep(h1 - 0.012, h1 - 0.002, e);
      float lit = 0.55 + 0.45 * smoothstep(-0.2, 0.8, dot(normalize(vec3(dir.x, 0.0, dir.z)), -normalize(vec3(uSunDir.x, 0.0, uSunDir.z))) * -1.0 + 0.5);
      vec3 m = mix(vec3(0.3, 0.33, 0.45), vec3(0.95, 0.9, 1.0) * lit, snow * 0.7);
      col = mix(col, mix(m, haze, 0.62), 1.0);
    }
    if (e < h2 && e > -0.03) {
      col = mix(col, mix(vec3(0.22, 0.24, 0.36), haze, 0.48), 1.0);
    }
  }

  // the sun itself (left out of the environment map to avoid fireflies)
  if (uEnvPass < 0.5) {
    col += uSunColor * (pow(g, 6.0) * 0.12 + pow(g, 48.0) * 0.32 + pow(g, 600.0) * 1.2) * day;
    float disc = smoothstep(0.99955, 0.99975, sd);
    col += uSunColor * disc * 14.0 * day;
  } else {
    col += uSunColor * (pow(g, 6.0) * 0.12 + pow(g, 48.0) * 0.25) * day;
  }

  // lightning lights the whole dome briefly
  col += vec3(0.55, 0.65, 1.0) * uFlash * 0.25 * smoothstep(-0.1, 0.4, dir.y);
  gl_FragColor = vec4(col, 1.0);
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_Position = vec4(p.xy, 0.0, p.w); // far plane is 0 when depth is reversed
  #else
    gl_Position = p.xyww;
  #endif
}
`

export function createSky() {
  const geo = new THREE.SphereGeometry(1, 64, 32)
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uEnvPass: { value: 0 } },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Sky'
  mesh.frustumCulled = false
  mesh.renderOrder = -1000
  mesh.scale.setScalar(10)
  return mesh
}

// Renders the sky (no sun disc) into a PMREM environment for image-based lighting.
export function createEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const scene = new THREE.Scene()
  const geo = new THREE.SphereGeometry(1, 48, 24)
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uEnvPass: { value: 1 } },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.scale.setScalar(100)
  scene.add(mesh)
  let target = null
  return {
    update() {
      const prev = target
      target = pmrem.fromScene(scene, 0, 0.1, 1000)
      if (prev) prev.dispose()
      return target.texture
    },
    get texture() { return target?.texture },
  }
}
