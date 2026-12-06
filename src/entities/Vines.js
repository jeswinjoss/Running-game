import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VINES, LANE_WIDTH } from '../core/constants.js';
import { VineCourse, Swing } from '../core/vineCourse.js';

const ANCHOR_Y = VINES.restHandsY + VINES.ropeLen;      // height of the branch the vines hang from
const _dir = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/**
 * Wild Vines: the chasm section between 5,000 and 9,000 points (planning lives in core/vineCourse.js).
 * This class owns the vines and thorn pods you see, the grab / swing / release state machine and the fall rules.
 *
 *   ground  normal running or a jump; the world scrolls at the game's run speed (Game decides)
 *   swing   hanging from a vine; the pendulum decides how fast the world scrolls
 *   fly     let go of a vine; the world keeps scrolling at the speed you let go with until you land or grab the next vine
 *
 * Game calls update() before it moves the world (it may return the distance to scroll) and sync() after.
 */
export class VineSystem {
  constructor(scene, glowTex, coins) {
    this.scene = scene;
    this.coins = coins;
    this.course = new VineCourse();
    this.swing = new Swing();
    this.cb = {};            // zone | grab | release | fall | hit | route, wired up by Game
    this.time = 0;
    this._geos = []; this._mats = [];
    this._build(glowTex);
    this.reset();
  }

  /* ------------------------------ assets ------------------------------ */

  _g(g) { this._geos.push(g); return g; }
  _m(m) { this._mats.push(m); return m; }

