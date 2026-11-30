import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * The runner: a stylised explorer with smooth capsule limbs, a face and an inked outline.
 * Each character has its OWN silhouette through a "gear" set (headwear + back/body accessories):
 *
 *   explorer  fedora, bedroll backpack, streaming scarf
 *   ranger    green hood, shoulder mantle, arrow quiver, stubble
 *   scout     peaked cap with goggles, bandana, messenger bag
 *   relic     pith helmet, gold pauldrons, glowing amulet, flowing cape
 *
 * Skeleton (character faces -z, stands on y = 0):
 *   root            whole-body pose (slide / stumble rotate here, pivot at the feet)
 *    └ body         hips; bobs up and down
 *       ├ torso     leans / twists / banks; carries head, arms and the body gear
 *       └ legs      hip pivot -> knee pivot -> boot
 *
 * Animation is purely procedural: setMode() picks a target pose each frame and every joint is
 * damped towards it, so mode changes blend smoothly. Gear is rebuilt only when the gear type changes.
 */

const BODY_Y = 1.04;
const OUTLINE = 0x140e0a;
const MIN_SHADOW_RADIUS = 0.14;   // parts smaller than this (eyes, buckles, fingertips...) don't cast shadows: they are invisible in the shadow map but cost draw calls
const DEFAULT_SKIN = { gear: 'explorer', shirt: 0xc2562c, pants: 0x3b4a63, hat: 0x7a5a33, pack: 0x4f6b3a, skin: 0xe0ac80, accent: 0xf0c348, hair: 0x3a2417 };

const POSE_KEYS = [
  'rootX', 'rootY', 'bodyY', 'lean', 'twist', 'roll', 'headX', 'headY', 'breath',
  'lhip', 'rhip', 'lknee', 'rknee', 'lsh', 'rsh', 'lshz', 'rshz', 'lel', 'rel', 'spread',
];

