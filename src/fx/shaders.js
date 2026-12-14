// GLSL for the FX pools. All three materials output premultiplied colour: alpha 0 = additive glow,
// alpha > 0 = lit "dust" that occludes. Everything is HDR so the bloom pass makes it sing.
import * as THREE from 'three'
import { U } from '../render/uniforms.js'
import { NOISE_GLSL } from '../render/glsl.js'

// shared per-frame uniforms
export function createShared() {
  return {
    uNow: { value: 0 },
    uRes: { value: new THREE.Vector2(1280, 720) },
    uCamVel: { value: new THREE.Vector3() },
  }
}

function mat(shared, vertexShader, fragmentShader, extra = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uNow: shared.uNow, uRes: shared.uRes, uCamVel: shared.uCamVel,
      uFogDensity: U.uFogDensity, uSkyAmbient: U.uSkyAmbient, uSunColor: U.uSunColor, uSunDir: U.uSunDir,
      uFlash: U.uFlash, uTime: U.uTime,
    },
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    blending: THREE.NormalBlending, premultipliedAlpha: true,
    ...extra,
  })
  return m
}

const COMMON = /* glsl */ `
uniform float uNow; uniform vec2 uRes; uniform vec3 uCamVel;
uniform float uFogDensity; uniform vec3 uSkyAmbient; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform float uFlash;
float fogT(float d) { return exp(-uFogDensity * d * 0.55); }
`

