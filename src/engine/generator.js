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

/** Builds a fair random map: one half is drawn, the other is its 180 degree turn. */
export function generateMap(seed, size = 12) {
  const random = seededRandom(seed);
  for (;;) {
    const map = drawMap(random, size);
    if (mapProblems(map).length === 0) return map;
  }
}

function drawMap(random, size) {
  const count = size * size;
  const last = count - 1;
  const terrain = new Array(count).fill(TERRAIN.NORMAL);
  terrain[0] = terrain[last] = TERRAIN.BASE;
  const place = (kind, pairs) => {
    while (pairs > 0) {
      const i = Math.floor(random() * count);
      const nearHome = (k) => (k % size) + Math.floor(k / size) <= 2;
      if (terrain[i] !== TERRAIN.NORMAL || i === last - i || nearHome(i) || nearHome(last - i)) continue;
      terrain[i] = terrain[last - i] = kind;
      pairs -= 1;
    }
  };
  place(TERRAIN.BLOCKED, Math.round(count * 0.045));
  place(TERRAIN.RESOURCE, Math.round(count * 0.028));
  place(TERRAIN.FORTRESS, Math.round(count * 0.014));
  return { width: size, height: size, terrain };
}
