import { DRAW, summarise } from '../../../engine/index.js';
import { button, h } from '../dom.js';
import { plural, reasonText } from '../wording.js';

/** Takes the place of the order panel once the match is over. The board stays in view. */
export function resultPanel(session, { onRematch, onLeave, leaveLabel }) {
  const { state, names, score, you } = session;
  const { winner } = state.result;
  const headline =
    winner === DRAW ? 'A draw' : you ? (winner === you ? 'You win' : 'You lose') : `${names[winner]} wins`;
  const totals = [null, summarise(state, 1), summarise(state, 2)];
  const row = (label, value) =>
    h('tr', {}, h('th', { scope: 'row', text: label }), h('td', { text: value(1) }), h('td', { text: value(2) }));

  const status = h('p', { class: 'rematch-note', role: 'status' });
  const rematch = button('Play again', { variant: 'primary large', onclick: onRematch });
  const el = h(
    'section',
    { class: 'result', data: { player: winner }, 'aria-label': 'Result' },
    h(
      'div',
      { class: 'result-head' },
      h('h2', { tabindex: '-1', text: headline }),
      h('p', { text: reasonText(state, names) }),
    ),
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, h('td', { text: plural(state.round, 'round') }), [1, 2].map((p) => h('th', { scope: 'col', data: { player: p }, text: names[p] })))),
      h(
        'tbody',
        {},
        row('Cells held', (p) => totals[p].cells),
        row('Cells taken', (p) => state.stats[p].captured),
        row('Explosions', (p) => state.stats[p].explosions),
        row('Longest chain', (p) => state.stats[p].longestChain),
        row('Matches won', (p) => score[p]),
      ),
    ),
    h('div', { class: 'result-buttons' }, status, rematch, button(leaveLabel, { onclick: onLeave })),
  );

  return {
    el,
    headline,
    /** Shows where both players stand on a rematch (LAN and internet only). */
    setRematch({ asked, wanted, gone }, opponent) {
      rematch.disabled = asked || gone;
      if (gone) status.textContent = `${opponent} has left.`;
      else if (asked) status.textContent = `Waiting for ${opponent}…`;
      else if (wanted) status.textContent = `${opponent} wants to play again.`;
      else status.textContent = '';
      status.hidden = !status.textContent;
    },
  };
}
