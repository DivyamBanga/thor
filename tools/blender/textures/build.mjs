// Rebuild the surface detail textures: Blender (Cycles bakes) -> raw RGB -> WebP in public/assets/textures.
//   node tools/blender/textures/build.mjs [name ...] [--size 1024] [--keep]
// The BLENDER env var overrides the Blender 5.x executable path. Needs `sharp` (a dev dependency of
// @gltf-transform/cli, so it is in node_modules).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../..')
const outDir = path.join(root, 'public/assets/textures')
const blender = process.env.BLENDER || 'C:/Users/divya/tools/blender-5.2.5-windows-x64/blender.exe'
const argv = process.argv.slice(2)
const keep = argv.includes('--keep')
let size = 1024
const si = argv.indexOf('--size'); if (si >= 0) { size = +argv[si + 1]; argv.splice(si, 2) }
const names = argv.filter((a) => !a.startsWith('--'))
const ALL = ['stone', 'rock', 'wood', 'shingle', 'thatch', 'turf', 'marble', 'metal', 'cloth']
const todo = names.length ? names : ALL

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thor-tex-'))
const r = spawnSync(blender, ['-b', '--factory-startup', '--python', path.join(here, 'bake.py'), '--', tmp, '--size', String(size), ...todo], { stdio: 'inherit' })
if (r.status !== 0) { console.error('blender failed'); process.exit(1) }
fs.mkdirSync(outDir, { recursive: true })
let total = 0
for (const n of todo) {
  for (const k of ['a', 'b']) {
    const raw = fs.readFileSync(path.join(tmp, `${n}_${k}.rgb`))
    // lossy WebP: the channels are smooth data (luminance, roughness, normals), not hard-edged art
    const buf = await sharp(raw, { raw: { width: size, height: size, channels: 3 } })
      .webp({ quality: k === 'a' ? 80 : 86, effort: 5, smartSubsample: false })
      .toBuffer()
    fs.writeFileSync(path.join(outDir, `${n}_${k}.webp`), buf)
    total += buf.length
    console.log(`${n}_${k}.webp ${(buf.length / 1024).toFixed(0)} KB`)
    if (keep) await sharp(raw, { raw: { width: size, height: size, channels: 3 } }).png().toFile(path.join(tmp, `${n}_${k}.png`))
  }
}
console.log(`total ${(total / 1048576).toFixed(2)} MB`)
if (keep) console.log('kept', tmp); else fs.rmSync(tmp, { recursive: true, force: true })
