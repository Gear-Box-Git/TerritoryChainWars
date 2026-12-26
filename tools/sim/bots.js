import { WEIGHTS, finish, greedyMind, plannerMind, wideMind } from '../../src/client/ai/planner.js';
import { LEVELS } from '../../src/client/ai/levels.js';

const bot = (mind) => (options) => {
  const think = mind(options);
  return (state) => finish(think(state));
};

/** Heads for the enemy base above all, to look for quick wins. */
const rushMind = (options) =>
  plannerMind({ ...options, weights: { ...WEIGHTS, reach: WEIGHTS.reach * 4, loaded: WEIGHTS.loaded * 2, income: WEIGHTS.income / 2 } });

/**
 * Bots for judging balance: `(options) => (state) => actions`. The levels of the computer
 * opponent are here too. They bring their own noise and only take the random source.
 */
export const BOTS = {
  greedy: bot(greedyMind),
  planner: bot(plannerMind),
  deep: bot(wideMind),
  rush: bot(rushMind),
  ...Object.fromEntries(LEVELS.map(({ id, mind }) => [id, bot(({ random }) => mind(random))])),
};
