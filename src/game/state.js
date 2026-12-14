// Shared game/meta state. Objectives write trial/collect/saga/markers; the UI reads everything.
export const game = {
  screen: 'boot', // 'boot' | 'title' | 'play' | 'pause' | 'results' | 'journal' | 'settings' | 'map'
  time: 0, // seconds since play began
  timeOfDay: 'dusk', // 'dusk' | 'night' | 'dawn'
  hudVisible: true,

  // trials (timed rune-ring courses)
  trial: null, // { id, name, state: 'countdown'|'running'|'finished', countdown, time, index, total, splits:[], best, medal, medals:{gold,silver,bronze} }
  trials: [], // [{ id, name, desc, best, medal, unlocked }]

  // collectibles
  collect: { apples: 0, applesTotal: 30, runes: 0, runesTotal: 12, beacons: 0, beaconsTotal: 9 },

  // saga: style score from chained moves
  saga: { score: 0, combo: 0, multiplier: 1, chain: 0, last: '', best: 0 },

  // markers for the compass / map: [{ id, type, x, y, z, label, active }]
  markers: [],

  // current objective line for the HUD
  objective: null, // { text, x, y, z }

  // player settings (persisted by the game glue). UI edits them through actions.setSetting.
  settings: {
    sensitivity: 1, // mouse look multiplier
    invertY: false,
    padSensitivity: 1,
    master: 0.8,
    music: 0.55,
    sfx: 0.85,
    quality: 'auto', // 'auto' | 'high' | 'medium' | 'low' (applied on reload)
    fov: 1, // field of view multiplier 0.85..1.2
    reduceMotion: false, // disables speed blur, chromatic fringe and most camera shake
    showFps: false,
  },

  // Commands the UI can call. The game glue (src/game/game.js) replaces these no-ops at startup.
  actions: {
    start() {}, // leave the title screen and start playing (also unlocks audio + pointer lock)
    resume() {},
    pause() {},
    respawn() {},
    setTime(name) {}, // 'dusk' | 'night' | 'dawn'
    setSetting(key, value) {}, // updates game.settings[key], persists and applies it
    startTrial(id) {}, // teleport to the trial start and begin the countdown
    quitTrial() {},
    quitToTitle() {},
    resetProgress() {},
  },
}
