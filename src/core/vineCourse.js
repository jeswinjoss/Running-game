import { VINES, TRACK, LANE_WIDTH } from './constants.js';

/**
 * Pure (no three.js) logic for the Wild Vines section, so it can be unit-tested in Node.
 *
 * Everything is expressed in "f": metres run along the track (Game.distance). Track segments are TRACK.segmentLength long
 * and their boundaries sit at multiples of it, so the chasm is `cS .. cE`, both multiples of a segment.
 *
 * The chasm is crossed row by row. A row ("step") has vines in two or three lanes, so there is always a neighbour to leap to
 * sideways, and some gaps between rows hold a thorn pod in one lane and a coin arc in another.
 */

const pick = (a) => a[(Math.random() * a.length) | 0];
const L = TRACK.segmentLength;

export class VineCourse {
  constructor() { this.reset(); }

  reset() {
    this.phase = 'idle';       // idle | approach | active | finishing | done
    this.cS = Infinity;        // chasm start
    this.cE = Infinity;        // chasm end (the exit platform starts here); Infinity until decided
    this.endKnown = false;
    this.chasmEnd = 0;         // end of the segments flagged as chasm so far
    this.scoreAtS = 0;
    this.steps = [];           // rows of vines: { f, lanes, index, vines, arc, pod }
    this.vineCount = 0;
  }

  get active() { return this.phase === 'approach' || this.phase === 'active' || this.phase === 'finishing'; }

  /** Start the course: the chasm opens at the first segment boundary past everything that is already built. */
  start(d) {
    this.reset();
    this.phase = 'approach';
    this.cS = Math.ceil((d + VINES.lead) / L) * L;
    this.chasmEnd = this.cS;
  }

  /** Is there ground under the runner at f? */
  isSolid(f) { return !(this.active && f > this.cS && f < this.cE); }

  /** Called once per frame with the current distance and score. Moves between phases. */
  tick(d, scoreF) {
    if (this.phase === 'approach' && d >= this.cS) { this.phase = 'active'; this.scoreAtS = scoreF; }
    else if (this.phase === 'active' && this.endKnown && d >= this.cE) this.phase = 'finishing';
    else if (this.phase === 'finishing' && d >= this.cE + 60) this.phase = 'done';
  }

  /** Points per metre expected inside the chasm; learned from the run so far. */
  rate(d, scoreF) {
    if (this.phase !== 'idle' && d > this.cS + 40) {
      const r = (scoreF - this.scoreAtS) / (d - this.cS);
      return Math.max(12, Math.min(70, r));
    }
    return VINES.rateDefault;
  }

  /**
   * A track segment whose centre is at fc has just been placed at the far end: does it become a chasm?
   * Segments are decided in order, so the first one that should be ground fixes the end of the chasm.
   */
  segmentIsChasm(fc, d, scoreF) {
    if (!this.active) return false;
    const a = fc - L / 2, b = fc + L / 2;
    if (a < this.cS - 0.01) return false;
    if (this.endKnown) return a < this.cE - 0.01;
    const len = a - this.cS;
    if (len >= VINES.minSegments * L - 0.01) {
      const proj = scoreF + Math.max(0, this.cS - d) + (a - Math.max(this.cS, d)) * this.rate(d, scoreF);
      if (proj >= VINES.endScore || len >= VINES.maxSegments * L - 0.01) {
        this.endKnown = true; this.cE = a;
        return false;
      }
    }
    this.chasmEnd = b;
    return true;
  }

  /** Cap on the run speed so the player can read and time the jump (comes down before the chasm, back up after it). */
  speedCap(d) {
    if (!this.active) return 99;
    if (d > this.cE) return VINES.speedCap + (d - this.cE) * VINES.rampOut;
    const t = this.cS - d;
    if (t >= VINES.rampIn) return 99;
    if (t <= 60) return VINES.speedCap;
    return VINES.speedCap + ((t - 60) / (VINES.rampIn - 60)) * (99 - VINES.speedCap);
  }

  /** Should the normal obstacle spawner keep quiet at f? */
  blocksPatterns(f) {
    if (!this.active) return false;
    return f > this.cS - 45 && f < this.cE + 20;
  }

  _lanes(first) {
    if (first || Math.random() < VINES.threeLaneChance) return [0, -1, 1].sort(() => Math.random() - 0.5);
    const omit = pick([-1, 0, 1]);
    return [-1, 0, 1].filter((l) => l !== omit).sort(() => Math.random() - 0.5);
  }

