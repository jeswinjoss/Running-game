import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANE_WIDTH, TRACK, PHASE_LENGTH } from '../core/constants.js';
import { DEVICE } from '../core/device.js';
import {
  makeStoneTexture, makeStoneBump, makeGrassTexture, makeGlowTexture, makeRayTexture, makeCrystalPathTexture, makeCloudTexture,
  makeAncientPathTexture, makeForestFloorTexture, PHASES_KINGDOM,
  createSky, createRays, createFireflies, createPhaseState, samplePhase, PHASES, PHASES_AURORA,
} from '../core/gfx.js';
import { TrackSegment } from './TrackSegment.js';

/**
 * Lighting, sky, fog and the endless recycled track.
 * Segments scroll toward +z; once one passes behind the camera it jumps to the far end and is re-dressed.
 * The whole scene drifts through a day -> dusk -> night -> dawn cycle as the player runs.
 */
export class Environment {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this._owned = [];
    this.time = 0;
    this.world = 0;   // 0 = Lost Jungle, 1 = Aurora Realm, 2 = Ancient Kingdom
    this.exposure = 1.05;   // camera exposure for the current time of day (Game applies it every frame)
    this._phaseBase = 0;   // distance at which the current world began (its day cycle starts there)
    this.phase = createPhaseState();
    this._lastPhaseT = -1;
    this.chasmAt = null;   // (fc) => boolean: should the segment centred at fc (metres run) be a chasm? (Wild Vines)

