// THE MASTER PLAN OF ASGARD
// Units are metres. x = east, y = up, z = south (north is -z). The top of the cloud sea is y = 0.
// Every world module reads positions from here so the realm fits together.
import { Noise } from '../core/noise.js'
import { smoothstep, clamp, lerp } from '../core/math.js'

const N = new Noise('asgard-plateau')

// ---------------------------------------------------------------------------------------------
// Main island (the citadel of Asgard)
// ---------------------------------------------------------------------------------------------
export const ISLAND = {
  center: [0, 0],
  baseRadius: 720,
  plateau: 300, // nominal top height
  underside: -650, // tip of the hanging rock (hidden in the cloud sea)
}

// Coastline radius at angle theta (radians, atan2(z, x)).
export function islandRadius(theta) {
  const c = Math.cos(theta), s = Math.sin(theta)
  return ISLAND.baseRadius + 70 * N.fbm2(c * 1.3 + 4.1, s * 1.3 - 2.7, 4) + 35 * Math.sin(theta * 3 + 0.7) - 20 * Math.cos(theta * 5 - 1.1)
}

// How far inside the coast a point is (positive = inside). Useful for wall and cliff placement.
export function insideDistance(x, z) {
  const r = Math.hypot(x, z)
  return islandRadius(Math.atan2(z, x)) - r
}

// ---------------------------------------------------------------------------------------------
// Landmarks. pad = flattened ground height under the building.
// ---------------------------------------------------------------------------------------------
export const LANDMARKS = {
  hlidskjalf: { name: 'Hliðskjálf', x: -210, z: -40, pad: 352, radius: 70, height: 372 }, // Odin's high seat: the tallest spire, player start on top
  valhalla: { name: 'Valhalla', x: 60, z: -360, pad: 334, length: 300, width: 92, yaw: 0, ridge: 92 }, // long axis along x
  glasir: { name: 'Glasir', x: 60, z: -238, radius: 62 }, // the grove of red-gold leaves before Valhalla's doors
  valgrind: { name: 'Valgrind', x: 60, z: -196, pad: 330, yaw: 0 }, // the great gate south of the grove
  gladsheim: { name: 'Glaðsheimr', x: 300, z: -110, pad: 322, radius: 70 }, // the gods' council with 12 high seats + Odin's
  bilskirnir: { name: 'Bilskirnir', x: 430, z: 210, pad: 316, radius: 120 }, // Thor's hall in Þrúðvangar, 540 rooms
  breidablik: { name: 'Breiðablik', x: -430, z: 260, pad: 306, radius: 70 }, // Baldr's shining hall
  forge: { name: 'Forges of Iðavöllr', x: -430, z: -270, pad: 320, radius: 90 }, // dwarven-style forges, glowing
  thingstead: { name: 'Thingstead', x: 0, z: 40, pad: 318, radius: 55 }, // central square, the road hub
  idavoll: { name: 'Iðavöllr', x: -40, z: 300, radius: 210 }, // open golden plain (no buildings, fields + tafl stones)
  southGate: { name: 'Bifröst Gate', x: 0, z: 690, pad: 306 },
  westGate: { name: 'West Gate', x: -700, z: 10, pad: 304 },
  eastGate: { name: 'East Gate', x: 712, z: -30, pad: 304 },
  northGate: { name: 'North Gate', x: 40, z: -700, pad: 336 },
  wallGap: { name: 'The Unfinished Wall', theta: -0.85, span: 0.12 }, // a section the giant mason never finished
}

