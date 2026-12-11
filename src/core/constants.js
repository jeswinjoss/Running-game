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
  coyote: 0.12,         // a jump pressed just after running off an edge still counts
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

/**
 * Wild Vines (jungle, 5,000 -> 9,000 points). The path ends at a chasm and a chain of vines carries the runner across:
 * a launch throws the runner to the first vine, every vine swings, and letting go (by itself, or on your tap / swipe) sends the
 * runner flying to the next row. The flights are scripted, so a vine is ALWAYS caught: nothing to fall into, nothing to hit.
 * Tap or swipe up inside the glowing window for a Perfect release; swipe left / right to change lane.
 */
export const VINES = {
  startScore: 5000,
  endScore: 9000,
  speedCap: 13,          // run speed (m/s) while the chasm is near, so the launch is readable
  rampIn: 130,           // metres before the chasm where the speed starts to come down (fully down 60 m before)
  rampOut: 0.45,         // m/s gained per metre after the exit platform
  launchDist: 2.2,       // the runner is thrown to the first vine this far before the edge (even if the player did not jump)
  firstVine: 8,          // metres from the chasm edge to the first row of vines
  gap: 13.5, gapJit: 1.0,// metres between rows (every row has a vine in each of the three lanes, perfectly aligned)
  endMargin: 8,          // the last row is this far before the exit platform
  landMargin: 3.5,       // the final flight lands this far past the start of the exit platform
  minSegments: 4, maxSegments: 16, // chasm length limits, in track segments
  rateDefault: 18,       // expected points per metre inside the chasm (adapts to the player)
  lead: 235,             // metres between the trigger and the chasm (the track ahead is already built)
  ropeLen: 7, restHandsY: 2.6, handsOffset: 1.75,
  // the pendulum: caught behind the vine, swings through the bottom and lets go ahead of it
  gravity: 26, catchAngle: -0.55, peakAngle: 0.95, autoAngle: 0.75,
  sweetFrom: 0.35,       // from this rope angle until the auto release a tap / swipe is a PERFECT release
  leapAngle: 0,          // a tap / swipe before the rope has swung past straight down is queued until it does (no wild early leaps)
  // scripted flights between vines
  flyGravity: 30, flySpeed: 10.5, perfectBoost: 1.5, streakBoost: 0.3, maxFlySpeed: 14.5,
  minFlyTime: 0.25, maxFlyTime: 0.8,
  fallY: -6,             // safety net only: the scripted flights cannot miss
  // every vine is its own pendulum: it keeps swinging (damped) after the runner lets go, and sways gently at rest
  vineDamping: 0.55, sway: 0.06,
  perMetre: 3,           // distance score multiplier while crossing the chasm
  grabScore: 100, perfectScore: 80, streakScore: 20, goldScore: 150, goldChance: 0.45,
  // diamond vines: rare, pay a lot and carry a long arc of coins
  gemChance: 0.1, gemScore: 400, gemFirstRow: 2,
  // streak milestones: every Perfect in a row builds the streak; these marks pay a bonus (times the streak) and a fanfare
  streakMarks: [3, 5, 8, 12, 16], streakBonus: 60,
  routePerfect: 25,      // score per Perfect release, paid when the route returns
  fireflies: 36,
  poolSize: 40, drawAhead: 70, behind: 14,   // vines drawn at once, how far ahead they are planned, how long they stay behind
};
