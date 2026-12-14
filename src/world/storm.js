// Weather: Thor's swirling storm vortex above Bilskirnir, the northern storm wall (a towering
// cumulonimbus front with an anvil and internal lightning) and the small recharge storm clouds.
// All shader-driven (heightfield relief marching from clouds.js), no collision.
import * as THREE from 'three'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { RELIEF_GLSL } from './clouds.js'
import { STORM, THOR_STORM, LANDMARKS } from './layout.js'

const FLASH_GLSL = /* glsl */ `
// returns (envelope, hashA, hashB) of the lightning flash cycle for a slot
vec3 flashInfo(float t, float seed) {
  float period = 3.2 + 4.6 * hash11(seed * 1.7 + 0.3);
  float ph = t / period + hash11(seed * 5.3 + 1.1);
  float id = floor(ph);
  float f = (ph - id) * period;
  float on = step(0.5, hash11(id * 3.17 + seed * 9.1));
  float e = exp(-f * 7.0) * (0.6 + 0.4 * sin(f * 60.0));
  e += 0.7 * exp(-max(f - 0.24, 0.0) * 11.0) * step(0.24, f) * step(f, 0.55);
  return vec3(on * e, hash11(id * 1.37 + seed * 4.1), hash11(id * 2.91 + seed * 7.7));
}
`

