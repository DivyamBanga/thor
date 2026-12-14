// Menu screens (title, pause, settings, trials, journal, controls, credits, trial results) and the
// keyboard / gamepad / pointer navigation shared by all of them.
import { events } from '../core/events.js'
import { store } from '../core/storage.js'
import { game } from '../game/state.js'
import { h, panel, setText, fmtTime, renderHint, medalSvg, FUTHARK } from './util.js'

const VERSE = 'The hammer sings upon the storm-road, and the cloud-sea falls away.'

const SETTINGS = [
  { group: 'Controls' },
  { key: 'sensitivity', label: 'Mouse sensitivity', type: 'slider', min: 0.2, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  { key: 'invertY', label: 'Invert Y axis', type: 'toggle' },
  { key: 'padSensitivity', label: 'Gamepad sensitivity', type: 'slider', min: 0.3, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  { group: 'Audio' },
  { key: 'master', label: 'Master volume', type: 'slider', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'music', label: 'Music', type: 'slider', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'sfx', label: 'Sound effects', type: 'slider', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { group: 'Visuals' },
  { key: 'quality', label: 'Quality', type: 'choice', options: ['auto', 'high', 'medium', 'low'], note: true },
  { key: 'fov', label: 'Field of view', type: 'slider', min: 0.85, max: 1.2, step: 0.01, fmt: (v) => Math.round(60 * v) + '°' },
  { key: 'timeOfDay', label: 'Time of day', type: 'choice', options: ['dusk', 'night', 'dawn'], special: 'time' },
  { key: 'reduceMotion', label: 'Reduce motion', type: 'toggle' },
  { key: 'showFps', label: 'Show FPS', type: 'toggle' },
]

const CONTROLS = [
  ['Move', 'W A S D', 'Left stick'],
  ['Look', 'Mouse', 'Right stick'],
  ['Swing (hold)', 'LMB / E', 'RT / RB'],
  ['Jump, fly (hold in air)', 'Space', 'A'],
  ['Boost', 'Shift', 'LT / L3'],
  ['Dive and slam', 'C / Ctrl', 'B'],
  ['Zip', 'RMB / Q', 'X'],
  ['Lightning', 'F / MMB', 'Y'],
  ['Respawn', 'R', 'D-pad Down'],
  ['Map', 'Tab', 'Back'],
  ['Pause', 'Esc / P', 'Start'],
  ['Time of day', 'N', 'D-pad Up'],
  ['Hide HUD', 'H', ''],
  ['Mute', 'M', ''],
]

export function createMenus(ui) {
  const { input } = ui
  const A = () => game.actions
  const S = ui.S

  // ------------------------------------------------------------------ helpers
  function makeScreen(name, cls = '') {
    const el = h('div', 'screen ' + name + ' ' + cls)
    const scrim = h('div', 'scrim')
    el.append(scrim)
    ui.screensEl.append(el)
    const s = { name, el, items: [], focus: -1, cols: 1, clearOnLeave: false, back: null, hints: [] }
    S[name] = s
    return s
  }
  function navHint(s, parent, extra = '') {
    const e = h('div', 'nav-hint')
    s.hints.push(e)
    renderHint(e, '{nav} navigate   ·   {confirm} select   ·   {back} back' + extra, ui.device)
    parent.append(e)
    return e
  }
  function setFocus(s, i, quiet) {
    if (i === s.focus) return
    const prev = s.items[s.focus]
    if (prev) prev.el.classList.remove('focus')
    s.focus = i
    const it = s.items[i]
    if (it) {
      it.el.classList.add('focus')
      if (it.el.scrollIntoView && it.scroll !== false) it.el.scrollIntoView({ block: 'nearest' })
      if (!quiet) ui.hover()
    }
    s.el.classList.toggle('has-focus', i >= 0)
    if (s.onFocus) s.onFocus(i)
  }
  function addItem(s, el, opts = {}) {
    const it = { el, ...opts }
    const idx = s.items.push(it) - 1
    el.addEventListener('pointerenter', () => { ui.navMode = 'mouse'; if (it.enabled !== false) setFocus(s, idx) })
    if (s.clearOnLeave) el.addEventListener('pointerleave', () => { if (ui.navMode === 'mouse' && s.focus === idx) setFocus(s, -1, true) })
    if (it.activate) el.addEventListener('click', (e) => { e.stopPropagation(); ui.navMode = 'mouse'; activate(s, it) })
    return it
  }
  function activate(s, it) {
    if (it.enabled === false) { ui.deny(it.el); return }
    ui.click()
    it.activate && it.activate()
  }
  function button(label, rune, cls = '') {
    const b = h('button', 'mbtn ' + cls)
    b.type = 'button'
    b.append(h('span', 'mb-rune', rune || 'ᛜ'), h('span', 'mb-label', label), h('span', 'mb-arrow'))
    return b
  }
  function open(name) { ui.state.sub = name; ui.click() }
  function head(titleText, sub) {
    const d = h('div', 'p-head')
    d.append(h('div', 'p-title', titleText))
    if (sub) d.append(h('div', 'p-sub', sub))
    d.append(h('div', 'divider'))
    return d
  }
  const back = (s) => { s.back = () => { ui.state.sub = null } }

  // ------------------------------------------------------------------ title
  const title = makeScreen('title')
  title.clearOnLeave = true
  {
    const inner = h('div', 'title-inner')
    const runes = h('div', 'title-runes', 'ᚦ ᛟ ᚱ')
    const wm = h('div', 'wordmark', 'THOR')
    wm.dataset.text = 'THOR'
    const sub = h('div', 'subtitle')
    sub.append(h('i'), h('span', '', 'SKIES OF ASGARD'), h('i'))
    const bolt = h('div', 'title-bolt')
    bolt.innerHTML = '<svg viewBox="0 0 400 20" fill="none"><path d="M0 10H150L162 3 170 17 180 5 190 15 200 10H400" stroke="url(#tb)" stroke-width="1.4" stroke-linejoin="round"/><defs><linearGradient id="tb"><stop offset="0" stop-color="#e8c36a" stop-opacity="0"/><stop offset=".25" stop-color="#e8c36a"/><stop offset=".5" stop-color="#cfeaff"/><stop offset=".75" stop-color="#e8c36a"/><stop offset="1" stop-color="#e8c36a" stop-opacity="0"/></linearGradient></defs></svg>'
    const verse = h('div', 'verse', VERSE)
    const menu = h('div', 'menu')
    const mk = (label, rune, fn, cls) => {
      const b = button(label, rune, cls)
      menu.append(b)
      addItem(title, b, { activate: fn })
    }
    mk('Play', 'ᚦ', () => A().start(), 'primary')
    mk('Trials', 'ᛏ', () => open('trials'))
    mk('Journal', 'ᚱ', () => open('journal'))
    mk('Settings', 'ᛜ', () => open('settings'))
    mk('Credits', 'ᛟ', () => open('credits'))
    const begin = h('div', 'begin')
    begin.append(h('span', 'begin-txt', 'Click to begin'))
    title.begin = begin
    ui.onDevice.push((d) => { begin.firstChild.textContent = d === 'touch' ? 'Tap to begin' : d === 'pad' ? 'Press A to begin' : 'Click to begin' })
    inner.append(runes, wm, sub, bolt, verse, menu, begin)
    const foot = h('div', 'title-foot')
    navHint(title, foot)
    title.el.append(inner, foot)
    title.el.addEventListener('click', (e) => { if (!e.target.closest('.mbtn')) { ui.click(); A().start() } })
    title.confirmNone = () => { ui.click(); A().start() }
  }

  // ------------------------------------------------------------------ pause
  const pause = makeScreen('pause')
  {
    const pn = panel('narrow')
    pn.append(head('PAUSED', 'the storm holds its breath'))
    const menu = h('div', 'menu')
    const mk = (label, rune, fn, cls) => {
      const b = button(label, rune, cls)
      menu.append(b)
      addItem(pause, b, { activate: fn })
    }
    mk('Resume', 'ᚦ', () => A().resume(), 'primary')
    mk('Respawn', 'ᚱ', () => { A().respawn(); A().resume() })
    mk('Abandon trial', 'ᛉ', () => { A().quitTrial(); A().resume() })
    mk('Map', 'ᛗ', () => A().openMap())
    mk('Trials', 'ᛏ', () => open('trials'))
    mk('Journal', 'ᚲ', () => open('journal'))
    mk('Settings', 'ᛜ', () => open('settings'))
    mk('Controls', 'ᚹ', () => open('controls'))
    mk('Quit to title', 'ᛉ', () => A().quitToTitle(), 'quiet')
    pn.append(menu)
    navHint(pause, pn)
    pause.el.append(pn)
    pause.back = () => A().resume()
    // 'Abandon trial' only exists while a trial is running
    const ab = pause.items[2]
    pause.sync = () => {
      const t = game.trial
      const on = !!t && (t.state === 'countdown' || t.state === 'running')
      if (ab.enabled !== on) { ab.enabled = on; ab.el.style.display = on ? '' : 'none' }
    }
  }

  // ------------------------------------------------------------------ settings
  const settings = makeScreen('settings')
  const rows = []
  const bootQuality = game.settings.quality
  {
    const pn = panel('wide')
    pn.append(head('SETTINGS', 'shape the storm to your hand'))
    const list = h('div', 'rows')
    for (const d of SETTINGS) {
      if (d.group) { list.append(h('div', 'row-group', d.group)); continue }
      const row = h('div', 'row t-' + d.type)
      row.append(h('div', 'row-label', d.label))
      const ctl = h('div', 'row-ctl')
      row.append(ctl)
      const cur = () => (d.special === 'time' ? game.timeOfDay : game.settings[d.key])
      const set = (v) => { if (d.special === 'time') A().setTime(v); else A().setSetting(d.key, v) }
      const r = { d, sync() {} }
      let it
      if (d.type === 'slider') {
        const track = h('div', 'slider')
        const fill = h('i', 'sl-fill'), knob = h('b', 'sl-knob')
        track.append(fill, knob)
        const val = h('span', 'row-val')
        ctl.append(track, val)
        const apply = (v) => {
          v = Math.min(d.max, Math.max(d.min, Math.round(v / d.step) * d.step))
          v = +v.toFixed(3)
          if (v !== cur()) set(v)
        }
        const fromPointer = (e) => {
          const b = track.getBoundingClientRect()
          apply(d.min + Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)) * (d.max - d.min))
        }
        track.addEventListener('pointerdown', (e) => {
          track.setPointerCapture(e.pointerId)
          track._drag = true
          fromPointer(e)
          ui.click()
        })
        track.addEventListener('pointermove', (e) => { if (track._drag) fromPointer(e) })
        const end = () => { track._drag = false }
        track.addEventListener('pointerup', end)
        track.addEventListener('pointercancel', end)
        it = { adjust: (dir) => apply(cur() + dir * d.step * (d.max - d.min > 2 ? 2 : 4)) }
        r.sync = () => {
          const v = cur()
          if (v === r.v) return
          r.v = v
          const f = (v - d.min) / (d.max - d.min)
          fill.style.transform = `scaleX(${f})`
          knob.style.left = f * 100 + '%'
          val.textContent = d.fmt(v)
        }
      } else if (d.type === 'toggle') {
        const sw = h('button', 'switch')
        sw.type = 'button'
        sw.innerHTML = '<i></i>'
        const val = h('span', 'row-val')
        ctl.append(sw, val)
        sw.addEventListener('click', (e) => { e.stopPropagation(); ui.click(); set(!cur()) })
        it = { activate: () => set(!cur()), adjust: (dir) => set(dir > 0) }
        r.sync = () => {
          const v = !!cur()
          if (v === r.v) return
          r.v = v
          sw.classList.toggle('on', v)
          val.textContent = v ? 'On' : 'Off'
        }
      } else {
        const seg = h('div', 'seg')
        const btns = d.options.map((o) => {
          const b = h('button', 'seg-opt', o[0].toUpperCase() + o.slice(1))
          b.type = 'button'
          b.addEventListener('click', (e) => { e.stopPropagation(); ui.click(); set(o) })
          seg.append(b)
          return b
        })
        ctl.append(seg)
        const cyc = (dir) => {
          const i = d.options.indexOf(cur())
          set(d.options[(i + dir + d.options.length) % d.options.length])
        }
        it = { activate: () => cyc(1), adjust: cyc }
        r.sync = () => {
          const v = cur()
          if (v === r.v) return
          r.v = v
          btns.forEach((b, i) => b.classList.toggle('on', d.options[i] === v))
        }
        if (d.note) {
          r.note = h('div', 'row-note', 'Applies after a reload')
          const rl = h('button', 'btn small', 'Reload now')
          rl.type = 'button'
          rl.addEventListener('click', (e) => { e.stopPropagation(); location.reload() })
          r.note.append(rl)
          row.append(r.note)
        }
      }
      rows.push(r)
      list.append(row)
      addItem(settings, row, it)
    }
    pn.append(list)
    const foot = h('div', 'p-foot')
    const reset = h('button', 'btn small danger', 'Reset progress')
    reset.type = 'button'
    let armed = 0
    const doReset = () => {
      if (!armed) {
        armed = 1
        reset.textContent = 'Press again to erase all progress'
        reset.classList.add('armed')
        setTimeout(() => { armed = 0; reset.textContent = 'Reset progress'; reset.classList.remove('armed') }, 3500)
        return
      }
      armed = 0
      reset.textContent = 'Reset progress'
      reset.classList.remove('armed')
      store.remove('runes'); runes.length = 0
      ui.resetTutorial && ui.resetTutorial()
      A().resetProgress()
      events.emit('toast', { title: 'Progress reset', text: 'The saga begins anew.', kind: 'info' })
    }
    reset.addEventListener('click', (e) => { e.stopPropagation(); ui.click(); doReset() })
    const bk = h('button', 'btn small', 'Back')
    bk.type = 'button'
    foot.append(reset, navHint(settings, foot), bk)
    pn.append(foot)
    settings.el.append(pn)
    settings.rowsEl = list
    settings.resetItem = addItem(settings, reset, { activate: doReset })
    settings.backItem = addItem(settings, bk, { activate: () => goBack() })
    settings.sync = () => {
      for (const r of rows) {
        r.sync()
        if (r.note) r.note.classList.toggle('show', r.d.key === 'quality' && game.settings.quality !== bootQuality)
      }
    }
  }

  // ------------------------------------------------------------------ trials
  const trials = makeScreen('trials')
  let trialSig = ''
  {
    const pn = panel('wide')
    pn.append(head('TRIALS', 'rune-ring races through the storm'))
    trials.list = h('div', 'rows trial-list')
    pn.append(trials.list)
    const foot = h('div', 'p-foot')
    const bk = h('button', 'btn small', 'Back')
    bk.type = 'button'
    foot.append(navHint(trials, foot), bk)
    pn.append(foot)
    trials.el.append(pn)
    trials.backBtn = bk
    trials.sync = () => {
      const sig = (game.trials || []).map((t) => `${t.id}|${t.best}|${t.medal}|${t.unlocked}`).join(';')
      if (sig === trialSig) return
      trialSig = sig
      trials.items.length = 0
      trials.focus = -1
      trials.list.textContent = ''
      if (!game.trials || !game.trials.length) trials.list.append(h('div', 'empty', 'No trials have been set yet.'))
      for (const t of game.trials || []) {
        const locked = t.unlocked === false
        const row = h('div', 'trial-row' + (locked ? ' locked' : ''))
        const med = h('div', 'tr-medal')
        med.innerHTML = locked ? '<span class="lock">ᛜ</span>' : medalSvg(t.medal)
        const body = h('div', 'tr-body')
        body.append(h('div', 'tr-title', t.name), h('div', 'tr-desc', locked ? 'Locked. Gather more of the saga to open this trial.' : t.desc || ''))
        const best = h('div', 'tr-bestcol')
        best.append(h('span', 'lbl', 'BEST'), h('span', 'val', t.best > 0 ? fmtTime(t.best) : '—'))
        const go = h('div', 'tr-go', locked ? 'Locked' : 'Start')
        row.append(med, body, best, go)
        trials.list.append(row)
        addItem(trials, row, { enabled: !locked, activate: () => { ui.state.sub = null; A().startTrial(t.id) } })
      }
      const bi = addItem(trials, trials.backBtn, { activate: () => goBack() })
      void bi
      if (ui.menuActive) setFocus(trials, 0, true)
    }
  }

  // ------------------------------------------------------------------ journal
  const journal = makeScreen('journal')
  const runes = store.get('runes', [])
  events.on('rune', (e) => {
    if (!e) return
    const id = e.id != null ? e.id : e.title
    if (!runes.some((r) => r.id === id)) {
      runes.push({ id, title: e.title || 'Runestone', verse: e.verse || '' })
      store.set('runes', runes)
    }
  })
  {
    const pn = panel('wide journal-panel')
    pn.append(head('JOURNAL', 'verses of the runestones, and the tally of the saga'))
    const stats = h('div', 'j-stats')
    const stat = (rune, name) => {
      const c = h('div', 'j-stat')
      const n = h('span', 'js-n')
      const bar = h('i', 'js-bar'), fill = h('b')
      bar.append(fill)
      c.append(h('span', 'js-rune', rune), h('div', 'js-body', ''), n)
      c.querySelector('.js-body').append(h('div', 'js-name', name), bar)
      stats.append(c)
      return { n, fill }
    }
    const stA = stat('ᚠ', 'Golden apples of Iðunn')
    const stR = stat('ᚱ', 'Runestones read')
    const stB = stat('ᚲ', 'Beacons lit')
    const stS = h('div', 'j-stat saga-best')
    stS.append(h('span', 'js-rune', 'ᛊ'), h('div', 'js-body'), h('span', 'js-n', '0'))
    stS.querySelector('.js-body').append(h('div', 'js-name', 'Best saga score'))
    stats.append(stS)
    const body = h('div', 'j-body')
    const grid = h('div', 'j-stones')
    const detail = h('div', 'j-detail')
    const dRune = h('div', 'jd-rune')
    const dTitle = h('div', 'jd-title')
    const dVerse = h('div', 'jd-verse')
    detail.append(dRune, dTitle, h('div', 'divider'), dVerse)
    body.append(grid, detail)
    pn.append(stats, body)
    const foot = h('div', 'p-foot')
    const bk = h('button', 'btn small', 'Back')
    bk.type = 'button'
    foot.append(navHint(journal, foot), bk)
    pn.append(foot)
    journal.el.append(pn)
    journal.cols = 4
    let sig = ''
    let sel = 0
    const showStone = (i, list) => {
      const r = list[i]
      sel = i
      dRune.textContent = r ? FUTHARK[i % FUTHARK.length] : 'ᛜ'
      dRune.classList.toggle('lock', !r)
      dTitle.textContent = r ? r.title : 'Undiscovered'
      dVerse.textContent = r ? (r.verse || 'The carving is worn faint, but the stone remembers you.') : 'A runestone waits somewhere in Asgard. Find it, and its verse will be written here.'
    }
    journal.onFocus = (i) => { if (i >= 0 && i < journal.stones) showStone(i, journal.list) }
    journal.sync = () => {
      const c = game.collect
      const total = c.runesTotal
      const list = runes.slice(0, total)
      while (list.length < Math.min(total, c.runes)) list.push({ id: 'x' + list.length, title: 'Weathered runestone', verse: '' })
      const s = `${list.map((r) => r.id).join(',')}|${total}|${c.apples}|${c.applesTotal}|${c.runes}|${c.beacons}|${c.beaconsTotal}|${game.saga.best}`
      if (s === sig) return
      sig = s
      journal.list = list
      journal.stones = total
      setText(stA.n, `${c.apples} / ${c.applesTotal}`); stA.fill.style.transform = `scaleX(${c.apples / c.applesTotal || 0})`
      setText(stR.n, `${Math.max(c.runes, list.length)} / ${total}`); stR.fill.style.transform = `scaleX(${Math.max(c.runes, list.length) / total || 0})`
      setText(stB.n, `${c.beacons} / ${c.beaconsTotal}`); stB.fill.style.transform = `scaleX(${c.beacons / c.beaconsTotal || 0})`
      setText(stS.querySelector('.js-n'), (game.saga.best || 0).toLocaleString())
      // keep the back button item (last) out of the stones list
      journal.items.length = 0
      journal.focus = -1
      grid.textContent = ''
      for (let i = 0; i < total; i++) {
        const r = list[i]
        const st = h('div', 'stone' + (r ? ' got' : ''))
        st.append(h('span', 'st-rune', r ? FUTHARK[i % FUTHARK.length] : 'ᛜ'), h('span', 'st-no', String(i + 1).padStart(2, '0')))
        grid.append(st)
        addItem(journal, st, { activate: () => showStone(i, list), scroll: false })
      }
      addItem(journal, bk, { activate: () => goBack() })
      showStone(Math.min(sel, Math.max(0, total - 1)), list)
      if (ui.menuActive) setFocus(journal, Math.min(sel, total - 1), true)
    }
  }

  // ------------------------------------------------------------------ controls
  const controls = makeScreen('controls')
  {
    const pn = panel('wide')
    pn.append(head('CONTROLS', 'the tether, the storm and the dive'))
    const t = h('div', 'ctl-table')
    const hd = h('div', 'ctl-row ctl-head')
    hd.append(h('span', '', ''), h('span', '', 'KEYBOARD AND MOUSE'), h('span', '', 'GAMEPAD'))
    t.append(hd)
    for (const [a, k, p] of CONTROLS) {
      const r = h('div', 'ctl-row')
      r.append(h('span', 'ctl-a', a))
      for (const txt of [k, p]) {
        const c = h('span', 'ctl-k')
        txt.split(' / ').forEach((l, i) => { if (!l) return; if (i) c.append(h('span', 'key-sep', '/')); c.append(h('kbd', 'key', l)) })
        r.append(c)
      }
      t.append(r)
    }
    pn.append(t)
    const tip = h('div', 'ctl-tip', 'Hold swing, let go near the bottom of the arc for a perfect release. Keep the storm full by skimming surfaces, diving and swinging well.')
    pn.append(tip)
    const foot = h('div', 'p-foot')
    const bk = h('button', 'btn small', 'Back')
    bk.type = 'button'
    foot.append(navHint(controls, foot), bk)
    pn.append(foot)
    controls.el.append(pn)
    addItem(controls, bk, { activate: () => goBack() })
  }

  // ------------------------------------------------------------------ credits
  const credits = makeScreen('credits')
  {
    const pn = panel('narrow credits-panel')
    pn.append(head('CREDITS', 'Thor: Skies of Asgard'))
    const body = h('div', 'credits-body')
    const lines = [
      ['Built with', 'three.js, three-mesh-bvh, postprocessing and Vite'],
      ['Movement', 'Inspired by the open-source swing city (MIT)'],
      ['Type', 'Cinzel, Alegreya Sans and Noto Sans Runic (SIL Open Font License)'],
      ['Myth', 'Drawn from the Poetic and Prose Eddas, public domain, retold in original verse and design'],
    ]
    for (const [a, b] of lines) { const l = h('div', 'cr-line'); l.append(h('span', 'cr-a', a), h('span', 'cr-b', b)); body.append(l) }
    pn.append(body)
    const foot = h('div', 'p-foot')
    const bk = h('button', 'btn small', 'Back')
    bk.type = 'button'
    foot.append(navHint(credits, foot), bk)
    pn.append(foot)
    credits.el.append(pn)
    addItem(credits, bk, { activate: () => goBack() })
  }

  // ------------------------------------------------------------------ trial results
  const results = makeScreen('results')
  let lastFinish = null
  events.on('trialFinish', (e) => { lastFinish = e })
  {
    const pn = panel('narrow results-panel')
    results.body = h('div', 'res-body')
    pn.append(results.body)
    const menu = h('div', 'menu row-menu')
    const retry = button('Retry', 'ᚱ', 'primary')
    const exit = button('Exit', 'ᛉ', 'quiet')
    menu.append(retry, exit)
    pn.append(menu)
    navHint(results, pn)
    results.el.append(pn)
    addItem(results, retry, { activate: () => { const t = game.trial; if (t) A().startTrial(t.id) } })
    addItem(results, exit, { activate: () => A().quitTrial() })
    results.back = () => A().quitTrial()
    results.build = () => {
      const t = game.trial || {}
      const b = results.body
      b.textContent = ''
      const medal = t.medal || (lastFinish && lastFinish.medal) || null
      const newBest = lastFinish && lastFinish.newBest
      b.append(h('div', 'res-kicker', 'TRIAL COMPLETE'), h('div', 'res-name', (t.name || (lastFinish && lastFinish.name) || 'Trial').toUpperCase()))
      const med = h('div', 'res-medal ' + (medal || 'none'))
      med.innerHTML = medalSvg(medal)
      b.append(med, h('div', 'res-medal-name', medal ? medal.toUpperCase() + ' MEDAL' : 'NO MEDAL'))
      const time = t.time != null ? t.time : lastFinish && lastFinish.time
      const best = t.best != null && t.best > 0 ? t.best : lastFinish && lastFinish.best
      const row = h('div', 'res-times')
      const c1 = h('div', 'res-t'); c1.append(h('span', 'lbl', 'TIME'), h('span', 'val', fmtTime(time)))
      const c2 = h('div', 'res-t'); c2.append(h('span', 'lbl', 'BEST'), h('span', 'val', best > 0 ? fmtTime(best) : '—'))
      row.append(c1, c2)
      b.append(row)
      if (newBest) b.append(h('div', 'res-newbest', 'NEW BEST'))
      if (t.medals) {
        const m = h('div', 'res-medals')
        for (const k of ['gold', 'silver', 'bronze']) {
          if (t.medals[k] == null) continue
          const s = h('span', 'rm ' + k + (time != null && time <= t.medals[k] ? ' got' : ''))
          s.append(h('i'), document.createTextNode(fmtTime(t.medals[k])))
          m.append(s)
        }
        b.append(m)
      }
    }
  }

  // ------------------------------------------------------------------ navigation
  let backFrame = -1, frameNo = 0
  function goBack() {
    if (backFrame === frameNo) return // one step back per frame, however many handlers fired
    backFrame = frameNo
    const name = ui.current
    const s = S[name]
    if (!s) return
    ui.click()
    if (ui.state.sub) { ui.state.sub = null; return }
    if (s.back) s.back()
    else if (name === 'map') ui.state.mapOpen = false
    else if (name === 'settings' || name === 'journal') A().resume()
  }
  ui.goBack = goBack

  const nav = { x: 0, y: 0, tx: 0, ty: 0, hold: true }
  function step(s, dx, dy) {
    if (s.focus < 0) {
      const first = s.items.findIndex((i) => i.enabled !== false)
      if (first >= 0) { ui.navMode = 'key'; setFocus(s, first) }
      return
    }
    ui.navMode = 'key'
    const n = s.items.length
    if (dx && s.cols > 1) {
      const i = s.focus + dx
      if (i >= 0 && i < n) setFocus(s, i)
    } else if (dx) {
      const it = s.items[s.focus]
      if (it && it.adjust) { it.adjust(dx); ui.hover() }
    }
    if (dy) {
      const stepN = s.cols > 1 && s.focus < s.stones ? s.cols : 1
      let i = s.focus
      for (let k = 0; k < n; k++) {
        i = (i + dy * stepN + n * 4) % n
        if (s.cols > 1 && dy > 0 && s.focus < s.stones && i >= s.stones) i = s.items.length - 1
        if (s.items[i].enabled !== false) break
      }
      setFocus(s, i)
    }
  }

  let shownName = null
  let keyStepT = -1
  let nowT = 0
  // taps shorter than a frame never reach input.move, so arrows are also taken from key events
  const KEYDIR = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] }
  events.on('key', (code) => {
    const d = KEYDIR[code]
    const s = S[shownName]
    if (!d || !s || !ui.menuActive) return
    keyStepT = nowT
    step(s, d[0], d[1])
  })
  const nameToEl = (n) => S[n]
  return {
    // name: the screen to show (or null for gameplay). menuOn: whether nav input applies.
    update(dt, time, name) {
      frameNo++
      if (name !== shownName) {
        const prev = S[shownName]
        if (prev) prev.el.classList.remove('show')
        shownName = name
        const s = nameToEl(name)
        if (s) {
          if (name === 'results') results.build()
          s.el.classList.add('show')
          for (const it of s.items) it.el.classList.remove('focus')
          s.focus = -2
          if (s.sync) s.sync()
          const first = name === 'title' ? -1 : s.items.findIndex((i) => i.enabled !== false)
          setFocus(s, first, true)
          if (name === 'journal') setFocus(s, 0, true)
          nav.hold = true
          if (ui.device === 'kbm') ui.navMode = name === 'title' ? 'mouse' : 'key'
        }
      }
      nowT = time
      const s = nameToEl(name)
      ui.menuActive = !!s
      if (!s) { input.take('confirm'); input.take('back'); return }
      if (s.sync) s.sync()
      if (name === 'title') {
        const has = s.focus >= 0
        s.el.classList.toggle('has-focus', has)
      }

      // directional nav from the stick / d-pad / arrows (input.move)
      const mx = input.move.x, my = input.move.y
      const dx = mx > 0.6 ? 1 : mx < -0.6 ? -1 : 0
      const dy = my > 0.6 ? -1 : my < -0.6 ? 1 : 0
      if (nav.hold) { if (!dx && !dy) nav.hold = false } else {
        if (dx !== nav.x) { nav.x = dx; nav.tx = 0.38; if (dx && time - keyStepT > 0.15) step(s, dx, 0) } else if (dx) { nav.tx -= dt; if (nav.tx <= 0) { nav.tx = 0.1; step(s, dx, 0) } }
        if (dy !== nav.y) { nav.y = dy; nav.ty = 0.38; if (dy && time - keyStepT > 0.15) step(s, 0, dy) } else if (dy) { nav.ty -= dt; if (nav.ty <= 0) { nav.ty = 0.1; step(s, 0, dy) } }
      }
      if (input.take('confirm')) {
        if (s.focus >= 0) activate(s, s.items[s.focus])
        else if (name === 'title') s.confirmNone()
      }
      if (input.take('back')) goBack()
    },
    syncHints() {
      for (const k in S) for (const e of S[k].hints) renderHint(e, '{nav} navigate   ·   {confirm} select   ·   {back} back', ui.device)
    },
  }
}

