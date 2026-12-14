// node tools/blender/models/inspect.mjs a.glb b.glb  -> triangle counts, materials, bbox, textures, joint world positions
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f)
  const root = doc.getRoot()
  console.log('==', f)
  for (const m of root.listMeshes()) {
    let tris = 0
    const prims = m.listPrimitives().map((p) => { tris += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; return p.getMaterial()?.getName() || '-' })
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], v = []
    for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]) } } }
    console.log(' mesh', m.getName(), 'tris', tris, 'materials', prims.join(','), 'bbox', mn.map((x) => +x.toFixed(3)).join(','), '->', mx.map((x) => +x.toFixed(3)).join(','))
  }
  for (const t of root.listTextures()) console.log(' tex', t.getName(), t.getMimeType(), t.getSize().join('x'), (t.getImage().byteLength / 1024).toFixed(0) + 'KB')
  const sk = root.listSkins()[0]
  if (sk) {
    const wp = (n) => { const t = n.getWorldTranslation(); return t.map((x) => +x.toFixed(3)).join(',') }
    console.log(' joints', sk.listJoints().length); sk.listJoints().forEach((j) => console.log('  ', j.getName().padEnd(10), wp(j), 'rot', j.getRotation().join(',')))
  }
}
