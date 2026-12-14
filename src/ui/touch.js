// Touch controls: action buttons (bound through input.bindTouchButton) and the virtual stick visual.
import { events } from '../core/events.js'
import { h } from './util.js'

const BUTTONS = [
  { a: 'swing', label: 'SWING', rune: 'ᚦ', cls: 'swing' },
  { a: 'jump', label: 'FLY', rune: 'ᚨ', cls: 'jump' },
  { a: 'boost', label: 'BOOST', rune: 'ᛏ', cls: 'boost' },
  { a: 'dive', label: 'DIVE', rune: 'ᛉ', cls: 'dive' },
  { a: 'zip', label: 'ZIP', rune: 'ᚲ', cls: 'zip' },
  { a: 'bolt', label: 'BOLT', rune: 'ᛋ', cls: 'bolt' },
  { a: 'pause', label: 'II', rune: '', cls: 'pausebtn' },
]

export function createTouch(ui) {
  const el = h('div', 'touch')
  for (const b of BUTTONS) {
    const btn = h('div', 'tbtn ' + b.cls)
    btn.append(h('span', 'tb-rune', b.rune), h('span', 'tb-label', b.label))
    el.append(btn)
    ui.input.bindTouchButton(btn, b.a)
  }
  const base = h('div', 'tstick')
  const knob = h('i', 'tknob')
  base.append(knob)
  el.append(base)
  ui.root.append(el)

  events.on('stick', (e) => {
    if (!e || !e.active) { base.classList.remove('on'); return }
    base.classList.add('on')
    base.style.transform = `translate3d(${e.ox}px,${e.oy}px,0)`
    knob.style.transform = `translate3d(${(e.x || 0) * 60}px,${(e.y || 0) * 60}px,0)`
  })

  return {
    update(on) { el.classList.toggle('show', on) },
  }
}
