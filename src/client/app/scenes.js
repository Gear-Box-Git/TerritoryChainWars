import { BLUE, RED, RULES, TERRAIN, refreshDerived } from '../../engine/index.js';

const TERRAINS = { B: TERRAIN.BASE, R: TERRAIN.RESOURCE, F: TERRAIN.FORTRESS, '#': TERRAIN.BLOCKED };

/**
 * Builds a small engine state for the rules and the tutorial. Cells are written
 * row by row: terrain letter (B, R, F or #, none for open ground), then `b` or `r`
 * for the owner with the energy, then a `+` for each fortification level.
 *
 *     scene(`Bb3++  b1  .
 *            b1     R   Fr2+`)
 */
export function scene(text, { ap = RULES.AP_PER_TURN, resources = RULES.START_RESOURCES } = {}) {
  const rows = text.trim().split('\n').map((row) => row.trim().split(/\s+/));
  const width = rows[0].length;
  const cells = rows.flat().map((token, i) => {
    const [, terrain, owner, energy, fort] = /^([BRF#])?\.?(?:([br])(\d+))?(\+*)$/.exec(token);
    return {
      x: i % width,
      y: Math.floor(i / width),
      terrain: TERRAINS[terrain] ?? TERRAIN.NORMAL,
      owner: { b: BLUE, r: RED }[owner] ?? 0,
      energy: Number(energy ?? 0),
      fort: fort.length,
      capacity: 0,
      production: 0,
      supplied: false,
    };
  });
  // A picture without a base counts supply from the player's first cell.
  const home = (player) => {
    const own = (c) => c.owner === player;
    const base = cells.findIndex((c) => own(c) && c.terrain === TERRAIN.BASE);
    return Math.max(0, base === -1 ? cells.findIndex(own) : base);
  };
  const stats = () => ({ captured: 0, explosions: 0, longestChain: 0 });
  const state = {
    options: { mapId: 'crossroads', roundLimit: 0 },
    width,
    height: rows.length,
    cells,
    bases: [null, home(BLUE), home(RED)],
    resources: [null, resources, resources],
    first: BLUE,
    current: BLUE,
    turn: 3,
    round: 2,
    ap,
    result: null,
    stats: [null, stats(), stats()],
  };
  refreshDerived(state);
  return state;
}
