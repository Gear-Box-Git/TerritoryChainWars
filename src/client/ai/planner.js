import { RULES, TERRAIN, applyAction, incomeOf, neighbours, opponentOf, whyIllegal } from '../../engine/index.js';

/**
 * The thinking behind the computer opponent (see levels.js) and the bots of
 * tools/sim.js. It sees only what a player sees and uses the same `applyAction`
 * forecast as the game.
 *
 * The searches are generators that yield often, so that a page can think in short
 * slices and stay responsive. `finish` runs one to its end at once.
 */

/** Found by letting random variations play each other on every map and keeping the winners. */
export const WEIGHTS = {
  cell: 0.3,
  stranded: 0.95,
  energy: 0.57,
  fort: 0.3,
  income: 17.7,
  spare: 3.6,
  scout: 1.1,
  saved: 0.14,
  reach: 5.4,
  loaded: 1.75,
};

const END = Object.freeze({ type: 'end' });

/** Rounds before a round limit in which held ground starts to count for its own sake. */
const FINAL_ROUNDS = 5;
const FINAL_CELL = 4;

/** Runs a search to its end and returns its result. */
export function finish(search) {
  for (;;) {
    const { done, value } = search.next();
    if (done) return value;
  }
}

/** Steps to each cell from `start` over playable ground, for one board. */
function distances(state, start) {
  const dist = new Array(state.cells.length).fill(Infinity);
  dist[start] = 0;
  const queue = [start];
  for (const i of queue) {
    for (const n of neighbours(state, i)) {
      if (dist[n] === Infinity) {
        dist[n] = dist[i] + 1;
        queue.push(n);
      }
    }
  }
  return dist;
}

const boards = new Map();
function boardInfo(state) {
  const { mapId, seed, size } = state.options;
  const key = `${mapId}/${seed}/${size}`;
  if (!boards.has(key)) {
    boards.set(key, {
      near: state.cells.map((_, i) => neighbours(state, i)),
      nodes: state.cells.flatMap((c, index) =>
        c.terrain === TERRAIN.RESOURCE ? [{ index, steps: distances(state, index) }] : [],
      ),
      toBase: [null, distances(state, state.bases[1]), distances(state, state.bases[2])],
    });
  }
  return boards.get(key);
}

function side(state, player, w, info) {
  const toEnemy = info.toBase[opponentOf(player)];
  const { roundLimit } = state.options;
  const ground = w.cell + (roundLimit && roundLimit - state.round < FINAL_ROUNDS ? FINAL_CELL : 0);
  let value = 0;
  for (let i = 0; i < state.cells.length; i += 1) {
    const c = state.cells[i];
    if (c.owner !== player) continue;
    value += c.supplied ? ground : w.stranded;
    if (c.terrain === TERRAIN.BASE) continue;
    value += w.energy * Math.min(c.energy, c.capacity - 1) + w.fort * c.fort * (c.supplied ? 1 : 0);
    // Pressure: ground and energy close to the enemy base are worth more.
    if (c.supplied) value += (w.reach * (1 + 0.5 * c.energy)) / (toEnemy[i] + 1);
    if (c.energy === c.capacity - 1) {
      for (const n of info.near[i]) if (state.cells[n].owner === opponentOf(player)) value += w.loaded;
    }
  }
  // Every action costs as many resources as action points, so income beyond the
  // points of a turn is only a reserve against losses.
  const income = incomeOf(state, player);
  value += w.income * Math.min(income, RULES.AP_PER_TURN) + w.spare * Math.max(0, income - RULES.AP_PER_TURN);
  for (const node of info.nodes) {
    if (state.cells[node.index].owner === player) continue;
    let steps = Infinity;
    for (let i = 0; i < state.cells.length; i += 1) {
      const c = state.cells[i];
      if (c.owner === player && c.supplied && node.steps[i] < steps) steps = node.steps[i];
    }
    value += (income < RULES.AP_PER_TURN ? w.scout : w.scout / 4) / (steps + 1);
  }
  const saved = state.resources[player];
  value += w.saved * Math.min(saved, 6) + 0.1 * Math.max(0, saved - 6);
  return value;
}

export function evaluate(state, player, w = WEIGHTS) {
  if (state.result) {
    if (state.result.winner === player) return 1e6;
    return state.result.winner === 3 ? 0 : -1e6;
  }
  const info = boardInfo(state);
  return side(state, player, w, info) - side(state, opponentOf(player), w, info);
}

