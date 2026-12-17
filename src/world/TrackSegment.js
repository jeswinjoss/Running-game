import * as THREE from 'three';
import { TRACK } from '../core/constants.js';
import { DEVICE } from '../core/device.js';
import { NaturePatch } from './Nature.js';

// scratch objects shared by every segment (no per-frame allocation)
const _o = new THREE.Object3D();
const _tree = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// sprite names from the nature atlas
const JUNGLE_TREES = ['oak-tree', 'oak-tree', 'apple-tree', 'birch-tree', 'willow-tree', 'pine-tree', 'cherry-blossom-tree'];
const UNDERGROWTH = ['bush', 'fern', 'fern', 'hedge', 'lavender-bush'];
const FLOWERS = ['tulip', 'rose', 'daisy-patch', 'forest-mushroom', 'toadstool-cluster', 'cattail'];
const GROUND = ['boulder-rock-set', 'small-rock-set', 'tree-stump', 'fallen-log'];
const ANCIENT_TREES = ['autumn-tree', 'autumn-tree', 'oak-tree', 'pine-tree', 'dead-tree'];
const ANCIENT_GROUND = ['bush', 'fern', 'stone-wall', 'toadstool-cluster'];
const GLOW_TINTS = [0x5ff0d8, 0xff7ad9, 0xffc24a, 0x7aa8ff];
const CRYSTAL_TINTS = [0x5ff0ff, 0xff7ad9, 0xa78bff, 0x7affc8, 0xffc27a];
const ISLAND_TINTS = [0x5a4a9a, 0x6a5ab0, 0x4a3a88];
// tall rock walls far to each side give the track a valley / canyon feel
const CLIFF_J = [0x3f6a4a, 0x35583e, 0x4a7a52];
const CLIFF_A = [0x3a2a7a, 0x4a3a9a, 0x2a1f5a];
const CLIFF_K = [0x6a604a, 0x5a5240, 0x4a5a3a];

/**
 * One reusable chunk of track, in either world.
 *  world 0  Lost Jungle   : stone path, trees, bushes, rocks, mushrooms, ruined pillars and arches
 *  world 1  Aurora Realm  : glowing crystal bridge over a cloud sea, crystals, floating islands, rune rings
 * The path itself is 4 merged meshes; built scenery is InstancedMesh and each world's plants are one sprite mesh, and
 * is re-dressed - not rebuilt - every time the segment is recycled. Only the active world's decor is drawn.
 */
export class TrackSegment {
  constructor(shared) {
    this.shared = shared;
    this.world = 0;
    this.group = new THREE.Group();
    this.jungle = new THREE.Group();
    this.fantasy = new THREE.Group();
    this.kingdom = new THREE.Group();
    this._casters = [];   // meshes that cast shadows: switched off while the segment is outside the shadow camera
    this._buildPath();
    this.cliff = this._inst(this.group, shared.geo.rock, shared.mat.cliff, 6, { colors: true });
    this._buildJungle();
    this._buildFantasy();
    this._buildKingdom();
    this.group.add(this.jungle, this.fantasy, this.kingdom);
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
    this._casters.push(this.curbs);
    // sits just under the path and overlaps its neighbours: where two segments meet by a float-rounding hair, this shows
    // instead of the sky / fog, which used to flash as thin bright lines running across the track
    this.seam = new THREE.Mesh(geo.seam, mat.stone);
    this.group.add(this.path, this.seam, this.grooves, this.floors, this.curbs);
  }

  _inst(parent, geometry, material, count, { shadow = false, colors = false } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    if (shadow) this._casters.push(mesh);
    mesh.receiveShadow = false;
    if (colors) mesh.setColorAt(0, _c.set(0xffffff));
    parent.add(mesh);
    return mesh;
  }

