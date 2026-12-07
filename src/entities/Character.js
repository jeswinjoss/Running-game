import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
 *
 * Gear is built once per kind and then cached: switching runner just shows / hides the cached meshes (no geometry is
 *  rebuilt, re-uploaded or garbage-collected when the player flips through the Characters menu or the lobby arrows).
 *
 * Rendering (v4.6):
 *  - Parts are BATCHED: every part that shares a pivot, a material and a shadow flag is merged into one mesh when the
 *    model is built, and so are their ink outlines. The runner went from ~125 draw calls to about 45, which matters in the
 *    lobby (always on screen) and in the shadow pass.
 *  - Each vertex carries a baked "sky occlusion" colour (undersides of hats, chins, packs and cuffs are darker), which gives
 *    the stylised shapes real depth without any extra lights.
 *  - Lit materials get a fresnel rim light tinted by the runner's accent colour, so the silhouette separates from the
 *    background in every world, day or night.
 *  - Eyes blink, brows lift and the mouth opens in jumps / cheers; glowing gear pulses.
 */

const BODY_Y = 1.04;
const OUTLINE = 0x140e0a;
const MIN_SHADOW_RADIUS = 0.14;   // parts smaller than this (eyes, buckles, fingertips...) don't cast shadows: they are invisible in the shadow map but cost draw calls
const AO_DEFAULT = 0.42;           // strength of the baked underside darkening
const WHITE = new THREE.Color(0xffffff), RED = new THREE.Color(0xff5a4a), DARK_EYE = new THREE.Color(0x120a06);
const _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
const DEFAULT_BUILD = { h: 1, w: 1, head: 1 };   // per-runner proportions: height, width / depth, head size
const DEFAULT_SKIN = { gear: 'explorer', build: DEFAULT_BUILD, shirt: 0xc2562c, pants: 0x3b4a63, hat: 0x7a5a33, pack: 0x4f6b3a, skin: 0xe0ac80, accent: 0xf0c348, hair: 0x3a2417 };

const POSE_KEYS = [
  'rootX', 'rootY', 'bodyY', 'lean', 'twist', 'roll', 'headX', 'headY', 'breath',
  'lhip', 'rhip', 'lknee', 'rknee', 'lsh', 'rsh', 'lshz', 'rshz', 'lel', 'rel', 'spread', 'mouth', 'brow',
];

