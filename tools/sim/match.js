import { applyAction, createGame, opponentOf, seededRandom, summarise } from '../../src/engine/index.js';
import { BOTS } from './bots.js';

/** Plays one match and returns what the report needs. Same arguments, same match. */
export function playMatch({ options, seed, bots = ['planner', 'planner'], botOptions = [{}, {}], maxRounds = 80, openingNoise = 1.5, first = 1 }) {
  const random = seededRandom(seed);
  let state = createGame(options, first);
  // Random taste, stronger in the opening, so that repeated matches differ.
  const noise = () => (random() - 0.5) * (state.round <= 4 ? openingNoise * 2 : openingNoise * 0.5);
  const players = [null, ...bots.map((name, i) => BOTS[name]({ noise, random, ...botOptions[i] }))];
  const mix = { expand: 0, charge: 0, fortify: 0, attack: 0, wastedAp: 0 };
  const lead = [];
  const unspent = [];
  let starved = 0;
  let explosions = 0;
  let biggest = 0;
  while (!state.result && state.round <= maxRounds) {
    for (const action of players[state.current](state)) {
      const step = applyAction(state, action);
      if (!step.ok) throw new Error(`Bot played an illegal move: ${step.message}`);
      mix[action.type] += 1;
      const chain = step.events.filter((e) => e.t === 'explode').length;
      explosions += chain;
      biggest = Math.max(biggest, chain);
      state = step.state;
      if (state.result) break;
    }
    if (state.result) break;
    mix.wastedAp += state.ap;
    if (state.ap && !state.resources[state.current]) starved += 1;
    unspent.push(state.resources[state.current]);
    if (state.current !== first) {
      const a = summarise(state, first);
      const b = summarise(state, opponentOf(first));
      lead.push((a.supplied - b.supplied) / Math.max(1, a.supplied + b.supplied));
    }
    state = applyAction(state, { type: 'end' }).state;
  }
  const winner = state.result?.winner ?? 0;
  const firstWon = winner === first;
  // Comeback: the winner once trailed by a clear margin (45% to 55% of held ground or worse).
  const worst = lead.length ? Math.min(...lead.map((v) => (firstWon ? v : -v))) : 0;
  return {
    winner,
    firstWon,
    stalled: !state.result,
    rounds: state.round,
    turns: state.turn,
    comeback: Boolean(state.result) && worst <= -0.1,
    mix,
    starved,
    explosions,
    biggest,
    meanUnspent: unspent.reduce((a, b) => a + b, 0) / Math.max(1, unspent.length),
  };
}
