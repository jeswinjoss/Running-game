import { LANE_WIDTH, SPAWN, POWERUP } from '../core/constants.js';
import { ObstaclePool } from '../entities/Obstacles.js';
import { CoinPool } from '../entities/Coins.js';
import { PowerupPool } from '../entities/Powerups.js';

const LANES = [-1, 0, 1];
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

/** Decides and places obstacle / coin / power-up patterns ahead of the player, and recycles them. */
export class Spawner {
  constructor(scene, shared, glowTexture) {
    this.obstacles = new ObstaclePool(shared.tex.stoneObstacle);
    this.coins = new CoinPool();
    this.powerups = new PowerupPool(glowTexture);
    this.obstacles.addTo(scene);
    this.coins.addTo(scene);
    this.powerups.addTo(scene);
    this.distanceToNext = SPAWN.minGap;
    this.lastPattern = '';
    this.world = 0;
    this.forcePowerup = false;   // set on a level-up: the next pattern carries a power-up
  }

  /** Switch to another world's obstacles / coins. Clears the track ahead and leaves a short breather. */
  setWorld(w) {
    this.world = w;
    this.obstacles.setTheme(w);
    this.coins.setTheme(w);
    this.clearAhead();
    this.distanceToNext = w ? 30 : SPAWN.minGap;   // a breather after the portal
  }

  /** Remove everything on the track ahead (used by the portal so nothing is left half-way through). */
  clearAhead() {
    this.obstacles.reset();
    this.coins.reset();
    this.distanceToNext = 60;
  }

  reset() {
    this.obstacles.reset();
    this.coins.reset();
    this.powerups.reset();
    this.distanceToNext = SPAWN.minGap;
    this.lastPattern = '';
    this.forcePowerup = false;
    if (this.world !== 0) { this.world = 0; this.obstacles.setTheme(0); this.coins.setTheme(0); }
  }

  /**
   * @param ctx { speedRatio, distance, magnet, ignoreHits }
   * @returns { hit, near, coins }
   */
  update(dt, travel, player, ctx) {
    this.distanceToNext -= travel;
    if (this.distanceToNext <= 0) {
      const extra = this._spawnPattern(ctx);
      // gaps grow with speed so the player always has similar reaction time
      const gap = SPAWN.minGap + Math.random() * (SPAWN.maxGap - SPAWN.minGap);
      // Gauntlet: obstacles come tighter. Coin Rush: a little tighter too, since there is little to dodge.
      const squeeze = ctx.special === 'gauntlet' ? 0.78 : ctx.special === 'rush' ? 0.9 : 1;
      this.distanceToNext = gap * (0.85 + 0.4 * ctx.speedRatio) * squeeze + extra;
    }
    const { hit, near } = this.obstacles.update(travel, player, ctx.ignoreHits, dt, ctx.speed);
    const coins = this.coins.update(dt, travel, player, ctx.magnet);
    this.powerups.update(dt, travel, player);
    return { hit, near, coins };
  }

