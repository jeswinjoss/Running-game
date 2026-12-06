import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VINES, LANE_WIDTH } from '../core/constants.js';
import { VineCourse, Swing, stepFreeVine } from '../core/vineCourse.js';

const ANCHOR_Y = VINES.restHandsY + VINES.ropeLen;      // height of the branch the vines hang from
const _dir = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _o = new THREE.Object3D();
const _c = new THREE.Color();
const COL_FRESH = 0xffd24a, COL_SPENT = 0x8a7a4a;

/**
 * Wild Vines: the chasm section between 5,000 and 9,000 points (planning lives in core/vineCourse.js).
 *
 *   ground  normal running or a jump; the world scrolls at the game's run speed (Game decides)
 *   swing   hanging from a vine; the pendulum decides how fast the world scrolls
 *   fly     let go of a vine; the world keeps scrolling at the speed you let go with until you land or catch the next vine
 *
 * Controls: jump and the runner catches a vine by itself. On the vine the rope swings and lets go at the right moment, or
 * swipe left / right (up = straight on) to leap sideways to the vine in the next lane. Every vine is its own pendulum.
 *
 * Drawing: every rope, knot, branch, leaf clump and thorn pod is one InstancedMesh, and the glow markers are one Points
 * object, so the whole section costs about eight draw calls however many vines are on screen.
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
    this._geos = []; this._mats = []; this._objs = [];
    this.active = [];        // vines that are drawn and can be caught
    this.pods = [];          // pods that are drawn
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
    const N = VINES.poolSize, NP = VINES.podPool;
    const rope = this._g(new THREE.CylinderGeometry(0.07, 0.09, 1, 6, 1, true));
    rope.translate(0, -0.5, 0);                         // hangs down from its origin, length 1
    const ropeMat = this._m(new THREE.MeshStandardMaterial({ color: 0x5f8f3a, emissive: 0x16300c, emissiveIntensity: 0.6, roughness: 1, flatShading: true }));
    const knotGeo = this._g(new THREE.SphereGeometry(0.24, 10, 8));
    const knotMat = this._m(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x6a4a00, emissiveIntensity: 0.9, roughness: 0.5 }));

    // the bough one vine hangs from: a short log across its lane plus two leaf clumps
    const log = new THREE.CylinderGeometry(0.34, 0.42, 3.6, 7); log.rotateZ(Math.PI / 2);
    const logGeo = this._g(mergeGeometries([log.toNonIndexed()]));
    const leafParts = [];
    for (const [x, y, z, s] of [[-1.1, 0.4, 0, 0.9], [0.9, 0.5, 0.2, 1.0], [0, 0.85, -0.1, 0.8]]) {
      const l = new THREE.IcosahedronGeometry(s, 0); l.translate(x, y, z); leafParts.push(l);
    }
    const leafGeo = this._g(mergeGeometries(leafParts));
    const logMat = this._m(new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1, flatShading: true }));
    const leafMat = this._m(new THREE.MeshStandardMaterial({ color: 0x3f9a45, roughness: 1, flatShading: true }));

    // thorn pod: a spiky seed pod on a liana
    const podParts = [new THREE.IcosahedronGeometry(0.5, 0).toNonIndexed()];
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
    for (const [x, y, z] of dirs) {
      const c = new THREE.ConeGeometry(0.13, 0.55, 5);
      c.translate(0, 0.7, 0);
      _dir.set(x, y, z).normalize();
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), _dir));
      podParts.push(c.toNonIndexed());
    }
    const podGeo = this._g(mergeGeometries(podParts));
    const podMat = this._m(new THREE.MeshStandardMaterial({ color: 0x8a2a46, emissive: 0x4a1028, emissiveIntensity: 0.8, roughness: 0.6, flatShading: true }));

    this.ropes = this._inst(rope, ropeMat, N);
    this.knots = this._inst(knotGeo, knotMat, N);
    this.knots.setColorAt(0, _c.set(COL_FRESH));
    this.logs = this._inst(logGeo, logMat, N);
    this.leaves = this._inst(leafGeo, leafMat, N);
    this.podBodies = this._inst(podGeo, podMat, NP);
    this.lianas = this._inst(rope, ropeMat, NP);

    // glow markers (catchable knots in gold, thorn pods in red): one Points object, positions rewritten each frame
    const total = N + NP;
    this.glowPos = new Float32Array(total * 3);
    this.glowCol = new Float32Array(total * 3);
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
    this.heldFor = 0;
    this.scoredStep = -1;
    this.lift = false;
    this.skipStep = -1;      // the row the runner just let go of: its other vines are not re-caught ...
    this.leapLane = null;    // ... except the one in the lane the runner leapt to
    this.active.length = 0;
    this.pods.length = 0;
    this._hide();
  }

  _hide() {
    for (const m of [this.ropes, this.knots, this.logs, this.leaves, this.podBodies, this.lianas]) { m.count = 0; m.instanceMatrix.needsUpdate = true; }
    this.glowGeo.setDrawRange(0, 0);
  }

  get phase() { return this.course.phase; }
  get swinging() { return this.mode === 'swing'; }
  /** The portal to the next world waits until the runner is back on the route. */
  blocksPortal() { const p = this.course.phase; return p !== 'idle' && p !== 'done'; }
  speedCap(d) { return this.course.speedCap(d); }
  blocksPatterns(f) { return this.course.blocksPatterns(f); }
  scoreMul(d) { return this.course.active && !this.course.isSolid(d) ? VINES.perMetre : 1; }
  segmentChasm(fc, d, scoreF) { return this.course.segmentIsChasm(fc, d, scoreF); }

  /* ------------------------------ frame ------------------------------ */

  /**
   * Runs before the world moves. Returns { travel } while the vines decide how far the world scrolls, otherwise null.
   * g: the Game (distance, scoreF, world, speed, player).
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

    // thorn pods
    for (let i = 0; i < this.pods.length; i++) {
      const pod = this.pods[i];
      if (pod.hit) continue;
      if (Math.abs(d - pod.f) < 0.9 && Math.abs(P.position.x - pod.x) < 1.2 && Math.abs(P.height + 1.0 - pod.y) < 1.4) {
        pod.hit = true;
        this.cb.hit?.(pod);
        return null;
      }
    }

    if (this.mode === 'swing') return this._swingStep(dt, g);

    // only a runner that actually jumped (or let go of a vine) can catch: walking off the edge just falls
    if (P.grounded) this.lift = false;
    else if (P.vy > 2 || this.mode === 'fly') this.lift = true;

    // jump (or fall) near a vine: the runner catches it by itself
    if (this.lift && !P.dead && !P.grounded && P.height > -0.3 && this._tryCatch(g)) return this._swingStep(dt, g);   // (already dropping below the edge: too late)

    if (this.mode === 'fly') {
      if (P.grounded) { this.mode = 'ground'; this.flyV = 0; return null; }
      return { travel: this.flyV * dt };
    }
    return null;
  }

  _tryCatch(g) {
    const P = g.player, d = g.distance;
    const hy = P.height + VINES.handsOffset;
    const len = VINES.ropeLen;
    let best = null, bd = VINES.grabRadius, bdy = 0;
    const list = this.active;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v.spent) continue;
      if (v.step === this.skipStep && v.lane !== this.leapLane) continue;
      const dx = Math.abs(P.position.x - v.x);
      if (dx > VINES.grabLateral) continue;
      // the knot of a swinging vine is not at rest: aim at where it is now
      const th = v.theta;
      const df = d - (v.f + len * Math.sin(th));
      if (df < -5 || df > 5) continue;
      const dy = hy - (ANCHOR_Y - len * Math.cos(th));
      const dist = Math.hypot(df, dy, dx * VINES.lateralWeight);
      if (dist < bd) { bd = dist; best = v; bdy = dy; }
    }
    if (!best) return false;
    this._attach(best, g, hy, Math.abs(bdy) < VINES.perfectDy);
    return true;
  }

  _attach(v, g, hy, perfect, vf = null, vy = null) {
    const P = g.player;
    v.spent = true;
    this.cur = v;
    this.skipStep = -1; this.leapLane = null;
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
    const fresh = v.step > this.scoredStep;     // each row pays once, so hopping sideways cannot be farmed
    if (fresh) this.scoredStep = v.step;
    this.cb.grab?.(v, perfect, fresh);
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

    if (s.apex || (s.auto && (this.heldFor > VINES.minHang || s.theta > 0.8))) this._release(g, this._autoLane(v));
    return { travel };
  }

  /**
   * Swipe while hanging: leap to the next lane (dir -1 / +1) or straight on (0). Returns true when it did something.
   * The vine in that lane, right beside this one, is caught by the same rule as any other: the runner just flies at it.
   */
  leap(g, dir) {
    if (this.mode !== 'swing' || this.heldFor < VINES.leapMinHang) return false;
    this._release(g, dir, true);
    return true;
  }

  /**
   * Nobody swiped: the vine lets go heading for the next row. If that row has no vine in this lane, the runner leans
   * towards the nearest lane that has one (a swipe always overrides this, e.g. to dodge a thorn pod).
   */
  _autoLane(v) {
    const steps = this.course.steps;
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (st.f <= v.f + 3) continue;
      if (st.lanes.includes(v.lane)) return 0;
      let best = st.lanes[0];
      for (const l of st.lanes) if (Math.abs(l - v.lane) < Math.abs(best - v.lane)) best = l;
      return Math.sign(best - v.lane);
    }
    return 0;
  }

  _release(g, dir, manual = false) {
    const P = g.player, v = this.cur, r = this.swing.release();
    if (manual) { r.vf = Math.max(r.vf, VINES.leapSpeed); r.vy = Math.max(r.vy, VINES.leapLift); }
    v.theta = this.swing.theta; v.omega = this.swing.omega;    // the vine keeps swinging with what the runner left in it
    P.swinging = false; P.swingAngle = 0;
    P.grounded = false; P.vy = r.vy; P.coyote = 0;
    this.skipStep = v.step;
    this.leapLane = null;
    if (dir) { const lane = Math.max(-1, Math.min(1, v.lane + dir)); P.lane = lane; P.targetX = lane * LANE_WIDTH; this.leapLane = lane; }
    this.flyV = r.vf;
    this.mode = 'fly';
    this.cur = null;
    this.cb.release?.(r, dir);
  }

  /** Shield save over the abyss: the nearest vine catches the runner. Returns false when there is none left to catch. */
  rescue(g) {
    const P = g.player, d = g.distance;
    let best = null, bd = 1e9;
    for (const v of this.active) {
      const dd = Math.abs(v.f - d);
      if (v.f > d - 6 && dd < bd) { bd = dd; best = v; }
    }
    if (!best) return false;
    const th = 0.35, len = VINES.ropeLen;
    best.f = d + len * Math.sin(th);
    best.theta = 0; best.omega = 0;
    P.swinging = false;
    const hy = ANCHOR_Y - len * Math.cos(th);
    P.position.y = hy - VINES.handsOffset;
    P.position.x = best.x; P.lane = best.lane; P.targetX = best.x;
    this._attach(best, g, hy, false, 9, 0);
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
    for (const step of fresh) {
      for (const v of step.vines) if (this.active.length < VINES.poolSize) this.active.push(v);
      const a = step.arc;
      if (a) this._spawnArc(a, d);
      if (step.pod && this.pods.length < VINES.podPool) this.pods.push({ ...step.pod, hit: false });
    }
  }

  /** Coins along the flight from one row to the next, drifting from one lane to the other. */
  _spawnArc(arc, d) {
    const n = 5;
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const sm = t * t * (3 - 2 * t);
      const x = (arc.fromLane + (arc.lane - arc.fromLane) * sm) * LANE_WIDTH;
      const y = 2.4 + Math.sin(t * Math.PI) * 1.6;     // the height the runner flies at between vines
      this.coins.spawn(x, y, -(arc.from + (arc.to - arc.from) * t - d));
    }
  }

  /** Runs after the world moved: swing the free vines and write every instance for distance d. */
  sync(d, dt, player) {
    if (this.course.phase === 'idle') return;
    const t = this.time;
    const act = this.active;
    const gp = this.glowPos, gc = this.glowCol;
    let n = 0, g = 0;
    let colorDirty = false;
    const pulse = 0.75 + Math.sin(t * 5) * 0.25;
    for (let i = act.length - 1; i >= 0; i--) {
      const v = act[i];
      if (v.f < d - 14 && this.cur !== v) { act[i] = act[act.length - 1]; act.pop(); continue; }
    }
    for (let i = 0; i < act.length; i++) {
      const v = act[i];
      const held = this.cur === v;
      const z = -(v.f - d);
      let len = VINES.ropeLen;
      if (held) {
        // the rope runs from the branch to the runner's hands
        _dir.set(player.position.x - v.x, player.position.y + VINES.handsOffset - ANCHOR_Y, 0 - z);
        len = _dir.length() || 1;
        _dir.multiplyScalar(1 / len);
      } else {
        stepFreeVine(v, dt);
        const a = v.theta + Math.sin(t * 1.3 + v.phase) * VINES.sway;           // free swing + a gentle breathing sway
        _dir.set(Math.sin(t * 0.9 + v.phase) * 0.04, -Math.cos(a), -Math.sin(a)).normalize();
      }
      // rope
      _o.position.set(v.x, ANCHOR_Y, z);
      _o.quaternion.setFromUnitVectors(_down, _dir);
      _o.scale.set(1, len, 1);
      _o.updateMatrix();
      this.ropes.setMatrixAt(n, _o.matrix);
      // knot
      const kx = v.x + _dir.x * len, ky = ANCHOR_Y + _dir.y * len, kz = z + _dir.z * len;
      _o.quaternion.set(0, 0, 0, 1);
      _o.position.set(kx, ky, kz);
      _o.scale.setScalar(v.spent ? 0.75 : 1);
      _o.updateMatrix();
      this.knots.setMatrixAt(n, _o.matrix);
      if (v.colored !== v.spent) { this.knots.setColorAt(n, _c.set(v.spent ? COL_SPENT : COL_FRESH)); v.colored = v.spent; colorDirty = true; }
      // branch + leaves (static: only the position changes)
      _o.position.set(v.x, ANCHOR_Y + 0.1, z);
      _o.scale.setScalar(1);
      _o.updateMatrix();
      this.logs.setMatrixAt(n, _o.matrix);
      this.leaves.setMatrixAt(n, _o.matrix);
      // glow on knots that can still be caught
      if (!v.spent) {
        gp[g * 3] = kx; gp[g * 3 + 1] = ky; gp[g * 3 + 2] = kz;
        gc[g * 3] = 1 * pulse; gc[g * 3 + 1] = 0.85 * pulse; gc[g * 3 + 2] = 0.35 * pulse;
        g++;
      }
      n++;
    }
    this.ropes.count = this.knots.count = this.logs.count = this.leaves.count = n;
    this.ropes.instanceMatrix.needsUpdate = this.knots.instanceMatrix.needsUpdate = this.logs.instanceMatrix.needsUpdate = this.leaves.instanceMatrix.needsUpdate = true;
    if (colorDirty && this.knots.instanceColor) this.knots.instanceColor.needsUpdate = true;

    // thorn pods
    const pods = this.pods;
    for (let i = pods.length - 1; i >= 0; i--) if (pods[i].f < d - 14) { pods[i] = pods[pods.length - 1]; pods.pop(); }
    let m = 0;
    for (let i = 0; i < pods.length; i++) {
      const pod = pods[i];
      if (pod.hit) continue;
      const bob = Math.sin(t * 2.2 + pod.f) * 0.25;
      const px = pod.x, py = pod.y + bob, pz = -(pod.f - d);
      _o.position.set(px, py, pz);
      _o.rotation.set(t * 0.9, t * 1.3, 0);
      _o.quaternion.setFromEuler(_o.rotation);
      _o.scale.setScalar(1);
      _o.updateMatrix();
      this.podBodies.setMatrixAt(m, _o.matrix);
      _o.rotation.set(Math.PI, 0, 0);
      _o.quaternion.setFromEuler(_o.rotation);
      _o.position.set(px, py, pz);
      _o.scale.set(0.6, 14, 0.6);
      _o.updateMatrix();
      this.lianas.setMatrixAt(m, _o.matrix);
      gp[g * 3] = px; gp[g * 3 + 1] = py; gp[g * 3 + 2] = pz;
      gc[g * 3] = 1; gc[g * 3 + 1] = 0.25; gc[g * 3 + 2] = 0.4;
      g++; m++;
    }
    this.podBodies.count = this.lianas.count = m;
    this.podBodies.instanceMatrix.needsUpdate = this.lianas.instanceMatrix.needsUpdate = true;
    this.glowGeo.setDrawRange(0, g);
    this.glowGeo.attributes.position.needsUpdate = true;
    this.glowGeo.attributes.color.needsUpdate = true;
  }

  destroyPod(pod) { pod.hit = true; }

  dispose() {
    for (const o of this._objs) this.scene.remove(o);
    this._geos.forEach((g) => g.dispose());
    this._mats.forEach((m) => m.dispose());
    for (const m of [this.ropes, this.knots, this.logs, this.leaves, this.podBodies, this.lianas]) m.dispose?.();
  }
}
