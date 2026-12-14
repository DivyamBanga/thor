// localStorage wrapper. The github.io origin is shared with the user's other sites, so every key
// is prefixed. All access is guarded: private mode or a full quota must never break the game.
const PREFIX = 'thor-'

export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      return raw == null ? fallback : JSON.parse(raw)
    } catch {
      return fallback
    }
  },
  set(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)) } catch { /* ignore */ }
  },
  remove(key) {
    try { localStorage.removeItem(PREFIX + key) } catch { /* ignore */ }
  },
}
