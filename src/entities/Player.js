import * as THREE from 'three';
import { Character } from './Character.js';
import { LANE_WIDTH, PLAYER } from '../core/constants.js';

/**
 * Player controller: lane switching, jump / slide physics, input buffering and the
 * visual shield. The player stays at z = 0 while the world scrolls past.
 * All presentation is delegated to Character.
 */
export class Player {
  constructor(skin) {
    this.group = new THREE.Group();            // world position (lane x, jump height y)
    this.character = new Character(skin);
    this.group.add(this.character.root);

    // shield bubble (hidden until a Shield power-up is collected)
    this._shieldGeo = new THREE.SphereGeometry(1.55, 22, 16);
    this._shieldMat = new THREE.MeshBasicMaterial({
      color: 0x66ccff, transparent: true, opacity: 0.22, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false,
    });
    this.shieldMesh = new THREE.Mesh(this._shieldGeo, this._shieldMat);
    this.shieldMesh.position.y = 1.3;
    this.shieldMesh.visible = false;
    this.group.add(this.shieldMesh);

    // optional hooks set by Game (sfx / particles)
    this.onJump = null;
    this.onLand = null;
    this.onSlide = null;
    this.onLane = null;

    this.time = 0;
    this._ctx = { speed: 1, lateral: 0, vy: 0 };
    this.reset();
  }

  setSkin(skin) { this.character.setSkin(skin); }

  /** Cheaper rendering for slow devices: drops the runner's outline pass. */
  setLite(on) { this.character.setOutlines(!on); }

  get position() { return this.group.position; }
  get height() { return this.group.position.y; }

  /** Back to a clean standing state (used on every new run). Fixes stale vy / slide timers between runs. */
  reset() {
    this.group.position.set(0, 0, 0);
    this.lane = 0;
    this.targetX = 0;
    this.vy = 0;
    this.grounded = true;
    this.sliding = false;
    this.slideTimer = 0;
    this.jumpBuf = 0;
    this.slideBuf = 0;
    this.running = false;
    this.dead = false;
    this.flicker = 0;
    this._lateral = 0;
    this.setShield(false);
    this.character.root.visible = true;
    this.character.setMode('idle');
  }

  start() {
    this.running = true;
    this.character.setMode('run');
  }

  die() {
    this.dead = true;
    this.running = false;
    this.sliding = false;
    this.character.setMode('dead');
  }

  setShield(on) { this.shieldMesh.visible = on; }

  moveLeft() { if (this.dead) return; if (this.lane > -1) { this.lane--; this.targetX = this.lane * LANE_WIDTH; this.onLane?.(); } }
  moveRight() { if (this.dead) return; if (this.lane < 1) { this.lane++; this.targetX = this.lane * LANE_WIDTH; this.onLane?.(); } }

  jump() {
    if (this.dead) return;
    if (!this.grounded) { this.jumpBuf = PLAYER.jumpBuffer; return; }   // buffered: fires on landing
    this.vy = PLAYER.jumpVelocity;
    this.grounded = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.onJump?.();
  }

  slide() {
    if (this.dead) return;
    if (!this.grounded) {
      this.vy = Math.min(this.vy, PLAYER.fastFallVelocity);   // fast-fall
      this.slideBuf = PLAYER.slideBuffer;                      // and slide as soon as we touch down
      return;
    }
    this._beginSlide();
  }

  _beginSlide() {
    if (!this.sliding) this.onSlide?.();
    this.sliding = true;
    this.slideTimer = PLAYER.slideDuration;
  }

  update(dt, speedRatio = 1) {
    this.time += dt;
    const g = this.group;

    if (!this.dead) {
      // exponential smoothing = frame-rate independent lane switching
      const prevX = g.position.x;
      g.position.x += (this.targetX - g.position.x) * (1 - Math.exp(-PLAYER.laneLerp * dt));
      this._lateral = (g.position.x - prevX) / Math.max(dt, 1e-4);

      if (!this.grounded) {
        this.vy -= PLAYER.gravity * dt;
        g.position.y += this.vy * dt;
        if (g.position.y <= 0) {
          g.position.y = 0; this.vy = 0; this.grounded = true;
          this.onLand?.();
          if (this.slideBuf > 0) { this._beginSlide(); this.slideBuf = 0; }
          if (this.jumpBuf > 0) { this.jumpBuf = 0; this.jump(); }
        }
      }
      if (this.jumpBuf > 0) this.jumpBuf -= dt;
      if (this.slideBuf > 0) this.slideBuf -= dt;

      if (this.sliding) {
        this.slideTimer -= dt;
        if (this.slideTimer <= 0) this.sliding = false;
      }
    } else {
      this._lateral *= 0.9;
      if (g.position.y > 0) {            // died in mid-air: keep falling instead of hovering
        this.vy -= PLAYER.gravity * dt;
        g.position.y = Math.max(0, g.position.y + this.vy * dt);
        if (g.position.y === 0) this.vy = 0;
      }
    }

    // pick the pose
    let mode = 'idle';
    if (this.dead) mode = 'dead';
    else if (!this.grounded) mode = 'jump';
    else if (this.sliding) mode = 'slide';
    else if (this.running) mode = 'run';
    this.character.setMode(mode);
    const c = this._ctx;
    c.speed = speedRatio; c.lateral = this._lateral; c.vy = this.vy;
    this.character.update(dt, c);

    // shield pulse + invulnerability flicker
    if (this.shieldMesh.visible) {
      const s = 1 + Math.sin(this.time * 5) * 0.03;
      this.shieldMesh.scale.setScalar(s);
      this._shieldMat.opacity = 0.18 + Math.sin(this.time * 3) * 0.05;
    }
    if (this.flicker > 0) {
      this.flicker -= dt;
      this.character.root.visible = Math.floor(this.time * 18) % 2 === 0 || this.flicker <= 0;
    } else if (!this.character.root.visible) {
      this.character.root.visible = true;
    }
  }

  dispose() {
    this.character.dispose();
    this._shieldGeo.dispose();
    this._shieldMat.dispose();
  }
}