// Flat pads blended into the terrain (x, z, radius of full flatness, blend width, height)
const PADS = [
  [LANDMARKS.hlidskjalf.x, LANDMARKS.hlidskjalf.z, 80, 60, LANDMARKS.hlidskjalf.pad],
  [LANDMARKS.valhalla.x, LANDMARKS.valhalla.z, 175, 70, LANDMARKS.valhalla.pad],
  [LANDMARKS.valgrind.x, LANDMARKS.valgrind.z - 30, 80, 50, LANDMARKS.valgrind.pad],
  [LANDMARKS.gladsheim.x, LANDMARKS.gladsheim.z, 85, 50, LANDMARKS.gladsheim.pad],
  [LANDMARKS.bilskirnir.x, LANDMARKS.bilskirnir.z, 135, 60, LANDMARKS.bilskirnir.pad],
  [LANDMARKS.breidablik.x, LANDMARKS.breidablik.z, 80, 50, LANDMARKS.breidablik.pad],
  [LANDMARKS.forge.x, LANDMARKS.forge.z, 100, 50, LANDMARKS.forge.pad],
  [LANDMARKS.thingstead.x, LANDMARKS.thingstead.z, 60, 50, LANDMARKS.thingstead.pad],
]

// Ground height of the plateau top. Deterministic and cheap: city and props sample it to sit
// on the ground; the terrain module meshes it. Returns -Infinity outside the island.
export function groundHeight(x, z) {
  const inside = insideDistance(x, z)
  if (inside < -2) return -Infinity
  let h = ISLAND.plateau
  h += 14 * N.fbm2(x * 0.0021 + 3.3, z * 0.0021 - 1.7, 3)
  h += 6 * N.fbm2(x * 0.009, z * 0.009, 2)
  h += 30 * smoothstep(250, -520, z) // the land rises toward Valhalla in the north
  // Hliðskjálf crag
  const dh = Math.hypot(x - LANDMARKS.hlidskjalf.x, z - LANDMARKS.hlidskjalf.z)
  h += 48 * (1 - smoothstep(60, 230, dh))
  // a low ridge along the eastern side
  h += 10 * Math.exp(-Math.pow((x - 520) / 160, 2)) * (0.6 + 0.4 * N.n2(z * 0.004, 1.3))
  // Iðavöllr is a broad shallow bowl
  const di = Math.hypot(x - LANDMARKS.idavoll.x, z - LANDMARKS.idavoll.z)
  h -= 8 * (1 - smoothstep(60, LANDMARKS.idavoll.radius + 60, di))
  // flatten pads
  for (const [px, pz, r, b, ph] of PADS) {
    const d = Math.hypot(x - px, z - pz)
    if (d < r + b) h = lerp(h, ph, 1 - smoothstep(r, r + b, d))
  }
  // roads are graded slightly smoother (sunk 0.3 m)
  // rim lip: the edge rises a little where the wall stands
  h += 4 * smoothstep(60, 15, inside)
  return h
}

// ---------------------------------------------------------------------------------------------
// Roads: polylines of [x, z]. Width in metres. The city keeps them clear.
// ---------------------------------------------------------------------------------------------
const L = LANDMARKS
export const ROADS = [
  { name: 'Valgrind Way', width: 22, points: [[0, 40], [20, -60], [50, -140], [60, -196]] },
  { name: 'Thunder Road', width: 20, points: [[0, 40], [140, 90], [280, 150], [380, 190]] },
  { name: 'Council Way', width: 16, points: [[0, 40], [120, -20], [230, -80], [300, -110]] },
  { name: 'Bifröst Way', width: 24, points: [[0, 40], [10, 200], [-10, 380], [0, 560], [0, 690]] },
  { name: 'West Way', width: 18, points: [[0, 40], [-140, 30], [-300, 40], [-500, 20], [-700, 10]] },
  { name: 'Allfather Stair', width: 14, points: [[0, 40], [-100, 0], [-160, -25], [-210, -40]] },
  { name: 'Shining Road', width: 14, points: [[-300, 40], [-380, 140], [-430, 260]] },
  { name: 'Smiths Road', width: 14, points: [[-300, 40], [-360, -100], [-430, -270]] },
  { name: 'East Way', width: 16, points: [[380, 190], [560, 90], [712, -30]] },
  { name: 'North Way', width: 16, points: [[60, -470], [50, -600], [40, -700]] },
  // ring road
  {
    name: 'Ring Road', width: 14, loop: true,
    points: Array.from({ length: 28 }, (_, i) => {
      const t = (i / 28) * Math.PI * 2
      const r = 470 + 30 * Math.sin(t * 3)
      return [Math.cos(t) * r, Math.sin(t) * r]
    }),
  },
]