// ---------------------------------------------------------------------------------------------
// Particles: instanced quads. Motion is analytic (gravity + linear drag) so the CPU never touches
// a live particle. Round soft sprites, or velocity-stretched capsules when stretch > 0.
// aA = p0.xyz, birth | aB = v0.xyz, life | aC = size0, size1, gravity, drag
// aD = rgb, intensity | aE = stretch(s), camRel, fadePow, twinkle | aF = fadeIn(s), seed, mix(0 add..1 dust), -
// ---------------------------------------------------------------------------------------------
const PART_VS = /* glsl */ `
attribute vec2 corner;
attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD; attribute vec4 aE; attribute vec4 aF;
varying vec3 vL; varying vec4 vCol; varying vec2 vM;
${COMMON}
void main() {
  float age = uNow - aA.w;
  float life = aB.w;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vL = vec3(0.0); vCol = vec4(0.0); vM = vec2(0.0); return; }
  float t01 = age / life;
  float k = max(aC.w, 0.02);
  float ek = exp(-k * age);
  float f = (1.0 - ek) / k;
  vec3 c = aA.xyz + aB.xyz * f;
  c.y -= aC.z * (age / k - f / k);
  vec3 vel = aB.xyz * ek; vel.y -= aC.z * f;
  vec4 mv = viewMatrix * vec4(c, 1.0);
  float pxw = max(-mv.z, 0.1) / (projectionMatrix[1][1] * 0.5 * uRes.y);
  float e = 1.0 - (1.0 - t01) * (1.0 - t01);
  float size = mix(aC.x, aC.y, e);
  size = max(size, pxw * 0.8);
  float L = 0.0;
  vec2 lc = corner;
  vec4 cp;
  if (aE.x > 0.0) {
    vec3 rel = vel - uCamVel * aE.y;
    vec4 mt = viewMatrix * vec4(c - rel * aE.x, 1.0);
    if (mv.z > -0.4 || mt.z > -0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 hc = projectionMatrix * mv;
    vec4 tc = projectionMatrix * mt;
    vec2 asp = vec2(uRes.x / uRes.y, 1.0);
    vec2 hn = hc.xy / hc.w;
    vec2 d2 = (tc.xy / tc.w - hn) * asp;
    float dl = length(d2);
    vec2 dir = dl > 1e-6 ? d2 / dl : vec2(0.0, 1.0);
    vec2 side = vec2(-dir.y, dir.x);
    float sn = size * projectionMatrix[1][1] / -mv.z;
    L = dl / sn;
    float a = corner.y * 0.5 + 0.5;
    float along = a * (dl + 2.0 * sn) - sn;
    vec2 ndc = hn + (dir * along + side * corner.x * sn) / asp;
    float t = clamp((along) / max(dl, 1e-6), 0.0, 1.0);
    float w = mix(hc.w, tc.w, t);
    float z = mix(hc.z, tc.z, t);
    cp = vec4(ndc * w, z, w);
    lc = vec2(corner.x, a * (L + 2.0) - 1.0);
  } else {
    vec3 pv = mv.xyz;
    pv.xy += corner * size;
    cp = projectionMatrix * vec4(pv, 1.0);
  }
  gl_Position = cp;
  float inten = aD.a * smoothstep(0.0, max(aF.x, 1e-3), age) * pow(max(1.0 - t01, 0.0), aE.z);
  if (aF.z > 0.0) inten *= smoothstep(0.0, size * 1.2, c.y - aF.w);
  inten *= 1.0 + aE.w * sin(age * 55.0 + aF.y * 40.0);
  inten *= fogT(length(c - cameraPosition));
  vec3 col = aD.rgb;
  float dm = aF.z;
  if (dm > 0.0) {
    vec3 lit = uSkyAmbient * 2.4 + uSunColor * 0.2 + vec3(0.35, 0.5, 0.9) * uFlash * 1.5;
    col = mix(col, col * lit, dm);
  }
  vL = vec3(lc, L);
  vCol = vec4(col, inten);
  vM = vec2(dm, aF.y);
}
`
const PART_FS = /* glsl */ `
varying vec3 vL; varying vec4 vCol; varying vec2 vM;
void main() {
  vec2 q = vec2(vL.x, vL.y - clamp(vL.y, 0.0, vL.z));
  float d = length(q);
  if (vM.x > 0.0) {
    float ang = atan(q.y, q.x);
    d *= 1.0 + 0.4 * (0.5 + 0.28 * sin(ang * 3.0 + vM.y * 40.0) + 0.22 * sin(ang * 5.0 - vM.y * 71.0));
  }
  if (d > 1.0) discard;
  float s = 1.0 - d * d; s *= s;
  float core = exp(-d * d * 11.0);
  float g = vL.z > 0.5 ? 1.0 - 0.9 * clamp(vL.y / vL.z, 0.0, 1.0) : 1.0;
  vec3 add = (vCol.rgb * s * 0.9 + mix(vCol.rgb, vec3(1.0), 0.7) * core * 1.1) * g * vCol.a;
  float alpha = clamp(s * vCol.a, 0.0, 1.0) * vM.x;
  vec3 dust = vCol.rgb * alpha;
  gl_FragColor = vec4(mix(add, dust, vM.x), alpha);
}
`
export function particleMaterial(shared) { return mat(shared, PART_VS, PART_FS) }

