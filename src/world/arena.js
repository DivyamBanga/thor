// Dev-only test arena (active with ?arena): a field of towers, pillars and beams with anchors,
// for tuning the swing and flight without waiting on the full city.
import { groundHeight } from './layout.js'
import { KIND } from '../render/materials.js'

export async function build(ctx) {
  if (!new URLSearchParams(location.search).has('arena')) return
  const rng = ctx.rng('arena')
  const b = ctx.builder('arena')
  const stone = { color: '#b9a888', kind: KIND.STONE, aoLow: 0.5, jitter: 0.08 }
  const gold = { color: '#d4a447', kind: KIND.GOLD }
  for (let i = -4; i <= 4; i++) {
    for (let j = -6; j <= 2; j++) {
      const x = i * 46 + rng.range(-8, 8), z = j * 46 - 40 + rng.range(-8, 8)
      if (Math.abs(x) < 20 && Math.abs(z - 40) < 30) continue
      const g = groundHeight(x, z)
      if (!isFinite(g)) continue
      const h = rng.range(45, 110)
      if (rng.chance(0.3)) {
        const r = rng.range(4, 7)
        b.cylinder(x, g - 2, z, r, r * 0.85, h, 12, stone)
        b.cylinder(x, g + h - 2, z, r * 1.1, 0, 8, 12, gold)
        ctx.anchors.cylinder(x, g, z, r, h)
      } else {
        const w = rng.range(8, 16), d = rng.range(8, 16)
        b.box(x, g + h / 2 - 2, z, w, h + 4, d, stone)
        ctx.anchors.box(x, g + h / 2, z, w, h, d)
      }
    }
  }
  ctx.addBuilder(b)
  ctx.layout.VIEWS.arena = [[0, 420, 160], [0, 340, -60]]
}