// Distance from (x,z) to the nearest road centreline minus half its width (negative = on road).
export function roadDistance(x, z) {
  let best = Infinity
  for (const road of ROADS) {
    const p = road.points
    const n = road.loop ? p.length : p.length - 1
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % p.length]
      const abx = b[0] - a[0], abz = b[1] - a[1]
      const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz), 0, 1)
      const d = Math.hypot(x - a[0] - abx * t, z - a[1] - abz * t) - road.width / 2
      if (d < best) best = d
    }
  }
  return best
}

// ---------------------------------------------------------------------------------------------
// Þund (Thund), the roaring river: rises west of Glasir, curls around Hliðskjálf's north side,
// runs south past the western quarter and Iðavöllr, and plunges off the south-west rim as the great
// fall into the cloud sea (through a water gate in the wall). Width in metres.
// ---------------------------------------------------------------------------------------------
export const RIVER = {
  name: 'Þund',
  width: 18,
  points: [
    [-20, -252], [-90, -228], [-160, -205], [-250, -195], [-330, -140], [-362, -50], [-352, 40],
    [-318, 130], [-258, 215], [-205, 300], [-238, 400], [-330, 500], [-432, 566],
  ],
  fallTheta: Math.atan2(566, -432), // where it leaves the island (radians, atan2(z, x))
}

// Distance from (x,z) to the river centreline minus half its width (negative = in the water).
export function riverDistance(x, z) {
  let best = Infinity
  const p = RIVER.points
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1]
    const abx = b[0] - a[0], abz = b[1] - a[1]
    const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz), 0, 1)
    const d = Math.hypot(x - a[0] - abx * t, z - a[1] - abz * t)
    if (d < best) best = d
  }
  return best - RIVER.width / 2
}

// Areas where generic city buildings must not be placed (landmark footprints, plain, plazas)
export const KEEP_CLEAR = [
  { x: L.hlidskjalf.x, z: L.hlidskjalf.z, r: 95 },
  { x: L.valhalla.x, z: L.valhalla.z, r: 200 },
  { x: L.glasir.x, z: L.glasir.z, r: 80 },
  { x: L.valgrind.x, z: L.valgrind.z, r: 45 },
  { x: L.gladsheim.x, z: L.gladsheim.z, r: 95 },
  { x: L.bilskirnir.x, z: L.bilskirnir.z, r: 150 },
  { x: L.breidablik.x, z: L.breidablik.z, r: 90 },
  { x: L.forge.x, z: L.forge.z, r: 70 }, // forge buildings are placed by the landmark module
  { x: L.thingstead.x, z: L.thingstead.z, r: 60 },
  { x: L.idavoll.x, z: L.idavoll.z, r: L.idavoll.radius },
  { x: L.southGate.x, z: L.southGate.z - 40, r: 60 },
]

export function isClear(x, z, margin = 0) {
  for (const k of KEEP_CLEAR) if (Math.hypot(x - k.x, z - k.z) < k.r + margin) return false
  if (riverDistance(x, z) < 10 + margin) return false // keep the river banks open
  return true
}

// ---------------------------------------------------------------------------------------------
// The great wall around the rim
// ---------------------------------------------------------------------------------------------
export const WALL = {
  inset: 38, // metres inside the coastline
  height: 42, // wall walk height above ground
  thickness: 14,
  towerEvery: 115, // metres between towers along the wall
  towerHeight: 78,
  gates: ['southGate', 'westGate', 'eastGate', 'northGate'],
}
export function wallPoint(theta) {
  const r = islandRadius(theta) - WALL.inset
  return [Math.cos(theta) * r, Math.sin(theta) * r]
}

