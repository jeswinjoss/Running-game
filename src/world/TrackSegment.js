import * as THREE from 'three';
import { TRACK } from '../core/constants.js';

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
const CRYSTAL_TINTS = [0x5ff0ff, 0xff7ad9, 0xa78bff, 0x7affc8, 0xffc27a];
const ISLAND_TINTS = [0x5a4a9a, 0x6a5ab0, 0x4a3a88];

/**
 * One reusable chunk of track, in either world.
 *  world 0  Lost Jungle   : stone path, trees, bushes, rocks, mushrooms, ruined pillars and arches
 *  world 1  Aurora Realm  : glowing crystal bridge over a cloud sea, crystals, floating islands, rune rings
 * The path itself is 4 merged meshes; all scenery is InstancedMesh (one draw call per kind of object), and
 * is re-dressed - not rebuilt - every time the segment is recycled. Only the active world's decor is drawn.
 */
export class TrackSegment {
  constructor(shared) {
    this.shared = shared;
    this.world = 0;
    this.group = new THREE.Group();
    this.jungle = new THREE.Group();
    this.fantasy = new THREE.Group();
    this._buildPath();
    this._buildJungle();
    this._buildFantasy();
    this.group.add(this.jungle, this.fantasy);
    this.setWorld(0);
  }

  _buildPath() {
    const { geo, mat } = this.shared;
    this.path = new THREE.Mesh(geo.path, mat.stone);
    this.path.receiveShadow = true;
    this.grooves = new THREE.Mesh(geo.grooves, mat.groove);
    this.floors = new THREE.Mesh(geo.floors, mat.grass);
    this.floors.receiveShadow = true;
    this.curbs = new THREE.Mesh(geo.curbs, mat.moss);
    this.curbs.castShadow = true;
    this.curbs.receiveShadow = true;
    this.group.add(this.path, this.grooves, this.floors, this.curbs);
  }

  _inst(parent, geometry, material, count, { shadow = false, colors = false } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    if (colors) mesh.setColorAt(0, _c.set(0xffffff));
    parent.add(mesh);
    return mesh;
  }

  _buildJungle() {
    const { geo, mat } = this.shared;
    const P = this.jungle, T = 12;
    this.n = { tree: T, bush: 10, rock: 8, mush: 12, pillar: 2 };
    this.inst = {
      trunk: this._inst(P, geo.trunk, mat.bark, T),
      canopyA: this._inst(P, geo.canopy, mat.leaf, T, { colors: true }),
      canopyB: this._inst(P, geo.canopy, mat.leaf, T, { colors: true }),
      bush: this._inst(P, geo.bush, mat.leaf, this.n.bush, { colors: true }),
      rock: this._inst(P, geo.rock, mat.rock, this.n.rock, { colors: true }),
      stem: this._inst(P, geo.stem, mat.stem, this.n.mush),
      cap: this._inst(P, geo.cap, mat.glowCap, this.n.mush, { colors: true }),
      shaft: this._inst(P, geo.pillar, mat.ruin, this.n.pillar, { shadow: true }),
      shaftCap: this._inst(P, geo.pillarCap, mat.moss, this.n.pillar, { shadow: true }),
      archPost: this._inst(P, geo.archPost, mat.ruin, 2, { shadow: true }),
      archBeam: this._inst(P, geo.archBeam, mat.ruin, 1, { shadow: true }),
      archMoss: this._inst(P, geo.archMoss, mat.moss, 1),
    };
  }

  _buildFantasy() {
    const { geo, mat } = this.shared;
    const P = this.fantasy;
    this.fInst = {
      crystal: this._inst(P, geo.crystal, mat.crystal, 16, { colors: true }),
      big: this._inst(P, geo.crystalBig, mat.crystal, 4, { colors: true }),
      rock: this._inst(P, geo.islandRock, mat.islandRock, 6, { colors: true }),
      top: this._inst(P, geo.islandTop, mat.islandTop, 6),
      ring: this._inst(P, geo.ring, mat.ring, 1),
    };
  }

