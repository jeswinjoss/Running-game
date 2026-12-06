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
    if (this.world !== 0) { this.world = 0; this.obstacles.setTheme(0); this.coins.setTheme(0); }
  }

  /**
   * @param ctx { speedRatio, distance, magnet, ignoreHits }
   * @returns { hit, near, coins }
   */
  update(dt, travel, player, ctx) {
    this.distanceToNext -= travel;
    if (this.distanceToNext <= 0 && ctx.blockSpawn) {
      this.distanceToNext = 4;      // Wild Vines: the track around the chasm is kept clear of obstacles
    } else if (this.distanceToNext <= 0) {
      const extra = this._spawnPattern(ctx);
      // gaps grow with speed so the player always has similar reaction time
      const gap = SPAWN.minGap + Math.random() * (SPAWN.maxGap - SPAWN.minGap);
      this.distanceToNext = gap * (0.85 + 0.4 * ctx.speedRatio) + extra;
    }
    const { hit, near } = this.obstacles.update(travel, player, ctx.ignoreHits, dt, ctx.speed);
    const coins = this.coins.update(dt, travel, player, ctx.magnet);
    this.powerups.update(dt, travel, player);
    return { hit, near, coins };
  }

  _spawnPattern({ distance }) {
    const z = SPAWN.farZ;
    const hard = Math.min(1, distance / 2500);   // difficulty ramps over the first 2.5 km
    let extra = 0;
    let roll = Math.random();
    let pattern;

    if (this.world === 2) {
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
    if (pattern === this.lastPattern && pattern !== 'coins') pattern = 'coins';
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

    // occasionally a power-up floats in a safe lane (never more than one at a time)
    if (distance > POWERUP.minDistance && Math.random() < POWERUP.spawnChance + hard * 0.03 && !this.powerups.anyActive()) {
      const r = Math.random();
      const kind = r < 0.4 ? 'shield' : r < 0.7 ? 'magnet' : 'double';
      this.powerups.spawn(kind, pick(LANES) * LANE_WIDTH, z - 14);
    }
    return extra;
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