// ---------------------------------------------------------------------------------------------
// Bifröst: control points of the burning bridge from the south gate to Himinbjörg.
// ---------------------------------------------------------------------------------------------
export const BIFROST = {
  width: 36, // a broad road: it has to read from the city
  points: [
    [0, 312, 700], [10, 340, 860], [60, 410, 1150], [190, 480, 1500], [370, 478, 1880], [540, 410, 2250], [640, 345, 2520], [672, 332, 2600],
  ],
}

// Himinbjörg: Heimdall's crag at the bridge end
export const HIMINBJORG = { x: 690, z: 2700, top: 330, radius: 150, towerHeight: 170 }

// ---------------------------------------------------------------------------------------------
// Yggdrasil, the World Tree. Asgard sits within reach of its eastern bough.
// ---------------------------------------------------------------------------------------------
export const YGGDRASIL = {
  x: -1550, z: -1350,
  trunkRadiusBase: 170, // at the cloud sea
  trunkRadiusTop: 72, // where the crown splits
  crownBase: 1100,
  top: 1750,
  boughs: [
    // [end x, end y, end z, start height on trunk, thickness at trunk]
    { name: 'East Bough', end: [120, 1060, -180], from: 980, r: 42, sag: 120 }, // arches over Asgard
    { name: 'North Bough', end: [-1250, 1300, -2900], from: 1120, r: 34, sag: 90 },
    { name: 'South Bough', end: [-2300, 1180, -150], from: 1060, r: 36, sag: 110 },
    { name: 'West Bough', end: [-2900, 1350, -1900], from: 1180, r: 32, sag: 80 },
    { name: 'Rising Bough', end: [-700, 1550, -2300], from: 1250, r: 28, sag: 40 },
    { name: 'Low Bough', end: [-700, 760, -400], from: 700, r: 30, sag: 70 }, // a lower branch reaching toward the citadel's west
  ],
  roots: [
    // roots arc out of the cloud sea; [x, z] where they surface again, apex height
    { to: [-900, -620], apex: 210 },
    { to: [-2300, -2000], apex: 160 },
    { to: [-1900, -400], apex: 120 },
  ],
}

// ---------------------------------------------------------------------------------------------
// Floating isles. top = height of the top surface, r = radius of the top.
// ---------------------------------------------------------------------------------------------
export const ISLES = [
  { id: 'rune', name: 'Isle of Runes', x: -650, z: 900, top: 420, r: 90, feature: 'stone circle of runestones' },
  { id: 'smithy', name: 'Sindri\'s Anvil', x: -1050, z: -180, top: 380, r: 110, feature: 'dwarven forge with chimneys and a giant anvil' },
  { id: 'shards', name: 'Vígríðr Shards', x: 950, z: -620, top: 300, r: 60, feature: 'cluster of jagged rock shards' },
  { id: 'meadow', name: 'Heiðrún\'s Meadow', x: 1120, z: 480, top: 450, r: 130, feature: 'meadow with a great tree and longhouse' },
  { id: 'watch', name: 'Watch Rock', x: 520, z: -920, top: 520, r: 70, feature: 'tall watchtower' },
  { id: 'falls', name: 'Isle of Falls', x: -420, z: 1320, top: 250, r: 120, feature: 'many waterfalls and a lake' },
  { id: 'raven', name: 'Raven Spire', x: -1220, z: 420, top: 600, r: 50, feature: 'needle rock with a raven shrine' },
  { id: 'urd', name: 'Urðarbrunnr', x: -1180, z: -930, top: 260, r: 105, feature: 'the Well of Urd: a glowing pool under the World Tree with the Norns\' hall' },
  { id: 'mimir', name: 'Mímisbrunnr', x: -2000, z: -700, top: 300, r: 80, feature: 'Mimir\'s well: dark pool, carved head' },
  { id: 'perch', name: 'Valkyrie Perch', x: 220, z: -860, top: 700, r: 55, feature: 'high spire perch with banners' },
  { id: 'long', name: 'Long Isle', x: 1350, z: 1650, top: 350, r: 150, feature: 'long ridge with ruins beside Bifröst' },
  { id: 'arch', name: 'Shard Arch', x: 320, z: 1320, top: 380, r: 70, feature: 'natural rock arch beneath Bifröst' },
  { id: 'anvil', name: 'Storm Anvil', x: 40, z: -1750, top: 500, r: 90, feature: 'stormbreak rock crowned with lightning rods' },
  { id: 'ship', name: 'Ship Rock', x: 920, z: 1020, top: 320, r: 80, feature: 'moored sky longship' },
  { id: 'twins', name: 'Twin Pillars', x: -820, z: -1280, top: 450, r: 60, feature: 'two rock pillars with a bridge' },
]