/** Moves worth thinking about: everything at the front, and only ripe cells behind it. */
function candidates(state, info) {
  const player = state.current;
  const enemy = opponentOf(player);
  const { cells, ap } = state;
  const res = state.resources[player];
  const out = [];
  if (ap < 1 || res < 1) return out;
  const front = new Uint8Array(cells.length);
  cells.forEach((c, i) => {
    if (c.owner !== enemy) return;
    for (const a of info.near[i]) {
      front[a] = 3;
      for (const b of info.near[a]) front[b] = Math.max(front[b], 2);
    }
  });
  for (let index = 0; index < cells.length; index += 1) {
    const c = cells[index];
    if (c.terrain === TERRAIN.BLOCKED) continue;
    const add = (type) => {
      if (!whyIllegal(state, { type, index })) out.push({ type, index });
    };
    if (c.owner === 0) add('expand');
    else if (c.owner === enemy) add('attack');
    else {
      if (front[index] || c.energy + ap >= c.capacity) add('charge');
      if (front[index] === 3) add('fortify');
    }
  }
  return out;
}

function hash(state, h = state.resources[state.current] * 31 + state.ap) {
  for (const c of state.cells) h = (Math.imul(h, 1000003) ^ (c.owner + 3 * c.energy + 97 * c.fort)) | 0;
  return h;
}

/** Best whole turns for the side to move: [{ actions, state, value }], best first. */
export function* planTurns(state, { width, keep, weights = WEIGHTS, noise = () => 0 }) {
  const me = state.current;
  const info = boardInfo(state);
  const finals = [];
  const seen = new Set();
  let beam = [{ actions: [], state, value: evaluate(state, me, weights) }];
  while (beam.length) {
    const grown = [];
    for (const node of beam) {
      finals.push(node);
      yield;
      for (const action of candidates(node.state, info)) {
        const next = applyAction(node.state, action).state;
        const actions = [...node.actions, action];
        if (next.result) return [{ actions, state: next, value: 1e6 }];
        const key = hash(next);
        if (seen.has(key)) continue;
        seen.add(key);
        grown.push({ actions, state: next, value: evaluate(next, me, weights) + noise() });
      }
    }
    grown.sort((a, b) => b.value - a.value);
    // A win needs preparation inside the turn, so always look down lines that load
    // an explosion next to the enemy, not only at the ones that look best halfway.
    beam = grown.slice(0, width);
    finals.push(...grown.slice(width, width + 4));
  }
  finals.sort((a, b) => b.value - a.value);
  return finals.slice(0, keep);
}

/** Takes the best-looking action, one at a time. */
export function greedyMind({ weights = WEIGHTS, noise } = {}) {
  return function* think(state) {
    return (yield* planTurns(state, { width: 1, keep: 1, weights, noise }))[0].actions;
  };
}

/** What bringing back an earlier position costs, for each time it was reached before. */
const REPEAT_COST = 6;

/**
 * Plans whole turns, then checks each good plan against the enemy's best answer.
 * It remembers the positions it has left behind and grows tired of them, as
 * people do. Without that, two bots can trade the same cell for ever.
 */
export function plannerMind({ width = 6, keep = 8, reply = 2, weights = WEIGHTS, noise } = {}) {
  const left = new Map();
  return function* think(state) {
    const plans = yield* planTurns(state, { width, keep, weights, noise });
    if (plans[0].state.result) return plans[0].actions;
    let best = null;
    for (const plan of plans) {
      const passed = applyAction(plan.state, END).state;
      let score;
      if (passed.result) score = evaluate(passed, state.current, weights);
      else {
        const [answer] = yield* planTurns(passed, { width: reply, keep: 1, weights });
        score = -answer.value;
      }
      score -= REPEAT_COST * (left.get(hash(plan.state, 0)) ?? 0);
      if (!best || score > best.score) best = { score, plan };
    }
    const reached = hash(best.plan.state, 0);
    left.set(reached, (left.get(reached) ?? 0) + 1);
    return best.plan.actions;
  };
}

/** The planner with a wider search: several times slower and clearly stronger. */
export const wideMind = (options) => plannerMind({ width: 16, keep: 24, reply: 5, ...options });
