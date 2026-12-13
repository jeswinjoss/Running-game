import * as THREE from 'three';
import { GlbCharacter } from '../entities/GlbCharacter.js';
import { DEVICE } from './device.js';
import { ParticleSystem } from '../entities/Particles.js';
import {
  makeGlowTexture, makeRayTexture,
  createSky, createRays, createFireflies, createPhaseState,
} from './gfx.js';

import { LOBBY } from './constants.js';
const AVATAR_SCALE = 1.18;           // on top of the model's own scale: about 2.9 m on the dais
const DAIS_TOP = 0.52;                // the top face of the upper dais disc (0.44 + 0.16 / 2): the runner's soles stand exactly on it
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const DISC_H = 0.07;                  // rotating turntable on top of the dais
const wrapAngle = (a) => a - Math.round(a / TAU) * TAU;   // into (-PI, PI]: easing back takes the short way round

/**
 * The lobby: a snowy Christmas night, with a big decorated tree, a cosy lodge, presents and a big animated avatar.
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
    this.autoYaw = 0;                   // turntable angle
    this.spinSpeed = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : LOBBY.spinSpeed;
    this.focus = 0; this.focusTarget = 0;   // camera close-up while the hero popup is open
    this.spinVel = 0;
    this.dragging = false;
    this._dragMoved = 0;
    this._dragStart = 0;
    this._lastX = 0;
    this.idleSince = 0;

    this.intro = 0;                     // 0..1 push-in while the run starts
    this.introActive = false;
    this._introDone = null;
    this.ringPulse = 0;
    this.layout = { camX: -1.3, camY: 2.2, camZ: 9.2, lookY: 1.85, fov: 32, shift: 1 };
    this.isMobile = DEVICE.mobile;

    this.phase = createPhaseState();   // filled with the Christmas-night look in _buildAtmosphere()
    this._buildAtmosphere();
    this._buildLights();
    this._buildWorld();
    this._buildAvatar();
    this._bindPointer();
  }

  _own(x) { this._owned.push(x); return x; }

  /* ----------------------------- build ----------------------------- */

  _buildAtmosphere() {
    // a hand-made Christmas-night phase: deep indigo sky fading to a warm pink-gold glow behind the hills
    const p = this.phase;
    const set = (k, v) => p[k].set(v);
    set('top', 0x050c2e); set('mid', 0x1a3470); set('hor', 0xf0a6b8); set('glow', 0xffe8c8);
    set('fog', 0x8a9ccc); set('hemiSky', 0xbcd0ff); set('hemiGround', 0xdfe8ff); set('sun', 0xfff0d0);
    p.stars = 1; p.glowI = 0.55; p.aurora = 0; p.expo = 1.2;

    this.glowTex = this._own(makeGlowTexture());
    this.sky = createSky(200);
    this.sky.apply(p);
    this.sky.mesh.material.uniforms.uSunDir.value.set(0.55, 0.3, -1).normalize();   // a big pale moon-glow
    this.sky.mesh.material.uniforms.uStars.value = 1;
    this.scene.add(this.sky.mesh);

    this.scene.fog = new THREE.Fog(new THREE.Color(0x7d90c4), 24, 125);

    this.rays = createRays(this._own(makeRayTexture()), [
      { x: -10, y: 13, z: -6, w: 5.5, h: 28, rot: 0.5, opacity: 0.1 },
      { x: 2, y: 14, z: -14, w: 6, h: 32, rot: 0.34, opacity: 0.09 },
      { x: 9, y: 13, z: -18, w: 5, h: 30, rot: 0.26, opacity: 0.07 },
    ]);
    this.scene.add(this.rays.group);

    // warm golden sparkles hovering in the clearing + icy glitter far away
    this.embers = createFireflies(this.glowTex, { count: 60, spread: [18, 8, 14], center: [0, 3, -2], color: 0xffd27a, size: 0.26 });
    this.motes = createFireflies(this.glowTex, { count: 70, spread: [60, 12, 60], center: [0, 4, -22], color: 0xbfe0ff, size: 0.34 });
    this.scene.add(this.embers.points, this.motes.points);

    this.particles = new ParticleSystem(this.scene, this.glowTex, 200, 0.34);

    // falling snow: normal blending so flakes stay white against the bright snow too
    const n = this.isMobile ? 380 : 800;
    this._snowN = n;
    const pos = new Float32Array(n * 3);
    this._snowSeed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 44;
      pos[i * 3 + 1] = Math.random() * 22;
      pos[i * 3 + 2] = -22 + Math.random() * 34;
      this._snowSeed[i * 3] = Math.random() * 6.28;
      this._snowSeed[i * 3 + 1] = 0.9 + Math.random() * 1.6;     // fall speed
      this._snowSeed[i * 3 + 2] = 0.3 + Math.random() * 0.9;     // sway
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this._snowGeo = this._own(sg);
    this.snow = new THREE.Points(sg, this._own(new THREE.PointsMaterial({
      map: this.glowTex, color: 0xffffff, size: this.isMobile ? 0.34 : 0.28, transparent: true, opacity: 0.95,
      depthWrite: false, sizeAttenuation: true, fog: false,
    })));
    this.snow.frustumCulled = false;
    this.snow.renderOrder = 4;
    this.scene.add(this.snow);
  }

  _buildLights() {
    const p = this.phase;
    this.scene.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, 1.05));

    const key = new THREE.DirectionalLight(0xffd6a8, 2.3);     // warm light from the lodge side
    key.position.set(-6, 6.5, 8);
    key.target.position.set(0, 1.5, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(this.isMobile ? 512 : 1024, this.isMobile ? 512 : 1024);
    const c = key.shadow.camera;
    c.left = -4; c.right = 4; c.top = 5; c.bottom = -3; c.near = 1; c.far = 25;
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0x8fb8ff, 2.2);     // icy moonlight rim
    rim.position.set(6, 5, -9);
    rim.target.position.set(0, 1.8, 0);
    this.scene.add(rim, rim.target);

    this.glowLight = new THREE.PointLight(0xff8a5a, 22, 8, 2);  // red-gold bounce from the festive ring
    this.glowLight.position.set(0, 0.9, 1.4);
    this.scene.add(this.glowLight);

    this.treeLight = new THREE.PointLight(0xffc070, 14, 18, 2);  // glow of the big tree
    this.treeLight.position.set(2.4, 5, -6);
    this.scene.add(this.treeLight);
  }

  _makeFestiveRing(size = 512) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const c = size / 2;
    g.lineCap = 'round';
    g.shadowBlur = 14;
    // outer holly-green ring, red ring, gold ring
    for (const [r, w, col] of [[size * 0.47, 5, '#5dff9a'], [size * 0.4, 3, '#ff5a5a'], [size * 0.31, 3, '#ffd873']]) {
      g.strokeStyle = col; g.shadowColor = col; g.lineWidth = w;
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
    }
    // little snowflakes between the outer rings
    const flake = (x, y, r, col) => {
      g.strokeStyle = col; g.shadowColor = col; g.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI;
        g.beginPath();
        g.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        g.stroke();
      }
    };
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = size * 0.435;
      flake(c + Math.cos(a) * rr, c + Math.sin(a) * rr, size * 0.022, i % 2 ? '#ffffff' : '#bfe3ff');
    }
    // inner 8-point star
    g.strokeStyle = '#ffffff'; g.shadowColor = '#ffe9a8'; g.lineWidth = 2.5;
    g.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 ? size * 0.12 : size * 0.285;
      const x = c + Math.cos(a) * rad, y = c + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  _makeCandyTexture() {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#e8283a';
    for (let i = -2; i < 8; i++) {
      g.beginPath();
      g.moveTo(0, i * 24 + 16); g.lineTo(64, i * 24 - 8); g.lineTo(64, i * 24 + 10); g.lineTo(0, i * 24 + 34);
      g.closePath(); g.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  _buildWorld() {
    const own = (x) => this._own(x);
    this.torches = [];   // twinkling string-light sprites (name kept: the update loop flickers them)

    const snowMat = own(new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 0.92, flatShading: true }));
    const iceMat = own(new THREE.MeshStandardMaterial({ color: 0xcfe3ff, roughness: 0.35, metalness: 0.05 }));
    const woodMat = own(new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.95, flatShading: true }));
    const redMat = own(new THREE.MeshStandardMaterial({ color: 0xd8283a, roughness: 0.6 }));

    // snow-covered ground with gentle sparkle noise baked into a tiling texture
    const gcv = document.createElement('canvas'); gcv.width = gcv.height = 256;
    const gg = gcv.getContext('2d');
    gg.fillStyle = '#e9f0ff'; gg.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const v = Math.random();
      gg.fillStyle = v < 0.6 ? 'rgba(160,185,235,0.18)' : 'rgba(255,255,255,0.55)';
      gg.beginPath(); gg.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 0, 6.3); gg.fill();
    }
    const groundTex = own(new THREE.CanvasTexture(gcv));
    groundTex.colorSpace = THREE.SRGBColorSpace;
    groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
    groundTex.repeat.set(30, 30);
    const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(240, 240)), own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: groundTex, roughness: 1 })));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // packed-snow path leading away into the hills
    const path = new THREE.Mesh(own(new THREE.BoxGeometry(5.5, 0.08, 90)), own(new THREE.MeshStandardMaterial({ color: 0xc9d8f5, roughness: 0.7 })));
    path.position.set(0, 0.02, -45);
    path.receiveShadow = true;
    this.scene.add(path);

    // dais: a snowy wooden platform with a candy-stripe rim
    const candy = own(this._makeCandyTexture());
    const rimTex = candy.clone(); rimTex.repeat.set(28, 1); rimTex.needsUpdate = true; own(rimTex);
    const dais1 = new THREE.Mesh(own(new THREE.CylinderGeometry(2.5, 2.7, 0.36, 48)), own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: rimTex, roughness: 0.55 })));
    dais1.position.y = 0.18; dais1.receiveShadow = true; dais1.castShadow = true;
    const dais2 = new THREE.Mesh(own(new THREE.CylinderGeometry(2.0, 2.1, 0.16, 48)), own(new THREE.MeshStandardMaterial({ color: 0xf6f9ff, roughness: 0.9 })));
    dais2.position.y = 0.44; dais2.receiveShadow = true;
    const trim = new THREE.Mesh(own(new THREE.TorusGeometry(2.48, 0.05, 8, 64)), own(new THREE.MeshBasicMaterial({ color: 0xffd873 })));
    trim.rotation.x = Math.PI / 2; trim.position.y = 0.37;
    this.scene.add(dais1, dais2, trim);

    this.runeTex = own(this._makeFestiveRing());
    this.runeMat = own(new THREE.MeshBasicMaterial({ map: this.runeTex, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.runes = new THREE.Mesh(own(new THREE.PlaneGeometry(4.5, 4.5)), this.runeMat);
    this.runes.rotation.x = -Math.PI / 2; this.runes.position.y = DAIS_TOP + 0.012;
    this.scene.add(this.runes);

    this.columnMat = own(new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.035, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    const column = new THREE.Mesh(own(new THREE.CylinderGeometry(1.7, 2.0, 7, 32, 1, true)), this.columnMat);
    column.position.y = 3.6;
    this.scene.add(column);

    // the warm glow lies flat on the platform (it used to be a camera-facing sprite at knee height, which washed over the runner's legs)
    this.floorGlow = new THREE.Mesh(own(new THREE.PlaneGeometry(7, 7)), own(new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0xff9a6a, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    this.floorGlow.rotation.x = -Math.PI / 2; this.floorGlow.position.set(0, 0.2, 0);   // under the dais top: only the part beyond the platform edge shows
    this.scene.add(this.floorGlow);

    // soft contact shadow under the runner's feet: grounds him on the platform even where the real shadow does not fall
    const blobCv = document.createElement('canvas'); blobCv.width = blobCv.height = 64;
    const bg = blobCv.getContext('2d');
    const grad = bg.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    bg.fillStyle = grad; bg.fillRect(0, 0, 64, 64);
    const blobTex = own(new THREE.CanvasTexture(blobCv));
    this.contactShadow = new THREE.Mesh(own(new THREE.PlaneGeometry(1.7, 1.7)), own(new THREE.MeshBasicMaterial({ map: blobTex, color: 0x1a2030, transparent: true, opacity: 0.5, depthWrite: false, fog: false })));
    this.contactShadow.rotation.x = -Math.PI / 2; this.contactShadow.position.set(0, DAIS_TOP + 0.006, 0);
    this.contactShadow.renderOrder = 1;
    this.scene.add(this.contactShadow);

    // turntable: carries the runner; the gold studs make its rotation visible
    this.turntable = new THREE.Group(); this.turntable.position.y = DAIS_TOP;
    const disc = new THREE.Mesh(own(new THREE.CylinderGeometry(1.15, 1.2, DISC_H, 40)), own(new THREE.MeshStandardMaterial({ color: 0x8f856c, roughness: 0.6, metalness: 0.15 })));
    disc.position.y = DISC_H / 2; disc.receiveShadow = true;
    const gold = own(new THREE.MeshStandardMaterial({ color: 0xffd36a, emissive: 0x7a5200, roughness: 0.35, metalness: 0.6 }));
    const edge = new THREE.Mesh(own(new THREE.TorusGeometry(1.15, 0.025, 6, 48)), gold);
    edge.rotation.x = Math.PI / 2; edge.position.y = DISC_H;
    this.turntable.add(disc, edge);
    const stud = own(new THREE.BoxGeometry(0.16, 0.02, 0.07));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, m = new THREE.Mesh(stud, gold);
      m.position.set(Math.cos(a) * 0.96, DISC_H + 0.008, Math.sin(a) * 0.96); m.rotation.y = -a; this.turntable.add(m);
    }
    this.scene.add(this.turntable);
    this.contactShadow.position.y = DAIS_TOP + DISC_H + 0.006;
    const fill = new THREE.DirectionalLight(0xfff1e0, 0.7); fill.position.set(-2, 3, 6); this.scene.add(fill);

    // ---- helper: a decorated pine (stacked cones + snow caps), returns a group ----
    const coneGeo = own(new THREE.ConeGeometry(1, 1, 9));
    const pineMats = [0x1c5a3a, 0x246b44, 0x2b7a4a].map((c) => own(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true })));
    const makePine = (tiers, matIdx = 1) => {
      const grp = new THREE.Group();
      const trunk = new THREE.Mesh(own(new THREE.CylinderGeometry(0.28, 0.4, 1.2, 8)), woodMat);
      trunk.position.y = 0.6; grp.add(trunk);
      let y = 0.9;
      for (let i = 0; i < tiers; i++) {
        const k = 1 - i / tiers;
        const r = 0.9 + k * 1.9, h = 1.7 + k * 0.5;
        const cone = new THREE.Mesh(coneGeo, pineMats[(matIdx + i) % 3]);
        cone.scale.set(r, h, r); cone.position.y = y + h / 2; cone.castShadow = false; grp.add(cone);
        const cap = new THREE.Mesh(coneGeo, snowMat);          // snow resting on the upper half of each tier
        cap.scale.set(r * 0.62, h * 0.52, r * 0.62); cap.position.y = y + h * 0.74; cap.rotation.y = i; grp.add(cap);
        y += h * 0.62;
      }
      grp.userData.top = y + 1.0;
      return grp;
    };

    // ---- the hero Christmas tree, centred behind the avatar ----
    const hero = makePine(5, 1);
    hero.scale.setScalar(1.8);
    const heroTop = hero.userData.top * 1.8;
    hero.position.set(3.2, 0, -17);
    this.scene.add(hero);
    const bulbCols = [0xff3b4e, 0xffd24a, 0x4ab8ff, 0xff7ad9, 0x6dff9a];
    const bulbGeo = own(new THREE.SphereGeometry(0.2, 10, 8));
    const bulbs = new THREE.InstancedMesh(bulbGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })), 70);
    const o = new THREE.Object3D(), col = new THREE.Color();
    for (let i = 0; i < 70; i++) {
      const f = i / 70;                       // spiral up the tree
      const ang = f * Math.PI * 2 * 5.5;
      const yy = 1.6 + f * (heroTop - 3.6);
      const rr = (1 - (yy - 1.2) / (heroTop - 0.8)) * 4.4 * 0.82 + 0.15;
      o.position.set(hero.position.x + Math.cos(ang) * rr, yy, hero.position.z + Math.sin(ang) * rr * 0.9 + 0.5);
      o.scale.setScalar(1.3 + Math.random() * 0.6); o.updateMatrix();
      bulbs.setMatrixAt(i, o.matrix);
      col.set(bulbCols[i % bulbCols.length]); bulbs.setColorAt(i, col);
      if (i % 2 === 0) {
        const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: bulbCols[i % bulbCols.length], transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
        s.scale.set(2.2, 2.2, 1); s.position.copy(o.position);
        s.userData = { phase: Math.random() * 6, size: 2.2, tw: true };
        this.scene.add(s); this.torches.push(s);
      }
    }
    bulbs.frustumCulled = false;
    this.scene.add(bulbs);
    // golden star on top
    const star = new THREE.Mesh(own(new THREE.OctahedronGeometry(0.75, 0)), own(new THREE.MeshBasicMaterial({ color: 0xffe27a, fog: false })));
    star.scale.set(1, 1.25, 0.5); star.position.set(hero.position.x, heroTop + 0.4, hero.position.z);
    this.scene.add(star); this.heroStar = star;
    const starGlow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    starGlow.scale.set(7, 7, 1); starGlow.position.copy(star.position);
    starGlow.userData = { phase: 0, size: 7, tw: false };
    this.scene.add(starGlow); this.torches.push(starGlow);
    this.treeLight.position.set(hero.position.x, heroTop * 0.45, hero.position.z + 5);

    // ---- cosy snow-covered lodge on the left, with warm glowing windows ----
    const lodge = new THREE.Group();
    const wall = new THREE.Mesh(own(new THREE.BoxGeometry(8, 4, 6)), own(new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 1, flatShading: true })));
    wall.position.y = 2;
    const roof = new THREE.Mesh(own(new THREE.ConeGeometry(1, 1, 4)), redMat);
    roof.scale.set(6.6, 2.6, 6.6); roof.rotation.y = Math.PI / 4; roof.position.y = 5.3;
    const roofSnow = new THREE.Mesh(own(new THREE.ConeGeometry(1, 1, 4)), snowMat);
    roofSnow.scale.set(6.9, 1.7, 6.9); roofSnow.rotation.y = Math.PI / 4; roofSnow.position.y = 5.75;
    const chimney = new THREE.Mesh(own(new THREE.BoxGeometry(0.9, 2, 0.9)), own(new THREE.MeshStandardMaterial({ color: 0x7a5a50, roughness: 1 })));
    chimney.position.set(2, 6.2, -1);
    const chimneyCap = new THREE.Mesh(own(new THREE.BoxGeometry(1.1, 0.25, 1.1)), snowMat);
    chimneyCap.position.set(2, 7.3, -1);
    lodge.add(wall, roof, roofSnow, chimney, chimneyCap);
    const winMat = own(new THREE.MeshBasicMaterial({ color: 0xffc35a, fog: false }));
    for (const [wx, wy] of [[-2.4, 2.4], [2.4, 2.4]]) {
      const w = new THREE.Mesh(own(new THREE.PlaneGeometry(1.3, 1.3)), winMat);
      w.position.set(wx, wy, 3.02); lodge.add(w);
      const frame = new THREE.Mesh(own(new THREE.BoxGeometry(1.5, 1.5, 0.05)), own(new THREE.MeshStandardMaterial({ color: 0xfff6e8 })));
      frame.position.set(wx, wy, 3.0); lodge.add(frame);
      const wg = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffa24a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
      wg.scale.set(5, 5, 1); wg.position.set(wx, wy, 3.3); lodge.add(wg);
      wg.userData = { phase: Math.random() * 6, size: 5, tw: false }; this.torches.push(wg);
    }
    const doorM = new THREE.Mesh(own(new THREE.BoxGeometry(1.3, 2.3, 0.1)), redMat);
    doorM.position.set(0, 1.15, 3.03); lodge.add(doorM);
    const wreath = new THREE.Mesh(own(new THREE.TorusGeometry(0.34, 0.1, 8, 20)), own(new THREE.MeshStandardMaterial({ color: 0x1f7a3c, roughness: 0.9 })));
    wreath.position.set(0, 1.9, 3.12); lodge.add(wreath);
    const bow = new THREE.Mesh(own(new THREE.SphereGeometry(0.12, 8, 6)), redMat);
    bow.position.set(0, 1.55, 3.15); lodge.add(bow);
    lodge.position.set(-10, 0, -16);
    lodge.rotation.y = 0.35;
    this.scene.add(lodge);
    this.lodge = lodge;

    // roofline fairy lights along the lodge eaves
    for (let i = 0; i < 9; i++) {
      const lx = -3.2 + i * 0.8;
      const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: bulbCols[i % bulbCols.length], transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
      s.scale.set(0.9, 0.9, 1); s.position.set(lx, 4.0 - Math.abs(Math.sin(i * 1.3)) * 0.12, 3.25);
      s.userData = { phase: i * 0.9, size: 0.9, tw: true };
      lodge.add(s); this.torches.push(s);
    }

    // ---- far hills: snowy ridges fading into the horizon glow ----
    const base = new THREE.Color(0x30467a);
    [[-58, 150, 22, 9, 0.28], [-74, 190, 30, 11, 0.5], [-96, 240, 40, 12, 0.7]].forEach(([z, w, b, vary, mix], i) => {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -6);
      const steps = 44;
      for (let k = 0; k <= steps; k++) {
        const h = b + (Math.sin(k * 0.7 + i * 2) * 0.5 + Math.sin(k * 0.23 + i) * 0.5 + (Math.random() - 0.5) * 0.6) * vary;
        shape.lineTo(-w / 2 + (w * k) / steps, h);
      }
      shape.lineTo(w / 2, -6);
      const m = new THREE.Mesh(own(new THREE.ShapeGeometry(shape)), own(new THREE.MeshBasicMaterial({ color: base.clone().lerp(this.phase.hor, mix) })));
      m.position.set(0, 0, z);
      this.scene.add(m);
    });

    this._buildForest(own, makePine);
    this._buildPresents(own);
    this._buildSnowmen(own, snowMat, redMat);
    this._buildLamps(own, candy);
    this._buildMist(own);
  }

  _buildForest(own, makePine) {
    // a snowy pine forest, instanced so it costs three draw calls
    const coneGeo = own(new THREE.ConeGeometry(1, 1, 8));
    const trunkGeo = own(new THREE.CylinderGeometry(0.3, 0.45, 1.6, 6));
    const bark = own(new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1, flatShading: true }));
    const leaf = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }));
    const snowC = own(new THREE.MeshStandardMaterial({ color: 0xf0f5ff, roughness: 0.95, flatShading: true }));
    const tints = [0x174d38, 0x1f5f42, 0x2a6e48, 0x1c4f50, 0x24603a];
    const spots = [];
    for (let i = 0; i < (this.isMobile ? 36 : 56); i++) {
      let x = (Math.random() - 0.5) * 100;
      if (Math.abs(x) < 7.5) x += Math.sign(x || 1) * 9;
      if (x > -20 && x < 1 && Math.random() < 0.6) x += 22;   // keep the lodge & hero tree area breathable
      spots.push({ x, z: -12 - Math.random() * 56, s: 0.8 + Math.random() * 1.0 });
    }
    spots.push({ x: 11, z: -7, s: 0.9 }, { x: -9, z: -8, s: 0.8 }, { x: 15, z: -3, s: 1.0 });

    const n = spots.length, tiers = 3;
    const trunks = new THREE.InstancedMesh(trunkGeo, bark, n);
    const layers = [], caps = [];
    for (let k = 0; k < tiers; k++) {
      layers.push(new THREE.InstancedMesh(coneGeo, leaf, n));
      caps.push(new THREE.InstancedMesh(coneGeo, snowC, n));
    }
    const o = new THREE.Object3D(), col = new THREE.Color();
    const m = new THREE.Matrix4(), t = new THREE.Matrix4();
    const put = (mesh, i, x, y, z, sx, sy, sz) => {
      o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(0, 0, 0); o.updateMatrix();
      m.multiplyMatrices(t, o.matrix); mesh.setMatrixAt(i, m);
    };
    spots.forEach((p, i) => {
      o.position.set(p.x, 0, p.z); o.scale.setScalar(p.s); o.rotation.set(0, Math.random() * 3, 0); o.updateMatrix(); t.copy(o.matrix);
      put(trunks, i, 0, 0.8, 0, 1, 1, 1);
      col.set(tints[(Math.random() * tints.length) | 0]);
      for (let k = 0; k < tiers; k++) {
        const r = 2.9 - k * 0.75, h = 4 - k * 0.5, y = 1.4 + k * 2.3;
        put(layers[k], i, 0, y + h / 2, 0, r, h, r);
        layers[k].setColorAt(i, col);
        put(caps[k], i, 0, y + h * 0.7, 0, r * 0.62, h * 0.48, r * 0.62);
      }
    });
    [trunks, ...layers, ...caps].forEach((mesh) => { mesh.frustumCulled = false; this.scene.add(mesh); });

    // a few of the nearer pines get their own string of coloured lights
    const cols = [0xff4a5a, 0xffd24a, 0x5ab8ff, 0xff7ad9, 0x6dff9a];
    const lightPines = spots.filter((p) => p.z > -34 && Math.abs(p.x) > 6).slice(0, this.isMobile ? 4 : 8);
    for (const p of lightPines) {
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + p.x, yy = 2.2 + k * 1.1 * p.s, rr = (2.4 - k * 0.28) * p.s;
        const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: cols[(k + Math.abs(p.z | 0)) % 5], transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
        s.scale.set(0.8, 0.8, 1);
        s.position.set(p.x + Math.cos(a) * Math.max(0.3, rr), yy, p.z + Math.sin(a) * Math.max(0.3, rr));
        s.userData = { phase: Math.random() * 6, size: 0.8, tw: true };
        this.scene.add(s); this.torches.push(s);
      }
    }

    // snowy bushes ringing the clearing
    const bushGeo = own(new THREE.IcosahedronGeometry(1, 1));
    const bushes = new THREE.InstancedMesh(bushGeo, snowC, 26);
    for (let i = 0; i < 26; i++) {
      const a = Math.PI + Math.random() * Math.PI, r = 5.5 + Math.random() * 9;
      const s = 0.35 + Math.random() * 0.6;
      o.position.set(Math.cos(a) * r * 1.3, 0.25 * s, Math.sin(a) * r * 0.6 - 1); o.scale.set(s * 1.4, s * 0.7, s); o.rotation.set(0, Math.random() * 3, 0); o.updateMatrix();
      bushes.setMatrixAt(i, o.matrix);
    }
    bushes.frustumCulled = false;
    this.scene.add(bushes);
  }

  _buildPresents(own) {
    // gift boxes in random colours with gold ribbons, scattered round the dais
    const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
    const n = 12;
    const boxes = new THREE.InstancedMesh(boxGeo, own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })), n);
    const ribbonMat = own(new THREE.MeshStandardMaterial({ color: 0xffd873, roughness: 0.35, metalness: 0.3 }));
    const rib1 = new THREE.InstancedMesh(boxGeo, ribbonMat, n);
    const rib2 = new THREE.InstancedMesh(boxGeo, ribbonMat, n);
    const cols = [0xd8283a, 0x1f8a4c, 0x2f6fe0, 0x8a3ad8, 0xf0f0ff, 0xe8801a];
    const o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 0.95 + (i / n) * Math.PI * 1.1 + Math.random() * 0.2;   // behind and beside the dais, never between it and the camera
      const r = 3.6 + Math.random() * 2.4;
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.75 - 0.5;
      const s = 0.3 + Math.random() * 0.4, ry = Math.random() * 3;
      o.rotation.set(0, ry, 0);
      o.position.set(x, s / 2, z); o.scale.set(s, s, s); o.updateMatrix(); boxes.setMatrixAt(i, o.matrix);
      o.scale.set(s * 1.04, s * 1.04, s * 0.16); o.updateMatrix(); rib1.setMatrixAt(i, o.matrix);
      o.scale.set(s * 0.16, s * 1.05, s * 1.04); o.updateMatrix(); rib2.setMatrixAt(i, o.matrix);
      c.set(cols[i % cols.length]); boxes.setColorAt(i, c);
    }
    [boxes, rib1, rib2].forEach((mm) => { mm.frustumCulled = false; mm.castShadow = true; mm.receiveShadow = true; this.scene.add(mm); });
  }

  _buildSnowmen(own, snowMat, redMat) {
    const sph = own(new THREE.SphereGeometry(1, 18, 14));
    const coal = own(new THREE.MeshStandardMaterial({ color: 0x15151c, roughness: 0.8 }));
    const carrot = own(new THREE.MeshStandardMaterial({ color: 0xff8a2a, roughness: 0.7 }));
    const coneG = own(new THREE.ConeGeometry(0.08, 0.5, 8));
    const hatBrim = own(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 16));
    const hatTop = own(new THREE.CylinderGeometry(0.28, 0.3, 0.4, 16));
    const scarfG = own(new THREE.TorusGeometry(0.4, 0.09, 8, 20));
    const eyeG = own(new THREE.SphereGeometry(0.05, 6, 6));
    const makeMan = (x, z, s, ry) => {
      const g = new THREE.Group();
      const b1 = new THREE.Mesh(sph, snowMat); b1.scale.setScalar(0.72); b1.position.y = 0.7;
      const b2 = new THREE.Mesh(sph, snowMat); b2.scale.setScalar(0.52); b2.position.y = 1.7;
      const b3 = new THREE.Mesh(sph, snowMat); b3.scale.setScalar(0.38); b3.position.y = 2.38;
      const nose = new THREE.Mesh(coneG, carrot); nose.rotation.x = Math.PI / 2; nose.position.set(0, 2.38, 0.5);
      const e1 = new THREE.Mesh(eyeG, coal); e1.position.set(-0.13, 2.5, 0.34);
      const e2 = new THREE.Mesh(eyeG, coal); e2.position.set(0.13, 2.5, 0.34);
      const scarf = new THREE.Mesh(scarfG, redMat); scarf.rotation.x = Math.PI / 2; scarf.position.y = 2.05; scarf.scale.set(0.95, 0.95, 1.2);
      const brim = new THREE.Mesh(hatBrim, coal); brim.position.y = 2.7;
      const top = new THREE.Mesh(hatTop, coal); top.position.y = 2.93;
      for (let k = 0; k < 3; k++) {
        const bt = new THREE.Mesh(eyeG, coal); bt.position.set(0, 1.9 - k * 0.3, 0.52 - k * 0.02); g.add(bt);
      }
      g.add(b1, b2, b3, nose, e1, e2, scarf, brim, top);
      g.position.set(x, 0, z); g.scale.setScalar(s); g.rotation.y = ry;
      g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
      this.scene.add(g);
    };
    makeMan(-6.2, -4.5, 0.9, 0.5);
    makeMan(-7.4, -3.4, 0.55, 0.7);
  }

  _buildLamps(own, candy) {
    // candy-cane lamp posts lining the approach path, each with a warm glowing bulb
    const poleTex = candy.clone(); poleTex.repeat.set(1, 3); poleTex.needsUpdate = true; own(poleTex);
    const poleMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: poleTex, roughness: 0.5 }));
    const poleGeo = own(new THREE.CylinderGeometry(0.09, 0.09, 3.4, 10));
    const hookGeo = own(new THREE.TorusGeometry(0.4, 0.09, 8, 14, Math.PI));
    for (let i = 0; i < 6; i++) {
      for (const sx of [-1, 1]) {
        const x = sx * 3.4, z = -9 - i * 7;
        const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.set(x, 1.7, z);
        const hook = new THREE.Mesh(hookGeo, poleMat); hook.position.set(x - sx * 0.4, 3.4, z); hook.rotation.z = sx > 0 ? 0 : 0;
        if (sx > 0) hook.rotation.y = Math.PI;
        this.scene.add(pole, hook);
        const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffc468, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
        s.scale.set(1.8, 1.8, 1); s.position.set(x - sx * 0.8, 3.1, z);
        s.userData = { phase: Math.random() * 6, size: 1.8, tw: false };
        this.scene.add(s); this.torches.push(s);
      }
    }
  }

  _buildMist(own) {
    this.mist = [];
    const geo = own(new THREE.PlaneGeometry(1, 1));
    const color = new THREE.Color(0xc8d6f5);   // cold low-lying snow mist
    for (let i = 0; i < (this.isMobile ? 4 : 6); i++) {
      const mat = own(new THREE.MeshBasicMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.13, depthWrite: false, fog: false }));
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
    this.avatarRoot.position.set(0, DAIS_TOP + DISC_H, 0);
    this.avatar = new GlbCharacter();             // Explorer Jay, detailed version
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
    };
    window.addEventListener('pointermove', this._onMove, { passive: true });
    window.addEventListener('pointerdown', this._onDown, { passive: true });
    window.addEventListener('pointerup', this._onUp, { passive: true });
    window.addEventListener('pointercancel', this._onUp, { passive: true });
  }

  /** Cheaper lobby for slow devices (Battery saver, or Auto graphics had to cut the resolution). */
  setLite(on) {
    if (on === this._lite) return;
    this._lite = on;
    this.keyLight.castShadow = !on;
    this.rays.group.visible = !on;
    this.motes.points.visible = !on;
  }

  /** Called whenever the lobby becomes the visible view. */
  enter() {
    this.active = true;
    this.introActive = false;
    this._introDone = null;
    this.intro = 0;
    this.spin = this.spinVel = this.autoYaw = this.focus = this.focusTarget = 0;
    this.avatarRoot.position.set(0, DAIS_TOP + DISC_H, 0);
    this.avatar.setMode('idle');
    this.particles.clear();
  }

  setFocus(on) { this.focusTarget = on ? 1 : 0; }
  leave() { this.active = false; this.dragging = false; }

  /** Avatar breaks into a run and the camera pushes in; onDone fires when it is time to start the real run. */
  playIntro(onDone) {
    if (this.introActive) return;
    this.introActive = true;
    this.introT = 0;
    this._introDone = onDone;
    this.dragging = false;
    this.spin = wrapAngle(this.spin + this.autoYaw);
    this.autoYaw = this.focusTarget = 0;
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
      camY: lerp(2.6, 2.25, shift),
      camZ: lerp(9.0, 8.2, shift),
      lookY: lerp(2.05, 2.0, shift),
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

    // drag adds to the turntable angle (with inertia); the slow rotation carries on from wherever it was left
    if (!this.dragging) {
      this.spin += this.spinVel * dt * 60;   // spinVel is "radians per frame at 60 fps"
      this.spinVel *= Math.exp(-5 * dt);
      if (!this.introActive) this.autoYaw = (this.autoYaw + this.spinSpeed * dt) % TAU;
    }
    this.focus += (this.focusTarget - this.focus) * (1 - Math.exp(-5 * dt));

    // the avatar only breathes (the idle clip): no waving, no jumping, no raised hands
    if (!this.introActive) this.avatar.setMode('idle');

    // intro run-out
    let yaw;
    const faceYaw = Math.PI + (-0.32 * L.shift - 0.05) + this._ptr.x * 0.3 + this.spin + this.autoYaw;
    this.turntable.rotation.y = this.spin + this.autoYaw;
    if (this.introActive) {
      this.introT += dt;
      const k = clamp(this.introT / 0.85, 0, 1);
      const e = k * k * (3 - 2 * k);
      this.intro = e;
      // turn from facing the camera round to facing down the track (2*PI == facing -z)
      yaw = lerp(faceYaw, wrapAngle(faceYaw - Math.PI) > 0 ? TAU : 0, clamp(this.introT / 0.35, 0, 1));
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
    this.contactShadow.visible = !this.introActive;   // he runs off the platform: the shadow stays behind
    this._ctx.speed = this.introActive ? 1.35 : 1;
    this.avatar.update(dt, this._ctx);

    // rune ring + glow lights react to the avatar's celebrations
    this.ringPulse = Math.max(0, this.ringPulse - dt * 1.6);
    this.runes.rotation.z = -t * 0.18;
    const pulse = 0.85 + Math.sin(t * 1.6) * 0.12 + this.ringPulse * 0.6;
    this.runeMat.opacity = clamp(pulse, 0, 1);
    this.columnMat.opacity = 0.03 + this.ringPulse * 0.12 + Math.sin(t * 1.3) * 0.015;
    this.floorGlow.material.opacity = 0.28 + this.ringPulse * 0.4 + Math.sin(t * 1.6) * 0.06;
    this.glowLight.intensity = 20 + this.ringPulse * 30 + Math.sin(t * 2.1) * 3;

    // twinkling Christmas lights (and gently pulsing window / lamp glows)
    for (const s of this.torches) {
      const u = s.userData;
      const f = u.tw
        ? 0.75 + Math.sin(t * 3 + u.phase * 2) * 0.28 + Math.sin(t * 7.3 + u.phase) * 0.1
        : 1 + Math.sin(t * 2 + u.phase) * 0.05;
      s.scale.set(u.size * f, u.size * f, 1);
    }
    if (this.heroStar) { this.heroStar.rotation.y = t * 0.9; }
    // falling snow (constants hoisted out of the per-flake loop)
    {
      const a = this._snowGeo.attributes.position.array, sd = this._snowSeed;
      const n = this._snowN, t07 = t * 0.7, swayDt = dt * 0.6;
      for (let i = 0, k = 0; i < n; i++, k += 3) {
        const y = a[k + 1] - sd[k + 1] * dt;
        a[k] += Math.sin(t07 + sd[k]) * sd[k + 2] * swayDt;
        if (y < 0) { a[k + 1] = 20 + Math.random() * 3; a[k] = (Math.random() - 0.5) * 44; }
        else a[k + 1] = y;
      }
      this._snowGeo.attributes.position.needsUpdate = true;
    }
    // drifting mist
    for (const m of this.mist) {
      m.position.x = m.userData.base + Math.sin(t * m.userData.speed) * 5;
    }
    this.sky.update(t);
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
      L.camZ - this.intro * 3.4 - this.focus * 1.3 + Math.max(0, 0.55 - cam.aspect) * 6,   // step back on very tall screens
    );
    cam.lookAt(L.camX * 0.55 + px * 0.2, L.lookY - this.intro * 0.3 - this.focus * 0.5, this.avatarRoot.position.z * 0.6);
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
