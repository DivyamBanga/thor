// Shared GLSL: noise, the dusk sky model, aerial perspective and procedural surfaces.
// Every world shader composes these strings so the sky, fog and materials always agree.

export const UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHorizonFar;
uniform vec3 uGround;
uniform vec3 uSkyAmbient;
uniform float uFogDensity;
uniform float uFogHeight;
uniform vec2 uWind;
uniform float uFlash;
uniform vec3 uFlashPos;
uniform float uGlowScale;
uniform float uNight;
uniform float uAurora;
uniform float uDetail;
uniform float uStormPower;
`

export const NOISE_GLSL = /* glsl */ `
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1, 0)), c = hash12(i + vec2(0, 1)), d = hash12(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i), n100 = hash13(i + vec3(1, 0, 0)), n010 = hash13(i + vec3(0, 1, 0)), n110 = hash13(i + vec3(1, 1, 0));
  float n001 = hash13(i + vec3(0, 0, 1)), n101 = hash13(i + vec3(1, 0, 1)), n011 = hash13(i + vec3(0, 1, 1)), n111 = hash13(i + vec3(1, 1, 1));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
float fbm2(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise2(p); p = p * 2.03 + 17.17; a *= 0.5; } return s; }
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise3(p); p = p * 2.03 + 17.17; a *= 0.5; } return s; }
`

// The analytic dusk sky. skyColor() is also used for fog so distant stone melts into the sky.
export const SKY_GLSL = /* glsl */ `
vec3 skyGradient(vec3 dir) {
  float y = dir.y;
  vec2 fdir = dir.xz; float fl = length(fdir);
  vec2 sunFlat = normalize(uSunDir.xz + 1e-5);
  float az = fl > 1e-4 ? dot(fdir / fl, sunFlat) : 0.0;
  float toward = smoothstep(-0.45, 1.0, az);
  vec3 horizon = mix(uHorizonFar, uHorizon, toward * toward);
  float t = pow(clamp(y, 0.0, 1.0), 0.5);
  vec3 col = mix(horizon, uZenith, smoothstep(0.0, 0.85, t));
  // warm band hugging the horizon, strongest toward the sun
  col += uHorizon * (0.28 + 0.72 * toward) * 0.45 * exp(-max(y, 0.0) * 9.0);
  // below the horizon the view meets the cloud sea glow
  col = mix(col, mix(uGround, horizon * 0.8, 0.35 * toward), smoothstep(0.02, -0.3, y));
  return col;
}
vec3 skyColor(vec3 dir) {
  vec3 col = skyGradient(dir);
  float g = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(g, 6.0) * 0.12 + pow(g, 48.0) * 0.32 + pow(g, 600.0) * 1.2) * (1.0 - 0.6 * uNight);
  return col;
}
// Aerial perspective: exponential height fog integrated along the view ray, coloured by the sky.
vec3 atmosphere(vec3 col, vec3 wp, vec3 cam) {
  vec3 v = wp - cam;
  float d = length(v);
  vec3 dir = v / max(d, 1e-3);
  float H = uFogHeight;
  float h0 = cam.y, h1 = wp.y;
  float dh = h1 - h0;
  float e0 = exp(-max(h0, -200.0) / H);
  float avg = abs(dh) < 0.5 ? e0 : (e0 - exp(-max(h1, -200.0) / H)) * H / dh;
  float od = uFogDensity * d * avg;
  float fog = 1.0 - exp(-od);
  vec3 fdir = normalize(vec3(dir.x, max(dir.y, -0.05) * 0.5 + 0.015, dir.z));
  vec3 fcol = skyGradient(fdir);
  float s = max(dot(dir, uSunDir), 0.0);
  fcol += uSunColor * (pow(s, 5.0) * 0.18 + pow(s, 30.0) * 0.25) * (1.0 - 0.7 * uNight);
  // lightning lights the air around the strike
  fcol += vec3(0.6, 0.75, 1.0) * uFlash * 0.35;
  return mix(col, fcol, clamp(fog, 0.0, 1.0));
}
`

// Procedural surfaces. kind ids match KIND in materials.js.
// Writes albedo multipliers, a bump height and roughness/metal tweaks, fading detail with screen size.
export const SURFACE_GLSL = /* glsl */ `
struct SurfaceOut { vec3 color; float height; float rough; float metal; float glow; };

vec2 pagePlane(vec3 p, vec3 an) {
  return (an.y > max(an.x, an.z)) ? p.xz : (an.z > an.x ? p.xy : p.zy);
}

