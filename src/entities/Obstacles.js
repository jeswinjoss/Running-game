import * as THREE from 'three';
import { LANE_WIDTH, PLAYER, SPAWN, TRAP } from '../core/constants.js';

/**
 * A fixed pool of obstacle instances. Each world has its own look for every obstacle type, and the
 * visuals for the active world are (lazily) built and mounted per instance, so recycling never
 * allocates and an inactive world costs nothing per frame.
 *
 * Mechanics are shared by both worlds (and each type has a glow colour so it can be read at speed):
 *  - 'barrier': low obstacle in one lane   -> jump
 *  - 'beam'   : overhead obstacle          -> slide
 *  - 'blocker': full-height wall           -> change lanes
 *  - 'wave'   : (Aurora Realm only) an energy wave across ALL lanes -> jump
 *
 * The Ancient Kingdom adds HIDDEN traps. They look like worn floor until the runner gets close, then
 * wake up (state 1: telegraph, harmless), and finally arm (state 2: dangerous):
 *  - 'fire'   : jets of flame burst out of a floor grate in one lane -> change lanes
 *  - 'spikes' : spikes shoot out of the floor in one lane            -> jump
 *  - 'flood'  : a flood surges across ALL lanes                      -> jump
 *
 * Every world also has the extra traps of TrapSet.js: pit, chasm, sweep (swinging mace), boulder (rolls at you),
 * crusher (rhythmic slam) and, in the Aurora Realm, laser.
 */
import { dressKingdom, tickTrapFx, resetTrapFx } from '../world/TrapFx.js';
import { extraParts, animateExtra, pulseExtra, EXTRA_HALF, EXTRA_ALL, EXTRA_NO_NEAR, ROLL_SPEED, SWEEP } from './TrapSet.js';

