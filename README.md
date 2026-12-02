# CUTLINE

A neon light-trail bike arena game for the browser, built with Three.js for CrazyGames.

Every rider leaves a solid wall of light behind them. Cut rivals off so they crash into your line, jump over theirs, and be the last rider standing on arenas floating high above a night city.

The game loads straight into a race with no title menu. Your bike rides on autopilot until you touch a control. Menus only appear after a match ends, or when you pause.

## Features

- **Trail-cut combat.** Trails are solid walls whose length grows as a round goes on. Hitting any trail, including your own, eliminates you. You get credit for riders you force off the edge or into walls.
- **Jumps and ramps.** Press Space to hop over trails. Table-top kickers and deck ramps launch you into the air.
- **Six power-ups.**
  - Boost Cell: refills boost.
  - Phase: ride through trails.
  - EMP Pulse: shatters nearby trails and stuns riders.
  - Overdrive: unlimited boost.
  - Shield: survives one crash.
  - Long Line: doubles your trail length.
- **Trail surfing.** Riding close to enemy trails recharges boost and scores near-miss points.
- **Arena collapse.** After 42 seconds a red energy wall closes in, forcing a showdown.
- **Seven arenas.** Neon Basin, Crimson Halo, Twin Decks (a two-level arena with an under-deck tunnel), Skyway Cross, Pylon Grid, Golden Ziggurat and Dual Core.
- **Bot rivals.** They look ahead along possible paths, actively try to cut you off, chase power-ups, and make human-like mistakes. Difficulty can be easy, normal or hard, or adaptive.
- **Progression.**
  - XP, levels and rank titles.
  - 11 paints, 4 bike bodies, 5 trail styles and arenas to unlock.
  - Three daily challenges, win-streak bonus XP and a medal system (First Cut, Double/Triple Cut, Air Cut, Payback, Forced Out, Thread the Needle and more).
- **Graphics.**
  - HDR rendering with ACES tone mapping, bloom, real-time planar reflections on wet floors, PBR clear-coat bikes and moonlit shadows.
  - A procedural night sky with moon and aurora, and a city below with moving traffic.
  - Speed blur, chromatic aberration, explosions with flying wheels and debris, sparks and a slow-motion kill-cam.
- **Audio.** Everything is synthesized at runtime: engine sounds, effects and an adaptive synthwave soundtrack that intensifies during the collapse.
- **Platforms.** Keyboard, gamepad and touch controls. Quality automatically drops a step if the frame rate falls below about 42 fps.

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
