// Finds a Chromium for the headless test scripts: CHROME_PATH, else the newest Playwright download.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean)
  const rels = ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']
  for (const root of roots) {
    if (!fs.existsSync(root)) continue
    const dirs = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()
    for (const d of dirs) for (const rel of rels) {
      const p = path.join(root, d, rel)
      if (fs.existsSync(p)) return p
    }
  }
  return undefined // let Playwright look for its own
}
