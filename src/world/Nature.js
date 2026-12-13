import * as THREE from 'three';
import { ATLAS, FRAMES } from './natureAtlas.js';

/**
 * Hand-painted nature sprites (one shared atlas) drawn as upright cards.
 * Each track segment owns one NaturePatch: a single mesh, so all of its plants cost ONE draw call.
 */
let done;
export const natureReady = new Promise((resolve) => { done = resolve; });

export function createNatureMaterial() {
  // hidden until the atlas has arrived; if it fails the game still runs, just without the plants
  const material = new THREE.MeshLambertMaterial({ alphaTest: 0.45, visible: false, vertexColors: true });
  const map = new THREE.TextureLoader().load(
    `${import.meta.env.BASE_URL}textures/nature.webp`,
    () => { material.visible = true; done(true); },
    undefined,
    () => done(false),
  );
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material.map = map;
  return { material, map };
}

const _c = new THREE.Color();

export class NaturePatch {
  constructor(material, capacity) {
    this.capacity = capacity;
    this.n = 0;
    const geo = new THREE.BufferGeometry();
    const attr = (size) => new THREE.BufferAttribute(new Float32Array(capacity * 4 * size), size).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr(3));
    geo.setAttribute('uv', attr(2));
    geo.setAttribute('color', attr(3));
    // normals point up, so the cards are lit like the ground and follow the day / night cycle
    const normal = attr(3);
    for (let i = 0; i < capacity * 4; i++) normal.setXYZ(i, 0, 1, 0);
    geo.setAttribute('normal', normal);
    const index = [];
    for (let i = 0; i < capacity; i++) { const v = i * 4; index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
  }

  begin() { this.n = 0; }

  /** Plant `name` with its base at (x, z), `height` metres tall. `minX` keeps its inner edge off the road. */
  add(name, x, z, height, tint = 0xffffff, minX = 0) {
    const f = FRAMES[name];
    if (!f || this.n >= this.capacity) return;
    const [fx, fy, fw, fh] = f;
    const w = height * (fw / fh);
    if (Math.abs(x) - w / 2 < minX) x = Math.sign(x) * (minX + w / 2);
    const { position, uv, color } = this.mesh.geometry.attributes;
    const v = this.n++ * 4;
    const y0 = -height * 0.04, y1 = y0 + height;   // sunk a touch so nothing floats
    const u0 = fx / ATLAS.w, u1 = (fx + fw) / ATLAS.w;
    const vTop = 1 - fy / ATLAS.h, vBottom = 1 - (fy + fh) / ATLAS.h;
    const flip = Math.random() < 0.5;
    const a = flip ? u1 : u0, b = flip ? u0 : u1;
    position.setXYZ(v, x - w / 2, y1, z); uv.setXY(v, a, vTop);
    position.setXYZ(v + 1, x - w / 2, y0, z); uv.setXY(v + 1, a, vBottom);
    position.setXYZ(v + 2, x + w / 2, y1, z); uv.setXY(v + 2, b, vTop);
    position.setXYZ(v + 3, x + w / 2, y0, z); uv.setXY(v + 3, b, vBottom);
    _c.set(tint).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
    for (let i = 0; i < 4; i++) color.setXYZ(v + i, _c.r, _c.g, _c.b);
  }

  end() {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n * 6);
    g.attributes.position.needsUpdate = true;
    g.attributes.uv.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); }
}
