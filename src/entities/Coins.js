import * as THREE from 'three';
import { LANE_WIDTH, SPAWN } from '../core/constants.js';

/** A fixed pool of spinning coin pickups. */
export class CoinPool {
  constructor() {
    this.items = [];
    this._geometry = new THREE.TorusGeometry(0.32, 0.13, 8, 16);
    this._material = new THREE.MeshStandardMaterial({
      color: 0xf0c348, emissive: 0x4a3200, emissiveIntensity: 0.4, roughness: 0.35, metalness: 0.6,
    });
    for (let i = 0; i < SPAWN.coinPoolSize; i++) this.items.push(this._create());
  }

  _create() {
    const mesh = new THREE.Mesh(this._geometry, this._material);
    mesh.rotation.x = Math.PI / 2;
    mesh.castShadow = true;
    mesh.visible = false;
    return { mesh, lane: 0, active: false, collected: false };
  }

  spawn(lane, z, y = 1.1) {
    const it = this.items.find((c) => !c.active);
    if (!it) return null;
    it.mesh.position.set(lane * LANE_WIDTH, y, z);
    it.mesh.visible = true;
    it.lane = lane;
    it.active = true;
    it.collected = false;
    return it;
  }

  addTo(scene) { this.items.forEach((c) => scene.add(c.mesh)); }

  /** Advance coins; returns how many were collected this frame. */
  update(dt, distance, player) {
    let collected = 0;
    for (const c of this.items) {
      if (!c.active) continue;
      c.mesh.position.z += distance;
      c.mesh.rotation.z += dt * 4;
      const z = c.mesh.position.z;

      if (!c.collected && z > -0.7 && z < 0.7 && c.lane === player.lane) {
        c.collected = true;
        collected++;
        c.active = false;
        c.mesh.visible = false;
      } else if (z > SPAWN.recycleZ) {
        c.active = false;
        c.mesh.visible = false;
      }
    }
    return collected;
  }

  reset() {
    for (const c of this.items) { c.active = false; c.mesh.visible = false; }
  }

  dispose() {
    this._geometry.dispose();
    this._material.dispose();
  }
}
