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
 * Wild Vines (jungle, 5,000 -> 9,000 points). The path breaks into a chasm; swipe up to jump and HOLD to grab a vine,
 * swing, let go to fly to the next one. After about 9,000 points the route returns; at 10,000 the Aurora portal opens.
 */
export const VINES = {
  startScore: 5000,
  endScore: 9000,
  speedCap: 13,          // run speed (m/s) while the chasm is near, so the jump is readable
  rampIn: 140,           // metres before the chasm where the speed starts to come down (fully down 60 m before)
  rampOut: 0.4,          // m/s gained per metre after the exit platform
  firstVine: 5,          // metres from the chasm edge to the first row of vines
  gapMin: 10.5, gapMax: 12.5,   // metres between rows of vines
  endMargin: 7,          // the last row is this far before the exit platform
  minSegments: 4, maxSegments: 14, // chasm length limits, in track segments
  rateDefault: 30,       // expected points per metre inside the chasm (adapts to the player)
  lead: 235,             // metres between the trigger and the chasm (the track ahead is already built)
  jitter: 1.2,           // side vines hang up to this far in front of / behind their row
  threeLaneChance: 0.2,  // a row has vines in two lanes, sometimes in all three
  ropeLen: 7, restHandsY: 2.6, handsOffset: 1.75,
  // catching: jump (or fall) near a vine and the runner grabs it by itself
  grabRadius: 3.2, grabLateral: 2.7, lateralWeight: 0.5, perfectDy: 0.8,
  gravity: 30, maxEntry: 13.5, maxOmega: 3.2, damping: 0.12, maxAngle: 1.25,
  arcMin: 0.75, arcMax: 0.95,   // peak rope angle (rad) every swing is normalised to
  autoRelease: 0.6,      // rope angle (rad) at which the vine lets go by itself ...
  minHang: 0.35,         // ... but never before this many seconds of swing
  leapMinHang: 0.15,     // a sideways leap is allowed this soon after a catch
  boostMul: 1.1, boostF: 4, boostY: 3, minFly: 4,
  leapSpeed: 11.5, leapLift: 7.5,   // a swipe is a firm push-off, even early in the swing
  fallY: -5,
  // every vine is its own pendulum: it keeps swinging (damped) after the runner lets go, and sways gently at rest
  vineDamping: 0.55, sway: 0.06,
  perMetre: 3,           // distance score multiplier while swinging over the chasm
  grabScore: 120, perfectScore: 80,
  poolSize: 30, podPool: 12, drawAhead: 80,   // vines / pods drawn at once, and how far ahead they are planned
};

