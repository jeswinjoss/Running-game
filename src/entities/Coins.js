import * as THREE from 'three';
import { SPAWN, POWERUP } from '../core/constants.js';

/**
 * Coin pickups drawn with ONE InstancedMesh (a single draw call for the whole pool).
 * Pickup uses the player's real x and a vertical check, so arcs over barriers can only be
 * grabbed in the air, and the Magnet power-up can pull coins in from neighbouring lanes.
 */
export class CoinPool {
  constructor() {
    const n = SPAWN.coinPoolSize;
    this.count = n;
    this._geometry = new THREE.CylinderGeometry(0.34, 0.34, 0.09, 20);
    this._geometry.rotateX(Math.PI / 2); // face the camera
    this._material = new THREE.MeshStandardMaterial({
      color: 0xf6c542, emissive: 0x7a4a00, emissiveIntensity: 0.55, roughness: 0.28, metalness: 0.75,
    });
    this.mesh = new THREE.InstancedMesh(this._geometry, this._material, n);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.active = new Uint8Array(n);
    this._dummy = new THREE.Object3D();
    this._hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    this.onCollect = null; // (x, y, z) => void
    this.time = 0;
    this.reset();
  }

  /** 0: gold coins, 1: glowing star shards (Aurora Realm), 2: old royal gold (Ancient Kingdom). */
  setTheme(w) {
    this._material.color.set(w === 2 ? 0xffc83a : w ? 0x9ff0ff : 0xf6c542);   // kingdom: richer old-gold treasure
    this._material.emissive.set(w === 2 ? 0xa06a00 : w ? 0x2a4aa8 : 0x7a4a00);
    this._material.emissiveIntensity = w === 2 ? 0.8 : w ? 0.9 : 0.55;
  }

  spawn(x, y, z) {
    for (let i = 0; i < this.count; i++) {
      if (this.active[i]) continue;
      this.x[i] = x; this.y[i] = y; this.z[i] = z;
      this.spin[i] = Math.random() * 6.28;
      this.active[i] = 1;
      return i;
    }
    return -1;
  }

  addTo(scene) { scene.add(this.mesh); }

  /** Advance coins; returns how many were collected this frame. */
  update(dt, distance, player, magnet = false) {
    this.time += dt;
    const px = player.position.x, py = player.position.y;
    const top = py + (player.sliding ? 0.95 : 2.45);
    let collected = 0;
    const d = this._dummy;

    for (let i = 0; i < this.count; i++) {
      if (!this.active[i]) continue;
      const prevZ = this.z[i];
      this.z[i] += distance;

      // magnet: ease coins towards the player once they are close enough ahead
      if (magnet && this.z[i] > -POWERUP.magnetRange * 1.6 && this.z[i] < 1) {
        const k = 1 - Math.exp(-7 * dt);
        this.x[i] += (px - this.x[i]) * k;
        this.y[i] += (py + 1.1 - this.y[i]) * k;
      }

      const z = this.z[i];
      const reach = magnet ? 1.3 : 0.95;
      const near = Math.abs(this.x[i] - px) < reach && this.y[i] > py - 0.35 && this.y[i] < top;
      if (near && z > -0.85 && prevZ < 0.85) {
        this.active[i] = 0;
        collected++;
        this.mesh.setMatrixAt(i, this._hidden);
        this.onCollect?.(this.x[i], this.y[i], z);
        continue;
      }
      if (z > SPAWN.recycleZ) {
        this.active[i] = 0;
        this.mesh.setMatrixAt(i, this._hidden);
        continue;
      }
      d.position.set(this.x[i], this.y[i] + Math.sin(this.time * 3 + this.spin[i]) * 0.06, z);
      d.rotation.set(0, this.time * 4 + this.spin[i], 0);
      const grow = Math.min(1, (z - SPAWN.farZ) / 10);   // coins scale in over their first 10 m instead of popping into view
      d.scale.setScalar(grow > 0 ? grow : 0.001);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    return collected;
  }

  reset() {
    this.active.fill(0);
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, this._hidden);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this._geometry.dispose(); this._material.dispose(); this.mesh.dispose(); }
}