  _spawnPattern({ distance, special }) {
    const z = SPAWN.farZ;
    const hard = Math.min(1, distance / 2500);   // difficulty ramps over the first 2.5 km
    let extra = 0;
    let roll = Math.random();
    let pattern;
    const fresh = special === 'rush' ? null : this._freshTrap(distance, special);

    if (fresh) pattern = fresh;
    else if (special === 'rush') {
      // Coin Rush: almost nothing to dodge, lots of coins to chase (snakes, walls and arcs)
      if (roll < 0.34) pattern = 'rushSnake';
      else if (roll < 0.6) pattern = 'rushWall';
      else if (roll < 0.82) pattern = 'arc';
      else pattern = 'coins';
    } else if (special === 'gauntlet') {
      // Gauntlet: no breathers, tighter and denser, but there is always an escape
      if (this.world === 2) pattern = roll < 0.3 ? 'trapMix' : roll < 0.5 ? 'trapFire' : roll < 0.7 ? 'trapSpikes' : roll < 0.85 ? 'slalom' : 'double';
      else if (this.world === 1) pattern = roll < 0.3 ? 'double' : roll < 0.6 ? 'slalom' : roll < 0.8 ? 'wave' : 'single';
      else pattern = roll < 0.12 ? 'single' : roll < 0.55 ? 'double' : 'slalom';
    } else if (this.world === 2) {
      // Ancient Kingdom: a treasure hunt. Visible hazards, hidden traps that wake as you approach, and relics to find.
      if (roll < 0.1) pattern = 'coins';
      else if (roll < 0.18) pattern = 'arc';
      else if (roll < 0.27) pattern = 'single';
      else if (roll < 0.35) pattern = 'double';
      else if (roll < 0.42) pattern = 'slalom';
      else if (roll < 0.54) pattern = 'trapFire';
      else if (roll < 0.65) pattern = 'trapSpikes';
      else if (roll < 0.76) pattern = 'trapFlood';
      else if (roll < 0.87) pattern = 'trapMix';
      else if (roll < 0.95) pattern = 'chest';
      else pattern = 'coins';
    } else if (this.world === 1) {
      // Aurora Realm: denser, with the new full-width energy wave
      if (roll < 0.1) pattern = 'coins';
      else if (roll < 0.26) pattern = 'arc';
      else if (roll < 0.46) pattern = 'single';
      else if (roll < 0.64) pattern = 'double';
      else if (roll < 0.8) pattern = 'slalom';
      else pattern = 'wave';
    } else if (roll < 0.16) pattern = 'coins';
    else if (roll < 0.34) pattern = 'arc';
    else if (roll < 0.62 - hard * 0.1) pattern = 'single';
    else if (roll < 0.86 - hard * 0.1 || distance < 350) pattern = 'double';
    else pattern = 'slalom';
    if (pattern === this.lastPattern && pattern !== 'coins' && special !== 'gauntlet') pattern = 'coins';
    else if (pattern === this.lastPattern && special === 'gauntlet' && pattern === 'slalom') pattern = 'double';   // two slaloms in a row is too much
    if (this.world === 2 && pattern.startsWith('trap') && this.lastPattern.startsWith('trap') && Math.random() < 0.6) pattern = 'coins'; // traps need room to breathe
    this.lastPattern = pattern;

    switch (pattern) {
      case 'coins': {
        // a breather: a coin line, sometimes a zig-zag across lanes
        if (Math.random() < 0.4) {
          const start = pick(LANES);
          for (let i = 0; i < 6; i++) {
            const lane = Math.max(-1, Math.min(1, start + (i % 4 < 2 ? 0 : (start > 0 ? -1 : 1))));
            this.coins.spawn(lane * LANE_WIDTH, 1.1, z - i * 2);
          }
        } else this._coinLine(pick(LANES), z, 6);
        break;
      }
      case 'rushSnake': {
        // a long sine of coins weaving across all three lanes
        const phase = Math.random() * Math.PI * 2;
        for (let i = 0; i < 16; i++) {
          const x = Math.sin(phase + i * 0.55) * LANE_WIDTH;
          this.coins.spawn(x, 1.1, z - i * 1.7);
        }
        extra = 4;
        break;
      }
      case 'rushWall': {
        // three lines of coins side by side, with a short gap: pick your lane or sweep them all
        for (const lane of LANES) this._coinLine(lane, z, lane === 0 ? 6 : 5);
        extra = 2;
        break;
      }
      case 'arc': {
        // jump the barrier and collect the coins arcing over it
        const lane = pick(LANES);
        this.obstacles.spawn('barrier', lane, z);
        this._coinArc(lane, z, 7);
        const free = pick(LANES.filter((l) => l !== lane));
        this._coinLine(free, z + 2, 3);
        break;
      }
      case 'single': {
        const lane = pick(LANES);
        const type = pick(['barrier', 'beam', 'blocker']);
        this.obstacles.spawn(type, lane, z);
        this._coinLine(pick(LANES.filter((l) => l !== lane)), z, 3);
        break;
      }
      case 'double': {
        // two lanes blocked, forcing the player into the remaining one
        const blocked = [...LANES].sort(() => Math.random() - 0.5).slice(0, 2);
        const free = LANES.find((l) => !blocked.includes(l));
        for (const lane of blocked) this.obstacles.spawn(Math.random() < 0.5 ? 'barrier' : 'beam', lane, z); // never two blockers: always leave an escape
        this._coinLine(free, z, 4);
        break;
      }
      case 'trapFire': {
        // hidden flame jets in one lane; sometimes a coin trail lures you towards it
        const lane = pick(LANES);
        this.obstacles.spawn('fire', lane, z);
        if (Math.random() < 0.45) this._coinLine(lane, z + 9, 3);
        this._coinLine(pick(LANES.filter((l) => l !== lane)), z + 2, 3);
        extra = 5;
        break;
      }
      case 'trapSpikes': {
        // hidden spikes in one or two lanes: there is always a free lane, and a jump clears them
        const blocked = Math.random() < 0.35 ? [...LANES].sort(() => Math.random() - 0.5).slice(0, 2) : [pick(LANES)];
        for (const lane of blocked) this.obstacles.spawn('spikes', lane, z);
        this._coinArc(blocked[0], z, 7);
        extra = 5;
        break;
      }
      case 'trapFlood': {
        // a flood surges across the whole path; the arc of coins above it is the clue
        this.obstacles.spawn('flood', 0, z);
        this._coinArc(0, z, 7);
        this._coinLine(pick(LANES), z - 14, 3);
        extra = 9;
        break;
      }
      case 'trapMix': {
        // a visible guardian in one lane, a hidden trap in another: only one lane is truly safe
        const order = [...LANES].sort(() => Math.random() - 0.5);
        this.obstacles.spawn('blocker', order[0], z);
        this.obstacles.spawn(Math.random() < 0.5 ? 'fire' : 'spikes', order[1], z - 2);
        this._coinLine(order[2], z - 1, 4);
        extra = 8;
        break;
      }
      case 'chest': {
        // a relic in a lane guarded by a jump, flanked by treasure
        const lane = pick(LANES);
        if (!this.powerups.anyActive()) this.powerups.spawn('treasure', lane * LANE_WIDTH, z - 6);
        this._coinLine(pick(LANES), z, 5);
        this.obstacles.spawn('barrier', lane, z + 5);
        break;
      }
      case 'wave': {
        // an energy wave across every lane: jump it, grabbing the arc of shards above
        this.obstacles.spawn('wave', 0, z);
        this._coinArc(0, z, 7);
        this._coinLine(pick(LANES), z - 14, 3);
        extra = 6;
        break;
      }
      case 'pit': {
        // a hole in one lane: jump it, grabbing the coins that arc over it
        const lane = pick(LANES);
        this.obstacles.spawn('pit', lane, z);
        this._coinArc(lane, z, 6);
        this._coinLine(pick(LANES.filter((l) => l !== lane)), z, 3);
        extra = 2;
        break;
      }
      case 'chasm': {
        // the whole path is cut: one big jump
        this.obstacles.spawn('chasm', 0, z);
        this._coinArc(0, z, 8);
        extra = 4;
        break;
      }
      case 'swing': {
        // a swinging mace sweeps across the lanes: be where it is not
        this.obstacles.spawn('sweep', 0, z);
        this._coinLine(pick(LANES), z - 6, 4);
        extra = 5;
        break;
      }
      case 'boulder': {
        // a boulder rolls down one lane faster than the world moves; the rumble gives you warning
        const lane = pick(LANES);
        this.obstacles.spawn('boulder', lane, z);
        this._coinLine(pick(LANES.filter((l) => l !== lane)), z + 2, 4);
        extra = 10;
        break;
      }
      case 'stomp': {
        // three crushers slamming out of step: at any moment at least two lanes are open
        const phases = [0, 0.33, 0.67].sort(() => Math.random() - 0.5);
        LANES.forEach((l, i) => this.obstacles.spawn('crusher', l, z, { phase: phases[i] }));
        this._coinLine(pick(LANES), z - 7, 4);
        extra = 8;
        break;
      }
      case 'laser': {
        // Aurora Realm: a blinking laser across the path, jump it while it is on
        this.obstacles.spawn('laser', 0, z);
        this._coinArc(0, z, 7);
        extra = 5;
        break;
      }
      default: { // 'slalom': staggered blockers that force quick lane changes
        let lane = pick(LANES);
        for (let i = 0; i < 3; i++) {
          this.obstacles.spawn('blocker', lane, z - i * 9);
          const next = pick(LANES.filter((l) => l !== lane));
          this._coinLine(next, z - i * 9 - 3, 2);
          lane = next;
        }
        extra = 18;
      }
    }

    // occasionally a power-up floats in a safe lane (never more than one at a time); a level-up always brings one
    const forced = this.forcePowerup && !this.powerups.anyActive();
    if (forced || (distance > POWERUP.minDistance && Math.random() < POWERUP.spawnChance + hard * 0.03 && !this.powerups.anyActive())) {
      this.forcePowerup = false;
      const r = Math.random();
      const kind = r < 0.4 ? 'shield' : r < 0.7 ? 'magnet' : 'double';
      this.powerups.spawn(kind, pick(LANES) * LANE_WIDTH, z - 14);
    }
    return extra;
  }

