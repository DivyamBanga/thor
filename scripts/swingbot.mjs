// Swing bot: plays the swing with good release timing and reports speed/flow growth.
// usage: node scripts/swingbot.mjs [--angle 0.22] [--secs 20] [--extra ...] [--tp x,y,z,yaw,vx,vz]
import { chromium } from 'playwright-core'
import { chromePath } from './chrome.mjs'
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true'])
  return acc
}, []))
const extra = args.extra || '&only=terrain,arena&arena'
const angle = +(args.angle || 0.22)
const secs = +(args.secs || 20)
const exe = chromePath()
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const logs = []
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()) })
// isolate from HMR reloads triggered by other people's edits: a mocked socket never reloads
await page.routeWebSocket(/.*/, () => {})
await page.goto(`http://127.0.0.1:5173/?${extra.replace(/^&/, '')}`, { waitUntil: 'load', timeout: 120000 })
await page.waitForFunction(() => window.__thor && window.__thor.ready, null, { timeout: 180000 })
const tp = (args.tp || '0,360,160,0,0,-30').split(',').map(Number)
const result = await page.evaluate(async ({ angle, secs, tp }) => {
  const T = window.__thor, g = T.game, p = g.player, inp = T.input
  g.state.actions.start()
  g.api.teleport(new T.THREE.Vector3(tp[0], tp[1], tp[2]), tp[3])
  p.vel.set(tp[4], 0, tp[5])
  g.rig.yaw = tp[3]
  const rel = []
  g.events.on('release', (d) => rel.push({ t: performance.now(), grade: d.grade, q: +d.quality.toFixed(2), speed: +d.speed.toFixed(1), flow: +p.flow.toFixed(2) }))
  let attaches = 0
  g.events.on('attach', () => attaches++)
  inp.keysDown.add('KeyW')
  const t0 = performance.now()
  let maxSpeed = 0, minAlt = 1e9
  const trace = []
  await new Promise((resolve) => {
    const iv = setInterval(() => {
      const t = (performance.now() - t0) / 1000
      const flat = Math.hypot(p.vel.x, p.vel.z)
      const ang = Math.atan2(p.vel.y, flat)
      if (p.mode === 'swing') { if (ang > angle && p.swingTime > 0.3) inp._release('kb', 'swing') }
      else if (p.vel.y < -1 || p.grounded) inp._press('kb', 'swing')
      maxSpeed = Math.max(maxSpeed, p.speed)
      if (isFinite(p.altitude)) minAlt = Math.min(minAlt, p.altitude)
      if (Math.round(t * 60) % 30 === 0) trace.push(`${t.toFixed(1)}s ${p.mode} v${p.speed.toFixed(0)} y${p.pos.y.toFixed(0)} alt${isFinite(p.altitude) ? p.altitude.toFixed(0) : '-'} flow${p.flow.toFixed(2)}`)
      if (t > secs) { clearInterval(iv); resolve() }
    }, 8)
  })
  inp.keysDown.delete('KeyW')
  inp._release('kb', 'swing')
  return { rel, attaches, maxSpeed: maxSpeed.toFixed(1), minAlt: minAlt.toFixed(1), trace, final: { mode: p.mode, speed: p.speed.toFixed(1), pos: p.pos.toArray().map((v) => v.toFixed(0)).join(',') } }
}, { angle, secs, tp })
console.log('attaches', result.attaches, 'maxSpeed', result.maxSpeed, 'minAlt', result.minAlt, 'final', JSON.stringify(result.final))
for (const r of result.rel) console.log(`release ${r.grade.padEnd(7)} q${r.q} speed ${r.speed} flow ${r.flow}`)
console.log(result.trace.filter((_, i) => i % 2 === 0).join('\n'))
if (logs.length) console.log('--- errors ---\n' + [...new Set(logs)].slice(0, 20).join('\n'))
await browser.close()
