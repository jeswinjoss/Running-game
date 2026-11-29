import * as THREE from 'three';
import { TRACK } from '../core/constants.js';
import { TrackSegment } from './TrackSegment.js';

/**
 * Lighting, fog, sky and the endless recycled track.
 * Segments scroll toward +z; once one passes behind the camera it
 * jumps to the far end of the track and is re-dressed.
 */
export class Environment {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this._owned = [];

    this._setupAtmosphere();
    this._setupLights();
    this._setupSharedAssets();
    this._buildTrack();
  }

  _own(x) { this._owned.push(x); return x; }

  _setupAtmosphere() {
    const sky = new THREE.Color(0x9fc9a2);
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 40, 150);
  }

  _setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe9c4, 0x2a3a22, 0.85));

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

  _setupSharedAssets() {
    const L = TRACK.segmentLength, W = TRACK.pathWidth;
    const g = (geom) => this._own(geom);
    const m = (color) => this._own(new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true }));

    this.shared = {
      geo: {
        path: g(new THREE.BoxGeometry(W, 0.3, L)),
        line: g(new THREE.BoxGeometry(0.07, 0.02, L)),
        seam: g(new THREE.BoxGeometry(W - 0.2, 0.02, 0.06)),
        floor: g(new THREE.BoxGeometry(40, 0.3, L)),
        curb: g(new THREE.BoxGeometry(0.6, 0.55, L)),
        trunk: g(new THREE.CylinderGeometry(0.28, 0.45, 4, 7)),
        leafBig: g(new THREE.ConeGeometry(2.1, 3.4, 7)),
        leafSmall: g(new THREE.ConeGeometry(1.5, 2.6, 7)),
        rock: g(new THREE.DodecahedronGeometry(1, 0)),
        pillar: g(new THREE.BoxGeometry(1, 4.4, 1)),
        pillarCap: g(new THREE.BoxGeometry(1.4, 0.4, 1.4)),
      },
      mat: {
        stone: m(0x9a9078),
        groove: m(0x5a5241),
        grass: m(0x2f5a2b),
        moss: m(0x5e7a3a),
        bark: m(0x5a3d26),
        leafA: m(0x2f7a3a),
        leafB: m(0x3f9a45),
        ruin: m(0xb3a98a),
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

  update(distance) {
    const L = TRACK.segmentLength;
    const total = L * TRACK.segmentCount;
    for (const seg of this.segments) {
      seg.group.position.z += distance;
      if (seg.group.position.z > L * 1.5) {
        seg.group.position.z -= total;
        seg.randomize();
      }
    }
  }

  dispose() {
    this.segments.forEach((s) => this.scene.remove(s.group));
    this._owned.forEach((o) => o.dispose());
  }
}