  /** Swap the whole segment to another world (0 jungle, 1 aurora) and re-dress it. */
  setWorld(w) {
    this.world = w;
    const { mat } = this.shared;
    this.path.material = w ? mat.crystalPath : mat.stone;
    this.grooves.material = w ? mat.glowLine : mat.groove;
    this.floors.material = w ? mat.cloud : mat.grass;
    this.curbs.material = w ? mat.crystalCurb : mat.moss;
    this.jungle.visible = w === 0;
    this.fantasy.visible = w === 1;
    this.randomize();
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

  _flush(set) {
    for (const key in set) {
      const mesh = set[key];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Re-scatter decoration for the active world. No allocations. */
  randomize() {
    if (this.world === 1) this._dressFantasy(); else this._dressJungle();
  }

  _dressJungle() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.inst;
    let ti = 0, bi = 0, ri = 0, mi = 0, pi = 0;

    for (const side of [-1, 1]) {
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
      for (let k = 0; k < 5; k++) {
        const s = 0.6 + r() * 0.9;
        I.bush.setMatrixAt(bi, this._setTRS(side * (edge + 0.9 + r() * 4), 0.3 * s, (r() - 0.5) * L, s * 1.3, s * 0.8, s * 1.1, r() * 3));
        this._tint(I.bush, bi, BUSH_TINTS);
        bi++;
      }
      for (let k = 0; k < 4; k++) {
        const s = 0.5 + r() * 1.1;
        I.rock.setMatrixAt(ri, this._setTRS(side * (edge + 0.8 + r() * 5), 0.2 * s, (r() - 0.5) * L, s, s * 0.7, s, r() * Math.PI, r() * 0.5, r() * 0.5));
        this._tint(I.rock, ri, ROCK_TINTS);
        ri++;
      }
      for (let k = 0; k < 6; k++) {
        const s = 0.7 + r() * 1.1;
        const x = side * (edge + 0.5 + r() * 3.5), z = (r() - 0.5) * L;
        I.stem.setMatrixAt(mi, this._setTRS(x, 0.25 * s, z, s, s, s));
        I.cap.setMatrixAt(mi, this._setTRS(x, 0.5 * s, z, s, s, s));
        this._tint(I.cap, mi, GLOW_TINTS);
        mi++;
      }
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
    this._flush(I);
  }

  _dressFantasy() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.fInst;
    let ci = 0, bi = 0, ii = 0;

    for (const side of [-1, 1]) {
      // glowing crystal clusters along the bridge
      for (let k = 0; k < 8; k++) {
        const s = 0.6 + r() * 1.1;
        I.crystal.setMatrixAt(ci, this._setTRS(side * (edge + 0.7 + r() * 9), 0.9 * s, (r() - 0.5) * L, s, s * (0.8 + r() * 0.8), s, r() * 3, 0, (r() - 0.5) * 0.5));
        this._tint(I.crystal, ci, CRYSTAL_TINTS);
        ci++;
      }
      // a few towering spires further out
      for (let k = 0; k < 2; k++) {
        const s = 0.8 + r() * 0.8;
        I.big.setMatrixAt(bi, this._setTRS(side * (edge + 3 + r() * 10), 3.2 * s, (r() - 0.5) * L, s, s, s, r() * 3, 0, (r() - 0.5) * 0.2));
        this._tint(I.big, bi, CRYSTAL_TINTS);
        bi++;
      }
      // floating islands drifting in the sky
      for (let k = 0; k < 3; k++) {
        const s = 0.8 + r() * 1.5;
        const x = side * (9 + r() * 20), y = 2 + r() * 10, z = (r() - 0.5) * L;
        I.rock.setMatrixAt(ii, this._setTRS(x, y, z, s, s, s, r() * 3, Math.PI, 0));
        I.top.setMatrixAt(ii, this._setTRS(x, y + 1.42 * s, z, s, s, s, r() * 3));
        this._tint(I.rock, ii, ISLAND_TINTS);
        ii++;
      }
    }
    // a glowing rune ring arching over the bridge
    if (r() < 0.55) I.ring.setMatrixAt(0, this._setTRS(0, 4.6, (r() - 0.5) * (L - 8), 1, 1, 1));
    else I.ring.setMatrixAt(0, ZERO);
    this._flush(I);
  }

  dispose() {
    for (const key in this.inst) this.inst[key].dispose();
    for (const key in this.fInst) this.fInst[key].dispose();
  }
}
