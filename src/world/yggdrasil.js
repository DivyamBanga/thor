// YGGDRASIL: the World Tree. A colossal ash rising out of the cloud sea, furrowed bark, arching roots,
// great boughs with sub-branches and twigs, and vast golden-green leaf masses. The East Bough arches
// over Asgard.
import * as THREE from 'three'
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { YGGDRASIL } from './layout.js'
import { KIND, worldMaterial } from '../render/materials.js'
import { U } from '../render/uniforms.js'
import { Noise } from '../core/noise.js'
import { lerp, smoothstep, clamp } from '../core/math.js'

const V3 = THREE.Vector3
const lin = (hex) => new THREE.Color(hex)

// Foliage: ragged leaf-cut silhouettes, leaf-scale speckle and golden sun-through-the-leaves glow.
const LEAF_BEND = /* glsl */ `
  {
    float ph = dot(wpRest.xz, vec2(0.05, 0.04));
    wp.x += (sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.9 + ph * 2.1) * 0.25);
    wp.z += cos(uTime * 1.1 + ph * 1.3) * 0.45;
    wp.y += sin(uTime * 1.9 + ph * 2.0) * 0.2;
  }`
const LEAF_FRAG = /* glsl */ `
  {
    vec3 Vv = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(wN, Vv));
    float rim = 1.0 - ndv;
    // leaf-scale holes at a constant ~7px size at any distance (two octaves cross-faded), so clumps read as
    // layered foliage up close and far; a dark thin leaf edge hides the hard cut
    float lf = log2(max(footprint, 0.02) * 7.0), l0 = floor(lf), lt = lf - l0;
    float sA = mix(vnoise3(vWorldPos / exp2(l0) + 5.0), vnoise3(vWorldPos / exp2(l0 + 1.0) + 11.0), lt);
    float nM = vnoise3(vWorldPos * 0.5 + 3.0);
    float n = 0.78 * sA + 0.22 * vnoise3(vWorldPos * 0.11);
    // leaves the camera brushes through open up (gone within ~6 m), so a mass never fills the view as a flat sheet
    float thin = 1.0 - smoothstep(4.0, 18.0, distance(cameraPosition, vWorldPos));
    float edge = n - (rim * 1.25 - 0.2) - thin * 1.3;
    if (edge < 0.0) discard;
    float rimK = 1.0 - smoothstep(0.0, 0.16, edge);
    diffuseColor.rgb *= (0.74 + 0.56 * smoothstep(0.3, 0.75, sA)) * (0.92 + 0.22 * smoothstep(0.3, 0.7, nM)) * (1.0 - 0.3 * rimK); // mean ~1: mottled, not murky
    // sun shining through the leaves at the edges
    float back = pow(max(dot(-Vv, uSunDir), 0.0), 2.5);
    totalEmissiveRadiance += diffuseColor.rgb * uSunColor * back * (0.15 + 0.9 * rim) * 0.8;
  }`

const MOTE_VS = /* glsl */ `
  uniform float uTime;
  attribute vec4 seed;
  varying float vA; varying float vH;
  void main() {
    float t = fract(uTime * seed.y * 0.012 + seed.x);
    vec3 p = position + vec3(sin(uTime * 0.3 + seed.x * 30.0) * 6.0, t * 60.0, cos(uTime * 0.27 + seed.w * 30.0) * 6.0);
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(seed.z * (900.0 / max(-mv.z, 1.0)), 1.5, 14.0);
    vA = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.65, 1.0, t)) * (0.6 + 0.4 * sin(uTime * 2.0 + seed.x * 50.0));
    vH = seed.w;
  }`
const MOTE_FS = /* glsl */ `
  varying float vA; varying float vH;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, r); a *= a * vA;
    vec3 c = mix(vec3(1.0, 0.8, 0.3), vec3(0.7, 1.0, 0.4), vH) * 2.2;
    gl_FragColor = vec4(c * a, a);
  }`

