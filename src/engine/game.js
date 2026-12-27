import { ACTION, BLUE, COST, DRAW, NEUTRAL, RED, RULES, TERRAIN, opponentOf } from './constants.js';
import { capacityOf, incomeOf, neighbours, refreshDerived, summarise } from './board.js';
import { MAPS, parseRows } from './maps.js';
import { RANDOM_MAP_ID, RANDOM_SIZES, generateMap } from './generator.js';

/**
 * @typedef {Object} MatchOptions
 * @property {string} mapId        Id of an entry in MAPS, or 'random'.
 * @property {number} [seed]       Random map only: 32-bit unsigned seed.
 * @property {number} [size]       Random map only: one of RANDOM_SIZES.
 * @property {number} [roundLimit] 0 for none. Otherwise most territory wins after that many rounds.
 * @property {number} [turnLimit]  Seconds per turn, 0 for no limit. The engine has no clock: whoever
 *                                 runs the match ends the turn when the time is up.
 *
 * @typedef {{type: string, index?: number}} Action
 *
 * @typedef {Object} GameState     Plain JSON. Treat it as read-only.
 * @property {MatchOptions} options
 * @property {number} width
 * @property {number} height
 * @property {import('./board.js').Cell[]} cells  Row by row: index = y * width + x.
 * @property {[null, number, number]} bases       Base cell index by player.
 * @property {[null, number, number]} resources   Energy resources by player.
 * @property {1|2} first           Who moved first.
 * @property {1|2} current         Whose turn it is.
 * @property {number} turn         Counts single player turns, from 1.
 * @property {number} round        Counts pairs of turns, from 1.
 * @property {number} ap           Action points left this turn.
 * @property {null|{winner: 1|2|3, reason: 'base'|'resign'|'limit'}} result  Winner 3 is a draw.
 * @property {Array<null|{captured:number, explosions:number, longestChain:number}>} stats
 */

/** Checks untrusted options. Returns clean options, or null if they are invalid. */
export function cleanOptions(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const roundLimit = raw.roundLimit ?? 0;
  if (!Number.isInteger(roundLimit) || roundLimit < 0 || roundLimit > 999) return null;
  const turnLimit = raw.turnLimit ?? 0;
  if (!Number.isInteger(turnLimit)) return null;
  if (turnLimit !== 0 && (turnLimit < RULES.MIN_TURN_LIMIT || turnLimit > RULES.MAX_TURN_LIMIT)) return null;
  if (raw.mapId === RANDOM_MAP_ID) {
    const { seed, size = 12 } = raw;
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
    if (!RANDOM_SIZES.includes(size)) return null;
    return { mapId: RANDOM_MAP_ID, seed, size, roundLimit, turnLimit };
  }
  if (!MAPS.some((m) => m.id === raw.mapId)) return null;
  return { mapId: raw.mapId, roundLimit, turnLimit };
}

/** The terrain that a set of options produces. Also useful for map thumbnails. */
export function mapFor(options) {
  if (options.mapId === RANDOM_MAP_ID) return generateMap(options.seed, options.size);
  return parseRows(MAPS.find((m) => m.id === options.mapId).rows);
}

/** @returns {GameState} */
export function createGame(rawOptions, first = BLUE) {
  const options = cleanOptions(rawOptions);
  if (!options) throw new Error('Invalid match options');
  if (first !== BLUE && first !== RED) throw new Error('Invalid starting player');
  const { width, height, terrain } = mapFor(options);
  const last = terrain.length - 1;
  const cells = terrain.map((t, i) => ({
    x: i % width,
    y: Math.floor(i / width),
    terrain: t,
    owner: NEUTRAL,
    energy: 0,
    fort: 0,
    capacity: 0,
    production: 0,
    supplied: false,
  }));
  // A corner has two orthogonal neighbours, so the third starting cell is the diagonal one.
  for (const offset of [1, width, width + 1]) {
    Object.assign(cells[offset], { owner: BLUE, energy: 1 });
    Object.assign(cells[last - offset], { owner: RED, energy: 1 });
  }
  const base = { energy: RULES.BASE_START_ENERGY, fort: RULES.BASE_START_FORT };
  Object.assign(cells[0], base, { owner: BLUE });
  Object.assign(cells[last], base, { owner: RED });

  const stats = () => ({ captured: 0, explosions: 0, longestChain: 0 });
  const state = {
    options,
    width,
    height,
    cells,
    bases: [null, 0, last],
    resources: [null, RULES.START_RESOURCES, RULES.START_RESOURCES],
    first,
    current: first,
    turn: 1,
    round: 1,
    ap: RULES.AP_PER_TURN,
    result: null,
    stats: [null, stats(), stats()],
  };
  refreshDerived(state);
  return state;
}

