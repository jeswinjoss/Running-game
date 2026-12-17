# Temple Runner v4.10.1

Endless jungle-temple runner built with three.js + Vite.

```bash
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
```

## Where things live
- `about.html` – the standalone About page the menu links to (plain HTML + CSS, no JS dependencies). It is a second Vite entry in `vite.config.js`; update its version number and update history when you add a release.
- `src/core/changelog.js` – the **What's new** data. Add a release at the top of the array; the gear badge, menu "NEW" tag and lobby toast light up for returning players automatically.
- `src/core/LobbyScene.js` – lobby scene and the animated avatar.
- `src/entities/Character.js` – procedural runner model + animation poses. Parts are queued with `_part()` and merged per pivot / material in `_flush()` (few draw calls); vertex shading and the rim light are baked / injected there.
- `src/entities/PowerupFx.js` – the ring animations and auras for every power-up (pickup rings, shield shell, magnet field, 2x halo). Cosmetic only; `Game` calls `player.fx.pickup(kind)` and `player.fx.sync(fx)`.
- `src/core/Game.js` – game loop, scoring, combo, power-ups, adaptive resolution.
- `src/world/*` – instanced track, sky / day-night cycle, spawner.
- `src/main.js` + `index.html` + `src/style.css` – HUD, gear drawer, screens.

## Surroundings and traps (v4.21.0)
- `src/world/Ambience.js` - drifting leaves / sparkles / embers (one Points draw), ground mist, jungle thunderstorms (rain + lightning, the lights are layered on top of the day cycle in `Environment.update`), aurora ribbons. Tweak counts in `Environment._setupAtmosphere`, storm timing in `Ambience.update`.
- `src/entities/TrapSet.js` - pit, chasm, sweep (mace), boulder, crusher and the Aurora-only laser; looks per world in `PAL` / `extraParts`, timings in `SWEEP`, `CRUSH`, `LASER`, `ROLL_SPEED`. `Spawner._freshTrap` decides when each type may appear (patterns `pit`, `chasm`, `swing`, `boulder`, `stomp`, `laser`).
- `TrackSegment.setShadow` switches shadow casting off for segments outside the sun's shadow camera.

## Music
The score is generated live with WebAudio (`src/core/Music.js`), so there is nothing to download.
To use your own track instead: put an mp3/ogg in `public/audio/` and set `MUSIC.file = 'audio/theme.mp3'` in
`src/core/constants.js`. It will loop, pause with the game, and respect the Music toggle.
Browsers block audio until the first tap/click, so the music starts on the first interaction.

## Character
Explorer Jay is the only runner: `public/models/jay.glb` (lobby) and `jay_lo.glb` (run, borrows the same textures). `src/entities/GlbCharacter.js` loads and animates her; adjust `MODEL_SCALE` there for height.

## Saving
`src/core/store.js` keeps one localStorage key, reads it once and batches writes.

## The 3D runner (v4.10.0)
`public/models/man.glb` (detailed, lobby / portraits) and `man_lo.glb` (about a third of the triangles, no textures of its own; it borrows the detailed model's material, used during the run) are a rigged, skinned model with idle / walk / run / wave / jump clips. `src/entities/GlbCharacter.js` loads it once (lazily, with GLTFLoader) and gives every runner on screen its own skeleton clone; it has the same small API as the procedural `Character` (`setMode`, `update`, `root` ...), so `Player`, `LobbyScene` and `Thumbnails` swap between the two. A runner in `characters.js` whose `colors.model` is set uses it; the built-in runner is shown until the model has loaded or if it fails. Slide and crash poses are body tilts on top of the clips. To use another model, replace the file and adjust `MODES` / `MODEL_SCALE` in `GlbCharacter.js`.

## Levels (v4.9.0)
`LEVEL` in `src/core/constants.js`: a level every 350 m. `Game._updateLevel()` handles level-ups (bonus, guaranteed power-up via `spawner.forcePowerup`, `level` event for the HUD banner) and the special stretches `rush` (Coin Rush, every 3rd level) and `gauntlet` (every 4th) that `Spawner` reads from its context. Test quickly by editing `LEVEL.step`.

## Worlds
`WORLDS` in `src/core/constants.js` sets the score that opens each portal (Aurora Realm = 10,000). To test it quickly
open the game with `?score=9900` (every run then starts with that score). World visuals live in
`world/TrackSegment.js` (decor), `world/Environment.js` (materials, backdrop, sky palette in `core/gfx.js`) and
`entities/Obstacles.js` (obstacle looks per world).

## SEO & Google Search Console
- `public/googlef4b28a59ab1b6810.html` is the Search Console verification file. Everything in `public/` is copied to the site root on build, so it is served at `https://YOUR-SITE/googlef4b28a59ab1b6810.html`. Keep it deployed permanently or verification is lost.
- Site: https://www.templerunner.online/ . `public/sitemap.xml` and `public/robots.txt` are plain files (edit them if the domain changes); canonical tags default to this domain (override with `SITE_URL`).
- In Search Console submit `https://www.templerunner.online/sitemap.xml`.
- Titles, descriptions, keywords, Open Graph/Twitter tags and JSON-LD live in `index.html` and `about.html`.
- Icons, `manifest.webmanifest` and `og-image.jpg` are in `public/`.

## Clean URLs (Vercel)
`vercel.json` enables `cleanUrls`, so `about.html` is served at `/about` and `/about.html` / `/index.html` redirect (301) to `/about` and `/`. Internal links, canonical tags and `sitemap.xml` all use the clean form.

## Performance notes
- `Game.warmUp()` prepares the run scene while the lobby is shown (all objects made visible, `compileAsync`, one hidden frame). `main.js` calls it when the browser is idle; if Play is pressed first, the `#loading` ("Loading game...") screen covers the wait. Anything new added to the run scene is warmed automatically.
- `src/main.js` builds the 3D game in `boot()`, started right after the first paint, so the static lobby shows immediately. A Play tap during loading is remembered and honoured.
- Lobby frame pacing (`Game._lobbyFrame`): normal devices render every frame; if a frame is very expensive (software rendering, very weak phones) it renders less often and, in Auto quality, lowers the resolution once.
- Tag Manager loads after the page `load` event when idle. The AdSense tag stays in `<head>` as Google requires for verification.
- `vite.config.js` inlines the small built CSS file into `index.html` (no extra render-blocking request).
- `vercel.json` sets long cache headers for hashed assets and a week for icons / share image.

## Model files

`public/models/jay.glb` and `jay_lo.glb` are already compressed with `tools/optimize_glb.py` (quantised normals, UVs and skin weights, re-encoded texture). To shrink a new model the same way: `python3 tools/optimize_glb.py in.glb out.glb` (needs Python with Pillow and NumPy).
