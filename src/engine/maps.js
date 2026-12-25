import { TERRAIN } from './constants.js';

/**
 * Hand-made maps. Every map is unchanged by a 180 degree turn, so both players
 * see the same board from their own corner.
 *
 *   .  normal    R  resource    F  fortress    #  blocked
 *   A  Blue's base (top-left)   B  Red's base (bottom-right)
 */
export const MAPS = [
  {
    id: 'crossroads',
    name: 'Crossroads',
    blurb: 'Open ground on every side and a rich junction in the middle. The best place to start.',
    rows: [
      'A...........',
      '...R......R.',
      '............',
      '............',
      '....#..#....',
      '....R.F..R..',
      '..R..F.R....',
      '....#..#....',
      '............',
      '............',
      '.R......R...',
      '...........B',
    ],
  },
  {
    id: 'ford',
    name: 'The Fords',
    blurb: 'A river cuts the board from corner to corner. Whoever holds the crossings decides where the fighting happens.',
    rows: [
      'A..........#',
      '...R......#.',
      '.........F..',
      '........#...',
      '.......#....',
      '......R...R.',
      '.R...R......',
      '....#.......',
      '...#........',
      '..F.........',
      '.#......R...',
      '#..........B',
    ],
  },
  {
    id: 'switchback',
    name: 'Switchback',
    blurb: 'Two long walls fold the road into an S. The fortress gates are the short cut, if you can hold one.',
    rows: [
      'A......R....',
      '............',
      '..R.........',
      '.##F####....',
      '.........R..',
      '.....R......',
      '......R.....',
      '..R.........',
      '....####F##.',
      '.........R..',
      '............',
      '....R......B',
    ],
  },
  {
    id: 'oldtown',
    name: 'Old Town',
    blurb: 'Narrow streets between solid blocks. Cells here burst after very little energy, so chains run far.',
    rows: [
      'A.........R.',
      '....#.#..#..',
      '..#....R....',
      '...R#.#.#.#.',
      '.#..........',
      '...#R.#..#F.',
      '.F#..#.R#...',
      '..........#.',
      '.#.#.#.#R...',
      '....R....#..',
      '..#..#.#....',
      '.R.........B',
    ],
  },
  {
    id: 'quarry',
    name: 'The Quarry',
    blurb: 'Thin pickings at home and a rich pit in the middle. Get in early and stay in.',
    rows: [
      'A...........',
      '............',
      '...R....#...',
      '....#F.#....',
      '...#.R.R....',
      '.....R#.F...',
      '...F.#R.....',
      '....R.R.#...',
      '....#.F#....',
      '...#....R...',
      '............',
      '...........B',
    ],
  },
  {
    id: 'bastions',
    name: 'Bastions',
    blurb: 'Each base sits behind its own wall. Break out through the gates before the enemy seals them.',
    rows: [
      'A....#.....R',
      '..R..#......',
      '.....F......',
      '....#..R....',
      '##F#........',
      '......#...R.',
      '.R...#......',
      '........#F##',
      '....R..#....',
      '......F.....',
      '......#..R..',
      'R.....#....B',
    ],
  },
];

const GLYPHS = {
  '.': TERRAIN.NORMAL,
  R: TERRAIN.RESOURCE,
  F: TERRAIN.FORTRESS,
  '#': TERRAIN.BLOCKED,
  A: TERRAIN.BASE,
  B: TERRAIN.BASE,
};

/** Turns ASCII rows into `{ width, height, terrain[] }`. */
export function parseRows(rows) {
  const height = rows.length;
  const width = rows[0].length;
  const terrain = [];
  for (const row of rows) {
    if (row.length !== width) throw new Error('Map rows differ in length');
    for (const ch of row) {
      if (!(ch in GLYPHS)) throw new Error(`Unknown map glyph "${ch}"`);
      terrain.push(GLYPHS[ch]);
    }
  }
  return { width, height, terrain };
}

/** Lists everything that makes a map unfair or unplayable. Empty when it is fine. */
export function mapProblems({ width, height, terrain }) {
  const problems = [];
  const last = terrain.length - 1;
  if (width < 6 || height < 6) problems.push('smaller than 6 by 6');
  if (terrain.length !== width * height) problems.push('wrong cell count');
  if (terrain.some((t, i) => t !== terrain[last - i])) problems.push('not symmetrical');
  const bases = terrain.flatMap((t, i) => (t === TERRAIN.BASE ? [i] : []));
  if (bases.length !== 2 || bases[0] !== 0 || bases[1] !== last) {
    problems.push('bases are not in opposite corners');
  }
  for (const i of [1, width, width + 1]) {
    if (terrain[i] !== TERRAIN.NORMAL) problems.push(`starting cell ${i} is not normal terrain`);
  }
  const open = (i) => terrain[i] !== TERRAIN.BLOCKED;
  const seen = new Set([0]);
  for (const i of seen) {
    const x = i % width;
    if (i >= width && open(i - width)) seen.add(i - width);
    if (x < width - 1 && open(i + 1)) seen.add(i + 1);
    if (i + width <= last && open(i + width)) seen.add(i + width);
    if (x > 0 && open(i - 1)) seen.add(i - 1);
  }
  if (seen.size !== terrain.filter((t) => t !== TERRAIN.BLOCKED).length) {
    problems.push('some playable cells cannot be reached');
  }
  return problems;
}