// ---------------------------------------------------------------------------------------------
// Thor's vortex: two relief sheets (top lit by the sun, underside dark with a hanging funnel)
// ---------------------------------------------------------------------------------------------
const VORTEX_VERT = /* glsl */ `
varying vec3 vWp;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

const VORTEX_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${FLASH_GLSL}
uniform vec3 uC;      // centre (x, mid y, z)
uniform float uR;
uniform float uSgn;   // +1 top sheet, -1 underside
uniform float uYT;    // local slab height
varying vec3 vWp;

float fieldH(vec2 p, int oct) {
  vec2 d = p - uC.xz;
  float r = length(d) / uR;
  if (r > 1.0) return -1e5;
  float tw = 1.7 * (1.0 - r) * (1.0 - r) + uTime * 0.08 * (1.0 + 1.2 * (1.0 - r));
  float c = cos(tw), s = sin(tw);
  vec2 q = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float b = 0.0, amp = 0.5, f = 1.0 / 150.0, tot = 0.0;
  vec2 w = q;
  for (int i = 0; i < 5; i++) {
    if (i >= oct) break;
    float n = vnoise2(w * f);
    float u = n * 2.0 - 1.0;
    b += amp * (sqrt(u * u + 0.05) - 0.2);
    tot += amp; amp *= 0.46; f *= 2.3; w += vec2(21.7, 8.9);
  }
  b /= tot;
  float a = atan(d.y, d.x);
  float arms = 0.5 + 0.5 * sin(a * 3.0 + 7.0 * log(r + 0.12) - uTime * 0.35);
  float body = pow(max(1.0 - r * r, 0.0), 0.75);
  float h = uYT * 0.62 * body * (0.25 + 0.95 * pow(b, 1.3)) * (0.55 + 0.7 * arms);
  // the hanging funnel of the underside
  if (uSgn < 0.0) h += uYT * 0.42 * exp(-r * r * 26.0) * (0.6 + 0.4 * b);
  return h;
}
${RELIEF_GLSL}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWp - ro);
  vec3 rl = vec3(ro.x, uSgn * (ro.y - uC.y), ro.z);
  vec3 dl = vec3(rd.x, uSgn * rd.y, rd.z);
  vec3 hp;
  if (!reliefMarch(rl, dl, uYT, 0.0, 2200.0, false, hp)) discard;
  float dist = length(hp - rl);
  int oct = dist < 1500.0 ? 5 : 4;
  float eps = max(3.0, dist * 0.004);
  vec3 H3 = fieldH3(hp.xz, eps, oct);
  float h = H3.x, hx = H3.y, hz = H3.z;
  vec3 nl = normalize(vec3(-(hx - h) / eps, 1.0, -(hz - h) / eps));
  vec3 L = normalize(uSunDir);
  vec3 Ll = vec3(L.x, uSgn * L.y, L.z);
  vec3 wpos = vec3(hp.x, uC.y + uSgn * hp.y, hp.z);
  float rr = length(hp.xz - uC.xz) / uR;
  float hFrac = clamp(hp.y / uYT, 0.0, 1.0);

  // self shadow toward the sun
  float occ = 0.0;
  vec2 Lh = normalize(Ll.xz + 1e-5);
  float slope = Ll.y / max(length(Ll.xz), 0.2);
  for (int i = 0; i < uShadowN; i++) {
    float s = 25.0 * pow(2.45, float(i));
    float hh = fieldH(hp.xz + Lh * s, 3);
    occ = max(occ, smoothstep(-3.0, 26.0, hh - (hp.y + slope * s)) * (1.0 - 0.15 * float(i)));
  }
  float ndl = dot(nl, Ll);
  float wrap = clamp(ndl * 0.7 + 0.3, 0.0, 1.0);
  // dark thundercloud palette: slate-violet, warmer toward the lit rim
  float core = exp(-rr * rr * 5.0);
  vec3 dark = mix(vec3(0.045, 0.042, 0.075), vec3(0.012, 0.012, 0.03), core);
  // seen from below (the common view from the city) it must read as a lit storm body, not a black lid:
  // lift it toward the sky's ambient tone to cut the contrast against the dusk sky
  if (uSgn < 0.0) dark = mix(dark, vec3(0.07, 0.062, 0.11) * (1.0 - 0.75 * uNight) + uSkyAmbient * 0.12, 0.46 - 0.34 * core);
  vec3 lightCol = uSunColor * 0.07 * wrap * wrap * (1.0 - occ) * (uSgn > 0.0 ? 1.0 : 0.4);
  vec3 col = dark * (0.6 + 1.1 * hFrac) + lightCol * vec3(0.9, 0.8, 0.85) * (1.0 - 0.6 * core);
  float fres = pow(1.0 - abs(nl.y * uSgn), 2.0);
  col += uSunColor * 0.045 * fres * (1.0 - occ) * max(dot(normalize(vec3(rd.x, 0.0, rd.z)), vec3(L.x, 0.0, L.z)), 0.0);
  col += uSkyAmbient * 0.05 * (0.3 + hFrac);
  // sun-side rim: the low sun (or moon) catches the swirl's outer edge and gives the funnel a shape
  vec2 rdir = (hp.xz - uC.xz) / max(length(hp.xz - uC.xz), 1.0);
  float sunSide = max(dot(rdir, Lh), 0.0);
  col += uSunColor * vec3(1.0, 0.75, 0.55) * 0.22 * pow(rr, 2.5) * (0.25 + sunSide * sunSide) * (0.4 + 0.6 * wrap) * (uSgn < 0.0 ? 1.0 : 0.35);
  // from below, the spiral arms must read as a turning storm, not a flat lid: shade the bands between them
  if (uSgn < 0.0) {
    float arms = 0.5 + 0.5 * sin(atan(rdir.y, rdir.x) * 3.0 + 7.0 * log(rr + 0.12) - uTime * 0.35);
    col *= mix(0.62, 1.12, arms * smoothstep(0.08, 0.35, rr));
  }

  // internal lightning: flashes at random places inside the lens, plus branching veins in the core
  float glow = 0.0, veinPulse = 0.0;
  for (int i = 0; i < uBoltN - 2; i++) {
    vec3 fi = flashInfo(uTime, float(i) + 11.0);
    vec2 fp = uC.xz + (vec2(fi.y, fi.z) - 0.5) * uR * 1.5;
    float dd = length(hp.xz - fp);
    glow += fi.x * exp(-dd * dd / (2.0 * 70.0 * 70.0));
    veinPulse = max(veinPulse, fi.x * exp(-dd * dd / (2.0 * 150.0 * 150.0)));
  }
  float vn = fbm2(hp.xz * 0.014 + hp.y * 0.01 + uTime * 0.2);
  float veins = smoothstep(0.014, 0.0, abs(vn - 0.5)) * (0.35 + 0.65 * core);
  float idle = 0.12 + 0.12 * sin(uTime * 7.0 + hash12(floor(hp.xz * 0.01)) * 30.0);
  vec3 bolt = vec3(0.62, 0.76, 1.0);
  col += bolt * glow * 2.6 * (0.5 + 0.5 * (1.0 - hFrac));
  col += bolt * veins * (veinPulse * 2.2 + core * idle * (uSgn < 0.0 ? 0.12 : 0.6)); // underside veins only really show on a strike
  col += bolt * 0.1 * veinPulse * (0.3 + core);
  col += vec3(0.5, 0.65, 1.0) * uFlash * 0.1;

  col = atmosphere(col, wpos, cameraPosition);
  float alpha = smoothstep(0.0, 26.0, hp.y) * (1.0 - smoothstep(0.72, 1.0, rr));
  gl_FragColor = vec4(col, alpha);
}`

