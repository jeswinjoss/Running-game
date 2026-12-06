import * as THREE from 'three';
import { Character } from '../entities/Character.js';
import { DEVICE } from './device.js';
import { ParticleSystem } from '../entities/Particles.js';
import {
  makeStoneTexture, makeGrassTexture, makeGlowTexture, makeRayTexture, makeRuneTexture,
  createSky, createRays, createFireflies, createPhaseState, samplePhase,
} from './gfx.js';

const AVATAR_SCALE = 1.18;
const DAIS_TOP = 0.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const wrapAngle = (a) => a - Math.round(a / TAU) * TAU;   // into (-PI, PI]: easing back takes the short way round

/**
 * The lobby: a dusk-lit jungle temple with a big animated avatar on a glowing rune dais.
 * It is a normal three.js scene rendered by the game's single WebGL renderer, so there is no
 * second WebGL context and nothing is drawn while a run is in progress.
 */
export class LobbyScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 260);
    this._owned = [];
    this.time = 0;
    this.active = false;
    this._ctx = { speed: 1, lateral: 0, vy: 0 };

    this.pointer = { x: 0, y: 0 };      // raw, -1..1
    this._ptr = { x: 0, y: 0 };         // smoothed
    this.spin = 0;                      // user drag rotation
    this.spinVel = 0;
    this.dragging = false;
    this._dragMoved = 0;
    this._dragStart = 0;
    this._lastX = 0;
    this.idleSince = 0;

    this.intro = 0;                     // 0..1 push-in while the run starts
    this.introActive = false;
    this._introDone = null;
    this.emoteT = 0;
    this.emoteMode = null;
    this.nextWave = 3.5;
    this.ringPulse = 0;
    this.layout = { camX: -1.3, camY: 2.2, camZ: 9.2, lookY: 1.85, fov: 32, shift: 1 };
    this.isMobile = DEVICE.mobile;

    this.phase = samplePhase(0.27, createPhaseState()); // held "dusk" look
    this._buildAtmosphere();
    this._buildLights();
    this._buildWorld();
    this._buildAvatar();
    this._bindPointer();
  }

  _own(x) { this._owned.push(x); return x; }

  /* ----------------------------- build ----------------------------- */

  _buildAtmosphere() {
    const p = this.phase;
    this.glowTex = this._own(makeGlowTexture());
    this.sky = createSky(200);
    this.sky.apply(p);
    this.sky.mesh.material.uniforms.uSunDir.value.set(0.3, 0.17, -1).normalize();
    this.sky.mesh.material.uniforms.uStars.value = 0.55;
    this.scene.add(this.sky.mesh);

    const fogColor = p.hor.clone().lerp(p.mid, 0.2);
    this.scene.fog = new THREE.Fog(fogColor, 22, 120);

    this.rays = createRays(this._own(makeRayTexture()), [
      { x: -10, y: 13, z: -6, w: 5.5, h: 28, rot: 0.5, opacity: 0.2 },
      { x: -5, y: 14, z: -10, w: 4.5, h: 30, rot: 0.42, opacity: 0.16 },
      { x: 2, y: 14, z: -14, w: 6, h: 32, rot: 0.34, opacity: 0.14 },
      { x: 9, y: 13, z: -18, w: 5, h: 30, rot: 0.26, opacity: 0.1 },
    ]);
    this.scene.add(this.rays.group);

    this.embers = createFireflies(this.glowTex, { count: 70, spread: [18, 9, 14], center: [0, 3, -2], color: 0xffb35a, size: 0.32 });
    this.motes = createFireflies(this.glowTex, { count: 80, spread: [60, 12, 60], center: [0, 4, -22], color: 0x8affd8, size: 0.4 });
    this.scene.add(this.embers.points, this.motes.points);

    this.particles = new ParticleSystem(this.scene, this.glowTex, 200, 0.34);
  }

  _buildLights() {
    const p = this.phase;
    this.scene.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, 0.9));

    const key = new THREE.DirectionalLight(0xffb878, 2.6);
    key.position.set(-6, 6.5, 8);
    key.target.position.set(0, 1.5, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(this.isMobile ? 512 : 1024, this.isMobile ? 512 : 1024);   // one avatar on one dais: 512 is plenty on a phone
    const c = key.shadow.camera;
    c.left = -4; c.right = 4; c.top = 5; c.bottom = -3; c.near = 1; c.far = 25;
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0x7fb0ff, 2.4);   // cool backlight: separates the avatar from the scene
    rim.position.set(6, 5, -9);
    rim.target.position.set(0, 1.8, 0);
    this.scene.add(rim, rim.target);

    this.glowLight = new THREE.PointLight(0x5ff0d8, 26, 8, 2);  // teal bounce from the rune ring
    this.glowLight.position.set(0, 0.9, 1.4);
    this.scene.add(this.glowLight);
  }

  _buildWorld() {
    const own = (x) => this._own(x);
    const stoneTex = own(makeStoneTexture());
    const grassTex = own(makeGrassTexture());
    grassTex.repeat.set(40, 40);

    const stoneMat = own(new THREE.MeshStandardMaterial({ color: 0xa89f88, map: stoneTex, roughness: 0.95 }));
    const darkStone = own(new THREE.MeshStandardMaterial({ color: 0x7c765f, map: stoneTex, roughness: 1 }));
    const mossMat = own(new THREE.MeshStandardMaterial({ color: 0x4f6e34, roughness: 1, flatShading: true }));

    // ground + approach path
    const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(240, 240)), own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: grassTex, roughness: 1 })));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const pathTex = stoneTex.clone(); pathTex.repeat.set(2, 30); pathTex.needsUpdate = true; own(pathTex);
    const path = new THREE.Mesh(own(new THREE.BoxGeometry(5.5, 0.1, 90)), own(new THREE.MeshStandardMaterial({ color: 0xa89f88, map: pathTex, roughness: 0.95 })));
    path.position.set(0, 0.03, -45);
    path.receiveShadow = true;
    this.scene.add(path);

    // dais the avatar stands on
    const dais1 = new THREE.Mesh(own(new THREE.CylinderGeometry(2.5, 2.7, 0.36, 48)), stoneMat);
    dais1.position.y = 0.18; dais1.receiveShadow = true; dais1.castShadow = true;
    const dais2 = new THREE.Mesh(own(new THREE.CylinderGeometry(2.0, 2.1, 0.16, 48)), darkStone);
    dais2.position.y = 0.44; dais2.receiveShadow = true;
    const trim = new THREE.Mesh(own(new THREE.TorusGeometry(2.45, 0.05, 8, 64)), own(new THREE.MeshBasicMaterial({ color: 0x7ff5d8 })));
    trim.rotation.x = Math.PI / 2; trim.position.y = 0.37;
    this.scene.add(dais1, dais2, trim);

    // glowing runes + light column
    this.runeTex = own(makeRuneTexture());
    this.runeMat = own(new THREE.MeshBasicMaterial({ map: this.runeTex, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.runes = new THREE.Mesh(own(new THREE.PlaneGeometry(4.5, 4.5)), this.runeMat);
    this.runes.rotation.x = -Math.PI / 2; this.runes.position.y = DAIS_TOP + 0.015;
    this.scene.add(this.runes);

    this.columnMat = own(new THREE.MeshBasicMaterial({ color: 0x7ff5d8, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    const column = new THREE.Mesh(own(new THREE.CylinderGeometry(1.7, 2.0, 7, 32, 1, true)), this.columnMat);
    column.position.y = 3.6;
    this.scene.add(column);

    this.floorGlow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x5ff0d8, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    this.floorGlow.scale.set(7, 7, 1); this.floorGlow.position.set(0, 0.6, 0);
    this.scene.add(this.floorGlow);

    // the big stepped temple, framed behind the avatar
    const temple = new THREE.Group();
    const tierGeo = own(new THREE.BoxGeometry(1, 1, 1));
    const tiers = [[18, 2.6], [14.5, 2.6], [11, 2.6], [7.5, 2.4]];
    let y = 0;
    for (const [w, h] of tiers) {
      const t = new THREE.Mesh(tierGeo, stoneMat);
      t.scale.set(w, h, w); t.position.set(0, y + h / 2, 0);
      t.castShadow = false; t.receiveShadow = true;
      temple.add(t);
      const moss = new THREE.Mesh(tierGeo, mossMat);
      moss.scale.set(w + 0.2, 0.18, w + 0.2); moss.position.set(0, y + h + 0.05, 0);
      temple.add(moss);
      y += h;
    }
    const shrine = new THREE.Mesh(tierGeo, darkStone);
    shrine.scale.set(4.2, 3.4, 4.2); shrine.position.set(0, y + 1.7, 0);
    const roof = new THREE.Mesh(tierGeo, stoneMat);
    roof.scale.set(5.2, 0.5, 5.2); roof.position.set(0, y + 3.65, 0);
    const door = new THREE.Mesh(own(new THREE.PlaneGeometry(1.5, 2.4)), own(new THREE.MeshBasicMaterial({ color: 0xffb347, fog: false })));
    door.position.set(0, y + 1.4, 2.12);
    temple.add(shrine, roof, door);
    const doorGlow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffa24a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    doorGlow.scale.set(9, 9, 1); doorGlow.position.set(0, y + 1.6, 3);
    temple.add(doorGlow);
    this.torches = [];
    for (const [tx, ty, tz] of [[-8.6, 2.9, 8.8], [8.6, 2.9, 8.8], [-5.6, 8.4, 5.6], [5.6, 8.4, 5.6]]) {
      const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffa040, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
      s.scale.set(2.4, 2.4, 1); s.position.set(tx, ty, tz);
      s.userData.phase = Math.random() * 6;
      temple.add(s);
      this.torches.push(s);
    }
    temple.position.set(1.2, 0, -30);
    this.scene.add(temple);
    this.temple = temple;

    // layered mountains (atmospheric perspective: each layer fades toward the horizon colour)
    const dark = new THREE.Color(0x14283a);
    [[-58, 150, 22, 9, 0.25], [-74, 190, 30, 11, 0.45], [-96, 240, 40, 12, 0.62]].forEach(([z, w, base, vary, mix], i) => {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -6);
      const steps = 44;
      for (let k = 0; k <= steps; k++) {
        const h = base + (Math.sin(k * 0.7 + i * 2) * 0.5 + Math.sin(k * 0.23 + i) * 0.5 + (Math.random() - 0.5) * 0.6) * vary;
        shape.lineTo(-w / 2 + (w * k) / steps, h);
      }
      shape.lineTo(w / 2, -6);
      const m = new THREE.Mesh(own(new THREE.ShapeGeometry(shape)), own(new THREE.MeshBasicMaterial({ color: dark.clone().lerp(this.phase.hor, mix) })));
      m.position.set(0, 0, z);
      this.scene.add(m);
    });

    this._buildForest(own, mossMat);
    this._buildMushrooms(own);
    this._buildMist(own);
  }

  _buildForest(own) {
    const trunkGeo = own(new THREE.CylinderGeometry(0.35, 0.6, 6.5, 7));
    const canopyGeo = own(new THREE.IcosahedronGeometry(2.7, 1));
    const bushGeo = own(new THREE.IcosahedronGeometry(1, 1));
    const bark = own(new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 1, flatShading: true }));
    const leaf = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }));
    const tints = [0x1f4a3a, 0x2a5a40, 0x365f3a, 0x244a4a, 0x2f5a30];
    const spots = [];
    for (let i = 0; i < 40; i++) {
      let x = (Math.random() - 0.5) * 90;
      if (Math.abs(x) < 7.5) x += Math.sign(x || 1) * 9;
      spots.push({ x, z: -4 - Math.random() * 58, s: 0.9 + Math.random() * 0.9 });
    }
    spots.push({ x: -8.5, z: 1.5, s: 1.8 }, { x: 6.2, z: -1.5, s: 1.6 }, { x: -13, z: -3, s: 1.5 }, { x: 11, z: -6, s: 1.5 });

    const n = spots.length;
    const trunks = new THREE.InstancedMesh(trunkGeo, bark, n);
    const canopyA = new THREE.InstancedMesh(canopyGeo, leaf, n);
    const canopyB = new THREE.InstancedMesh(canopyGeo, leaf, n);
    const o = new THREE.Object3D(), t = new THREE.Matrix4(), m = new THREE.Matrix4(), col = new THREE.Color();
    const place = (mesh, i, x, y, z, sx, sy, sz) => {
      o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(0, 0, 0); o.updateMatrix();
      m.multiplyMatrices(t, o.matrix); mesh.setMatrixAt(i, m);
    };
    spots.forEach((p, i) => {
      o.position.set(p.x, 0, p.z); o.scale.setScalar(p.s); o.rotation.set(0, Math.random() * 3, 0); o.updateMatrix(); t.copy(o.matrix);
      place(trunks, i, 0, 3.25, 0, 1, 1, 1);
      place(canopyA, i, 0, 8, 0, 1.2, 0.95, 1.2);
      place(canopyB, i, 1.3, 10, 0.4, 0.8, 0.7, 0.8);
      col.set(tints[(Math.random() * tints.length) | 0]); canopyA.setColorAt(i, col);
      col.set(tints[(Math.random() * tints.length) | 0]); canopyB.setColorAt(i, col);
    });
    [trunks, canopyA, canopyB].forEach((mesh) => { mesh.frustumCulled = false; this.scene.add(mesh); });

    // low bushes ringing the clearing
    const bushes = new THREE.InstancedMesh(bushGeo, leaf, 30);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, r = 4.6 + Math.random() * 9;
      const s = 0.6 + Math.random() * 1.1;
      o.position.set(Math.cos(a) * r * 1.3, 0.35 * s, Math.sin(a) * r * 0.6 - 1); o.scale.set(s * 1.3, s * 0.8, s); o.rotation.set(0, Math.random() * 3, 0); o.updateMatrix();
      bushes.setMatrixAt(i, o.matrix);
      col.set(tints[(Math.random() * tints.length) | 0]); bushes.setColorAt(i, col);
    }
    bushes.frustumCulled = false;
    this.scene.add(bushes);
  }

  _buildMushrooms(own) {
    const stemGeo = own(new THREE.CylinderGeometry(0.07, 0.11, 0.5, 6));
    const capGeo = own(new THREE.SphereGeometry(0.3, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2));
    const stemMat = own(new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.8 }));
    const capMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const n = 16;
    const stems = new THREE.InstancedMesh(stemGeo, stemMat, n);
    const caps = new THREE.InstancedMesh(capGeo, capMat, n);
    const tints = [0x5ff0d8, 0xff7ad9, 0xffc24a, 0x7aa8ff];
    const o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const r = 3.3 + Math.random() * 2.8;
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.75 - 0.5;
      const s = 0.8 + Math.random() * 1.2;
      o.rotation.set(0, 0, 0); o.scale.setScalar(s);
      o.position.set(x, 0.25 * s, z); o.updateMatrix(); stems.setMatrixAt(i, o.matrix);
      o.position.set(x, 0.5 * s, z); o.updateMatrix(); caps.setMatrixAt(i, o.matrix);
      c.set(tints[i % tints.length]); caps.setColorAt(i, c);
      if (i % 3 === 0) {
        const g = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: tints[i % tints.length], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
        g.scale.setScalar(1.6 * s); g.position.set(x, 0.55 * s, z);
        this.scene.add(g);
      }
    }
    stems.frustumCulled = false; caps.frustumCulled = false;
    this.scene.add(stems, caps);
  }

  _buildMist(own) {
    this.mist = [];
    const geo = own(new THREE.PlaneGeometry(1, 1));
    const color = this.phase.hor.clone().lerp(this.phase.mid, 0.3);
    for (let i = 0; i < (this.isMobile ? 4 : 6); i++) {   // big translucent planes are pure overdraw: fewer on phones
      const mat = own(new THREE.MeshBasicMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.16, depthWrite: false, fog: false }));
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(26 + Math.random() * 12, 4.5 + Math.random() * 2, 1);
      m.position.set((Math.random() - 0.5) * 30, 0.9 + Math.random() * 0.8, -3 - i * 6);
      m.userData = { speed: 0.12 + Math.random() * 0.2, base: m.position.x };
      this.scene.add(m);
      this.mist.push(m);
    }
  }

  _buildAvatar() {
    this.avatarRoot = new THREE.Group();
    this.avatarRoot.position.set(0, DAIS_TOP, 0);
    this.avatar = new Character();
    this.avatar.root.scale.setScalar(AVATAR_SCALE);
    this.avatarRoot.add(this.avatar.root);
    this.scene.add(this.avatarRoot);
    this.avatar.setMode('idle');
  }

  /* ----------------------------- interaction ----------------------------- */

  _bindPointer() {
    this._onMove = (e) => {
      this.pointer.x = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      this.pointer.y = clamp(-((e.clientY / window.innerHeight) * 2 - 1), -1, 1);
      if (this.dragging) {
        const dx = e.clientX - this._lastX;
        this._lastX = e.clientX;
        this.spin += dx * 0.012;
        this.spinVel = dx * 0.012;
        this._dragMoved += Math.abs(dx);
      }
    };
    this._onDown = (e) => {
      if (!this.active || this.introActive || e.target !== this.canvas) return;
      this.dragging = true;
      this._lastX = e.clientX;
      this._dragMoved = 0;
      this._dragStart = performance.now();
    };
    this._onUp = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.idleSince = this.time;
      this.spin = wrapAngle(this.spin);
      // a quick tap (not a drag) makes the avatar react
      if (this._dragMoved < 8 && performance.now() - this._dragStart < 350) this.emote();
    };
    window.addEventListener('pointermove', this._onMove, { passive: true });
    window.addEventListener('pointerdown', this._onDown, { passive: true });
    window.addEventListener('pointerup', this._onUp, { passive: true });
    window.addEventListener('pointercancel', this._onUp, { passive: true });
  }

  /** Make the avatar wave or cheer. */
  emote(kind) {
    if (this.introActive || this.emoteT > 0) return;
    this.emoteMode = kind || (Math.random() < 0.5 ? 'wave' : 'cheer');
    this.emoteT = this.emoteMode === 'wave' ? 1.9 : 1.1;
    if (this.emoteMode === 'cheer') this._celebrate();
  }

  _celebrate() {
    const accent = this.avatar.m.accent.color;
    this.particles.burst(0, 1.2, 0, accent, 28, 4.5, 1.1, -2.5, 0.8);
    this.particles.burst(0, 0.7, 0, 0x7ff5d8, 18, 3.2, 0.9, -1, 0.3);
    this.ringPulse = 1;
  }

  /** Cheaper lobby for slow devices (Battery saver, or Auto graphics had to cut the resolution). */
  setLite(on) {
    if (on === this._lite) return;
    this._lite = on;
    this.avatar.setOutlines(!on);
    this.keyLight.castShadow = !on;
    this.rays.group.visible = !on;
    this.motes.points.visible = !on;
  }

  /** Called when the selected runner changes. */
  setSkin(colors, celebrate = true) {
    this.avatar.setSkin(colors);
    if (celebrate && this.active) {
      this.emoteMode = 'cheer';
      this.emoteT = 1.0;
      this._celebrate();
    }
  }

  /** Called whenever the lobby becomes the visible view. */
  enter() {
    this.active = true;
    this.introActive = false;
    this._introDone = null;
    this.intro = 0;
    this.emoteT = 0;
    this.emoteMode = null;
    this.nextWave = this.time + 2.2;
    this.avatarRoot.position.set(0, DAIS_TOP, 0);
    this.avatar.setMode('idle');
    this.particles.clear();
  }

  leave() { this.active = false; this.dragging = false; }

  /** Avatar breaks into a run and the camera pushes in; onDone fires when it is time to start the real run. */
  playIntro(onDone) {
    if (this.introActive) return;
    this.introActive = true;
    this.introT = 0;
    this._introDone = onDone;
    this.emoteT = 0;
    this.dragging = false;
    this.spin = wrapAngle(this.spin);
    this.avatar.setMode('run');
    this.particles.burst(0, 0.7, 0.4, 0xffd9a0, 24, 3.4, 0.8, -3, 0.4);
  }

  /* ----------------------------- layout / frame ----------------------------- */

  resize(w, h) {
    const aspect = w / h;
    this.camera.aspect = aspect;
    // shift = 1: wide landscape (avatar on the right, UI on the left). 0: portrait phone (avatar centred).
    const shift = clamp((aspect - 0.95) / 0.75, 0, 1);
    this.layout = {
      shift,
      camX: -1.35 * shift,
      camY: lerp(2.7, 2.25, shift),
      camZ: lerp(11.8, 9.2, shift),
      lookY: lerp(2.35, 1.85, shift),
      fov: lerp(36, 32, shift),
    };
    this.camera.fov = this.layout.fov;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    const L = this.layout;

    // smooth pointer for parallax + head tracking
    const pk = 1 - Math.exp(-4 * dt);
    this._ptr.x += (this.pointer.x - this._ptr.x) * pk;
    this._ptr.y += (this.pointer.y - this._ptr.y) * pk;

    // drag-to-spin with inertia, easing back to the default pose when left alone
    if (!this.dragging) {
      this.spin += this.spinVel * dt * 60;   // spinVel is "radians per frame at 60 fps": keeps inertia identical at any refresh rate
      this.spinVel *= Math.exp(-5 * dt);
      if (t - this.idleSince > 1.6) {
        this.spin = wrapAngle(this.spin);
        this.spin += (0 - this.spin) * (1 - Math.exp(-1.4 * dt));
      }
    }

    // scripted emotes: a wave every few seconds so the avatar never feels frozen
    if (!this.introActive) {
      if (this.emoteT > 0) {
        this.emoteT -= dt;
        this.avatar.setMode(this.emoteMode);
        if (this.emoteT <= 0) { this.emoteMode = null; this.avatar.setMode('idle'); this.nextWave = t + 5 + Math.random() * 4; }
      } else {
        this.avatar.setMode('idle');
        if (t > this.nextWave && !this.dragging) this.emote('wave');
      }
    }

    // intro run-out
    let yaw;
    const faceYaw = Math.PI + (-0.32 * L.shift - 0.05) + this._ptr.x * 0.3 + this.spin;
    if (this.introActive) {
      this.introT += dt;
      const k = clamp(this.introT / 0.85, 0, 1);
      const e = k * k * (3 - 2 * k);
      this.intro = e;
      // turn from facing the camera round to facing down the track (2*PI == facing -z)
      yaw = lerp(faceYaw, Math.PI * 2, clamp(this.introT / 0.35, 0, 1));
      this.avatarRoot.position.z = -e * e * 7;
      if (k >= 1) {
        const done = this._introDone;
        this._introDone = null;
        this.introActive = false;
        done?.();
      }
    } else {
      yaw = faceYaw;
    }
    this.avatarRoot.rotation.y = yaw;
    this.avatar.setLook(this._ptr.x * 0.9, this._ptr.y * 0.8);
    this._ctx.speed = this.introActive ? 1.35 : 1;
    this.avatar.update(dt, this._ctx);

    // rune ring + glow lights react to the avatar's celebrations
    this.ringPulse = Math.max(0, this.ringPulse - dt * 1.6);
    this.runes.rotation.z = -t * 0.18;
    const pulse = 0.85 + Math.sin(t * 1.6) * 0.12 + this.ringPulse * 0.6;
    this.runeMat.opacity = clamp(pulse, 0, 1);
    this.columnMat.opacity = 0.06 + this.ringPulse * 0.12 + Math.sin(t * 1.3) * 0.015;
    this.floorGlow.material.opacity = 0.45 + this.ringPulse * 0.4 + Math.sin(t * 1.6) * 0.06;
    this.glowLight.intensity = 22 + this.ringPulse * 30 + Math.sin(t * 2.1) * 3;

    // flickering torches
    for (const s of this.torches) {
      const f = 1 + Math.sin(t * 9 + s.userData.phase) * 0.08 + Math.sin(t * 17 + s.userData.phase * 2) * 0.05;
      s.scale.set(2.4 * f, 2.4 * f, 1);
    }
    // drifting mist
    for (const m of this.mist) {
      m.position.x = m.userData.base + Math.sin(t * m.userData.speed) * 5;
    }
    this.rays.update(t, 1);
    this.embers.update(t, 0);
    this.motes.update(t, 0);
    this.particles.update(dt, 0);

    // camera: gentle pointer parallax + a slow breathing drift, and the push-in during the intro
    const px = this._ptr.x, py = this._ptr.y;
    const cam = this.camera;
    cam.position.set(
      L.camX + px * 0.55 + Math.sin(t * 0.3) * 0.12,
      L.camY + py * 0.2 + Math.sin(t * 0.37) * 0.05,
      L.camZ - this.intro * 3.4,
    );
    cam.lookAt(L.camX * 0.55 + px * 0.2, L.lookY - this.intro * 0.3, this.avatarRoot.position.z * 0.6);
    this.sky.mesh.position.copy(cam.position);
  }

  dispose() {
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    this.avatar.dispose();
    this.particles.dispose();
    this.sky.dispose();
    this.rays.dispose();
    this.embers.dispose();
    this.motes.dispose();
    this._owned.forEach((o) => o.dispose());
  }
}
