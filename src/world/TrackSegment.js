import * as THREE from 'three';
import { LANE_WIDTH, TRACK } from '../core/constants.js';

// scratch objects shared by every segment (no per-frame allocation)
const _o = new THREE.Object3D();
const _tree = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const LEAF_TINTS = [0x2f7a3a, 0x3f9a45, 0x4aa84a, 0x2a6e44, 0x5fae3c];
const BUSH_TINTS = [0x2d6b34, 0x3a8a3f, 0x4f9a3a, 0x2f5f3a];
const ROCK_TINTS = [0x6d7a52, 0x7d8460, 0x5d6b48];
const GLOW_TINTS = [0x5ff0d8, 0xff7ad9, 0xffc24a, 0x7aa8ff];

/**
 * One reusable chunk of jungle path.
 * The path itself is 4 merged meshes; all scenery is drawn with InstancedMesh (one draw call per kind
 * of object per segment), and re-dressed -- not rebuilt -- every time the segment is recycled.
 */
export class TrackSegment {
  constructor(shared) {
    this.shared = shared;
    this.group = new THREE.Group();
    this._buildPath();
    this._buildDecor();
    this.randomize();
  }

  _buildPath() {
    const { geo, mat } = this.shared;
    const path = new THREE.Mesh(geo.path, mat.stone);
    path.receiveShadow = true;
    const grooves = new THREE.Mesh(geo.grooves, mat.groove);
    const floors = new THREE.Mesh(geo.floors, mat.grass);
    floors.receiveShadow = true;
    const curbs = new THREE.Mesh(geo.curbs, mat.moss);
    curbs.castShadow = true;
    curbs.receiveShadow = true;
    this.group.add(path, grooves, floors, curbs);
  }

  _inst(geometry, material, count, { shadow = false, colors = false } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    if (colors) mesh.setColorAt(0, _c.set(0xffffff));
    this.group.add(mesh);
    return mesh;
  }

  _buildDecor() {
    const { geo, mat } = this.shared;
    const T = 12;   // trees (6 per side)
    this.n = { tree: T, bush: 10, rock: 8, mush: 12, pillar: 2, arch: 1 };
    this.inst = {
      trunk: this._inst(geo.trunk, mat.bark, T),
      canopyA: this._inst(geo.canopy, mat.leaf, T, { colors: true }),
      canopyB: this._inst(geo.canopy, mat.leaf, T, { colors: true }),
      bush: this._inst(geo.bush, mat.leaf, this.n.bush, { colors: true }),
      rock: this._inst(geo.rock, mat.rock, this.n.rock, { shadow: false, colors: true }),
      stem: this._inst(geo.stem, mat.stem, this.n.mush),
      cap: this._inst(geo.cap, mat.glowCap, this.n.mush, { colors: true }),
      shaft: this._inst(geo.pillar, mat.ruin, this.n.pillar, { shadow: true }),
      shaftCap: this._inst(geo.pillarCap, mat.moss, this.n.pillar, { shadow: true }),
      archPost: this._inst(geo.archPost, mat.ruin, 2, { shadow: true }),
      archBeam: this._inst(geo.archBeam, mat.ruin, 1, { shadow: true }),
      archMoss: this._inst(geo.archMoss, mat.moss, 1),
    };
  }

  _setTRS(x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) {
    _o.position.set(x, y, z);
    _o.rotation.set(rx, ry, rz);
    _o.scale.set(sx, sy, sz);
    _o.updateMatrix();
    return _o.matrix;
  }

  _setLocal(mesh, i, parent, x, y, z, sx, sy, sz) {
    _o.position.set(x, y, z);
    _o.rotation.set(0, 0, 0);
    _o.scale.set(sx, sy, sz);
    _o.updateMatrix();
    _m.multiplyMatrices(parent, _o.matrix);
    mesh.setMatrixAt(i, _m);
  }

  _tint(mesh, i, palette) {
    _c.set(palette[(Math.random() * palette.length) | 0]);
    _c.offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
    mesh.setColorAt(i, _c);
  }

  /** Re-scatter decoration. No allocations. */
  randomize() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.inst;
    let ti = 0, bi = 0, ri = 0, mi = 0, pi = 0;

