// Headless screenshots of named views, with console errors reported.
// usage: node scripts/shot.mjs --views overview,city [--out dir] [--w 1600 --h 900] [--extra "&time=night"] [--wait 2500] [--url http://127.0.0.1:5173/]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { chromePath } from './chrome.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true'])
  return acc
}, []))
const views = (args.views || 'overview').split(',')
const out = args.out || 'shots'
const W = +(args.w || 1600), H = +(args.h || 900)
const base = args.url || 'http://127.0.0.1:5173/'
const extra = args.extra || ''
const wait = +(args.wait || 2500)
const exe = chromePath()

fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: exe,
  headless: args.headed ? false : true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-sandbox', '--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
let first = true
for (const v of views) {
  const url = `${base}?view=${v}${extra}`
  if (first) {
    // isolate from HMR reloads triggered by other edits: a mocked socket never reloads
    await page.routeWebSocket(/.*/, () => {})
    await page.goto(url, { waitUntil: 'load', timeout: 120000 })
    await page.waitForFunction(() => window.__thor && window.__thor.ready, null, { timeout: 180000 })
    await page.evaluate(() => document.getElementById('boot')?.remove())
    first = false
  } else {
    await page.evaluate((name) => window.__thor.setView(name), v)
  }
  await page.waitForTimeout(wait)
  const file = path.join(out, `${v}.jpg`)
  await page.screenshot({ path: file, type: 'jpeg', quality: 88 })
  const stats = await page.evaluate(() => window.__thor.stats())
  console.log(`${file}  ${JSON.stringify(stats)}`)
}
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 60).join('\n'))
await browser.close()
