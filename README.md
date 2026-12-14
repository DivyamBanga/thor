# THOR — Skies of Asgard

Run, jump, glide and swing on Mjölnir through a floating citadel of Asgard above an endless
sea of clouds.

**Play:** https://divyambanga.github.io/thor/

The realm, the sky, the clouds, the music and every sound are generated in code at load time.
Thor, Mjölnir, the loose props and the surface textures are modelled and baked in Blender
(sources in `tools/blender`) and shipped as compressed glTF and WebP files.

## Controls

| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move (in a glide: W dives, S flares) | WASD | Left stick |
| Look (in a glide: steers) | Mouse | Right stick |
| Jump; hold in the air to **glide** | Space | A |
| Swing (hold), release at the bottom of the arc | Left mouse / E | X / RB / RT |
| Respawn | R | D-pad down |
| Pause | Esc / P | Start |
| Mute / hide HUD | M / H | |

Touch screens get an on-screen stick and buttons. Time of day is in the pause menu.

## How it plays

- **Run and jump.** Thor moves as a Rapier physics character: he walks up steps, slides down
  rock that is too steep, and knocks aside the barrels and crates in the city squares.
- **Glide.** Hold jump in the air and the cape catches the wind. It is a real glider: there is
  drag, so it never climbs for free. Look down to gain speed and up to trade it for height. Fly
  too slowly and it stalls, the nose drops and you fall until you have speed again. W dives and
  S flares (airbrake). Shafts of rising wind over the great halls lift a glider high.
- **Swing.** Hold to throw Mjölnir; it hooks the best anchor ahead (towers, roofs, beams,
  branches, chains, the underside of the Bifröst). Let go just past the bottom of the arc for a
  *perfect* release and a burst of speed.
- **Landings.** Touch down gently, roll out a heavy landing, or come in too fast and Thor
  crashes and tumbles, scattering anything loose nearby.
- **Goals:** 3 timed Trials through rune rings (with medals) and 30 Golden Apples of Iðunn,
  marked by pillars of light.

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

- Built with [three.js](https://threejs.org), [Rapier](https://rapier.rs) (physics),
  [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh),
  [postprocessing](https://github.com/pmndrs/postprocessing), [N8AO](https://github.com/N8python/n8ao)
  (ambient occlusion), [Blender](https://www.blender.org) and
  [glTF Transform](https://gltf-transform.dev) (model compression).
- The swing model (scored anchor search, one-way velocity tether, asymmetric line gravity, graded
  releases) is inspired by the open-source game
  [swing](https://github.com/earthtojake/swing) (MIT).
- Fonts: Cinzel, Alegreya Sans and Noto Sans Runic (SIL Open Font License).
- Norse myth (the Eddas) is public domain. All designs, verses and music here are original.
