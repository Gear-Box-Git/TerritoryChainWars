import { h } from '../dom.js';

/** The list of moves, in order, grouped by round. */
export function logPanel({ onPoint }) {
  const list = h('ol', { class: 'log-list', tabindex: '0', 'aria-label': 'Moves in order' });
  const el = h('section', { class: 'log', 'aria-label': 'Moves' }, h('h3', { text: 'Moves' }), list);
  let round = 0;

  const enterRound = (n) => {
    if (n === round) return;
    round = n;
    list.append(h('li', { class: 'log-round', text: `Round ${n}` }));
  };
  const add = (li) => {
    list.append(li);
    list.scrollTop = list.scrollHeight;
  };

  return {
    el,
    move({ player, text, index, round: n, detail }) {
      enterRound(n);
      add(
        h(
          'li',
          {
            data: { player },
            onpointerenter: () => index != null && onPoint(index),
            onpointerleave: () => index != null && onPoint(-1),
          },
          h('span', { class: 'log-text', text }),
          detail && h('span', { class: 'log-detail', text: detail }),
        ),
      );
    },
    note(text) {
      add(h('li', { class: 'log-note', text }));
    },
    /** Takes back the newest move, after an undo. */
    undo() {
      [...list.querySelectorAll('li[data-player]')].at(-1)?.remove();
      // Its round heading goes too if nothing else stands below it.
      if (list.lastElementChild?.classList.contains('log-round')) {
        list.lastElementChild.remove();
        round = 0;
      }
    },
    clear() {
      list.replaceChildren();
      round = 0;
    },
  };
}
