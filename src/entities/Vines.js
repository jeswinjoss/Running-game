import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VINES } from '../core/constants.js';
import { VineRunner } from '../core/vineRunner.js';
import { stepFreeVine, ANCHOR_Y, ROPE, CATCH_DF, CATCH_HANDS_Y } from '../core/vineCourse.js';

const _dir = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _o = new THREE.Object3D();
const _c = new THREE.Color();
const COL_FRESH = 0x9be86a, COL_GOLD = 0xffc830, COL_SPENT = 0x7a7a4a, COL_SWEET = 0x7dffc0;
const KC = { fresh: 0, gold: 1, spent: 2, sweet: 3 };
const KCOL = [COL_FRESH, COL_GOLD, COL_SPENT, COL_SWEET];

/**
 * Wild Vines visuals: the chasm section between 5,000 and 9,000 points. The rules live in core/vineRunner.js (state machine) and
 * core/vineCourse.js (planning + pendulum), both pure logic that can be tested in Node.
 *
 *   ground  normal running; a few metres before the edge the runner is thrown to the first vine
 *   fly     a scripted arc to the next vine: it is always caught. The vine swings out to meet the runner
 *   swing   the runner hangs from the vine; it lets go by itself, or on a tap / swipe (the green glow marks the perfect window)
 *
 * Drawing: every rope, knot, branch and leaf clump is one InstancedMesh, the glow markers one Points object and the "grab here"
 * ring one small mesh, so the whole section costs about eight draw calls however many vines are on screen. There are no
 * obstacles in the section at all.
 *
 * Game calls update() before it moves the world (it may return the distance to scroll) and sync() after.
 */
export class VineSystem {
  constructor(scene, glowTex, coins) {
    this.scene = scene;
    this.coins = coins;
    this.runner = new VineRunner();
    this.course = this.runner.course;
    this.cb = this.runner.cb;       // zone | grab | release | sweet | route | fall, wired up by Game
    this.runner.cb.planned = (rows, d) => this._onPlanned(rows, d);
    this.time = 0;
    this._geos = []; this._mats = []; this._objs = [];
    this.active = [];        // vines that are drawn
    this._build(glowTex);
    this.reset();
  }

  /* ------------------------------ assets ------------------------------ */

  _g(g) { this._geos.push(g); return g; }
  _m(m) { this._mats.push(m); return m; }

