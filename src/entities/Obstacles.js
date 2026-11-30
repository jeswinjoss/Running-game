import * as THREE from 'three';
import { LANE_WIDTH, PLAYER, SPAWN } from '../core/constants.js';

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
 */
const HALF_DEPTH = 0.55; // collision half-depth along z (obstacle + player body)
const W = LANE_WIDTH - 0.3;

export class ObstaclePool {
  constructor(stoneTexture) {
    this.items = [];
    this.theme = 0;
    this._geometries = [];
    this._materials = [];
    this._buildJungleAssets(stoneTexture);
    this._aurora = null; // built on first use
    for (let i = 0; i < SPAWN.obstaclePoolSize; i++) {
      const item = { group: new THREE.Group(), cache: [null, null], parts: null, type: null, lane: 0, all: false, active: false, resolved: false };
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

    return { barrier, beam, blocker };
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

    return { barrier, beam, blocker, wave };
  }

  /* ------------------------------ pool ------------------------------ */

  _mount(item) {
    if (!item.cache[this.theme]) item.cache[this.theme] = this.theme === 0 ? this._jungleParts() : this._auroraParts();
    item.group.clear();
    item.parts = item.cache[this.theme];
    for (const k in item.parts) item.group.add(item.parts[k]);
  }

  /** Switch every instance to another world's look (0 = jungle, 1 = aurora). Active obstacles are cleared. */
  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    for (const item of this.items) {
      item.active = false;
      item.group.visible = false;
      this._mount(item);
    }
  }

  spawn(type, lane, z) {
    const it = this.items.find((o) => !o.active);
    if (!it) return null;
    it.all = type === 'wave';
    it.group.position.set(it.all ? 0 : lane * LANE_WIDTH, 0, z);
    it.group.visible = true;
    for (const k in it.parts) it.parts[k].visible = k === type;
    it.type = type;
    it.lane = lane;
    it.active = true;
    it.resolved = false;
    return it;
  }

  addTo(scene) { this.items.forEach((o) => scene.add(o.group)); }

  _isSafe(o, player) {
    if (o.type === 'barrier' || o.type === 'wave') return player.height > PLAYER.jumpClearHeight;
    if (o.type === 'beam') return player.sliding && player.grounded;
    return false; // blockers have no safe action in their lane
  }

  /**
   * Advance all active obstacles with a swept overlap test (previous z -> current z), so a slow frame can
   * never tunnel through one. Returns { hit, near }: the obstacle that hit the player this frame (or null)
   * and how many jump/slide obstacles were cleanly passed (a "close call").
   */
  update(distance, player, ignoreHits = false) {
    let hit = null, near = 0;
    for (const o of this.items) {
      if (!o.active) continue;
      const prevZ = o.group.position.z;
      const z = prevZ + distance;
      o.group.position.z = z;

      if (!o.resolved && (o.all || o.lane === player.lane)) {
        if (z > -HALF_DEPTH && prevZ < HALF_DEPTH) {
          if (!this._isSafe(o, player)) {
            o.resolved = true;               // (also while invulnerable, so it is never counted as a "close call")
            if (!ignoreHits) hit = o;
          }
        } else if (z >= HALF_DEPTH) {
          o.resolved = true;
          if (o.type !== 'blocker') near++;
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
