import * as THREE from 'three';
import { LANE_WIDTH, PLAYER } from '../core/constants.js';

/**
 * Procedural low-poly explorer. Player stays at z = 0; the world scrolls past.
 * Handles lane switching, jumping, sliding and the run cycle.
 */
const DEFAULT_SKIN = { shirt: 0xc2562c, pants: 0x3b4a63, hat: 0x7a5a33, pack: 0x4f6b3a, skin: 0xe0ac80 };

export class Player {
  constructor(skin = DEFAULT_SKIN) {
    this.group = new THREE.Group();   // world position (lane x, jump height y)
    this.model = new THREE.Group();   // pose group (lean / slide rotation)
    this.group.add(this.model);

    this.lane = 0;
    this.targetX = 0;
    this.vy = 0;
    this.grounded = true;
    this.sliding = false;
    this.slideTimer = 0;
    this.runTime = 0;
    this.running = false;

    this._geometries = [];
    this._materials = [];
    this._build(skin);
  }

  /** Live-recolour without rebuilding geometry. */
  setSkin(skin) {
    this.mats.shirt.color.set(skin.shirt);
    this.mats.pants.color.set(skin.pants);
    this.mats.hat.color.set(skin.hat);
    this.mats.pack.color.set(skin.pack);
    if (skin.skin) this.mats.skin.color.set(skin.skin);
  }

  get position() { return this.group.position; }
  get height() { return this.group.position.y; }

  _mat(color) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
    this._materials.push(m);
    return m;
  }

  _box(w, h, d, mat, y = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    this._geometries.push(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = y;
    mesh.castShadow = true;
    return mesh;
  }

  _build(skinColors) {
    const skin = this._mat(skinColors.skin);
    const shirt = this._mat(skinColors.shirt);
    const pants = this._mat(skinColors.pants);
    const boots = this._mat(0x2b1d14);
    const hatMat = this._mat(skinColors.hat);
    const pack = this._mat(skinColors.pack);
    this.mats = { skin, shirt, pants, hat: hatMat, pack };

    this.model.add(this._box(0.8, 0.95, 0.45, shirt, 1.45));            // torso
    const backpack = this._box(0.6, 0.7, 0.28, pack, 1.5);
    backpack.position.z = 0.36;
    this.model.add(backpack);

    const headG = new THREE.SphereGeometry(0.28, 12, 10);
    const brimG = new THREE.CylinderGeometry(0.46, 0.46, 0.05, 14);
    const crownG = new THREE.CylinderGeometry(0.26, 0.3, 0.2, 12);
    this._geometries.push(headG, brimG, crownG);
    const head = new THREE.Mesh(headG, skin); head.position.y = 2.15;
    const brim = new THREE.Mesh(brimG, hatMat); brim.position.y = 2.3;
    const crown = new THREE.Mesh(crownG, hatMat); crown.position.y = 2.42;
    [head, brim, crown].forEach((m) => { m.castShadow = true; this.model.add(m); });

    // limbs hang from pivots so they swing from shoulder / hip
    const makeLimb = (w, h, d, mat, x, y, tipMat) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.add(this._box(w, h, d, mat, -h / 2));
      pivot.add(this._box(w * 1.05, h * 0.25, d * 1.2, tipMat, -h + h * 0.125));
      this.model.add(pivot);
      return pivot;
    };
    this.armL = makeLimb(0.22, 0.85, 0.24, shirt, -0.54, 1.85, skin);
    this.armR = makeLimb(0.22, 0.85, 0.24, shirt, 0.54, 1.85, skin);
    this.legL = makeLimb(0.3, 0.98, 0.32, pants, -0.2, 0.98, boots);
    this.legR = makeLimb(0.3, 0.98, 0.32, pants, 0.2, 0.98, boots);
  }

  start() { this.running = true; }

  moveLeft() { if (this.lane > -1) { this.lane--; this.targetX = this.lane * LANE_WIDTH; } }
  moveRight() { if (this.lane < 1) { this.lane++; this.targetX = this.lane * LANE_WIDTH; } }

  jump() {
    if (!this.grounded) return;
    this.vy = PLAYER.jumpVelocity;
    this.grounded = false;
    this.sliding = false;
    this.slideTimer = 0;
  }

  slide() {
    if (!this.grounded) this.vy = Math.min(this.vy, PLAYER.fastFallVelocity); // fast-fall
    this.sliding = true;
    this.slideTimer = PLAYER.slideDuration;
  }

  update(dt, speedRatio = 1) {
    const g = this.group;

    // exponential smoothing = frame-rate independent lane switching
    const prevX = g.position.x;
    g.position.x += (this.targetX - g.position.x) * (1 - Math.exp(-PLAYER.laneLerp * dt));
    const lateral = (g.position.x - prevX) / Math.max(dt, 1e-4);

    if (!this.grounded) {
      this.vy -= PLAYER.gravity * dt;
      g.position.y += this.vy * dt;
      if (g.position.y <= 0) { g.position.y = 0; this.vy = 0; this.grounded = true; }
    }

    if (this.sliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0) this.sliding = false;
    }

    this._animate(dt, lateral, speedRatio);
  }

  _animate(dt, lateral, speedRatio) {
    const m = this.model;
    const damp = 1 - Math.exp(-16 * dt);
    const lerp = (a, b) => a + (b - a) * damp;

    if (this.running) this.runTime += dt * 11 * Math.sqrt(speedRatio);
    const s = Math.sin(this.runTime);
    const swing = this.running ? 1 : 0;

    let legAmp = 0.95 * swing, armAmp = 0.8 * swing;
    let legBase = 0, armBase = 0;
    let targetRotX = 0.12 * swing;   // slight forward lean
    let targetY = 0;

    if (!this.grounded) {            // jump: tuck legs, arms up
      legAmp = 0.15; armAmp = 0.1;
      legBase = 0.6; armBase = -2.4;
      targetRotX = 0.05;
    } else if (this.sliding) {       // slide: lean back, legs forward
      legAmp = 0; armAmp = 0;
      legBase = -1.45; armBase = -0.8;
      targetRotX = 1.15;
      targetY = 0.15;
    } else if (this.running) {
      targetY = Math.abs(Math.cos(this.runTime)) * 0.1; // bob
    }

    this.legL.rotation.x = lerp(this.legL.rotation.x, legBase + s * legAmp);
    this.legR.rotation.x = lerp(this.legR.rotation.x, legBase - s * legAmp);
    this.armL.rotation.x = lerp(this.armL.rotation.x, armBase - s * armAmp);
    this.armR.rotation.x = lerp(this.armR.rotation.x, armBase + s * armAmp);

    m.rotation.x = lerp(m.rotation.x, targetRotX);
    m.position.y = lerp(m.position.y, targetY);
    m.rotation.z = lerp(m.rotation.z, THREE.MathUtils.clamp(-lateral * 0.04, -0.45, 0.45)); // bank
    m.rotation.y = lerp(m.rotation.y, THREE.MathUtils.clamp(-lateral * 0.03, -0.4, 0.4));
  }

  dispose() {
    this._geometries.forEach((g) => g.dispose());
    this._materials.forEach((m) => m.dispose());
  }
}
