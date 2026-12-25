import { TERRAIN } from './constants.js';
import { mapProblems } from './maps.js';

export const RANDOM_MAP_ID = 'random';
export const RANDOM_SIZES = [10, 12, 14];

/** Small seeded generator (mulberry32), so a seed gives the same map on every PC. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds a fair random map: whatever is drawn on one side is repeated on the
 * other after a 180 degree turn. Each player gets the same cells near home, and
 * the rest lie where both can fight over them.
 */
export function generateMap(seed, size = 12) {
  const random = seededRandom(seed);
  for (;;) {
    const map = drawMap(random, size);
    if (map && mapProblems(map).length === 0) return map;
  }
}

/** One attempt. Returns null when the draw came out badly. */
function drawMap(random, size) {
  const last = size * size - 1;
  const terrain = new Array(size * size).fill(TERRAIN.NORMAL);
  terrain[0] = terrain[last] = TERRAIN.BASE;
  const map = { width: size, height: size, terrain };

  const steps = (a, b) =>
    Math.abs((a % size) - (b % size)) + Math.abs(Math.floor(a / size) - Math.floor(b / size));
  const touching = (a, b) =>
    Math.abs((a % size) - (b % size)) <= 1 && Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1;
  const count = (test) => terrain.reduce((n, _, i) => n + (test(i) ? 1 : 0), 0);

  /**
   * Turns `pairs` random cells that pass `fits`, and their mirror images, into `kind`.
   * The board is symmetrical, so it is enough to test one cell of a pair.
   */
  const place = (kind, pairs, fits) => {
    for (let placed = 0; placed < pairs; placed += 1) {
      const spots = [];
      for (let i = 0; i <= last; i += 1) {
        if (terrain[i] === TERRAIN.NORMAL && i !== last - i && fits(i)) spots.push(i);
      }
      if (!spots.length) return false;
      const i = spots[Math.floor(random() * spots.length)];
      terrain[i] = terrain[last - i] = kind;
    }
    return true;
  };

  // Blocked cells form short walls, never lumps, and stay clear of the bases.
  const wallFits = (i) =>
    steps(i, 0) > 3 &&
    steps(i, last) > 3 &&
    count((k) => terrain[k] === TERRAIN.BLOCKED && touching(i, k)) <= 1;
  if (!place(TERRAIN.BLOCKED, Math.round(size * size * 0.05), wallFits)) return null;

  const fromBlue = walk(map, 0);
  const fromRed = walk(map, last);
  if (!roomy(map, fromBlue)) return null;

  const apart = (i, gap) =>
    steps(i, last - i) >= gap &&
    count((k) => (terrain[k] === TERRAIN.RESOURCE || terrain[k] === TERRAIN.FORTRESS) && steps(i, k) < gap) === 0;
  const home = (near, far) => (i) => fromBlue[i] >= near && fromBlue[i] <= far && apart(i, 3);
  const contested = (i) => Math.abs(fromBlue[i] - fromRed[i]) <= 4 && apart(i, 3);
  const placed =
    place(TERRAIN.RESOURCE, 1, home(3, 5)) &&
    place(TERRAIN.RESOURCE, 1, home(6, 8)) &&
    place(TERRAIN.RESOURCE, size >= 12 ? 2 : 1, contested) &&
    place(TERRAIN.FORTRESS, size >= 14 ? 3 : 2, (i) => steps(i, 0) > 4 && steps(i, last) > 4 && apart(i, 2));
  return placed ? map : null;
}

/** Steps from `start` to every cell over playable ground, going around `without`. */
function walk({ width, terrain }, start, without = -1) {
  const dist = new Array(terrain.length).fill(Infinity);
  dist[start] = 0;
  const queue = [start];
  for (const i of queue) {
    const x = i % width;
    for (const n of [i - width, x < width - 1 ? i + 1 : -1, i + width, x > 0 ? i - 1 : -1]) {
      if (n < 0 || n >= terrain.length || n === without) continue;
      if (terrain[n] === TERRAIN.BLOCKED || dist[n] !== Infinity) continue;
      dist[n] = dist[i] + 1;
      queue.push(n);
    }
  }
  return dist;
}

/** No dead ends, and no single cell that shuts part of the board off when it is held. */
function roomy(map, fromBlue) {
  const playable = fromBlue.filter((d) => d !== Infinity).length;
  return map.terrain.every((t, i) => {
    if (t === TERRAIN.BLOCKED || t === TERRAIN.BASE) return true;
    return walk(map, 0, i).filter((d) => d !== Infinity).length === playable - 1;
  });
}
