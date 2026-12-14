// Scripted headless playtest: drives real keyboard/mouse input and logs the simulation.
// usage: node scripts/play.mjs [--extra "&only=terrain,clouds,arena&arena"] [--out dir] [--script name]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { chromePath } from './chrome.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true'])
  return acc
}, []))
const out = args.out || 'shots/play'
const extra = args.extra || '&only=terrain,clouds,arena&arena'
const W = +(args.w || 1280), H = +(args.h || 720)
const exe = chromePath()
fs.mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ executablePath: exe, headless: !args.headed, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: W, height: H } })
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
// isolate from HMR reloads triggered by other people's edits: a mocked socket never reloads
await page.routeWebSocket(/.*/, () => {})
await page.goto(`http://127.0.0.1:5173/?${extra.replace(/^&/, '')}`, { waitUntil: 'load', timeout: 120000 })
await page.waitForFunction(() => window.__thor && window.__thor.ready, null, { timeout: 180000 })
await page.evaluate(() => {
  const g = window.__thor.game
  window.__events = []
  g.events.on('*', (name, d) => { if (!['input', 'key', 'device', 'stick'].includes(name)) window.__events.push(name + (d && d.grade ? ':' + d.grade : '') + (d && d.power != null ? ':' + d.power.toFixed(2) : '')) })
  g.state.actions.start()
})
const tp = args.tp ? args.tp.split(',').map(Number) : [0, 430, 150, 0]
await page.evaluate((tp) => {
  const g = window.__thor.game
  g.api.teleport(new window.__thor.THREE.Vector3(tp[0], tp[1], tp[2]), tp[3])
  g.rig.yaw = tp[3]; g.rig.pitch = -0.1
}, tp)

const sample = async (label) => {
  const s = await page.evaluate(() => {
    const p = window.__thor.game.player
    const ev = window.__events.splice(0)
    return { mode: p.mode, spd: p.speed.toFixed(1), y: p.pos.y.toFixed(1), x: p.pos.x.toFixed(0), z: p.pos.z.toFixed(0), storm: p.storm.toFixed(0), flow: p.flow.toFixed(2), alt: isFinite(p.altitude) ? p.altitude.toFixed(0) : 'inf', ev: ev.join(' ') }
  })
  console.log(`${label.padEnd(10)} ${s.mode.padEnd(6)} spd ${s.spd.padStart(5)} pos(${s.x},${s.y},${s.z}) alt ${s.alt} storm ${s.storm} flow ${s.flow} ${s.ev}`)
}
const hold = async (ms, label, every = 250) => {
  const n = Math.max(1, Math.round(ms / every))
  for (let i = 0; i < n; i++) { await page.waitForTimeout(every); await sample(`${label}${i}`) }
}
const shot = async (name) => { await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 85 }) }
const cx = W / 2, cy = H / 2

await hold(1200, 'fall')
await shot('01-fall')
// swing chain: hold W + LMB
await page.keyboard.down('KeyW')
await page.mouse.move(cx, cy)
await page.mouse.down({ button: 'left' })
await hold(2500, 'swing')
await shot('02-swing')
await hold(2500, 'swing')
await page.mouse.up({ button: 'left' })
await hold(500, 'rel')
// fly: press and hold Space in the air
await page.keyboard.down('Space')
await hold(2000, 'fly')
await shot('03-fly')
await page.keyboard.down('ShiftLeft')
await hold(2000, 'boost')
await shot('04-boost')
await page.keyboard.up('ShiftLeft')
await page.keyboard.up('Space')
// dive and slam
await page.keyboard.down('KeyC')
await hold(3000, 'dive')
await shot('05-dive')
await page.keyboard.up('KeyC')
await hold(800, 'after')
await page.keyboard.up('KeyW')
// jump + zip + bolt
await page.keyboard.press('Space')
await hold(300, 'jump', 150)
await page.keyboard.press('KeyQ')
await hold(600, 'zip', 150)
await page.keyboard.press('KeyF')
await hold(600, 'bolt', 200)
await shot('06-end')
const stats = await page.evaluate(() => window.__thor.stats())
console.log(JSON.stringify(stats))
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 40).join('\n'))
await browser.close()
