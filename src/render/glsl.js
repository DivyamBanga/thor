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

// Surface detail. kind ids match KIND in materials.js. Baked texture arrays (textures.js) carry the micro
// detail of the stone/wood/rock/... families; procedural noise keeps the macro variation (weathering,
// lichen, dry turf) and the pure-procedural kinds (runes, snow, shields, leaves).
export const SURFACE_GLSL = /* glsl */ `
struct SurfaceOut { vec3 color; float height; float rough; float metal; float glow; float tao; vec3 dn; };

uniform sampler2DArray uTexA; // rgb = luminance, roughness, cavity AO; a = height
uniform sampler2DArray uTexB; // rg = tangent normal slopes

// texture layer per kind (-1: procedural only) and the world size in metres one tile covers
float texLayer(int kind) {
  if (kind == 1) return 0.0;
  if (kind == 7) return 1.0;
  if (kind == 2 || kind == 14) return 2.0;
  if (kind == 5) return 3.0;
  if (kind == 13) return 4.0;
  if (kind == 6) return 5.0;
  if (kind == 15) return 6.0;
  if (kind == 3 || kind == 4) return 7.0;
  if (kind == 8) return 8.0;
  return -1.0;
}
float texTile(float l) {
  return l < 0.5 ? 4.8 : l < 1.5 ? 7.0 : l < 2.5 ? 2.0 : l < 3.5 ? 2.4 : l < 4.5 ? 2.0 : l < 5.5 ? 4.0 : l < 6.5 ? 4.8 : l < 7.5 ? 1.5 : 0.8;
}

// Samples one projection. uv in tiles, d1/d2 its screen derivatives.
void texProj(vec2 uv, vec2 d1, vec2 d2, float layer, out vec4 a, out vec2 t) {
  vec3 c = vec3(uv, layer);
  a = textureGrad(uTexA, c, d1, d2);
  t = (textureGrad(uTexB, c, d1, d2).rg - 0.5) * 4.0;
}

// Local-frame triplanar (or slope-unfolded) lookup. yawq = frame yaw in quarter turns.
// Returns a = (lum, rough, ao, height) and dn = world-space normal perturbation.
void sampleSurface(float layer, vec3 wp, vec3 dpx, vec3 dpy, vec3 wn, float yawq, bool slope, out vec4 a, out vec3 dn) {
  float tile = texTile(layer);
  float it = 1.0 / tile;
  float ang = yawq * 1.5707963;
  float cy = cos(ang), sy = sin(ang);
  mat2 R = mat2(cy, sy, -sy, cy); // local = R * world.xz  (lx = x cy - z sy, lz = x sy + z cy)
  vec2 pxz = R * wp.xz; vec2 dxz1 = R * dpx.xz; vec2 dxz2 = R * dpy.xz;
  vec2 nxz = R * wn.xz;
  vec3 ln = vec3(nxz.x, wn.y, nxz.y);
  float s = length(wn.xz);
  a = vec4(0.5, 0.8, 1.0, 0.5); dn = vec3(0.0);
  if (slope && s > 0.25) {
    // unfold a roof pitch: u along the eave, v up the slope (metres along the surface)
    vec2 hd = vec2(-wn.z, wn.x) / s;
    vec2 uv = vec2(dot(wp.xz, hd), wp.y / s) * it;
    vec2 g1 = vec2(dot(dpx.xz, hd), dpx.y / s) * it;
    vec2 g2 = vec2(dot(dpy.xz, hd), dpy.y / s) * it;
    vec2 t;
    texProj(uv, g1, g2, layer, a, t);
    vec3 up = normalize(vec3(0.0, 1.0, 0.0) - wn * wn.y);
    dn = t.x * vec3(hd.x, 0.0, hd.y) + t.y * up;
    return;
  }
  vec3 w = abs(ln);
  w = pow(w / max(w.x, max(w.y, w.z)), vec3(10.0));
  w /= (w.x + w.y + w.z);
  vec4 acc = vec4(0.0); vec3 dnl = vec3(0.0); vec2 t; vec4 ta;
  // projections: X face -> (z, y); Y face -> (x, z); Z face -> (x, y)   [local axes]
  if (w.x > 0.02) {
    texProj(vec2(pxz.y, wp.y) * it, vec2(dxz1.y, dpx.y) * it, vec2(dxz2.y, dpy.y) * it, layer, ta, t);
    acc += ta * w.x; dnl += w.x * vec3(0.0, t.y, t.x);
  }
  if (w.y > 0.02) {
    texProj(vec2(pxz.x, pxz.y) * it, vec2(dxz1.x, dxz1.y) * it, vec2(dxz2.x, dxz2.y) * it, layer, ta, t);
    acc += ta * w.y; dnl += w.y * vec3(t.x, 0.0, t.y);
  }
  if (w.z > 0.02) {
    texProj(vec2(pxz.x, wp.y) * it, vec2(dxz1.x, dpx.y) * it, vec2(dxz2.x, dpy.y) * it, layer, ta, t);
    acc += ta * w.z; dnl += w.z * vec3(t.x, t.y, 0.0);
  }
  a = acc / max(w.x * step(0.02, w.x) + w.y * step(0.02, w.y) + w.z * step(0.02, w.z), 1e-3);
  dnl /= max(w.x * step(0.02, w.x) + w.y * step(0.02, w.y) + w.z * step(0.02, w.z), 1e-3);
  // local (x, y, z) -> world: x' = lx cy + lz sy ; z' = -lx sy + lz cy
  dn = vec3(dnl.x * cy + dnl.z * sy, dnl.y, -dnl.x * sy + dnl.z * cy);
}

SurfaceOut surfaceDetail(int kind, vec3 wp, vec3 wn, vec3 base, float rough, float lod, float yawq) {
  SurfaceOut o; o.color = base; o.height = 0.0; o.rough = rough; o.metal = 0.0; o.glow = 0.0; o.tao = 1.0; o.dn = vec3(0.0);
  vec3 an = abs(wn);
  float detail = (1.0 - lod) * uDetail;
  float n1 = vnoise3(wp * 0.35);
  float n2 = vnoise3(wp * 2.1 + 7.0);
  // broad colour variation everywhere (cheap, never aliases)
  o.color *= 0.9 + 0.2 * n1;

  float layer = texLayer(kind);
  vec4 T = vec4(0.5, 0.8, 1.0, 0.5);
  vec3 dn = vec3(0.0);
  vec3 dpx = dFdx(wp), dpy = dFdy(wp); // uniform control flow: taken for every pixel, textured or not
  if (layer > -0.5) sampleSurface(layer, wp, dpx, dpy, wn, yawq, kind == 5 || kind == 13, T, dn);
  float lum = mix(1.0, T.r * 2.3, 0.92);
  float tex = (layer > -0.5) ? 1.0 : 0.0;
  o.tao = mix(1.0, min(T.b * 1.12, 1.0), tex * 0.9);
  o.dn = dn * (1.0 - lod) * uDetail;

  // one extra fbm for the broad-patch kinds
  float nf = (kind == 6 || kind == 7 || kind == 15) ? fbm3((kind == 6) ? wp * vec3(0.06, 0.2, 0.06) : (kind == 7) ? wp * 0.03 : wp * 0.25) : 0.5;

  if (kind == 1) { // STONE ashlar / flagstones
    o.color *= lum * (0.92 + 0.16 * n2);
    // moss and lichen settle in the recesses of weathered, sunless stone
    float moss = smoothstep(0.45, 0.25, T.a) * smoothstep(0.55, 0.85, n1) * smoothstep(-0.2, 0.6, wn.y + 0.3);
    o.color = mix(o.color, o.color * vec3(0.78, 1.02, 0.62), moss * 0.55);
    o.rough = clamp(rough + (T.g - 0.8) * 0.6, 0.0, 1.0);
  } else if (kind == 2) { // WOOD boards
    o.color *= lum;
    o.rough = clamp(rough + (T.g - 0.8) * 0.8, 0.1, 1.0);
  } else if (kind == 3) { // GOLD
    o.color *= lum * (0.94 + 0.12 * n2);
    o.rough = clamp(rough * (0.5 + T.g), 0.08, 0.7);
    o.metal = 1.0;
  } else if (kind == 4) { // IRON
    o.color *= lum * (0.85 + 0.25 * n2);
    o.rough = clamp(rough * (0.6 + T.g * 0.8), 0.1, 0.95);
    o.metal = 0.85;
  } else if (kind == 5) { // SHINGLES
    o.color *= lum;
    o.rough = clamp(rough + (T.g - 0.8) * 0.6, 0.2, 1.0);
  } else if (kind == 6) { // TURF / GRASS
    vec3 dry = o.color * vec3(1.45, 1.2, 0.62);
    o.color = mix(o.color, dry, smoothstep(0.42, 0.75, nf));
    o.color *= lum * (0.85 + 0.3 * n2);
    o.rough = clamp(rough + (T.g - 0.86) * 0.5, 0.5, 1.0);
  } else if (kind == 7) { // ROCK cliffs with strata
    float warp = nf * 14.0;
    float strata = sin((wp.y + warp) * 0.55) * 0.5 + 0.5;
    float lichen = smoothstep(0.6, 0.85, n1) * smoothstep(0.2, 0.8, wn.y + 0.4);
    o.color *= lum * mix(0.82, 1.1, strata) * (0.9 + 0.2 * n2);
    o.color = mix(o.color, o.color * vec3(0.95, 1.1, 0.7), lichen * 0.6);
    o.rough = clamp(rough + (T.g - 0.88) * 0.5, 0.5, 1.0);
  } else if (kind == 8) { // CLOTH
    o.color *= lum;
    o.rough = clamp(rough + (T.g - 0.85) * 0.5, 0.3, 1.0);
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
    o.color *= lum * (0.9 + 0.2 * n2);
    o.rough = clamp(rough + (T.g - 0.92) * 0.5, 0.6, 1.0);
  } else if (kind == 14) { // PAINTED wood/stone (runestone paint, banners)
    o.color *= mix(1.0, lum, 0.55) * (0.95 + 0.08 * n2);
    o.dn *= 0.5;
  } else if (kind == 15) { // MARBLE / pale stone
    o.color *= lum * (0.96 + 0.06 * n2);
    o.rough = clamp(rough + (T.g - 0.4) * 0.6, 0.1, 1.0);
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
