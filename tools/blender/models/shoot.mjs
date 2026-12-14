// Screenshots GLBs through the viewer (needs: npx vite tools/blender/models/viewer --port 5176 running).
// node tools/blender/models/shoot.mjs --glb <file.glb> --asset thor|hammer|props --shots front,back,q34:armsUp --prefix thor [--out dir] [--meta props.json] [--w 900 --h 1100] [--extra "&exp=1"]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromePath } from '../../../scripts/chrome.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => { if (x.startsWith('--')) a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']); return a }, []))
const glb = path.resolve(args.glb)
const out = args.out || path.join(here, 'previews')
const W = +(args.w || 900), H = +(args.h || 1100)
const base = args.base || 'http://127.0.0.1:5176/'
fs.mkdirSync(out, { recursive: true })
const fsUrl = (p) => '/@fs/' + p.replace(/\\/g, '/')
const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-sandbox'] })
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
const logs = []
const shots = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
for (const s of (args.shots || 'q34').split(',')) {
  const [view, pose = ''] = s.split(':')
  let url = `${base}?asset=${args.asset || 'thor'}&view=${view}&pose=${pose}&w=${W}&h=${H}&url=${encodeURIComponent(fsUrl(glb))}${args.extra || ''}`
  if (args.meta) url += `&meta=${encodeURIComponent(fsUrl(path.resolve(args.meta)))}`
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 })
  const info = await page.evaluate(() => ({ err: window.__err, info: window.__info }))
  const file = path.join(out, `${args.prefix || 'shot'}_${view}${pose ? '_' + pose : ''}.jpg`)
  await page.screenshot({ path: file, type: 'jpeg', quality: 88 })
  shots.push(file)
  console.log(file, info.err || '', info.info ? `tris=${info.info.tris}` : '')
  if (args.bones && info.info) console.log(JSON.stringify(info.info.bones))
}
if (args.sheet && shots.length) { // contact sheet of everything shot in this run
  const cols = +(args.cols || Math.min(shots.length, 4)), rows = Math.ceil(shots.length / cols)
  const sp = await browser.newPage({ viewport: { width: Math.round(W * cols * 0.6), height: Math.round(H * rows * 0.6) } })
  const imgs = shots.map((f) => `<img src="data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}" style="width:${100 / cols}%;display:block;float:left">`).join('')
  await sp.setContent(`<body style="margin:0;background:#000">${imgs}</body>`)
  await sp.waitForTimeout(300)
  const sf = path.join(out, args.sheet + '.jpg')
  await sp.screenshot({ path: sf, type: 'jpeg', quality: 86 })
  console.log('sheet', sf)
}
if (logs.length) console.log(logs.join('\n'))
await browser.close()
