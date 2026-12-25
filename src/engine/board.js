import { BLUE, RED, RULES, TERRAIN } from './constants.js';

/**
 * @typedef {Object} Cell
 * @property {number} x
 * @property {number} y
 * @property {'normal'|'resource'|'fortress'|'blocked'|'base'} terrain
 * @property {0|1|2} owner
 * @property {number} energy
 * @property {number} fort       Fortification level, 0 to 2.
 * @property {number} capacity   Critical capacity (derived; 0 for blocked cells).
 * @property {number} production Resources per turn while owned and supplied (derived).
 * @property {boolean} supplied  Linked to its owner's base (derived).
 */

/**
 * Indices of the playable cells orthogonally adjacent to `index`, always in the
 * order north, east, south, west. Chain reactions depend on that order.
 */
export function neighbours({ width, height, cells }, index) {
  const { x, y, terrain } = cells[index];
  const out = [];
  if (terrain === TERRAIN.BLOCKED) return out;
  const add = (n) => {
    if (cells[n].terrain !== TERRAIN.BLOCKED) out.push(n);
  };
  if (y > 0) add(index - width);
  if (x < width - 1) add(index + 1);
  if (y < height - 1) add(index + width);
  if (x > 0) add(index - 1);
  return out;
}

/** `neighbours(...).length` without building the list; capacities are needed constantly. */
function countNeighbours({ width, height, cells }, index) {
  const { x, y } = cells[index];
  const open = (n) => (cells[n].terrain === TERRAIN.BLOCKED ? 0 : 1);
  return (
    (y > 0 ? open(index - width) : 0) +
    (x < width - 1 ? open(index + 1) : 0) +
    (y < height - 1 ? open(index + width) : 0) +
    (x > 0 ? open(index - 1) : 0)
  );
}

export function capacityOf(state, index) {
  const cell = state.cells[index];
  if (cell.terrain === TERRAIN.BLOCKED) return 0;
  if (cell.terrain === TERRAIN.BASE) return RULES.BASE_CAPACITY;
  const base = Math.max(RULES.MIN_CAPACITY, countNeighbours(state, index));
  return base + cell.fort + (cell.terrain === TERRAIN.FORTRESS ? 1 : 0);
}

/** Set of the cell indices that `player` has linked to their own base. */
export function suppliedCells(state, player) {
  const start = state.bases[player];
  const seen = new Set();
  if (state.cells[start].owner !== player) return seen;
  seen.add(start);
  for (const index of seen) {
    for (const n of neighbours(state, index)) {
      if (state.cells[n].owner === player) seen.add(n);
    }
  }
  return seen;
}

/** Recomputes capacity, production and supply for every cell, in place. */
export function refreshDerived(state) {
  const { cells, bases } = state;
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    cell.capacity = capacityOf(state, i);
    cell.production = RULES.PRODUCTION[cell.terrain];
    cell.supplied = false;
  }
  for (const player of [BLUE, RED]) {
    for (const i of suppliedCells(state, player)) cells[i].supplied = true;
  }
}

/** Resources `player` will receive at the start of their next turn. */
export function incomeOf(state, player) {
  let total = 0;
  for (const cell of state.cells) {
    if (cell.owner === player && cell.supplied) total += cell.production;
  }
  return total;
}

/** @returns {{cells:number, supplied:number, energy:number, nodes:number, income:number}} */
export function summarise(state, player) {
  const out = { cells: 0, supplied: 0, energy: 0, nodes: 0, income: incomeOf(state, player) };
  for (const cell of state.cells) {
    if (cell.owner !== player) continue;
    out.cells += 1;
    out.energy += cell.energy;
    if (cell.supplied) out.supplied += 1;
    if (cell.supplied && cell.terrain === TERRAIN.RESOURCE) out.nodes += 1;
  }
  return out;
}
