import * as THREE from 'three';
import { LANE_WIDTH, TRACK } from '../core/constants.js';

/**
 * One reusable chunk of jungle path. Built once, then re-dressed (not rebuilt)
 * every time it is recycled to the far end of the track.
 */
export class TrackSegment {
  constructor(shared) {
    this.shared = shared;
    this.group = new THREE.Group();
    this.decor = [];
    this._buildPath();
    this._buildDecor();
  }

  _buildPath() {
    const { geo, mat } = this.shared;
    const L = TRACK.segmentLength;

    const path = new THREE.Mesh(geo.path, mat.stone);
    path.receiveShadow = true;
    this.group.add(path);

    for (const x of [-LANE_WIDTH / 2, LANE_WIDTH / 2]) {
      const line = new THREE.Mesh(geo.line, mat.groove);
      line.position.set(x, 0.161, 0);
      this.group.add(line);
    }

    for (const side of [-1, 1]) {
      const floor = new THREE.Mesh(geo.floor, mat.grass);
      floor.position.set(side * (TRACK.pathWidth / 2 + 20), -0.15, 0);
      floor.receiveShadow = true;
      this.group.add(floor);

      const curb = new THREE.Mesh(geo.curb, mat.moss);
      curb.position.set(side * (TRACK.pathWidth / 2 + 0.2), 0.2, 0);
      curb.castShadow = true;
      curb.receiveShadow = true;
      this.group.add(curb);
    }

    for (let i = 0; i < 6; i++) {
      const seam = new THREE.Mesh(geo.seam, mat.groove);
      seam.position.set(0, 0.161, -L / 2 + (i + 0.5) * (L / 6));
      this.group.add(seam);
    }
  }

  _buildDecor() {
    const { geo, mat } = this.shared;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(geo.trunk, mat.bark); trunk.position.y = 2;
        const top1 = new THREE.Mesh(geo.leafBig, mat.leafA); top1.position.y = 4.4;
        const top2 = new THREE.Mesh(geo.leafSmall, mat.leafB); top2.position.y = 6.0;
        [trunk, top1, top2].forEach((m) => { m.castShadow = true; tree.add(m); });
        this.group.add(tree);
        this.decor.push({ obj: tree, side, kind: 'tree' });
      }
      for (let i = 0; i < 4; i++) {
        const rock = new THREE.Mesh(geo.rock, mat.moss);
        rock.castShadow = true; rock.receiveShadow = true;
        this.group.add(rock);
        this.decor.push({ obj: rock, side, kind: 'rock' });
      }
      const pillar = new THREE.Group();
      const shaft = new THREE.Mesh(geo.pillar, mat.ruin); shaft.position.y = 2.2;
      const cap = new THREE.Mesh(geo.pillarCap, mat.moss); cap.position.y = 4.55;
      [shaft, cap].forEach((m) => { m.castShadow = true; pillar.add(m); });
      this.group.add(pillar);
      this.decor.push({ obj: pillar, side, kind: 'pillar' });
    }
    this.randomize();
  }

  /** Re-scatter decoration. No allocations. */
  randomize() {
    const L = TRACK.segmentLength;
    const edge = TRACK.pathWidth / 2;
    const r = Math.random;

    for (const d of this.decor) {
      const o = d.obj;
      const z = (r() - 0.5) * L;
      if (d.kind === 'tree') {
        const s = 0.8 + r() * 0.9;
        o.position.set(d.side * (edge + 2 + r() * 14), 0, z);
        o.scale.set(s, s * (0.9 + r() * 0.5), s);
        o.rotation.y = r() * Math.PI;
      } else if (d.kind === 'rock') {
        const s = 0.5 + r() * 1.1;
        o.position.set(d.side * (edge + 0.8 + r() * 5), 0.2 * s, z);
        o.scale.set(s, s * 0.7, s);
        o.rotation.set(r() * 0.5, r() * Math.PI, r() * 0.5);
      } else {
        const s = 0.8 + r() * 0.5;
        o.position.set(d.side * (edge + 1.6 + r() * 1.2), 0.15, z);
        o.scale.set(s, s * (0.6 + r() * 0.5), s);
        o.rotation.set(0, r() * Math.PI, (r() - 0.5) * 0.12);
        o.visible = r() > 0.35;
      }
    }
  }
}
