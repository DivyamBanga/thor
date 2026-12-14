// Small DOM helpers, ornaments and input glyphs for the UI.

export function h(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

// Only touch the DOM when the string actually changed.
export function setText(el, s) {
  if (el._t !== s) { el._t = s; el.textContent = s }
}

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--'
  t = Math.max(0, t)
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`
}

// Corner ornament: a knotwork-inspired bracket with a stud and curled terminals (original design).
const CORNER = `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="M3 42V15C3 8 8 3 15 3H42" stroke="#e8c36a" stroke-width="1.7"/>
<path d="M9 42V17C9 13 13 9 17 9H42" stroke="#e8c36a" stroke-opacity=".42" stroke-width="1"/>
<path d="M3 24c5 0 7-4 5-7M24 3c0 5-4 7-7 5" stroke="#fff1c1" stroke-opacity=".75" stroke-width="1.1"/>
<path d="M9.5 3.8L15.8 10 9.5 16.2 3.2 10z" fill="#e8c36a" fill-opacity=".18" stroke="#fff1c1" stroke-width="1.1"/>
<circle cx="3" cy="42" r="1.8" fill="#e8c36a" stroke="none"/><circle cx="42" cy="3" r="1.8" fill="#e8c36a" stroke="none"/>
<circle cx="10" cy="10" r="1.3" fill="#fff1c1" stroke="none"/>
</svg>`

export function addCorners(el) {
  for (let i = 0; i < 4; i++) {
    const s = h('span', 'corner c' + i)
    s.innerHTML = CORNER
    el.appendChild(s)
  }
}

export function panel(cls = '') {
  const p = h('div', 'panel ' + cls)
  addCorners(p)
  p.append(h('span', 'knot top'), h('span', 'knot bot'))
  return p
}

// Interlaced two-strand rope strip as a data URI (set as --knot on the UI root).
export function knotUrl() {
  const A = 'M0 6Q10 -2.4 20 6T40 6'
  const B = 'M0 6Q10 14.4 20 6T40 6'
  const strand = (d) => `<path d="${d}" stroke="#0d0b14" stroke-opacity=".9" stroke-width="3.4"/><path d="${d}" stroke="#e8c36a" stroke-width="1.25"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="12" viewBox="0 0 40 12"><defs><clipPath id="k"><rect x="-3" y="0" width="7" height="12"/><rect x="36" y="0" width="7" height="12"/></clipPath></defs><g fill="none" stroke-linecap="round">${strand(B)}${strand(A)}<g clip-path="url(#k)">${strand(B)}</g></g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

// ---- device-aware input glyphs -------------------------------------------------------------
const GLYPHS = {
  kbm: {
    swing: ['LMB'], jump: ['Space'], boost: ['Shift'], dive: ['C'], bolt: ['F'], zip: ['Q', 'RMB'],
    reset: ['R'], pause: ['Esc'], map: ['Tab'], mute: ['M'], hud: ['H'], time: ['N'], confirm: ['Enter'], back: ['Esc', 'Backspace'],
    move: ['W', 'A', 'S', 'D'], look: ['Mouse'], nav: ['Arrows'],
  },
  pad: {
    swing: ['RT'], jump: ['A'], boost: ['LT'], dive: ['B'], bolt: ['Y'], zip: ['X'],
    reset: ['D-pad Down'], pause: ['Start'], map: ['Back'], mute: [], hud: [], time: ['D-pad Up'], confirm: ['A'], back: ['B'],
    move: ['L-Stick'], look: ['R-Stick'], nav: ['D-pad'],
  },
  touch: {
    swing: ['Swing'], jump: ['Fly'], boost: ['Boost'], dive: ['Dive'], bolt: ['Bolt'], zip: ['Zip'],
    reset: [], pause: ['II'], map: [], mute: [], hud: [], time: [], confirm: ['Tap'], back: ['Back'],
    move: ['Left thumb'], look: ['Right thumb'], nav: ['Tap'],
  },
}

export function glyphs(action, device) {
  return (GLYPHS[device] || GLYPHS.kbm)[action] || []
}

// Fill `el` with text where {action} tokens become keycaps for the current device.
export function renderHint(el, tpl, device) {
  el.textContent = ''
  const parts = tpl.split(/\{(\w+)\}/)
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) { if (parts[i]) el.append(document.createTextNode(parts[i])); continue }
    const labels = glyphs(parts[i], device)
    labels.forEach((l, k) => {
      if (k) el.append(h('span', 'key-sep', '/'))
      el.append(h('kbd', 'key dev-' + device, l))
    })
  }
}

// ---- medal artwork -------------------------------------------------------------------------
const MEDAL = {
  gold: ['#fff1c1', '#e8c36a', '#8a5a14'],
  silver: ['#f4f8ff', '#b9c6d8', '#5d6b80'],
  bronze: ['#ffd9b0', '#cc8650', '#6b3a1c'],
}
export function medalSvg(kind) {
  const c = MEDAL[kind]
  if (!c) {
    return `<svg viewBox="0 0 64 64" fill="none"><circle cx="32" cy="34" r="20" stroke="#e8c36a" stroke-opacity=".3" stroke-width="2" stroke-dasharray="3 5"/><text x="32" y="42" text-anchor="middle" font-size="22" fill="#e8c36a" fill-opacity=".3" font-family="Noto Sans Runic">ᛟ</text></svg>`
  }
  const id = 'm' + kind
  return `<svg viewBox="0 0 64 64"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient></defs>
<path d="M20 2h10l6 17-9 5zM44 2H34l-6 17 9 5z" fill="#8a2f2f" stroke="#2a0e0e" stroke-width="1"/>
<circle cx="32" cy="38" r="21" fill="url(#${id})" stroke="${c[2]}" stroke-width="2"/>
<circle cx="32" cy="38" r="16.5" fill="none" stroke="${c[2]}" stroke-opacity=".7" stroke-width="1.2" stroke-dasharray="2.2 2.6"/>
<text x="32" y="46.5" text-anchor="middle" font-size="23" font-family="Noto Sans Runic" fill="${c[2]}">ᚦ</text>
<path d="M18 28c4-6 10-9 17-8" stroke="#fff" stroke-opacity=".55" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`
}

export const FUTHARK = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᚺ', 'ᚾ', 'ᛁ', 'ᛃ', 'ᛇ', 'ᛈ', 'ᛉ', 'ᛊ']
