import { VINES, LANE_WIDTH } from './constants.js';
import { VineCourse, Swing, ANCHOR_Y, CATCH_DF, CATCH_FEET_Y } from './vineCourse.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/**
 * The Wild Vines state machine (pure logic, no three.js: see the tests in the changelog notes / README).
 *
 *   ground  normal running. A few metres before the chasm the runner is thrown to the first vine (jump or not).
 *   fly     a scripted flight (a ballistic arc) from where the runner let go to the catch point of the next vine. The arc is
 *           solved from the start and end points, so the vine is ALWAYS caught. Left / right during the flight changes lane.
 *   swing   the runner hangs from the vine; Swing (a pendulum) decides how far the world scrolls. The vine lets go by itself
 *           at VINES.autoAngle; a tap / swipe from VINES.sweetFrom on is a PERFECT release (score, speed, streak).
 *
 * The last flight of the section lands on the exit platform.
 *
 * The host `g` is the Game: { distance, scoreF, world, speed, player }. The player needs: position {x, y}, vy, lane, targetX,
 * grounded, sliding, slideTimer, coyote, jumpBuf, slideBuf, swinging, flying, supported, dead, swingAngle, drive(x, y, vy, lateral)
 * and an optional onLand().
 *
 * update() runs before the world moves and returns { travel } while the vines decide how far the world scrolls, otherwise null.
 */
export class VineRunner {
  constructor() {
    this.course = new VineCourse();
    this.swing = new Swing();
    this.cb = {};      // zone | planned | grab | release | sweet | route | fall, wired up by VineSystem / Game
    this.reset();
  }

  reset() {
    this.course.reset();
    this.swing.reset();
    this.mode = 'ground';
    this.cur = null;        // the vine in the runner's hands
    this.fl = null;         // the flight in progress
    this.heldFor = 0;
    this.scoredStep = -1;   // each row pays once
    this.streak = 0;        // consecutive perfect releases
    this.sweet = false;
    this.queued = null;     // an input that arrived a moment too early
    this.entered = false;   // has the runner been thrown onto the vines?
  }

  get phase() { return this.course.phase; }
  get busy() { return this.mode !== 'ground'; }
  get swinging() { return this.mode === 'swing'; }
  get flying() { return this.mode === 'fly'; }

  /* ------------------------------ frame ------------------------------ */

  update(dt, g) {
    const c = this.course, P = g.player, d = g.distance;
    if (c.phase === 'idle') {
      if (g.world === 0 && g.scoreF >= VINES.startScore && g.scoreF < VINES.endScore) { c.start(d); this.cb.zone?.('start'); }
      else return null;
    }
    c.tick(d, g.scoreF);
    if (c.phase === 'done') return null;
    c.prune(d);
    const fresh = c.plan(d + VINES.drawAhead);
    if (fresh.length) this.cb.planned?.(fresh, d);

    if (this.mode === 'swing') return this._swingStep(dt, g);
    if (this.mode === 'fly') return this._flyStep(dt, g);

    // ground
    const solid = c.isSolid(d);
    P.supported = solid;
    if (!P.dead && !this.entered && (c.phase === 'approach' || c.phase === 'active') && d >= c.cS - VINES.launchDist) {
      const row = c.steps[0];
      if (row) {
        const vine = row.vines.find((v) => v.lane === clamp(P.lane, -1, 1)) || row.vines[1];
        this.entered = true;
        this._beginFlight(g, { vine, row }, clamp(g.speed, 9, 13), d);
        return this._flyStep(dt, g);
      }
    }
    if (!solid && P.position.y < VINES.fallY) { this.cb.fall?.('abyss'); return null; }   // safety net: cannot happen on the scripted route
    return null;
  }

  /* ------------------------------ flight ------------------------------ */

