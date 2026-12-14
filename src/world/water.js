// The river Þund and everything wet: the animated river ribbon, the spring pool with its glowing
// runestones, the Great Fall plunging into the cloud sea (plus a handful of smaller falls spilling
// from springs in the cliff face), spray and a rainbow in the mist, and the stone arch bridges where
// the roads cross the river.
import * as THREE from 'three'
import { RIVER, ROADS, islandRadius, groundHeight } from './layout.js'
import { KIND } from '../render/materials.js'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'
import { clamp, smoothstep, lerp } from '../core/math.js'
import { riverModel, findBridges, terrainY, poolInfo, FALLS, GREAT_FALL } from './terrain.js'

const ss = smoothstep
const TAU = Math.PI * 2
const lin = (hex) => new THREE.Color(hex)

// ---------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------
function riverMaterial(pool) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    defines: pool ? { POOL: 1 } : {},
    vertexShader: /* glsl */ `
      attribute vec4 aFlow;
      varying vec3 vWp; varying vec4 vFlow;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz; vFlow = aFlow;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${SKY_GLSL}
      varying vec3 vWp; varying vec4 vFlow;
      float ripple(vec2 p) { return vnoise2(p) * 0.6 + vnoise2(p * 2.17 + 4.3) * 0.3 + vnoise2(p * 4.9 + 1.7) * 0.1; }
      void main() {
        float u = vFlow.x, v = vFlow.y, depth = vFlow.z, rapid = vFlow.w;
        vec3 V = normalize(cameraPosition - vWp);
        float spd = 2.2 + 8.0 * rapid;
        float t = uTime;
        #ifdef POOL
          vec2 p = vec2(0.0, v); spd = 0.8; float across = 0.0;
        #else
          vec2 p = vec2(u * 12.0, v); float across = u;
        #endif
        vec2 a = vec2(p.x * 0.38, (p.y - t * spd) * 0.20);
        vec2 b = vec2(p.x * 0.85 + 7.0, (p.y - t * spd * 1.25) * 0.45);
        #ifdef POOL
          a = vec2(vWp.x, vWp.z) * 0.25 + vec2(t * 0.05, -t * 0.04);
          b = vec2(vWp.x, vWp.z) * 0.7 + vec2(-t * 0.07, t * 0.06);
        #endif
        float e = 0.07;
        float h0 = ripple(a) + 0.5 * ripple(b);
        float hx = ripple(a + vec2(e, 0.0)) + 0.5 * ripple(b + vec2(e * 2.0, 0.0));
        float hz = ripple(a + vec2(0.0, e)) + 0.5 * ripple(b + vec2(0.0, e * 2.0));
        float amp = 0.5 + 1.9 * rapid;
        vec3 N = normalize(vec3(-(hx - h0) / e * 0.22 * amp, 1.0, -(hz - h0) / e * 0.22 * amp));
        vec3 R = reflect(-V, N);
        R.y = abs(R.y) + 0.02;
        vec3 sky = skyColor(normalize(R));
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
        vec3 deepC = vec3(0.010, 0.055, 0.085);
        vec3 shalC = vec3(0.075, 0.24, 0.215);
        float dk = smoothstep(0.0, 3.2, depth);
        vec3 body = mix(shalC, deepC, dk);
        body += uSunColor * 0.010 * (0.5 + 0.5 * dot(N, uSunDir)) + uSkyAmbient * 0.03;
        vec3 col = mix(body, sky, clamp(fres * 1.3 + 0.10, 0.0, 1.0));
        float sp = pow(max(dot(R, uSunDir), 0.0), 260.0);
        col += uSunColor * sp * 1.6 * (1.0 - 0.7 * uNight) * (0.5 + 0.9 * rapid);
        col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 18.0) * 0.05 * (1.0 - 0.7 * uNight);
        // foam on the banks and in the rapids
        float fn = vnoise2(vec2(p.x * 1.1, (p.y - t * spd * 0.9) * 0.8)) * 0.6 + vnoise2(vec2(p.x * 3.0 + 3.0, (p.y - t * spd) * 2.0)) * 0.4;
        float shore = 1.0 - smoothstep(0.0, 1.2, depth);
        float foam = smoothstep(0.40, 0.76, fn + shore * 0.5 + rapid * 0.4) * (shore * 0.95 + rapid * 0.9);
        foam = clamp(foam + shore * 0.35 * (1.0 - smoothstep(0.0, 0.25, depth)), 0.0, 1.0);
        vec3 foamC = vec3(0.93, 0.95, 0.96) * (uSkyAmbient * 1.1 + uSunColor * 0.14) + 0.02;
        col = mix(col, foamC, foam * 0.92);
        #ifdef POOL
          float ring = smoothstep(0.5, 0.96, u) * (0.45 + 0.55 * sin(u * 46.0 - t * 1.4));
          float core = (1.0 - u) * 0.35;
          vec3 glow = vec3(0.12, 0.85, 0.78) * (ring * 0.9 + core + 0.25) * (1.0 + 0.9 * uStormPower);
          col += glow * (1.0 - foam) * smoothstep(0.0, 0.8, depth) * 1.1;
        #endif
        float alpha = smoothstep(-0.05, 0.5, depth) * mix(0.86, 1.0, fres);
        col = atmosphere(col, vWp, cameraPosition);
        gl_FragColor = vec4(col, alpha);
      }`,
  })
}

