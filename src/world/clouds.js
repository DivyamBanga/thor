// The cloud sea (an endless ocean of billowing, sun-lit cloud at y ~ 0), drifting cumulus puffs
// and wisps that hug the island cliffs. Everything here is custom shader work with no collision.
//
// The sea is a flat camera-following disc whose fragment shader sphere-traces a billow heightfield
// (parallax + normals-from-noise + self shadowing toward the sun) so it reads as thick volumetric cloud.
// RELIEF_GLSL (heightfield marcher) is exported so storm.js can reuse it for the storm wall.
import * as THREE from 'three'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { islandRadius, ISLES, STORM, BIFROST } from './layout.js'

export const SEA_TOP = 34
export const SEA_BOT = -78

// Heightfield ray marcher. The including shader must define `float fieldH(vec2 p, int oct)` (height
// in the local frame, local y is the "up" axis of the relief).
export const RELIEF_GLSL = /* glsl */ `
uniform int uMarchN;
uniform int uRefineN;
uniform int uShadowN;
uniform int uBoltN;
uniform int uNormN;
// Coarse steps until the ray dips below the heightfield, then bisection, all in ONE loop with one
// fieldH call site: D3D's compiler inlines every call site, so this keeps compile times short.
bool reliefMarch(vec3 ro, vec3 rd, float yTop, float yBot, float maxLen, bool solid, out vec3 hp) {
  hp = ro;
  if (rd.y > -0.0004) return false;
  float tTop = (yTop - ro.y) / rd.y;
  float tBot = (yBot - ro.y) / rd.y;
  float t0 = max(tTop, 0.0);
  float t1 = min(tBot, t0 + maxLen);
  if (t1 <= t0) return false;
  float dt = (t1 - t0) / float(uMarchN);
  float a = t0, b = t0, t = t0;
  bool hit = false;
  int left = uRefineN;
  for (int i = 0; i <= uMarchN + uRefineN; i++) {
    vec3 p = ro + rd * t;
    bool below = p.y < fieldH(p.xz, 3);
    if (!hit) {
      if (below) {
        if (i == 0) { hp = p; return true; }
        hit = true;
        b = t;
      } else {
        a = t;
        if (i >= uMarchN) break;
        t = t0 + dt * float(i + 1);
        continue;
      }
    } else {
      if (below) b = t; else a = t;
      left--;
      if (left <= 0) break;
    }
    t = 0.5 * (a + b);
  }
  if (!hit) { hp = ro + rd * t1; return solid; }
  hp = ro + rd * b;
  return true;
}
// the height at p and at p + (eps, 0) / (0, eps), for normals (one fieldH call site)
vec3 fieldH3(vec2 p, float eps, int oct) {
  vec3 r = vec3(0.0);
  for (int k = 0; k < uNormN; k++) {
    vec2 o = k == 1 ? vec2(eps, 0.0) : (k == 2 ? vec2(0.0, eps) : vec2(0.0));
    float v = fieldH(p + o, oct);
    if (k == 0) r.x = v; else if (k == 1) r.y = v; else r.z = v;
  }
  return r;
}
`


