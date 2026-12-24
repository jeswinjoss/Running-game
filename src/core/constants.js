export const LANE_COUNT = 3;
export const LANE_WIDTH = 2.4;

export const PLAYER = {
  laneLerp: 14,
  jumpVelocity: 10,
  gravity: 30,
  slideDuration: 0.75,
  fastFallVelocity: -16,
  jumpBuffer: 0.14,   // a jump pressed just before landing still counts
  slideBuffer: 0.2,
  jumpClearHeight: 0.6, // feet must be this high to clear a low barrier
};

export const TRACK = {
  segmentLength: 30,
  segmentCount: 8,
  pathWidth: LANE_WIDTH * LANE_COUNT + 1.6,
};

export const RUN = {
  baseSpeed: 14,
  maxSpeed: 28,
  speedPerDistance: 0.035, // speed gained per metre travelled
};

export const SPAWN = {
  farZ: -95,          // where patterns appear (inside the fog)
  recycleZ: 3,        // z at which an item is recycled behind the player
  minGap: 11,         // metres between pattern spawns (scaled up with speed)
  maxGap: 17,
  obstaclePoolSize: 20,
  coinPoolSize: 56,
  powerupPoolSize: 3,
};

export const SCORE = {
  perMetre: 1,
  perCoin: 5,
  nearMiss: 25,
  milestone: 100,
};

export const POWERUP = {
  duration: 8,         // seconds for magnet / double score
  magnetRange: 9,      // metres ahead that coins get pulled from
  spawnChance: 0.09,   // per pattern, only one on the track at a time
  minDistance: 120,
};

export const COMBO = {
  window: 2.4,         // seconds to keep the chain alive
  coinsPerStep: 8,     // coins in a chain per multiplier step
  nearBonus: 4,        // chain coins awarded for a close call
  max: 5,
};

/**
 * Levels: every `step` metres the runner levels up (banner, bonus, a guaranteed power-up, a bit more danger).
 * Special stretches rotate in: a Coin Rush (every 3rd level: nearly no obstacles, snakes and arcs of coins) and
 * a Gauntlet (every 4th level: tighter, denser obstacle patterns; a Coin Rush wins when both would apply).
 */
export const LEVEL = {
  step: 350,            // metres per level
  rushEvery: 3,
  gauntletEvery: 4,
  rushLength: 150,      // metres of Coin Rush at the start of a rush level
  gauntletLength: 170,  // metres of Gauntlet at the start of a gauntlet level
  bonus: 150,           // score per level reached (times the level number)
  titles: ['Warm-up', 'Explorer', 'Trailblazer', 'Temple Runner', 'Relic Hunter', 'Daredevil', 'Guardian', 'Legend', 'Mythic', 'Immortal'],
};

/** Hard 90 degree corners in the Ancient Kingdom. */
export const TURN = {
  score: 40000,   // first corner once this score is reached
  window: 16,     // metres before the corner where a swipe counts
  clear: 40,      // metres without new spawns before a corner appears
  minGap: 220,    // metres between corners ...
  extraGap: 260,  // ... plus up to this much
};

export const MILESTONE_STEP = 250;   // metres between milestone bonuses
export const PHASE_LENGTH = 1600;    // metres for one full day -> night -> day cycle
export const APP_STORAGE_PREFIX = 'temple-runner';

/**
 * Background music.
 *  file: null  -> built-in generative score (no download, reacts to the game)
 *  file: 'audio/theme.mp3' -> loops your own track instead; put the file in /public/audio/
 */
export const MUSIC = {
  file: null,
  volume: 0.55,
};

/** Worlds: reaching `score` carries you through a portal into the next one. */
export const WORLDS = [
  { id: 'jungle', name: 'Lost Jungle', score: 0 },
  { id: 'aurora', name: 'Aurora Realm', score: 10000 },
  { id: 'kingdom', name: 'Ancient Kingdom', score: 20000 },
];
export const PORTAL_TIME = 0.5;   // seconds of flash before the world swaps

/**
 * Ancient Kingdom hidden traps. A trap looks like worn floor until the runner gets close; it then
 * telegraphs (rumble, glowing cracks, seeping water) and only becomes dangerous once it is armed.
 */
export const TRAP = {
  revealMin: 18,        // metres ahead at which a trap wakes up (at base speed)
  revealMax: 30,        // ... and at top speed
  revealPerSpeed: 1.15, // seconds of warning, converted to metres by the current speed
  telegraph: 0.5,       // seconds between waking up and becoming dangerous
  floodHalfDepth: 1.4,  // the flood is a pool about 2.8 m long
};

/** Lobby showcase. spinSpeed is in radians per second (0.35 = one turn every 18 s); 0 stops the turntable. */
export const LOBBY = { spinSpeed: 0.35 };