const HALF_DEPTH = 0.55; // collision half-depth along z (obstacle + player body)
const W = LANE_WIDTH - 0.3;
const HIDDEN = new Set(['fire', 'spikes', 'flood']);
const RISE_DEPTH = 4.2;   // metres below the floor an obstacle starts at
const RISE_DIST = 16;     // metres it travels while rising
const NO_NEAR = new Set(['blocker', 'fire', ...EXTRA_NO_NEAR]);   // nothing to "clear" in the air, so no close-call bonus
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class ObstaclePool {
  constructor(stoneTexture) {
    this.items = [];
    this.theme = 0;
    this._geometries = [];
    this._materials = [];
    this._buildJungleAssets(stoneTexture);
    this._aurora = null; // built on first use
    this._kingdom = null;
    this.onReveal = null;   // (obstacle) => void  a hidden trap woke up (telegraph begins)
    this.onArm = null;      // (obstacle) => void  a hidden trap became dangerous
    this.onSlam = null;     // (obstacle) => void  a crusher slab just landed close to the runner
    this.time = 0;
    for (let i = 0; i < SPAWN.obstaclePoolSize; i++) {
      const item = {
        group: new THREE.Group(), cache: [null, null, null], parts: null, type: null, lane: 0, all: false, active: false, resolved: false,
        half: HALF_DEPTH, hidden: false, state: 0, stateT: 0,
        ph: 0, on: true, bx: 0, warned: false, slam: false, was: false,
      };
      item.group.visible = false;
      this.items.push(item);
      this._mount(item);
    }
  }

  _g(geom) { this._geometries.push(geom); return geom; }
  _m(M, opts) { const mat = new M(opts); this._materials.push(mat); return mat; }
  _std(opts) { return this._m(THREE.MeshStandardMaterial, { roughness: 0.9, ...opts }); }

  _mesh(g, m, x, y, z, shadow = true, rot) {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    if (rot) o.rotation.set(rot[0], rot[1], rot[2]);
    o.castShadow = shadow;
    return o;
  }

  /* ------------------------------ jungle ------------------------------ */

  _buildJungleAssets(stoneTexture) {
    const g = (x) => this._g(x);
    this.geo = {
      barrier: g(new THREE.BoxGeometry(W, 0.78, 0.7)),
      cap: g(new THREE.BoxGeometry(W + 0.1, 0.12, 0.78)),
      rune: g(new THREE.BoxGeometry(W * 0.55, 0.09, 0.03)),
      post: g(new THREE.BoxGeometry(0.34, 2.05, 0.55)),
      lintel: g(new THREE.BoxGeometry(W + 0.1, 0.5, 0.65)),
      vine: g(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 5)),
      blocker: g(new THREE.BoxGeometry(W + 0.1, 3.1, 0.72)),
      blockRuneV: g(new THREE.BoxGeometry(0.12, 1.9, 0.03)),
      blockRuneH: g(new THREE.BoxGeometry(0.8, 0.12, 0.03)),
      rubble: g(new THREE.DodecahedronGeometry(0.16, 0)),
    };
    const glow = (c, i = 1.4) => this._std({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });
    this.mat = {
      stone: this._std({ color: 0xa39b84, map: stoneTexture }),
      dark: this._std({ color: 0x6f6853, map: stoneTexture }),
      moss: this._std({ color: 0x5e7a3a }),
      vine: this._std({ color: 0x2f6a34 }),
      amber: glow(0xffb43c),
      cyan: glow(0x4fe3ff),
      red: glow(0xff4a3a, 1.8),
    };
  }

  _jungleParts() {
    const { geo, mat } = this;
    const mesh = (...a) => this._mesh(...a);

    const barrier = new THREE.Group();
    barrier.add(mesh(geo.barrier, mat.stone, 0, 0.39, 0));
    barrier.add(mesh(geo.cap, mat.moss, 0, 0.82, 0));
    barrier.add(mesh(geo.rune, mat.amber, 0, 0.42, 0.37, false));
    barrier.add(mesh(geo.rubble, mat.dark, -W * 0.42, 0.1, 0.45));
    barrier.add(mesh(geo.rubble, mat.dark, W * 0.38, 0.1, 0.5));

    const beam = new THREE.Group();
    const px = (W + 0.1) / 2 - 0.17;
    beam.add(mesh(geo.post, mat.stone, -px, 1.02, 0));
    beam.add(mesh(geo.post, mat.stone, px, 1.02, 0));
    beam.add(mesh(geo.lintel, mat.dark, 0, 2.15, 0));
    beam.add(mesh(geo.cap, mat.moss, 0, 2.46, 0));
    beam.add(mesh(geo.rune, mat.cyan, 0, 2.15, 0.34, false));
    for (const x of [-0.55, -0.1, 0.45]) beam.add(mesh(geo.vine, mat.vine, x, 1.85, 0.2, false));

    const blocker = new THREE.Group();
    blocker.add(mesh(geo.blocker, mat.stone, 0, 1.55, 0));
    blocker.add(mesh(geo.cap, mat.moss, 0, 3.14, 0));
    blocker.add(mesh(geo.blockRuneV, mat.red, 0, 1.6, 0.37, false));
    blocker.add(mesh(geo.blockRuneH, mat.red, 0, 2.2, 0.37, false));
    blocker.add(mesh(geo.blockRuneH, mat.red, 0, 1.0, 0.37, false));

    return { barrier, beam, blocker, ...extraParts(this, 0, this.mat.stone, this.mat.dark) };
  }

  /* --------------------------- Aurora Realm --------------------------- */

  _buildAuroraAssets() {
    const g = (x) => this._g(x);
    const geo = {
      shard: g(new THREE.ConeGeometry(0.28, 1, 6)),
      slab: g(new THREE.BoxGeometry(W, 0.18, 0.8)),
      pillar: g(new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6)),
      pylon: g(new THREE.CylinderGeometry(0.22, 0.32, 1.3, 6)),
      cap: g(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 6)),
      bar: g(new THREE.CylinderGeometry(0.09, 0.09, W - 0.5, 10)),
      orb: g(new THREE.SphereGeometry(0.14, 10, 8)),
      field: g(new THREE.PlaneGeometry(W - 0.5, 0.7)),
      mono: g(new THREE.BoxGeometry(W * 0.8, 3.1, 0.6)),
      strip: g(new THREE.BoxGeometry(0.1, 2.0, 0.03)),
      stripH: g(new THREE.BoxGeometry(0.9, 0.1, 0.03)),
      glowBase: g(new THREE.BoxGeometry(W * 0.9, 0.08, 0.7)),
      ribbon: g(new THREE.PlaneGeometry(LANE_WIDTH * 3 + 0.6, 0.9)),
      waveBase: g(new THREE.BoxGeometry(LANE_WIDTH * 3 + 0.4, 0.14, 0.3)),
    };
    const basic = (c, extra = {}) => this._m(THREE.MeshBasicMaterial, { color: c, ...extra });
    const crystal = (c, e) => this._std({ color: c, emissive: e, emissiveIntensity: 1.2, roughness: 0.18, metalness: 0.2, flatShading: true });
    const mat = {
      obsidian: this._std({ color: 0x1d1233, roughness: 0.25, metalness: 0.6, emissive: 0x1a0a30, emissiveIntensity: 0.8 }),
      cyanShard: crystal(0x8affff, 0x1fa6c8),
      pinkShard: crystal(0xffa0e8, 0xb02a90),
      energy: basic(0x7ff5ff),
      magenta: basic(0xff4fd8),
      field: basic(0xff5ae0, { transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      ribbon: basic(0x7ff5ff, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    };
    this._aurora = { geo, mat };
  }

  _auroraParts() {
    if (!this._aurora) this._buildAuroraAssets();
    const { geo, mat } = this._aurora;
    const mesh = (...a) => this._mesh(...a);

    // crystal cluster (jump)
    const barrier = new THREE.Group();
    barrier.add(mesh(geo.slab, mat.obsidian, 0, 0.09, 0));
    [[-0.8, 0.55], [-0.35, 0.9], [0.1, 0.7], [0.55, 0.88], [0.92, 0.5]].forEach(([x, h], i) => {
      const s = this._mesh(geo.shard, i % 2 ? mat.pinkShard : mat.cyanShard, x, h / 2 + 0.12, (i % 2 ? 0.08 : -0.08), true, [0, i, (i - 2) * 0.09]);
      s.scale.set(1.25, h, 1.25);
      barrier.add(s);
    });

    // arcane gateway with an energy bar overhead (slide)
    const beam = new THREE.Group();
    const px = (W - 0.5) / 2;
    for (const s of [-1, 1]) {
      beam.add(mesh(geo.pillar, mat.obsidian, s * px, 1.2, 0));
      beam.add(mesh(geo.cap, mat.energy, s * px, 2.44, 0, false));
      beam.add(mesh(geo.orb, mat.magenta, s * px, 2.15, 0.1, false));
    }
    const bar = this._mesh(geo.bar, mat.energy, 0, 2.15, 0, false, [0, 0, Math.PI / 2]);
    beam.add(bar);
    beam.add(mesh(geo.field, mat.field, 0, 2.15, 0.02, false));

    // void monolith (change lanes)
    const blocker = new THREE.Group();
    blocker.add(mesh(geo.mono, mat.obsidian, 0, 1.55, 0));
    blocker.add(mesh(geo.glowBase, mat.magenta, 0, 0.04, 0, false));
    blocker.add(mesh(geo.strip, mat.magenta, 0, 1.6, 0.31, false));
    blocker.add(mesh(geo.stripH, mat.magenta, 0, 2.3, 0.31, false));
    blocker.add(mesh(geo.stripH, mat.magenta, 0, 0.9, 0.31, false));
    for (const [x, h] of [[-0.5, 1.0], [0.45, 0.75]]) {
      const s = this._mesh(geo.shard, mat.pinkShard, x, 3.1 + h / 2, 0, true);
      s.scale.set(1.5, h, 1.5);
      blocker.add(s);
    }

    // energy wave spanning every lane (jump)
    const wave = new THREE.Group();
    const wx = LANE_WIDTH * 1.5 + 0.2;
    for (const s of [-1, 1]) {
      wave.add(mesh(geo.pylon, mat.obsidian, s * wx, 0.65, 0));
      wave.add(mesh(geo.cap, mat.energy, s * wx, 1.34, 0, false));
    }
    wave.add(mesh(geo.waveBase, mat.energy, 0, 0.1, 0, false));
    wave.add(mesh(geo.ribbon, mat.ribbon, 0, 0.55, 0, false));
    for (let i = -2; i <= 2; i++) wave.add(mesh(geo.orb, i % 2 ? mat.magenta : mat.energy, i * 1.35, 0.9, 0, false));

    return { barrier, beam, blocker, wave, ...extraParts(this, 1, mat.obsidian, mat.obsidian) };
  }

  /* --------------------------- Ancient Kingdom --------------------------- */

  _buildKingdomAssets() {
    const g = (x) => this._g(x);
    const FW = LANE_WIDTH * 3 + 0.6;   // width of the whole path
    const geo = {
      log: g(new THREE.CylinderGeometry(0.4, 0.46, W, 10)),
      band: g(new THREE.CylinderGeometry(0.48, 0.48, 0.14, 10)),
      stub: g(new THREE.ConeGeometry(0.1, 0.55, 5)),
      post: g(new THREE.BoxGeometry(0.34, 2.6, 0.55)),
      lintel: g(new THREE.BoxGeometry(W + 0.1, 0.5, 0.65)),
      bar: g(new THREE.BoxGeometry(0.07, 0.95, 0.07)),
      tip: g(new THREE.ConeGeometry(0.06, 0.2, 5)),
      rune: g(new THREE.BoxGeometry(W * 0.5, 0.09, 0.03)),
      base: g(new THREE.BoxGeometry(W * 0.8, 0.5, 0.85)),
      body: g(new THREE.CylinderGeometry(0.5, 0.64, 1.9, 8)),
      shoulders: g(new THREE.BoxGeometry(1.45, 0.34, 0.62)),
      head: g(new THREE.BoxGeometry(0.58, 0.62, 0.58)),
      crown: g(new THREE.ConeGeometry(0.4, 0.4, 6)),
      eye: g(new THREE.BoxGeometry(0.13, 0.08, 0.05)),
      spear: g(new THREE.CylinderGeometry(0.04, 0.04, 2.8, 6)),
      spearTip: g(new THREE.ConeGeometry(0.1, 0.34, 6)),
      plate: g(new THREE.BoxGeometry(W - 0.2, 0.08, 1.2)),
      vent: g(new THREE.BoxGeometry(0.5, 0.1, 0.1)),
      hotLine: g(new THREE.BoxGeometry(0.62, 0.035, 0.07)),
      flameOuter: g(new THREE.ConeGeometry(0.4, 2.9, 7)),
      flameInner: g(new THREE.ConeGeometry(0.22, 2.1, 7)),
      hole: g(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 8)),
      trapSpike: g(new THREE.ConeGeometry(0.11, 1.0, 5)),
      damp: g(new THREE.BoxGeometry(FW - 0.2, 0.04, 2.8)),
      crack: g(new THREE.BoxGeometry(0.05, 0.035, 2.4)),
      water: g(new THREE.BoxGeometry(FW - 0.1, 1, TRAP.floodHalfDepth * 2)),
      foam: g(new THREE.BoxGeometry(FW - 0.1, 0.16, 0.34)),
    };
    const basic = (c, extra = {}) => this._m(THREE.MeshBasicMaterial, { color: c, ...extra });
    const mat = {
      sand: this._std({ color: 0xb09a70 }),
      dark: this._std({ color: 0x5e5038 }),
      bark: this._std({ color: 0x4e3622, flatShading: true }),
      moss: this._std({ color: 0x55743a }),
      iron: this._std({ color: 0x555b62, metalness: 0.7, roughness: 0.4 }),
      gold: this._std({ color: 0xffc83a, emissive: 0xa06a00, emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.8 }),
      goldGlow: basic(0xffc040),
      redEye: basic(0xff3a2a),
      ember: basic(0x6a2210),
      hot: basic(0xff6a1a),
      fireOuter: basic(0xff6a1a, { transparent: true, opacity: 0.92 }),
      fireInner: basic(0xffe060),
      spikeMetal: this._std({ color: 0xd0d4da, metalness: 0.6, roughness: 0.3, emissive: 0x30343a, emissiveIntensity: 0.4 }),
      damp: this._std({ color: 0x4a5a60, roughness: 0.5 }),
      wet: basic(0x3a98c0),
      water: this._std({ color: 0x2fa8d8, emissive: 0x0a5a8a, emissiveIntensity: 0.6, roughness: 0.15, transparent: true, opacity: 0.8 }),
      foam: basic(0xeafcff),
    };
    this._kingdom = { geo, mat };
  }

  _kingdomParts(stoneTexture) {
    if (!this._kingdom) this._buildKingdomAssets();
    const { geo, mat } = this._kingdom;
    const mesh = (...a) => this._mesh(...a);
    const sand = this.mat.stone;   // carved stone (shared with the jungle, a warm tint)

    // fallen ancient log with a gold band (jump)
    const barrier = new THREE.Group();
    barrier.add(mesh(geo.log, mat.bark, 0, 0.42, 0, true, [0, 0, Math.PI / 2]));
    barrier.add(mesh(geo.band, mat.gold, -0.55, 0.42, 0, false, [0, 0, Math.PI / 2]));
    barrier.add(mesh(geo.band, mat.gold, 0.55, 0.42, 0, false, [0, 0, Math.PI / 2]));
    for (const x of [-0.85, -0.3, 0.35, 0.85]) barrier.add(mesh(geo.stub, mat.iron, x, 0.88, 0.05, true, [0, 0, (x * 0.15)]));
    const mossy = mesh(geo.log, mat.moss, 0.1, 0.78, -0.12, false, [0, 0, Math.PI / 2]);
    mossy.scale.set(0.45, 0.5, 0.45);
    barrier.add(mossy);

    // lowered portcullis gate (slide under it)
    const beam = new THREE.Group();
    const px = (W + 0.1) / 2 - 0.17;
    beam.add(mesh(geo.post, sand, -px, 1.3, 0));
    beam.add(mesh(geo.post, sand, px, 1.3, 0));
    beam.add(mesh(geo.lintel, mat.dark, 0, 2.5, 0));
    beam.add(mesh(geo.rune, mat.goldGlow, 0, 2.5, 0.34, false));
    for (let i = 0; i < 7; i++) {
      const x = -0.84 + i * 0.28;
      beam.add(mesh(geo.bar, mat.iron, x, 1.98, 0, true));
      beam.add(mesh(geo.tip, mat.iron, x, 1.4, 0, false, [Math.PI, 0, 0]));
    }
    beam.add(mesh(geo.bar, mat.iron, 0, 2.15, 0, false, [0, 0, Math.PI / 2]));
    beam.children[beam.children.length - 1].scale.set(1, 2.2, 1);

    // stone guardian statue with glowing eyes (change lanes)
    const blocker = new THREE.Group();
    blocker.add(mesh(geo.base, mat.dark, 0, 0.25, 0));
    blocker.add(mesh(geo.body, sand, 0, 1.45, 0));
    blocker.add(mesh(geo.shoulders, mat.dark, 0, 2.3, 0));
    blocker.add(mesh(geo.head, sand, 0, 2.78, 0));
    blocker.add(mesh(geo.crown, mat.gold, 0, 3.28, 0, false));
    blocker.add(mesh(geo.eye, mat.redEye, -0.14, 2.82, 0.3, false));
    blocker.add(mesh(geo.eye, mat.redEye, 0.14, 2.82, 0.3, false));
    blocker.add(mesh(geo.spear, mat.iron, 0.72, 1.5, 0.1, true));
    blocker.add(mesh(geo.spearTip, mat.gold, 0.72, 3.05, 0.1, false));

    // ---- hidden: fire jets from a floor grate ----
    const fire = new THREE.Group();
    const fPlate = mesh(geo.plate, mat.dark, 0, 0.04, 0, false);
    fire.add(fPlate);
    for (const x of [-0.7, 0, 0.7]) fire.add(mesh(geo.vent, mat.ember, x, 0.09, 0, false));
    const hot = new THREE.Group();
    for (const x of [-0.7, 0, 0.7]) hot.add(mesh(geo.hotLine, mat.hot, x, 0.11, 0.18, false), mesh(geo.hotLine, mat.hot, x, 0.11, -0.18, false));
    const flames = new THREE.Group();
    [-0.7, 0, 0.7].forEach((x, i) => {
      const o = mesh(geo.flameOuter, mat.fireOuter, x, 1.45, 0, false);
      const n = mesh(geo.flameInner, mat.fireInner, x, 1.05, 0, false);
      flames.add(o, n);
    });
    fire.add(hot, flames);
    fire.userData = { plate: fPlate, hot, flames };

    // ---- hidden: spike trap ----
    const spikes = new THREE.Group();
    const sPlate = mesh(geo.plate, mat.dark, 0, 0.04, 0, false);
    spikes.add(sPlate);
    const sp = new THREE.Group();
    sp.position.y = 0.06;
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      spikes.add(mesh(geo.hole, mat.ember, ix * 0.62, 0.09, iz * 0.34, false));
      const c = mesh(geo.trapSpike, mat.spikeMetal, ix * 0.62, 0.5, iz * 0.34, true);
      c.userData.base = 0.5;
      sp.add(c);
    }
    spikes.add(sp);
    spikes.userData = { plate: sPlate, spikes: sp };

    // ---- hidden: flood ----
    const flood = new THREE.Group();
    flood.add(mesh(geo.damp, mat.damp, 0, 0.03, 0, false));
    for (const x of [-3.1, -1.2, 0.9, 2.9]) flood.add(mesh(geo.crack, mat.wet, x, 0.06, 0, false));
    const water = mesh(geo.water, mat.water, 0, 0.5, 0, false);
    water.scale.y = 0.001;
    const foam = mesh(geo.foam, mat.foam, 0, 0.1, TRAP.floodHalfDepth - 0.1, false);
    foam.visible = false;
    flood.add(water, foam);
    flood.userData = { water, foam };

    const parts = { barrier, beam, blocker, fire, spikes, flood };
    dressKingdom(this, parts);
    Object.assign(parts, extraParts(this, 2, sand, mat.dark));   // after dressing: no scattered masonry around these
    return parts;
  }

  /** Put a hidden trap back into its disguised, dormant look. */
  _resetHidden(o) {
    const u = o.parts[o.type]?.userData;
    if (!u) return;
    resetTrapFx(u);
    if (u.hot) u.hot.visible = false;
    if (u.flames) u.flames.visible = false;
    if (u.plate) u.plate.position.x = 0;
    if (u.spikes) u.spikes.children.forEach((c) => { c.scale.y = 0.001; c.position.y = 0; });
    if (u.water) { u.water.scale.y = 0.001; u.water.position.y = 0.03; u.foam.visible = false; }
  }

  /** Per-frame look of a trap that has woken up (telegraph) or is armed. Only moves meshes: no allocation. */
  _animateHidden(o) {
    const u = o.parts[o.type].userData;
    const t = o.stateT, T = TRAP.telegraph, clock = this.time;
    if (o.type === 'fire') {
      if (o.state === 1) {
        u.hot.visible = Math.floor(t * 16) % 2 === 0;
        u.plate.position.x = Math.sin(t * 70) * 0.025;
      } else {
        u.plate.position.x = 0;
        u.hot.visible = true;
        u.flames.visible = true;
        const grow = Math.min(1, t / 0.14);
        const ch = u.flames.children;
        for (let i = 0; i < ch.length; i++) {
          const f = 1 + 0.14 * Math.sin(clock * 21 + i * 1.7);
          ch[i].scale.set(f, grow * (0.92 + 0.12 * Math.sin(clock * 17 + i * 2.3)), f);
          ch[i].position.y = (i % 2 ? 1.05 : 1.45) * grow;
        }
      }
    } else if (o.type === 'spikes') {
      if (o.state === 1) u.plate.position.x = Math.sin(t * 80) * 0.03;
      else {
        u.plate.position.x = 0;
        const k = 1 - Math.pow(1 - Math.min(1, t / 0.12), 3);
        for (const c of u.spikes.children) { c.scale.y = Math.max(0.001, k); c.position.y = 0.5 * k - 0.5 + 0.5; }
      }
    } else {   // flood
      if (o.state === 1) {
        const h = 0.04 + 0.16 * (t / T);
        u.water.scale.y = h; u.water.position.y = h / 2 + 0.03;
      } else {
        const h = Math.min(0.95, 0.2 + t * 5) * (1 + 0.03 * Math.sin(clock * 9));
        u.water.scale.y = h; u.water.position.y = h / 2 + 0.03;
        u.foam.visible = true; u.foam.position.y = h + 0.02 + 0.03 * Math.sin(clock * 12);
      }
    }
  }

  /* ------------------------------ pool ------------------------------ */

  _mount(item) {
    if (!item.cache[this.theme]) item.cache[this.theme] = this.theme === 0 ? this._jungleParts() : this.theme === 1 ? this._auroraParts() : this._kingdomParts();
    item.group.clear();
    item.parts = item.cache[this.theme];
    for (const k in item.parts) item.group.add(item.parts[k]);
  }

  /** Switch every instance to another world's look (0 = jungle, 1 = aurora, 2 = kingdom). Active obstacles are cleared. */
  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    for (const item of this.items) {
      item.active = false;
      item.group.visible = false;
      this._mount(item);
    }
  }

  spawn(type, lane, z, opts) {
    const it = this.items.find((o) => !o.active);
    if (!it) return null;
    it.all = type === 'wave' || type === 'flood' || EXTRA_ALL.has(type);
    it.ph = opts?.phase ?? Math.random();
    it.on = true; it.bx = 0; it.warned = false; it.slam = false; it.was = false;
    it.hidden = this.theme === 2 && HIDDEN.has(type);
    it.half = type === 'flood' ? TRAP.floodHalfDepth : EXTRA_HALF[type] ?? HALF_DEPTH;
    it.state = 0; it.stateT = 0;
    it.group.position.set(it.all ? 0 : lane * LANE_WIDTH, -RISE_DEPTH, z);   // starts buried, rises as it comes into view (no pop-in)
    it.spawnZ = z;
    it.group.visible = true;
    for (const k in it.parts) it.parts[k].visible = k === type;
    it.type = type;
    it.lane = lane;
    it.active = true;
    it.resolved = false;
    if (it.hidden) this._resetHidden(it);
    return it;
  }

  addTo(scene) { this.items.forEach((o) => scene.add(o.group)); }

  _isSafe(o, player) {
    if (o.type === 'barrier' || o.type === 'wave' || o.type === 'spikes' || o.type === 'flood' || o.type === 'pit' || o.type === 'chasm' || o.type === 'laser') return player.height > PLAYER.jumpClearHeight;
    if (o.type === 'beam') return player.sliding && player.grounded;
    return false; // blockers have no safe action in their lane
  }

  /** Does this obstacle hurt the runner at the moment it crosses them? (rhythm traps only while they are "on"; the mace by position) */
  _lethal(o, player) {
    if (o.hidden && o.state !== 2) return false;
    if (o.type === 'sweep') return Math.abs(o.bx - player.position.x) < SWEEP.hitHalf;
    if ((o.type === 'crusher' || o.type === 'laser') && !o.on) return false;
    return !this._isSafe(o, player);
  }

  /**
   * Advance all active obstacles with a swept overlap test (previous z -> current z), so a slow frame can
   * never tunnel through one. Returns { hit, near }: the obstacle that hit the player this frame (or null)
   * and how many jump/slide obstacles were cleanly passed (a "close call").
   */
  update(distance, player, ignoreHits = false, dt = 0, speed = 14) {
    let hit = null, near = 0;
    this.time += dt;
    pulseExtra(this, this.time);
    const reveal = clamp(speed * TRAP.revealPerSpeed, TRAP.revealMin, TRAP.revealMax);
    for (const o of this.items) {
      if (!o.active) continue;
      const prevZ = o.group.position.z;
      const z = prevZ + distance + (o.type === 'boulder' ? ROLL_SPEED * dt : 0);   // a boulder rolls faster than the world scrolls
      o.group.position.z = z;
      if (o.group.position.y < 0) {
        const k = clamp((z - o.spawnZ) / RISE_DIST, 0, 1);
        o.group.position.y = -RISE_DEPTH * (1 - k) * (1 - k);   // ease-out: slow at first, settled by the time it is in range
      }

      if (o.hidden) {
        // dormant -> telegraph (harmless) -> armed (dangerous)
        if (o.state === 0) {
          if (-z <= reveal) { o.state = 1; o.stateT = 0; this.onReveal?.(o); }
        } else {
          o.stateT += dt;
          if (o.state === 1 && o.stateT >= TRAP.telegraph) { o.state = 2; o.stateT = 0; this.onArm?.(o); }
        }
        if (o.state > 0) { this._animateHidden(o); tickTrapFx(o, this.time, this.fxOn !== false); }
      }

      if (o.type === 'sweep' || o.type === 'boulder' || o.type === 'crusher' || o.type === 'laser') {
        animateExtra(o, this.time, z - prevZ);
        if (o.type === 'boulder' && !o.warned && z > -58) { o.warned = true; this.onReveal?.(o); }   // rumble: it is coming
        if (o.slam) { o.slam = false; if (z > -34) this.onSlam?.(o); }
      }

      if (this.theme === 2 && o.type === 'blocker') this._kingdom.mat.redEye.color.setRGB(0.75 + 0.25 * Math.sin(this.time * 5), 0.04, 0.02);

      if (!o.resolved && (o.all || o.lane === player.lane)) {
        const H = o.half;
        if (z > -H && prevZ < H) {
          if (this._lethal(o, player)) {
            o.resolved = true;               // (also while invulnerable, so it is never counted as a "close call")
            if (!ignoreHits) hit = o;
          }
        } else if (z >= H) {
          o.resolved = true;
          if (!NO_NEAR.has(o.type)) near++;
        }
      }
      if (z > SPAWN.recycleZ) { o.active = false; o.group.visible = false; }
    }
    return { hit, near };
  }

  destroy(o) { o.active = false; o.group.visible = false; }

  reset() {
    for (const o of this.items) { o.active = false; o.group.visible = false; }
  }

  dispose() {
    this._geometries.forEach((g) => g.dispose());
    this._materials.forEach((m) => m.dispose());
  }
}
