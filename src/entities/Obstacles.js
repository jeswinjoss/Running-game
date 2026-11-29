import * as THREE from 'three';
import { LANE_WIDTH, PLAYER, SPAWN } from '../core/constants.js';

/**
 * A fixed pool of obstacle instances. Each instance carries all three visual
 * variants as children and simply toggles their visibility on spawn, so
 * recycling never allocates geometry or materials.
 *
 * Types (each has a glow colour so the player can read it at speed):
 *  - 'barrier' (amber): low wall. Clear it by jumping.
 *  - 'beam'    (cyan):  overhead lintel. Pass under it by sliding.
 *  - 'blocker' (red):   full-height wall across one lane. Change lanes.
 */
const HALF_DEPTH = 0.55; // collision half-depth along z (obstacle + player body)

export class ObstaclePool {
  constructor(stoneTexture) {
    this.items = [];
    this._geometries = [];
    this._materials = [];
    this._buildSharedAssets(stoneTexture);
    for (let i = 0; i < SPAWN.obstaclePoolSize; i++) this.items.push(this._create());
  }

  _g(geom) { this._geometries.push(geom); return geom; }
  _m(opts) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, ...opts });
    this._materials.push(mat);
    return mat;
  }

  _buildSharedAssets(stoneTexture) {
    const W = LANE_WIDTH - 0.3;
    this.geo = {
      barrier: this._g(new THREE.BoxGeometry(W, 0.78, 0.7)),
      cap: this._g(new THREE.BoxGeometry(W + 0.1, 0.12, 0.78)),
      rune: this._g(new THREE.BoxGeometry(W * 0.55, 0.09, 0.03)),
      post: this._g(new THREE.BoxGeometry(0.34, 2.05, 0.55)),
      lintel: this._g(new THREE.BoxGeometry(W + 0.1, 0.5, 0.65)),
      vine: this._g(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 5)),
      blocker: this._g(new THREE.BoxGeometry(W + 0.1, 3.1, 0.72)),
      blockRuneV: this._g(new THREE.BoxGeometry(0.12, 1.9, 0.03)),
      blockRuneH: this._g(new THREE.BoxGeometry(0.8, 0.12, 0.03)),
      rubble: this._g(new THREE.DodecahedronGeometry(0.16, 0)),
    };
    const glow = (c, i = 1.4) => this._m({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });
    this.mat = {
      stone: this._m({ color: 0xa39b84, map: stoneTexture, flatShading: false }),
      dark: this._m({ color: 0x6f6853, map: stoneTexture }),
      moss: this._m({ color: 0x5e7a3a }),
      vine: this._m({ color: 0x2f6a34 }),
      amber: glow(0xffb43c),
      cyan: glow(0x4fe3ff),
      red: glow(0xff4a3a, 1.8),
    };
  }

  _create() {
    const { geo, mat } = this;
    const group = new THREE.Group();
    const mesh = (g, m, x, y, z, shadow = true) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = shadow;
      return o;
    };
    const W = LANE_WIDTH - 0.3;

    // --- low barrier ---
    const barrier = new THREE.Group();
    barrier.add(mesh(geo.barrier, mat.stone, 0, 0.39, 0));
    barrier.add(mesh(geo.cap, mat.moss, 0, 0.82, 0));
    barrier.add(mesh(geo.rune, mat.amber, 0, 0.42, 0.37, false));
    barrier.add(mesh(geo.rubble, mat.dark, -W * 0.42, 0.1, 0.45));
    barrier.add(mesh(geo.rubble, mat.dark, W * 0.38, 0.1, 0.5));

    // --- overhead beam ---
    const beam = new THREE.Group();
    const px = (W + 0.1) / 2 - 0.17;
    beam.add(mesh(geo.post, mat.stone, -px, 1.02, 0));
    beam.add(mesh(geo.post, mat.stone, px, 1.02, 0));
    beam.add(mesh(geo.lintel, mat.dark, 0, 2.15, 0));
    beam.add(mesh(geo.cap, mat.moss, 0, 2.46, 0));
    beam.add(mesh(geo.rune, mat.cyan, 0, 2.15, 0.34, false));
    for (const x of [-0.55, -0.1, 0.45]) beam.add(mesh(geo.vine, mat.vine, x, 1.85, 0.2, false));

    // --- full blocker ---
    const blocker = new THREE.Group();
    blocker.add(mesh(geo.blocker, mat.stone, 0, 1.55, 0));
    blocker.add(mesh(geo.cap, mat.moss, 0, 3.14, 0));
    blocker.add(mesh(geo.blockRuneV, mat.red, 0, 1.6, 0.37, false));
    blocker.add(mesh(geo.blockRuneH, mat.red, 0, 2.2, 0.37, false));
    blocker.add(mesh(geo.blockRuneH, mat.red, 0, 1.0, 0.37, false));

    group.add(barrier, beam, blocker);
    group.visible = false;
    return { group, parts: { barrier, beam, blocker }, type: null, lane: 0, active: false, resolved: false };
  }

  spawn(type, lane, z) {
    const it = this.items.find((o) => !o.active);
    if (!it) return null;
    it.group.position.set(lane * LANE_WIDTH, 0, z);
    it.group.visible = true;
    it.parts.barrier.visible = type === 'barrier';
    it.parts.beam.visible = type === 'beam';
    it.parts.blocker.visible = type === 'blocker';
    it.type = type;
    it.lane = lane;
    it.active = true;
    it.resolved = false;
    return it;
  }

  addTo(scene) { this.items.forEach((o) => scene.add(o.group)); }

  _isSafe(o, player) {
    if (o.type === 'barrier') return player.height > PLAYER.jumpClearHeight;
    if (o.type === 'beam') return player.sliding && player.grounded;
    return false; // blockers have no safe action in their lane
  }

  /**
   * Advance all active obstacles.
   * Uses a swept overlap test (previous z -> current z), so a slow frame can never tunnel through an obstacle.
   * Returns { hit, near }: the obstacle that hit the player this frame (or null), and the number of
   * low barriers / beams the player cleanly passed (a "close call").
   */
  update(distance, player, ignoreHits = false) {
    let hit = null, near = 0;
    for (const o of this.items) {
      if (!o.active) continue;
      const prevZ = o.group.position.z;
      const z = prevZ + distance;
      o.group.position.z = z;

      if (!o.resolved && o.lane === player.lane) {
        if (z > -HALF_DEPTH && prevZ < HALF_DEPTH) {
          // overlapping the player this frame
          if (!this._isSafe(o, player) && !ignoreHits) { hit = o; o.resolved = true; }
        } else if (z >= HALF_DEPTH) {
          // slid / jumped past without touching it
          o.resolved = true;
          if (o.type !== 'blocker') near++;
        }
      }
      if (z > SPAWN.recycleZ) { o.active = false; o.group.visible = false; }
    }
    return { hit, near };
  }

  /** Remove an obstacle (used when a Shield smashes through it). */
  destroy(o) { o.active = false; o.group.visible = false; }

  reset() {
    for (const o of this.items) { o.active = false; o.group.visible = false; }
  }

  dispose() {
    this._geometries.forEach((g) => g.dispose());
    this._materials.forEach((m) => m.dispose());
  }
}