/**
 * Why `player` cannot take `action` now, or null when it is legal.
 * @returns {null|{code: string, message: string}}
 */
export function whyIllegal(state, action, player = state.current) {
  const no = (code, message) => ({ code, message });
  const type = action?.type;
  if (typeof type !== 'string' || !Object.hasOwn(COST, type)) return no('unknown', 'Unknown action.');
  if (state.result) return no('over', 'The match is over.');
  if (player !== BLUE && player !== RED) return no('turn', 'It is not your turn.');
  if (type === ACTION.RESIGN) return null;
  if (player !== state.current) return no('turn', 'It is not your turn.');
  if (type === ACTION.END) return null;

  const { index } = action;
  if (!Number.isInteger(index) || index < 0 || index >= state.cells.length) {
    return no('cell', 'Choose a cell on the board.');
  }
  const cell = state.cells[index];
  if (cell.terrain === TERRAIN.BLOCKED) return no('blocked', 'Blocked cells cannot be used.');

  const linked = () =>
    neighbours(state, index).some((n) => state.cells[n].owner === player && state.cells[n].supplied);
  if (type === ACTION.EXPAND) {
    if (cell.owner !== NEUTRAL) return no('target', 'Expand only into neutral cells.');
    if (!linked()) return no('supply', 'Expand from a cell that is linked to your base.');
  } else if (type === ACTION.ATTACK) {
    if (cell.owner !== opponentOf(player)) return no('target', 'Attack only enemy cells.');
    if (cell.terrain === TERRAIN.BASE) return no('base', 'A base can only be captured by an explosion.');
    if (!linked()) return no('supply', 'Attack from a cell that is linked to your base.');
  } else {
    if (cell.owner !== player) return no('target', 'Choose one of your own cells.');
    if (type === ACTION.FORTIFY && cell.fort >= RULES.MAX_FORT) {
      return no('max', 'This cell is already fully fortified.');
    }
  }
  const { ap, res } = COST[type];
  if (state.ap < ap) return no('ap', `Needs ${ap} action point${ap > 1 ? 's' : ''}.`);
  if (state.resources[player] < res) return no('res', `Needs ${res} energy resource${res > 1 ? 's' : ''}.`);
  return null;
}

/** Cells on which the current player can use an action type right now. */
export function legalTargets(state, type) {
  const out = [];
  state.cells.forEach((_, index) => {
    if (!whyIllegal(state, { type, index })) out.push(index);
  });
  return out;
}

/** True when the current player can do something besides end the turn. */
export function hasMoves(state) {
  return [ACTION.EXPAND, ACTION.CHARGE, ACTION.FORTIFY, ACTION.ATTACK].some(
    (type) => legalTargets(state, type).length > 0,
  );
}

/**
 * Plays an action. Pure: the given state is never changed, so this also serves
 * as the forecast of a move.
 *
 * Events describe what happened, in order, for animation (see docs/ARCHITECTURE.md).
 * @returns {{ok: true, state: GameState, events: object[]} | {ok: false, code: string, message: string}}
 */
export function applyAction(state, action, player = state.current) {
  const problem = whyIllegal(state, action, player);
  if (problem) return { ok: false, ...problem };

  const next = copyState(state);
  const events = [];
  const { type, index } = action;

  if (type === ACTION.RESIGN) {
    finish(next, events, opponentOf(player), 'resign');
    return { ok: true, state: next, events };
  }
  if (type === ACTION.END) {
    endTurn(next, events);
    return { ok: true, state: next, events };
  }

  next.ap -= COST[type].ap;
  next.resources[player] -= COST[type].res;
  const cell = next.cells[index];

  if (type === ACTION.EXPAND) {
    cell.owner = player;
    cell.energy = 1;
    next.stats[player].captured += 1;
    events.push({ t: 'expand', index, player });
  } else if (type === ACTION.CHARGE) {
    cell.energy += 1;
    events.push({ t: 'charge', index, player, energy: cell.energy });
    react(next, index, events);
  } else if (type === ACTION.FORTIFY) {
    cell.fort += 1;
    events.push({ t: 'fortify', index, player, fort: cell.fort, capacity: cell.capacity + 1 });
  } else {
    attack(next, index, player, events);
  }

  const before = next.cells.map((c) => c.supplied);
  refreshDerived(next);
  const cut = [];
  const linked = [];
  next.cells.forEach((c, i) => {
    if (c.owner !== state.cells[i].owner) return;
    if (before[i] && !c.supplied) cut.push(i);
    if (!before[i] && c.supplied) linked.push(i);
  });
  if (cut.length || linked.length) events.push({ t: 'supply', cut, linked });

  const enemy = opponentOf(player);
  if (next.cells[next.bases[enemy]].owner === player) finish(next, events, player, 'base');
  return { ok: true, state: next, events };
}

