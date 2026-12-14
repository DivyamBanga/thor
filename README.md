# THOR — Skies of Asgard

Swing on a storm-tether thrown with Mjölnir, fly, dive, slam and call lightning through a
floating citadel of Asgard above an endless sea of clouds.

**Play:** https://divyambanga.github.io/thor/

Everything you see and hear is generated in code at load time: the realm, the god of thunder,
the sky, the clouds, the music and every sound. No image, model or audio files are downloaded.

## Controls

| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Look | Mouse | Right stick |
| Swing (hold), release at the bottom of the arc | Left mouse / E | RT / RB |
| Jump; hold in the air to **fly** | Space | A |
| Boost | Shift | LT / L3 |
| Dive, slam on impact | C / Ctrl | B |
| Hammer zip | Right mouse / Q | X |
| Lightning | F / middle mouse | Y |
| Respawn | R | D-pad down |
| Pause | Esc / P | Start |
| Map | Tab | Back |
| Time of day | N | D-pad up |
| Mute / hide HUD | M / H | |

Touch screens get an on-screen stick and buttons.

## How it plays

- **Swing.** Hold to throw Mjölnir; it hooks the best anchor ahead (towers, roofs, beams,
  branches, chains, the underside of the Bifröst). Let go just past the bottom of the arc for a
  *perfect* release. Clean releases build **flow**, which raises your top speed.
- **Fly.** Hold jump in the air. Flight spends the **storm meter**, and boost spends it faster.
  Climbing costs speed and diving earns it. When the storm runs dry you can only glide.
- **Recharge by playing well:** perfect releases, swinging, skimming close to surfaces at speed,
  dives, slams, storm clouds, rune rings, golden apples, and standing on solid ground.
- **Explore and master:** 5 timed Trials, 30 Golden Apples of Iðunn, 9 Beacons to light with
  lightning, 12 Runestones with verses, and a Saga score for chained moves.

## Development

```
npm install
npm run dev        # http://127.0.0.1:5173/
npm run build      # static build in dist/ (relative paths, ready for GitHub Pages)
```

Debug URL parameters: `?view=<name>` (named camera views), `?fly` (free camera),
`?only=terrain,city,...` (build a subset of the world), `?quality=high|medium|low`,
`?time=dusk|night|dawn`, `?anchors` (draw swing anchors), `?arena` (test towers).

The architecture contract for the codebase is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Credits

- Built with [three.js](https://threejs.org), [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh)
  and [postprocessing](https://github.com/pmndrs/postprocessing).
- The swing model (scored anchor search, one-way velocity tether, asymmetric line gravity, graded
  releases and flow) is inspired by the open-source game
  [swing](https://github.com/earthtojake/swing) (MIT).
- Fonts: Cinzel, Alegreya Sans and Noto Sans Runic (SIL Open Font License).
- Norse myth (the Eddas) is public domain. All designs, verses and music here are original.
