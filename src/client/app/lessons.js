import { ACTION, COST, RULES } from '../../engine/index.js';
import { scene } from './scenes.js';
import { plural } from './wording.js';

const cost = (type) => `${plural(COST[type].ap, 'action point')} and ${plural(COST[type].res, 'resource')}`;
const { PRODUCTION } = RULES;

/**
 * The tutorial. Each lesson starts from its own position and asks for `moves`, in
 * order. `say` is shown before each move, `done` after the last one.
 */
export const LESSONS = [
  {
    title: 'Expand',
    start: () => scene(`
      Bb3++ b1  .  .  .  .
      b1    b1  R  .  .  .
      .     .   .  .  #  .
      .     #   .  .  .  .
      .     .   .  R  r1 r1
      .     .   .  .  r1 Br3++`),
    moves: [
      {
        type: ACTION.EXPAND,
        index: 8,
        say: `You are Blue. Click the marked cell to claim it. Expanding costs ${cost('expand')}.`,
      },
    ],
    done: `The cell is yours, with 1 energy in it. It is a resource node, so it gives you ${plural(PRODUCTION.resource, 'more resource', 'more resources')} at the start of each turn. Your base gives ${PRODUCTION.base}. In a match you press End turn when you are finished.`,
  },
  {
    title: 'Charge',
    start: () => scene(`
      Bb3++ b1  .   .  .  .
      b1    b1  Rb2 .  .  .
      .     .   .   .  #  .
      .     #   .   .  .  .
      .     .   .   R  r1 r1
      .     .   .   .  r1 Br3++`),
    moves: [
      {
        type: ACTION.CHARGE,
        index: 8,
        say: 'This cell has four neighbours, so it holds up to 3 energy and explodes at 4. Click it to add 1.',
      },
      {
        type: ACTION.CHARGE,
        index: 8,
        say: 'The amber ring means that one more energy sets it off. Click it again.',
      },
    ],
    done: 'The cell sent 1 energy to each neighbour, and those cells are now yours. It keeps its owner, even with no energy left. A neighbour that fills up explodes as well, and that is how chain reactions start.',
  },
  {
    title: 'Attack',
    start: () => scene(`
      Bb3++ b1  b1  .  .  .
      b1    b2  Rb1 b1 r1 r1
      .     .   b1  .  #  r1
      .     #   .   .  .  r1
      .     .   .   R  r1 r1
      .     .   .   .  r1 Br3++`),
    moves: [
      {
        type: ACTION.ATTACK,
        index: 10,
        say: `A red cell stands next to yours. Click it to attack, for ${cost('attack')}.`,
      },
    ],
    done: 'An attack removes 1 energy. At 0 the cell becomes yours, with 1 energy and no fortification. A cell with more energy takes more attacks, or one good explosion. To protect a cell of your own, fortify it: it then holds one more energy.',
  },
  {
    title: 'Cut the supply',
    start: () => scene(`
      Bb3++ b1  b1  .   .   .
      b1    b2  Rb1 .   r2  r1
      .     .   b1  .   #   r1
      .     #   b1  b1  b1  r1
      .     .   .   Rr1 r1  r1
      .     .   .   .   r1  Br3++`),
    moves: [
      {
        type: ACTION.ATTACK,
        index: 23,
        say: 'Cells need an unbroken line to their base. Three red cells hang on this one link. Take it.',
      },
    ],
    done: 'The red cells beyond the link are cut off. They cannot be used to expand or attack, and they bring no income. Their owner can still charge and fortify them, and they work again once the line is restored.',
  },
  {
    title: 'Take the base',
    start: () => scene(`
      Bb3++ b1  b1  .   .   .
      b1    b2  Rb1 .   .   .
      .     .   b1  .   #   b1
      .     #   b1  b1  b1  b1
      .     .   .   Rb1 b1  b2
      .     .   .   .   r1  Br3++`),
    moves: [
      {
        type: ACTION.CHARGE,
        index: 29,
        say: 'A base cannot be attacked directly. It falls to an explosion next to it, however much energy it holds. Click the marked cell.',
      },
    ],
    done: 'Red’s base is captured and you win. That is the whole game: grow, protect your supply lines, and build up a chain reaction that reaches the other corner.',
  },
];
