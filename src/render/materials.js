// The Asgard material family: MeshStandardMaterial (PBR, shadows, sky reflections) patched with
// procedural surfaces chosen per vertex, baked AO, sky rim light, lightning fill and aerial perspective.
import * as THREE from 'three'
import { U } from './uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL, SURFACE_GLSL } from './glsl.js'
import { TEX } from './textures.js'

// Surface kinds. Stored per vertex in surf.x
export const KIND = {
  PLAIN: 0, STONE: 1, WOOD: 2, GOLD: 3, IRON: 4, SHINGLE: 5, TURF: 6, ROCK: 7,
  CLOTH: 8, RUNE: 9, SNOW: 10, SHIELD: 11, LEAF: 12, THATCH: 13, PAINT: 14, MARBLE: 15,
}

// Default roughness per kind (surf.w), used when a style does not give one.
export const KIND_ROUGH = [0.8, 0.86, 0.78, 0.32, 0.55, 0.82, 0.92, 0.9, 0.85, 0.4, 0.6, 0.3, 0.75, 0.95, 0.7, 0.45]

let uid = 0

/**
 * Create a world material.
 * opts.bend   GLSL run in the vertex shader after the world transform. It may change `vec3 wp`
 *             (world position) and can read `vec3 wpRest` (undisplaced), `vec4 vSurfIn` and uniforms.
 * opts.side, opts.alphaTest, opts.transparent, opts.flatShading, opts.envMapIntensity, opts.name
 * opts.fragExtra  GLSL appended inside main() after surface detail (can edit diffuseColor, so)
 * opts.noDetail   skip procedural surface detail (cheap)
 */
export function worldMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    side: opts.side ?? THREE.FrontSide,
    flatShading: !!opts.flatShading,
    transparent: !!opts.transparent,
    alphaTest: opts.alphaTest ?? 0,
    envMapIntensity: opts.envMapIntensity ?? 1,
    depthWrite: opts.depthWrite ?? true,
  })
  m.name = opts.name || 'world'
  const key = `world:${opts.bend ? hashStr(opts.bend) : 0}:${opts.fragExtra ? hashStr(opts.fragExtra) : 0}:${opts.noDetail ? 1 : 0}:${opts.name === 'foliage' ? 1 : 0}`
  m.customProgramCacheKey = () => key
  m.userData.uid = ++uid
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U)
    if (!opts.noDetail) Object.assign(shader.uniforms, TEX)
    patchVertex(shader, opts)
    patchFragment(shader, opts)
  }
  return m
}

function patchVertex(shader, opts) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
${UNIFORMS_GLSL}
${NOISE_GLSL}
attribute vec4 surf;
varying vec4 vSurf;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldRest;`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  {
    mat3 nm = mat3(modelMatrix);
    #ifdef USE_INSTANCING
      nm = nm * mat3(instanceMatrix);
    #endif
    vWorldNormal = normalize(nm * objectNormal);
  }`)
    .replace('#include <project_vertex>', `
  vSurf = surf;
  vec4 vSurfIn = surf;
  vec4 wp4 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp4 = instanceMatrix * wp4;
  #endif
  wp4 = modelMatrix * wp4;
  vec3 wpRest = wp4.xyz;
  vec3 wp = wpRest;
  ${opts.bend || ''}
  vWorldPos = wp;
  vWorldRest = wpRest;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;`)
}

