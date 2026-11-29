export const LANE_COUNT = 3;
export const LANE_WIDTH = 2.4;

export const PLAYER = {
  laneLerp: 14,
  jumpVelocity: 10,
  gravity: 30,
  slideDuration: 0.75,
  fastFallVelocity: -16,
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
  recycleZ: 3,         // z at which an item is recycled behind the player
  minGap: 11,          // metres between pattern spawns
  maxGap: 17,
  obstaclePoolSize: 18,
  coinPoolSize: 30,
};

export const SCORE = {
  perMetre: 1,
  perCoin: 5,
};
