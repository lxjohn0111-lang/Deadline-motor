# CUTLINE

A neon light-trail bike arena game for the browser, built with Three.js for CrazyGames.

Every rider leaves a solid wall of light behind them. Cut rivals off so they crash into your line, jump over theirs, and be the last rider standing on arenas floating high above a night city.

The game loads straight into a race with no title menu. Your bike rides on autopilot until you touch a control. Menus only appear after a match ends, or when you pause.

## Features

- **Trail-cut combat.** Every rider leaves a solid wall of light that grows longer during a round (and longer still on big arenas). Hitting a trail eliminates you; the freshest 8 m of your own trail is harmless, so tight turns are safe.
- **Walls never kill.** Every arena is walled. Hitting a barrier, building, cliff face, container, rock, mug or toaster makes you slide along it or turn with sparks and some speed loss. Pinball bumpers bounce you away with a kick. Falling through an intended jump gap is rescued once per round.
- **Insane ramps and pads.** Mega ramps, kicker ramps, table-top humps, boost pads (speed bursts) and launch pads that fling you into the air in the direction of their arrows. Plus your own boost (W/Shift), which refills fast and recharges when you ride close to enemy trails.
- **Easy epic moments.**
  - When a trail is right in front of you and your jump is ready, time slows down and a **JUMP!** prompt appears. Hopping it earns a **CLUTCH HOP** medal.
  - Big takeoffs get slow motion and a cinematic camera, with **BIG AIR** and **HUGE AIR** medals.
- **Thirteen arenas, different worlds.**
  - Giant's Desk: toy-sized on a huge wooden desk, with ruler ramps, book towers, a laptop and keyboard to cross, pencil hurdles, a giant mug and a desk lamp, in a sunlit study.
  - Downtown Dash: street level in a city at sunset, with skyscrapers, crosswalks, parked cars to jump, a plaza with a fountain and skate humps, and a parking-garage ramp.
  - Kitchen Counter: toy-sized by the sink, with a wooden-spoon bridge, ramps over the water, a cutting board, plates, a cereal box, a toaster and chopsticks.
  - Pinball Panic: a giant pinball table with bouncy bumpers, an overhead wire ramp, a plunger lane full of boost pads, jumpable flippers and "BALL SAVED".
  - Sunset Mesa: desert at golden hour.
  - Harbor Yard: container port by the sea.
  - Glacier Rift: ice shelves under an aurora, split by a rift.
  - Rooftop Rush: skyscraper roofs linked by ramps.
  - Orbital Station: low gravity next to a ringed planet.
  - Neon Basin, Crimson Halo, Twin Decks and Golden Ziggurat: bigger reworks of the classic neon arenas.
- **Easy on the eyes.** Per-arena bloom, dark floors and restrained neon.
- **15 trail skins.** Solid, Pulse, Racing Stripes, Lightning, Datastream, Hex Shield, Chevrons, Ember, Plasma, Galaxy, Glitch, Prism, Circuit, Inferno and Aurora, with live previews in the garage. Rival bots show them off too.
- **Six power-ups.** Boost Cell, Phase (ride through trails), EMP Pulse (shatters nearby trails), Overdrive (unlimited boost), Shield (survive one trail hit) and Long Line (double trail length).
- **Arena collapse.** After 50 seconds a red energy wall closes in, forcing a showdown.
- **Gentle bot rivals.** They plan ahead, steer around walls, cut each other off and make human-like mistakes. They pick on the player less. Difficulty can be easy, normal or hard, or adaptive (the default).
- **Progression.** XP and levels on a fast early curve, 11 paints, 4 bikes, 15 trail skins and 9 arenas to unlock, three daily challenges, win streaks and medals.
- **Graphics.** HDR rendering, real-time reflections, PBR bikes, procedural deserts, mountains, ocean, city and planet, speed blur, explosions with flying wheels, and a slow-motion kill-cam.
- **Audio.** Everything is synthesized at runtime: engines, effects and an adaptive synthwave soundtrack.
- **Platforms.** Keyboard, gamepad and touch controls, with automatic graphics quality.

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Steer | A / D or ← / → | Left stick / D-pad | ◀ ▶ |
| Boost | W / ↑ / Shift | RT / RB | BOOST |
| Brake (tighter turns) | S / ↓ | LT / LB | BRAKE |
| Jump | Space | A | JUMP |
| Look back | C / Q | B | |
| Pause | Esc / P | Start | ❚❚ |

## Development

```bash
npm install
npm run dev        # local dev server
npm run build      # production build into dist/
npm run package    # build + create cutline-crazygames.zip for upload
```

Add `?q=low|medium|high|ultra` to the URL to force a graphics preset.

## Uploading to CrazyGames

1. Run `npm run package`.
2. In the CrazyGames developer portal, create an **HTML5** game and upload `cutline-crazygames.zip`. `index.html` is at the root of the zip.
3. Use the portal's preview/QA tool to check ads and SDK events.

### SDK v3 integration

All SDK calls live in `src/core/sdk.js`. Every call is guarded, so the game also runs outside CrazyGames.

| SDK feature | Where it is used |
| --- | --- |
| `SDK.init()`, `game.loadingStart()` / `loadingStop()` | Boot and asset generation |
| `game.gameplayStart()` / `gameplayStop()` | Match start/end and pause/resume |
| `ad.requestAd('midgame')` | Between matches (never before the first one). Game audio is muted and the simulation paused while it plays |
| `ad.requestAd('rewarded')` | "2× XP" button on the results screen |
| `game.happytime()` | Match victory and level-ups |
| `banner.requestResponsiveBanner()` | Results screen only, never during gameplay |
| `data.getItem` / `setItem` | Cloud-synced profile, with a `localStorage` fallback |
| `game.settings.muteAudio` + settings listener | Respects the platform mute toggle |
| `user.getUser()` | Shows the CrazyGames username in races when the player is logged in |
| `user.systemInfo.device` | Picks touch controls and a lighter graphics preset on mobile |

Arrow keys, Space and the mouse wheel have their default browser actions suppressed so the page never scrolls inside the iframe.

## Project structure

```
src/
  main.js              boot, SDK init, main loop
  core/                SDK wrapper, input, math utils
  graphics/            renderer + post FX, sky/city/clouds, planar reflections, particles, procedural textures
  world/               arena definitions (maps.js) and the arena builder / physics queries
  entities/            bike physics, procedural bike + rider model, light trails
  game/                game orchestrator, simulation, AI, camera, pickups, progression, catalog
  ui/                  HUD, menus, styles
  audio/               procedural sound effects and music
```

All art, models, textures, sounds and music are generated in code. The project uses no external asset files apart from the self-hosted Orbitron and Rajdhani fonts (SIL Open Font License).
