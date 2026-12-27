import { ACTION, COST, RULES, applyAction } from '../../../engine/index.js';
import { BoardView } from '../../render/board-view.js';
import { button, h, icon } from '../dom.js';
import { scene } from '../scenes.js';
import { ACTION_NAMES, plural } from '../wording.js';
import { openDialog } from './parts.js';

const { AP_PER_TURN, START_RESOURCES, MAX_FORT, MIN_CAPACITY, BASE_CAPACITY, PRODUCTION, SECOND_PLAYER_BONUS } = RULES;

/** The rules in one page. Every number comes from the engine. */
export function openGuide(app, { onclose } = {}) {
  const views = [];
  const drawLater = [];

  /** A still picture of a position, drawn with the real board. */
  function picture(state, label, className = '') {
    const canvas = h('canvas', { role: 'img', 'aria-label': label });
    const box = h('div', { class: `picture ${className}` }, canvas);
    box.style.setProperty('--columns', state.width);
    box.style.setProperty('--rows', state.height);
    drawLater.push(() => {
      const view = new BoardView(canvas, { settings: { ...app.settings.values, reducedMotion: true } });
      view.setState(state);
      views.push(view);
    });
    return box;
  }

  /** Before and after a move, worked out by the engine. */
  function beforeAfter(state, action, caption, labels) {
    const after = applyAction(state, action).state;
    return h(
      'figure',
      { class: 'before-after' },
      picture(state, labels[0]),
      h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
      picture(after, labels[1]),
      h('figcaption', { text: caption }),
    );
  }

  const part = (title, ...content) => h('section', { class: 'guide-part' }, h('h3', { text: title }), content);
  const p = (text) => h('p', { text });

  const deeds = {
    expand: 'Claim a neutral cell next to your supplied land. It starts with 1 energy.',
    charge: 'Add 1 energy to one of your cells. At capacity it explodes.',
    fortify: `Raise the capacity of one of your cells by 1, up to ${MAX_FORT} times.`,
    attack: 'Remove 1 energy from an enemy cell next to your supplied land. At 0 it becomes yours, with 1 energy.',
  };
  const terrain = [
    ['.', 'Open ground', `Capacity is the number of neighbours: 4 inside the board, fewer at edges and beside blocked cells, never below ${MIN_CAPACITY}.`],
    ['R', 'Resource node', `Gives its owner ${PRODUCTION.resource} resource per turn while supplied.`],
    ['F', 'Fortress ground', 'Capacity is 1 higher.'],
    ['#', 'Blocked', 'Nobody can enter it. It does not count as a neighbour.'],
    ['Bb3', 'Base', `Capacity ${BASE_CAPACITY}. Gives ${PRODUCTION.base} resource per turn. Lose it and you lose the match.`],
  ];
  const keys = [
    ['Click', 'Expand, charge or attack, whichever fits the cell'],
    ['Right-click', 'Fortify your cell'],
    [[1, 2, 3, 4], 'Choose one action and show where it works'],
    ['Arrows, Enter', 'Move over the board and act'],
    ['F', 'Fortify the cell under the cursor'],
    ['E', 'End the turn'],
    ['U', 'Undo, except against a player on another PC'],
    ['Esc', 'Drop the chosen action, or open the menu'],
  ];

  const body = h(
    'div',
    { class: 'guide' },
    part(
      'The goal',
      p('Capture the enemy base. A base cannot be attacked directly. It falls when one explosion reaches it, whatever energy it holds.'),
      beforeAfter(
        scene('. b1 .\n b1 b2 r1\n . b2 Br3++'),
        { type: ACTION.CHARGE, index: 7 },
        'Blue charges the cell beside the base. It explodes, and Blue wins.',
        ['Blue holds a full cell next to the red base.', 'The base has turned blue.'],
      ),
    ),
    part(
      'Your turn',
      p(`You have ${plural(AP_PER_TURN, 'action point')} each turn. Unused points are lost. Actions also cost resources, which you keep from turn to turn. You start with ${START_RESOURCES}.`),
      h(
        'ul',
        { class: 'guide-actions' },
        Object.entries(deeds).map(([type, text]) =>
          h(
            'li',
            {},
            icon(type),
            h('div', {}, h('strong', { text: ACTION_NAMES[type] }), h('p', { text })),
            h('span', { class: 'guide-cost', text: `${plural(COST[type].ap, 'action point')}, ${plural(COST[type].res, 'resource')}` }),
          ),
        ),
      ),
    ),
    part(
      'Explosions',
      p('The solid dots show the energy in a cell, and the empty rings show how much more it takes. When the energy reaches capacity, the cell explodes: it spends that energy and gives 1 to every neighbour. Neutral and enemy neighbours become yours, and enemy cells lose their fortification.'),
      beforeAfter(
        scene('. b1 .\n b1 b3 r1\n . . .'),
        { type: ACTION.CHARGE, index: 4 },
        'The cell in the middle reaches 4 and explodes. Its neighbours turn blue.',
        ['A blue cell with 3 of 4 energy between blue, red and neutral cells.', 'The four neighbours are blue.'],
      ),
      p('A neighbour that reaches its own capacity explodes too, and so on. A cell that explodes down to 0 energy stays yours.'),
    ),
    part(
      'Supply',
      p('Cells work only while a line of your own cells links them to your base. Cells that are cut off turn grey. They bring no income, and you cannot expand or attack from them. You can still charge and fortify them.'),
      beforeAfter(
        scene('Bb3 b2 . . .\n . b1 b1 Rr1 r2\n . . b1 b1 r1\n . . . b1 r1\n . . . . Br3'),
        { type: ACTION.ATTACK, index: 14 },
        'Blue takes the link, and the red cells above it lose their supply.',
        ['A red line runs from the base to a resource node.', 'The red cells beyond the captured link are grey.'],
      ),
    ),
    part(
      'Income',
      p(`At the start of your turn you receive ${PRODUCTION.base} resource from your base and ${PRODUCTION.resource} from every supplied resource node. The player who opens the match gets no income on that first turn. To even things out, the second player gets ${SECOND_PLAYER_BONUS} extra on theirs.`),
    ),
    part(
      'The ground',
      h(
        'ul',
        { class: 'guide-terrain' },
        terrain.map(([token, name, text]) =>
          h('li', {}, picture(scene(token), name, 'single'), h('div', {}, h('strong', { text: name }), h('p', { text }))),
        ),
      ),
    ),
    part(
      'Round limit',
      p('Matches have no limit unless you set one. With a limit, the player with the most supplied cells wins when the rounds run out. If that is level, the most energy wins.'),
    ),
    part(
      'Time',
      p('When you have nothing left to do, a 5 second countdown ends your turn. End it sooner yourself, or undo a move to stop the countdown. Undo does not work against a player on another PC.'),
      p('You can also set a turn timer before a match. When it runs out, the turn ends and unused action points are lost.'),
    ),
    part(
      'Controls',
      h(
        'dl',
        { class: 'guide-keys' },
        keys.map(([key, text]) => h('div', {}, h('dt', {}, [key].flat().map((k) => h('kbd', { text: k }))), h('dd', { text }))),
      ),
      p('On a touch screen, tap once to see what a cell does and tap again to do it.'),
    ),
  );

  const dialog = openDialog('How to play', {
    className: 'wide',
    body: [
      body,
      !onclose &&
        h('div', { class: 'guide-end' }, button('Play the tutorial', { variant: 'primary', onclick: () => app.show('tutorial') })),
    ].filter(Boolean),
    onclose() {
      views.forEach((view) => view.destroy());
      onclose?.();
    },
  });
  drawLater.forEach((draw) => draw());
  return dialog;
}