  _inst(geo, mat, n) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    this.scene.add(m); this._objs.push(m);
    return m;
  }

  _build(glowTex) {
    const N = VINES.poolSize;
    const rope = this._g(new THREE.CylinderGeometry(0.07, 0.09, 1, 6, 1, true));
    rope.translate(0, -0.5, 0);                         // hangs down from its origin, length 1
    const ropeMat = this._m(new THREE.MeshStandardMaterial({ color: 0x5f8f3a, emissive: 0x16300c, emissiveIntensity: 0.6, roughness: 1, flatShading: true }));
    const knotGeo = this._g(new THREE.SphereGeometry(0.24, 10, 8));
    const knotMat = this._m(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x4a4a10, emissiveIntensity: 0.9, roughness: 0.5 }));

    // the bough one vine hangs from: a short log across its lane (the three logs of a row overlap into one bough) plus leaf clumps
    const log = new THREE.CylinderGeometry(0.34, 0.42, 3.6, 7); log.rotateZ(Math.PI / 2);
    const logGeo = this._g(mergeGeometries([log.toNonIndexed()]));
    const leafParts = [];
    for (const [x, y, z, s] of [[-1.1, 0.4, 0, 0.9], [0.9, 0.5, 0.2, 1.0], [0, 0.85, -0.1, 0.8]]) {
      const l = new THREE.IcosahedronGeometry(s, 0); l.translate(x, y, z); leafParts.push(l);
    }
    const leafGeo = this._g(mergeGeometries(leafParts));
    const logMat = this._m(new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1, flatShading: true }));
    const leafMat = this._m(new THREE.MeshStandardMaterial({ color: 0x3f9a45, roughness: 1, flatShading: true }));

    this.ropes = this._inst(rope, ropeMat, N);
    this.knots = this._inst(knotGeo, knotMat, N);
    this.knots.setColorAt(0, _c.set(COL_FRESH));
    this.logs = this._inst(logGeo, logMat, N);
    this.leaves = this._inst(leafGeo, leafMat, N);

    // glow markers (catchable knots, the held knot in the perfect window): one Points object, rewritten each frame
    this.glowPos = new Float32Array(N * 3);
    this.glowCol = new Float32Array(N * 3);
    const geo = this._g(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.glowCol, 3));
    geo.setDrawRange(0, 0);
    this.glowGeo = geo;
    this.glowMat = this._m(new THREE.PointsMaterial({
      map: glowTex, size: 2.2, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0.9,
    }));
    this.glow = new THREE.Points(geo, this.glowMat);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 3;
    this.scene.add(this.glow); this._objs.push(this.glow);

    // the "grab here" ring: where the runner will take hold of the next vine
    const ringGeo = this._g(new THREE.RingGeometry(0.52, 0.7, 28));
    const ringMat = this._m(new THREE.MeshBasicMaterial({
      color: 0xc8ff80, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }));
    this.ring = new THREE.Mesh(ringGeo, ringMat);
    this.ring.visible = false; this.ring.frustumCulled = false; this.ring.renderOrder = 3;
    this.scene.add(this.ring); this._objs.push(this.ring);
  }

  /* ------------------------------ state ------------------------------ */

  reset() {
    this.runner.reset();
    this.active.length = 0;
    this._hide();
  }

  _hide() {
    for (const m of [this.ropes, this.knots, this.logs, this.leaves]) { m.count = 0; m.instanceMatrix.needsUpdate = true; }
    this.glowGeo.setDrawRange(0, 0);
    this.ring.visible = false;
  }

  get phase() { return this.runner.phase; }
  get swinging() { return this.runner.swinging; }
  get flying() { return this.runner.flying; }
  /** Hanging from a vine or flying between them: the vines (not the normal jump / lane controls) own the runner. */
  get busy() { return this.runner.busy; }
  /** The portal to the next world waits until the runner is back on the route. */
  blocksPortal() { const p = this.course.phase; return p !== 'idle' && p !== 'done'; }
  speedCap(d) { return this.course.speedCap(d); }
  blocksPatterns(f) { return this.course.blocksPatterns(f); }
  scoreMul(d) { return this.course.active && !this.course.isSolid(d) ? VINES.perMetre : 1; }
  segmentChasm(fc, d, scoreF) { return this.course.segmentIsChasm(fc, d, scoreF); }

  /** Runs before the world moves. Returns { travel } while the vines decide how far the world scrolls, otherwise null. */
  update(dt, g) {
    this.time += dt;
    return this.runner.update(dt, g);
  }

  /** Tap / swipe up (dir 0) or left / right (dir -1 / +1). Returns true when the vines used it. */
  input(g, dir) { return this.runner.input(g, dir); }
  rescue(g) { return this.runner.rescue(g); }
  onDeath(g) { this.runner.onDeath(g); }

  /* ------------------------------ planning ------------------------------ */

  _onPlanned(rows, d) {
    for (const row of rows) {
      for (const v of row.vines) this.active.push(v);
      if (row.gold !== null) this._swingCoins(row, d);
    }
    // the pool is sized for everything that can be on screen; if it ever overflows, the vines furthest behind go first
    while (this.active.length > VINES.poolSize) {
      let k = -1;
      for (let i = 0; i < this.active.length; i++) {
        const v = this.active[i];
        if (v === this.runner.cur || v.driven) continue;
        if (k < 0 || v.f < this.active[k].f) k = i;
      }
      if (k < 0) break;
      this.active[k] = this.active[this.active.length - 1]; this.active.pop();
    }
  }

  /** Coins along the swing of the golden vine: swing on it and the coins line up with the runner's hands. */
  _swingCoins(row, d) {
    const v = row.vines.find((x) => x.gold);
    if (!v) return;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const th = VINES.catchAngle + ((VINES.autoAngle - VINES.catchAngle) * (i + 0.5)) / n;
      const f = v.f + ROPE * Math.sin(th);
      const y = ANCHOR_Y - ROPE * Math.cos(th) - VINES.handsOffset + 1.25;
      this.coins.spawn(v.x, y, -(f - d));
    }
  }

  /* ------------------------------ frame ------------------------------ */

  /** Runs after the world moved: swing the free vines and write every instance for distance d. */
  sync(d, dt, player) {
    if (this.course.phase === 'idle') return;
    const runner = this.runner;
    const t = this.time;
    const act = this.active;
    for (let i = act.length - 1; i >= 0; i--) {
      const v = act[i];
      if (v.f < d - VINES.behind && runner.cur !== v && !v.driven) { act[i] = act[act.length - 1]; act.pop(); }
    }
    if (!act.length && this.course.phase === 'done') { if (this.ropes.count) this._hide(); return; }

    const gp = this.glowPos, gc = this.glowCol;
    let n = 0, g = 0;
    let colorDirty = false;
    const pulse = 0.75 + Math.sin(t * 5) * 0.25;
    for (let i = 0; i < act.length; i++) {
      const v = act[i];
      const held = runner.cur === v;
      const z = -(v.f - d);
      let len = ROPE;
      if (held) {
        // the rope runs from the bough to the runner's hands
        _dir.set(player.position.x - v.x, player.position.y + VINES.handsOffset - ANCHOR_Y, 0 - z);
        len = _dir.length() || 1;
        _dir.multiplyScalar(1 / len);
      } else {
        let a = v.theta;
        if (!v.driven) { stepFreeVine(v, dt); a = v.theta + Math.sin(t * 1.3 + v.phase) * VINES.sway; }   // free swing + a gentle breathing sway
        _dir.set(v.driven ? 0 : Math.sin(t * 0.9 + v.phase) * 0.04, -Math.cos(a), -Math.sin(a)).normalize();
      }
      // rope
      _o.position.set(v.x, ANCHOR_Y, z);
      _o.quaternion.setFromUnitVectors(_down, _dir);
      _o.scale.set(1, len, 1);
      _o.updateMatrix();
      this.ropes.setMatrixAt(n, _o.matrix);
      // knot: lime when it can be caught, gold on a golden vine, dim once used, bright mint while the perfect window is open
      const kx = v.x + _dir.x * len, ky = ANCHOR_Y + _dir.y * len, kz = z + _dir.z * len;
      const sweet = held && runner.sweet;
      const kc = sweet ? KC.sweet : v.spent ? KC.spent : v.gold ? KC.gold : KC.fresh;
      _o.quaternion.set(0, 0, 0, 1);
      _o.position.set(kx, ky, kz);
      _o.scale.setScalar(sweet ? 1.5 + Math.sin(t * 22) * 0.18 : v.gold && !v.spent ? 1.25 : v.spent ? 0.75 : 1);
      _o.updateMatrix();
      this.knots.setMatrixAt(n, _o.matrix);
      if (v.kc !== kc) { this.knots.setColorAt(n, _c.set(KCOL[kc])); v.kc = kc; colorDirty = true; }
      // instance slots can change when vines are removed, so rewrite the colour of a slot that now holds a different vine
      if (v.slot !== n) { this.knots.setColorAt(n, _c.set(KCOL[kc])); v.slot = n; colorDirty = true; }
      // branch + leaves (static: only the position changes)
      _o.position.set(v.x, ANCHOR_Y + 0.1, z);
      _o.scale.setScalar(1);
      _o.updateMatrix();
      this.logs.setMatrixAt(n, _o.matrix);
      this.leaves.setMatrixAt(n, _o.matrix);
      // glow: on knots that can still be caught, and on the held one while the perfect window is open
      if (sweet) {
        gp[g * 3] = kx; gp[g * 3 + 1] = ky; gp[g * 3 + 2] = kz;
        gc[g * 3] = 0.45; gc[g * 3 + 1] = 1; gc[g * 3 + 2] = 0.7;
        g++;
      } else if (!v.spent) {
        gp[g * 3] = kx; gp[g * 3 + 1] = ky; gp[g * 3 + 2] = kz;
        const k = (v.gold ? 1 : 0.5) * pulse;
        gc[g * 3] = (v.gold ? 1 : 0.55) * k; gc[g * 3 + 1] = (v.gold ? 0.8 : 1) * k; gc[g * 3 + 2] = (v.gold ? 0.2 : 0.4) * k;
        g++;
      }
      n++;
    }
    this.ropes.count = this.knots.count = this.logs.count = this.leaves.count = n;
    this.ropes.instanceMatrix.needsUpdate = this.knots.instanceMatrix.needsUpdate = this.logs.instanceMatrix.needsUpdate = this.leaves.instanceMatrix.needsUpdate = true;
    if (colorDirty && this.knots.instanceColor) this.knots.instanceColor.needsUpdate = true;
    this.glowGeo.setDrawRange(0, g);
    this.glowGeo.attributes.position.needsUpdate = true;
    this.glowGeo.attributes.color.needsUpdate = true;

    // the ring marks where the next vine will be caught
    let aim = null;
    if (runner.flying && runner.fl && runner.fl.target) aim = runner.fl.target;
    else if (runner.swinging && runner.cur) {
      const row = this.course.rowAfter(runner.cur.step);
      if (row) aim = row.vines.find((x) => x.lane === runner.cur.lane) || null;
    }
    if (aim) {
      const s = 1 + Math.sin(t * 9) * 0.12 + (runner.sweet ? 0.25 : 0);
      this.ring.position.set(aim.x, CATCH_HANDS_Y, -(aim.f + CATCH_DF - d));
      this.ring.scale.setScalar(s);
      this.ring.material.color.setHex(runner.sweet ? 0x7dffc0 : 0xc8ff80);
      this.ring.visible = true;
    } else this.ring.visible = false;
  }

  dispose() {
    for (const o of this._objs) this.scene.remove(o);
    this._geos.forEach((g) => g.dispose());
    this._mats.forEach((m) => m.dispose());
    for (const m of [this.ropes, this.knots, this.logs, this.leaves]) m.dispose?.();
  }
}