SurfaceOut surfaceDetail(int kind, vec3 wp, vec3 wn, vec3 base, float rough, float lod) {
  SurfaceOut o; o.color = base; o.height = 0.0; o.rough = rough; o.metal = 0.0; o.glow = 0.0;
  vec3 an = abs(wn);
  vec2 page = pagePlane(wp, an);
  float detail = (1.0 - lod) * uDetail;
  float n1 = vnoise3(wp * 0.35);
  float n2 = vnoise3(wp * 2.1 + 7.0);
  // broad colour variation everywhere (cheap, never aliases)
  o.color *= 0.9 + 0.2 * n1;

  // One extra value-noise sample (nv) and one fbm (nf) per pixel, with per-kind coordinates chosen
  // first. Inlining a separate noise in every branch made this shader ~3x larger: slow to compile
  // (seconds on D3D) and, when the compiler flattens branches, slow to run.
  float wu = (an.y > 0.6) ? wp.x : page.x;
  float bid = floor(wu / 0.46);
  vec3 qv = wp * 5.0; // GOLD hammering
  vec3 qf = wp * 0.12;
  if (kind == 2) qv = vec3(wu * 9.0, wp.y * 0.6, wp.z * 9.0 + bid * 3.1);
  else if (kind == 7) { qv = wp * vec3(0.5, 0.12, 0.5); qf = wp * 0.03; }
  else if (kind == 13) qv = vec3(wp.x * 2.0, wp.y * 18.0, wp.z * 2.0);
  else if (kind == 6) qf = wp * vec3(0.06, 0.2, 0.06);
  else if (kind == 15) qf = wp * 0.25;
  float nv = vnoise3(qv);
  float nf = (kind == 6 || kind == 7 || kind == 15) ? fbm3(qf) : 0.5;

  if (kind == 1) { // STONE ashlar / flagstones
    vec2 b = page / vec2(2.6, 1.15);
    float row = floor(b.y);
    b.x += fract(row * 0.618) ;
    vec2 id = floor(b); vec2 f = fract(b);
    float e = min(min(f.x, 1.0 - f.x) * 2.6, min(f.y, 1.0 - f.y) * 1.15);
    float mortar = 1.0 - smoothstep(0.025, 0.075, e);
    float tone = hash12(id);
    vec3 c = o.color * mix(0.78, 1.14, tone) * mix(1.0, 0.6, mortar * detail);
    c *= 0.92 + 0.16 * n2;
    o.color = mix(o.color, c, max(detail, 0.35));
    o.height = (1.0 - mortar) * 0.6 + n2 * 0.25;
    o.rough = clamp(rough + 0.1 * mortar, 0.0, 1.0);
  } else if (kind == 2) { // WOOD boards (vertical on walls, along x on floors)
    float f = fract(wu / 0.46);
    float seam = 1.0 - smoothstep(0.03, 0.09, min(f, 1.0 - f));
    float grain = nv;
    vec3 c = o.color * (0.78 + 0.38 * hash11(bid + 3.0)) * (0.85 + 0.3 * grain) * mix(1.0, 0.55, seam * detail);
    o.color = mix(o.color, c, max(detail, 0.45));
    o.height = (1.0 - seam) * 0.5 + grain * 0.2;
  } else if (kind == 3) { // GOLD
    float hammer = nv;
    o.color *= 0.92 + 0.16 * hammer;
    o.height = hammer * 0.35 * detail;
    o.rough = clamp(rough - 0.06 + 0.18 * n2, 0.08, 0.7);
    o.metal = 1.0;
  } else if (kind == 4) { // IRON
    o.color *= 0.85 + 0.25 * n2;
    o.height = n2 * 0.3 * detail;
    o.metal = 0.85;
  } else if (kind == 5) { // SHINGLES (scalloped wooden roof tiles)
    vec2 hd = normalize(vec2(-wn.z, wn.x) + 1e-5);
    float h = dot(wp.xz, hd);
    float rowH = 0.42;
    float row = floor(wp.y / rowH);
    vec2 f = vec2(fract(h / 0.62 + 0.5 * mod(row, 2.0)), fract(wp.y / rowH));
    float scal = length((f - vec2(0.5, 0.0)) * vec2(1.0, 0.72));
    float edge = smoothstep(0.42, 0.5, scal);
    float id = hash12(vec2(floor(h / 0.62 + 0.5 * mod(row, 2.0)), row));
    vec3 c = o.color * (0.75 + 0.45 * id) * mix(1.0, 0.45, edge * detail) * (0.92 + 0.16 * f.y);
    o.color = mix(o.color, c, max(detail, 0.4));
    o.height = f.y * (1.0 - edge) * 0.8;
  } else if (kind == 6) { // TURF / GRASS
    float patchy = nf;
    vec3 dry = o.color * vec3(1.45, 1.2, 0.62);
    o.color = mix(o.color, dry, smoothstep(0.42, 0.75, patchy));
    o.color *= 0.85 + 0.3 * n2;
    o.height = n2 * 0.3 * detail;
  } else if (kind == 7) { // ROCK cliffs with strata
    float warp = nf * 14.0;
    float strata = sin((wp.y + warp) * 0.55) * 0.5 + 0.5;
    float crack = smoothstep(0.62, 0.9, nv);
    float lichen = smoothstep(0.6, 0.85, n1) * smoothstep(0.2, 0.8, wn.y + 0.4);
    o.color *= mix(0.78, 1.12, strata) * (0.86 + 0.28 * n2);
    o.color = mix(o.color, o.color * vec3(0.95, 1.1, 0.7), lichen * 0.6);
    o.color *= 1.0 - 0.45 * crack * detail;
    o.height = (strata * 0.6 + n2 * 0.4 - crack) * mix(0.35, 1.0, detail);
  } else if (kind == 8) { // CLOTH
    vec2 w = page * 22.0;
    float weave = (sin(w.x) * sin(w.y)) * 0.5 + 0.5;
    o.color *= 0.9 + 0.12 * weave * detail;
    o.height = weave * 0.15 * detail;
  } else if (kind == 9) { // RUNE glow (carved, pulsing light)
    float pulse = 0.75 + 0.25 * sin(uTime * 2.2 + dot(wp, vec3(0.13, 0.07, 0.11)));
    o.glow = pulse * (0.6 + 1.4 * uStormPower);
  } else if (kind == 10) { // SNOW
    o.color = mix(o.color, vec3(1.0), 0.2) * (0.94 + 0.08 * n2);
    o.rough = 0.65;
    o.height = n2 * 0.2 * detail;
  } else if (kind == 11) { // SHIELD roof (overlapping round gold shields with bosses)
    vec2 hd = normalize(vec2(-wn.z, wn.x) + 1e-5);
    float h = dot(wp.xz, hd);
    float rowH = 1.05;
    float row = floor(wp.y / rowH);
    float sx = h / 1.7 + 0.5 * mod(row, 2.0);
    vec2 cell = vec2(fract(sx), fract(wp.y / rowH));
    vec2 q = (cell - vec2(0.5, 0.62)) * vec2(1.7, rowH * 1.25);
    float r = length(q);
    float rim = smoothstep(0.66, 0.72, r) * (1.0 - smoothstep(0.78, 0.84, r));
    float boss = 1.0 - smoothstep(0.08, 0.16, r);
    float id = hash12(vec2(floor(sx), row));
    vec3 tint = mix(vec3(1.0, 0.85, 0.55), vec3(1.0, 0.7, 0.35), id);
    o.color *= tint * (0.82 + 0.3 * id);
    o.color *= mix(1.0, 0.6, rim * detail);
    o.height = (boss * 0.8 + (1.0 - smoothstep(0.0, 0.7, r)) * 0.4 - rim * 0.3) * mix(0.4, 1.0, detail);
    o.rough = clamp(rough + 0.12 * id - 0.06, 0.12, 0.6);
    o.metal = 1.0;
  } else if (kind == 12) { // LEAF
    o.color *= 0.8 + 0.4 * n2;
    o.height = n2 * 0.2;
  } else if (kind == 13) { // THATCH
    float strand = nv;
    o.color *= 0.8 + 0.35 * strand;
    o.height = strand * 0.5 * detail;
  } else if (kind == 14) { // PAINTED wood/stone (runestone paint, banners)
    o.color *= 0.95 + 0.08 * n2;
  } else if (kind == 15) { // MARBLE / pale stone
    float vein = smoothstep(0.48, 0.5, abs(nf - 0.5) + 0.48);
    o.color *= 0.95 + 0.06 * n2 - 0.12 * vein * detail;
    o.rough = clamp(rough - 0.15, 0.1, 1.0);
  }
  return o;
}

vec3 bumpNormal(vec3 surfPos, vec3 surfNorm, float height, float scale, float faceDir) {
  // derivatives first (uniform control flow), then guard degenerate pixels against NaN
  vec2 dHdxy = vec2(dFdx(height), dFdy(height)) * scale;
  vec3 dx = dFdx(surfPos), dy = dFdy(surfPos);
  float lx = dot(dx, dx), ly = dot(dy, dy);
  if (lx < 1e-24 || ly < 1e-24) return surfNorm;
  vec3 vSigmaX = dx * inversesqrt(lx);
  vec3 vSigmaY = dy * inversesqrt(ly);
  vec3 R1 = cross(vSigmaY, surfNorm);
  vec3 R2 = cross(surfNorm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  vec3 n = abs(fDet) * surfNorm - vGrad;
  float ln = dot(n, n);
  return ln > 1e-24 ? n * inversesqrt(ln) : surfNorm;
}
`