const fallMaterial = () => new THREE.ShaderMaterial({
  uniforms: { ...U },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    attribute vec3 aF; attribute vec4 aP;
    varying vec3 vWp; varying vec3 vF; varying vec4 vP; varying vec3 vN;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWp = wp.xyz; vF = aF; vP = aP;
      vN = normalize(vec3(wp.x, 0.0, wp.z) + 1e-4);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */ `
    ${UNIFORMS_GLSL}
    ${NOISE_GLSL}
    ${SKY_GLSL}
    varying vec3 vWp; varying vec3 vF; varying vec4 vP; varying vec3 vN;
    void main() {
      float u = vF.x, f = vF.y, hw = vF.z;
      float seed = vP.x, spd = vP.y, al = vP.z, H = vP.w;
      float x = u * hw;
      float t = uTime * spd;
      float s1 = vnoise2(vec2(x * 0.75 + seed, (f - t) * 0.040));
      float s2 = vnoise2(vec2(x * 2.4 + seed * 2.0, (f - t * 1.25) * 0.10));
      float s3 = vnoise2(vec2(x * 6.5 + seed * 3.0, (f - t * 1.7) * 0.32));
      float streak = s1 * 0.45 + s2 * 0.35 + s3 * 0.20;
      float body = smoothstep(0.28, 0.74, streak);
      float turb = smoothstep(0.0, 1.0, f / max(H, 1.0));
      float edge = 1.0 - smoothstep(0.62 + 0.25 * s2, 1.0, abs(u));
      float topFade = smoothstep(0.0, 3.0, f);
      float botFade = 1.0 - smoothstep(H * 0.74, H * 0.97, f);
      float pulse = smoothstep(0.62, 0.95, vnoise2(vec2(u * 2.6 + seed, (f - t * 0.55) * 0.022)));
      // churned white water: foam boils at the lip, rides the edges, and thickens in bands as the sheet batters the ledges
      float fn = vnoise2(vec2(x * 1.3 + seed * 5.0, f * 0.35 - t * 0.4));
      float lipFoam = (1.0 - smoothstep(2.0, 17.0, f)) * smoothstep(0.25, 0.6, fn + 0.25);
      float edgeFoam = smoothstep(0.5, 0.95, abs(u)) * (0.5 + 0.5 * s3);
      float ledge = smoothstep(0.62, 0.9, vnoise2(vec2(x * 0.22 + seed * 7.0, f * 0.045 - t * 0.12))) * (0.4 + 0.6 * s2);
      float foam = clamp(lipFoam + edgeFoam * 0.7 + ledge * 0.8 + pulse * 0.4, 0.0, 1.0);
      float a = (0.3 + 0.62 * body + 0.35 * pulse + 0.35 * foam) * edge * smoothstep(0.0, 1.2, f) * botFade * al;
      vec3 base = vec3(0.50, 0.74, 0.90);
      vec3 col = mix(base, vec3(1.0), clamp(body * 0.8 + pulse * 0.7 + turb * 0.2 + foam * 0.8, 0.0, 1.0));
      float ndl = max(dot(normalize(vN), uSunDir), 0.0);
      vec3 lit = uSkyAmbient * 1.25 + uSunColor * (0.06 + 0.2 * ndl);
      vec3 V = normalize(cameraPosition - vWp);
      float fw = pow(max(dot(-V, uSunDir), 0.0), 5.0); // forward-lit translucency
      lit += uSunColor * fw * 0.22;
      col *= lit;
      col = atmosphere(col, vWp, cameraPosition);
      gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
    }`,
})

