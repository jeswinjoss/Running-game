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
const ANCIENT_LEAF = [0x2f6a3a, 0x4a7a2a, 0x8a7a2a, 0xb08a2a, 0x3a5a3a];   // deep greens with autumn gold
const ANCIENT_BUSH = [0x2a5a30, 0x4a6a28, 0x7a6a24, 0x35502e];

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
    this.kingdom = new THREE.Group();
    this._buildPath();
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
    // sits just under the path and overlaps its neighbours: where two segments meet by a float-rounding hair, this shows
    // instead of the sky / fog, which used to flash as thin bright lines running across the track
    this.seam = new THREE.Mesh(geo.seam, mat.stone);
    this.group.add(this.path, this.seam, this.grooves, this.floors, this.curbs);

    // Wild Vines chasm: solid rock under the jungle path (its end face is the cliff at the edge of the chasm) ...
    this.skirt = new THREE.Mesh(geo.skirt, mat.cliff);
    this.skirtSides = new THREE.Mesh(geo.skirtSides, mat.cliff);
    // ... and, where the path is missing, a dark abyss with a layer of mist
    this.pit = new THREE.Mesh(geo.pit, mat.pit);
    this.mist = new THREE.Mesh(geo.pit, mat.mist);
    this.mist.position.y = 5;
    this.mist.renderOrder = 2;
    this.pit.visible = this.mist.visible = false;
    this.chasm = false;
    this.skirtOn = false;      // only while the Wild Vines section is active: no extra draw calls the rest of the time
    this.group.add(this.skirt, this.skirtSides, this.pit, this.mist);
  }

  /** Turn this segment into a gap in the path (Wild Vines) or back into normal track. Only ever used in the jungle. */
  setChasm(on) {
    if (on && this.world !== 0) on = false;
    this.chasm = on;
    this._applyChasm();
  }

  _applyChasm() {
    const on = this.chasm, jungle = this.world === 0;
    this.path.visible = this.seam.visible = this.grooves.visible = this.curbs.visible = !on;
    this.skirt.visible = jungle && this.skirtOn && !on;
    this.skirtSides.visible = jungle && this.skirtOn;
    this.pit.visible = this.mist.visible = on;
    if (this.inst) for (const k of ['shaft', 'shaftCap', 'archPost', 'archBeam', 'archMoss']) this.inst[k].visible = !on;   // no ruins floating over the gap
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

  _buildKingdom() {
    const { geo, mat } = this.shared;
    const P = this.kingdom;
    this.kInst = {
      gTrunk: this._inst(P, geo.trunk, mat.bark, 6),
      gCanA: this._inst(P, geo.canopy, mat.leaf, 6, { colors: true }),
      gCanB: this._inst(P, geo.canopy, mat.leaf, 6, { colors: true }),
      bush: this._inst(P, geo.bush, mat.leaf, 8, { colors: true }),
      rock: this._inst(P, geo.rock, mat.rock, 6, { colors: true }),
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
    this.chasm = false;
    this._applyChasm();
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
    if (this.world === 2) this._dressKingdom(); else if (this.world === 1) this._dressFantasy(); else this._dressJungle();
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

  _dressKingdom() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;
    const I = this.kInst;
    let gi = 0, bi = 0, ri = 0, wi = 0, si = 0, ti = 0, hi = 0, ci = 0, pi = 0;

    for (const side of [-1, 1]) {
      // giant ancient trees: thick trunks, huge canopies of dark green and autumn gold
      for (let k = 0; k < 3; k++) {
        const s = 1.9 + r() * 1.1;
        const z = (k / 3 - 0.5) * L + r() * 8;
        const x = side * (edge + 3.4 + r() * 9);
        _tree.copy(this._setTRS(x, 0, z, s, s * (1 + r() * 0.4), s, r() * Math.PI));
        this._setLocal(I.gTrunk, gi, _tree, 0, 2, 0, 1.3, 1.3, 1.3);
        this._setLocal(I.gCanA, gi, _tree, 0, 6.4, 0, 1.6, 1.05, 1.6);
        this._setLocal(I.gCanB, gi, _tree, 0.9, 8.3, 0.3, 1.0, 0.8, 1.0);
        this._tint(I.gCanA, gi, ANCIENT_LEAF);
        this._tint(I.gCanB, gi, ANCIENT_LEAF);
        gi++;
      }
      for (let k = 0; k < 4; k++) {
        const s = 0.6 + r() * 0.9;
        I.bush.setMatrixAt(bi, this._setTRS(side * (edge + 0.9 + r() * 4.5), 0.3 * s, (r() - 0.5) * L, s * 1.3, s * 0.8, s * 1.1, r() * 3));
        this._tint(I.bush, bi, ANCIENT_BUSH);
        bi++;
      }
      for (let k = 0; k < 3; k++) {
        const s = 0.5 + r() * 1.1;
        I.rock.setMatrixAt(ri, this._setTRS(side * (edge + 0.8 + r() * 5), 0.2 * s, (r() - 0.5) * L, s, s * 0.7, s, r() * Math.PI, r() * 0.5, r() * 0.5));
        this._tint(I.rock, ri, ROCK_TINTS);
        ri++;
      }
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
    this._flush(I);
  }

  dispose() {
    for (const key in this.kInst) this.kInst[key].dispose();
    for (const key in this.inst) this.inst[key].dispose();
    for (const key in this.fInst) this.fInst[key].dispose();
  }
}
