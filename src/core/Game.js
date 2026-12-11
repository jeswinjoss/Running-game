import * as THREE from 'three';
import { Input } from './Input.js';
import { CameraRig } from './CameraRig.js';
import { LobbyScene } from './LobbyScene.js';
import { Sfx } from './Sfx.js';
import { GlbCharacter } from '../entities/GlbCharacter.js';
import { renderCharacterThumbs } from './Thumbnails.js';
import { setMaxAnisotropy } from './gfx.js';
import { DEVICE } from './device.js';
import { Player } from '../entities/Player.js';
import { ParticleSystem } from '../entities/Particles.js';
import { POWERUP_KINDS } from '../entities/Powerups.js';
import { Environment } from '../world/Environment.js';
import { Spawner } from '../world/Spawner.js';
import { VineSystem } from '../entities/Vines.js';
import { RUN, SCORE, POWERUP, COMBO, MILESTONE_STEP, WORLDS, PORTAL_TIME, VINES, LEVEL } from './constants.js';

const DEATH_TIME = 0.9; // seconds of slow-motion tumble before the Game over screen

export class Game {
  constructor(canvas, { sfx = new Sfx(), quality = 'auto' } = {}) {
    this.canvas = canvas;
    this.sfx = sfx;
    this.state = 'ready'; // ready (lobby) | running | paused | dying | gameover
    this.characterName = 'Explorer';

    // callbacks, wired up by main.js
    this.onScoreChange = null;   // (game) => void       only when a displayed number changes
    this.onStateChange = null;   // (evt, game) => void  start | pause | resume | gameover
    this.onEvent = null;         // (type, data) => void combo-up | combo-lost | near | milestone | powerup | shield-break
    this.onFxChange = null;      // (fx) => void         power-up timers, ~10 Hz

    const isMobile = DEVICE.mobile;
    this.isMobile = isMobile;
    this.lowEnd = DEVICE.lowEnd;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance', stencil: false });
    setMaxAnisotropy(Math.min(isMobile ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy()));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // mobile browsers can drop the GL context (low memory, app switch): never leave the player on a black screen
    this._onContextLost = (e) => { e.preventDefault(); if (this.state === 'running') this.togglePause(); };
    this._onContextRestored = () => location.reload();
    canvas.addEventListener('webglcontextlost', this._onContextLost);
    canvas.addEventListener('webglcontextrestored', this._onContextRestored);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 260)   // near 0.5 (was 0.1): far better depth precision, no shimmering coplanar lines in the distance;

    this.env = new Environment(this.scene);
    this.spawner = new Spawner(this.scene, this.env.shared, this.env.glowTex);
    this.vines = new VineSystem(this.scene, this.env.glowTex, this.spawner.coins);   // Wild Vines (5,000 - 9,000 points)
    // the track tells the vines when a recycled segment becomes a gap in the path
    this.env.chasmAt = (fc) => this.vines.segmentChasm(fc, this.distance, this.scoreF);
    this.player = new Player();
    this.scene.add(this.player.group);
    this.cameraRig = new CameraRig(this.camera);
    this.particles = new ParticleSystem(this.scene, this.env.glowTex, isMobile ? 160 : 260, 0.4);
    this.lobby = new LobbyScene(canvas);

    this._wireEntities();

    this.input = new Input(canvas);
    this.input
      // on the vines left / right / up / tap steer the swing (let go, change lane); everywhere else they are the normal controls
      .on('left', () => this._control(-1))
      .on('right', () => this._control(1))
      .on('up', () => this._control(0))
      .on('tap', () => { if (this.state === 'running' && this.vines.busy) this.vines.input(this, 0); })
      .on('down', () => this.state === 'running' && this.player.slide())
      .on('pause', () => this.togglePause());

    // testing aid: open the game with ?score=9900 to start every run near the portal
    this.startScore = Math.max(0, Number(new URLSearchParams(location.search).get('score')) || 0);

    this.clock = new THREE.Clock();
    this.fpsEl = document.getElementById('fps');
    this._pf = { frames: 0, time: 0, lastAdapt: 0, low: 0, high: 0, settle: 0 };
    this.resScale = 1;
    // lobby frame pacing (see _lobbyFrame): stays at 0 (every frame) on any normal device
    this._lobby = { acc: 0, gap: 0, ema: 0, n: 0 };
    this.setQuality(quality);