const sprayMaterial = () => new THREE.ShaderMaterial({
  uniforms: { ...U },
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    ${UNIFORMS_GLSL}
    attribute vec3 aC; attribute vec4 aP;
    varying vec2 vUv; varying vec3 vWp; varying vec4 vP;
    void main() {
      vUv = position.xy;
      float sd = aP.y;
      vec3 c = aC + vec3(sin(uTime * 0.21 + sd * 6.0) * aP.x * 0.12, sin(uTime * 0.17 + sd * 9.0) * aP.x * 0.06, cos(uTime * 0.19 + sd * 4.0) * aP.x * 0.12);
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 wp = c + (right * position.x + up * position.y) * aP.x;
      vWp = wp; vP = aP;
      gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    ${UNIFORMS_GLSL}
    ${NOISE_GLSL}
    ${SKY_GLSL}
    varying vec2 vUv; varying vec3 vWp; varying vec4 vP;
    vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
    void main() {
      float d = length(vUv);
      if (d > 1.0) discard;
      float sd = vP.y;
      float n = fbm2(vUv * 2.2 + sd * 17.0 + vec2(uTime * 0.05, -uTime * 0.03));
      float a = smoothstep(1.0, 0.15, d) * (0.35 + 0.9 * n) * vP.z;
      vec3 dir = normalize(vWp - cameraPosition);
      float dist = length(vWp - cameraPosition);
      a *= smoothstep(18.0, 90.0, dist);
      float fw = pow(max(dot(dir, uSunDir), 0.0), 4.0);
      vec3 col = vec3(1.0, 0.97, 0.93) * (uSkyAmbient * 1.5 + uSunColor * (0.07 + 0.22 * fw));
      // a faint rainbow around the anti-solar point, painted into the spray
      float ang = acos(clamp(dot(dir, -uSunDir), -1.0, 1.0));
      float rb = smoothstep(0.66, 0.70, ang) * (1.0 - smoothstep(0.78, 0.83, ang));
      vec3 rc = hue(0.74 * (1.0 - clamp((ang - 0.68) / 0.12, 0.0, 1.0)));
      col += rc * rb * 0.3 * (1.0 - 0.9 * uNight) * (0.4 + 0.6 * n);
      col = atmosphere(col, vWp, cameraPosition);
      gl_FragColor = vec4(col, a * (1.0 + rb * 0.5));
    }`,
})

// ---------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------
export async function build(ctx) {
  const { anchors } = ctx
  const model = riverModel()
  const bridges = findBridges()
  const pool = poolInfo()
  const cliffAt = ctx.info.cliffAt || ((theta) => ({ r: islandRadius(theta) * 0.9 }))
  const rng = ctx.rng('water')
  const riverMat = riverMaterial(false)
  const poolMat = riverMaterial(true)

  // ---------------- the river ribbon ----------------
  const OFFS = [-17, -13, -10, -7.5, -4, 0, 4, 7.5, 10, 13, 17]
  const hwU = 12.5
  const nOff = OFFS.length
  const n = model.n
  const startI = (() => { for (let i = 0; i < n; i++) if (Math.hypot(model.X[i] - pool.x, model.Z[i] - pool.z) > pool.r * 0.8) return Math.max(0, i - 2); return 0 })()
  const CH = 90
  const rapidAt = (i) => {
    const a = Math.max(0, i - 6), b = Math.min(n - 1, i + 6)
    const slope = (model.Y[a] - model.Y[b]) / Math.max(1, model.S[b] - model.S[a])
    const toLip = model.total - model.S[i]
    const noise = Math.sin(model.S[i] * 0.021) * Math.sin(model.S[i] * 0.0057 + 1.3)
    return clamp(0.08 + clamp((slope - 0.04) * 6, 0, 0.3) + 0.55 * ss(0.45, 0.9, noise) + 0.85 * (1 - ss(0, 130, toLip)), 0, 1)
  }
  for (let i0 = startI; i0 < n - 1; i0 += CH) {
    const i1 = Math.min(n - 1, i0 + CH)
    const rows = i1 - i0 + 1
    const pos = new Float32Array(rows * nOff * 3), fl = new Float32Array(rows * nOff * 4)
    for (let r = 0; r < rows; r++) {
      const i = i0 + r
      const rap = rapidAt(i)
      for (let c = 0; c < nOff; c++) {
        const o = OFFS[c]
        const x = model.X[i] - model.TZ[i] * o, z = model.Z[i] + model.TX[i] * o
        const y = model.Y[i]
        const k = r * nOff + c
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z
        const depth = y - terrainY(x, z)
        fl[k * 4] = o / hwU; fl[k * 4 + 1] = model.S[i]; fl[k * 4 + 2] = depth; fl[k * 4 + 3] = rap
      }
    }
    const idx = []
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < nOff - 1; c++) {
      const a = r * nOff + c, b = a + 1, d = a + nOff, e = d + 1
      idx.push(a, d, e, a, e, b)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aFlow', new THREE.BufferAttribute(fl, 4))
    g.setIndex(idx)
    g.computeBoundingSphere()
    const m = new THREE.Mesh(g, riverMat)
    m.renderOrder = 4; m.name = 'river'
    ctx.add(m)
  }

  // ---------------- spring pool ----------------
  {
    const SEG = 32, RINGS = 8, PR = pool.r + 5
    const pos = [], fl = [], idx = []
    pos.push(pool.x, pool.y, pool.z); fl.push(0, 0, pool.y - terrainY(pool.x, pool.z), 0)
    for (let r = 1; r <= RINGS; r++) {
      const rad = (r / RINGS) * PR
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * TAU
        const x = pool.x + Math.cos(a) * rad, z = pool.z + Math.sin(a) * rad
        pos.push(x, pool.y, z)
        fl.push(rad / PR, rad, pool.y - terrainY(x, z), 0)
      }
    }
    for (let s = 0; s < SEG; s++) idx.push(0, 1 + s, 1 + ((s + 1) % SEG))
    for (let r = 1; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
      const a = 1 + (r - 1) * SEG + s, b = 1 + (r - 1) * SEG + ((s + 1) % SEG), c = a + SEG, d = b + SEG
      idx.push(a, c, d, a, d, b)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(fl, 4))
    g.setIndex(idx)
    g.computeBoundingSphere()
    const m = new THREE.Mesh(g, poolMat)
    m.renderOrder = 4; m.name = 'spring-pool'
    ctx.add(m)
  }

  // ---------------- runestones around the spring ----------------
  const stones = ctx.builder('water-stones')
  {
    const stoneC = lin('#9b8f7c'), runeC = lin('#52d6c8'), goldC = lin('#d4a447')
    const K = 7
    for (let q = 0; q < K; q++) {
      const a = (q / K) * TAU + 0.3
      const rad = pool.r + 3.2 + rng.range(-0.6, 0.8)
      const x = pool.x + Math.cos(a) * rad, z = pool.z + Math.sin(a) * rad
      const y = terrainY(x, z) - 0.9
      const h = rng.range(5.6, 7.4), w = rng.range(2.3, 2.9), d = 1.15
      const yaw = Math.atan2(pool.x - x, pool.z - z)
      stones.push(x, y, z, yaw, rng.range(-0.05, 0.05), rng.range(-0.05, 0.05))
      stones.box(0, h / 2, 0, w, h, d, { color: stoneC, kind: KIND.STONE, jitter: 0.06, aoLow: 0.5 })
      stones.gableRoof(0, h, 0, w, d, 1.2, { color: stoneC, kind: KIND.STONE }, { overhang: 0, endOverhang: 0 })
      stones.box(0, h * 0.52, d / 2 + 0.02, w * 0.55, h * 0.5, 0.06, { color: runeC, kind: KIND.RUNE, glow: 1.5, collide: false })
      stones.box(0, h * 0.86, d / 2 + 0.05, w + 0.1, 0.34, 0.16, { color: goldC, kind: KIND.GOLD, collide: false })
      stones.pop()
      anchors.cylinder(x, y, z, 1.4, h + 1)
      anchors.point(x, y + h + 1.2, z, 1.2)
    }
    // a ring of low kerb stones
    for (let q = 0; q < 34; q++) {
      const a = (q / 34) * TAU
      const rad = pool.r + 0.6 + rng.range(-0.3, 0.5)
      const x = pool.x + Math.cos(a) * rad, z = pool.z + Math.sin(a) * rad
      const y = terrainY(x, z)
      const c = stoneC.clone().multiplyScalar(rng.range(0.85, 1.1))
      stones.boxYaw(x, y + 0.1, z, rng.range(1.8, 2.8), rng.range(0.5, 1.1), rng.range(1.2, 1.8), -a + Math.PI / 2, { color: [c.r, c.g, c.b], kind: KIND.STONE, collide: false, aoLow: 0.5 })
    }
    ctx.pois.push({ type: 'rune-spot', x: pool.x + 4, y: terrainY(pool.x + 4, pool.z) + 2.5, z: pool.z, note: 'Spring of the Thund' })
  }
  ctx.addBuilder(stones, { chunk: 200 })

  // ---------------- waterfalls ----------------
  const lip = model.lip
  const greatTheta = Math.atan2(lip.z, lip.x)
  const specs = [{
    name: 'Great Fall', great: true, theta: greatTheta, yTop: lip.y, wTop: 38, wBot: 128, yEnd: -75, layers: [0.95, 0.75, 0.6, 0.5], spd: 11,
    r0: Math.hypot(lip.x, lip.z),
  }]
  FALLS.forEach((f, i) => {
    const r0 = cliffAt(f.theta, f.y).r
    specs.push({ name: f.name, theta: f.theta, yTop: f.y, wTop: 4.4, wMid: f.w * 1.35, wBot: f.w * 2.4, yEnd: 4, layers: [0.9, 0.6], spd: 9, r0 })
  })
  const fp = [], ff = [], fa = [], fidx = []
  const spray = [] // aC(3), aP(4)
  const C = 12
  for (const s of specs) {
    const dir = [Math.cos(s.theta), Math.sin(s.theta)], e = [-dir[1], dir[0]]
    const H = s.yTop - s.yEnd
    const ys = []
    for (let d = 0; d < H; d += d < 24 ? 2.5 : 6) ys.push(s.yTop - d)
    ys.push(s.yEnd)
    const R = ys.length
    const halfAt = (dd) => 0.5 * (s.great
      ? lerp(s.wTop, s.wBot, ss(0, H * 0.6, dd) ** 0.75)
      : lerp(s.wTop, s.wMid, ss(0, 16, dd)) * (1 + 0.8 * ss(H * 0.4, H, dd)))
    // radial distance of the sheet from the axis: hug the cliff, clear of ledges
    let rr = ys.map((y, k) => {
      const dd = s.yTop - y
      const hw = halfAt(dd)
      const ra = hw / Math.max(100, s.r0)
      let raw = 0
      for (const q of [-1.3, -0.65, 0, 0.65, 1.3]) raw = Math.max(raw, cliffAt(s.theta + q * ra * 1.2, y).r)
      let r = raw + (s.great ? 2.4 : 1.4)
      if (s.great) r = Math.max(r, s.r0 + Math.min(8, 1.45 * Math.sqrt(Math.max(0, dd))))
      return { r, raw }
    })
    for (let pass = 0; pass < 3; pass++) {
      rr = rr.map((v, k) => {
        let sum = 0, cn = 0
        for (let q = -2; q <= 2; q++) { const o = rr[clamp(k + q, 0, R - 1)]; sum += o.r; cn++ }
        return { r: Math.max(sum / cn, v.raw + (s.great ? 1.6 : 1.0)), raw: v.raw }
      })
    }
    s.rows = ys.map((y, k) => ({ y, r: rr[k].r, dd: s.yTop - y }))
    s.dir = dir; s.e = e
    for (let l = 0; l < s.layers.length; l++) {
      const base = fp.length / 3
      const seed = rng.range(0, 50), spd = s.spd + 3.5 * l
      const alpha = s.layers[l]
      const off = l * 0.75
      for (let k = 0; k < R; k++) {
        const row = s.rows[k]
        const hw = halfAt(row.dd) * (1 - 0.07 * l)
        for (let c = 0; c < C; c++) {
          const u = (c / (C - 1)) * 2 - 1
          const bulge = 0.9 * (1 - u * u) + off
          const rad = row.r + bulge
          fp.push(dir[0] * rad + e[0] * u * hw, row.y, dir[1] * rad + e[1] * u * hw)
          ff.push(u, row.dd, hw)
          fa.push(seed, spd, alpha, H)
        }
      }
      for (let k = 0; k < R - 1; k++) for (let c = 0; c < C - 1; c++) {
        const a = base + k * C + c, b = a + 1, d = a + C, e2 = d + 1
        fidx.push(a, d, e2, a, e2, b)
      }
    }
    // spray: lip, veil along the fall, mist at the foot
    const at = (y) => { let best = s.rows[0]; for (const rw of s.rows) if (Math.abs(rw.y - y) < Math.abs(best.y - y)) best = rw; return best }
    const addSpray = (y, lat, out, size, alpha) => {
      const rw = at(y)
      spray.push(dir[0] * (rw.r + out) + e[0] * lat, y, dir[1] * (rw.r + out) + e[1] * lat, size, rng.next(), alpha, 0)
    }
    if (s.great) {
      for (let q = 0; q < 8; q++) addSpray(s.yTop + rng.range(-6, 10), rng.range(-14, 14), rng.range(0, 9), rng.range(9, 17), 0.5)
      for (let q = 0; q < 22; q++) addSpray(rng.range(15, 290), rng.range(-14, 14), rng.range(1, 10), rng.range(16, 34), 0.22)
      for (let q = 0; q < 18; q++) addSpray(rng.range(-55, 30), rng.range(-34, 34), rng.range(-4, 30), rng.range(46, 105), 0.62)
      // impact mist where the sheet hammers the ledges on the way down, and a boiling ring in the cloud sea
      for (let q = 0; q < 16; q++) addSpray(rng.range(40, H - 60), rng.range(-26, 26), rng.range(2, 12), rng.range(14, 30), 0.3)
      for (let q = 0; q < 16; q++) { const a = (q / 16) * TAU + rng.range(-0.2, 0.2); addSpray(s.yEnd + rng.range(-8, 14), Math.cos(a) * 62, 14 + Math.sin(a) * 40, rng.range(34, 60), 0.55) }
      for (let q = 0; q < 10; q++) addSpray(s.yTop + rng.range(-3, 8), rng.range(-18, 18), rng.range(2, 14), rng.range(10, 22), 0.55)
      for (let q = 0; q < 10; q++) addSpray(rng.range(-60, -10), rng.range(-60, 60), rng.range(10, 60), rng.range(70, 130), 0.5)
    } else {
      for (let q = 0; q < 3; q++) addSpray(s.yTop + rng.range(-8, 2), rng.range(-3, 3), rng.range(0, 4), rng.range(5, 9), 0.16)
      for (let q = 0; q < 6; q++) addSpray(rng.range(10, s.yTop - 10), rng.range(-5, 5), rng.range(0.5, 5), rng.range(8, 16), 0.2)
      for (let q = 0; q < 12; q++) addSpray(rng.range(-6, 40), rng.range(-16, 16), rng.range(-2, 16), rng.range(40, 84), 0.6)
      for (let q = 0; q < 4; q++) addSpray(s.yTop + rng.range(-3, 4), rng.range(-4, 4), rng.range(0, 5), rng.range(7, 13), 0.35)
      for (let q = 0; q < 5; q++) addSpray(rng.range(s.yEnd + 8, s.yTop - 20), rng.range(-6, 6), rng.range(1, 6), rng.range(14, 26), 0.25)
    }
  }
  {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3))
    g.setAttribute('aF', new THREE.Float32BufferAttribute(ff, 3))
    g.setAttribute('aP', new THREE.Float32BufferAttribute(fa, 4))
    g.setIndex(fidx)
    g.computeBoundingSphere()
    const m = new THREE.Mesh(g, fallMaterial())
    m.renderOrder = 5; m.name = 'waterfalls'
    ctx.add(m)
  }
  {
    const cnt = spray.length / 7
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    const c = new Float32Array(cnt * 3), p = new Float32Array(cnt * 4)
    for (let i = 0; i < cnt; i++) {
      c[i * 3] = spray[i * 7]; c[i * 3 + 1] = spray[i * 7 + 1]; c[i * 3 + 2] = spray[i * 7 + 2]
      p[i * 4] = spray[i * 7 + 3]; p[i * 4 + 1] = spray[i * 7 + 4]; p[i * 4 + 2] = spray[i * 7 + 5]
    }
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 3))
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(p, 4))
    g.instanceCount = cnt
    const m = new THREE.Mesh(g, sprayMaterial())
    m.frustumCulled = false
    m.renderOrder = 6; m.name = 'spray'
    ctx.add(m)
  }
  await ctx.yield()

  // ---------------- bridges ----------------
  const bb = ctx.builder('water-bridges')
  bridges.forEach((br, bi) => buildBridge(ctx, bb, br, bi))
  ctx.addBuilder(bb, { chunk: 200 })

  // ---------------- views, info ----------------
  const V = ctx.layout.VIEWS
  {
    const d = specs[0].dir
    V.falls = [[lip.x + d[0] * 470 + specs[0].e[0] * 170, 215, lip.z + d[1] * 470 + specs[0].e[1] * 170], [lip.x + d[0] * 10, 150, lip.z + d[1] * 10]]
    const i = Math.floor(n * 0.42)
    const px = model.X[i], pz = model.Z[i], tx = model.TX[i], tz = model.TZ[i]
    V.river = [[px - tx * 40 - tz * 4, model.Y[i] + 9, pz - tz * 40 + tx * 4], [px + tx * 80, model.Y[i] - 1, pz + tz * 80]]
    const th = 1.15, cr = islandRadius(th)
    V.underside = [[Math.cos(th) * (cr + 150), 175, Math.sin(th) * (cr + 150)], [Math.cos(th) * (cr - 120), 300, Math.sin(th) * (cr - 120)]]
    V.fallsNear = [[lip.x + d[0] * 80, 150, lip.z + d[1] * 80], [lip.x + d[0] * 6, 215, lip.z + d[1] * 6]]
    V.bridge = bridges.length ? (() => { const b = bridges[0]; return [[b.x - b.dz * 40 + b.dx * 18, b.wy + 14, b.z + b.dx * 40 + b.dz * 18], [b.x, b.wy + 5, b.z]] })() : [[0, 400, 0], [0, 300, 0]]
    V.riverAir = [[-80, 480, 560], [-300, 300, 160]]
    V.riverAir2 = [[-120, 560, -420], [-300, 310, -100]]
    V.fallLip = [[lip.x - specs[0].dir[0] * 150 + 0, lip.y + 38, lip.z - specs[0].dir[1] * 150], [lip.x + specs[0].dir[0] * 40, lip.y - 30, lip.z + specs[0].dir[1] * 40]]
    bridges.forEach((b, q) => { V['bridge' + q] = [[b.x - b.dz * 45 + b.dx * 20, b.wy + 22, b.z + b.dx * 45 + b.dz * 20], [b.x, b.wy + 4, b.z]] })
    V.spring = [[pool.x + 34, pool.y + 14, pool.z + 30], [pool.x, pool.y + 3, pool.z]]
    V.smallfall = (() => { const f = specs[2]; const cp = cliffAt(f.theta, 140); return [[Math.cos(f.theta) * (cp.r + 260), 190, Math.sin(f.theta) * (cp.r + 260)], [cp.x, 110, cp.z]] })()
  }
  ctx.info.river = model
  ctx.info.waterfalls = specs.map((s) => ({ name: s.name, theta: s.theta, yTop: s.yTop, yEnd: s.yEnd }))
}

// ---------------------------------------------------------------------------------------------
// A hump-backed stone arch bridge along a road
// ---------------------------------------------------------------------------------------------
function buildBridge(ctx, b, br, bi) {
  const { x, z, dx, dz, half, width, yA, yB, wy } = br
  const nx = -dz, nz = dx
  const P = (t, s, y) => [x + dx * t + nx * s, y, z + dz * t + nz * s]
  const W = width / 2
  const a = half - 4.5 // arch half-span
  const ySp = wy - 1.0
  const crownSoffit = wy + 6.4
  const yEnds = (t) => lerp(yA, yB, (t + half) / (2 * half)) + 0.25
  const hump = Math.max(1.6, crownSoffit + 1.9 - (yA + yB) / 2 - 0.25)
  const deck = (t) => yEnds(t) + hump * Math.pow(Math.max(0, 1 - (t / half) ** 2), 1.0)
  const soffit = (t) => Math.abs(t) < a ? ySp + (crownSoffit - ySp) * Math.sqrt(Math.max(0, 1 - (t / a) ** 2)) : ySp - 2.5
  const S = W + 0.9
  const centre = P(0, 0, (yA + yB) / 2 - 40)
  const above = (t) => P(t, 0, deck(t) + 80)
  const below = (t) => P(t, 0, deck(t) - 80)
  const stone = { color: lin('#cdb89a'), kind: KIND.STONE, jitter: 0.05, ao: 1, rough: 0.85 }
  const ring = { color: lin('#e0d0ae'), kind: KIND.STONE, jitter: 0.03, ao: 1 }
  const under = { color: lin('#8d7e68'), kind: KIND.STONE, jitter: 0.05, ao: 0.55 }
  const deckS = { color: lin('#a89d88'), kind: KIND.STONE, jitter: 0.04, ao: 1, rough: 0.8 }
  const copS = { color: lin('#bda57f'), kind: KIND.STONE, jitter: 0.04 }
  const step = 1.5
  const N = Math.ceil((2 * half) / step)
  const ts = Array.from({ length: N + 1 }, (_, k) => -half + (k / N) * 2 * half)
  const oq = (p, q, r, s, c, style) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]
    const nxx = uy * vz - uz * vy, nyy = uz * vx - ux * vz, nzz = ux * vy - uy * vx
    const mx = (p[0] + r[0]) / 2 - c[0], my = (p[1] + r[1]) / 2 - c[1], mz = (p[2] + r[2]) / 2 - c[2]
    if (nxx * mx + nyy * my + nzz * mz >= 0) b.quad(p, q, r, s, style); else b.quad(s, r, q, p, style)
  }
  for (let k = 0; k < N; k++) {
    const t0 = ts[k], t1 = ts[k + 1]
    // deck
    oq(P(t0, -S, deck(t0)), P(t1, -S, deck(t1)), P(t1, S, deck(t1)), P(t0, S, deck(t0)), below((t0 + t1) / 2), deckS)
    // soffit (under the arch)
    if (Math.abs(t0) < a && Math.abs(t1) <= a + 0.01) oq(P(t0, -S, soffit(t0)), P(t1, -S, soffit(t1)), P(t1, S, soffit(t1)), P(t0, S, soffit(t0)), above((t0 + t1) / 2), under)
    for (const sg of [-1, 1]) {
      const s = sg * S
      oq(P(t0, s, deck(t0)), P(t0, s, soffit(t0)), P(t1, s, soffit(t1)), P(t1, s, deck(t1)), centre, stone)
      if (Math.abs(t0) < a - 0.2 && Math.abs(t1) < a - 0.2 + 0.01) {
        const so = s + sg * 0.14
        oq(P(t0, so, soffit(t0)), P(t1, so, soffit(t1)), P(t1, so, soffit(t1) + 0.95), P(t0, so, soffit(t0) + 0.95), centre, ring)
      }
      // parapet
      const y0 = deck(t0), y1 = deck(t1)
      const ps = sg * (W + 0.35)
      b.beam(P(t0, ps, y0 + 0.62), P(t1, ps, y1 + 0.62), 1.0, 1.24, stone)
      b.beam(P(t0, ps, y0 + 1.28), P(t1, ps, y1 + 1.28), 1.35, 0.22, copS)
    }
  }
  // end faces
  for (const sgn of [-1, 1]) {
    const t = sgn * half
    oq(P(t, -S, deck(t)), P(t, -S, deck(t) - 7), P(t, S, deck(t) - 7), P(t, S, deck(t)), centre, stone)
  }
  // posts, gold caps and rune keystones
  const goldS = { color: lin('#d4a447'), kind: KIND.GOLD, collide: false }
  const runeS = { color: lin('#52d6c8'), kind: KIND.RUNE, glow: 1.3, collide: false }
  const posts = [-half + 0.6, -half * 0.5, 0, half * 0.5, half - 0.6]
  const yaw = Math.atan2(-dz, dx)
  for (const t of posts) for (const sg of [-1, 1]) {
    const big = Math.abs(t) > half - 1
    const p = P(t, sg * (W + 0.35), deck(t))
    const w = big ? 1.9 : 1.5
    b.boxYaw(p[0], p[1] + (big ? 1.35 : 1.0), p[2], w, big ? 2.7 : 2.0, w, yaw, stone)
    b.boxYaw(p[0], p[1] + (big ? 2.95 : 2.25), p[2], w * 0.62, 0.5, w * 0.62, yaw, goldS)
    if (big) b.boxYaw(p[0] + dx * (t > 0 ? 1 : -1) * (w / 2 + 0.03), p[1] + 1.4, p[2] + dz * (t > 0 ? 1 : -1) * (w / 2 + 0.03), 0.06 + Math.abs(nx) * 0.7, 1.2, 0.06 + Math.abs(nz) * 0.7, 0, runeS)
  }
  for (const sg of [-1, 1]) {
    const p = P(0, sg * (S + 0.18), crownSoffit + 0.5)
    b.boxYaw(p[0], p[1], p[2], 1.25, 1.7, 0.4, yaw, { color: lin('#e8d9b6'), kind: KIND.STONE, collide: false })
    const q = P(0, sg * (S + 0.4), crownSoffit + 0.5)
    b.boxYaw(q[0], q[1], q[2], 0.5, 0.9, 0.08, yaw, runeS)
  }
  // anchors: hook under the arch, the deck mass, the corner finials
  const pts = []
  for (let t = -a + 2; t <= a - 2 + 0.01; t += 4) pts.push(P(t, 0, soffit(t) - 0.25))
  ctx.anchors.path(pts, 1.3)
  for (const sg of [-1, 1]) {
    const pp = []
    for (let t = -half; t <= half + 0.01; t += 6) pp.push(P(t, sg * (W + 0.35), deck(t) + 1.3))
    ctx.anchors.path(pp, 0.9)
  }
  ctx.anchors.box(x, (deck(0) + soffit(0)) / 2, z, 2 * half, deck(0) - soffit(0) + 1, width + 2, yaw)
  for (const t of [-half + 0.6, half - 0.6]) for (const sg of [-1, 1]) { const p = P(t, sg * (W + 0.35), deck(t)); ctx.anchors.point(p[0], p[1] + 3.3, p[2], 1.2) }
  if (bi % 2 === 0) { const p = P(0, W + 0.35, deck(0)); ctx.pois.push({ type: 'apple-spot', x: p[0], y: p[1] + 1.5, z: p[2], note: br.name + ' bridge' }) }
}