const SEA_VERT = /* glsl */ `
varying vec3 vWp;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

const SEA_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
uniform float uTop;
uniform float uBot;
uniform mat4 uPV; // projection * view of the camera drawing this frame
varying vec3 vWp;

float fieldH(vec2 p, int oct) {
  vec2 q = p + uWind * uTime * 3.5;
  float sw = fbm2(q * 0.00026 + 3.0);
  float cover = smoothstep(0.26, 0.62, sw);
  float b = 0.0, amp = 0.5, f = 0.0011, tot = 0.0;
  vec2 w = q;
  for (int i = 0; i < 5; i++) {
    if (i >= oct) break;
    float n = vnoise2(w * f);
    float u = n * 2.0 - 1.0;
    b += amp * (sqrt(u * u + 0.04) - 0.15);
    tot += amp; amp *= 0.42; f *= 2.35;
    w += vec2(37.1, 11.3);
  }
  b /= tot;
  // broad mounds and canyons give the sea large-scale structure
  float mound = vnoise2(q * 0.00052 + 9.0);
  b *= 0.55 + 0.95 * mound;
  float h01 = mix(0.1, 1.0, cover) * (0.06 + 1.3 * pow(b, 1.75));
  return uBot + (uTop - uBot) * clamp(h01, 0.0, 1.0);
}
${RELIEF_GLSL}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWp - ro);
  float dist = length(vWp - ro);
  vec3 L = normalize(uSunDir);
  vec3 col;
  vec3 hp = vWp;
  if (!gl_FrontFacing) {
    // inside / below the cloud deck: a dim purple ceiling
    float n = fbm2(vWp.xz * 0.004 + uTime * 0.01);
    vec3 under = mix(uGround * 0.5, uSkyAmbient * 1.4, n) * 0.8;
    under += uSunColor * 0.03 * pow(max(dot(rd, L), 0.0), 3.0);
    col = atmosphere(under, vWp, cameraPosition);
    gl_FragColor = vec4(col, 1.0);
    gl_FragDepth = gl_FragCoord.z;
    return;
  }
  // the last stretch to the horizon is pure haze: skip the march entirely
  if (dist > 20500.0) {
    gl_FragColor = vec4(skyGradient(normalize(vec3(rd.x, max(rd.y, -0.05) * 0.5 + 0.015, rd.z))), 1.0);
    gl_FragDepth = gl_FragCoord.z;
    return;
  }
  float maxLen = 2600.0;
  bool ok = reliefMarch(ro, rd, uTop, uBot, maxLen, true, hp);
  // a grazing ray (camera skimming the cloud tops) gets no march: shade and depth-test the flat deck
  // point, never the camera position (whose depth is undefined)
  if (!ok) hp = vWp;
  int oct = dist < 1800.0 ? 5 : (dist < 6000.0 ? 4 : 3);
  float eps = max(4.0, dist * 0.0035);
  vec3 H3 = fieldH3(hp.xz, eps, oct);
  float h = H3.x, hx = H3.y, hz = H3.z;
  float calm = 1.0 - 0.75 * smoothstep(3500.0, 14000.0, dist);
  vec3 n = normalize(vec3(-(hx - h) / eps * calm * 1.5, 1.0, -(hz - h) / eps * calm * 1.5)); // steeper = more relief contrast
  float hFrac = clamp((hp.y - uBot) / (uTop - uBot), 0.0, 1.0);

  // self shadowing toward the low sun
  float occ = 0.0;
  vec2 Lh = normalize(L.xz + 1e-5);
  for (int i = 0; i < uShadowN; i++) {
    float s = 35.0 * pow(2.45, float(i));
    if (i >= 2 && dist > 9000.0) break; // far shadows vanish in the haze anyway
    float hh = fieldH(hp.xz + Lh * s, 3);
    float rise = hp.y + L.y / max(length(L.xz), 0.2) * s;
    occ = max(occ, smoothstep(-4.0, 30.0, hh - rise) * (1.0 - 0.18 * float(i)));
  }
  float ndl = dot(n, L);
  float wrap = clamp(ndl * 0.9 + 0.1, 0.0, 1.0);
  vec3 albedo = vec3(0.92, 0.9, 0.96);
  // storm shade toward the northern wall
  float stormShade = smoothstep(-900.0, -3000.0, hp.z);
  float lightK = 1.0 - 0.8 * stormShade;
  vec3 direct = uSunColor * (0.5 * wrap * wrap) * (1.0 - occ) * lightK;
  // forward scattering: crests and slopes glow when looking toward the sun, plus a broad sun glow
  float toL = max(dot(rd, L), 0.0);
  float fwd = pow(toL, 5.0);
  float crest = smoothstep(0.3, 0.95, hFrac);
  direct += uSunColor * (0.32 * fwd * (0.25 + 0.75 * (1.0 - n.y) + 0.6 * crest) + 0.07 * toL * toL * (0.4 + crest)) * (1.0 - occ) * lightK;
  // gold rim on sun-facing slopes at dusk and dawn
  float rim = pow(1.0 - n.y, 1.4) * smoothstep(-0.1, 0.7, ndl) * (1.0 - occ) * lightK;
  direct += uSunColor * vec3(1.0, 0.72, 0.42) * 0.55 * rim * (1.0 - uNight);
  // moon sheen: cool glints on the slopes that face the moon
  float sheen = pow(max(dot(reflect(rd, n), L), 0.0), 20.0) + 0.12 * pow(1.0 - abs(dot(n, rd)), 3.0);
  direct += uSunColor * vec3(0.6, 0.8, 1.0) * 0.5 * sheen * uNight * (1.0 - occ);
  vec3 valley = vec3(0.17, 0.11, 0.30);
  vec3 sky = uSkyAmbient * 1.5 + uHorizon * 0.12;
  vec3 amb = mix(valley, sky, smoothstep(0.0, 1.0, hFrac * 0.9 + n.y * 0.1)) * (0.35 + 0.65 * hFrac);
  amb *= (0.3 + 0.7 * smoothstep(0.0, 0.75, hFrac)) * (1.0 - 0.55 * stormShade); // deeper valleys
  col = albedo * (direct + amb * 0.75);
  // warm tint on lit tops
  col = mix(col, col * vec3(1.08, 0.97, 0.86), (1.0 - occ) * hFrac);
  col += vec3(0.5, 0.65, 1.0) * uFlash * 0.12;
  col = mix(col, atmosphere(col, hp, cameraPosition), 0.72);
  // melt into the horizon haze
  vec3 hz2 = skyGradient(normalize(vec3(rd.x, max(rd.y, -0.05) * 0.5 + 0.015, rd.z)));
  col = mix(col, hz2, smoothstep(6500.0, 21000.0, dist));
  gl_FragColor = vec4(col, 1.0);
  // depth of the real relief hit, not the flat disc: cliffs and fog meet the cloud along its surface
  // instead of a ruler-straight line at SEA_TOP. Only the top few metres may reveal what lies below:
  // island spires were built to vanish under the cloud tops, and deep valleys showed them as ghosts
  vec3 dp = hp;
  float floorY = uTop - 9.0;
  if (dp.y < floorY && ro.y > floorY && rd.y < -1e-4) dp = ro + rd * ((floorY - ro.y) / rd.y);
  vec4 cp = uPV * vec4(dp, 1.0);
  float nz = cp.z / cp.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_FragDepth = nz;
  #else
    gl_FragDepth = nz * 0.5 + 0.5;
  #endif
}`