  _buildJungle() {
    const { geo, mat } = this.shared;
    const P = this.jungle;
    this.n = { mush: 12, pillar: 2 };
    this.jungleNature = new NaturePatch(this.shared.nature, 64);
    P.add(this.jungleNature.mesh);
    this.inst = {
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

  _buildKingdom() {
    const { geo, mat } = this.shared;
    const P = this.kingdom;
    this.kingdomNature = new NaturePatch(this.shared.nature, 40);
    P.add(this.kingdomNature.mesh);
    this.kInst = {
      wall: this._inst(P, geo.wall, mat.ruin, 2, { shadow: true }),
      shaft: this._inst(P, geo.pillar, mat.ruin, 4, { shadow: true }),
      shaftCap: this._inst(P, geo.pillarCap, mat.gold, 4),
      post: this._inst(P, geo.torchPost, mat.torchPost, 6),
      flame: this._inst(P, geo.flame, mat.flame, 6),
      heap: this._inst(P, geo.heap, mat.gold, 4),
      chest: this._inst(P, geo.chestBody, mat.chestWood, 2, { shadow: true }),
      lid: this._inst(P, geo.chestLid, mat.gold, 2),
      pole: this._inst(P, geo.bannerPole, mat.torchPost, 2),
      banner: this._inst(P, geo.banner, mat.bannerCloth, 2),
      archPost: this._inst(P, geo.archPost, mat.ruin, 2, { shadow: true }),
      archBeam: this._inst(P, geo.archBeam, mat.ruin, 1, { shadow: true }),
      archGold: this._inst(P, geo.archMoss, mat.gold, 1),
    };
  }

  /** Swap the whole segment to another world (0 jungle, 1 aurora, 2 kingdom) and re-dress it. */
  setWorld(w) {
    this.world = w;
    const { mat } = this.shared;
    this.path.material = w === 2 ? mat.kingdomPath : w ? mat.crystalPath : mat.stone;
    this.seam.material = this.path.material;
    this.grooves.material = w === 2 ? mat.kingdomGroove : w ? mat.glowLine : mat.groove;
    this.floors.material = w === 2 ? mat.forest : w ? mat.cloud : mat.grass;
    this.curbs.material = w === 2 ? mat.kingdomCurb : w ? mat.crystalCurb : mat.moss;
    this.jungle.visible = w === 0;
    this.fantasy.visible = w === 1;
    this.kingdom.visible = w === 2;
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

  /** Only the segments near the runner are inside the sun's shadow camera: the others skip the shadow pass. */
  setShadow(on) {
    if (this._sh === on) return;
    this._sh = on;
    for (const m of this._casters) m.castShadow = on;
  }

  _dressCliffs() {
    const L = TRACK.segmentLength, edge = TRACK.pathWidth / 2, r = Math.random, I = this.cliff;
    const pal = this.world === 2 ? CLIFF_K : this.world ? CLIFF_A : CLIFF_J;
    let i = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const sx = 5 + r() * 4, sy = 9 + r() * (this.world ? 16 : 10), sz = 6 + r() * 4;
        I.setMatrixAt(i, this._setTRS(side * (edge + 13 + r() * 9), sy * 0.45, ((k + 0.3 + r() * 0.4) / 3 - 0.5) * L, sx, sy, sz, r() * 3, 0, (r() - 0.5) * 0.15));
        this._tint(I, i, pal);
        i++;
      }
    }
    this._flush({ cliff: I });
  }

  /** Re-scatter decoration for the active world. No allocations. */
  randomize() {
    this._dressCliffs();
    if (this.world === 2) this._dressKingdom(); else if (this.world === 1) this._dressFantasy(); else this._dressJungle();
  }

  _dressJungle() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.inst;
    let mi = 0, pi = 0;
    const N = this.jungleNature;
    const lite = DEVICE.lowEnd;
    const pick = (list) => list[(r() * list.length) | 0];
    // one slot per plant along the segment (jittered), so they spread out instead of piling up
    const row = (count, names, side, near, spread, hMin, hMax, tint) => {
      for (let k = 0; k < count; k++) {
        const z = ((k + r()) / count - 0.5) * L;
        N.add(pick(names), side * (edge + near + r() * spread), z, hMin + r() * (hMax - hMin), tint, edge + 0.55);
      }
    };
    N.begin();

    for (const side of [-1, 1]) {
      row(lite ? 4 : 6, JUNGLE_TREES, side, 2.6, 11, 5.5, 9, 0xc8d8c0);
      row(lite ? 4 : 7, UNDERGROWTH, side, 0.7, 4, 0.8, 1.6, 0xd4e0cc);
      row(lite ? 3 : 6, FLOWERS, side, 0.55, 2.5, 0.45, 0.9, 0xffffff);
      row(lite ? 2 : 4, GROUND, side, 0.8, 5, 0.5, 1.2, 0xdddddd);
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
    N.end();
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

  _dressKingdom() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.kInst;
    let wi = 0, si = 0, ti = 0, hi = 0, ci = 0, pi = 0;
    const N = this.kingdomNature;
    const lite = DEVICE.lowEnd;
    const pick = (list) => list[(r() * list.length) | 0];
    const row = (count, names, side, near, spread, hMin, hMax, tint) => {
      for (let k = 0; k < count; k++) {
        const z = ((k + r()) / count - 0.5) * L;
        N.add(pick(names), side * (edge + near + r() * spread), z, hMin + r() * (hMax - hMin), tint, edge + 0.55);
      }
    };
    N.begin();

    for (const side of [-1, 1]) {
      row(lite ? 3 : 4, ANCIENT_TREES, side, 3.6, 10, 9, 14, 0xb8b098);
      row(lite ? 3 : 5, ANCIENT_GROUND, side, 0.9, 4.5, 0.8, 1.7, 0xc8bca0);
      row(lite ? 2 : 3, GROUND, side, 0.8, 5, 0.6, 1.3, 0xc0b49c);
      // a crumbling stretch of the old kingdom wall
      if (r() > 0.45) {
        I.wall.setMatrixAt(wi, this._setTRS(side * (edge + 5 + r() * 2), 1.3, (r() - 0.5) * (L - 6), 1, 0.6 + r() * 0.6, 1, Math.PI / 2 + (r() - 0.5) * 0.2));
      } else I.wall.setMatrixAt(wi, ZERO);
      wi++;
      // broken pillars with a gold band
      for (let k = 0; k < 2; k++) {
        const s = 0.8 + r() * 0.4;
        const z = (k - 0.5) * L * 0.6 + (r() - 0.5) * 6;
        if (r() > 0.4) {
          _tree.copy(this._setTRS(side * (edge + 1.7 + r() * 1.4), 0.15, z, s, s * (0.5 + r() * 0.55), s, r() * Math.PI));
          this._setLocal(I.shaft, si, _tree, 0, 2.2, 0, 1, 1, 1);
          this._setLocal(I.shaftCap, si, _tree, 0, 4.55, 0, 1, 1, 1);
        } else { I.shaft.setMatrixAt(si, ZERO); I.shaftCap.setMatrixAt(si, ZERO); }
        si++;
      }
      // torches line the royal road
      for (let k = 0; k < 3; k++) {
        const z = (k / 3 - 0.5) * L + 4;
        const x = side * (edge + 0.75);
        I.post.setMatrixAt(ti, this._setTRS(x, 1.2, z, 1, 1, 1));
        I.flame.setMatrixAt(ti, this._setTRS(x, 2.72, z, 1, 1, 1));
        ti++;
      }
      // treasure: gold heaps and the odd chest, tucked beside the path (look, but the coins on the road are for taking)
      for (let k = 0; k < 2; k++) {
        const s = 0.7 + r() * 0.8;
        I.heap.setMatrixAt(hi++, this._setTRS(side * (edge + 1.4 + r() * 3.2), 0.3 * s, (r() - 0.5) * L, s, s, s, r() * 3));
      }
      if (r() > 0.55) {
        const x = side * (edge + 1.6 + r() * 2.4), z = (r() - 0.5) * L, ry = (r() - 0.5) * 0.8 + (side > 0 ? -1.2 : 1.2);
        I.chest.setMatrixAt(ci, this._setTRS(x, 0.3, z, 1, 1, 1, ry));
        I.lid.setMatrixAt(ci, this._setTRS(x, 0.72, z, 1, 1, 1, ry));
      } else { I.chest.setMatrixAt(ci, ZERO); I.lid.setMatrixAt(ci, ZERO); }
      ci++;
      // royal banners
      if (r() > 0.4) {
        const x = side * (edge + 1.15), z = (r() - 0.5) * L;
        I.pole.setMatrixAt(pi, this._setTRS(x, 2.5, z, 1, 1, 1));
        I.banner.setMatrixAt(pi, this._setTRS(x, 3.5, z, 1, 1, 1, Math.PI / 2));
      } else { I.pole.setMatrixAt(pi, ZERO); I.banner.setMatrixAt(pi, ZERO); }
      pi++;
    }

    // an old gate arching over the road
    if (r() < 0.45) {
      const z = (r() - 0.5) * (L - 8);
      const px = edge + 1.3;
      I.archPost.setMatrixAt(0, this._setTRS(-px, 3.75, z, 1, 1, 1));
      I.archPost.setMatrixAt(1, this._setTRS(px, 3.75, z, 1, 1, 1));
      I.archBeam.setMatrixAt(0, this._setTRS(0, 7.9, z, 1, 1, 1));
      I.archGold.setMatrixAt(0, this._setTRS(0, 8.55, z, 1, 1, 1));
    } else {
      I.archPost.setMatrixAt(0, ZERO); I.archPost.setMatrixAt(1, ZERO);
      I.archBeam.setMatrixAt(0, ZERO); I.archGold.setMatrixAt(0, ZERO);
    }
    N.end();
    this._flush(I);
  }

  dispose() {
    this.cliff.dispose();
    this.jungleNature.dispose();
    this.kingdomNature.dispose();
    for (const key in this.kInst) this.kInst[key].dispose();
    for (const key in this.inst) this.inst[key].dispose();
    for (const key in this.fInst) this.fInst[key].dispose();
  }
}
