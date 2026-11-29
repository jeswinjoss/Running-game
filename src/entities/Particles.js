import * as THREE from 'three';

/**
 * One pooled Points object for all short-lived effects (coin sparkles, dust, crash debris).
 * No allocation after construction. Fade is done by darkening the vertex colour under additive blending.
 */
export class ParticleSystem {
  constructor(scene, texture, max = 240, size = 0.4) {
    this.max = max;
    this.cursor = 0;
    this.alive = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.base = new Float32Array(max * 3); // colour at birth
    this.grav = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.material = new THREE.PointsMaterial({
      map: texture, size, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  /** Emit `count` particles from (x,y,z) with random velocity of magnitude ~speed. */
  burst(x, y, z, color, count = 12, speed = 4, life = 0.6, gravity = -6, upBias = 0.5) {
    this._c.set(color);
    this.alive = 1;   // wake the update loop
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const k = i * 3;
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.35 + Math.random() * 0.65);
      this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
      this.vel[k] = Math.cos(a) * r * s;
      this.vel[k + 1] = (Math.abs(u) * upBias + Math.random() * 0.4) * s;
      this.vel[k + 2] = Math.sin(a) * r * s;
      const shade = 0.7 + Math.random() * 0.3;
      this.base[k] = this._c.r * shade; this.base[k + 1] = this._c.g * shade; this.base[k + 2] = this._c.b * shade;
      this.life[i] = this.maxLife[i] = life * (0.6 + Math.random() * 0.6);
      this.grav[i] = gravity;
    }
  }

  /** `scroll` moves every particle with the world so effects stay anchored to the track. */
  update(dt, scroll = 0) {
    if (!this.alive) return;   // idle: skip the whole loop
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const l = this.life[i];
      if (l <= 0) continue;
      alive++;
      const k = i * 3;
      this.life[i] = l - dt;
      if (this.life[i] <= 0) {
        this.pos[k + 1] = -999;
        this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
        continue;
      }
      this.vel[k + 1] += this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt + scroll;
      const f = this.life[i] / this.maxLife[i];
      this.col[k] = this.base[k] * f; this.col[k + 1] = this.base[k + 1] * f; this.col[k + 2] = this.base[k + 2] * f;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.alive = alive;
  }

  clear() {
    this.life.fill(0);
    for (let i = 0; i < this.max; i++) { this.pos[i * 3 + 1] = -999; this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.alive = 0;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