/** Bake a sky-occlusion shade into a geometry's vertex colours (normals must already be in the pivot's space). */
function bakeShade(g, ao) {
  const n = g.attributes.position.count, nor = g.attributes.normal, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const up = nor.getY(i) * 0.5 + 0.5;
    const f = 1.08 - ao * (1 - up);
    arr[i * 3] = arr[i * 3 + 1] = arr[i * 3 + 2] = f;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/** Fresnel rim light injected into MeshStandardMaterial (one shared program, per-character colour uniform). */
function addRim(material, rim) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rim.color;
    shader.uniforms.uRimStrength = rim.strength;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
      .replace('#include <opaque_fragment>', `
        float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.4);
        outgoingLight += uRimColor * rimF * uRimStrength * (0.45 + 0.55 * saturate(normal.y * 0.5 + 0.5));
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'tr-rim-1';
}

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
    this._gearGeo = [];              // every gear geometry ever built (disposed together)
    this._gearMeshes = [];           // merged gear meshes of the gear being built (they hang on the body pivots, not on the gear mounts)
    this._gearSets = {};             // gear kind -> { nodes, outlines, scarf, cape }: built once, then shown / hidden
    this._gearSet = null;            // the visible one
    this._queue = null;              // parts waiting to be merged (see _part / _flush)
    this._outlines = [];             // merged inverted-hull outline meshes of the body
    this._gearOutlines = [];         // ...and of the gear being built
    this._outlinesOn = true;
    this.scarf = [];
    this.cape = [];
    this.gear = null;
    this._blink = 0;
    this._blinkIn = 1.5 + Math.random() * 2;
    this._lid = 0;
    this._rim = { color: { value: new THREE.Color(0xffd9a8) }, strength: { value: 0.5 } };
    this._outline = outline;
    this._outlineMat = outline ? this._track(new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide })) : null;
    this._build({ ...DEFAULT_SKIN, ...skin });
  }

  /* ----------------------------- building ----------------------------- */

  _track(x) { this._mat.push(x); return x; }
  _std(color, opts = {}) {
    const m = this._track(new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, vertexColors: true, ...opts }));
    addRim(m, this._rim);
    return m;
  }

  /**
   * Describe a part. Nothing is created yet: the part is queued and, in _flush(), merged with every other part that has the
   * same pivot (parent), material and shadow flag, together with an inverted-hull outline copy.
   */
  _part(parent, geometry, material, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, outline = true, shadow = true, ao = AO_DEFAULT } = {}) {
    let matrix = new THREE.Matrix4().compose(_v1.set(x, y, z), _q.setFromEuler(_eu.set(rx, ry, rz)), _v2.set(sx, sy, sz));
    // parts on an identity mount (gearHead, gearBody...) or on a fixed pivot (hat, quiver, bow...) are merged straight into the
    // real animated pivot underneath, with the fixed pivot's transform baked into the part: fewer meshes, identical result
    while (parent.userData?.flat) parent = parent.parent;
    if (parent.isFixed) { matrix = parent.matrix.clone().multiply(matrix); parent = parent.real; }
    if (shadow) {
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      shadow = geometry.boundingSphere.radius * Math.max(sx, sy, sz) >= MIN_SHADOW_RADIUS;
    }
    this._queue.push({ parent, geometry, material, matrix, outline: this._outline && outline, shadow, ao });
  }

  /** Merge the queued parts into as few meshes as possible. `gear` picks where the new geometry and outlines are tracked. */
  _flush(gear) {
    const queue = this._queue;
    this._queue = null;
    const geoSink = gear ? this._gearGeo : this._geo;
    const outlineSink = gear ? this._gearOutlines : this._outlines;
    const groups = new Map();
    const outlineGroups = new Map();

    for (const it of queue) {
      if (it.outline) {
        const og = it.geometry.clone();
        og.scale(1.075, 1.075, 1.075);
        og.applyMatrix4(it.matrix);
        og.deleteAttribute('normal'); og.deleteAttribute('uv');   // the outline is unlit and untextured
        let list = outlineGroups.get(it.parent);
        if (!list) outlineGroups.set(it.parent, (list = []));
        list.push(og);
      }
      it.geometry.applyMatrix4(it.matrix);
      it.geometry.deleteAttribute('uv');                         // nothing in the runner is textured: uvs are dead weight in memory and vertex fetch
      bakeShade(it.geometry, it.ao);
      const key = `${it.parent.id}|${it.material.id}|${it.shadow ? 1 : 0}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { parent: it.parent, material: it.material, shadow: it.shadow, geos: [] }));
      g.geos.push(it.geometry);
    }

    // merged meshes never move relative to their pivot, so their matrix is never recomputed
    const addMesh = (parent, geo, material, shadow, outlineMesh) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = shadow;
      mesh.matrixAutoUpdate = false;
      if (outlineMesh) { mesh.visible = this._outlinesOn; mesh.userData.outline = true; outlineSink.push(mesh); }
      if (gear) this._gearMeshes.push(mesh);
      parent.add(mesh);
      geoSink.push(geo);
    };
    // one merged mesh per list; if a list cannot be merged (mixed indexed / non-indexed geometry) keep its parts separate
    const mergeInto = (list, parent, material, shadow, outlineMesh) => {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (merged) {
        if (list.length > 1) list.forEach((geo) => geo.dispose());
        addMesh(parent, merged, material, shadow, outlineMesh);
      } else list.forEach((geo) => addMesh(parent, geo, material, shadow, outlineMesh));
    };
    for (const g of groups.values()) mergeInto(g.geos, g.parent, g.material, g.shadow, false);
    for (const [parent, list] of outlineGroups) mergeInto(list, parent, this._outlineMat, false, true);
  }

  _pivot(parent, x, y, z = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  /** A pivot that never moves relative to its parent: it only exists to position a group of parts (see _part). */
  _fixed(parent, x, y, z = 0, rx = 0, ry = 0, rz = 0) {
    while (parent.userData?.flat) parent = parent.parent;
    const local = new THREE.Matrix4().compose(_v1.set(x, y, z), _q.setFromEuler(_eu.set(rx, ry, rz)), _v2.set(1, 1, 1));
    if (parent.isFixed) return { isFixed: true, real: parent.real, matrix: parent.matrix.clone().multiply(local) };
    return { isFixed: true, real: parent, matrix: local };
  }

  _limb(parent, radius, length, material, opts = {}) {
    return this._part(parent, new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10), material, { y: -length / 2, ...opts });
  }

  _build(c) {
    const skin = new THREE.Color(c.skin);
    const m = this.m = {
      skin: this._std(c.skin, { roughness: 0.55 }),
      shirt: this._std(c.shirt),
      trim: this._std(new THREE.Color(c.shirt).lerp(new THREE.Color(0xffffff), 0.22), { roughness: 0.7 }),
      pants: this._std(c.pants),
      hat: this._std(c.hat, { roughness: 0.8 }),
      hood: this._std(c.hat, { roughness: 0.9, side: THREE.DoubleSide }),
      pack: this._std(c.pack),
      accent: this._std(c.accent, { roughness: 0.7 }),
      glow: this._std(c.accent, { roughness: 0.3, emissive: c.accent, emissiveIntensity: 1.6 }),
      hair: this._std(c.hair, { roughness: 0.8 }),
      leather: this._std(0x3a2616, { roughness: 0.75 }),
      boot: this._std(0x2b1d14, { roughness: 0.7 }),
      sole: this._std(0x16100b, { roughness: 0.9 }),
      gold: this._std(0xe8b93c, { roughness: 0.28, metalness: 0.85 }),
      blush: this._std(skin.clone().lerp(new THREE.Color(0xff5a4a), 0.28), { roughness: 0.6 }),
      lens: this._track(new THREE.MeshStandardMaterial({ color: 0x9fe8ff, roughness: 0.1, metalness: 0.5, emissive: 0x2a8fb0, emissiveIntensity: 0.6 })),
      eye: this._track(new THREE.MeshBasicMaterial({ color: 0x1a1210 })),
      iris: this._track(new THREE.MeshBasicMaterial({ color: new THREE.Color(c.accent).lerp(new THREE.Color(0x120a06), 0.5) })),
      white: this._track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
      mouth: this._track(new THREE.MeshBasicMaterial({ color: 0x5a2a20 })),
    };
    this._setRim(c.accent);

    this.fig = this._pivot(this.root, 0, 0);          // scales the whole figure about the feet: a runner's build never moves the ground contact
    this.body = this._pivot(this.fig, 0, BODY_Y);
    this.torso = this._pivot(this.body, 0, 0.02);
    this._queue = [];

    /* ---- legs ---- */
    const makeLeg = (side) => {
      const hip = this._pivot(this.body, side * 0.17, -0.02);
      this._limb(hip, 0.15, 0.52, m.pants);
      this._part(hip, new THREE.TorusGeometry(0.152, 0.018, 6, 16), m.leather, { y: -0.12, rx: Math.PI / 2, outline: false });          // thigh strap
      const knee = this._pivot(hip, 0, -0.5);
      this._limb(knee, 0.125, 0.5, m.pants);
      this._part(knee, new RoundedBoxGeometry(0.19, 0.16, 0.07, 2, 0.025), m.leather, { y: 0.0, z: -0.105 });                            // knee pad
      this._part(knee, new THREE.TorusGeometry(0.128, 0.016, 6, 16), m.leather, { y: -0.25, rx: Math.PI / 2, outline: false });          // calf strap
      this._part(knee, new RoundedBoxGeometry(0.27, 0.17, 0.46, 3, 0.06), m.boot, { y: -0.5, z: -0.07 });
      this._part(knee, new THREE.BoxGeometry(0.285, 0.05, 0.5), m.sole, { y: -0.585, z: -0.07, outline: false });                         // sole
      this._part(knee, new THREE.BoxGeometry(0.24, 0.085, 0.13), m.sole, { y: -0.56, z: 0.14, outline: false });                          // heel (seen from behind)
      this._part(knee, new THREE.CylinderGeometry(0.15, 0.14, 0.12, 12), m.leather, { y: -0.4, outline: false });
      for (let i = 0; i < 3; i++) this._part(knee, new THREE.BoxGeometry(0.1, 0.014, 0.014), m.trim, { y: -0.45 + i * 0.03, z: -0.15 - i * 0.02, rx: 0.5, outline: false, shadow: false, ao: 0 });   // laces
      return { hip, knee };
    };
    const L = makeLeg(-1), R = makeLeg(1);
    this.legL = L.hip; this.kneeL = L.knee; this.legR = R.hip; this.kneeR = R.knee;

    /* ---- torso ---- */
    this._part(this.torso, new THREE.CapsuleGeometry(0.3, 0.4, 6, 14), m.shirt, { y: 0.46, sx: 1.06, sz: 0.74 });
    this._part(this.torso, new THREE.CylinderGeometry(0.335, 0.375, 0.16, 18), m.shirt, { y: -0.03, sx: 1.06, sz: 0.78, outline: false });   // shirt tail over the trousers
    this._part(this.torso, new THREE.CylinderGeometry(0.315, 0.315, 0.1, 18), m.leather, { y: 0.1, sx: 1.06, sz: 0.76, outline: false });
    this._part(this.torso, new THREE.BoxGeometry(0.11, 0.09, 0.03), m.gold, { y: 0.1, z: -0.245, outline: false });
    this._part(this.torso, new THREE.BoxGeometry(0.1, 0.07, 0.03), m.gold, { y: 0.1, z: 0.245, outline: false });                          // rear buckle
    this._part(this.torso, new RoundedBoxGeometry(0.27, 0.17, 0.1, 2, 0.03), m.leather, { y: 0.0, z: 0.265 });                             // rear belt pouch
    this._part(this.torso, new RoundedBoxGeometry(0.28, 0.07, 0.11, 2, 0.02), m.trim, { y: 0.065, z: 0.268, outline: false });
    this._part(this.torso, new THREE.SphereGeometry(0.02, 8, 6), m.gold, { y: 0.04, z: 0.326, outline: false, shadow: false });
    this._part(this.torso, new THREE.CylinderGeometry(0.1, 0.12, 0.14, 10), m.skin, { y: 0.97, outline: false });
    this._part(this.torso, new THREE.TorusGeometry(0.2, 0.05, 8, 20), m.trim, { y: 0.92, rx: Math.PI / 2, sz: 0.9 });                    // collar
    this._part(this.torso, new RoundedBoxGeometry(0.34, 0.12, 0.05, 2, 0.02), m.trim, { y: 0.9, z: 0.17, rx: -0.35, outline: false });    // collar stand at the back
    this._part(this.torso, new THREE.BoxGeometry(0.02, 0.62, 0.012), m.trim, { y: 0.52, z: 0.226, outline: false, shadow: false });        // back seam

    /* ---- head ---- */
    this.head = this._pivot(this.torso, 0, 1.2);
    this._part(this.head, new THREE.SphereGeometry(0.33, 24, 18), m.skin, { sy: 1.04, sz: 0.98 });
    this._part(this.head, new THREE.SphereGeometry(0.335, 18, 14), m.hair, { y: 0.045, z: 0.05, sy: 0.9, outline: false, ao: 0.28 });
    this._part(this.head, new THREE.SphereGeometry(0.3, 14, 10), m.hair, { y: -0.05, z: 0.1, sy: 0.85, sz: 0.85, outline: false, ao: 0.28 });          // hair covering the back of the head
    this._part(this.head, new THREE.ConeGeometry(0.13, 0.26, 8), m.hair, { y: -0.2, z: 0.22, rx: -0.35, outline: false, ao: 0.3 });                  // nape tuft
    for (const s of [-1, 1]) {
      this._part(this.head, new THREE.SphereGeometry(0.07, 8, 8), m.skin, { x: s * 0.32, y: -0.01, sz: 0.7, outline: false });
      this._part(this.head, new THREE.BoxGeometry(0.04, 0.12, 0.05), m.hair, { x: s * 0.305, y: 0.07, z: -0.07, outline: false, shadow: false, ao: 0.2 });   // sideburns
      this._part(this.head, new THREE.SphereGeometry(0.05, 8, 6), m.blush, { x: s * 0.185, y: -0.07, z: -0.27, sz: 0.4, outline: false, shadow: false, ao: 0 });   // cheeks
    }
    for (let i = 0; i < 5; i++) {                                                                                                                         // fringe
      const a = (i - 2) / 2;
      this._part(this.head, new THREE.SphereGeometry(0.075, 8, 6), m.hair, { x: a * 0.17, y: 0.2 - Math.abs(a) * 0.035, z: -0.27 + Math.abs(a) * 0.05, sy: 0.7, sz: 0.8, outline: false, shadow: false, ao: 0.2 });
    }
    this._part(this.head, new THREE.SphereGeometry(0.042, 8, 8), m.skin, { y: -0.045, z: -0.325, outline: false, shadow: false });
    this._part(this.head, new THREE.TorusGeometry(0.065, 0.012, 6, 12, Math.PI), m.mouth, { y: -0.1, z: -0.298, rz: Math.PI, outline: false, shadow: false, ao: 0 });

    // eyes live on their own pivot so they can blink; brows and the open mouth are pivots too (expressions)
    this.eyes = this._pivot(this.head, 0, 0.02, -0.285);
    this.brows = this._pivot(this.head, 0, 0, 0);
    this.mouthOpen = this._pivot(this.head, 0, -0.105, -0.3);
    for (const s of [-1, 1]) {
      this._part(this.eyes, new THREE.SphereGeometry(0.062, 12, 10), m.white, { x: s * 0.115, sz: 0.5, outline: false, shadow: false, ao: 0 });
      this._part(this.eyes, new THREE.SphereGeometry(0.043, 10, 8), m.iris, { x: s * 0.115 + s * -0.004, y: -0.002, z: -0.016, sz: 0.5, outline: false, shadow: false, ao: 0 });
      this._part(this.eyes, new THREE.SphereGeometry(0.022, 8, 6), m.eye, { x: s * 0.115 + s * -0.004, y: -0.002, z: -0.03, sz: 0.5, outline: false, shadow: false, ao: 0 });
      this._part(this.eyes, new THREE.SphereGeometry(0.013, 6, 6), m.white, { x: s * 0.115 + 0.016, y: 0.02, z: -0.034, outline: false, shadow: false, ao: 0 });
      this._part(this.brows, new THREE.BoxGeometry(0.1, 0.022, 0.02), m.hair, { x: s * 0.118, y: 0.105, z: -0.29, rz: s * -0.16, outline: false, shadow: false, ao: 0 });
    }
    this._part(this.mouthOpen, new THREE.SphereGeometry(0.052, 10, 8), m.mouth, { sx: 1.15, sy: 1.0, sz: 0.3, outline: false, shadow: false, ao: 0 });

    /* ---- arms ---- */
    const makeArm = (side) => {
      const sh = this._pivot(this.torso, side * 0.41, 0.83);
      this._part(sh, new THREE.SphereGeometry(0.125, 12, 10), m.shirt, { outline: false });
      this._limb(sh, 0.097, 0.4, m.shirt);
      this._part(sh, new THREE.TorusGeometry(0.103, 0.026, 6, 14), m.trim, { y: -0.34, rx: Math.PI / 2, outline: false });                // rolled sleeve cuff
      const el = this._pivot(sh, 0, -0.38);
      this._limb(el, 0.085, 0.38, m.skin);
      this._part(el, new THREE.CylinderGeometry(0.105, 0.1, 0.12, 10), m.leather, { y: -0.24, outline: false });
      this._part(el, new THREE.BoxGeometry(0.05, 0.035, 0.03), m.gold, { x: 0, y: -0.24, z: -0.1, outline: false, shadow: false, ao: 0 });  // bracer buckle
      this._part(el, new THREE.SphereGeometry(0.105, 10, 8), m.leather, { y: -0.4 });
      this._part(el, new THREE.SphereGeometry(0.04, 8, 6), m.leather, { x: side * -0.07, y: -0.37, z: -0.06, outline: false, shadow: false });   // thumb
      return { sh, el };
    };
    const AL = makeArm(-1), AR = makeArm(1);
    this.armL = AL.sh; this.elbowL = AL.el; this.armR = AR.sh; this.elbowR = AR.el;

    /* ---- character-specific gear mounts ---- */
    this.gearHead = this._pivot(this.head, 0, 0);
    this.gearBody = this._pivot(this.torso, 0, 0);
    this.gearArmL = this._pivot(this.elbowL, 0, 0);
    this.gearArmR = this._pivot(this.elbowR, 0, 0);
    for (const g of [this.gearHead, this.gearBody, this.gearArmL, this.gearArmR]) g.userData.flat = true;   // identity mounts: see _part
    this._flush(false);
    this._applyBuild(c.build);
    this._buildGear(c.gear || 'explorer');
  }

  _applyBuild(b) {
    const k = { ...DEFAULT_BUILD, ...b };
    this.fig.scale.set(k.w, k.h, k.w);
    this.head.scale.setScalar(k.head);
  }

  /** Rim light colour: the runner's accent, washed towards white so it reads as light rather than paint. */
  _setRim(accent) {
    this._rim.color.value.set(accent).lerp(new THREE.Color(0xffffff), 0.35);
  }

  /* ----------------------------- gear ----------------------------- */

  /** Show the gear of `kind`, building it the first time it is needed and hiding the previous one. */
  _buildGear(kind) {
    const prev = this._gearSet;
    if (prev) for (const n of prev.nodes) n.visible = false;
    let set = this._gearSets[kind];
    if (!set) {
      const mounts = [this.gearHead, this.gearBody, this.gearArmL, this.gearArmR];
      const before = mounts.map((g) => g.children.length);
      this._gearMeshes = [];
      this._gearOutlines = [];
      this.scarf = [];
      this.cape = [];
      this._queue = [];
      const build = { ranger: this._gearRanger, scout: this._gearScout, relic: this._gearRelic }[kind] || this._gearExplorer;
      build.call(this);
      this._flush(true);
      const nodes = this._gearMeshes.slice();
      mounts.forEach((g, i) => { for (let k = before[i]; k < g.children.length; k++) nodes.push(g.children[k]); });   // cloth pivots
      set = this._gearSets[kind] = { nodes, outlines: this._gearOutlines, scarf: this.scarf, cape: this.cape };
      this._gearMeshes = [];
    }
    this.gear = kind;
    this._gearSet = set;
    this._gearOutlines = set.outlines;
    this.scarf = set.scarf;
    this.cape = set.cape;
    for (const n of set.nodes) n.visible = n.userData.outline ? this._outlinesOn : true;
  }

  _gearExplorer() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    const hat = this._fixed(H, 0, 0.17, 0, -0.07, 0, 0.05);
    this._part(hat, new THREE.CylinderGeometry(0.52, 0.52, 0.05, 28), m.hat, { sz: 0.95 });
    this._part(hat, new THREE.CylinderGeometry(0.27, 0.34, 0.3, 22), m.hat, { y: 0.16 });
    this._part(hat, new THREE.CylinderGeometry(0.345, 0.345, 0.075, 22), m.accent, { y: 0.07, outline: false });
    this._part(hat, new THREE.SphereGeometry(0.1, 8, 6), m.hat, { y: 0.31, sy: 0.35, outline: false });
    this._part(hat, new THREE.BoxGeometry(0.09, 0.07, 0.02), m.gold, { y: 0.07, z: -0.35, outline: false, shadow: false, ao: 0 });                         // band buckle
    this._part(hat, new THREE.ConeGeometry(0.035, 0.36, 6), m.accent, { x: 0.3, y: 0.2, z: 0.06, rx: 0.25, rz: -0.9, outline: false, shadow: false });    // swept-back feather
    this._part(hat, new THREE.BoxGeometry(0.1, 0.04, 0.2), m.hat, { y: 0.33, outline: false, shadow: false });                                             // crown pinch

    // chest satchel straps + bedroll backpack
    this._part(B, new THREE.BoxGeometry(0.07, 0.62, 0.03), m.leather, { x: -0.13, y: 0.56, z: -0.205, rz: 0.12, outline: false });
    this._part(B, new THREE.BoxGeometry(0.07, 0.62, 0.03), m.leather, { x: 0.13, y: 0.56, z: -0.205, rz: -0.12, outline: false });
    this._part(B, new RoundedBoxGeometry(0.5, 0.6, 0.26, 3, 0.08), m.pack, { y: 0.55, z: 0.3 });
    this._part(B, new RoundedBoxGeometry(0.42, 0.16, 0.2, 2, 0.05), m.leather, { y: 0.42, z: 0.45, outline: false });
    this._part(B, new THREE.CylinderGeometry(0.1, 0.1, 0.58, 14), m.accent, { y: 0.93, z: 0.3, rz: Math.PI / 2 });
    for (const s of [-1, 1]) {
      this._part(B, new THREE.TorusGeometry(0.106, 0.016, 6, 14), m.leather, { x: s * 0.16, y: 0.93, z: 0.3, ry: Math.PI / 2, outline: false, shadow: false });   // bedroll ties
      this._part(B, new THREE.BoxGeometry(0.05, 0.5, 0.02), m.leather, { x: s * 0.14, y: 0.58, z: 0.435, outline: false, shadow: false });                      // pack straps
      this._part(B, new THREE.BoxGeometry(0.06, 0.045, 0.025), m.gold, { x: s * 0.14, y: 0.5, z: 0.445, outline: false, shadow: false, ao: 0 });
    }
    this._part(B, new THREE.CylinderGeometry(0.085, 0.085, 0.14, 14), m.leather, { x: 0.2, y: 0.36, z: 0.52, rx: Math.PI / 2 });                             // canteen
    this._part(B, new THREE.SphereGeometry(0.03, 8, 6), m.gold, { x: 0.2, y: 0.36, z: 0.6, outline: false, shadow: false, ao: 0 });

    // scarf: ring + a tail that streams in the wind
    this._part(B, new THREE.TorusGeometry(0.17, 0.065, 8, 18), m.accent, { y: 0.98, rx: Math.PI / 2 });
    let parent = this._pivot(B, 0, 0.98, 0.15);
    for (let i = 0; i < 4; i++) {
      this._part(parent, new THREE.BoxGeometry(0.2 - i * 0.02, 0.035, 0.23), m.accent, { z: 0.11, outline: false });
      if (i === 3) this._part(parent, new THREE.BoxGeometry(0.17, 0.03, 0.04), m.leather, { z: 0.24, outline: false, shadow: false });   // tassel
      this.scarf.push(parent);
      parent = this._pivot(parent, 0, 0, 0.23);
    }
    // wrapped wrists
    for (const A of [this.gearArmL, this.gearArmR]) this._part(A, new THREE.TorusGeometry(0.106, 0.012, 6, 14), m.accent, { y: -0.3, rx: Math.PI / 2, outline: false, shadow: false });
    // open leather vest over the shirt, a coiled whip on the hip and a day of stubble
    for (const s of [-1, 1]) this._part(B, new RoundedBoxGeometry(0.2, 0.56, 0.05, 2, 0.02), m.leather, { x: s * 0.17, y: 0.54, z: -0.232, rz: s * -0.06, outline: false });
    this._part(B, new THREE.TorusGeometry(0.1, 0.022, 6, 14), m.leather, { x: 0.33, y: 0.0, z: -0.04, ry: Math.PI / 2, outline: false });
    this._part(B, new THREE.TorusGeometry(0.082, 0.02, 6, 14), m.leather, { x: 0.345, y: 0.0, z: -0.04, ry: Math.PI / 2, outline: false, shadow: false });
    this._part(B, new THREE.CylinderGeometry(0.022, 0.016, 0.17, 6), m.leather, { x: 0.33, y: -0.12, z: -0.02, rx: 0.25, outline: false, shadow: false });
    this._part(H, new THREE.SphereGeometry(0.2, 10, 8), m.hair, { y: -0.2, z: -0.17, sy: 0.5, sz: 0.55, outline: false, shadow: false });
  }

  _gearRanger() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // hood: a sphere shell, open at the front so the face shows
    const hoodGeo = new THREE.SphereGeometry(0.39, 26, 16, Math.PI * 1.5 + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.64);
    this._part(H, hoodGeo, m.hood, { y: 0.03, z: 0.05, outline: false });
    this._part(H, new THREE.ConeGeometry(0.14, 0.36, 10), m.hood, { y: 0.3, z: 0.3, rx: 1.15, outline: false });
    // stubble
    this._part(H, new THREE.SphereGeometry(0.2, 10, 8), m.hair, { y: -0.2, z: -0.17, sy: 0.5, sz: 0.55, outline: false, shadow: false });
    // shoulder mantle + fur collar + clasp
    this._part(B, new THREE.CylinderGeometry(0.32, 0.5, 0.26, 20, 1, true), m.hood, { y: 0.82, sz: 0.85, outline: false });
    this._part(B, new THREE.TorusGeometry(0.28, 0.07, 8, 22), m.hair, { y: 0.9, rx: Math.PI / 2, sz: 0.85, outline: false, ao: 0.3 });
    this._part(B, new THREE.SphereGeometry(0.045, 8, 8), m.gold, { y: 0.86, z: -0.37, outline: false });
    // crossed straps
    this._part(B, new THREE.BoxGeometry(0.07, 0.7, 0.03), m.leather, { x: 0, y: 0.52, z: -0.205, rz: 0.55, outline: false });
    // quiver with arrows
    const q = this._fixed(B, 0.14, 0.64, 0.34, 0, 0, -0.3);
    this._part(q, new THREE.CylinderGeometry(0.1, 0.09, 0.6, 12), m.pack);
    this._part(q, new THREE.TorusGeometry(0.1, 0.018, 6, 14), m.accent, { y: 0.3, rx: Math.PI / 2, outline: false });
    for (const [ax, az] of [[-0.04, 0.0], [0.03, 0.04], [0.05, -0.03]]) {
      this._part(q, new THREE.CylinderGeometry(0.012, 0.012, 0.34, 5), m.leather, { x: ax, y: 0.42, z: az, outline: false });
      this._part(q, new THREE.ConeGeometry(0.035, 0.1, 5), m.accent, { x: ax, y: 0.62, z: az, outline: false });
    }
    // bow slung across the back, with its string
    const bow = this._fixed(B, -0.12, 0.58, 0.32, 0, 0, 0.35);
    this._part(bow, new THREE.TorusGeometry(0.46, 0.024, 6, 26, Math.PI), m.leather, { rz: -Math.PI / 2, ry: -Math.PI / 2 });
    this._part(bow, new THREE.CylinderGeometry(0.006, 0.006, 0.92, 4), m.trim, { outline: false, shadow: false, ao: 0 });
    this._part(bow, new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), m.accent, { z: 0.46, rx: Math.PI / 2, outline: false, shadow: false });             // grip wrap
    // belt dagger
    this._part(B, new THREE.CylinderGeometry(0.035, 0.03, 0.3, 8), m.leather, { x: -0.3, y: -0.06, z: 0.12, rx: 0.2, rz: 0.15 });
    this._part(B, new THREE.BoxGeometry(0.1, 0.03, 0.035), m.gold, { x: -0.3, y: 0.1, z: 0.12, outline: false, shadow: false, ao: 0 });
    // bracer stripes
    for (const A of [this.gearArmL, this.gearArmR]) for (const y of [-0.2, -0.3]) this._part(A, new THREE.TorusGeometry(0.108, 0.01, 6, 14), m.accent, { y, rx: Math.PI / 2, outline: false, shadow: false });
    // leaf-cut hem on the mantle, an archer's guard on the bow arm and a braid that swings out of the hood
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      this._part(B, new THREE.ConeGeometry(0.06, 0.17, 4), m.hood, { x: Math.sin(a) * 0.5, y: 0.62, z: Math.cos(a) * 0.425, rx: Math.PI, ry: a, outline: false, shadow: false });
    }
    this._part(this.gearArmL, new THREE.CylinderGeometry(0.115, 0.1, 0.22, 10), m.leather, { y: -0.17, outline: false });
    let braid = this._pivot(H, 0, -0.12, 0.42);
    for (let i = 0; i < 3; i++) {
      this._part(braid, new THREE.CapsuleGeometry(0.058 - i * 0.01, 0.1, 4, 8), m.hair, { y: -0.09, outline: false, shadow: false, ao: 0.3 });
      this.scarf.push(braid);
      braid = this._pivot(braid, 0, -0.17, 0);
    }
  }

  _gearScout() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // peaked cap
    this._part(H, new THREE.SphereGeometry(0.35, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.hat, { y: 0.13, sy: 0.9 });
    this._part(H, new RoundedBoxGeometry(0.38, 0.03, 0.28, 2, 0.012), m.hat, { y: 0.14, z: -0.38, rx: -0.16 });
    this._part(H, new THREE.SphereGeometry(0.035, 8, 8), m.accent, { y: 0.45, outline: false });
    this._part(H, new THREE.BoxGeometry(0.2, 0.06, 0.03), m.leather, { y: 0.17, z: 0.335, rx: -0.1, outline: false, shadow: false });                   // adjuster strap
    this._part(H, new THREE.BoxGeometry(0.05, 0.05, 0.034), m.gold, { y: 0.17, z: 0.35, outline: false, shadow: false, ao: 0 });
    // goggles pushed up onto the cap
    this._part(H, new THREE.TorusGeometry(0.352, 0.028, 6, 24), m.leather, { y: 0.22, rx: Math.PI / 2, outline: false });
    for (const s of [-1, 1]) {
      this._part(H, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 14), m.lens, { x: s * 0.115, y: 0.25, z: -0.325, rx: Math.PI / 2 - 0.25, outline: false });
      this._part(H, new THREE.TorusGeometry(0.09, 0.02, 6, 16), m.leather, { x: s * 0.115, y: 0.25, z: -0.34, rx: -0.25, outline: false });
    }
    // bandana with a knot at the back
    this._part(B, new THREE.TorusGeometry(0.17, 0.07, 8, 18), m.accent, { y: 0.98, rx: Math.PI / 2 });
    this._part(B, new THREE.ConeGeometry(0.13, 0.22, 4), m.accent, { y: 0.86, z: -0.16, rx: -0.15, rz: Math.PI / 4, sz: 0.5, outline: false });
    this._part(B, new THREE.ConeGeometry(0.07, 0.2, 5), m.accent, { x: -0.05, y: 0.88, z: 0.2, rx: 0.5, rz: 0.2, outline: false, shadow: false });
    this._part(B, new THREE.ConeGeometry(0.07, 0.2, 5), m.accent, { x: 0.06, y: 0.88, z: 0.2, rx: 0.5, rz: -0.3, outline: false, shadow: false });
    // messenger bag on a diagonal strap, plus a map tube across the back
    this._part(B, new THREE.BoxGeometry(0.07, 0.9, 0.03), m.leather, { y: 0.55, z: -0.205, rz: 0.55, outline: false });
    this._part(B, new THREE.BoxGeometry(0.07, 0.9, 0.03), m.leather, { y: 0.55, z: 0.205, rz: -0.55, outline: false, shadow: false });
    this._part(B, new RoundedBoxGeometry(0.42, 0.3, 0.16, 3, 0.05), m.pack, { x: -0.34, y: 0.12, z: 0.04, rz: 0.08 });
    this._part(B, new RoundedBoxGeometry(0.43, 0.1, 0.17, 2, 0.03), m.leather, { x: -0.34, y: 0.21, z: 0.04, rz: 0.08, outline: false });
    this._part(B, new THREE.BoxGeometry(0.1, 0.07, 0.03), m.gold, { x: -0.34, y: 0.17, z: -0.05, outline: false });
    const tube = this._fixed(B, 0.04, 0.6, 0.33, 0, 0, -0.55);
    this._part(tube, new THREE.CylinderGeometry(0.066, 0.066, 0.7, 12), m.leather);
    for (const s of [-1, 1]) this._part(tube, new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12), m.gold, { y: s * 0.34, outline: false });
    this._part(tube, new THREE.TorusGeometry(0.068, 0.012, 6, 12), m.accent, { y: 0.12, rx: Math.PI / 2, outline: false, shadow: false });
    // compass on the chest, watch on the wrist
    this._part(B, new THREE.TorusGeometry(0.05, 0.012, 6, 14), m.gold, { x: 0.17, y: 0.38, z: -0.215, outline: false, shadow: false });
    this._part(B, new THREE.CylinderGeometry(0.045, 0.045, 0.01, 12), m.lens, { x: 0.17, y: 0.38, z: -0.215, rx: Math.PI / 2, outline: false, shadow: false });
    this._part(this.gearArmL, new THREE.TorusGeometry(0.1, 0.018, 6, 14), m.gold, { y: -0.31, rx: Math.PI / 2, outline: false, shadow: false });
    // aviator ear flaps and a ponytail that whips out behind the cap
    for (const s of [-1, 1]) this._part(H, new RoundedBoxGeometry(0.06, 0.17, 0.15, 2, 0.02), m.hat, { x: s * 0.335, y: 0.02, z: -0.01, rz: s * -0.12, outline: false });
    let tail = this._pivot(H, 0, 0.06, 0.33);
    for (let i = 0; i < 3; i++) {
      this._part(tail, new THREE.CapsuleGeometry(0.07 - i * 0.014, 0.08, 4, 8), m.hair, { y: -0.08, outline: false, shadow: false, ao: 0.3 });
      this.scarf.push(tail);
      tail = this._pivot(tail, 0, -0.15, 0);
    }
  }

  _gearRelic() {
    const m = this.m, H = this.gearHead, B = this.gearBody;
    // pith helmet
    const hat = this._fixed(H, 0, 0.11, 0, -0.06, 0, 0);
    this._part(hat, new THREE.SphereGeometry(0.385, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), m.hat, { sy: 0.88 });
    this._part(hat, new THREE.CylinderGeometry(0.5, 0.5, 0.04, 28), m.hat, { y: 0.02, sz: 0.95 });
    this._part(hat, new THREE.CylinderGeometry(0.39, 0.39, 0.07, 22), m.leather, { y: 0.07, outline: false });
    this._part(hat, new THREE.TorusGeometry(0.39, 0.012, 6, 28), m.gold, { y: 0.115, rx: Math.PI / 2, outline: false, shadow: false });
    this._part(hat, new THREE.SphereGeometry(0.045, 8, 8), m.gold, { y: 0.34, outline: false });
    this._part(hat, new THREE.ConeGeometry(0.03, 0.12, 6), m.gold, { y: 0.4, outline: false, shadow: false });
    this._part(hat, new THREE.SphereGeometry(0.05, 8, 8), m.glow, { y: 0.2, z: -0.38, outline: false, shadow: false, ao: 0 });
    this._part(hat, new RoundedBoxGeometry(0.5, 0.2, 0.04, 2, 0.015), m.hat, { y: -0.07, z: 0.4, rx: 0.35, outline: false });                             // neck flap
    // gold pauldrons + clasp chain
    for (const s of [-1, 1]) {
      this._part(B, new THREE.SphereGeometry(0.17, 12, 10), m.gold, { x: s * 0.43, y: 0.88, sy: 0.68 });
      this._part(B, new THREE.SphereGeometry(0.04, 8, 6), m.glow, { x: s * 0.2, y: 0.9, z: 0.2, outline: false, shadow: false, ao: 0 });
    }
    this._part(B, new THREE.TorusGeometry(0.2, 0.012, 6, 20, Math.PI), m.gold, { y: 0.9, z: 0.2, rx: 0.0, rz: Math.PI, outline: false, shadow: false });
    // glowing amulet
    this._part(B, new THREE.TorusGeometry(0.19, 0.012, 6, 24), m.gold, { y: 0.9, rx: Math.PI / 2, sz: 0.8, outline: false });
    this._part(B, new THREE.SphereGeometry(0.075, 12, 10), m.glow, { y: 0.74, z: -0.25, outline: false, shadow: false, ao: 0 });
    // flowing cape (a chain of panels hanging from the shoulders) with gold trim and a glowing sigil
    let parent = this._pivot(B, 0, 0.9, 0.2);
    for (let i = 0; i < 3; i++) {
      this._part(parent, new THREE.BoxGeometry(0.62 - i * 0.05, 0.36, 0.03), m.pack, { y: -0.17, outline: i === 0 });
      this._part(parent, new THREE.BoxGeometry(0.62 - i * 0.05, 0.025, 0.036), m.gold, { y: -0.34, outline: false, shadow: false, ao: 0 });
      if (i === 1) this._part(parent, new THREE.OctahedronGeometry(0.085, 0), m.glow, { y: -0.17, z: 0.035, sz: 0.4, outline: false, shadow: false, ao: 0 });
      this.cape.push(parent);
      parent = this._pivot(parent, 0, -0.35, 0);
    }
    // gold bracers
    for (const A of [this.gearArmL, this.gearArmR]) {
      this._part(A, new THREE.CylinderGeometry(0.112, 0.105, 0.17, 12), m.gold, { y: -0.2 });
      this._part(A, new THREE.SphereGeometry(0.03, 8, 6), m.glow, { y: -0.2, z: -0.11, outline: false, shadow: false, ao: 0 });
    }
    // a big moustache and mutton-chops, a gem bandolier across the chest and a lantern on the belt
    for (const s of [-1, 1]) {
      this._part(H, new THREE.SphereGeometry(0.055, 8, 6), m.hair, { x: s * 0.058, y: -0.072, z: -0.312, sx: 1.55, sy: 0.55, sz: 0.6, rz: s * 0.25, outline: false, shadow: false, ao: 0.2 });
      this._part(H, new THREE.BoxGeometry(0.05, 0.17, 0.07), m.hair, { x: s * 0.298, y: -0.06, z: -0.1, outline: false, shadow: false, ao: 0.2 });
    }
    this._part(B, new THREE.BoxGeometry(0.07, 0.85, 0.03), m.leather, { y: 0.55, z: -0.205, rz: -0.55, outline: false });
    for (const t of [-0.26, 0, 0.26]) this._part(B, new THREE.SphereGeometry(0.035, 8, 6), m.glow, { x: 0.523 * t, y: 0.55 + 0.85 * t, z: -0.232, outline: false, shadow: false, ao: 0 });
    this._part(B, new THREE.CylinderGeometry(0.07, 0.07, 0.13, 10), m.gold, { x: -0.32, y: -0.02, z: 0.2, outline: false });
    this._part(B, new THREE.SphereGeometry(0.06, 8, 6), m.glow, { x: -0.32, y: -0.02, z: 0.2, outline: false, shadow: false, ao: 0 });
    this._part(B, new THREE.TorusGeometry(0.05, 0.012, 6, 10, Math.PI), m.gold, { x: -0.32, y: 0.07, z: 0.2, outline: false, shadow: false });
  }

  /* ----------------------------- API ----------------------------- */

  setSkin(c) {
    const m = this.m;
    m.shirt.color.set(c.shirt); m.trim.color.set(c.shirt).lerp(WHITE, 0.22);
    m.pants.color.set(c.pants);
    m.hat.color.set(c.hat); m.hood.color.set(c.hat);
    m.pack.color.set(c.pack); m.skin.color.set(c.skin);
    m.blush.color.set(c.skin).lerp(RED, 0.28);
    if (c.accent !== undefined) {
      m.accent.color.set(c.accent); m.glow.color.set(c.accent); m.glow.emissive.set(c.accent);
      m.iris.color.set(c.accent).lerp(DARK_EYE, 0.5);
      this._setRim(c.accent);
    }
    if (c.hair !== undefined) m.hair.color.set(c.hair);
    this._applyBuild(c.build);
    const gear = c.gear || 'explorer';
    if (gear !== this.gear) this._buildGear(gear);
  }

  /** Toggle the ink outline (it doubles the draw calls of every part, so slow devices turn it off). */
  setOutlines(on) {
    if (!this._outline || on === this._outlinesOn) return;
    this._outlinesOn = on;
    for (const set of Object.values(this._gearSets)) for (const o of set.outlines) o.visible = on && set === this._gearSet;
    for (const o of this._outlines) o.visible = on;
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
        T.mouth = 0.2;
        break;
      }
      case 'jump': {
        T.mouth = 0.6; T.brow = 1;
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
      case 'swing': {         // hanging from a vine: arms up on the rope, legs trailing, body follows the rope angle
        const th = ctx.swing ?? 0;
        T.mouth = 0.5; T.brow = 1;
        T.lsh = T.rsh = -2.75; T.lshz = -0.14; T.rshz = 0.14; T.lel = T.rel = -0.12;
        T.lhip = -0.35 + th * 0.25; T.rhip = -0.1 + th * 0.25; T.lknee = 0.7; T.rknee = 0.95;
        T.lean = th * 0.6; T.headX = 0.1;
        T.bodyY = 0.04;
        break;
      }
      case 'reach': {         // flying to the next vine: one hand stretched out ahead, legs tucked, leaning into the flight
        const up = (ctx.vy ?? 0) > 0 ? 1 : 0;
        T.mouth = 0.45; T.brow = 1;
        T.lsh = -2.95; T.rsh = -2.6 + up * 0.15; T.lshz = -0.1; T.rshz = 0.3; T.lel = -0.05; T.rel = -0.35;
        T.lhip = -0.85 - up * 0.2; T.rhip = -0.3; T.lknee = 1.15; T.rknee = 0.8;
        T.lean = -0.28; T.headX = 0.16;
        T.roll = roll;
        T.bodyY = 0.04;
        break;
      }
      case 'slide': {
        T.mouth = 0.12;
        T.rootX = 1.0; T.rootY = 0.1;
        T.lhip = -0.35; T.rhip = -0.2; T.lknee = 0.35; T.rknee = 0.55;
        T.lsh = -0.9; T.rsh = -1.1; T.lshz = -0.4; T.rshz = 0.4; T.lel = T.rel = -0.5;
        T.headX = -0.65;
        break;
      }
      case 'dead': {
        T.mouth = 0.7; T.brow = -1;
        T.rootX = 1.5; T.rootY = 0.14;
        T.lhip = -0.3; T.rhip = 0.25; T.lknee = 0.3; T.rknee = 0.15;
        T.lsh = -0.5; T.rsh = -1.0; T.lshz = -1.0; T.rshz = 1.1; T.lel = -0.3; T.rel = -0.1;
        T.headX = -0.35; T.headY = 0.3;
        break;
      }
      case 'cheer': {
        T.mouth = 1; T.brow = 1;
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
        T.mouth = 0.25; T.brow = 0.6;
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

    // face: blinking, squinting (cheer) / closed eyes (crash), lifted brows, open mouth
    const lidTarget = this.mode === 'dead' ? 0.9 : this.mode === 'cheer' ? 0.5 : 0;
    this._lid += (lidTarget - this._lid) * (1 - Math.exp(-14 * dt));
    this._blinkIn -= dt;
    if (this._blinkIn <= 0) { this._blink = 1; this._blinkIn = 2 + Math.random() * 3.5; }
    let blink = 0;
    if (this._blink > 0) { this._blink = Math.max(0, this._blink - dt * 7.5); blink = Math.sin(this._blink * Math.PI); }
    this.eyes.scale.y = Math.max(0.06, 1 - Math.max(this._lid, blink) * 0.94);
    this.mouthOpen.scale.y = Math.max(0.001, p.mouth);
    this.brows.position.y = p.brow * 0.03;
    this.m.glow.emissiveIntensity = 1.4 + Math.sin(this.time * 3) * 0.35;      // amulets, gems and sigils breathe

    // cloth: scarf / cape stream behind the runner; calmer when standing still
    const wind = running || this.mode === 'jump' || this.mode === 'swing' || this.mode === 'reach' ? 0.5 + Math.min(1, speed * 0.5) : this.mode === 'slide' ? 0.3 : 0.12;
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
    this._gearSets = {}; this._gearSet = null;
    this._mat.forEach((m) => m.dispose());
  }
}