export class Character {
  constructor(skin = DEFAULT_SKIN, { outline = true } = {}) {
    this.root = new THREE.Group();
    this.mode = 'idle';
    this.phase = 0;
    this.time = 0;
    this.look = { x: 0, y: 0 };      // desired head look direction, -1..1
    this._look = { x: 0, y: 0 };     // smoothed
    this.p = {};                     // current pose
    this._T = {};                    // reusable target pose (no per-frame allocation)
    POSE_KEYS.forEach((k) => { this.p[k] = 0; this._T[k] = 0; });
    this._geo = [];
    this._mat = [];
    this._gearGeo = [];
    this._geoSink = null;
    this._outlines = [];             // inverted-hull outline meshes of the body
    this._gearOutlines = [];         // ...and of the swappable gear
    this._outlinesOn = true;
    this.scarf = [];
    this.cape = [];
    this.gear = null;
    this._outline = outline;
    this._outlineMat = outline ? this._track(new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide })) : null;
    this._build({ ...DEFAULT_SKIN, ...skin });
  }

  /* ----------------------------- building ----------------------------- */

  _track(x) { (x.isMaterial ? this._mat : (this._geoSink || this._geo)).push(x); return x; }
  _std(color, opts = {}) { return this._track(new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, ...opts })); }

  /** Create a mesh (optionally with an inverted-hull outline) and attach it. */
  _part(parent, geometry, material, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, outline = true, shadow = true } = {}) {
    this._track(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(rx, ry, rz);
    if (shadow) {
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      shadow = geometry.boundingSphere.radius * Math.max(sx, sy, sz) >= MIN_SHADOW_RADIUS;
    }
    mesh.castShadow = shadow;
    // parts never move relative to their pivot: bake the local matrix once instead of re-composing it every frame
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    if (this._outline && outline) {
      const o = new THREE.Mesh(geometry, this._outlineMat);
      o.scale.setScalar(1.075);
      o.updateMatrix();
      o.matrixAutoUpdate = false;
      o.visible = this._outlinesOn;
      mesh.add(o);
      (this._geoSink ? this._gearOutlines : this._outlines).push(o);
    }
    parent.add(mesh);
    return mesh;
  }

  _pivot(parent, x, y, z = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  _limb(parent, radius, length, material) {
    return this._part(parent, new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10), material, { y: -length / 2 });
  }

  _build(c) {
    const m = this.m = {
      skin: this._std(c.skin, { roughness: 0.55 }),
      shirt: this._std(c.shirt),
      pants: this._std(c.pants),
      hat: this._std(c.hat, { roughness: 0.8 }),
      hood: this._std(c.hat, { roughness: 0.9, side: THREE.DoubleSide }),
      pack: this._std(c.pack),
      accent: this._std(c.accent, { roughness: 0.7 }),
      glow: this._std(c.accent, { roughness: 0.3, emissive: c.accent, emissiveIntensity: 1.6 }),
      hair: this._std(c.hair, { roughness: 0.8 }),
      leather: this._std(0x3a2616, { roughness: 0.75 }),
      boot: this._std(0x2b1d14, { roughness: 0.7 }),
      gold: this._std(0xe8b93c, { roughness: 0.3, metalness: 0.8 }),
      lens: this._track(new THREE.MeshStandardMaterial({ color: 0x9fe8ff, roughness: 0.1, metalness: 0.5, emissive: 0x2a8fb0, emissiveIntensity: 0.6 })),
      eye: this._track(new THREE.MeshBasicMaterial({ color: 0x1a1210 })),
      white: this._track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
      mouth: this._track(new THREE.MeshBasicMaterial({ color: 0x5a2a20 })),
    };

    this.body = this._pivot(this.root, 0, BODY_Y);
    this.torso = this._pivot(this.body, 0, 0.02);

    /* ---- legs ---- */
    const makeLeg = (side) => {
      const hip = this._pivot(this.body, side * 0.17, -0.02);
      this._limb(hip, 0.15, 0.52, m.pants);
      const knee = this._pivot(hip, 0, -0.5);
      this._limb(knee, 0.125, 0.5, m.pants);
      this._part(knee, new RoundedBoxGeometry(0.27, 0.17, 0.46, 3, 0.06), m.boot, { y: -0.5, z: -0.07 });
      this._part(knee, new THREE.CylinderGeometry(0.15, 0.14, 0.12, 12), m.leather, { y: -0.4, outline: false });
      return { hip, knee };
    };
    const L = makeLeg(-1), R = makeLeg(1);
    this.legL = L.hip; this.kneeL = L.knee; this.legR = R.hip; this.kneeR = R.knee;

    /* ---- torso ---- */
    this._part(this.torso, new THREE.CapsuleGeometry(0.3, 0.4, 6, 14), m.shirt, { y: 0.46, sx: 1.06, sz: 0.74 });
    this._part(this.torso, new THREE.CylinderGeometry(0.315, 0.315, 0.1, 18), m.leather, { y: 0.1, sx: 1.06, sz: 0.76, outline: false });
    this._part(this.torso, new THREE.BoxGeometry(0.11, 0.09, 0.03), m.gold, { y: 0.1, z: -0.245, outline: false });
    this._part(this.torso, new THREE.CylinderGeometry(0.1, 0.12, 0.14, 10), m.skin, { y: 0.97, outline: false });

    /* ---- head ---- */
    this.head = this._pivot(this.torso, 0, 1.2);
    this._part(this.head, new THREE.SphereGeometry(0.33, 24, 18), m.skin, { sy: 1.04, sz: 0.98 });
    this._part(this.head, new THREE.SphereGeometry(0.335, 18, 14), m.hair, { y: 0.045, z: 0.05, sy: 0.9, outline: false });
    this._part(this.head, new THREE.SphereGeometry(0.07, 8, 8), m.skin, { x: -0.32, y: -0.01, sz: 0.7, outline: false });
    this._part(this.head, new THREE.SphereGeometry(0.07, 8, 8), m.skin, { x: 0.32, y: -0.01, sz: 0.7, outline: false });
    for (const s of [-1, 1]) {
      this._part(this.head, new THREE.SphereGeometry(0.052, 10, 8), m.eye, { x: s * 0.115, y: 0.02, z: -0.288, sz: 0.6, outline: false, shadow: false });
      this._part(this.head, new THREE.SphereGeometry(0.017, 6, 6), m.white, { x: s * 0.115 + 0.016, y: 0.04, z: -0.318, outline: false, shadow: false });
      this._part(this.head, new THREE.BoxGeometry(0.1, 0.022, 0.02), m.hair, { x: s * 0.118, y: 0.105, z: -0.29, rz: s * -0.16, outline: false, shadow: false });
    }
    this._part(this.head, new THREE.SphereGeometry(0.042, 8, 8), m.skin, { y: -0.045, z: -0.325, outline: false, shadow: false });
    this._part(this.head, new THREE.TorusGeometry(0.065, 0.012, 6, 12, Math.PI), m.mouth, { y: -0.1, z: -0.298, rz: Math.PI, outline: false, shadow: false });

    /* ---- arms ---- */
    const makeArm = (side) => {
      const sh = this._pivot(this.torso, side * 0.41, 0.83);
      this._part(sh, new THREE.SphereGeometry(0.125, 12, 10), m.shirt, { outline: false });
      this._limb(sh, 0.097, 0.4, m.shirt);
      const el = this._pivot(sh, 0, -0.38);
      this._limb(el, 0.085, 0.38, m.skin);
      this._part(el, new THREE.CylinderGeometry(0.105, 0.1, 0.12, 10), m.leather, { y: -0.24, outline: false });
      this._part(el, new THREE.SphereGeometry(0.105, 10, 8), m.leather, { y: -0.4 });
      return { sh, el };
    };
    const AL = makeArm(-1), AR = makeArm(1);
    this.armL = AL.sh; this.elbowL = AL.el; this.armR = AR.sh; this.elbowR = AR.el;

    /* ---- character-specific gear mounts ---- */
    this.gearHead = this._pivot(this.head, 0, 0);
    this.gearBody = this._pivot(this.torso, 0, 0);
    this._buildGear(c.gear || 'explorer');
  }

  /* ----------------------------- gear ----------------------------- */

  _clearGear() {
    this._gearGeo.forEach((g) => g.dispose());
    this._gearGeo = [];
    this._gearOutlines = [];
    this.gearHead.clear();
    this.gearBody.clear();
    this.scarf = [];
    this.cape = [];
  }

  _buildGear(kind) {
    this.gear = kind;
    this._geoSink = this._gearGeo;           // gear geometry is tracked separately so it can be swapped out
    const build = { ranger: this._gearRanger, scout: this._gearScout, relic: this._gearRelic }[kind] || this._gearExplorer;
    build.call(this);
    this._geoSink = null;
  }

  _gearExplorer() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    const hat = this._pivot(H, 0, 0.17);
    hat.rotation.set(-0.07, 0, 0.05);
    this._part(hat, new THREE.CylinderGeometry(0.52, 0.52, 0.05, 28), m.hat, { sz: 0.95 });
    this._part(hat, new THREE.CylinderGeometry(0.27, 0.34, 0.3, 22), m.hat, { y: 0.16 });
    this._part(hat, new THREE.CylinderGeometry(0.345, 0.345, 0.075, 22), m.accent, { y: 0.07, outline: false });
    this._part(hat, new THREE.SphereGeometry(0.1, 8, 6), m.hat, { y: 0.31, sy: 0.35, outline: false });

    // chest satchel straps + bedroll backpack
    this._part(B, new THREE.BoxGeometry(0.07, 0.62, 0.03), m.leather, { x: -0.13, y: 0.56, z: -0.205, rz: 0.12, outline: false });
    this._part(B, new THREE.BoxGeometry(0.07, 0.62, 0.03), m.leather, { x: 0.13, y: 0.56, z: -0.205, rz: -0.12, outline: false });
    this._part(B, new RoundedBoxGeometry(0.5, 0.6, 0.26, 3, 0.08), m.pack, { y: 0.55, z: 0.3 });
    this._part(B, new RoundedBoxGeometry(0.42, 0.16, 0.2, 2, 0.05), m.leather, { y: 0.42, z: 0.45, outline: false });
    this._part(B, new THREE.CylinderGeometry(0.1, 0.1, 0.58, 14), m.accent, { y: 0.93, z: 0.3, rz: Math.PI / 2 });

    // scarf: ring + a tail that streams in the wind
    this._part(B, new THREE.TorusGeometry(0.17, 0.065, 8, 18), m.accent, { y: 0.98, rx: Math.PI / 2 });
    let parent = this._pivot(B, 0, 0.98, 0.15);
    for (let i = 0; i < 4; i++) {
      this._part(parent, new THREE.BoxGeometry(0.2 - i * 0.02, 0.035, 0.23), m.accent, { z: 0.11, outline: false });
      this.scarf.push(parent);
      parent = this._pivot(parent, 0, 0, 0.23);
    }
  }

  _gearRanger() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // hood: a sphere shell, open at the front so the face shows
    const hoodGeo = new THREE.SphereGeometry(0.39, 26, 16, Math.PI * 1.5 + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.64);
    this._part(H, hoodGeo, m.hood, { y: 0.03, z: 0.05, outline: false });
    this._part(H, new THREE.ConeGeometry(0.14, 0.36, 10), m.hood, { y: 0.3, z: 0.3, rx: 1.15, outline: false });
    // stubble
    this._part(H, new THREE.SphereGeometry(0.2, 10, 8), m.hair, { y: -0.2, z: -0.17, sy: 0.5, sz: 0.55, outline: false, shadow: false });
    // shoulder mantle + clasp
    this._part(B, new THREE.CylinderGeometry(0.32, 0.5, 0.26, 20, 1, true), m.hood, { y: 0.82, sz: 0.85, outline: false });
    this._part(B, new THREE.SphereGeometry(0.045, 8, 8), m.gold, { y: 0.86, z: -0.37, outline: false });
    // crossed straps
    this._part(B, new THREE.BoxGeometry(0.07, 0.7, 0.03), m.leather, { x: 0, y: 0.52, z: -0.205, rz: 0.55, outline: false });
    // quiver with arrows
    const q = this._pivot(B, 0.14, 0.64, 0.34);
    q.rotation.z = -0.3;
    this._part(q, new THREE.CylinderGeometry(0.1, 0.09, 0.6, 12), m.pack);
    this._part(q, new THREE.TorusGeometry(0.1, 0.018, 6, 14), m.accent, { y: 0.3, rx: Math.PI / 2, outline: false });
    for (const [ax, az] of [[-0.04, 0.0], [0.03, 0.04], [0.05, -0.03]]) {
      this._part(q, new THREE.CylinderGeometry(0.012, 0.012, 0.34, 5), m.leather, { x: ax, y: 0.42, z: az, outline: false });
      this._part(q, new THREE.ConeGeometry(0.035, 0.1, 5), m.accent, { x: ax, y: 0.62, z: az, outline: false });
    }
  }

  _gearScout() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // peaked cap
    this._part(H, new THREE.SphereGeometry(0.35, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.hat, { y: 0.13, sy: 0.9 });
    this._part(H, new RoundedBoxGeometry(0.38, 0.03, 0.28, 2, 0.012), m.hat, { y: 0.14, z: -0.38, rx: -0.16 });
    this._part(H, new THREE.SphereGeometry(0.035, 8, 8), m.accent, { y: 0.45, outline: false });
    // goggles pushed up onto the cap
    this._part(H, new THREE.TorusGeometry(0.352, 0.028, 6, 24), m.leather, { y: 0.22, rx: Math.PI / 2, outline: false });
    for (const s of [-1, 1]) {
      this._part(H, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 14), m.lens, { x: s * 0.115, y: 0.25, z: -0.325, rx: Math.PI / 2 - 0.25, outline: false });
      this._part(H, new THREE.TorusGeometry(0.09, 0.02, 6, 16), m.leather, { x: s * 0.115, y: 0.25, z: -0.34, rx: -0.25, outline: false });
    }
    // bandana
    this._part(B, new THREE.TorusGeometry(0.17, 0.07, 8, 18), m.accent, { y: 0.98, rx: Math.PI / 2 });
    this._part(B, new THREE.ConeGeometry(0.13, 0.22, 4), m.accent, { y: 0.86, z: -0.16, rx: -0.15, rz: Math.PI / 4, sz: 0.5, outline: false });
    // messenger bag on a diagonal strap
    this._part(B, new THREE.BoxGeometry(0.07, 0.9, 0.03), m.leather, { y: 0.55, z: -0.205, rz: 0.55, outline: false });
    this._part(B, new RoundedBoxGeometry(0.42, 0.3, 0.16, 3, 0.05), m.pack, { x: -0.34, y: 0.12, z: 0.04, rz: 0.08 });
    this._part(B, new THREE.BoxGeometry(0.1, 0.07, 0.03), m.gold, { x: -0.34, y: 0.17, z: -0.05, outline: false });
  }

  _gearRelic() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // pith helmet
    const hat = this._pivot(H, 0, 0.11);
    hat.rotation.set(-0.06, 0, 0);
    this._part(hat, new THREE.SphereGeometry(0.385, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), m.hat, { sy: 0.88 });
    this._part(hat, new THREE.CylinderGeometry(0.5, 0.5, 0.04, 28), m.hat, { y: 0.02, sz: 0.95 });
    this._part(hat, new THREE.CylinderGeometry(0.39, 0.39, 0.07, 22), m.leather, { y: 0.07, outline: false });
    this._part(hat, new THREE.SphereGeometry(0.045, 8, 8), m.gold, { y: 0.34, outline: false });
    this._part(hat, new THREE.SphereGeometry(0.05, 8, 8), m.glow, { y: 0.2, z: -0.38, outline: false, shadow: false });
    // gold pauldrons
    for (const s of [-1, 1]) this._part(B, new THREE.SphereGeometry(0.17, 12, 10), m.gold, { x: s * 0.43, y: 0.88, sy: 0.68 });
    // glowing amulet
    this._part(B, new THREE.TorusGeometry(0.19, 0.012, 6, 24), m.gold, { y: 0.9, rx: Math.PI / 2, sz: 0.8, outline: false });
    this._part(B, new THREE.SphereGeometry(0.075, 12, 10), m.glow, { y: 0.74, z: -0.25, outline: false, shadow: false });
    // flowing cape (a chain of panels hanging from the shoulders)
    let parent = this._pivot(B, 0, 0.9, 0.2);
    for (let i = 0; i < 3; i++) {
      this._part(parent, new THREE.BoxGeometry(0.62 - i * 0.05, 0.36, 0.03), m.pack, { y: -0.17, outline: i === 0 });
      this.cape.push(parent);
      parent = this._pivot(parent, 0, -0.35, 0);
    }
  }

  /* ----------------------------- API ----------------------------- */

  setSkin(c) {
    const m = this.m;
    m.shirt.color.set(c.shirt); m.pants.color.set(c.pants);
    m.hat.color.set(c.hat); m.hood.color.set(c.hat);
    m.pack.color.set(c.pack); m.skin.color.set(c.skin);
    if (c.accent !== undefined) { m.accent.color.set(c.accent); m.glow.color.set(c.accent); m.glow.emissive.set(c.accent); }
    if (c.hair !== undefined) m.hair.color.set(c.hair);
    const gear = c.gear || 'explorer';
    if (gear !== this.gear) { this._clearGear(); this._buildGear(gear); }
  }

  /** Toggle the ink outline (it doubles the draw calls of every part, so slow devices turn it off). */
  setOutlines(on) {
    if (!this._outline || on === this._outlinesOn) return;
    this._outlinesOn = on;
    for (const o of this._outlines) o.visible = on;
    for (const o of this._gearOutlines) o.visible = on;
  }

  setMode(mode) { this.mode = mode; }
  setLook(x, y) { this.look.x = x; this.look.y = y; }

  /** Fill the reusable target pose for the current mode. */
  _target(t, ctx, roll) {
    const T = this._T;
    for (let i = 0; i < POSE_KEYS.length; i++) T[POSE_KEYS[i]] = 0;
    T.lknee = T.rknee = 0.05; T.lshz = -0.12; T.rshz = 0.12; T.lel = T.rel = -0.25;
    const ph = this.phase;
    const s = Math.sin(ph), c = Math.cos(ph);
    const speed = ctx.speed ?? 1;

    switch (this.mode) {
      case 'run': {
        T.lhip = s * 0.95; T.rhip = -s * 0.95;
        T.lknee = 0.28 + Math.max(0, -c) * 1.35;
        T.rknee = 0.28 + Math.max(0, c) * 1.35;
        T.lsh = -s * 0.85; T.rsh = s * 0.85;
        T.lel = -0.95 - Math.max(0, s) * 0.5;
        T.rel = -0.95 - Math.max(0, -s) * 0.5;
        T.lean = -0.17 - Math.min(0.12, (speed - 1) * 0.08);   // lean INTO the run (negative = forward)
        T.twist = s * 0.22;
        T.headY = -T.twist * 0.6;
        T.headX = -T.lean * 0.95;
        T.bodyY = -0.04 + Math.abs(c) * 0.12;
        T.roll = roll;
        T.lshz = -0.16; T.rshz = 0.16;
        break;
      }
      case 'jump': {
        if ((ctx.vy ?? 0) > 0) {
          T.lhip = -1.15; T.lknee = 1.5; T.rhip = 0.35; T.rknee = 0.75;
          T.lsh = T.rsh = -2.55; T.lshz = -0.35; T.rshz = 0.35; T.lel = T.rel = -0.25;
          T.lean = -0.12; T.headX = 0.14;
        } else {
          T.lhip = -0.55; T.lknee = 0.6; T.rhip = -0.2; T.rknee = 0.7;
          T.lsh = T.rsh = -1.1; T.lshz = -0.95; T.rshz = 0.95; T.lel = T.rel = -0.45;
          T.lean = -0.05; T.headX = 0.08;
        }
        T.roll = roll;
        T.bodyY = 0.05;
        break;
      }
      case 'slide': {
        T.rootX = 1.0; T.rootY = 0.1;
        T.lhip = -0.35; T.rhip = -0.2; T.lknee = 0.35; T.rknee = 0.55;
        T.lsh = -0.9; T.rsh = -1.1; T.lshz = -0.4; T.rshz = 0.4; T.lel = T.rel = -0.5;
        T.headX = -0.65;
        break;
      }
      case 'dead': {
        T.rootX = 1.5; T.rootY = 0.14;
        T.lhip = -0.3; T.rhip = 0.25; T.lknee = 0.3; T.rknee = 0.15;
        T.lsh = -0.5; T.rsh = -1.0; T.lshz = -1.0; T.rshz = 1.1; T.lel = -0.3; T.rel = -0.1;
        T.headX = -0.35; T.headY = 0.3;
        break;
      }
      case 'cheer': {
        T.lsh = T.rsh = -2.55 + Math.sin(t * 13) * 0.14;
        T.lshz = -0.45; T.rshz = 0.45;
        T.lel = T.rel = -0.2;
        T.lhip = -0.18; T.rhip = 0.18; T.lknee = T.rknee = 0.3;
        T.bodyY = Math.abs(Math.sin(t * 9)) * 0.2;
        T.headX = 0.12;
        T.twist = Math.sin(t * 6) * 0.15;
        break;
      }
      case 'wave': {
        this._idlePose(T, t);
        T.rsh = -2.4; T.rshz = 0.5; T.rel = -0.65 + Math.sin(t * 10) * 0.5;
        T.headX += 0.05;
        break;
      }
      default:
        this._idlePose(T, t);
    }
    return T;
  }

  _idlePose(T, t) {
    const b = Math.sin(t * 1.9);
    T.breath = b * 0.012;
    T.lsh = b * 0.03 - 0.05; T.rsh = -b * 0.03 - 0.05;
    T.lel = -0.5; T.rel = -0.4;
    T.lshz = -0.16; T.rshz = 0.16;
    T.lhip = 0.05; T.rhip = -0.04;
    T.lknee = 0.1; T.rknee = 0.07;
    T.roll = Math.sin(t * 0.9) * 0.035;
    T.twist = Math.sin(t * 0.55) * 0.06;
    T.bodyY = b * 0.01 - 0.01;
    T.lean = 0.02;
    T.spread = 0.05;
  }

  /** ctx: { speed, lateral (lane-change velocity), vy } — pass a reused object to avoid garbage. */
  update(dt, ctx) {
    this.time += dt;
    const running = this.mode === 'run';
    const speed = ctx.speed ?? 1;
    if (running) this.phase += dt * 11 * Math.sqrt(speed);

    const roll = THREE.MathUtils.clamp(-(ctx.lateral ?? 0) * 0.04, -0.45, 0.45);
    const target = this._target(this.time, ctx, roll);
    const rate = this.mode === 'idle' || this.mode === 'wave' ? 9 : this.mode === 'dead' ? 11 : 20;
    const k = 1 - Math.exp(-rate * dt);
    const p = this.p;
    for (let i = 0; i < POSE_KEYS.length; i++) {
      const key = POSE_KEYS[i];
      p[key] += (target[key] - p[key]) * k;
    }

    const lk = 1 - Math.exp(-6 * dt);
    this._look.x += (this.look.x - this._look.x) * lk;
    this._look.y += (this.look.y - this._look.y) * lk;

    this.root.rotation.x = p.rootX;
    this.root.position.y = p.rootY;
    this.body.position.y = BODY_Y + p.bodyY;
    this.torso.rotation.set(p.lean, p.twist, p.roll);
    this.torso.scale.y = 1 + p.breath;
    this.head.rotation.set(p.headX + this._look.y * 0.35, p.headY + this._look.x * 0.7, -p.roll * 0.5);

    // Pose values use the convention "negative = swing FORWARD, knees/elbows positive = flexed".
    // A limb hanging down from its pivot swings forward (-z) with a POSITIVE x rotation, so the
    // limb joints are negated here. (Applying them un-negated bent knees forward and put the hands behind the back.)
    this.legL.rotation.set(-p.lhip, 0, -p.spread);
    this.legR.rotation.set(-p.rhip, 0, p.spread);
    this.kneeL.rotation.x = -p.lknee;
    this.kneeR.rotation.x = -p.rknee;
    this.armL.rotation.set(-p.lsh, 0, p.lshz);
    this.armR.rotation.set(-p.rsh, 0, p.rshz);
    this.elbowL.rotation.x = -p.lel;
    this.elbowR.rotation.x = -p.rel;

    // cloth: scarf / cape stream behind the runner; calmer when standing still
    const wind = running || this.mode === 'jump' ? 0.5 + Math.min(1, speed * 0.5) : this.mode === 'slide' ? 0.3 : 0.12;
    for (let i = 0; i < this.scarf.length; i++) {
      const seg = this.scarf[i];
      seg.rotation.x = -0.05 - wind * 0.18 * (i + 1) * 0.5 + Math.sin(this.time * 7.5 - i * 0.9) * 0.2 * wind;
      seg.rotation.y = Math.sin(this.time * 5 - i * 1.1) * 0.18 * wind - p.roll * 1.5;
    }
    for (let i = 0; i < this.cape.length; i++) {
      const seg = this.cape[i];
      seg.rotation.x = -(0.06 + wind * 0.32 + Math.sin(this.time * 6.5 - i * 0.9) * 0.12 * wind);   // trails behind (+z)
      seg.rotation.z = -p.roll * 0.8 + Math.sin(this.time * 4 - i) * 0.05 * wind;
    }
  }

  dispose() {
    this._geo.forEach((g) => g.dispose());
    this._gearGeo.forEach((g) => g.dispose());
    this._mat.forEach((m) => m.dispose());
  }
}
