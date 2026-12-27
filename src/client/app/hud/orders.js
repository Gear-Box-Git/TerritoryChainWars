import { ACTION, COST, RULES, hasMoves } from '../../../engine/index.js';
import { button, h, icon } from '../dom.js';
import { ACTION_NAMES, clockText, plural, possessive } from '../wording.js';

export const TOOLS = [ACTION.EXPAND, ACTION.CHARGE, ACTION.FORTIFY, ACTION.ATTACK];

const pips = (count, className) =>
  Array.from({ length: count }, () => h('i', { class: className }));

/** Whose turn it is, action points, the four actions, undo and End turn. */
export function ordersPanel({ onTool, onEnd, onUndo, canUndo }) {
  const title = h('h2');
  const note = h('p', { class: 'turn-note' });
  const ap = h('div', { class: 'ap', role: 'img' });
  const timer = h('span', { class: 'turn-timer', role: 'timer', hidden: true });
  const turn = h('div', { class: 'turn-card' }, title, h('div', { class: 'ap-row' }, ap, timer), note);

  const tools = new Map(
    TOOLS.map((type, i) => {
      const { ap: points, res } = COST[type];
      return [
        type,
        h(
          'button',
          {
            type: 'button',
            class: 'tool',
            'aria-pressed': 'false',
            'aria-keyshortcuts': i + 1,
            'aria-label': `${ACTION_NAMES[type]}, costs ${plural(points, 'action point')} and ${plural(res, 'resource')}`,
            onclick: () => onTool(type),
          },
          icon(type),
          h('span', { class: 'tool-name', text: ACTION_NAMES[type] }),
          h('span', { class: 'cost' }, pips(points, 'pip'), pips(res, 'bead')),
          h('kbd', { text: i + 1 }),
        ),
      ];
    }),
  );

  const undo = canUndo && button('Undo', { iconName: 'undo', class: 'undo', 'aria-keyshortcuts': 'u', title: 'Undo (U)', onclick: onUndo });
  const endLabel = h('span', { class: 'end-label', text: 'End turn' });
  const end = h('button', { type: 'button', class: 'button primary end', 'aria-keyshortcuts': 'e', onclick: onEnd }, endLabel, h('kbd', { text: 'E' }));

  const el = h(
    'section',
    { class: 'orders', 'aria-label': 'Your move' },
    turn,
    h('div', { class: 'tools', role: 'group', 'aria-label': 'Actions' }, [...tools.values()]),
    h('div', { class: 'order-buttons' }, undo, end),
  );

  return {
    el,
    /** Shows the time until the turn ends by itself, in whole seconds, or null for no countdown. */
    setTimer(seconds, { urgent = false } = {}) {
      const text = seconds === null ? '' : clockText(seconds);
      if (timer.textContent !== text) timer.textContent = text;
      timer.hidden = !text;
      timer.classList.toggle('urgent', urgent);
    },
    update(session, { tool, confirming }) {
      const { state, names, you } = session;
      const mine = session.canAct();
      const yours = you === state.current;
      turn.dataset.player = state.current;
      title.textContent = yours ? 'Your turn' : `${possessive(names[state.current])} turn`;
      title.classList.toggle('long', title.textContent.length > 15);
      ap.replaceChildren(
        ...Array.from({ length: RULES.AP_PER_TURN }, (_, i) => h('i', { class: i < state.ap ? 'pip' : 'pip spent' })),
      );
      ap.setAttribute('aria-label', `${plural(state.ap, 'action point')} left of ${RULES.AP_PER_TURN}`);
      const stuck = mine && !hasMoves(state);
      if (!mine) note.textContent = you && !yours ? 'Plan your next move.' : '';
      else if (state.ap === 0) note.textContent = 'Out of actions. Ending turn…';
      else if (stuck) note.textContent = 'Out of resources. Ending turn…';
      else note.textContent = `${plural(state.ap, 'action point')} left`;

      for (const [type, el] of tools) {
        el.setAttribute('aria-pressed', String(tool === type));
        el.disabled = !mine || state.ap < COST[type].ap || state.resources[state.current] < COST[type].res;
      }
      if (undo) undo.disabled = !session.canUndo();
      end.disabled = !mine;
      end.classList.toggle('armed', confirming);
      end.classList.toggle('ready', stuck);
      endLabel.textContent = confirming ? 'Press again' : 'End turn';
    },
  };
}
