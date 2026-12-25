import { TERRAIN } from '../../engine/index.js';

/** Beyond this many beads a tile shows a number instead of more beads. */
const MOST_BEADS = 12;

/**
 * Where the beads and empty sockets of a tile go, in cell sizes from the tile
 * centre. They form a ring that fills clockwise from the top. Terrain with an
 * emblem has a wider ring, to leave the middle free.
 * @returns {{ places: Array<{x: number, y: number}>, radius: number }}
 */
export function beadRing(terrain, slots) {
  const count = Math.min(MOST_BEADS, slots);
  const emblem = terrain !== TERRAIN.NORMAL;
  let ring = emblem ? 0.28 : [0, 0, 0.155, 0.175, 0.195, 0.21, 0.225, 0.24][count] ?? 0.27;
  if (count === 1 && !emblem) ring = 0;
  const spacing = ring * Math.sin(Math.PI / Math.max(2, count));
  const radius = Math.min(emblem ? (count > 6 ? 0.09 : 0.1) : 0.118, spacing * 0.88 || 0.118);
  const places = Array.from({ length: count }, (_, i) => {
    const angle = (i * Math.PI * 2) / count - Math.PI / 2;
    return { x: Math.cos(angle) * ring, y: Math.sin(angle) * ring };
  });
  // A triangle looks centred a little lower than its circle.
  if (count === 3) for (const place of places) place.y += 0.03;
  return { places, radius };
}

/** One more orb would make this tile explode. */
export const isCritical = (cell) => cell.owner !== 0 && cell.energy >= cell.capacity - 1;
