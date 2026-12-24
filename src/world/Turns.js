import * as THREE from 'three';
import { TRACK, SPAWN, TURN } from '../core/constants.js';

/** Hard 90 degree corners. One reusable corner (built facing right, mirrored for left), hidden when idle. */
export class Turns {
  constructor(scene, texture) {
    const W = TRACK.pathWidth, box = new THREE.BoxGeometry(1, 1, 1);
    const stone = new THREE.MeshLambertMaterial({ map: texture, color: 0xb59a74 });
    const floor = new THREE.MeshLambertMaterial({ map: texture, color: 0x8d7a5c });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffc23a });
    this.group = new THREE.Group();
    const add = (mat, sx, sy, sz, x, y, z, rz = 0) => {
      const m = new THREE.Mesh(box, mat);
      m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.z = rz;
      this.group.add(m);
    };
    add(stone, W + 36, 7, 1.2, 12, 3.5, -W / 2 - 0.6);       // end wall
    add(stone, 1.2, 3, W, -W / 2 - 0.6, 1.5, 0);             // closed side
    add(floor, 30, 0.1, W, W / 2 + 15, 0, 0);                // side path
    add(stone, 30, 1.2, 0.6, W / 2 + 15, 0.6, W / 2 + 0.3);  // its parapet
    for (let i = 0; i < 3; i++) {                            // chevrons pointing the way
      const x = -2.2 + i * 2.2;
      add(glow, 1.5, 0.35, 0.1, x, 3.55, -W / 2 + 0.05, -0.75);
      add(glow, 1.5, 0.35, 0.1, x, 2.55, -W / 2 + 0.05, 0.75);
    }
    this.group.visible = false;
    scene.add(this.group);
    this._materials = [stone, floor, glow];
    this._box = box;
    this.reset();
  }

  reset() {
    this.group.visible = false;
    this.phase = 'idle';   // idle -> clearing (spawns stop) -> corner
    this.dir = 0;
    this.queued = false;
    this.called = false;
    this.wait = 0;         // metres until the next step
  }

  /** A left (-1) / right (1) press. True if the corner consumed it. */
  press(dir) {
    if (this.phase !== 'corner' || this.group.position.z < -TURN.window || dir !== this.dir) return false;
    this.queued = true;
    return true;
  }

  /** Returns null, 'call' (show the prompt), 'turn' or 'miss'. */
  update(travel, active, spawner) {
    if (this.phase === 'idle') {
      if (!active) return null;
      this.wait -= travel;
      if (this.wait <= 0) { this.phase = 'clearing'; this.wait = TURN.clear; }
      return null;
    }
    spawner.distanceToNext = 999;
    if (this.phase === 'clearing') {
      this.wait -= travel;
      if (this.wait <= 0) {
        this.phase = 'corner';
        this.dir = Math.random() < 0.5 ? -1 : 1;
        this.group.scale.x = this.dir;
        this.group.position.z = SPAWN.farZ;
        this.group.visible = true;
      }
      return null;
    }
    const z = (this.group.position.z += travel);
    if (z >= -1.5 && this.queued) return 'turn';
    if (z >= 1) return 'miss';
    if (!this.called && z > -40) { this.called = true; return 'call'; }
    return null;
  }

  /** The corner has been taken: put it away and schedule the next one. */
  finish(spawner) {
    this.reset();
    this.wait = TURN.minGap + Math.random() * TURN.extraGap;
    spawner.clearAhead();
    spawner.distanceToNext = 25;
  }

  dispose() { this._box.dispose(); this._materials.forEach((m) => m.dispose()); }
}
