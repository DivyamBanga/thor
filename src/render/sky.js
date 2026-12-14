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

  // far Jötunheim peaks: three ridge layers (far to near) lit by the sky's own light uniforms, so
  // they go dark at night; each melts into the horizon haze toward its base and with distance
  if (dir.y < 0.075) {
    float az = atan(dir.x, -dir.z);
    float e = dir.y;
    // same haze the cloud sea melts into, so the ridge bases vanish at the sea edge
    vec3 haze = skyGradient(normalize(vec3(dir.x, max(e, -0.05) * 0.5 + 0.015, dir.z)));
    vec2 fl = normalize(dir.xz + 1e-5);
    float sunSide = dot(fl, normalize(uSunDir.xz + 1e-5)); // +1 looking into the sun
    float lit = smoothstep(1.0, -0.6, sunSide);
    vec3 ambient = uSkyAmbient * 1.3 + uHorizon * 0.05;
    vec3 sunL = uSunColor * 0.14 * lit;
    for (int k = 0; k < 3; k++) {
      float fk = float(k); // 0 = far, 2 = near
      float r = ridge(az * (1.0 + 0.35 * fk) + fk * 2.7, 1.3 + fk * 3.1);
      float h = 0.002 + (0.034 + 0.018 * fk) * pow(r, 2.0 - 0.15 * fk);
      float edge = smoothstep(h, h - 0.0016, e);
      float t = clamp(e / h, 0.0, 1.0); // 0 at the base, 1 at the crest
      float snow = smoothstep(0.62, 0.92, t) * (0.5 + 0.5 * r);
      vec3 rock = mix(vec3(0.26, 0.28, 0.4), vec3(0.8, 0.82, 0.95), snow * 0.8);
      vec3 m = rock * (ambient * (0.55 + 0.6 * t) + sunL);
      // glowing crest edge when the sun or moon sits behind the range
      m += uSunColor * 0.05 * smoothstep(0.3, 1.0, sunSide) * smoothstep(0.7, 1.0, t);
      // the base fades out completely; farther layers carry more haze
      float haz = clamp(0.5 + 0.17 * (2.0 - fk) + 0.5 * (1.0 - t) * (1.0 - t), 0.0, 1.0);
      haz = mix(haz, 1.0, smoothstep(0.3, 0.0, t));
      col = mix(col, mix(m, haze, haz), edge);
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
