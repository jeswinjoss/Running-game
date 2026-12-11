import { Game } from './core/Game.js';
import { Leaderboard } from './core/Leaderboard.js';
import { Profile, Goals } from './core/Storage.js';
import { Sfx } from './core/Sfx.js';
import { Music } from './core/Music.js';
import { store } from './core/store.js';
import { CHARACTERS, getCharacter, toHex } from './core/characters.js';
import { CHANGELOG, APP_VERSION } from './core/changelog.js';
import { POWERUP_KINDS } from './entities/Powerups.js';

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const fmt = (n) => Math.floor(n).toLocaleString();

/* ---------------- boot ----------------
 * The static lobby (title, Play button, menu) is plain HTML + CSS, so it can be painted before any of the heavy
 * work below runs: building the 3D world, compiling shaders, procedural textures. boot() is therefore started
 * right after the first paint instead of during page load, which gives a much earlier first/largest paint. */
let playTappedEarly = false;
const rememberEarlyPlay = () => { playTappedEarly = true; };
$('playBtn').addEventListener('click', rememberEarlyPlay);

function boot() {
$('playBtn').removeEventListener('click', rememberEarlyPlay);
/* ---------------- core objects ---------------- */
const profile = new Profile(store);
const goals = new Goals(profile);
const leaderboard = new Leaderboard(store);
const sfx = new Sfx();
sfx.enabled = profile.get('sound');
sfx.haptics = profile.get('haptics');
const music = new Music(sfx);
music.enabled = profile.get('music');

// Browsers only allow audio after a user gesture: start the music on the first tap / key press.
const AUDIO_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
function unlockAudio() {
  if (!sfx.unlock()) return;
  music.start();
  AUDIO_EVENTS.forEach((e) => window.removeEventListener(e, unlockAudio));
}
AUDIO_EVENTS.forEach((e) => window.addEventListener(e, unlockAudio, { passive: true }));
document.addEventListener('visibilitychange', () => (document.hidden ? music.suspend() : music.resume()));

let game;
try {
  game = new Game($('game'), { sfx, quality: profile.get('quality') });
} catch (err) {
  // no WebGL (very old device, blocked GPU, hardware acceleration off): explain instead of showing a black page
  console.error(err);
  const box = el('div', 'fatal');
  box.setAttribute('role', 'alert');
  const link = el('a', '', 'Read how the game works');
  link.href = '/about';
  box.append(el('h1', '', 'Temple Runner needs WebGL'), el('p', '', 'Your browser could not start 3D graphics. Turn on hardware acceleration or try a recent version of Chrome, Edge, Firefox or Safari.'), link);
  document.body.append(box);
  throw err;
}
game.showFps(profile.get('showFps'));

const lobby = $('lobby');
const hud = $('hud');
const screens = { pause: $('pause'), gameover: $('gameover') };

let selectedId = getCharacter(profile.get('character')).id;
let lastStats = null;   // stats of the most recent run, used for goal progress display
let starting = false;

/* ---------------- lobby chips + badges ---------------- */
function refreshChips() {
  $('walletCoins').textContent = fmt(profile.get('wallet'));
  $('bestScore').textContent = fmt(leaderboard.best());
  const done = goals.list.filter((g) => goals.isDone(g.id)).length;
  $('goalsCount').textContent = `${done}/${goals.list.length}`;
}

const hasUnseen = () => profile.get('lastSeenVersion') !== APP_VERSION;
function refreshNewsBadges() {
  const unseen = hasUnseen();
  $('menuBadge').classList.toggle('hidden', !unseen);
  $('newsDot').classList.toggle('hidden', !unseen);
  if (!unseen) $('newsToast').classList.add('hidden');
}
function markNewsSeen() {
  if (!hasUnseen()) return;
  profile.set('lastSeenVersion', APP_VERSION);
  refreshNewsBadges();
}

/* ---------------- gear drawer ---------------- */
const drawer = $('drawer');
const scrim = $('scrim');
const menuBtn = $('menuBtn');
const VIEW_TITLES = { menu: 'Menu', characters: 'Characters', leaderboard: 'Leaderboard', goals: 'Daily goals', news: "What's new", settings: 'Settings' };
let drawerOpen = false;
let currentView = 'menu';

function openView(name) {
  currentView = name;
  document.querySelectorAll('.dview').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  $('drawerTitle').textContent = VIEW_TITLES[name];
  $('drawerBack').classList.toggle('hidden', name === 'menu');
  $('drawerBody')?.scrollTo?.(0, 0);
  if (name === 'characters') buildCharGrid();
  if (name === 'leaderboard') renderLeaderboard();
  if (name === 'goals') renderGoals();
  if (name === 'news') { renderNews(); markNewsSeen(); }
}

function openDrawer(view = 'menu') {
  if (starting) return;
  drawerOpen = true;
  drawer.classList.add('open');
  drawer.inert = false;
  drawer.setAttribute('aria-hidden', 'false');
  scrim.classList.add('on');
  menuBtn.setAttribute('aria-expanded', 'true');
  openView(view);
  prefetchAbout();
  $('drawerClose').focus({ preventScroll: true });
}

function closeDrawer() {
  if (!drawerOpen) return;
  drawerOpen = false;
  drawer.classList.remove('open');
  drawer.inert = true;
  drawer.setAttribute('aria-hidden', 'true');
  scrim.classList.remove('on');
  menuBtn.setAttribute('aria-expanded', 'false');
  menuBtn.focus({ preventScroll: true });
}
drawer.inert = true;

menuBtn.addEventListener('click', () => { sfx.unlock(); sfx.click(); drawerOpen ? closeDrawer() : openDrawer(); });
$('drawerClose').addEventListener('click', closeDrawer);
$('drawerBack').addEventListener('click', () => { sfx.click(); openView('menu'); });
scrim.addEventListener('click', closeDrawer);
// the in-drawer views are buttons; About is a real link to /about (clean URL, rewritten by vercel.json) (works with middle-click / long-press too)
document.querySelectorAll('button.menu-row').forEach((b) => b.addEventListener('click', () => { sfx.click(); openView(b.dataset.view); }));
$('aboutLink').addEventListener('click', () => { sfx.click(); profile.store.flush(); });

// warm the About page in the background the first time the menu opens, so the tap feels instant
let aboutPrefetched = false;
function prefetchAbout() {
  if (aboutPrefetched) return;
  aboutPrefetched = true;
  const l = document.createElement('link');
  l.rel = 'prefetch'; l.href = $('aboutLink').href; l.as = 'document';
  document.head.append(l);
}
$('versionLabel').textContent = `Temple Runner v${APP_VERSION}`;

/* ---------------- characters ---------------- */
const charGrid = $('charGrid');
let charGridBuilt = false;
// One portrait render per runner. Built once, when the browser is idle or the Characters menu is first opened,
// so these renders never delay the first paint or the first lobby frame.
function buildCharGrid() {
  if (charGridBuilt) return;
  charGridBuilt = true;
  // the model runner's portrait needs the model: wait for it (the grid is built right after, with or without it)
  game.loadModels().then(buildCharGridNow, buildCharGridNow);
}
function buildCharGridNow() {
  if (game.state !== 'ready') { setTimeout(buildCharGridNow, 1500); return; }   // never render portraits during a run
  const thumbs = game.renderCharacterThumbs(CHARACTERS);
  CHARACTERS.forEach((c, i) => {
  const card = el('button', 'char-card');
  card.dataset.id = c.id;
  card.setAttribute('aria-label', `${c.name}: ${c.tag}`);
  const thumb = thumbs[i];
  thumb.className = 'char-thumb';
  card.append(thumb, el('span', 'pick', '\u2713'), el('h3', '', c.name), el('p', '', c.tag));
  card.addEventListener('click', () => { sfx.click(); selectCharacter(c.id, true); });
  charGrid.appendChild(card);
  });
  [...charGrid.children].forEach((card) => card.classList.toggle('selected', card.dataset.id === selectedId));
}

function selectCharacter(id, celebrate = false) {
  selectedId = id;
  profile.set('character', id);
  const c = getCharacter(id);
  [...charGrid.children].forEach((card) => card.classList.toggle('selected', card.dataset.id === id));
  game.setCharacter(c, { celebrate });
  $('previewName').textContent = c.name;
  $('previewTag').textContent = c.tag;
}
function stepCharacter(dir) {
  sfx.unlock(); sfx.click();
  const i = CHARACTERS.findIndex((c) => c.id === selectedId);
  selectCharacter(CHARACTERS[(i + dir + CHARACTERS.length) % CHARACTERS.length].id, true);
}
$('prevChar').addEventListener('click', () => stepCharacter(-1));
$('nextChar').addEventListener('click', () => stepCharacter(1));
selectCharacter(selectedId);

/* ---------------- leaderboard / goals / news renderers ---------------- */
function renderLeaderboard() {
  const stats = $('lifeStats');
  stats.replaceChildren();
  [['Runs', profile.get('runs')], ['Distance', `${fmt(profile.get('totalDistance'))}m`], ['Coins', fmt(profile.get('totalCoins'))]].forEach(([label, value]) => {
    const d = el('div'); d.append(el('b', '', String(value)), el('span', '', label)); stats.append(d);
  });
  const list = $('scoreList');
  list.replaceChildren();
  if (leaderboard.entries.length === 0) { list.append(el('p', 'score-empty', 'No runs yet \u2014 your first attempt sets the bar.')); return; }
  leaderboard.entries.forEach((e, i) => {
    const li = el('li');
    const date = new Date(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const meta = el('span', 'meta');
    meta.append(el('b', '', fmt(e.score)), el('span', '', `${e.distance}m \u00b7 ${e.coins} coins \u00b7 ${e.characterName} \u00b7 ${date}`));
    li.append(el('span', 'rank', `#${i + 1}`), meta);
    list.append(li);
  });
}

function renderGoals() {
  const ul = $('goalList');
  ul.replaceChildren();
  goals.list.forEach((g) => {
    const done = goals.isDone(g.id);
    const li = el('li', done ? 'done' : '');
    const top = el('div', 'goal-top');
    top.append(el('span', '', (done ? '\u2713 ' : '') + g.label), el('em', '', `+${g.reward}`));
    const bar = el('div', 'goal-bar'); const fill = el('i');
    fill.style.width = `${Math.round(goals.progress(g, lastStats) * 100)}%`;
    bar.append(fill);
    li.append(top, bar);
    ul.append(li);
  });
}

const TAG_LABEL = { new: 'New', better: 'Better', fixed: 'Fixed' };
function renderNews() {
  const root = $('newsTimeline');
  root.replaceChildren();
  const unseen = hasUnseen();
  CHANGELOG.forEach((rel, idx) => {
    const latest = idx === 0;
    const box = latest ? el('div', 'release latest') : el('details', 'release');
    const head = el('div', 'release-head');
    head.append(el('h3', '', `v${rel.version} \u00b7 ${rel.title}`));
    if (rel.date) head.append(el('span', '', new Date(rel.date + 'T12:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })));
    if (latest && unseen) head.append(el('span', 'flag', 'NEW'));
    const ul = el('ul');
    rel.items.forEach((it) => {
      const li = el('li');
      li.append(el('span', `news-tag ${it.tag}`, TAG_LABEL[it.tag] || 'New'), el('span', '', it.text));
      ul.append(li);
    });
    if (latest) box.append(head, ul);
    else { const s = el('summary'); s.append(head); box.append(s, ul); }
    root.append(box);
  });
}

$('newsToastText').textContent = `v${APP_VERSION} is here \u2014 see what's new`;
$('newsToast').addEventListener('click', (e) => {
  if (e.target.id === 'newsToastClose') { $('newsToast').classList.add('hidden'); return; }
  openDrawer('news');
});

/* ---------------- settings ---------------- */
const setMusic = $('setMusic'), setSound = $('setSound'), setHaptics = $('setHaptics'), setFps = $('setFps');
setMusic.checked = profile.get('music');
setSound.checked = profile.get('sound');
setHaptics.checked = profile.get('haptics');
setFps.checked = profile.get('showFps');
setMusic.addEventListener('change', () => { profile.set('music', setMusic.checked); music.setEnabled(setMusic.checked); });
setSound.addEventListener('change', () => { sfx.enabled = setSound.checked; profile.set('sound', setSound.checked); if (sfx.enabled) { sfx.unlock(); sfx.click(); } });
setHaptics.addEventListener('change', () => { sfx.haptics = setHaptics.checked; profile.set('haptics', setHaptics.checked); sfx.vibrate(20); });
setFps.addEventListener('change', () => { profile.set('showFps', setFps.checked); game.showFps(setFps.checked); });

const qualityBtns = [...document.querySelectorAll('#setQuality button')];
function paintQuality() { qualityBtns.forEach((b) => b.classList.toggle('on', b.dataset.q === profile.get('quality'))); }
qualityBtns.forEach((b) => b.addEventListener('click', () => { profile.set('quality', b.dataset.q); game.setQuality(b.dataset.q); paintQuality(); }));
paintQuality();

$('resetBtn').addEventListener('click', () => {
  if (!confirm('Reset your treasure, stats, goals and leaderboard on this device?')) return;
  store.reset();
  location.reload();
});

/* ---------------- HUD ---------------- */
const flashEl = $('portalFlash'), bannerEl = $('worldBanner'), worldSmallEl = $('worldSmall'), vineHintEl = $('vineHint'), vineBarEl = $('vineBar'), vineFillEl = $('vineBarFill'), vineStreakEl = $('vineStreak'), vineStreakN = $('vineStreakN');
function showBanner(world, small, name, hint) {
  worldSmallEl.textContent = small;
  $('worldName').textContent = name;
  $('worldHint').textContent = hint;
  bannerEl.dataset.world = world;
  bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
}
const levelNumEl = $('levelNum'), levelFillEl = $('levelFill'), levelTagEl = $('levelTag'), levelUpEl = $('levelUp');
const scoreEl = $('score'), coinsEl = $('coins'), distanceEl = $('distance'), comboEl = $('combo'), fxRow = $('fxRow'), toastEl = $('toast'), speedFx = $('speedFx');
let comboShown = 1;
let specialShown = null;
let levelTimer = 0;
/** Level-up banner. Waits for the world banner if one is on screen so the two never overlap. */
function showLevelUp(d) {
  clearTimeout(levelTimer);
  const go = () => {
    $('levelUpSmall').textContent = d.special === 'rush' ? 'Bonus stretch' : d.special === 'gauntlet' ? 'Danger ahead' : 'Level up';
    $('levelUpNum').textContent = d.special === 'rush' ? 'COIN RUSH!' : d.special === 'gauntlet' ? 'GAUNTLET!' : `LEVEL ${d.level}`;
    $('levelUpSub').textContent = `Level ${d.level} \u00b7 ${d.title} \u00b7 +${d.bonus}${d.special === 'rush' ? ' \u00b7 grab every coin!' : d.special === 'gauntlet' ? ' \u00b7 stay sharp!' : ''}`;
    levelUpEl.className = `level-up ${d.special || ''}`;
    void levelUpEl.offsetWidth;
    levelUpEl.classList.add('show');
  };
  if (bannerEl.classList.contains('show')) levelTimer = setTimeout(go, 2600); else go();
}

game.onScoreChange = (g) => {
  scoreEl.textContent = fmt(g.score);
  coinsEl.textContent = g.coins;
  distanceEl.textContent = `${g.stats.distance}m`;
  levelNumEl.textContent = `LV ${g.level}`;
  levelFillEl.style.width = `${Math.round(g.levelProg * 100)}%`;
  if (g.special !== specialShown) {
    specialShown = g.special;
    levelTagEl.textContent = g.special === 'rush' ? 'Coin Rush' : g.special === 'gauntlet' ? 'Gauntlet' : '';
    levelTagEl.className = g.special ? `on ${g.special}` : '';
  }
  if (g.mult !== comboShown) {
    comboShown = g.mult;
    comboEl.classList.toggle('hidden', g.mult <= 1);
    if (g.mult > 1) {
      comboEl.replaceChildren(document.createTextNode(`x${g.mult}`), el('small', '', 'COMBO'));
      comboEl.style.animation = 'none'; void comboEl.offsetWidth; comboEl.style.animation = '';
    }
  }
  speedFx.style.opacity = Math.max(0, Math.min(1, (g.speed / 14 - 1.35) / 0.65)).toFixed(2);
  music.setIntensity(g.speed / 14 - 1);
};

let fxKey = '';
game.onFxChange = (fx) => {
  const items = [];
  if (fx.shield) items.push(['shield', 1]);
  if (fx.magnet > 0) items.push(['magnet', fx.magnet / 8]);
  if (fx.double > 0) items.push(['double', fx.double / 8]);
  const key = items.map(([k, p]) => `${k}:${Math.round(p * 40)}`).join('|');
  if (key === fxKey) return;
  fxKey = key;
  fxRow.replaceChildren(...items.map(([kind, p]) => {
    const def = POWERUP_KINDS[kind];
    const d = el('div', 'fx', def.label);
    d.style.setProperty('--c', toHex(def.color));
    d.style.setProperty('--p', `${Math.round(p * 100)}%`);
    return d;
  }));
};

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
}
game.onEvent = (type, data) => {
  if (type === 'milestone') toast(`${data} m!  +100`);
  else if (type === 'near') toast(data > 1 ? 'Close calls!' : 'Close call!');
  else if (type === 'powerup') toast(data.label);
  else if (type === 'shield-break') toast('Shield broken!');
  else if (type === 'combo-up') toast(`Combo x${data}`);
  else if (type === 'crash') { music.setMode('lobby'); resetVineUi(); }   // the beat drops out as you crash
  else if (type === 'vine-zone') {
    showBanner('vine', 'Canopy ahead', 'Wild Vines', 'Tap as the ring closes and the vine glows green for a Perfect. Chain Perfects for a streak, and swipe to grab golden and diamond vines');
    vineHintEl.classList.remove('hidden', 'go');
  } else if (type === 'vine-sweet') vineHintEl.classList.toggle('go', !!data);
  else if (type === 'vine-progress') {
    if (data < 0) vineBarEl.classList.add('hidden');
    else { vineBarEl.classList.remove('hidden'); vineFillEl.style.width = `${Math.round(data * 100)}%`; }
  }
  else if (type === 'vine') {
    if (data.kind === 'perfect') {
      vineHintEl.classList.add('hidden');   // you have got the idea: get the hint out of the way
      showStreak(data.streak, false);
      toast(`Perfect! +${data.points}`);
    }
    else if (data.kind === 'streak') { showStreak(data.streak, true); toast(`Streak x${data.streak}! +${data.points}`); }
    else if (data.kind === 'lost') showStreak(0, false, data.streak);
    else if (data.kind === 'gem') toast(`Diamond vine! +${data.points}`);
    else if (data.kind === 'gold') toast(`Golden vine! +${data.points}`);
  }
  else if (type === 'route') {
    const sum = data.perfect ? `${data.vines} vines \u00b7 ${data.perfect} perfect \u00b7 best streak ${data.best}` : '';
    showBanner('vine', 'Canopy crossed', 'Back on the route', data.bonus ? `Route bonus +${data.bonus}${sum ? ' \u00b7 ' + sum : ''}` : (sum || 'Keep running!'));
    resetVineUi();
  }
  else if (type === 'level') showLevelUp(data);
  else if (type === 'portal-start') flashEl.classList.add('on');
  else if (type === 'portal-end') flashEl.classList.remove('on');
  else if (type === 'world') {
    music.setWorld(data.index);
    showBanner(data.index, 'Portal crossed', data.name, data.index === 2 ? 'Hidden traps wake as you get close. Stay sharp, treasure hunter!' : 'New world, new dangers');
  }
};

let streakTimer = 0;
/** The Perfect streak badge: pops on every Perfect release (bigger on a milestone) and fades; shows "lost" when the streak breaks. */
function showStreak(n, big, lost = 0) {
  clearTimeout(streakTimer);
  vineStreakEl.classList.remove('hidden', 'pop', 'big', 'lost');
  vineStreakEl.querySelector('small').textContent = lost ? 'Streak lost' : n >= 3 ? 'Streak' : 'Perfect';
  vineStreakN.textContent = lost ? `x${lost}` : `x${n}`;
  void vineStreakEl.offsetWidth;
  vineStreakEl.classList.add(lost ? 'lost' : 'pop');
  if (big) vineStreakEl.classList.add('big');
  streakTimer = setTimeout(() => vineStreakEl.classList.add('hidden'), lost ? 1100 : 1900);
}
function resetVineUi() {
  clearTimeout(streakTimer);
  vineHintEl.classList.add('hidden'); vineHintEl.classList.remove('go');
  vineBarEl.classList.add('hidden'); vineStreakEl.classList.add('hidden');
}

function resetWorldUi() {
  resetVineUi();
  clearTimeout(levelTimer); levelUpEl.className = 'level-up'; specialShown = null; levelTagEl.className = '';
  flashEl.classList.remove('on');
  bannerEl.classList.remove('show');
  music.setWorld(0);
}

/* ---------------- flow ---------------- */
function showLobby() {
  game.quitToMenu();
  goals.refresh();
  music.setMode('lobby'); music.setDuck(false); music.setIntensity(0);
  resetWorldUi();
  starting = false;
  screens.pause.classList.add('hidden');
  screens.gameover.classList.add('hidden');
  hud.classList.add('hidden');
  lobby.classList.remove('hidden');
  fxKey = ''; fxRow.replaceChildren(); comboShown = 1; comboEl.classList.add('hidden'); speedFx.style.opacity = 0;
  refreshChips();
  refreshNewsBadges();
}

/** Start a run immediately (Restart / Run again). Makes sure every overlay is dismissed. */
function startRun() {
  music.setMode('run'); music.setDuck(false);
  resetWorldUi();
  screens.pause.classList.add('hidden');
  screens.gameover.classList.add('hidden');
  lobby.classList.add('hidden');
  hud.classList.remove('hidden');
  fxKey = ''; fxRow.replaceChildren(); comboShown = 1; comboEl.classList.add('hidden');
  game.setCharacter(getCharacter(selectedId));
  game.start();
}

/* ---------------- loading screen ----------------
 * The run scene (all worlds, power-up effects, shaders, textures) is prepared in the background right after the lobby is
 * up (game.warmUp). If Play is pressed before that has finished, a "Loading game..." screen covers the wait instead of the
 * game freezing; once it is ready, Play starts instantly and the screen is never shown. */
const loadingEl = $('loading');
const LOADING_MIN_MS = 450;     // never flash the screen for a blink
let loadingSince = 0;
function showLoading() { loadingSince = performance.now(); loadingEl.classList.add('on'); }
function hideLoading() { loadingEl.classList.remove('on'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** From the lobby: the avatar sprints off and the camera pushes in, then the run begins. */
async function play() {
  if (starting || game.state !== 'ready') return;
  starting = true;
  sfx.unlock(); sfx.click();
  closeDrawer();
  lobby.classList.add('hidden');
  // the 3D runner must be in the scene before the warm-up, or its shaders compile in the middle of the first seconds of the run
  const needModel = !!getCharacter(selectedId).colors.model && !game.modelsReady;
  if (needModel || !game.isWarm) {
    showLoading();
    if (needModel) await Promise.race([game.loadModels(), sleep(7000)]);
    // wait for the run scene, but never get stuck on a device where the warm-up cannot finish
    await Promise.race([game.warmUp(), sleep(8000)]);
    const left = LOADING_MIN_MS - (performance.now() - loadingSince);
    if (left > 0) await sleep(left);
    hideLoading();
    if (game.state !== 'ready') { starting = false; return; }
  }
  game.lobby.playIntro(() => { starting = false; startRun(); });
}

$('playBtn').addEventListener('click', play);
$('pauseBtn').addEventListener('click', (e) => { game.togglePause(); e.currentTarget.blur(); });
$('resumeBtn').addEventListener('click', () => game.togglePause());
$('restartFromPauseBtn').addEventListener('click', startRun);
$('restartBtn').addEventListener('click', startRun);
$('menuFromPauseBtn').addEventListener('click', showLobby);
$('menuFromGameoverBtn').addEventListener('click', showLobby);

game.input
  .on('start', () => {
    if (game.state === 'ready' && !drawerOpen) play();
    else if (game.state === 'gameover') startRun();
  })
  .on('pause', () => { if (drawerOpen) closeDrawer(); });

game.onStateChange = (evt, g) => {
  if (evt === 'pause') { screens.pause.classList.remove('hidden'); music.setDuck(true); }
  else if (evt === 'resume') { screens.pause.classList.add('hidden'); music.setDuck(false); }
  else if (evt === 'gameover') finishRun(g);
};

function finishRun(g) {
  const s = g.stats;
  lastStats = { ...s };
  const result = leaderboard.submit({ score: s.score, distance: s.distance, coins: s.coins, characterName: g.characterName });
  profile.addRun({ coins: s.coins, distance: s.distance });
  const completed = goals.evaluate(s);   // credits bonus treasure for completed goals

  $('finalScore').textContent = fmt(s.score);
  $('finalDistance').textContent = `${s.distance}m`;
  $('finalCoins').textContent = s.coins;
  $('finalNear').textContent = s.near;
  $('finalLevel').textContent = s.level || 1;
  const fw = $('finalWorld');
  fw.classList.toggle('hidden', !(s.world || s.vines));
  fw.textContent = s.world === 2 ? 'Reached the Ancient Kingdom' : s.world ? 'Reached the Aurora Realm' : s.vines ? `Swung across ${s.vines} ${s.vines === 1 ? 'vine' : 'vines'}` : '';
  $('recordBadge').classList.toggle('hidden', !(result.isBest && s.score > 0));
  $('bestHint').textContent = result.rank > 0 ? `Leaderboard rank #${result.rank} \u00b7 Best: ${fmt(leaderboard.best())}` : `Best so far: ${fmt(leaderboard.best())}`;
  const list = $('goalsDone');
  list.replaceChildren(...completed.map((c) => el('li', '', `Goal complete: ${c.label}  (+${c.reward})`)));
  if (completed.length) sfx.goal();

  hud.classList.add('hidden');
  screens.gameover.classList.remove('hidden');
  refreshChips();
}

// coming back from the About page via the browser's Back button can restore this page from the back/forward cache
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  closeDrawer();
  refreshChips();
  music.resume();
});

/* ---------------- boot ---------------- */
$('newsToast').classList.toggle('hidden', !hasUnseen());
showLobby();
game.run();
// While the player is looking at the lobby: prepare the run scene first (so Play is instant), then pre-build the
// Characters menu. Both wait for the browser to be idle and never run during a run.
const whenIdle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 3000 }) : (f) => setTimeout(f, 1500);
whenIdle(() => {
  if (game.state !== 'ready') return;
  game.warmUp().then(() => whenIdle(() => { if (game.state === 'ready') buildCharGrid(); }));
});
// Play was tapped while the game was still loading: honour it now
if (playTappedEarly) $('playBtn').click();
}

let booted = false;
function bootOnce() { if (booted) return; booted = true; boot(); }
// two chained callbacks = "after the next frame has been painted"; the timer is a fallback for background tabs
requestAnimationFrame(() => setTimeout(bootOnce, 0));
setTimeout(bootOnce, 1500);
