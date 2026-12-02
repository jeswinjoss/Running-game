import * as THREE from 'three';
import { POWERUP_KINDS } from './Powerups.js';

/**
 * Power-up visuals that live on the runner. Everything here is purely cosmetic: additive, depth-write-free and
 * short-lived, so it never hides an obstacle or blocks the view and never touches gameplay.
 *
 *   shield    a hex-patterned energy shell (fresnel rim + scanning band) held by three gyroscope rings;
 *             pickup = a shockwave on the ground and a ring that sweeps up the body; break = a bright burst ring
 *   magnet    dashed field rings that keep collapsing INTO the runner; pickup = three converging pulses
 *   double    a spinning gold halo with orbiting stars; rings climb the body like a score meter; pickup = a rising stack
 *   treasure  (Ancient Kingdom relic) a wide golden shockwave, a rising ring cascade and a short light beam
 *
 * Rings are pooled flat quads with a ring texture (no allocation after construction).
 */

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const easeIn = (t) => t * t;

/* ------------------------------ textures ------------------------------ */

function canvasTex(size, draw, height = size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = height;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Soft glowing ring. */
function makeSoftRing() {
  return canvasTex(128, (g, s) => {
    const r = s / 2;
    const grad = g.createRadialGradient(r, r, r * 0.62, r, r, r * 0.995);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.72, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  });
}

/** Ring broken into segments: reads as a rotating magnetic field line. */
function makeDashRing() {
  return canvasTex(128, (g, s) => {
    const r = s / 2;
    g.translate(r, r);
    g.lineCap = 'round';
    g.strokeStyle = '#fff';
    g.shadowColor = '#fff'; g.shadowBlur = 5;
    g.lineWidth = 5;
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      g.beginPath(); g.arc(0, 0, r * 0.8, a, a + (TAU / n) * 0.55); g.stroke();
    }
    g.lineWidth = 2; g.shadowBlur = 0; g.globalAlpha = 0.55;
    g.beginPath(); g.arc(0, 0, r * 0.66, 0, TAU); g.stroke();
  });
}

/** Thin ring with tick marks and four diamonds: the "score" halo. */
function makeTickRing() {
  return canvasTex(128, (g, s) => {
    const r = s / 2;
    g.translate(r, r);
    g.strokeStyle = '#fff'; g.fillStyle = '#fff';
    g.shadowColor = '#fff'; g.shadowBlur = 4;
    g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, r * 0.78, 0, TAU); g.stroke();
    g.lineWidth = 2; g.globalAlpha = 0.8;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU, c = Math.cos(a), sn = Math.sin(a);
      g.beginPath(); g.moveTo(c * r * 0.86, sn * r * 0.86); g.lineTo(c * r * 0.95, sn * r * 0.95); g.stroke();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 4; i++) {
      g.save(); g.rotate((i / 4) * TAU);
      g.beginPath(); g.moveTo(r * 0.7, 0); g.lineTo(r * 0.78, -6); g.lineTo(r * 0.9, 0); g.lineTo(r * 0.78, 6); g.closePath(); g.fill();
      g.restore();
    }
  });
}

/** Hexagon cells for the shield shell. 128 x 111 is exactly two rows of the honeycomb, so the tile repeats without a seam. */
function makeHexTexture() {
  return canvasTex(128, (g, s) => {
    g.clearRect(0, 0, s, 111);
    g.strokeStyle = '#fff'; g.lineWidth = 3;
    const R = 37, dx = 64, dy = 55.5;
    const hex = (cx, cy) => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath(); g.stroke();
    };
    for (let row = -1; row <= 3; row++) for (let col = -1; col <= 3; col++) hex(col * dx + (row & 1 ? dx / 2 : 0), row * dy);
  }, 111);
}

/* ------------------------------ shield shell ------------------------------ */

const SHELL_VERT = /* glsl */`
  varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    vUv = uv;
    vY = position.y;
    gl_Position = projectionMatrix * mv;
  }`;

