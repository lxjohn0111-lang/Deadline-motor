# CrazyGames upload

| File | What it is |
| --- | --- |
| `cutline.zip` | Upload this as the HTML5 game. It contains exactly one file: `index.html`, with all code, styles and fonts inlined. The only external reference is the official CrazyGames SDK v3 script tag. |
| `index.html` | The same file, unzipped. |
| `cutline-landscape-1920x1080.mp4` | 12 s gameplay video, 16:9. |
| `cutline-portrait-1080x1620.mp4` | 12 s gameplay video, portrait. |
| `STORE-TEXT.md` | Short description and controls text for the store page. |

**Progress saving.** Saving uses the CrazyGames SDK data module (`SDK.data.getItem` / `SDK.data.setItem`, key `cutline_profile_v1`). It is read right after `SDK.init()` and written after every match, every garage or settings change, and when the tab is hidden or closed. Outside CrazyGames it falls back to localStorage.

**Ads.** Ads are switched off for Basic Launch (`adsEnabled: false` in `src/core/sdk.js`). The game makes no midgame, rewarded or banner calls. Set it to `true` and rebuild if you move to a full launch.

**Rebuild.** Run `npm run crazygames` to regenerate `index.html` and `cutline.zip`.
