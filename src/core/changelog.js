/**
 * Single source of truth for the "What's new" screen.
 * Add a new object at the TOP of the array for every release and bump
 * APP_VERSION (it is read from the first entry), the lobby badge and the
 * "what's new" toast will light up automatically for returning players.
 *
 * tag: 'new' | 'better' | 'fixed'
 */
export const CHANGELOG = [
  {
    version: '4.21.0',
    date: '2026-12-18',
    title: 'Living worlds & new traps',
    items: [
      { tag: 'new', text: 'Livelier scenery: tall cliff walls frame the track, leaves drift through the Lost Jungle, sparkles rise in the Aurora Realm and embers float in the Ancient Kingdom, with low mist over the ground and shimmering aurora ribbons on the horizon.' },
      { tag: 'new', text: 'Thunderstorms roll through the Lost Jungle now and then: rain, darker skies, lightning flashes and a rumble of thunder.' },
      { tag: 'new', text: 'Six new traps in every world: pits and wide chasms to jump, a swinging mace to dodge, a boulder that rolls at you (listen for the rumble), and slamming crushers that you can time or avoid. The Aurora Realm adds a blinking laser gate.' },
      { tag: 'better', text: 'New traps arrive gradually in the jungle, so early runs stay friendly, and the Gauntlet is now packed with them. There is always a way through.' },
      { tag: 'better', text: 'Smoother: scenery far from the runner no longer takes part in the shadow pass, and the new effects run on the graphics chip in just a few draw calls.' },
    ],
  },
  {
    version: '4.14.0',
    date: '2026-12-13',
    title: 'A fresher menu',
    items: [
      { tag: 'new', text: 'New colourful menu icons and a clearer menu layout.' },
      { tag: 'better', text: 'Bigger buttons, swipe down to close on phones, Esc steps back one screen, and a tidier How to play page.' },
    ],
  },
  {
    version: '4.13.0',
    date: '2026-12-13',
    title: 'Living nature',
    items: [
      { tag: 'new', text: 'The Lost Jungle and Ancient Kingdom now have painted trees, flowers, ferns, rocks, logs and mushrooms.' },
      { tag: 'better', text: 'All the plants on a stretch of track are drawn in a single step, which is lighter on the device than the old block-shaped ones.' },
    ],
  },
  {
    version: '4.12.1',
    date: '2026-12-13',
    title: 'Faster start',
    items: [
      { tag: 'better', text: 'The game loads faster: the runner models are about a third smaller, both download at the same time as the game, and are cached for your next visit.' },
      { tag: 'better', text: 'Smoother on slow phones and laptops: if the game still cannot keep up at its lowest resolution, it also switches off the decorative effects.' },
    ],
  },
  {
    version: '4.12.0',
    date: '2026-12-12',
    title: 'Smoother run, steadier Jay',
    items: [
      { tag: 'new', text: 'A loading screen (\'Setting up game environment\') now covers the first visit until the model and every world are ready, so the first Play starts instantly.' },
      { tag: 'fixed', text: 'In the lobby Jay\'s legs no longer sway and he stands on the platform with a soft contact shadow instead of floating; the glow that washed over his legs is now flat on the floor.' },
      { tag: 'fixed', text: 'While running, the runner\'s legs no longer sink into the ground: the track surface now sits exactly where the runner\'s feet are.' },
      { tag: 'better', text: 'In the lobby Jay only has a small, calm idle animation: no more hand waves or jumps.' },
      { tag: 'better', text: 'Wild Vines is removed. The jungle runs straight on to the Aurora Realm, and the game does less work every frame.' },
    ],
  },
  {
    version: '4.11.0',
    date: '2026-12-11',
    title: 'Meet Explorer Jay',
    items: [
      { tag: 'new', text: 'Explorer Jay is now the runner, replacing all previous characters.' },
      { tag: 'better', text: 'She stands taller in the run and in the lobby.' },
      { tag: 'better', text: 'Her model was optimised from about 586,000 triangles to 70,000 in the lobby and 28,000 during the run.' },
    ],
  },
  {
    version: '4.10.1',
    date: '2026-12-11',
    title: 'Bigger, smoother runner',
    items: [
      { tag: 'better', text: 'The runner is bigger on screen: the model is scaled up and the camera sits closer and lower, so he is easy to read at speed.' },
      { tag: 'better', text: 'A lighter model is used during the run (about 35,000 triangles instead of 90,000, sharing the same textures), which cuts the cost of drawing and shadowing him. The detailed one stays in the lobby and the portraits.' },
      { tag: 'better', text: 'Play waits for the runner model before the first run, so there is no stutter in the first seconds. On a struggling device the game now also turns off real-time shadows automatically.' },
      { tag: 'fixed', text: 'White specks on the jacket and jeans (texture coordinates were smeared when the model was simplified). The level bar no longer overlaps the score boxes.' },
    ],
  },
  {
    version: '4.10.0',
    date: '2026-12-11',
    title: 'A real runner',
    items: [
      { tag: 'new', text: 'Meet the Wanderer: a fully rigged 3D runner with real skeletal animation (run, jump, wave), now the default runner. He runs, jumps, slides, crashes and swings on the vines, and waves and cheers in the lobby.' },
      { tag: 'better', text: 'The model is loaded in the background (about 4 MB) and cached; until it arrives the built-in runner is shown, so the game never waits for it. The other four runners are unchanged.' },
    ],
  },
  {
    version: '4.9.0',
    date: '2026-12-11',
    title: 'Levels & a steadier screen',
    items: [
      { tag: 'new', text: 'Levels: every 350 m you level up, with a banner, a score bonus and a guaranteed power-up on the track ahead. A level bar and number sit under your score, and your level shows on the Run over screen.' },
      { tag: 'new', text: 'Coin Rush (levels 3, 6, 9 ...): a stretch with almost nothing to dodge and snakes, walls and arcs of coins to chase. Gauntlet (levels 4, 8, 12 ...): tighter, denser obstacle patterns, always with an escape.' },
      { tag: 'fixed', text: 'Obstacles, coins and power-ups no longer pop into view: they rise out of the ground and grow in as they approach.' },
      { tag: 'fixed', text: 'The screen no longer pulses: automatic resolution scaling now needs a sustained slow or fast period before it changes, steps back up rarely and gently, and ignores the first seconds of a run. The runner outline no longer flips on and off at the edge of the threshold.' },
      { tag: 'fixed', text: 'Thin flashing lines between track segments and shimmering grooves in the distance are gone (hidden underlay below the path, better depth precision).' },
      { tag: 'fixed', text: 'The sky no longer jitters during camera shake, and the portal no longer wipes the track before the flash covers the screen. HUD boxes keep a steady width as numbers grow.' },
    ],
  },
  {
    version: '4.8.0',
    date: '2026-12-09',
    title: 'Wild Vines, alive',
    items: [
      { tag: 'new', text: 'Timing ring: a ring closes in on the vine you hold and flares mint green the moment a tap gives a Perfect release, so you can see the timing instead of guessing it.' },
      { tag: 'new', text: 'Perfect streaks: chain Perfect releases and a streak badge builds on screen. Streaks of 3, 5, 8, 12 and 16 trigger a fanfare, a burst of light and a bonus that grows with the streak. Let go early and you see the streak you lost.' },
      { tag: 'new', text: 'Diamond vines: a rare cyan vine that pays far more than a golden one and carries a long arc of coins. Steer into its lane to catch it.' },
      { tag: 'new', text: 'Canopy progress bar at the top shows how far across you are, and the route bonus now adds a payout for every Perfect plus a summary of your crossing (vines, Perfects, best streak).' },
      { tag: 'better', text: 'A living canopy: fireflies drift through the jungle, your flights leave a sparkle trail (gold while on a streak), and golden and diamond catches burst with light.' },
      { tag: 'better', text: 'Cleaner screen: the control hint disappears after your first Perfect release.' },
    ],
  },
  {
    version: '4.7.3',
    date: '2026-12-09',
    title: 'Hat off, lighter lobby',
    items: [
      { tag: 'fixed', text: 'The Santa hat is gone: your runner now shows their own gear in the lobby.' },
      { tag: 'better', text: 'Lighter lobby: the snow animation does less work per frame, and the unused hat meshes and geometry are no longer created.' },
    ],
  },
  {
    version: '4.7.2',
    date: '2026-12-07',
    title: 'Wild Vines, reworked',
    items: [
      { tag: 'new', text: 'The vine swing is rebuilt from the ground up. A few metres before the chasm the runner is launched to the first vine (no precise jump needed), then swings, lets go and flies to the next row. Every flight is aimed, so a vine is always caught: you can no longer miss and fall, and the chain of vines never runs out before the route returns.' },
      { tag: 'new', text: 'Perfect releases: when the vine glows green, tap (or swipe up, or press Up / Space) to let go. A Perfect release adds a bonus that grows with your streak and sends you flying a little faster. Letting the vine go by itself still works and pays the normal score.' },
      { tag: 'new', text: 'Choose your lane: every row now has a vine in all three lanes, perfectly lined up. Swipe left or right on a vine to let go towards that lane, or in mid-air to change the vine you are heading for. A glowing ring shows where you will grab next, and the vine swings out to meet you.' },
      { tag: 'new', text: 'Golden vines pay extra and have a trail of coins along their swing. Pick your lane to collect them.' },
      { tag: 'fixed', text: 'No obstacles while you swing: the thorn pods are gone and nothing else can hit you anywhere on the vines. Obstacles are also kept off the track around the chasm.' },
      { tag: 'fixed', text: 'Proper alignment: the rope now stays anchored to its branch instead of sliding while you swing, the runner is centred under the vine, hangs along the rope and reaches for the next one in flight.' },
      { tag: 'fixed', text: 'Smoother swing: the world scrolls with the pendulum at a steady rhythm, the speed drop before the chasm is gentler, and the vine list is pruned as you go so the section stays light however long it lasts.' },
    ],
  },
  {
    version: '4.7.1',
    date: '2026-12-06',
    title: 'Wild Vines, rebuilt',
    items: [
      { tag: 'new', text: 'At 5,000 points the jungle path breaks into a chasm crossed on wild vines. Just jump: the runner catches the nearest vine by itself, no holding needed. The vine swings and lets go at the right moment, or swipe left or right on the vine to leap sideways to the vine in the next lane (swipe up to go straight on).' },
      { tag: 'new', text: 'Every vine is its own pendulum. It sways at rest, swings with the runner while held, and keeps swinging, damped, after the runner lets go. Rows of two or three vines hang across the lanes, so there is always a neighbour to leap to.' },
      { tag: 'new', text: 'Coin arcs run between the rows and glowing thorn pods hang in some flight paths: change lane or leap sideways to dodge them. Each row pays once, so hopping sideways cannot be farmed. At about 9,000 points the route returns, and the Aurora portal opens at 10,000.' },
      { tag: 'better', text: 'Optimised: all ropes, knots, branches, leaves and pods are instanced meshes and the glow markers one Points object, so the whole section costs about eight draw calls instead of dozens. The chasm rock layers are only drawn while the section is on, and nothing spawns on the track around the gap.' },
      { tag: 'better', text: 'Merged with the redesigned runners, device detection, mouse and gamepad controls of 4.7.0. A jump pressed a split second after running off an edge still counts, and the camera lifts while you hang.' },
    ],
  },
  {
    version: '4.7.0',
    date: '2026-12-06',
    title: 'Redesigned runners & works on every device',
    items: [
      { tag: 'new', text: 'All four runners are redesigned with their own build and new gear. The Explorer is a little taller with a leather vest, coiled whip and a red scarf. The Ranger is tall and lean with a leaf-cut mantle and a braid that swings out of the hood. The Scout is small and quick with an aviator cap, ear flaps and a swinging ponytail. The Relic hunter is broad with a moustache, a gem bandolier and a glowing lantern. Palettes are new too.' },
      { tag: 'better', text: 'Switching runner is instant: each runner\'s gear is now built once and reused, and the runner models no longer carry unused texture data.' },
      { tag: 'better', text: 'Better device detection: iPads with a keyboard, touch laptops and weaker phones are recognised, and weak devices start at a slightly lower resolution with a smaller shadow map so the first seconds stay smooth.' },
      { tag: 'new', text: 'More ways to play: drag with a mouse or pen to swipe, or use a gamepad (d-pad or stick to move, A to jump, B to slide, Start to pause).' },
    ],
  },
  {
    version: '4.6.0',
    date: '2026-12-02',
    title: 'Gem rings, a livelier runner & instant Play',
    items: [
      { tag: 'new', text: 'Every power-up gem now has its own ring animation when you grab it, and none of them block the view or pause the run. Shield: a shockwave on the ground and a ring sweeping up your body. Magnet: dashed field rings that collapse into you. 2x Score: gold rings that climb your body. Ancient relics: a wide golden shockwave and a short beam of light.' },
      { tag: 'better', text: 'The Shield is no longer just a bubble: it is a hex-patterned energy shell with a glowing rim, a band of light sliding up it and three gyroscope rings turning around you. It flares when you pick it up and bursts when it saves you.' },
      { tag: 'new', text: 'Magnet and 2x Score show on the runner while they last (red field rings, a gold halo with orbiting stars) and blink in the last moments before they run out.' },
      { tag: 'fixed', text: 'The short freeze after pressing Play is gone. The game now prepares the run scene in the background while you are in the lobby; if you press Play before it is ready you see a "Loading game..." screen instead of a stall.' },
      { tag: 'better', text: 'A much more detailed runner, in the lobby and in the run: baked shading and a coloured rim light give the shapes depth, plus knee pads, boot soles and heels, collars, belt pouches, hair, cheeks and bigger eyes that blink. Each runner has new gear (hat feather, bow, map tube, gold bracers, glowing cape sigil) that you see best from behind.' },
      { tag: 'new', text: 'Faces react: brows lift and the mouth opens when you jump or cheer, and the eyes close when you crash. A soft contact shadow keeps the runner grounded, even in Battery saver.' },
      { tag: 'better', text: 'A lighter lobby: the runner\'s parts are merged per joint and material, so the new, roughly twice as detailed runner costs about the same number of draw calls as the old one (and slightly fewer in the shadow pass). Phones also use a smaller lobby shadow map and fewer mist layers, and the lobby drops to a lite mode together with the runner in Battery saver.' },
    ],
  },
  {
    version: '4.5.0',
    date: '2026-12-02',
    title: 'The Ancient Kingdom & brighter nights',
    items: [
      { tag: 'fixed', text: 'Night is no longer too dark: moonlight, ambient light and fog are much brighter after dusk and the camera exposure rises at night, in the jungle and the Aurora Realm, so the track and obstacles stay easy to read.' },
      { tag: 'new', text: 'A third world opens at 20,000 points: the Ancient Kingdom, an old forest with a royal road, giant trees, torches, banners, ruined walls, gold hoards and a castle on the horizon. It has its own day cycle and music.' },
      { tag: 'new', text: 'Hidden traps: some hazards look like worn floor until you get close, then they wake up. Flames burst from a floor grate (change lanes), spikes shoot up (jump) and a sudden flood surges across the whole path (jump). There is a short warning rumble before each one turns dangerous.' },
      { tag: 'new', text: 'Visible hazards too: fallen logs (jump), lowered portcullis gates (slide) and stone guardians (change lanes), plus ancient relics to find for a big score bonus.' },
    ],
  },
  {
    version: '4.4.0',
    date: '2026-11-30',
    title: 'Sharper graphics & easier to find',
    items: [
      { tag: 'better', text: 'Richer ground and ruins: higher-resolution carved stone with bevelled slabs, moss and relief that catches the sun, sharper textures at a distance and crisper shadows on desktop.' },
      { tag: 'new', text: 'Soft drifting clouds in the sky, lit by the time of day, with a glowing violet version in the Aurora Realm.' },
      { tag: 'better', text: 'Leaner rendering: the GPU no longer allocates a stencil buffer, texture filtering adapts to your device, and the build is split into cached chunks.' },
      { tag: 'new', text: 'Search-engine friendly: proper title, description, social preview image, sitemap, robots file, app icons and an install manifest, so the game is easier to find and share.' },
    ],
  },
  {
    version: '4.3.0',
    date: '2026-11-30',
    title: 'About page & polish',
    items: [
      { tag: 'new', text: 'The About menu now opens a full About page: how to play, hazards, power-ups, scoring, both worlds, the runners, daily goals and the update history.' },
      { tag: 'better', text: 'Runners are cheaper to draw: tiny details no longer cast shadows, parts skip per-frame matrix work, and the ink outline switches off automatically in Battery saver or when Auto graphics has to lower the resolution.' },
      { tag: 'better', text: 'The Game over screen stops redrawing once the crash has settled, sound effects reuse one noise buffer, and window resizing is coalesced to one update per frame.' },
      { tag: 'fixed', text: 'Dragging the lobby avatar: the spin inertia no longer depends on your refresh rate, and after a fast spin it eases back the short way instead of unwinding several turns.' },
      { tag: 'fixed', text: 'The game now pauses when you alt-tab to another window, and a second finger lifting no longer cancels a swipe.' },
      { tag: 'fixed', text: 'A corrupted save no longer breaks the game, rotating a phone re-fits the view correctly, and a lost graphics context or missing WebGL shows a clear message instead of a black screen.' },
    ],
  },
  {
    version: '4.2.0',
    date: '2026-11-29',
    title: 'Beyond the jungle',
    items: [
      { tag: 'new', text: 'Reach 10,000 points and a portal opens: you cross into the Aurora Realm, a completely different world with a crystal bridge over a sea of clouds, twin moons, drifting aurora, floating islands and its own cycle of colours.' },
      { tag: 'new', text: 'New obstacles in the Aurora Realm: crystal clusters, arcane gateways, void monoliths and a full-width energy wave you must jump. Coins become glowing star shards.' },
      { tag: 'new', text: 'A new music score for the Aurora Realm, and a new daily goal for reaching it.' },
      { tag: 'fixed', text: 'The runner\'s limbs were inverted: hands swung behind the back and knees bent forward. Arms, legs and cape now move the right way.' },
      { tag: 'fixed', text: 'Close calls are no longer awarded while invulnerable, and a runner who crashes mid-jump now falls to the ground instead of hovering.' },
      { tag: 'fixed', text: 'Clicking the pause button no longer steals the Space key from jumping.' },
    ],
  },
  {
    version: '4.1.0',
    date: '2026-11-29',
    title: 'Music & four distinct runners',
    items: [
      { tag: 'new', text: 'Background music: a calm score in the lobby that turns into a driving beat when you run, and speeds up as you do. Toggle it in Settings.' },
      { tag: 'new', text: 'Every runner now has their own look: Explorer (fedora, bedroll, scarf), Ranger (hood, quiver, mantle), Scout (cap, goggles, satchel) and Relic hunter (pith helmet, gold pauldrons, amulet, cape).' },
      { tag: 'new', text: 'The Characters menu shows a portrait of each runner instead of colour swatches.' },
      { tag: 'better', text: 'Progress is saved with a single batched write instead of several, and old saves are migrated automatically.' },
      { tag: 'better', text: 'Smoother pause screen and less per-frame work for particles and animation.' },
      { tag: 'fixed', text: 'Sound effects can now be switched back on without reloading the page.' },
    ],
  },
  {
    version: '4.0.0',
    date: '2026-11-29',
    title: 'The glow-up update',
    items: [
      { tag: 'new', text: 'Brand-new lobby: a living jungle-temple scene with a big animated avatar that waves, follows your pointer and can be spun with a drag.' },
      { tag: 'new', text: 'Gear menu: Characters, Leaderboard, Daily goals, What\'s new, About and Settings now live in one tidy drawer.' },
      { tag: 'new', text: 'A fully re-modelled runner with a face, scarf, backpack and a proper run, jump, slide and stumble animation.' },
      { tag: 'new', text: 'Power-ups: Shield saves you from one crash, Magnet pulls in coins, 2x Score doubles your points.' },
      { tag: 'new', text: 'Combo multiplier, close-call bonuses and a bonus every 250 m keep every run exciting.' },
      { tag: 'new', text: 'Daily goals with bonus-coin rewards, plus lifetime stats and a treasure counter.' },
      { tag: 'new', text: 'The jungle now cycles from golden day to dusk, starry night and dawn as you run. Stone textures, god rays, fireflies and mushrooms included.' },
      { tag: 'new', text: 'Sound effects and vibration feedback, each with its own toggle in Settings.' },
      { tag: 'better', text: 'Much faster rendering: the world is drawn with a fraction of the draw calls, the lobby shares one renderer, and resolution adapts automatically if your device struggles.' },
      { tag: 'better', text: 'Collision is fairer: swept hit detection, jump/slide input buffering and a height check on low barriers.' },
      { tag: 'fixed', text: '"Run again" and "Restart" now properly reset the run and dismiss the Game over / Paused screens.' },
      { tag: 'fixed', text: 'The runner no longer leans backwards while running, and the game pauses itself when you switch tabs.' },
      { tag: 'fixed', text: 'Leaderboard now reports a new entry correctly, even when scores tie.' },
    ],
  },
  {
    version: '3.0.0',
    title: 'Lobby & leaderboard',
    items: [
      { tag: 'new', text: 'Lobby, character select and a local leaderboard: pick a runner and see how far you get.' },
    ],
  },
  {
    version: '2.0.0',
    title: 'Obstacles & speed',
    items: [
      { tag: 'new', text: 'Three obstacle types: low barriers, overhead beams, and full lane blockers.' },
      { tag: 'new', text: 'Speed now climbs the further you run, up to a cap.' },
    ],
  },
  {
    version: '1.0.0',
    title: 'First expedition',
    items: [
      { tag: 'new', text: 'Pause, resume and restart, mid-run.' },
    ],
  },
];

export const APP_VERSION = CHANGELOG[0].version;
