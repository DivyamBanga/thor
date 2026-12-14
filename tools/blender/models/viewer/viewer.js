// Standalone check that built GLBs load in three.js: GLTFLoader + MeshoptDecoder, AgX, warm sun + sky fill.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const q = new URLSearchParams(location.search)
const asset = q.get('asset') || 'thor'
const view = q.get('view') || 'q34'
const pose = q.get('pose') || ''
const W = +(q.get('w') || 900), H = +(q.get('h') || 1100)
const url = q.get('url') // served path, e.g. /@fs/C:/.../out/thor.glb (see shoot.mjs)
const metaUrl = q.get('meta')

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1); renderer.setSize(W, H)
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = +(q.get('exp') || 1.0)
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(q.get('bg') || '#5b6f8f')
const pm = new THREE.PMREMGenerator(renderer)
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = 0.45
scene.add(new THREE.HemisphereLight('#9dbcff', '#5a4636', 1.1))
const sun = new THREE.DirectionalLight('#ffcf9a', 3.4)
sun.position.set(-3.5, 3.2, -3.0) // low warm sun
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 3, bottom: -1, near: 0.5, far: 15 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02
scene.add(sun)
const fill = new THREE.DirectionalLight('#7fa6ff', 0.7); fill.position.set(3, 2, 3); scene.add(fill)
const ground = new THREE.Mesh(new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4d5f48', roughness: 1 }))
ground.receiveShadow = true; scene.add(ground)

const cam = new THREE.PerspectiveCamera(28, W / H, 0.05, 60)
const VIEWS = { // azimuth deg (0 = from front, character faces -z), elevation deg, distance, target y
  front: [0, 6, 6.2, 1.05], back: [180, 8, 6.2, 1.05], q34: [38, 10, 6.0, 1.05], backq: [148, 12, 6.0, 1.05], side: [90, 4, 6.2, 1.05],
  face: [18, 2, 1.1, 1.84], faceside: [78, 2, 1.1, 1.82], torso: [30, 8, 2.6, 1.35], torsoback: [150, 8, 2.6, 1.35], legs: [32, 6, 2.6, 0.55], hands: [50, 5, 1.7, 0.95],
  head34: [150, 8, 1.2, 1.78], pony: [180, 6, 1.4, 1.5],
  obj: [30, 14, 1.25, 0.05], objfront: [0, 3, 1.25, 0.05], objside: [90, 3, 1.25, 0.05], objtop: [10, 60, 1.1, 0.2], objback: [180, 10, 1.25, 0.05], props: [0, 16, 8.5, 0.3], props34: [28, 26, 7.5, 0.3], propsback: [180, 20, 8.5, 0.3],
  hammerhead: [25, 14, 0.75, 0.25], hammerhead2: [-25, 14, 0.75, 0.25], hammerbottom: [200, 30, 0.7, -0.2], hammerface: [0, 2, 0.55, 0.255],
}
const v = (q.get('cam') ? q.get('cam').split(',').map(Number) : VIEWS[view] || VIEWS.q34)
const az = v[0] * Math.PI / 180, el = v[1] * Math.PI / 180, d = v[2], ty = v[3], tx = v[4] || 0, tz = v[5] || 0
cam.position.set(tx + Math.sin(az) * Math.cos(el) * d, ty + Math.sin(el) * d, tz - Math.cos(az) * Math.cos(el) * d)
cam.lookAt(tx, ty, tz)

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const rad = (d) => d * Math.PI / 180
const qa = (ax, ay, az_, deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ax, ay, az_).normalize(), rad(deg))
const POSES = {
  armsUp: { upperArmL: qa(1, 0, 0, 170), upperArmR: qa(1, 0, 0, 170) },
  armsFwd: { upperArmL: qa(1, 0, 0, 90), upperArmR: qa(1, 0, 0, 90), forearmL: qa(1, 0, 0, 25), forearmR: qa(1, 0, 0, 25) },
  armsOut: { upperArmL: qa(0, 0, 1, -90), upperArmR: qa(0, 0, 1, 90) },
  test150: { upperArmR: qa(1, 0, 0, 150), forearmR: qa(1, 0, 0, 60) },
  knees: { thighL: qa(1, 0, 0, 50), thighR: qa(1, 0, 0, 50), shinL: qa(1, 0, 0, -90), shinR: qa(1, 0, 0, -90), footL: qa(1, 0, 0, 40), footR: qa(1, 0, 0, 40) },
  spine: { spine: qa(1, 0, 0, -20), chest: qa(1, 0, 0, -20), upperArmL: qa(1, 0, 0, 20), upperArmR: qa(1, 0, 0, 20) },
  stride: { thighL: qa(1, 0, 0, 40), shinL: qa(1, 0, 0, -50), thighR: qa(1, 0, 0, -30), upperArmL: qa(1, 0, 0, -35), upperArmR: qa(1, 0, 0, 40), forearmR: qa(1, 0, 0, 50), pelvis: qa(0, 1, 0, 10), head: qa(0, 1, 0, 25) },
  headTurn: { neck: qa(0, 1, 0, 25), head: qa(1, 0, 0, -15) },
}

const info = { asset, bones: {} }
loader.load(url, (gltf) => {
  const root = gltf.scene
  scene.add(root)
  root.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false }
    if (o.isBone) { o.updateWorldMatrix(true, false); info.bones[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4)) }
    if (o.isMesh && o.material && o.material.name === 'rune') { o.material.emissive = new THREE.Color('#9fd8ff'); o.material.emissiveIntensity = +(q.get('glow') || 1.5) }
  })
  if (asset === 'thor' && pose) {
    for (const [name, quat] of Object.entries(POSES[pose] || {})) { const b = root.getObjectByName(name); if (b) b.quaternion.copy(quat) }
  }
  if (asset === 'props') {
    const names = []; const kids = [...root.children]
    fetch(metaUrl).then((r) => r.json()).then((meta) => {
      kids.forEach((k, i) => {
        const col = i % 5, row = Math.floor(i / 5)
        const m = meta.find((e) => e.mesh === k.name)
        k.position.set((col - 2) * 1.3, (m && m.restHeight) || 0, row * -1.3 + 0.65)
        if (m) {
          const c = m.collider; let g
          if (c.shape === 'box') g = new THREE.BoxGeometry(c.halfExtents[0] * 2, c.halfExtents[1] * 2, c.halfExtents[2] * 2)
          else if (c.shape === 'cylinder') g = new THREE.CylinderGeometry(c.radius, c.radius, c.halfHeight * 2, 24)
          else if (c.shape === 'ball') g = new THREE.SphereGeometry(c.radius, 16, 12)
          else if (c.shape === 'hull') { g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(c.points, 3)) }
          if (g && q.get('colliders')) {
            const w = c.shape === 'hull' ? new THREE.Points(g, new THREE.PointsMaterial({ color: '#00ff88', size: 5, sizeAttenuation: false })) : new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: '#00ff88' }))
            w.position.copy(k.position); scene.add(w)
          }
        }
        k.traverse((o) => { if (o.isMesh) { const tris = o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; names.push([k.name, tris]) } })
      })
      info.props = names
    })
  }
  let tris = 0
  root.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 })
  info.tris = tris
  if (q.get('anim')) { /* reserved */ }
  renderer.render(scene, cam)
  setTimeout(() => { renderer.render(scene, cam); window.__info = info; window.__ready = true }, 400)
}, undefined, (e) => { console.error('load failed', e); window.__err = String(e); window.__ready = true })
