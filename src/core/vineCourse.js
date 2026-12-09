import { VINES, TRACK, LANE_WIDTH } from './constants.js';

/**
 * Pure (no three.js) logic for the Wild Vines section, so it can be unit-tested in Node.
 *
 * Everything is expressed in "f": metres run along the track (Game.distance). Track segments are TRACK.segmentLength long
 * and their boundaries sit at multiples of it, so the chasm is `cS .. cE`, both multiples of a segment.
 *
 * The chasm is crossed row by row. Every row hangs a vine in each of the three lanes at exactly the same f (so the rows line
 * up with the lanes and with each other), and now and then one of them is a golden vine worth a bonus.
 */

const pick = (a) => a[(Math.random() * a.length) | 0];
const L = TRACK.segmentLength;

export const ROPE = VINES.ropeLen;
export const ANCHOR_Y = VINES.restHandsY + VINES.ropeLen;                       // height of the bough the vines hang from
export const CATCH_DF = ROPE * Math.sin(VINES.catchAngle);                       // hands are this far from the anchor when caught (behind it: negative)
export const CATCH_HANDS_Y = ANCHOR_Y - ROPE * Math.cos(VINES.catchAngle);
export const CATCH_FEET_Y = CATCH_HANDS_Y - VINES.handsOffset;                   // the runner's feet when caught
export const RELEASE_DF = ROPE * Math.sin(VINES.autoAngle);                      // hands are this far ahead of the anchor at the automatic release

const MIN_SPACING = 11, MAX_SPACING = 17;   // rows are never closer / further apart than this near the end of the chasm

/** Smallest number of equal steps that cover `rem` metres with each step between MIN_SPACING and MAX_SPACING (0 = none fits). */
function fitCount(rem) {
  for (let k = 1; k < 40; k++) { const s = rem / k; if (s >= MIN_SPACING && s <= MAX_SPACING) return k; }
  return 0;
}

export class VineCourse {
  constructor() { this.reset(); }

  reset() {
    this.phase = 'idle';       // idle | approach | active | finishing | done
    this.cS = Infinity;        // chasm start
    this.cE = Infinity;        // chasm end (the exit platform starts here); Infinity until decided
    this.endKnown = false;
    this.chasmEnd = 0;         // end of the segments flagged as chasm so far
    this.scoreAtS = 0;
    this.steps = [];           // rows of vines still near the runner: { f, lanes, index, vines, gold }
    this.tail = [];            // once the end is known: the rows still to be planned, evenly spread up to the exit
    this.rowCount = 0;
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
      return Math.max(10, Math.min(80, r));
    }
    return VINES.rateDefault;
  }

  /**
   * Once the chasm length is decided: where the remaining rows go. They are spread evenly from the last planned row up to
   * `limit` (the position of the last row), each step between MIN_SPACING and MAX_SPACING metres. Returns the positions, or
   * null when no spacing fits (the chasm is then made one segment longer). `relaxed` takes the best fit instead of refusing
   * (used when the chasm has reached its maximum length).
   */
  _fitTail(limit, relaxed) {
    const prev = this.steps.length ? this.steps[this.steps.length - 1] : null;
    const out = [];
    let from;
    if (prev) from = prev.f;
    else { from = this.cS + VINES.firstVine; out.push(from); }       // nothing planned yet: the first row sits at the chasm edge + firstVine
    const rem = limit - from;
    let n = fitCount(rem);
    if (!n) {
      if (!relaxed) return null;
      n = rem < 6 ? 0 : Math.max(1, Math.round(rem / VINES.gap));
    }
    for (let k = 1; k <= n; k++) out.push(from + (rem * k) / n);
    return out;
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
      const forced = len >= VINES.maxSegments * L - 0.01;
      if (proj >= VINES.endScore || forced) {
        const tail = this._fitTail(a - VINES.endMargin, forced);
        if (tail) {
          this.endKnown = true; this.cE = a; this.tail = tail;
          return false;
        }
        // the rows would not line up with the exit: one more segment of vines
      }
    }
    this.chasmEnd = b;
    return true;
  }

  /** Cap on the run speed so the player can read the launch (comes down before the chasm, back up after it). */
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

  /** The row after the one with this index, or null when there is none (yet). */
  rowAfter(index) {
    for (let i = 0; i < this.steps.length; i++) if (this.steps[i].index === index + 1) return this.steps[i];
    return null;
  }

  /** Forget rows well behind the runner (keeps the list short for the whole section; the newest row is always kept). */
  prune(d) {
    let n = 0;
    while (n < this.steps.length - 1 && this.steps[n].f < d - VINES.behind - 20) n++;
    if (n) this.steps.splice(0, n);
  }

  /**
   * Plan rows of vines up to f = horizon. Returns the new rows.
   * Rows are only planned inside chasm that is already flagged; once the end is known the rest come from `tail`
   * (see _fitTail), so the final row is exactly `endMargin` before the exit platform.
   */
  plan(horizon) {
    const out = [];
    if (this.phase === 'idle' || this.phase === 'done') return out;
    for (let guard = 0; guard < 40; guard++) {
      const prev = this.steps.length ? this.steps[this.steps.length - 1] : null;
      let f;
      if (this.endKnown) {
        if (!this.tail.length) break;
        f = this.tail[0];
      } else if (!prev) f = this.cS + VINES.firstVine;
      else f = prev.f + VINES.gap + (Math.random() * 2 - 1) * VINES.gapJit;
      if (f > horizon) break;
      if (!this.endKnown && f > this.chasmEnd - VINES.endMargin - 2) break;
      if (this.endKnown) this.tail.shift();

      const index = this.rowCount++;
      const gemLane = index >= VINES.gemFirstRow && Math.random() < VINES.gemChance ? pick([-1, 0, 1]) : null;
      const goldLane = gemLane === null && Math.random() < VINES.goldChance ? pick([-1, 0, 1]) : null;
      const step = { f, lanes: [-1, 0, 1], index, vines: [], gold: goldLane, gem: gemLane };
      for (const lane of step.lanes) {
        step.vines.push({
          f, lane, x: lane * LANE_WIDTH, step: index, id: this.vineCount++,
          spent: false, gold: lane === goldLane, gem: lane === gemLane, theta: 0, omega: 0, phase: Math.random() * 6.28, driven: false,
        });
      }
      this.steps.push(step);
      out.push(step);
    }
    return out;
  }
}

