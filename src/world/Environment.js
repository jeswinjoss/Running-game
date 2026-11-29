import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANE_WIDTH, TRACK, PHASE_LENGTH } from '../core/constants.js';
import {
  makeStoneTexture, makeGrassTexture, makeGlowTexture, makeRayTexture,
  createSky, createRays, createFireflies, createPhaseState, samplePhase,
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
    this.phase = createPhaseState();
    this._lastPhaseT = -1;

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
    sun.shadow.mapSize.set(1024, 1024);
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
    const grassTex = this._own(makeGrassTexture());
    grassTex.repeat.set(10, 8);

    // merged, built-once path geometry (4 draw calls per segment)
    const grooveParts = [];
    for (const x of [-LANE_WIDTH / 2, LANE_WIDTH / 2]) grooveParts.push(new THREE.BoxGeometry(0.07, 0.02, L).translate(x, 0.161, 0));
    for (let i = 0; i < 6; i++) grooveParts.push(new THREE.BoxGeometry(W - 0.2, 0.02, 0.06).translate(0, 0.161, -L / 2 + (i + 0.5) * (L / 6)));
    const floorParts = [-1, 1].map((s) => new THREE.BoxGeometry(40, 0.3, L).translate(s * (W / 2 + 20), -0.15, 0));
    const curbParts = [-1, 1].map((s) => new THREE.BoxGeometry(0.6, 0.55, L).translate(s * (W / 2 + 0.2), 0.2, 0));
    const merged = {
      grooves: g(mergeGeometries(grooveParts)),
      floors: g(mergeGeometries(floorParts)),
      curbs: g(mergeGeometries(curbParts)),
    };
    [...grooveParts, ...floorParts, ...curbParts].forEach((p) => p.dispose());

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
      },
      mat: {
        stone: m({ color: 0xb4ab92, map: stoneTex }),
        groove: m({ color: 0x4e473a }),
        grass: m({ color: 0xffffff, map: grassTex }),
        moss: m({ color: 0x5e7a3a, flatShading: true }),
        bark: m({ color: 0x5a3d26, flatShading: true }),
        leaf: m({ color: 0xffffff, flatShading: true }),
        rock: m({ color: 0xffffff, flatShading: true }),
        stem: m({ color: 0xe8e0c8 }),
        ruin: m({ color: 0xb3a98a, flatShading: true, map: obstacleTex }),
        glowCap,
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
    const p = samplePhase(t, this.phase);
    this.sky.apply(p);
    this.scene.fog.color.copy(p.hor).lerp(p.mid, 0.12);
    this.hemi.color.copy(p.hemiSky); this.hemi.groundColor.copy(p.hemiGround); this.hemi.intensity = p.hemiI;
    this.sun.color.copy(p.sun); this.sun.intensity = p.sunI;
    const night = p.stars;
    this.shared.glowCap.color.setScalar(0.45 + night * 0.85);
    this.fireflies.material.opacity = 0.35 + night * 0.65;
    this.rays.group.visible = this._effects !== false && night < 0.7;
    this._rayIntensity = Math.max(0, 1 - night * 1.2);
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
      }
    }
    this.applyPhase((distance / PHASE_LENGTH) % 1);
    this.rays.update(this.time, this._rayIntensity ?? 1);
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
