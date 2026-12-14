// The map screen: a stylised parchment-and-ink chart drawn on a canvas from layout.js.
// The static chart is rendered once per size/zoom into an offscreen canvas; each frame only the
// player arrow and the markers are drawn on top.
import { player } from '../player/state.js'
import { game } from '../game/state.js'
import { islandRadius, LANDMARKS, ROADS, RIVER, WALL, BIFROST, HIMINBJORG, YGGDRASIL, ISLES, CHAINS } from '../world/layout.js'
import { h, panel } from './util.js'

const INK = '#2f1e0f'
const PARCH = '#f3e7c6'
const MKC = { trial: '#2b7fb8', apple: '#d99a12', rune: '#7a4fa3', beacon: '#d8561c', objective: '#b3262a', default: '#b3262a' }
const ZOOMS = {
  citadel: { ext: 1750, cx: 0, cz: 0, name: 'Citadel' },
  realm: { ext: 2900, cx: -420, cz: -80, name: 'Realm' },
}

export function createMap(ui) {
  const el = h('div', 'screen map')
  const scrim = h('div', 'scrim')
  const pn = panel('map-panel')
  const head = h('div', 'map-head')
  const title = h('div', 'map-title')
  title.append(h('span', 'mt-main', 'ASGARD'), h('span', 'mt-sub', 'the citadel above the cloud sea'))
  const zoomBtn = h('button', 'btn small zoom')
  zoomBtn.type = 'button'
  const closeBtn = h('button', 'btn small zoom', 'Close')
  closeBtn.type = 'button'
  const btns = h('div', 'map-btns')
  btns.append(zoomBtn, closeBtn)
  head.append(title, btns)
  const wrap = h('div', 'map-wrap')
  const cv = document.createElement('canvas')
  cv.className = 'map-canvas'
  wrap.append(cv)
  const legend = h('div', 'map-legend')
  legend.innerHTML = '<span><i style="--c:#b3262a"></i>Objective</span><span><i style="--c:#2b7fb8"></i>Trial</span><span><i style="--c:#d99a12"></i>Golden apple</span><span><i style="--c:#7a4fa3"></i>Runestone</span><span><i style="--c:#d8561c"></i>Beacon</span><span class="close-hint"></span>'
  pn.append(head, wrap, legend)
  el.append(scrim, pn)
  ui.screensEl.append(el)

  let zoom = 'citadel'
  const g = cv.getContext('2d')
  let base = null
  let W = 0, H = 0, dpr = 1, S = 1
  let baseKey = ''
  let t0 = 0

  const setZoomLabel = () => { zoomBtn.textContent = zoom === 'citadel' ? 'Show the Realm' : 'Show the Citadel' }
  setZoomLabel()
  function toggleZoom() { zoom = zoom === 'citadel' ? 'realm' : 'citadel'; setZoomLabel(); baseKey = '' }
  zoomBtn.addEventListener('click', () => { ui.click(); toggleZoom() })
  zoomBtn.addEventListener('pointerenter', () => ui.hover())

  const wx = (x) => W / 2 + (x - Z.cx) * S
  const wz = (z) => H / 2 + (z - Z.cz) * S
  let Z = ZOOMS.citadel

  // -------------------------------------------------------------------------- static chart
  function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) }

  function coast(c, k, dx = 0, dz = 0) {
    c.beginPath()
    const N = 220
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * Math.PI * 2
      const r = islandRadius(th) * k
      const x = wx(Math.cos(th) * r) + dx, y = wz(Math.sin(th) * r) + dz
      if (i) c.lineTo(x, y); else c.moveTo(x, y)
    }
    c.closePath()
  }

  function label(c, text, x, y, size, opts = {}) {
    c.font = `${opts.weight || 700} ${size}px ${opts.font || 'Cinzel'}, serif`
    c.textAlign = opts.align || 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.lineWidth = size * 0.36
    c.strokeStyle = 'rgba(243,231,198,0.92)'
    c.strokeText(text, x, y)
    c.fillStyle = opts.color || INK
    c.fillText(text, x, y)
  }

  function smoothLine(c, pts, close) {
    c.beginPath()
    const P = pts.map((p) => [wx(p[0]), wz(p[1])])
    if (close) {
      const n = P.length
      c.moveTo((P[n - 1][0] + P[0][0]) / 2, (P[n - 1][1] + P[0][1]) / 2)
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % n]
        c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      }
      c.closePath()
      return
    }
    c.moveTo(P[0][0], P[0][1])
    for (let i = 1; i < P.length - 1; i++) c.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2)
    c.lineTo(P[P.length - 1][0], P[P.length - 1][1])
  }

  function blob(c, x, z, r, seed) {
    c.beginPath()
    const N = 40
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * Math.PI * 2
      const rr = r * (1 + 0.13 * Math.sin(th * 3 + seed) + 0.07 * Math.sin(th * 5 + seed * 2.3))
      const px = wx(x + Math.cos(th) * rr), py = wz(z + Math.sin(th) * rr)
      if (i) c.lineTo(px, py); else c.moveTo(px, py)
    }
    c.closePath()
  }

  function drawBase() {
    base = document.createElement('canvas')
    base.width = W; base.height = H
    const c = base.getContext('2d')
    const short = Math.min(W, H)
    const fs = Math.max(10 * dpr, Math.min(short * 0.021, 28 * dpr))

    // parchment
    let gr = c.createRadialGradient(W * 0.5, H * 0.48, short * 0.1, W * 0.5, H * 0.5, Math.max(W, H) * 0.72)
    gr.addColorStop(0, '#f6ecce'); gr.addColorStop(0.7, '#e7d4a2'); gr.addColorStop(1, '#c7a569')
    c.fillStyle = gr
    c.fillRect(0, 0, W, H)
    const rnd = lcg(7)
    for (let i = 0; i < 9; i++) {
      const x = rnd() * W, y = rnd() * H, r = (0.08 + rnd() * 0.18) * short
      const b = c.createRadialGradient(x, y, 0, x, y, r)
      b.addColorStop(0, `rgba(120,80,30,${0.05 + rnd() * 0.05})`); b.addColorStop(1, 'rgba(120,80,30,0)')
      c.fillStyle = b; c.fillRect(x - r, y - r, r * 2, r * 2)
    }
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(90,60,20,${0.03 + rnd() * 0.07})`
      const s = (0.6 + rnd() * 1.4) * dpr
      c.fillRect(rnd() * W, rnd() * H, s, s)
    }

    // cloud sea: faint concentric swell lines and little cloud scribbles
    c.save()
    c.lineWidth = dpr
    for (let k = 1; k <= 7; k++) {
      c.strokeStyle = `rgba(60,90,110,${0.2 - k * 0.022})`
      c.setLineDash([10 * dpr, 7 * dpr])
      coast(c, 1 + k * 0.09)
      c.stroke()
    }
    c.setLineDash([])
    c.strokeStyle = 'rgba(70,95,115,0.22)'
    c.lineWidth = 1.3 * dpr
    const r2 = lcg(11)
    for (let i = 0; i < 46; i++) {
      const a = r2() * Math.PI * 2, d = (1.12 + r2() * 1.9) * 720
      const x = wx(Math.cos(a) * d + Z.cx * 0.2), y = wz(Math.sin(a) * d)
      const sz = (14 + r2() * 18) * dpr * (short / 700)
      c.beginPath()
      c.arc(x - sz * 0.6, y, sz * 0.45, Math.PI, 0)
      c.arc(x, y - sz * 0.15, sz * 0.6, Math.PI, 0)
      c.arc(x + sz * 0.62, y, sz * 0.42, Math.PI, 0)
      c.stroke()
    }
    c.restore()

    // chains to the isles (under the island)
    c.save()
    c.strokeStyle = 'rgba(47,30,15,0.55)'
    c.lineWidth = 1.3 * dpr
    c.setLineDash([5 * dpr, 4 * dpr])
    const isleById = {}
    for (const i of ISLES) isleById[i.id] = i
    const endpoint = (s) => {
      if (s.startsWith('main:')) {
        const th = parseFloat(s.slice(5))
        const r = islandRadius(th)
        return [Math.cos(th) * r, Math.sin(th) * r]
      }
      const i = isleById[s]
      return [i.x, i.z]
    }
    for (const ch of CHAINS) {
      const a = endpoint(ch.from), b = endpoint(ch.to)
      c.beginPath()
      c.moveTo(wx(a[0]), wz(a[1]))
      c.quadraticCurveTo(wx((a[0] + b[0]) / 2), wz((a[1] + b[1]) / 2) + 18 * dpr, wx(b[0]), wz(b[1]))
      c.stroke()
    }
    c.restore()

    // Bifrost (rainbow ribbon heading south)
    {
      const pts = BIFROST.points.map((p) => [p[0], p[2]])
      const cols = ['#b8433a', '#d98a3a', '#e6c75a', '#7fae6a', '#5b8fb9', '#7a64a8']
      const w0 = Math.max(6 * dpr, BIFROST.width * S * 1.6)
      c.save()
      c.lineCap = 'round'
      c.lineJoin = 'round'
      smoothLine(c, pts)
      c.strokeStyle = INK; c.lineWidth = w0 + 3 * dpr; c.globalAlpha = 0.8; c.stroke()
      c.globalAlpha = 0.95
      for (let i = 0; i < cols.length; i++) {
        smoothLine(c, pts)
        c.strokeStyle = cols[i]
        c.lineWidth = w0 * (1 - i / cols.length)
        c.stroke()
      }
      c.restore()
      const hb = { x: HIMINBJORG.x, z: HIMINBJORG.z }
      if (wz(hb.z) < H - fs) label(c, 'Himinbjörg', wx(hb.x), wz(hb.z), fs)
    }

    // Yggdrasil
    {
      const Y = YGGDRASIL
      c.save()
      c.lineCap = 'round'
      for (const b of Y.boughs) {
        c.strokeStyle = 'rgba(107,74,34,0.6)'
        c.lineWidth = Math.max(1.6 * dpr, b.r * S * 0.55)
        c.beginPath()
        c.moveTo(wx(Y.x), wz(Y.z))
        c.quadraticCurveTo(wx((Y.x + b.end[0]) / 2), wz((Y.z + b.end[2]) / 2 - 50), wx(b.end[0]), wz(b.end[2]))
        c.stroke()
        // leaf tuft at the end of the bough
        c.fillStyle = 'rgba(86,128,52,0.55)'
        blob(c, b.end[0], b.end[2], 70, b.end[0])
        c.fill()
      }
      c.fillStyle = 'rgba(86,128,52,0.5)'
      blob(c, Y.x, Y.z, 330, 2); c.fill()
      c.fillStyle = '#6b4a22'; c.strokeStyle = INK; c.lineWidth = 1.6 * dpr
      c.beginPath(); c.arc(wx(Y.x), wz(Y.z), Y.trunkRadiusBase * S, 0, Math.PI * 2); c.fill(); c.stroke()
      c.restore()
      label(c, 'Yggdrasil', wx(Y.x), wz(Y.z + 240), fs * 1.15, { color: '#2b4a18' })
    }

    // isles
    for (const [i, s] of ISLES.entries()) {
      c.save()
      c.fillStyle = 'rgba(40,25,10,0.22)'
      blob(c, s.x + 12, s.z + 14, s.r * 1.05, i); c.fill()
      const gi = c.createLinearGradient(wx(s.x - s.r), wz(s.z - s.r), wx(s.x + s.r), wz(s.z + s.r))
      gi.addColorStop(0, '#f8efd2'); gi.addColorStop(1, '#dcc58f')
      c.fillStyle = gi; c.strokeStyle = INK; c.lineWidth = 1.5 * dpr
      blob(c, s.x, s.z, s.r, i); c.fill(); c.stroke()
      c.restore()
      label(c, s.name, wx(s.x), wz(s.z + s.r) + fs * 1.15, fs * 0.82, { weight: 500 })
    }

    // island: shadow, body, coastal hatching
    c.save()
    c.fillStyle = 'rgba(40,25,10,0.28)'
    coast(c, 1.01, 7 * dpr, 9 * dpr); c.fill()
    const gi = c.createRadialGradient(wx(-80), wz(-120), 40 * S, wx(0), wz(0), 760 * S)
    gi.addColorStop(0, '#fbf3d9'); gi.addColorStop(1, '#e8d49f')
    c.fillStyle = gi
    coast(c, 1); c.fill()
    c.strokeStyle = INK; c.lineWidth = 2.4 * dpr; c.lineJoin = 'round'
    c.stroke()
    c.lineWidth = dpr
    for (let k = 1; k <= 4; k++) {
      c.strokeStyle = `rgba(47,30,15,${0.42 - k * 0.08})`
      coast(c, 1 - k * 0.012); c.stroke()
    }
    c.restore()

    // wall (dashed, with tower studs)
    c.save()
    c.beginPath()
    for (let i = 0; i <= 200; i++) {
      const th = (i / 200) * Math.PI * 2
      const r = islandRadius(th) - WALL.inset
      const x = wx(Math.cos(th) * r), y = wz(Math.sin(th) * r)
      if (i) c.lineTo(x, y); else c.moveTo(x, y)
    }
    c.strokeStyle = 'rgba(47,30,15,0.8)'
    c.lineWidth = 3.2 * dpr
    c.setLineDash([2 * dpr, 5 * dpr])
    c.lineCap = 'butt'
    c.stroke()
    c.restore()

    // river
    c.save()
    c.lineCap = 'round'; c.lineJoin = 'round'
    smoothLine(c, RIVER.points)
    c.strokeStyle = '#2f5870'; c.lineWidth = Math.max(4 * dpr, RIVER.width * S * 1.5) + 2 * dpr; c.stroke()
    smoothLine(c, RIVER.points)
    c.strokeStyle = '#7fa9bf'; c.lineWidth = Math.max(4 * dpr, RIVER.width * S * 1.5); c.stroke()
    smoothLine(c, RIVER.points)
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = Math.max(1, RIVER.width * S * 0.4); c.stroke()
    const lp = RIVER.points[RIVER.points.length - 1]
    c.strokeStyle = 'rgba(111,147,168,0.8)'; c.lineWidth = 1.6 * dpr
    for (let k = -2; k <= 2; k++) {
      c.beginPath(); c.moveTo(wx(lp[0]) + k * 3 * dpr, wz(lp[1])); c.lineTo(wx(lp[0] - 22) + k * 3 * dpr, wz(lp[1] + 36)); c.stroke()
    }
    c.restore()
    const rp = RIVER.points[6]
    label(c, RIVER.name, wx(rp[0]) - fs * 1.9, wz(rp[1]), fs * 0.8, { weight: 500, color: '#1f4963' })

    // roads
    c.save()
    c.lineCap = 'round'; c.lineJoin = 'round'
    for (const pass of [0, 1]) {
      for (const r of ROADS) {
        smoothLine(c, r.points, r.loop)
        const wpx = Math.max(2.2 * dpr, r.width * S * 1.1)
        c.strokeStyle = pass ? '#fbf3d6' : 'rgba(110,75,35,0.9)'
        c.lineWidth = pass ? wpx : wpx + 1.8 * dpr
        c.stroke()
      }
    }
    c.restore()

    // landmarks
    const L = LANDMARKS
    const major = zoom === 'citadel'
    const icon = (x, z, fn) => { c.save(); c.translate(wx(x), wz(z)); fn(); c.restore() }
    const ink = () => { c.strokeStyle = INK; c.lineWidth = 1.5 * dpr; c.lineJoin = 'round' }
    const u = Math.max(5 * dpr, short * 0.012)

    icon(L.hlidskjalf.x, L.hlidskjalf.z, () => { // tall spire on a crag
      ink(); c.fillStyle = '#d5b25f'
      c.beginPath(); c.moveTo(0, -u * 2.3); c.lineTo(u * 0.9, 0); c.lineTo(u * 1.8, u * 1.1); c.lineTo(-u * 1.8, u * 1.1); c.lineTo(-u * 0.9, 0); c.closePath(); c.fill(); c.stroke()
      c.beginPath(); c.moveTo(0, -u * 2.3); c.lineTo(0, u * 1.1); c.stroke()
    })
    icon(L.valhalla.x, L.valhalla.z, () => { // long hall
      const w = Math.max(u * 3, L.valhalla.length * S), hh = Math.max(u * 1.1, L.valhalla.width * S * 0.55)
      ink(); c.fillStyle = '#d9b867'
      c.fillRect(-w / 2, -hh / 2, w, hh); c.strokeRect(-w / 2, -hh / 2, w, hh)
      c.beginPath(); c.moveTo(-w / 2, 0); c.lineTo(w / 2, 0); c.stroke()
      c.fillStyle = INK
      for (let i = -3; i <= 3; i++) { c.beginPath(); c.arc(i * w / 8, -hh / 2 - 2 * dpr, 1.4 * dpr, 0, 7); c.fill() } // shield row
    })
    icon(L.glasir.x, L.glasir.z, () => { // red-gold grove
      ink(); c.fillStyle = '#c9822b'
      for (const [x, y] of [[-1.4, 0.3], [1.4, 0.3], [0, -0.8]]) { c.beginPath(); c.arc(x * u, y * u, u * 1.05, 0, 7); c.fill(); c.stroke() }
    })
    icon(L.valgrind.x, L.valgrind.z, () => { // gate arch
      ink(); c.fillStyle = '#d9b867'
      c.fillRect(-u * 1.5, -u * 0.9, u * 0.9, u * 1.9); c.strokeRect(-u * 1.5, -u * 0.9, u * 0.9, u * 1.9)
      c.fillRect(u * 0.6, -u * 0.9, u * 0.9, u * 1.9); c.strokeRect(u * 0.6, -u * 0.9, u * 0.9, u * 1.9)
      c.beginPath(); c.arc(0, -u * 0.5, u * 0.9, Math.PI, 0); c.stroke()
    })
    icon(L.gladsheim.x, L.gladsheim.z, () => { // circle of 12 seats
      ink(); c.fillStyle = '#e1c57d'
      c.beginPath(); c.arc(0, 0, u * 1.9, 0, 7); c.fill(); c.stroke()
      c.fillStyle = INK
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; c.beginPath(); c.arc(Math.cos(a) * u * 1.3, Math.sin(a) * u * 1.3, 1.3 * dpr, 0, 7); c.fill() }
      c.beginPath(); c.arc(0, 0, u * 0.45, 0, 7); c.fill()
    })
    const hall = (x, z, hue) => icon(x, z, () => {
      ink(); c.fillStyle = hue
      const w = u * 3.6, hh = u * 1.9
      c.fillRect(-w / 2, -hh / 2, w, hh); c.strokeRect(-w / 2, -hh / 2, w, hh)
      c.beginPath(); c.moveTo(-w / 2, -hh / 2); c.lineTo(0, -hh * 1.1); c.lineTo(w / 2, -hh / 2); c.closePath(); c.fill(); c.stroke()
    })
    hall(L.bilskirnir.x, L.bilskirnir.z, '#cfa94f')
    hall(L.breidablik.x, L.breidablik.z, '#f2e8c8')
    icon(L.forge.x, L.forge.z, () => { // anvil + flame
      ink(); c.fillStyle = '#6a5a4a'
      c.beginPath(); c.moveTo(-u * 1.6, -u * 0.5); c.lineTo(u * 1.6, -u * 0.5); c.lineTo(u * 0.8, u * 0.2); c.lineTo(u * 0.8, u * 1); c.lineTo(-u * 0.8, u * 1); c.lineTo(-u * 0.8, u * 0.2); c.closePath(); c.fill(); c.stroke()
      c.fillStyle = '#d8561c'
      c.beginPath(); c.moveTo(0, -u * 2.2); c.quadraticCurveTo(u * 0.9, -u * 1.2, 0, -u * 0.6); c.quadraticCurveTo(-u * 0.9, -u * 1.2, 0, -u * 2.2); c.fill(); c.stroke()
    })
    icon(L.thingstead.x, L.thingstead.z, () => { // ring of stones
      ink(); c.fillStyle = '#e8d49f'
      c.beginPath(); c.arc(0, 0, u * 1.6, 0, 7); c.fill(); c.stroke()
      c.fillStyle = INK
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; c.fillRect(Math.cos(a) * u * 1.6 - 1.5 * dpr, Math.sin(a) * u * 1.6 - 1.5 * dpr, 3 * dpr, 3 * dpr) }
    })
    // Iðavöllr: dashed plain
    c.save()
    c.setLineDash([4 * dpr, 5 * dpr]); c.strokeStyle = 'rgba(47,30,15,0.5)'; c.lineWidth = dpr
    c.beginPath(); c.ellipse(wx(L.idavoll.x), wz(L.idavoll.z), L.idavoll.radius * S, L.idavoll.radius * S * 0.8, 0, 0, 7); c.stroke()
    c.restore()
    // gates
    for (const key of WALL.gates) {
      const g2 = L[key]
      icon(g2.x, g2.z, () => {
        ink(); c.fillStyle = '#b3262a'
        c.fillRect(-u * 0.7, -u * 0.7, u * 1.4, u * 1.4); c.strokeRect(-u * 0.7, -u * 0.7, u * 1.4, u * 1.4)
      })
    }
    // landmark names
    const names = [
      ['hlidskjalf', 0, -2.2], ['valhalla', 0, 2.3], ['glasir', -2.6, 0.3], ['valgrind', 2.6, 0.2], ['gladsheim', 0, 3.0],
      ['bilskirnir', 0, 2.6], ['breidablik', 0, 2.2], ['forge', 0, 2.2], ['thingstead', 0, 2.5], ['idavoll', 0, 0],
    ]
    for (const [k, dx, dy] of names) {
      const lm = L[k]
      if (!major && !['hlidskjalf', 'valhalla', 'bilskirnir'].includes(k)) continue
      label(c, lm.name, wx(lm.x) + dx * u, wz(lm.z) + dy * u, k === 'idavoll' ? fs * 1.1 : fs * (k === 'valhalla' || k === 'hlidskjalf' ? 1.05 : 0.9), k === 'idavoll' ? { weight: 500, color: 'rgba(60,40,15,0.65)' } : k === 'glasir' ? { align: 'right' } : k === 'valgrind' ? { align: 'left' } : {})
    }
    if (major) {
      for (const key of WALL.gates) {
        const g2 = L[key]
        const inward = key === 'southGate' ? -2.4 : key === 'northGate' ? 2.4 : 0
        const side = key === 'westGate' ? 1 : key === 'eastGate' ? -1 : 0
        label(c, g2.name, wx(g2.x) + side * u * 4.6, wz(g2.z) + inward * u, fs * 0.72, { weight: 500, color: '#7a1d20' })
      }
    }

    // frame: double rule, tick marks, compass rose
    c.save()
    c.strokeStyle = INK
    c.lineWidth = 2.2 * dpr
    const m = 8 * dpr
    c.strokeRect(m, m, W - 2 * m, H - 2 * m)
    c.lineWidth = dpr
    c.strokeRect(m + 5 * dpr, m + 5 * dpr, W - 2 * m - 10 * dpr, H - 2 * m - 10 * dpr)
    // vignette burn
    const vg = c.createRadialGradient(W / 2, H / 2, short * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75)
    vg.addColorStop(0, 'rgba(60,35,10,0)'); vg.addColorStop(1, 'rgba(60,35,10,0.42)')
    c.fillStyle = vg; c.fillRect(0, 0, W, H)
    // rose
    const rx = W - 62 * dpr * Math.min(1.4, short / 600), ry = H - 62 * dpr * Math.min(1.4, short / 600), rr = 30 * dpr * Math.min(1.4, short / 600)
    c.translate(rx, ry)
    c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = 1.2 * dpr
    c.beginPath(); c.arc(0, 0, rr * 0.82, 0, 7); c.stroke()
    for (let i = 0; i < 4; i++) {
      c.save(); c.rotate(i * Math.PI / 2)
      c.beginPath(); c.moveTo(0, -rr * 1.15); c.lineTo(rr * 0.2, -rr * 0.2); c.lineTo(-rr * 0.2, -rr * 0.2); c.closePath(); c.fillStyle = i === 0 ? '#b3262a' : INK; c.fill()
      c.restore()
    }
    c.save(); c.rotate(Math.PI / 4)
    for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.beginPath(); c.moveTo(0, -rr * 0.78); c.lineTo(rr * 0.1, -rr * 0.15); c.lineTo(-rr * 0.1, -rr * 0.15); c.closePath(); c.fillStyle = 'rgba(47,30,15,0.7)'; c.fill() }
    c.restore()
    c.restore()
    label(c, 'N', W - 62 * dpr * Math.min(1.4, short / 600), H - 62 * dpr * Math.min(1.4, short / 600) - 30 * dpr * Math.min(1.4, short / 600) * 1.45 - fs * 0.2, fs * 0.9, { color: '#b3262a' })
  }

  // -------------------------------------------------------------------------- dynamic layer
  const mkPos = { x: 0, y: 0 }
  function toScreen(x, z, out) {
    out.x = Math.max(14 * dpr, Math.min(W - 14 * dpr, wx(x)))
    out.y = Math.max(14 * dpr, Math.min(H - 14 * dpr, wz(z)))
    return wx(x) === out.x && wz(z) === out.y
  }

  function drawDynamic(time) {
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, W, H)
    g.drawImage(base, 0, 0)
    const mk = game.markers || []
    const obj = game.objective
    const n = mk.length + (obj && obj.x != null ? 1 : 0)
    const pulse = 0.5 + 0.5 * Math.sin(time * 4)
    for (let i = 0; i < n; i++) {
      const m = i < mk.length ? mk[i] : { type: 'objective', x: obj.x, z: obj.z, label: 'Objective', active: true }
      const on = toScreen(m.x, m.z, mkPos)
      const col = MKC[m.type] || MKC.default
      const r = 6.5 * dpr
      g.save()
      g.translate(mkPos.x, mkPos.y)
      if (m.active !== false) {
        g.strokeStyle = col; g.globalAlpha = 0.55 * (1 - pulse); g.lineWidth = 2 * dpr
        g.beginPath(); g.arc(0, 0, r * (1.3 + pulse * 1.2), 0, 7); g.stroke()
        g.globalAlpha = 1
      } else g.globalAlpha = 0.5
      g.rotate(Math.PI / 4)
      g.fillStyle = col; g.strokeStyle = '#fff6da'; g.lineWidth = 1.8 * dpr
      g.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5); g.strokeRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5)
      g.restore()
      if (on && m.label) label(g, m.label, mkPos.x, mkPos.y - r * 2.1, Math.max(10 * dpr, Math.min(W, H) * 0.017), { weight: 700, font: 'Alegreya Sans', color: '#4a1212' })
    }
    // player
    const pp = player.renderPos
    toScreen(pp.x, pp.z, mkPos)
    g.save()
    g.translate(mkPos.x, mkPos.y)
    const k = Math.min(1.5, Math.min(W, H) / 560)
    g.fillStyle = 'rgba(70,170,255,0.18)'
    g.strokeStyle = '#2b7fb8'; g.lineWidth = 1.5 * dpr
    g.beginPath(); g.arc(0, 0, (13 + pulse * 5) * dpr * k, 0, 7); g.fill(); g.stroke()
    g.rotate(-(player.lookYaw || 0))
    const cone = g.createRadialGradient(0, 0, 0, 0, 0, 70 * dpr * k)
    cone.addColorStop(0, 'rgba(255,241,193,0.5)'); cone.addColorStop(1, 'rgba(255,241,193,0)')
    g.fillStyle = cone
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 70 * dpr * k, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.closePath(); g.fill()
    g.rotate((player.lookYaw || 0) - (player.facing || 0))
    g.scale(dpr * k, dpr * k)
    g.beginPath(); g.moveTo(0, -13); g.lineTo(8.5, 9); g.lineTo(0, 4); g.lineTo(-8.5, 9); g.closePath()
    g.fillStyle = '#ffd36a'; g.strokeStyle = INK; g.lineWidth = 2; g.lineJoin = 'round'
    g.shadowColor = 'rgba(255,200,90,0.9)'; g.shadowBlur = 10
    g.fill(); g.shadowBlur = 0; g.stroke()
    g.restore()
  }

  // -------------------------------------------------------------------------- lifecycle
  let fontsReady = false
  document.fonts && document.fonts.load('700 14px Cinzel').then(() => { fontsReady = true; baseKey = '' })

  return {
    el,
    zoomBtn,
    closeBtn,
    toggleZoom,
    setDevice(device, glyphsFn) {
      legend.querySelector('.close-hint').textContent = device === 'touch' ? 'Tap Close to leave' : `${glyphsFn('map', device).join(' / ')} or ${glyphsFn('back', device).join(' / ')} to close   ·   ${glyphsFn('confirm', device).join(' / ')} to change scale`
    },
    update(time, visible) {
      if (!visible) return
      const r = wrap.getBoundingClientRect()
      const d = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(64, Math.round(r.width * d)), hh = Math.max(64, Math.round(r.height * d))
      const key = w + 'x' + hh + zoom
      if (key !== baseKey) {
        baseKey = key
        W = cv.width = w; H = cv.height = hh; dpr = d
        Z = ZOOMS[zoom]
        S = Math.min(W, H) / Z.ext
        drawBase()
      }
      drawDynamic(time)
    },
  }
}

