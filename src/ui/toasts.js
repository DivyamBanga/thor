// Toasts: slide-in notices for 'toast', 'apple', 'rune', 'beacon' and 'trialFinish' events.
import { events } from '../core/events.js'
import { h, fmtTime, addCorners } from './util.js'

const ICON = { apple: 'ᚠ', rune: 'ᚱ', beacon: 'ᚲ', trial: 'ᛏ', info: 'ᛁ', good: 'ᛟ', warn: 'ᚦ' }

export function createToasts(ui) {
  const box = h('div', 'toasts')
  ui.root.append(box)
  const live = []

  function push(kind, title, text, ms = 4600) {
    const t = h('div', 'toast ' + kind)
    addCorners(t)
    t.append(h('div', 'toast-ico', ICON[kind] || ICON.info))
    const body = h('div', 'toast-body')
    body.append(h('div', 'toast-title', title || ''))
    if (text) body.append(h('div', 'toast-text', text))
    t.append(body)
    box.prepend(t)
    void t.offsetWidth
    t.classList.add('in')
    live.unshift(t)
    while (live.length > 4) kill(live[live.length - 1])
    t._timer = setTimeout(() => kill(t), ms)
    ui.emitSound('toast')
  }
  function kill(t) {
    const i = live.indexOf(t)
    if (i < 0) return
    live.splice(i, 1)
    clearTimeout(t._timer)
    t.classList.remove('in')
    t.classList.add('out')
    setTimeout(() => t.remove(), 450)
  }

  events.on('toast', (e) => { if (e) push(e.kind || 'info', e.title, e.text) })
  events.on('apple', (e) => { if (e) push('apple', e.title || 'Golden Apple of Iðunn', `${e.count} of ${e.total} gathered`) })
  events.on('rune', (e) => { if (e) push('rune', e.title || 'Runestone found', e.verse || `${e.count} of ${e.total} read`, e.verse ? 9000 : 4600) })
  events.on('beacon', (e) => { if (e) push('beacon', e.title || 'Beacon lit', `${e.count} of ${e.total} aflame`) })
  events.on('trialFinish', (e) => {
    if (!e) return
    const med = e.medal ? e.medal[0].toUpperCase() + e.medal.slice(1) + ' medal' : 'Finished'
    push('trial', (e.name || 'Trial') + (e.newBest ? ' · New best' : ''), `${med} · ${fmtTime(e.time)}`, 5200)
  })

  return {
    update(on) { box.classList.toggle('show', on) },
  }
}