const SHELL_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uFlash; uniform sampler2D uHex;
  varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
    float hex = texture2D(uHex, vUv * vec2(10.0, 6.0)).a;
    float band = smoothstep(0.22, 0.0, abs(fract(uTime * 0.45 + vY * 0.28) - 0.5) - 0.28);   // a bright band sliding up the shell
    float a = 0.05 + fres * 0.85 + hex * (0.1 + fres * 0.5) + band * 0.18;
    a = (a + uFlash * (0.35 + fres)) * uOpacity;
    vec3 col = mix(uColor, vec3(1.0), clamp(fres * 0.55 + uFlash * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/* ------------------------------ the effect manager ------------------------------ */

const RING_POOL = 14;

export class PowerupFx {
  constructor() {
    this.group = new THREE.Group();
    this.group.renderOrder = 4;
    this.time = 0;
    this._tex = { soft: makeSoftRing(), dash: makeDashRing(), tick: makeTickRing(), hex: makeHexTexture() };
    this._hexRepeat = this._tex.hex;
    this._hexRepeat.wrapS = this._hexRepeat.wrapT = THREE.RepeatWrapping;
    this._geo = { quad: new THREE.PlaneGeometry(2, 2), sphere: new THREE.SphereGeometry(1, 28, 20), torus: new THREE.TorusGeometry(1, 0.022, 6, 56), beam: new THREE.CylinderGeometry(0.7, 1.1, 1, 20, 1, true) };
    this._mats = [];

    this._color = new THREE.Color();
    this.active = { shield: false, magnet: 0, double: 0 };
    this._level = { shield: 0, magnet: 0, double: 0 };   // smoothed 0..1 visibility of each persistent effect
    this._emit = { magnet: 0, double: 0 };
    this._flash = 0;
    this._pop = 0;

    this._buildPool();
    this._buildShield();
    this._buildMagnet();
    this._buildDouble();
    this._buildBeam();
    this.reset();
  }

  /* ----------------------------- construction ----------------------------- */

  _basic(tex, color, opacity = 1) {
    const m = new THREE.MeshBasicMaterial({
      map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false,
    });
    this._mats.push(m);
    return m;
  }

  _buildPool() {
    this.rings = [];
    for (let i = 0; i < RING_POOL; i++) {
      const mat = this._basic(this._tex.soft, 0xffffff, 0);
      const mesh = new THREE.Mesh(this._geo.quad, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 0, delay: 0, r0: 1, r1: 1, y0: 0, y1: 0, spin: 0, peak: 1, ease: 0, alive: false, tilt: 0 });
    }
    this._ringCursor = 0;
  }

  _buildShield() {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(POWERUP_KINDS.shield.color) }, uTime: { value: 0 }, uOpacity: { value: 0 },
        uFlash: { value: 0 }, uHex: { value: this._tex.hex },
      },
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
    mat.fog = false;
    this._mats.push(mat);
    this.shell = new THREE.Mesh(this._geo.sphere, mat);
    this.shell.scale.setScalar(1.55);
    this.shell.position.y = 1.3;
    this.shell.visible = false;
    this.shell.renderOrder = 5;

    // gyroscope: three thin rings turning about different axes
    this.gyro = new THREE.Group();
    this.gyro.position.y = 1.3;
    this.gyroRings = [];
    const colors = [0x8fe0ff, 0x4fc3ff, 0xc9f1ff];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      this._mats.push(m);
      const r = new THREE.Mesh(this._geo.torus, m);
      r.scale.setScalar(1.72 - i * 0.07);
      r.rotation.set(i * 1.05, i * 0.6, i * 0.3);
      this.gyro.add(r);
      this.gyroRings.push(r);
    }
    this.gyro.visible = false;
    this.group.add(this.shell, this.gyro);
  }

  _buildMagnet() {
    // a small ring of field-line rings that keep collapsing inward while the magnet is active
    this._magnetT = 0;
    this.magnetBase = new THREE.Mesh(this._geo.quad, this._basic(this._tex.dash, POWERUP_KINDS.magnet.color, 0));
    this.magnetBase.rotation.x = -Math.PI / 2;
    this.magnetBase.position.y = 0.06;
    this.magnetBase.scale.setScalar(2.5);
    this.magnetBase.visible = false;
    this.magnetBase.renderOrder = 4;
    this.group.add(this.magnetBase);
  }

  _buildDouble() {
    this.halo = new THREE.Group();
    this.halo.position.y = 3.05;
    this.haloRing = new THREE.Mesh(this._geo.quad, this._basic(this._tex.tick, POWERUP_KINDS.double.color, 0));
    this.haloRing.rotation.x = -Math.PI / 2;
    this.haloRing.scale.setScalar(0.62);
    this.halo.add(this.haloRing);
    this.stars = [];
    const starGeo = new THREE.OctahedronGeometry(0.075, 0);
    this._geo.star = starGeo;
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshBasicMaterial({ color: i === 1 ? 0xfff2b0 : 0xffd24a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      this._mats.push(m);
      const s = new THREE.Mesh(starGeo, m);
      s.userData.a = (i / 3) * TAU;
      this.halo.add(s);
      this.stars.push(s);
    }
    this.halo.visible = false;
    this.group.add(this.halo);
    this.groundDouble = new THREE.Mesh(this._geo.quad, this._basic(this._tex.soft, POWERUP_KINDS.double.color, 0));
    this.groundDouble.rotation.x = -Math.PI / 2;
    this.groundDouble.position.y = 0.05;
    this.groundDouble.scale.setScalar(1.35);
    this.groundDouble.visible = false;
    this.group.add(this.groundDouble);
  }

  _buildBeam() {
    this.beam = new THREE.Mesh(this._geo.beam, this._basic(null, 0xffc23a, 0));
    this.beam.visible = false;
    this.beam.renderOrder = 4;
    this._beamT = 0;
    this.group.add(this.beam);
  }

  /* ----------------------------- ring pool ----------------------------- */

  /**
   * Launch a ring. r0 -> r1 radius and y0 -> y1 height over `dur` seconds, after `delay`.
   * tex: 'soft' | 'dash' | 'tick'.  tilt: rotation about X (0 = flat on the ground; PI/2 = faces the camera).
   */
  _ring(color, tex, { r0, r1, y0 = 0.1, y1 = y0, dur = 0.6, delay = 0, peak = 0.85, spin = 0, ease = 0 } = {}) {
    const r = this.rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % this.rings.length;
    r.mat.map = this._tex[tex];
    r.mat.color.set(color);
    Object.assign(r, { t: 0, dur, delay, r0, r1, y0, y1, spin, peak, ease, alive: true });
    r.mesh.rotation.z = Math.random() * TAU;
    r.mesh.scale.setScalar(r0);
    r.mesh.position.y = y0;
    r.mesh.visible = delay <= 0;
    r.mat.opacity = 0;
  }

  /* ----------------------------- public API ----------------------------- */

  /** Called once when a gem is collected. */
  pickup(kind) {
    const def = POWERUP_KINDS[kind];
    if (!def) return;
    const c = def.color;
    if (kind === 'shield') {
      this._flash = 1; this._pop = 1;
      this._ring(0xbfeaff, 'soft', { r0: 0.5, r1: 4.6, y0: 0.08, dur: 0.7, peak: 0.95, ease: 0 });                   // ground shockwave
      this._ring(c, 'soft', { r0: 1.7, r1: 1.2, y0: 0.0, y1: 2.9, dur: 0.75, peak: 0.9, ease: 1 });                   // sweeps up the body
      this._ring(0xffffff, 'tick', { r0: 0.9, r1: 2.6, y0: 0.12, dur: 0.55, delay: 0.1, peak: 0.7, spin: 3 });
    } else if (kind === 'magnet') {
      for (let i = 0; i < 3; i++) this._ring(i === 1 ? 0xffb0c0 : c, 'dash', { r0: 4.4, r1: 0.5, y0: 0.9 + i * 0.1, y1: 1.1, dur: 0.6, delay: i * 0.12, peak: 0.95, spin: 5 - i * 2, ease: 2 });
      this._ring(c, 'soft', { r0: 0.4, r1: 2.2, y0: 0.08, dur: 0.5, delay: 0.55, peak: 0.8 });
    } else if (kind === 'double') {
      for (let i = 0; i < 4; i++) this._ring(i % 2 ? 0xfff2b0 : c, 'tick', { r0: 1.35, r1: 0.85, y0: 0.15 + i * 0.1, y1: 2.9 + i * 0.1, dur: 0.7, delay: i * 0.09, peak: 0.9, spin: 4, ease: 1 });
      this._ring(c, 'soft', { r0: 0.5, r1: 3.2, y0: 0.08, dur: 0.6, peak: 0.8 });
    } else if (kind === 'treasure') {
      this._ring(c, 'soft', { r0: 0.6, r1: 5.6, y0: 0.08, dur: 0.9, peak: 1 });
      this._ring(0xfff0b0, 'tick', { r0: 1.0, r1: 3.4, y0: 0.12, dur: 0.7, delay: 0.08, peak: 0.85, spin: 2 });
      this._ring(c, 'soft', { r0: 1.5, r1: 0.9, y0: 0.2, y1: 3.2, dur: 0.8, delay: 0.1, peak: 0.9, ease: 1 });
      this._ring(0xfff0b0, 'soft', { r0: 1.2, r1: 0.7, y0: 0.2, y1: 3.4, dur: 0.8, delay: 0.25, peak: 0.8, ease: 1 });
      this._beamT = 0.75;
      this._beamColor = c;
    }
  }

  /** The shield was hit. */
  shieldBreak() {
    this._flash = 1.6;
    this._ring(0xffffff, 'soft', { r0: 1.4, r1: 5.4, y0: 1.2, dur: 0.45, peak: 1, ease: 0 });
    this._ring(0x66ccff, 'tick', { r0: 1.2, r1: 4.2, y0: 0.15, dur: 0.5, delay: 0.03, peak: 0.9, spin: 6 });
  }

  /** Mirror the game's power-up state. magnet / double are seconds remaining. */
  sync(fx) {
    this.active.shield = !!fx.shield;
    this.active.magnet = fx.magnet || 0;
    this.active.double = fx.double || 0;
  }

  reset() {
    this.active.shield = false; this.active.magnet = 0; this.active.double = 0;
    this._level.shield = this._level.magnet = this._level.double = 0;
    this._flash = 0; this._pop = 0; this._beamT = 0;
    for (const r of this.rings) { r.alive = false; r.mesh.visible = false; }
    this.shell.visible = false; this.gyro.visible = false; this.magnetBase.visible = false;
    this.halo.visible = false; this.groundDouble.visible = false; this.beam.visible = false;
  }

  /* ----------------------------- frame ----------------------------- */

  update(dt) {
    this.time += dt;
    const t = this.time;
    const k = 1 - Math.exp(-9 * dt);

    // transient rings
    for (const r of this.rings) {
      if (!r.alive) continue;
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay > 0) continue;
        r.mesh.visible = true;
      }
      r.t += dt;
      const u = clamp01(r.t / r.dur);
      if (u >= 1) { r.alive = false; r.mesh.visible = false; continue; }
      const e = r.ease === 2 ? easeIn(u) : easeOut(u);      // 2 = accelerating inward (magnet), else decelerating outward
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * e);
      r.mesh.position.y = r.y0 + (r.y1 - r.y0) * (r.ease === 1 ? u : e);
      r.mesh.rotation.z += r.spin * dt;
      r.mat.opacity = r.peak * Math.sin(Math.PI * Math.pow(u, 0.7));
    }

    // ---- shield: shell + gyroscope ----
    const sh = this.active.shield;
    this._level.shield += ((sh ? 1 : 0) - this._level.shield) * k;
    const sl = this._level.shield;
    this._flash = Math.max(0, this._flash - dt * 2.4);
    this._pop = Math.max(0, this._pop - dt * 2.2);
    const shellOn = sl > 0.02;
    this.shell.visible = this.gyro.visible = shellOn;
    if (shellOn) {
      const u = this.shell.material.uniforms;
      u.uTime.value = t;
      u.uOpacity.value = sl * (0.82 + Math.sin(t * 3.2) * 0.06);
      u.uFlash.value = this._flash;
      const pop = 1 + Math.sin(t * 4.5) * 0.025 + Math.sin(this._pop * Math.PI) * 0.16;   // overshoots when picked up
      this.shell.scale.setScalar(1.55 * pop * (0.85 + 0.15 * sl));
      this.shell.rotation.y = t * 0.35;
      this.gyro.scale.setScalar(0.9 + 0.1 * sl);
      const g = this.gyroRings;
      g[0].rotation.x = t * 1.5; g[0].rotation.y = t * 0.5;
      g[1].rotation.y = t * 1.9; g[1].rotation.z = 0.9 + Math.sin(t * 0.9) * 0.3;
      g[2].rotation.z = -t * 1.2; g[2].rotation.x = 1.2 + Math.cos(t * 0.7) * 0.4;
      const o = 0.5 + this._flash * 0.4;
      for (const r of g) r.material.opacity = o * sl;
    }

    // ---- magnet: rings keep collapsing inward + a slowly turning field ring on the ground ----
    const mg = this.active.magnet;
    const mTarget = mg > 0 ? (mg < 1.5 ? (Math.sin(t * 22) > 0 ? 1 : 0.25) : 1) : 0;   // blinks when about to expire
    this._level.magnet += (mTarget - this._level.magnet) * k;
    const ml = this._level.magnet;
    this.magnetBase.visible = ml > 0.02;
    if (this.magnetBase.visible) {
      this.magnetBase.material.opacity = 0.55 * ml;
      this.magnetBase.rotation.z = t * 1.8;
      this.magnetBase.scale.setScalar(2.4 + Math.sin(t * 3) * 0.12);
    }
    if (mg > 0) {
      this._emit.magnet -= dt;
      if (this._emit.magnet <= 0) {
        this._emit.magnet = 0.5;
        this._ring(POWERUP_KINDS.magnet.color, 'dash', { r0: 3.6, r1: 0.7, y0: 0.9, y1: 1.2, dur: 0.55, peak: 0.55, spin: -4, ease: 2 });
      }
    }

    // ---- double score: halo with orbiting stars + a climbing ring ----
    const db = this.active.double;
    const dTarget = db > 0 ? (db < 1.5 ? (Math.sin(t * 22) > 0 ? 1 : 0.25) : 1) : 0;
    this._level.double += (dTarget - this._level.double) * k;
    const dl = this._level.double;
    const dOn = dl > 0.02;
    this.halo.visible = this.groundDouble.visible = dOn;
    if (dOn) {
      this.haloRing.material.opacity = 0.85 * dl;
      this.haloRing.rotation.z = t * 1.6;
      this.halo.position.y = 3.05 + Math.sin(t * 3) * 0.06;
      this.halo.scale.setScalar(0.8 + 0.2 * dl);
      for (const s of this.stars) {
        const a = s.userData.a + t * 2.6;
        s.position.set(Math.cos(a) * 0.58, Math.sin(t * 5 + s.userData.a) * 0.06, Math.sin(a) * 0.58);
        s.rotation.y = t * 4; s.rotation.x = t * 3;
        s.material.opacity = dl * (0.65 + Math.sin(t * 9 + s.userData.a) * 0.3);
      }
      this.groundDouble.material.opacity = (0.32 + Math.sin(t * 4) * 0.1) * dl;
      this.groundDouble.scale.setScalar(1.3 + Math.sin(t * 4) * 0.08);
      this._emit.double -= dt;
      if (this._emit.double <= 0) {
        this._emit.double = 0.9;
        this._ring(POWERUP_KINDS.double.color, 'tick', { r0: 1.1, r1: 0.9, y0: 0.15, y1: 2.8, dur: 0.75, peak: 0.55, spin: 3, ease: 1 });
      }
    }

    // ---- treasure beam ----
    if (this._beamT > 0) {
      this._beamT -= dt;
      const u = clamp01(1 - this._beamT / 0.75);
      this.beam.visible = this._beamT > 0;
      this.beam.material.color.set(this._beamColor);
      this.beam.material.opacity = 0.5 * Math.sin(Math.PI * u);
      const w = 0.7 + u * 0.5;
      this.beam.scale.set(w, 7, w);
      this.beam.position.y = 3.5;
    } else if (this.beam.visible) this.beam.visible = false;
  }

  dispose() {
    Object.values(this._tex).forEach((t) => t.dispose());
    Object.values(this._geo).forEach((g) => g.dispose());
    this._mats.forEach((m) => m.dispose());
  }
}