// Giant chains binding isles to the citadel (catenaries). from/to are isle ids or 'main' + angle.
export const CHAINS = [
  { from: 'main:-2.9', to: 'smithy' },
  { from: 'main:-1.25', to: 'watch' },
  { from: 'main:1.85', to: 'falls' },
  { from: 'main:0.55', to: 'meadow' },
  { from: 'rune', to: 'falls' },
  { from: 'urd', to: 'twins' },
  { from: 'ship', to: 'long' },
  { from: 'main:-0.35', to: 'shards' },
]

// ---------------------------------------------------------------------------------------------
// Weather and bounds
// ---------------------------------------------------------------------------------------------
export const STORM = { x: 0, z: -3300, width: 7000, top: 1900 } // the northern storm wall (Jötunheim's edge)
export const THOR_STORM = { x: LANDMARKS.bilskirnir.x, z: LANDMARKS.bilskirnir.z, y: 620, r: 260 } // swirling clouds over Thor's hall
export const BOUNDS = { radius: 4600, ceiling: 2300, floor: -120 }

// Player start: the high seat atop Hliðskjálf
// spawn: the tip of the prow that juts from Hliðskjálf's crown, looking out over the city
const PROW = 0.4 // over the city: Thingstead and the streets ahead, Bifröst's arc at the right edge
export const START = {
  x: LANDMARKS.hlidskjalf.x + Math.cos(PROW) * 15.5,
  y: LANDMARKS.hlidskjalf.pad + LANDMARKS.hlidskjalf.height + 2,
  z: LANDMARKS.hlidskjalf.z + Math.sin(PROW) * 15.5,
  yaw: Math.atan2(-Math.cos(PROW), -Math.sin(PROW)),
  pitch: -0.5, // camera pitch on spawn and respawn
  prow: PROW,
}

// Named camera views for screenshots and the title screen: [eye xyz, target xyz]
export const VIEWS = {
  overview: [[1100, 780, 1350], [-60, 360, -60]],
  title: [[620, 520, 980], [-120, 420, -200]],
  valhalla: [[60, 372, -150], [60, 380, -380]],
  valhallaAir: [[340, 520, -120], [60, 360, -360]],
  hlidskjalf: [[-30, 560, 220], [-210, 560, -40]],
  start: [[-210, 728, 20], [100, 520, -400]],
  city: [[260, 400, 330], [0, 330, 0]],
  street: [[30, 330, 120], [0, 330, 40]],
  bifrost: [[420, 520, 860], [300, 440, 1700]],
  yggdrasil: [[-500, 760, 420], [-1550, 950, -1350]],
  cliffs: [[1050, 210, 260], [600, 190, 60]],
  under: [[300, 60, 900], [0, 160, 300]],
  storm: [[60, 520, -620], [0, 500, -3000]],
  bilskirnir: [[620, 420, 420], [430, 380, 210]],
  isles: [[-200, 520, 1100], [-650, 420, 900]],
}