// ---------------------------------------------------------------------------------------------
// Billboard cloud puffs (cumulus clusters and cliff wisps). The cumulus banks share one InstancedMesh.
// ---------------------------------------------------------------------------------------------
const PUFF_VERT = /* glsl */ `
attribute vec4 aPuff; // xyz centre, w radius
attribute float aSeed;
varying vec2 vUv;
varying vec3 vCenter;
varying float vSeed;
varying float vRad;
varying float vY;
void main() {
  vec3 c = (modelMatrix * vec4(aPuff.xyz, 1.0)).xyz;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vUv = position.xy;
  vCenter = c;
  vSeed = aSeed;
  vRad = aPuff.w;
  vec3 wp = c + (right * position.x + up * position.y) * aPuff.w * 1.18;
  vY = wp.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`

const PUFF_FRAG = /* glsl */ `
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
varying vec2 vUv;
varying vec3 vCenter;
varying float vSeed;
varying float vRad;
varying float vY;
void main() {
  vec2 uv = vUv * 1.18;
  float r = length(uv);
  if (r > 1.18) discard;
  vec2 np = uv * 1.3 + vSeed * 13.7;
  float n = fbm2(np + uTime * 0.012) ;
  float n2 = fbm2(np * 2.2 - 5.0 + uTime * 0.02);
  float edge = r + (n - 0.5) * 0.85 + (n2 - 0.5) * 0.22;
  float d = smoothstep(1.0, 0.5, edge);
  if (d < 0.01) discard;
  vec3 toCam = normalize(cameraPosition - vCenter);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  // lumpy sphere normal
  vec2 b = uv + (vec2(n, n2) - 0.5) * 0.5;
  float z = sqrt(max(1.0 - dot(b, b), 0.02));
  vec3 N = normalize(right * b.x + up * b.y + toCam * z);
  vec3 L = normalize(uSunDir);
  float ndl = dot(N, L);
  float lit = smoothstep(-0.55, 0.85, ndl);
  float core = smoothstep(0.9, 0.0, edge);   // thick centre is darker (light must cross more cloud)
  // by night the pink dusk shade turns to cool blue-grey and the whole puff dims
  vec3 shade = mix(vec3(0.3, 0.2, 0.4), uSkyAmbient * 1.3 + uHorizon * 0.18, 0.35);
  shade = mix(shade, vec3(0.1, 0.14, 0.27) + uSkyAmbient * 0.5, uNight);
  vec3 sun = uSunColor * 0.3;
  vec3 col = mix(shade * (0.75 + 0.35 * n), sun * (0.75 + 0.25 * n) + shade * 0.35, lit);
  col *= 1.0 - 0.45 * core * (1.0 - lit);
  // bright silver rim facing the sun
  float back = pow(max(dot(toCam, -L), 0.0), 2.0);
  col += uSunColor * 0.32 * back * smoothstep(0.25, 1.0, edge) * (1.0 - core);
  col *= 1.0 - 0.4 * uNight;
  col += vec3(0.5, 0.65, 1.0) * uFlash * 0.1;
  col = atmosphere(col, vCenter, cameraPosition);
  float dc = distance(cameraPosition, vCenter);
  float fade = smoothstep(vRad * 0.25, vRad * 1.3, dc);
  // the sea writes its real relief depth, so the fog only needs to thin out well below the cloud tops
  fade *= smoothstep(-30.0, 34.0 + 0.5 * vRad, vY);
  gl_FragColor = vec4(col, d * 0.93 * fade);
}`