    this._onResize = this._onResize.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    // resize events fire in bursts while dragging a window edge: coalesce them into one resize per frame
    this._resizeRaf = 0;
    this._queueResize = () => {
      if (this._resizeRaf) return;
      this._resizeRaf = requestAnimationFrame(() => { this._resizeRaf = 0; this._onResize(); });
    };
    // browsers report the OLD size right after a rotation, so measure again once the rotation has settled
    this._onOrientation = () => { this._queueResize(); setTimeout(this._queueResize, 300); };
    // alt-tabbing away does not hide the page, so pause on window blur as well
    this._onBlur = () => { if (this.state === 'running') this.togglePause(); };
    window.addEventListener('resize', this._queueResize);
    window.addEventListener('orientationchange', this._onOrientation);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility);
    this._onResize();

    this._reset();
    this._loop = this._loop.bind(this);
  }

  /* ---------------------------- wiring ---------------------------- */

  _wireEntities() {
    const p = this.player;
    p.onJump = () => this.sfx.jump();
    p.onLane = () => this.sfx.lane();
    p.onSlide = () => {
      this.sfx.slide();
      this.particles.burst(p.position.x, 0.15, 0.2, 0xd9ccaa, 8, 2.5, 0.5, -2, 0.4);
    };
    p.onLand = () => {
      this.sfx.land();
      this.particles.burst(p.position.x, 0.12, 0.2, 0xd9ccaa, 8, 2.8, 0.5, -3, 0.5);
    };
    this.spawner.coins.onCollect = (x, y, z) => this._collectCoin(x, y, z);
    this.spawner.powerups.onCollect = (kind, x, y, z) => this._collectPowerup(kind, x, y, z);
    // Ancient Kingdom hidden traps: they wake up (telegraph) as the runner approaches, then become dangerous
    this.spawner.obstacles.onReveal = (o) => this._trapReveal(o);
    this.spawner.obstacles.onArm = (o) => this._trapArm(o);
    // Wild Vines
    const v = this.vines.cb;
    v.zone = () => this._evt('vine-zone');
    v.grab = (vine, info) => this._vineGrab(vine, info);
    v.release = (info) => this._vineRelease(info);
    v.sweet = (on) => { if (on) this.sfx.sweet(); this._evt('vine-sweet', on); };
    v.fall = (kind) => this._vineFall(kind);
    v.route = () => this._vineRoute();
  }

  /** One control press: on the vines it steers the swing, otherwise it is the normal lane change / jump. dir: -1 left, 1 right, 0 up. */
  _control(dir) {
    if (this.state !== 'running') return;
    if (this.vines.busy && this.vines.input(this, dir)) return;
    if (dir < 0) this.player.moveLeft();
    else if (dir > 0) this.player.moveRight();
    else this.player.jump();
  }

  /* ---------------------------- public API ---------------------------- */

  setCharacter(character, { celebrate = false } = {}) {
    this.characterName = character.name;
    this._character = character;
    this.player.setSkin(character.colors);
    this.lobby.setSkin(character.colors, celebrate);
    if (character.colors.model && !GlbCharacter.ready) this.loadModels();   // shows the built-in runner until the model arrives
  }

  get modelsReady() { return GlbCharacter.ready; }

  /** Load the real 3D runner model (once). Resolves when it is ready (or when it could not be loaded). */
  loadModels() {
    if (!this._models) {
      this._models = GlbCharacter.load().then((ok) => {
        // the picked runner may be the model one: swap it in now that it exists (the lobby view, the run view, and warm its shaders)
        if (ok && this._character?.colors.model) {
          this.player.setSkin(this._character.colors);
          this.lobby.setSkin(this._character.colors, false);
          // new shaders (skinned mesh): prepare them too, but only if the first warm-up is already finished and nobody is running
          if (this.isWarm && this.state === 'ready') { this._warm = null; this.isWarm = false; this.warmUp(); }
        }
        return ok;
      });
    }
    return this._models;
  }

  setQuality(mode) {
    this.quality = mode;
    const dpr = window.devicePixelRatio || 1;
    this.maxPR = mode === 'low' ? 1 : mode === 'high' ? Math.min(dpr, 2) : Math.min(dpr, this.lowEnd ? 1.25 : this.isMobile ? 1.5 : 2);
    this.resScale = mode === 'auto' && this.lowEnd ? 0.85 : 1;   // weak devices start a notch lower instead of stuttering first
    this.env.setShadows(mode !== 'low');
    this.env.setEffects(mode !== 'low');
    this._applyPixelRatio();
  }

  /** Render a portrait per character (used by the Characters menu). Also pre-compiles the character shaders. */
  renderCharacterThumbs(characters) {
    const canvases = renderCharacterThumbs(this.renderer, characters);
    this._applyPixelRatio();      // thumbnails resized the canvas: put it back
    return canvases;
  }

  showFps(on) { if (this.fpsEl) this.fpsEl.hidden = !on; }

  /**
   * Get the run scene ready BEFORE the first run. Until now the first Play froze for ~1.5 s because the run scene had never
   * been drawn: every shader (all three worlds, obstacles, power-ups, the new gem effects) compiled and every texture and
   * buffer uploaded on the first frame of the run.
   *   1. every object is made visible for a moment (pooled / hidden ones included) and the shaders are compiled in parallel
   *      (compileAsync) without blocking the page;
   *   2. one real frame is drawn at the start of the next lobby frame (see _loop) and immediately overdrawn by the lobby,
   *      so it is never shown, but the textures, geometry and shadow maps are on the GPU.
   * Resolves once the run scene is ready. Safe to call more than once.
   */
  warmUp() {
    if (this._warm) return this._warm;
    const { scene, camera, renderer } = this;
    const touched = [];
    scene.traverse((o) => { touched.push(o, o.visible, o.frustumCulled); o.visible = true; o.frustumCulled = false; });
    const restore = () => { for (let i = 0; i < touched.length; i += 3) { touched[i].visible = touched[i + 1]; touched[i].frustumCulled = touched[i + 2]; } };
    this._warm = (async () => {
      try {
        if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
        else renderer.compile(scene, camera);
        await new Promise((resolve) => { this._warmFrame = resolve; });      // resolved by _loop after it drew the warm-up frame
      } catch (err) {
        console.warn('Warm-up skipped', err);
      } finally {
        this._warmFrame = null;
        restore();
        this.isWarm = true;
      }
    })();
    return this._warm;
  }

  /** Begin a fresh run (also used by Restart / Run again, from any state). */
  start() {
    this._reset();
    this.lobby.leave();
    this.state = 'running';
    this._pf.settle = 4;   // ignore the first seconds of fps samples (see _perf)
    this._pf.low = this._pf.high = 0;
    this.player.start();
    this._emit('start');
  }

  /** Abandon the current run and go back to the lobby view. */
  quitToMenu() {
    this.state = 'ready';
    this._reset();
    this.lobby.enter();
  }

  togglePause() {
    if (this.state === 'running') { this.state = 'paused'; this._frozenDrawn = false; this._emit('pause'); }
    else if (this.state === 'paused') { this.state = 'running'; this.clock.getDelta(); this._emit('resume'); }
  }

  run() { this.renderer.setAnimationLoop(this._loop); }

  /* ---------------------------- run state ---------------------------- */

  _reset() {
    this.distance = 0;
    this.coins = 0;
    this.score = 0;
    this.scoreF = this.startScore;
    this.speed = RUN.baseSpeed;
    this.portal = 0;           // > 0 while the portal flash is covering the screen
    this.portalTo = 0;         // the world the running portal leads to
    this.dustColor = 0xcfc29a;
    this.chain = 0;
    this.comboTimer = 0;
    this.mult = 1;
    this.fx = { shield: false, magnet: 0, double: 0, invuln: 0 };
    this.stats = { coins: 0, distance: 0, near: 0, maxCombo: 1, powerups: 0, shieldSaves: 0, score: 0, world: 0, vines: 0, perfect: 0, bestStreak: 0, level: 1 };
    this.nextMilestone = MILESTONE_STEP;
    this.level = 1;             // levels: see LEVEL in constants.js
    this.levelProg = 0;         // 0..1 towards the next level (drives the HUD bar)
    this.special = null;        // 'rush' (Coin Rush) | 'gauntlet' | null: the stretch the runner is in right now
    this._specialShown = null;
    this.stats.level = 1;
    this.deathTimer = 0;
    this._overT = 0;
    this._frozenDrawn = false;
    this._dustT = 0;
    this._trailT = 0;
    this._vineProg = -1;
    this._fxAcc = 0;
    this._shown = { score: -1, coins: -1, dist: -1, mult: -1, level: -1, prog: -1 };
    if (this.world) this._setWorld(0, true);
    this.world = 0;
    this.vines.reset();
    this.env.clearChasm();
    this.spawner.reset();
    this.player.reset();
    this.particles.clear();
    this.cameraRig.snap(0);
    this._emitScore();
    this._emitFx(true);
  }

  _emit(evt) { if (this.onStateChange) this.onStateChange(evt, this); }
  _evt(type, data) { if (this.onEvent) this.onEvent(type, data); }

  _emitScore() {
    this.score = Math.floor(this.scoreF);
    const d = Math.floor(this.distance);
    const s = this._shown;
    const prog = Math.round(this.levelProg * 100);
    if (s.score === this.score && s.coins === this.coins && s.dist === d && s.mult === this.mult && s.level === this.level && s.prog === prog) return;
    s.score = this.score; s.coins = this.coins; s.dist = d; s.mult = this.mult; s.level = this.level; s.prog = prog;
    this.stats.score = this.score; this.stats.coins = this.coins; this.stats.distance = d;
    if (this.onScoreChange) this.onScoreChange(this);
  }

  _emitFx(force = false) {
    if (this.onFxChange && (force || this._fxAcc >= 0.1)) { this._fxAcc = 0; this.onFxChange(this.fx); }
  }

  _calcMult() { return Math.min(COMBO.max, 1 + Math.floor(this.chain / COMBO.coinsPerStep)); }

  _bumpChain(by) {
    this.chain += by;
    this.comboTimer = COMBO.window;
    const m = this._calcMult();
    if (m !== this.mult) {
      const up = m > this.mult;
      this.mult = m;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, m);
      if (up) this._evt('combo-up', m);
    }
  }

  _collectCoin(x, y, z) {
    this.coins++;
    this._bumpChain(1);
    this.scoreF += SCORE.perCoin * this.mult * (this.fx.double > 0 ? 2 : 1);
    this.particles.burst(x, y, z, 0xffd24a, 6, 3, 0.45, -5, 0.6);
    this.sfx.coin(this.chain % 8);
  }

  _collectPowerup(kind, x, y, z) {
    const def = POWERUP_KINDS[kind];
    if (kind === 'shield') { this.fx.shield = true; this.player.setShield(true); }
    else if (kind === 'magnet') this.fx.magnet = POWERUP.duration;
    else if (kind === 'treasure') {   // Ancient Kingdom relic: a burst of gold and a score bonus
      this.scoreF += 500 * this.mult;
      this._bumpChain(COMBO.nearBonus * 2);
      for (let i = 0; i < 3; i++) this.particles.burst(x, y + i * 0.35, z, 0xffd24a, 22, 6 + i, 0.9, -4, 0.55);
      this.sfx.coin(7);
    } else this.fx.double = POWERUP.duration;
    this.stats.powerups++;
    this.player.fx.pickup(kind);       // the gem's own ring animation (non-blocking: gameplay never pauses)
    this.particles.burst(x, y, z, def.color, 26, 5, 0.8, -1, 0.5);
    this.cameraRig.kick(3);
    this.sfx.powerup();
    this._evt('powerup', { kind, label: def.label });
    this._emitFx(true);
  }

  /** The furthest world whose score threshold has been reached. */
  _targetWorld() {
    let w = 0;
    for (let i = 1; i < WORLDS.length; i++) if (this.scoreF >= WORLDS[i].score) w = i;
    return w;
  }

  /** A hidden trap woke up: rumble and a puff of the trap's element, but it cannot hurt yet. */
  _trapReveal(o) {
    const g = o.group.position;
    const col = o.type === 'fire' ? 0xff7a2a : o.type === 'flood' ? 0x7ad4f2 : 0xd9ccaa;
    this.sfx.rumble();
    this.cameraRig.shake(0.14);
    this.particles.burst(g.x, 0.2, g.z, col, 14, 2.6, 0.7, -1, 0.35);
    this.sfx.vibrate?.(30);
  }

  /** A hidden trap is now dangerous: flames, spikes or a flood. */
  _trapArm(o) {
    const g = o.group.position;
    if (o.type === 'fire') {
      this.sfx.fire();
      this.particles.burst(g.x, 0.5, g.z, 0xff8a2a, 30, 5, 0.7, 2, 0.5);
      this.particles.burst(g.x, 1.2, g.z, 0xffd060, 14, 3, 0.6, 3, 0.4);
      this.cameraRig.shake(0.3);
    } else if (o.type === 'spikes') {
      this.sfx.spikes();
      this.particles.burst(g.x, 0.2, g.z, 0xd9ccaa, 18, 4, 0.5, -3, 0.35);
      this.cameraRig.shake(0.2);
    } else {
      this.sfx.splash();
      this.particles.burst(0, 0.4, g.z, 0x7ad4f2, 46, 7, 0.9, -5, 0.5);
      this.particles.burst(0, 0.9, g.z, 0xeafcff, 22, 4, 0.7, -4, 0.4);
      this.cameraRig.shake(0.4);
      this.cameraRig.kick(4);
    }
  }

  /** Score threshold reached: start the portal. The world swaps while the flash hides the screen. */
  _beginPortal(target = 1) {
    this.portal = PORTAL_TIME;
    this.portalTo = target;
    this.spawner.distanceToNext = 999;   // nothing new spawns while the flash plays; the track is cleared once the screen is covered (see _setWorld)
    this.particles.burst(this.player.position.x, 1.4, 0, target === 2 ? 0xffd070 : 0xc8a8ff, 40, 7, 1, -1, 0.6);
    this.cameraRig.kick(8);
    this.cameraRig.shake(0.35);
    this.sfx.portal();
    this._evt('portal-start');
  }

  _setWorld(w, silent = false) {
    this.world = w;
    this.stats.world = Math.max(this.stats.world, w);
    this.env.setWorld(w, this.distance);
    this.spawner.setWorld(w);
    this.dustColor = w === 2 ? 0xc8a878 : w ? 0xc6b4ff : 0xcfc29a;
    if (!silent) this._evt('world', { index: w, name: WORLDS[w].name });
  }

  /** The runner took hold of a vine: points for the catch, a golden vine pays extra, and the combo chain grows. */
  _vineGrab(vine, info) {
    const p = this.player.position;
    const dbl = this.fx.double > 0 ? 2 : 1;
    let pts = 0;
    if (info.fresh) {
      this.stats.vines++;
      this._bumpChain(info.gem ? 5 : info.gold ? 3 : 1);
      pts = (VINES.grabScore + (info.gem ? VINES.gemScore : info.gold ? VINES.goldScore : 0)) * this.mult * dbl;
      this.scoreF += pts;
    }
    const rich = info.gem || info.gold;
    this.particles.burst(p.x, p.y + 1.8, 0, info.gem ? 0x6ff0ff : info.gold ? 0xffd24a : 0xb8e86a, info.gem ? 36 : info.gold ? 26 : 10, 3.2, 0.5, -1, 0.5);
    if (info.gem) this.particles.burst(p.x, p.y + 2.4, 0, 0xffffff, 16, 5, 0.7, -2, 0.7);
    this.cameraRig.kick(info.gem ? 6 : rich ? 4 : 2);
    this.sfx.grab();
    if (info.gem && info.fresh) { this.sfx.gem(); this._evt('vine', { kind: 'gem', points: Math.round(pts) }); }
    else if (info.gold && info.fresh) this._evt('vine', { kind: 'gold', points: Math.round(pts) });
  }

  /** The runner let go: a PERFECT release (tap / swipe inside the glowing window) pays a bonus that grows with the streak. */
  _vineRelease(info) {
    const p = this.player.position;
    this.sfx.release();
    this.cameraRig.kick(info.perfect ? 4 : info.manual ? 2.5 : 1.5);
    this.particles.burst(p.x, p.y + 1.8, 0, info.perfect ? 0xfff0a0 : 0xb8e86a, info.perfect ? 20 : 8, 3.4, 0.5, -2, 0.5);
    if (!info.perfect) {
      if (info.lost >= 2) this._evt('vine', { kind: 'lost', streak: info.lost });
      return;
    }
    this.stats.perfect++;
    this.stats.bestStreak = Math.max(this.stats.bestStreak, info.streak);
    this._bumpChain(2);
    const dbl = this.fx.double > 0 ? 2 : 1;
    const pts = (VINES.perfectScore + Math.min(info.streak, 5) * VINES.streakScore) * this.mult * dbl;
    this.scoreF += pts;
    this.sfx.perfect(info.streak);
    this._evt('vine', { kind: 'perfect', points: Math.round(pts), streak: info.streak });
    if (VINES.streakMarks.includes(info.streak)) {
      // a streak milestone: a fanfare, a burst of light and a bonus that grows with the streak
      const bonus = VINES.streakBonus * info.streak * this.mult * dbl;
      this.scoreF += bonus;
      this.sfx.streak(info.streak);
      this.cameraRig.kick(7);
      this.particles.burst(p.x, p.y + 2, 0, 0xfff0a0, 34, 6.5, 0.9, -2, 0.6);
      this.particles.burst(p.x, p.y + 2, 0, 0x7dffc0, 24, 4.5, 0.8, -1, 0.6);
      this._evt('vine', { kind: 'streak', streak: info.streak, points: Math.round(bonus) });
    }
  }

  /** Per frame while on the vines: a sparkle trail behind the flying runner (gold on a streak) and the crossing progress for the HUD. */
  _vineFx(dt) {
    const c = this.vines.course;
    if (!c.active) { if (this._vineProg >= 0) { this._vineProg = -1; this._evt('vine-progress', -1); } return; }
    if (this.vines.flying) {
      this._trailT -= dt;
      if (this._trailT <= 0) {
        this._trailT = 0.03;
        const p = this.player.position, s = this.vines.streak;
        this.particles.burst(p.x, p.y + 1.2, 0.6, s >= 3 ? 0xffd24a : 0xb8e86a, s >= 5 ? 3 : 2, 1.4, 0.5, -1, 0.15);
      }
    }
    const span = VINES.endScore - VINES.startScore;
    const prog = Math.max(0, Math.min(1, (this.scoreF - VINES.startScore) / span));
    if (Math.abs(prog - this._vineProg) >= 0.01) { this._vineProg = prog; this._evt('vine-progress', prog); }
  }

  /** Safety net: the scripted flights cannot miss, but if the runner ever ends up below the chasm edge a vine catches them (shield or not). */
  _vineFall(kind) {
    if (this.state !== 'running') return;
    if (this.vines.rescue(this)) { this.sfx.grab(); return; }
    this._die();
  }

  /** Landed on the exit platform: the route is back. Anything short of 9,000 is topped up. */
  _vineRoute() {
    const bonus = Math.max(0, VINES.endScore - this.scoreF);
    this.scoreF += bonus;
    this.cameraRig.kick(5);
    this.sfx.milestone();
    const perfectBonus = this.stats.perfect * VINES.routePerfect * this.mult * (this.fx.double > 0 ? 2 : 1);
    this.scoreF += perfectBonus;
    this.particles.burst(this.player.position.x, 1.2, 0, 0xffe27a, 30, 6, 0.9, -2, 0.6);
    this._evt('route', { bonus: Math.round(bonus + perfectBonus), vines: this.stats.vines, perfect: this.stats.perfect, best: this.stats.bestStreak });
  }

  /**
   * Levels. Every LEVEL.step metres: a level-up (bonus, fanfare, a guaranteed power-up ahead). Some levels open with a
   * special stretch: Coin Rush (3, 6, 9 ...) or Gauntlet (4, 8, 12 ...). The spawner reads `special` to shape its patterns.
   */
  _specialFor(level, into) {
    if (level % LEVEL.rushEvery === 0 && into < LEVEL.rushLength) return 'rush';
    if (level % LEVEL.gauntletEvery === 0 && into < LEVEL.gauntletLength) return 'gauntlet';
    return null;
  }

  _updateLevel() {
    const lvl = 1 + Math.floor(this.distance / LEVEL.step);
    const into = this.distance - (lvl - 1) * LEVEL.step;
    this.levelProg = into / LEVEL.step;
    // never run a special stretch on the vines, or while a portal is opening
    const special = this.vines.busy || this.vines.blocksPatterns(this.distance + 112) || this.portal > 0 ? null : this._specialFor(lvl, into);
    this.special = special;

    if (lvl > this.level) {
      this.level = lvl;
      this.stats.level = lvl;
      const bonus = LEVEL.bonus * lvl;
      this.scoreF += bonus;
      this.spawner.forcePowerup = true;          // a power-up shows up in the next pattern
      this.sfx.milestone();
      this.cameraRig.kick(5);
      const p = this.player.position;
      this.particles.burst(p.x, 1.4, 0, 0xfff0a0, 34, 6, 0.9, -2, 0.6);
      this.particles.burst(p.x, 1.4, 0, 0x7dffc0, 20, 4, 0.8, -1, 0.6);
      const next = this._specialFor(lvl, 0);
      this._evt('level', { level: lvl, title: LEVEL.titles[Math.min(LEVEL.titles.length - 1, lvl - 1)], bonus, special: next });
    }
  }

  _onNear(n) {
    this.stats.near += n;
    this._bumpChain(COMBO.nearBonus * n);
    this.scoreF += SCORE.nearMiss * this.mult * n;
    this.cameraRig.kick(2);
    this.sfx.near();
    this._evt('near', n);
  }

  _shieldSave(obstacle, pos = obstacle.group.position) {
    this.fx.shield = false;
    this.fx.invuln = 1.4;
    this.player.setShield(false);
    this.player.fx.shieldBreak();
    this.player.flicker = 1.4;
    this.stats.shieldSaves++;
    if (obstacle) this.spawner.obstacles.destroy(obstacle);
    const g = pos;
    this.particles.burst(g.x, 1.3, g.z, 0x66ccff, 30, 6, 0.8, -4, 0.6);
    this.particles.burst(g.x, 1.0, g.z, 0xb3a98a, 22, 5, 0.9, -9, 0.4);
    this.cameraRig.shake(0.55);
    this.sfx.shieldBreak();
    this._evt('shield-break');
    this._emitFx(true);
  }

  _die() {
    this.vines.onDeath(this);
    if (this.portal > 0) { this.portal = 0; this._setWorld(this.portalTo); this._evt('portal-end'); }
    this.state = 'dying';
    this.deathTimer = 0;
    this.player.die();
    this.player.fx.reset();
    this.chain = 0; this.mult = 1;
    const p = this.player.position;
    this.particles.burst(p.x, 1.2, 0, 0xff6a3a, 36, 6, 0.8, -5, 0.6);
    this.particles.burst(p.x, 1.0, 0, 0xffd9a0, 18, 4, 0.7, -3, 0.5);
    this.cameraRig.shake(1);
    this.cameraRig.kick(-3);
    this.sfx.crash();
    this._evt('crash');
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this._applyPixelRatio();
    this.camera.aspect = w / h;
    // portrait phones: widen vertical FOV so all three lanes stay visible
    this.cameraRig.baseFov = w / h < 0.8 ? 78 : 62;
    this.camera.updateProjectionMatrix();
    this.lobby.resize(w, h);
    this._frozenDrawn = false;
  }

  _applyPixelRatio() {
    this.renderer.setPixelRatio(this.maxPR * this.resScale);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    // when the device is struggling (battery saver, or auto-quality had to cut the resolution) also drop the runner's outline pass
    // hysteresis: the runner's outline pass turns off below 0.72 and only comes back above 0.9, so it never flickers on / off
    if (this.resScale < 0.72) this._resLite = true;
    else if (this.resScale > 0.9) this._resLite = false;
    this._lite = this.quality === 'low' || !!this._resLite;
    // a struggling device also stops drawing real-time shadows (the soft blob under the runner stays)
    this.env.setShadows(this.quality !== 'low' && !(this.quality === 'auto' && this._resLite));
    this.player.setLite(this._lite);
    this.lobby.setLite(this._lite);
  }

  _onVisibility() {
    if (document.hidden && this.state === 'running') this.togglePause();
  }

  /** FPS counter + automatic resolution scaling ('auto' quality) for devices that struggle. */
  _perf(rawDt) {
    const pf = this._pf;
    pf.frames++;
    pf.time += Math.min(rawDt, 0.25);
    if (pf.time < 1) return;
    const fps = pf.frames / pf.time;
    pf.frames = 0; pf.time = 0;
    if (this.fpsEl && !this.fpsEl.hidden) this.fpsEl.textContent = `${Math.round(fps)} fps`;
    if (this.quality !== 'auto' || document.hidden) return;
    // the first seconds of a run (shaders, portal flash, vines) are not representative: ignore them
    if (this.state !== 'running' || (pf.settle -= 1) > 0) { pf.low = pf.high = 0; return; }
    const now = performance.now();
    // Changing the resolution is visible (the picture softens / sharpens), so it needs a sustained slow period
    // (3 s in a row) to go down and a long sustained fast one (12 s) to go back up, and the up step is small.
    // The old 1-second trigger flip-flopped between two sizes, which looked like the screen pulsing.
    pf.low = fps < 40 ? pf.low + 1 : 0;
    pf.high = fps > 58 ? pf.high + 1 : 0;
    if (pf.low >= 3 && this.resScale > 0.65 && now - pf.lastAdapt > 4000) {
      this.resScale = Math.max(0.65, this.resScale * 0.85);
      pf.lastAdapt = now; pf.low = 0; pf.downs = (pf.downs || 0) + 1;
      this._applyPixelRatio();
    } else if (pf.high >= (pf.downs ? 20 : 12) && this.resScale < 1 && now - pf.lastAdapt > 12000 && (pf.downs || 0) < 3) {
      // once the scaler has had to step down 3 times the device clearly cannot hold full resolution: stop trying to go back up
      this.resScale = Math.min(1, this.resScale * 1.06);
      pf.lastAdapt = now; pf.high = 0;
      this._applyPixelRatio();
    }
  }

  /* ---------------------------- frame ---------------------------- */

  _loop() {
    const raw = this.clock.getDelta();
    this.input.pollGamepad();
    const dt = Math.min(raw, 0.05); // clamp tab-switch spikes
    this._perf(raw);

    if (this.state === 'ready') {
      if (this._warmFrame) {
        // the run scene is drawn once, then the lobby is drawn over it in the same frame: the warm-up frame is never presented
        const done = this._warmFrame;
        this._warmFrame = null;
        try { this.renderer.render(this.scene, this.camera); } catch (err) { console.warn(err); }
        this.renderer.render(this.lobby.scene, this.lobby.camera);
        done();
      }
      this._lobbyFrame(raw);
      return;
    }

    if (this.state === 'paused' || (this.state === 'gameover' && (this._overT += dt) > 1.6)) {
      // nothing moves while paused (or once the game-over tumble has settled): draw the frozen frame once
      // (again after a resize) instead of 60x a second, which saves a lot of battery on the results screen
      if (this._frozenDrawn) return;
      this._frozenDrawn = true;
    } else {
      this._step(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Lobby frame. On a normal device this renders every frame, exactly as before. If rendering turns out to be very
   * expensive (no GPU, software rendering, a very weak phone) it paces itself: it renders less often so the main thread
   * stays free for taps and scrolling, and in 'auto' quality it drops the resolution once, right away, instead of
   * waiting for the slow one-step-per-few-seconds adaptation.
   */
  _lobbyFrame(raw) {
    const L = this._lobby;
    L.acc += raw;
    if (L.acc < L.gap) return;
    const dt = Math.min(L.acc, L.gap > 0 ? 0.25 : 0.05);
    L.acc = 0;
    this.lobby.update(dt);
    const t0 = performance.now();
    this.renderer.render(this.lobby.scene, this.lobby.camera);
    if (++L.n <= 3) return;                           // the first frames include shader compilation: not representative
    const cost = performance.now() - t0;
    L.ema = L.ema ? L.ema * 0.7 + cost * 0.3 : cost;
    L.gap = L.ema <= 14 ? 0 : Math.min(1.5, (L.ema * (L.ema > 100 ? 4 : 3)) / 1000);
    if (L.ema > 45 && this.quality === 'auto' && this.resScale > 0.65) {
      this.resScale = 0.65;
      this._pf.lastAdapt = performance.now();
      this._applyPixelRatio();
      L.ema = 0; L.n = 3;                              // measure again at the new resolution
    }
  }

  _step(dt) {
    const speedRatio = this.speed / RUN.baseSpeed;
    const running = this.state === 'running';
    const dying = this.state === 'dying';
    let travel = 0;
    if (running) {
      // Wild Vines may take over the scrolling (swinging / flying) or end the run (fell, thorn pod)
      const vr = this.vines.update(dt, this);
      this.env.setVinesActive(this.vines.course.active);
      if (this.state !== 'running') travel = 0;
      else travel = vr ? vr.travel : this.speed * dt;
    } else if (dying) { const k = Math.max(0, 1 - this.deathTimer / DEATH_TIME); travel = this.speed * dt * k * k; } // world coasts to a halt

    this.env.update(travel, dt, this.distance, this.camera);
    this.renderer.toneMappingExposure = this.env.exposure;   // lifted at night so the track stays readable

    if (running && this.state === 'running') {
      const fx = this.fx;
      if (fx.magnet > 0) fx.magnet = Math.max(0, fx.magnet - dt);
      if (fx.double > 0) fx.double = Math.max(0, fx.double - dt);
      if (fx.invuln > 0) fx.invuln = Math.max(0, fx.invuln - dt);
      this.player.fx.sync(fx);
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0 && this.chain > 0) {
          this.chain = 0;
          if (this.mult > 1) this._evt('combo-lost');
          this.mult = 1;
        }
      }

      const { hit, near } = this.spawner.update(dt, travel, this.player, {
        speedRatio, speed: this.speed, distance: this.distance, magnet: fx.magnet > 0, ignoreHits: fx.invuln > 0 || this.vines.busy || this.portal > 0,
        special: this.special, level: this.level,
        blockSpawn: this.vines.blocksPatterns(this.distance + 112),
      });
      if (near) this._onNear(near);

      if (hit && this.state === 'running') {
        if (fx.shield) this._shieldSave(hit);
        else this._die();
      }

      if (this.portal > 0) {
        this.portal -= dt;
        if (this.portal <= 0) { this.portal = 0; this._setWorld(this.portalTo); this._evt('portal-end'); }
      }

      if (this.state === 'running') {
        this.scoreF += travel * SCORE.perMetre * (fx.double > 0 ? 2 : 1) * this.vines.scoreMul(this.distance);
        this.distance += travel;
        this.vines.sync(this.distance, dt, this.player);
        this._vineFx(dt);
        this._updateLevel();
        this.speed = Math.min(RUN.maxSpeed, RUN.baseSpeed + this.distance * RUN.speedPerDistance, this.vines.speedCap(this.distance));
        if (this.portal === 0 && !this.vines.blocksPortal()) { const tw = this._targetWorld(); if (tw > this.world) this._beginPortal(tw); }
        while (this.distance >= this.nextMilestone) {
          this.scoreF += SCORE.milestone;
          this._evt('milestone', this.nextMilestone);
          this.sfx.milestone();
          this.cameraRig.kick(3);
          this.nextMilestone += MILESTONE_STEP;
        }
        // running dust
        this._dustT -= dt;
        if (this._dustT <= 0 && this.player.grounded && !this.player.sliding) {
          this._dustT = 0.085;
          this.particles.burst(this.player.position.x, 0.1, 0.35, this.dustColor, 1, 1.4, 0.5, -1, 0.5);
        }
        this._emitScore();
        this._fxAcc += dt;
        this._emitFx();
      }
    } else if (dying) {
      this.deathTimer += dt;
      if (this.deathTimer >= DEATH_TIME) {
        this.state = 'gameover';
        this.stats.distance = Math.floor(this.distance);
        this.stats.score = Math.floor(this.scoreF);
        this._emit('gameover');
      }
    }

    this.player.update(dt, speedRatio);
    this.cameraRig.update(dt, this.player, speedRatio);
    this.env.sky.mesh.position.copy(this.camera.position);   // after the camera moved, so the sky never lags a frame behind
    this.particles.update(dt, travel);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._queueResize);
    window.removeEventListener('orientationchange', this._onOrientation);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    cancelAnimationFrame(this._resizeRaf);
    this.input.dispose();
    this.player.dispose();
    this.spawner.dispose();
    this.vines.dispose();
    this.particles.dispose();
    this.lobby.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