    this._setupSharedAssets();
    this._setupAtmosphere();
    this._setupLights();
    this._setupBackdrop();
    this._buildTrack();
    this.applyPhase(0);
  }

  _own(x) { this._owned.push(x); return x; }

  _setupAtmosphere() {
    this.sky = createSky(200);
    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.Fog(0xc4dbb0, 30, 175);
    this.glowTex = this._own(makeGlowTexture());
    this.rayTex = this._own(makeRayTexture());

    this.rays = createRays(this.rayTex, [
      { x: -16, y: 20, z: -30, w: 9, h: 46, rot: 0.42, opacity: 0.16 },
      { x: -5, y: 21, z: -52, w: 7, h: 48, rot: 0.34, opacity: 0.12 },
      { x: 13, y: 20, z: -40, w: 8, h: 46, rot: 0.3, opacity: 0.1 },
    ]);
    this.scene.add(this.rays.group);

    this.fireflies = createFireflies(this.glowTex, { count: 110, spread: [34, 7, 110], center: [0, 3.2, -55], size: 0.42 });
    this.scene.add(this.fireflies.points);
  }

  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xcfe9c4, 0x2a3a22, 0.85);
    this.scene.add(this.hemi);

    const sun = new THREE.DirectionalLight(0xffe2a8, 2.2);
    sun.position.set(-14, 24, 10);
    sun.target.position.set(0, 0, -6);
    sun.castShadow = true;
    const small = DEVICE.mobile || DEVICE.lowEnd;
    sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);   // crisper shadow edges on desktop
    sun.shadow.radius = 2.5;
    const c = sun.shadow.camera;
    c.left = -16; c.right = 16; c.top = 22; c.bottom = -22;
    c.near = 1; c.far = 70;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  _setupBackdrop() {
    // hazy far-away jungle hills + a distant temple, fixed in the world (they never scroll)
    const group = new THREE.Group();
    const hillMat = this._own(new THREE.MeshStandardMaterial({ color: 0x2d5a45, roughness: 1, flatShading: true }));
    const coneGeo = this._own(new THREE.ConeGeometry(1, 1, 7));
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(coneGeo, hillMat);
      const w = 22 + Math.random() * 30, h = 14 + Math.random() * 26;
      m.scale.set(w, h, w);
      m.position.set(-130 + i * 17 + Math.random() * 8, h / 2 - 2, -150 - Math.random() * 20);
      group.add(m);
    }
    const stoneMat = this._own(new THREE.MeshStandardMaterial({ color: 0x8c8a78, roughness: 1, flatShading: true }));
    const tierGeo = this._own(new THREE.BoxGeometry(1, 1, 1));
    const sizes = [[34, 5], [26, 5], [18, 5], [10, 4]];
    let y = 0;
    for (const [w, h] of sizes) {
      const t = new THREE.Mesh(tierGeo, stoneMat);
      t.scale.set(w, h, w); t.position.set(34, y + h / 2, -138); y += h;
      group.add(t);
    }
    this.backdrop = group;
    this.scene.add(group);

    // Aurora Realm backdrop: a ringed planet and violet crystal spires on the horizon
    const far = new THREE.Group();
    const planet = new THREE.Mesh(
      this._own(new THREE.SphereGeometry(26, 32, 20)),
      this._own(new THREE.MeshStandardMaterial({ color: 0x9a7aff, emissive: 0x3a2a8a, emissiveIntensity: 0.7, roughness: 1 })),
    );
    planet.position.set(-70, 42, -175);
    const ring = new THREE.Mesh(
      this._own(new THREE.RingGeometry(34, 54, 64)),
      this._own(new THREE.MeshBasicMaterial({ color: 0xd8b8ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })),
    );
    ring.position.copy(planet.position);
    ring.rotation.set(-1.25, 0.15, 0.35);
    const spireMat = this._own(new THREE.MeshStandardMaterial({ color: 0x4a3a9a, emissive: 0x2a1a6a, emissiveIntensity: 0.8, roughness: 0.6, flatShading: true }));
    const spireGeo = this._own(new THREE.ConeGeometry(1, 1, 6));
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(spireGeo, spireMat);
      const w = 8 + Math.random() * 10, h = 30 + Math.random() * 40;
      m.scale.set(w, h, w);
      m.position.set(-120 + i * 18 + Math.random() * 8, h / 2 - 4, -150 - Math.random() * 25);
      far.add(m);
    }
    far.add(planet, ring);
    far.visible = false;
    this.backdropAurora = far;
    this.scene.add(far);

    // Ancient Kingdom backdrop: a ruined castle on a hill, ringed by giant dark trees, windows lit by torchlight
    const kd = new THREE.Group();
    const castleMat = this._own(new THREE.MeshStandardMaterial({ color: 0x5a5648, roughness: 1, flatShading: true }));
    const roofMat = this._own(new THREE.MeshStandardMaterial({ color: 0x6a3a2a, roughness: 1, flatShading: true }));
    const winMat = this._own(new THREE.MeshBasicMaterial({ color: 0xffc060 }));
    const hillMat2 = this._own(new THREE.MeshStandardMaterial({ color: 0x2a4a30, roughness: 1, flatShading: true }));
    const treeMat = this._own(new THREE.MeshStandardMaterial({ color: 0x1f4a2c, roughness: 1, flatShading: true }));
    const box = this._own(new THREE.BoxGeometry(1, 1, 1));
    const cyl = this._own(new THREE.CylinderGeometry(1, 1, 1, 8));
    const cone = this._own(new THREE.ConeGeometry(1, 1, 8));
    const mesh = (g, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); kd.add(o); return o; };
    mesh(cone, hillMat2, 28, 14, -155, 60, 28, 40);
    mesh(box, castleMat, 28, 34, -152, 34, 12, 10);                      // curtain wall
    for (const [x, h] of [[12, 26], [28, 34], [44, 28]]) {               // towers with pointed roofs
      mesh(cyl, castleMat, x, 28 + h / 4, -152, 5, h / 2, 5);
      mesh(cone, roofMat, x, 28 + h / 2 + 4, -152, 6.5, 8, 6.5);
      mesh(box, winMat, x, 30 + h / 4, -146.5, 1.1, 2.2, 0.2);
    }
    mesh(box, winMat, 24, 36, -146.8, 1.6, 2.4, 0.2);
    mesh(box, winMat, 32, 36, -146.8, 1.6, 2.4, 0.2);
    for (let i = 0; i < 20; i++) {                                       // giant trees along the horizon
      const x = -140 + i * 14 + Math.random() * 8, h = 28 + Math.random() * 26, w = 9 + Math.random() * 8;
      mesh(cone, treeMat, x, h / 2 - 3, -135 - Math.random() * 25, w, h, w);
    }
    kd.visible = false;
    this.backdropKingdom = kd;
    this.scene.add(kd);
  }

  _setupSharedAssets() {
    const L = TRACK.segmentLength, W = TRACK.pathWidth;
    const g = (geom) => this._own(geom);
    const m = (opts) => this._own(new THREE.MeshStandardMaterial({ roughness: 0.95, ...opts }));

    // textures (path and obstacle textures are clones so each can have its own UV repeat)
    const stoneTex = this._own(makeStoneTexture());
    stoneTex.repeat.set(3, 12);
    const obstacleTex = this._own(stoneTex.clone());
    obstacleTex.repeat.set(1, 1);
    obstacleTex.needsUpdate = true;
    // height maps: slab edges and grooves catch the sun, which makes the flat boxes read as carved stone
    const stoneBump = this._own(makeStoneBump());
    stoneBump.repeat.set(3, 12);
    const obstacleBump = this._own(stoneBump.clone());
    obstacleBump.repeat.set(1, 1);
    obstacleBump.needsUpdate = true;
    const grassTex = this._own(makeGrassTexture());
    grassTex.repeat.set(10, 8);

    // merged, built-once path geometry (4 draw calls per segment)
    const grooveParts = [];
    for (const x of [-LANE_WIDTH / 2, LANE_WIDTH / 2]) grooveParts.push(new THREE.BoxGeometry(0.07, 0.02, L).translate(x, 0.175, 0));
    for (let i = 0; i < 6; i++) grooveParts.push(new THREE.BoxGeometry(W - 0.2, 0.02, 0.06).translate(0, 0.175, -L / 2 + (i + 0.5) * (L / 6)));
    const floorParts = [-1, 1].map((s) => new THREE.BoxGeometry(40, 0.3, L).translate(s * (W / 2 + 20), -0.15, 0));
    const curbParts = [-1, 1].map((s) => new THREE.BoxGeometry(0.6, 0.55, L).translate(s * (W / 2 + 0.2), 0.2, 0));
    // Wild Vines: rock under the path / ground, and the abyss plane used where the path is missing
    const skirtH = 9.2, skirtY = -0.05 - skirtH / 2;
    const skirtSideParts = [-1, 1].map((s) => new THREE.BoxGeometry(40, skirtH, L).translate(s * (W / 2 + 20), skirtY, 0));
    const pitGeo = new THREE.PlaneGeometry(W + 0.2, L);
    pitGeo.rotateX(-Math.PI / 2);
    pitGeo.translate(0, -9, 0);
    const merged = {
      skirt: g(new THREE.BoxGeometry(W, skirtH, L).translate(0, skirtY, 0)),
      skirtSides: g(mergeGeometries(skirtSideParts)),
      pit: g(pitGeo),
      seam: g(new THREE.BoxGeometry(W - 0.02, 0.2, L + 0.7).translate(0, 0.03, 0)),   // hidden under the path: fills the hairline cracks between segments
      grooves: g(mergeGeometries(grooveParts)),
      floors: g(mergeGeometries(floorParts)),
      curbs: g(mergeGeometries(curbParts)),
    };
    [...grooveParts, ...floorParts, ...curbParts, ...skirtSideParts].forEach((p) => p.dispose());

    // Aurora Realm materials / textures
    const crystalTex = this._own(makeCrystalPathTexture());
    crystalTex.repeat.set(3, 12);
    const cloudTex = this._own(makeCloudTexture());
    cloudTex.repeat.set(6, 5);

    // Ancient Kingdom materials / textures
    const kPathTex = this._own(makeAncientPathTexture());
    kPathTex.repeat.set(3, 12);
    const forestTex = this._own(makeForestFloorTexture());
    forestTex.repeat.set(10, 8);
    // flames are unlit and flicker (see update); gold and the torch glow are lit but emissive
    const flame = this._own(new THREE.MeshBasicMaterial({ color: 0xffa030 }));

    const canopy = g(new THREE.IcosahedronGeometry(1.7, 1));
    const cap = g(new THREE.SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2));

    // unlit so the mushrooms glow; brightness is driven by the day cycle
    const glowCap = this._own(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    this.shared = {
      tex: { stoneObstacle: obstacleTex },
      glowCap,
      geo: {
        path: g(new THREE.BoxGeometry(W, 0.3, L)),
        ...merged,
        trunk: g(new THREE.CylinderGeometry(0.28, 0.45, 4, 7)),
        canopy,
        bush: g(new THREE.IcosahedronGeometry(1, 1)),
        rock: g(new THREE.DodecahedronGeometry(1, 0)),
        stem: g(new THREE.CylinderGeometry(0.07, 0.11, 0.5, 6)),
        cap,
        pillar: g(new THREE.BoxGeometry(1, 4.4, 1)),
        pillarCap: g(new THREE.BoxGeometry(1.4, 0.4, 1.4)),
        archPost: g(new THREE.BoxGeometry(1.2, 7.5, 1.2)),
        archBeam: g(new THREE.BoxGeometry(W + 4.6, 1.1, 1.5)),
        archMoss: g(new THREE.BoxGeometry(W + 4.9, 0.25, 1.7)),
        crystal: g(new THREE.ConeGeometry(0.35, 1.8, 6)),
        crystalBig: g(new THREE.ConeGeometry(0.9, 6.5, 6)),
        islandRock: g(new THREE.ConeGeometry(2.2, 2.6, 7)),
        islandTop: g(new THREE.CylinderGeometry(2.3, 2.2, 0.28, 9)),
        ring: g(new THREE.TorusGeometry(6.6, 0.22, 8, 40)),
        wall: g(new THREE.BoxGeometry(5, 2.6, 0.9)),
        torchPost: g(new THREE.CylinderGeometry(0.07, 0.1, 2.4, 6)),
        flame: g(new THREE.ConeGeometry(0.2, 0.62, 7)),
        heap: g(new THREE.ConeGeometry(0.9, 0.7, 8)),
        chestBody: g(new THREE.BoxGeometry(1, 0.6, 0.7)),
        chestLid: g(new THREE.BoxGeometry(1.06, 0.24, 0.76)),
        bannerPole: g(new THREE.CylinderGeometry(0.06, 0.06, 5, 6)),
        banner: g(new THREE.PlaneGeometry(0.95, 2.3)),
      },
      mat: {
        stone: m({ color: 0xb4ab92, map: stoneTex, bumpMap: stoneBump, bumpScale: 1.6 }),
        cliff: m({ color: 0x5a5440, flatShading: true }),
        pit: this._own(new THREE.MeshBasicMaterial({ color: 0x0b1a14 })),
        mist: this._own(new THREE.MeshBasicMaterial({ color: 0xbfe6c8, transparent: true, opacity: 0.22, depthWrite: false })),
        groove: m({ color: 0x4e473a }),
        grass: m({ color: 0xffffff, map: grassTex }),
        moss: m({ color: 0x5e7a3a, flatShading: true }),
        bark: m({ color: 0x5a3d26, flatShading: true }),
        leaf: m({ color: 0xffffff, flatShading: true }),
        rock: m({ color: 0xffffff, flatShading: true }),
        stem: m({ color: 0xe8e0c8 }),
        ruin: m({ color: 0xb3a98a, flatShading: true, map: obstacleTex, bumpMap: obstacleBump, bumpScale: 1.2 }),
        glowCap,
        crystalPath: m({ color: 0xffffff, map: crystalTex, emissive: 0xffffff, emissiveMap: crystalTex, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3 }),
        glowLine: this._own(new THREE.MeshBasicMaterial({ color: 0x9ff8ff })),
        cloud: m({ color: 0xffffff, map: cloudTex, emissive: 0x3a2a7a, emissiveIntensity: 0.6 }),
        crystalCurb: m({ color: 0x3a2a6a, emissive: 0x6a3aff, emissiveIntensity: 0.55, roughness: 0.3, flatShading: true }),
        crystal: m({ color: 0xffffff, emissive: 0x553388, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.2, flatShading: true }),
        islandRock: m({ color: 0xffffff, flatShading: true }),
        islandTop: m({ color: 0x66e0b8, emissive: 0x1a6a5a, emissiveIntensity: 0.6, flatShading: true }),
        ring: this._own(new THREE.MeshBasicMaterial({ color: 0xff8fe8 })),
        kingdomPath: m({ color: 0xffffff, map: kPathTex, roughness: 0.9 }),
        kingdomGroove: m({ color: 0x3a2e1c }),
        forest: m({ color: 0xffffff, map: forestTex }),
        kingdomCurb: m({ color: 0x8a7a58, flatShading: true }),
        flame,
        gold: m({ color: 0xffc83a, emissive: 0xa06a00, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.8, flatShading: true }),
        chestWood: m({ color: 0x6a3f1e, flatShading: true }),
        bannerCloth: m({ color: 0xa8281e, emissive: 0x3a0a08, emissiveIntensity: 0.5, side: THREE.DoubleSide, flatShading: true }),
        torchPost: m({ color: 0x3e2a18, flatShading: true }),
      },
    };
  }

  _buildTrack() {
    for (let i = 0; i < TRACK.segmentCount; i++) {
      const seg = new TrackSegment(this.shared);
      seg.group.position.z = TRACK.segmentLength * 0.5 - i * TRACK.segmentLength;
      this.scene.add(seg.group);
      this.segments.push(seg);
    }
  }

  /** Blend sky, fog and light to position t (0..1) in the day cycle. */
  applyPhase(t) {
    if (Math.abs(t - this._lastPhaseT) < 0.0004) return;
    this._lastPhaseT = t;
    const p = samplePhase(t, this.phase, this.world === 2 ? PHASES_KINGDOM : this.world === 1 ? PHASES_AURORA : PHASES);
    this.sky.apply(p);
    this.scene.fog.color.copy(p.hor).lerp(p.mid, 0.12);
    this.hemi.color.copy(p.hemiSky); this.hemi.groundColor.copy(p.hemiGround); this.hemi.intensity = p.hemiI;
    this.sun.color.copy(p.sun); this.sun.intensity = p.sunI;
    this.exposure = p.expo;
    const night = p.stars;
    this.shared.glowCap.color.setScalar(0.45 + night * 0.85);
    this.shared.mat.glowLine.color.setScalar(0.7 + night * 0.3);
    this.fireflies.material.opacity = 0.35 + night * 0.65;
    this.rays.group.visible = this._effects !== false && night < 0.7;
    this._rayIntensity = Math.max(0, 1 - night * 1.2);
  }

  /** Swap the whole environment to another world (0 jungle / 1 aurora / 2 kingdom). Called while the screen is hidden by the portal flash. */
  setWorld(w, distance = 0) {
    if (w === this.world) return;
    this.world = w;
    this._phaseBase = w ? distance : 0;
    this.segments.forEach((seg) => seg.setWorld(w));
    this.backdrop.visible = w === 0;
    this.backdropAurora.visible = w === 1;
    this.backdropKingdom.visible = w === 2;
    this.fireflies.material.color.set(w === 2 ? 0xffd070 : w ? 0xc8a8ff : 0xd9ff8a);
    this._lastPhaseT = -1;
    this.applyPhase(0);
  }

  /** Every segment back to solid ground (new run). */
  clearChasm() { for (const seg of this.segments) if (seg.chasm) seg.setChasm(false); this.setVinesActive(false); }

  /** Rock under the path (the cliff face at the chasm edge) is only drawn while the Wild Vines section is on. */
  setVinesActive(on) {
    if (this._vinesOn === on) return;
    this._vinesOn = on;
    for (const seg of this.segments) { seg.skirtOn = on; seg._applyChasm(); }
  }

  setShadows(on) { this.sun.castShadow = on; }
  setEffects(on) { this._effects = on; this.fireflies.setVisible(on); if (!on) this.rays.group.visible = false; this._lastPhaseT = -1; }

  /**
   * @param travel   metres the world scrolls this frame
   * @param distance total distance run (drives the day cycle)
   */
  update(travel, dt, distance, camera) {
    this.time += dt;
    const L = TRACK.segmentLength;
    const total = L * TRACK.segmentCount;
    for (const seg of this.segments) {
      seg.group.position.z += travel;
      if (seg.group.position.z > L * 1.5) {
        seg.group.position.z -= total;
        seg.randomize();
        seg.setChasm(this.chasmAt ? this.chasmAt(distance + travel - seg.group.position.z) : false);
      }
    }
    this.applyPhase((((distance - this._phaseBase) / PHASE_LENGTH) % 1 + 1) % 1);
    this.rays.update(this.time, this._rayIntensity ?? 1);
    this.sky.update(this.time);
    if (this.world === 2) {   // torch flames and treasure glints flicker
      const f = 0.82 + 0.18 * Math.sin(this.time * 17) * Math.sin(this.time * 5.3 + 1);
      this.shared.mat.flame.color.setRGB(1, 0.62 * f, 0.18 * f);
      this.shared.mat.gold.emissiveIntensity = 0.7 + 0.3 * Math.sin(this.time * 3);
    }
    this.fireflies.update(this.time, travel);
    this.sky.mesh.position.copy(camera.position); // sky never parallaxes
  }

  dispose() {
    this.segments.forEach((s) => { this.scene.remove(s.group); s.dispose(); });
    this.sky.dispose();
    this.rays.dispose();
    this.fireflies.dispose();
    this._owned.forEach((o) => o.dispose());
  }
}
