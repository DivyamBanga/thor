// Minimal event bus. Gameplay emits; audio, FX and UI listen. Event names are documented in
// docs/ARCHITECTURE.md (cast, attach, release, perfect, land, slam, zip, ...).
const handlers = new Map()

export const events = {
  on(name, fn) {
    let set = handlers.get(name)
    if (!set) { set = new Set(); handlers.set(name, set) }
    set.add(fn)
    return () => set.delete(fn)
  },
  once(name, fn) {
    const off = events.on(name, (d) => { off(); fn(d) })
    return off
  },
  emit(name, data) {
    const set = handlers.get(name)
    if (set) for (const fn of [...set]) {
      try { fn(data) } catch (e) { console.error('[events]', name, e) }
    }
    const any = handlers.get('*')
    if (any) for (const fn of [...any]) fn(name, data)
  },
}