// ---------------------------------------------------------------------------------------------
// The northern storm wall. Local frame: (x, z, altitude) so "up" of the relief is the +z (south) axis.
// ---------------------------------------------------------------------------------------------
const WALL_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${FLASH_GLSL}
uniform float uZ;
uniform float uWidth;
uniform float uTopY;
varying vec3 vWp;

float envelope(vec2 p) {
  float nx = fbm2(p * 0.0005 + vec2(5.0, 1.0));
  float nn = vnoise2(p * 0.0016 + 3.0);
  float lat = 1.0 - smoothstep(uWidth * 0.36, uWidth * 0.5, abs(p.x) + (nx - 0.5) * 900.0);
  float bas = smoothstep(-60.0, 380.0, p.y + (nn - 0.5) * 240.0);
  float top = 1.0 - smoothstep(uTopY * 0.9, uTopY * 1.02, p.y + (nx - 0.5) * 240.0);
  return lat * bas * top;
}

float fieldH(vec2 p, int oct) {
  float E = envelope(p);
  if (E < 0.004) return -1e5;
  float b = 0.0, amp = 0.5, f = 0.00125, tot = 0.0;
  vec2 w = p * vec2(1.0, 0.6);
  for (int i = 0; i < 5; i++) {
    if (i >= oct) break;
    float n = vnoise2(w * f);
    float u = n * 2.0 - 1.0;
    b += amp * (sqrt(u * u + 0.05) - 0.2);
    tot += amp; amp *= 0.42; f *= 2.3; w += vec2(31.3, 17.9);
  }
  b /= tot;
  float tall = smoothstep(150.0, 1250.0, p.y);
  float bulge = 330.0 * pow(b, 1.35) * (0.25 + 0.75 * tall);
  float an = smoothstep(uTopY * 0.74, uTopY * 0.82, p.y) * (1.0 - smoothstep(uTopY * 0.9, uTopY * 0.98, p.y));
  float anvil = 260.0 * an * (0.6 + 0.8 * vnoise2(p * 0.0011 + 8.0));
  return uZ + (bulge + anvil) * E - 1000.0 * (1.0 - E);
}
${RELIEF_GLSL}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWp - ro);
  vec3 rl = vec3(ro.x, ro.z, ro.y);
  vec3 dl = vec3(rd.x, rd.z, rd.y);
  float yTop = uZ + 950.0, yBot = uZ - 1000.0;
  vec3 hp;
  if (!reliefMarch(rl, dl, yTop, yBot, 9000.0, false, hp)) discard;
  float dist = length(hp - rl);
  int oct = dist < 1200.0 ? 5 : 4;
  float eps = max(14.0, dist * 0.008);
  vec3 H3 = fieldH3(hp.xz, eps, oct);
  float h = H3.x, hx = H3.y, hz = H3.z;
  float a0 = h < -1e4 ? 0.0 : 1.0;
  vec3 nl = normalize(vec3(-(hx - h) / eps, 1.0, -(hz - h) / eps));
  vec3 nw = vec3(nl.x, nl.z, nl.y);
  vec3 wpos = vec3(hp.x, hp.z, hp.y);
  float Y = hp.z;
  vec3 L = normalize(uSunDir);
  vec3 Ll = vec3(L.x, L.z, L.y);
  float depthIn = clamp((hp.y - yBot) / 1400.0, 0.0, 1.0);

  // self shadow toward the sun
  float occ = 0.0;
  vec2 Lh = normalize(Ll.xz + 1e-5);
  float slope = Ll.y / max(length(Ll.xz), 0.2);
  for (int i = 0; i < uShadowN; i++) {
    float s = 80.0 * pow(2.4, float(i));
    float hh = fieldH(hp.xz + Lh * s, 3);
    occ = max(occ, smoothstep(-10.0, 90.0, hh - (hp.y + slope * s)) * (1.0 - 0.12 * float(i)));
  }
  float ndl = dot(nl, Ll);
  float wrap = clamp(ndl * 0.65 + 0.35, 0.0, 1.0);
  float hfrac = clamp(Y / uTopY, 0.0, 1.0);
  float crown = smoothstep(0.22, 0.78, hfrac);
  vec3 col = vec3(0.05, 0.045, 0.08) * (0.5 + 0.8 * crown);
  col += uSunColor * 0.12 * wrap * wrap * (1.0 - occ) * (0.12 + 0.88 * crown) * vec3(1.0, 0.92, 0.9);
  col += uSunColor * 0.05 * pow(1.0 - clamp(nl.y, 0.0, 1.0), 2.0) * (1.0 - occ) * crown;
  col += uSkyAmbient * 0.45 * (0.12 + 0.88 * crown) * (0.4 + 0.6 * depthIn);

  // internal lightning
  vec3 bolt = vec3(0.62, 0.76, 1.0);
  float glow = 0.0, haze = 0.0;
  for (int i = 0; i < uBoltN; i++) {
    vec3 fi = flashInfo(uTime * 0.9, float(i) * 3.0 + 31.0);
    vec2 fp = vec2((fi.y - 0.5) * uWidth * 0.62, 380.0 + fi.z * 1100.0);
    vec2 dd = hp.xz - fp;
    float d2 = dot(dd, dd);
    glow += fi.x * exp(-d2 / (2.0 * 280.0 * 280.0));
    haze += fi.x * exp(-d2 / (2.0 * 1100.0 * 1100.0));
  }
  float recess = 0.45 + 0.55 * (1.0 - depthIn);
  col += bolt * glow * 6.0 * recess;
  col += bolt * haze * 0.55 * (0.4 + occ);
  // constant restless glow deep in the thunderheads
  float tw = vnoise2(hp.xz * 0.004 + uTime * 0.3);
  col += bolt * 0.05 * smoothstep(0.55, 0.9, tw) * (1.0 - hfrac);
  col += vec3(0.5, 0.65, 1.0) * uFlash * 0.08;

  col = mix(col, atmosphere(col, wpos, cameraPosition), 0.3 + 0.7 * smoothstep(2500.0, 9000.0, dist));
  float alpha = smoothstep(0.0, 380.0, hp.y - yBot - 80.0) * a0;
  gl_FragColor = vec4(col, alpha);
}`

// ---------------------------------------------------------------------------------------------
// Small recharge storm clouds: dark swirling puff clusters that flicker with lightning.
// ---------------------------------------------------------------------------------------------
const SC_VERT = /* glsl */ `
attribute vec4 aPuff;   // xyz offset from the cloud centre, w radius
attribute vec4 aCloud;  // xyz centre, w cloud id
attribute float aSeed;
varying vec2 vUv;
varying vec3 vCenter;
varying float vSeed;
varying float vId;
varying float vRad;
varying float vOff;
varying vec3 vOffW;
varying float vWy;
uniform float uTime;
uniform float uSpin;
void main() {
  vec3 off = aPuff.xyz;
  float r = length(off.xz);
  float ang = uSpin * (uTime * (0.28 + 14.0 / (r + 22.0) * 0.08) + aCloud.w);
  float c = cos(ang), s = sin(ang);
  vec3 o2 = vec3(c * off.x - s * off.z, off.y, s * off.x + c * off.z);
  vec3 ctr = aCloud.xyz + o2;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vUv = position.xy;
  vCenter = ctr;
  vSeed = aSeed;
  vId = aCloud.w;
  vRad = aPuff.w;
  vOff = r;
  vOffW = o2;
  vec3 wp = ctr + (right * position.x + up * position.y) * aPuff.w * 1.2;
  vWy = wp.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`

const SC_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${FLASH_GLSL}
varying vec2 vUv;
varying vec3 vCenter;
varying float vSeed;
varying float vId;
varying float vRad;
varying float vOff;
varying vec3 vOffW;
varying float vWy;
uniform float uTower;
void main() {
  vec2 uv = vUv * 1.2;
  float r = length(uv);
  if (r > 1.2) discard;
  vec2 np = uv * 1.4 + vSeed * 17.0 + vec2(uTime * 0.06, 0.0);
  float n = fbm2(np);
  float n2 = fbm2(np * 2.3 + 4.0 - uTime * 0.05);
  float edge = r + (n - 0.5) * 0.85 + (n2 - 0.5) * 0.25;
  float d = smoothstep(1.0, uTower > 0.5 ? 0.78 : 0.45, edge);
  if (d < 0.01) discard;
  vec3 toCam = normalize(cameraPosition - vCenter);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 b = uv + (vec2(n, n2) - 0.5) * 0.3;
  float z = sqrt(max(1.0 - dot(b, b), 0.02));
  vec3 N = normalize(right * b.x + up * b.y + toCam * z);
  vec3 L = normalize(uSunDir);
  float lit = smoothstep(-0.3, 0.9, dot(N, L));
  vec3 dark = vec3(0.07, 0.065, 0.11) * (0.8 + 0.5 * n);
  vec3 col = dark + uSunColor * 0.09 * lit * lit * vec3(1.0, 0.8, 0.7) + uSkyAmbient * 0.08;
  if (uTower > 0.5) {
    float hl = smoothstep(350.0, 1600.0, vCenter.y);
    float core = smoothstep(0.7, 0.0, edge);
    vec3 base = mix(vec3(0.008, 0.008, 0.022), vec3(0.07, 0.056, 0.1), hl);
    float shadeK = mix(0.03, 1.0, hl * hl);
    col = base * (0.7 + 0.6 * n) + uSunColor * 0.3 * lit * lit * lit * shadeK * vec3(1.0, 0.76, 0.58) * (1.0 - 0.45 * core * (1.0 - lit));
    col += uSkyAmbient * 0.05 * (0.2 + 0.8 * hl) * lit;
    col += uSunColor * 0.06 * pow(1.0 - clamp(z, 0.0, 1.0), 2.0) * hl;
  }
  // lightning flicker lighting the whole cloud from within
  vec3 fi = flashInfo(uTime, vId * 1.31 + 3.0);
  vec3 fi2 = flashInfo(uTime, vId * 2.17 + 8.0);
  float local = hash11(vSeed * 91.0 + floor(uTime * 9.0) * 0.37);
  float fl = max(fi.x, fi2.x * 0.8);
  float zoneBias = 0.35 + 0.65 * smoothstep(0.0, 1.0, hash11(vSeed * 13.0 + floor(fi.y * 6.0)));
  vec3 bolt = vec3(0.62, 0.76, 1.0);
  col += bolt * fl * 2.6 * zoneBias * (0.35 + 0.65 * (1.0 - smoothstep(0.1, 0.9, edge)));
  col += bolt * 0.07 * local * (1.0 - smoothstep(0.0, 0.8, edge));
  col += vec3(0.5, 0.65, 1.0) * uFlash * 0.08;
  col = mix(col, atmosphere(col, vCenter, cameraPosition), uTower > 0.5 ? 0.3 : 1.0);
  float dc = distance(cameraPosition, vCenter);
  float fade = smoothstep(vRad * 0.2, vRad * 1.1, dc);
  if (uTower > 0.5) fade *= smoothstep(10.0, 140.0, vWy);
  gl_FragColor = vec4(col, d * 0.94 * fade);
}`

export async function build(ctx) {
  const rng = ctx.rng('storm')
  const V = ctx.layout.VIEWS
  const quad = new THREE.PlaneGeometry(2, 2)
  function mkPuffs(name, offs, ctrs, seeds, count, spin, tower) {
    const g = new THREE.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.getAttribute('position'))
    g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(offs, 4))
    g.setAttribute('aCloud', new THREE.InstancedBufferAttribute(ctrs, 4))
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    g.instanceCount = count
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uSpin: { value: spin }, uTower: { value: tower } },
      vertexShader: SC_VERT,
      fragmentShader: SC_FRAG,
      transparent: true,
      depthWrite: false,
    })
    const m = new THREE.Mesh(g, mat)
    m.name = name
    m.frustumCulled = false
    m.renderOrder = tower ? -7 : -4
    ctx.add(m)
  }

  // ---------------- Thor's vortex ----------------
  {
    const R = THOR_STORM.r
    const YT = 150
    const mk = (sgn) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...U,
          uC: { value: new THREE.Vector3(THOR_STORM.x, THOR_STORM.y, THOR_STORM.z) },
          uR: { value: R },
          uSgn: { value: sgn },
          uYT: { value: YT },
        },
        vertexShader: VORTEX_VERT,
        fragmentShader: VORTEX_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const g = new THREE.CircleGeometry(R * 3.2, 48)
      g.rotateX(-Math.PI / 2)
      const m = new THREE.Mesh(g, mat)
      m.position.set(THOR_STORM.x, THOR_STORM.y + sgn * YT, THOR_STORM.z)
      m.name = sgn > 0 ? 'ThorStormTop' : 'ThorStormUnder'
      m.renderOrder = -6
      m.frustumCulled = false
      ctx.add(m)
    }
    mk(1)
    mk(-1)
  }

  // ---------------- the northern storm wall ----------------
  {
    const W = STORM.width * 1.1, H = STORM.top * 1.15
    const g = new THREE.PlaneGeometry(W, H + 200)
    g.translate(0, (H - 200) / 2, 0)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...U,
        uZ: { value: STORM.z },
        uWidth: { value: STORM.width },
        uTopY: { value: STORM.top },
      },
      vertexShader: VORTEX_VERT,
      fragmentShader: WALL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const m = new THREE.Mesh(g, mat)
    m.position.set(STORM.x, 0, STORM.z + 950)
    m.name = 'StormWall'
    m.renderOrder = -8
    m.frustumCulled = false
    ctx.add(m)
  }

  // ---------------- small recharge storm clouds ----------------
  {
    const clouds = []
    const hall = LANDMARKS.bilskirnir
    const spots = [
      [-520, 620, -520, 58], [180, 700, -760, 66], [640, 560, -520, 52], [880, 640, 120, 62],
      [700, 760, 620, 56], [-120, 520, 880, 60], [-760, 700, 520, 68], [-900, 560, -120, 50],
      [260, 800, 360, 45],
    ]
    for (const s of spots) {
      if (Math.hypot(s[0] - hall.x, s[2] - hall.z) < 160) continue
      clouds.push(s)
    }
    const per = 26
    const offs = new Float32Array(clouds.length * per * 4)
    const ctrs = new Float32Array(clouds.length * per * 4)
    const seeds = new Float32Array(clouds.length * per)
    let k = 0
    for (let ci = 0; ci < clouds.length; ci++) {
      const [cx, cy, cz, cr] = clouds[ci]
      ctx.pois.push({ type: 'storm-cloud', x: cx, y: cy, z: cz, r: cr })
      for (let i = 0; i < per; i++) {
        // spiral arms of a flattened swirl; denser and taller toward the middle
        const arm = i % 3
        const t = (i / per)
        const rad = Math.pow(t, 0.75) * cr * 0.85
        const ang = arm * (Math.PI * 2 / 3) + t * 5.0 + rng.range(-0.25, 0.25)
        const ox = Math.cos(ang) * rad, oz = Math.sin(ang) * rad
        const oy = rng.gauss() * cr * 0.09 + (1 - t) * cr * 0.14
        const pr = cr * (0.2 + 0.26 * (1 - t) + 0.08 * rng.next())
        offs.set([ox, oy, oz, pr], k * 4)
        ctrs.set([cx, cy, cz, ci * 1.7], k * 4)
        seeds[k] = rng.next()
        k++
      }
    }
    mkPuffs('StormClouds', offs, ctrs, seeds, k, 1, 0)
  }

  // ---------------- cumulonimbus towers in front of the wall ----------------
  {
    const list = []
    const NT = 17
    for (let t = 0; t < NT; t++) {
      const tx = ((t + rng.range(-0.3, 0.3)) / (NT - 1) - 0.5) * STORM.width * 0.82
      const edge = 1 - Math.pow(Math.abs(tx) / (STORM.width * 0.41), 3) * 0.55
      const topY = (800 + rng.next() * 750) * edge + 250
      const baseR = rng.range(240, 380)
      const tz = STORM.z + rng.range(120, 480)
      const n = 11
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1)
        const y = 180 + f * (topY - 180) + rng.gauss() * 40
        const bulb = 0.75 + 0.5 * Math.sin(Math.min(1, f * 1.3) * Math.PI * 0.8)
        const r = baseR * bulb * (0.7 + 0.5 * rng.next()) * (1 - 0.25 * f)
        const ox = rng.gauss() * baseR * 0.55, oz = rng.gauss() * baseR * 0.45
        list.push([tx + ox, y, tz + oz, r, rng.next(), t])
      }
      // cauliflower crown
      for (let i = 0; i < 4; i++) list.push([tx + rng.gauss() * baseR * 0.6, topY + rng.range(0, 140), tz + rng.gauss() * baseR * 0.4, baseR * rng.range(0.55, 0.9), rng.next(), t])
    }
    // the anvil: a wide flat sheet of puffs spreading toward the city
    for (let i = 0; i < 46; i++) {
      const ax = (rng.next() - 0.5) * STORM.width * 0.7
      list.push([ax, STORM.top * rng.range(0.88, 0.97), STORM.z + rng.range(250, 900), rng.range(260, 420), rng.next(), 40 + i % 7])
    }
    // dark ragged base
    for (let i = 0; i < 40; i++) {
      const bx = (rng.next() - 0.5) * STORM.width * 0.8
      list.push([bx, rng.range(90, 300), STORM.z + rng.range(200, 600), rng.range(220, 360), rng.next(), 60 + i % 5])
    }
    list.sort((a, b) => a[2] - b[2]) // far to near for alpha blending
    const offs = new Float32Array(list.length * 4), ctrs = new Float32Array(list.length * 4), seeds = new Float32Array(list.length)
    list.forEach((p, i) => {
      offs.set([0, 0, 0, p[3]], i * 4)
      ctrs.set([p[0], p[1], p[2], p[5] * 1.7], i * 4)
      seeds[i] = p[4]
    })
    mkPuffs('StormTowers', offs, ctrs, seeds, list.length, 0, 1)
  }

  V.stormWall = [[200, 420, 200], [0, 800, -3300]]
  V.stormNear = [[-300, 420, -1500], [0, 800, -3300]]
  V.stormMid = [[60, 420, -800], [0, 700, -3300]]
  V.stormVortex = [[250, 330, 40], [430, 640, 210]]
}