  /** Start a scripted flight from the runner's current position to `tgt` ({ vine, row } or { exit, lane }). dNow: the distance right now. */
  _beginFlight(g, tgt, u0, dNow) {
    const P = g.player;
    const y0 = P.position.y;
    let fT, yT, lane;
    if (tgt.vine) { fT = tgt.vine.f + CATCH_DF; yT = CATCH_FEET_Y; lane = tgt.vine.lane; }
    else { fT = this.course.cE + VINES.landMargin; yT = 0; lane = tgt.lane; }
    const dist = Math.max(fT - dNow, 0.8);
    const T = clamp(dist / u0, VINES.minFlyTime, VINES.maxFlyTime);
    const u = dist / T;
    const gF = VINES.flyGravity;
    this.fl = {
      target: tgt.vine || null, row: tgt.row || null, exit: !tgt.vine, lane,
      fT, yT, T, t: 0, u, y0, vy0: (yT - y0) / T + 0.5 * gF * T,
      x0: P.position.x, xT: lane * LANE_WIDTH, tx: 0,
      th0: tgt.vine ? tgt.vine.theta : 0, tth: 0,
    };
    if (tgt.vine) { tgt.vine.driven = true; tgt.vine.omega = 0; }     // the vine swings out to meet the runner
    this.mode = 'fly';
    P.flying = true; P.swinging = false; P.swingAngle = 0;
    P.grounded = false; P.sliding = false; P.slideTimer = 0; P.supported = false;
    P.coyote = 0; P.jumpBuf = 0; P.slideBuf = 0;
    P.lane = lane; P.targetX = this.fl.xT;
    P.vy = this.fl.vy0;
  }

  _flyStep(dt, g) {
    const fl = this.fl, P = g.player, gF = VINES.flyGravity;
    const t0 = fl.t;
    fl.t = Math.min(fl.T, fl.t + dt);
    const t = fl.t;
    const travel = fl.u * (t - t0);
    const x = fl.x0 + (fl.xT - fl.x0) * smooth((t - fl.tx) / Math.max(1e-3, fl.T - fl.tx));
    const y = fl.y0 + fl.vy0 * t - 0.5 * gF * t * t;
    P.drive(x, y, fl.vy0 - gF * t, (x - P.position.x) / Math.max(dt, 1e-4));
    if (fl.target) {
      const k = smooth((t - fl.tth) / Math.max(1e-3, fl.T - fl.tth));
      fl.target.theta = fl.th0 + (VINES.catchAngle - fl.th0) * k;
      fl.target.omega = 0;
    }
    if (fl.t >= fl.T - 1e-6) {
      this.fl = null;
      if (fl.exit) this._land(g, fl);
      else this._attach(g, fl.target, g.distance + travel);
    }
    return { travel };
  }

  /** Change lane in mid-air (the vine in the new lane swings out instead). */
  _steer(g, dir) {
    const fl = this.fl, P = g.player;
    if (!fl || !dir) return false;
    const lane = clamp(fl.lane + dir, -1, 1);
    if (lane === fl.lane || fl.T - fl.t < 0.12) return false;
    if (!fl.exit) {
      const nv = fl.row && fl.row.vines.find((v) => v.lane === lane);
      if (!nv) return false;
      fl.target.driven = false;               // the old one swings back by itself
      nv.driven = true; nv.omega = 0;
      fl.target = nv; fl.th0 = nv.theta; fl.tth = fl.t;
    }
    fl.lane = lane; fl.x0 = P.position.x; fl.xT = lane * LANE_WIDTH; fl.tx = fl.t;
    P.lane = lane; P.targetX = fl.xT;
    return true;
  }

  _land(g, fl) {
    const P = g.player;
    this.mode = 'ground'; this.cur = null; this.fl = null;
    P.position.x = fl.xT; P.position.y = 0;
    P.vy = 0; P.flying = false; P.swinging = false; P.grounded = true; P.supported = true;
    P.lane = fl.lane; P.targetX = fl.xT;
    P.onLand?.();
    this.cb.route?.();
  }

  /* ------------------------------ swing ------------------------------ */

  _attach(g, v, dAt) {
    const P = g.player, s = this.swing;
    v.spent = true; v.driven = true;
    this.cur = v;
    this.mode = 'swing';
    this.heldFor = 0;
    this.sweet = false;
    this.queued = null;
    s.attach(dAt - CATCH_DF);
    v.f = s.anchorF; v.theta = s.theta; v.omega = 0;      // the rope is exactly where the runner caught it
    P.flying = false; P.swinging = true; P.grounded = false; P.supported = false;
    P.sliding = false; P.slideTimer = 0; P.coyote = 0;
    P.lane = v.lane; P.targetX = v.x;
    P.drive(v.x, s.handsY - VINES.handsOffset, s.vY, 0);
    P.swingAngle = s.theta;
    const fresh = v.step > this.scoredStep;
    if (fresh) this.scoredStep = v.step;
    this.cb.grab?.(v, { fresh, gold: !!(v.gold && fresh), gem: !!(v.gem && fresh), streak: this.streak });
  }