/** Several times faster than structuredClone, which matters when a program searches moves. */
function copyState(state) {
  return {
    ...state,
    options: { ...state.options },
    cells: state.cells.map((cell) => ({ ...cell })),
    bases: [...state.bases],
    resources: [...state.resources],
    result: state.result && { ...state.result },
    stats: state.stats.map((s) => s && { ...s }),
  };
}

function attack(state, index, player, events) {
  const cell = state.cells[index];
  const from = neighbours(state, index).find(
    (n) => state.cells[n].owner === player && state.cells[n].supplied,
  );
  cell.energy = Math.max(0, cell.energy - 1);
  const captured = cell.energy === 0;
  if (captured) {
    cell.owner = player;
    cell.energy = 1;
    cell.fort = 0;
    state.stats[player].captured += 1;
  }
  events.push({ t: 'attack', index, from, player, captured, energy: cell.energy });
}

/**
 * Resolves a chain reaction. Cells explode first in, first out, and each one
 * feeds its neighbours in the order north, east, south, west.
 *
 * Energy never grows here, and every cell of a connected map would have to
 * explode again and again in an endless chain, bases included. A base burns more
 * energy than it passes on, so the chain always runs dry.
 *
 * The order shapes the animation but not the outcome: a captured cell has lost its
 * fort before it can explode, so each cell has one fixed capacity during a chain,
 * and then every order leads to the same board. Neither side gains from it.
 */
function react(state, start, events) {
  const { cells } = state;
  const capacity = (i) => capacityOf(state, i);
  const queue = [];
  const queued = new Set();
  const enqueue = (index, wave) => {
    if (queued.has(index) || cells[index].energy < capacity(index)) return;
    queued.add(index);
    queue.push({ index, wave });
  };

  enqueue(start, 0);
  let explosions = 0;
  for (let head = 0; head < queue.length && explosions < RULES.MAX_EXPLOSIONS; head += 1) {
    const { index, wave } = queue[head];
    queued.delete(index);
    const source = cells[index];
    const player = source.owner;
    source.energy -= capacity(index);
    explosions += 1;

    const event = { t: 'explode', index, wave, player, energy: source.energy, to: [] };
    events.push(event);
    let baseTaken = false;
    for (const n of neighbours(state, index)) {
      const cell = cells[n];
      const from = cell.owner;
      if (from !== player) {
        cell.owner = player;
        cell.fort = 0;
        state.stats[player].captured += 1;
        baseTaken ||= cell.terrain === TERRAIN.BASE;
      }
      cell.energy += 1;
      event.to.push({ index: n, energy: cell.energy, from, capacity: capacity(n) });
      enqueue(n, wave + 1);
    }
    enqueue(index, wave + 1);
    if (baseTaken) break;
  }

  const stats = state.stats[cells[start].owner];
  stats.explosions += explosions;
  stats.longestChain = Math.max(stats.longestChain, explosions);
}

function endTurn(state, events) {
  const { roundLimit } = state.options;
  if (roundLimit && state.turn >= roundLimit * 2) {
    const blue = summarise(state, BLUE);
    const red = summarise(state, RED);
    const lead = blue.supplied - red.supplied || blue.energy - red.energy;
    finish(state, events, lead > 0 ? BLUE : lead < 0 ? RED : DRAW, 'limit');
    return;
  }
  state.current = opponentOf(state.current);
  state.turn += 1;
  state.round = Math.ceil(state.turn / 2);
  state.ap = RULES.AP_PER_TURN;
  // The match opens without income for the first player. The second player is paid from their first turn.
  const income = incomeOf(state, state.current) + (state.turn === 2 ? RULES.SECOND_PLAYER_BONUS : 0);
  state.resources[state.current] += income;
  events.push({ t: 'turn', player: state.current, turn: state.turn, round: state.round, income });
}

function finish(state, events, winner, reason) {
  state.result = { winner, reason };
  events.push({ t: 'over', winner, reason });
}
