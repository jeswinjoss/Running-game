import { SPAWN } from '../core/constants.js';
import { ObstaclePool } from '../entities/Obstacles.js';
import { CoinPool } from '../entities/Coins.js';

const LANES = [-1, 0, 1];
const OBSTACLE_TYPES = ['barrier', 'beam', 'blocker'];

/** Decides and places obstacle/coin patterns ahead of the player, and recycles them. */
export class Spawner {
  constructor(scene, shared) {
    this.obstacles = new ObstaclePool(shared);
    this.coins = new CoinPool();
    this.obstacles.addTo(scene);
    this.coins.addTo(scene);
    this.distanceToNext = SPAWN.minGap;
  }

  reset() {
    this.obstacles.reset();
    this.coins.reset();
    this.distanceToNext = SPAWN.minGap;
  }

  update(dt, distance, player) {
    this.distanceToNext -= distance;
    if (this.distanceToNext <= 0) {
      this._spawnPattern();
      this.distanceToNext = SPAWN.minGap + Math.random() * (SPAWN.maxGap - SPAWN.minGap);
    }
    const hit = this.obstacles.update(distance, player);
    const coinsCollected = this.coins.update(dt, distance, player);
    return { hit, coinsCollected };
  }

  _spawnPattern() {
    const z = SPAWN.farZ;
    const roll = Math.random();

    if (roll < 0.25) {
      // coin-only line in a random lane: a breather, and a reward for good lane positioning
      const lane = LANES[(Math.random() * LANES.length) | 0];
      this._coinLine(lane, z, 5);
      return;
    }

    if (roll < 0.55) {
      // single obstacle in one lane, with coins guiding the dodge in a free lane
      const lane = LANES[(Math.random() * LANES.length) | 0];
      const type = OBSTACLE_TYPES[(Math.random() * OBSTACLE_TYPES.length) | 0];
      this.obstacles.spawn(type, lane, z);
      const freeLanes = LANES.filter((l) => l !== lane);
      const freeLane = freeLanes[(Math.random() * freeLanes.length) | 0];
      this._coinLine(freeLane, z, 3);
      return;
    }

    // two lanes blocked, forcing the player into the one remaining lane
    const blockedLanes = [...LANES].sort(() => Math.random() - 0.5).slice(0, 2);
    const freeLane = LANES.find((l) => !blockedLanes.includes(l));
    for (const lane of blockedLanes) {
      const type = Math.random() < 0.5 ? 'barrier' : 'beam'; // never two full blockers: always leave an escape
      this.obstacles.spawn(type, lane, z);
    }
    this._coinLine(freeLane, z, 3);
  }

  _coinLine(lane, startZ, count) {
    const spacing = 1.8;
    for (let i = 0; i < count; i++) this.coins.spawn(lane, startZ - i * spacing);
  }

  dispose() {
    this.obstacles.dispose();
    this.coins.dispose();
  }
}
