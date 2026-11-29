# Temple Runner v4.0.0

Endless jungle-temple runner built with three.js + Vite.

```bash
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
```

## Where things live
- `src/core/changelog.js` – the **What's new** data. Add a release at the top of the array; the gear badge, menu "NEW" tag and lobby toast light up for returning players automatically.
- `src/core/LobbyScene.js` – lobby scene and the animated avatar.
- `src/entities/Character.js` – procedural runner model + animation poses.
- `src/core/Game.js` – game loop, scoring, combo, power-ups, adaptive resolution.
- `src/world/*` – instanced track, sky / day-night cycle, spawner.
- `src/main.js` + `index.html` + `src/style.css` – HUD, gear drawer, screens.
