// First-impression check: title screen, then the start of play on Hliðskjálf (full world).
// usage: node scripts/start.mjs [--out dir] [--extra "&time=night"]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { chromePath } from './chrome.mjs'
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true'])
  return acc
}, []))
const out = args.out || 'shots/start'
fs.mkdirSync(out, { recursive: true })
const exe = chromePath()
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: +(args.w || 1280), height: +(args.h || 720) } })
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
await page.routeWebSocket(/.*/, () => {})
const t0 = Date.now()
await page.goto(`${args.url || "http://127.0.0.1:5173/"}?${(args.extra || '').replace(/^&/, '')}`, { waitUntil: 'load', timeout: 120000 })
await page.waitForFunction(() => window.__thor && window.__thor.ready, null, { timeout: 240000 })
console.log('boot ms', Date.now() - t0)
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(out, '1-title.jpg'), type: 'jpeg', quality: 85 })
console.log('title', JSON.stringify(await page.evaluate(() => window.__thor.stats())))
await page.keyboard.press('Enter')
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(out, '2-start.jpg'), type: 'jpeg', quality: 85 })
console.log('start', JSON.stringify(await page.evaluate(() => window.__thor.stats())), await page.evaluate(() => window.__thor.game.state.screen))
await page.mouse.move(640, 360)
await page.mouse.move(400, 360, { steps: 10 })
await page.waitForTimeout(800)
await page.screenshot({ path: path.join(out, '3-look.jpg'), type: 'jpeg', quality: 85 })
// run off the edge and glide (hold jump in the air)
await page.keyboard.down('KeyW')
await page.keyboard.press('Space')
await page.waitForTimeout(400)
await page.keyboard.down('Space')
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(out, '4-glide.jpg'), type: 'jpeg', quality: 85 })
console.log('glide', JSON.stringify(await page.evaluate(() => ({ ...window.__thor.stats(), mode: window.__thor.game.player.mode, y: window.__thor.game.player.pos.y.toFixed(0) }))))
// flare: S slows the glide
await page.keyboard.up('KeyW')
await page.keyboard.down('KeyS')
await page.waitForTimeout(2000)
await page.screenshot({ path: path.join(out, '5-flare.jpg'), type: 'jpeg', quality: 85 })
await page.keyboard.up('KeyS')
await page.keyboard.up('Space')
await page.mouse.down()
await page.waitForTimeout(1500)
await page.screenshot({ path: path.join(out, '6-swing.jpg'), type: 'jpeg', quality: 85 })
await page.mouse.up()
console.log('end', JSON.stringify(await page.evaluate(() => ({ ...window.__thor.stats(), mode: window.__thor.game.player.mode, y: window.__thor.game.player.pos.y.toFixed(0) }))))
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 40).join('\n'))
await browser.close()