export async function build(ctx) {
  const { THREE: T, layout } = ctx
  void T
  const rng = ctx.rng('clouds')

  // ---------------- the cloud sea ----------------
  {
    const K = ctx.tier.name === 'low' ? 28 : 44, S = 96, R = 26000
    const pos = [], idx = []
    pos.push(0, SEA_TOP, 0)
    for (let k = 1; k <= K; k++) {
      const r = R * Math.pow(k / K, 3.0) + 40
      for (let s = 0; s < S; s++) {
        const a = (s / S) * Math.PI * 2
        pos.push(Math.cos(a) * r, SEA_TOP, Math.sin(a) * r)
      }
    }
    for (let s = 0; s < S; s++) idx.push(0, 1 + ((s + 1) % S), 1 + s) // faces up (+y)
    for (let k = 1; k < K; k++) {
      const a0 = 1 + (k - 1) * S, a1 = 1 + k * S
      for (let s = 0; s < S; s++) {
        const s1 = (s + 1) % S
        idx.push(a0 + s, a0 + s1, a1 + s, a0 + s1, a1 + s1, a1 + s)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uTop: { value: SEA_TOP }, uBot: { value: SEA_BOT }, uPV: { value: new THREE.Matrix4() } },
      vertexShader: SEA_VERT,
      fragmentShader: SEA_FRAG,
      side: THREE.DoubleSide,
    })
    const sea = new THREE.Mesh(g, mat)
    sea.name = 'CloudSea'
    sea.frustumCulled = false
    sea.renderOrder = -10
    sea.onBeforeRender = (r, sc, cam) => mat.uniforms.uPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    ctx.add(sea)
    ctx.onUpdate((dt, time, camera) => {
      sea.position.set(camera.position.x, 0, camera.position.z)
    })
  }

  // ---------------- puffs ----------------
  const quad = new THREE.PlaneGeometry(2, 2)
  const puffMat = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: PUFF_VERT,
    fragmentShader: PUFF_FRAG,
    transparent: true,
    depthWrite: false,
  })
  function puffMesh(name, list) {
    const g = new THREE.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.getAttribute('position'))
    const n = list.length
    const a = new Float32Array(n * 4), s = new Float32Array(n)
    let cx = 0, cy = 0, cz = 0
    for (let i = 0; i < n; i++) {
      const p = list[i]
      a[i * 4] = p[0]; a[i * 4 + 1] = p[1]; a[i * 4 + 2] = p[2]; a[i * 4 + 3] = p[3]
      s[i] = p[4]
      cx += p[0]; cy += p[1]; cz += p[2]
    }
    cx /= n; cy /= n; cz /= n
    let rad = 0
    for (const p of list) rad = Math.max(rad, Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) + p[3] * 1.4)
    g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(a, 4))
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 1))
    g.instanceCount = n
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), rad)
    const m = new THREE.Mesh(g, puffMat)
    m.name = name
    m.matrixAutoUpdate = false
    m.renderOrder = -5
    ctx.add(m)
    return m
  }

  // cumulus clusters: drifting banks at 150-700 m altitude, kept off the city and the Bifrost line
  const clusters = []
  const nClusters = Math.round(22 * Math.max(0.5, ctx.tier.foliage ?? 1))
  let tries = 0
  while (clusters.length < nClusters && tries++ < 400) {
    const ang = rng.range(0, Math.PI * 2)
    const rr = rng.range(500, 3600)
    const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr
    const y = rng.range(160, 700)
    const inIsland = Math.hypot(x, z) < 820
    if (inIsland && y < 520) continue // keep the city skyline clear
    let bad = false
    for (const bp of BIFROST.points) if (Math.hypot(x - bp[0], z - bp[2]) < 260 && y > 230 && y < 560) bad = true
    if (Math.hypot(x - 430, z - 210) < 450 && y < 780) bad = true
    if (z < -2500) bad = true
    if (bad) continue
    clusters.push({ x, y, z, size: rng.range(0.7, 1.5) })
  }
  const bank = [] // every cumulus puff in one instanced mesh: one draw call instead of 22
  for (let ci = 0; ci < clusters.length; ci++) {
    const c = clusters[ci]
    const list = bank
    const n = 15
    const W = 140 * c.size, Hh = 42 * c.size
    for (let i = 0; i < n; i++) {
      const u = rng.gauss() * 0.6, v = rng.next()
      const px = c.x + u * W + rng.gauss() * 20
      const pz = c.z + rng.gauss() * W * 0.55
      const heightMul = 1 - Math.min(1, Math.abs(u) * 0.9)
      const py = c.y + v * Hh * (0.5 + heightMul)
      const rad = (34 + 42 * heightMul * rng.next() + 18 * v) * c.size
      list.push([px, py, pz, rad, rng.next()])
    }
    // flat dark underside layer
    for (let i = 0; i < 4; i++) list.push([c.x + rng.gauss() * W * 0.45, c.y - 4, c.z + rng.gauss() * W * 0.3, 40 * c.size, rng.next()])
    if (ci % 4 === 3) await ctx.yield()
  }
  const cum = puffMesh('cumulus', bank)
  // one draw for every bank means three.js no longer sorts them back to front, and the puffs blend
  // 'over' without depth writes: order the banks far to near here (cheap: 22 distances, every 15 frames)
  {
    const per = bank.length / clusters.length // puffs per bank, pushed bank by bank
    const src = bank.slice()
    const order = clusters.map((_, i) => i), last = order.slice()
    const d2 = new Float32Array(clusters.length)
    const aP = cum.geometry.getAttribute('aPuff'), aS = cum.geometry.getAttribute('aSeed')
    let frame = 0
    cum.onBeforeRender = (r, sc, cam) => {
      if (frame++ % 15) return
      const e = cam.matrixWorld.elements // world position, even if the camera is parented
      for (let i = 0; i < clusters.length; i++) { const c = clusters[i]; d2[i] = (c.x - e[12]) ** 2 + (c.y - e[13]) ** 2 + (c.z - e[14]) ** 2 }
      order.sort((a, b) => d2[b] - d2[a])
      let changed = false
      for (let i = 0; i < order.length; i++) if (order[i] !== last[i]) { changed = true; last[i] = order[i] }
      if (!changed) return
      let k = 0
      for (const ci of order) {
        for (let j = 0; j < per; j++, k++) {
          const q = src[ci * per + j]
          aP.array[k * 4] = q[0]; aP.array[k * 4 + 1] = q[1]; aP.array[k * 4 + 2] = q[2]; aP.array[k * 4 + 3] = q[3]
          aS.array[k] = q[4]
        }
      }
      aP.needsUpdate = true; aS.needsUpdate = true
    }
  }

  // wisps hugging the cliffs of the main island and the floating isles
  const wisps = []
  const nW = ctx.tier.name === 'low' ? 60 : 110
  for (let i = 0; i < nW; i++) {
    const th = (i / nW) * Math.PI * 2 + rng.range(-0.02, 0.02)
    const r = islandRadius(th) + rng.range(-10, 70)
    wisps.push([Math.cos(th) * r, rng.range(30, 90), Math.sin(th) * r, rng.range(55, 120), rng.next()])
  }
  for (const isle of ISLES) {
    const n = 6 + Math.round(isle.r / 22)
    for (let i = 0; i < n; i++) {
      const th = rng.range(0, Math.PI * 2)
      const r = isle.r * rng.range(0.9, 1.5)
      wisps.push([isle.x + Math.cos(th) * r, rng.range(30, 80), isle.z + Math.sin(th) * r, rng.range(40, 90), rng.next()])
    }
  }
  puffMesh('cliff-wisps', wisps)
  void layout; void STORM

  // ---------------- views ----------------
  const V = ctx.layout.VIEWS
  V.cloudSea = [[1500, 400, -2300], [650, 330, -1850]]
}
