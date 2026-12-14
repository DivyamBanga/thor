// Loose props: barrels, crates, kegs, sacks, pots and shields stand about the city squares as Rapier
// dynamic bodies. They sleep until Thor runs, tumbles or glides into them (his kinematic body shoves
// them), and a crash landing or a hard wall hit throws everything close by outward.
// Meshes and collider shapes come from public/assets/models/props.glb + props.json (tools/blender/models).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { events } from '../core/events.js'
import { hash11 } from '../core/math.js'
import { GROUP, groups } from './rapier.js'
import { LANDMARKS, groundHeight } from '../world/layout.js'

const PER_SQUARE = 8 // clusters of one to three props
const KEEP_CLEAR = 16 // metres around trial start circles
// how often each kind turns up in a cluster
const WEIGHT = { barrel: 4, crate: 4, keg: 3, sack: 3, pot: 2, bucket: 2, hay: 2, shield_a: 1, shield_b: 1, shield_c: 1 }

export function createProps(ctx, { RAPIER, world }, keepClear = []) {
  const items = [] // { body, mesh, slot }
  const meshes = []
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
  const n = new THREE.Vector3(), v = new THREE.Vector3()
  let ready = false

  const base = import.meta.env.BASE_URL
  Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + 'assets/models/props.glb'),
    fetch(base + 'assets/models/props.json').then((r) => r.json()),
  ]).then(([gltf, kinds]) => build(gltf, kinds)).catch((e) => console.warn('props', e))

  function build(gltf, kinds) {
    const C = ctx.collision
    const pool = []
    for (const k of kinds) for (let i = 0; i < (WEIGHT[k.name] || 1); i++) pool.push(k)
    // spots: a ring of clusters just inside the edge of every city square and of the Thingstead
    const spots = []
    const T = LANDMARKS.thingstead
    let seed = 1
    // each square's paving is flat: city squares at the plateau height of their centre, the Thingstead on its pad
    const squares = (ctx.info.citySquares || []).map((q) => ({ ...q, top: groundHeight(q.x, q.z) }))
    squares.push({ x: T.x, z: T.z, r: T.radius, top: T.pad })
    for (const sq of squares) {
      for (let i = 0; i < PER_SQUARE; i++) {
        const a = hash11(seed++) * Math.PI * 2, r = sq.r * (0.7 + 0.22 * hash11(seed++))
        const n = 1 + Math.floor(hash11(seed++) * 3), b = hash11(seed++) * Math.PI * 2
        for (let j = 0; j < n; j++) {
          const x = sq.x + Math.cos(a) * r + Math.cos(b) * 1.2 * j, z = sq.z + Math.sin(a) * r + Math.sin(b) * 1.2 * j
          if (keepClear.some((c) => Math.hypot(c.x - x, c.z - z) < KEEP_CLEAR)) continue
          spots.push({ x, z, top: sq.top, kind: pool[Math.floor(hash11(seed++) * pool.length)], yaw: hash11(seed++) * Math.PI * 2 })
        }
      }
    }
    // one instanced mesh per kind; the glTF meshes sit at their centre of mass
    const byKind = new Map()
    for (const k of kinds) {
      const src = gltf.scene.getObjectByName(k.mesh)
      if (!src || !src.isMesh) continue
      byKind.set(k.name, { kind: k, src, list: [] })
    }
    for (const s of spots) {
      const K = byKind.get(s.kind.name)
      if (!K) continue
      // the paving itself, never a roof, bough or wall top over the square
      const gy = C.groundBelow(v.set(s.x, s.top + 4, s.z), 8, n)
      if (!isFinite(gy) || Math.abs(gy - s.top) > 1.5 || n.y < 0.92) continue
      const y = gy + s.kind.restHeight + 0.02
      if (C.overlapsSphere(v.set(s.x, y + 0.3, s.z), 0.45)) continue
      K.list.push({ x: s.x, y, z: s.z, yaw: s.yaw })
    }
    for (const K of byKind.values()) {
      if (!K.list.length) continue
      const mesh = new THREE.InstancedMesh(K.src.geometry, K.src.material, K.list.length)
      mesh.name = 'props-' + K.kind.name
      mesh.castShadow = true; mesh.receiveShadow = true
      mesh.frustumCulled = false
      ctx.scene.add(mesh)
      meshes.push(mesh)
      K.list.forEach((s, slot) => {
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw)
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(s.x, s.y, s.z).setRotation(q)
          .setLinearDamping(0.15).setAngularDamping(0.5)
          .setSleeping(true))
        world.createCollider(shapeDesc(RAPIER, K.kind.collider)
          .setMass(K.kind.mass).setFriction(0.7).setRestitution(0.15)
          .setCollisionGroups(groups(GROUP.PROP, GROUP.WORLD | GROUP.THOR | GROUP.PROP)), body)
        items.push({ body, mesh, slot })
        mesh.setMatrixAt(slot, m4.compose(p.set(s.x, s.y, s.z), q, one))
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    ready = true
    console.info(`[props] ${items.length} props`)
  }

  // a crash or a hard wall hit throws nearby props outward and up
  function blast(pos, speed, radius) {
    if (!ready || !pos) return
    for (const it of items) {
      const t = it.body.translation()
      const dx = t.x - pos.x, dy = t.y - pos.y, dz = t.z - pos.z
      const d = Math.hypot(dx, dy, dz)
      if (d > radius) continue
      const k = it.body.mass() * Math.min(speed, 70) * 0.22 * (1 - d / radius) / Math.max(d, 0.5)
      it.body.applyImpulse({ x: dx * k, y: Math.abs(dy) * k + it.body.mass() * 4 * (1 - d / radius), z: dz * k }, true)
    }
  }
  events.on('crash', (d) => blast(d && d.pos, (d && d.speed) || 33, 10))
  events.on('bonk', (d) => blast(d && d.pos, ((d && d.speed) || 19) * 0.6, 6))

  // instance matrices follow the bodies that are awake; props that fall off the world are dropped
  function update() {
    if (!ready) return
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]
      if (it.body.isSleeping()) continue
      const t = it.body.translation(), r = it.body.rotation()
      if (t.y < -60) {
        world.removeRigidBody(it.body)
        it.mesh.setMatrixAt(it.slot, m4.makeScale(0, 0, 0))
        items.splice(i, 1)
      } else it.mesh.setMatrixAt(it.slot, m4.compose(p.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), one))
      it.mesh.instanceMatrix.needsUpdate = true
    }
  }

  return { update, get count() { return items.length } }
}

function shapeDesc(RAPIER, c) {
  if (c.shape === 'box') return RAPIER.ColliderDesc.cuboid(c.halfExtents[0], c.halfExtents[1], c.halfExtents[2])
  if (c.shape === 'cylinder') return RAPIER.ColliderDesc.cylinder(c.halfHeight, c.radius)
  if (c.shape === 'hull') return RAPIER.ColliderDesc.convexHull(new Float32Array(c.points.flat())) || RAPIER.ColliderDesc.ball(0.3)
  return RAPIER.ColliderDesc.ball(c.radius || 0.3)
}
