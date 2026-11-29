import * as THREE from 'three';
import { LANE_WIDTH, SPAWN } from '../core/constants.js';

/**
 * A fixed pool of obstacle instances. Each instance carries all three visual
 * variants as children and simply toggles their visibility on spawn, so
 * recycling never allocates geometry or materials.
 *
 * Types:
 *  - 'barrier': low wall. Safe only while airborne (jump over it).
 *  - 'beam':    overhead beam. Safe only while sliding (go under it).
 *  - 'blocker': full-height wall across one lane. Safe only in another lane.
 */
export class ObstaclePool {
  constructor(shared) {
    this.shared = shared;
    this.items = [];
    this._geometries = [];
    this._materials = [];
    this._buildSharedAssets();
    for (let i = 0; i < SPAWN.obstaclePoolSize; i++) this.items.push(this._create());
  }

  _g(geom) { this._geometries.push(geom); return geom; }
  _m(color) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
    this._materials.push(mat);
    return mat;
  }

  _buildSharedAssets() {
    this.geo = {
      barrier: this._g(new THREE.BoxGeometry(LANE_WIDTH - 0.3, 1.0, 0.6)),
      beam: this._g(new THREE.BoxGeometry(LANE_WIDTH - 0.2, 0.5, 0.55)),
      beamPost: this._g(new THREE.CylinderGeometry(0.12, 0.12, 1.9, 6)),
      blocker: this._g(new THREE.BoxGeometry(LANE_WIDTH - 0.15, 3.1, 0.65)),
    };
    this.mat = {
      barrier: this._m(0x8a6a3f),
      beam: this._m(0x6b4a2d),
      blocker: this._m(0x9b5345),
    };
  }

  _create() {
    const group = new THREE.Group();

    const barrier = new THREE.Mesh(this.geo.barrier, this.mat.barrier);
    barrier.position.y = 0.5;
    barrier.castShadow = true;

    const beamGroup = new THREE.Group();
    const beam = new THREE.Mesh(this.geo.beam, this.mat.beam);
    beam.position.y = 1.9;
    beam.castShadow = true;
    const postL = new THREE.Mesh(this.geo.beamPost, this.mat.beam);
    postL.position.set(-(LANE_WIDTH - 0.2) / 2 + 0.12, 0.95, 0);
    const postR = postL.clone();
    postR.position.x = (LANE_WIDTH - 0.2) / 2 - 0.12;
    beamGroup.add(beam, postL, postR);

    const blocker = new THREE.Mesh(this.geo.blocker, this.mat.blocker);
    blocker.position.y = 1.55;
    blocker.castShadow = true;

    group.add(barrier, beamGroup, blocker);
    group.visible = false;

    return { group, parts: { barrier, beam: beamGroup, blocker }, type: null, lane: 0, active: false, resolved: false };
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

  /** Advance all active obstacles; returns a 'hit' item if one collides this frame, else null. */
  update(distance, player) {
    let hit = null;
    for (const o of this.items) {
      if (!o.active) continue;
      o.group.position.z += distance;
      const z = o.group.position.z;

      if (!o.resolved && z > -0.5 && z < 0.5 && o.lane === player.lane) {
        const safe =
          (o.type === 'barrier' && !player.grounded) ||
          (o.type === 'beam' && player.sliding) ||
          false; // 'blocker' has no safe action while in its lane
        o.resolved = true;
        if (!safe) hit = o;
      }
      if (z > SPAWN.recycleZ) {
        o.active = false;
        o.group.visible = false;
      }
    }
    return hit;
  }

  reset() {
    for (const o of this.items) { o.active = false; o.group.visible = false; }
  }

  dispose() {
    this._geometries.forEach((g) => g.dispose());
    this._materials.forEach((m) => m.dispose());
  }
}
