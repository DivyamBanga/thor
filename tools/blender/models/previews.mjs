// Renders the preview contact sheets into tools/blender/models/previews (needs the viewer server:
//   npx vite tools/blender/models/viewer --port 5176   from the repo root)
// usage: node tools/blender/models/previews.mjs [--dir public/assets/models]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const i = process.argv.indexOf('--dir')
const dir = path.resolve(repo, i >= 0 ? process.argv[i + 1] : 'public/assets/models')
const shoot = (a) => { const r = spawnSync(process.execPath, [path.join(here, 'shoot.mjs'), ...a], { stdio: 'inherit', cwd: repo }); if (r.status) process.exit(r.status) }
const out = path.join(here, 'previews')
const thor = ['--glb', path.join(dir, 'thor.glb'), '--asset', 'thor', '--out', out]
shoot([...thor, '--shots', 'front,backq,q34,side', '--prefix', 'thor', '--w', '700', '--h', '900', '--sheet', 'thor_views', '--cols', '4'])
shoot([...thor, '--shots', 'face,faceside,head34,pony', '--prefix', 'thor_head', '--w', '700', '--h', '700', '--sheet', 'thor_head', '--cols', '4'])
shoot([...thor, '--shots', 'torso,torsoback,legs,hands', '--prefix', 'thor_detail', '--w', '700', '--h', '800', '--sheet', 'thor_detail', '--cols', '4'])
shoot([...thor, '--shots', 'front:armsUp,q34:test150,front:armsOut,side:armsFwd,side:knees,side:spine,q34:stride,backq:headTurn', '--prefix', 'thor_pose', '--w', '600', '--h', '800', '--sheet', 'thor_poses', '--cols', '4', '--extra', '&cam=30,8,4.6,1.0'])
const h = ['--glb', path.join(dir, 'mjolnir.glb'), '--asset', 'hammer', '--out', out]
shoot([...h, '--shots', 'obj,objfront,objback,hammerhead,hammerface,hammerbottom', '--prefix', 'mjolnir', '--w', '600', '--h', '700', '--sheet', 'mjolnir_views', '--cols', '3'])
const p = ['--glb', path.join(dir, 'props.glb'), '--asset', 'props', '--meta', path.join(dir, 'props.json'), '--out', out]
shoot([...p, '--shots', 'props34,props', '--prefix', 'props', '--w', '1400', '--h', '800', '--sheet', 'props_views', '--cols', '1', '--extra', '&colliders=1'])
