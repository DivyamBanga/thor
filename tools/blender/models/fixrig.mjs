// Normalises the exported skeleton: every joint gets an identity rotation (the game's procedural animation
// assumes bones whose rest rotation is identity), translation = parent offset, inverse bind = pure translation.
// usage: node fixrig.mjs in.glb out.glb joints.json
import { NodeIO } from '@gltf-transform/core'
import fs from 'node:fs'
const [inp, outp, jf] = process.argv.slice(2)
const { joints, parents } = JSON.parse(fs.readFileSync(jf, 'utf8'))
const io = new NodeIO()
const doc = await io.read(inp)
const root = doc.getRoot()
let n = 0
for (const skin of root.listSkins()) {
  const js = skin.listJoints()
  const ibm = new Float32Array(js.length * 16)
  js.forEach((node, i) => {
    const name = node.getName()
    const w = joints[name]
    if (!w) throw new Error('unknown joint ' + name)
    const p = parents[name] ? joints[parents[name]] : [0, 0, 0]
    node.setRotation([0, 0, 0, 1]).setScale([1, 1, 1]).setTranslation([w[0] - p[0], w[1] - p[1], w[2] - p[2]])
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1]
    ibm.set(m, i * 16)
    n++
  })
  skin.getInverseBindMatrices().setArray(ibm)
}
await io.write(outp, doc)
console.log('fixed', n, 'joints ->', outp)
