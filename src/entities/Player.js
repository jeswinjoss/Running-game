import * as THREE from 'three';
import { Character } from './Character.js';
import { GlbCharacter } from './GlbCharacter.js';
import { PowerupFx } from './PowerupFx.js';
import { LANE_WIDTH, PLAYER } from '../core/constants.js';

/**
 * Player controller: lane switching, jump / slide physics, input buffering and the
 * visual shield. The player stays at z = 0 while the world scrolls past.
 * All presentation is delegated to Character.
 */
export class Player {
  constructor(skin) {
    this.group = new THREE.Group();            // world position (lane x, jump height y)
    this.character = new Character(skin);      // the built-in procedural runner (always available)
    this.group.add(this.character.root);
    this.glb = null;                            // the real 3D model, created once it has loaded and a model runner is picked
    this.view = this.character;                 // whichever of the two is on screen
    // power-up visuals (shield shell, magnet field, score halo, pickup rings): see PowerupFx.js
    this.fx = new PowerupFx();
    this.group.add(this.fx.group);

    // soft contact shadow: keeps the runner grounded when real shadows are off (Battery saver) and adds depth when they are on
    this._blobTex = makeBlobTexture();
    this._blobMat = new THREE.MeshBasicMaterial({
      map: this._blobTex, color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this._blobGeo = new THREE.PlaneGeometry(1.9, 1.9);
    this.blob = new THREE.Mesh(this._blobGeo, this._blobMat);
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 1;
    this.group.add(this.blob);

    // optional hooks set by Game (sfx / particles)
    this.onJump = null;
    this.onLand = null;
    this.onSlide = null;
    this.onLane = null;

    this.time = 0;
    this._ctx = { speed: 1, lateral: 0, vy: 0, swing: 0 };
    this.reset();
  }

  setSkin(skin) {
    if (skin.model && GlbCharacter.ready) {
      if (!this.glb) { this.glb = new GlbCharacter({ lod: 'lo' }); this.group.add(this.glb.root); }
      this._useView(this.glb);
    } else {
      this.character.setSkin(skin);            // also the fallback while the model is still loading
      this._useView(this.character);
    }
  }

  _useView(v) {
    if (this.view === v) return;
    this.view = v;
    this.character.root.visible = v === this.character;
    if (this.glb) this.glb.root.visible = v === this.glb;
    v.setMode(this.dead ? 'dead' : this.running ? 'run' : 'idle');
  }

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
    this.swinging = false;     // hanging from a vine: the vine system moves the runner
    this.flying = false;       // flying between vines (a scripted arc): the vine system moves the runner
    this.swingAngle = 0;
    this._drivenLateral = 0;
    this.supported = true;     // is there ground under the runner? (false over the vine chasm)
    this.coyote = 0;
    this.fx.reset();
    this.view.root.visible = true;
    this.view.setMode('idle');
  }

  start() {
    this.running = true;
    this.view.setMode('run');
  }

  die() {
    this.dead = true;
    this.running = false;
    this.sliding = false;
    this.swinging = false;
    this.flying = false;
    this.view.setMode('dead');
  }

  setShield(on) { this.fx.active.shield = on; }

  moveLeft() { if (this.dead || this.swinging || this.flying) return; if (this.lane > -1) { this.lane--; this.targetX = this.lane * LANE_WIDTH; this.onLane?.(); } }
  moveRight() { if (this.dead || this.swinging || this.flying) return; if (this.lane < 1) { this.lane++; this.targetX = this.lane * LANE_WIDTH; this.onLane?.(); } }

  jump() {
    if (this.dead || this.swinging || this.flying) return;
    if (!this.grounded) {
      // just ran off an edge: still allowed to jump for a split second (coyote time)
      if (!(this.coyote > 0 && this.vy <= 0.5)) { this.jumpBuf = PLAYER.jumpBuffer; return; }   // otherwise buffered: fires on landing
      this.coyote = 0;
    }
    this.vy = PLAYER.jumpVelocity;
    this.grounded = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.onJump?.();
  }

  slide() {
    if (this.dead || this.swinging || this.flying) return;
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

  /** The vine system places the runner (hanging or flying between vines): position, vertical speed and sideways speed (for the lean). */
  drive(x, y, vy, lateral = 0) {
    this.group.position.x = x;
    this.group.position.y = y;
    this.vy = vy;
    this._drivenLateral = lateral;
  }

  update(dt, speedRatio = 1) {
    this.time += dt;
    const g = this.group;

    if (this.swinging || this.flying) {
      this._lateral = this.swinging ? 0 : this._drivenLateral;   // on a vine / in the air between vines: position comes from the vine system
    } else if (!this.dead) {
      // exponential smoothing = frame-rate independent lane switching
      const prevX = g.position.x;
      g.position.x += (this.targetX - g.position.x) * (1 - Math.exp(-PLAYER.laneLerp * dt));
      this._lateral = (g.position.x - prevX) / Math.max(dt, 1e-4);

      if (this.grounded && !this.supported) {      // ran off the edge of the chasm
        this.grounded = false; this.vy = 0; this.coyote = PLAYER.coyote;
        this.sliding = false; this.slideTimer = 0;
      }
      if (!this.grounded) {
        this.vy -= PLAYER.gravity * dt;
        g.position.y += this.vy * dt;
        if (this.coyote > 0) this.coyote -= dt;
        if (g.position.y <= 0 && this.supported) {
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
      if (g.position.y > 0 || !this.supported) {    // died in mid-air: keep falling instead of hovering (all the way down over a chasm)
        this.vy -= PLAYER.gravity * dt;
        const ny = g.position.y + this.vy * dt;
        g.position.y = this.supported ? Math.max(0, ny) : Math.max(-40, ny);
        if (g.position.y === 0) this.vy = 0;
      }
    }

    // pick the pose
    let mode = 'idle';
    if (this.dead) mode = 'dead';
    else if (this.swinging) mode = 'swing';
    else if (this.flying) mode = 'reach';
    else if (!this.grounded) mode = 'jump';
    else if (this.sliding) mode = 'slide';
    else if (this.running) mode = 'run';
    this.view.setMode(mode);
    const c = this._ctx;
    c.speed = speedRatio; c.lateral = this._lateral; c.vy = this.vy; c.swing = this.swinging ? this.swingAngle : 0;
    this.view.update(dt, c);

    // power-up rings follow the runner; the contact shadow stays on the ground and fades / shrinks as the runner leaves it
    this.fx.update(dt);
    const h = g.position.y;
    this.blob.visible = this.supported && !this.swinging && !this.flying && h > -0.5;   // no ground under the runner over the chasm: no contact shadow
    this.blob.position.y = 0.035 - h;
    this.blob.scale.setScalar(this.sliding ? 1.15 : 1 - Math.min(0.35, Math.max(0, h) * 0.12));
    this._blobMat.opacity = this.dead ? 0.25 : 0.42 * Math.max(0, 1 - Math.max(0, h) / 3.2);
    // invulnerability flicker
    if (this.flicker > 0) {
      this.flicker -= dt;
      this.view.root.visible = Math.floor(this.time * 18) % 2 === 0 || this.flicker <= 0;
    } else if (!this.view.root.visible) {
      this.view.root.visible = true;
    }
  }

  dispose() {
    this.character.dispose();
    this.glb?.dispose();
    this.fx.dispose();
    this._blobGeo.dispose();
    this._blobMat.dispose();
    this._blobTex.dispose();
  }
}

function makeBlobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