  /**
   * Plan rows of vines (with their coin arc and thorn pod) up to f = horizon. Returns the new steps.
   * Rows are only planned inside chasm that is already flagged, and once the end is known the last stretch is fitted
   * evenly so the final row is `endMargin` before the exit platform.
   */
  plan(horizon) {
    const out = [];
    if (this.phase === 'idle' || this.phase === 'done') return out;
    for (let guard = 0; guard < 40; guard++) {
      const prev = this.steps.length ? this.steps[this.steps.length - 1] : null;
      let f;
      if (!prev) f = this.cS + VINES.firstVine;
      else if (this.endKnown) {
        const limit = this.cE - VINES.endMargin;
        const remaining = limit - prev.f;
        if (remaining < 5) break;
        const n = Math.max(1, Math.round(remaining / ((VINES.gapMin + VINES.gapMax) / 2)));
        f = prev.f + remaining / n;
      } else f = prev.f + VINES.gapMin + Math.random() * (VINES.gapMax - VINES.gapMin);
      if (f > horizon) break;
      if (!this.endKnown && f > this.chasmEnd - 6) break;
      if (this.endKnown && f > this.cE - VINES.endMargin + 0.5) break;

      const index = this.steps.length;
      const lanes = this._lanes(!prev);
      const step = { f, lanes, index, vines: [], arc: null, pod: null };
      lanes.forEach((lane, k) => {
        const jit = k > 0 ? (Math.random() * 2 - 1) * VINES.jitter : 0;
        step.vines.push({
          f: f + jit, lane, x: lane * LANE_WIDTH, step: index, id: this.vineCount++,
          spent: false, theta: 0, omega: 0, phase: Math.random() * 6.28,
        });
      });
      if (prev) {
        // coins along one lane's flight; a thorn pod in another lane the runner may be flying in
        const arcLane = pick(lanes);
        let fromLane = prev.lanes[0];
        for (const l of prev.lanes) if (Math.abs(l - arcLane) < Math.abs(fromLane - arcLane)) fromLane = l;
        step.arc = { from: prev.f, to: f, lane: arcLane, fromLane };
        if (index >= 2 && Math.random() < 0.55) {
          const cands = prev.lanes.filter((l) => l !== arcLane);
          if (cands.length) { const pl = pick(cands); step.pod = { f: prev.f + (f - prev.f) * 0.52, lane: pl, x: pl * LANE_WIDTH, y: 3.6 }; }
        }
      }
      this.steps.push(step);
      out.push(step);
    }
    return out;
  }
}

/**
 * Pendulum for one vine. Forward coordinate f, height y. `hands` is the point the runner holds.
 * theta is the rope angle from straight down, positive = the runner is ahead of the anchor.
 */
export class Swing {
  constructor() { this.reset(); }

  reset() { this.anchorF = 0; this.anchorY = 0; this.len = VINES.ropeLen; this.theta = 0; this.omega = 0; this.apex = false; this.auto = false; }

  get handsF() { return this.anchorF + this.len * Math.sin(this.theta); }
  get handsY() { return this.anchorY - this.len * Math.cos(this.theta); }
  get vF() { return this.len * this.omega * Math.cos(this.theta); }
  get vY() { return this.len * this.omega * Math.sin(this.theta); }

  /** Catch: hands are at (hf, hy) moving at (vf, vy); the rope takes over from there. */
  attach(anchorF, anchorY, hf, hy, vf, vy) {
    this.anchorF = anchorF; this.anchorY = anchorY; this.apex = false; this.auto = false;
    const rx = hf - anchorF, ry = hy - anchorY;
    this.len = Math.min(VINES.ropeLen + 0.8, Math.max(5.5, Math.hypot(rx, ry)));
    this.theta = Math.atan2(rx, -ry);
    vf = Math.min(vf, VINES.maxEntry);
    vy = Math.max(-10, Math.min(6, vy));      // a very high / fast arrival must not turn into a runaway swing
    this.theta = Math.min(this.theta, 0.45);      // caught well ahead of the anchor: the hands are pulled back so there is a swing to ride
    let w = (vf * Math.cos(this.theta) + vy * Math.sin(this.theta)) / this.len;
    // every swing reaches a similar arc (between arcMin and arcMax): a fast arrival cannot run away, a slow one still carries
    const energy = (a) => Math.sqrt(Math.max(0, 2 * VINES.gravity * this.len * (Math.cos(this.theta) - Math.cos(a)))) / this.len;
    w = Math.min(w, energy(VINES.arcMax));
    w = Math.max(w, energy(VINES.arcMin), 0.4);     // always carried forward: the world never scrolls backwards
    this.omega = Math.min(w, VINES.maxOmega);
  }

  /** Advance; returns the forward distance the hands moved (>= 0). */
  step(dt) {
    const f0 = this.handsF;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -(VINES.gravity / this.len) * Math.sin(this.theta) - VINES.damping * this.omega;
      this.omega += a * h;
      this.theta += this.omega * h;
      if (this.theta > VINES.maxAngle) { this.theta = VINES.maxAngle; if (this.omega > 0) this.omega = 0; }
    }
    if (this.theta > VINES.autoRelease && this.omega > 0) this.auto = true;   // the right moment to let go
    if (this.theta > 0.1 && this.omega <= 0.05) this.apex = true;             // reached the top: let go now
    let df = this.handsF - f0;
    if (df < 0) { this.anchorF += df; df = 0; }
    return df;
  }

  /** Let go: the velocity the runner flies off with (with the game's launch boost). */
  release() {
    const vf = this.vF, vy = this.vY;
    return {
      vf: Math.max(VINES.minFly, vf * VINES.boostMul + VINES.boostF),
      vy: vy * (vy > 0 ? 1.1 : 1) + VINES.boostY,
    };
  }
}

/** A vine nobody is holding keeps swinging with whatever the runner left in it, and settles into a gentle sway. */
export function stepFreeVine(v, dt) {
  const len = VINES.ropeLen;
  const n = dt > 1 / 90 ? 2 : 1, h = dt / n;
  for (let i = 0; i < n; i++) {
    v.omega += (-(VINES.gravity / len) * Math.sin(v.theta) - VINES.vineDamping * v.omega) * h;
    v.theta += v.omega * h;
  }
}