    for (const side of [-1, 1]) {
      // trees
      for (let k = 0; k < 6; k++) {
        const s = 0.8 + r() * 0.9;
        const z = (r() - 0.5) * L;
        const x = side * (edge + 2.2 + r() * 13);
        _tree.copy(this._setTRS(x, 0, z, s, s * (0.9 + r() * 0.5), s, r() * Math.PI));
        this._setLocal(I.trunk, ti, _tree, 0, 2, 0, 1, 1, 1);
        this._setLocal(I.canopyA, ti, _tree, 0, 5.4, 0, 1.25, 0.95, 1.25);
        this._setLocal(I.canopyB, ti, _tree, 0.7, 6.9, 0.2, 0.8, 0.7, 0.8);
        this._tint(I.canopyA, ti, LEAF_TINTS);
        this._tint(I.canopyB, ti, LEAF_TINTS);
        ti++;
      }
      // bushes hugging the path
      for (let k = 0; k < 5; k++) {
        const s = 0.6 + r() * 0.9;
        I.bush.setMatrixAt(bi, this._setTRS(side * (edge + 0.9 + r() * 4), 0.3 * s, (r() - 0.5) * L, s * 1.3, s * 0.8, s * 1.1, r() * 3));
        this._tint(I.bush, bi, BUSH_TINTS);
        bi++;
      }
      // rocks
      for (let k = 0; k < 4; k++) {
        const s = 0.5 + r() * 1.1;
        I.rock.setMatrixAt(ri, this._setTRS(side * (edge + 0.8 + r() * 5), 0.2 * s, (r() - 0.5) * L, s, s * 0.7, s, r() * Math.PI, r() * 0.5, r() * 0.5));
        this._tint(I.rock, ri, ROCK_TINTS);
        ri++;
      }
      // glowing mushrooms
      for (let k = 0; k < 6; k++) {
        const s = 0.7 + r() * 1.1;
        const x = side * (edge + 0.5 + r() * 3.5), z = (r() - 0.5) * L;
        I.stem.setMatrixAt(mi, this._setTRS(x, 0.25 * s, z, s, s, s));
        I.cap.setMatrixAt(mi, this._setTRS(x, 0.5 * s, z, s, s, s));
        this._tint(I.cap, mi, GLOW_TINTS);
        mi++;
      }
      // ruined pillar (not always present)
      const s = 0.8 + r() * 0.5;
      const z = (r() - 0.5) * L;
      const x = side * (edge + 1.6 + r() * 1.2);
      if (r() > 0.35) {
        _tree.copy(this._setTRS(x, 0.15, z, s, s * (0.6 + r() * 0.5), s, r() * Math.PI, 0, (r() - 0.5) * 0.12));
        this._setLocal(I.shaft, pi, _tree, 0, 2.2, 0, 1, 1, 1);
        this._setLocal(I.shaftCap, pi, _tree, 0, 4.55, 0, 1, 1, 1);
      } else {
        I.shaft.setMatrixAt(pi, ZERO);
        I.shaftCap.setMatrixAt(pi, ZERO);
      }
      pi++;
    }

    // a ruined archway spanning the path, high above the camera
    if (r() < 0.5) {
      const z = (r() - 0.5) * (L - 8);
      const px = edge + 1.3;
      I.archPost.setMatrixAt(0, this._setTRS(-px, 3.75, z, 1, 1, 1));
      I.archPost.setMatrixAt(1, this._setTRS(px, 3.75, z, 1, 1, 1));
      I.archBeam.setMatrixAt(0, this._setTRS(0, 7.9, z, 1, 1, 1));
      I.archMoss.setMatrixAt(0, this._setTRS(0, 8.55, z, 1, 1, 1));
    } else {
      I.archPost.setMatrixAt(0, ZERO); I.archPost.setMatrixAt(1, ZERO);
      I.archBeam.setMatrixAt(0, ZERO); I.archMoss.setMatrixAt(0, ZERO);
    }

    for (const key in I) {
      const mesh = I[key];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const key in this.inst) this.inst[key].dispose();
  }
}
