// Rebuilds every hero model: Blender (headless) -> raw GLB -> skeleton fix -> glTF Transform (pack.mjs: meshopt + webp) -> public/assets/models
// usage: node tools/blender/models/build.mjs [thor|hammer|props ...] [--out dir] [--fast]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const argv = process.argv.slice(2)
const flag = (n) => argv.includes('--' + n)
const val = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d }
const targets = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out')
const want = (n) => targets.length === 0 || targets.includes(n)
const outDir = path.resolve(val('out', path.join(repo, 'public/assets/models')))
const work = path.join(here, 'out')
const blender = process.env.BLENDER || 'C:/Users/divya/tools/blender-5.2.5-windows-x64/blender.exe'
fs.mkdirSync(outDir, { recursive: true }); fs.mkdirSync(work, { recursive: true })

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: repo, ...opts })
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} ${args[0]} failed (${r.status})`)
}
const bl = (script, extra = []) => run(blender, ['-b', '--factory-startup', '--python', path.join(here, script), '--', work, ...extra])
function pack(inp, out, size, quality) {
  run(process.execPath, [path.join(here, 'pack.mjs'), inp, out, String(size), String(quality)])
  console.log(`  ${path.relative(repo, out)}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`)
}

if (want('thor')) {
  bl('thor.py', flag('fast') ? ['--fast'] : [])
  run(process.execPath, [path.join(here, 'fixrig.mjs'), path.join(work, 'thor_raw.glb'), path.join(work, 'thor_fixed.glb'), path.join(work, 'thor_joints.json')])
  pack(path.join(work, 'thor_fixed.glb'), path.join(outDir, 'thor.glb'), 2048, 94)
}
if (want('hammer')) {
  bl('hammer.py')
  pack(path.join(work, 'mjolnir_raw.glb'), path.join(outDir, 'mjolnir.glb'), 1024, 94)
}
if (want('props')) {
  bl('props.py')
  pack(path.join(work, 'props_raw.glb'), path.join(outDir, 'props.glb'), 1024, 92)
  fs.copyFileSync(path.join(work, 'props.json'), path.join(outDir, 'props.json'))
}
console.log('done ->', outDir)