  _swingStep(dt, g) {
    const P = g.player, v = this.cur, s = this.swing;
    this.heldFor += dt;
    let df = s.step(dt);
    if (df < 0) { s.anchorF -= df; df = 0; }       // (only if a release was impossible and the rope swings back: the world never scrolls backwards)
    v.f = s.anchorF;
    P.drive(v.x, s.handsY - VINES.handsOffset, s.vY, 0);
    P.swingAngle = s.theta;
    v.theta = s.theta;

    const th = s.theta;
    const sweet = th >= VINES.sweetFrom && th < VINES.autoAngle && s.omega > 0;
    if (sweet !== this.sweet) { this.sweet = sweet; this.cb.sweet?.(sweet); }

    const dNow = g.distance + df;
    if (this.queued && th >= VINES.leapAngle) {
      const q = this.queued; this.queued = null;
      if (this._release(g, q.dir, true, dNow)) return { travel: df };
    }
    if (th >= VINES.autoAngle && s.omega > 0) this._release(g, 0, false, dNow);
    return { travel: df };
  }

  /** Let go: manual = a tap / swipe, otherwise the vine lets go by itself. Returns false when there is nothing to fly to. */
  _release(g, dir, manual, dNow) {
    const v = this.cur, s = this.swing, P = g.player;
    const lane = clamp(v.lane + dir, -1, 1);
    const row = this.course.rowAfter(v.step);
    let tgt = null;
    if (row) tgt = { vine: row.vines.find((x) => x.lane === lane), row };
    else if (this.course.endKnown) tgt = { exit: true, lane };
    if (!tgt || (!tgt.exit && !tgt.vine)) return false;

    const perfect = manual && s.theta >= VINES.sweetFrom;
    const lost = perfect ? 0 : this.streak;
    this.streak = perfect ? this.streak + 1 : 0;
    const u0 = Math.min(VINES.maxFlySpeed, VINES.flySpeed + (perfect ? VINES.perfectBoost : 0) + Math.min(this.streak, 5) * VINES.streakBoost);
    v.theta = s.theta; v.omega = s.omega; v.driven = false;     // the vine keeps swinging with what the runner left in it
    this.cur = null;
    this.queued = null;
    if (this.sweet) { this.sweet = false; this.cb.sweet?.(false); }
    this._beginFlight(g, tgt, u0, dNow);
    this.cb.release?.({ perfect, manual, dir: lane - v.lane, streak: this.streak, lost, row: v.step });
    return true;
  }

  /* ------------------------------ input ------------------------------ */

  /**
   * dir: -1 / +1 = swipe left / right, 0 = tap or swipe up. Returns true when the vines used the input.
   * On a vine: let go (towards the lane you chose). In the air: change lane.
   */
  input(g, dir) {
    if (this.mode === 'swing') {
      if (this.swing.theta < VINES.leapAngle) { this.queued = { dir }; return true; }
      return this._release(g, dir, true, g.distance);
    }
    if (this.mode === 'fly') return this._steer(g, dir) || dir === 0;
    return false;
  }

  /** Safety net (a fall that cannot normally happen): the nearest vine ahead catches the runner. */
  rescue(g) {
    const d = g.distance, P = g.player;
    const row = this.course.steps.find((r) => r.f + CATCH_DF > d + 1.5);
    if (!row) return false;
    const vine = row.vines.find((v) => v.lane === clamp(P.lane, -1, 1)) || row.vines[1];
    P.position.y = Math.max(P.position.y, 0.5);
    this.cur = null; this.fl = null;
    this._beginFlight(g, { vine, row }, 11, d);
    return true;
  }

  /** The runner died (or the run ended): stop holding on. */
  onDeath(g) {
    const P = g.player;
    P.swinging = false; P.flying = false; P.swingAngle = 0;
    if (this.cur) this.cur.driven = false;
    if (this.fl && this.fl.target) this.fl.target.driven = false;
    this.mode = 'ground'; this.cur = null; this.fl = null; this.queued = null;
    if (this.sweet) { this.sweet = false; this.cb.sweet?.(false); }
  }
}

export { ANCHOR_Y };
