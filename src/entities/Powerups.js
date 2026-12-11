import * as THREE from 'three';
import { SPAWN } from '../core/constants.js';

export const POWERUP_KINDS = {
  shield: { color: 0x4fc3ff, label: 'Shield' },
  magnet: { color: 0xff5a7a, label: 'Magnet' },
  double: { color: 0xffd24a, label: '2x Score' },
  treasure: { color: 0xffb020, label: 'Ancient relic! +500' },   // Ancient Kingdom only (never in the random power-up roll)
};

/** Floating gems the player can grab. At most a few exist at once. */
export class PowerupPool {
  constructor(glowTexture) {
    this.items = [];
    this._geo = new THREE.OctahedronGeometry(0.5, 0);
    this._ringGeo = new THREE.TorusGeometry(0.78, 0.04, 6, 28);
    this.mats = {};
    for (const [kind, def] of Object.entries(POWERUP_KINDS)) {
      this.mats[kind] = {
        gem: new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.3, flatShading: true }),
        ring: new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
        glow: new THREE.SpriteMaterial({ map: glowTexture, color: def.color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
      };
    }
    for (let i = 0; i < SPAWN.powerupPoolSize; i++) this.items.push(this._create());
    this.onCollect = null; // (kind, x, y, z) => void
    this.time = 0;
  }

  _create() {
    const group = new THREE.Group();
    const gem = new THREE.Mesh(this._geo, this.mats.shield.gem);
    gem.scale.set(0.8, 1.1, 0.8);
    const ring = new THREE.Mesh(this._ringGeo, this.mats.shield.ring);
    const glow = new THREE.Sprite(this.mats.shield.glow);
    glow.scale.setScalar(2.8);
    group.add(gem, ring, glow);
    group.visible = false;
    return { group, gem, ring, glow, kind: null, active: false };
  }

  addTo(scene) { this.items.forEach((p) => scene.add(p.group)); }

  anyActive() { return this.items.some((p) => p.active); }

  spawn(kind, x, z, y = 1.3) {
    const it = this.items.find((p) => !p.active);
    if (!it) return null;
    it.kind = kind;
    it.gem.material = this.mats[kind].gem;
    it.ring.material = this.mats[kind].ring;
    it.glow.material = this.mats[kind].glow;
    it.group.position.set(x, y, z);
    it.spawnZ = z;
    it.group.scale.setScalar(0.001);
    it.group.visible = true;
    it.active = true;
    return it;
  }

  /** Returns nothing; collection is reported through onCollect. */
  update(dt, distance, player) {
    this.time += dt;
    const px = player.position.x, py = player.position.y;
    for (const p of this.items) {
      if (!p.active) continue;
      const prevZ = p.group.position.z;
      p.group.position.z += distance;
      const z = p.group.position.z;
      p.gem.rotation.y += dt * 2.2;
      p.ring.rotation.x = Math.PI / 2 + Math.sin(this.time * 2) * 0.3;
      p.ring.rotation.z += dt * 1.4;
      p.group.position.y = 1.3 + Math.sin(this.time * 2.6 + p.group.position.x) * 0.18;
      p.group.scale.setScalar(Math.max(0.001, Math.min(1, (z - p.spawnZ) / 10)));   // grows in, no pop

      if (Math.abs(p.group.position.x - px) < 1.15 && p.group.position.y > py - 0.5 && p.group.position.y < py + 2.5 && z > -1 && prevZ < 1) {
        p.active = false;
        p.group.visible = false;
        this.onCollect?.(p.kind, p.group.position.x, p.group.position.y, z);
      } else if (z > SPAWN.recycleZ) {
        p.active = false;
        p.group.visible = false;
      }
    }
  }

  reset() { for (const p of this.items) { p.active = false; p.group.visible = false; } }

  dispose() {
    this._geo.dispose(); this._ringGeo.dispose();
    Object.values(this.mats).forEach((m) => { m.gem.dispose(); m.ring.dispose(); m.glow.dispose(); });
  }
}