function patchFragment(shader, opts) {
  const leafCut = opts.name === 'foliage' && !opts.noDetail // canopy material of the nature/isles modules
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
${UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${SURFACE_GLSL}
varying vec4 vSurf;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldRest;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
  int kind = int(vSurf.x + 0.5);
  float yawq = (vSurf.x - float(kind)) * 2.5; // frame yaw packed by GeoBuilder: quarter turns, -0.5..0.5
  vec3 wN = normalize(vWorldNormal);
  float footprint = length(fwidth(vWorldPos));
  float lod = smoothstep(0.035, 0.22, footprint);
  ${opts.noDetail
    ? 'SurfaceOut so; so.color = diffuseColor.rgb; so.height = 0.0; so.rough = vSurf.w; so.metal = 0.0; so.glow = 0.0; so.tao = 1.0; so.dn = vec3(0.0);'
    : 'SurfaceOut so = surfaceDetail(kind, vWorldPos, wN, diffuseColor.rgb, vSurf.w, lod, yawq);'}
  ${leafCut ? `
  if (kind == 12) {
    // leaf-scale detail on canopies: patchy leaf clusters lit from many angles, with the canopy
    // dissolving into ragged leaf-shaped holes toward its silhouette (world-fixed, so it never swims)
    vec3 lq = vWorldRest * 5.5;
    float lf = vnoise3(lq) * 0.65 + vnoise3(lq * 2.1 + 3.0) * 0.35;
    float lf2 = vnoise3(lq * 0.5 + 9.0);
    float ndvL = abs(dot(wN, normalize(cameraPosition - vWorldPos)));
    if (lf < 0.24 + 0.34 * pow(1.0 - ndvL, 2.0)) discard;
    so.color *= mix(0.62, 1.2, lf2) * mix(vec3(0.92, 0.96, 0.82), vec3(1.1, 1.06, 0.92), lf);
    so.dn = (vec3(vnoise3(lq + 3.1), vnoise3(lq + 7.7), vnoise3(lq + 11.3)) - 0.5) * 1.2 * uDetail;
  }` : ''}
  diffuseColor.rgb = so.color;
  ${opts.fragExtra || ''}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = so.rough;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = so.metal;')
    .replace('#include <normal_fragment_maps>', opts.noDetail ? '#include <normal_fragment_maps>' : `#include <normal_fragment_maps>
  normal = bumpNormal(-vViewPosition, normal, so.height, 0.045 * (1.0 - lod), faceDirection);
  normal = normalize(normal + (viewMatrix * vec4(so.dn, 0.0)).xyz * faceDirection);`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // the faint 'pop' glow on gold, leaves and stone is a daylight choice: at night it outshines the
  // moonlit city, so fade it. PLAIN (lamps, windows, fire) and RUNE glows, and strong glows, stay
  float pop = (kind == 0 || kind == 9) ? 0.0 : 1.0 - smoothstep(0.55, 0.75, vSurf.y);
  float popGlow = vSurf.y * (1.0 - 0.85 * uNight * pop);
  totalEmissiveRadiance += diffuseColor.rgb * (popGlow + so.glow) * uGlowScale;`)
    .replace('#include <aomap_fragment>', `
  {
    float ao = clamp(vSurf.z, 0.0, 1.0) * so.tao;
    reflectedLight.indirectDiffuse *= ao;
    reflectedLight.indirectSpecular *= mix(ao, 1.0, 0.25);
    reflectedLight.directDiffuse *= mix(1.0, ao, 0.3);
    float ndv = saturate(dot(normal, normalize(vViewPosition)));
    // painterly sky rim so silhouettes separate from the haze
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSkyAmbient * pow(1.0 - ndv, 4.0) * 0.45 * ao;
    // warm bounce from sunlit ground on downward faces
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunColor * 0.035 * saturate(-wN.y) * ao;
    // lightning flash lights everything near the strike
    float fd = length(vWorldPos - uFlashPos);
    float flash = uFlash * (0.25 + 1.6 / (1.0 + fd * fd * 0.00002));
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.62, 0.74, 1.0) * flash * (0.35 + 0.65 * ao);
  }`)
    .replace('#include <fog_fragment>', `gl_FragColor.rgb = atmosphere(gl_FragColor.rgb, vWorldPos, cameraPosition);
  // never let a bad pixel poison bloom (a NaN spreads into a black square)
  if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);`)
}

function hashStr(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

// A simple unlit material that still gets atmosphere, for glowing or emissive-only things.
export function glowMaterial({ color = '#ffffff', intensity = 2, transparent = false, opacity = 1, side = THREE.FrontSide, blending = THREE.NormalBlending, depthWrite = true, fog = true } = {}) {
  const col = new THREE.Color(color).multiplyScalar(intensity)
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: col }, uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      void main() {
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${SKY_GLSL}
      uniform vec3 uColor; uniform float uOpacity;
      varying vec3 vWp;
      void main() {
        vec3 c = uColor;
        ${fog ? 'c = atmosphere(c, vWp, cameraPosition);' : ''}
        gl_FragColor = vec4(c, uOpacity);
      }`,
    transparent,
    side,
    blending,
    depthWrite,
  })
}