// ---------------------------------------------------------------------------------------------
// Strips: camera-facing ribbons with a soft cross-section computed in the fragment shader.
// position = centre line | aTan = tangent | aData = side(-1/1), half-width, intensity, hot(0 blue..1 gold)
// ---------------------------------------------------------------------------------------------
const STRIP_VS = /* glsl */ `
attribute vec3 aTan; attribute vec4 aData;
varying vec2 vS; varying float vI; varying float vHot;
${COMMON}
void main() {
  vec3 toCam = cameraPosition - position;
  float dist = length(toCam);
  vec3 sd = cross(aTan, toCam);
  float sl = length(sd);
  sd = sl > 1e-6 ? sd / sl : vec3(0.0, 1.0, 0.0);
  float pxw = dist / (projectionMatrix[1][1] * 0.5 * uRes.y);
  float w = max(aData.y, pxw * 2.6);
  float nf = smoothstep(1.2, 9.0, dist);
  w *= mix(0.35, 1.0, nf);
  float inten = aData.z * pow(aData.y / max(w, 1e-5), 0.55) * nf;
  vec3 wp = position + sd * aData.x * w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vS = vec2(aData.x, 0.0);
  vI = inten * fogT(dist);
  vHot = aData.w;
}
`
const STRIP_FS = /* glsl */ `
varying vec2 vS; varying float vI; varying float vHot;
void main() {
  float x2 = vS.x * vS.x;
  float core = exp(-x2 * 60.0);
  float mid = exp(-x2 * 10.0);
  float glow = exp(-x2 * 2.6);
  vec3 coreC = mix(vec3(0.91, 0.96, 1.0), vec3(1.0, 0.92, 0.74), vHot);
  vec3 midC = mix(vec3(0.37, 0.69, 1.0), vec3(1.0, 0.68, 0.24), vHot) * 1.15;
  vec3 glowC = mix(vec3(0.19, 0.42, 0.95), vec3(0.95, 0.45, 0.1), vHot);
  float edge = smoothstep(1.0, 0.7, abs(vS.x));
  vec3 c = (glowC * glow * 0.95 + midC * mid * 0.9 + coreC * core * 2.1) * edge * vI;
  gl_FragColor = vec4(c, 0.0);
}
`
export function stripMaterial(shared) { return mat(shared, STRIP_VS, STRIP_FS) }

// ---------------------------------------------------------------------------------------------
// Discs: oriented instanced quads. type 0 ring (shockwave), 1 glow flash, 2 scorch decal.
// aA = centre, birth | aB = normal, life | aC = size0, size1, type, thickness | aD = rgb, intensity
// ---------------------------------------------------------------------------------------------
const DISC_VS = /* glsl */ `
attribute vec2 corner;
attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD;
varying vec2 vUv; varying vec4 vP; varying vec4 vCol; varying float vSz; varying vec3 vW;
${COMMON}
void main() {
  float age = uNow - aA.w;
  float life = aB.w;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUv = vec2(0.0); vP = vec4(0.0); vCol = vec4(0.0); vSz = 1.0; return; }
  float p = age / life;
  vec3 n = normalize(aB.xyz);
  vec3 a = abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(a, n));
  vec3 b = cross(n, t);
  float e = 1.0 - (1.0 - p) * (1.0 - p) * (1.0 - p);
  float size = aC.z > 1.5 ? aC.x : mix(aC.x, aC.y, e);
  vec3 wp = aA.xyz + (t * corner.x + b * corner.y) * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vUv = corner;
  vSz = size;
  vW = wp;
  vP = vec4(p, aC.z, aC.w, fract(sin(dot(aA.xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453));
  vCol = vec4(aD.rgb, aD.a * fogT(length(aA.xyz - cameraPosition)));
}
`
const DISC_FS = /* glsl */ `
${NOISE_GLSL}
uniform float uNow;
uniform vec3 uCamPos;
varying vec2 vUv; varying vec4 vP; varying vec4 vCol; varying float vSz; varying vec3 vW;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float p = vP.x;
  if (vP.y < 0.5) {
    float th = max(vP.z / vSz, 0.012) * (1.0 - 0.5 * p);
    float rc = 0.84;
    float rd = (r - rc) / th;
    float ring = exp(-rd * rd);
    float fill = smoothstep(0.0, rc, r) * step(r, rc + 0.02);
    fill = fill * fill * fill * 0.0;
    float inten = pow(1.0 - p, 1.4) * vCol.a * smoothstep(1.5, 9.0, length(vW - cameraPosition));
    float edge = smoothstep(1.0, 0.92, r);
    vec3 c = (vCol.rgb * (ring * 1.0) + vec3(1.0) * ring * ring * 0.6) * inten * edge;
    gl_FragColor = vec4(c, 0.0);
  } else if (vP.y < 1.5) {
    float g = exp(-r * r * 5.5) * pow(1.0 - p, 2.0) * vCol.a;
    gl_FragColor = vec4(vCol.rgb * g, 0.0);
  } else {
    vec2 q = vUv * 3.0 + vP.w * 50.0;
    float n = fbm2(q);
    float blot = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.7);
    float alpha = blot * 0.7 * (1.0 - smoothstep(0.65, 1.0, p));
    float fl = 0.75 + 0.25 * sin(uNow * 17.0 + n * 20.0) ;
    float emberMask = smoothstep(0.5, 0.0, r + (n - 0.5) * 0.6);
    float heat = (1.0 - smoothstep(0.0, 0.55, p));
    vec3 ember = mix(vec3(1.0, 0.35, 0.08), vec3(0.45, 0.7, 1.0), exp(-p * 12.0)) * emberMask * heat * fl * 1.4 * vCol.a;
    gl_FragColor = vec4(ember, alpha);
  }
}
`
export function discMaterial(shared) { return mat(shared, DISC_VS, DISC_FS) }