export async function build(ctx) {
  const Y = YGGDRASIL
  const { anchors, pois } = ctx
  const tx = Y.x, tz = Y.z
  const N = new Noise('ygg-bark')
  const rng = ctx.rng('yggdrasil')
  const fol = Math.max(0.35, ctx.tier.foliage ?? 1)

  const bark = ctx.builder('ygg-bark', { collide: false })
  const solid = ctx.builder('ygg-collide') // coarse invisible collision shell (not meshed)

  // ---------------------------------------------------------------------------------------------
  // palette
  const barkDeep = lin('#1b1410'), barkMid = lin('#3d2e23'), barkLight = lin('#695641'), mossC = lin('#41592a'), lichen = lin('#8d7d3c'), barkGrey = lin('#54493f')

  // ---------------------------------------------------------------------------------------------
  // trunk
  const trunkR = (y) => {
    if (y <= 0) return Y.trunkRadiusBase + -y * 0.14
    if (y <= Y.crownBase) return Y.trunkRadiusTop + (Y.trunkRadiusBase - Y.trunkRadiusTop) * Math.pow(1 - y / Y.crownBase, 1.5)
    const t = clamp((y - Y.crownBase) / (Y.top - Y.crownBase), 0, 1)
    return lerp(Y.trunkRadiusTop, 9, Math.pow(t, 0.8))
  }
  const BUTTRESS_ANG = Y.roots.map((r) => Math.atan2(r.to[1] - tz, r.to[0] - tx))
  const trunkRad = (th, y) => {
    const tw = th + y * 0.0009
    const c = Math.cos(tw), s = Math.sin(tw)
    const r1 = Math.pow(Math.abs(N.n3(c * 8.5, s * 8.5, y * 0.0055)), 0.5)
    const r2 = Math.pow(Math.abs(N.n3(c * 23 + 5, s * 23, y * 0.014)), 0.6)
    const r3 = N.n3(c * 3, s * 3 + 9, y * 0.004)
    let bump = 0.13 * r1 + 0.04 * r2 + 0.05 * r3 - 0.12
    let but = 0
    for (const a of BUTTRESS_ANG) but += Math.pow(Math.max(0, Math.cos(th - a)), 3)
    bump += 0.4 * but * Math.exp(-Math.max(y, 0) / 120)
    return trunkR(y) * (1 + bump)
  }
  {
    const A = 168, R = 120, yA = -160, yB = Y.top
    const P = new Float32Array((A + 1) * (R + 1) * 3)
    for (let j = 0; j <= R; j++) {
      const y = yA + (yB - yA) * (j / R)
      for (let i = 0; i <= A; i++) {
        const th = (i / A) * Math.PI * 2
        const r = trunkRad(th, y)
        const k = (j * (A + 1) + i) * 3
        P[k] = tx + Math.cos(th) * r; P[k + 1] = y; P[k + 2] = tz + Math.sin(th) * r
      }
    }
    const ta = new V3(), tb = new V3(), nrm = new V3(), c = new THREE.Color()
    bark.grid(A, R, (i, j) => {
      const k = (j * (A + 1) + i) * 3
      const x = P[k], y = P[k + 1], z = P[k + 2]
      const i0 = i === 0 ? A - 1 : i - 1, i1 = i === A ? 1 : i + 1, j0 = Math.max(0, j - 1), j1 = Math.min(R, j + 1)
      const ka = (j * (A + 1) + i0) * 3, kb = (j * (A + 1) + i1) * 3, kc = (j0 * (A + 1) + i) * 3, kd = (j1 * (A + 1) + i) * 3
      ta.set(P[kb] - P[ka], P[kb + 1] - P[ka + 1], P[kb + 2] - P[ka + 2])
      tb.set(P[kd] - P[kc], P[kd + 1] - P[kc + 1], P[kd + 2] - P[kc + 2])
      nrm.crossVectors(tb, ta).normalize()
      if (nrm.x * (x - tx) + nrm.z * (z - tz) < 0) nrm.negate()
      const th = (i / A) * Math.PI * 2
      const rr = Math.hypot(x - tx, z - tz) / trunkR(y)
      const depth = clamp((rr - 0.88) / 0.17, 0, 1) // 0 in furrows, 1 on ridge tops
      c.copy(barkDeep).lerp(barkMid, smoothstep(0.0, 0.55, depth)).lerp(barkLight, smoothstep(0.55, 1.0, depth) * 0.8)
      const gn = N.n3(x * 0.012, y * 0.004, z * 0.012)
      c.lerp(barkGrey, clamp(gn, 0, 1) * 0.5)
      const moss = smoothstep(0.1, 0.5, N.fbm3(x * 0.006, y * 0.01, z * 0.006, 3)) * (0.4 + 0.6 * (1 - depth * 0.4)) * smoothstep(1500, 300, y)
      c.lerp(mossC, moss * 0.75)
      const lich = smoothstep(0.55, 0.8, N.n3(x * 0.03, y * 0.02, z * 0.03)) * depth
      c.lerp(lichen, lich * 0.5)
      if (y < 40) c.multiplyScalar(0.8 + 0.2 * smoothstep(-100, 40, y)) // mist-darkened roots of the tree
      void th
      return { x, y, z, nx: nrm.x, ny: nrm.y, nz: nrm.z, r: c.r, g: c.g, b: c.b, kind: KIND.PLAIN, ao: 0.22 + 0.78 * Math.pow(depth, 0.8), rough: 0.95 }
    }, { collide: false })
    // coarse collision lathe for the trunk
    const prof = []
    for (let y = -150; y <= Y.top; y += 110) prof.push([trunkR(y) * 0.97, y])
    solid.lathe(tx, tz, prof, 24, { color: '#000' })
  }
  await ctx.yield()

  // golden sap-veins running up the trunk (carved rune-light)
  {
    const glow = ctx.builder('ygg-glow', { collide: false })
    for (let v = 0; v < 9; v++) {
      const th0 = rng.range(0, Math.PI * 2), y0 = rng.range(0, 700), len = rng.range(250, 800)
      const pts = [], rad = []
      for (let y = y0; y <= Math.min(y0 + len, Y.top - 80); y += 18) {
        const th = th0 + Math.sin(y * 0.006 + v * 2.1) * 0.05 + Math.sin(y * 0.021 + v) * 0.012
        pts.push([tx + Math.cos(th) * (trunkRad(th, y) + 0.6), y, tz + Math.sin(th) * (trunkRad(th, y) + 0.6)])
        const t = (y - y0) / len
        rad.push(2.6 * Math.sin(Math.PI * clamp(t, 0.02, 0.98)) * (0.7 + 0.3 * Math.sin(y * 0.05 + v)) + 0.2)
      }
      if (pts.length > 3) glow.tube(pts, rad, 4, { color: lin('#e8b24a'), glow: 0.9, collide: false })
    }
    ctx.addBuilder(glow, { material: 'world', castShadow: false })
  }

  // ---------------------------------------------------------------------------------------------
  // limb machinery
  const clumpGroups = new Map() // group name -> array of [x, y, z, size, tint]
  // type 0: single blob, type 1: a big multi-lobed leaf mass
  const addClump = (g, x, y, z, size, tint, type = 0) => {
    const key = `${g}:${type}`
    let a = clumpGroups.get(key)
    if (!a) { a = []; clumpGroups.set(key, a) }
    a.push(x, y, z, size, tint)
  }
  const frameT = new V3(), frameN = new V3(), frameB = new V3(), prevN = new V3(), tmpV = new V3()
  // a bark tube with per-vertex colour (moss on top, dark underside) and furrowed surface
  const limb = (pts, radii, opts = {}) => {
    const n = pts.length
    if (n < 2) return
    const maxR = Math.max(...radii)
    const segs = maxR > 50 ? 22 : maxR > 25 ? 16 : maxR > 10 ? 8 : maxR > 4 ? 6 : 4
    const along = [0]
    for (let j = 1; j < n; j++) along.push(along[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1], pts[j][2] - pts[j - 1][2]))
    const ring = []
    for (let j = 0; j < n; j++) {
      const pa = pts[Math.max(0, j - 1)], pb = pts[Math.min(n - 1, j + 1)]
      frameT.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]).normalize()
      if (j === 0) {
        frameN.set(0, 1, 0); if (Math.abs(frameT.y) > 0.95) frameN.set(1, 0, 0)
        frameN.sub(tmpV.copy(frameT).multiplyScalar(frameN.dot(frameT))).normalize()
      } else frameN.copy(prevN).sub(tmpV.copy(frameT).multiplyScalar(prevN.dot(frameT))).normalize()
      prevN.copy(frameN)
      frameB.crossVectors(frameN, frameT)
      ring.push([frameN.x, frameN.y, frameN.z, frameB.x, frameB.y, frameB.z])
    }
    const c = new THREE.Color()
    const seed = opts.seed ?? 0
    const base = opts.base ?? barkMid
    // displaced surface positions first, so normals follow the furrows
    const W = segs + 1
    const PP = new Float32Array(n * W * 3), FU = new Float32Array(n * W)
    for (let j = 0; j < n; j++) {
      const p = pts[j], f = ring[j]
      for (let i = 0; i < W; i++) {
        const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a)
        const dx = f[0] * ca + f[3] * sa, dy = f[1] * ca + f[4] * sa, dz = f[2] * ca + f[5] * sa
        const kf = 1.5 + Math.min(4, radii[j] * 0.06)
        const furrow = 0.65 * Math.pow(Math.abs(N.n3(ca * kf + seed, sa * kf, along[j] * 0.022 + seed)), 0.5) + 0.35 * Math.pow(Math.abs(N.n3(ca * kf * 3 + seed, sa * kf * 3, along[j] * 0.05)), 0.6)
        const r = radii[j] * (1 + 0.16 * furrow - 0.11)
        const k = (j * W + i) * 3
        PP[k] = p[0] + dx * r; PP[k + 1] = p[1] + dy * r; PP[k + 2] = p[2] + dz * r
        FU[j * W + i] = furrow
      }
    }
    const ta = new V3(), tb = new V3(), nn = new V3()
    bark.grid(segs, n - 1, (i, j) => {
      const k = (j * W + i) * 3
      const i0 = i === 0 ? segs - 1 : i - 1, i1 = i === segs ? 1 : i + 1, j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1)
      const ka = (j * W + i0) * 3, kb = (j * W + i1) * 3, kc = (j0 * W + i) * 3, kd = (j1 * W + i) * 3
      ta.set(PP[kb] - PP[ka], PP[kb + 1] - PP[ka + 1], PP[kb + 2] - PP[ka + 2])
      tb.set(PP[kd] - PP[kc], PP[kd + 1] - PP[kc + 1], PP[kd + 2] - PP[kc + 2])
      nn.crossVectors(tb, ta).normalize()
      const p = pts[j], f = ring[j]
      const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a)
      const dx = f[0] * ca + f[3] * sa, dy = f[1] * ca + f[4] * sa, dz = f[2] * ca + f[5] * sa
      if (nn.x * dx + nn.y * dy + nn.z * dz < 0) nn.negate()
      const x = PP[k], y = PP[k + 1], z = PP[k + 2]
      const furrow = FU[j * W + i]
      c.copy(barkDeep).lerp(base, 0.35 + 0.65 * furrow).lerp(barkLight, smoothstep(0.75, 1, furrow) * 0.3)
      const up = dy
      const moss = smoothstep(0.05, 0.7, up) * smoothstep(0.1, 0.55, N.fbm3(x * 0.01, y * 0.01, z * 0.01, 2) + 0.2)
      c.lerp(mossC, moss * 0.7)
      c.multiplyScalar(0.7 + 0.35 * smoothstep(-0.9, 0.7, up))
      void p
      return { x, y, z, nx: nn.x, ny: nn.y, nz: nn.z, r: c.r, g: c.g, b: c.b, kind: KIND.ROCK, ao: (0.3 + 0.7 * furrow) * (0.55 + 0.45 * smoothstep(-1, 0.6, up)), rough: 0.95 }
    }, { collide: false })
  }
  const registerAnchors = (pts, radii, gap = 36, minR = 0) => {
    const sub = []
    let acc = 1e9
    for (let j = 0; j < pts.length; j++) {
      if (j > 0) acc += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1], pts[j][2] - pts[j - 1][2])
      if (acc >= gap || j === pts.length - 1) { sub.push(pts[j]); acc = 0 }
    }
    const r = Math.max(minR, radii[Math.floor(radii.length * 0.4)] * 0.9)
    anchors.path(sub, r)
  }
  const solidTube = (pts, radii, step) => {
    const sp = [], sr = []
    for (let j = 0; j < pts.length; j += step) { sp.push(pts[j]); sr.push(radii[j] * 0.92) }
    const last = pts.length - 1
    if ((pts.length - 1) % step) { sp.push(pts[last]); sr.push(radii[last] * 0.92) }
    solid.tube(sp, sr, 6, { color: '#000' })
  }

  // generic integrated limb: starts at p0 going along d0
  const growPath = (p0, d0, length, r0, rTip, { lift = 0.2, droop = 0.35, turn = 0.25, step = 10, seed = 0 } = {}) => {
    const pts = [p0.toArray()], radii = []
    const p = p0.clone(), d = d0.clone().normalize()
    const n = Math.max(3, Math.ceil(length / step))
    const side = new V3()
    for (let k = 0; k < n; k++) {
      const u = k / n
      radii.push(lerp(r0, rTip, Math.pow(u, 0.8)))
      side.crossVectors(d, new V3(0, 1, 0)).normalize()
      const w = N.n3(seed + u * 2.2, seed * 0.7, 3.3)
      d.addScaledVector(side, w * turn * 0.2)
      d.y += (lift * (1 - u) - droop * u * u) * 0.12
      d.normalize()
      p.addScaledVector(d, length / n)
      pts.push(p.toArray())
    }
    radii.push(rTip)
    return { pts, radii }
  }

  // scatter leaf masses along a limb; everyM is the spacing in metres
  const clumpAlong = (group, pts, radii, from, everyM, sizeBase, sizeK, spread, tint, type = 0) => {
    let len = 0
    for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1], pts[j][2] - pts[j - 1][2])
    const stride = Math.max(1, Math.round(everyM / Math.max(1, len / pts.length)))
    for (let j = Math.floor(pts.length * from); j < pts.length; j += stride) {
      if (rng.next() > fol) continue
      const p = pts[j], r = radii[j]
      const o = r * 0.6 + spread
      addClump(group, p[0] + rng.range(-o, o), p[1] + rng.range(-o * 0.3, o * 0.9), p[2] + rng.range(-o, o), sizeBase + r * sizeK + rng.range(0, sizeBase * 0.5), tint + rng.range(-0.2, 0.2), type)
    }
  }

  // ---------------------------------------------------------------------------------------------
  // boughs
  const boughDefs = Y.boughs.map((b) => ({ ...b }))
  // extra crown limbs that fill the dome of the canopy
  for (let k = 0; k < 7; k++) {
    const th = (k / 7) * Math.PI * 2 + rng.range(-0.3, 0.3)
    const from = Y.crownBase + 40 + k * 70
    const d = rng.range(330, 560)
    boughDefs.push({ name: `Crown Limb ${k + 1}`, end: [tx + Math.cos(th) * d, from + rng.range(260, 420), tz + Math.sin(th) * d], from, r: 17, sag: -20, crown: true })
  }
  const boughRecords = []
  for (let bi = 0; bi < boughDefs.length; bi++) {
    const B = boughDefs[bi]
    const E = new V3(...B.end)
    const dir = new V3(E.x - tx, 0, E.z - tz)
    const hd = dir.length()
    dir.normalize()
    const side0 = new V3(-dir.z, 0, dir.x)
    const S = new V3(tx + dir.x * trunkR(B.from) * 0.55, B.from, tz + dir.z * trunkR(B.from) * 0.55)
    const len = S.distanceTo(E) + (B.sag > 0 ? B.sag * 1.5 : 0)
    const step = B.crown ? 10 : B.r > 25 ? 9 : 14
    const n = Math.ceil(len / step)
    const pts = [], radii = []
    const meander = Math.min(hd * 0.06, 90) * (B.crown ? 0.5 : 1)
    const ph = rng.range(0, 6)
    for (let k = 0; k <= n; k++) {
      const t = k / n
      const tt = Math.pow(t, 0.92)
      const p = new V3().lerpVectors(S, E, tt)
      const arch = B.sag * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 1.0)
      p.y += arch
      p.addScaledVector(side0, meander * Math.sin(t * Math.PI * 1.6 + ph) * Math.sin(Math.PI * t) * 0.9)
      p.y += 14 * Math.sin(t * 17 + ph) * t * (1 - t) * 4
      pts.push(p.toArray())
      const swell = 1 + 1.1 * Math.exp(-t * 16)
      radii.push(Math.max(4.5, B.r * 1.25 * Math.pow(1 - t, 0.6) * swell + 4) * (1 + 0.05 * N.n3(t * 30 + ph, bi, 1)))
    }
    limb(pts, radii, { seed: bi * 3.7, base: bi % 2 ? barkMid : barkGrey })
    registerAnchors(pts, radii, 36)
    solidTube(pts, radii, 3)
    const group = B.crown ? 'crown' : `b${bi}`
    boughRecords.push({ B, pts, radii, group, bi })

    // canopy along the bough
    clumpAlong(group, pts, radii, B.crown ? 0.12 : 0.3, B.crown ? 75 : 95, 48, 0.7, 30, B.crown ? 0.2 : 0, 1)
    // sub-branches
    const nSub = Math.round(len / (B.crown ? 85 : 130))
    for (let s = 0; s < nSub; s++) {
      const t = 0.14 + (0.86 * (s + rng.range(0.1, 0.9))) / nSub
      const j = Math.min(n - 1, Math.floor(t * n))
      const p = new V3(...pts[j]), q = new V3(...pts[j + 1])
      const tan = q.clone().sub(p).normalize()
      const sd = new V3().crossVectors(new V3(0, 1, 0), tan).normalize()
      const sgn = s % 2 ? 1 : -1
      const d1 = tan.clone().multiplyScalar(0.55).addScaledVector(sd, sgn * rng.range(0.6, 1.0)).add(new V3(0, rng.range(0.15, 0.6), 0)).normalize()
      const L = (B.crown ? rng.range(90, 180) : rng.range(160, 330)) * (1 - t * 0.35)
      const rb = Math.max(2.4, radii[j] * 0.42)
      const g1 = growPath(p, d1, L, rb, 1.2, { lift: 0.9, droop: 0.9, turn: 0.4, step: 14, seed: bi * 10 + s })
      limb(g1.pts, g1.radii, { seed: s, base: barkMid })
      registerAnchors(g1.pts, g1.radii, 40, 1.5)
      if (rb > 5) solidTube(g1.pts, g1.radii, 4)
      clumpAlong(group, g1.pts, g1.radii, 0.3, 50, 24, 0.8, 12, B.crown ? 0.25 : 0.05, 0)
      // twigs
      const nT = 2 + Math.floor(rng.next() * 3)
      for (let w = 0; w < nT; w++) {
        const u = 0.28 + (0.7 * (w + rng.next() * 0.8)) / nT
        const jj = Math.min(g1.pts.length - 2, Math.floor(u * g1.pts.length))
        const pp = new V3(...g1.pts[jj]), qq = new V3(...g1.pts[jj + 1])
        const tt2 = qq.clone().sub(pp).normalize()
        const sd2 = new V3().crossVectors(new V3(0, 1, 0), tt2).normalize()
        const dd = tt2.clone().multiplyScalar(0.5).addScaledVector(sd2, (w % 2 ? 1 : -1) * rng.range(0.6, 1)).add(new V3(0, rng.range(0.1, 0.5), 0)).normalize()
        const Lw = rng.range(50, 100) * (1 - u * 0.4)
        const g2 = growPath(pp, dd, Lw, Math.max(0.9, g1.radii[jj] * 0.5), 0.5, { lift: 0.8, droop: 1.1, turn: 0.5, step: 13, seed: w + s * 5 + bi })
        limb(g2.pts, g2.radii, { seed: w, base: barkMid })
        if (g2.radii[0] > 1.6) registerAnchors(g2.pts, g2.radii, 45, 0.9)
        const tip = g2.pts[g2.pts.length - 1]
        addClump(group, tip[0] + rng.range(-8, 8), tip[1] + rng.range(-3, 8), tip[2] + rng.range(-8, 8), rng.range(28, 46), (B.crown ? 0.25 : 0.05) + rng.range(-0.2, 0.2), 0)
        clumpAlong(group, g2.pts, g2.radii, 0.25, 45, 16, 0.5, 6, 0.05, 0)
      }
    }
    if (bi % 2 === 0) await ctx.yield()
  }

  // crown masses: huge leaf domes around the top of the trunk and the limbs' ends
  {
    const nBig = Math.round(110 * fol)
    for (let k = 0; k < nBig; k++) {
      const th = rng.range(0, Math.PI * 2)
      const rr = Math.sqrt(rng.next()) * 620
      const dome = Math.sqrt(Math.max(0, 1 - (rr / 680) * (rr / 680)))
      const y = Y.crownBase + 60 + rng.next() * 640 * dome + 80 * dome
      addClump('crown', tx + Math.cos(th) * rr, y, tz + Math.sin(th) * rr, rng.range(110, 210), 0.3 + 0.35 * (y - Y.crownBase) / 700 + rng.range(-0.2, 0.2), 1)
    }
    // a bright golden cap at the very top
    for (let k = 0; k < 8; k++) addClump('crown', tx + rng.range(-110, 110), Y.top - 90 + rng.range(-30, 90), tz + rng.range(-110, 110), rng.range(90, 150), 0.8, 1)
  }

  // ---------------------------------------------------------------------------------------------
  // roots: arch out of the cloud sea and dive back in
  for (let ri = 0; ri < Y.roots.length; ri++) {
    const R = Y.roots[ri]
    const to = new V3(R.to[0], -60, R.to[1]), from = new V3(tx, -60, tz)
    const hd = Math.hypot(to.x - from.x, to.z - from.z)
    const dir = new V3(to.x - from.x, 0, to.z - from.z).normalize()
    const side = new V3(-dir.z, 0, dir.x)
    const n = Math.ceil(hd / 9)
    const pts = [], radii = []
    const ph = rng.range(0, 6)
    for (let k = 0; k <= n; k++) {
      const t = k / n
      const p = from.clone().addScaledVector(dir, trunkR(30) * 0.5 + (hd - trunkR(30) * 0.5) * t)
      p.y = -60 + (R.apex + 60) * Math.pow(Math.sin(Math.PI * t), 0.85) + 20 * Math.sin(t * 13 + ph) * t * (1 - t) * 4
      p.addScaledVector(side, 70 * Math.sin(t * 4.2 + ph) * Math.sin(Math.PI * t))
      pts.push(p.toArray())
      radii.push(Math.max(10, 62 * Math.pow(1 - t, 0.7) * (1 + 0.8 * Math.exp(-t * 12)) + 12) * (1 + 0.06 * N.n3(t * 20, ri, 2)))
    }
    limb(pts, radii, { seed: ri * 5 + 40, base: barkGrey })
    registerAnchors(pts, radii, 36)
    solidTube(pts, radii, 3)
    // thin tendrils reaching into the clouds
    for (let w = 0; w < 5; w++) {
      const t = 0.15 + 0.7 * ((w + rng.next()) / 5)
      const j = Math.floor(t * n)
      const p = new V3(...pts[j])
      const g = growPath(p, new V3(rng.range(-0.5, 0.5), -0.5, rng.range(-0.5, 0.5)).addScaledVector(side, (w % 2 ? 1 : -1) * 0.7), rng.range(120, 260), radii[j] * 0.4, 3, { lift: -0.5, droop: -0.5, turn: 0.8, step: 12, seed: w + ri * 7 })
      limb(g.pts, g.radii, { seed: w, base: barkGrey })
      registerAnchors(g.pts, g.radii, 50, 2)
    }
    pois.push({ type: 'perch', x: pts[Math.floor(n / 2)][0], y: pts[Math.floor(n / 2)][1] + radii[Math.floor(n / 2)] + 2, z: pts[Math.floor(n / 2)][2], name: 'Root arch' })
    // a little moss on the roots as clumps (foliage)
    clumpAlong(`r${ri}`, pts.slice(0, Math.floor(n * 0.7)), radii.slice(0, Math.floor(n * 0.7)), 0.1, 90, 14, 0.4, 12, -0.4, 0)
  }

  // trunk anchors: stacked cylinders the tether can wrap
  for (let y = 0; y < Y.top - 100; y += 100) anchors.cylinder(tx, y, tz, trunkR(y + 50) * 0.92, 100)
  // a ring of anchors at the crown where the limbs part
  for (let k = 0; k < 6; k++) {
    const th = (k / 6) * Math.PI * 2
    anchors.point(tx + Math.cos(th) * 60, Y.crownBase + 20 + k * 40, tz + Math.sin(th) * 60, 6)
  }

  // ---------------------------------------------------------------------------------------------
  // POIs: apples on boughs, perches
  for (const rec of boughRecords) {
    if (rec.B.crown) {
      if (rec.bi % 2 === 0) {
        const j = Math.floor(rec.pts.length * 0.8)
        pois.push({ type: 'perch', x: rec.pts[j][0], y: rec.pts[j][1] + rec.radii[j] + 2, z: rec.pts[j][2], name: 'Crown perch' })
      }
      continue
    }
    for (const t of [0.35, 0.55, 0.75, 0.92]) {
      const j = Math.floor(t * (rec.pts.length - 1))
      const p = rec.pts[j]
      pois.push({ type: 'apple-spot', x: p[0], y: p[1] + rec.radii[j] + 1.5, z: p[2], name: rec.B.name })
    }
    const j = Math.floor(0.62 * (rec.pts.length - 1))
    pois.push({ type: 'perch', x: rec.pts[j][0], y: rec.pts[j][1] + rec.radii[j] + 2, z: rec.pts[j][2], name: rec.B.name })
  }
  pois.push({ type: 'perch', x: tx, y: Y.top, z: tz, name: 'Top of the World Tree' })

  ctx.addBuilder(bark, { material: 'world', chunk: 300, castShadow: true })

  // ---------------------------------------------------------------------------------------------
  // leaf clumps (instanced, foliage material)
  {
    const CN = new Noise('ygg-leaf')
    const lrng = ctx.rng('ygg-leafcards')
    const makeBlob = (cx, cy, cz, r, sd, nLeaves, lobeTint = 1) => {
      let g = new THREE.IcosahedronGeometry(1, 1)
      g.deleteAttribute('normal'); g.deleteAttribute('uv')
      g = mergeVertices(g)
      const pa = g.attributes.position
      const cols = new Float32Array(pa.count * 3), surf = new Float32Array(pa.count * 4)
      const disp = (x, y, z) => 1 + 0.3 * CN.n3(x * 1.8 + sd, y * 1.8, z * 1.8)
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i)
        const d = disp(x, y, z)
        pa.setXYZ(i, x * d * r + cx, y * d * r * 0.88 + cy, z * d * r + cz)
        const h = clamp(y * 0.5 + 0.5, 0, 1)
        const patch = 0.78 + 0.5 * CN.n3(x * 2.6 + sd, y * 2.6, z * 2.6)
        const k = (0.36 + 0.95 * Math.pow(h, 1.4)) * lobeTint * patch
        cols[i * 3] = k * (0.9 + 0.3 * h); cols[i * 3 + 1] = k; cols[i * 3 + 2] = k * (0.9 - 0.2 * h)
        surf[i * 4] = KIND.LEAF; surf[i * 4 + 1] = 0.5; surf[i * 4 + 2] = 0.25 + 0.75 * h; surf[i * 4 + 3] = 0.8
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
      g.setAttribute('surf', new THREE.BufferAttribute(surf, 4))
      g.computeVertexNormals()
      // leaf cards: shaggy fringe so the silhouette reads as foliage, not smooth balls
      const P = [], Nn = [], C = [], S = [], I = []
      const dir = new V3(), side = new V3(), tip = new V3(), base = new V3()
      for (let k = 0; k < nLeaves; k++) {
        dir.set(lrng.gauss(), lrng.gauss() + 0.35, lrng.gauss()).normalize()
        const d = disp(dir.x, dir.y, dir.z)
        base.set(cx + dir.x * d * r * 0.97, cy + dir.y * d * r * 0.88 * 0.97, cz + dir.z * d * r * 0.97)
        side.crossVectors(dir, new V3(0.3, 1, 0.2)).normalize()
        const L = r * lrng.range(0.5, 0.85), W = L * 0.5
        tip.copy(base).addScaledVector(dir, L); tip.y -= L * 0.5
        const mid = base.clone().addScaledVector(dir, L * 0.45)
        const nrm = dir.clone().multiplyScalar(0.6).add(new V3(0, 0.8, 0)).normalize()
        const h = clamp(dir.y * 0.5 + 0.5, 0, 1)
        const kk = (0.55 + 0.7 * h) * lobeTint * lrng.range(0.85, 1.2)
        const vs = [base, mid.clone().addScaledVector(side, W / 2), tip, mid.clone().addScaledVector(side, -W / 2)]
        const b0 = P.length / 3
        for (const v of vs) { P.push(v.x, v.y, v.z); Nn.push(nrm.x, nrm.y, nrm.z); C.push(kk * 1.05, kk, kk * 0.72); S.push(KIND.LEAF, 0.45, 0.4 + 0.6 * h, 0.7) }
        I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3)
      }
      if (nLeaves) {
        const lg = new THREE.BufferGeometry()
        lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
        lg.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3))
        lg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
        lg.setAttribute('surf', new THREE.Float32BufferAttribute(S, 4))
        lg.setIndex(I)
        return mergeGeometries([g, lg])
      }
      return g
    }
    const blobGeo = makeBlob(0, 0, 0, 1, 0, 5)
    // a leaf mass: a core with lobes around and on top
    const lobes = [[0, 0, 0, 1.0, 1.0], [0.85, -0.1, 0.2, 0.62, 0.9], [-0.75, -0.05, 0.45, 0.66, 1.1], [0.2, 0.62, 0.15, 0.62, 1.15]]
    const clusterGeo = mergeGeometries(lobes.map((l, i) => makeBlob(l[0], l[1], l[2], l[3], i * 7.7, 4, l[4])))
    const palette = ['#33643f', '#427f3f', '#68983a', '#9db03a', '#d6a83a', '#eab24a'].map(lin)
    const leafMat = worldMaterial({ name: 'ygg-leaf', side: THREE.DoubleSide, bend: LEAF_BEND, fragExtra: LEAF_FRAG })
    const dummy = new THREE.Object3D()
    const tc = new THREE.Color()
    let total = 0, leafTris = 0
    for (const [name, arr] of clumpGroups) {
      const count = arr.length / 5
      const im = new THREE.InstancedMesh(name.endsWith(':1') ? clusterGeo : blobGeo, leafMat, count)
      im.name = `ygg-leaves-${name}`
      for (let i = 0; i < count; i++) {
        const o = i * 5
        const s = arr[o + 3]
        dummy.position.set(arr[o], arr[o + 1], arr[o + 2])
        // shelf-like masses: wider than tall, random yaw/tilt so no two clumps repeat
        const h1 = CN.n2(i * 0.73, 4.1) * 0.5 + 0.5, h2 = CN.n2(i * 1.31, 7.7) * 0.5 + 0.5
        dummy.rotation.set((h1 - 0.5) * 0.5, ((i * 2.399) % 6.283), (h2 - 0.5) * 0.5)
        dummy.scale.set(s * (1.0 + 0.35 * h1), s * (0.62 + 0.25 * h2), s * (1.0 + 0.3 * h2))
        dummy.updateMatrix()
        im.setMatrixAt(i, dummy.matrix)
        const t = clamp(arr[o + 4], 0, 1) * (palette.length - 1)
        const a = Math.floor(t)
        tc.copy(palette[a]).lerp(palette[Math.min(palette.length - 1, a + 1)], t - a).multiplyScalar(0.8 + 0.4 * CN.n2(i * 0.37, 1.1))
        im.setColorAt(i, tc)
      }
      im.instanceMatrix.needsUpdate = true
      im.instanceColor.needsUpdate = true
      im.castShadow = false
      im.receiveShadow = true
      im.computeBoundingSphere()
      ctx.add(im)
      total += count
      leafTris += count * im.geometry.index.count / 3
    }
    ctx.info.yggdrasilLeafClumps = total
    ctx.info.yggdrasilBarkTris = bark.triangleCount
    console.info('[yggdrasil] clumps', total, 'leaf tris', leafTris, 'bark tris', bark.triangleCount, 'anchors', anchors.count)
  }

  // ---------------------------------------------------------------------------------------------
  // drifting golden motes around the canopy and the East Bough
  {
    const NM = Math.round(1400 * Math.min(1, ctx.tier.particles ?? 1))
    const P = new Float32Array(NM * 3), S = new Float32Array(NM * 4)
    const east = boughRecords[0]
    for (let i = 0; i < NM; i++) {
      let x, y, z
      if (i % 2 === 0) { // along the East Bough
        const j = Math.floor(rng.range(0.3, 1) * (east.pts.length - 1)), p = east.pts[j]
        x = p[0] + rng.range(-90, 90); y = p[1] + rng.range(-60, 40); z = p[2] + rng.range(-90, 90)
      } else {
        const th = rng.range(0, Math.PI * 2), rr = Math.sqrt(rng.next()) * 600
        x = tx + Math.cos(th) * rr; y = rng.range(Y.crownBase - 100, Y.top); z = tz + Math.sin(th) * rr
      }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z
      S[i * 4] = rng.next(); S[i * 4 + 1] = rng.range(0.5, 1.5); S[i * 4 + 2] = rng.range(0.6, 1.8); S[i * 4 + 3] = rng.next()
    }
    const mg = new THREE.BufferGeometry()
    mg.setAttribute('position', new THREE.BufferAttribute(P, 3))
    mg.setAttribute('seed', new THREE.BufferAttribute(S, 4))
    mg.boundingSphere = new THREE.Sphere(new V3(tx + 800, 1100, tz + 600), 2400)
    const pm = new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime }, vertexShader: MOTE_VS, fragmentShader: MOTE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    const pts = new THREE.Points(mg, pm)
    pts.frustumCulled = false
    pts.renderOrder = 6
    ctx.add(pts)
  }

  // ---------------------------------------------------------------------------------------------
  // views
  const east = boughRecords[0]
  const je = Math.floor(east.pts.length * 0.93)
  const pe = east.pts[je]
  ctx.layout.VIEWS.yggdrasilFar = [[820, 820, 820], [-1500, 1080, -1300]]
  ctx.layout.VIEWS.yggdrasilBough = [[pe[0] + 140, pe[1] - 260, pe[2] + 380], [pe[0] - 250, pe[1] + 10, pe[2] - 220]]
  ctx.layout.VIEWS.eastBough = [[260, 330, 380], [-250, 1010, -200]]
  ctx.layout.VIEWS.eastBoughLow = [[-60, 340, 120], [60, 1000, -250]]
  ctx.layout.VIEWS.yggdrasilBase = [[-1000, 160, -700], [-1550, 300, -1350]]
}
