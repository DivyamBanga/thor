// Living flames: every brazier, lamp and beacon registered through GeoBuilder.flame() becomes a
// camera-facing billboard in one instanced draw, animated entirely in the shader.
import * as THREE from 'three'
import { FLAMES } from './builder.js'
import { U } from '../render/uniforms.js'
import { UNIFORMS_GLSL, NOISE_GLSL, SKY_GLSL } from '../render/glsl.js'

const VERT = /* glsl */ `
attribute vec4 aFlame; // base xyz, size
varying vec2 vUv;
varying float vPh;
varying float vI;
void main() {
  vec3 base = aFlame.xyz;
  float s = aFlame.w;
  vec3 toCam = cameraPosition - base;
  float dist = length(toCam);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  float ph = hash12(base.xz * 0.37 + base.y);
  float flick = 0.88 + 0.12 * sin(uTime * 8.3 + ph * 40.0) * sin(uTime * 5.1 + ph * 17.0);
  // far flames keep a minimum on-screen size and dim to match, so they twinkle instead of vanishing
  float grow = max(1.0, dist * 0.0021 / (0.8 * s));
  float w = 0.95 * s * grow, h = 3.3 * s * flick * grow;
  vec3 wp = base + right * (position.x * w) + vec3(0.0, position.y * h, 0.0);
  vUv = position.xy;
  vPh = ph;
  // haze between the camera and the flame (computed per vertex: flames are small)
  float t = clamp(atmosphere(vec3(1.0), wp, cameraPosition).r - atmosphere(vec3(0.0), wp, cameraPosition).r, 0.0, 1.0);
  vI = t / grow;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`

const FRAG = /* glsl */ `
varying vec2 vUv;
varying float vPh;
varying float vI;
void main() {
  float x = vUv.x, y = vUv.y;
  float t = uTime;
  // rising turbulence at three scales
  float n1 = vnoise2(vec2(x * 1.6 + vPh * 9.0, y * 1.8 - t * 1.9));
  float n2 = vnoise2(vec2(x * 3.8 - vPh * 5.0, y * 4.4 - t * 3.7));
  float n3 = vnoise2(vec2(x * 8.0 + vPh * 3.0, y * 9.0 - t * 6.5));
  float nn = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
  float xs = x + (n1 - 0.5) * 0.7 * y * y; // sway grows with height
  // envelope: broad at the coals, licking up into tongues
  float env = (1.0 - y) * (0.7 + 0.4 * y);
  float d = abs(xs) - env * (0.5 + 0.95 * nn);
  float body = smoothstep(0.06, -0.14, d);
  float tongues = smoothstep(0.12, 0.55, nn + (1.0 - y) * 0.8 - 0.38);
  float f = body * tongues * smoothstep(0.0, 0.12, y);
  float heat = clamp((1.0 - y) * 1.15 - abs(xs) * 0.9 + (nn - 0.5) * 0.6, 0.0, 1.0);
  vec3 c = mix(vec3(0.7, 0.07, 0.0) * 0.9, vec3(1.0, 0.4, 0.06) * 1.7, smoothstep(0.08, 0.42, heat));
  c = mix(c, vec3(1.0, 0.84, 0.52) * 2.8, smoothstep(0.55, 0.95, heat));
  gl_FragColor = vec4(c * f * vI, 1.0);
}`

export function buildFlames(ctx) {
  const n = FLAMES.length / 4
  if (!n) return null
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('aFlame', new THREE.InstancedBufferAttribute(new Float32Array(FLAMES), 4))
  g.instanceCount = n
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: UNIFORMS_GLSL + NOISE_GLSL + SKY_GLSL + VERT,
    fragmentShader: UNIFORMS_GLSL + NOISE_GLSL + FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.name = 'flames'
  mesh.frustumCulled = false
  mesh.renderOrder = 12
  ctx.scene.add(mesh)
  ctx.info.flames = n
  FLAMES.length = 0
  return mesh
}
