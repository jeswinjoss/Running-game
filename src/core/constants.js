export const LANE_COUNT = 3;
export const LANE_WIDTH = 2.4;

export const PLAYER = {
  laneLerp: 14,     // higher = snappier lane switch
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
  baseSpeed: 14,    // units / second (scales with score in a later stage)
};