// ---------------------------------------------------------------------------------------------
// Debris: flat-shaded chunks with analytic ballistic motion, one bounce and a cooling ember glow.
// aA = p0.xyz, birth | aB = v0.xyz, life | aC = size, spin, seed, aspect | aD = groundY, ember rgb(unused slots)
// ---------------------------------------------------------------------------------------------
const DEB_VS = /* glsl */ `
attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD;
varying vec3 vW; varying float vHeat; varying float vFade;
${COMMON}
void main() {
  float age = uNow - aA.w;
  float life = aB.w;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vW = vec3(0.0); vHeat = 0.0; vFade = 0.0; return; }
  const float G = 26.0;
  float rad = aC.x * 0.55;
  float gy = aD.x + rad;
  float vy = aB.y;
  float disc = vy * vy + 2.0 * G * max(aA.y - gy, 0.0);
  float tl = (vy + sqrt(disc)) / G;
  float y;
  if (age < tl) y = aA.y + vy * age - 0.5 * G * age * age;
  else {
    float vb = 0.26 * abs(vy - G * tl);
    float tb = age - tl;
    y = gy + max(vb * tb - 0.5 * G * tb * tb, 0.0);
  }
  float te = min(age, tl + 0.45);
  float kd = 1.1;
  vec2 xz = aA.xz + aB.xz * ((1.0 - exp(-kd * te)) / kd);
  float spinT = min(age, tl + 0.1);
  float ang = aC.y * spinT;
  float a1 = aC.z * 6.2831, a2 = aC.z * 17.31 + 1.3;
  vec3 ax = normalize(vec3(sin(a1) * cos(a2), sin(a1) * sin(a2), cos(a1)));
  float sh = smoothstep(life, life - 0.6, age);
  vec3 lp = position * vec3(1.0, aC.w, 1.0) * aC.x * sh;
  float cs = cos(ang), sn = sin(ang);
  lp = lp * cs + cross(ax, lp) * sn + ax * dot(ax, lp) * (1.0 - cs);
  vec3 wp = vec3(xz.x, y, xz.y) + lp;
  vW = wp;
  vHeat = exp(-age * 1.7) * aD.y;
  vFade = 1.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`
const DEB_FS = /* glsl */ `
uniform vec3 uSkyAmbient; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform float uFlash;
varying vec3 vW; varying float vHeat; varying float vFade;
void main() {
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 alb = vec3(0.06, 0.05, 0.045);
  vec3 col = alb * (uSkyAmbient * 2.0 + uSunColor * 0.14 * ndl + vec3(0.4, 0.55, 1.0) * uFlash * 0.5);
  col += vec3(1.0, 0.4, 0.1) * vHeat * (0.8 + 1.4 * max(n.y, 0.0));
  gl_FragColor = vec4(col, 1.0);
}
`
export function debrisMaterial(shared) {
  return mat(shared, DEB_VS, DEB_FS, { transparent: false, depthWrite: true, premultipliedAlpha: false, blending: THREE.NoBlending })
}