/**
 * Pendulum for the vine the runner holds. Forward coordinate f, height y. `hands` is the point the runner holds.
 * theta is the rope angle from straight down, positive = the runner is ahead of the anchor.
 *
 * The runner always takes hold at VINES.catchAngle (behind the vine) with the energy that carries it up to peakAngle, so every
 * swing looks and times the same: through the bottom, then up to autoAngle where the vine lets go by itself.
 * The anchor never moves: the world scrolls by exactly the distance the hands travel.
 */
export class Swing {
  constructor() { this.reset(); }

  reset() { this.anchorF = 0; this.theta = VINES.catchAngle; this.omega = 0; }

  get handsF() { return this.anchorF + ROPE * Math.sin(this.theta); }
  get handsY() { return ANCHOR_Y - ROPE * Math.cos(this.theta); }
  get vF() { return ROPE * this.omega * Math.cos(this.theta); }
  get vY() { return ROPE * this.omega * Math.sin(this.theta); }

  /** Take hold of a rope whose anchor is at anchorF. */
  attach(anchorF) {
    this.anchorF = anchorF;
    this.theta = VINES.catchAngle;
    this.omega = Math.sqrt((2 * VINES.gravity * (Math.cos(VINES.catchAngle) - Math.cos(VINES.peakAngle))) / ROPE);
  }

  /** Advance; returns the forward distance the hands moved. */
  step(dt) {
    const f0 = this.handsF;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.omega += -(VINES.gravity / ROPE) * Math.sin(this.theta) * h;
      this.theta += this.omega * h;
    }
    return this.handsF - f0;
  }
}

/** A vine nobody is holding keeps swinging with whatever the runner left in it, and settles into a gentle sway. */
export function stepFreeVine(v, dt) {
  const n = dt > 1 / 90 ? 2 : 1, h = dt / n;
  for (let i = 0; i < n; i++) {
    v.omega += (-(VINES.gravity / ROPE) * Math.sin(v.theta) - VINES.vineDamping * v.omega) * h;
    v.theta += v.omega * h;
  }
}
