/** Cell owners and player ids. */
export const NEUTRAL = 0;
export const BLUE = 1;
export const RED = 2;
export const opponentOf = (player) => (player === BLUE ? RED : BLUE);

export const TERRAIN = Object.freeze({
  NORMAL: 'normal',
  RESOURCE: 'resource',
  FORTRESS: 'fortress',
  BLOCKED: 'blocked',
  BASE: 'base',
});

export const ACTION = Object.freeze({
  EXPAND: 'expand',
  CHARGE: 'charge',
  FORTIFY: 'fortify',
  ATTACK: 'attack',
  END: 'end',
  RESIGN: 'resign',
});

/** Action point and energy resource cost of each action. */
export const COST = Object.freeze({
  expand: Object.freeze({ ap: 1, res: 1 }),
  charge: Object.freeze({ ap: 1, res: 1 }),
  fortify: Object.freeze({ ap: 2, res: 2 }),
  attack: Object.freeze({ ap: 2, res: 2 }),
  end: Object.freeze({ ap: 0, res: 0 }),
  resign: Object.freeze({ ap: 0, res: 0 }),
});

export const RULES = Object.freeze({
  AP_PER_TURN: 3,
  START_RESOURCES: 5,
  MAX_FORT: 2,
  MIN_CAPACITY: 2,
  BASE_CAPACITY: 8,
  BASE_START_ENERGY: 3,
  BASE_START_FORT: 2,
  /** Income per turn from a supplied cell, by terrain. */
  PRODUCTION: Object.freeze({ normal: 0, resource: 1, fortress: 0, blocked: 0, base: 1 }),
  /**
   * Extra resources in the second player's first income. Moving first is worth
   * about as much; without this the first player wins some 60% of even matches.
   */
  SECOND_PLAYER_BONUS: 2,
  /**
   * Backstop only. A base loses energy whenever it explodes, so on a connected
   * map every chain reaction ends on its own long before this.
   */
  MAX_EXPLOSIONS: 5000,
  /** Shortest and longest time limit for a turn, in seconds. */
  MIN_TURN_LIMIT: 10,
  MAX_TURN_LIMIT: 3600,
});

/** Winner value of a drawn match. */
export const DRAW = 3;