  /**
   * The newer traps (TrapSet.js). They mix into the normal patterns: rarely at first in the jungle, one by one as the
   * run goes on (pit, mace, boulder, crushers, chasm), and from the start in the later worlds. A Gauntlet uses more of them.
   */
  _freshTrap(distance, special) {
    const w = this.world;
    const p = (w === 0 ? Math.min(0.34, Math.max(0, (distance - 100) / 1400)) : 0.36) + (special === 'gauntlet' ? 0.25 : 0);
    if (Math.random() >= p) return null;
    const list = [];
    if (w || distance > 100) list.push('pit');
    if (w || distance > 280) list.push('swing');
    if (w || distance > 480) list.push('boulder');
    if (w || distance > 700) list.push('stomp');
    if (w || distance > 900) list.push('chasm');
    if (w === 1) list.push('laser', 'laser');
    return list.length ? pick(list) : null;
  }

  _coinLine(lane, startZ, count) {
    for (let i = 0; i < count; i++) this.coins.spawn(lane * LANE_WIDTH, 1.1, startZ - i * 1.8);
  }

  _coinArc(lane, centerZ, count) {
    const spacing = 1.5;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      this.coins.spawn(lane * LANE_WIDTH, 1.0 + Math.sin(t * Math.PI) * 1.55, centerZ + (count / 2 - i) * spacing);
    }
  }

  dispose() {
    this.obstacles.dispose();
    this.coins.dispose();
    this.powerups.dispose();
  }
}
