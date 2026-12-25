import { greedyMind, plannerMind, wideMind } from './planner.js';

/** Random taste, so that no two matches are alike. More of it also means more mistakes. */
const taste = (random, amount) => () => (random() - 0.5) * amount;

/**
 * How well the computer plays. `mind(random)` makes a player for one match: a function
 * from a state to a search (a generator) that returns the actions of a whole turn,
 * without the end of the turn.
 *
 * Nobody gets extra resources or sees anything hidden: a level only thinks more or less.
 */
export const LEVELS = [
  {
    id: 'easy',
    name: 'Easy',
    blurb: 'Plays one move at a time and often misjudges.',
    mind: (random) => greedyMind({ noise: taste(random, 5) }),
  },
  {
    id: 'medium',
    name: 'Medium',
    blurb: 'Plans its whole turn and looks at your best answer.',
    mind: (random) => plannerMind({ width: 3, keep: 4, reply: 1, noise: taste(random, 4) }),
  },
  {
    id: 'hard',
    name: 'Hard',
    blurb: 'Weighs many more plans and answers. Expect to lose at first.',
    mind: (random) => wideMind({ noise: taste(random, 1) }),
  },
];

export const levelOf = (id) => LEVELS.find((level) => level.id === id);