  _build(glowTex) {
    const rope = this._g(new THREE.CylinderGeometry(0.07, 0.09, 1, 6, 1, true));
    rope.translate(0, -0.5, 0);                         // hangs down from its origin, length 1
    this.ropeGeo = rope;
    this.ropeMat = this._m(new THREE.MeshStandardMaterial({ color: 0x5f8f3a, emissive: 0x16300c, emissiveIntensity: 0.6, roughness: 1, flatShading: true }));
    this.knotGeo = this._g(new THREE.SphereGeometry(0.24, 10, 8));
    this.knotMat = this._m(new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xb07a00, emissiveIntensity: 0.9, roughness: 0.4 }));
    this.knotSpentMat = this._m(new THREE.MeshStandardMaterial({ color: 0x8a7a4a, emissive: 0x2a2208, emissiveIntensity: 0.4, roughness: 0.8 }));
    this.glowMat = this._m(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff0a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));

    // the bough every vine hangs from: a log across the whole path plus leaf clumps (two merged geometries)
    const log = new THREE.CylinderGeometry(0.42, 0.55, 16, 8); log.rotateZ(Math.PI / 2);
    const logParts = [log.toNonIndexed()];
    const leafParts = [];
    for (const [x, y, z, s] of [[-5.5, 0.5, 0, 1.5], [-2.2, 0.7, 0.4, 1.2], [1.8, 0.6, -0.3, 1.4], [5.2, 0.5, 0.2, 1.6], [0, 1.0, 0, 1.0]]) {
      const l = new THREE.IcosahedronGeometry(s, 0); l.translate(x, y, z); leafParts.push(l);
    }
    this.logGeo = this._g(mergeGeometries(logParts));
    this.leafGeo = this._g(mergeGeometries(leafParts));
    this.logMat = this._m(new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1, flatShading: true }));
    this.leafMat = this._m(new THREE.MeshStandardMaterial({ color: 0x3f9a45, roughness: 1, flatShading: true }));

    // thorn pod: a spiky seed pod swinging on a short liana
    const podParts = [new THREE.IcosahedronGeometry(0.5, 0)];
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
    for (const [x, y, z] of dirs) {
      const c = new THREE.ConeGeometry(0.13, 0.55, 5);
      c.translate(0, 0.5 + 0.2, 0);
      _dir.set(x, y, z).normalize();
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), _dir));
      podParts.push(c.toNonIndexed());
    }
    podParts[0] = podParts[0].toNonIndexed();
    this.podGeo = this._g(mergeGeometries(podParts));
    this.podMat = this._m(new THREE.MeshStandardMaterial({ color: 0x8a2a46, emissive: 0x4a1028, emissiveIntensity: 0.8, roughness: 0.6, flatShading: true }));
    this.podWarn = this._m(new THREE.SpriteMaterial({ map: glowTex, color: 0xff4a6a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));

    this.views = [];
    for (let i = 0; i < VINES.poolSize; i++) {
      const group = new THREE.Group();
      const log = new THREE.Mesh(this.logGeo, this.logMat);
      const leaves = new THREE.Mesh(this.leafGeo, this.leafMat);
      const ropeM = new THREE.Mesh(this.ropeGeo, this.ropeMat);
      const knot = new THREE.Mesh(this.knotGeo, this.knotMat);
      const glow = new THREE.Sprite(this.glowMat);
      for (const o of [log, leaves, ropeM, knot, glow]) o.frustumCulled = false;
      group.add(log, leaves, ropeM, knot, glow);
      group.visible = false;
      this.scene.add(group);
      this.views.push({ group, rope: ropeM, knot, glow, vine: null });
    }
    this.podViews = [];
    for (let i = 0; i < VINES.podPool; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(this.podGeo, this.podMat);
      const liana = new THREE.Mesh(this.ropeGeo, this.ropeMat);
      liana.rotation.x = Math.PI;                        // hangs UP from the pod to the canopy
      const warn = new THREE.Sprite(this.podWarn);
      warn.scale.setScalar(2.2);
      for (const o of [body, liana, warn]) o.frustumCulled = false;
      group.add(body, liana, warn);
      group.visible = false;
      this.scene.add(group);
      this.podViews.push({ group, body, liana, pod: null });
    }
  }

  /* ------------------------------ state ------------------------------ */

  reset() {
    this.course.reset();
    this.swing.reset();
    this.mode = 'ground';
    this.flyV = 0;
    this.cur = null;
    this.off = { f: 0, y: 0 };
    this.prevSolid = true;
    this.pods = [];
    this.heldFor = 0;
    for (const v of this.views) { v.vine = null; v.group.visible = false; }
    for (const p of this.podViews) { p.pod = null; p.group.visible = false; }
  }

  get phase() { return this.course.phase; }
  /** The portal to the next world waits until the runner is back on the route. */
  blocksPortal() { const p = this.course.phase; return p !== 'idle' && p !== 'done'; }
  speedCap(d) { return this.course.speedCap(d); }
  blocksPatterns(f) { return this.course.blocksPatterns(f); }
  scoreMul(d) { return this.course.active && !this.course.isSolid(d) ? VINES.perMetre : 1; }
  segmentChasm(fc, d, scoreF) { return this.course.segmentIsChasm(fc, d, scoreF); }
  /** Where the chasm ends, in metres run (Infinity until it is decided). */
  get exitF() { return this.course.cE; }

  /* ------------------------------ frame ------------------------------ */

  /**
   * Runs before the world moves. Returns { travel } while the vines decide how far the world scrolls, otherwise null.
   * g: the Game (distance, scoreF, world, speed, player, input).
   */
  update(dt, g) {
    const c = this.course, P = g.player, d = g.distance;
    this.time += dt;
    if (c.phase === 'idle') {
      if (g.world === 0 && g.scoreF >= VINES.startScore && g.scoreF < VINES.endScore) { c.start(d); this.cb.zone?.('start'); }
      else return null;
    }
    const before = c.phase;
    c.tick(d, g.scoreF);
    const justFinished = before !== 'finishing' && c.phase === 'finishing';
    if (c.phase === 'done') return null;
    this._plan(d);

    // ground under the runner?
    const solid = c.isSolid(d);
    if (!P.swinging) {
      P.supported = solid;
      if (!this.prevSolid && solid && P.height < -0.25) { this.prevSolid = solid; this.cb.fall?.('cliff'); return null; }
      if (!solid && P.height < VINES.fallY) { this.cb.fall?.('abyss'); return null; }
    }
    this.prevSolid = solid;
    if (justFinished) this.cb.route?.();      // made it across (a fall short of the exit already returned above)

    // thorn pods (the ones that are not just decoration)
    for (const pod of this.pods) {
      if (pod.decor || pod.hit) continue;
      if (Math.abs(d - pod.f) < 0.9 && Math.abs(P.position.x - pod.x) < 1.05 && Math.abs(P.height + 1.0 - pod.y) < 1.3) {
        pod.hit = true;
        this.cb.hit?.(pod);
        return null;
      }
    }

    if (this.mode === 'swing') return this._swingStep(dt, g);

    // grab: finger / key held, in the air, hands near an unused vine
    if (g.input.holding && !P.dead && !P.grounded && this._tryGrab(g)) return this._swingStep(dt, g);

    if (this.mode === 'fly') {
      if (P.grounded) { this.mode = 'ground'; this.flyV = 0; return null; }
      return { travel: this.flyV * dt };
    }
    return null;
  }

  _tryGrab(g) {
    const P = g.player, d = g.distance;
    const hy = P.height + VINES.handsOffset;
    let best = null, bd = VINES.grabRadius;
    for (const v of this.course.vines) {
      if (v.spent) continue;
      const df = d - v.f;
      if (df < -4 || df > 4) continue;
      if (Math.abs(P.position.x - v.x) > VINES.grabLateral) continue;
      const dist = Math.hypot(df, hy - VINES.restHandsY);
      if (dist < bd) { bd = dist; best = v; }
    }
    if (!best) return false;
    this._attach(best, g, hy, bd);
    return true;
  }

  _attach(v, g, hy, dist, vf = null, vy = null) {
    const P = g.player;
    v.spent = true;
    this.cur = v;
    this.mode = 'swing';
    this.heldFor = 0;
    if (vf === null) vf = this.flyV > 0 ? this.flyV : g.speed;
    if (vy === null) vy = P.vy;
    this.swing.attach(v.f, ANCHOR_Y, g.distance, hy, vf, vy);
    // the runner glides from where the hands really are onto the pendulum
    this.off.f = g.distance - this.swing.handsF;
    this.off.y = hy - this.swing.handsY;
    this.flyV = 0;
    P.swinging = true; P.grounded = false; P.sliding = false; P.slideTimer = 0; P.vy = 0; P.coyote = 0;
    P.lane = v.lane; P.targetX = v.x;
    this.cb.grab?.(v, dist < VINES.perfectRadius);
  }

  _swingStep(dt, g) {
    const P = g.player, v = this.cur;
    this.heldFor += dt;
    const s = this.swing;
    const df = s.step(dt);
    const k = 1 - Math.exp(-16 * dt);
    const df2 = this.off.f * k;
    const travel = Math.max(0, df - df2);
    this.off.y *= 1 - k;
    this.off.f = g.distance + travel - s.handsF;           // keep d = hands + offset exactly (also when travel was clamped)
    P.position.y = s.handsY + this.off.y - VINES.handsOffset;
    P.position.x += (v.x - P.position.x) * (1 - Math.exp(-10 * dt));
    P.vy = s.vY;
    P.swingAngle = s.theta;
    P.supported = false;
    v.f = s.anchorF;

    if (s.apex || (!g.input.holding && this.heldFor > 0.05)) this._release(g);
    return { travel };
  }

  _release(g) {
    const P = g.player, r = this.swing.release();
    P.swinging = false; P.swingAngle = 0;
    P.grounded = false; P.vy = r.vy; P.coyote = 0;
    this.flyV = r.vf;
    this.mode = 'fly';
    this.cur = null;
    this.cb.release?.(r);
  }

  /** Shield save over the abyss: the nearest vine catches the runner. Returns false when there is none left to catch. */
  rescue(g) {
    const P = g.player, d = g.distance;
    let best = null, bd = 1e9;
    for (const v of this.course.vines) {
      const dd = Math.abs(v.f - d);
      if (v.f > d - 6 && dd < bd) { bd = dd; best = v; }
    }
    if (!best) return false;
    const th = 0.35, len = VINES.ropeLen;
    best.f = d + len * Math.sin(th);
    best.spent = false;
    P.swinging = false;
    const hy = ANCHOR_Y - len * Math.cos(th);
    P.position.y = hy - VINES.handsOffset;
    P.position.x = best.x; P.lane = best.lane; P.targetX = best.x;
    this._attach(best, g, hy, 9, 9, 0);
    this.off.f = 0; this.off.y = 0;
    this.prevSolid = false;
    return true;
  }

  /** The runner died (or the run ended): stop holding on. */
  onDeath(g) {
    g.player.swinging = false; g.player.swingAngle = 0;
    if (this.mode === 'swing') { this.mode = 'ground'; this.cur = null; }
  }

  /* ------------------------------ planning + visuals ------------------------------ */

  _plan(d) {
    const fresh = this.course.plan(d + VINES.drawAhead);
    for (const v of fresh) {
      this._assignView(v, d);
      if (v.arc) this._spawnArc(v.arc, d);
      if (v.pod) {
        const pod = { ...v.pod, hit: false };
        this.pods.push(pod);
        const pv = this.podViews.find((x) => !x.pod) || this.podViews[0];
        if (pv.pod) pv.pod.view = null;
        pv.pod = pod; pod.view = pv;
        pv.group.visible = true;
      }
    }
  }

  _assignView(v, d) {
    let view = this.views.find((x) => !x.vine);
    if (!view) { view = this.views.reduce((a, b) => (a.vine.f < b.vine.f ? a : b)); view.vine.view = null; }
    view.vine = v; v.view = view;
    view.group.visible = true;
    view.knot.material = this.knotMat;
    view.glow.visible = true;
  }

  /** Coins along the flight from one vine to the next, drifting from one lane to the other. */
  _spawnArc(arc, d) {
    const n = 5;
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const sm = t * t * (3 - 2 * t);
      const x = (arc.fromLane + (arc.lane - arc.fromLane) * sm) * LANE_WIDTH;
      const y = 1.3 + Math.sin(t * Math.PI) * 1.7;
      this.coins.spawn(x, y, -(arc.from + (arc.to - arc.from) * t - d));
    }
  }

  /** Runs after the world moved: place the vines and pods for distance d. */
  sync(d, dt, player) {
    if (this.course.phase === 'idle') return;
    const t = this.time;
    for (const view of this.views) {
      const v = view.vine;
      if (!v) continue;
      if (v.f < d - 14 && this.cur !== v) { view.vine = null; v.view = null; view.group.visible = false; continue; }
      const z = -(v.f - d);
      view.group.position.set(v.x, ANCHOR_Y, z);
      let len;
      if (this.cur === v) {
        // the rope runs from the branch to the runner's hands
        _dir.set(player.position.x - v.x, player.position.y + VINES.handsOffset - ANCHOR_Y, 0 - z);
        len = _dir.length() || 1;
        _dir.multiplyScalar(1 / len);
      } else {
        const a = Math.sin(t * 1.4 + v.index * 1.7) * 0.07;
        len = VINES.ropeLen;
        _dir.set(0, -Math.cos(a), -Math.sin(a));
      }
      view.rope.quaternion.setFromUnitVectors(_down, _dir);
      view.rope.scale.set(1, len, 1);
      view.knot.position.copy(_dir).multiplyScalar(len);
      view.knot.material = v.spent ? this.knotSpentMat : this.knotMat;
      view.glow.visible = !v.spent;
      if (!v.spent) {
        view.glow.position.copy(view.knot.position);
        view.glow.scale.setScalar(1.7 + Math.sin(t * 5 + v.index) * 0.35);
      }
    }
    for (const pv of this.podViews) {
      const pod = pv.pod;
      if (!pod) continue;
      if (pod.f < d - 14) { pv.pod = null; pod.view = null; pv.group.visible = false; continue; }
      const bob = Math.sin(t * 2.2 + pod.f) * 0.25;
      pv.group.visible = !pod.hit;
      pv.group.position.set(pod.x, pod.y + bob, -(pod.f - d));
      pv.body.rotation.set(t * 0.9, t * 1.3, 0);
      pv.liana.scale.set(0.6, 14, 0.6);
      pv.group.children[2].visible = !pod.decor;      // threatening pods glow red, decorative ones don't
    }
  }

  destroyPod(pod) { pod.hit = true; if (pod.view) pod.view.group.visible = false; }

  dispose() {
    for (const v of this.views) this.scene.remove(v.group);
    for (const p of this.podViews) this.scene.remove(p.group);
    this._geos.forEach((g) => g.dispose());
    this._mats.forEach((m) => m.dispose());
  }
}
